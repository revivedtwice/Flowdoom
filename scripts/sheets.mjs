// Builds sprite sheets for V2: slices walls into strips and pre-rotates flat tiles.
// Ceilings are pre-mirrored because Flowlab's Flip block behaves weirdly on rotated sprites.
// Eraser frames are triangle masks that clip overflowing wall/flat corners.
import { spread } from './spread.mjs';
export const CELLS = 1024;
export const STRIPS = [128, 64, 32, 16, 8, 4, 2];

// per tile size: rotation steps per 90 deg, frame px size (f), inner tile px size (d)
export const TILES = {
  64: { turns: 32, f: 96, d: 64 },
  32: { turns: 32, f: 64, d: 44 },
  16: { turns: 32, f: 32, d: 22 },
  8: { turns: 8, f: 32, d: 22 },
};

// lighter preset with fewer angles for full-level builds
export const LEAN = {
  128: { turns: 16, f: 96, d: 64 },
  64: { turns: 16, f: 96, d: 64 },
  32: { turns: 16, f: 64, d: 44 },
  16: { turns: 16, f: 32, d: 22 },
  8: { turns: 8, f: 32, d: 22 },
};

// eraser triangle heights
export const CORNERS = [256, 128, 64, 32];

// slot budget for 1-unit wall strips by height (only high-priority textures get them)
const ONES = { 128: 14000, 32: 4000 };

// rotation steps for animated liquid flats
const LIQUID = { 128: 8, 64: 16, 32: 8, 16: 4 };
const wrap = (v, n) => ((Math.floor(v) % n) + n) % n;

