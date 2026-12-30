// Runs a Flowlab behavior graph locally in the same execution order as Flowlab (great for testing logic without importing every time).
//
//   const sim = simulate(graph, { globals: new Map([['hp', 100], ['hit', 15]]) });
//   sim.start().mail('damage');
//   sim.globals.get('hp'); // 85
//
// tick({ 39: 1 }) steps a frame with a key held. Pass code(node, inputs, send) to run Custom Behaviors.
// Unsupported blocks just log whatever hits their inputs into sim.seen.

// cached on each node so repeated runs stay quick
const KIND = Symbol('kind');
const OUT = Symbol('wires');
const RUN = Symbol('function');
const kind = n => (n[KIND] ??= n.behaviorType.split('.').pop().replace(/\d+$/, ''));
const NAMES = ['A', 'B', 'C', 'D', 'E', 'F'];
const cache = new Map();

function rewriteShortFns(s) {
  let out = '';
  let i = 0;
  for (const m of s.matchAll(/function\(([^()]*)\)\s*return\s+/g)) {
    if (m.index < i) continue;
    out += s.slice(i, m.index) + `function(${m[1]}){return `;
    let j = m.index + m[0].length;
    let d = 0;
    let q = '';
    for (; j < s.length; j++) {
      const c = s[j];
      if (q) {
        if (c === '\\') {
          j++;
          continue;
        }
        if (c === q) q = '';
        continue;
      }
      if (c === '"' || c === "'") q = c;
      else if ('([{'.includes(c)) d++;
      else if (')]}'.includes(c)) {
        if (d === 0) break;
        d--;
      } else if ((c === ';' || c === ',') && d === 0) break;
    }
    out += s.slice(m.index + m[0].length, j) + ';}';
    i = j;
  }
  return out + s.slice(i);
}

