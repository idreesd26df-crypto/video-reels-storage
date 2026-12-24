import type { ReadResult, TagKind } from '@vl/core';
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
}

export type Msg =
  | { type: 'state' }
  | { type: 'configure'; config: Config }
  | { type: 'sign-in'; email: string; password: string }
  | { type: 'sign-up'; email: string; password: string; displayName: string }
  | { type: 'sign-out' }
  | { type: 'libraries' }
  | { type: 'create-library'; name: string }
  | { type: 'set-default-library'; library_id: string }
  | { type: 'library-extras'; library_id: string }
  | { type: 'save'; request: SaveRequest }
  | { type: 'read-page' };

export interface State {
  configured: boolean;
  signedIn: boolean;
  email?: string;
  defaultLibraryId?: string;
  webAppUrl?: string;
  queue: { pending: number; failed: number };
}

export type SaveOutcome =
  | { ok: true; status: 'saved'; libraryName: string; videoId: string }
  | { ok: true; status: 'queued'; libraryName: string }
  | { ok: false; error: string };

export type Reply<T> = { ok: true; data: T } | { ok: false; error: string };
