// Compiles and runs a Flowlab Custom Behavior locally using Haxe (set HAXE env var if not on PATH).
// Declare ports at the top of the .hx file like:
//
//   // @in hp Number
//   // @out left Number
//
// Then compile('file.hx').run({ hp: 100 }) returns the outputs.
// Note: Flowlab can still reject stuff that compiles fine here since it doesn't specify its exact Haxe version.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const HX = { Number: 'Float', Text: 'String', NumberList: 'Array<Float>', TextList: 'Array<String>' };
const cap = s => s[0].toUpperCase() + s.slice(1);

export function ports(body) {
  const pick = d =>
    [...body.matchAll(new RegExp(`^// @${d} (\\w+) (\\w+)\\s*$`, 'gm'))].map(([, name, type]) => {
      if (!HX[type]) throw new Error(`${name}: type must be ${Object.keys(HX).join(', ')}`);
      return { name, type };
    });
  return { inputs: pick('in'), outputs: pick('out') };
}

export function compile(file, haxe = process.env.HAXE || 'haxe') {
  const body = fs.readFileSync(file, 'utf8');
  const p = ports(body);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haxekit-'));
  const src =
    `@:expose class Body {\n static function main() {}\n public static function run(${p.inputs
      .map(i => `${i.name}:${HX[i.type]}`)
      .join(', ')}):Dynamic {\n` +
    `  var __o:Dynamic = {}; var print = function(v:Dynamic) trace(v);\n` +
    p.outputs
      .map(o => `  var set${cap(o.name)} = function(v:${HX[o.type]}) Reflect.setField(__o, "${o.name}", v);\n`)
      .join('') +
    `  __body(${[...p.inputs.map(i => i.name), 'print', ...p.outputs.map(o => 'set' + cap(o.name))].join(
      ', '
    )});\n  return __o;\n }\n` +
    ` static function __body(${[
      ...p.inputs.map(i => `${i.name}:${HX[i.type]}`),
      'print:Dynamic->Void',
      ...p.outputs.map(o => `set${cap(o.name)}:${HX[o.type]}->Void`),
    ].join(', ')}):Void {\n${body}\n }\n}\n`;
  let mod;
  try {
    fs.writeFileSync(path.join(dir, 'Body.hx'), src);
    execFileSync(haxe, ['-cp', dir, '-main', 'Body', '-js', path.join(dir, 'body.cjs')], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    mod = createRequire(import.meta.url)(path.join(dir, 'body.cjs'));
  } catch (e) {
    if (e.code === 'ENOENT')
      throw new Error(
        'Haxe compiler not found. Install Haxe 4.3 (haxe.org) or set the HAXE variable to the path of haxe.exe.'
      );
    const detail = e.stderr?.toString('utf8').trim() || e.stdout?.toString('utf8').trim() || e.message;
    throw new Error(`${path.basename(file)} does not compile:\n${detail}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { ports: p, run: inputs => mod.Body.run(...p.inputs.map(i => inputs[i.name])) };
}
