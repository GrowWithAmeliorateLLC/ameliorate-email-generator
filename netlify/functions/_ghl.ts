// Shared helpers for the "Approve social" step on /kc and /cn.
// It schedules a ClickUp SOCIAL card straight into that studio's GoHighLevel Social Planner.
// No secrets live here. Netlify env vars:
//   SOCIAL_APPROVE_PASSCODE  — REQUIRED. The page is public, so nothing can be scheduled without it.
//   GHL_SOCIAL_<STUDIO>      — one GoHighLevel private integration token per studio (sub-account level), scopes:
//                              socialplanner/account.readonly, socialplanner/post.readonly, socialplanner/post.write
// To add a studio: add a row to STUDIOS (or CENTERS for Code Ninjas) and its token on Netlify.
import { createHash, timingSafeEqual } from "node:crypto";
import { env, json, TYPE_IDS } from "./_kc.js";

export interface SocialStudio {
  ghl: string;       // GoHighLevel location id
  tokenEnv: string;
  tz: string;
  owed: number;      // posts a month on the brand's menu
  fbOnlyOk?: boolean; // no Instagram connected: post to Facebook alone instead of stopping
  banned?: RegExp;   // words this studio never allows in a post
}

// Pilot, in alphabetical order (Amy, 12/22/2026). Only studios whose GoHighLevel socials are connected.
export const STUDIOS: Record<string, SocialStudio> = {
  bethesda: { ghl: "mxdmJRaZKM0sn83634Q3", tokenEnv: "GHL_SOCIAL_BETHESDA", tz: "America/New_York", owed: 12 },
  frederick: {
    ghl: "UFo195bUXNFzNlEqPywE", tokenEnv: "GHL_SOCIAL_FREDERICK", tz: "America/New_York", owed: 12,
    // Studio rule: no holidays, ever.
    banned: /\b(halloween|christmas|xmas|thanksgiving|santa|grinch|spooky|costumes?|easter|valentine'?s?|hanukkah|holidays?)\b/i,
  },
  // Added 12/30/2026 after the first real post went through. Each stays off until its key is on Netlify.
  "san-antonio": { ghl: "2rCe1x6vRsiwCCD84YqG", tokenEnv: "GHL_SOCIAL_SAN_ANTONIO", tz: "America/Chicago", owed: 12 },
  wixom: { ghl: "GAdteQ5HpsyYr1Ko5R4b", tokenEnv: "GHL_SOCIAL_WIXOM", tz: "America/Detroit", owed: 12 },
  woodbury: { ghl: "kGmleWHw3mQGMhRymDgL", tokenEnv: "GHL_SOCIAL_WOODBURY", tz: "America/Chicago", owed: 12 },
};

// Code Ninjas centers that get social from us (12/30/2026). Ids are the ones in _cn.ts. Each stays off until its key is on Netlify.
// Brookfield, Draper, Maple Ridge and Port Credit have no Instagram connected in GoHighLevel, so they post to Facebook alone.
export const CENTERS: Record<string, SocialStudio> = {
  AlisoViejo: { ghl: "GJ0BNp919OBIDJdBTICP", tokenEnv: "GHL_SOCIAL_CN_ALISO_VIEJO", tz: "America/Los_Angeles", owed: 12 },
  Barrhaven: { ghl: "t7wPgNLXStdY9WaaToQr", tokenEnv: "GHL_SOCIAL_CN_BARRHAVEN", tz: "America/Toronto", owed: 12 },
  BramptonWest: { ghl: "jtlQXTGPj4V3Y2UT4Sjb", tokenEnv: "GHL_SOCIAL_CN_BRAMPTON_WEST", tz: "America/Toronto", owed: 12 },
  Brookfield: { ghl: "6GkTte4XLqeutTlHbgwF", tokenEnv: "GHL_SOCIAL_CN_BROOKFIELD", tz: "America/Chicago", owed: 12, fbOnlyOk: true },
  Broomfield: { ghl: "c2axWWIN4Qv8nnSBM4lM", tokenEnv: "GHL_SOCIAL_CN_BROOMFIELD", tz: "America/Denver", owed: 12 },
  Burke: { ghl: "YTp8ic1FeOsD8bm3QmZj", tokenEnv: "GHL_SOCIAL_CN_BURKE", tz: "America/New_York", owed: 12 },
  Clairemont: { ghl: "gFf0vmvRNZXaIA5EkItB", tokenEnv: "GHL_SOCIAL_CN_CLAIREMONT", tz: "America/Los_Angeles", owed: 12 },
  Covington: { ghl: "hw5gIO824P855zChqJir", tokenEnv: "GHL_SOCIAL_CN_COVINGTON", tz: "America/Los_Angeles", owed: 12 },
  Draper: { ghl: "Vj0mJkg0APYW539KxQME", tokenEnv: "GHL_SOCIAL_CN_DRAPER", tz: "America/Denver", owed: 12, fbOnlyOk: true },
  ElSegundo: { ghl: "oB7ltVQOtWHt36rQHHkS", tokenEnv: "GHL_SOCIAL_CN_EL_SEGUNDO", tz: "America/Los_Angeles", owed: 12 },
  Glendale: { ghl: "QWOQ9O0Tg5Aif2uLR4Sy", tokenEnv: "GHL_SOCIAL_CN_GLENDALE", tz: "America/Phoenix", owed: 12 },
  Holladay: { ghl: "YgKcREPc1PndZPPksI6c", tokenEnv: "GHL_SOCIAL_CN_HOLLADAY", tz: "America/Denver", owed: 12 },
  LaderaRanch: { ghl: "AUb2zDC5OmHG29TVJgPz", tokenEnv: "GHL_SOCIAL_CN_LADERA_RANCH", tz: "America/Los_Angeles", owed: 12 },
  MapleRidge: { ghl: "FHwhPH33A7rW6YXfSrTc", tokenEnv: "GHL_SOCIAL_CN_MAPLE_RIDGE", tz: "America/Vancouver", owed: 12, fbOnlyOk: true },
  MiraMesa: { ghl: "ePKXD39Hm59S5h5tByUY", tokenEnv: "GHL_SOCIAL_CN_MIRA_MESA", tz: "America/Los_Angeles", owed: 12 },
  Newcastle: { ghl: "EhwEuSBxogrkRBNmILLU", tokenEnv: "GHL_SOCIAL_CN_NEWCASTLE", tz: "America/Los_Angeles", owed: 12 },
  NewportBeach: { ghl: "jmdPCDWDJDA4XrVs3jsW", tokenEnv: "GHL_SOCIAL_CN_NEWPORT_BEACH", tz: "America/Los_Angeles", owed: 12 },
  Oviedo: { ghl: "W8lorSeLZgUnsdGSu4Xe", tokenEnv: "GHL_SOCIAL_CN_OVIEDO", tz: "America/New_York", owed: 12 },
  PalosVerdes: { ghl: "nBjUvo0NAaFFb7Arv5bV", tokenEnv: "GHL_SOCIAL_CN_PALOS_VERDES", tz: "America/Los_Angeles", owed: 12 },
  PortCredit: { ghl: "LqB0lnJIYCOYB4lYkLKJ", tokenEnv: "GHL_SOCIAL_CN_PORT_CREDIT", tz: "America/Toronto", owed: 12, fbOnlyOk: true },
  Reno: { ghl: "RUO1FZ2eawHCc8Bgz7UT", tokenEnv: "GHL_SOCIAL_CN_RENO", tz: "America/Los_Angeles", owed: 12 },
  RichmondHill: { ghl: "VKk2lDR3SbeMBwRRlRxE", tokenEnv: "GHL_SOCIAL_CN_RICHMOND_HILL", tz: "America/Toronto", owed: 12 },
  TegaCay: { ghl: "q0vjW9ezeHk2NPCD1cco", tokenEnv: "GHL_SOCIAL_CN_TEGA_CAY", tz: "America/New_York", owed: 12 },
  Tucson: { ghl: "72dFXDfuqesXobs49awi", tokenEnv: "GHL_SOCIAL_CN_TUCSON", tz: "America/Phoenix", owed: 12 },
  WalthamNewton: { ghl: "ehrYXAk2z6obuRl315Ly", tokenEnv: "GHL_SOCIAL_CN_WALTHAM_NEWTON", tz: "America/New_York", owed: 12 },
  WaterfordLakes: { ghl: "qxVP4jEom3gQg9eY57Fp", tokenEnv: "GHL_SOCIAL_CN_WATERFORD_LAKES", tz: "America/New_York", owed: 12 },
  Westshore: { ghl: "AiVrHzWswqfDhJTENNII", tokenEnv: "GHL_SOCIAL_CN_WESTSHORE", tz: "America/Vancouver", owed: 12 },
};

const GHL_USER = "QnHQwwv5SqA2VDrgiIYt"; // Amy's GoHighLevel user id (who the post is credited to)

export const keyReady = (s?: SocialStudio) => !!(s && env(s.tokenEnv) && env("SOCIAL_APPROVE_PASSCODE"));
export const isSocial = (t: any) => Number(t?.custom_item_id) === TYPE_IDS.SOCIAL || /^SOCIALS?\b/i.test(String(t?.name || "").trim());

// Fails closed: no passcode on Netlify means the feature is off.
export function checkApprover(req: Request): Response | null {
  const want = env("SOCIAL_APPROVE_PASSCODE");
  if (!want) return json({ error: "Approve isn't set up on Netlify yet." }, 503);
  const h = (s: string) => createHash("sha256").update(s).digest();
  if (!timingSafeEqual(h(req.headers.get("x-approve-pass") || ""), h(want))) return json({ error: "Wrong approval passcode." }, 401);
  return null;
}

export class GhlError extends Error {
  status: number; // 0 = no answer (it may or may not have gone through)
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export async function ghl(s: SocialStudio, path: string, body?: unknown) {
  let res: Response, text = "";
  try {
    res = await fetch(`https://services.leadconnectorhq.com/social-media-posting/${s.ghl}${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${env(s.tokenEnv)}`, Version: "2021-07-28", Accept: "application/json", "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(12000),
    });
    text = await res.text();
  } catch { throw new GhlError("GoHighLevel didn't answer.", 0); }
  let j: any = null;
  try { j = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok) {
    const why = res.status === 401 || res.status === 403
      ? "GoHighLevel refused the key for this studio."
      : `GoHighLevel said ${res.status}: ${[j?.message].flat().filter(Boolean).join("; ") || text.slice(0, 200)}`;
    throw new GhlError(why, res.status);
  }
  return j;
}

// ---------- dates ----------
function offsetMs(tz: string, at: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
  }).formatToParts(at).map((x) => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}
