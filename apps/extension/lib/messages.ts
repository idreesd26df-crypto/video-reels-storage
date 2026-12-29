import type { AiSettings, Breakdown, CreatorProfile, ProductSource, ProfileSnapshot, ReadResult, TagKind } from '@vl/core';
import type { BadgeMode } from './badge';
import type { QuickPatch } from './quick-tag';
import type { CoverSource } from './cover';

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
  | { type: 'load-joiner' }
  | { type: 'save-file'; url: string; name: string }
  | { type: 'save-link'; url: string; name: string }
  | { type: 'helper-ping' }
  | { type: 'helper-list' }
  | { type: 'helper-stop'; id: number }
  | { type: 'helper-get'; url: string; quality: number | null; folder: string; title?: string }
  | { type: 'job-here' }
  | { type: 'job-progress'; at: number; text: string }
  | { type: 'job-done'; at: number; ok: boolean; text: string }
  | { type: 'state' }
  | { type: 'sign-in'; email: string; password: string }
  | { type: 'sign-up'; email: string; password: string; displayName: string }
  | { type: 'sign-out'; switching?: boolean }
  | { type: 'discard-held' }
  | { type: 'google-available' }
  | { type: 'sign-in-google' }
  | { type: 'libraries' }
  | { type: 'create-library'; name: string }
  | { type: 'set-default-library'; library_id: string }
  | { type: 'current-library'; fresh?: boolean }
  | { type: 'video-brief'; video_id: string }
  | { type: 'library-extras'; library_id: string; fresh?: boolean }
  | { type: 'save'; request: SaveRequest }
  | { type: 'save-url'; url: string; library_id?: string }
  | { type: 'save-urls'; text: string; library_id?: string }
  | { type: 'recent' }
  | { type: 'dismiss-queued'; client_id: string }
  | { type: 'save-transcript'; video_id: string; transcript: string }
  | { type: 'save-cover'; video_id: string; cover: CoverSource }
  | { type: 'lookup'; platform: string; platform_id: string; fresh?: boolean }
  | { type: 'open-video'; video_id: string; url?: string; library_id?: string }
  | { type: 'read-page' }
  | { type: 'alerts' }
  | { type: 'mark-alerts-read'; ids: string[] }
  | { type: 'profile-snapshot'; snapshot: ProfileSnapshot }
  | { type: 'get-ai' }
  | { type: 'set-ai'; settings: AiSettings }
  | { type: 'set-web-app'; url: string }
  | { type: 'save-breakdown'; video_id: string; library_id: string; breakdown: Breakdown; provider: string }
  | { type: 'video-for-ai'; video_id: string }
  | { type: 'patch-video'; patch: QuickPatch }
  | { type: 'search'; q: string; library_id?: string }
  | { type: 'inbox-count' }
  | { type: 'account-status'; url: string }
  | { type: 'track-account'; url: string; library_id?: string }
  | { type: 'get-prefs' }
  | { type: 'set-prefs'; prefs: Partial<Prefs> }
  | { type: 'open-web'; path: string }
  | { type: 'save-product'; request: ProductSaveRequest }
  | { type: 'save-products'; request: ProductsSaveRequest }
  | { type: 'creator-info'; url: string }
  | { type: 'creator-send'; request: CreatorSendRequest }
  | { type: 'creator-check'; accountId: string };

/** 0.9.0: one video a creator's page has loaded, as the page showed it (unknown numbers are null, never 0). */
export interface CreatorItemIn {
  platform_id: string; caption?: string; published_at?: string; thumbnail_url?: string;
  views: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null;
}
/** What the Sort panel sends: the creator's totals and loaded videos (to Competitors), and which ones to save to the Inbox. */
export interface CreatorSendRequest {
  platform: 'tiktok' | 'instagram';
  handle: string;
  display_name?: string;
  /** 0.9.2: bio, picture, category and link, as the page showed them. */
  profile?: CreatorProfile;
  stats?: { followers: number | null; following: number | null; total_likes: number | null; video_count: number | null } | null;
  items: CreatorItemIn[];
  /** Videos to save to the Inbox (by their platform id). */
  save_ids?: string[];
  /** Track the creator in Competitors too. */
  track?: boolean;
  library_id?: string;
}
export type CreatorSendOutcome =
  | { ok: true; libraryName: string; accountId: string; videos: number; saved: number; already: number; tracked: boolean }
  | { ok: false; error: string };

