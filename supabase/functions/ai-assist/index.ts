// "Make my version" scripts and UGC creator briefs from a saved video, with the free Gemini key saved on the server.
// Runs with the member's login: they only get answers for videos they can see. Each person has a daily limit.
import { buildPrompt, cleanInput, parseJsonAnswer, readBrief, readScript, type AssistKind } from '../_shared/ai-assist.ts';
import { AI_BUSY, askGemini } from '../_shared/gemini.ts';
import { Rest } from '../_shared/rest.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'login required' }, 401);
  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) return json({ error: 'No Gemini key on the server (README step 9)' }, 503);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad JSON' }, 400); }
  const kind: AssistKind | null = body?.kind === 'script' || body?.kind === 'brief' ? body.kind : null;
  if (!kind) return json({ error: 'kind must be script or brief' }, 400);
  if (typeof body.videoId !== 'string' || !UUID.test(body.videoId)) return json({ error: 'videoId must be a UUID' }, 400);
  const input = cleanInput(body.input);

  const db = new Rest(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, auth, 8000);
  let video: any;
  try {
    [video] = await db.select('videos', `id=eq.${body.videoId}&select=platform,format,title,caption,transcript,` +
      'breakdowns(hook,structure,cta,why_it_worked),video_tags(tags(kind,name)),video_stats(views,taken_at)' +
      '&video_stats.order=taken_at.desc&video_stats.limit=3');
  } catch (e) { return json({ error: (e as Error).message }, 502); }
  if (!video) return json({ error: 'not found' }, 404);
  const bd = Array.isArray(video.breakdowns) ? video.breakdowns[0] : video.breakdowns;
  if (!video.title && !video.caption && !video.transcript && !bd?.hook) {
    return json({ error: 'This video has no title, caption or breakdown yet. Press Refresh details first.' }, 422);
  }

  // Count the request against today's limit before spending the shared key
  let left: number;
  try { left = await db.rpc('take_ai_quota', { what: kind }); }
  catch (e) { return json({ error: (e as Error).message }, (e as { code?: string }).code === 'VL429' ? 429 : 502); }

  const prompt = buildPrompt(kind, {
    platform: video.platform, format: video.format, title: video.title, caption: video.caption, transcript: video.transcript,
    hook: bd?.hook, structure: bd?.structure, cta: bd?.cta, why: bd?.why_it_worked,
    tags: (video.video_tags ?? []).flatMap((t: any) => (t.tags ? [`${t.tags.kind}: ${t.tags.name}`] : [])),
    views: (video.video_stats ?? []).find((s: any) => s.views != null)?.views ?? null,
  }, input);
  const answer = await askGemini(prompt, { key, model: Deno.env.get('GEMINI_MODEL'), base: Deno.env.get('GEMINI_API_BASE'), temperature: 0.8 });
  if (!answer.text) return json({ error: answer.note ?? 'No answer', code: answer.code }, answer.code === AI_BUSY ? 503 : 502);
  const parsed = parseJsonAnswer(answer.text);
  const result = kind === 'script' ? readScript(parsed) : readBrief(parsed);
  if (!result) return json({ error: 'The AI answer could not be read; try again' }, 502);
  return json({ result, left });
});
