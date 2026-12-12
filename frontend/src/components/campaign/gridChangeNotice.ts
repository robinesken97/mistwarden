// Added for Mistwarden on 2026-12-12.
/**
 * What the map dialogs tell the GM before they save a change to a grid that
 * already holds a scene. The server keeps everything where it stands on the
 * picture (routes/maps.ts): walls, lights, drawings, fog and explored ground
 * move with the picture, and a token goes to the cell nearest its centre.
 */

export interface GridValues {
  gridSize: number;
  gridType: string;
  gridOffsetX: number;
  gridOffsetY: number;
  pictureWidth: number | null;
  pictureHeight: number | null;
}

const same = (a: GridValues, b: GridValues) =>
  a.gridSize === b.gridSize && a.gridType === b.gridType && a.gridOffsetX === b.gridOffsetX && a.gridOffsetY === b.gridOffsetY
  && a.pictureWidth === b.pictureWidth && a.pictureHeight === b.pictureHeight;

/** The warning for a grid edit, or null when the grid is as it was. `tokens` is how many tokens the scene holds (undefined when the page does not know). */
export function gridChangeNotice(opened: GridValues | null, current: GridValues, tokens: number | undefined): string | null {
  if (!opened || same(opened, current)) return null;
  const moved = tokens === undefined
    ? 'Tokens'
    : tokens === 0 ? null : `${tokens} ${tokens === 1 ? 'token' : 'tokens'}`;
  return [
    moved && `${moved} will be re-snapped to the nearest cell of the new grid.`,
    'Walls, lights, drawings, fog and explored areas stay where they are on the picture.',
  ].filter(Boolean).join(' ');
}
