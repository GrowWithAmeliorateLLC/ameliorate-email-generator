// POST /api/cn/approve { loc, taskId, date, time, caption, overLimit? }
// Schedules one ClickUp SOCIAL card to the center's Facebook + Instagram in GoHighLevel, then marks the card scheduled. See _social.ts.
import { CN_LOCATIONS } from "./_cn.js";
import { CENTERS } from "./_ghl.js";
import { approveHandler } from "./_social.js";

export default approveHandler({ name: "CN", word: "center", studios: CENTERS, locations: CN_LOCATIONS });

export const config = { path: "/api/cn/approve" };
