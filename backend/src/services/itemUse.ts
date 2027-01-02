// Added for Mistwarden on 2026-12-18 (C4).
/**
 * Spending what a 5E character's inventory holds, on the server, by the rules
 * of utils/rules/itemUse.ts (SRD 5.1):
 *
 * - `item.ammo.spend`: one attack with a weapon that has the ammunition
 *   property fires a piece, from the row named or the one the rules pick;
 *   none left is a warning, not a refusal. The roll is not made here: an
 *   attack roll's own path (combat.request, dice.roll with `shot`) fires by
 *   `fireShot`, for whoever controls the character. The piece suggest mode offers
 *   there goes to the character's player and the GM (the attack's answer, or
 *   `ammo.offer` where another attacked), and this event takes it.
 * - `item.ammo.recover`: the minute's search after the battle, half of what
 *   each row fired since its last recovery back.
 * - `item.charges.cast`: a spell cast from a wand or staff, its charges
 *   spent, refused to a player the item is not for (effects/itemGate.ts); answered with the level, and the save DC, attack bonus and
 *   ability modifier the item or the wielder gives.
 * - `item.scroll.read`: a Spell Scroll read; above what the reader can cast,
 *   the ability check is rolled here and logged as any roll. Cast or failed,
 *   the scroll is used up.
 * - `item.use`: adventuring gear used on the character or a creature the
 *   actor is sent. A healer's kit makes a dying one stable (one use of ten);
 *   antitoxin puts an hour's effect on who drinks it. Either takes the action
 *   of the character's turn in a fight (or its bonus action: combatCosts.ts
 *   objectSlot), so a character that cannot act uses neither. A scroll whose
 *   check fails takes the casting's slot, as the cast itself does elsewhere. A Manual or Tome raises its
 *   score by 2, once, and is used up; its 48 hours of study are the table's.
 *   A hunting trap is set as a trigger on the user's square; manacles, rope
 *   or chain restrain a creature until it gets free; a climber's kit anchors;
 *   a hooded lantern lights the user's token, hooded or out. A torch, candle
 *   or lamp does too, and is used up as it burns down (services/timePassing.ts).
 *   A healing potion is drunk or given to a creature within 5 feet.
 *   An injury poison coats a weapon or ammunition (rules/itemUse.ts
 *   coatEffect) until it is delivered (services/weaponStates.ts takeCoats) or dries.
 *
 * The campaign's `automation.ammoCharges` decides for ammunition and charges
 * as it does for the sheet's Use (frontend sheetMechanics chargeSpendChoice):
 * `auto` (its default) spends, `suggest` spends unless the client says
 * `spend: false` (the player was asked), `manual` never does and only answers.
 * A scroll, a Manual or a Tome is used up whatever the rule says: reading it is what uses it.
 *
 * Every change is made under the character's row lock, read afresh, and goes
 * out as `character.updated`. Who may send these events (checked by websocket/handlers/itemUse.ts):
 * the GM, or the character's owner; never a spectator, nor who only controls the
 * character: what their attack fires or throws is taken by the attack itself.
 *
 * shortcut: the scroll's check is rolled before the scroll is taken under the lock, so two reads of the last one at once roll twice; the second is refused after its roll is logged.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { Prisma, type Character } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { getState, markDeathSaveRolled } from '../websocket/initiativeState';
import { bestEffort, emitCharacterUpdated, getSocketInstance, onCharacterUpdated } from '../websocket/utils';
import { promptAbout } from './eventPrompts';
import { itemPrompt } from './optionalPrompts';
import { potionDrunk } from './potions';
import { changeCharacterHitPoints } from '../websocket/handlers/characters';
import { healToken } from '../websocket/handlers/damage';
import { creatureTypeOf } from './areaTriggers';
import { rolledToken, rollForMember } from './dice';
import { useFirearm } from './firearms';
import { countShots, reloadSize, shotsFired, weaponRowOf } from '../utils/firearms';
import { tableRulesOf } from '../utils/rules/tableRules';
import { answeredOnce, type Repeated } from './answeredOnce';
import { mindRefusal, unreached } from './spellResults';
import { damageThrows, typedExpression, typedWords } from './typedRolls';
import { applyEffect, endEffect, resolveTargets, termsReadBy } from './effects';
import { resendInitiativeState } from './initiative';
import { canControlToken } from './permissions';
import { emitTokensChanged, sheetReadByAll } from './sheetHp';
import { spellRead } from './heldEntries';
import { sheetSpellLinks } from './itemLinks';
import { dmOnlyRule } from './librarySources';
import { visibleFrom } from './spellLibrary';
import { formOf } from './transform';
import { campaignSettings, emitToTokenPeople, incapacitatedRefusal, surpriseRefusal } from './turnEconomy';
import { objectSlot, slotClaim, takeClaim } from './combatCosts';
import { carriedFlask, rowWeaponStats, srdWeaponByName } from '../utils/rules/effects/attacks';
import { hasFeature } from '../utils/rules/effects/castingOptions';
import { gateRefusal } from '../utils/rules/effects/itemGate';
import { collectModifiers, hasKnack, sheetCreatureType } from '../utils/rules/effects/evaluate';
import type { Effect } from '../utils/rules/effects/model';
import { ANTITOXIN, carriedGearLight, gearLightNamed, HUNTING_TRAP, thrownFlaskOf } from '../utils/rules/gearRules';
import { DEAD_HEALS_NOTHING } from '../utils/rules/hitPoints';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { tellGms } from './falls';
import { say } from './featureTurn';
import { tokenDistanceFt, type ContextMap } from '../utils/rules/targetContext';
import { tokenCentre } from '../utils/tokenCentre';
import { litFromGear, withGearLight } from '../utils/tokenSenses';
import logger from '../utils/logger';
import { afterMaps } from './effectConditions';
import { NewAreaSchema } from '../validators/areas';
import { GRID_FRAME_SELECT } from '../validators/maps';
import { addArea, removeArea } from './mapAreas';
import { withMapsLocked } from '../utils/mapTokens';
import { resendSightAfterChange } from '../websocket/shared';
import { abilityTermOf, fifthEditionSpellAttackBonus, fifthEditionSpellSaveDC, formatModifier, slotChips, spellcastingAbilityModifier, spellCostKind } from '../utils/rules/fifthEdition';
import { sheetSpellAbility } from '../utils/rules/spellAbility';
import { spellLists, withBestSpellAbility } from '../utils/rules/spellAbility';
import {
  ammoWeapon, itemSpellCast, onClassList, readScroll, recoverAmmunition, scrollSpellOf, scrollUsedUp, spendAmmunition, spendItemCharges, chargesOf, useUpOne,
  ANTITOXIN_EFFECT, attacksWithoutRow, gearLeft, healersKitOn, spendGear, usedGearOf,
  abilityBookOf, coatEffect, quantityOf, readAbilityBook, isMagic,
  BURNING_GEAR, burningGearOf, burningLight, healingPotionOf, type BurningGear,
  CLIMBERS_KIT_EFFECT, isRestraint, restraintEffect, lanternLight, type LanternMode,
  type AmmoRecovered, type ItemCast, type KitHelp, type ScrollReading, type UsedGear, type UseRow,
} from '../utils/rules/itemUse';
import type { AmmoSpend, ChargesCast, ItemUse, ItemUseRequest, ScrollRead } from '../validators/itemUse';
import { SHEET_SHORT_TEXT_MAX } from '../validators/game-systems/sheetLimits';
import { playedBy, playsToken } from '../utils/standIns';

export type Outcome<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
const lower = (name: string) => name.trim().toLowerCase();
const refuse = (error: string) => ({ ok: false as const, error });

/** Who acts: a member's socket. */
export interface ItemActor { campaignId: string; userId: string; role: string | undefined }

type Sheet = Record<string, unknown> & { inventory?: UseRow[] };
const sheetOf = (data: Prisma.JsonValue): Sheet => (data && typeof data === 'object' && !Array.isArray(data) ? (data as Sheet) : {});
const inventoryOf = (sheet: Sheet): UseRow[] => (Array.isArray(sheet.inventory) ? sheet.inventory : []);

/** The `ammoCharges` mode: `auto` where the campaign never set it, as the Rules tab's default is. */
export async function ammoChargesMode(campaignId: string): Promise<'auto' | 'suggest' | 'manual'> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true } });
  const automation = campaign?.automation as Record<string, unknown> | null | undefined;
  const mode = automation && typeof automation === 'object' ? automation.ammoCharges : undefined;
  return mode === 'suggest' || mode === 'manual' ? mode : 'auto';
}
export const spends = (mode: 'auto' | 'suggest' | 'manual', spend: boolean | undefined) => mode === 'auto' || (mode === 'suggest' && spend !== false);

