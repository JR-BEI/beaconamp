// Titles for YouTube and Spotify links: ?url=<link> → { title }. Only the two oEmbed endpoints in
// lib/beaconamp/links.js are ever asked (host allowlist), so this can't be pointed anywhere else.
import { oembedEndpoint } from '../../../../lib/beaconamp/links';
import { refuse } from '../../../../lib/beaconamp/request-guard';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const denied = refuse(request);
  if (denied) return denied;
  const href = new URL(request.url).searchParams.get('url') || '';
  const target = oembedEndpoint(href);
  if (!target) return Response.json({ error: 'YouTube or Spotify https links only' }, { status: 400 });
  try {
    const r = await fetch(target, { headers: { 'User-Agent': 'BeaconAmp/1.0', Accept: 'application/json' }, signal: AbortSignal.timeout(8000), cache: 'no-store' });
    if (!r.ok) return Response.json({ error: `oEmbed answered ${r.status}` }, { status: 502 });
    const d = await r.json();
    const title = typeof d?.title === 'string' ? d.title.trim().slice(0, 200) : '';
    return Response.json({ title, author: typeof d?.author_name === 'string' ? d.author_name.slice(0, 120) : '' });
  } catch (e) {
    return Response.json({ error: String(e?.message || e) }, { status: 502 });
  }
}
