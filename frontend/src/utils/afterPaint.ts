// Added for Mistwarden on 2027-01-01.
/**
 * Runs something right after the next frame is on the screen; what it returns takes it back. All that waits runs together,
 * so React draws it once. A page that is not shown has no frames: there a timer stands in for them.
 * Tests run it at once (test/setup.ts turns `paint.waits` off).
 */

export const paint = { waits: true };

const waiting = new Set<() => void>();
let asked = false;

function flush() {
  if (!asked) return;
  asked = false;
  const due = [...waiting];
  waiting.clear();
  for (const run of due) run();
}

export function afterPaint(run: () => void): () => void {
  if (!paint.waits) { run(); return () => undefined; }
  waiting.add(run);
  if (!asked) {
    asked = true;
    // A message sent from a frame is read once that frame is drawn.
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { channel.port1.close(); flush(); };
    requestAnimationFrame(() => channel.port2.postMessage(null));
    setTimeout(flush, 200);
  }
  return () => { waiting.delete(run); };
}
