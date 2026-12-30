// Renders MIDI tracks from a WAD to WAV using a rough Yamaha OPL2 FM synth + the WAD's GENMIDI patches.
// run: node scripts/music.mjs freedoom1.wad music-wav [D_E1M1 D_INTER ...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RATE = 44100;

// grab WAD lumps matching `fits(name)`
export function entries(file, fits) {
  const b = fs.readFileSync(file);
  const out = {};
  for (let i = 0, n = b.readUInt32LE(4), at = b.readUInt32LE(8); i < n; i++, at += 16) {
    const name = b
      .toString('latin1', at + 8, at + 16)
      .replace(/\0.*/s, '')
      .toUpperCase();
    const from = b.readUInt32LE(at);
    if (fits(name)) out[name] = b.subarray(from, from + b.readUInt32LE(at + 4));
  }
  return out;
}

// parse the 175 GENMIDI patches (128 melodic + 47 percussion)
export function instruments(lump) {
  const wave = o => ({
    how: lump[o],
    attack: lump[o + 1] >> 4,
    decay: lump[o + 1] & 15,
    sustain: lump[o + 2] >> 4,
    release: lump[o + 2] & 15,
    shape: lump[o + 3] & 7,
    scale: lump[o + 4] >> 6,
    level: lump[o + 5] & 63,
  });
  return Array.from({ length: 175 }, (_, i) => {
    const o = 8 + 36 * i;
    const flags = lump.readUInt16LE(o);
    const voice = p => ({
      bender: wave(p),
      feedback: (lump[p + 6] >> 1) & 7,
      apart: lump[p + 6] & 1,
      heard: wave(p + 7),
      shift: lump.readInt16LE(p + 14),
    });
    return {
      fixed: flags & 1 ? lump[o + 3] : -1,
      voices: flags & 4 ? [voice(o + 4), voice(o + 20)] : [voice(o + 4)],
      detune: (lump[o + 2] / 2 - 64) / 32,
    };
  });
}

// parse a standard MIDI buffer into sorted events with timestamps in seconds
export function midi(b) {
  const tracks = b.readUInt16BE(10);
  const beat = b.readUInt16BE(12);
  const events = [];
  let p = 8 + b.readUInt32BE(4);
  for (let t = 0; t < tracks && p + 8 <= b.length; t++) {
    const end = Math.min(b.length, p + 8 + b.readUInt32BE(p + 4));
    let q = p + 8;
    let tick = 0;
    let status = 0;
    const number = () => {
      let v = 0;
      let c;
      do {
        c = b[q++];
        v = v * 128 + (c & 127);
      } while (c & 128 && q < end);
      return v;
    };
    while (q < end) {
      tick += number();
      if (b[q] & 128) status = b[q++];
      if (status === 255) {
        const kind = b[q++];
        const size = number();
        if (kind === 0x51) events.push({ tick, tempo: b.readUIntBE(q, 3) });
        if (kind === 0x2f) events.push({ tick, end: true });
        q += size;
      } else if (status >= 240) {
        const size = number();
        q += size;
      } else {
        const kind = status >> 4;
        const one = b[q++];
        const two = kind === 12 || kind === 13 ? 0 : b[q++];
        events.push({ tick, kind, channel: status & 15, one, two });
      }
    }
    p = end;
  }
  events.forEach((e, i) => {
    e.i = i;
  });
  events.sort((a, c) => a.tick - c.tick || a.i - c.i);
  let tempo = 500000;
  let last = 0;
  let time = 0;
  for (const e of events) {
    time += ((e.tick - last) * tempo) / beat / 1e6;
    last = e.tick;
    e.time = time;
    if (e.tempo) tempo = e.tempo;
  }
  return { events, length: time };
}

const FACTOR = [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 12, 12, 15, 15];
const SIZE = 1024;
const SHAPES = Array.from({ length: 8 }, (_, k) =>
  Float64Array.from({ length: SIZE }, (_, i) => {
    const x = i / SIZE;
    const s = Math.sin(2 * Math.PI * x);
    const twice = Math.sin(4 * Math.PI * x);
    const first = x < 0.5;
    return [
      s,
      first ? s : 0,
      Math.abs(s),
      x % 0.5 < 0.25 ? Math.abs(s) : 0,
      first ? twice : 0,
      first ? Math.abs(twice) : 0,
      first ? 1 : -1,
      first ? 2 ** (-32 * x) : -(2 ** (-32 * (1 - x))),
    ][k];
  })
);
const LOUD = Float64Array.from({ length: 1025 }, (_, i) => (i >= 1024 ? 0 : 10 ** ((-i * 96) / 1024 / 20))); // 0 to 96 dB
const loud = dB => LOUD[Math.min(1024, Math.max(0, ((dB * 1024) / 96) | 0))];

