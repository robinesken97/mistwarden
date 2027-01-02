/**
 * Radial gradients, each made once for a canvas while it is asked for with the same numbers. At a token's step the lighting is
 * drawn anew with every light of the map in it, four gradients each, and Safari keeps what is thrown away for a while: some
 * 470 of them at each step.
 *
 * They hang on the context, and go with the map's canvases. No more than MOST for each: a light that is dragged asks for
 * new ones at every frame.
 */

const MOST = 600;
type Stops = ReadonlyArray<readonly [at: number, color: string]>;
const kept = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasGradient>>();

/** The gradient round (x, y) from the radius `inner` to `outer`. */
export function keptRadialGradient(ctx: CanvasRenderingContext2D, x: number, y: number, inner: number, outer: number, stops: Stops): CanvasGradient {
  let own = kept.get(ctx);
  if (!own) kept.set(ctx, own = new Map());
  let key = `${x} ${y} ${inner} ${outer}`;
  for (const [at, color] of stops) key += `|${at} ${color}`;
  let gradient = own.get(key);
  if (!gradient) {
    if (own.size >= MOST) own.clear();
    gradient = ctx.createRadialGradient(x, y, inner, x, y, outer);
    for (const [at, color] of stops) gradient.addColorStop(at, color);
    own.set(key, gradient);
  }
  return gradient;
}
