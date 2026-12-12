import { describe, expect, it } from 'vitest';
import { classifyShape } from '../src/core/visualizer';

const seq = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));

describe('classifyShape', () => {
  it('flat loudness is FLAT', () => expect(classifyShape(seq(16, () => 0.1))).toBe('FLAT'));
  it('a build is RISING', () => expect(classifyShape(seq(16, i => 0.02 + i * 0.01))).toBe('RISING'));
  it('a fade is FALLING', () => expect(classifyShape(seq(16, i => 0.2 - i * 0.011))).toBe('FALLING'));
  it('up then down is ARCH', () => expect(classifyShape(seq(16, i => 0.05 + Math.sin(Math.PI * i / 15) * 0.2))).toBe('ARCH'));
  it('silence is FLAT', () => expect(classifyShape(seq(8, () => 0))).toBe('FLAT'));
});
