/** Reports and answers of explored memory, named by the numbers of the raster's parts. */
import { addRuns, emptyParts, hasPart, memoryFrame, partRaster, runsOf } from '../../utils/exploredParts';
import type { SentMemory } from '../../utils/exploredMemory';

export type SeenState = SentMemory & { mapId: string; userId: string | null };

const listed = (parts: Uint8Array) => Array.from({ length: parts.length * 8 }, (_, i) => i).filter((i) => hasPart(parts, i));

/** What a page reports of `parts` on a map of this size, its squares 50 px. */
export function sees(map: Partial<Parameters<typeof memoryFrame>[0]> & { width: number; height: number }, parts: readonly number[]) {
  const raster = partRaster(map);
  const seen = emptyParts(raster);
  for (const i of parts) seen[i >> 3] |= 1 << (i & 7);
  return { ...raster, frame: memoryFrame({ gridSize: 50, ...map }), runs: runsOf(seen) };
}

/** The parts an `exploration:state` names, in order. */
export function partsIn(state: SentMemory): number[] {
  if ('bits' in state) return listed(Buffer.from(state.bits, 'base64'));
  const parts = emptyParts(state);
  addRuns(parts, state.runs, state.cols * state.rows);
  return listed(parts);
}

/** The parts of memory read from its row (readMemory). */
export const partsHeld = listed;
