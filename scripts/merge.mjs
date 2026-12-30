// Deduplicates similar wall strips / flat tiles across levels so everything fits in Flowlab's sprite budget.
// Drops the least-noticeable frames first until we're under the cell cap.
const NEAREST = 40;
const LEAST = 0.02;
const wrap = (v, n) => ((Math.floor(v) % n) + n) % n;

// art = output from sheets.mjs plan(), area = screen-area weight per frame,
// clear(name, isWall) = 0..1 visibility penalty, cells = budget in 32x32 cells.
// Returns { rep: replacement frame index for each frame, cells, moved: fraction of screen area replaced }
export function merge(art, wad, area, clear, cells) {
  const frames = art.types.flatMap(t => t.frames.map(f => ({ f, h: t.h, cost: (t.w * t.h) / 1024 })));
  const N = frames.length;
  const turns = together(art);
  area = Float64Array.from(area);
  twins(frames, area);
  for (const l of turns.values()) {
    frames[l[0]].cost *= l.length;
    for (const i of l.slice(1)) {
      area[l[0]] += area[i];
      frames[i].cost = 0;
      frames[i].follows = true;
    }
  }
  const { groups, squareOf } = squares(frames, turns, wad, clear);
  // only frames with the same dimensions and rotation can stand in for each other
  const by = new Map();
  frames.forEach((x, i) => {
    if (x.set) {
      let m = by.get(x.set);
      if (!m) by.set(x.set, (m = new Map()));
      m.set(squareOf[i], i);
    }
  });
  const rep = Int32Array.from({ length: N }, (_, i) => i);
  const kept = new Uint8Array(N).fill(1);
  // users = frames currently mapped to this one; was = cached visual distance to its current rep
  const users = new Map();
  const was = new Float64Array(N);
  const nearest = (i, without = -1) => {
    const m = by.get(frames[i].set);
    const me = groups.get(frames[i].group)[squareOf[i]];
    for (const [d, j] of me.near) {
      const f = m.get(j);
      if (f !== undefined && f !== without && f !== i && kept[f]) return [d, f];
    }
    return [1e5, -1];
  };
  const loss = i => {
    const [d, f] = nearest(i);
    if (f < 0) return 1e15;
    let s = (area[i] + LEAST) * d;
    for (const u of users.get(i) ?? []) {
      const [e, g] = nearest(u, i);
      if (g < 0) return 1e15;
      s += (area[u] + LEAST) * (e - was[u]);
    }
    return s;
  };
  let left = 0;
  const heap = new Heap();
  frames.forEach((x, i) => {
    left += x.f.kind === 'erase' ? 0 : x.cost;
    if (x.set) heap.push([loss(i) / x.cost, i]);
  });
  while (left > cells && heap.list.length) {
    const [v, i] = heap.pop();
    if (!kept[i]) continue;
    const l = loss(i);
    const now = l / frames[i].cost;
    // cost went up since it was queued, push back with the updated value
    if (now > v * 1.0001 + 1e-9) {
      if (l < 1e14) heap.push([now, i]);
      continue;
    }
    if (l >= 1e14) continue;
    kept[i] = 0;
    left -= frames[i].cost;
    const move = [i, ...(users.get(i) ?? [])];
    users.delete(i);
    for (const u of move) {
      const [d, g] = nearest(u, i);
      rep[u] = g;
      was[u] = d;
      if (!users.has(g)) users.set(g, []);
      users.get(g).push(u);
    }
  }
  spreadOut(frames, rep, i => {
    const m = by.get(frames[i].set);
    return groups
      .get(frames[i].group)
      [squareOf[i]].near.map(([d, j]) => [d, m.get(j)])
      .filter(([, f]) => f !== undefined && f !== i && kept[f]);
  });
  for (const l of turns.values())
    if (rep[l[0]] !== l[0])
      turns.get(rep[l[0]]).forEach((j, k) => {
        rep[l[k]] = j;
      });
  let moved = 0;
  let all = 0;
  for (let i = 0; i < N; i++)
    if (area[i] < 1e12) {
      all += area[i];
      if (rep[i] !== i) moved += area[i];
    }
  return { rep: [...rep], cells: left, moved: all ? moved / all : 0 };
}

