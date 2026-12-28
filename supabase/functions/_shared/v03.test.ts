import { describe, it, expect } from 'vitest';
import { channelLookup, parseChannel, igDiscoveryUrl, parseIgDiscovery, igErrorMessage } from './enrich';

describe('channelLookup', () => {
  it('picks the right YouTube filter', () => {
    expect(channelLookup('@madeup.channel')).toEqual({ forHandle: '@madeup.channel' });
    expect(channelLookup('user:MadeUpOld')).toEqual({ forUsername: 'MadeUpOld' });
    expect(channelLookup('UCmadeup0000000000000000')).toEqual({ id: 'UCmadeup0000000000000000' });
    expect(channelLookup('@a')).toBeNull();
    expect(channelLookup('hello world')).toBeNull();
  });
  it('reads a channel answer and refuses odd IDs', () => {
    expect(parseChannel({ items: [{ id: 'UCmadeup0000000000000000', snippet: { title: 'Made Up' }, statistics: { subscriberCount: '1200' } }] }))
      .toEqual({ id: 'UCmadeup0000000000000000', title: 'Made Up', subscribers: 1200 });
    expect(parseChannel({ items: [] })).toBeNull();
    expect(parseChannel({ items: [{ id: 'not-a-channel' }] })).toBeNull();
  });
});

describe('Instagram Business Discovery', () => {
  it('builds the request and refuses odd usernames', () => {
    const u = igDiscoveryUrl('https://graph.facebook.com/v27.0', '17841400000000000', 'made.up_creator', 25)!;
    expect(u.startsWith('https://graph.facebook.com/v27.0/17841400000000000?fields=')).toBe(true);
    expect(decodeURIComponent(u)).toContain('business_discovery.username(made.up_creator){username,name,biography,website,profile_picture_url,followers_count,media_count,media.limit(25){');
    expect(u).not.toContain('access_token');
    expect(igDiscoveryUrl('https://graph.facebook.com/v27.0', '17841400000000000', 'x){evil}', 25)).toBeNull();
    expect(igDiscoveryUrl('https://graph.facebook.com/v27.0', 'abc', 'ok', 25)).toBeNull();
  });
  it('keeps video posts, uses the Reel code as the ID, and reads views', () => {
    const p = parseIgDiscovery({ business_discovery: { username: 'made.up_creator', name: 'Made Up', followers_count: 5100, media: { data: [
      { id: '1', media_type: 'VIDEO', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/CmadeUp123/', view_count: 4000, like_count: 300, comments_count: 12, timestamp: '2026-12-20T10:00:00+0000', caption: 'made-up' },
      { id: '2', media_type: 'IMAGE', media_product_type: 'FEED', permalink: 'https://www.instagram.com/p/CimageOnly/' },
      { id: '3', media_type: 'VIDEO', permalink: 'javascript:alert(1)' },
    ] } } })!;
    expect(p.followers).toBe(5100);
    expect(p.posts).toEqual([{ platform_id: 'CmadeUp123', url: 'https://www.instagram.com/reel/CmadeUp123/', caption: 'made-up', published_at: '2026-12-20T10:00:00+0000', views: 4000, likes: 300, comments: 12 }]);
  });
  it('explains common errors', () => {
    expect(igErrorMessage({ error: { code: 190, message: 'x' } }, 400)).toMatch(/token/);
    expect(igErrorMessage({ error: { code: 110, message: 'Invalid user id' } }, 400)).toMatch(/Business or Creator/);
    expect(igErrorMessage({ error: { code: 4, message: 'x' } }, 400)).toMatch(/rate limit/);
  });
});