// Plans every sprite frame a level needs (m = level, rows = stored wall row info, use = observed sizes or null for all)
export function plan(
  m,
  rows,
  wad,
  { classes = TILES, strips = STRIPS, use = null, sky = null, skies = null, things = null } = {}
) {
  // animated & masked walls can only substitute within the same texture
  const tied = new Set([...(m.turns?.walls ?? []).filter(Boolean).flat(), ...(m.masks ?? [])]);
  const ones = new Set();
  const stripsOf = t => {
    const l = use.walls[t] ?? [];
    const least = Math.min(32, ...l.filter(s => s > 1));
    return [...strips.filter(s => s >= (l.includes(1) ? 2 : least)), ...(ones.has(t) ? [1] : [])];
  };
  if (use && (m.turns || m.twins)) {
    // sync sizes & 1-unit counts across all frames of an animation / switch pair before selecting `ones`
    for (const g of [
      ...(m.turns?.walls ?? []).filter(Boolean),
      ...(m.twins ?? []).flatMap((q, t) => (q > t ? [[t, q]] : [])),
    ]) {
      const all = [...new Set(g.flatMap(t => use.walls[t] ?? []))];
      const max = Math.max(...g.map(q => use.ones[q] ?? 0));
      for (const t of g) {
        use.walls[t] = all;
        if (max > 0) use.ones[t] = max;
      }
    }
    for (const g of (m.turns?.flats ?? []).filter(Boolean))
      for (const k of [0, 1]) {
        const all = [...new Set(g.flatMap(f => use.flats[f * 2 + k] ?? []))];
        if (all.length) for (const f of g) use.flats[f * 2 + k] = all;
      }
  }
  if (use) {
    // prioritize textures that actually need 1-unit strips the most
    const high = t => (rows[t].r > 32 ? 128 : 32);
    const names = m.art.walls.map(n => wad.textures.get(n));
    const order = Object.entries(use.ones)
      .filter(([, n]) => n > 0)
      .map(([t, n]) => [+t, n / names[t].w])
      .sort((a, b) => b[1] - a[1]);
    const left = { ...ONES };
    for (const [t] of order) {
      const n = unique(m.art.walls[t], rows[t]);
      if (n <= (left[high(t)] ?? 0) && names[t].w <= 128) {
        left[high(t)] -= n;
        ones.add(t);
      }
    }
    // every frame in an animation/switch group has to agree on whether it gets 1-unit strips
    for (const g of [
      ...(m.turns?.walls ?? []).filter(Boolean),
      ...(m.twins ?? []).flatMap((q, t) => (q > t ? [[t, q]] : [])),
    ])
      if (!g.every(t => ones.has(t))) for (const t of g) ones.delete(t);
  }
  // noisy/organic walls (rock, moss) look fine in wider strips, saving slots for sharp textures
  const LINE = [
    [0.6, 16],
    [1.2, 4],
  ];
  const alone = t => {
    const l = Math.floor(rows[t]?.line ?? 0) / 100;
    return l && !m.masks?.has(t) ? LINE.find(([v]) => l < v)?.[1] ?? 1 : 1;
  };
  const least = rows.map((_, t) =>
    Math.min(
      alone(t),
      ...(m.turns?.walls[t] ?? []).map(alone),
      ...(m.twins ?? []).flatMap((q, p) => (q === t || p === t ? [alone(q), alone(p)] : []))
    )
  );
  // count distinct vertical columns in a wall texture
  function unique(name, r) {
    const t = wad.texture(name);
    const s = new Set();
    for (let x = 0; x < t.w; x++) {
      let k = '';
      for (let y = 0; y < r.r; y++) k += t.px[wrap(r.r0 + y, t.h) * t.w + x] + ',';
      s.add(k);
    }
    return s.size;
  }
  const types = [];
  const walls = [];
  const flats = [];
  const place = (group, w, h, frames) => {
    const cells = ((w / 32) * h) / 32;
    let t = types.find(
      t =>
        (t.group === 'erase') === (group === 'erase') &&
        t.w === w &&
        t.h === h &&
        (t.frames.length + frames.length) * cells <= CELLS
    );
    if (frames.length * cells > CELLS)
      throw new Error(`${group}: ${frames.length} frames of ${w} x ${h} don't fit in one type`);
    if (!t) types.push((t = { group, w, h, frames: [] }));
    t.frames.push(...frames);
    return [types.indexOf(t), t.frames.length - frames.length];
  };
  rows.forEach((r, t) => {
    if (!r) return;
    const name = m.art.walls[t];
    const { w } = wad.textures.get(name);
    const frames = [];
    const own = (use ? stripsOf(t) : strips).filter(s => s >= least[t]);
    for (const size of own)
      for (let u = 0; u < w; u += size)
        frames.push({
          kind: 'wall',
          name,
          u,
          size,
          r0: r.r0,
          ...(tied.has(t) && { fixed: true }),
          ...(m.twins?.[t] !== undefined && { twin: m.art.walls[m.twins[t]] }),
          ...(m.masks?.has(t) && { mask: r.h }),
        });
    walls[t] = [...place('wall', 32, r.r, frames), w, Math.min(...own), frames.length, own[0]];
  });
  // even indices = floors, odd = ceilings
  const turned = f => (f < 0 ? [f] : m.turns?.flats[f] ?? [f]);
  const used = [
    ...new Set(
      m.sectors.flatMap(s => [...turned(s.floorFlat).map(f => f * 2), ...turned(s.ceilFlat).map(f => f * 2 + 1)])
    ),
  ]
    .filter(f => f >= 0)
    .sort((a, b) => a - b);
  for (const [size, c] of Object.entries(classes)
    .map(([k, c]) => [+k, c])
    .sort((a, b) => b[0] - a[0]))
    for (const f of used) {
      // liquids don't have hard straight edges, so fewer angles look fine
      const liquid = m.turns?.flats.some(g => g?.includes(f >> 1));
      if (liquid && !(size in LIQUID)) continue;
      // skip sizes that never actually show up
      if (use && !liquid && !(use.flats[f]?.length ? use.flats[f].includes(size) : size === 64)) continue;
      const n = Math.max(1, 64 / size);
      const frames = [];
      const turns = liquid ? LIQUID[size] : c.turns;
      for (let v = 0; v < n; v++)
        for (let u = 0; u < n; u++)
          for (let t = 0; t < turns; t++)
            frames.push({
              kind: 'flat',
              name: m.art.flats[f >> 1],
              mirror: f & 1,
              u: u * size,
              v: v * size,
              size,
              psi: (t * Math.PI) / 2 / turns,
              d: c.d,
              ...(liquid && { fixed: true }),
            });
      (flats[f] ??= {})[size] = [...place('flat' + size, c.f, c.f, frames), c.d, c.f, turns, frames.length];
    }
  const skyAt = {};
  if (m.sectors.some(s => s.ceilFlat < 0))
    for (const name of skies ?? [sky].filter(Boolean)) {
      const { w } = wad.textures.get(name);
      const frames = [];
      for (let u = 0; u < w; u += 32) frames.push({ kind: 'wall', name, u, size: 32, r0: 0, sky: true });
      skyAt[name] = [...place('wall', 32, 128, frames), w];
    }
  const erase = [{ kind: 'erase', rows: 0 }];
  for (const r of CORNERS) for (let way = 0; way < 4; way++) erase.push({ kind: 'erase', rows: r, way });
  place('erase', 128, 256, erase);
  const pics = things && things.pics.map(p => ({ ...p, at: place('thing', p.w, p.h, [{ kind: 'thing', ...p }]) }));
  if (things) {
    const e = types.findIndex(t => t.group === 'erase');
    // keep erasers at the end of the type list
    types.push(...types.splice(e, 1));
    for (const p of pics) if (p.at[0] > e) p.at[0]--;
  }
  // average RGB tint across Doom's 32 COLORMAP light levels
  const tints = [
    ...m.art.walls.map(n => tintOf(wad, [wad.texture(n)])),
    ...m.art.flats.map(n => tintOf(wad, [wad.flat(n)])),
    ...(things?.kinds ?? []).map(l => tintOf(wad, l)),
  ].flat();
  return {
    types,
    walls,
    flats,
    sky: skyAt[sky] ?? null,
    skies: skyAt,
    lines: use?.lines,
    pics,
    look: things?.look,
    tints,
    turns: m.turns,
    counts: [m.art.walls.length, m.art.flats.length],
  };
}