// avoid repeating the exact same replacement strip right next to itself on a wall if a close runner-up exists
function spreadOut(frames, rep, choices) {
  const rows = new Map();
  frames.forEach((x, i) => {
    if (!x.set || x.f.kind !== 'wall') return;
    const k = [x.f.name, x.f.size, x.f.r0, x.h].join('|');
    if (!rows.has(k)) rows.set(k, []);
    rows.get(k).push(i);
  });
  for (const l of rows.values()) {
    l.sort((a, b) => frames[a].f.u - frames[b].f.u);
    const n = l.length;
    if (n < 4) continue;
    l.forEach((i, k) => {
      if (rep[i] === i) return;
      const beside = new Set([-3, -2, -1, 1, 2, 3].map(d => rep[l[(k + d + n) % n]]));
      if (!beside.has(rep[i])) return;
      const all = choices(i);
      const other = all.find(([, f]) => !beside.has(f));
      if (other && other[0] <= all[0][0] * 2 + 4) rep[i] = other[1];
    });
  }
}

// boost switch textures (3x weight) so players can actually spot them, and keep their wide strips intact
function twins(frames, area) {
  const key = (n, f, h) => [n, f.u, f.size, f.r0, h].join('|');
  const at = new Map();
  frames.forEach(({ f, h }, i) => {
    if (f.twin) at.set(key(f.name, f, h), i);
  });
  const seen = new Map(
    [...at.values()].map(i => [
      i,
      Math.max(area[i], area[at.get(key(frames[i].f.twin, frames[i].f, frames[i].h))] ?? 0),
    ])
  );
  for (const [i, v] of seen) area[i] = frames[i].f.size >= 16 ? 1e12 : v * 3;
}

// group animated texture/flat frames so they get merged as a unit
function together(art) {
  const at0 = [];
  const out = new Map();
  let n = 0;
  for (const t of art.types) {
    at0.push(n);
    n += t.frames.length;
  }
  const go = blocks => {
    for (let i = 0; i < blocks[0][1]; i++) {
      const l = blocks.filter(([, count]) => count === blocks[0][1]).map(([a]) => a + i);
      if (l.length > 1 && !out.has(l[0])) out.set(l[0], l);
    }
  };
  const done = new Set();
  const once = l => {
    const k = l.join();
    if (l.length < 2 || done.has(k)) return false;
    done.add(k);
    return true;
  };
  for (const g of art.turns?.walls.filter(Boolean) ?? []) {
    const l = [...new Set(g)].filter(t => art.walls[t]).sort((a, b) => a - b);
    if (once(l)) go(l.map(t => [at0[art.walls[t][0]] + art.walls[t][1], art.walls[t][4]]));
  }
  for (const g of art.turns?.flats.filter(Boolean) ?? [])
    for (const k of [0, 1]) {
      const l = [...new Set(g)]
        .sort((a, b) => a - b)
        .map(f => f * 2 + k)
        .filter(f => art.flats[f]);
      if (once(l.map(f => 'f' + f)))
        for (const size of Object.keys(art.flats[l[0]]))
          go(
            l
              .map(f => art.flats[f][size])
              .filter(Boolean)
              .map(e => [at0[e[0]] + e[1], e[5]])
          );
    }
  return out;
}

// build feature vectors for each unique frame and precompute its nearest visual neighbors
function squares(frames, turns, wad, clear) {
  const pal = wad.lump('PLAYPAL');
  const found = new Map();
  const groups = new Map();
  const squareOf = new Int32Array(frames.length).fill(-1);
  frames.forEach((x, i) => {
    const { f, h } = x;
    if (!['wall', 'flat'].includes(f.kind) || f.sky || x.follows) return;
    const all = turns.get(i);
    const own = f.fixed ? f.name + ' ' : '';
    const wall = f.kind === 'wall';
    const key =
      own + (wall ? `w${f.name}|${f.u}|${f.size}|${f.r0}|${h}` : `f${f.name}|${f.u}|${f.v}|${f.size}|${f.mirror}`);
    const group = own + (wall ? `w${f.size}x${h}` : `f${f.size}m${f.mirror}`);
    let p = found.get(key);
    if (!p) {
      if (!groups.has(group)) groups.set(group, []);
      const l = groups.get(group);
      p = square(f, h, wall, wad, pal);
      if (all) {
        const parts = all.map(j => square(frames[j].f, h, wall, wad, pal));
        for (const k of ['smooth', 'rough', 'low']) p[k] = Float32Array.from(parts.flatMap(q => [...q[k]]));
      }
      p.clear = clear(f.name, wall);
      p.twin = f.twin;
      p.i = l.length;
      l.push(p);
      found.set(key, p);
    }
    squareOf[i] = p.i;
    x.group = group;
    x.set = group + (wall ? '' : '|' + Math.round(f.psi * 1000));
  });
  for (const l of groups.values()) for (const p of l) p.near = closest(p, l);
  return { groups, squareOf };
}

