import { describe, expect, it } from 'vitest';
import type { DotFrame } from '../src/core/types';
import { diffCount, pack1bpp, pack2bpp } from '../src/outputs/eink/pack';
import { RefreshPolicy } from '../src/outputs/eink/policy';
import { invert, rasterize } from '../src/outputs/eink/raster';

const frame = (w: number, h: number, fill: (i: number) => number, ghost = 0): DotFrame => ({
  w, h, levels: Uint8Array.from({ length: w * h }, (_, i) => fill(i)), ghost: new Uint8Array(w * h).fill(ghost),
  ink: [0, 0, 0], ghostInk: [0, 0, 0], bg: 0, time: 0,
});

describe('rasterize', () => {
  it('draws a centred disc per dot, bigger for higher levels', () => {
    const small = rasterize(frame(1, 1, () => 1), 8, 8, 8, 2), big = rasterize(frame(1, 1, () => 3), 8, 8, 8, 2);
    const count = (p: Uint8Array) => p.filter(v => v > 0).length;
    expect(count(small.px)).toBeGreaterThan(0);
    expect(count(big.px)).toBeGreaterThan(count(small.px));
    expect(big.px[0]).toBe(0);           // corner stays paper
    expect(big.px[4 * 8 + 4]).toBe(3);   // centre is ink
  });
  it('draws ghost dots grey on 4-grey panels only', () => {
    expect(Math.max(...rasterize(frame(1, 1, () => 3, 1), 8, 8, 8, 4).px)).toBe(2);
    expect(Math.max(...rasterize(frame(1, 1, () => 3, 1), 8, 8, 8, 2).px)).toBe(3);
  });
  it('inverts for dark paper', () => {
    const img = invert(rasterize(frame(1, 1, () => 3), 8, 8, 8, 2), 2);
    expect(img.px[0]).toBe(3); expect(img.px[4 * 8 + 4]).toBe(0);
  });
});

describe('pack', () => {
  const img = { w: 10, h: 2, px: Uint8Array.from([3, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) };
  it('packs 1 bit per pixel, MSB first, rows padded, set bit = white', () => {
    const b = pack1bpp(img);
    expect(b.length).toBe(4);
    expect(b[0]).toBe(0b01111111); expect(b[1]).toBe(0b10000000);
    expect(b[2]).toBe(0xff); expect(b[3]).toBe(0b11000000);
  });
  it('can pack with set bit = black', () => {
    const b = pack1bpp(img, false);
    expect(b[0]).toBe(0b10000000); expect(b[1]).toBe(0b01000000); expect(b[2]).toBe(0);
  });
  it('packs 2 bits per pixel with white = 11', () => {
    const b = pack2bpp({ w: 4, h: 1, px: Uint8Array.from([0, 1, 2, 3]) });
    expect(b[0]).toBe(0b11100100);
  });
  it('counts changed pixels', () => {
    expect(diffCount(img, { ...img, px: img.px.map(() => 0) })).toBe(2);
  });
});

describe('RefreshPolicy', () => {
  it('does a full refresh on a new phrase and partial ones on downbeats', () => {
    const p = new RefreshPolicy({ mode: 'bar', partialSecs: 0.4, fullSecs: 2 });
    expect(p.update([{ type: 'phrase', shape: 'ARCH', reason: 'a' }], 0)).toBe('full');
    expect(p.update([{ type: 'beat', index: 0, downbeat: true }], 2.5)).toBe('partial');
    expect(p.update([{ type: 'beat', index: 1, downbeat: false }], 3)).toBe('none');
  });
  it('holds requests while the panel is busy, keeping the strongest', () => {
    const p = new RefreshPolicy({ mode: 'beat', partialSecs: 0.4, fullSecs: 2 });
    expect(p.update([{ type: 'beat', index: 0, downbeat: true }], 0)).toBe('partial');
    expect(p.update([{ type: 'phrase', shape: 'FLAT', reason: 'a' }], 0.1)).toBe('none');
    expect(p.update([{ type: 'beat', index: 1, downbeat: false }], 0.2)).toBe('none');
    expect(p.update([], 0.5)).toBe('full');
  });
  it('turns every Nth partial into a full refresh to clear ghosting', () => {
    const p = new RefreshPolicy({ mode: 'beat', partialSecs: 0.1, fullSecs: 0.1, fullEvery: 3 });
    const kinds = Array.from({ length: 4 }, (_, i) => p.update([{ type: 'beat', index: i, downbeat: false }], i));
    expect(kinds).toEqual(['partial', 'partial', 'partial', 'full']);
  });
  it('in phrase mode, beats alone do not refresh', () => {
    const p = new RefreshPolicy({ mode: 'phrase', maxIdle: 100 });
    expect(p.update([{ type: 'beat', index: 0, downbeat: true }], 0)).toBe('none');
  });
});
