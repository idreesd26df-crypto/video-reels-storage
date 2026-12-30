import { z } from 'zod';

export const PLATFORMS = ['youtube', 'tiktok', 'instagram', 'douyin', 'kuaishou', 'xiaohongshu', 'bilibili', 'weibo', 'facebook', 'x', 'pinterest', 'snapchat', 'likee'] as const;
export const TAG_KINDS = ['hook', 'format', 'product', 'custom'] as const;
export type Platform = (typeof PLATFORMS)[number];
/** The sites whose creator numbers can be read (by the official APIs, or by the extension on an open profile). */
export const hasNumbers = (p: Platform): p is 'youtube' | 'tiktok' | 'instagram' => p === 'youtube' || p === 'tiktok' || p === 'instagram';
export type TagKind = (typeof TAG_KINDS)[number];

const count = z.number().int().nonnegative().optional();
const httpUrl = z.string().url().max(2048).refine((u) => /^https?:\/\//i.test(u), 'must be http(s)');

export const TagSchema = z.object({
  kind: z.enum(TAG_KINDS),
  name: z.string().trim().min(1).max(60),
});

export const SavePayloadSchema = z.object({
  client_id: z.string().uuid(),
  library_id: z.string().uuid(),
  folder_id: z.string().uuid().optional(),
  platform: z.enum(PLATFORMS),
  platform_id: z.string().min(1).max(100),
  format: z.enum(['long', 'short']),
  url: httpUrl,
  title: z.string().max(500).optional(),
  caption: z.string().max(5000).optional(),
  notes: z.string().max(5000).optional(),
  published_at: z.string().max(40).optional(),
  thumbnail_url: httpUrl.optional(),
  author_handle: z.string().max(100).optional(),
  stats: z.object({ views: count, likes: count, comments: count, shares: count }).optional(),
  tags: z.array(TagSchema).max(30).optional(),
  unread_fields: z.array(z.string()).optional(),
});

export type SavePayload = z.infer<typeof SavePayloadSchema>;

/** What a page reader returns: everything except the choices the member makes. */
export type ReadResult = Omit<SavePayload, 'client_id' | 'library_id' | 'folder_id' | 'tags' | 'notes'>;

export interface PageReader {
  platform: Platform;
  matches(url: URL): boolean;
  /** Must never throw. Fields it can't read go in unread_fields. */
  read(doc: Document, url: URL): ReadResult;
}
