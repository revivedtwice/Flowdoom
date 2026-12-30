// Doom map ID lookup tables: thing types, linedef specials, and sector effects
import { DECORATIONS } from './decorations.mjs';

// DoomEd thing ID -> internal name
export const THINGS = {
  // monsters
  3004: 'zombie', 9: 'sergeant', 65: 'chaingunner', 3001: 'imp', 3002: 'demon', 58: 'spectre', 3006: 'lostsoul', 3005: 'cacodemon', 69: 'hellknight',
  3003: 'baron', 68: 'arachnotron', 71: 'painelemental', 66: 'revenant', 67: 'mancubus', 64: 'archvile', 7: 'mastermind', 16: 'cyberdemon',
  84: 'ss', 72: 'keen', 88: 'bossbrain', 89: 'bossspitter', 87: 'bosstarget',
  // weapons
  2005: 'chainsaw', 2001: 'shotgun', 82: 'supershotgun', 2002: 'chaingun', 2003: 'launcher', 2004: 'plasma', 2006: 'bfg',
  // ammunition
  2007: 'clip', 2048: 'bulletbox', 2008: 'shells', 2049: 'shellbox', 2010: 'rocket', 2046: 'rocketbox', 2047: 'cells', 17: 'cellpack', 8: 'backpack',
  // health, armor, power-ups
  2011: 'stimpack', 2012: 'medikit', 2014: 'bonus', 2015: 'armorbonus', 2018: 'armor', 2019: 'bluearmor', 2013: 'soulsphere', 83: 'megasphere',
  2023: 'berserk', 2025: 'suit', 2024: 'invisibility', 2022: 'invulnerability', 2045: 'visor', 2026: 'mapitem',
  // keys
  5: 'bluekey', 6: 'yellowkey', 13: 'redkey', 40: 'blueskull', 39: 'yellowskull', 38: 'redskull',
  2035: 'barrel',
  // decorations
  ...Object.fromEntries(Object.entries(DECORATIONS).map(([kind, d]) => [d.type, kind])),
};
export const START = 1;
export const TELEPORT_TARGET = 14;

// multiplayer starts (unused)
export const OTHER_STARTS = new Set([2, 3, 4, 11]);

// sector special -> behavior (`hurt` = floor damage, `note` = unsupported quirk)
export const EFFECTS = {
  1: { effect: 'flicker' }, 2: { effect: 'fast' }, 3: { effect: 'slow' }, 4: { effect: 'fast', hurt: 20 }, 5: { hurt: 10 }, 7: { hurt: 5 },
  8: { effect: 'glow' }, 9: { secret: true }, 10: { moves: ['close', { after: 30 }] },
  11: { hurt: 20, note: 'the level does not end when this floor has nearly killed you' }, 12: { effect: 'slow' }, 13: { effect: 'fast' },
  14: { moves: ['door', { after: 300 }] }, 16: { hurt: 20 }, 17: { effect: 'fire' },
};

// linedef trigger codes: D = door, S = switch, W = walkover, G = gunshot; 1 = once, R = repeatable
export const TRIGGERS = {
  D1: { byHand: true, once: true }, DR: { byHand: true }, S1: { on: 'use', once: true }, SR: { on: 'use' },
  W1: { on: 'walk', once: true }, WR: { on: 'walk' }, G1: { on: 'shot', once: true }, GR: { on: 'shot' },
};

const blue = { key: 'blue' };
const yellow = { key: 'yellow' };
const red = { key: 'red' };
const fast = { fast: true };
const stay = { stay: true };
const monsters = { monsters: true };

