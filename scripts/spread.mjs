// Assigns frames to Flowlab object types so sprite pool load stays balanced across camera views.
// Every type has to reserve enough sprites for its worst-case view, so spreading hot frames keeps totals down.
//
// views:  flat [frame, spriteCount, ...] per sampled view
// sizes:  size key per frame (e.g. '32x128'), or null if skipped
// room:   max frames per object type for each size key
// family/fan: cap how many types a single texture family can spread across
// head:   union-find root per frame so animation frames stay in the same type
// levels: bitmask of levels using each frame (reduces types loaded per level)
export function spread(
  views,
  sizes,
  room,
  { extra = 0, passes = 3, fan = Infinity, family = null, head = null, levels = null } = {}
) {
  const big = sizes.map(c => (c ? 1 : 0));
  if (head) {
    views = views.map(v => {
      const c = new Map();
      for (let i = 0; i < v.length; i += 2) {
        const h = head[v[i]] ?? v[i];
        c.set(h, Math.max(c.get(h) ?? 0, v[i + 1]));
      }
      return [...c].flat();
    });
    head.forEach((h, f) => {
      if (h !== undefined && h !== f && sizes[f]) {
        big[h]++;
        big[f] = 0;
      }
    });
  }
  const count = {};
  for (const c of sizes) if (c) count[c] = (count[c] ?? 0) + 1;
  const types = [];
  const first = {};
  const K = {};
  for (const c of Object.keys(count)) {
    first[c] = types.length;
    K[c] = Math.ceil(
      (count[c] * (1 + (count[c] > room[c] ? extra : 0))) /
        (head && count[c] > room[c] ? Math.max(1, room[c] - 2) : room[c])
    );
    for (let i = 0; i < K[c]; i++) types.push(c);
  }
  // invert views -> which views use each frame
  const F = sizes.length;
  const n = new Uint32Array(F + 1);
  const weight = new Float64Array(F);
  for (const v of views)
    for (let i = 0; i < v.length; i += 2) {
      n[v[i] + 1]++;
      weight[v[i]] += v[i + 1];
    }
  for (let f = 0; f < F; f++) n[f + 1] += n[f];
  const fill = n.slice();
  const at = new Uint32Array(n[F]);
  const how = new Uint16Array(n[F]);
  views.forEach((v, k) => {
    for (let i = 0; i < v.length; i += 2) {
      const p = fill[v[i]]++;
      at[p] = k;
      how[p] = v[i + 1];
    }
  });
  const T = types.length;
  const load = new Float32Array(views.length * T);
  const of = new Int32Array(F).fill(-1);
  const used = new Int32Array(T);
  const order = [...Array(F).keys()]
    .filter(f => big[f])
    .sort((a, b) => (big[b] > 1) - (big[a] > 1) || weight[b] - weight[a] || a - b);
  const cost = new Float64Array(T);
  const sets = new Map();
  let serves = null;
  if (levels) {
    if (head) {
      levels = levels.slice();
      head.forEach((h, f) => {
        if (h !== undefined && h !== f) levels[h] |= levels[f];
      });
    }
    serves = byLevel(order, levels, big, sizes, room, first, K, of, used);
    // keep each type's level bitmask, then re-pack frames with load balancing
    of.fill(-1);
    used.fill(0);
    const ways = new Map();
    const way = f => {
      const k = sizes[f] + levels[f];
      if (!ways.has(k)) {
        let w = 0;
        for (let t = first[sizes[f]]; t < first[sizes[f]] + K[sizes[f]]; t++) if (!(levels[f] & ~serves[t])) w++;
        ways.set(k, w);
      }
      return ways.get(k);
    };
    order.sort((a, b) => way(a) - way(b) || (big[b] > 1) - (big[a] > 1) || weight[b] - weight[a] || a - b);
  }
  for (let pass = 0; pass < passes; pass++)
    for (const f of order) {
      const c = sizes[f];
      const a = first[c];
      const k = K[c];
      if (k === 1) {
        of[f] = a;
        if (!pass) used[a] += big[f];
        continue;
      }
      if (pass) {
        used[of[f]] -= big[f];
        for (let p = n[f]; p < n[f + 1]; p++) load[at[p] * T + of[f]] -= how[p];
      }
      cost.fill(0, a, a + k);
      for (let p = n[f]; p < n[f + 1]; p++) {
        const l = at[p] * T;
        const h = how[p];
        for (let t = a; t < a + k; t++) {
          const b = load[l + t];
          // cubic penalty so heavily loaded views dominate the cost
          cost[t] += (b + h) ** 3 - b ** 3;
        }
      }
      const set =
        family && fan < k && (sets.get(c + family[f]) ?? sets.set(c + family[f], new Set()).get(c + family[f]));
      const tight = set && set.size >= fan && [...set].some(t => used[t] + big[f] <= room[c]);
      let best = -1;
      for (let t = a; t < a + k; t++)
        if (
          used[t] + big[f] <= room[c] &&
          !(serves && levels[f] & ~serves[t]) &&
          (!tight || set.has(t)) &&
          (best < 0 || cost[t] < cost[best] || (cost[t] === cost[best] && used[t] < used[best]))
        )
          best = t;
      if (best < 0 && serves) {
        for (let t = a; t < a + k; t++)
          if (
            used[t] + big[f] <= room[c] &&
            (best < 0 || bits(levels[f] & ~serves[t]) < bits(levels[f] & ~serves[best]))
          )
            best = t;
        if (best >= 0) serves[best] |= levels[f];
      }
      if (best < 0) throw new Error('no room for the animations');
      of[f] = best;
      used[best] += big[f];
      if (set) set.add(best);
      for (let p = n[f]; p < n[f + 1]; p++) load[at[p] * T + best] += how[p];
    }
  if (head)
    head.forEach((h, f) => {
      if (h !== undefined && sizes[f]) of[f] = of[h];
    });
  return { of, types };
}

