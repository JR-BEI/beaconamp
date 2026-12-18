import { describe, it, expect } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { listZip, readEntry, parseViscolor, parsePledit, wszTokens, cleanCustomSkin, importWsz, extractSheets, ZIP_LIMITS } from './wsz';

// A minimal zip writer for fixtures: [{ name, data, store?, lieSize? }].
function makeZip(files) {
  const locals = [], central = [];
  let offset = 0;
  for (const f of files) {
    const data = Buffer.from(f.data);
    const comp = f.store ? data : deflateRawSync(data);
    const name = Buffer.from(f.name);
    const size = f.lieSize ?? data.length;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(f.flags || 0, 6); lh.writeUInt16LE(f.store ? 0 : 8, 8);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(size, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(f.flags || 0, 8); ch.writeUInt16LE(f.store ? 0 : 8, 10);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(size, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, comp);
    central.push(ch, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}

const VIS = Array.from({ length: 24 }, (_, i) => `${i * 10},${255 - i * 10},${i}, // colour ${i}`).join('\r\n');
const PL = '[Text]\r\nNormal=#00FF00\r\nCurrent=#FFFFFF\r\nNormalBG=#000000\r\nSelectedBG=#0000C6\r\nFont=Arial\r\n';

describe('zip reading', () => {
  it('reads stored and deflated entries, by base name in any case or folder', async () => {
    const z = makeZip([{ name: 'MySkin/VISCOLOR.TXT', data: VIS }, { name: 'pledit.txt', data: PL, store: true }, { name: 'dir/', data: '' }]);
    const m = listZip(z);
    expect([...m.keys()].sort()).toEqual(['pledit.txt', 'viscolor.txt']);
    expect(new TextDecoder().decode(await readEntry(z, m.get('viscolor.txt')))).toBe(VIS);
    expect(new TextDecoder().decode(await readEntry(z, m.get('pledit.txt')))).toBe(PL);
  });
  it('refuses what is not a zip, too many entries, encrypted, oversize and lying entries', async () => {
    expect(() => listZip(new Uint8Array(100))).toThrow(/Not a zip/);
    const many = makeZip(Array.from({ length: 5 }, (_, i) => ({ name: `f${i}.txt`, data: 'x' })));
    expect(() => listZip(many, { ...ZIP_LIMITS, entries: 4 })).toThrow(/Too many/);
    const enc = makeZip([{ name: 'a.txt', data: 'x', flags: 1 }]);
    await expect(readEntry(enc, listZip(enc).get('a.txt'))).rejects.toThrow(/Encrypted/);
    const big = makeZip([{ name: 'a.txt', data: 'x'.repeat(5000) }]);
    await expect(readEntry(big, listZip(big).get('a.txt'), { ...ZIP_LIMITS, entryBytes: 1000 })).rejects.toThrow(/too big/);
    // Declares 10 bytes, inflates to 5000: cut off at the declared size.
    const liar = makeZip([{ name: 'a.txt', data: 'x'.repeat(5000), lieSize: 10 }]);
    await expect(readEntry(liar, listZip(liar).get('a.txt'))).rejects.toThrow(/too big/);
    // The shared budget caps the whole import.
    const two = makeZip([{ name: 'a.txt', data: 'x'.repeat(600) }, { name: 'b.txt', data: 'y'.repeat(600) }]);
    const m2 = listZip(two), budget = { left: 1000 };
    await readEntry(two, m2.get('a.txt'), ZIP_LIMITS, budget);
    await expect(readEntry(two, m2.get('b.txt'), ZIP_LIMITS, budget)).rejects.toThrow(/too big/);
  });
});

describe('skin text files', () => {
  it('parses viscolor.txt, ignoring comments and junk, and needs 18 rows', () => {
    const v = parseViscolor(`junk\n${VIS}\n999,0,0`);
    expect(v).toHaveLength(24);
    expect(v[1]).toEqual([10, 245, 1]);
    expect(parseViscolor('1,2,3\n4,5,6')).toBe(null);
    expect(parseViscolor('300,0,0\n'.repeat(18))[0]).toEqual([255, 0, 0]);
  });
  it('parses pledit.txt [Text] colours only', () => {
    expect(parsePledit(PL)).toEqual({ normal: '#00ff00', current: '#ffffff', normalBg: '#000000', selectedBg: '#0000c6' });
    expect(parsePledit('[Other]\nNormal=#00FF00')).toBe(null);
    expect(parsePledit('[text]\nnormal=00ff00\nNormalBG=nope')).toEqual({ normal: '#00ff00' });
  });
  it('maps to tokens: pledit wins the LCD, viscolor drives the visualizer', () => {
    const t = wszTokens({ vis: parseViscolor(VIS), pl: parsePledit(PL) });
    expect(t.lcd).toBe('#00ff00');
    expect(t.lcdbg).toBe('#000000');
    expect(t['desktop-vis-low']).toBe('#aa5511');
    expect(t['desktop-vis-peak']).toBe('#e61917');
    expect(t['amp-pl-sel']).toBe('#0000c6');
    expect(wszTokens({ vis: null, pl: { normal: '#123456' } })).toEqual({ lcd: '#123456' });
  });
  it('cleans the stored skin', () => {
    const ok = cleanCustomSkin({ name: 'Cool\u0007 Skin', base: 'beacon', tokens: { lcd: '#00FF00', bogus: '#000000', lcdbg: 'red' } }, (id) => id === 'beacon');
    expect(ok).toEqual({ name: 'Cool Skin', base: 'beacon', tokens: { lcd: '#00ff00' } });
    expect(cleanCustomSkin({ name: 'x', base: 'nope', tokens: { lcd: '#000000' } }, (id) => id === 'beacon')).toBe(null);
    expect(cleanCustomSkin({ name: 'x', base: 'beacon', tokens: {} })).toBe(null);
  });
});

describe('importWsz', () => {
  it('imports a skin end to end', async () => {
    const r = await importWsz(makeZip([{ name: 'viscolor.txt', data: VIS }, { name: 'pledit.txt', data: PL }]), 'Big_Green.wsz');
    expect(r.name).toBe('Big Green');
    expect(r.tokens.lcd).toBe('#00ff00');
  });
  it('says so when the skin has neither file', async () => {
    await expect(importWsz(makeZip([{ name: 'readme.txt', data: 'hi' }]))).rejects.toThrow(/No main.bmp, viscolor.txt or pledit.txt/);
  });
  it('flags a skin with main.bmp as Classic-capable, even without colour files', async () => {
    const r = await importWsz(makeZip([{ name: 'Skin/Main.BMP', data: 'BM..' }]), 'x.wsz');
    expect(r.classic).toBe(true);
    expect(r.tokens).toEqual({});
    expect(cleanCustomSkin({ name: 'x', base: 'beacon', tokens: {}, classic: true })).toEqual({ name: 'x', base: 'beacon', tokens: {}, classic: true });
  });
  it('extracts the classic sheets it is asked for, and needs main.bmp', async () => {
    const z = makeZip([{ name: 'a/MAIN.bmp', data: 'M' }, { name: 'a/cbuttons.bmp', data: 'C' }, { name: 'a/other.bmp', data: 'O' }]);
    const sh = await extractSheets(z, ['main', 'cbuttons', 'text']);
    expect(Object.keys(sh).sort()).toEqual(['cbuttons', 'main']);
    expect(new TextDecoder().decode(sh.main)).toBe('M');
    expect(await extractSheets(makeZip([{ name: 'cbuttons.bmp', data: 'C' }]), ['main'])).toBe(null);
  });
});
