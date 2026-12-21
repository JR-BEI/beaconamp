// @vitest-environment node
// The route handlers take their guard from the host. These tests pin that seam: no guard, no
// handler; a refusing guard answers before any work (no fetch, no relay slot); and the relay's own
// URL checks still hold when the guard lets a request through.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createArtHandler } from './art';
import { createNowHandler } from './now';
import { createOembedHandler } from './oembed';
import { createRelayHandler } from './relay';
import { createStationsHandler } from './stations';
import { refuse } from '../request-guard';

const FACTORIES = {
  art: [createArtHandler, '/api/beaconamp/art?q=Artist%20-%20Title'],
  now: [createNowHandler, '/api/beaconamp/now?url=https%3A%2F%2Fexample.com%2Fs'],
  oembed: [createOembedHandler, '/api/beaconamp/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabc'],
  relay: [createRelayHandler, '/api/beaconamp/relay?url=https%3A%2F%2Fexample.com%2Fstream'],
  stations: [createStationsHandler, '/api/beaconamp/stations?name=jazz'],
};
const req = (path, host = '127.0.0.1:3077', extra = {}) =>
  new Request(`http://${host}${path}`, { headers: { host, ...extra } });

afterEach(() => vi.restoreAllMocks());

describe.each(Object.entries(FACTORIES))('%s handler', (name, [create, path]) => {
  it('will not build without a guard function', () => {
    expect(() => create()).toThrow(TypeError);
    expect(() => create({ guard: 'loopback' })).toThrow(TypeError);
  });

  it("returns the guard's refusal before doing any work", async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const seen = [];
    const GET = create({ guard: (r) => { seen.push(r); return Response.json({ error: 'no' }, { status: 403 }); } });
    const request = req(path);
    const res = await GET(request);
    expect(res.status).toBe(403);
    expect(seen).toEqual([request]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('with the loopback guard, refuses a foreign Host and a cross-site page', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const GET = create({ guard: refuse });
    expect((await GET(req(path, 'evil.example'))).status).toBe(403);
    expect((await GET(req(path, '127.0.0.1:3077', { 'sec-fetch-site': 'cross-site' }))).status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('relay URL checks behind a guard that lets everything through', () => {
  const GET = createRelayHandler({ guard: () => null });
  it.each([
    ['loopback', 'http://127.0.0.1:22/'],
    ['IPv6 loopback', 'http://[::1]:4000/'],
    ['link-local metadata', 'http://169.254.169.254/latest/meta-data/'],
    ['not http', 'file:///etc/passwd'],
  ])('refuses a %s address', async (_, target) => {
    const res = await GET(req(`/api/beaconamp/relay?url=${encodeURIComponent(target)}`));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});
