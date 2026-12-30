// Basic Doom WAD reader: maps, patches, composite wall textures, flats, sprites, and SFX.
import fs from 'node:fs';

const TRANSPARENT = -1;
export const nameAt = (data, at) =>
  data
    .toString('latin1', at, at + 8)
    .replace(/\0.*$/s, '')
    .toUpperCase();

// map lumps always appear right after the map marker (E1M1, MAP01, etc.)
const MAP_PARTS = new Set([
  'THINGS',
  'LINEDEFS',
  'SIDEDEFS',
  'VERTEXES',
  'SEGS',
  'SSECTORS',
  'NODES',
  'SECTORS',
  'REJECT',
  'BLOCKMAP',
  'BEHAVIOR',
  'SCRIPTS',
  'TEXTMAP',
  'ZNODES',
  'DIALOGUE',
  'ENDMAP',
  'LEAFS',
  'LIGHTS',
  'MACROS',
]);

export function open(file) {
  const data = fs.readFileSync(file);
  const kind = data.toString('latin1', 0, 4);
  if (kind !== 'IWAD' && kind !== 'PWAD') throw new Error(`${file} isn't a WAD file.`);
  const count = data.readInt32LE(4);
  const table = data.readInt32LE(8);
  const dir = Array.from({ length: count }, (_, i) => {
    const at = table + 16 * i;
    return { name: nameAt(data, at + 8), at: data.readInt32LE(at), size: data.readInt32LE(at + 4) };
  });
  const index = new Map(dir.map(l => [l.name, l]));
  const bytes = l => data.subarray(l.at, l.at + l.size);

  const lump = name => {
    if (!index.has(name)) throw new Error('no lump ' + name);
    return bytes(index.get(name));
  };

  // list all map markers in the WAD
  const maps = () =>
    dir.filter((l, i) => !MAP_PARTS.has(l.name) && ['THINGS', 'TEXTMAP'].includes(dir[i + 1]?.name)).map(l => l.name);

  // grab all lumps belonging to one map: { THINGS, LINEDEFS, ... }
  const map = name => {
    const at = dir.findLastIndex((l, i) => l.name === name && ['THINGS', 'TEXTMAP'].includes(dir[i + 1]?.name));
    if (at < 0)
      throw new Error(`There is no map ${name} in the file. It has: ${maps().join(', ') || 'no maps at all'}.`);
    const parts = {};
    for (let i = at + 1; MAP_PARTS.has(dir[i]?.name) && !(dir[i].name in parts); i++)
      parts[dir[i].name] = bytes(dir[i]);
    return parts;
  };

  // decode a Doom column-post patch into palette indices (-1 = transparent)
  const patch = name => {
    const d = lump(name);
    const w = d.readInt16LE(0);
    const h = d.readInt16LE(2);
    const px = new Int16Array(w * h).fill(TRANSPARENT);
    for (let x = 0; x < w; x++) {
      let at = d.readInt32LE(8 + 4 * x);
      let top = -1;
      while (at < d.length && d[at] !== 255) {
        // tall patches (>255 px) use relative topdelta offsets
        top = d[at] <= top ? top + d[at] : d[at];
        const length = d[at + 1];
        for (let i = 0; i < length; i++) if (top + i < h) px[(top + i) * w + x] = d[at + 3 + i];
        at += length + 4;
      }
    }
    return { w, h, left: d.readInt16LE(4), top: d.readInt16LE(6), px };
  };

  // parse TEXTURE1/TEXTURE2 definitions -> { w, h, parts: [[x, y, patchName]] }
  const readTextures = () => {
    const textures = new Map();
    if (!index.has('PNAMES')) return textures;
    const list = lump('PNAMES');
    const names = Array.from({ length: list.readInt32LE(0) }, (_, i) => nameAt(list, 4 + 8 * i));
    for (const t of ['TEXTURE1', 'TEXTURE2']) {
      if (!index.has(t)) continue;
      const d = lump(t);
      for (let i = 0; i < d.readInt32LE(0); i++) {
        const at = d.readInt32LE(4 + 4 * i);
        const parts = [];
        for (let k = 0; k < d.readInt16LE(at + 20); k++) {
          const p = at + 22 + 10 * k;
          parts.push([d.readInt16LE(p), d.readInt16LE(p + 2), names[d.readInt16LE(p + 4)]]);
        }
        textures.set(nameAt(d, at), { w: d.readInt16LE(at + 12), h: d.readInt16LE(at + 14), parts });
      }
    }
    return textures;
  };
  const textures = readTextures();

  const texture = name => {
    const t = textures.get(name);
    if (!t) throw new Error('no texture ' + name);
    const px = new Int16Array(t.w * t.h).fill(TRANSPARENT);
    for (const [left, top, part] of t.parts) {
      const p = patch(part);
      for (let y = 0; y < p.h; y++)
        for (let x = 0; x < p.w; x++) {
          const X = x + left;
          const Y = y + top;
          const v = p.px[y * p.w + x];
          if (v !== TRANSPARENT && X >= 0 && Y >= 0 && X < t.w && Y < t.h) px[Y * t.w + X] = v;
        }
    }
    return { w: t.w, h: t.h, left: 0, top: 0, px };
  };

  // flats are raw 64x64 palette indices
  const flat = name => ({ w: 64, h: 64, left: 0, top: 0, px: Int16Array.from(lump(name)) });

  const mirrored = p => {
    const px = new Int16Array(p.px.length);
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) px[y * p.w + x] = p.px[y * p.w + p.w - 1 - x];
    return { ...p, px, left: p.w - p.left };
  };

  // fetch a sprite frame for rotation 1..8 (handles Doom's mirrored two-rotation lumps)
  const sprite = (name, frame, side) => {
    for (const l of dir) {
      if (!l.name.startsWith(name) || l.name.length < 6) continue;
      const [frame1, side1, frame2, side2] = l.name.slice(4);
      if (frame1 === frame && (side1 === '0' || +side1 === side)) return patch(l.name);
      if (frame2 === frame && +side2 === side) return mirrored(patch(l.name));
    }
    throw new Error(`no sprite ${name}${frame}${side}`);
  };

  // DMX sound lump -> sample rate + 8-bit unsigned PCM
  const sound = name => {
    const d = lump('DS' + name);
    // strip the 16-byte DMX pad at both ends
    const rate = d.readUInt16LE(2);
    const length = d.readUInt32LE(4);
    return { rate, data: d.subarray(8 + 16, 8 + length - 16) };
  };

  const palette = index.has('PLAYPAL') ? lump('PLAYPAL') : Buffer.alloc(768);
  const color = i => [palette[i * 3], palette[i * 3 + 1], palette[i * 3 + 2]];

  return { dir, lump, maps, map, patch, texture, textures, flat, sprite, sound, color };
}
