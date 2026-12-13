// Added for Mistwarden on 2026-12-12.
/**
 * The 5E sheet's worked-out attacks (utils/rules/effects/attacks.ts) as the
 * sheet reads them: each equipped weapon's library item through the sheet's
 * links, the proficiency check the Inventory's equip warning uses, and the
 * sheet's own modifiers. Shown live, never stored, until made manual.
 */

import type { FifthEditionAttack, FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import type { ItemSummary } from '@/types/items';
import { SHEET_LIST_MAX } from '@/constants/sheetLimits';
import { equipProficiency } from '@/utils/equipProficiency';
import { readProficiencyGroups } from '@/utils/proficiencies';
import { formatModifier } from '@/utils/rules/fifthEdition';
import { deriveAttacks, manualAttackRow, sheetModifiers, type DerivedAttack } from '@/utils/rules/effects';

/** An attack as the sheet lists it, stored or worked out: what the print view, the PDF and the roll picker read of both. */
export type AttackRow = Pick<FifthEditionAttack, 'name' | 'attackBonus' | 'damageRoll' | 'damageType' | 'range' | 'properties' | 'notes' | 'additionalDamage'>;

/** The sheet's attacks in the order the Actions list draws them: the stored rows, then the worked-out ones no stored row stands for (deriveAttacks leaves those out). */
export function listedAttacks(data: FifthEditionCharacterData, derived: readonly DerivedAttack[] = []): AttackRow[] {
  return [...(data.attacks ?? []), ...derived];
}

/** The worked-out attacks of a sheet, given the library item each inventory row links to (useLinkedItems); without links, the SRD weapon table alone. */
export function sheetDerivedAttacks(data: FifthEditionCharacterData, linked: ReadonlyArray<ItemSummary | null> = []): DerivedAttack[] {
  const groups = readProficiencyGroups(data);
  return deriveAttacks(data, sheetModifiers(data), linked, {
    proficient: (row, index) => equipProficiency(row as unknown as FifthEditionInventoryItem, linked[index], groups)?.proficient ?? null,
  });
}

/** The sheet with a worked-out attack written into its attacks as a manual row. Throws where the list is full. */
export function addManualAttack(sheet: FifthEditionCharacterData, attack: DerivedAttack): FifthEditionCharacterData {
  const attacks = sheet.attacks ?? [];
  if (attacks.length >= SHEET_LIST_MAX) throw new Error(`The attack list holds at most ${SHEET_LIST_MAX} attacks.`);
  return { ...sheet, attacks: [...attacks, manualAttackRow(attack) as FifthEditionAttack] };
}

/** What a worked-out attack's numbers are made of, one line each, for its "Auto" tag. */
export function derivedAttackLines(attack: DerivedAttack): string[] {
  const terms = (list: DerivedAttack['toHit']['terms']) => list.map((t) => `${t.label} ${formatModifier(t.amount)}`).join(' + ');
  const dice = attack.damageRoll.match(/^\d*d\d+/)?.[0];
  const source = attack.dieFrom ?? (attack.source === 'library' ? 'Item Library' : attack.source === 'srd' ? 'SRD weapon table' : attack.derivedFrom.feature ?? 'Feature');
  return [
    `To hit ${formatModifier(attack.attackBonus)} = ${terms(attack.toHit.terms)}`,
    `Damage ${attack.damageRoll} = ${dice ? `${dice} + ` : ''}${terms(attack.damage.terms)}`,
    ...(dice ? [`Dice from ${source}`] : []),
    ...(attack.proficient ? [] : ['Not proficient, so no proficiency bonus']),
    ...attack.toHitDice.map((d) => `${d.label} adds ${d.dice} to the roll, not to this number`),
    ...attack.riders.map((r) => ('expression' in r.damage ? `${r.name} ${r.damage.expression} is not included` : `${r.name} is not included`)),
  ];
}
