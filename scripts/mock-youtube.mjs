// Test-only stand-in for YouTube's Data API, returning made-up data.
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
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.searchParams.get('key') !== 'test-key-not-real') { res.writeHead(403); return res.end('{}'); }
  const send = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname.endsWith('/videos')) return send({ items: (u.searchParams.get('id') ?? '').split(',').filter(Boolean).map(video) });
  if (u.pathname.endsWith('/playlistItems')) return send({ items: posts.map((p) => ({ contentDetails: { videoId: p.id } })) });
  if (u.pathname.endsWith('/channels')) return send({ items: [{ id: CH, statistics: { subscriberCount: '48200' } }] });
  res.writeHead(404); res.end('{}');
}).listen(port, '0.0.0.0', () => console.log(`mock youtube on ${port}`));
