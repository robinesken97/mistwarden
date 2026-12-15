// Added for Mistwarden on 2026-12-15 (equipment slots).
/**
 * Which kind of change one equipment pick was, for the turn's economy
 * (what it costs is the server's and the settings': utils/rules/equipCosts).
 * Pure: two inventories, the sheet before the pick and after it.
 */

import { equipSlotUse, handsFilled, rowWeapon } from '@/utils/rules/fifthEdition';
import type { EquipChange } from '@/utils/rules/equipCosts';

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
 * - the grip of the weapon in hand, the hand it is in, and attuning alone are not.
 */
export function equipChangeOf(before: readonly unknown[], after: readonly unknown[]): EquipChange | null {
  const rows = Math.max(before.length, after.length);
  const added: EquipChange[] = [];
  const removed: EquipChange[] = [];
  for (let i = 0; i < rows; i++) {
    const was = on(before[i]);
    const is = on(after[i]);
    if (is && !was) {
      const kind = kindOf(after[i]);
      if (kind) added.push(kind);
    } else if (was && !is) {
      const kind = kindOf(before[i]);
      if (kind) removed.push(kind);
    } else if (is && was && kindOf(after[i]) === 'weapon' && handsFilled(after[i]) === 2 && equipSlotUse(after[i]).hands === 1 && handsFilled(before[i]) < 2) {
      added.push('weapon');
    }
  }
  return added[0] ?? removed.find((kind) => kind !== 'weapon') ?? null;
}
