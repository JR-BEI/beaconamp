// Classic `.wsz` skin import, colours only.
// A .wsz is a zip. We read two text files from it, viscolor.txt and pledit.txt, and turn them into
// BeaconAmp skin tokens; the Modern layout stays. Our own small zip reader, not JSZip: stored and
// deflate entries, inflated by the platform's DecompressionStream('deflate-raw'), with hard caps
// so a hostile file can't eat memory.

export const ZIP_LIMITS = { entries: 400, entryBytes: 4 * 1024 * 1024, totalBytes: 24 * 1024 * 1024 };

const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);

// → Map of lower-cased base name → { name, method, size, comp, at } (the first of each name wins).
export function listZip(bytes, limits = ZIP_LIMITS) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // End of central directory: the last 0x06054b50 within the final 64 KB + 22 bytes.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (u32(v, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip file');
  const count = u16(v, eocd + 10), cdSize = u32(v, eocd + 12), cdAt = u32(v, eocd + 16);
  if (count > limits.entries) throw new Error(`Too many files in that zip (${count})`);
  if (cdAt + cdSize > buf.length) throw new Error('Broken zip (central directory out of range)');
  const out = new Map();
  const dec = new TextDecoder();
  let p = cdAt;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || u32(v, p) !== 0x02014b50) throw new Error('Broken zip (bad directory entry)');
    const flags = u16(v, p + 8), method = u16(v, p + 10);
    const comp = u32(v, p + 20), size = u32(v, p + 24);
    const nameLen = u16(v, p + 28), extraLen = u16(v, p + 30), commentLen = u16(v, p + 32);
    const local = u32(v, p + 42);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const base = name.split(/[\\/]/).pop().toLowerCase();
    if (!base || out.has(base)) continue;
    out.set(base, { name, method, size, comp, local, encrypted: !!(flags & 1) });
  }
  return out;
}

async function readCapped(stream, cap) {
  const reader = stream.getReader();
  const parts = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > cap) { try { await reader.cancel(); } catch {} throw new Error('A file in that zip is too big'); }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const part of parts) { out.set(part, o); o += part.length; }
  return out;
}

// One entry's bytes. `budget` ({ left }) is shared across a whole import, for the total cap.
export async function readEntry(bytes, entry, limits = ZIP_LIMITS, budget = { left: limits.totalBytes }) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (entry.encrypted) throw new Error('Encrypted zip entries are not supported');
  if (entry.size > limits.entryBytes || entry.size > budget.left) throw new Error('A file in that zip is too big');
  const at = entry.local;
  if (at + 30 > buf.length || u32(v, at) !== 0x04034b50) throw new Error('Broken zip (bad local header)');
  const start = at + 30 + u16(v, at + 26) + u16(v, at + 28);
  const raw = buf.subarray(start, start + entry.comp);
  if (raw.length !== entry.comp) throw new Error('Broken zip (truncated entry)');
  const cap = Math.min(entry.size, limits.entryBytes, budget.left);
  let data;
  if (entry.method === 0) data = raw.slice();
  else if (entry.method === 8) {
    const src = new ReadableStream({ start(c) { c.enqueue(raw.slice()); c.close(); } });
    data = await readCapped(src.pipeThrough(new DecompressionStream('deflate-raw')), cap);
  }
  else throw new Error(`Unsupported zip compression (${entry.method})`);
  if (data.length !== entry.size) throw new Error('Broken zip (size mismatch)');
  budget.left -= data.length;
  return data;
}

// ─── the skin's text files ───────────────────────────────────────────────────
const clampByte = (n) => Math.max(0, Math.min(255, n | 0));
const hex = ([r, g, b]) => `#${[r, g, b].map((c) => clampByte(c).toString(16).padStart(2, '0')).join('')}`;

// viscolor.txt: up to 24 lines "r,g,b" (anything after is a comment). → array of [r,g,b] or null.
export function parseViscolor(text) {
  const rows = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/.exec(line);
    if (m) rows.push([clampByte(+m[1]), clampByte(+m[2]), clampByte(+m[3])]);
    if (rows.length === 24) break;
  }
  return rows.length >= 18 ? rows : null;
}

