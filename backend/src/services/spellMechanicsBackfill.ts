// Added for Mistwarden on 2026-12-11.
/**
 * Fills the mechanics columns of spells stored before they existed, from
 * each spell's description (spellMechanics.ts). Only null columns are
 * written, so a value given or filled before is kept and a second run
 * writes nothing. The one exception is spellMechanics.ts
 * missingSpellMechanics's: a damage column that still joins the later
 * damage to the first, exactly as the text was read before
 * delayedDamage existed (Acid Arrow), is read again with it. updatedAt is kept: a sheet compares it with the row it
 * copied, and nothing a sheet copies changed.
 */

import { prisma } from '../config/database';
import { missingSpellMechanics } from './spellMechanics';

export interface SpellMechanicsCounts {
  total: number;
  /** Spells with at least one of damage, saving throw, spell attack, higher-level dice, healing or a hit point pool, after the run. */
  parsed: number;
  unparsed: number;
  /** Spells this run wrote (or would, in a dry run). */
  written: number;
}

/** One spell this run writes (or would): the columns filled, and a damage read again with its value before. */
export interface SpellMechanicsChange {
  id: string;
  name: string;
  source: string;
  patch: Record<string, string | number | boolean>;
  /** Set only where an existing damage is replaced (the old joined reading, see missingSpellMechanics). */
  damageBefore?: string;
}

/** Counts by source tag: "srd", "custom", "custom:<tag>". `onChange` is told of every spell written, or that would be in a dry run. */
export async function backfillSpellMechanics(
  { dryRun = false, onChange }: { dryRun?: boolean; onChange?: (change: SpellMechanicsChange) => void } = {},
): Promise<Record<string, SpellMechanicsCounts>> {
  const rows = await prisma.spellTemplate.findMany({
    select: { id: true, name: true, source: true, updatedAt: true, description: true, castingTime: true, damage: true, saveAbility: true, attackType: true, higherLevel: true, healing: true,
      projectiles: true, projectilesPerSlot: true, delayedDamage: true, missEffect: true, hpPool: true, saveEffect: true, castingTimeKind: true,
      noCastDamage: true, damageAddsUp: true, scaledDamage: true },
    orderBy: [{ source: 'asc' }, { name: 'asc' }],
  });
  const counts: Record<string, SpellMechanicsCounts> = {};
  for (const row of rows) {
    const patch = missingSpellMechanics(row);
    const after = { ...row, ...patch };
    const c = (counts[row.source] ??= { total: 0, parsed: 0, unparsed: 0, written: 0 });
    c.total++;
    if (after.damage ?? after.saveAbility ?? after.attackType ?? after.higherLevel ?? after.healing ?? after.hpPool) c.parsed++;
    else c.unparsed++;
    if (Object.keys(patch).length === 0) continue;
    // Only the row as read: one edited meanwhile is left to the next run, and not counted.
    if (!dryRun && (await prisma.spellTemplate.updateMany({ where: { id: row.id, updatedAt: row.updatedAt }, data: { ...patch, updatedAt: row.updatedAt } })).count === 0) continue;
    c.written++;
    onChange?.({ id: row.id, name: row.name, source: row.source, patch, ...(patch.damage !== undefined && row.damage !== null && { damageBefore: row.damage }) });
  }
  return counts;
}