/** A creator as the default library knows them (Competitors), for the Sort panel on YouTube channel pages and the popup. */
export interface CreatorInfo {
  platform: 'youtube' | 'tiktok' | 'instagram';
  handle: string;
  accountId: string | null;
  tracked: boolean;
  libraryName: string;
  lastError: string | null;
  /** Null when nothing is known yet (or YouTube numbers are older than 30 days). */
  stats: { followers: number | null; following: number | null; total_likes: number | null; video_count: number | null; total_views: number | null; source: string | null; checked_at: string | null } | null;
  videos: { id: string; platform_id: string; url: string; title: string | null; caption: string | null; published_at: string | null;
    views: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null; checked_at: string | null }[];
  /** Why there are no numbers (no database update yet, not tracked, …). */
  note?: string;
}

/** A product the page shows, to save in the default library (and link to the video on the page, saving it first if needed). */
/** One product as a page shows it (or as typed by hand), ready for save_product. */
export interface ProductInput { name: string; url: string | null; price_text?: string | null; price?: number | null; currency?: string | null; shop_name?: string | null }
export interface ProductSaveRequest {
  product: ProductInput;
  /** How it was read (TikTok, YouTube or Instagram page, a YouTube description, or typed by hand). */
  source?: ProductSource;
  /** The video on the page, saved first when it isn't in the library yet. */
  read?: ReadResult;
  video_id?: string;
  library_id?: string;
}

/** Several products ticked on one page: the video is saved (if needed) once, then each product is saved and linked. */
export interface ProductsSaveRequest {
  products: (ProductInput & { source?: ProductSource })[];
  read?: ReadResult;
  video_id?: string;
  library_id?: string;
}
export type ProductsOutcome =
  | { ok: true; libraryName: string; linked: boolean; note?: string; results: ({ ok: true; productId: string; created: boolean } | { ok: false; error: string })[] }
  | { ok: false; error: string };

export type ProductOutcome =
  | { ok: true; productId: string; created: boolean; linked: boolean; libraryName: string; note?: string }
  | { ok: false; error: string };

/** Settings kept on this computer only. */
export interface Prefs {
  /** What the toolbar icon's count shows. */
  badge: BadgeMode;
  /** The "+ Tag" panel on the page's Save button. */
  quickPanel: boolean;
  /** The "Track" button on creator profiles. */
  trackButton: boolean;
  /** "Save product" on TikTok videos and product pages that show a TikTok Shop product. */
  productButton?: boolean;
}

/** A creator profile link and whether the default library tracks it. */
export interface AccountStatus { platform: 'youtube' | 'tiktok' | 'instagram'; handle: string; accountId: string | null; tracked: boolean; lastError: string | null }

export type TrackOutcome =
  | { ok: true; accountId: string; platform: 'youtube' | 'tiktok' | 'instagram'; handle: string; libraryName: string; note?: string }
  | { ok: false; error: string };

export interface State {
  /** False when the library couldn't be reached on first start (offline, or the config server didn't answer). */
  configured: boolean;
  signedIn: boolean;
  email?: string;
  userId?: string;
  /** The name chosen in the web app, else the one from Google or sign-up. */
  displayName?: string;
  /** How the signed-in account signs in: "google" or "email" (0.8.4). */
  provider?: string;
  /** Signed out: who was signed in last and why (the sign-in screen says so). */
  lastAccount?: import('./account').LastAccount | null;
  defaultLibraryId?: string;
  webAppUrl?: string;
  /** pending and failed: this account's saves in the outbox; held: saves waiting for another account to sign in. */
  queue: { pending: number; failed: number; held?: number };
}

export type SaveOutcome =
  | { ok: true; status: 'saved'; libraryName: string; videoId: string; libraryId: string; canEdit: boolean; existed?: boolean }
  | { ok: true; status: 'queued'; libraryName: string; reason?: string }
  | { ok: false; error: string };

export type Reply<T> = { ok: true; data: T } | { ok: false; error: string };

/** A video already in the default library: shown on the page's Save button as "Saved by …". */
export interface KnownVideo { videoId: string; libraryId: string; libraryName: string; savedBy: string | null; savedAt: string; mine: boolean; title?: string | null }

/** One pasted link and what became of it. */
export interface LinkOutcome { url: string; outcome: SaveOutcome }

/** A recent save in the popup: waiting in this browser's outbox, refused, or in the library. */
export interface RecentItem {
  key: string;
  platform: 'youtube' | 'tiktok' | 'instagram';
  url: string;
  title: string | null;
  status: 'saved' | 'waiting' | 'failed';
  /** Why it's waiting or was refused. */
  detail?: string;
  /** Set once it's in the library (opens its page in the web app). */
  videoId?: string;
  libraryId?: string;
  libraryName?: string;
  at: string;
}
