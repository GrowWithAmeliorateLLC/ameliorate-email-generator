// POST /api/kc/push — puts EMAIL / SMS / SOCIAL content under the event (or group) card,
// assigned to Randi. If the card already has a subtask of that kind (matched by EMAILS / SMS / SOCIAL
// task type, or a name containing EMAIL / SMS / SOCIAL), it's filled in and keeps its own name instead
// of a duplicate being made. Same behavior as /api/cn/push.
// Week calendar mode sends `socials: [{ parentId, caption, imageUrl, due }]` — one SOCIAL per
// promoted event, each under that event's own card, while EMAIL + SMS go under `parentId`.
import {
  LOCATIONS, RANDI_ID, F_TEXT, F_CONTENT, TYPE_IDS, clickupToken, checkPass, cu, json,
} from "./_kc.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Noon US Central lands on the intended calendar day for every US time zone.
const dueMs = (d: string) => Date.parse(`${d}T17:00:00Z`);

type Kind = "EMAIL" | "SMS" | "SOCIAL";
type Job = { name: Kind; text?: string; content: string; due: string };

// An existing subtask counts as this kind if it has the kind's task type or its name says so.
function matches(s: any, kind: Kind) {
  if (s?.custom_item_id != null && Number(s.custom_item_id) === TYPE_IDS[kind]) return true;
  return new RegExp(`\\b${kind}S?\\b`).test(String(s?.name || "").trim().toUpperCase());
}

// ---------- SEND TO (which MyStudio list gets the email) ----------
// San Antonio's customer list is bigger than MyStudio's 5,000-a-day email limit (Dec 2026), so its emails
// go out by saved list. The line is written at the top of the EMAIL task's description and shown in the app
// after the push. If MyStudio raises the limit, delete the studio's entry here. Other studios get no line.
const SEND_TO: Record<string, { toddlers: string; everyone: string }> = {
  "san-antonio": {
    toddlers: 'SEND TO: "SA Toddlers: Ages 2-4" (Participants page) + leads, same day.',
    everyone: 'SEND TO: Day 1: "SA List 1: Older customers" (Customers page) + leads. Day 2, at least 25 hours later: "SA List 2: New Amilia families" (Customers page).',
  },
};

// Highest age in "(5-12y) Camp" -> 12, "(18m-4y) Class" -> 4; null when the name has no ages.
function topAge(name: string): number | null {
  const m = /\(([^)]*\d[^)]*)\)/.exec(name || "");
  const n = m ? m[1].match(/\d+(\.\d+)?/g) : null;
  return n ? Number(n[n.length - 1]) : null;
}

// Toddlers only when the card is ages 4 and under and the email doesn't also cover older kids.
function sendTo(locId: string, card: any, html: string): string {
  const rule = SEND_TO[locId];
  if (!rule) return "";
  let tops = [topAge(card?.name)].filter((n) => n != null) as number[];
  if (!tops.length) tops = (card?.subtasks || []).map((s: any) => topAge(s?.name)).filter((n: any) => n != null);
  const text = String(html || "").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  for (const m of text.matchAll(/\bages?:?\s*\d+(?:\.\d+)?\s*(?:-|–|—|to)\s*(\d+)/gi)) tops.push(Number(m[1]));
  return tops.length && Math.max(...tops) <= 4 ? rule.toddlers : rule.everyone;
}

// Puts the line first and keeps any notes already on the task.
function withSendTo(line: string, old: string): string {
  const rest = String(old || "").split("\n").filter((l) => !/^\W*SEND TO:/i.test(l)).join("\n").trim();
  return `**${line}**${rest ? `\n\n${rest}` : ""}`;
}

