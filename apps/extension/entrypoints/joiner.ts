// Puts lib/join.ts into the page only when a file needs it (see 'load-joiner' in background.ts).
import { joinMp4 } from '../lib/join';

export default defineUnlistedScript(() => { (globalThis as { __vlJoin?: typeof joinMp4 }).__vlJoin = joinMp4; });
