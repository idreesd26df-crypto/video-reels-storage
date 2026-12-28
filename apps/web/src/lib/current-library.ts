// Which library the app shows. One current library is shared by the web app, the extension and the phone: it is kept
// in the account (profiles.default_library_id), so a switch here is followed by the others.
import type { Library } from './model';

/**
 * The library to switch to for a video link: the one the link names, else the one the video was found in, when it is
 * one of the member's libraries and not the one already shown. Null: stay.
 */
export function libraryForVideo(o: { named?: string | null; found?: string | null; libraries: Pick<Library, 'id'>[]; current: string | null }): string | null {
  for (const id of [o.named, o.found]) {
    if (id && o.libraries.some((l) => l.id === id)) return id === o.current ? null : id;
  }
  return null;
}

/** The library the app opens with: the account's current one, else the one this browser showed last, else the first. */
export function startLibrary(o: { account: string | null | undefined; stored: string | null | undefined; libraries: Pick<Library, 'id'>[] }): string {
  for (const id of [o.account, o.stored]) if (id && o.libraries.some((l) => l.id === id)) return id;
  return o.libraries[0]?.id ?? '';
}
