// GET /api/cn/social?loc=… — the center's SOCIAL cards waiting for approval, plus how many posts are already
// out or scheduled in GoHighLevel each month vs. what the center is owed. See _social.ts.
import { CN_LOCATIONS } from "./_cn.js";
import { CENTERS } from "./_ghl.js";
import { queueHandler } from "./_social.js";

export default queueHandler({ name: "CN", word: "center", studios: CENTERS, locations: CN_LOCATIONS });

export const config = { path: "/api/cn/social" };