type Changed<T extends object> = Outcome<T & { inventory: UseRow[] | null; sheet?: object }>;

/**
 * Change the sheet under the row's lock: `change` reads the fresh sheet and returns the new inventory (null to write
 * nothing) with its answer, or a refusal. Written changes go out as `character.updated`. `sheet` in the answer is what else
 * of this sheet changes; `also`, another character the change writes in `tx`, is locked with it, in one order for everybody.
 */
export async function changeInventory<T extends object>(
  actor: ItemActor, character: Character,
  change: (sheet: Sheet, tx: Prisma.TransactionClient) => Changed<T> | Promise<Changed<T>>, also: string = character.id,
): Promise<Outcome<T>> {
  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id IN (${Prisma.join([character.id, also])}) ORDER BY id FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: character.id }, select: { data: true } });
    if (!fresh) return refuse('Character not found');
    const sheet = sheetOf(fresh.data);
    const done = await change(sheet, tx);
    if (!done.ok) return done;
    const { inventory, sheet: more, ...answer } = done;
    const updated = inventory || more ? await tx.character.update({ where: { id: character.id }, data: { data: toJson({ ...sheet, ...more, ...(inventory && { inventory }) }) } }) : null;
    return { ok: true as const, answer: answer as unknown as T, updated };
  });
  if (!outcome.ok) return outcome;
  const { updated } = outcome;
  // Written: what it says stands though nobody could be told.
  if (updated) await bestEffort('item.sheet', () => emitCharacterUpdated(actor.campaignId, updated, { characterId: character.id, userId: actor.userId, tokensChanged: false }));
  return { ok: true, ...outcome.answer };
}

/** What a use of the row at `index` leaves of the sheet: where the row is gone, the attacks go with their rows. */
const afterUse = (sheet: Sheet, inventory: UseRow[], index: number): { inventory: UseRow[]; sheet?: object } =>
  (inventory.length < inventoryOf(sheet).length && Array.isArray(sheet.attacks) ? { inventory, sheet: { attacks: attacksWithoutRow(sheet.attacks, index) } } : { inventory });

/** The row at `index`, checked against the name the client sent where it sent one. */
function rowAt(inventory: readonly UseRow[], index: number, name: string | undefined): Outcome<{ row: UseRow }> {
  const row = inventory[index];
  if (!row) return refuse('No item at that place in the inventory');
  if (name !== undefined && row.name !== name) return refuse('The inventory changed: open the sheet again');
  return { ok: true, row };
}

/** A piece suggest mode offers for an attack already rolled: `item.ammo.spend` with its `characterId`, `attack` and `offerId` (its `id`) takes it, once. `ownerId` is the sheet's player. */
export interface AmmoOffer { id: string; characterId: string; characterName: string; ownerId: string; attack: string; ammoName: string; left: number }
/** What a throw or a shot took of the inventory (`piece`: the row it was of, as it stood; `ammo`: fired, so counted to be recovered), for giveThrownBack. */
export interface ThrownPiece { warning?: string; piece?: { characterId: string; row: UseRow; ammo?: true; /** The weapon row that counted the shot (services/firearms.ts). */ weapon?: number; /** No piece was taken (suggest mode offers it): only the count goes back. */ countOnly?: true }; offer?: AmmoOffer }

/** One piece of the row named `name` taken for a throw (services/thrownFlasks.ts), by the mode that rules ammunition. A player is refused where none is left; the DM throws on, told so. */
export async function takeThrown(actor: ItemActor, characterId: string, name: string, spend: boolean | undefined): Promise<Outcome<ThrownPiece>> {
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId: actor.campaignId } });
  if (!character) return refuse('Character not found');
  const spending = spends(await ammoChargesMode(actor.campaignId), spend);
  return changeInventory<ThrownPiece>(actor, character, (sheet) => {
    const inventory = inventoryOf(sheet);
    const index = carriedFlask(sheet, name)?.index ?? null;
    if (index === null) return actor.role === 'GM' ? { ok: true, inventory: null, warning: `No ${name} left` } : refuse(`No ${name} left`);
    return spending ? { ok: true, ...afterUse(sheet, useUpOne(inventory, index), index), piece: { characterId, row: inventory[index] } } : { ok: true, inventory: null };
  });
}

/** Whether this member may act with a token of the character on the current map, one they are sent: what its attack needs is then used up as for its owner. */
export async function controlsCharacter(actor: ItemActor, characterId: string): Promise<boolean> {
  const campaign = await prisma.campaign.findUnique({ where: { id: actor.campaignId }, select: { currentMap: { select: { id: true, tokens: true } } } });
  const map = campaign?.currentMap;
  for (const t of map ? readTokens(map.tokens) : []) {
    if (t.characterId === characterId && canControlToken(actor.role, t, actor.userId) && (await rolledToken(actor, t.id, map!.id))) return true;
  }
  return false;
}

/** The piece suggested for an attack by who only controls the character: offered to its player and the GMs, as `ammo.offer`. */
export async function offerShot(io: Server, campaignId: string, offer: AmmoOffer): Promise<void> {
  const character = await prisma.character.findUnique({ where: { id: offer.characterId }, select: { userId: true } });
  const holder = character && { controlledBy: character.userId, characterId: offer.characterId };
  await emitToTokenPeople(io, campaignId, [holder], 'ammo.offer', offer);
}

/**
 * The piece an attack roll of the sheet's `attack` fires, by the ammunition rule: auto takes it (`piece`), suggest offers it
 * (`offer`), manual does neither. Magic ammunition is never taken unasked: auto offers it too. None left is said, never refused. Null where nothing is fired: no 5E character, a form,
 * a weapon without ammunition. Who may is the caller's to check (the attack's own path).
 */
export async function fireShot(actor: ItemActor, characterId: string, attack: string, properties?: readonly string[]): Promise<Outcome<ThrownPiece> | null> {
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId: actor.campaignId, gameSystem: 'FIFTH_EDITION' } });
  if (!character) return null;
  const mode = await ammoChargesMode(actor.campaignId);
  if (mode === 'manual' || formOf(character.data) || !ammoWeapon(character.data, attack, properties)) return null;
  const firearms = tableRulesOf((await campaignSettings(actor.campaignId)).rules).firearms;
  return changeInventory<ThrownPiece>(actor, character, (sheet) => {
    let inventory = inventoryOf(sheet);
    // A weapon that is reloaded (the house rule `firearms`): empty, it fires nothing; else the shot is counted on it.
    const at = firearms ? weaponRowOf(sheet, attack) : null;
    const size = at === null ? null : reloadSize(inventory[at]);
    if (at !== null && size !== null && shotsFired(inventory[at]) >= size) return { ok: true, inventory: null, warning: `${inventory[at]!.name} is empty: reload it` };
    const weapon = ammoWeapon(sheet, attack, properties);
    const shot = weapon && spendAmmunition(inventory, weapon);
    if (!shot?.ok) return { ok: true, inventory: null };
    if (shot.index === null) return { ok: true, inventory: null, warning: shot.warning };
    const row = inventory[shot.index]!;
    const counted = at !== null && size !== null ? at : undefined;
    if (mode === 'suggest' || isMagic(row)) {
      // The shot is counted now, so a refused attack has its count to give back.
      return { ok: true, inventory: counted === undefined ? null : countShots(inventory, counted, 1), ...(counted !== undefined && { piece: { characterId, row, weapon: counted, countOnly: true as const } }), offer: { id: randomUUID(), characterId, characterName: character.name, ownerId: character.userId, attack, ammoName: row.name, left: shot.left + 1 } };
    }
    inventory = counted === undefined ? shot.inventory : countShots(shot.inventory, counted, 1);
    return { ok: true, inventory, piece: { characterId, row, ammo: true, ...(counted !== undefined && { weapon: counted }) }, ...(shot.warning && { warning: shot.warning }) };
  });
}

