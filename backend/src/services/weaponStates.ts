// Added for Mistwarden on 2026-12-25.
/**
 * The paladin's Sacred Weapon ends as its weapon is let go (SRD 5.1: "If you are no longer holding or carrying this weapon ...
 * this effect ends"). A weapon only taken out of the hand is still carried, so it goes on. The weapon is the inventory row
 * marked `sacredWeapon` (rules/effects/attacks.ts markedWeapons); a sheet without a mark is as it was, its owner ends the
 * state by hand. Asked by a sheet's save (routes/characters.ts), which alone takes a row off, or the mark off it.
 *
 * And the coat of poison on a weapon or on ammunition (services/itemUse.ts coatWeapon), whose hits are counted: SRD 5.1, an injury
 * poison is gone once it is "delivered through a wound", and a coated piece of ammunition once it is shot.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { withWeapon } from '../utils/hitFollowUps';
import { ammoKindOf, coatName } from '../utils/rules/itemUse';
import { toJson } from '../utils/prisma-json';
import { readEffects } from '../utils/rules/effects/model';
import { markedWeapons } from '../utils/rules/effects/attacks';
import { switchableStates } from '../utils/rules/effects/evaluate';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { endRows, inForce, resendEffects, sendEffectsState } from './effects';

const STATE = 'sacred-weapon';
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const key = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase() : '');
const namesOf = (sheet: unknown): string[] => (rec(sheet).inventory as unknown[]).map((row) => key(rec(row).name));

/**
 * Whether the weapon marked before is let go in `after`: gone, or its mark on another or on none. One only renamed is the same:
 * the mark on the row it was, in a list as long, with one row fewer of the old name.
 */
export function sacredWeaponLetGo(before: unknown, after: unknown): boolean {
  const had = markedWeapons(before).sacredWeapon;
  if (had === undefined) return false;
  const now = markedWeapons(after).sacredWeapon;
  if (now === undefined) return true;
  const [was, is] = [namesOf(before), namesOf(after)];
  if (is[now] === was[had]) return false;
  const count = (names: string[]) => names.filter((n) => n === was[had]).length;
  return !(now === had && is.length === was.length && count(is) === count(was) - 1);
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

/**
 * Takes one use of each coat on the weapon an attack was made with, and ends those with none left: on a hit all of them, on a miss
 * only what was on the ammunition. The coats that had one to take; of two attacks at once each use is taken by one of them.
 * shortcut: coated pieces are shot before the others, and a miss made a hit afterwards has no poison left: the DM adds it by hand.
 */
export async function takeCoats(io: Server, campaignId: string, actor: { id: string; characterId?: string | null }, attack: string | undefined, hit: boolean): Promise<number> {
  const rows = await prisma.activeEffect.findMany({
    where: { ...inForce(campaignId), ...(actor.characterId ? { targetCharacterId: actor.characterId } : { targetTokenId: actor.id }) }, select: { id: true, effect: true },
  });
  const ended: EndedRow[] = [];
  let taken = 0;
  for (const row of rows) {
    const effect = readEffects([row.effect])?.[0];
    const { weapon, uses } = effect?.trigger ?? {};
    if (!effect || !weapon || !uses || !withWeapon(attack, weapon)) continue;
    const ammo = ammoKindOf({ name: weapon }) !== null;
    if (!hit && !ammo) continue;
    const where = { id: row.id, effect: { path: ['trigger', 'uses'], equals: uses } };
    if (uses <= 1) taken += await endRows(prisma, where, ended);
    else {
      const left = { ...effect, name: coatName(effect.source.name, weapon, ammo ? uses - 1 : undefined), trigger: { ...effect.trigger, uses: uses - 1 } };
      taken += (await prisma.activeEffect.updateMany({ where, data: { effect: toJson(left) } })).count;
    }
  }
  if (taken > 0) await resendEffects(campaignId, io);
  if (ended.length > 0) await clearEffectConditions(ended);
  return taken;
}
