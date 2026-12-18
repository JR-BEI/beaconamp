/* lib: beaconamp */
// Winamp's J (jump to file): every typed character must appear in the title in order;
// matches that start a word or run together rank first. Pure.

// → score (higher is better), or -1 when `q` doesn't match `text`.
export function fuzzyScore(q, text) {
  const s = String(text || '').toLowerCase(), p = String(q || '').toLowerCase().replace(/\s+/g, '');
  if (!p) return 0;
  let at = -1, score = 0, run = 0;
  for (const ch of p) {
    const i = s.indexOf(ch, at + 1);
    if (i < 0) return -1;
    run = at >= 0 && i === at + 1 ? run + 1 : 0;
    score += 1 + run * 3 + (i === 0 ? 5 : /[\s\-_.(\[/]/.test(s[i - 1]) ? 3 : 0);
    at = i;
  }
  return score - s.length * 0.01;
}

// items → [{ i, item }] best first, at most `limit`.
export function fuzzyFilter(q, items, title = (x) => x.title, limit = 50) {
  return items.map((item, i) => ({ i, item, sc: fuzzyScore(q, title(item)) }))
    .filter((x) => x.sc >= 0)
    .sort((a, b) => b.sc - a.sc || a.i - b.i)
    .slice(0, limit)
    .map(({ i, item }) => ({ i, item }));
}