/** The piece of an attack that was not rolled back in the inventory: onto its row, found by its name as carriedFlask finds it, else as a row of its own. */
export async function giveThrownBack(actor: ItemActor, { characterId, row, ammo, weapon, countOnly }: NonNullable<ThrownPiece['piece']>): Promise<void> {
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId: actor.campaignId } });
  if (!character) return;
  await changeInventory(actor, character, (sheet) => {
    const inventory = weapon === undefined ? inventoryOf(sheet) : countShots(inventoryOf(sheet), weapon, -1);
    if (countOnly) return { ok: true, inventory };
    const same = (r: UseRow) => typeof r.name === 'string' && lower(r.name) === lower(row.name);
    const index = inventory.findIndex(same);
    const back = (r: UseRow): UseRow => {
      const { ammoSpent, ...rest } = { ...r, quantity: quantityOf(r) + 1 };
      const fired = (ammoSpent ?? 0) - (ammo ? 1 : 0);
      return fired > 0 ? { ...rest, ammoSpent: fired } : rest;
    };
    return { ok: true, inventory: index >= 0 ? inventory.map((r, i) => (i === index ? back(r) : r)) : [...inventory, { ...row, quantity: 1 }] };
  });
}

/** What `item.ammo.spend` answers. */
export interface AmmoAnswer { spent: boolean; ammoIndex: number | null; ammoName: string | null; left: number; warning?: string }

const shotTaken = answeredOnce<Outcome<AmmoAnswer>>();

/** An offer's piece is one shot's: taken once, whoever presses it. So it is remembered by the sheet, not by who asked. */
export async function spendAmmo(actor: ItemActor, character: Character, data: AmmoSpend): Promise<Outcome<AmmoAnswer>> {
  return shotTaken({ campaignId: actor.campaignId, userId: character.id }, data.offerId, () => takeShot(actor, character, data));
}

async function takeShot(actor: ItemActor, character: Character, data: AmmoSpend): Promise<Outcome<AmmoAnswer>> {
  const spending = spends(await ammoChargesMode(actor.campaignId), data.spend);
  return changeInventory<AmmoAnswer>(actor, character, (sheet) => {
    const inventory = inventoryOf(sheet);
    let at: number | UseRow;
    if (data.attack !== undefined) {
      const weapon = ammoWeapon(sheet, data.attack);
      if (!weapon) return refuse(`${data.attack} does not fire ammunition`);
      at = weapon;
    } else {
      const weapon = rowAt(inventory, data.weaponIndex!, data.weaponName);
      if (!weapon.ok) return weapon;
      at = data.weaponIndex!;
    }
    const shot = spendAmmunition(inventory, at, data.ammoIndex);
    if (!shot.ok) return shot;
    const row = shot.index !== null ? inventory[shot.index]! : null;
    const warning = shot.warning ? { warning: shot.warning } : {};
    // Nothing spent: only a warning that none is left holds (not "the last of them").
    if (shot.index === null) return { ok: true, inventory: null, spent: false, ammoIndex: null, ammoName: null, left: 0, ...warning };
    if (!spending) return { ok: true, inventory: null, spent: false, ammoIndex: shot.index, ammoName: row!.name, left: shot.left + 1 };
    return { ok: true, inventory: shot.inventory, spent: true, ammoIndex: shot.index, ammoName: row!.name, left: shot.left, ...warning };
  });
}

export async function recoverAmmo(actor: ItemActor, character: Character): Promise<Outcome<{ recovered: AmmoRecovered[] }>> {
  return changeInventory<{ recovered: AmmoRecovered[] }>(actor, character, (sheet) => {
    const { inventory, recovered } = recoverAmmunition(inventoryOf(sheet));
    return { ok: true, inventory: recovered.length ? inventory : null, recovered };
  });
}

/** What `item.charges.cast` answers: the cast, whether charges were spent, what is left, and whether the item's text asks for a d20 now. */
export type CastAnswer = ItemCast & { spent: boolean; left: number | null; lastChargeD20: boolean; warning?: string };

export async function castFromItem(actor: ItemActor, character: Character, data: ChargesCast): Promise<Outcome<CastAnswer>> {
  const mode = await ammoChargesMode(actor.campaignId);
  const stopped = actor.role === 'GM' || mode !== 'auto' ? null : await mindRefusal(actor.campaignId, character.id, character.data);
  if (stopped) return refuse(stopped);
  const spending = spends(mode, data.spend);
  return changeInventory<CastAnswer>(actor, character, (sheet) => {
    const inventory = inventoryOf(sheet);
    const at = rowAt(inventory, data.itemIndex, data.itemName);
    if (!at.ok) return at;
    const row = at.row;
    // What its own effects ask of who uses it: kept where the app keeps the charges, else said, as to the DM.
    const gated = gateRefusal(sheet, row);
    if (gated && mode === 'auto' && actor.role !== 'GM') return refuse(gated);
    const caster = withBestSpellAbility(sheet);
    const wielder = { saveDc: fifthEditionSpellSaveDC(caster), attackBonus: fifthEditionSpellAttackBonus(caster), abilityModifier: spellcastingAbilityModifier(caster) };
    const cast = itemSpellCast(row, data.spell, wielder, data.charges);
    if (!cast.ok) return cast;
    const { ok: _ok, ...made } = cast;
    // SRD 5.1, Attunement: an item that needs it gives none of its magic to a creature not attuned to it; said, the table decides.
    const warning = gated ? { warning: gated } : (row as { requiresAttunement?: boolean; attuned?: boolean }).requiresAttunement && !(row as { attuned?: boolean }).attuned
      ? { warning: `${row.name} needs attunement, and is not attuned` } : {};
    const charges = chargesOf(row);
    if (!spending || made.charges === 0) {
      return { ok: true, inventory: null, ...made, spent: false, left: charges ? Math.max(0, charges.max - charges.used) : null, lastChargeD20: false, ...warning };
    }
    const spent = spendItemCharges(row, made.charges);
    if (!spent.ok) return spent;
    const next = inventory.map((r, i) => (i === data.itemIndex ? spent.row : r));
    return { ok: true, inventory: next, ...made, spent: true, left: spent.left, lastChargeD20: spent.lastChargeD20, ...warning };
  });
}

/** What `item.scroll.read` answers: the reading, the spell and its level, the check where one was rolled, and whether the scroll is gone. */
export type ScrollAnswer = ScrollReading & { spell: string; level: number; usedUp: boolean; check?: { total: number; dc: number }; warning?: string };

/** The classes a sheet's reader has: each of `classes`, else the words of `class` ("Fighter / Wizard 3"). */
export function readerClasses(sheet: Record<string, unknown>): string[] {
  const listed = Array.isArray(sheet.classes) ? sheet.classes.map((c) => (c && typeof c === 'object' ? (c as { name?: unknown }).name : null)).filter((n): n is string => typeof n === 'string') : [];
  if (listed.length) return listed;
  return typeof sheet.class === 'string' ? sheet.class.split(/[/,&+]|\band\b/i).map((s) => s.replace(/\d+/g, '').trim()).filter(Boolean) : [];
}

/** The highest spell slot level a sheet holds, pact slots included; 0 for none. */
export const highestSlotLevel = (sheet: unknown): number => slotChips(sheet).reduce((max, chip) => Math.max(max, chip.level), 0);

