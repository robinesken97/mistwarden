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
import { attackDamage, attackDice, attackFits, collectModifiers, critExpression, deriveAttacks, manualAttackRow, ridersOf, sheetModifiers, type AttackRider, type AttackTarget, type DamageRollPart, type DerivedAttack, type SweepReach } from '@/utils/rules/effects';
import { rollDiceExpression, type SourcedModifier } from '@/utils/rules/effects/evaluate';
import { spellKey } from '@/utils/rules/effects/srdSpells';
import { damagePurpose } from '@/utils/rollPurposes';
import type { EffectView } from '@/types/effects';
import { spellSymbol, spellSymbolRule, type SpellSymbolSpec } from '@/utils/libraryRowContent';
import type { SpellSummary } from '@/types/spells';

/** An attack as the sheet lists it, stored or worked out: what the print view, the PDF and the roll picker read of both. */
export type AttackRow = Pick<FifthEditionAttack, 'name' | 'attackBonus' | 'damageRoll' | 'damageType' | 'range' | 'properties' | 'notes' | 'additionalDamage'>;

/** The sheet's attacks in the order the Actions list draws them: the stored rows, then the worked-out ones no stored row stands for (deriveAttacks leaves those out). */
export function listedAttacks(data: FifthEditionCharacterData, derived: readonly DerivedAttack[] = []): AttackRow[] {
  return [...(data.attacks ?? []), ...derived];
}

/**
 * An attack's distance and properties as they are said: each distance once and with its unit. A ranged attack carries "range 150/600" among
 * its properties (the rules read it there, attackReach): that pair is its range, so it takes the single number's place.
 */
export function attackFacts(range: number | null | undefined, properties: readonly string[] = []): { label: 'Reach' | 'Range'; distance: string | null; properties: string[] } {
  const reaches = range != null && range <= 10;
  const all = properties.filter(Boolean);
  const pair = reaches ? undefined : all.find((p) => /^range \d+\/\d+$/i.test(p));
  const feet = pair?.slice('range '.length) ?? range;
  return {
    label: reaches ? 'Reach' : 'Range',
    distance: feet == null ? null : `${feet} ft`,
    properties: all.filter((p) => p !== pair).map((p) => p.replace(/^(range|thrown) \(?(?:range )?(\d+\/\d+)\)?$/i, '$1 $2 ft')),
  };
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
 * riders the hit spends (their effects end). `added` are the dice the player put on this roll (Sneak Attack): written like
 * the riders', and doubled like theirs on a critical hit.
 */
export function attackDamageRoll(
  attack: Parameters<typeof attackDamage>[0],
  options: { on?: Readonly<Record<string, boolean>>; critical?: boolean; critDice?: number; label?: string; added?: ReadonlyArray<DamageRollPart & { label: string }> } = {},
): { expression: string; purpose: string; damageParts: DamageRollPart[]; /** Who each part's dice come from, in the parts' order: for display only. */ sources: string[]; spent: AttackRider[] } {
  const rolled = attackDamage(attack, options);
  const added = (options.added ?? []).map((a) => ({ ...a, expression: options.critical ? critExpression(a.expression) : a.expression, type: a.type ?? rolled.parts[0].type }));
  const parts = [...rolled.parts, ...added];
  const expression = [rolled.expression, ...added.map((a) => a.expression)].join('+');
  const { spent } = rolled;
  const types = [...new Set(parts.map((p) => p.type).filter((t): t is NonNullable<typeof t> => !!t))];
  // A bracket in a feature's name ("Sneak Attack (2d6)") would nest in the line's own, and the log would read no types off it.
  const sources = parts.map((p) => p.label.replace(/\s*\([^()]*\)/g, ''));
  const riders = parts.slice(1).map((p, i) => `${sources[i + 1]} +${p.expression}`);
  const critical = options.critical ? (options.label ? 'critical' : 'Critical') : undefined;
  const line = [...types, ...riders, options.label, critical].filter(Boolean).join(', ');
  return { expression, purpose: damagePurpose(attack.name, line || undefined), damageParts: parts.map(({ expression, type }) => ({ expression, type })), sources, spent };
}

/** The dice effects add to an attack's d20, by its reach, and against `target` where one is picked (attackDice). */
export const attackRowDice = (attack: Pick<AttackRow, 'range' | 'properties'>, mods: readonly SourcedModifier[], data: unknown, target?: AttackTarget): Array<{ label: string; dice: string }> =>
  attackDice([`attack.${attackFits(attack, 'ranged') ? 'ranged' : 'melee'}`, 'attack.all'], mods, data, target);

/** The same as they follow the d20: "+1d4" (Bless), "-1d4" (Bane), "" for none. */
export const attackRollDice = (...args: Parameters<typeof attackRowDice>): string => rollDiceExpression(attackRowDice(...args));

/**
 * A spell's symbol by name as the Spells tab draws it (sheet/tab-spells): the sheet's row, with its library spell's school and damage where
 * `linked` (one entry for each row) was read. None for a name that is no row of the sheet and says nothing on its own: the caller keeps its glyph.
 */
export function sheetSpellSymbol(data: FifthEditionCharacterData, name: string, linked?: readonly (SpellSummary | null)[]): SpellSymbolSpec | undefined {
  const rows = data.spellcasting?.spells ?? [];
  const key = spellKey(name);
  const at = rows.findIndex((spell) => spell.name && spellKey(spell.name) === key);
  const row = rows[at];
  const link = linked?.[at];
  if (!row && spellSymbolRule({ name }) === 'school') return undefined;
  return spellSymbol({ ...(row ?? { name }), ...link, school: link?.school ?? row?.school });
}

/** The sheet with a worked-out attack written into its attacks as a manual row. Throws where the list is full. */
export function addManualAttack(sheet: FifthEditionCharacterData, attack: DerivedAttack): FifthEditionCharacterData {
  const attacks = sheet.attacks ?? [];
  if (attacks.length >= SHEET_LIST_MAX) throw new Error(`The attack list holds at most ${SHEET_LIST_MAX} attacks.`);
  return { ...sheet, attacks: [...attacks, manualAttackRow(attack) as FifthEditionAttack] };
}

/** What a sweep does with the action (Whirlwind Attack, Volley): one attack against each creature near, target after target. */
export const sweepParts = (sweep: SweepReach): string[] =>
  ['The whole action', 'One attack each', 'ofSelf' in sweep ? `Within ${sweep.ofSelf} ft of you` : `Within ${sweep.ofPoint} ft of a point`];