// computes a blurred RGB copy, per-8x8 roughness, and a downsampled fingerprint for fast prefiltering
function square(f, h, wall, wad, pal) {
  const w = f.size;
  const H = wall ? h : f.size;
  const v = new Uint8Array(w * H * 3);
  const t = wall ? wad.texture(f.name) : { w: 64, h: 64, px: wad.flat(f.name).px };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < w; x++) {
      const c0 =
        t.px[
          wall ? wrap(f.r0 + y, t.h) * t.w + wrap(f.u + x, t.w) : wrap(-(f.v + y + 0.5), 64) * 64 + wrap(f.u + x, 64)
        ];
      const c = Math.max(0, c0) * 3;
      // give transparent pixels bright green so they never look similar to opaque pixels
      for (let k = 0; k < 3; k++) v[(y * w + x) * 3 + k] = f.mask && c0 < 0 ? (k % 2) * 255 : pal[c + k];
    }
  const [bw, bh] = wall ? [Math.min(2, w), Math.min(16, H)] : [4, 4];
  const low = new Float32Array(bw * bh * 3 + 1);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < w; x++)
      for (let k = 0; k < 3; k++)
        low[(Math.floor((y * bh) / H) * bw + Math.floor((x * bw) / w)) * 3 + k] +=
          v[(y * w + x) * 3 + k] / ((w * H) / bw / bh);
  const cols = Math.ceil(w / 8);
  const smooth = new Uint8Array(v.length);
  const rough = new Float32Array(cols * Math.ceil(H / 8));
  const count = new Float32Array(rough.length);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < w; x++)
      for (let k = 0; k < 3; k++) {
        let c = 0;
        let m = 0;
        for (let b = -1; b < 2; b++)
          for (let a = -1; a < 2; a++) {
            const X = x + a;
            const Y = y + b;
            if (X < 0 || Y < 0 || X >= w || Y >= H) continue;
            c += v[(Y * w + X) * 3 + k];
            m++;
          }
        const at = Math.floor(y / 8) * cols + Math.floor(x / 8);
        const e = v[(y * w + x) * 3 + k] - c / m;
        smooth[(y * w + x) * 3 + k] = c / m;
        rough[at] += e * e;
        count[at]++;
      }
  let sum = 0;
  for (let b = 0; b < rough.length; b++) {
    rough[b] = Math.sqrt(rough[b] / count[b]);
    sum += rough[b] / rough.length;
  }
  low[low.length - 1] = sum * 3;
  return { name: f.name, wall, size: f.size, smooth, rough, low };
}

const apart = (a, b) => {
  let d = 0;
  for (let k = 0; k < a.length; k++) {
    const e = a[k] - b[k];
    d += e * e;
  }
  return d;
};

function closest(p, list) {
  const wall = p.wall;
  let best = list
    .filter(q => q !== p)
    .map(q => [apart(p.low, q.low), q])
    .sort((a, b) => a[0] - b[0])
    .slice(0, 60)
    .map(b => b[1]);
  // always consider other strips from the same source texture
  best = [...new Set([...best, ...list.filter(q => q !== p && q.name === p.name)])].filter(q => q.name !== p.twin);
  // wide strips carry signs/doors where mismatches stand out immediately, so penalize them harder
  return best
    .map(q => {
      const d = (3 * apart(p.smooth, q.smooth)) / p.smooth.length + apart(p.rough, q.rough) / p.rough.length;
      return [
        (q.name === p.name ? d * p.clear : d * 2 + 20) * (wall ? (p.size >= 16 ? 20 : p.size >= 8 ? 3 : 1) : 1),
        q.i,
      ];
    })
    .sort((a, b) => a[0] - b[0])
    .slice(0, NEAREST);
}

// basic min-heap ordered by item[0]
class Heap {
  list = [];
  push(x) {
    const l = this.list;
    let i = l.push(x) - 1;
    while (i) {
      const p = (i - 1) >> 1;
      if (l[i][0] >= l[p][0]) break;
      [l[i], l[p]] = [l[p], l[i]];
      i = p;
    }
  }
  pop() {
    const l = this.list;
    const first = l[0];
    const last = l.pop();
    if (l.length) {
      l[0] = last;
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= l.length) break;
        if (c + 1 < l.length && l[c + 1][0] < l[c][0]) c++;
        if (l[c][0] >= l[i][0]) break;
        [l[i], l[c]] = [l[c], l[i]];
        i = c;
      }
    }
    return first;
  }
}
