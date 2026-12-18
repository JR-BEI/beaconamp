// A classic skin's region.txt: the polygons that shape its windows (
// R8b). Semantics follow Webamp's regionParser (MIT): an INI file whose sections, any case, are
// Normal (main window), WindowShade (main, shaded), Equalizer and EqualizerWS. Each has
// NumPoints (polygon sizes, comma-separated) and PointList (x,y pairs, split by commas or spaces).
// A polygon under 3 points is skipped but still uses up its points; one the list runs out on is
// dropped. The union of a section's polygons is the visible window. Our own code, with caps,
// since the file is untrusted.

export const REGION_SECTIONS = { normal: [275, 116], windowshade: [275, 14], equalizer: [275, 116], equalizerws: [275, 14] };
const MAX_POLYGONS = 256;
const MAX_POINTS = 4096;
const COORD = 2000;

function parseIni(text) {
  const out = {};
  let section = null;
  for (const line of String(text || '').split(/[\r\n]+/)) {
    const sec = /^\s*\[([^\]]*)\]/.exec(line);
    if (sec) { section = sec[1].trim().toLowerCase(); out[section] = {}; continue; }
    const kv = /^\s*([^=;#]+?)\s*=\s*([^=]*)/.exec(line);
    if (kv && section != null) out[section][kv[1].trim().toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

// → { normal?: [[[x,y]…]…], windowshade?, equalizer?, equalizerws? } (only sections with a polygon).
export function parseRegion(text) {
  const ini = parseIni(text);
  const out = {};
  for (const name of Object.keys(REGION_SECTIONS)) {
    const sec = ini[name];
    if (!sec?.numpoints || !sec?.pointlist) continue;
    const counts = sec.numpoints.split(/\s*,\s*/).filter((v) => v !== '').slice(0, MAX_POLYGONS).map(Number);
    const nums = sec.pointlist.split(/\s*[, ]\s*/).filter((v) => v !== '').slice(0, MAX_POINTS * 2).map(Number);
    if (nums.some((n) => !Number.isFinite(n) || Math.abs(n) > COORD)) continue;
    const points = [];
    for (let i = 0; i + 1 < nums.length; i += 2) points.push([nums[i], nums[i + 1]]);
    const polygons = [];
    let at = 0;
    for (const n of counts) {
      if (!Number.isInteger(n) || n < 0) break;
      if (n >= 3) {
        const poly = points.slice(at, at + n);
        if (poly.length >= 3) polygons.push(poly);
      }
      at += n;
      if (at >= points.length) break;
    }
    if (polygons.length) out[name] = polygons;
  }
  return out;
}

// The section for a window: 'main' | 'eq', shaded or not.
export const regionFor = (regions, win, shaded) => regions?.[win === 'eq' ? (shaded ? 'equalizerws' : 'equalizer') : (shaded ? 'windowshade' : 'normal')] || null;