// dB attenuation per sample for OPL decay/release rate 0..63
const speed = rate => (rate < 4 ? 0 : 96 / ((39.28 * 4) / (4 + (rate & 3)) / 2 ** ((rate >> 2) - 1)) / RATE);

// attack envelope step factor
const rise = rate =>
  rate < 4
    ? 0
    : rate >= 60
    ? 1
    : 1 - Math.exp(-Math.log(960) / (((2.826 * 4) / (4 + (rate & 3)) / 2 ** ((rate >> 2) - 1)) * RATE));

class Wave {
  constructor(set, pitch) {
    Object.assign(this, { set, dB: 96, stage: 0, phase: 0 });
    this.tune(pitch);
    this.up = rise(set.attack ? set.attack * 4 + this.faster : 0);
    this.down = speed(set.decay ? Math.min(63, set.decay * 4 + this.faster) : 0);
    this.off = speed(set.release ? Math.min(63, set.release * 4 + this.faster) : 0);
    this.hold = set.sustain === 15 ? 93 : set.sustain * 3;
  }
  tune(pitch) {
    const hz = 440 * 2 ** ((pitch - 69) / 12);
    const octave = Math.min(7, Math.max(0, Math.floor(Math.log2(hz / 48.5 / 2)) + 1));
    this.faster = (octave * 2 + (hz / 48.5 / 2 ** octave > 1.41 ? 1 : 0)) >> (this.set.how & 16 ? 0 : 2);
    this.step = ((hz * FACTOR[this.set.how & 15]) / RATE) * SIZE;
    // key-scale level: 3, 1.5, or 6 dB/octave attenuation on higher notes
    this.fixed = this.set.level * 0.75 + Math.max(0, Math.log2(hz / 97) * 6 - 3) * [0, 0.5, 0.25, 1][this.set.scale];
  }
  // step one sample; `bend` = phase modulation input, `extra` = extra dB attenuation
  next(bend, extra, tremolo, vibrato) {
    if (this.stage === 0) {
      this.dB -= this.dB * this.up;
      if (this.up >= 1 || this.dB < 0.1) {
        this.dB = 0;
        this.stage = 1;
      }
    } else if (this.stage === 1) {
      this.dB += this.down;
      if (this.dB >= this.hold) {
        this.dB = this.hold;
        this.stage = this.set.how & 32 ? 2 : 3;
      }
    } else if (this.stage === 3) this.dB += this.off;
    this.phase = (this.phase + this.step * (this.set.how & 64 ? vibrato : 1)) % SIZE;
    return (
      SHAPES[this.set.shape][(this.phase + bend * SIZE + 65536) & (SIZE - 1)] *
      loud(this.dB + this.fixed + extra + (this.set.how & 128 ? tremolo : 0))
    );
  }
}

const quieter = v => (v <= 0 ? 96 : -40 * Math.log10(v / 127));

