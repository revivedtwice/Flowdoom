// Parses a Doom map (classic binary or UDMF) into plain JS arrays:
//
// corners: [[x, y]]
// lines:   { a, b, front, back, tag, number, action: [trigger, what, details] | null,
//            block: true | 'monsters', quiet: block sound, hangOver, standLow: upper/lower unpegged, map: 'wall' | 'never' }
// sides:   { u, v, over, step, wall, sector }
// sectors: { floor, ceil, floorFlat, ceilFlat, light, tag, effect }
// things:  { x, y, angle, type, skills, ambush }
import { nameAt } from './wad.mjs';
import { ACTIONS, ZDOOM_ACTIONS } from './wadtypes.mjs';

// 0xFFFF = no sidedef on that side of the linedef
const NO_SIDE = 65535;

// slice a binary lump into fixed-size records
const records = (data, size, read) => {
  const count = Math.floor((data?.length ?? 0) / size);
  return Array.from({ length: count }, (_, i) => read(data.subarray(i * size, i * size + size)));
};

function readClassic(parts) {
  const notes = [];
  const sides = records(parts.SIDEDEFS, 30, d => ({
    u: d.readInt16LE(0),
    v: d.readInt16LE(2),
    over: nameAt(d, 4),
    step: nameAt(d, 12),
    wall: nameAt(d, 20),
    sector: d.readUInt16LE(28),
  }));
  const lines = records(parts.LINEDEFS, 14, d => {
    const flags = d.readUInt16LE(4);
    const number = d.readUInt16LE(6);
    const front = d.readUInt16LE(10);
    const back = d.readUInt16LE(12);
    return {
      a: d.readUInt16LE(0),
      b: d.readUInt16LE(2),
      tag: d.readUInt16LE(8),
      number,
      action: ACTIONS[number] ?? null,
      front: front === NO_SIDE ? null : sides[front],
      back: back === NO_SIDE ? null : sides[back],
      block: flags & 1 ? true : flags & 2 ? 'monsters' : undefined,
      quiet: (flags & 64) > 0,
      hangOver: (flags & 8) > 0,
      standLow: (flags & 16) > 0,
      map: flags & 128 ? 'never' : flags & 32 ? 'wall' : undefined,
    };
  });
  return {
    notes,
    lines,
    corners: records(parts.VERTEXES, 4, d => [d.readInt16LE(0), d.readInt16LE(2)]),
    sectors: records(parts.SECTORS, 26, d => ({
      floor: d.readInt16LE(0),
      ceil: d.readInt16LE(2),
      floorFlat: nameAt(d, 4),
      ceilFlat: nameAt(d, 12),
      light: d.readInt16LE(20),
      effect: d.readInt16LE(22),
      tag: d.readInt16LE(24),
    })),
    // thing flags: 1 easy, 2 normal, 4 hard, 8 ambush, 16 multiplayer-only
    things: records(parts.THINGS, 10, d => {
      const flags = d.readUInt16LE(8);
      return {
        x: d.readInt16LE(0),
        y: d.readInt16LE(2),
        angle: d.readInt16LE(4),
        type: d.readUInt16LE(6),
        skills: flags & 16 ? 0 : flags & 7,
        ambush: (flags & 8) > 0,
      };
    }),
  };
}

