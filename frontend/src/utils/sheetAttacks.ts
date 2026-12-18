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
import { attackDamage, collectModifiers, deriveAttacks, manualAttackRow, ridersOf, sheetModifiers, type AttackRider, type AttackTarget, type DamageRollPart, type DerivedAttack } from '@/utils/rules/effects';
import { damagePurpose } from '@/utils/rollPurposes';
import type { EffectView } from '@/types/effects';

/** An attack as the sheet lists it, stored or worked out: what the print view, the PDF and the roll picker read of both. */
export type AttackRow = Pick<FifthEditionAttack, 'name' | 'attackBonus' | 'damageRoll' | 'damageType' | 'range' | 'properties' | 'notes' | 'additionalDamage'>;

/** The sheet's attacks in the order the Actions list draws them: the stored rows, then the worked-out ones no stored row stands for (deriveAttacks leaves those out). */
export function listedAttacks(data: FifthEditionCharacterData, derived: readonly DerivedAttack[] = []): AttackRow[] {
  return [...(data.attacks ?? []), ...derived];
}

/**
 * The worked-out attacks of a sheet, given the library item each inventory row links to (useLinkedItems); without links, the SRD weapon table alone.
 * `applied` are the table's effects on the character (useEffectsOfCharacter): their riders (Hunter's Mark, Divine Favor) join each row,
 * on or off against `target`, each with its effect row's id (`effectId`), to move its mark (effect.mark) or end it once spent (attackDamage `spent`).
 */
export function sheetDerivedAttacks(data: FifthEditionCharacterData, linked: ReadonlyArray<ItemSummary | null> = [], options: { applied?: readonly EffectView[]; target?: AttackTarget } = {}): DerivedAttack[] {
  const groups = readProficiencyGroups(data);
  const { mods, rowsOf } = sheetEffects(data, options.applied);
  const attacks = deriveAttacks(data, mods, linked, {
    proficient: (row, index) => equipProficiency(row as unknown as FifthEditionInventoryItem, linked[index], groups)?.proficient ?? null,
    target: options.target,
  });
  return rowsOf ? attacks.map((a) => ({ ...a, riders: rowsOf(a.riders) })) : attacks;
}

/**
 * The riders on every weapon attack of the sheet, worked out on their own (the same as each worked-out row carries),
 * so a sheet whose attacks are all stored rows lists them too: on or off against `target`, each with its effect row's id.
 */
export function sheetRiders(data: FifthEditionCharacterData, options: { applied?: readonly EffectView[]; target?: AttackTarget } = {}): AttackRider[] {
  const { mods, rowsOf } = sheetEffects(data, options.applied);
  const riders = ridersOf(mods, data, options.target);
  return rowsOf ? rowsOf(riders) : riders;
}

/** The sheet's modifiers with the table's effects in force: what the options offered on an attack and the lines said with it read (attacks.ts attackOptions, attackNotes). */
export const sheetAttackModifiers = (data: FifthEditionCharacterData, applied?: readonly EffectView[]) => sheetEffects(data, applied).mods;

/** The sheet's modifiers with the table's effects in force, and where there are some, a mapping that gives each rider its effect row's id. */
function sheetEffects(data: FifthEditionCharacterData, applied: readonly EffectView[] = []) {
  const inForce = applied.filter((e) => !e.pending && !e.effect.off);
  if (!inForce.length) return { mods: sheetModifiers(data), rowsOf: null };
  const rowOf = (name: string) => inForce.find((e) => e.effect.name === name)?.id;
  return {
    mods: collectModifiers({ sheet: data, applied: inForce.map((e) => e.effect) }),
    rowsOf: (riders: AttackRider[]) => riders.map((r) => {
      const effectId = rowOf(r.effectName);
      return effectId ? { ...r, effectId } : r;
    }),
  };
}

/**
 * An attack's damage roll with the riders that are on (attackDamage; `on` is the player's switches by rider name): the
 * expression, the purpose with its damage types and rider dice in the bracketed line for the log's header and chips
 * (rollKinds.ts rollParts: "Longbow Damage (piercing, radiant, Hunter's Mark +1d6, Divine Favor +1d4)"), then `label`
 * (a further damage line's, "Two-handed") and Critical, the typed parts the roll carries (`damageParts`), and the one-hit
 * riders the hit spends (their effects end).
 */
export function attackDamageRoll(
  attack: Pick<DerivedAttack, 'name' | 'damageRoll' | 'damageType' | 'riders'>,
  options: { on?: Readonly<Record<string, boolean>>; critical?: boolean; critDice?: number; label?: string } = {},
): { expression: string; purpose: string; damageParts: DamageRollPart[]; spent: AttackRider[] } {
  const { expression, parts, spent } = attackDamage(attack, options);
  const types = [...new Set(parts.map((p) => p.type).filter((t): t is NonNullable<typeof t> => !!t))];
  const riders = parts.slice(1).map((p) => `${p.label} +${p.expression}`);
  const critical = options.critical ? (options.label ? 'critical' : 'Critical') : undefined;
  const line = [...types, ...riders, options.label, critical].filter(Boolean).join(', ');
  return { expression, purpose: damagePurpose(attack.name, line || undefined), damageParts: parts.map(({ expression, type }) => ({ expression, type })), spent };
}

/** A spell's school as the sheet's spell list names it (a spell of the player's own; a library spell's is read from the library), by name. */
export function sheetSpellSchool(data: FifthEditionCharacterData, name: string): string | undefined {
  const key = name.trim().toLowerCase();
  return data.spellcasting?.spells?.find((spell) => spell.name?.trim().toLowerCase() === key)?.school || undefined;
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
    ...(attack.proficient ? [] : ['Not proficient, so no proficiency bonus.']),
    ...attack.toHitDice.map((d) => (d.dice.startsWith('-') ? `${d.label} takes ${d.dice.slice(1)} off the roll, not off this number` : `${d.label} adds ${d.dice} to the roll, not to this number`)),
    ...attack.riders.map((r) => ('expression' in r.damage ? `${r.name} ${r.damage.expression} ${r.on ? 'is added on a hit' : 'is not included'}` : `${r.name} is not included`)),
  ];
}
