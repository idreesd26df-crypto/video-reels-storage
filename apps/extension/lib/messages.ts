import type { AiSettings, Breakdown, ProfileSnapshot, ReadResult, TagKind } from '@vl/core';
import type { Config } from './config';

export interface Library { id: string; name: string; role: 'owner' | 'editor' | 'viewer' }
export interface Folder { id: string; name: string; parent_id: string | null }
export interface Tag { id: string; kind: TagKind; name: string }

export interface SaveRequest {
  read: ReadResult;
  library_id?: string;
  folder_id?: string;
  notes?: string;
  tags?: { kind: TagKind; name: string }[];
  /** YouTube captions read from the page, saved with the video for AI breakdowns. */
  transcript?: string;
}

export interface AlertItem {
  id: string; ratio: number; created_at: string; library_id: string; libraryName: string;
  video: { id: string; platform: 'youtube' | 'tiktok' | 'instagram'; format: 'long' | 'short'; url: string; title: string | null; caption: string | null; thumbnail_url: string | null; handle: string | null } | null;
}

export type Msg =
  | { type: 'state' }
  | { type: 'configure'; config: Config }
  | { type: 'sign-in'; email: string; password: string }
  | { type: 'sign-up'; email: string; password: string; displayName: string }
  | { type: 'sign-out' }
  | { type: 'google-available' }
  | { type: 'sign-in-google' }
  | { type: 'libraries' }
  | { type: 'create-library'; name: string }
  | { type: 'set-default-library'; library_id: string }
  | { type: 'library-extras'; library_id: string }
  | { type: 'save'; request: SaveRequest }
  | { type: 'read-page' }
  | { type: 'alerts' }
  | { type: 'mark-alerts-read'; ids: string[] }
  | { type: 'profile-snapshot'; snapshot: ProfileSnapshot }
  | { type: 'get-ai' }
  | { type: 'set-ai'; settings: AiSettings }
  | { type: 'set-web-app'; url: string }
  | { type: 'disconnect' }
  | { type: 'use-other-library' }
  | { type: 'use-built-in' }
  | { type: 'save-breakdown'; video_id: string; library_id: string; breakdown: Breakdown; provider: string }
  | { type: 'video-for-ai'; video_id: string };

export interface State {
  configured: boolean;
  /** This build has a library it connects to by itself. */
  builtIn?: boolean;
  /** The person chose to connect to a different library by hand. */
  manual?: boolean;
  /** Connecting to the built-in library by itself didn't work (offline, or the config server didn't answer). */
  autoFailed?: boolean;
  signedIn: boolean;
  email?: string;
  defaultLibraryId?: string;
  webAppUrl?: string;
  queue: { pending: number; failed: number };
}

export type SaveOutcome =
  | { ok: true; status: 'saved'; libraryName: string; videoId: string; libraryId: string; canEdit: boolean }
  | { ok: true; status: 'queued'; libraryName: string }
  | { ok: false; error: string };

export type Reply<T> = { ok: true; data: T } | { ok: false; error: string };
