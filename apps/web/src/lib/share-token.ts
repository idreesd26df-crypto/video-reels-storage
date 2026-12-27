/** True for a share link token as the server makes them (vls_ and 48 hex digits). */
export const isShareToken = (t: string | undefined): t is string => !!t && /^vls_[0-9a-f]{48}$/.test(t);
