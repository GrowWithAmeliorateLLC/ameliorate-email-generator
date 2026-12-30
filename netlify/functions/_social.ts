// The two "Approve social" endpoints, shared by /kc and /cn. Each app passes its own location list and GoHighLevel rows.
import { F_TEXT, F_CONTENT, clickupToken, cu, fieldValue, json } from "./_kc.js";
import { GhlError, checkApprover, keyReady, isSocial, accounts, monthPosts, sameCaption, localToUtc, localDate, nextMonth, mediaOf, schedulePost, type SocialStudio } from "./_ghl.js";

export interface SocialApp {
  name: string;                 // "KC" or "CN", for the note left on the card
  word: string;                 // "studio" or "center"
  studios: Record<string, SocialStudio>;
  locations: Record<string, { name: string; list: string }>;
}

// ---------- schedule one card ----------
// The post is always built from the ClickUp card, never from the request. `caption` is only what the approver saw:
// if the card changed since, nothing is scheduled.
export const approveHandler = (app: SocialApp) => async (req: Request) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const denied = checkApprover(req);
  if (denied) return denied;
  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Bad JSON" }, 400); }
  const s = app.studios[b?.loc], loc = app.locations[b?.loc], token = clickupToken();
  if (!s || !loc) return json({ error: `This ${app.word} isn't set up for scheduling yet.` }, 400);
  if (!keyReady(s)) return json({ error: `${loc.name} still needs its GoHighLevel key on Netlify.` }, 503);
  if (!token) return json({ error: "No ClickUp token on this Netlify site yet." }, 503);
  if (!/^[a-z0-9]+$/i.test(String(b.taskId || ""))) return json({ error: "No card picked." }, 400);

  const when = localToUtc(String(b.date || ""), String(b.time || ""), s.tz);
  if (when === null) return json({ error: "Pick a date and time." }, 400);
  if (when < Date.now() + 10 * 60e3) return json({ error: "That time has passed or is less than 10 minutes away. Pick a later one." }, 400);
  if (when > Date.now() + 90 * 86400e3) return json({ error: "That's more than 90 days out. Check the date." }, 400);

  const setStatus = (status: string) => cu(`/task/${b.taskId}`, token, { method: "PUT", body: JSON.stringify({ status }) });
  let prior = "", claimed = false;
  try {
    const t = await cu(`/task/${b.taskId}`, token);
    if (String(t?.list?.id) !== loc.list) return json({ error: `That card isn't in ${loc.name}'s list.` }, 400);
    if (!isSocial(t)) return json({ error: "That isn't a SOCIAL card." }, 400);
    prior = t.status?.status || "to do";
    if (["done", "closed"].includes(t.status?.type) || /^(scheduled|complete)$/i.test(prior)) return json({ error: `That card is already marked ${prior}.` }, 409);

    const caption = fieldValue(t, F_TEXT).trim(), media = mediaOf(fieldValue(t, F_CONTENT));
    if (!caption) return json({ error: "The card has no caption." }, 400);
    if (caption !== String(b.caption ?? "").trim()) return json({ error: "The caption changed in ClickUp after you opened this list. Refresh and read it again." }, 409);
    if (caption.length > 2200) return json({ error: "The caption is over Instagram's 2,200 characters." }, 400);
    if (!media.length) return json({ error: "The card has no JPG or PNG image link. Instagram needs one." }, 400);
    const bad = s.banned?.exec(caption);
    if (bad) return json({ error: `${loc.name} doesn't allow "${bad[0]}" in posts. Reword it in ClickUp, then refresh.` }, 400);

    const [acc, posts] = await Promise.all([accounts(s), monthPosts(s, b.date.slice(0, 7))]);
    if (posts.some((p) => sameCaption(p.caption, caption))) return json({ error: "A post with this caption is already out or scheduled this month." }, 409);
    if (posts.length >= s.owed && b.overLimit !== true) {
      return json({ overLimit: true, count: posts.length, owed: s.owed, error: `${loc.name} already has ${posts.length} posts that month and is owed ${s.owed}.` }, 409);
    }

    // Claim the card first so a second click can't schedule it twice.
    await setStatus("scheduled"); claimed = true;
    const postId = await schedulePost(s, acc.ids, caption, media, when);
    const at = new Intl.DateTimeFormat("en-US", { timeZone: s.tz, month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(when);
    let note = "";
    try {
      await cu(`/task/${b.taskId}`, token, { method: "PUT", body: JSON.stringify({ due_date: Date.parse(`${localDate(when, s.tz)}T17:00:00Z`), due_date_time: false }) });
      await cu(`/task/${b.taskId}/comment`, token, { method: "POST", body: JSON.stringify({ comment_text: `Approved in the ${app.name} app. Scheduled for ${acc.on}: ${at} ${app.word} time.${postId ? ` GoHighLevel post ${postId}.` : ""}`, notify_all: false }) });
    } catch { note = "The post is scheduled, but the note didn't save on the ClickUp card."; }
    return json({ ok: true, at, on: acc.on, postId, count: posts.length + 1, owed: s.owed, note });
  } catch (e: any) {
    // No answer or a server error after sending: it may have gone through, so leave the card marked and say so.
    if (claimed && e instanceof GhlError && (e.status === 0 || e.status >= 500)) {
      return json({ unsure: true, error: "GoHighLevel didn't confirm. Check its Social Planner before trying again. The card is still marked scheduled so it can't go out twice." }, 502);
    }
    let extra = "";
    if (claimed) { try { await setStatus(prior); } catch { extra = ` Nothing was scheduled, but the card is stuck on "scheduled". Set it back to "${prior}".`; } }
    return json({ error: `${e.message || e}${extra}` }, e instanceof GhlError && e.status === 409 ? 409 : 502);
  }
};

// ---------- cards waiting + monthly counts ----------
export const queueHandler = (app: SocialApp) => async (req: Request) => {
  const denied = checkApprover(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("loc") || "";
  const s = app.studios[id], loc = app.locations[id], token = clickupToken();
  if (!s || !loc) return json({ error: `This ${app.word} isn't set up for scheduling yet.` }, 400);
  if (!keyReady(s)) return json({ error: `${loc.name} still needs its GoHighLevel key on Netlify.` }, 503);
  if (!token) return json({ error: "No ClickUp token on this Netlify site yet." }, 503);
  try {
    const now = Date.now(), thisYm = localDate(now, s.tz).slice(0, 7);
    const months = [thisYm, nextMonth(thisYm), nextMonth(nextMonth(thisYm))];
    const tasks: any[] = [];
    const list = (async () => {
      for (let page = 0; page < 5; page++) {
        const q = new URLSearchParams({ subtasks: "true", include_closed: "false", due_date_gt: String(now - 7 * 86400e3), due_date_lt: String(now + 80 * 86400e3), page: String(page) });
        const batch = (await cu(`/list/${loc.list}/task?${q}`, token))?.tasks || [];
        tasks.push(...batch);
        if (batch.length < 100) break;
      }
    })();
    const [counts] = await Promise.all([Promise.all(months.map((m) => monthPosts(s, m))), list]);
    const names = new Map(tasks.map((t) => [t.id, t.name]));
    const queue = tasks
      .filter((t) => isSocial(t) && !["done", "closed"].includes(t.status?.type) && !/^(scheduled|complete)$/i.test(t.status?.status || ""))
      .map((t) => {
        const caption = fieldValue(t, F_TEXT).trim(), media = mediaOf(fieldValue(t, F_CONTENT));
        return { id: t.id, parent: t.parent || "", name: t.name, url: t.url, caption, images: media.map((m) => m.url), due: t.due_date ? localDate(Number(t.due_date), s.tz) : "" };
      })
      .sort((a, b) => a.due.localeCompare(b.due));
    // Cards with no caption and no picture can't be approved yet, so they're listed on their own.
    const isEmpty = (c: any) => !c.caption && !c.images.length;
    const empty = queue.filter(isEmpty).map((c) => ({ url: c.url, due: c.due, event: names.get(c.parent) || "" }));
    return json({ owed: s.owed, months: months.map((m, i) => ({ month: m, count: counts[i].length })), queue: queue.filter((c) => !isEmpty(c)), empty });
  } catch (e: any) {
    return json({ error: String(e.message || e) }, 502);
  }
};