// render a MIDI buffer to [left, right] Float32Arrays (18 voices like OPL3)
export function play(file, set, { voices = 18, most = 600 } = {}) {
  const { events, length } = midi(file);
  const total = Math.ceil(Math.min(most, length) * RATE);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const channel = Array.from({ length: 16 }, () => ({
    program: 0,
    volume: 100,
    expression: 127,
    pan: 64,
    bend: 0,
    pedal: false,
  }));
  let on = [];
  let at = 0;
  const release = v => {
    v.held = false;
    for (const w of [v.bender, v.heard]) w.stage = 3;
  };
  const run = until => {
    for (; at < until; at++) {
      const s = at / RATE;
      const tremolo = 0.5 + 0.5 * Math.sin(2 * Math.PI * 3.7 * s);
      const vibrato = 1 + 0.004 * Math.sin(2 * Math.PI * 6.1 * s);
      for (const v of on) {
        const bender = v.bender.next((v.one + v.two) * v.echo, v.apart ? v.quiet : 0, tremolo, vibrato);
        v.two = v.one;
        v.one = bender;
        const out = v.apart
          ? bender + v.heard.next(0, v.quiet, tremolo, vibrato)
          : v.heard.next(bender * 4, v.quiet, tremolo, vibrato);
        left[at] += out * v.l;
        right[at] += out * v.r;
      }
      if ((at & 255) === 0) on = on.filter(v => v.heard.dB < 90 || v.heard.stage === 0);
    }
  };
  for (const e of events) {
    run(Math.min(total, Math.round(e.time * RATE)));
    if (e.kind === undefined) continue;
    const c = channel[e.channel];
    const mine = on.filter(v => v.channel === e.channel);
    if (e.kind === 8 || (e.kind === 9 && e.two === 0))
      for (const v of mine) {
        if (v.key === e.one && v.held) {
          if (c.pedal) v.wait = true;
          else release(v);
        }
      }
    else if (e.kind === 9) {
      const drum = e.channel === 9;
      const instrument = drum ? set[128 + e.one - 35] : set[c.program];
      if (!instrument || (drum && (e.one < 35 || e.one > 81))) continue;
      for (const v of mine) if (v.key === e.one && v.held) release(v);
      instrument.voices.forEach((part, i) => {
        const pitch = (instrument.fixed >= 0 ? instrument.fixed : e.one) + part.shift + (i ? instrument.detune : 0);
        const turn = drum ? 0 : c.bend;
        if (on.length >= voices)
          on.splice(
            Math.max(
              0,
              on.findIndex(v => !v.held)
            ),
            1
          );
        const side = c.pan / 127;
        on.push({
          channel: e.channel,
          key: e.one,
          held: true,
          pitch,
          one: 0,
          two: 0,
          apart: part.apart,
          echo: part.feedback ? 2 ** (part.feedback - 8) : 0,
          bender: new Wave(part.bender, pitch + turn),
          heard: new Wave(part.heard, pitch + turn),
          loudness: e.two,
          quiet: quieter(e.two) + quieter(c.volume) + quieter(c.expression),
          l: Math.cos((side * Math.PI) / 2),
          r: Math.sin((side * Math.PI) / 2),
        });
      });
    } else if (e.kind === 12) c.program = e.one;
    else if (e.kind === 14) {
      c.bend = ((e.two * 128 + e.one - 8192) / 8192) * 2;
      for (const v of mine) for (const w of [v.bender, v.heard]) w.tune(v.pitch + c.bend);
    } else if (e.kind === 11) {
      if (e.one === 7) c.volume = e.two;
      else if (e.one === 11) c.expression = e.two;
      else if (e.one === 10) c.pan = e.two;
      else if (e.one === 64) {
        c.pedal = e.two >= 64;
        if (!c.pedal) for (const v of mine) if (v.wait) release(v);
      } else if (e.one === 121) {
        Object.assign(c, { expression: 127, bend: 0, pedal: false });
        for (const v of mine) {
          if (v.wait) release(v);
          for (const w of [v.bender, v.heard]) w.tune(v.pitch);
          v.quiet = quieter(v.loudness) + quieter(c.volume) + quieter(c.expression);
        }
      } else if (e.one === 120 || e.one === 123) mine.forEach(release);
      if (e.one === 7 || e.one === 11)
        for (const v of mine) v.quiet = quieter(v.loudness) + quieter(c.volume) + quieter(c.expression);
    }
  }
  run(total);
  return [left, right];
}

// pack normalized stereo Float32Arrays into a 16-bit PCM WAV buffer
export function wavOf([left, right]) {
  let top = 1e-9;
  for (let i = 0; i < left.length; i++) top = Math.max(top, Math.abs(left[i]), Math.abs(right[i]));
  const b = Buffer.alloc(44 + left.length * 4);
  const k = 30000 / top;
  b.write('RIFF', 0);
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 4, 28);
  b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(b.length - 44, 40);
  for (let i = 0; i < left.length; i++) {
    b.writeInt16LE(Math.round(left[i] * k), 44 + i * 4);
    b.writeInt16LE(Math.round(right[i] * k), 46 + i * 4);
  }
  return b;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [wad, out, ...only] = process.argv.slice(2);
  if (!out) {
    console.log('Usage: node scripts/music.mjs freedoom1.wad music-wav [D_E1M1 ...]');
    process.exit(1);
  }
  const all = entries(wad, n => n === 'GENMIDI' || /^D_/.test(n));
  if (!all.GENMIDI) {
    console.log(`${wad} has no GENMIDI lump.`);
    process.exit(1);
  }
  const set = instruments(all.GENMIDI);
  fs.mkdirSync(out, { recursive: true });
  for (const name of only.length ? only : Object.keys(all).filter(n => n !== 'GENMIDI')) {
    if (all[name]?.toString('latin1', 0, 4) !== 'MThd') {
      console.log(`${name}: no MIDI file`);
      continue;
    }
    const samples = play(all[name], set);
    fs.writeFileSync(path.join(out, `${name}.wav`), wavOf(samples));
    console.log(`${name}: ${Math.round(samples[0].length / RATE)} s`);
  }
}
