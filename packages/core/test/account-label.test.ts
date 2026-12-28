// 0.8.4: the signed-in account and the library saves go to, said together. Made-up names and emails only.
import { describe, expect, it } from 'vitest';
import { accountName, providerLabel, savingLine } from '../src/index';

describe('which account, which library', () => {
  it('names how an account signs in', () => {
    expect(providerLabel('google')).toBe('Google');
    expect(providerLabel('email')).toBe('email');
    expect(providerLabel('github')).toBe('Github');
    expect(providerLabel(undefined)).toBeNull();
  });
  it('says the library and the account together', () => {
    expect(savingLine({ libraryName: 'yt viral', name: 'Sam Demo', email: 'sam@example.com', provider: 'google' })).toBe('Saving to yt viral · signed in as Sam Demo (Google)');
    expect(savingLine({ libraryName: 'viral', name: null, email: 'made.up@example.com', provider: 'email' })).toBe('Saving to viral · signed in as made.up (email)');
    expect(savingLine({ libraryName: null, name: 'Sam Demo', email: null })).toBe('Signed in as Sam Demo');
    expect(accountName({})).toBe('your account');
  });
});