// compile a Haxe-ish Expression string into a JS function (last expression is the return value)
export function toJs(code, params = 6) {
  const key = params + code;
  if (cache.has(key)) return cache.get(key);
  // unwrap the ready() compile check from kit.mjs
  const guard = 'if(A<0) Std.int(1.5) else { ';
  if (code.startsWith(guard)) {
    const f = toJs(code.slice(guard.length, code.lastIndexOf('}')).trim().replace(/;$/, ''), params);
    const g = (...a) => (a[0] < 0 ? 1 : f(...a));
    cache.set(key, g);
    return g;
  }
  let depth = 0;
  let cut = 0;
  let q = '';
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (q) {
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === q) q = '';
      continue;
    }
    if (c === '"' || c === "'") q = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ';' && !depth && code.slice(i + 1).trim()) cut = i + 1;
  }
  const js = s =>
    rewriteShortFns(
      s
        .replace(/for\s*\((\w+) in (\w+)\.\.\.(\w+)\)/g, 'for(let $1=$2,$1_end=$3;$1<$1_end;$1++)')
        .replace(/for\s*\((\w+) in \[/g, 'for(const $1 of [')
    );
  const f = new Function(...NAMES.slice(0, params), js(code.slice(0, cut)) + ' return ' + js(code.slice(cut)));
  cache.set(key, f);
  return f;
}

export function simulate(
  doc,
  {
    globals = new Map(),
    post = () => {},
    spawn = () => {},
    restart = () => {},
    player = 0,
    playerName = 'GUEST',
    store = new Map(),
    cloud = (n, port, v, answer) => {},
    code,
    sound = (n, port, begun) => {
      if (port === 0) begun();
    },
  } = {}
) {
  const b = doc.data.behavior;
  const nodes = new Map(b.nodes.map(n => [String(n.id), n]));
  const out = new Map();
  const st = new Map();
  const seen = new Map();
  const props = {};
  let boxes;
  let evals = 0;
  let depth = 0;
  let deepest = 0;
  // clear stale caches in case the doc was edited between runs
  for (const n of b.nodes) n[OUT] = n[RUN] = undefined;
  for (const l of b.links) {
    const [from, to] = Array.isArray(l) ? l : [l.output_id, l.input_id];
    const [, t, i] = /^(.+)i(\d+)$/.exec(to);
    if (!out.has(from)) out.set(from, []);
    out.get(from).push([nodes.get(t), +i]);
  }
  for (const l of out.values()) l.sort((p, q) => p[0].y - q[0].y || p[0].x - q[0].x || p[1] - q[1]);
  const state = n => {
    if (!st.has(n.id))
      st.set(n.id, {
        v: kind(n) === 'NumberList' ? [...(n.startVal ?? [])] : n.startVal ?? 0,
        in: NAMES.map((_, i) => n['default' + i] ?? 0),
        n: undefined,
      });
    return st.get(n.id);
  };
  const send = (n, o, v) => {
    for (const [t, i] of ((n[OUT] ??= [])[o] ??= out.get(`${n.id}o${o}`) ?? [])) {
      depth++;
      deepest = Math.max(deepest, depth);
      if (depth > 1700) throw new Error('deeper than 1,700 steps: Flowlab would cut this branch');
      arrive(t, i, v);
      depth--;
    }
  };
  function arrive(n, i, v) {
    evals++;
    const s = state(n);
    switch (kind(n)) {
      case 'Expression': {
        const params = n.params ?? 2;
        if (i < params) s.in[i] = v;
        else send(n, 0, (n[RUN] ??= toJs(n.expression, params))(...s.in.slice(0, params)));
        break;
      }
      case 'Global':
      case 'CustomProperty': {
        const m = kind(n) === 'Global' ? globals : (st.own ??= new Map());
        const old = m.get(n.tag) ?? (n.dataType === 3 ? [] : 0);
        if (i === 1) send(n, 0, old);
        else {
          m.set(n.tag, i ? old + v : v);
          if (i === 2) send(n, 0, old + v);
        }
        break;
      }
      case 'Value':
        if (i === 0) s.v = v;
        else {
          if (i === 2) s.v += v;
          send(n, 0, s.v);
        }
        break;
      case 'NumberList':
        if (i === 0) s.v = n.copy ? v.slice() : v;
        else if (i === 1) s.v.push(v);
        else if (i === 2) send(n, 0, s.v);
        else if (i === 3) {
          if (s.v[v - 1] === undefined) throw new Error(`list ${n.name ?? n.id}: no entry ${v}`);
          send(n, 1, s.v[v - 1]);
        } else if (i === 6) {
          const at = s.v.indexOf(v);
          send(n, 4, at + 1);
        }
        break;
      case 'Repeater':
        if (i === 0) s.n = v;
        else if (i === 2) s.stop = true;
        else {
          const c = s.n ?? n.repeatCount ?? 0;
          s.stop = false;
          for (let k = 0; k < c && !s.stop; k++) send(n, 0, 1);
          send(n, 1, 1);
        }
        break;
      case 'Filter': {
        if (i === 0) s.gate = v;
        else {
          const g = s.gate ?? n.gateVal ?? 0;
          const mode = n.mode ?? 'greater than';
          const pass =
            mode === 'greater than'
              ? v > g
              : mode === 'less than'
              ? v < g
              : mode === 'equal to'
              ? v === g
              : mode === 'not equal to'
              ? v !== g
              : mode === 'greater than or equal to'
              ? v >= g
              : mode === 'less than or equal to'
              ? v <= g
              : (() => {
                  throw new Error(`Filter: unsupported mode "${mode}"`);
                })();
          send(n, pass ? 0 : 1, v);
        }
        break;
      }
      case 'Router':
        if (i === 0) s.n = v;
        else send(n, Math.max(1, Math.min(n.routes ?? 2, Math.floor(s.n) || 1)) - 1, v);
        break;
      case 'TextList':
        if (i === 3) {
          if (n.startVal[v - 1] === undefined) throw new Error(`text list: no entry ${v}`);
          send(n, 1, n.startVal[v - 1]);
        } else throw new Error('Text List: only "one" is simulated');
        break;
      case 'Code':
        if (!code) {
          seen.set(n.id, { ...seen.get(n.id), [i]: v });
          break;
        }
        s.ports ??= Object.fromEntries(
          n.ports.inputs.map(p => [p.name, p.type.endsWith('List') ? [] : p.type === 'Text' ? '' : 0])
        );
        if (i < n.ports.inputs.length) {
          s.ports[n.ports.inputs[i].name] = v;
        } else {
          const port = name => n.ports.outputs.findIndex(p => p.name === name);
          code(n, s.ports, (name, w) => send(n, port(name), w));
        }
        break;
      case 'Spawn':
        if (i === 2) spawn(n.entityClassId);
        break;
      case 'RestartGame':
        restart();
        break;
      case 'Message':
        post(n.msg, n.targetClassId, v);
        send(n, 0, 1);
        break;
      case 'SoundEffect':
        seen.set(n.id, { ...seen.get(n.id), [i]: v });
        sound(n, i, () => send(n, 0, 1));
        break;
      case 'LockedMouse':
        seen.set(n.id, { ...seen.get(n.id), [i]: v });
        s.want = i === 0;
        break;
      case 'FullScreen':
        if (i > 2) break;
        s.on = i === 2 ? !s.on : i === 0;
        send(n, s.on ? 0 : 1, 1);
        break;
      case 'UserInfo':
        send(n, 0, player);
        send(n, 1, playerName);
        break;
      case 'Storage':
        if (i === 0) store.set(n.storageKey, JSON.stringify(v));
        send(n, 0, store.has(n.storageKey) ? JSON.parse(store.get(n.storageKey)) : []);
        break;
      case 'CloudStorage':
        // 1 = save, 2 = load -> outputs on 0 (saved), 1 (loaded), or 3 (failed)
        if (i === 0) s.name = v;
        else cloud(s.name, i, v, (port, w) => send(n, port, w));
        break;
      default:
        seen.set(n.id, { ...seen.get(n.id), [i]: v });
        props[kind(n)] = { ...props[kind(n)], [i]: v };
    }
  }
  const triggers = [...nodes.values()]
    .filter(n =>
      ['Once', 'Always', 'Keyboard', 'Timer', 'MouseClick', 'LockedMouse', 'MouseMove', 'MouseWheel'].includes(kind(n))
    )
    .sort((p, q) => p.x - q.x || p.y - q.y);
  let t = 0;
  const timerFires = n => {
    const ticks = Math.max(1, Math.round((n.delay ?? 10) * 6));
    const count = n.count ?? 1;
    return t % ticks === 0 && (count === 0 || t / ticks <= count);
  };
  return {
    globals,
    seen,
    props,
    nodes,
    state,
    get evals() {
      return evals;
    },
    get deepest() {
      return deepest;
    },
    own: tag => st.own?.get(tag),
    setOwn: (tag, v) => {
      (st.own ??= new Map()).set(tag, v);
    },
    // fire all Once triggers
    start() {
      evals = 0;
      t = 0;
      for (const n of triggers) if (kind(n) === 'Once') send(n, 0, 1);
      t = 1;
      return this;
    },
    tick(keys = {}) {
      evals = 0;
      for (const n of triggers) {
        const k = kind(n);
        const s = state(n);
        if (k === 'Always' || (k === 'Once' && !t) || (k === 'Timer' && t && timerFires(n))) {
          send(n, 0, 1);
        } else if (k === 'LockedMouse') {
          if (keys.unlock) s.want = false;
          if (!!s.want !== !!s.on) {
            s.on = s.want;
            send(n, s.on ? 0 : 1, 1);
          }
          if (keys.mouseX && s.on) send(n, 2, keys.mouseX);
        } else if (k === 'MouseMove') {
          if (keys.at && keys.at.join() !== s.at) {
            s.at = keys.at.join();
            send(n, 0, keys.at[0]);
            send(n, 1, keys.at[1]);
          }
        } else if (k === 'MouseWheel') {
          if (keys.wheel) send(n, 0, keys.wheel);
        } else if (k === 'Keyboard' || k === 'MouseClick') {
          const key = keys[n.keyCode ?? (n.rightClick ? 'right' : 'mouse')];
          // 'up only' = pressed+released same frame, 'down only' = pressed and lost focus before release
          if (key === 'up only' || key === 'down only') send(n, key === 'up only' ? 1 : 0, 1);
          else if (!!key !== !!s.held) {
            s.held = !!key;
            send(n, s.held ? 0 : 1, 1);
          }
        }
      }
      t++;
      return this;
    },
    mail(msg, v = 1) {
      evals = 0;
      boxes ??= Map.groupBy(
        [...nodes.values()].filter(n => kind(n) === 'Mailbox'),
        n => n.msg
      );
      for (const n of boxes.get(msg) ?? []) send(n, 0, v);
      return this;
    },
  };
}
