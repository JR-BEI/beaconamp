// @vitest-environment node
// A local server stands in for the internet. The injected lookup maps *.pub.test to it (as if
// public) and *.lan.test to a private answer, so the real guard logic decides each hop.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import net from 'node:net';
import { openUpstream } from './upstream';
import { makeGuardedLookup } from './url-guard';

let server, port;
const hits = [];
beforeAll(async () => {
  server = http.createServer((req, res) => {
    hits.push(req.headers.host + req.url);
    const host = String(req.headers.host).split(':')[0];
    if (req.url === '/hop') { res.writeHead(302, { Location: `http://b.pub.test:${port}/audio` }); return res.end(); }
    if (req.url === '/to-lan') { res.writeHead(302, { Location: `http://x.lan.test:${port}/audio` }); return res.end(); }
    if (req.url === '/to-loopback') { res.writeHead(301, { Location: 'http://127.0.0.1:4000/' }); return res.end(); }
    if (req.url === '/to-ftp') { res.writeHead(302, { Location: 'ftp://a.pub.test/x' }); return res.end(); }
    if (req.url.startsWith('/loop')) { const n = Number(req.url.slice(5)) || 0; res.writeHead(302, { Location: `/loop${n + 1}` }); return res.end(); }
    if (req.url === '/gone') { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'X-Host': host, 'X-UA': req.headers['user-agent'], 'X-Icy': req.headers['icy-metadata'] || '' });
    res.end('ID3');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
// A station that answers in loose HTTP: a bare LF after the status line, as Radio BOB's CDN does.
let loose, loosePort;
beforeAll(async () => {
  loose = net.createServer((sock) => {
    sock.once('data', () => sock.end('HTTP/1.1 200 OK\nContent-Type: audio/mpeg\r\nicy-br: 192\r\n\r\nID3'));
  });
  await new Promise((r) => loose.listen(0, '127.0.0.1', r));
  loosePort = loose.address().port;
});
afterAll(() => new Promise((r) => server.close(r)));
afterAll(() => new Promise((r) => loose.close(r)));

// *.pub.test → the local server but reported as a public address to the guard; *.lan.test → 10.x.
const lookup = (() => {
  const guard = makeGuardedLookup((host, opts, cb) => {
    if (host.endsWith('.lan.test')) return cb(null, [{ address: '10.1.2.3', family: 4 }]);
    if (host.endsWith('.pub.test')) return cb(null, [{ address: '93.184.216.34', family: 4 }]);
    return cb(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }));
  });
  // The guard approves a public address; then dial the local server instead of it.
  return (host, opts, cb) => guard(host, opts, (err, addr, fam) => {
    if (err) return cb(err);
    if (Array.isArray(addr)) return cb(null, addr.map(() => ({ address: '127.0.0.1', family: 4 })));
    return cb(null, '127.0.0.1', 4);
  });
})();
const open = (path, opts = {}) => openUpstream(`http://a.pub.test:${port}${path}`, { lookup, timeoutMs: 3000, ...opts });
const status = (p) => p.then(() => 200, (e) => e.status);

describe('openUpstream', () => {
  it('reads a station whose status line ends in a bare LF (roadmap R2)', async () => {
    const { res } = await openUpstream(`http://a.pub.test:${loosePort}/`, { lookup, timeoutMs: 3000 });
    expect(res.statusCode).toBe(200);
    expect(res.headers['icy-br']).toBe('192');
    res.destroy();
  });
  it('still refuses a loose-HTTP host that resolves private', async () => {
    await expect(status(openUpstream(`http://x.lan.test:${loosePort}/`, { lookup, timeoutMs: 3000 }))).resolves.toBe(403);
  });
  it('opens a public station and sends our User-Agent and Icy-MetaData', async () => {
    const { res, req } = await open('/audio');
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-ua']).toBe('BeaconAmp/1.0');
    expect(res.headers['x-icy']).toBe('1');
    req.destroy();
  });
  it('follows a redirect to another public host', async () => {
    const { res, url, req } = await open('/hop');
    expect(res.headers['x-host']).toBe('b.pub.test');
    expect(url.hostname).toBe('b.pub.test');
    req.destroy();
  });
  it('refuses a redirect to a host that resolves private (403)', async () => {
    expect(await status(open('/to-lan'))).toBe(403);
    expect(hits.some((h) => h.startsWith('x.lan.test'))).toBe(false);
  });
  it('refuses a redirect to a loopback literal (403) and a non-http scheme (400)', async () => {
    expect(await status(open('/to-loopback'))).toBe(403);
    expect(await status(open('/to-ftp'))).toBe(400);
  });
  it('stops after 3 redirects', async () => {
    expect(await status(open('/loop0'))).toBe(502);
    expect(await status(open('/loop0', { maxHops: 5 }))).toBe(502);
  });
  it('maps an error status and a private first host', async () => {
    expect(await status(open('/gone'))).toBe(502);
    expect(await status(openUpstream(`http://x.lan.test:${port}/audio`, { lookup }))).toBe(403);
    expect(await status(openUpstream('http://127.0.0.1:4000/', { lookup }))).toBe(403);
  });
});
