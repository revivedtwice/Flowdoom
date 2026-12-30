// Packs a BSP-compiled level into a flat number list for the V2 Flowlab renderer.
//
// Header layout (first 48 ints; table entries hold start offsets in `lv`):
//   1 bsp nodes, 2 root node, 3 cells, 4 sides, 5-6 sector rims, 7 sector floor/ceil flats
//   8-9 viewport w/h, 10-11 center x/y, 12-13 scale fx/fy, 14 error tolerance
//   15 wall row bounds, 16 max tile size, 17 wall strips, 18 flat tiles, 19 sprite pools
//   20 total sprites, 21 eraser pool index, 22 zoom, 23-24 screen offset, 25-27 sky
//   28-30 filled by engine, 31 frame-to-pool map, 32 floor line clarity, 33 extra side data
//   34 light-level tints, 35 current animated frames, 36 thing sprites, 37 max light per sector
//   38 wall texture count, 39 solid fill colors, 40 thing lookups, 41-47 unused
// Sprite & texture tables get filled in later by tables() in sheets.mjs.
export function pack(m, tree, screen, e = 1, rows = null) {
  const { w, h, cx, cy, fx, fy } = screen;
  const lv = [...Array(8).fill(0), w, h, cx, cy, fx, fy, e, ...Array(33).fill(0)];
  const sides = [];
  const first = [];
  const extra = new Map();
  const extras = [];
  const extraOf = s => {
    const x = s.edge && special(m, s.edge);
    if (!x) return 0;
    const key = x.join();
    if (!extra.has(key)) {
      extra.set(key, extra.size + 1);
      extras.push(...x);
    }
    return extra.get(key);
  };
  for (const c of tree.cells) {
    first.push(sides.length);
    sides.push(...c.sides);
  }
  const number = new Map(sides.map((s, i) => [s, i]));
  // [grid cell key, first rim index, edge count]
  const rims = [];
  const squares = [];
  const byRoom = [];
  for (const rim of tree.rims) {
    byRoom.push(squares.length);
    for (const [key, list] of [...rim].sort((a, b) => a[0] - b[0])) {
      squares.push([key, rims.length, list.length]);
      rims.push(...list.map(s => number.get(s)));
    }
  }
  byRoom.push(squares.length);
  const at = lv.length / 3;
  const rimsAt = lv.length + squares.length * 3;
  for (const [key, from, count] of squares) lv.push(key, rimsAt + from, count);
  lv[6] = lv.length;
  for (const r of rims) lv.push(r);
  lv[5] = lv.length;
  for (const b of byRoom) lv.push(b + at);
  lv[7] = lv.length;
  for (const s of m.sectors) lv.push(s.floorFlat, s.ceilFlat);
  lv[1] = lv.length;
  for (const n of tree.nodes) lv.push(n.x, n.y, n.dx, n.dy, n.right, n.left);
  lv[2] = tree.root;
  lv[3] = lv.length;
  tree.cells.forEach((c, i) => {
    const xs = c.sides.map(s => s.a[0]);
    const ys = c.sides.map(s => s.a[1]);
    lv.push(c.sector, first[i], c.sides.length, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), 0);
  });
  lv[4] = lv.length;
  tree.cells.forEach((c, i) =>
    c.sides.forEach(s =>
      lv.push(
        ...s.a,
        ...s.b,
        s.edge && s.bs !== c.sector ? s.bs : -2,
        s.u,
        Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]),
        i,
        s.edge?.mid ?? -1,
        s.edge?.low ?? -1,
        s.edge?.up ?? -1,
        ...(rows
          ? [s.edge?.v ?? 0, s.edge?.vup ?? 0, s.edge ? axis(s.edge) : 0, s.edge?.block === 1 ? 1 : 0, extraOf(s)]
          : [0])
      )
    )
  );
  lv[33] = lv.length;
  lv.push(...extras);
  lv[37] = lv.length;
  // max brightness this sector can reach (including dynamic lights)
  for (const s of m.sectors) lv.push(Math.floor(Math.max(s.light, ...(s.lights ?? []).map(l => l.light)) / 16));
  // per wall texture: start row, stored row count, texture height, line clarity
  lv[15] = lv.length;
  if (rows)
    for (let t = 0; t < m.art.walls.length; t++)
      lv.push(rows[t]?.r0 ?? 0, rows[t]?.r ?? 128, rows[t]?.h ?? 128, rows[t]?.line ?? 0);
  return { lv, sides };
}

// -1 = horizontal, 1 = vertical, 0 = angled wall
const axis = e => (e.d[1] === 0 ? -1 : e.d[0] === 0 ? 1 : 0);

// extra per-side data: static clipping heights (1e9 if dynamic) and masked midtextures
function special(m, e) {
  const here = m.sectors[e.front];
  const there = m.sectors[e.bs];
  const still = e.still ?? 0;
  const shut = s => (s.mc ? s.floor : s.ceil);
  if (!still && e.mask === undefined) return null;
  return [
    still & 1 ? (e.bs < 0 ? shut(here) : there.floor) : 1e9,
    still & 2 ? shut(there) : 1e9,
    e.mask ?? -1,
    e.grate?.v ?? 0,
    e.grate?.stands ? 1 : 0,
    e.mask === undefined ? 0 : e.gu - e.u,
  ];
}

// dynamic sector state list: floor height, ceiling height, light level, ceiling flat
export const rooms = (m, H, light) => m.sectors.flatMap((s, i) => [H[i].f, H[i].c, light[i], s.ceilFlat]);
