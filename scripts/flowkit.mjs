// Builds Flowlab behavior graphs and validates them before importing.
// Format ref: https://flowlab.io/technical_reference (sections 9 and 10)
import fs from 'node:fs';
const DATA = JSON.parse(fs.readFileSync(new URL('./nodes.json', import.meta.url), 'utf8'));
const BY_LABEL = new Map(DATA.nodes.map(n => [n.label.toLowerCase(), n]));
const BY_TYPE = new Map(DATA.nodes.map(n => [n.type, n]));
const LETTERS = 'ABCDEF';
const CODE_TYPE = { Number: 'num', Text: 'str', NumberList: 'num[]', TextList: 'str[]' };

// Flowlab breaks if these settings are missing, so always emit them
const ALWAYS_WRITE = {
  'logic.logic.Filter2': ['mode', 'gateVal'],
  'logic.logic.Gate': ['gateType', 'slack', 'trueZero'],
  'logic.triggers.Keyboard': ['keyCode', 'repeats', 'delay'],
  'logic.triggers.MouseClick': ['rightClick'],
  'logic.logic.Ease2': ['ext'],
};

function resolvePorts(spec, s) {
  let ins = spec.inputs.map(p => ({ ...p }));
  let outs = spec.outputs.map(p => ({ ...p }));
  if (spec.type === 'logic.logic.Expression') {
    const n = s.params ?? 2;
    if (!(n >= 1 && n <= 6)) throw new Error('Expression: params must be 1 to 6');
    ins = [...Array(n)].map((_, i) => ({ name: LETTERS[i], type: 'num' })).concat({ name: 'eval', type: 'any' });
  } else if (spec.type === 'logic.logic.Router') {
    const n = s.routes ?? 2;
    if (!(n >= 2 && n <= 32)) throw new Error('Router: routes must be 2 to 32');
    outs = [...Array(n)].map((_, i) => ({ name: 'out' + (i + 1), type: 'any' }));
  } else if (spec.type === 'logic.logic.Code') {
    const p = s.ports ?? spec.settings.ports.default;
    if (!Array.isArray(p?.inputs) || !Array.isArray(p?.outputs))
      throw new Error('Custom Behavior: ports needs inputs and outputs');
    ins = p.inputs.map(q => ({ name: q.name, type: CODE_TYPE[q.type] ?? 'num' })).concat({ name: 'eval', type: 'any' });
    outs = p.outputs.map(q => ({ name: q.name, type: CODE_TYPE[q.type] ?? 'num' }));
  } else if (spec.type === 'logic.components.SoundEffect2' && !s.ext) {
    ins = ins.slice(0, 4);
    outs = outs.slice(0, 5);
  } else if (spec.type === 'logic.logic.Ease2' && (s.ext ?? spec.settings.ext.default)) {
    ins = ins.concat(['reverse', 'pause', 'stop'].map(name => ({ name, type: 'any' })));
  } else if (spec.type === 'logic.hud.Label2' && s.ext) {
    const more = ['size', 'weight', 'outline', 'r', 'g', 'b'].map(name => ({ name, type: 'num' }));
    ins = ins.concat(more);
    outs = outs.concat(more);
  } else if (spec.type === 'logic.data.TextBlock' && s.ext) {
    ins = ins.concat({ name: 'char', type: 'any' }, { name: 'split', type: 'str' });
    outs = outs.concat({ name: 'split', type: 'str[]' });
  }
  return { ins, outs };
}

const compatible = (a, b) =>
  a === 'any' || b === 'any' || a === b || (a === 'any[]' && b.endsWith('[]')) || (b === 'any[]' && a.endsWith('[]'));

