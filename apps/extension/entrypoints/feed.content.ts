// 0.9.0: reads the video lists TikTok and Instagram fetch for an open profile, as they arrive (likes, comments, shares,
// saves, dates). Runs in the page's own world from the start of the page, so it sees the first list too. It only looks:
// no request of its own, no repeat, no scrolling, no reload. See lib/feed-hook.ts.
import { installFeedHook } from '../lib/feed-hook';

export default defineContentScript({
  matches: ['https://www.tiktok.com/*', 'https://www.instagram.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    try { installFeedHook(window as unknown as Parameters<typeof installFeedHook>[0]); } catch { /* never disturb the page */ }
  },
});
