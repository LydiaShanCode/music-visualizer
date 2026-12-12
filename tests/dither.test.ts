import { describe, expect, it } from 'vitest';
import { bayerMap, quantBayer, quantFS } from '../src/core/dither';

describe('dither', () => {
  const W = 16, H = 16, bay = bayerMap(W, H);
  it('maps black to no dots and white to the largest dot', () => {
    const out = new Uint8Array(W * H);
    quantBayer(new Float32Array(W * H), out, bay); expect(Math.max(...out)).toBe(0);
    quantBayer(new Float32Array(W * H).fill(1), out, bay); expect(Math.min(...out)).toBe(3);
  });
  it('mid grey mixes two sizes in roughly equal parts', () => {
    const out = new Uint8Array(W * H);
    quantBayer(new Float32Array(W * H).fill(0.5), out, bay);
    const ones = out.filter(v => v === 1).length, twos = out.filter(v => v === 2).length;
    expect(ones + twos).toBe(W * H);
    expect(Math.abs(ones - twos)).toBeLessThan(W * H * 0.1);
  });
  it('diffusion keeps average coverage close to the tone', () => {
    const out = new Uint8Array(W * H);
    quantFS(new Float32Array(W * H).fill(0.3), out, W, H, new Float32Array(W * H));
    const on = out.filter(v => v > 0).length / (W * H);
    expect(on).toBeGreaterThan(0.25); expect(on).toBeLessThan(0.35);
  });
});
