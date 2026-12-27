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

/**
 * The mark's alpha of 255. Safari's protection against fingerprinting (private
 * tabs) reads a pixel back up to 3 steps off, and an alpha of 1 as none.
 */
export const MARK_ALPHA = 8;
const MARK = `rgba(0, 0, 0, ${MARK_ALPHA / 255})`;

/** Put the mark on a canvas, over what is drawn there. */
export function markCanvas(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = MARK;
  ctx.fillRect(0, 0, 1, 1);
  ctx.restore();
}

/**
 * One pixel to read the others by: Chromium takes a canvas that is read off the graphics card. This one asks for no
 * willReadFrequently, which in Safari copies the whole large canvas first (5 ms each, 1 without). Kept: a browser short
 * of memory may give no new one.
 */
let probe: HTMLCanvasElement | null = null;

/**
 * Whether the mark is still there. Where not even a mark just put on the one
 * pixel reads back, it is the reading that fails, and the canvas is trusted.
 */
export function holdsMark(canvas: HTMLCanvasElement): boolean {
  if (!probe) {
    probe = document.createElement('canvas');
    probe.width = 1;
    probe.height = 1;
  }
  const ctx = probe.getContext('2d');
  if (!ctx) return false;
  const reads = () => ctx.getImageData(0, 0, 1, 1).data[3] > 0;
  try {
    // A canvas without pixels behind it draws nothing and throws nothing: the last look's pixel must not answer for it.
    ctx.clearRect(0, 0, 1, 1);
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(canvas, 0, 0, 1, 1, 0, 0, 1, 1);
    if (reads()) return true;
    ctx.fillStyle = MARK;
    ctx.fillRect(0, 0, 1, 1);
    return !reads();
  } catch {
    return true;
  }
}
