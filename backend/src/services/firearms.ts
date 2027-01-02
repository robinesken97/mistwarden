// Added for Mistwarden on 2027-01-01.
/**
 * `item.use` with `fire`, under the campaign's `firearms` rule (utils/firearms.ts):
 *
 * - `reload`: the weapon's count of shots starts over. In a fight it takes the bonus action, or the action once that is
 *   used, by `automation.standardActions` as any use does.
 * - `spray`: ten pieces of ammunition sprayed into a 10-foot cube around a creature the asker is sent, within the weapon's
 *   normal range. Every creature in it makes the DC 15 Dexterity save or takes the weapon's damage, resolved as any area
 *   save of the asker's (services/combatEvents.ts requestRuleSave). It takes the action; the action, the ammunition and
 *   the shots are taken first and given back if the save is refused.
 */

import type { Server } from 'socket.io';
import type { Character } from '@prisma/client';
import { randomUUID } from 'crypto';
import { prisma } from '../config/database';
import { bestEffort } from '../websocket/utils';
import { getState } from '../websocket/initiativeState';
import type { ItemUse } from '../validators/itemUse';
import { SPRAY_DC, SPRAY_FEET, SPRAY_SHOTS, spraysFire, countShots, reloadSize, shotsFired } from '../utils/firearms';
import { deriveAttacks } from '../utils/rules/effects/attacks';
import { collectModifiers } from '../utils/rules/effects/evaluate';
import { readDamageType } from '../utils/rules/effects/res';
import { quantityOf, spendAmmunition, type UseRow } from '../utils/rules/itemUse';
import { tableRulesOf } from '../utils/rules/tableRules';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { tokenCentre, type GridType } from '../utils/tokenCentre';
import { frameOf } from './areaZones';
import { requestRuleSave, tableMap } from './combatEvents';
import { slotClaim, takeClaim } from './combatCosts';
import { rolledToken } from './dice';
import { resendInitiativeState } from './initiative';
import { actingToken, changeInventory, type GearAnswer, type ItemActor, type Outcome } from './itemUse';
import { canControlToken } from './permissions';
import { campaignSettings, incapacitatedRefusal, surpriseRefusal } from './turnEconomy';

const refuse = (error: string) => ({ ok: false as const, error });

export async function useFirearm(io: Server, actor: ItemActor, character: Character, data: ItemUse): Promise<Outcome<GearAnswer>> {
  const settings = await campaignSettings(actor.campaignId);
  if (!tableRulesOf(settings.rules).firearms) return refuse('This campaign does not reload weapons');
  const sheet = (character.data ?? {}) as Record<string, unknown>;
  const row = (Array.isArray(sheet.inventory) ? (sheet.inventory as UseRow[]) : [])[data.itemIndex]!;
  return data.fire === 'reload' ? reload(io, actor, character, data, row) : spray(io, actor, character, data, row);
}

/** The character's place in a fight, and why they may not act, by the token they act with as any gear does (itemUse.ts useGearNow). */
async function mayAct(actor: ItemActor, character: Character) {
  const state = getState(actor.campaignId);
  const entry = state.active ? state.combatants.find((c) => c.characterId === character.id) : undefined;
  const surprised = entry?.surprised ? surpriseRefusal(entry, (await campaignSettings(actor.campaignId)).rules, 'act') : null;
  if (surprised && actor.role !== 'GM') return { entry, refusal: surprised, warnings: [] };
  const { refusal, warning } = await incapacitatedRefusal(actor.campaignId, actor.role, await actingToken(actor.campaignId, character.id, entry?.tokenId));
  return { entry, refusal, warnings: [surprised, warning].filter((w): w is string => !!w) };
}

