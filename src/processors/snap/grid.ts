export interface SnapGridDimension {
  cols: number;
  rows: number;
}

export const MAX_SNAP_GRID_DIMENSION = 100;

export function parseSnapGridDimension(value: unknown): SnapGridDimension | null {
  if (typeof value !== 'string') return null;
  const match = /^\s*(\d+)\s*,\s*(\d+)/.exec(value);
  if (!match) return null;
  const cols = parseInt(match[1], 10);
  const rows = parseInt(match[2], 10);
  if (!Number.isFinite(cols) || !Number.isFinite(rows) || cols <= 0 || rows <= 0) return null;
  return { cols, rows };
}

export function parseSnapSpan(value: unknown): { spanX: number; spanY: number } {
  if (typeof value !== 'string') return { spanX: 1, spanY: 1 };
  const match = /^\s*(\d+)\s*,\s*(\d+)/.exec(value);
  if (!match) return { spanX: 1, spanY: 1 };
  const spanX = parseInt(match[1], 10);
  const spanY = parseInt(match[2], 10);
  return {
    spanX: Number.isFinite(spanX) && spanX > 0 ? spanX : 1,
    spanY: Number.isFinite(spanY) && spanY > 0 ? spanY : 1,
  };
}

export function resolveSnapGridDimensions(params: {
  selectedLayout?: SnapGridDimension | null;
  pageGridDimension?: unknown;
  pageSetGridDimension?: unknown;
  placements: Array<{ GridPosition?: unknown; GridSpan?: unknown }>;
}): SnapGridDimension {
  const declaredDimension =
    parseSnapGridDimension(params.pageGridDimension) ||
    parseSnapGridDimension(params.pageSetGridDimension);

  let cols = params.selectedLayout?.cols || declaredDimension?.cols || 0;
  let rows = params.selectedLayout?.rows || declaredDimension?.rows || 0;

  if (cols <= 0 || rows <= 0) {
    let maxX = -1;
    let maxY = -1;
    for (const placement of params.placements) {
      if (typeof placement.GridPosition !== 'string') continue;
      const positionMatch = /^\s*(\d+)\s*,\s*(\d+)/.exec(placement.GridPosition);
      if (!positionMatch) continue;
      const x = parseInt(positionMatch[1], 10);
      const y = parseInt(positionMatch[2], 10);
      const { spanX, spanY } = parseSnapSpan(placement.GridSpan);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        maxX = Math.max(maxX, x + spanX - 1);
        maxY = Math.max(maxY, y + spanY - 1);
      }
    }
    cols = maxX >= 0 ? maxX + 1 : 1;
    rows = maxY >= 0 ? maxY + 1 : 1;
  }

  return {
    cols: Math.min(MAX_SNAP_GRID_DIMENSION, Math.max(1, Math.floor(cols))),
    rows: Math.min(MAX_SNAP_GRID_DIMENSION, Math.max(1, Math.floor(rows))),
  };
}
