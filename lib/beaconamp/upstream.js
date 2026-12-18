// Opens a station for the relay: every hop is checked by checkUrl,
// every socket resolves through the guarded lookup, redirects are followed by hand (at most 3),
// and a station that doesn't answer in 12 s is dropped.
//
// Resolves { req, res, url } for a 2xx answer. Rejects with an Error carrying .status:
// 400 bad URL, 403 private address, 502 anything upstream.
import http from 'node:http';
import https from 'node:https';
import { checkUrl, guardedLookup } from './url-guard';

export const UA = 'BeaconAmp/1.0';

const failure = (status, message) => Object.assign(new Error(message), { status });

function openOnce(u, { lookup, signal, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, {
      method: 'GET',
      agent: false,
      lookup,
      signal,
      // Stream CDNs answer in loose HTTP (Radio BOB's redirect target ends its status line with a
      // bare LF), which Node's strict parser refuses. Lenient parsing reads only this one response
      // (agent: false, nothing is reused or forwarded upstream); every hop still goes through
      // checkUrl and the guarded lookup.
      insecureHTTPParser: true,
      headers: { 'User-Agent': UA, 'Icy-MetaData': '1', Accept: '*/*' },
    });
    const timer = setTimeout(() => req.destroy(Object.assign(new Error(`station did not answer in ${Math.round(timeoutMs / 1000)} s`), { code: 'ETIMEDOUT' })), timeoutMs);
    req.on('response', (res) => { clearTimeout(timer); resolve({ req, res }); });
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    req.end();
  });
}

export async function openUpstream(input, { lookup = guardedLookup, signal, timeoutMs = 12000, maxHops = 3 } = {}) {
  const first = checkUrl(input);
  if (!first.ok) throw failure(first.code, first.reason);
  let u = first.url;
  for (let hop = 0; ; hop++) {
    let req, res;
    try {
      ({ req, res } = await openOnce(u, { lookup, signal, timeoutMs }));
    } catch (e) {
      if (e?.code === 'EBLOCKED') throw failure(403, 'private address');
      throw failure(502, e?.message || 'station unreachable');
    }
    const code = res.statusCode || 0;
    if (code >= 300 && code < 400 && res.headers.location) {
      res.resume(); req.destroy();
      if (hop >= maxHops) throw failure(502, 'too many redirects');
      let nextUrl;
      try { nextUrl = new URL(res.headers.location, u).href; } catch { throw failure(502, 'bad redirect'); }
      const next = checkUrl(nextUrl);
      if (!next.ok) throw failure(next.code, next.reason);
      u = next.url;
      continue;
    }
    if (code < 200 || code >= 300) { res.resume(); req.destroy(); throw failure(502, `station answered ${code}`); }
    return { req, res, url: u };
  }
}
