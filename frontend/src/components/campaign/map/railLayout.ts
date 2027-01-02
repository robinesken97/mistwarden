// ============================================
// The wide layout's map rail: one column of cells on the map's right edge,
// or two balanced columns where one does not fit the map's height.
//
// Cells are 44 px (40 on a phone layout with a mouse), 4 apart (none on the
// phone and tablet layouts), with 4 of padding; a line between groups adds
// 1 px and one more gap, on those layouts nothing. The rule
// (layout spec): one column, unless its height plus 16 px is more than the
// map is tall. Then the tools stand inside, the GM's layers and the view outside.
// ============================================

export const RAIL_GAP = 4;
export const RAIL_PADDING = 4;
/** A line between groups: 1 px, and the gap after it. */
export const RAIL_DIVIDER = 1 + RAIL_GAP;
/** The room kept above and below the rail on the map. */
export const RAIL_MARGIN = 16;

/** One column's height: `groups` are the cells in each group, empty groups left out. */
export function railColumnHeight(groups: readonly number[], cell: number, gap = RAIL_GAP): number {
  const filled = groups.filter((n) => n > 0);
  const cells = filled.reduce((sum, n) => sum + n, 0);
  if (cells === 0) return 0;
  const lines = gap === 0 ? 0 : (filled.length - 1) * RAIL_DIVIDER;
  return cells * cell + (cells - 1) * gap + lines + 2 * RAIL_PADDING;
}

/** Whether the rail goes to two columns on a map `mapHeight` tall. */
export function railTwoColumns(groups: readonly number[], cell: number, mapHeight: number, gap = RAIL_GAP): boolean {
  return mapHeight > 0 && railColumnHeight(groups, cell, gap) + RAIL_MARGIN > mapHeight;
}

/** Whether columns of so many cells each find room on a map `mapHeight` tall; a phone's rail that does not is left off. */
export function railFits(columns: readonly number[], cell: number, mapHeight: number, gap = RAIL_GAP): boolean {
  return columns.every((cells) => railColumnHeight([cells], cell, gap) <= mapHeight);
}

/**
 * How the rail stands on the map: whole, left off, or scrolling in the room
 * there is. A phone or tablet drops it only under a sheet that leaves no room
 * for it; a phone on its side has top cards but no sheet, and there the tools
 * stay, since nothing else offers them: under Draw's strip they scroll.
 */
export function railRoom(
  cover: { top: number; bottom: number }, compact: boolean, columns: readonly number[], cell: number, mapHeight: number,
  /** A sheet or a notice lies over the map from below; the tab card alone does not. */
  sheet = cover.bottom > 0,
): 'whole' | 'scroll' | 'none' {
  if (!compact) return (cover.top > 0 || cover.bottom > 0) && mapHeight < 2 * cell ? 'none' : 'whole';
  // The compact layouts' cells touch. With less than 8 px of air above and below it scrolls, which keeps that air (MapRail).
  if (railFits(columns, cell, mapHeight - RAIL_MARGIN, 0)) return 'whole';
  if (sheet && !railFits(columns, cell, mapHeight, 0)) return 'none';
  // A height of 0 or less is a map not yet measured.
  return mapHeight > 0 ? 'scroll' : 'whole';
}

/** The rail's width with `columns` columns, its 1 px border included. */
export function railWidth(columns: 1 | 2, cell: number): number {
  return columns * cell + (columns - 1) * RAIL_GAP + 2 * RAIL_PADDING + 2;
}
