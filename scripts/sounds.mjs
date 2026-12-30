// Exports Doom sound effects from a WAD to 16-bit WAV files
// run: node scripts/sounds.mjs freedoom2.wad sounds-wav
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open } from './wad.mjs';

// 1-based sound IDs match this list order
export const NAMES = `
  PISTOL SHOTGN PUNCH RLAUNC BAREXP ITEMUP WPNUP DOROPN DORCLS PSTART PSTOP SWTCHN NOWAY PLPAIN PLDETH OOF
  POSIT1 POSIT2 POSIT3 BGSIT1 BGSIT2 SGTSIT POPAIN DMPAIN PODTH1 PODTH2 PODTH3 BGDTH1 BGDTH2 SGTDTH SLOP
  POSACT BGACT DMACT BDOPN BDCLS TELEPT GETPOW TINK ITMBK SAWUP SAWIDL SAWFUL SAWHIT PLASMA BFG RXPLOD
  DSHTGN DBOPN DBLOAD DBCLS SKLATK CACSIT CACDTH BRSSIT BRSDTH KNTSIT KNTDTH CYBSIT CYBDTH HOOF METAL SPISIT SPIDTH
  SKESIT SKEDTH SKEACT SKEPCH SKESWG SKEATK MANSIT MNPAIN MANDTH MANATK BSPSIT BSPDTH BSPACT BSPWLK
  PESIT PEPAIN PEDTH VILSIT VIPAIN VILDTH VILACT VILATK FLAMST FLAME SSSIT SSDTH
  FIRSHT FIRXPL CLAW SGTATK KEENPN KEENDT BOSPN BOSDTH STNMOV
`
  .trim()
  .split(/\s+/);

export function soundNumber(name) {
  const i = NAMES.indexOf(name);
  if (i < 0) throw new Error(`no sound called ${name}; the list is in scripts/sounds.mjs`);
  return i + 1;
}

// resample 8-bit unsigned DMX audio to 16-bit 44.1 kHz WAV
export function wav({ rate, data }, RATE = 44100) {
  const n = Math.floor((data.length * RATE) / rate);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const p = (i * rate) / RATE;
    const k = Math.floor(p);
    const here = data[k] - 128;
    const next = (data[k + 1] ?? 128) - 128;
    b.writeInt16LE(Math.round((here + (next - here) * (p - k)) * 255), 44 + i * 2);
  }
  return b;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [file, out] = process.argv.slice(2);
  if (!out) {
    console.log('Usage: node scripts/sounds.mjs freedoom2.wad sounds-wav');
    process.exit(1);
  }
  const wad = open(file);
  fs.mkdirSync(out, { recursive: true });
  for (const name of NAMES) {
    let s;
    try {
      s = wad.sound(name);
    } catch {
      console.log(name, 'is not in this WAD');
      continue;
    }
    fs.writeFileSync(path.join(out, name.toLowerCase() + '.wav'), wav(s));
    console.log(name, (s.data.length / s.rate).toFixed(2) + ' s');
  }
}
