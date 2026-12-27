/** An invite link is just the app's address with #/invite/<code>; the friend signs in or creates an account there. */
export const inviteHash = (code: string) => `#/invite/${code}`;

/**
 * Older invite links carried a library connection after a ? in the hash (#/invite/<code>?c=...). It is no longer used:
 * this drops it from the address bar and history so only the invite code is read. True when the address changed.
 */
export function cleanInviteHash(): boolean {
  const m = /^#\/invite\/([^/?]+)\?/.exec(location.hash);
  if (!m) return false;
  history.replaceState(history.state, '', `${location.pathname}${location.search}#/invite/${m[1]}`);
  return true;
}
