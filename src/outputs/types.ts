import type { DotFrame, VisEvent } from '../core/types';

/**
 * A place frames go. Each output decides its own dot grid size and refresh rate,
 * so a fast screen and a slow e-ink panel can share one visualizer core.
 */
export interface Output {
  readonly name: string;
  /** dot grid (cells) this output wants for a viewport of cssW × cssH */
  gridSize(cssW: number, cssH: number, cell: number): { W: number; H: number };
  resize(cssW: number, cssH: number, dpr: number, cell: number): void;
  present(frame: DotFrame, events: VisEvent[], now: number): void;
  setVisible(on: boolean): void;
}
