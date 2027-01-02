// Added for Mistwarden on 2027-01-02.
import type { ChaseDistance } from '@/types/chase';

/**
 * Where everyone stands on one line, in feet, the rearmost at 0. The server keeps a distance for each pair; the first hunter's
 * distances place the runners, and each other hunter stands where its own distances put it on average (the DM may have set one by hand).
 */
export function linePlaces(distances: readonly ChaseDistance[]): Map<string, number> {
  const places = new Map<string, number>();
  const first = distances[0]?.follows;
  if (!first) return places;
  places.set(first, 0);
  for (const d of distances) if (d.follows === first) places.set(d.flees, d.feet);
  for (const id of new Set(distances.map((d) => d.follows))) {
    const own = distances.filter((d) => d.follows === id && places.has(d.flees));
    if (id !== first && own.length) places.set(id, own.reduce((sum, d) => sum + places.get(d.flees)! - d.feet, 0) / own.length);
  }
  const rear = Math.min(...places.values());
  for (const [id, feet] of places) places.set(id, feet - rear);
  return places;
}

/** Shares of a lane (0 to 1) moved apart to at least `gap`, in their order; a lane too full shares its width out. */
export function spread(shares: readonly number[], gap: number): number[] {
  const step = Math.min(gap, 1 / Math.max(1, shares.length - 1));
  const order = shares.map((_, i) => i).sort((a, b) => shares[a]! - shares[b]! || a - b);
  const out = [...shares];
  order.forEach((i, n) => { if (n) out[i] = Math.max(out[i]!, out[order[n - 1]!]! + step); });
  for (let n = order.length - 1, limit = 1; n >= 0; n--) { const i = order[n]!; out[i] = Math.min(out[i]!, limit); limit = out[i]! - step; }
  return out;
}

/** The nearest of the other side: the quarry of a hunter, the hunter at a runner's heels. */
export const nearest = (distances: readonly ChaseDistance[], id: string): ChaseDistance | undefined =>
  distances.filter((d) => d.flees === id || d.follows === id).sort((a, b) => a.feet - b.feet)[0];
