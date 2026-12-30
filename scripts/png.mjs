// Tiny zero-dependency RGBA PNG writer (needs Node 22.2+ for zlib.crc32)
import fs from 'node:fs';
import zlib from 'node:zlib';

function chunk(name, data) {
  const b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length);
  b.write(name, 4, 'latin1');
  data.copy(b, 8);
  b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + data.length)), 8 + data.length);
  return b;
}

export function writePng(file, w, h, px) {
  // filter byte 0 (None) at the start of each scanline
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(px.buffer, px.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  head[8] = 8; // 8-bit depth
  head[9] = 6; // RGBA
  const start = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const pixels = zlib.deflateSync(raw, { level: 9 });
  fs.writeFileSync(
    file,
    Buffer.concat([start, chunk('IHDR', head), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))])
  );
}