// Haxe stuff that looks valid but blows up inside Flowlab Expressions
const RISKY = [
  [/\btry\b/, 'try/catch halts the game once the Expression is compiled'],
  [/\bnew\s/, '"new" fails while the Expression is interpreted'],
  [/Std\.parse(Int|Float)/, 'Std.parseInt and Std.parseFloat fail in one of the two run modes'],
  [/Std\.int/, 'Std.int fails while interpreted: use Math.floor'],
  [/StringTools|\bDate\b/, 'StringTools and Date do not work here'],
  [/\.remove\s*\(/, 'Array.remove fails in both run modes'],
];

function lint(spec, n) {
  const out = [];
  const s = k => n[k] ?? spec.settings[k]?.default;
  if ((spec.version ?? 1) > 1 && (n.v ?? 1) < spec.version)
    out.push(`v is ${n.v ?? 'missing'}, current is ${spec.version}: the node may load with its old ports`);
  if (spec.type === 'logic.logic.Global' && s('passive') !== true)
    out.push('passive is not true: every set or + also fires the other Global nodes of this name, in all instances');
  if (spec.type === 'logic.logic.Repeater' && s('repeatCount') >= 1e6)
    out.push('1,000,000 evaluations is the limit for a whole frame');
  if (spec.type === 'logic.logic.Expression')
    for (const [re, why] of RISKY) if (re.test(n.expression ?? '')) out.push(why);
  return out;
}

export class Graph {
  constructor() {
    this.nodes = [];
    this.links = [];
    this.frames = [];
    this.warnings = [];
  }

  add(kind, settings = {}, opts = {}) {
    const spec = BY_LABEL.get(kind.toLowerCase()) ?? BY_TYPE.get(kind);
    if (!spec) throw new Error(`Unknown behavior "${kind}"`);
    for (const k of Object.keys(settings))
      if (!(k in spec.settings))
        throw new Error(
          `${spec.label}: unknown setting "${k}" (has: ${Object.keys(spec.settings).join(', ') || 'none'})`
        );
    const { ins, outs } = resolvePorts(spec, settings);
    const node = { spec, settings: { ...settings }, ins, outs, opts, id: String(this.nodes.length + 1) };
    this.nodes.push(node);
    return node;
  }

  // create a bundle. Inner blocks pass { group: bundle } and wire to bundle.inner.<port>
  bundle(name, { in: ins = [], out: outs = [] }, opts = {}) {
    const names = [...ins, ...outs];
    if (new Set(names).size !== names.length) throw new Error(`bundle ${name}: port names must differ`);
    const b = this.add('logic.NodeGroup', {}, { ...opts, name });
    b.ins = ins.map(name => ({ name, type: 'any' }));
    b.outs = outs.map(name => ({ name, type: 'any' }));
    b.inner = {};
    ins.forEach(
      (p, i) =>
        (b.inner[p] = this.add(
          'logic.NodeGroupInput',
          { tag: p },
          { group: b, x: 0, y: i * 100, portId: `${b.id}i${i}` }
        ))
    );
    outs.forEach(
      (p, i) =>
        (b.inner[p] = this.add(
          'logic.NodeGroupOutput',
          { tag: p },
          { group: b, x: 900, y: i * 100, portId: `${b.id}o${i}` }
        ))
    );
    return b;
  }

  // link by port name (or numeric index when a block has duplicate port names)
  link(from, outPort, to, inPort) {
    const o = this.#port(from, from.outs, outPort, 'output');
    const i = this.#port(to, to.ins, inPort, 'input');
    const a = from.outs[o].type;
    const b = to.ins[i].type;
    // some blocks change types at runtime, so only warn here
    if (!compatible(a, b))
      this.warnings.push(`${from.spec.label}.${from.outs[o].name} (${a}) -> ${to.spec.label}.${to.ins[i].name} (${b})`);
    this.links.push([from, o, to, i]);
    return to;
  }
  #port(node, list, p, what) {
    if (typeof p === 'number') {
      if (!list[p]) throw new Error(`${node.spec.label}: no ${what} ${p}`);
      return p;
    }
    const hits = list.map((q, i) => (q.name === p ? i : -1)).filter(i => i >= 0);
    if (hits.length !== 1)
      throw new Error(
        `${node.spec.label}: ${what} "${p}" ${
          hits.length ? 'is ambiguous, use an index' : 'does not exist'
        } (has: ${list.map(q => q.name).join(', ')})`
      );
    return hits[0];
  }
  chain(...steps) {
    for (let i = 0; i + 1 < steps.length; i++) {
      const [a, , o] = steps[i];
      const [b, n] = steps[i + 1];
      this.link(a, o, b, n);
    }
  }

  frame(label, nodes, color = 0x5a8dee) {
    this.frames.push({ label, nodes, color });
  }

  // auto-layout in columns (triggers stay in col 0 so top-to-bottom order stays obvious)
  layout({ x0 = 100, y0 = 80, dx = 200, gap = 34 } = {}) {
    const depth = new Map(this.nodes.map(n => [n, 0]));
    for (let pass = 0; pass < this.nodes.length; pass++) {
      let moved = false;
      for (const [a, , b] of this.links)
        if (a !== b && !b.spec.trigger && depth.get(b) < depth.get(a) + 1 && depth.get(a) + 1 < this.nodes.length) {
          depth.set(b, depth.get(a) + 1);
          moved = true;
        }
      if (!moved) break;
    }
    const colY = new Map();
    for (const n of this.nodes) {
      const d = depth.get(n);
      const rows = Math.max(n.ins.length, n.outs.length, 2);
      const y = colY.get(d) ?? y0;
      n.x = n.opts.x ?? x0 + d * dx;
      n.y = n.opts.y ?? y;
      colY.set(d, y + 34 + rows * 20 + gap);
    }
    return this;
  }

  toObject() {
    if (this.nodes.some(n => n.x === undefined)) this.layout();
    const nodes = this.nodes.map(n => {
      const s = {};
      for (const [k, v] of Object.entries(n.settings)) s[k] = v;
      for (const k of ALWAYS_WRITE[n.spec.type] ?? []) if (!(k in s)) s[k] = n.spec.settings[k].default;
      if (n.spec.type === 'logic.logic.Code') {
        s.ports ??= n.spec.settings.ports.default;
        s.body_hash ??= '';
        s.tag ??= null;
      }
      const v = n.spec.version;
      if (v && v !== 1) {
        s.v = v;
        s.version = v;
      }
      return {
        inputCount: n.ins.length,
        outputCount: n.outs.length,
        behaviorType: n.spec.type,
        x: Math.round(n.x),
        y: Math.round(n.y),
        id: n.id,
        ...(n.opts.name ? { name: n.opts.name } : {}),
        ...(n.opts.notes ? { notes: n.opts.notes } : {}),
        ...(n.opts.group ? { group: n.opts.group.id } : {}),
        ...(n.opts.portId ? { portId: n.opts.portId } : {}),
        ...s,
      };
    });
    const links = this.links.map(([a, o, b, i]) => [`${a.id}o${o}`, `${b.id}i${i}`]);
    const frames = this.frames.map((f, k) => {
      const xs = f.nodes.map(n => n.x);
      const ys = f.nodes.map(n => n.y);
      const x = Math.min(...xs) - 24;
      const y = Math.min(...ys) - 34;
      return {
        id: `frame${k + 1}`,
        color: f.color,
        label: f.label,
        group: '',
        nodeIds: f.nodes.map(n => n.id),
        x,
        y,
        w: Math.max(...xs) - x + 150,
        h: Math.max(...f.nodes.map(n => n.y + 34 + Math.max(n.ins.length, n.outs.length) * 20)) - y + 20,
      };
    });
    return { data: { behavior: { v: '3', nodes, links, frames } } };
  }
  toString(pretty) {
    return JSON.stringify(this.toObject(), null, pretty ? 2 : 0);
  }
}

