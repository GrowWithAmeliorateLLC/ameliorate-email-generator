// GET /api/kc/social?loc=… — the studio's SOCIAL cards waiting for approval, plus how many posts are already
// out or scheduled in GoHighLevel each month vs. what the studio is owed. See _social.ts.
import { LOCATIONS } from "./_kc.js";
import { STUDIOS } from "./_ghl.js";
import { queueHandler } from "./_social.js";

export default queueHandler({ name: "KC", word: "studio", studios: STUDIOS, locations: LOCATIONS });

export const config = { path: "/api/kc/social" };
