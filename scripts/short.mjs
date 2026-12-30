// Minifies local var/fn names in Haxe Custom Behavior code so it fits under Flowlab's 51,200 char limit.
// Leaves ports, setX outputs, property accesses (.foo), and Haxe keywords untouched.
// Note: in `var a = 1, b = 2` it only picks up `a`.
const WORDS =
  'var function if else for while do return break continue in new true false null switch case default ' +
  'Math Std Int Float Bool Void Array String Date StringBuf cast untyped throw try catch this';
const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const IDENT = LETTERS + '0123456789_';
const TOKENS =
  /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\.\.\.|\.[A-Za-z_]\w*|\d[\w.]*?(?=\.\.\.)|\d[\w]*(?:\.\d+)?(?:[eE][+-]?\d+)?|[A-Za-z_]\w*/g;

function* names() {
  for (const a of LETTERS) yield a;
  for (const a of LETTERS) for (const b of IDENT) yield a + b;
}

// expects comment-free Haxe source; `ports` = input/output port names to preserve
export function short(text, ports = []) {
  const keep = new Set([...WORDS.split(' '), ...ports]);
  const declared = new Set();
  const code = text.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""');

  for (const m of code.matchAll(/\b(?:var|function)\s+([A-Za-z_]\w*)|\bfor\s*\(\s*([A-Za-z_]\w*)\s+in\b/g))
    declared.add(m[1] ?? m[2]);

  for (const m of code.matchAll(/\bfunction(?:\s+\w+)?\s*\(([^)]*)\)/g)) {
    let depth = 0;
    let start = 0;
    const params = m[1];
    for (let i = 0; i <= params.length; i++) {
      const c = params[i];
      if (c === '<' || c === '(' || c === '[' || c === '{') depth++;
      else if (c === '>' || c === ')' || c === ']' || c === '}') depth--;
      else if ((c === ',' || i === params.length) && depth === 0) {
        const n = params.slice(start, i).trim().match(/^\??([A-Za-z_]\w*)/);
        if (n) declared.add(n[1]);
        start = i + 1;
      }
    }
  }

  // keep names interpolated inside '$name' strings
  for (const [str] of text.matchAll(/'(?:[^'\\]|\\.)*'/g))
    for (const [, expr] of str.matchAll(/\$(\w+|\{[^}]*\})/g))
      for (const n of expr.match(/[A-Za-z_]\w*/g) ?? []) keep.add(n);

  // keep object-literal field names ({ foo: ... }) without catching typed fn params (a:Int, b:Float)
  const stack = [];
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '{' || c === '(' || c === '[') stack.push(c);
    else if (c === '}' || c === ')' || c === ']') stack.pop();
    if ((c === '{' || c === ',') && stack[stack.length - 1] === '{') {
      const m = code.slice(i + 1).match(/^\s*([A-Za-z_]\w*)\s*:/);
      if (m) keep.add(m[1]);
    }
  }

  for (const n of [...declared]) if (keep.has(n) || /^set[A-Z]/.test(n)) declared.delete(n);
  const count = new Map();
  for (const t of text.match(TOKENS) ?? []) if (/^[A-Za-z_]/.test(t)) count.set(t, (count.get(t) ?? 0) + 1);
  // give the shortest names to whichever identifiers show up the most
  const taken = new Set([...keep, ...[...count.keys()].filter(n => !declared.has(n))]);
  const free = names();
  const to = new Map();
  for (const n of [...declared].filter(n => count.has(n)).sort((a, b) => count.get(b) - count.get(a))) {
    let s;
    do s = free.next().value;
    while (taken.has(s));
    to.set(n, s);
  }
  return text.replace(TOKENS, t => to.get(t) ?? t);
}
