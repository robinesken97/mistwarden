// Added for Mistwarden on 2026-12-25.
/**
 * The totals a 5E sheet stores beside their inputs (saves, skills, passive Perception, initiative, spell save DC and attack),
 * moved by what a change made of those inputs. One rule for the level-up (frontend utils/levelUp.ts) and a Manual or Tome read
 * (itemUse.ts).
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE: backend/src/utils/rules/storedTotals.ts and frontend/src/utils/rules/storedTotals.ts, byte for byte.
 * ---------------------------------------------------------------------------
 */

import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES, FIFTH_EDITION_SKILLS, fifthEditionSpellAttackBonus, fifthEditionSpellSaveDC, sheetAbilityModifier, sheetAsStored, sheetProficiencyBonus } from './fifthEdition';

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : {});
const moved = (row: Rec, by: number): Rec => (typeof row.bonus === 'number' ? { ...row, bonus: row.bonus + by } : row);

/**
 * `after` with its stored totals moved by what changed against `before` in the scores and the proficiency bonus as stored, and
 * by nothing else: a total that holds an extra bonus keeps it, and what an item in use adds goes into none. A stored
 * initiative of 0 without an other bonus was never filled in (initiative.ts) and stays 0.
 */
export function withStoredTotals<T extends object>(before: T, after: T): T {
  const [was, now] = [sheetAsStored(before), sheetAsStored(after)];
  // Each ability once: six saves and eighteen skills ask for them.
  const scores = Object.fromEntries(FIFTH_EDITION_ABILITY_NAMES.map((ability) => [ability, sheetAbilityModifier(now, ability) - sheetAbilityModifier(was, ability)]));
  const byScore = (ability: string): number => scores[ability] ?? 0;
  const byProficiency = sheetProficiencyBonus(now) - sheetProficiencyBonus(was);
  const { savingThrows, skills, passivePerception, initiative, initiativeBonus, spellcasting } = after as Rec;
  const out: Rec = { ...(after as Rec) };
  if (savingThrows) {
    out.savingThrows = Object.fromEntries(Object.entries(rec(savingThrows)).map(([ability, row]) => [ability, moved(rec(row), byScore(ability) + (rec(row).proficient === true ? byProficiency : 0))]));
  }
  if (skills) {
    const rows = { ...rec(skills) };
    for (const { key, ability } of FIFTH_EDITION_SKILLS) {
      if (!rows[key]) continue;
      const row = rec(rows[key]);
      const by = byScore(FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(ability)]) + (row.expertise === true ? 2 : row.proficient === true ? 1 : 0) * byProficiency;
      rows[key] = moved(row, by);
      if (key === 'perception' && typeof passivePerception === 'number') out.passivePerception = passivePerception + by;
    }
    out.skills = rows;
  }
  if (typeof initiative === 'number' && (initiative !== 0 || typeof initiativeBonus === 'number')) out.initiative = initiative + byScore('dexterity');
  if (spellcasting) {
    const { spellSaveDC, spellAttackBonus } = rec(spellcasting);
    out.spellcasting = {
      ...rec(spellcasting),
      ...(typeof spellSaveDC === 'number' && { spellSaveDC: spellSaveDC + fifthEditionSpellSaveDC(now) - fifthEditionSpellSaveDC(was) }),
      ...(typeof spellAttackBonus === 'number' && { spellAttackBonus: spellAttackBonus + fifthEditionSpellAttackBonus(now) - fifthEditionSpellAttackBonus(was) }),
    };
  }
  return out as T;
}