/** A spell by its name as the campaign's members see the library: the campaign's own, then the instance's, then the SRD's. A DM only one where the reader's sheet links it, or for the DM where there is no other. */
async function librarySpell(campaignId: string, name: string, gm: boolean, sheet: unknown): Promise<{ id: string; level: number; classes: string[]; castingTime: string | null } | null> {
  const rows = await prisma.spellTemplate.findMany({
    where: { AND: [visibleFrom(campaignId), { name: { equals: name.trim(), mode: 'insensitive' } }] },
    select: { level: true, classes: true, castingTime: true, campaignId: true, source: true, id: true, dmOnly: true },
    orderBy: [{ source: 'asc' }, { id: 'asc' }],
  });
  const rank = (r: (typeof rows)[number]) => (r.campaignId ? 0 : r.source !== 'srd' ? 1 : 2);
  const rule = await dmOnlyRule(campaignId, { userId: '', isGm: gm });
  const links = sheetSpellLinks(sheet);
  return rule.open(rows.filter((r) => rule.sees || !rule.kept(r) || links.includes(r.id))).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

export async function readSpellScroll(io: Server, actor: ItemActor, character: Character, data: ScrollRead, rollerSocket?: { emit(event: string, data: unknown): unknown }): Promise<Outcome<ScrollAnswer>> {
  const sheet = sheetOf(character.data);
  const at = rowAt(inventoryOf(sheet), data.itemIndex, data.itemName);
  if (!at.ok) return at;
  const scroll = scrollSpellOf(at.row);
  if (!scroll) return refuse(`${at.row.name} is no Spell Scroll`);
  const stopped = actor.role === 'GM' || data.look || (await ammoChargesMode(actor.campaignId)) !== 'auto' ? null : await mindRefusal(actor.campaignId, character.id, character.data);
  if (stopped) return refuse(stopped);
  if (!scroll.spell) return refuse('The scroll names no spell: name its spell first');
  const spellName = scroll.spell;
  const library = await librarySpell(actor.campaignId, spellName, actor.role === 'GM', sheet);
  const level = scroll.level ?? library?.level ?? null;
  if (level === null) return refuse(`The level of ${spellName} is not known: add it to the scroll or the Spell Library`);

  // On the reader's class list: the library's lists say; the GM's word wins, and decides where the library says nothing.
  // Use Magic Device (Thief, 13th level): "You ignore all class, race, and level requirements on the use of magic items." The check for a spell of a level the reader cannot cast stays.
  const listed = hasFeature(sheet, 'Use Magic Device') ? true : library ? onClassList(spellLists(sheet, { name: spellName, classes: library.classes }), readerClasses(sheet)) : null;
  const gmWord = actor.role === 'GM' ? data.onClassList : undefined;
  const onList = gmWord ?? listed ?? data.onClassList ?? true;
  const warning = gmWord === undefined && listed === null ? { warning: `The library does not say which class lists hold ${spellName}: read as on the reader's` } : {};
  const input = { level, onClassList: onList, highestSlot: highestSlotLevel(sheet) };
  let reading = readScroll(input);
  if (data.look) return { ok: true, ...reading, spell: spellName, level, usedUp: false, ...warning };
  let check: { total: number; dc: number } | undefined;
  if (reading.outcome === 'check') {
    if (data.byHand && !data.typed) return { ok: true, ...reading, spell: spellName, level, usedUp: false, ...warning };
    const dc = reading.dc;
    const d20 = data.mode === 'advantage' ? '2d20kh1' : data.mode === 'disadvantage' ? '2d20kl1' : '1d20';
    // Filed as the page files its rolls. The GM's from a sheet not everybody reads (an NPC's: the spell and the DC are the
    // GM's) is secret whether the page asked for it or not; a player's own companion's names it to who may know it (`sheetId`).
    const gmsAlone = actor.role === 'GM' && !(await sheetReadByAll(actor.campaignId, character));
    const filed = { characterName: character.name, ...data.roll, sheetId: character.id, ...(gmsAlone && { secret: true }) };
    const casts = withBestSpellAbility(sheet);
    const bonus = spellcastingAbilityModifier(casts);
    const rolled = await rollForMember(io, actor, {
      ...filed,
      expression: data.typed ? typedExpression(data.typed) : `${d20}${formatModifier(bonus)}`,
      terms: await termsReadBy(actor.campaignId, actor, { targetCharacterId: character.id, targetTokenId: null }, [abilityTermOf(sheetSpellAbility(casts) ?? 'Spellcasting', bonus)]),
      purpose: `Spell Scroll (${spellName}): spellcasting ability check${data.typed ? typedWords(data.typed) : ''}`,
      kind: 'check',
      label: `Spell Scroll · DC ${dc}`,
    }, rollerSocket);
    if (!rolled.ok) return refuse(rolled.error);
    check = { total: rolled.roll.result, dc };
    reading = readScroll({ ...input, check: check.total });
  }
  const base = { ...reading, spell: spellName, level, ...(check && { check }), ...warning };
  if (!scrollUsedUp(reading)) return { ok: true, ...base, usedUp: false };
  const done = await changeInventory<ScrollAnswer>(actor, character, (fresh) => {
    const inventory = inventoryOf(fresh);
    const still = rowAt(inventory, data.itemIndex, at.row.name);
    if (!still.ok) return refuse('The scroll was used or moved meanwhile');
    return { ok: true, ...afterUse(fresh, useUpOne(inventory, data.itemIndex), data.itemIndex), ...base, usedUp: true };
  });
  // The scroll that linked the spell is gone; the cast is asked for next (services/heldEntries.ts).
  if (done.ok && reading.outcome !== 'failed' && library) spellRead(actor.campaignId, character.id, actor.userId, library.id);
  if (done.ok && reading.outcome === 'failed') {
    // The DMs' alone, and not waited for (the table rule `scrollMishaps`).
    void bestEffort('scroll.mishap', async () => {
      const prompt = await itemPrompt(actor.campaignId, 'scrollMishaps', 'Failed scroll', `The Spell Scroll of ${spellName} failed: ${check ? `${check.total} against DC ${check.dc}` : 'the check was not made'}.`);
      if (prompt) await promptAbout(io, actor.campaignId, prompt, character);
    });
  }
  // A scroll that is cast takes its slot as the cast is told (combat.request); a failed one is told as no cast.
  if (done.ok && reading.outcome === 'failed') {
    const taken = await scrollTime(io, actor, character, library?.castingTime ?? null);
    if (taken) return { ...done, warning: [done.warning, taken].filter(Boolean).join('. ') };
  }
  return done;
}

/** The slot a failed scroll's casting time took all the same; what is told where it was not there to take. */
async function scrollTime(io: Server, actor: ItemActor, character: Character, castingTime: string | null): Promise<string | null> {
  const fight = getState(actor.campaignId);
  const tokenId = fight.active ? fight.combatants.find((c) => c.characterId === character.id)?.tokenId : undefined;
  const slot = castingTime ? spellCostKind(castingTime) : 'action';
  // A reaction's time or longer than a turn: the table's.
  if (!tokenId || (slot !== 'action' && slot !== 'bonus')) return null;
  const claim = slotClaim(actor.role, character.gameSystem, await campaignSettings(actor.campaignId), slot, undefined);
  if (!claim) return null;
  // The scroll is gone by now: nothing is refused.
  const taken = takeClaim(actor.campaignId, tokenId, randomUUID(), { ...claim, strict: false });
  if (!taken.ok) return taken.error;
  if (taken.undo) await resendInitiativeState(io, actor.campaignId);
  return taken.warnings.join('. ') || null;
}

/** What `item.use` answers: the gear, whether it did anything, whether a use or piece was spent and what is left in the row. */
/** `ability` and `score`: what a Manual or Tome raised, and to what. `rolled`: what a potion's dice gave; `healed`: the hit points its drinker got, for the DM and who plays the drinker. */
export interface GearAnswer { item: UsedGear | BurningGear | 'healingPotion' | 'abilityBook' | 'firearm'; done: boolean; spent: boolean; left: number; warning?: string; ability?: string; score?: number; rolled?: number; healed?: number }
/** The socket that asked, which alone is sent its copy of a secret roll. */
type Asker = { emit(event: string, data: unknown): unknown };

/** A player's one answer for every creature the kit does nothing for: it never says why, nor how the creature stands. */
export const KIT_CANNOT_HELP = "The healer's kit cannot help that creature";
const KIT_WHY: Record<(KitHelp & { helps: false })['why'], string> = {
  noDeathSaves: 'That creature makes no death saves', dead: 'That creature is dead', stable: 'That creature is stable already', hasHitPoints: 'That creature is not at 0 hit points',
};

/** A token of any of the campaign's maps. */
async function campaignToken(campaignId: string, tokenId: string) {
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } });
  return maps.flatMap((m) => readTokens(m.tokens)).find((t) => t.id === tokenId);
}

const once = answeredOnce<Outcome<GearAnswer>>();

/** `item.use`: sent again with its `requestId`, it is answered as the first time and takes no second piece. */
export const useGear = (io: Server, actor: ItemActor, character: Character, data: ItemUseRequest, asker?: Asker): Promise<Outcome<GearAnswer> & Repeated> =>
  once(actor, data.requestId, () => (data.itemIndex === undefined ? putOutHeld(actor, character) : useGearNow(io, actor, character, { ...data, itemIndex: data.itemIndex }, asker)));

