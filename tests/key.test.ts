import { describe, expect, it } from 'vitest';
import { KS_MAJ, KS_MIN, KeyDetector } from '../src/core/key';

const rotate = (p: number[], tonic: number) => p.map((_, i) => p[((i - tonic) % 12 + 12) % 12]);

describe('KeyDetector', () => {
  it.each([[0, false], [7, false], [9, true], [4, true]] as const)('finds tonic %i (minor %s) from its profile', (tonic, minor) => {
    const k = new KeyDetector(), prof = rotate(minor ? KS_MIN : KS_MAJ, tonic);
    for (let i = 0; i < 40; i++) k.push(prof);
    expect(k.tonic).toBe(tonic);
    expect(k.minor).toBe(minor);
    expect(k.conf).toBeGreaterThan(0.3);
  });
  it('waits for enough frames before guessing', () => {
    const k = new KeyDetector();
    for (let i = 0; i < 10; i++) expect(k.push(rotate(KS_MAJ, 5))).toBe(false);
  });
});
