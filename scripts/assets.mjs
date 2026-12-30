// Exports Freedoom's walls, flats, sprites and HUD graphics as PNGs
// run: node scripts/assets.mjs freedoom1.wad art
import fs from 'node:fs';
import path from 'node:path';
import { open } from './wad.mjs';
import { readRaw } from './wadread.mjs';
import { writePng } from './png.mjs';

const [file, out] = process.argv.slice(2);
if (!out) {
  console.log('Usage: node scripts/assets.mjs freedoom1.wad art');
  process.exit(1);
}
const wad = open(file);
const names = wad.dir.map(l => l.name);
if (!names.includes('PLAYPAL')) {
  console.log(`${file} has no PLAYPAL palette lump, can't export PNGs from it.`);
  process.exit(1);
}
const between = (a, b) => {
  const from = names.indexOf(a);
  const to = names.indexOf(b);
  return from < 0 || to <= from ? [] : names.slice(from + 1, to);
};
const count = {};
const skipped = [];

function save(folder, name, p) {
  const px = new Uint8Array(p.w * p.h * 4);
  p.px.forEach((v, i) => {
    if (v >= 0) px.set([...wad.color(v), 255], i * 4);
  });
  fs.mkdirSync(path.join(out, folder), { recursive: true });
  writePng(path.join(out, folder, name.toLowerCase().replace(/[\\[\]^]/g, '_') + '.png'), p.w, p.h, px);
  count[folder] = (count[folder] ?? 0) + 1;
}

// grab textures & flats from Episode 1 (or every map if it's a Doom II WAD)
const episode = wad.maps().filter(n => n.startsWith('E1'));
const walls = new Set();
const flats = new Set();
for (const name of episode.length ? episode : wad.maps()) {
  const map = readRaw(wad.map(name));
  for (const line of map.lines) {
    for (const side of [line.front, line.back]) {
      if (!side) continue;
      for (const t of [side.over, side.step, side.wall]) if (t && t !== '-') walls.add(t.toUpperCase());
    }
  }
  for (const s of map.sectors) flats.add(s.floorFlat).add(s.ceilFlat);
}

// if any frame of a Doom animation is used, pull in the whole sequence
function addAnimations(set, list, animations) {
  for (const [first, last] of animations.map(a => a.split(' '))) {
    if (!list.includes(first) || !list.includes(last)) continue;
    const frames = list.slice(list.indexOf(first), list.indexOf(last) + 1);
    if (frames.some(n => set.has(n))) frames.forEach(n => set.add(n));
  }
}
const allFlats = between('F_START', 'F_END');
addAnimations(
  walls,
  [...wad.textures.keys()],
  [
    'BLODGR1 BLODGR4',
    'SLADRIP1 SLADRIP3',
    'BLODRIP1 BLODRIP4',
    'FIREWALA FIREWALL',
    'GSTFONT1 GSTFONT3',
    'FIRELAV3 FIRELAVA',
    'FIREMAG1 FIREMAG3',
    'FIREBLU1 FIREBLU2',
    'ROCKRED1 ROCKRED3',
  ]
);
addAnimations(flats, allFlats, ['NUKAGE1 NUKAGE3', 'FWATER1 FWATER4', 'LAVA1 LAVA4', 'BLOOD1 BLOOD3']);

// include the matching on/off texture for every switch
for (const n of [...walls]) {
  if (!/^SW[12]/.test(n)) continue;
  const other = 'SW' + (n[2] === '1' ? 2 : 1) + n.slice(3);
  if (wad.textures.has(other)) walls.add(other);
}

for (const n of walls) wad.textures.has(n) ? save('textures', n, wad.texture(n)) : skipped.push(n);
for (const sky of episode.length ? ['SKY1'] : ['SKY1', 'SKY2', 'SKY3'])
  if (wad.textures.has(sky)) save('textures', sky, wad.texture(sky));
for (const n of flats) {
  if (n === 'F_SKY1') continue;
  allFlats.includes(n) ? save('flats', n, wad.flat(n)) : skipped.push(n);
}

const SPRITES = {
  monsters: 'BOSS POSS SARG SPOS TROO CYBR HEAD SKUL SPID BBRN BOS2 BSPI CPOS FATT KEEN PAIN SKEL SSWV VILE',
  effects: 'APBX APLS BAL1 BAL2 BAL7 BEXP BFE1 BFE2 BFS1 BLUD IFOG MISL PLSE PLSS PUFF TFOG FATB FBXP FIRE',
  player: 'PLAY',
  weapons: 'BFGF BFGG CHGF CHGG MISF MISG PISF PISG PLSF PLSG PUNG SAWG SHTF SHTG SHT2',
  items:
    'AMMO ARM1 ARM2 BFUG BKEY BON1 BON2 BPAK BROK BSKU CELL CELP CLIP CSAW LAUN MEDI MEGA MGUN PINS PINV PIST PLAS PMAP PSTR PVIS RKEY ROCK RSKU SBOX SGN2 SHEL SHOT SOUL STIM SUIT YKEY YSKU',
  scenery:
    'BAR1 CAND CBRA CEYE COL1 COL2 COL3 COL4 COL5 COL6 COLU ELEC FCAN FSKU GOR1 GOR2 GOR3 GOR4 GOR5 POL1 POL2 POL3 POL4 POL5 POL6 SMBT SMGT SMIT SMRT SMT2 BRS1 HDB1 HDB2 HDB3 HDB4 HDB5 HDB6 POB1 POB2 TBLU TGRN TLMP TLP2 TRE1 TRE2 TRED',
};
for (const n of between('S_START', 'S_END')) {
  const folder = Object.keys(SPRITES).find(k => SPRITES[k].split(' ').includes(n.slice(0, 4)));
  folder ? save('sprites/' + folder, n, wad.patch(n)) : skipped.push(n);
}

const HUD = /^(STBAR|STARMS|STTNUM\d|STTPRCNT|STYSNUM\d|STGNUM\d|STKEYS\d|STF(ST|TR|TL|OUCH|EVL|KILL|DEAD|GOD)\w*)$/;
for (const n of names) if (HUD.test(n)) save('hud', n, wad.patch(n));

console.log(count, 'skipped:', skipped.join(' '));