/** Use the healer's kit or the antitoxin of the row (utils/rules/itemUse.ts). The DM is answered a warning where a player is refused. */
async function useGearNow(io: Server, actor: ItemActor, character: Character, data: ItemUse, asker?: Asker): Promise<Outcome<GearAnswer>> {
  const at = rowAt(inventoryOf(sheetOf(character.data)), data.itemIndex, data.itemName);
  if (!at.ok) return at;
  if (data.fire) return useFirearm(io, actor, character, { ...data, itemName: at.row.name });
  if (abilityBookOf(at.row)) return data.weapon || data.targetTokenId ? refuse(`${at.row.name} is read by the one who carries it`) : readBook(actor, character, { ...data, itemName: at.row.name });
  const potion = healingPotionOf(at.row);
  if (potion && actor.role !== 'GM' && (await ammoChargesMode(actor.campaignId)) === 'auto' && (await unreached(actor.campaignId, { id: '', characterId: character.id })).shown) return refuse('No magic works here');
  const burning = burningGearOf(at.row);
  const gear = usedGearOf(at.row);
  if (!gear && !potion && !burning) return refuse(`${at.row.name} is not used this way`);
  if (data.typed && !potion) return refuse('Only a healing potion takes a typed total');
  // SRD 5.1, Activating an Item: a magic item's action is not Use an Object, so no feature makes it a bonus action.
  if (potion && data.slot === 'bonus') return refuse('A potion takes the action');
  if (gear === 'poison' ? !data.weapon : !!data.weapon) return refuse(gear === 'poison' ? 'Name the weapon the poison coats' : `${at.row.name} goes on no weapon`);
  if (gear === 'poison' && data.targetTokenId) return refuse(`${at.row.name} coats a weapon you carry`);
  const able = await ableToUse(actor, character);
  if (!able.ok) return able;
  const { entry, surprised, unable } = able;
  // A player names only a creature they are sent, an obscured one too: the same tokens as a combat.request.
  const found = data.targetTokenId ? await resolveTargets(actor, [{ tokenId: data.targetTokenId }], 'sent') : null;
  if (found && !found.ok) return found;
  const target = found?.targets[0] ?? { characterId: character.id };
  const spending = spends(await ammoChargesMode(actor.campaignId), data.spend);
  // The row checked before its first use is the row spent from.
  const named = { ...data, itemName: at.row.name };
  if (burning) {
    const burn = () => useBurning(io, actor, character, named, burning, entry?.tokenId);
    // Only lighting it is an action.
    return withSaid(data.light === 'lit' ? await forItsAction(io, actor, character, named, entry?.tokenId, burn) : await burn(), [surprised, unable]);
  }
  if (potion) {
    const give = () => givePotion(io, actor, character, named, potion, target, spending, entry?.tokenId, asker);
    return withSaid(await forItsAction(io, actor, character, { ...named, slot: 'action' }, entry?.tokenId, give), [surprised, unable]);
  }
  if (!gear) return refuse(`${at.row.name} is not used this way`);
  const act = () => (gear === 'healersKit' ? useHealersKit(io, actor, character, named, target, spending)
    : gear === 'antitoxin' ? drinkAntitoxin(io, actor, character, named, target, spending)
      : gear === 'poison' ? coatWeapon(io, actor, character, named, spending)
        : useInPlay(io, actor, character, named, gear, spending, entry?.tokenId));
  return withSaid(await forItsAction(io, actor, character, named, entry?.tokenId, act), [surprised, unable]);
}

/** Using gear takes an action: refused to a player as one is (turnEconomy.ts), surprised or unable to act; what the DM is told in its place. */
async function ableToUse(actor: ItemActor, character: Character) {
  const fight = getState(actor.campaignId);
  const entry = fight.active ? fight.combatants.find((c) => c.characterId === character.id) : undefined;
  const surprised = entry?.surprised ? surpriseRefusal(entry, (await campaignSettings(actor.campaignId)).rules, 'act') : null;
  if (surprised && actor.role !== 'GM') return refuse(surprised);
  const { refusal, warning: unable } = await incapacitatedRefusal(actor.campaignId, actor.role, await actingToken(actor.campaignId, character.id, entry?.tokenId));
  return refusal ? refuse(refusal) : { ok: true as const, entry, surprised, unable };
}

/** The answer with what else the DM is told before its own warning. */
function withSaid(used: Outcome<GearAnswer>, more: ReadonlyArray<string | null | undefined>): Outcome<GearAnswer> {
  const said = [...more, used.ok ? used.warning : null].filter(Boolean);
  return used.ok && said.length > 0 ? { ...used, warning: said.join('. ') } : used;
}

/**
 * Use an Object (SRD 5.1) in a fight: the slot is marked before the gear does anything, and given back where it then did
 * nothing or was refused. A refusal where the slot is used already and the campaign rules it.
 */
async function forItsAction(io: Server, actor: ItemActor, character: Character, data: ItemUse, tokenId: string | undefined, act: () => Promise<Outcome<GearAnswer>>): Promise<Outcome<GearAnswer>> {
  const token = tokenId ? await campaignToken(actor.campaignId, tokenId) : undefined;
  if (!token) return act();
  const slot = await objectSlot(actor.campaignId, token, data.slot);
  if (typeof slot === 'object') return refuse(slot.error);
  const claim = slotClaim(actor.role, character.gameSystem, await campaignSettings(actor.campaignId), slot, data.spend);
  const taken = claim ? takeClaim(actor.campaignId, token.id, randomUUID(), claim) : { ok: true as const, warnings: [], undo: null };
  if (!taken.ok) return taken;
  const done = await act();
  if (!done.ok || !done.done) taken.undo?.();
  if (taken.undo) await bestEffort('item.initiative', () => resendInitiativeState(io, actor.campaignId));
  const said = done.ok ? [...(done.done ? taken.warnings : []), done.warning].filter(Boolean) : [];
  return done.ok && said.length > 0 ? { ...done, warning: said.join('. ') } : done;
}

/** The score and the book in one write, so that a book is read once whoever asks twice; none left is a refusal for the DM too. */
const readBook = (actor: ItemActor, character: Character, data: ItemUse): Promise<Outcome<GearAnswer>> => changeInventory<GearAnswer>(actor, character, (sheet) => {
  const inventory = inventoryOf(sheet);
  const at = rowAt(inventory, data.itemIndex, data.itemName);
  if (!at.ok) return at;
  const ability = abilityBookOf(at.row)!;
  const spent = spendGear(inventory, data.itemIndex);
  if (!spent.ok) return spent;
  const read = readAbilityBook(sheet, ability, at.row.name?.trim().slice(0, SHEET_SHORT_TEXT_MAX));
  if (!read.ok) return read;
  const used = afterUse(sheet, spent.inventory, data.itemIndex);
  return { ok: true, inventory: used.inventory, sheet: { ...used.sheet, ...read.sheet }, item: 'abilityBook', done: true, spent: true, left: spent.left, ability, score: read.score };
});

/** The token the character acts by: the one in the fight, else one on the map shown; none of its own where it has none, its sheet then says it all. */
export async function actingToken(campaignId: string, characterId: string, inFight: string | undefined): Promise<Parameters<typeof incapacitatedRefusal>[2]> {
  const found = inFight ? await campaignToken(campaignId, inFight) : undefined;
  if (found) return found;
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const map = campaign?.currentMapId ? await prisma.map.findFirst({ where: { id: campaign.currentMapId, campaignId }, select: { tokens: true } }) : null;
  return readTokens(map?.tokens ?? []).find((t) => t.characterId === characterId) ?? { id: '', characterId, conditions: [] };
}

type GearTarget = { characterId: string } | { tokenId: string };

/** One use of the row taken under the lock; the DM goes on with an empty one, told so. */
function takeGear(actor: ItemActor, sheet: Sheet, data: ItemUse, spending: boolean): Changed<{ spent: boolean; left: number; warning?: string }> {
  const inventory = inventoryOf(sheet);
  const at = rowAt(inventory, data.itemIndex, data.itemName);
  if (!at.ok) return at;
  const spent = spendGear(inventory, data.itemIndex);
  if (!spent.ok) return actor.role === 'GM' ? { ok: true, inventory: null, spent: false, left: 0, warning: spent.error } : spent;
  return spending ? { ...spent, ...afterUse(sheet, spent.inventory, data.itemIndex), spent: true } : { ok: true, inventory: null, spent: false, left: gearLeft(at.row) };
}

