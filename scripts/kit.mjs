// quick helpers for the Flowlab blocks I use everywhere
import { Graph, validate } from './flowkit.mjs';

// long Expressions have to compile before the game runs, otherwise Flowlab freezes on them
export const LONG = 1500;

// hack to check if Flowlab finished compiling an Expression: A = -1 returns 1 only once compiled (Std.int doesn't exist while interpreted)
export const ready = code => `if(A<0) Std.int(1.5) else { ${code}; }`;

// returns builder shortcuts + `heavy` (list of long Expressions that need pre-compiling)
export function kit() {
  const g = new Graph();
  const heavy = [];
  const E = (expression, name, x, y, params = 1) => g.add('Expression', { expression, params }, { name, x, y });
  const G = (tag, x, y, extra) => g.add('Global Variable', { tag, passive: true, ...extra }, { x, y });
  const feed = (source, e, port = 'out') => {
    g.link(source, port, e, 'A');
    g.link(source, port, e, 'eval');
    return e;
  };
  // emit a fixed number whenever `source` fires
  const one = (source, value, x, y, port = 'out') => {
    const e = E(String(value), String(value), x, y);
    g.link(source, port, e, 'eval');
    return e;
  };
  const big = (code, name, x, y, params) => {
    const wrapped = ready(code);
    const e = E(wrapped, name, x, y, params);
    heavy.push({ e, code: wrapped, params });
    return e;
  };
  const filter = (gateVal, x, y) => g.add('Filter', { mode: 'greater than', gateVal }, { x, y });
  // fetch each var in `from`, wire it into A..F, then eval
  const calc = (trigger, code, name, from, x, y, port = 'out') => {
    const e = (code.length > LONG ? big : E)(code, name, x + 200, y + from.length * 60, Math.max(1, from.length));
    from.forEach((tag, i) => {
      const v =
        typeof tag !== 'string'
          ? tag
          : tag[0] === '.'
          ? g.add('Object Variable', { tag: tag.slice(1) }, { x, y: y + i * 60 })
          : G(tag, x, y + i * 60);
      g.link(trigger, port, v, 'get');
      g.link(v, 'out', e, 'ABCDEF'[i]);
    });
    g.link(trigger, port, e, 'eval');
    return e;
  };
  // per-frame tick, gated on Global "running" == 1
  const tick = (x, y) => {
    const always = g.add('Always', {}, { x: x - 480, y });
    const running = G('running', x - 340, y);
    const open = filter(0, x - 180, y);
    g.link(always, 'out', running, 'get');
    g.link(running, 'out', open, 'in');
    return one(open, 1, x, y, 'pass');
  };
  const done = () => {
    const doc = g.toObject();
    const v = validate(doc);
    if (v.errors.length) throw new Error(v.errors.join('\n'));
    return doc;
  };
  return { g, E, G, feed, one, big, filter, calc, tick, done, heavy };
}