const bits = v => {
  let c = 0;
  while (v) {
    c++;
    v &= v - 1;
  }
  return c;
};

// pack types level-by-level, starting from frames shared by the most levels
function byLevel(order, levels, big, sizes, room, first, K, of, used) {
  const serves = new Int32Array(used.length);
  for (const c of Object.keys(first)) {
    const own = order.filter(f => sizes[f] === c);
    const groups = new Map();
    for (const f of own) {
      const m = levels[f];
      const g = groups.get(m) ?? groups.set(m, { m, list: [], n: 0 }).get(m);
      g.list.push(f);
      g.n += big[f];
    }
    const rest = new Set(groups.values());
    let t = first[c];
    const end = t + K[c];
    // start with the biggest group left, then add the ones that need the fewest new levels
    while (rest.size) {
      let g = null;
      let best = Infinity;
      for (const x of rest) {
        const more = bits(x.m & ~serves[t]);
        const lost = bits(serves[t] & ~x.m);
        const v = used[t] ? more * 3 + lost - Math.min(1, x.n / room[c]) : -x.n * bits(x.m);
        if (v < best) {
          best = v;
          g = x;
        }
      }
      while (g.list.length) {
        const f = g.list[g.list.length - 1];
        if (used[t] + big[f] > room[c]) {
          if (t + 1 >= end) {
            let q = first[c];
            while (q < end && used[q] + big[f] > room[c]) q++;
            if (q >= end) throw new Error('no room left for ' + c);
            of[f] = q;
            used[q] += big[f];
            serves[q] |= g.m;
            g.list.pop();
            continue;
          }
          break;
        }
        of[f] = t;
        used[t] += big[f];
        serves[t] |= g.m;
        g.list.pop();
      }
      if (g.list.length) t++;
      else rest.delete(g);
    }
  }
  return serves;
}
