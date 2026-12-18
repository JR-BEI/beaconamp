import { describe, it, expect } from 'vitest';
import { glyph, textWidth, GLYPH_H } from './pixel-font';

describe('pixel font', () => {
  it('has 7 rows for every glyph', () => {
    for (const ch of 'ABCXYZ0123456789 .:-?!/*') expect(glyph(ch)).toHaveLength(GLYPH_H);
  });
  it('draws lower case as upper and drops accents', () => {
    expect(glyph('a')).toEqual(glyph('A'));
    expect(glyph('é')).toEqual(glyph('E'));
    expect(glyph('Ü')).toEqual(glyph('U'));
  });
  it('falls back to ? for what it has no glyph for', () => {
    expect(glyph('漢')).toEqual(glyph('?'));
  });
  it('measures text in font pixels: 5 wide, 1 apart', () => {
    expect(textWidth('')).toBe(0);
    expect(textWidth('AB')).toBe(11);
  });
});
