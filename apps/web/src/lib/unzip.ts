// Reads text files out of a .zip (the data downloads from TikTok and Instagram) with the browser's own
// DecompressionStream, so nothing extra is downloaded and the file never leaves the device.

export interface ZipText { name: string; text: string }

export async function readZipTexts(buf: ArrayBuffer, wanted = /\.(json|txt|html?)$/i, maxBytes = 200 * 1024 * 1024): Promise<ZipText[]> {
  const v = new DataView(buf); const bytes = new Uint8Array(buf);
  // End of central directory: the last 22+ bytes, signature 0x06054b50
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This file is not a zip');
  const count = v.getUint16(eocd + 10, true); let p = v.getUint32(eocd + 16, true);
  const out: ZipText[] = []; let total = 0;
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('The zip looks damaged');
    const method = v.getUint16(p + 10, true); const csize = v.getUint32(p + 20, true); const usize = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true); const extraLen = v.getUint16(p + 30, true); const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || !wanted.test(name)) continue;
    total += usize; if (total > maxBytes) throw new Error('The download is too large to read here');
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + csize);
    let raw: Uint8Array;
    if (method === 0) raw = data;
    else if (method === 8) raw = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else continue;
    out.push({ name, text: new TextDecoder().decode(raw) });
  }
  return out;
}
