// Added for Mistwarden on 2027-01-01.
/**
 * `item.use` with `fire`, under the campaign's `firearms` rule (utils/firearms.ts):
 *
 * - `reload`: the weapon's count of shots starts over. In a fight it takes the bonus action, or the action once that is
 *   used, by `automation.standardActions` as any use does.
 * - `spray`: ten pieces of ammunition sprayed into a 10-foot cube around a creature the asker is sent, within the weapon's
 *   normal range. Every creature in it makes the DC 15 Dexterity save or takes the weapon's damage, resolved as any area
 *   save (services/combatEvents.ts). The ammunition and the shots are spent once the save is asked for.
 */

import type { Server } from 'socket.io';
import type { Character } from '@prisma/client';
import { randomUUID } from 'crypto';
import { prisma } from '../config/database';
import { getState } from '../websocket/initiativeState';
import type { ItemUse } from '../validators/itemUse';
import { SPRAY_DC, SPRAY_FEET, SPRAY_SHOTS, spraysFire, countShots, reloadSize, shotsFired } from '../utils/firearms';
import { deriveAttacks } from '../utils/rules/effects/attacks';
import { collectModifiers } from '../utils/rules/effects/evaluate';
import { readDamageType } from '../utils/rules/effects/res';
import { spendAmmunition, type UseRow } from '../utils/rules/itemUse';
import { tableRulesOf } from '../utils/rules/tableRules';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { tokenCentre, type GridType } from '../utils/tokenCentre';
import { frameOf } from './areaZones';
import { requestCombat, tableMap } from './combatEvents';
import { slotClaim, takeClaim } from './combatCosts';
import { rolledToken } from './dice';
import { resendInitiativeState } from './initiative';
import { changeInventory, type GearAnswer, type ItemActor, type Outcome } from './itemUse';
import { canControlToken } from './permissions';
import { campaignSettings, incapacitatedRefusal } from './turnEconomy';

const refuse = (error: string) => ({ ok: false as const, error });

export async function useFirearm(io: Server, actor: ItemActor, character: Character, data: ItemUse): Promise<Outcome<GearAnswer>> {
  const settings = await campaignSettings(actor.campaignId);
  if (!tableRulesOf(settings.rules).firearms) return refuse('This campaign does not reload weapons');
  const sheet = (character.data ?? {}) as Record<string, unknown>;
  const row = (Array.isArray(sheet.inventory) ? (sheet.inventory as UseRow[]) : [])[data.itemIndex]!;
  return data.fire === 'reload' ? reload(io, actor, character, data, row) : spray(io, actor, character, data, row);
}

