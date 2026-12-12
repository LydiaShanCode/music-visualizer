import { describe, expect, it } from 'vitest';
import { TempoTracker } from '../src/core/tempo';

/** onset envelope with a spike every `period` ticks (60 Hz) */
const env = (period: number) => (k: number) => (k % period < 2 ? 1 : 0);

describe('TempoTracker', () => {
  it.each([[30, 120], [25, 144], [40, 90]])('locks onto a pulse every %i ticks (%i bpm)', (period, bpm) => {
    const t = new TempoTracker();
    for (let i = 0; i < 6; i++) t.estimate(env(period));
    expect(t.bpm).toBeGreaterThan(bpm * 0.96);
    expect(t.bpm).toBeLessThan(bpm * 1.04);
  });
  it('ignores silence', () => {
    const t = new TempoTracker();
    expect(t.estimate(() => 0)).toBe('none');
    expect(t.bpm).toBe(120);
  });
});
