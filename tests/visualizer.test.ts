import { describe, expect, it } from 'vitest';
import type { VisEvent } from '../src/core/types';
import { Visualizer } from '../src/core/visualizer';
import { nullSurface, synthFrames } from './helpers';

describe('Visualizer (headless, synthetic audio)', () => {
  it('hears the music: tempo, key, beats and phrases', () => {
    const v = new Visualizer(nullSurface);
    v.resize(120, 80);
    const frames = synthFrames({ bpm: 120, notes: [60, 64, 67, 72, 76, 79], seconds: 40 });
    const events: VisEvent[] = [];
    frames.forEach((f, n) => { const r = v.step(f, 1 / 60, n / 60); events.push(...r.events); });
    expect(v.F.active).toBe(true);
    expect(Math.abs(v.bpm - 120)).toBeLessThan(4);
    expect(v.key.tonic).toBe(0);
    expect(v.key.minor).toBe(false);
    expect(events.filter(e => e.type === 'beat').length).toBeGreaterThan(40);
    expect(events.some(e => e.type === 'phrase')).toBe(true);
    expect(events.filter(e => e.type === 'kick').length).toBeGreaterThan(20);
  });

  it('goes quiet and reports silence when the audio stops', () => {
    const v = new Visualizer(nullSurface);
    v.resize(60, 40);
    synthFrames({ bpm: 120, notes: [60, 64, 67], seconds: 10 }).forEach((f, n) => v.step(f, 1 / 60, n / 60));
    const events: VisEvent[] = [];
    for (let n = 0; n < 240; n++) events.push(...v.step(null, 1 / 60, 10 + n / 60).events);
    expect(v.F.active).toBe(false);
    expect(v.presence).toBeLessThan(0.05);
    expect(events.some(e => e.type === 'silence')).toBe(true);
  });

  it('produces a frame sized to the grid', () => {
    const v = new Visualizer(nullSurface);
    v.resize(33, 21);
    const { frame } = v.step(null, 1 / 60, 0);
    expect(frame.w).toBe(33); expect(frame.h).toBe(21); expect(frame.levels.length).toBe(33 * 21);
  });
});
