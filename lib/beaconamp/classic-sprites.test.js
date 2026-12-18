import { describe, it, expect } from 'vitest';
import { glyphAt, volumeOffset, balanceOffset, thumbX, timeDigits, marqueeWindow, marqueeTitle, MARQUEE_CHARS, SPRITES, LAYOUT, SHEETS, visRowColor } from './classic-sprites';

describe('classic sprite map', () => {
  it('finds glyphs in text.bmp (Webamp FONT_LOOKUP positions)', () => {
    expect(glyphAt('a')).toEqual([0, 0]);
    expect(glyphAt('Z')).toEqual([125, 0]);
    expect(glyphAt('0')).toEqual([0, 6]);
    expect(glyphAt(':')).toEqual([60, 6]);
    expect(glyphAt('#')).toEqual([150, 6]);
    expect(glyphAt('?')).toEqual([15, 12]);
    expect(glyphAt(' ')).toEqual([150, 0]);
    expect(glyphAt('~')).toEqual([150, 0]);
    expect(glyphAt('<')).toEqual(glyphAt('['));
  });
  it('picks volume and balance frames the way Webamp does', () => {
    expect(volumeOffset(0)).toBe(0);
    expect(volumeOffset(1)).toBe(27 * 15);
    expect(volumeOffset(0.5)).toBe(13 * 15);
    expect(balanceOffset(0)).toBe(0);
    expect(balanceOffset(-1)).toBe(27 * 15);
    expect(balanceOffset(0.5)).toBe(13 * 15);
    expect(thumbX(1, 65, 14)).toBe(51);
    expect(thumbX(-3, 65, 14)).toBe(0);
  });
  it('splits time into four digits', () => {
    expect(timeDigits(0)).toEqual([0, 0, 0, 0]);
    expect(timeDigits(754.9)).toEqual([1, 2, 3, 4]);
    expect(timeDigits(99999)).toEqual([9, 9, 3, 9]);
  });
  it('loops a long marquee one character a step and pads a short one', () => {
    expect(marqueeWindow('hi', 5)).toBe('hi'.padEnd(MARQUEE_CHARS));
    const long = 'x'.repeat(40) + 'END';
    expect(marqueeWindow(long, 0)).toHaveLength(MARQUEE_CHARS);
    expect(marqueeWindow(long, 40).startsWith('END  ***  ')).toBe(true);
    expect(marqueeWindow(long, 50)).toBe(marqueeWindow(long, 0));
    expect(marqueeTitle(2, 'A - B', 225)).toBe('3. A - B (3:45)');
    expect(marqueeTitle(0, 'Radio', NaN)).toBe('1. Radio');
  });
  it('every sprite names a known sheet, and the visualizer rows stay in viscolor', () => {
    for (const [sheet] of Object.values(SPRITES)) expect(SHEETS).toContain(sheet);
    expect(LAYOUT.position[2]).toBe(SPRITES.posBg[3]);
    expect([visRowColor(-1), visRowColor(0), visRowColor(15), visRowColor(99)]).toEqual([2, 2, 17, 17]);
  });
});

describe('classic EQ and playlist maths', async () => {
  const m = await import('./classic-sprites');
  it('picks band frames the way Webamp does (28 frames, 14 a row, 15×65 apart)', () => {
    expect(m.bandFrame(0)).toEqual({ sx: 13, sy: 164 });
    expect(m.bandFrame(50)).toEqual({ sx: 13 + 0 * 15, sy: 164 + 65 }); // frame 14 starts the second row
    expect(m.bandFrame(100)).toEqual({ sx: 13 + 13 * 15, sy: 164 + 65 });
    expect([m.bandThumbY(100), m.bandThumbY(0), m.bandThumbY(50)]).toEqual([0, 51, 26]);
  });
  it('maps dB and percent both ways', () => {
    expect(m.dbToPercent(0, -12, 12)).toBe(50);
    expect(m.dbToPercent(99, -12, 12)).toBe(100);
    expect(m.percentToDb(25, -12, 12)).toBe(-6);
  });
  it('splines through the band points and stays in the graph', () => {
    const flat = m.eqCurve(new Array(10).fill(50));
    expect(flat).toHaveLength(109);
    expect(new Set(flat)).toEqual(new Set([9]));
    const ys = m.eqCurve([100, 0, 100, 0, 100, 0, 100, 0, 100, 0]);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBe(18);
    expect(ys[0]).toBe(0);
    expect(ys[12]).toBe(18);
    const line = m.splineSample([0, 1, 2], [0, 1, 2]);
    expect(line.map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 1, 2]);
  });
  it('sizes the playlist in 25×29 steps and cleans stored steps', () => {
    expect(m.plSize([0, 0])).toEqual({ w: 275, h: 116 });
    expect(m.plSize([2, 3])).toEqual({ w: 325, h: 203 });
    expect(m.cleanPlSteps([99, -4])).toEqual([20, 0]);
    expect(m.cleanPlSteps('x')).toEqual([0, 2]);
  });
  it('formats running time', () => {
    expect(m.runningTime(83, 16567, false)).toBe('1:23/4:36:07');
    expect(m.runningTime(0, 0, true)).toBe('0:00/0:00+');
  });
  it('every EQ/PL sprite names a known sheet', () => {
    for (const [sheet] of Object.values(m.SPRITES)) expect(m.SHEETS).toContain(sheet);
  });
});
