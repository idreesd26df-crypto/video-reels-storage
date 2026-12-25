// Test-only stand-in for YouTube's Data API and Instagram's Graph API (Business Discovery), returning made-up data.
import http from 'node:http';
const port = Number(process.env.PORT ?? 8787);
const CH = 'UCmadeup0000000000000000';
// Tracked channel: 6 ordinary posts and one far above them
const posts = Array.from({ length: 7 }, (_, i) => ({ id: `trk${String(i).padStart(5, '0')}xx`, views: i === 6 ? 9000 : 1000 + i, day: i + 1 }));
const video = (id) => {
  const p = posts.find((x) => x.id === id);
  return { id, snippet: { title: p ? `Made-up tracked post ${p.day}` : 'Made-up API title', description: 'Made-up API description',
    publishedAt: p ? `2026-12-${String(p.day).padStart(2, '0')}T10:00:00Z` : '2026-12-01T10:00:00Z',
    channelId: CH, channelTitle: 'Made Up Channel', thumbnails: { high: { url: 'https://example.com/api-thumb.jpg' } } },
    statistics: { viewCount: String(p ? p.views : 424242), likeCount: '4242', commentCount: '42' },
    contentDetails: { duration: p ? 'PT40S' : 'PT10M40S' } };
};
// Instagram: one Business/Creator account with 6 ordinary Reels, one far above them, and a photo
const igPosts = Array.from({ length: 7 }, (_, i) => ({ id: `1790000000000000${i}`, media_type: 'VIDEO', media_product_type: 'REELS',
  permalink: `https://www.instagram.com/reel/Cdemo${i}reel/`, timestamp: `2026-12-${String(i + 10).padStart(2, '0')}T10:00:00+0000`,
  caption: `Made-up reel ${i + 1}`, view_count: i === 6 ? 50000 : 5000 + i * 10, like_count: 200 + i, comments_count: 5 }));
igPosts.push({ id: '17900000000000099', media_type: 'IMAGE', media_product_type: 'FEED', permalink: 'https://www.instagram.com/p/Cphoto1/', timestamp: '2026-12-09T10:00:00+0000', like_count: 50 });

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (o, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname.startsWith('/graph/')) {
    if (u.searchParams.get('access_token') !== 'test-ig-token-not-real') return send({ error: { code: 190, message: 'Invalid OAuth access token.' } }, 400);
    const name = (u.searchParams.get('fields') ?? '').match(/business_discovery\.username\(([^)]+)\)/)?.[1];
    if (name !== 'madeup.reels') return send({ error: { code: 110, message: 'Invalid user id' } }, 400);
    return send({ business_discovery: { username: 'madeup.reels', name: 'Made Up Reels', followers_count: 7300, media_count: 8, media: { data: [...igPosts].reverse() } }, id: '17841400000000001' });
  }
  if (u.searchParams.get('key') !== 'test-key-not-real') { res.writeHead(403); return res.end('{}'); }
  if (u.pathname.endsWith('/videos')) return send({ items: (u.searchParams.get('id') ?? '').split(',').filter(Boolean).map(video) });
  if (u.pathname.endsWith('/playlistItems')) return send({ items: posts.map((p) => ({ contentDetails: { videoId: p.id } })) });
  if (u.pathname.endsWith('/channels')) {
    const h = u.searchParams.get('forHandle');
    if (h && h.replace(/^@/, '') !== 'madeupchannel') return send({ items: [] });
    return send({ items: [{ id: CH, snippet: { title: 'Made Up Channel' }, statistics: { subscriberCount: '48200' } }] });
  }
  res.writeHead(404); res.end('{}');
}).listen(port, '0.0.0.0', () => console.log(`mock youtube on ${port}`));
