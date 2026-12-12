import type { VisEvent } from '../../core/types';

export type RefreshKind = 'none' | 'partial' | 'full';
export type RefreshMode = 'phrase' | 'bar' | 'beat';

export interface PolicyOptions {
  /** how often to redraw while music plays: phrase changes only, every bar, or every beat */
  mode: RefreshMode;
  /** seconds a partial refresh keeps the panel busy */
  partialSecs: number;
  /** seconds a full (flashing) refresh keeps the panel busy */
  fullSecs: number;
  /** after this many partials, the next refresh is full, to clear ghosting */
  fullEvery: number;
  /** while music plays, refresh at least this often (seconds) */
  maxIdle: number;
}

export const DEFAULT_POLICY: PolicyOptions = { mode: 'bar', partialSecs: 0.4, fullSecs: 3, fullEvery: 12, maxIdle: 8 };

const RANK: Record<RefreshKind, number> = { none: 0, partial: 1, full: 2 };

/**
 * Decides when a slow panel redraws. E-ink cannot animate, so it follows the music's
 * structure instead: a new phrase gets a full refresh, bars or beats get partial ones.
 * Requests that arrive while the panel is busy wait, and the strongest one wins.
 */
export class RefreshPolicy {
  opts: PolicyOptions;
  partials = 0;
  fulls = 0;
  private busyUntil = -1;
  private pending: RefreshKind = 'none';
  private last = Number.NaN;
  private sinceFull = 0;
  private playing = false;

  constructor(opts: Partial<PolicyOptions> = {}) { this.opts = { ...DEFAULT_POLICY, ...opts }; }

  /** feed this step's events; returns the refresh to start now, if any */
  update(events: VisEvent[], now: number): RefreshKind {
    if (Number.isNaN(this.last)) this.last = now;
    let want: RefreshKind = 'none';
    const bump = (k: RefreshKind) => { if (RANK[k] > RANK[want]) want = k; };
    for (const e of events) {
      switch (e.type) {
        case 'phrase': bump(e.reason === 'transform' ? 'partial' : 'full'); this.playing = true; break;
        case 'silence': bump('full'); this.playing = false; break;
        case 'key': bump('partial'); break;
        case 'beat':
          this.playing = true;
          if (this.opts.mode === 'beat' || (this.opts.mode === 'bar' && e.downbeat)) bump('partial');
          break;
      }
    }
    if (this.playing && now - this.last > this.opts.maxIdle) bump('partial');
    if (RANK[want] > RANK[this.pending]) this.pending = want;
    if (this.pending === 'none' || now < this.busyUntil) return 'none';

    let kind = this.pending; this.pending = 'none';
    if (kind === 'partial' && this.sinceFull >= this.opts.fullEvery) kind = 'full';
    if (kind === 'full') { this.fulls++; this.sinceFull = 0; this.busyUntil = now + this.opts.fullSecs; }
    else { this.partials++; this.sinceFull++; this.busyUntil = now + this.opts.partialSecs; }
    this.last = now;
    return kind;
  }

  /** seconds until the panel is free again */
  busyFor(now: number) { return Math.max(0, this.busyUntil - now); }
}
