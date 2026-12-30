export const MAX_TOUCHCHAT_GRID_DIMENSION = 100;

export function resolveTouchChatBoxPlacement(
  instance: {
    position_x?: number | null;
    position_y?: number | null;
    size_x?: number | null;
    size_y?: number | null;
  },
  layoutX: number,
  layoutY: number
): { boxX: number; boxY: number; boxWidth: number; boxHeight: number } {
  const boxWidth = Math.max(1, Math.floor(Number(layoutX) || 1));
  const boxHeight = Math.max(1, Math.floor(Number(layoutY) || 1));
  const toCellOffset = (
    position: number | null | undefined,
    size: number | null | undefined,
    span: number
  ): number => {
    const pos = Number(position) || 0;
    const instanceSize = Number(size) || 0;
    if (!Number.isFinite(pos) || pos <= 0) return 0;
    // TouchChat normally stores placement in 0..10000 normalized units.
    // Fall back to treating small values as direct cell offsets for older files.
    const cells = instanceSize >= 100 ? Math.round((pos * span) / instanceSize) : Math.floor(pos);
    if (!Number.isFinite(cells) || cells < 0) return 0;
    return Math.min(MAX_TOUCHCHAT_GRID_DIMENSION - 1, cells);
  };
  return {
    boxX: toCellOffset(instance.position_x, instance.size_x, boxWidth),
    boxY: toCellOffset(instance.position_y, instance.size_y, boxHeight),
    boxWidth,
    boxHeight,
  };
}
