// POST /api/kc/approve { loc, taskId, date, time, caption, overLimit? }
// Schedules one ClickUp SOCIAL card to the studio's Facebook + Instagram in GoHighLevel, then marks the card scheduled.
// The post is always built from the ClickUp card, never from the request. `caption` is only what the approver saw:
// if the card changed since, nothing is scheduled.
import { LOCATIONS, F_TEXT, F_CONTENT, clickupToken, cu, fieldValue, json } from "./_kc.js";
import { STUDIOS, GhlError, checkApprover, studioReady, isSocial, accounts, monthPosts, sameCaption, localToUtc, localDate, mediaOf, schedulePost } from "./_ghl.js";

export default async (req: Request) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const denied = checkApprover(req);
  if (denied) return denied;
  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Bad JSON" }, 400); }
  const s = STUDIOS[b?.loc], loc = LOCATIONS[b?.loc], token = clickupToken();
  if (!s || !loc) return json({ error: "This studio isn't in the Approve test yet." }, 400);
  if (!studioReady(b.loc)) return json({ error: `${loc.name} still needs its GoHighLevel key on Netlify.` }, 503);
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

    const [ids, posts] = await Promise.all([accounts(s), monthPosts(s, b.date.slice(0, 7))]);
    if (posts.some((p) => sameCaption(p.caption, caption))) return json({ error: "A post with this caption is already out or scheduled this month." }, 409);
    if (posts.length >= s.owed && b.overLimit !== true) {
      return json({ overLimit: true, count: posts.length, owed: s.owed, error: `${loc.name} already has ${posts.length} posts that month and is owed ${s.owed}.` }, 409);
    }

    // Claim the card first so a second click can't schedule it twice.
    await setStatus("scheduled"); claimed = true;
    const postId = await schedulePost(s, ids, caption, media, when);
    const at = new Intl.DateTimeFormat("en-US", { timeZone: s.tz, month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(when);
    let note = "";
    try {
      await cu(`/task/${b.taskId}`, token, { method: "PUT", body: JSON.stringify({ due_date: Date.parse(`${localDate(when, s.tz)}T17:00:00Z`), due_date_time: false }) });
      await cu(`/task/${b.taskId}/comment`, token, { method: "POST", body: JSON.stringify({ comment_text: `Approved in the KC app. Scheduled for Facebook + Instagram: ${at} studio time.${postId ? ` GoHighLevel post ${postId}.` : ""}`, notify_all: false }) });
    } catch { note = "The post is scheduled, but the note didn't save on the ClickUp card."; }
    return json({ ok: true, at, postId, count: posts.length + 1, owed: s.owed, note });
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

export const config = { path: "/api/kc/approve" };
