// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * Buffer pools: a feature whose own `pool` block (rules/fifthEdition.ts
 * FeaturePool) takes damage before temporary hit points and hit points, as
 * Arcane Ward does. The feature marks it with an `absorb` modifier in its
 * `effects`; the pool's maximum, spending and recharge are the pool's, so
 * the sheet already shows and rests it. Damage meets the pools in the order
 * the features are listed. Pure, on both sides.
 */

import { poolRemaining, readFeaturePool, spendFromPool } from '../fifthEdition';
import { absorbIntoBuffer } from '../hitPoints';
import { readEffects } from './model';

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** Whether a listed feature's pool is a buffer: it has one, and an effect that is switched on says `absorb`. */
export const absorbs = (entry: Record<string, unknown>): boolean =>
  entry.pool !== undefined && !!readEffects(entry.effects)?.some((e) => !e.off && e.modifiers.some((m) => m.kind === 'absorb' && m.points === undefined));

/** Whether the sheet has a feature whose pool is a buffer. */
export function hasBuffer(data: unknown): boolean {
  const features = rec(data).featuresAndTraits;
  return Array.isArray(features) && features.some((raw) => absorbs(rec(raw)));
}

/**
 * The sheet after `damage` (1 or more) met its buffer pools, and what is
 * left of it for temporary hit points and hit points. The sheet comes back
 * as it was (the same object) where no pool took anything.
 */
export function damageThroughBuffers<T>(data: T, damage: number): { data: T; damage: number; absorbed: number } {
  const features = rec(data).featuresAndTraits;
  if (!(damage > 0) || !Array.isArray(features)) return { data, damage, absorbed: 0 };
  let left = damage;
  const next = features.map((raw) => {
    const entry = rec(raw);
    const pool = left > 0 && absorbs(entry) ? readFeaturePool(entry.pool) : undefined;
    if (!pool) return raw;
    const { absorbed, through } = absorbIntoBuffer(poolRemaining(pool, data), left);
    if (absorbed === 0) return raw;
    left = through;
    return { ...entry, pool: { ...rec(entry.pool), used: spendFromPool(pool, absorbed, data).pool.used } };
  });
  return left === damage ? { data, damage, absorbed: 0 } : { data: { ...rec(data), featuresAndTraits: next } as T, damage: left, absorbed: damage - left };
}
