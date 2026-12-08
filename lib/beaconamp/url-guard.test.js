// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { isPublicIp, checkUrl, makeGuardedLookup } from './url-guard';

describe('isPublicIp', () => {
  it.each([
    '0.0.0.0', '0.1.2.3', '10.0.0.1', '10.255.255.255', '127.0.0.1', '127.9.9.9',
    '169.254.169.254', '172.16.0.1', '172.31.255.254', '192.168.1.10', '100.64.0.1',
    '100.100.100.100', '100.127.255.254', '224.0.0.1', '239.1.1.1', '255.255.255.255',
  ])('refuses IPv4 %s', (ip) => expect(isPublicIp(ip)).toBe(false));

  it.each([
    '::', '::1', 'fe80::1', 'fe80::1%en0', 'febf::1', 'fc00::1', 'fd12:3456::1', 'ff02::1',
    '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '::ffff:192.168.0.1',
    '::ffff:100.64.1.1', '::ffff:169.254.169.254', '[::1]', '::127.0.0.1', '64:ff9b::7f00:1',
    '2002:7f00:1::',
  ])('refuses IPv6 %s', (ip) => expect(isPublicIp(ip)).toBe(false));

  it.each(['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.128.0.1', '192.169.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8', '[2a00:1450::1]'])(
    'accepts public %s', (ip) => expect(isPublicIp(ip)).toBe(true),
  );

  it('refuses non-IPs', () => {
    for (const x of ['localhost', 'example.com', '', null, '1.2.3', '1.2.3.256']) expect(isPublicIp(x)).toBe(false);
  });
});

describe('checkUrl', () => {
  it('needs http(s)', () => {
    expect(checkUrl('ftp://example.com/x')).toMatchObject({ ok: false, code: 400 });
    expect(checkUrl('file:///etc/passwd')).toMatchObject({ ok: false, code: 400 });
    expect(checkUrl('javascript:alert(1)')).toMatchObject({ ok: false, code: 400 });
    expect(checkUrl('nope')).toMatchObject({ ok: false, code: 400 });
  });
  it('refuses localhost and private literals with 403', () => {
    for (const u of ['http://localhost:3055/', 'http://foo.localhost/', 'http://127.0.0.1:4000/', 'http://[::1]:4000/', 'http://100.64.3.4/', 'http://192.168.1.1/', 'http://[::ffff:127.0.0.1]/']) {
      expect(checkUrl(u), u).toMatchObject({ ok: false, code: 403 });
    }
  });
  it('passes public hosts and literals', () => {
    expect(checkUrl('https://stream.radioparadise.com/mp3-192').ok).toBe(true);
    expect(checkUrl('http://8.8.8.8:8000/stream').ok).toBe(true);
  });
});

describe('guardedLookup', () => {
  const fake = (answers) => (host, opts, cb) => cb(null, answers[host] || []);
  const run = (lookup, host, opts) => new Promise((res) => lookup(host, opts, (err, a, f) => res({ err, a, f })));

  it('returns the first address when all is unset', async () => {
    const r = await run(makeGuardedLookup(fake({ 'ok.test': [{ address: '93.184.216.34', family: 4 }] })), 'ok.test', {});
    expect(r).toMatchObject({ err: null, a: '93.184.216.34', f: 4 });
  });
  it('returns the list when all is set', async () => {
    const list = [{ address: '93.184.216.34', family: 4 }, { address: '2606:2800::1', family: 6 }];
    const r = await run(makeGuardedLookup(fake({ 'ok.test': list })), 'ok.test', { all: true });
    expect(r.a).toEqual(list);
  });
  it('refuses a host with any private answer (rebinding)', async () => {
    const r = await run(makeGuardedLookup(fake({ 'evil.test': [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }] })), 'evil.test', {});
    expect(r.err?.code).toBe('EBLOCKED');
  });
  it('refuses a CGNAT (VPN overlay) answer', async () => {
    const r = await run(makeGuardedLookup(fake({ 'ts.test': [{ address: '100.101.102.103', family: 4 }] })), 'ts.test', {});
    expect(r.err?.code).toBe('EBLOCKED');
  });
});
