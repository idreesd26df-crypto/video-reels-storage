// 0.10.0: joins Instagram's separate picture and sound files into one MP4, without re-encoding, in the tab itself. Put
// into the page only when such a file is downloaded (see 'load-joiner' in background.ts), so pages don't load it.
import { BlobSource, BufferTarget, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, Input, MP4, Mp4OutputFormat, Output } from 'mediabunny';

export async function joinMp4(picture: Blob, sound: Blob): Promise<Blob> {
  const open = (b: Blob) => new Input({ source: new BlobSource(b), formats: [MP4] });
  const v = await open(picture).getPrimaryVideoTrack(), a = await open(sound).getPrimaryAudioTrack();
  if (!v?.codec || !a?.codec) throw new Error('No picture or sound in the file');
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const vOut = new EncodedVideoPacketSource(v.codec), aOut = new EncodedAudioPacketSource(a.codec);
  output.addVideoTrack(vOut); output.addAudioTrack(aOut);
  await output.start();
  const vMeta = { decoderConfig: (await v.getDecoderConfig()) ?? undefined }, aMeta = { decoderConfig: (await a.getDecoderConfig()) ?? undefined };
  const copy = async <P,>(packets: AsyncIterable<P>, add: (p: P, first: boolean) => Promise<void>, close: () => void) => {
    let first = true;
    for await (const p of packets) { await add(p, first); first = false; }
    close();
  };
  await Promise.all([
    copy(new EncodedPacketSink(v).packets(), (p, first) => vOut.add(p, first ? vMeta : undefined), () => vOut.close()),
    copy(new EncodedPacketSink(a).packets(), (p, first) => aOut.add(p, first ? aMeta : undefined), () => aOut.close()),
  ]);
  await output.finalize();
  return new Blob([target.buffer!], { type: 'video/mp4' });
}

export default defineUnlistedScript(() => { (globalThis as { __vlJoin?: typeof joinMp4 }).__vlJoin = joinMp4; });