/** What the turn gives for a use, claimed as the campaign's `standardActions` says; nothing outside a fight. */
async function claimSlot(actor: ItemActor, character: Character, tokenId: string | undefined, slot: 'action' | 'bonus', spend: boolean | undefined) {
  const claim = tokenId ? slotClaim(actor.role, character.gameSystem, await campaignSettings(actor.campaignId), slot, spend) : null;
  return claim ? takeClaim(actor.campaignId, tokenId!, randomUUID(), claim) : { ok: true as const, warnings: [] as string[], undo: null };
}

async function reload(io: Server, actor: ItemActor, character: Character, data: ItemUse, row: UseRow): Promise<Outcome<GearAnswer>> {
  const size = reloadSize(row);
  if (size === null) return refuse(`${row.name} is not reloaded`);
  if (shotsFired(row) === 0) return { ok: true, item: 'firearm', done: false, spent: false, left: size, warning: `${row.name} is loaded already` };
  const able = await mayAct(actor, character);
  if (able.refusal) return refuse(able.refusal);
  const taken = await claimSlot(actor, character, able.entry?.tokenId, able.entry?.economy?.bonus ? 'action' : 'bonus', data.spend);
  if (!taken.ok) return refuse(taken.error);
  const done = await changeInventory<GearAnswer>(actor, character, (sheet) => {
    const inventory = sheet.inventory as UseRow[];
    if (inventory[data.itemIndex]?.name !== row.name) return refuse('The inventory changed: open the sheet again');
    const loaded = countShots(inventory, data.itemIndex, -shotsFired(inventory[data.itemIndex]));
    return { ok: true, inventory: loaded, item: 'firearm', done: true, spent: false, left: size };
  });
  if (!done.ok) taken.undo?.();
  if (taken.undo) await bestEffort('firearm.initiative', () => resendInitiativeState(io, actor.campaignId));
  const said = [...able.warnings, ...taken.warnings];
  return done.ok && said.length > 0 ? { ...done, warning: said.join('. ') } : done;
}

/** The first `count` pieces spent, one at a time, as single shots pick them; null where there are not so many. */
function spendRounds(inventory: readonly UseRow[], weapon: UseRow, count: number): UseRow[] | null {
  let left: UseRow[] = [...inventory];
  for (let n = 0; n < count; n++) {
    const shot = spendAmmunition(left, weapon);
    if (!shot.ok || shot.index === null) return null;
    left = shot.inventory;
  }
  return left;
}

/** The pieces `after` is short of `before` put back on their rows, and `shots` off the weapon's count. */
function giveRounds(inventory: readonly UseRow[], before: readonly UseRow[], after: readonly UseRow[]): UseRow[] {
  const back = [...inventory];
  after.forEach((row, i) => {
    const taken = quantityOf(before[i]!) - quantityOf(row);
    const at = taken > 0 ? back.findIndex((r) => r.name === row.name) : -1;
    if (at < 0) return;
    const { ammoSpent, ...rest } = back[at]!;
    const fired = (ammoSpent ?? 0) - taken;
    back[at] = { ...rest, quantity: quantityOf(back[at]!) + taken, ...(fired > 0 && { ammoSpent: fired }) };
  });
  return back;
}

