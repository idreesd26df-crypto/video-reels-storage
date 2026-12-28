// Which account is signed in and which library saves go to, said the same way in the extension and the web app
// (0.8.4). People with two accounts (one Google, one email and password) each owning a library got confused when a
// save landed in the other account's library.

/** "Google" or "email" for how an account signs in (Supabase's app_metadata.provider); null when unknown. */
export function providerLabel(provider: string | null | undefined): string | null {
  if (!provider) return null;
  if (provider === 'google') return 'Google';
  if (provider === 'email') return 'email';
  return provider.charAt(0).toUpperCase() + provider.slice(1, 30);
}

/** The name to show for an account: its display name, else the part of its email before the @. */
export function accountName(a: { name?: string | null; email?: string | null }): string {
  return a.name?.trim() || a.email?.split('@')[0] || 'your account';
}

/** "Saving to yt viral · signed in as Sam Demo (Google)"; without a library, only who is signed in. */
export function savingLine(a: { libraryName?: string | null; name?: string | null; email?: string | null; provider?: string | null }): string {
  const how = providerLabel(a.provider);
  const who = `signed in as ${accountName(a)}${how ? ` (${how})` : ''}`;
  return a.libraryName ? `Saving to ${a.libraryName} · ${who}` : who.charAt(0).toUpperCase() + who.slice(1);
}
