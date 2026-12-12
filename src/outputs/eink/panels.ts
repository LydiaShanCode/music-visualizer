/** Common e-paper panels. `cell` is pixels per dot cell, chosen so the ornaments stay legible. */
export interface PanelSpec {
  id: string;
  label: string;
  w: number;
  h: number;
  /** grey levels the panel can show: 2 (black/white) or 4 */
  greys: 2 | 4;
  cell: number;
  /** typical refresh times in seconds */
  partialSecs: number;
  fullSecs: number;
}

export const PANELS: PanelSpec[] = [
  { id: '2in13', label: '2.13″ 250×122', w: 250, h: 122, greys: 2, cell: 3, partialSecs: 0.3, fullSecs: 2 },
  { id: '2in9', label: '2.9″ 296×128', w: 296, h: 128, greys: 4, cell: 3, partialSecs: 0.3, fullSecs: 2 },
  { id: '4in2', label: '4.2″ 400×300', w: 400, h: 300, greys: 4, cell: 4, partialSecs: 0.4, fullSecs: 3 },
  { id: '7in5', label: '7.5″ 800×480', w: 800, h: 480, greys: 2, cell: 6, partialSecs: 0.5, fullSecs: 4 },
];

export const panelById = (id: string) => PANELS.find(p => p.id === id) ?? PANELS[2];
