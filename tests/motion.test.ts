import { describe, expect, it } from 'vitest';
import { motionCells } from '../src/water/motion';

const frame = (w: number, h: number, v = 100) => new Float32Array(w * h).fill(v);

describe('motionCells', () => {
  it('reports nothing for a still picture or camera noise', () => {
    const a = frame(8, 4), b = frame(8, 4, 104);
    expect(motionCells(a, a, 8, 4)).toEqual([]);
    expect(motionCells(a, b, 8, 4)).toEqual([]);
  });
  it('finds a moving patch where it is', () => {
    const a = frame(8, 4), b = frame(8, 4);
    b[1 * 8 + 6] = 220;
    const cells = motionCells(a, b, 8, 4);
    expect(cells).toHaveLength(1);
    expect(cells[0].x).toBeCloseTo(6.5 / 8); expect(cells[0].y).toBeCloseTo(1.5 / 4);
    expect(cells[0].amount).toBeGreaterThan(0.5);
  });
  it('ignores a change across the whole picture', () => {
    expect(motionCells(frame(8, 4, 40), frame(8, 4, 200), 8, 4)).toEqual([]);
  });
});