async function useHealersKit(io: Server, actor: ItemActor, character: Character, data: ItemUse, target: GearTarget, spending: boolean): Promise<Outcome<GearAnswer>> {
  const targetId = 'characterId' in target ? target.characterId : null;
  let helped: Character | null = null;
  const outcome = await changeInventory<GearAnswer & { why?: 'noDeathSaves' }>(actor, character, async (sheet, tx) => {
    const taken = takeGear(actor, sheet, data, spending);
    if (!taken.ok) return taken;
    const other = targetId && targetId !== character.id ? await tx.character.findUnique({ where: { id: targetId } }) : null;
    const dying = targetId === character.id ? sheet : other?.gameSystem === 'FIFTH_EDITION' ? sheetOf(other.data) : {};
    const help = healersKitOn(dying);
    if (!help.helps) {
      const left = gearLeft(inventoryOf(sheet)[data.itemIndex]!);
      return { ok: true, inventory: null, item: 'healersKit', done: false, spent: false, left, warning: `${KIT_WHY[help.why]}: nothing was changed`, ...(help.why === 'noDeathSaves' && { why: help.why }) };
    }
    const saved = { deathSaves: help.deathSaves };
    if (other) helped = await tx.character.update({ where: { id: other.id }, data: { data: toJson({ ...dying, ...saved }) } });
    return { ...taken, ...(!other && { sheet: saved }), item: 'healersKit', done: true };
  }, targetId ?? undefined);
  if (!outcome.ok) return outcome;
  const { why, ...answer } = outcome;
  if (!answer.done) {
    if (actor.role === 'GM') return answer;
    // The DM decides what becomes of a creature that makes no death saves, unless it still has hit points.
    const token = why && data.targetTokenId ? await campaignToken(actor.campaignId, data.targetTokenId) : undefined;
    if (token && !((token.hp?.current ?? 0) > 0)) {
      await emitToTokenPeople(io, actor.campaignId, [], 'effect.hook', {
        effect: "Healer's Kit", text: `${character.name} uses a healer's kit on ${token.name}, which makes no death saves. Nothing was changed or spent.`, tokenId: token.id,
      });
    }
    return refuse(KIT_CANNOT_HELP);
  }
  once.acted(answer);
  // Stable: the death save its turn asked for is not made any more.
  const marked = markDeathSaveRolled(actor.campaignId, targetId!);
  if (marked === 'marked' || marked === 'owed') await resendInitiativeState(io, actor.campaignId);
  if (helped) await emitCharacterUpdated(actor.campaignId, helped as Character, { characterId: targetId, userId: actor.userId, tokensChanged: false });
  // A healer's feature: the creature made stable regains 1 hit point besides.
  if (hasKnack(collectModifiers({ sheet: character.data }), 'kitHeals')) await changeCharacterHitPoints(io, actor.campaignId, targetId!, 1);
  return answer;
}

async function drinkAntitoxin(io: Server, actor: ItemActor, character: Character, data: ItemUse, target: GearTarget, spending: boolean): Promise<Outcome<GearAnswer>> {
  const gm = actor.role === 'GM';
  const before = takeGear(actor, sheetOf(character.data), data, false);
  if (!before.ok) return before;
  const told = { item: 'antitoxin' as const, spent: false, left: before.left };
  // A player's own characters drink; another's drinks its own. So nothing is told of a creature the vial does nothing for.
  if (!gm && !('characterId' in target && (await prisma.character.count({ where: { id: target.characterId, ...playedBy(actor.userId) } })))) return refuse('Only your own character can drink it');
  const token = 'tokenId' in target ? await campaignToken(actor.campaignId, target.tokenId) : undefined;
  const drinker = 'characterId' in target ? target.characterId : token?.characterId;
  const own = drinker ? await prisma.character.findFirst({ where: { id: drinker, campaignId: actor.campaignId }, select: { data: true } }) : null;
  const type = token ? creatureTypeOf(token, own?.data) : sheetCreatureType(own?.data);
  if (type && (ANTITOXIN.noBenefit as readonly string[]).includes(type)) return { ok: true, ...told, done: false, warning: `Antitoxin does nothing for ${type === 'undead' ? 'an undead' : 'a construct'}: nothing was changed` };
  return putOnAndTake(io, actor, character, data, target, ANTITOXIN_EFFECT, told, spending);
}

export const POTION_TOO_FAR = 'Stand within 5 feet of the creature to give it the potion';
const NOT_ON_MAP = 'That creature is not on this map';

/**
 * A healing potion drunk, or given to a creature within 5 feet: its action is forItsAction's. The potion is taken first, so
 * the last one heals once, and given back where it then could not be rolled or given. A player is told what the dice gave and
 * never what became of another's creature (dead, no hit points kept): that is the DM's and its player's to hear.
 */
async function givePotion(io: Server, actor: ItemActor, character: Character, data: ItemUse, expression: string, target: GearTarget, spending: boolean, tokenId: string | undefined, asker?: Asker): Promise<Outcome<GearAnswer>> {
  const gm = actor.role === 'GM';
  const before = takeGear(actor, sheetOf(character.data), data, false);
  if (!before.ok) return before;
  const drinker = 'characterId' in target ? target.characterId : null;
  let token: Awaited<ReturnType<typeof campaignToken>>;
  let far: string | null = null;
  if (data.targetTokenId && drinker !== character.id) {
    const here = await onCurrentMap(actor.campaignId, character.id, tokenId);
    const near = here?.tokens.find((t) => t.id === data.targetTokenId);
    token = near ?? (await campaignToken(actor.campaignId, data.targetTokenId));
    if (!token || token.type === 'object') return refuse(NOT_ON_MAP);
    far = !here ? GEAR_NEEDS_TOKEN : !near ? NOT_ON_MAP : tokenDistanceFt(here.own, near, here.map as unknown as ContextMap) > 5 ? POTION_TOO_FAR : null;
    if (far && !gm) return refuse(far);
  }
  const name = data.itemName!;
  if (data.typed) {
    const throws = damageThrows({ expression }, false);
    const [low, high] = throws?.reduce(([l, h], t) => [l + t.low + t.flat, h + t.high + t.flat], [0, 0]) ?? [-Infinity, Infinity];
    if (data.typed.total < low || data.typed.total > high) return refuse(`${name} gives ${low} to ${high}`);
  }

  const row = inventoryOf(sheetOf(character.data))[data.itemIndex]!;
  const taken = await changeInventory<{ spent: boolean; left: number; warning?: string }>(actor, character, (sheet) => takeGear(actor, sheet, data, spending));
  if (!taken.ok) return taken;
  const giveBack = async () => { if (taken.spent) await giveThrownBack(actor, { characterId: character.id, row }); };
  const hidden = token?.visible === false;
  const secret = gm && (hidden || !(await sheetReadByAll(actor.campaignId, character)));
  let total = 0;
  let healed: number | null = null;
  try {
    const rolled = await rollForMember(io, actor, {
      expression: data.typed ? typedExpression(data.typed) : expression, kind: 'heal', label: name, purpose: `${name}: healing${data.typed ? typedWords(data.typed) : ''}`,
      characterName: character.name, sheetId: character.id, ...(secret && { secret: true }),
    }, asker);
    if (!rolled.ok) {
      await giveBack();
      return refuse(rolled.error);
    }
    total = Math.max(0, rolled.roll.result);
    if (drinker) {
      const got = await changeCharacterHitPoints(io, actor.campaignId, drinker, total, undefined, undefined, false, async (_tx, { gained, told }) => { healed = gm ? gained : told; });
      const dead = got && got.dead ? await prisma.character.findUnique({ where: { id: drinker }, select: { id: true, userId: true } }) : null;
      if (dead) await say(io, actor.campaignId, dead, 'Healing', DEAD_HEALS_NOTHING, hidden);
      // Another potion may still work in who drank it, given it or not (the table rule `potionMixing`).
      const drank = got && !got.dead ? await prisma.character.findUnique({ where: { id: drinker } }) : null;
      if (drank) await potionDrunk(io, actor, drank, { characterId: drank.id, itemName: name });
    } else await healToken(io, actor.campaignId, data.targetTokenId!, total, async (_tx, gained) => { healed = gained; });
  } catch (error) {
    if (healed === null) {
      await giveBack();
      throw error;
    }
    // The hit points are written: what failed after them is no reason to use a second potion.
    logger.error('a potion healed, and something failed after it', { err: error, campaignId: actor.campaignId });
  }
  once.acted({ ok: true, item: 'healingPotion', done: true, spent: taken.spent, left: taken.left, rolled: total });
  if (healed === null) await tellGms(actor.campaignId, name, `${name}: ${token ? tokenDisplayName(token) : character.name} regains ${total} hit points. Apply it by hand.`, token?.id);
  const knows = gm || (drinker ? (await prisma.character.count({ where: { id: drinker, ...playedBy(actor.userId) } })) > 0 : !!token && playsToken(actor.userId, token));
  const said = [far, taken.warning].filter(Boolean).join('. ');
  return { ok: true, item: 'healingPotion', done: true, spent: taken.spent, left: taken.left, rolled: total, ...(knows && healed !== null && { healed }), ...(said && { warning: said }) };
}

