// "Currents" flow-field maths plus the list of visualizer kinds and their labels.
// Pure: no DOM, no React.

// Every visualizer kind, in stepping order. 'shuffle' is a meta kind that rotates through the others.
export const ANIMATED_KINDS = [
  'currents', 'spectrum', 'scope', 'milkdrop', 'warp', 'plasma', 'fire', 'lissajous', 'radial',
  'tunnel', 'lava', 'horizon', 'ridges', 'fireworks', 'life',
  'corridor', 'flyover', 'skyline', 'ripples', 'vectors',
  // BeaconAmp: spectrogram, VU needles, and real MilkDrop presets (Butterchurn, WebGL).
  'waterfall', 'vu', 'butterchurn', 'shuffle',
];
// What Shuffle rotates through: every real renderer.
// Butterchurn stays out of Shuffle: WebGL, a large preset library, and its own preset cycling.
export const SHUFFLE_KINDS = ANIMATED_KINDS.filter((k) => k !== 'shuffle' && k !== 'butterchurn');
export const WALLPAPER_LABELS = {
  currents: 'Currents',
  spectrum: 'Spectrum',
  scope: 'Oscilloscope',
  milkdrop: 'MilkDrop',
  warp: 'Warp',
  plasma: 'Plasma',
  fire: 'Fire',
  lissajous: 'Lissajous',
  radial: 'Radial',
  tunnel: 'Tunnel',
  lava: 'Lava Lamp',
  horizon: 'Horizon',
  ridges: 'Ridges',
  fireworks: 'Fireworks',
  life: 'Life',
  corridor: 'Corridor',
  flyover: 'Flyover',
  skyline: 'Skyline',
  ripples: 'Ripples',
  vectors: 'Vectors',
  waterfall: 'Spectrogram',
  vu: 'VU Meters',
  butterchurn: 'MilkDrop Presets',
  shuffle: 'Shuffle',
};

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Seeded improved Perlin noise (3D). Output is roughly [-1, 1], exactly 0 on integer lattice points.
export function makeNoise(seed) {
  const perm = Array.from({ length: 256 }, (_, i) => i);
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const p = new Uint8Array(512);
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + t * (b - a);
  const grad = (h, x, y, z) => {
    h &= 15;
    const u = h < 8 ? x : y;
    const v = h < 4 ? y : (h === 12 || h === 14 ? x : z);
    return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
  };
  return (x, y, z) => {
    const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
    const X = fx & 255, Y = fy & 255, Z = fz & 255;
    x -= fx; y -= fy; z -= fz;
    const u = fade(x), v = fade(y), w = fade(z);
    const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z, B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
    return lerp(
      lerp(lerp(grad(p[AA], x, y, z), grad(p[BA], x - 1, y, z), u), lerp(grad(p[AB], x, y - 1, z), grad(p[BB], x - 1, y - 1, z), u), v),
      lerp(lerp(grad(p[AA + 1], x, y, z - 1), grad(p[BA + 1], x - 1, y, z - 1), u), lerp(grad(p[AB + 1], x, y - 1, z - 1), grad(p[BB + 1], x - 1, y - 1, z - 1), u), v),
      w);
  };
}

// 1 particle per ~420 CSS px², clamped to [500, 3800].
export function particleCount(w, h) {
  const area = Math.max(0, w || 0) * Math.max(0, h || 0);
  return clamp(Math.round(area / 420), 500, 3800);
}

// Exponential approach with time constant tau seconds (default 5 s), frame-rate independent,
// so a change of signal never jolts the flow.
export function easeToward(cur, target, dt, tau = 5) {
  if (!(dt > 0)) return cur;
  return cur + (target - cur) * (1 - Math.exp(-dt / tau));
}

// Group 0/1/2 → colour token desktop-currents-1/2/3 (about 62% / 24% / 14% of particles).
export function spawnParticle(i, w, h, rnd = Math.random) {
  return { x: rnd() * w, y: rnd() * h, life: 60 + rnd() * 240, g: i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0 };
}

// Field parameters for a canvas of width w at simulated time t.
export function fieldFor(w, t) {
  return { scale: 0.0021 * (700 / Math.max(400, w)), z: t * 0.035 };
}

// Advance one particle in place. `speed` is 0.55 + 1.5 · energy; dt in seconds. Returns true when the
// particle has died or left the canvas and must be respawned.
export function stepParticle(p, noise, field, speed, dt, w, h) {
  const ang = noise(p.x * field.scale, p.y * field.scale, field.z) * Math.PI * 3.2;
  const d = speed * dt * 60;
  p.x += Math.cos(ang) * d;
  p.y += Math.sin(ang) * d;
  p.life -= dt * 60;
  return p.life < 0 || p.x < -5 || p.y < -5 || p.x > w + 5 || p.y > h + 5;
}
