// Added for Mistwarden on 2026-12-15 (equipment slots).
/**
 * Which kind of change one equipment pick was, for the turn's economy
 * (what it costs is the server's and the settings': utils/rules/equipCosts).
 * Pure: two inventories, the sheet before the pick and after it.
 */

import { equipSlotUse, handsFilled, rowWeapon } from '@/utils/rules/fifthEdition';
import { equipCost, type EquipChange, type EquipRules } from '@/utils/rules/equipCosts';

const recOf = (raw: unknown): Record<string, unknown> => (raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {});

/** What a row is, by the slot it takes. Null for a row that takes none (a potion, a rope). */
function kindOf(raw: unknown): EquipChange | null {
  const use = equipSlotUse(raw);
  if (use.body) return 'armor';
  if (use.hands > 0) return rowWeapon(raw) ? 'weapon' : 'shield';
  return recOf(raw).attuned || recOf(raw).equipped ? 'worn' : null;
}

const on = (raw: unknown) => recOf(raw).equipped === true;

/**
 * The change a pick made, or null when it made none. One pick is one change:
 * - what was put on decides it (a weapon, a shield, a worn item or armor), and
 *   whatever the rule took off in the same pick costs nothing extra;
 * - a second one of a held weapon moved into the other hand (two daggers in one
 *   row) is a weapon drawn;
 * - with nothing put on, taking off a shield, a worn item or armor is a change,
 *   emptying a hand of a weapon is not (dropping one is free: the Rules card says so);
 * - the grip of the weapon in hand, the hand it is in, and attuning alone are not, nor is the shield a two-handed grip takes off.
 */
export function equipChangeOf(before: readonly unknown[], after: readonly unknown[]): EquipChange | null {
  const rows = Math.max(before.length, after.length);
  const added: EquipChange[] = [];
  const removed: EquipChange[] = [];
  let regripped = false;
  for (let i = 0; i < rows; i++) {
    const was = on(before[i]);
    const is = on(after[i]);
    if (is && !was) {
      const kind = kindOf(after[i]);
      if (kind) added.push(kind);
    } else if (was && !is) {
      const kind = kindOf(before[i]);
      if (kind) removed.push(kind);
    } else if (is && was && kindOf(after[i]) === 'weapon' && handsFilled(after[i]) === 2 && handsFilled(before[i]) < 2) {
      if (equipSlotUse(after[i]).hands === 1) added.push('weapon');
      else regripped = true;
    }
  }
  return added[0] ?? (regripped ? null : removed.find((kind) => kind !== 'weapon')) ?? null;
}

/** What putting a row on would be, whether it is on or not: by the slot it takes (a row that takes none is worn). */
export function equipKindOf(raw: unknown): EquipChange {
  const use = equipSlotUse(raw);
  if (use.body) return 'armor';
  if (use.hands > 0) return rowWeapon(raw) ? 'weapon' : 'shield';
  return 'worn';
}

const slotWords = (cost: string) => (cost === 'bonus' ? 'a bonus action' : 'an action');

/**
 * The foot of an equipment menu, said in a fight: what a change of this kind costs now, from the campaign's rules and
 * this turn's count of free weapon changes (zero off the creature's own turn: it means nothing there). Undefined where
 * the change costs nothing. `alone` false: the line stands beside others of other kinds, so it names its own.
 */
export function equipFootLine(rules: EquipRules, change: EquipChange, changesSoFar: number, alone = true): string | undefined {
  const { cost } = equipCost(rules, change, changesSoFar);
  if (cost === 'none') return undefined;
  if (change === 'shield') return `In combat, a shield costs ${slotWords(cost)}.`;
  if (change === 'worn') return `In combat, a worn item costs ${slotWords(cost)}.`;
  if (change === 'armor') return `In combat, armor costs ${slotWords(cost)}.`;
  const free = rules.freeWeaponChanges;
  if (cost === 'free') return `In combat, the first ${free === 1 ? 'weapon change' : 'two weapon changes'} each turn ${free === 1 ? 'is' : 'are'} free, then ${slotWords(rules.equipCostWeapon)}.`;
  if (free > 0 && alone) return `This change costs ${slotWords(cost)}.`;
  return free > 0 ? `A weapon change now costs ${slotWords(cost)}.` : `In combat, a weapon change costs ${slotWords(cost)}.`;
}

/** The foot for a menu whose options are of these kinds: one line for each cost that applies, none where all are free of cost. */
export function equipFootOf(rules: EquipRules, changes: readonly EquipChange[], changesSoFar: number): string | undefined {
  const kinds = [...new Set(changes)];
  const lines = kinds.map((kind) => equipFootLine(rules, kind, changesSoFar, kinds.length === 1)).filter((line): line is string => !!line);
  return lines.join(' ') || undefined;
}