async function spray(io: Server, actor: ItemActor, character: Character, data: ItemUse, row: UseRow): Promise<Outcome<GearAnswer>> {
  if (!spraysFire(row)) return refuse(`${row.name} has no spray fire`);
  const size = reloadSize(row);
  const sheet = (character.data ?? {}) as Record<string, unknown>;
  const weapon = deriveAttacks(sheet, collectModifiers({ sheet })).find((a) => (a.derivedFrom as { inventoryIndex?: number }).inventoryIndex === data.itemIndex);
  const type = weapon && readDamageType(weapon.damageType);
  if (!weapon || !type) return refuse(`Equip ${row.name} to fire it`);

  const mapId = (await prisma.campaign.findUnique({ where: { id: actor.campaignId }, select: { currentMapId: true } }))?.currentMapId;
  const table = mapId ? await tableMap(actor.campaignId, mapId) : null;
  const own = table?.tokens.find((t) => t.characterId === character.id && canControlToken(actor.role, t, actor.userId));
  if (!table || !own) return refuse('The character has no token on the map');
  const able = await mayAct(actor, character);
  if (able.refusal) return refuse(able.refusal);
  // A creature the asker is not sent is one that is not there.
  const target = data.targetTokenId ? (await rolledToken(actor, data.targetTokenId, table.map.id))?.token : undefined;
  if (!target) return refuse('Select the creature to spray on the map');
  const frame = frameOf(table.map);
  const range = weapon.range;
  if (actor.role !== 'GM' && typeof range === 'number' && tokenDistanceFt(own, target, { ...frame, gridType: table.map.gridType as GridType, tokens: [] }) > range) {
    return refuse(`That is beyond the ${range} ft of a spray`);
  }

  const automation = (await prisma.campaign.findUnique({ where: { id: actor.campaignId }, select: { automation: true } }))?.automation;
  const counted = (automation as { ammoCharges?: unknown } | null)?.ammoCharges !== 'manual';
  // The action and the rounds are taken first, so of two sprays sent together one finds them gone; both come back if the save is refused.
  const claim = await claimSlot(actor, character, able.entry?.tokenId, 'action', data.spend);
  if (!claim.ok) return refuse(claim.error);
  let rounds: { before: UseRow[]; after: UseRow[] } | null = null;
  const took = await changeInventory<GearAnswer>(actor, character, (fresh) => {
    const before = fresh.inventory as UseRow[];
    const held = before[data.itemIndex];
    if (held?.name !== row.name) return refuse('The inventory changed: open the sheet again');
    if (size !== null && shotsFired(held) + SPRAY_SHOTS > size) return refuse(`${row.name} has too few shots loaded: reload it`);
    const after = counted ? spendRounds(before, held, SPRAY_SHOTS) : before;
    if (!after) return refuse(`A spray takes ${SPRAY_SHOTS} pieces of ammunition`);
    rounds = { before, after };
    const inventory = size === null ? after : countShots(after, data.itemIndex, SPRAY_SHOTS);
    const left = size === null ? 0 : size - shotsFired(inventory[data.itemIndex]);
    return { ok: true, inventory, item: 'firearm', done: true, spent: counted, left };
  });
  const giveBack = async () => {
    claim.undo?.();
    const taken = rounds;
    if (!took.ok || !taken) return;
    await changeInventory(actor, character, (fresh) => {
      const back = giveRounds(fresh.inventory as UseRow[], taken.before, taken.after);
      return { ok: true, inventory: size === null ? back : countShots(back, data.itemIndex, -SPRAY_SHOTS) };
    });
  };
  if (!took.ok) {
    claim.undo?.();
    return took;
  }

  const centre = tokenCentre(target, frame);
  let asked: Awaited<ReturnType<typeof requestRuleSave>>;
  try {
    // The asker's own request (their role, so a player's result waits as the campaign says), with the rule's DC from here.
    asked = await requestRuleSave(io, { campaignId: actor.campaignId, userId: actor.userId, role: actor.role }, {
      kind: 'save', mapId: table.map.id, actorTokenId: own.id, targetTokenIds: [], area: { shape: 'cube', anchorX: centre.x, anchorY: centre.y, sizeFt: SPRAY_FEET },
      ability: 'dex', damage: { expression: weapon.damageRoll, parts: [{ expression: weapon.damageRoll, type }] },
      ...(own.visible === false && { secret: true }),
    }, SPRAY_DC);
  } catch (error) {
    await giveBack();
    throw error;
  }
  if (!asked.ok) {
    await giveBack();
    return refuse(asked.error);
  }
  if (claim.undo) await bestEffort('firearm.initiative', () => resendInitiativeState(io, actor.campaignId));
  const said = [...new Set([...able.warnings, ...claim.warnings, ...('warning' in asked && asked.warning ? [asked.warning] : [])])];
  return said.length > 0 ? { ...took, warning: said.join('. ') } : took;
}
