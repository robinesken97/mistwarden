// Added for Mistwarden on 2027-01-02.
/**
 * The box of what an svg draws, in its own units, whatever size it is shown at. To read it the browser lays out the page,
 * and a list that cuts each symbol to its ink changes the page between two readings: the same drawing is read once.
 * Null while the svg has no box (not shown yet), or where the browser cannot tell (jsdom).
 */
const known = new Map<string, { x: number; y: number; width: number; height: number }>();

export function inkBox(svg: SVGSVGElement): { x: number; y: number; width: number; height: number } | null {
  if (typeof svg.getBBox !== 'function') return null;
  const drawing = svg.innerHTML;
  const had = known.get(drawing);
  if (had) return had;
  const { x, y, width, height } = svg.getBBox();
  if (!width) return null;
  const box = { x, y, width, height };
  // A letter is as wide as its font, which may still be loading.
  if (!drawing.includes('<text')) known.set(drawing, box);
  return box;
}
