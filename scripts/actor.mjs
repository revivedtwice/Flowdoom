// lets you write Flowlab behavior graphs as a sequence of steps instead of wiring blocks by hand:
//
//   player.on('damage', s => {
//     s.set('hp', 'A - B', ['hp', 'hit']);
//   });
//
// 'hp' = Global, '.hp' = Object Variable. A, B, C... map to the `from` list in order.
// Steps go downward because Flowlab runs wires from top to bottom.
import { kit, LONG } from './kit.mjs';
import { soundNumber } from './sounds.mjs';
import { hx, place } from './text.mjs';

// max outputs a single Router block supports
const ROUTES = 32;

class Steps {
  constructor(a, trigger, port, x, y) {
    Object.assign(this, { a, trigger, port, x, y });
  }

  down(h) {
    this.y += h;
    return this;
  }

  // set a variable to an Expression result
  set(name, code, from = []) {
    const e = this.a.calc(this.trigger, code, name.replace('.', ''), from, this.x, this.y, this.port);
    this.a.write(e, name, this.x + 420, this.y + from.length * 60);
    return this.down(from.length * 60 + 90);
  }

  // same as set(), but picks a different Expression per level (Global `lv` is 0-based)
  level(name, codeOf, from = []) {
    const { a, x, y } = this;
    const { g } = a;
    const codes = a.worlds.map(codeOf);
    if (!codes.length) throw new Error('level(): worlds is empty');
    if (codes.every(c => c === codes[0])) return this.set(name, codes[0], from);
    const below = y + from.length * 60;
    const params = Math.max(1, from.length);
    const each = codes.map((code, i) =>
      a.expression(code, `${name.replace('.', '')} in level ${i + 1}`, x + 700, below + i * 90, params)
    );
    from.forEach((tag, i) => {
      const v = typeof tag === 'string' ? a.variable(tag, x, y + i * 60) : tag;
      g.link(this.trigger, this.port, v, 'get');
      each.forEach(e => g.link(v, 'out', e, 'ABCDEF'[i]));
    });
    const lv = a.variable('lv', x, below);
    const to = a.variable(name, x + 1000, below);
    g.link(this.trigger, this.port, lv, 'get');
    each.forEach((e, i) => {
      const is = a.feed(lv, a.E(`A==${i}?1:0`, `level ${i + 1}?`, x + 200, below + i * 90));
      const gate = g.add('Filter', { mode: 'greater than', gateVal: 0 }, { x: x + 420, y: below + i * 90 });
      g.link(is, 'out', gate, 'in');
      g.link(gate, 'pass', e, 'eval');
      g.link(e, 'out', to, 'set');
    });
    return this.down(from.length * 60 + codes.length * 90 + 60);
  }

  levelPut(name, valueOf) {
    return this.level(name, w => `${valueOf(w)}+0.0`, []);
  }

  // assign a constant number
  put(name, value) {
    this.a.write(this.a.one(this.trigger, value, this.x, this.y, this.port), name, this.x + 420, this.y);
    return this.down(70);
  }

  // copy one variable into another
  copy(name, from) {
    const v = this.a.variable(from, this.x, this.y);
    this.a.g.link(this.trigger, this.port, v, 'get');
    this.a.write(v, name, this.x + 420, this.y);
    return this.down(70);
  }

  // name += expression result
  add(name, code, from = []) {
    const e = this.a.calc(this.trigger, String(code), name.replace('.', ''), from, this.x, this.y, this.port);
    this.a.g.link(e, 'out', this.a.variable(name, this.x + 420, this.y + from.length * 60), '+');
    return this.down(from.length * 60 + 90);
  }

  // read from `names[which - 1]` (1-based index) into `name`
  load(name, names, which) {
    if (names.length === 1) return this.copy(name, names[0]);
    const { a, x, y } = this;
    const { g } = a;
    const to = a.variable(name, x + 1000, y);
    const { into, exits } = this.router(names.length, which);
    names.forEach((tag, i) => {
      const from = a.variable(tag, x + 700, y + i * 60);
      g.link(...exits[i], from, 'get');
      g.link(from, 'out', to, 'set');
    });
    g.link(a.one(this.trigger, 1, x, y + 60, this.port), 'out', into, 'in');
    return this.down(names.length * 60 + 90);
  }

