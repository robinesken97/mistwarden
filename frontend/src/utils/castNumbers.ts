// Added for Mistwarden on 2027-01-01.
/**
 * A sheet's spell attack and save DC, worked out once for each sheet: the Spells tab asks for them in every row, and each
 * answer goes through all the sheet's modifiers (a level 10 wizard's book of 130 spells: over a second on a tablet).
 * A sheet in the page's state is never changed in place, only replaced, so its numbers hold as long as it does.
 */

import { fifthEditionSpellAttackBreakdown, fifthEditionSpellSaveDC } from '@/utils/rules/fifthEdition';

type Attack = ReturnType<typeof fifthEditionSpellAttackBreakdown>;
const attacks = new WeakMap<object, Attack>();
const saves = new WeakMap<object, number>();

/** No sheet (a spell read on its own) has no numbers to keep. */
export function castAttack(sheet: object | null | undefined): Attack {
  if (!sheet) return fifthEditionSpellAttackBreakdown(sheet);
  let attack = attacks.get(sheet);
  if (!attack) attacks.set(sheet, (attack = fifthEditionSpellAttackBreakdown(sheet)));
  return attack;
}

export function castSaveDC(sheet: object | null | undefined): number {
  if (!sheet) return fifthEditionSpellSaveDC(sheet);
  let dc = saves.get(sheet);
  if (dc === undefined) saves.set(sheet, (dc = fifthEditionSpellSaveDC(sheet)));
  return dc;
}
