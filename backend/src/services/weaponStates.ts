// Added for Mistwarden on 2026-12-25.
/**
 * The paladin's Sacred Weapon ends as its weapon is let go (SRD 5.1: "If you are no longer holding or carrying this weapon ...
 * this effect ends"). The weapon is the inventory row marked `sacredWeapon` (rules/effects/attacks.ts markedWeapons); a sheet
 * without a mark is as it was, its owner ends the state by hand. Asked by a sheet's save (routes/characters.ts), which alone
 * takes a row off, out of the hands, or the mark off it.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { markedWeapons } from '../utils/rules/effects/attacks';
import { switchableStates } from '../utils/rules/effects/evaluate';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { endRows, inForce, sendEffectsState } from './effects';

const STATE = 'sacred-weapon';
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const key = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase() : '');
const markedRow = (sheet: unknown): Record<string, unknown> | null => {
  const at = markedWeapons(sheet).sacredWeapon;
  return at === undefined ? null : rec((rec(sheet).inventory as unknown[])[at]);
};

/** Whether the weapon marked before is let go in `after`: gone, no longer in use, or its mark on another. */
export function sacredWeaponLetGo(before: unknown, after: unknown): boolean {
  const had = markedRow(before);
  if (!had) return false;
  const now = markedRow(after);
  return !now || now.equipped !== true || key(now.name) !== key(had.name);
}

/** The sheet without the entry of its active effects that switches the state on; the same sheet where it has none. */
export function withoutSacredWeapon<T>(sheet: T): T {
  const { activeEffects } = rec(sheet);
  if (!Array.isArray(activeEffects)) return sheet;
  const names = new Set(switchableStates(sheet).filter((s) => s.key === STATE).map((s) => key(s.name)));
  const kept = activeEffects.filter((e) => !names.has(key(rec(e).name)));
  return kept.length === activeEffects.length ? sheet : { ...sheet, activeEffects: kept };
}

/** The table's effect that switches it on, ended. */
export async function endSacredWeapon(io: Server, campaignId: string, characterId: string): Promise<void> {
  const ended: EndedRow[] = [];
  const over = await endRows(prisma, { ...inForce(campaignId), targetCharacterId: characterId, effect: { path: ['inState', 'key'], equals: STATE } }, ended);
  if (over === 0) return;
  await sendEffectsState(io, campaignId);
  await clearEffectConditions(ended);
}
