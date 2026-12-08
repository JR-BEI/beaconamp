// A test WAV made in plain JS (no ffmpeg): a kick drum on every beat at 120 BPM over a chord of
// sines with a slow sweep, so the spectrum, the scope and the beat detector all have something to
// show. 16-bit mono PCM, 44.1 kHz.
import { writeFileSync } from 'node:fs';

export function wavBytes({ seconds = 10, rate = 44100 } = {}) {
  const n = Math.round(seconds * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  const beat = 0.5; // 120 BPM
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const tb = t % beat;
    const kick = Math.exp(-tb * 18) * Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-tb * 30)) * tb);
    const sweep = 220 + 180 * Math.sin(2 * Math.PI * 0.15 * t);
    const pad = 0.18 * Math.sin(2 * Math.PI * sweep * t) + 0.12 * Math.sin(2 * Math.PI * sweep * 1.5 * t) + 0.08 * Math.sin(2 * Math.PI * 2400 * t) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 2 * t));
    const v = Math.max(-1, Math.min(1, 0.7 * kick + pad));
    buf.writeInt16LE(Math.round(v * 32000), 44 + i * 2);
  }
  return buf;
}

export function writeWav(path, opts) {
  writeFileSync(path, wavBytes(opts));
  return path;
}
