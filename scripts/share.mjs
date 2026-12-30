// Flowlab compiles every distinct Expression separately, so fewer unique ones = faster load times.
// Merges Expressions that only differ in numeric constants by moving those constants into free inputs (A-F).
const PARTS = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|(?<![A-Za-z_\d.])\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![A-Za-z_])/g;
const INPUTS = 'ABCDEF';

// swap out numeric literals in an Expression without touching strings
const eachNumber = (code, change) => code.replace(PARTS, p => (/^\d/.test(p) ? change(p) : p));

// split a group until every subgroup fits within `free` input slots
function cluster(group, free) {
  const columns = group[0].nums.map((_, i) => group.map(t => t.nums[i]));
  const different = columns.filter(c => new Set(c).size > 1);
  if (new Set(different.map(c => c.join())).size <= free) return [group];
  // split on whichever slot has the fewest distinct values
  const [, best] = columns
    .map((c, i) => [new Set(c).size, i])
    .filter(c => c[0] > 1)
    .sort((a, b) => a[0] - b[0])[0];
  const parts = new Map();
  for (const t of group) parts.set(t.nums[best], [...(parts.get(t.nums[best]) ?? []), t]);
  return [...parts.values()].flatMap(g => cluster(g, free));
}

// mutates graphs in place. docs = { name: graph }, skip(code) = return true to leave an expression alone
export function share(docs, { skip = () => false } = {}) {
  const uses = new Map();
  for (const d of Object.values(docs)) {
    for (const n of d.data.behavior.nodes) {
      if (n.expression) uses.set(n.expression, [...(uses.get(n.expression) ?? []), n]);
    }
  }

  // group expressions by their shape after masking out numbers
  const shapes = new Map();
  const plan = new Map();
  for (const [code, nodes] of uses) {
    if (skip(code)) continue;
    if (/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(code)) {
      plan.set(code, { code: 'A+0', from: 0, values: [Number(code)] });
      continue;
    }
    const nums = [];
    const shape = eachNumber(code, n => {
      nums.push(n);
      return '#';
    });
    const text = { code, nums, params: Math.max(...nodes.map(n => n.params ?? 2)) };
    shapes.set(shape, [...(shapes.get(shape) ?? []), text]);
  }

  for (const texts of shapes.values()) {
    if (texts.length < 2) continue;
    const from = Math.max(...texts.map(t => t.params));
    for (const group of cluster(texts, 6 - from)) {
      if (group.length < 2) continue;
      // numbers that always vary together can share one input
      const names = new Map();
      const slots = group[0].nums.map((_, i) => {
        const column = group.map(t => t.nums[i]);
        if (new Set(column).size < 2) return null;
        const key = column.join();
        if (!names.has(key)) names.set(key, INPUTS[from + names.size]);
        return names.get(key);
      });
      let i = -1;
      const code = eachNumber(group[0].code, n => {
        i++;
        if (!slots[i]) return n;
        // Flowlab inputs are Floats, so ints need Math.floor
        const whole = group.every(t => /^\d+$/.test(t.nums[i]));
        return whole ? `Math.floor(${slots[i]})` : slots[i];
      });
      group.forEach((t, k) => {
        plan.set(t.code, { code, from, values: [...names.keys()].map(key => Number(key.split(',')[k])) });
      });
    }
  }

  for (const d of Object.values(docs)) {
    const b = d.data.behavior;
    const moved = new Map();
    const wired = new Set(b.links.map(l => l[1]));
    for (const n of b.nodes) {
      const p = n.expression && plan.get(n.expression);
      if (!p) continue;
      const before = n.params ?? 2;
      // skip if a wire is already plugged into one of the slots we'd overwrite
      if (p.values.some((_, i) => p.from + i < before && wired.has(`${n.id}i${p.from + i}`))) continue;
      const now = Math.max(before, p.from + p.values.length);
      p.values.forEach((v, i) => {
        n['default' + (p.from + i)] = v;
      });
      n.expression = p.code;
      if (now !== before) {
        n.params = now;
        n.inputCount = now + 1;
        moved.set(String(n.id), [before, now]);
      }
    }
    b.links = b.links.map(l => relink(l, moved));
  }
  return docs;
}

// eval is always the last input port, so shift its wire if we added params
function relink([from, to], moved) {
  const [, id, port] = /^(.+)i(\d+)$/.exec(to);
  const m = moved.get(id);
  return m && +port === m[0] ? [from, `${id}i${m[1]}`] : [from, to];
}
