import { describe, it, expect } from 'vitest';
import { parseRegion, regionFor } from './region';

describe('region.txt', () => {
  it('reads each window section, any case, points split by commas or spaces', () => {
    const r = parseRegion([
      '[Normal]',
      'NumPoints=4, 4',
      'PointList=0,0, 275,0, 275,14, 0,14,   3 14 272 14 272 116 3 116',
      '[WindowShade]',
      'numpoints=4',
      'pointlist=0,0,275,0,275,14,0,14',
      '[EQUALIZER]',
      'NumPoints=3',
      'PointList=0,0 275,0 137,116',
      '[Other]',
      'NumPoints=3',
      'PointList=0,0,1,1,2,2',
    ].join('\r\n'));
    expect(Object.keys(r).sort()).toEqual(['equalizer', 'normal', 'windowshade']);
    expect(r.normal).toHaveLength(2);
    expect(r.normal[1]).toEqual([[3, 14], [272, 14], [272, 116], [3, 116]]);
    expect(r.equalizer[0]).toEqual([[0, 0], [275, 0], [137, 116]]);
  });
  it('skips polygons under 3 points but uses up their points, and drops ones the list runs out on', () => {
    const r = parseRegion('[Normal]\nNumPoints=2,3,4\nPointList=9,9,9,9, 0,0,10,0,0,10, 1,1');
    expect(r.normal).toEqual([[[0, 0], [10, 0], [0, 10]]]);
  });
  it('ignores empty or broken sections and silly numbers', () => {
    expect(parseRegion('[Normal]\nNumPoints=\nPointList=')).toEqual({});
    expect(parseRegion('[Normal]\nNumPoints=3\nPointList=0,0,1,x,2,2')).toEqual({});
    expect(parseRegion('[Normal]\nNumPoints=3\nPointList=0,0,99999,0,2,2')).toEqual({});
    expect(parseRegion('')).toEqual({});
    expect(parseRegion('NumPoints=3\nPointList=0,0,1,0,1,1')).toEqual({});
  });
  it('picks the section for a window and shade state', () => {
    const regions = { normal: [1], windowshade: [2], equalizer: [3] };
    expect([regionFor(regions, 'main', false), regionFor(regions, 'main', true), regionFor(regions, 'eq', false), regionFor(regions, 'eq', true)])
      .toEqual([[1], [2], [3], null]);
    expect(regionFor(null, 'main', false)).toBe(null);
  });
});