  // write `value` into `names[which - 1]`
  store(names, which, value) {
    if (names.length === 1) return this.copy(names[0], value);
    const { a, x, y } = this;
    const { g } = a;
    const from = a.variable(value, x, y + 60);
    const { into, exits } = this.router(names.length, which);
    names.forEach((tag, i) => g.link(...exits[i], a.variable(tag, x + 700, y + i * 60), 'set'));
    g.link(this.trigger, this.port, from, 'get');
    g.link(from, 'out', into, 'in');
    return this.down(names.length * 60 + 90);
  }

  // route a signal to output `which` (cascades Routers when count > 32)
  router(count, which) {
    const { a, x, y } = this;
    const { g } = a;
    const number = a.variable(which, x, y);
    const add = (routes, dx, dy) => g.add('Router', { routes: Math.max(2, routes) }, { x: x + dx, y: y + dy });
    const exitsOf = (node, n) => Array.from({ length: n }, (_, i) => [node, `out${i + 1}`]);
    g.link(this.trigger, this.port, number, 'get');
    if (count <= ROUTES) {
      const node = add(count, 420, 60);
      g.link(number, 'out', node, 'select');
      return { into: node, exits: exitsOf(node, count) };
    }
    const groups = Math.ceil(count / ROUTES);
    const into = add(groups, 420, 60);
    g.link(a.feed(number, a.E(`Math.floor((A-1)/${ROUTES})+1`, 'group', x + 200, y)), 'out', into, 'select');
    const within = a.feed(number, a.E(`(A-1)%${ROUTES}+1`, 'exit of the group', x + 200, y + 40));
    const exits = exitsOf(into, groups).flatMap(([node, port], i) => {
      const n = Math.min(ROUTES, count - i * ROUTES);
      const inner = add(n, 560, 60 + i * 120);
      g.link(within, 'out', inner, 'select');
      g.link(node, port, inner, 'in');
      return exitsOf(inner, n);
    });
    return { into, exits };
  }

  // if (code > 0) then() else otherwise()
  when(code, from, then, otherwise) {
    const { a, x, y } = this;
    const e = a.calc(this.trigger, code, 'if', from, x, y, this.port);
    const gate = a.g.add('Filter', { mode: 'greater than', gateVal: 0 }, { x: x + 420, y: y + from.length * 60 });
    a.g.link(e, 'out', gate, 'in');
    let end = y + from.length * 60 + 90;
    for (const [steps, port] of [
      [then, 'pass'],
      [otherwise, 'fail'],
    ]) {
      if (!steps) continue;
      const inner = new Steps(a, gate, port, x + 700, end);
      steps(inner);
      end = inner.y;
    }
    this.y = end + 60;
    return this;
  }

  // run `body` N times (count can be a literal number or a variable name)
  repeat(count, body) {
    if (typeof count === 'string') return this.when('A', [count], s => s.loop(count, body));
    return this.loop(count, body);
  }

  loop(count, body) {
    const { a, x, y } = this;
    const { g } = a;
    const rep = g.add('Repeater', typeof count === 'number' ? { repeatCount: count } : {}, { x: x + 420, y: y + 70 });
    if (typeof count === 'string') {
      const v = a.variable(count, x, y);
      g.link(this.trigger, this.port, v, 'get');
      g.link(v, 'out', rep, 'count');
    }
    g.link(a.one(this.trigger, 1, x, y + 70, this.port), 'out', rep, 'in');
    const inner = new Steps(a, rep, 'out', x + 700, y + 140);
    body(inner);
    this.y = inner.y + 60;
    return this;
  }

  // send a Flowlab message to the given object type IDs (with optional variable payload)
  tell(msg, types, value) {
    const { a, x, y } = this;
    let from;
    if (value) {
      from = a.variable(value, x, y);
      a.g.link(this.trigger, this.port, from, 'get');
    } else from = a.one(this.trigger, 1, x, y, this.port);
    types.filter(Boolean).forEach((id, i) => a.g.link(from, 'out', a.message(msg, id, x + 420, y + i * 60), 'send'));
    return this.down(types.length * 60 + 70);
  }

