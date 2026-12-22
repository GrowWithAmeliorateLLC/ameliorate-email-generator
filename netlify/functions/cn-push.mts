// POST /api/cn/push — puts EMAIL / SMS / SOCIAL content under the event card, assigned to Randi.
// If the card already has a subtask of that kind (EMAILS / SMS / SOCIAL task type, or a name like
// "CRM EMAIL"), its Text and Content fields are filled in and it keeps its own name. Otherwise a new one is created, named the way this center already names
// them (e.g. "CRM EMAIL", "MC EMAIL", "LL SMS"), falling back to EMAIL / SMS / SOCIAL.
// Week calendar mode sends `socials: [{ parentId, caption, imageUrl, due }]`: one SOCIAL per promoted camp,
// each under that camp's own card, while EMAIL + SMS go under `parentId`.
import {
  CN_LOCATIONS as LOCATIONS, RANDI_ID, F_TEXT, F_CONTENT, TYPE_IDS, clickupToken, checkPass, cu, json,
} from "./_cn.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Noon US Central lands on the intended calendar day across North American time zones.
const dueMs = (d: string) => Date.parse(`${d}T17:00:00Z`);
type Kind = "EMAIL" | "SMS" | "SOCIAL";
type Job = { kind: Kind; text?: string; content: string; due: string };

// An existing subtask counts as this kind if it has the kind's task type or its name says so
// ("EMAIL", "CRM EMAIL", "MC EMAILS", "LL SMS", "SOCIAL POST"). Same rule as /api/kc/push.
function matches(s: any, kind: Kind) {
  // "SMS REMINDER" is its own later send; never overwrite it with the main campaign.
  if (/\bREMINDER\b/i.test(String(s?.name || ""))) return false;
  if (s?.custom_item_id != null && Number(s.custom_item_id) === TYPE_IDS[kind]) return true;
  return new RegExp(`\\b${kind}S?\\b`).test(String(s?.name || "").trim().toUpperCase());
}

// Most recent subtask name this list uses for each task type.
async function namingFor(list: string, token: string): Promise<Record<Kind, string>> {
  const names: Record<Kind, string> = { EMAIL: "EMAIL", SMS: "SMS", SOCIAL: "SOCIAL" };
  try {
    const qs = new URLSearchParams({ subtasks: "true", include_closed: "true", order_by: "created" });
    for (const k of ["EMAIL", "SMS"] as Kind[]) qs.append("custom_items[]", String(TYPE_IDS[k]));
    const j = await cu(`/list/${list}/task?${qs}`, token);
    const seen = new Set<Kind>();
    for (const t of j?.tasks || []) {
      if (!t.parent) continue;
      const kind = (Object.keys(TYPE_IDS) as Kind[]).find((k) => TYPE_IDS[k] === t.custom_item_id);
      if (!kind || seen.has(kind)) continue;
      const n = String(t.name || "").trim();
      if (n && n.length <= 20 && n.toUpperCase().includes(kind)) { names[kind] = n.toUpperCase(); seen.add(kind); }
    }
  } catch {}
  return names;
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

  // Never push a service this center doesn't get from us, even if the page sends it.
  const sv = loc.services || { email: true, sms: true, social: true };
  if (!sv.email) delete b.email;
  if (!sv.sms) delete b.sms;
  if (!sv.social) { delete b.social; delete b.socials; }
  const plan: { parentId: string; job: Job }[] = [];
  if (b.email?.html) plan.push({ parentId: b.parentId, job: { kind: "EMAIL", text: b.email.subject || "", content: b.email.html, due: b.dueDates?.email } });
  if (b.sms?.text) plan.push({ parentId: b.parentId, job: { kind: "SMS", content: b.sms.text, due: b.dueDates?.sms } });
  if (Array.isArray(b.socials)) {
    for (const s of b.socials) {
      if (s?.caption && s?.parentId) plan.push({ parentId: s.parentId, job: { kind: "SOCIAL", text: s.caption, content: s.imageUrl || "", due: s.due } });
    }
  } else if (b.social?.caption) {
    plan.push({ parentId: b.parentId, job: { kind: "SOCIAL", text: b.social.caption, content: b.social.imageUrl || "", due: b.dueDates?.social } });
  }
  if (!plan.length) return json({ error: "Nothing to push." }, 400);
  for (const { job } of plan) {
    if (!DATE_RE.test(job.due || "")) return json({ error: `Missing due date for ${job.kind}.` }, 400);
  }

  // Every card must live in this center's list — never write into another center. Check them all up front
  // so nothing is half-pushed.
  const cards: Record<string, any> = {};
  try {
    for (const id of new Set([b.parentId, ...plan.map((p) => p.parentId)])) {
      const t = await cu(`/task/${encodeURIComponent(id)}?include_subtasks=true`, token);
      if (String(t?.list?.id) !== loc.list) throw new Error(`"${t?.name || id}" isn't in ${loc.name}'s ClickUp list.`);
      cards[id] = t;
    }
  } catch (e: any) {
    return json({ error: `Couldn't use that event card: ${e.message || e}` }, 400);
  }

  const naming = await namingFor(loc.list, token);
  const results: any[] = [];
  for (const { parentId, job: j } of plan) {
    const parent = cards[parentId];
    const existing: any[] = (parent.subtasks ||= []);
    const where = { parentName: parent.name, parentUrl: parent.url || `https://app.clickup.com/t/${parent.id}` };
    const fields = [{ id: F_CONTENT, value: j.content }];
    if (j.text) fields.push({ id: F_TEXT, value: j.text });
    try {
      const prior = existing.find((s) => matches(s, j.kind));
      if (prior) {
        await cu(`/task/${prior.id}`, token, {
          method: "PUT",
          body: JSON.stringify({ due_date: dueMs(j.due), due_date_time: false, assignees: { add: [RANDI_ID] } }),
        });
        for (const f of fields) {
          await cu(`/task/${prior.id}/field/${f.id}`, token, { method: "POST", body: JSON.stringify({ value: f.value }) });
        }
        results.push({ name: prior.name, action: "updated", id: prior.id, url: prior.url || `https://app.clickup.com/t/${prior.id}`, ...where });
      } else {
        const name = naming[j.kind];
        const t = await cu(`/list/${loc.list}/task`, token, {
          method: "POST",
          body: JSON.stringify({
            name, parent: parent.id, assignees: [RANDI_ID], due_date: dueMs(j.due), due_date_time: false,
            custom_item_id: TYPE_IDS[j.kind], custom_fields: fields,
          }),
        });
        // Remember it so a second push of the same kind to this card updates instead of duplicating.
        existing.push({ id: t.id, name, url: t.url, custom_item_id: TYPE_IDS[j.kind] });
        results.push({ name, action: "created", id: t.id, url: t.url, ...where });
      }
    } catch (e: any) {
      results.push({ name: j.kind, action: "failed", error: String(e.message || e), ...where });
    }
  }

  const main = cards[b.parentId];
  return json({ ok: results.every((r) => r.action !== "failed"), parent: { id: main.id, name: main.name, url: main.url }, results });
};

export const config = { path: "/api/cn/push" };
