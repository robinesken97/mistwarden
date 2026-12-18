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

/** Counts by source tag: "srd", "custom", "custom:<tag>". */
export async function backfillSpellMechanics({ dryRun = false } = {}): Promise<Record<string, SpellMechanicsCounts>> {
  const rows = await prisma.spellTemplate.findMany({
    select: { id: true, source: true, updatedAt: true, description: true, castingTime: true, damage: true, saveAbility: true, attackType: true, higherLevel: true, healing: true,
      projectiles: true, projectilesPerSlot: true, delayedDamage: true, missEffect: true, hpPool: true, saveEffect: true, castingTimeKind: true },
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
    c.written++;
    if (!dryRun) await prisma.spellTemplate.update({ where: { id: row.id }, data: { ...patch, updatedAt: row.updatedAt } });
  }
  return counts;
}
