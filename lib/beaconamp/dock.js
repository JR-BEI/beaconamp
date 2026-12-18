/* lib: beaconamp */
// Docking: BeaconAmp's EQ, playlist and
// visualizer can leave the stack and float on the desktop, snapping to each other and to the
// BeaconAmp window ("main") like Winamp's windows. Pure maths and stored-shape checks; the panel
// does the DOM.
//
// A float: { x, y, w, attached }. attached = joined to main, directly or through other floats, and
// then x/y are offsets from main's top-left, so the group moves with the window. Free floats keep
// desktop x/y. Absent = docked in the stack.

export const DOCK_IDS = Object.freeze(['vis', 'eq', 'pl']);
export const SNAP_DIST = 10;   // px: an edge this close to another edge snaps flush
export const DETACH_PX = 16;   // px a caption must travel before a docked section pulls out
export const MIN_DOCK_VW = 900; // below this viewport width everything stays stacked
const MIN_W = 240, MAX_W = 2400;

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

export function cleanDock(o) {
  const out = {};
  for (const id of DOCK_IDS) {
    const f = o?.[id];
    if (!f || !finite(f.x) || !finite(f.y) || !finite(f.w)) continue;
    out[id] = {
      x: Math.round(Math.max(-5000, Math.min(5000, f.x))),
      y: Math.round(Math.max(-5000, Math.min(5000, f.y))),
      w: Math.round(Math.max(MIN_W, Math.min(MAX_W, f.w))),
      attached: f.attached === true,
    };
  }
  return out;
}

const overlaps = (a0, a1, b0, b1, slack = 0) => a0 < b1 + slack && b0 < a1 + slack;

// Snap a dragged rect { x, y, w, h } to the edges of `targets` ([{ id, x, y, w, h }]) and the desk
// ({ w, h }). Each axis snaps on its own to the nearest edge within `dist`: side by side (my left
// to its right…), or aligned (my left to its left…). Side-by-side snaps only count when the two
// overlap on the other axis, so a panel far below doesn't pull sideways. Returns the snapped x/y
// and the guide lines to draw: [{ axis: 'x' | 'y', at, from, to }].
export function snapRect(rect, targets, desk, dist = SNAP_DIST) {
  let bestX = null, bestY = null;
  const consider = (axis, delta, guide) => {
    const d = Math.abs(delta);
    if (d > dist) return;
    if (axis === 'x' ? (!bestX || d < Math.abs(bestX.delta)) : (!bestY || d < Math.abs(bestY.delta))) {
      if (axis === 'x') bestX = { delta, guide }; else bestY = { delta, guide };
    }
  };
  const { x, y, w, h } = rect;
  for (const t of targets) {
    const vOver = overlaps(y, y + h, t.y, t.y + t.h, dist);
    const hOver = overlaps(x, x + w, t.x, t.x + t.w, dist);
    const vSpan = [Math.min(y, t.y), Math.max(y + h, t.y + t.h)];
    const hSpan = [Math.min(x, t.x), Math.max(x + w, t.x + t.w)];
    if (vOver) {
      consider('x', t.x + t.w - x, { axis: 'x', at: t.x + t.w, from: vSpan[0], to: vSpan[1] });   // my left → its right
      consider('x', t.x - (x + w), { axis: 'x', at: t.x, from: vSpan[0], to: vSpan[1] });         // my right → its left
    }
    if (hOver) {
      consider('y', t.y + t.h - y, { axis: 'y', at: t.y + t.h, from: hSpan[0], to: hSpan[1] });   // my top → its bottom
      consider('y', t.y - (y + h), { axis: 'y', at: t.y, from: hSpan[0], to: hSpan[1] });         // my bottom → its top
      consider('x', t.x - x, { axis: 'x', at: t.x, from: vSpan[0], to: vSpan[1] });               // align lefts
      consider('x', t.x + t.w - (x + w), { axis: 'x', at: t.x + t.w, from: vSpan[0], to: vSpan[1] }); // align rights
    }
    if (vOver) {
      consider('y', t.y - y, { axis: 'y', at: t.y, from: hSpan[0], to: hSpan[1] });               // align tops
    }
  }
  if (desk) {
    consider('x', -x, { axis: 'x', at: 0, from: y, to: y + h });
    consider('x', desk.w - (x + w), { axis: 'x', at: desk.w, from: y, to: y + h });
    consider('y', -y, { axis: 'y', at: 0, from: x, to: x + w });
    consider('y', desk.h - (y + h), { axis: 'y', at: desk.h, from: x, to: x + w });
  }
  return {
    x: x + (bestX ? bestX.delta : 0),
    y: y + (bestY ? bestY.delta : 0),
    guides: [bestX?.guide, bestY?.guide].filter(Boolean),
  };
}

// Two rects touch when an edge of one is flush (≤ 1px) with an edge of the other and they share
// some length along it.
export function touching(a, b) {
  const flushX = Math.abs(a.x + a.w - b.x) <= 1 || Math.abs(b.x + b.w - a.x) <= 1;
  const flushY = Math.abs(a.y + a.h - b.y) <= 1 || Math.abs(b.y + b.h - a.y) <= 1;
  return (flushX && overlaps(a.y, a.y + a.h, b.y, b.y + b.h, -1)) || (flushY && overlaps(a.x, a.x + a.w, b.x, b.x + b.w, -1));
}

// Which floats are joined to main, directly or through a chain. rects: { main, vis?, eq?, pl? } in
// desktop coordinates. Returns a Set of ids (never 'main').
export function attachedSet(rects) {
  const seen = new Set(['main']);
  const queue = ['main'];
  while (queue.length) {
    const cur = rects[queue.shift()];
    for (const id of DOCK_IDS) {
      if (seen.has(id) || !rects[id]) continue;
      if (touching(cur, rects[id])) { seen.add(id); queue.push(id); }
    }
  }
  seen.delete('main');
  return seen;
}

// After a drop: given every float's desktop rect and main's, store each as attached (offset from
// main) or free (desktop coordinates).
export function settleDock(rects, main) {
  const joined = attachedSet({ ...rects, main });
  const out = {};
  for (const id of DOCK_IDS) {
    const r = rects[id];
    if (!r) continue;
    out[id] = joined.has(id)
      ? { x: r.x - main.x, y: r.y - main.y, w: r.w, attached: true }
      : { x: r.x, y: r.y, w: r.w, attached: false };
  }
  return out;
}

// A float's desktop position from its stored form.
export const floatPos = (f, main) => (f.attached && main ? { x: main.x + f.x, y: main.y + f.y } : { x: f.x, y: f.y });

// Keep a free float's title strip reachable inside the desk.
export function clampFloat(pos, w, desk, strip = 28) {
  return {
    x: Math.round(Math.max(Math.min(0, desk.w - w), Math.min(pos.x, desk.w - Math.min(w, 120)))),
    y: Math.round(Math.max(0, Math.min(pos.y, desk.h - strip))),
  };
}
