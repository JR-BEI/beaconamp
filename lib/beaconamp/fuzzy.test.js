import { describe, it, expect } from 'vitest';
import { fuzzyScore, fuzzyFilter } from './fuzzy';

describe('fuzzy jump', () => {
  it('needs every character, in order', () => {
    expect(fuzzyScore('bob', 'Radio BOB - Nu Metal')).toBeGreaterThan(0);
    expect(fuzzyScore('rbb', 'Radio BOB')).toBeGreaterThan(-1);
    expect(fuzzyScore('bbo', 'Radio BOB')).toBe(-1);
    expect(fuzzyScore('xyz', 'Radio BOB')).toBe(-1);
    expect(fuzzyScore('', 'anything')).toBe(0);
  });
  it('ranks word starts and runs first', () => {
    const items = [{ title: 'Big Old Box' }, { title: 'Radio BOB' }, { title: 'Bob Marley' }];
    expect(fuzzyFilter('bob', items).map((x) => x.item.title)).toEqual(['Bob Marley', 'Radio BOB', 'Big Old Box']);
  });
  it('keeps the original index for playing', () => {
    expect(fuzzyFilter('kn', [{ title: 'a' }, { title: 'Knows' }])).toEqual([{ i: 1, item: { title: 'Knows' } }]);
  });
});
