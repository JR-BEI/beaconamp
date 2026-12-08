import { describe, it, expect } from 'vitest';
import { httpsOnly } from './client-api';

describe('httpsOnly', () => {
  it('keeps https stations, drops http ones (mixed content on an https page)', () => {
    const rows = [{ url: 'https://a.example/s.mp3' }, { url: 'http://b.example/s.mp3' }, { url: 'HTTPS://c.example/x' }];
    expect(httpsOnly(rows).map((r) => r.url)).toEqual(['https://a.example/s.mp3', 'HTTPS://c.example/x']);
  });
});
