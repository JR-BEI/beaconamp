// The relay must not become a way into the machine it runs on. An open relay could reach any
// service on loopback, the LAN or a VPN overlay. Only public unicast addresses pass.
//
// guardedLookup runs inside the socket's own `lookup` (http(s).request({ lookup })), so the
// address checked is the address connected: DNS rebinding can't swap it after the check.
import dns from 'node:dns';
import net from 'node:net';

// Refused IPv4 ranges, as [base, prefix bits] over a 32-bit value.
const V4_BLOCKED = [
  ['0.0.0.0', 8],        // "this network"
  ['10.0.0.0', 8],       // private
  ['100.64.0.0', 10],    // CGNAT (and VPN overlays that use it)
  ['127.0.0.0', 8],      // loopback
  ['169.254.0.0', 16],   // link-local
  ['172.16.0.0', 12],    // private
  ['192.0.0.0', 24],     // IETF protocol assignments
  ['192.0.2.0', 24],     // TEST-NET-1
  ['192.168.0.0', 16],   // private
  ['198.18.0.0', 15],    // benchmarking
  ['198.51.100.0', 24],  // TEST-NET-2
  ['203.0.113.0', 24],   // TEST-NET-3
  ['224.0.0.0', 4],      // multicast
  ['240.0.0.0', 4],      // reserved + broadcast
].map(([a, bits]) => [v4ToInt(a), bits]);

function v4ToInt(s) {
  const p = s.split('.');
  if (p.length !== 4) return null;
  let n = 0;
  for (const x of p) {
    if (!/^\d{1,3}$/.test(x)) return null;
    const v = Number(x);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n >>> 0;
}

function v4Public(n) {
  for (const [base, bits] of V4_BLOCKED) {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    if (((n & mask) >>> 0) === ((base & mask) >>> 0)) return false;
  }
  return true;
}

// IPv6 text → 16 bytes, or null. Handles '::' and a dotted IPv4 tail; drops a %zone.
function v6ToBytes(s) {
  s = s.replace(/%.*$/, '');
  // A dotted IPv4 tail (::ffff:127.0.0.1) becomes two hex groups first.
  const lastColon = s.lastIndexOf(':');
  const last = s.slice(lastColon + 1);
  if (last.includes('.')) {
    const n = v4ToInt(last);
    if (n == null) return null;
    s = s.slice(0, lastColon + 1) + ((n >>> 16) & 0xffff).toString(16) + ':' + (n & 0xffff).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const parse = (h) => (h === '' ? [] : h.split(':').map((g) => (/^[0-9a-f]{1,4}$/i.test(g) ? parseInt(g, 16) : NaN)));
  const head = parse(halves[0]);
  const back = halves.length === 2 ? parse(halves[1]) : [];
  let groups;
  if (halves.length === 2) {
    const fill = 8 - head.length - back.length;
    if (fill < 1) return null;
    groups = [...head, ...Array(fill).fill(0), ...back];
  } else {
    groups = head;
  }
  if (groups.length !== 8 || groups.some((g) => !Number.isFinite(g))) return null;
  const out = new Uint8Array(16);
  groups.forEach((g, i) => { out[2 * i] = g >> 8; out[2 * i + 1] = g & 0xff; });
  return out;
}

const bytesToV4 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

function v6Public(b) {
  const zeroTo = (k) => b.slice(0, k).every((x) => x === 0);
  if (zeroTo(16)) return false;                                    // ::
  if (zeroTo(15) && b[15] === 1) return false;                     // ::1
  if (zeroTo(10) && b[10] === 0xff && b[11] === 0xff) return v4Public(bytesToV4(b, 12)); // ::ffff:a.b.c.d
  if (zeroTo(12)) return false;                                    // ::a.b.c.d (deprecated compat)
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && b.slice(4, 12).every((x) => x === 0)) {
    return v4Public(bytesToV4(b, 12));                             // 64:ff9b::/96 NAT64
  }
  if (b[0] === 0x20 && b[1] === 0x02) return v4Public(bytesToV4(b, 2)); // 2002::/16 6to4
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return false;       // fe80::/10 link-local
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0xc0) return false;       // fec0::/10 site-local (deprecated)
  if ((b[0] & 0xfe) === 0xfc) return false;                        // fc00::/7 ULA
  if (b[0] === 0xff) return false;                                 // ff00::/8 multicast
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return false; // 2001:db8::/32 docs
  return true;
}

// True only for a public unicast IPv4 or IPv6 literal.
export function isPublicIp(ip) {
  if (typeof ip !== 'string') return false;
  const s = ip.trim().replace(/^\[|\]$/g, '');
  const kind = net.isIP(s.replace(/%.*$/, ''));
  if (kind === 4) return v4Public(v4ToInt(s));
  if (kind === 6) { const b = v6ToBytes(s); return !!b && v6Public(b); }
  return false;
}

// Cheap checks before any socket: scheme, shape, and literal hosts. A hostname still has to pass
// guardedLookup when the socket resolves it.
export function checkUrl(input) {
  let u;
  try { u = new URL(String(input)); } catch { return { ok: false, reason: 'not a URL', code: 400 }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: 'http(s) only', code: 400 };
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) return { ok: false, reason: 'no host', code: 400 };
  if (host === 'localhost' || host.endsWith('.localhost')) return { ok: false, reason: 'private address', code: 403 };
  if (net.isIP(host) && !isPublicIp(host)) return { ok: false, reason: 'private address', code: 403 };
  return { ok: true, url: u };
}

export class BlockedAddressError extends Error {
  constructor(host, address) {
    super(`${host} resolves to a private address (${address})`);
    this.code = 'EBLOCKED';
  }
}

// A `lookup` for net/http(s): resolves every address and refuses the host if ANY is private (a
// host that mixes public and private answers is not one we want to reach). Honours opts.all,
// which Node's connect uses when it races address families.
export function makeGuardedLookup(lookup = dns.lookup) {
  return function guardedLookup(hostname, opts, cb) {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    if (typeof opts === 'number') opts = { family: opts };
    const wantAll = !!opts?.all;
    lookup(hostname, { ...opts, all: true }, (err, addrs) => {
      if (err) return cb(err);
      const list = Array.isArray(addrs) ? addrs : [{ address: addrs, family: net.isIP(addrs) }];
      if (!list.length) return cb(Object.assign(new Error(`no address for ${hostname}`), { code: 'ENOTFOUND' }));
      const bad = list.find((a) => !isPublicIp(a.address));
      if (bad) return cb(new BlockedAddressError(hostname, bad.address));
      if (wantAll) return cb(null, list);
      return cb(null, list[0].address, list[0].family);
    });
  };
}

export const guardedLookup = makeGuardedLookup();