// parse UDMF text into { vertex: [...], linedef: [...], ... }
function parseUdmf(text) {
  const out = { vertex: [], linedef: [], sidedef: [], sector: [], thing: [] };
  // strings, comments, identifiers, numbers, and punctuation
  const parts =
    text.match(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[A-Za-z_]\w*|[-+]?[\d.][\w.+-]*|[{}=;]/g) ?? [];
  const words = parts.filter(w => !/^\/[/*]/.test(w));
  const value = word =>
    word[0] === '"'
      ? word.slice(1, -1).replace(/\\(.)/g, '$1')
      : word === 'true'
      ? true
      : word === 'false'
      ? false
      : Number(word);
  let block = out;
  for (let i = 0; i < words.length; ) {
    const name = words[i].toLowerCase();
    if (words[i + 1] === '=') {
      block[name] = value(words[i + 2]);
      i += 4;
    } else if (words[i + 1] === '{') {
      block = {};
      (out[name] ??= []).push(block);
      i += 2;
    } else if (name === '}') {
      block = out;
      i++;
    } else throw new Error(`Failed to parse UDMF near "${words.slice(i, i + 4).join(' ')}".`);
  }
  return out;
}

// ZDoom splits a linedef's special from its activation flags
function zdoomAction(l) {
  const make = ZDOOM_ACTIONS[l.special];
  if (!make) return null;
  const [what, details = {}] = make(...[0, 1, 2, 3, 4].map(k => l['arg' + k] ?? 0));
  const byHand = what === 'door' && !l.arg0;
  const letter = l.playeruse ? (byHand ? 'D' : 'S') : l.playercross || l.monstercross ? 'W' : l.impact ? 'G' : null;
  if (!letter) return null;
  const by = l.monstercross ? (l.playercross ? { monsters: true } : { only: 'monsters' }) : {};
  return [letter + (l.repeatspecial ? 'R' : '1'), what, { ...details, ...by }];
}

function readUdmf(text) {
  const u = parseUdmf(text);
  const notes = [];
  const zdoom = !/^doom$/i.test(u.namespace ?? 'doom');
  const number = v => v ?? 0;
  if (zdoom) {
    notes.push(
      `This map uses the "${u.namespace}" namespace, so only the most common line actions are supported. ` +
        'Maps in the "Doom" namespace (UDMF or classic binary) keep all of them.'
    );
  }
  const upper = name => (name ?? '-').toUpperCase();
  const sides = u.sidedef.map(s => ({
    u: number(s.offsetx),
    v: number(s.offsety),
    over: upper(s.texturetop),
    step: upper(s.texturebottom),
    wall: upper(s.texturemiddle),
    sector: s.sector,
  }));
  return {
    notes,
    corners: u.vertex.map(v => [v.x, v.y]),
    lines: u.linedef.map(l => ({
      a: l.v1,
      b: l.v2,
      front: sides[l.sidefront] ?? null,
      back: sides[l.sideback] ?? null,
      number: number(l.special),
      tag: zdoom ? number(l.special === 70 ? l.arg1 : l.arg0) : l.arg0 || Math.max(0, number(l.id)),
      target: zdoom && l.special === 70 ? l.arg0 : 0,
      action: zdoom ? zdoomAction(l) : ACTIONS[number(l.special)] ?? null,
      block: l.blocking ? true : l.blockmonsters ? 'monsters' : undefined,
      quiet: l.blocksound === true,
      hangOver: l.dontpegtop === true,
      standLow: l.dontpegbottom === true,
      map: l.dontdraw ? 'never' : l.secret ? 'wall' : undefined,
    })),
    // in ZDoom UDMF, vanilla Doom sector specials are offset by +64
    sectors: u.sector.map(s => ({
      floor: number(s.heightfloor),
      ceil: number(s.heightceiling),
      floorFlat: upper(s.texturefloor),
      ceilFlat: upper(s.textureceiling),
      light: s.lightlevel ?? 160,
      effect: number(s.special) - (zdoom && s.special >= 64 ? 64 : 0),
      tag: number(s.id),
    })),
    things: u.thing.map(t => ({
      x: t.x,
      y: t.y,
      angle: number(t.angle),
      type: t.type,
      ambush: t.ambush === true,
      id: number(t.id),
      skills:
        t.single === false || (zdoom && !t.single)
          ? 0
          : (t.skill1 || t.skill2 ? 1 : 0) + (t.skill3 ? 2 : 0) + (t.skill4 || t.skill5 ? 4 : 0),
    })),
  };
}

// parts = map lumps from wad.map(name)
export function readRaw(parts) {
  if (parts.TEXTMAP) return readUdmf(parts.TEXTMAP.toString('utf8'));
  if (parts.BEHAVIOR)
    throw new Error(
      'Hexen-format maps are not supported here. Convert it to Doom format or UDMF in your map editor first.'
    );
  return readClassic(parts);
}
