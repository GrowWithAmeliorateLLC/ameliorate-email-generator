// POST /api/kc/approve { loc, taskId, date, time, caption, overLimit? }
// Schedules one ClickUp SOCIAL card to the studio's Facebook + Instagram in GoHighLevel, then marks the card scheduled. See _social.ts.
import { LOCATIONS } from "./_kc.js";
import { STUDIOS } from "./_ghl.js";
import { approveHandler } from "./_social.js";

export default approveHandler({ name: "KC", word: "studio", studios: STUDIOS, locations: LOCATIONS });

export const config = { path: "/api/kc/approve" };
