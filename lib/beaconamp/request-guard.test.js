import { describe, it, expect } from 'vitest';
import { checkRequest, refuse } from './request-guard';

const h = (o) => new Headers(o);

describe('checkRequest', () => {
  it('lets the page itself through', () => {
    for (const host of ['127.0.0.1:3077', 'localhost:3077', '[::1]:3077', 'LOCALHOST', '127.0.0.1']) {
      expect(checkRequest(h({ host, 'sec-fetch-site': 'same-origin' })).ok).toBe(true);
    }
    expect(checkRequest(h({ host: '127.0.0.1:3077', 'sec-fetch-site': 'none' })).ok).toBe(true);
    expect(checkRequest(h({ host: '127.0.0.1:3077' })).ok).toBe(true); // curl
  });
  it('refuses a DNS-rebound hostname', () => {
    for (const host of ['evil.example:3077', 'evil.example', '127.0.0.1.evil.example', 'localhost.evil.example:3077', '203.0.113.5:3077', '']) {
      expect(checkRequest(h({ host, 'sec-fetch-site': 'same-origin' }))).toMatchObject({ ok: false, status: 403 });
    }
  });
  it('refuses requests made by other sites', () => {
    for (const site of ['cross-site', 'same-site', 'CROSS-SITE']) {
      expect(checkRequest(h({ host: '127.0.0.1:3077', 'sec-fetch-site': site })).ok).toBe(false);
    }
  });
  it('accepts a plain header object too', () => {
    expect(checkRequest({ host: 'localhost:3077' }).ok).toBe(true);
  });
});

describe('refuse', () => {
  it('returns a 403 Response or null', async () => {
    expect(refuse(new Request('http://127.0.0.1:3077/api/x', { headers: { host: '127.0.0.1:3077', 'sec-fetch-site': 'same-origin' } }))).toBe(null);
    const r = refuse(new Request('http://127.0.0.1:3077/api/x', { headers: { host: '127.0.0.1:3077', 'sec-fetch-site': 'cross-site' } }));
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/other sites/);
  });
});