async function reload(io: Server, actor: ItemActor, character: Character, data: ItemUse, row: UseRow): Promise<Outcome<GearAnswer>> {
  const size = reloadSize(row);
  if (size === null) return refuse(`${row.name} is not reloaded`);
  if (shotsFired(row) === 0) return { ok: true, item: 'firearm', done: false, spent: false, left: size, warning: `${row.name} is loaded already` };
  const state = getState(actor.campaignId);
  const entry = state.active ? state.combatants.find((c) => c.characterId === character.id) : undefined;
  let warnings: string[] = [];
  let undo: (() => boolean) | null = null;
  if (entry) {
    const able = await incapacitatedRefusal(actor.campaignId, actor.role, { id: entry.tokenId, characterId: character.id, conditions: [] });
    if (able.refusal) return refuse(able.refusal);
    const claim = slotClaim(actor.role, character.gameSystem, await campaignSettings(actor.campaignId), entry.economy?.bonus ? 'action' : 'bonus', data.spend);
    const taken = claim ? takeClaim(actor.campaignId, entry.tokenId, randomUUID(), claim) : null;
    if (taken && !taken.ok) return refuse(taken.error);
    if (taken?.ok) ({ warnings, undo } = taken);
  }
  const done = await changeInventory<GearAnswer>(actor, character, (sheet) => {
    const inventory = sheet.inventory as UseRow[];
    if (inventory[data.itemIndex]?.name !== row.name) return refuse('The inventory changed: open the sheet again');
    const loaded = countShots(inventory, data.itemIndex, -shotsFired(inventory[data.itemIndex]));
    return { ok: true, inventory: loaded, item: 'firearm', done: true, spent: false, left: size };
  });
  if (!done.ok) undo?.();
  if (undo) await resendInitiativeState(io, actor.campaignId);
  return done.ok && warnings.length > 0 ? { ...done, warning: warnings.join('. ') } : done;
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

async function spray(io: Server, actor: ItemActor, character: Character, data: ItemUse, row: UseRow): Promise<Outcome<GearAnswer>> {
  if (!spraysFire(row)) return refuse(`${row.name} has no spray fire`);
  const size = reloadSize(row);
  if (size !== null && shotsFired(row) + SPRAY_SHOTS > size) return refuse(`${row.name} has too few shots loaded: reload it`);
  const sheet = (character.data ?? {}) as Record<string, unknown>;
  const spends = (await prisma.campaign.findUnique({ where: { id: actor.campaignId }, select: { automation: true } }))?.automation;
  const counted = (spends as { ammoCharges?: unknown } | null)?.ammoCharges !== 'manual';
  if (counted && !spendRounds((sheet.inventory ?? []) as UseRow[], row, SPRAY_SHOTS)) return refuse(`A spray takes ${SPRAY_SHOTS} pieces of ammunition`);

  const weapon = deriveAttacks(sheet, collectModifiers({ sheet })).find((a) => (a.derivedFrom as { inventoryIndex?: number }).inventoryIndex === data.itemIndex);
  const type = weapon && readDamageType(weapon.damageType);
  if (!weapon || !type) return refuse(`Equip ${row.name} to fire it`);

  const mapId = (await prisma.campaign.findUnique({ where: { id: actor.campaignId }, select: { currentMapId: true } }))?.currentMapId;
  const table = mapId ? await tableMap(actor.campaignId, mapId) : null;
  const own = table?.tokens.find((t) => t.characterId === character.id && canControlToken(actor.role, t, actor.userId));
  if (!table || !own) return refuse('The character has no token on the map');
  // Asked in the DM's name below, which would only warn of it.
  const able = await incapacitatedRefusal(actor.campaignId, actor.role, own);
  if (able.refusal) return refuse(able.refusal);
  // A creature the asker is not sent is one that is not there.
  const target = data.targetTokenId ? (await rolledToken(actor, data.targetTokenId, table.map.id))?.token : undefined;
  if (!target) return refuse('Select the creature to spray on the map');
  const frame = frameOf(table.map);
  const range = weapon.range;
  if (actor.role !== 'GM' && typeof range === 'number' && tokenDistanceFt(own, target, { ...frame, gridType: table.map.gridType as GridType, tokens: [] }) > range) {
    return refuse(`That is beyond the ${range} ft of a spray`);
  }

  const centre = tokenCentre(target, frame);
  // Asked as the DM asks: the DC is the rule's, which a player's own request may not carry. Who may was checked above.
  const asked = await requestCombat(io, { campaignId: actor.campaignId, userId: actor.userId, role: 'GM' }, {
    kind: 'save', mapId: table.map.id, actorTokenId: own.id, targetTokenIds: [], area: { shape: 'cube', anchorX: centre.x, anchorY: centre.y, sizeFt: SPRAY_FEET },
    ability: 'dex', dc: SPRAY_DC, damage: { expression: weapon.damageRoll, parts: [{ expression: weapon.damageRoll, type }] }, onSuccess: 'none',
    ...(own.visible === false && { secret: true }),
  });
  if (!asked.ok) return refuse(asked.error);
  return changeInventory<GearAnswer>(actor, character, (fresh) => {
    let inventory = fresh.inventory as UseRow[];
    if (counted) inventory = spendRounds(inventory, row, SPRAY_SHOTS) ?? inventory;
    const at = inventory.findIndex((r) => r.name === row.name);
    if (size !== null && at >= 0) inventory = countShots(inventory, at, SPRAY_SHOTS);
    const left = size === null ? 0 : size - shotsFired(inventory[at]);
    return { ok: true, inventory, item: 'firearm', done: true, spent: counted, left };
  });
}
