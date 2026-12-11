import { create } from 'zustand';

// Lets every load path (sidebar, links, autosave) and the first drop ask the diagram (App.tsx)
// to fit the view once the given nodes are rendered and measured.
// - 'if-not-visible': keep the stored viewport when the whole diagram is visible in the current canvas,
//   otherwise fit (a diagram saved on a large screen and opened on a phone).
// - 'always': fit (first component dropped onto an empty canvas).
export type ViewportFitMode = 'if-not-visible' | 'always';

export type ViewportFitRequest = { seq: number; nodeIds: string[]; mode: ViewportFitMode };

type ViewportFitRequestStore = {
  request: ViewportFitRequest | null;
  requestViewportFit: (nodeIds: string[], mode: ViewportFitMode) => void;
};

let requestSeq = 0;

export const useViewportFitRequestStore = create<ViewportFitRequestStore>((set) => ({
  request: null,
  requestViewportFit: (nodeIds, mode) => set({ request: { seq: ++requestSeq, nodeIds, mode } }),
}));

type Rect = { x: number; y: number; width: number; height: number };
type Viewport = { x: number; y: number; zoom: number };

// True when the diagram bounds (flow coordinates) lie completely inside the canvas at this viewport.
export function isRectVisibleInViewport(bounds: Rect, viewport: Viewport, canvasWidth: number, canvasHeight: number): boolean {
  if(viewport.zoom <= 0 || canvasWidth <= 0 || canvasHeight <= 0) return false;
  const left = -viewport.x / viewport.zoom;
  const top = -viewport.y / viewport.zoom;
  const right = left + canvasWidth / viewport.zoom;
  const bottom = top + canvasHeight / viewport.zoom;
  return bounds.x >= left
    && bounds.y >= top
    && bounds.x + bounds.width <= right
    && bounds.y + bounds.height <= bottom;
}