// returns 32 packed RGB tint ratios (one per Doom light level)
export function tintOf(wad, pictures) {
  const pal = wad.lump('PLAYPAL');
  const dark = wad.lump('COLORMAP');
  const n = new Float64Array(256);
  const out = [];
  for (const t of pictures) for (const c of t.px) if (c >= 0) n[c]++;
  for (let s = 0; s < 32; s++) {
    let v = 0;
    for (let k = 2; k >= 0; k--) {
      let a = 0;
      let b = 0;
      for (let c = 0; c < 256; c++)
        if (n[c]) {
          a += n[c] * pal[c * 3 + k];
          b += n[c] * pal[dark[s * 256 + c] * 3 + k];
        }
      v = v * 1024 + Math.min(1023, Math.round(1000 * (a ? b / a : (32 - s) / 32)));
    }
    out.push(v);
  }
  return out;
}

// starting global frame index for each object type
const starts = types => {
  let n = 0;
  return types.map(t => (n += t.frames.length) - t.frames.length);
};

// Reassigns frames across object types via spread.mjs and deduplicates exact pixel matches.
// rep = replacement table from merge.mjs, whose = level index per view
export function spreadArt(art, views, wad, { rep = null, whose = null, ...o } = {}) {
  const first = new Map();
  const same = [];
  const sizes = [];
  const family = [];
  const erase = art.types.findIndex(t => t.group === 'erase');
  let n = 0;
  art.types.forEach((t, k) => {
    if (k === erase) {
      n += t.frames.length;
      return;
    }
    for (const f of t.frames) {
      if (rep && rep[n] !== n) {
        same[n] = -1;
        sizes[n] = null;
        n++;
        continue;
      }
      // fast FNV/djb2 hash to catch duplicate frames
      const px = paint(f, t.w, t.h, wad);
      let a = 2166136261;
      let b = 5381;
      for (let i = 0; i < px.length; i++) {
        a = Math.imul(a ^ px[i], 16777619);
        b = (Math.imul(b, 33) + px[i]) | 0;
      }
      const key = [t.w, t.h, a, b].join();
      if (!first.has(key)) first.set(key, n);
      same[n] = first.get(key);
      family[n] = f.name + (f.mirror ?? '');
      sizes[n] = same[n] === n ? size(t) : null;
      n++;
    }
  });
  if (rep) for (let i = 0; i < n; i++) if (same[i] === -1) same[i] = same[rep[i]];
  const own = views.map(v => {
    const c = new Map();
    for (let i = 0; i < v.length; i += 2) {
      const f = same[v[i]];
      if (f !== undefined) c.set(f, (c.get(f) ?? 0) + v[i + 1]);
    }
    return [...c].flat();
  });
  const room = {};
  for (const c of new Set(sizes.filter(Boolean))) {
    const [w, h] = c.split('x');
    room[c] = Math.floor((CELLS - 1) / ((w * h) / 1024));
  }
  // union-find so animated frames stay together in the same object type
  const root = Array.from({ length: n }, (_, i) => i);
  const find = i => {
    while (root[i] !== i) i = root[i];
    return i;
  };
  const at0 = starts(art.types);
  const tie = (p, q, count) => {
    for (let i = 0; i < count; i++) {
      const a = find(same[at0[p[0]] + p[1] + i]);
      const b = find(same[at0[q[0]] + q[1] + i]);
      if (a !== b && sizes[a] === sizes[b]) root[Math.max(a, b)] = Math.min(a, b);
    }
  };
  for (const g of art.turns?.walls.filter(Boolean) ?? [])
    for (const t of g.slice(1))
      if (art.walls[t] && art.walls[g[0]]) tie(art.walls[g[0]], art.walls[t], art.walls[t][4]);
  for (const g of art.turns?.flats.filter(Boolean) ?? [])
    for (const k of [0, 1])
      for (const f of g.slice(1))
        for (const [size, e] of Object.entries(art.flats[f * 2 + k] ?? {})) {
          const h = art.flats[g[0] * 2 + k]?.[size];
          if (h) tie(h, e, e[5]);
        }
  const head = root.map((_, i) => (same[i] === i ? find(i) : undefined));
  let levels = null;
  if (whose) {
    levels = Array(n).fill(0);
    own.forEach((v, k) => {
      for (let i = 0; i < v.length; i += 2) levels[v[i]] |= 1 << whose[k];
    });
  }
  const { of, types } = spread(own, sizes, room, { ...o, family, head, levels });
  const used = types.map(() => 0);
  const map = Array(n).fill(0);
  for (let i = 0; i < n; i++) if (sizes[i]) map[i] = of[i] * CELLS + used[of[i]]++;
  for (let i = 0; i < n; i++) if (same[i] !== undefined) map[i] = map[same[i]];
  return arrange(art, { map, sizes: types, ...(rep && { rep: [...rep] }) });
}

