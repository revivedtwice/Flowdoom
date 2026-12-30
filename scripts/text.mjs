// Helpers for writing multi-line Haxe Expressions in JS without losing your mind.
// Flowlab only takes a single line, so `hx` flattens it.

// strip // comments and collapse lines into one string
export const hx = (strings, ...values) =>
  String.raw({ raw: strings }, ...values)
    .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/.*$/gm, m => (m.startsWith('//') ? '' : m))
    .replace(/\s*\n\s*/g, ' ')
    .trim();

// substitute Expression inputs (e.g. { C: '16' }, wrap compound expressions in parens) and optionally wrap the return expr
export function inline(code, inputs = {}, wrap = r => r) {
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
  const swap = s =>
    s.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\.[A-Za-z_]\w*|\b[A-F]\b/g, m =>
      m.length === 1 ? (inputs[m] ?? m) : m
    );
  return `${swap(code.slice(0, cut))} ${wrap(swap(code.slice(cut).trim()))}`.trim();
}

// array lookup snippet
export const pick = (list, index) => `[${list}][Math.floor(${index})]`;

// unpack x and y out of a single packed position number
export const place = (v, x, y) => `var ${x}=Math.floor(${v}/1048576)/256; var ${y}=(${v}%1048576)/256; `;