// classic Doom linedef special -> [trigger, action, details]
// `stay` = stays open; `by`/`to`/`step`/`more` = target height & offsets from neighboring sectors
// (`lowest`/`highest`/`next` floor, lowest `ceiling`, or `picture` = height of shortest lower texture)
export const ACTIONS = {
  // doors
  1: ['DR', 'door'], 26: ['DR', 'door', blue], 27: ['DR', 'door', yellow], 28: ['DR', 'door', red], 117: ['DR', 'door', fast],
  31: ['D1', 'door', stay], 32: ['D1', 'door', { ...stay, ...blue }], 33: ['D1', 'door', { ...stay, ...red }],
  34: ['D1', 'door', { ...stay, ...yellow }],
  118: ['D1', 'door', { ...stay, ...fast }],
  2: ['W1', 'door', stay], 4: ['W1', 'door', monsters], 86: ['WR', 'door', stay], 90: ['WR', 'door'], 105: ['WR', 'door', fast],
  108: ['W1', 'door', fast],
  106: ['WR', 'door', { ...stay, ...fast }], 109: ['W1', 'door', { ...stay, ...fast }], 46: ['GR', 'door', stay],
  29: ['S1', 'door'], 63: ['SR', 'door'], 103: ['S1', 'door', stay], 61: ['SR', 'door', stay], 111: ['S1', 'door', fast], 114: ['SR', 'door', fast],
  112: ['S1', 'door', { ...stay, ...fast }], 115: ['SR', 'door', { ...stay, ...fast }],
  133: ['S1', 'door', { ...stay, ...fast, ...blue }], 99: ['SR', 'door', { ...stay, ...fast, ...blue }],
  135: ['S1', 'door', { ...stay, ...fast, ...red }], 134: ['SR', 'door', { ...stay, ...fast, ...red }],
  137: ['S1', 'door', { ...stay, ...fast, ...yellow }], 136: ['SR', 'door', { ...stay, ...fast, ...yellow }],
  3: ['W1', 'close'], 75: ['WR', 'close'], 107: ['WR', 'close', fast], 110: ['W1', 'close', fast], 50: ['S1', 'close'], 42: ['SR', 'close'],
  113: ['S1', 'close', fast], 116: ['SR', 'close', fast], 16: ['W1', 'close', { opens: true }], 76: ['WR', 'close', { opens: true }],
  // lifts
  10: ['W1', 'lift', monsters], 88: ['WR', 'lift', monsters], 21: ['S1', 'lift'], 62: ['SR', 'lift'], 121: ['W1', 'lift', fast],
  120: ['WR', 'lift', fast],
  122: ['S1', 'lift', fast], 123: ['SR', 'lift', fast], 53: ['W1', 'lift', { note: 'never stops in Doom, here it goes once per crossing' }],
  87: ['WR', 'lift', { note: 'never stops in Doom, here it goes once per crossing' }],
  // floors that go down
  38: ['W1', 'floor', { to: 'lowest' }], 82: ['WR', 'floor', { to: 'lowest' }], 23: ['S1', 'floor', { to: 'lowest' }],
  60: ['SR', 'floor', { to: 'lowest' }],
  37: ['W1', 'floor', { to: 'lowest' }], 84: ['WR', 'floor', { to: 'lowest' }], 19: ['W1', 'floor', { to: 'highest' }],
  83: ['WR', 'floor', { to: 'highest' }],
  102: ['S1', 'floor', { to: 'highest' }], 45: ['SR', 'floor', { to: 'highest' }],
  36: ['W1', 'floor', { to: 'highest', more: 8, ...fast }], 98: ['WR', 'floor', { to: 'highest', more: 8, ...fast }],
  71: ['S1', 'floor', { to: 'highest', more: 8, ...fast }], 70: ['SR', 'floor', { to: 'highest', more: 8, ...fast }],
  // floors that go up
  5: ['W1', 'raise', { to: 'ceiling' }], 91: ['WR', 'raise', { to: 'ceiling' }], 101: ['S1', 'raise', { to: 'ceiling' }],
  64: ['SR', 'raise', { to: 'ceiling' }], 24: ['G1', 'raise', { to: 'ceiling' }],
  56: ['W1', 'raise', { to: 'ceiling', more: -8 }], 94: ['WR', 'raise', { to: 'ceiling', more: -8 }],
  55: ['S1', 'raise', { to: 'ceiling', more: -8 }],
  65: ['SR', 'raise', { to: 'ceiling', more: -8 }],
  58: ['W1', 'raise', { by: 24 }], 92: ['WR', 'raise', { by: 24 }], 59: ['W1', 'raise', { by: 24 }], 93: ['WR', 'raise', { by: 24 }],
  15: ['S1', 'raise', { by: 24 }], 66: ['SR', 'raise', { by: 24 }], 14: ['S1', 'raise', { by: 32 }], 67: ['SR', 'raise', { by: 32 }],
  140: ['S1', 'raise', { by: 512 }], 30: ['W1', 'raise', { to: 'picture' }], 96: ['WR', 'raise', { to: 'picture' }],
  18: ['S1', 'raise', { to: 'next' }], 69: ['SR', 'raise', { to: 'next' }], 119: ['W1', 'raise', { to: 'next' }],
  128: ['WR', 'raise', { to: 'next' }],
  20: ['S1', 'raise', { to: 'next' }], 68: ['SR', 'raise', { to: 'next' }], 22: ['W1', 'raise', { to: 'next' }], 95: ['WR', 'raise', { to: 'next' }],
  47: ['G1', 'raise', { to: 'next' }], 129: ['WR', 'raise', { to: 'next', ...fast }], 130: ['W1', 'raise', { to: 'next', ...fast }],
  131: ['S1', 'raise', { to: 'next', ...fast }], 132: ['SR', 'raise', { to: 'next', ...fast }],
  // stairs & donut (center pillar lowers while outer ring rises)
  7: ['S1', 'stairs', { step: 8, speed: .25 }], 8: ['W1', 'stairs', { step: 8, speed: .25 }], 127: ['S1', 'stairs', { step: 16, speed: 4 }],
  100: ['W1', 'stairs', { step: 16, speed: 4 }], 9: ['S1', 'donut'],
  // ceilings
  25: ['W1', 'crusher'], 73: ['WR', 'crusher'], 49: ['S1', 'crusher'], 6: ['W1', 'crusher', fast], 77: ['WR', 'crusher', fast],
  141: ['W1', 'crusher'],
  40: ['W1', 'ceiling'], 41: ['S1', 'close', { speed: 1 }],
  43: ['SR', 'close', { speed: 1 }], 44: ['W1', 'close', { speed: 1, note: 'a ceiling that stops 8 units above the floor in Doom goes all the way down' }],
  72: ['WR', 'close', { speed: 1, note: 'a ceiling that stops 8 units above the floor in Doom goes all the way down' }], 57: ['W1', 'other', { note: 'a line that stops a crusher' }],
  74: ['WR', 'other', { note: 'a line that stops a crusher' }], 54: ['W1', 'other', { note: 'a line that stops a lift' }],
  89: ['WR', 'other', { note: 'a line that stops a lift' }],
  // lights
  12: ['W1', 'light', { to: 'brightest' }], 80: ['WR', 'light', { to: 'brightest' }], 104: ['W1', 'light', { to: 'darkest' }],
  13: ['W1', 'light', { to: 255 }], 81: ['WR', 'light', { to: 255 }], 138: ['SR', 'light', { to: 255 }],
  35: ['W1', 'light', { to: 35 }], 79: ['WR', 'light', { to: 35 }], 139: ['SR', 'light', { to: 35 }], 17: ['W1', 'light', { to: 'flashing' }],
  48: ['W1', 'other', { note: 'a wall whose picture scrolls' }],
  // teleports & level exits
  39: ['W1', 'teleport', monsters], 97: ['WR', 'teleport', monsters], 125: ['W1', 'teleport', { only: 'monsters' }],
  126: ['WR', 'teleport', { only: 'monsters' }], 11: ['S1', 'exit'], 52: ['W1', 'exit'], 51: ['S1', 'secretexit'], 124: ['W1', 'secretexit'],
};

