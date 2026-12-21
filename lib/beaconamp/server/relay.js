// Re-streams an internet-radio station from this origin, so Web Audio may read its samples (real
// visualizer + EQ). Strips ICY metadata and records the song title for /api/beaconamp/now.
//
// This must not become a way into the machine (the server binds to 127.0.0.1, and the URL guard
// refuses every non-public address). lib/beaconamp/upstream.js does the hop checks (http(s) only,
// address checked inside the socket's own lookup, ≤ 3 redirects each re-checked, 12 s connect);
// here: only audio content types are relayed, at most 4 at once, and upstream is torn down when
// the listener goes away.
// The host passes `guard(request) → Response | null`: a Response refuses the request, null lets it
// through. It is required, so a host can't mount this route without deciding who may call it.
import { openUpstream } from '../upstream';
import { checkUrl } from '../url-guard';
import { createIcyDemuxer, decodeTitle, streamInfo } from '../icy';
import { recordNow, acquireRelay } from '../server-state';

const AUDIO_TYPE = /^\s*(audio\/[\w.+-]+|application\/ogg|application\/octet-stream)\s*(;|$)/i;

const fail = (status, error) => Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
const headerText = (v) => (v ? decodeTitle(Buffer.from(String(v), 'latin1')).trim() : '');

function requireGuard(guard) {
  if (typeof guard !== 'function') throw new TypeError('createRelayHandler: pass { guard }, a function (request) => Response | null');
  return guard;
}

export function createRelayHandler({ guard } = {}) {
  const allow = requireGuard(guard);
  return async function GET(request) {
    const denied = allow(request);
    if (denied) return denied;
    const key = new URL(request.url).searchParams.get('url') || '';
    const pre = checkUrl(key); // answer 400/403 before taking a relay slot
    if (!pre.ok) return fail(pre.code, pre.reason);

    const release = acquireRelay();
    if (!release) return fail(429, 'too many streams at once (4 max)');

    let req, res;
    try {
      ({ req, res } = await openUpstream(key, { signal: request.signal }));
    } catch (e) {
      release();
      return fail(e?.status || 502, e?.message || 'station unreachable');
    }
    const finish = () => { release(); try { req.destroy(); } catch {} };

    const type = String(res.headers['content-type'] || '');
    if (!AUDIO_TYPE.test(type)) { finish(); return fail(415, `not audio (${type || 'no content type'})`); }

    const name = headerText(res.headers['icy-name']);
    // Bitrate / sample rate / channels for the LCD; {} when the station sends none.
    recordNow(key, { ...(name ? { name } : {}), info: streamInfo(res.headers) });
    const demux = createIcyDemuxer(res.headers['icy-metaint']);

    request.signal?.addEventListener?.('abort', finish, { once: true });
    const stream = new ReadableStream({
      start(controller) {
        res.on('data', (chunk) => {
          const r = demux.push(chunk);
          try {
            for (const b of r.audio) if (b.length) controller.enqueue(new Uint8Array(b));
          } catch { finish(); return; } // the listener already closed the stream
          if (r.title) recordNow(key, { title: r.title, at: Date.now() });
          if (controller.desiredSize <= 0) res.pause();
        });
        res.on('end', () => { finish(); try { controller.close(); } catch {} });
        res.on('error', (e) => { finish(); try { controller.error(e); } catch {} });
        res.on('close', finish);
      },
      pull() { res.resume(); },
      cancel() { finish(); },
    }, { highWaterMark: 32 });

    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': type.split(';')[0].trim(), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    });
  };
}