/** The gear's effect put on, then its piece taken. */
async function putOnAndTake(io: Server, actor: ItemActor, character: Character, data: ItemUse, target: GearTarget, effect: Effect, told: Omit<GearAnswer, 'done'>, spending: boolean, /** Who puts the effect on and takes it off again; the piece is always `actor`'s to take. */ by: ItemActor = actor, hidden = false): Promise<Outcome<GearAnswer>> {
  const applied = await applyEffect(io, by, { targets: [target], effect, sourceCharacterId: character.id, ...(hidden && { hidden }) });
  if (!applied.ok) return applied;
  // The same request again (a double tap): its effect stands, no second vial is spent.
  if (applied.created.length === 0) return { ok: true, ...told, done: true };
  once.acted({ ok: true, ...told, done: true });
  const taken = await changeInventory<Omit<GearAnswer, 'item' | 'done'>>(actor, character, (sheet) => takeGear(actor, sheet, data, spending));
  if (taken.ok) return { ...taken, item: told.item, done: true };
  // The last vial went elsewhere meanwhile: what it did goes too.
  for (const id of applied.created) await endEffect(io, by, id);
  return taken;
}

/** Coat a weapon or ammunition of the same inventory with an injury poison: one dose (its action: forItsAction). */
async function coatWeapon(io: Server, actor: ItemActor, character: Character, data: ItemUse, spending: boolean): Promise<Outcome<GearAnswer>> {
  const sheet = sheetOf(character.data);
  const before = takeGear(actor, sheet, data, false);
  if (!before.ok) return before;
  const row = inventoryOf(sheet).find((r) => r.name === data.weapon && quantityOf(r) > 0);
  if (!row) return refuse(`${data.weapon} is not in the inventory`);
  const gated = actor.role === 'GM' ? null : gateRefusal(sheet, inventoryOf(sheet)[data.itemIndex]!);
  if (gated) return refuse(gated);
  const coat = coatEffect(inventoryOf(sheet)[data.itemIndex]!, row, (rowWeaponStats(row) ?? srdWeaponByName(row.name))?.damageType);
  if (!coat.ok) return coat;
  // What is on the blade of a creature whose sheet the players do not read is the DM's to know, until it hits.
  const hidden = actor.role === 'GM' && !(await sheetReadByAll(actor.campaignId, character));
  return putOnAndTake(io, actor, character, data, { characterId: character.id }, coat.effect, { item: 'poison', spent: false, left: before.left }, spending, actor, hidden);
}

// ── Gear used in play: the hunting trap, restraints, the climber's kit ──

export const GEAR_NEEDS_TOKEN = 'Your creature is not on this map';
export const BIND_TOO_FAR = 'Stand within 5 feet of the creature to bind it';
export const BIND_NOT_HELD = 'It must be grappled or helpless first, or ask the DM to bind it';
export const BIND_TOO_LARGE = 'Manacles bind a Small or Medium creature';
const HELPLESS = ['grappled', 'incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

/** The current map with the token the character has on it. */
async function onCurrentMap(campaignId: string, characterId: string, inFight: string | undefined) {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true, gameSystem: true } });
  const map = campaign?.currentMapId ? await prisma.map.findFirst({ where: { id: campaign.currentMapId, campaignId }, select: { ...GRID_FRAME_SELECT, id: true, feetPerSquare: true, tokens: true } }) : null;
  if (!map) return null;
  const tokens = readTokens(map.tokens);
  const own = tokens.find((t) => t.id === inFight) ?? tokens.find((t) => t.characterId === characterId);
  return own ? { map, tokens, own } : null;
}

/**
 * The trap set on the user's square as a trigger (services/areaTriggers.ts), so whoever moves onto it saves, is hurt and
 * is held as a trap's card says; a creature bound until it gets free; or the user anchored. Its action
 * is forItsAction's. The climber's kit is not used up.
 */
async function useInPlay(io: Server, actor: ItemActor, character: Character, data: ItemUse, gear: Exclude<UsedGear, 'healersKit' | 'antitoxin' | 'poison'>, spending: boolean, tokenId: string | undefined): Promise<Outcome<GearAnswer>> {
  const uses = gear !== 'climbersKit' && gear !== 'hoodedLantern' && spending;
  const before = takeGear(actor, sheetOf(character.data), data, false);
  if (!before.ok) return before;
  if (!isRestraint(gear) && data.targetTokenId) return refuse(`${data.itemName} is used on your own creature`);
  if (isRestraint(gear) && !data.targetTokenId) return refuse('Choose the creature to bind');
  const here = await onCurrentMap(actor.campaignId, character.id, tokenId);
  if (gear !== 'climbersKit' && !here) return refuse(GEAR_NEEDS_TOKEN);
  if (gear === 'hoodedLantern' && !data.light) return refuse('Say whether it burns, its hood is down or it is out');

  // Whom a restraint goes on: checked before anything is spent, on what this member is sent of the creature alone.
  let bound: GearTarget | null = null;
  let tooLarge: string | undefined;
  if (isRestraint(gear)) {
    const found = await resolveTargets(actor, [{ tokenId: data.targetTokenId! }], 'sent');
    if (!found.ok) return found;
    bound = found.targets[0]!;
    const target = here!.tokens.find((t) => t.id === data.targetTokenId);
    if (!target || target.type === 'object') return refuse(NOT_ON_MAP);
    if (gear === 'manacles' && (target.size?.width ?? 1) > 1) tooLarge = BIND_TOO_LARGE;
    if (actor.role !== 'GM') {
      if (tooLarge) return refuse(tooLarge);
      if (tokenDistanceFt(here!.own, target, here!.map as unknown as ContextMap) > 5) return refuse(BIND_TOO_FAR);
      const secret = new Set((target.hiddenConditions ?? []).map((c) => c.toLowerCase()));
      const held = (target.conditions ?? []).some((c) => typeof c === 'string' && !secret.has(c.toLowerCase()) && HELPLESS.includes(c.toLowerCase()));
      if (!held && !playsToken(actor.userId, target)) return refuse(BIND_NOT_HELD);
    }
  }

  const told = { item: gear, spent: false, left: before.left };
  // The rules' own hand puts it on: a player may not put effects on others themselves.
  const byRules: ItemActor = { ...actor, role: 'GM' };
  const done = gear === 'huntingTrap'
    ? await setTrap(actor, byRules, character, data, here!, told, uses)
    : gear === 'hoodedLantern' ? await setLight(io, actor, character, here!, { name: data.itemName!, mode: data.light!, light: (feet) => lanternLight(data.light!, feet) }, told)
      : await putOnAndTake(io, actor, character, data, bound ?? { characterId: character.id }, isRestraint(gear) ? restraintEffect(gear) : CLIMBERS_KIT_EFFECT, told, uses, byRules);
  const said = done.ok ? [tooLarge, done.warning].filter(Boolean) : [];
  return said.length > 0 ? { ...done, warning: said.join('. ') } as typeof done : done;
}

export const OTHER_LIGHT = 'Your token carries another light: the DM takes it off first';

/** The gear a light is set for. `burns`: the word it goes by while it burns, where the gear is used up by it. */
interface LightSet { name: string; mode: LanternMode; light: (feetPerSquare: number) => ReturnType<typeof lanternLight>; burns?: string }

/** The word the light a character's gear set goes by. */
export const gearLightOn = (token: Parameters<typeof litFromGear>[0], feetPerSquare: number) =>
  (token.light && litFromGear(token) ? gearLightNamed(token.metadata?.gearLight) ?? carriedGearLight(token.light, feetPerSquare) : null);

/**
 * The gear's light on the token of who holds it; what each player then sees is the map's rules' to say. It writes over
 * and puts out only a light the character's gear set itself, kept as `metadata.lantern`: another that burns (the DM's, a
 * spell's) stays as it is, and one that is out gives way when the gear is lit. A torch, candle or lamp puts out no other's light.
 */