// apply the mapping returned by spreadArt()
export function arrange(art, spread) {
  if (!spread) return art;
  const types = spread.sizes.map(c => {
    const [w, h] = c.split('x').map(Number);
    return { group: 'spread', w, h, frames: [] };
  });
  const erase = art.types.find(t => t.group === 'erase');
  let n = 0;
  for (const t of art.types)
    for (const f of t.frames) {
      const v = spread.map[n++];
      const to = types[Math.floor(v / CELLS)];
      if (t !== erase && (!spread.rep || spread.rep[n - 1] === n - 1))
        to.frames[v % CELLS] ??= t.h < to.h ? { ...f, rows: t.h } : f;
    }
  if (n !== spread.map.length)
    throw new Error(`spread map has ${spread.map.length} frames but plan has ${n}, re-run spreadArt`);
  return {
    ...art,
    types: [...types, erase],
    walls: spread.rep ? soft(art, spread.rep) : art.walls,
    map: spread.map,
    first: starts(art.types),
    spread,
  };
}

// find the narrowest strip size per wall that wasn't mostly merged away (renderer tries not to go narrower)
function soft(art, rep) {
  const own = new Map();
  let n = 0;
  for (const t of art.types)
    for (const f of t.frames) {
      if (f.kind === 'wall' && !f.sky) {
        const k = own.get(f.name) ?? own.set(f.name, {}).get(f.name);
        const c = (k[f.size] ??= [0, 0]);
        c[1]++;
        if (rep[n] === n) c[0]++;
      }
      n++;
    }
  return art.walls.map(w => {
    if (!w) return w;
    const c = own.get(art.types[w[0]].frames[w[1]].name);
    let s = Math.max(w[3], 16);
    while (s > w[3] && c[s / 2] && c[s / 2][0] >= c[s / 2][1] * 0.8) s /= 2;
    return [...w.slice(0, 3), w[3] + s * 1024, ...w.slice(4)];
  });
}

