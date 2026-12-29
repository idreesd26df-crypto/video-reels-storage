// 0.16.0: downloads a video from any site's page, in the page itself, after you press Download in the popup. Put into the
// page only then. A plain file goes to Chrome's own downloads; a stream (HLS) is put together into one MP4 without
// re-encoding. Copy-protected and live streams are left alone.
import { BufferTarget, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, HLS_FORMATS, Input, Mp4OutputFormat, Output, UrlSource, type EncodedPacket } from 'mediabunny';
import { fileAddress, lines, type AnyFile } from '../lib/any-video';
import { fetchFile, saveBlob } from '../lib/download';
import { joinMp4 } from '../lib/join';

export interface AnyRequest { files: AnyFile[]; quality: number | null; folder: string; name: string }
const VIDEO = /^(video\/|application\/octet-stream|binary\/octet-stream|application\/mp4)/;
const LOCKED = 'This video is copy-protected, so it can’t be downloaded.', LIVE = 'This is a live stream. It can be downloaded once it has ended.', MAX = 1_500_000_000;
type Say = (text: string) => void;

/** One stream as an MP4: the best picture that isn't above the quality, with its sound. */
export async function fetchStream(url: string, quality: number | null, say: Say, stopped: () => boolean, fetcher: typeof fetch = fetch): Promise<{ blob: Blob; lines: number }> {
  let no = '';
  const look: typeof fetch = async (u, init) => {
    const at = fileAddress(typeof u === 'string' ? u : u instanceof URL ? u.href : u.url);
    if (no || !at || stopped()) throw new Error(no || 'Stopped');
    const res = await fetcher(at, { ...init, headers: u instanceof Request ? u.headers : init?.headers, credentials: 'omit' });
    if (/\.m3u8$/i.test(new URL(at).pathname) || /mpegurl/i.test(res.headers.get('content-type') ?? '')) {
      const t = await res.text();
      if (/#EXT-X-(SESSION-)?KEY:(?!.*METHOD=NONE)/.test(t)) no = LOCKED;
      else if (/#EXTINF/.test(t) && !/#EXT-X-ENDLIST/.test(t)) no = LIVE;
      if (no || !res.ok) throw new Error(no || 'Refused');
      // Handed on whole: for a compressed list the library would stop at the compressed length
      return new Response(new TextEncoder().encode(t));
    }
    return res;
  };
  const input = new Input({ formats: HLS_FORMATS, source: new UrlSource(url, { fetchFn: look, parallelism: 4, getRetryDelay: (n) => (no || stopped() || n >= 5 ? null : 0.5 * 2 ** n), handleUnhandledError: () => undefined }) });
  try {
    const all = await Promise.all((await input.getVideoTracks()).map(async (t) => { const [w, h] = await Promise.all([t.getDisplayWidth(), t.getDisplayHeight()]); return { t, n: Math.min(w, h), rate: (await t.getBitrate().catch(() => null)) ?? 0 }; }));
    all.sort((a, b) => b.n - a.n || b.rate - a.rate);
    const pick = all.find((x) => !quality || x.n <= quality) ?? all.at(-1);
    if (!pick) throw new Error('No picture in this stream');
    const v = pick.t, a = await input.getPrimaryAudioTrack({ filter: (t) => t.canBePairedWith(v) });
    const vCodec = await v.getCodec(), aCodec = a && (await a.getCodec());
    if (!vCodec || (a && !aCodec)) throw new Error('This video is in a format that can’t be saved');
    const target = new BufferTarget(), output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const vOut = new EncodedVideoPacketSource(vCodec), aOut = aCodec ? new EncodedAudioPacketSource(aCodec) : null;
    output.addVideoTrack(vOut); if (aOut) output.addAudioTrack(aOut);
    await output.start();
    const vSink = new EncodedPacketSink(v), aSink = a && new EncodedPacketSink(a);
    const [v0, a0, length] = await Promise.all([vSink.getFirstPacket(), aSink?.getFirstPacket(), v.getDurationFromMetadata().catch(() => null)]);
    const zero = Math.min(v0?.timestamp ?? 0, a0?.timestamp ?? Infinity);
    let bytes = 0;
    const copy = async (packets: AsyncIterable<EncodedPacket>, add: (p: EncodedPacket, first: boolean) => Promise<void>, close: () => void, main: boolean) => {
      let first = true, end = 0;
      for await (const p of packets) {
        if (stopped()) throw new Error('Stopped');
        bytes += p.byteLength; if (bytes > MAX) throw new Error('This file is too large');
        // Sound pieces of neighbouring segments may overlap by a hair, which an MP4 doesn't allow
        const at = Math.max(main ? 0 : end, p.timestamp - zero); end = at + p.duration;
        await add(p.clone({ timestamp: at }), first); first = false;
        if (main) say(length ? `${Math.min(99, Math.round(((p.timestamp - zero) / length) * 100))}% · ${Math.round(bytes / 1e6)} MB` : `${Math.round(bytes / 1e6)} MB`);
      }
      close();
    };
    const vMeta = { decoderConfig: (await v.getDecoderConfig()) ?? undefined }, aMeta = { decoderConfig: (a && (await a.getDecoderConfig())) ?? undefined };
    await Promise.all([
      copy(vSink.packets(), (p, first) => vOut.add(p, first ? vMeta : undefined), () => vOut.close(), true),
      aSink && aOut ? copy(aSink.packets(), (p, first) => aOut.add(p, first ? aMeta : undefined), () => aOut.close(), false) : null,
    ]);
    await output.finalize();
    return { blob: new Blob([target.buffer!], { type: 'video/mp4' }), lines: pick.n };
  } catch (e) { throw no ? new Error(no) : e; } finally { input.dispose(); }
}

/** A small line in the corner of the page, so you can close the popup. */
function corner(onStop: () => void) {
  const host = document.createElement('div'); host.dataset.vlAnywhere = '';
  host.style.cssText = 'all:initial;position:fixed;right:20px;bottom:20px;z-index:2147483647';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<style>div{display:flex;gap:12px;align-items:center;max-width:340px;background:#17171f;color:#fff;border:1px solid #3a3a46;border-radius:14px;padding:10px 12px 10px 16px;font:500 13px/1.4 system-ui,sans-serif;box-shadow:0 6px 24px #0006}button{all:unset;cursor:pointer;padding:4px 10px;border-radius:8px;background:#2c2c38;font-weight:600}button:focus-visible{outline:2px solid #a78bfa}</style><div role="status"><span></span><button type="button">Stop</button></div>';
  const line = root.querySelector('span')!, b = root.querySelector('button')!;
  let over = false;
  b.onclick = () => { if (over) host.remove(); else onStop(); };
  document.documentElement.append(host);
  return { say: (t: string) => { line.textContent = t; }, end: (t: string, keep: boolean) => { over = true; line.textContent = t; b.textContent = 'Close'; if (!keep) setTimeout(() => host.remove(), 12000); } };
}

const ask = async (msg: object): Promise<void> => { const r = (await chrome.runtime.sendMessage(msg)) as { ok: boolean; error?: string } | undefined; if (!r?.ok) throw new Error(r?.error ?? 'The extension did not answer. Reload the page.'); };

export async function grab(req: AnyRequest): Promise<void> {
  let stop = false; const ui = corner(() => { stop = true; ui.say('Stopping…'); });
  const path = (n: number, ext = 'mp4') => `${req.folder}/${req.name}${n ? `-${n}p` : ''}.${ext}`;
  const where = req.folder.split('/').join(' › ');
  const keep = async (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    try { await ask({ type: 'save-file', url, name }); } catch (e) { if ((e as Error).message === 'Canceled') throw e; saveBlob(document, blob, name.split('/').pop()!); }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  let failed: unknown = null;
  ui.say('Starting the download…');
  for (const f of req.files) {
    if (stop) break;
    try {
      if (f.kind === 'hls') {
        const got = await fetchStream(f.url, req.quality, (t) => { if (!stop) ui.say(`Downloading ${t}`); }, () => stop);
        ui.say('Saving…'); await keep(got.blob, path(got.lines));
        return ui.end(`Downloaded in ${got.lines}p, in Downloads › ${where}`, false);
      }
      const n = lines(f), ext = /\.webm$/i.test(new URL(f.url).pathname) ? 'webm' : 'mp4';
      if (!f.audio) {
        try { await ask({ type: 'save-link', url: f.url, name: path(n, ext) }); return ui.end(`${n ? `${n}p: ` : ''}Chrome is downloading it to Downloads › ${where}`, false); } catch (e) { if ((e as Error).message === 'Canceled') throw e; }
      }
      // Chrome alone was refused: the page may fetch it, as its player does
      const show = (b: number, all: number) => { if (!stop) ui.say(`Downloading ${all ? `${Math.round((b / all) * 100)}% · ` : ''}${Math.round(b / 1e6)} MB`); };
      const [pic, sound] = await Promise.all([fetchFile(f.url, fetch, VIDEO, show, () => stop), f.audio ? fetchFile(f.audio, fetch, /^(audio|video)\/|octet-stream/, () => undefined, () => stop) : null]);
      if (stop) break;
      await keep(sound ? await joinMp4(pic, sound) : pic, path(n, ext));
      return ui.end(`Downloaded${n ? ` in ${n}p` : ''}, in Downloads › ${where}`, false);
    } catch (e) { const m = (e as Error).message; if (m === LOCKED || m === LIVE || m === 'Canceled') { failed = e; break; } failed ??= e; }
  }
  const m = failed instanceof Error ? failed.message : '';
  ui.end(stop ? 'Stopped.' : m === 'Canceled' ? 'Canceled.' : /^This /.test(m) ? m : 'This site didn’t let the video be downloaded. Play it for a few seconds and try again.', !stop);
}

export default defineUnlistedScript(() => { (globalThis as { __vlGrab?: typeof grab }).__vlGrab = grab; });