const down = ['floor', { to: 'lowest' }];

// maps with special boss-death triggers (E1M8, MAP07, etc.)
export const BOSS_MAPS = {
  E1M8: [{ kind: 'baron', tag: 666, does: down }], E2M8: [{ kind: 'cyberdemon', exit: true }], E3M8: [{ kind: 'mastermind', exit: true }],
  E4M6: [{ kind: 'cyberdemon', tag: 666, does: ['door', { ...stay, ...fast }] }], E4M8: [{ kind: 'mastermind', tag: 666, does: down }],
  MAP07: [{ kind: 'mancubus', tag: 666, does: down }, { kind: 'arachnotron', tag: 667, does: ['raise', { to: 'picture' }] }],
  MAP30: [{ kind: 'bossbrain', exit: true }], MAP32: [{ kind: 'keen', tag: 666, does: ['door', stay] }],
};

// pick sky texture name from map name (E1M1 -> SKY1, MAP15 -> SKY2, etc.)
export function skyOf(name) {
  const episode = Number(/^E(\d)M\d$/.exec(name)?.[1] ?? 0);
  const number = Number(/^MAP(\d\d)$/.exec(name)?.[1] ?? 0);
  return 'SKY' + (episode || (number > 20 ? 3 : number > 11 ? 2 : 1));
}

const LOCKS = { 1: red, 2: blue, 3: yellow, 4: red, 5: blue, 6: yellow, 129: red, 130: blue, 131: yellow };

// common ZDoom/Hexen action specials (speeds are in 1/8 map units per tic)
export const ZDOOM_ACTIONS = {
  10: () => ['close'],
  11: (tag, speed) => ['door', { ...stay, ...speed >= 64 && fast }],
  12: (tag, speed) => ['door', speed >= 64 ? fast : {}],
  13: (tag, speed, wait, lock) => ['door', { ...speed >= 64 && fast, ...LOCKS[lock], ...!wait && stay }],
  20: (tag, speed, by) => ['floor', { by, ...speed >= 32 && fast }],
  21: (tag, speed) => ['floor', { to: 'lowest', ...speed >= 32 && fast }],
  23: (tag, speed, by) => ['raise', { by, ...speed >= 32 && fast }],
  25: (tag, speed) => ['raise', { to: 'next', ...speed >= 32 && fast }],
  62: (tag, speed) => ['lift', speed >= 64 ? fast : {}],
  70: () => ['teleport', {}],
  217: (tag, speed, step) => ['stairs', { step, speed: speed / 8 }],
  238: (tag, speed) => ['raise', { to: 'ceiling', ...speed >= 32 && fast }],
  242: (tag, speed, adjust) => ['floor', { to: 'highest', more: adjust ? adjust - 128 : 0, ...speed >= 32 && fast }],
  243: () => ['exit'],
  244: () => ['secretexit'],
};