const size = t => (t.w === 32 && t.h > 32 && t.h < 128 ? '32x128' : t.w + 'x' + t.h);

// rasterize a single frame to RGBA (fullbright; Flowlab's Colors block handles lighting)
export function paint(frame, w, h, wad) {
  const px = new Uint8Array(w * h * 4);
  const pal = wad.lump('PLAYPAL');
  const set = (x, y, c) => px.set([pal[c * 3], pal[c * 3 + 1], pal[c * 3 + 2], 255], (y * w + x) * 4);
  if (frame.kind === 'fill') {
    for (let i = 0; i < w * h; i++) px.set([...frame.rgb, 255], i * 4);
    return px;
  }
  if (frame.kind === 'wall') {
    const t = wad.texture(frame.name);
    for (let y = 0; y < Math.min(h, frame.rows ?? h); y++)
      for (let x = 0; x < w; x++) {
        const c = t.px[wrap(frame.r0 + y, t.h) * t.w + wrap(frame.u + ((x + 0.5) * frame.size) / w, t.w)];
        if (c >= 0 || !frame.mask) set(x, y, Math.max(0, c));
      }
  } else if (frame.kind === 'thing') {
    const p = frame.picture;
    for (let y = 0; y < p.h; y++)
      for (let x = 0; x < p.w; x++) {
        const c = p.px[y * p.w + x];
        if (c >= 0) set(x + frame.dx, y + frame.dy, c);
      }
  } else if (frame.kind === 'flat') {
    const t = wad.flat(frame.name).px;
    const c = Math.cos(frame.psi);
    const s = Math.sin(frame.psi);
    const edge = 0.5 + 1.5 / frame.d;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = (x + 0.5 - w / 2) / frame.d;
        const q = ((y + 0.5 - h / 2) / frame.d) * (frame.mirror ? -1 : 1);
        const u = p * c + q * s;
        const v = -p * s + q * c;
        if (Math.abs(u) <= edge && Math.abs(v) <= edge)
          set(x, y, t[wrap(-(frame.v + (v + 0.5) * frame.size), 64) * 64 + wrap(frame.u + (u + 0.5) * frame.size, 64)]);
      }
  } else
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        // way 0/1 = top solid, 2/3 = bottom solid; odd = horizontally flipped
        const { rows, way } = frame;
        const slope = (way & 1 ? 1 - (x + 0.5) / w : (x + 0.5) / w) * rows;
        const full = !rows || (way < 2 ? y + 0.5 < h - rows + slope : y + 0.5 > slope);
        if (full) px.set([255, 0, 255, 255], (y * w + x) * 4);
      }
  return px;
}

