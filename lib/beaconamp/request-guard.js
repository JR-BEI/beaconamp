// Who may call the full app's API routes: only BeaconAmp's own page, on this machine.
//
// The server binds to 127.0.0.1, but a web page in any tab of the same browser can still send
// requests there. Two checks close that:
//   Host:            must be a loopback name (127.0.0.1, localhost, [::1]). A DNS-rebinding page
//                    reaches the server under its own hostname, so it fails here.
//   Sec-Fetch-Site:  browsers stamp it on every request; a request from another site's page
//                    says "cross-site" (or "same-site" for a sibling subdomain) and is refused.
//                    "same-origin" and "none" (typed into the address bar) pass, and so does a
//                    missing header (curl, older browsers), since Host already pinned loopback.
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i;

export function checkRequest(headers) {
  const get = (k) => (typeof headers?.get === 'function' ? headers.get(k) : headers?.[k]) || '';
  const host = String(get('host')).trim();
  if (!LOOPBACK_HOST.test(host)) return { ok: false, status: 403, reason: 'BeaconAmp answers only on 127.0.0.1 / localhost' };
  const site = String(get('sec-fetch-site')).trim().toLowerCase();
  if (site === 'cross-site' || site === 'same-site') return { ok: false, status: 403, reason: 'requests from other sites are refused' };
  return { ok: true };
}

// For a route handler: a 403 Response when the request is refused, else null.
export function refuse(request) {
  const r = checkRequest(request.headers);
  return r.ok ? null : Response.json({ error: r.reason }, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
}
