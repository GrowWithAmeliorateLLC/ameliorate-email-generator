// GET /api/kc/social?loc=bethesda — the studio's SOCIAL cards waiting for approval, plus how many
// posts are already out or scheduled in GoHighLevel each month vs. what the studio is owed.
import { LOCATIONS, F_TEXT, F_CONTENT, clickupToken, cu, fieldValue, json } from "./_kc.js";
import { STUDIOS, checkApprover, studioReady, isSocial, monthPosts, localDate, nextMonth, mediaOf } from "./_ghl.js";

export default async (req: Request) => {
  const denied = checkApprover(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("loc") || "";
  const s = STUDIOS[id], loc = LOCATIONS[id], token = clickupToken();
  if (!s || !loc) return json({ error: "This studio isn't in the Approve test yet." }, 400);
  if (!studioReady(id)) return json({ error: `${loc.name} still needs its GoHighLevel key on Netlify.` }, 503);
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

export const config = { path: "/api/kc/social" };