async function setLight(io: Server, actor: ItemActor, character: Character, here: NonNullable<Awaited<ReturnType<typeof onCurrentMap>>>, { name, mode, light: lightOf, burns }: LightSet, told: Omit<GearAnswer, 'done'>): Promise<Outcome<GearAnswer>> {
  const outcome = await withMapsLocked([here.map.id], async (tx): Promise<{ refused: string } | { changed: boolean }> => {
    const map = await tx.map.findUnique({ where: { id: here.map.id }, select: { tokens: true } });
    const tokens = readTokens(map?.tokens);
    const own = tokens.find((t) => t.id === here.own.id);
    if (!own) return { refused: GEAR_NEEDS_TOKEN };
    const held = own.light;
    if (held?.enabled && !litFromGear(own)) return { refused: OTHER_LIGHT };
    if (burns) {
      const lit = !!held?.enabled && gearLightOn(own, here.map.feetPerSquare)?.label === burns;
      if (mode === 'out' && !lit) return { refused: `${name} is not lit` };
      if (mode === 'lit' && lit) return { changed: false };
    }
    // Nothing of its own to put out.
    if (mode === 'out' && !(held && litFromGear(own))) return { changed: true };
    const light = lightOf(here.map.feetPerSquare);
    const next = tokens.map((t) => (t.id === own.id ? withGearLight(t, light, burns ?? 'Lantern') : t));
    await tx.map.update({ where: { id: here.map.id }, data: { tokens: toJson(next) } });
    return { changed: true };
  });
  if ('refused' in outcome) return refuse(outcome.refused);
  if (!outcome.changed) return { ok: true, ...told, done: false, warning: `${name} burns already` };
  once.acted({ ok: true, ...told, done: true });
  await emitTokensChanged(io, actor.campaignId, character);
  resendSightAfterChange(io, actor.campaignId, here.map.id);
  return { ok: true, ...told, done: true };
}

const NO_OIL = 'No oil left for the lamp';
const isOil = (row: UseRow) => thrownFlaskOf(row.name) === 'oil' && quantityOf(row) > 0;

/** A torch, candle or lamp lit or put out. Nothing is used up yet: it burns as time passes, and takeBurned takes it once it is burned down. */
async function useBurning(io: Server, actor: ItemActor, character: Character, data: ItemUse, gear: BurningGear, tokenId: string | undefined): Promise<Outcome<GearAnswer>> {
  const name = data.itemName!;
  if (data.targetTokenId) return refuse(`${name} is used on your own creature`);
  if (!data.light) return refuse('Say whether it burns or is out');
  if (data.light === 'hooded') return refuse(`${name} has no hood: light it or put it out`);
  const sheet = sheetOf(character.data);
  const lit = data.light === 'lit';
  const before = lit ? takeGear(actor, sheet, data, false) : { ok: true as const, left: gearLeft(inventoryOf(sheet)[data.itemIndex]!), warning: undefined };
  if (!before.ok) return before;
  const dry = lit && gear === 'lamp' && !inventoryOf(sheet).some(isOil) ? NO_OIL : null;
  if (dry && actor.role !== 'GM') return refuse(dry);
  const here = await onCurrentMap(actor.campaignId, character.id, tokenId);
  if (!here) return refuse(GEAR_NEEDS_TOKEN);
  const set = await setLight(io, actor, character, here, { name, mode: data.light, light: (feet) => burningLight(gear, lit, feet), burns: BURNING_GEAR[gear] }, { item: gear, spent: false, left: before.left });
  return withSaid(set, [before.warning, dry]);
}

const litMaps = (campaignId: string, characterId: string) =>
  prisma.map.findMany({ where: { campaignId, tokens: { array_contains: [{ characterId, light: { enabled: true } }] } }, select: { id: true } });

/** Put out the lights this character's gear set, those of `which` name, on every map of the campaign; the names put out. */
export async function putOutGear(campaignId: string, characterId: string, which: (label: string) => boolean = () => true): Promise<string[]> {
  const ids = (await litMaps(campaignId, characterId)).map((m) => m.id);
  if (ids.length === 0) return [];
  const { out, changed } = await withMapsLocked(ids, async (tx) => {
    const out = new Set<string>();
    const changed: string[] = [];
    for (const map of await tx.map.findMany({ where: { id: { in: ids } }, select: { id: true, tokens: true, feetPerSquare: true } })) {
      let any = false;
      const tokens = readTokens(map.tokens).map((t) => {
        const label = t.characterId === characterId && t.light?.enabled ? gearLightOn(t, map.feetPerSquare)?.label : undefined;
        if (!label || !which(label)) return t;
        any = true;
        out.add(label);
        return withGearLight(t, { ...t.light!, enabled: false }, label);
      });
      if (!any) continue;
      changed.push(map.id);
      await tx.map.update({ where: { id: map.id }, data: { tokens: toJson(tokens) } });
    }
    return { out: [...out], changed };
  });
  await afterMaps(campaignId, changed);
  for (const id of changed) resendSightAfterChange(getSocketInstance(), campaignId, id);
  return out;
}

/** `item.use` with `light: 'out'` and no row: what the character's gear lit is put out, whether the gear is still there or not. */
async function putOutHeld(actor: ItemActor, character: Character): Promise<Outcome<GearAnswer>> {
  const able = await ableToUse(actor, character);
  if (!able.ok) return able;
  const [label] = await putOutGear(actor.campaignId, character.id);
  if (!label) return refuse('No light of your gear burns');
  return withSaid({ ok: true, item: burningGearOf({ name: label }) ?? 'hoodedLantern', done: true, spent: false, left: 0 }, [able.surprised, able.unable]);
}

/** The light of gear that is no longer in the inventory (given away, dropped, sold) goes out with it. */
async function putOutLost(campaignId: string, characterId: string): Promise<void> {
  if ((await litMaps(campaignId, characterId)).length === 0) return;
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { data: true } });
  if (!character) return;
  const rows = inventoryOf(sheetOf(character.data)).filter((row) => quantityOf(row) > 0);
  await putOutGear(campaignId, characterId, (label) => {
    const gear = burningGearOf({ name: label });
    return !rows.some((row) => (gear ? burningGearOf(row) === gear : usedGearOf(row) === 'hoodedLantern'));
  });
}

let unhook: (() => void) | null = null;

/** Once per process (websocket/events.ts). */
export function registerGearLightHooks(): void {
  if (unhook) return;
  unhook = onCharacterUpdated(({ campaignId, characterId, gameSystem }) => {
    if (gameSystem === 'FIFTH_EDITION') void bestEffort('gear.lights', () => putOutLost(campaignId, characterId));
  });
}

/**
 * What has burned down leaves the inventory: the torch or candle itself, a flask of oil for a lamp. Answers what is left to do
 * by hand, where the campaign counts by hand (its `ammoCharges`); null where nothing is, as for a lantern.
 */
export async function takeBurned(campaignId: string, character: Character, label: string): Promise<string | null> {
  const gear = burningGearOf({ name: label });
  if (!gear) return null;
  if (!spends(await ammoChargesMode(campaignId), undefined)) return `Take ${gear === 'lamp' ? 'a flask of oil' : 'it'} off the inventory by hand.`;
  await changeInventory<object>({ campaignId, userId: character.userId, role: 'GM' }, character, (sheet) => {
    const inventory = inventoryOf(sheet);
    const index = inventory.findIndex((row) => (gear === 'lamp' ? isOil(row) : burningGearOf(row) === gear && quantityOf(row) > 0));
    return index < 0 ? { ok: true, inventory: null } : { ok: true, ...afterUse(sheet, useUpOne(inventory, index), index) };
  });
  return null;
}

/** The hunting trap on the square the user stands on: the trap's numbers, shown to the players, gone once it has shut. */
async function setTrap(actor: ItemActor, byRules: ItemActor, character: Character, data: ItemUse, here: NonNullable<Awaited<ReturnType<typeof onCurrentMap>>>, told: Omit<GearAnswer, 'done'>, spending: boolean): Promise<Outcome<GearAnswer>> {
  const centre = tokenCentre(here.own, here.map);
  const area = NewAreaSchema.parse({
    shape: 'cube', sizeFt: 5, angle: 0, anchorX: centre.x, anchorY: centre.y, label: 'Hunting Trap', kind: 'trigger', onceOnly: true, hiddenFromPlayers: false,
    saveAbility: HUNTING_TRAP.save.ability, saveDc: HUNTING_TRAP.save.dc, damage: HUNTING_TRAP.damage.dice, damageType: HUNTING_TRAP.damage.type, damageOnSave: 'none',
    condition: 'grappled', conditionLasts: 'removed', escapeAbility: HUNTING_TRAP.free.ability, escapeDc: HUNTING_TRAP.free.dc,
  });
  const placed = await addArea(byRules, here.map.id, area);
  if (!placed.ok) return refuse(placed.error);
  once.acted({ ok: true, ...told, done: true });
  const taken = await changeInventory<Omit<GearAnswer, 'item' | 'done'>>(actor, character, (sheet) => takeGear(actor, sheet, data, spending));
  if (taken.ok) return { ...taken, item: told.item, done: true };
  // The last trap went elsewhere meanwhile: the one set goes too.
  await removeArea(byRules, here.map.id, placed.id!);
  return taken;
}
