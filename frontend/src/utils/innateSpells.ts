// Added for Mistwarden on 2026-12-13.
/**
 * Moves on the spells a feature gives without a slot (rules/effects/innate.ts):
 * casting one spends its own use, a rest brings the uses back, and a spell
 * picked for a feature (Signature Spell) is written down. Pure functions over
 * the sheet, as sheetMechanics.ts's are; a move the sheet cannot make throws,
 * with a message the player can be shown.
 */

import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { innateSpells, type InnateSpell } from '@/utils/rules/effects';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES, fifthEditionSpellAttackBonus, fifthEditionSpellSaveDC } from '@/utils/rules/fifthEdition';

type Sheet = FifthEditionCharacterData;

const innateAt = (sheet: Sheet, key: string): InnateSpell => {
  const found = innateSpells(sheet).find((s) => s.key === key);
  if (!found) throw new Error('This spell is no longer given by a feature. Open the sheet again.');
  return found;
};

function withInnate(sheet: Sheet, key: string, change: { used?: number; spell?: string | null }): Sheet {
  const rows = sheet.spellcasting?.innate ?? [];
  const row = { ...rows.find((r) => r.key === key), key };
  if ('used' in change) { if (change.used) row.used = change.used; else delete row.used; }
  if ('spell' in change) { if (change.spell) row.spell = change.spell; else delete row.spell; }
  const others = rows.filter((r) => r.key !== key);
  const innate = row.used || row.spell ? [...others, row] : others;
  const spellcasting: NonNullable<Sheet['spellcasting']> = { ...sheet.spellcasting, innate };
  if (innate.length === 0) delete spellcasting.innate;
  return { ...sheet, spellcasting };
}

/** Uses of an innate spell set to `used` spent, within its count. Throws for a spell that has no count. */
export function setInnateUsed(sheet: Sheet, key: string, used: number): Sheet {
  const spell = innateAt(sheet, key);
  if (!spell.uses) throw new Error(`${spell.spell ?? spell.source} has no uses to count.`);
  return withInnate(sheet, key, { used: Math.min(spell.uses.max, Math.max(0, Math.floor(used))) });
}

/** One use of an innate spell spent (a cast). Throws when it has none left; a spell cast at will spends nothing. */
export function spendInnate(sheet: Sheet, key: string): Sheet {
  const spell = innateAt(sheet, key);
  if (!spell.uses) return sheet;
  if (spell.uses.used >= spell.uses.max) throw new Error(`${spell.spell ?? spell.source} has no use left until ${spell.uses.recharge === 'short' ? 'a short rest' : 'a long rest'}.`);
  return setInnateUsed(sheet, key, spell.uses.used + 1);
}

/** The spell a pick holds, set by name (null clears it). Throws for a key that is no pick. */
export function setInnatePick(sheet: Sheet, key: string, spell: string | null): Sheet {
  if (!innateAt(sheet, key).pick) throw new Error('This spell is not one the player picks.');
  return withInnate(sheet, key, { spell: spell?.trim() || null });
}

/** The sheet after a rest with the uses that recharge on it back, and the spells they were spent on ("Hellish Rebuke (1)"). */
export function restInnate(sheet: Sheet, kind: 'short' | 'long'): { sheet: Sheet; restored: string[] } {
  const back: readonly string[] = kind === 'short' ? ['short'] : ['short', 'long', 'dawn'];
  let out = sheet;
  const restored: string[] = [];
  for (const spell of innateSpells(sheet)) {
    if (!spell.uses || spell.uses.used === 0 || !back.includes(spell.uses.recharge)) continue;
    out = withInnate(out, spell.key, { used: 0 });
    restored.push(`${spell.spell ?? spell.source} (${spell.uses.used})`);
  }
  return { sheet: out, restored };
}

/** The sheet's numbers read with the spell's own casting ability in place of the sheet's, where it names one. */
const withAbility = (sheet: Sheet, spell: InnateSpell): Sheet =>
  (spell.ability ? { ...sheet, spellcasting: { ...sheet.spellcasting, ability: FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(spell.ability)] } } : sheet);

/** The save DC and attack bonus of an innate spell: the sheet's, with the spell's own casting ability. */
export const innateDC = (sheet: Sheet, spell: InnateSpell): number => fifthEditionSpellSaveDC(withAbility(sheet, spell));
export const innateAttack = (sheet: Sheet, spell: InnateSpell): number => fifthEditionSpellAttackBonus(withAbility(sheet, spell));