// pledit.txt: an INI file; the [Text] section's colours. → { normal, current, normalBg, selectedBg } (hex or absent).
export function parsePledit(text) {
  const out = {};
  let inText = false;
  const keys = { normal: 'normal', current: 'current', normalbg: 'normalBg', selectedbg: 'selectedBg' };
  for (const line of String(text || '').split(/\r?\n/)) {
    const sec = /^\s*\[([^\]]+)\]/.exec(line);
    if (sec) { inText = sec[1].trim().toLowerCase() === 'text'; continue; }
    if (!inText) continue;
    const m = /^\s*([A-Za-z]+)\s*=\s*#?([0-9a-fA-F]{6})\b/.exec(line);
    if (m && keys[m[1].toLowerCase()]) out[keys[m[1].toLowerCase()]] = `#${m[2].toLowerCase()}`;
  }
  return Object.keys(out).length ? out : null;
}

export const WSZ_TOKEN_KEYS = ['lcd', 'lcdbg', 'desktop-vis-low', 'desktop-vis-mid', 'desktop-vis-high', 'desktop-vis-peak', 'amp-pl-current', 'amp-pl-sel'];

// → token overrides ({ key: '#rrggbb' }); keys the skin doesn't define are left to the base skin.
export function wszTokens({ vis, pl }) {
  const t = {};
  if (vis) {
    t['desktop-vis-low'] = hex(vis[17]);
    t['desktop-vis-mid'] = hex(vis[11]);
    t['desktop-vis-high'] = hex(vis[5]);
    t['desktop-vis-peak'] = hex(vis[23] || vis[2]);
    t.lcdbg = hex(vis[0]);
    t.lcd = hex(vis[17]);
  }
  if (pl?.normal) t.lcd = pl.normal;
  if (pl?.normalBg) t.lcdbg = pl.normalBg;
  if (pl?.current) t['amp-pl-current'] = pl.current;
  if (pl?.selectedBg) t['amp-pl-sel'] = pl.selectedBg;
  return t;
}

// Classic mode's bitmaps: { sheet: Uint8Array } for each of `sheets` found as <sheet>.bmp.
// main.bmp is required; without it → null. Shares the import's size budget.
export async function extractSheets(bytes, sheets) {
  const entries = listZip(bytes);
  if (!entries.has('main.bmp')) return null;
  const budget = { left: ZIP_LIMITS.totalBytes };
  const out = {};
  for (const name of sheets) {
    const e = entries.get(`${name}.bmp`);
    if (e) out[name] = await readEntry(bytes, e, ZIP_LIMITS, budget);
  }
  return out;
}

// One text file from the zip by base name (any case or folder) → string, or null if absent.
export async function readTextEntry(bytes, base) {
  const e = listZip(bytes).get(base.toLowerCase());
  return e ? new TextDecoder('latin1').decode(await readEntry(bytes, e)) : null;
}

// Stored form: { name, base, tokens, classic? } with only known keys and #rrggbb values. → clean or null.
export function cleanCustomSkin(o, isSkinId = () => true) {
  if (!o || typeof o !== 'object') return null;
  const name = typeof o.name === 'string' ? o.name.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60) : '';
  if (!name || typeof o.base !== 'string' || !isSkinId(o.base)) return null;
  const tokens = {};
  for (const k of WSZ_TOKEN_KEYS) {
    const val = o.tokens?.[k];
    if (typeof val === 'string' && /^#[0-9a-f]{6}$/i.test(val)) tokens[k] = val.toLowerCase();
  }
  if (!Object.keys(tokens).length && o.classic !== true) return null;
  return { name, base: o.base, tokens, ...(o.classic === true ? { classic: true } : {}) };
}

// The whole import: zip bytes and a file name → { name, tokens }. Throws with a readable message.
export async function importWsz(bytes, fileName = 'skin.wsz') {
  const entries = listZip(bytes);
  const budget = { left: ZIP_LIMITS.totalBytes };
  const text = async (base) => {
    const e = entries.get(base);
    if (!e) return null;
    return new TextDecoder('latin1').decode(await readEntry(bytes, e, ZIP_LIMITS, budget));
  };
  const vis = parseViscolor(await text('viscolor.txt'));
  const pl = parsePledit(await text('pledit.txt'));
  const classic = entries.has('main.bmp');
  if (!vis && !pl && !classic) throw new Error('No main.bmp, viscolor.txt or pledit.txt in that skin');
  const name = String(fileName).replace(/\.(wsz|zip)$/i, '').replace(/[_]+/g, ' ').trim().slice(0, 60) || 'Imported skin';
  // vis: the 24 viscolor rows, which Classic mode's own visualizer draws with.
  return { name, tokens: wszTokens({ vis, pl }), classic, vis };
}