// adds a solid-color fallback type (avg RGB per wall/flat) for when a sprite pool runs out
export function withFill(art, wad, names) {
  const pal = wad.lump('PLAYPAL');
  const mean = px => {
    const s = [0, 0, 0];
    let n = 0;
    for (const c of px)
      if (c >= 0) {
        n++;
        for (let k = 0; k < 3; k++) s[k] += pal[c * 3 + k] ** 2;
      }
    return s.map(v => Math.round(Math.sqrt(v / Math.max(1, n))));
  };
  const list = [...new Set([...names.walls.map(n => 'w' + n), ...names.flats.map(n => 'f' + n)])];
  const frames = list.map(n => ({
    kind: 'fill',
    name: n.slice(1),
    rgb: mean((n[0] === 'w' ? wad.texture(n.slice(1)) : wad.flat(n.slice(1))).px),
    size: 32,
    u: 0,
    d: 32,
  }));
  const K = art.types.length - 1;
  if (frames.length >= CELLS) throw new Error('too many solid fill colors');
  return {
    ...art,
    types: [...art.types.slice(0, K), { group: 'fill', w: 32, h: 32, frames }, art.types[K]],
    fillNames: list,
    fill: fillFor({ fillNames: list }, K, names),
  };
}

// per-level lookup table into the solid-color fallback type
export const fillFor = ({ fillNames }, type, { walls, flats }) => [
  type,
  ...walls.map(n => fillNames.indexOf('w' + n)),
  ...flats.map(n => fillNames.indexOf('f' + n)),
];

// appends the sprite/texture tables onto pack.mjs's `lv` array (caps = sprite pool size per type)
export function tables(
  lv,
  { types, walls, flats, sky, map, lines, fill, pics, look, tints, counts, first = starts(types) },
  caps,
  { scale = 1, left = 0, top = 0, classes = TILES } = {}
) {
  lv[16] = Math.max(...Object.keys(classes).map(Number));
  if (sky) {
    lv[25] = 1;
    lv[26] = first[sky[0]] + sky[1];
    lv[27] = sky[2];
  }
  lv[17] = lv.length;
  for (let t = 0; t < walls.length; t++)
    lv.push(...(walls[t] ? [walls[t][5], first[walls[t][0]] + walls[t][1], walls[t][2], walls[t][3]] : [32, 0, 64, 2]));
  lv[18] = lv.length;
  for (let f = 0; f < flats.length; f++)
    for (const size of [128, 64, 32, 16, 8]) {
      const e = flats[f]?.[size];
      lv.push(...(e ? [0, first[e[0]] + e[1], ...e.slice(2, 5)] : [0, 0, 1, 1, 0]), 0, 0, 0);
    }
  lv[19] = lv.length;
  let start = 0;
  types.forEach((t, i) => {
    lv.push(start, caps[i], t.w, t.h);
    start += caps[i];
  });
  // packed as type * 1024 + frameIndex
  lv[31] = lv.length;
  if (map) for (const v of map) lv.push(v);
  else types.forEach((t, k) => t.frames.forEach((_, i) => lv.push(k * CELLS + i)));
  if (lines) {
    lv[32] = lv.length;
    for (const v of lines) lv.push(v);
  }
  if (fill) {
    lv[39] = lv.length;
    for (const v of fill) lv.push(v);
  }
  lv[35] = lv.length;
  // animations start on their base frame
  for (const n of counts) for (let i = 0; i < n; i++) lv.push(i);
  lv[34] = lv.length;
  for (const v of tints) lv.push(v);
  lv[38] = counts[0];
  if (pics) {
    lv[36] = lv.length;
    for (const p of pics) {
      const n = first[p.at[0]] + p.at[1];
      lv.push(
        map ? map[n] : p.at[0] * CELLS + p.at[1],
        p.w,
        p.h,
        p.ox,
        p.oy,
        p.left,
        p.right,
        p.top,
        p.bottom,
        counts[0] + counts[1] + p.kind2
      );
    }
    lv[40] = lv.length;
    for (const l of look) lv.push(...l);
  }
  lv[20] = start;
  lv[21] = types.length - 1;
  lv[22] = scale;
  lv[23] = left;
  lv[24] = top;
  return start;
}