// check a graph doc for errors and sketchy settings
export function validate(doc) {
  const errors = [];
  const warnings = [];
  const b = doc?.data?.behavior;
  if (!b) return { errors: ['missing data.behavior'], warnings };
  if (!Array.isArray(b.nodes) || !Array.isArray(b.links))
    return { errors: ['nodes and links must both be lists'], warnings };
  const ports = new Map();
  if (!['2', '3'].includes(b.v)) errors.push(`schema v is ${JSON.stringify(b.v)}, expected "2" or "3"`);
  const ids = new Map();
  for (const n of b.nodes) {
    if (ids.has(n.id)) errors.push(`duplicate id ${n.id}`);
    ids.set(n.id, n);
    const spec = BY_TYPE.get(n.behaviorType);
    if (!spec) {
      errors.push(`node ${n.id}: unknown behaviorType ${n.behaviorType}`);
      continue;
    }
    for (const k of ['x', 'y', 'inputCount', 'outputCount'])
      if (typeof n[k] !== 'number') errors.push(`node ${n.id}: ${k} missing`);
    const universal = new Set([
      'id',
      'behaviorType',
      'x',
      'y',
      'inputCount',
      'outputCount',
      'name',
      'group',
      'notes',
      'n_o',
      'v',
      'version',
      'maxId',
      'portId',
    ]);
    for (const k of Object.keys(n))
      if (!universal.has(k) && !(k in spec.settings))
        warnings.push(`node ${n.id} (${spec.label}): field "${k}" is not documented`);
    for (const k of ALWAYS_WRITE[n.behaviorType] ?? [])
      if (!(k in n)) errors.push(`node ${n.id} (${spec.label}): "${k}" must be written`);
    for (const w of lint(spec, n)) warnings.push(`node ${n.id} (${spec.label}): ${w}`);
    if (n.behaviorType !== 'logic.NodeGroup') {
      let found;
      try {
        found = resolvePorts(spec, n);
      } catch (e) {
        errors.push(`node ${n.id}: ${e.message}`);
        continue;
      }
      const { ins, outs } = found;
      ports.set(n.id, found);
      if ((n.v ?? 1) === (spec.version ?? 1) && (n.inputCount !== ins.length || n.outputCount !== outs.length))
        warnings.push(
          `node ${n.id} (${spec.label}): ports ${n.inputCount}/${n.outputCount}, reference shows ${ins.length}/${outs.length}`
        );
    }
  }
  for (const n of b.nodes) {
    if (n.group && !ids.has(n.group)) errors.push(`node ${n.id}: group ${n.group} not found`);
    const dir = { 'logic.NodeGroupInput': 'i', 'logic.NodeGroupOutput': 'o' }[n.behaviorType];
    if (dir && b.v === '3') {
      if (!n.group) {
        errors.push(`node ${n.id}: bundle port must belong to a group`);
      } else if (
        !(
          typeof n.portId === 'string' &&
          n.portId.startsWith(n.group + dir) &&
          /^\d+$/.test(n.portId.slice(n.group.length + 1))
        )
      ) {
        errors.push(`node ${n.id}: portId must be "${n.group}${dir}0", "${n.group}${dir}1" and so on`);
      }
    }
  }
  const ref = (r, dir) => {
    const m = /^(.+)([io])(\d+)$/.exec(r ?? '');
    if (!m || m[2] !== dir) {
      errors.push(`bad link reference ${r}`);
      return;
    }
    const n = ids.get(m[1]);
    if (!n) return void errors.push(`link ${r}: node not found`);
    if (+m[3] >= n[dir === 'o' ? 'outputCount' : 'inputCount'])
      return void errors.push(`link ${r}: port index out of range`);
    return ports.get(m[1])?.[dir === 'o' ? 'outs' : 'ins'][+m[3]];
  };
  for (const l of b.links) {
    const [o, i] = Array.isArray(l) ? l : [l.output_id, l.input_id];
    const a = ref(o, 'o');
    const z = ref(i, 'i');
    if (a && z && !compatible(a.type, z.type))
      warnings.push(
        `link ${o} > ${i}: ${a.type} into ${z.type}. Fine only if a block was switched to another data type`
      );
  }
  return { errors, warnings };
}