  // ping the main engine object
  call(service) {
    const { a, x, y } = this;
    a.call(a.one(this.trigger, 1, x, y, this.port), service, x + 420, y);
    return this.down(90);
  }

  // play a sound: WAD name, array of names (random pick), or { from: varName }. `at` = packed source position
  sound(name, at) {
    const { a, x, y } = this;
    const own = typeof name === 'object' && !Array.isArray(name);
    const names = [].concat(name);
    const number = own
      ? 'Math.floor(D)'
      : names.length === 1
      ? String(soundNumber(names[0]))
      : `[${names.map(soundNumber)}][Math.floor(Math.random()*${names.length})]`;
    const from = at ? [at, 'p1', 'pl_a16', ...(own ? [name.from] : [])] : own ? [name.from] : [];
    // packs stereo pan, sound id and distance into one number (C is 16-bit angle, 2*pi/65536 rad)
    const code = at
      ? hx`
        ${place('A', 'x', 'y')}
        ${place('B', 'px', 'py')}
        var dx=Math.abs(x-px);
        var dy=Math.abs(y-py);
        var side=x==px&&y==py?0:Math.round(75*Math.sin(Math.atan2(y-py,x-px)-C*0.00009587379924285257));
        (side+100)*1048576+${number}*4096+Math.min(4095,Math.floor(dx+dy-Math.min(dx,dy)/2))`
      : `${100 * 1048576}+${own ? 'Math.floor(A)' : number}*4096`;
    const e = a.calc(this.trigger, code, 'sound', from, x, y, this.port);
    a.g.link(e, 'out', a.message('snd', a.ids.hud, x + 420, y + from.length * 60), 'send');
    return this.down(from.length * 60 + 90);
  }

  // set a sprite property block, e.g. prop('Alpha', '%', 'A', ['.dim'])
  prop(block, ports, code, from = []) {
    const e = this.a.calc(this.trigger, String(code), block, from, this.x, this.y, this.port);
    const node = this.a.g.add(block, block === 'Rotation' ? { fpv: true } : {}, {
      x: this.x + 420,
      y: this.y + from.length * 60,
    });
    for (const port of [].concat(ports)) this.a.g.link(e, 'out', node, port);
    return this.down(from.length * 60 + 90);
  }

  // trigger any arbitrary block port
  run(node, port) {
    this.a.g.link(this.a.one(this.trigger, 1, this.x, this.y, this.port), 'out', node, port);
    return this.down(90);
  }
}

// ids = Flowlab object type IDs, worlds = per-level data used by level()
export function actor(ids, k = kit(), worlds = []) {
  const { g } = k;
  let row = 1000;
  const a = {
    ...k,
    k,
    ids,
    worlds,
    expression: (code, name, x, y, params) => (code.length > LONG ? k.big : k.E)(code, name, x, y, params),
    variable: (name, x, y) =>
      name[0] === '.' ? g.add('Object Variable', { tag: name.slice(1) }, { x, y }) : k.G(name, x, y),
    write: (from, name, x, y, port = 'out') => g.link(from, port, a.variable(name, x, y), 'set'),
    message: (msg, id, x, y) => g.add('Message', { msg, route: 'SendToSelected', targetClassId: id }, { x, y }),
    call: (from, service, x, y) => g.link(from, 'out', a.message(service, ids.engine, x, y), 'send'),
    steps: (trigger, port = 'out', x = 150, y = row) => new Steps(a, trigger, port, x, y),
    // attach a step chain to any trigger block
    block: (trigger, port, body) => {
      const s = a.steps(trigger, port);
      body(s);
      row = Math.max(row, s.y) + 200;
      return a;
    },
    // run steps on Mailbox `msg` (2nd arg in `body` gets the Number block holding the payload)
    on: (msg, body) => {
      const box = g.add('Mailbox', { msg }, { x: 0, y: row });
      const value = body.length > 1 ? g.add('Number', {}, { name: 'value', x: 80, y: row }) : null;
      if (value) {
        g.link(box, 'out', value, 'set');
        row += 60;
      }
      return a.block(box, 'out', s => body(s, value));
    },
    // run steps on spawn (Once)
    once: body => a.block(g.add('Once', {}, { x: 0, y: row }), 'out', body),
    row: () => row,
  };
  return a;
}
