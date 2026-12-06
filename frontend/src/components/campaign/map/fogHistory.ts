// Added for Mistwarden on 2026-12-06.
// ============================================
// The GM's fog undo and redo, on this page.
//
// A step is the squares one gesture (a box, a brush stroke, a lasso, Reveal
// all or Hide all) actually changed on this screen, and which way. Undo sends
// the opposite for those squares only, redo sends them again: never the
// whole grid, so a change made meanwhile by the tools or another device is
// left as it is. The server takes fog only as reveal or hide of squares, or
// all of them (FogOperationSchema), with no id to tell this page's own
// writes from others', so the diff is read from the fog this page holds.
//
// Pure: no React, no socket.
// ============================================

export interface FogStep {
  /** The squares the gesture changed, as fog cell indices. */
  cells: Uint32Array;
  /** The gesture revealed them (true) or hid them. */
  reveal: boolean;
}

/** The most steps kept. */
export const MAX_FOG_STEPS = 50;
/**
 * The most squares kept over all steps, so a run of whole-map steps on the
 * largest map stays a few megabytes (iPad 6). The latest step is always kept.
 */
export const MAX_FOG_HISTORY_CELLS = 1_000_000;

/** The squares of `cells` that are not yet `reveal`, by the grid this page holds. */
export function fogChanges(revealed: readonly boolean[], cells: Iterable<number>, reveal: boolean): number[] {
  const changed: number[] = [];
  for (const c of cells) {
    if (c >= 0 && c < revealed.length && revealed[c] !== reveal) changed.push(c);
  }
  return changed;
}

export interface FogHistory {
  /** A gesture's changed squares; nothing is recorded for none. Drops what could be redone. */
  record: (cells: readonly number[], reveal: boolean) => void;
  /** The step to take back, which is to be sent the opposite way; null with none. */
  undo: () => FogStep | null;
  /** The step to send again as it was; null with none. */
  redo: () => FogStep | null;
  /** Forget every step (a map switch, a grid resize). */
  clear: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
}

export function createFogHistory(maxSteps = MAX_FOG_STEPS, maxCells = MAX_FOG_HISTORY_CELLS): FogHistory {
  let steps: FogStep[] = [];
  // steps[0..done) are applied; the rest can be redone.
  let done = 0;
  return {
    record(cells, reveal) {
      if (cells.length === 0) return;
      steps = steps.slice(0, done);
      steps.push({ cells: Uint32Array.from(cells), reveal });
      let total = steps.reduce((sum, s) => sum + s.cells.length, 0);
      while (steps.length > 1 && (steps.length > maxSteps || total > maxCells)) {
        total -= steps.shift()!.cells.length;
      }
      done = steps.length;
    },
    undo() {
      if (done === 0) return null;
      done -= 1;
      return steps[done];
    },
    redo() {
      if (done >= steps.length) return null;
      done += 1;
      return steps[done - 1];
    },
    clear() {
      steps = [];
      done = 0;
    },
    canUndo: () => done > 0,
    canRedo: () => done < steps.length,
  };
}