// Studio-local "2027-01-12" + "10:00" -> UTC ms (null if that isn't a real date/time).
export function localToUtc(date: string, time: string, tz: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(`${date}T${time}`);
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 16) !== `${date}T${time}`) return null;
  return wall - offsetMs(tz, wall - offsetMs(tz, wall));
}
export const localDate = (ms: number, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
export const nextMonth = (ym: string) => { const [y, m] = ym.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };

// ---------- what's already out or scheduled ----------
export interface Planned { when: number; caption: string }
const COUNTS = new Set(["published", "scheduled", "in_progress", "in_review", "pending"]);
// One entry per post. GoHighLevel lists a published post once per network, all sharing a parentPostId.
export async function monthPosts(s: SocialStudio, ym: string): Promise<Planned[]> {
  const from = localToUtc(`${ym}-01`, "00:00", s.tz)!, to = localToUtc(`${nextMonth(ym)}-01`, "00:00", s.tz)!;
  const seen = new Map<string, Planned>();
  for (let skip = 0; skip < 500; skip += 100) {
    const j = await ghl(s, "/posts/list", {
      type: "all", skip: String(skip), limit: "100", includeUsers: "false",
      fromDate: new Date(from).toISOString(), toDate: new Date(to).toISOString(),
    });
    const posts = j?.results?.posts;
    if (!Array.isArray(posts)) throw new GhlError("GoHighLevel's post list came back in a shape we don't know.", 502);
    for (const p of posts) {
      const when = Date.parse(p.scheduleDate || p.publishedAt || p.displayDate || "");
      if (p.deleted || !COUNTS.has(p.status) || p.type === "story" || !(when >= from && when < to)) continue;
      seen.set(p.parentPostId || p._id, { when, caption: String(p.summary || "") });
    }
    if (posts.length < 100) break;
  }
  // Facebook and Instagram copies made separately don't share a parent: same minute + same opening words = one post.
  const once = new Map<string, Planned>();
  for (const p of seen.values()) {
    const key = `${Math.floor(p.when / 60e3)}|${p.caption.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "").slice(0, 40)}`;
    if (!once.has(key) || once.get(key)!.caption.length < p.caption.length) once.set(key, p);
  }
  return [...once.values()];
}
export const sameCaption = (a: string, b: string) => {
  const n = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return n(a) === n(b);
};

// The studio's Facebook page + Instagram, freshly read (the ids change when an account is reconnected).
export async function accounts(s: SocialStudio): Promise<{ ids: string[]; on: string }> {
  const list = (await ghl(s, "/accounts"))?.results?.accounts || [];
  const ids: string[] = [], names: string[] = [];
  for (const [platform, name] of [["facebook", "Facebook"], ["instagram", "Instagram"]]) {
    const a = list.filter((x: any) => x.platform === platform && !x.deleted && x.active !== false);
    if (!a.length && platform === "instagram" && s.fbOnlyOk) continue;
    if (!a.length) throw new GhlError(`This location's ${name} isn't connected in GoHighLevel.`, 409);
    if (a.length > 1) throw new GhlError(`This location has more than one ${name} account in GoHighLevel, so the app can't tell which to use.`, 409);
    if (a[0].isExpired) throw new GhlError(`This location's ${name} needs to be reconnected in GoHighLevel.`, 409);
    ids.push(a[0].id); names.push(name);
  }
  return { ids, on: names.join(" + ") };
}

// Image links on a SOCIAL card (public https JPG/PNG only).
export function mediaOf(content: string): { url: string; type: string }[] {
  const urls = [...new Set((content || "").match(/https:\/\/[^\s"'<>]+?\.(?:jpe?g|png)(?=$|[\s"'<>?,)])/gi) || [])];
  return urls.slice(0, 10).map((url) => ({ url, type: /\.png$/i.test(url) ? "image/png" : "image/jpeg" }));
}

export async function schedulePost(s: SocialStudio, accountIds: string[], caption: string, media: { url: string; type: string }[], when: number): Promise<string> {
  const j = await ghl(s, "/posts", {
    type: "post", status: "scheduled", userId: GHL_USER, accountIds, summary: caption, media,
    scheduleDate: new Date(when).toISOString().replace(/\.\d{3}Z$/, "Z"),
  });
  return String(j?.results?.post?._id || "");
}
