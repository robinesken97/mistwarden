// ============================================
// Whether a canvas still holds what was drawn on it.
//
// Safari empties canvases when it runs short of memory and says nothing: it
// has neither isContextLost nor the contextlost and contextrestored events.
// So a canvas whose emptiness would show a player hidden ground carries a mark
// nobody can see in its first pixel, and the mark gone means the rest is too.
// ============================================

/** How long a canvas found to hold is trusted: a look reads a pixel back, which is too slow for every frame. */
export const LOOK_EVERY_MS = 1000;

/** Put the mark on a canvas, over what is drawn there. */
export function markCanvas(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  // One step of 255.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.004)';
  ctx.fillRect(0, 0, 1, 1);
  ctx.restore();
}

/** Whether the mark is still there. Read by way of a canvas of one pixel, so the large one stays with the graphics card. */
export function holdsMark(canvas: HTMLCanvasElement): boolean {
  const probe = document.createElement('canvas');
  probe.width = 1;
  probe.height = 1;
  const read = probe.getContext('2d', { willReadFrequently: true });
  if (!read) return false;
  read.drawImage(canvas, 0, 0, 1, 1, 0, 0, 1, 1);
  return read.getImageData(0, 0, 1, 1).data[3] > 0;
}