export default async (req: Request) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const denied = checkPass(req);
  if (denied) return denied;
  const token = clickupToken();
  if (!token) return json({ error: "No ClickUp token on this Netlify site yet." }, 503);

  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Bad JSON" }, 400); }
  const loc = LOCATIONS[b.loc];
  if (!loc) return json({ error: "Unknown location." }, 400);
  if (!b.parentId) return json({ error: "No event card picked." }, 400);

  // Every parent must live in this location's list — never write into another studio.
  const cards: Record<string, any> = {};
  async function card(id: string) {
    if (cards[id]) return cards[id];
    const t = await cu(`/task/${encodeURIComponent(id)}?include_subtasks=true`, token);
    if (String(t?.list?.id) !== loc.list) throw new Error(`"${t?.name || id}" isn't in ${loc.name}'s ClickUp list.`);
    cards[id] = t;
    return t;
  }

  const plan: { parentId: string; job: Job }[] = [];
  if (b.email?.html) plan.push({ parentId: b.parentId, job: { name: "EMAIL", text: b.email.subject || "", content: b.email.html, due: b.dueDates?.email } });
  if (b.sms?.text) plan.push({ parentId: b.parentId, job: { name: "SMS", content: b.sms.text, due: b.dueDates?.sms } });
  if (Array.isArray(b.socials)) {
    for (const s of b.socials) {
      if (s?.caption && s?.parentId) plan.push({ parentId: s.parentId, job: { name: "SOCIAL", text: s.caption, content: s.imageUrl || "", due: s.due } });
    }
  } else if (b.social?.caption) {
    plan.push({ parentId: b.parentId, job: { name: "SOCIAL", text: b.social.caption, content: b.social.imageUrl || "", due: b.dueDates?.social } });
  }
  if (!plan.length) return json({ error: "Nothing to push." }, 400);
  for (const p of plan) {
    if (!DATE_RE.test(p.job.due || "")) return json({ error: `Missing due date for ${p.job.name}.` }, 400);
  }

  // Check every parent up front so nothing is half-pushed into the wrong studio.
  try {
    for (const id of new Set(plan.map((p) => p.parentId))) await card(id);
  } catch (e: any) {
    return json({ error: `Couldn't use that event card: ${e.message || e}` }, 400);
  }

  const sendLine = b.email?.html ? sendTo(b.loc, cards[b.parentId], b.email.html) : "";
  const results: any[] = [];
  for (const { parentId, job: j } of plan) {
    const parent = cards[parentId];
    const where = { parentName: parent.name, parentUrl: parent.url || `https://app.clickup.com/t/${parent.id}` };
    const fields = [{ id: F_CONTENT, value: j.content }];
    if (j.text) fields.push({ id: F_TEXT, value: j.text });
    const line = j.name === "EMAIL" ? sendLine : "";
    const tag = line ? ` · ${line}` : ""; // shows next to the task link in the app
    try {
      const prior = (parent.subtasks || []).find((s: any) => matches(s, j.name));
      if (prior) {
        const notes = line ? await cu(`/task/${prior.id}?include_markdown_description=true`, token) : null;
        await cu(`/task/${prior.id}`, token, {
          method: "PUT",
          body: JSON.stringify({ ...(line ? { markdown_content: withSendTo(line, notes?.markdown_description || notes?.description || "") } : {}), due_date: dueMs(j.due), due_date_time: false, assignees: { add: [RANDI_ID] } }),
        });
        for (const f of fields) {
          await cu(`/task/${prior.id}/field/${f.id}`, token, { method: "POST", body: JSON.stringify({ value: f.value }) });
        }
        results.push({ name: prior.name || j.name, action: `updated${tag}`, id: prior.id, url: prior.url || `https://app.clickup.com/t/${prior.id}`, ...where });
      } else {
        const t = await cu(`/list/${loc.list}/task`, token, {
          method: "POST",
          body: JSON.stringify({
            name: j.name,
            parent: parent.id,
            assignees: [RANDI_ID],
            due_date: dueMs(j.due),
            due_date_time: false,
            custom_item_id: TYPE_IDS[j.name],
            ...(line ? { markdown_content: withSendTo(line, "") } : {}),
            custom_fields: fields,
          }),
        });
        // Remember it so a second push of the same kind to this card updates instead of duplicating.
        (parent.subtasks ||= []).push({ id: t.id, name: j.name, url: t.url, custom_item_id: TYPE_IDS[j.name] });
        results.push({ name: j.name, action: `created${tag}`, id: t.id, url: t.url, ...where });
      }
    } catch (e: any) {
      results.push({ name: j.name, action: "failed", error: String(e.message || e), ...where });
    }
  }

  const main = cards[b.parentId];
  return json({ ok: results.every((r) => r.action !== "failed"), parent: { id: main.id, name: main.name, url: main.url }, results });
};

export const config = { path: "/api/kc/push" };
