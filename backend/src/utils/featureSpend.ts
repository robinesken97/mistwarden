// Added for Mistwarden on 2026-12-12.
/**
 * What the server spends from a 5E sheet for a feature's building blocks
 * (rules/fifthEdition.ts): a die granted to the character (`grantedDice`),
 * a die one character's feature grants another, and a use of a feature that
 * rolls an extra d20.
 *
 * Every spend follows the foretold rolls' pattern (utils/foretold.ts): who may
 * is checked first, and the change is made under the row's lock on the sheet
 * read afresh, in the caller's transaction, so a value the sheet does not
 * hold is refused, two requests for a value held once spend it once, and a
 * step that fails after it (storing the roll) leaves the sheet as it was.
 */

import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { inspirationCount } from '../validators/game-systems/fifthEdition.schema';
import { toJson } from './prisma-json';
import { ownerStillIn } from './characterCampaign';
import { collectSheetFeatures, readFeatureUses, usesNotBegun, type FeatureEntry } from './featureEntries';
import { addGrantedDie, costAmount, costPayerNames, dieActionFor, dieActionFlat, dieActionSides, dieRollsNone, grantDieSides, grantedDieFits, readGrantedDice, REROLL_ROLL_KINDS, sameGrantedDie, spendGrantedDie, type DieAction, type FeatureCost, type GrantedDie } from './rules/fifthEdition';
import { grantExtras, dieCostAfter, namedCostAfter, namedCostBack, spellDie } from './rules/effects/dice';
import { collectModifiers } from './rules/effects/evaluate';
import { heldEffectsOn } from './sheetConditions';
import { innateSpells } from './rules/effects/innate';
import type { AutomationMode } from './rules/hitPoints';
import { playsSheet } from './standIns';

export type Refusal = { ok: false; status: 400 | 404; error: string };
export type Spent = { ok: true; character: Character } | Refusal;

const notHere: Refusal = { ok: false, status: 404, error: 'Character not found' };
const refused = (error: string): Refusal => ({ ok: false, status: 400, error });

/** Who acts at a table: the campaign, the user and their role in it. */
export interface TableMember {
  campaignId: string;
  userId: string;
  role: string | undefined;
}

/**
 * Why `member` may not spend from character `characterId` at their table, or
 * null: its owner or the campaign's GM, never a spectator, a character of this
 * campaign whose owner is still in it, a 5E sheet. A character of another
 * table is answered as if it were not there.
 */
export async function spendRefusal(member: TableMember, characterId: string, what: string): Promise<Refusal | null> {
  const found = await prisma.character.findUnique({ where: { id: characterId }, select: { userId: true, campaignId: true, gameSystem: true } });
  if (!found || found.campaignId !== member.campaignId || !(await ownerStillIn(found.userId, member.campaignId))) return notHere;
  if (member.role === 'SPECTATOR' || (!playsSheet(member.userId, { id: characterId, userId: found.userId }) && member.role !== 'GM')) return refused(`You may spend ${what} of your own character only`);
  if (found.gameSystem !== 'FIFTH_EDITION') return refused(`${what[0].toUpperCase()}${what.slice(1)} are for 5E characters only`);
  return null;
}

/** The character's features as the sheet lists them, for the rules that read them (rerolls); none for a character not found. */
export async function featuresOf(characterId: string): Promise<FeatureEntry[]> {
  const found = await prisma.character.findUnique({ where: { id: characterId }, select: { data: true, gameSystem: true } });
  return found?.gameSystem === 'FIFTH_EDITION' ? collectSheetFeatures(found.data) : [];
}

/** Locks the rows (in id order, so two requests over the same pair cannot wait on each other) and reads them afresh. */
export async function lockAndRead(tx: Prisma.TransactionClient, ids: string[]): Promise<Map<string, Character>> {
  const sorted = [...new Set(ids)].sort();
  for (const id of sorted) await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${id} FOR UPDATE`;
  const rows = await tx.character.findMany({ where: { id: { in: sorted } } });
  return new Map(rows.map((row) => [row.id, row]));
}

const sheetOf = (character: Character): Record<string, unknown> =>
  character.data && typeof character.data === 'object' && !Array.isArray(character.data) ? (character.data as Record<string, unknown>) : {};

/**
 * Takes the granted die `die` at `index` off the character's sheet, under the
 * row's lock: refused when the sheet no longer holds that very die there
 * (spent in another tab, or never granted), or when it names the rolls it
 * fits (a cantrip's die) and `kind`, the roll's, is not one (left out: it is
 * given up, not rolled) or when the sheet holds another number of like dice
 * than `copies`, the number the caller saw. Runs in the
 * caller's transaction; the caller has checked who may (spendRefusal).
 */
export async function takeGrantedDie(tx: Prisma.TransactionClient, characterId: string, index: number, die: GrantedDie, kind?: string | null, copies?: number): Promise<Spent> {
  const fresh = (await lockAndRead(tx, [characterId])).get(characterId);
  if (!fresh) return notHere;
  const sheet = sheetOf(fresh);
  const held = readGrantedDice(sheet);
  if (kind !== undefined && held[index] && !grantedDieFits(held[index], kind)) return refused(`The ${held[index].featureName} die is not for this roll`);
  // Two like dice are one die to `spendGrantedDie`: a drop sent twice from one view must not take both.
  if (copies !== undefined && held.filter((d) => sameGrantedDie(d, die)).length !== copies) return refused('That die was already removed.');
  const spent = spendGrantedDie(held, index, die);
  if ('problem' in spent) return refused(spent.problem);
  const { grantedDice: _old, ...rest } = sheet;
  const data = spent.dice.length ? { ...rest, grantedDice: spent.dice } : rest;
  return { ok: true, character: await tx.character.update({ where: { id: characterId }, data: { data: toJson(data) } }) };
}

/**
 * The sheet's features with feature `index` changed by `change`, written back
 * as the sheet's editor writes them (featuresAndTraits, `features` folded in),
 * or a refusal when that feature is no longer there by `name`.
 */
function withFeature(sheet: Record<string, unknown>, index: number, name: string, change: (entry: FeatureEntry) => FeatureEntry | string): Record<string, unknown> | string {
  const features = collectSheetFeatures(sheet);
  if (features[index]?.name !== name) return `The features changed meanwhile: ${name} is no longer there`;
  const changed = change(features[index]);
  if (typeof changed === 'string') return changed;
  const { features: _templates, ...rest } = sheet;
  return { ...rest, featuresAndTraits: features.map((f, i) => (i === index ? changed : f)) };
}

/** One use of `entry` ticked off, or why not: it has no count of uses, or none is left. */
export function oneUseSpent(entry: FeatureEntry): FeatureEntry | string {
  const uses = readFeatureUses(entry.uses);
  if (!uses) return `${entry.name} has no count of uses`;
  if (uses.used >= uses.max) return `No uses of ${entry.name} left`;
  return { ...entry, uses: { ...uses, used: uses.used + 1 } };
}

/** Spends one of the feature's own uses, under the row's lock: refused where the feature is not there by that name, or has none left. The caller has checked who may. */
export async function takeOwnUse(tx: Prisma.TransactionClient, characterId: string, index: number, name: string): Promise<Spent> {
  const fresh = (await lockAndRead(tx, [characterId])).get(characterId);
  if (!fresh) return notHere;
  const data = withFeature(sheetOf(fresh), index, name, oneUseSpent);
  if (typeof data === 'string') return refused(data);
  return { ok: true, character: await tx.character.update({ where: { id: characterId }, data: { data: toJson(data) } }) };
}

/**
 * Spends one use of feature `index` (`name`) that rolls an extra d20 for a
 * roll of `kind`, under the row's lock: refused when the feature is not
 * there by that name, has no such rule for that roll, or has no use left.
 */
export async function takeExtraD20Use(tx: Prisma.TransactionClient, characterId: string, index: number, name: string, kind: string | null): Promise<Spent> {
  const fresh = (await lockAndRead(tx, [characterId])).get(characterId);
  if (!fresh) return notHere;
  const data = withFeature(sheetOf(fresh), index, name, (entry) => {
    if (entry.reroll?.type !== 'extraD20' || !entry.reroll.on.includes(kind as never)) return `${entry.name} rolls no extra d20 for this roll`;
    return oneUseSpent(entry);
  });
  if (typeof data === 'string') return refused(data);
  return { ok: true, character: await tx.character.update({ where: { id: characterId }, data: { data: toJson(data) } }) };
}

/**
 * Spends what a feature costs from the feature that pays for it (its pool, else its uses), under the row's lock and read
 * afresh: refused where that one is not on the sheet, counts nothing or has too little left. The caller has checked who may.
 */
export async function takeNamedCost(tx: Prisma.TransactionClient, characterId: string, cost: FeatureCost): Promise<Refusal | (Extract<Spent, { ok: true }> & { spent: { from: string; amount: number } })> {
  const fresh = (await lockAndRead(tx, [characterId])).get(characterId);
  if (!fresh) return notHere;
  const sheet = sheetOf(fresh);
  const charged = namedCostAfter(collectSheetFeatures(sheet), costPayerNames(cost), costAmount(cost, sheet), sheet);
  if ('problem' in charged) return refused(charged.problem);
  return { ok: true, character: await tx.character.update({ where: { id: characterId }, data: { data: toJson(withFeatures(sheet, charged.features)) } }), spent: charged.spent };
}

/** Gives `amount` back to the feature `name` it was taken from (takeNamedCost), under the row's lock; null for a character that is gone. The caller has checked who may. */
export async function giveNamedCostBack(tx: Prisma.TransactionClient, characterId: string, name: string, amount: number): Promise<Character | null> {
  const fresh = (await lockAndRead(tx, [characterId])).get(characterId);
  if (!fresh) return null;
  const sheet = sheetOf(fresh);
  return tx.character.update({ where: { id: characterId }, data: { data: toJson(withFeatures(sheet, namedCostBack(collectSheetFeatures(sheet), name, amount))) } });
}

/** Campaign.automation.slotsOnCast; `auto` where the campaign never set it (as the frontend's slotsOnCastMode). */
export function slotsOnCastMode(automation: unknown): AutomationMode {
  const mode = (automation as { slotsOnCast?: unknown } | null | undefined)?.slotsOnCast;
  return mode === 'suggest' || mode === 'manual' ? mode : 'auto';
}

type SlotCount = { total: number; expended: number };
const slotCount = (raw: unknown): SlotCount | undefined => {
  const slot = raw as Partial<SlotCount> | null | undefined;
  return slot && Number.isFinite(slot.total) && Number.isFinite(slot.expended) ? { total: slot.total!, expended: slot.expended! } : undefined;
};
const hasRoom = (slot: SlotCount | undefined) => !!slot && slot.total - slot.expended > 0;

/**
 * The sheet's spellcasting with one slot of `level` spent, as the sheet's own cast spends it (frontend sheetMechanics.ts
 * sheetAfterCast): the pact slots first where they are of that level and one is left, else the level's slot. Null where neither has one.
 */
export function spellcastingAfterSlot(data: unknown, level: number): Record<string, unknown> | null {
  const spellcasting = ((data as { spellcasting?: unknown } | null | undefined)?.spellcasting ?? {}) as { slots?: Record<string, unknown>; pactSlots?: Record<string, unknown> };
  const pact = slotCount(spellcasting.pactSlots);
  const own = slotCount(spellcasting.slots?.[String(level)]);
  if (spellcasting.pactSlots?.level === level && hasRoom(pact)) return { ...spellcasting, pactSlots: { ...spellcasting.pactSlots, expended: pact!.expended + 1 } };
  if (hasRoom(own)) return { ...spellcasting, slots: { ...spellcasting.slots, [String(level)]: { ...(spellcasting.slots![String(level)] as object), expended: own!.expended + 1 } } };
  return null;
}

/** Spends that slot under the row's lock and read afresh. Refused "No level N slot left" when there is none. The caller has checked who may. */
export async function takeSpellSlot(tx: Prisma.TransactionClient, characterId: string, level: number): Promise<Spent> {
  const fresh = (await lockAndRead(tx, [characterId])).get(characterId);
  if (!fresh) return notHere;
  const sheet = sheetOf(fresh);
  const next = spellcastingAfterSlot(sheet, level);
  if (!next) return refused(`No level ${level} slot left`);
  return { ok: true, character: await tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...sheet, spellcasting: next }) } }) };
}

/**
 * One cast of a spell a feature gives (rules/effects/innate.ts `key`), as the sheet's own cast spends it (frontend
 * sheetAfterSpend): its use or its cost, and the warlock slot it takes. A refusal after the use must roll the caller's
 * transaction back.
 */
export async function takeInnate(tx: Prisma.TransactionClient, characterId: string, key: string): Promise<Spent> {
  const fresh = (await lockAndRead(tx, [characterId])).get(characterId);
  if (!fresh) return notHere;
  const sheet = sheetOf(fresh);
  const spell = innateSpells(sheet).find((s) => s.key === key);
  if (!spell?.uses) return refused('This spell is no longer given by a feature. Open the sheet again.');
  let settled: Spent;
  if (spell.cost) settled = await takeNamedCost(tx, characterId, { from: spell.cost.names, amount: spell.cost.amount });
  else if (spell.uses.used >= spell.uses.max) return refused(`The free use of ${spell.spell ?? spell.source} is spent.`);
  else {
    const spellcasting = (sheet.spellcasting ?? {}) as { innate?: Array<{ key: string }> };
    const rows = spellcasting.innate ?? [];
    const innate = [...rows.filter((r) => r.key !== key), { ...rows.find((r) => r.key === key), key, used: spell.uses.used + 1 }];
    settled = { ok: true, character: await tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...sheet, spellcasting: { ...spellcasting, innate } }) } }) };
  }
  if (!settled.ok || !spell.pactSlot) return settled;
  if (spell.pactSlot !== 'pact') return takeSpellSlot(tx, characterId, spell.pactSlot);
  // The pact slot alone, as the sheet's own cast: a level slot of the same level is not what the feature takes.
  const now = sheetOf(settled.character);
  const spellcasting = (now.spellcasting ?? {}) as { pactSlots?: Record<string, unknown> };
  const pact = slotCount(spellcasting.pactSlots);
  if (!hasRoom(pact)) return refused('No pact slot left');
  const data = { ...now, spellcasting: { ...spellcasting, pactSlots: { ...spellcasting.pactSlots, expended: pact!.expended + 1 } } };
  return { ok: true, character: await tx.character.update({ where: { id: characterId }, data: { data: toJson(data) } }) };
}

/** The sheet's features written back as the editor writes them (featuresAndTraits, `features` folded in). */
export function withFeatures(sheet: Record<string, unknown>, features: FeatureEntry[]): Record<string, unknown> {
  const { features: _templates, ...rest } = sheet;
  return { ...rest, featuresAndTraits: features };
}

/**
 * The dice action of feature `index` (`name`) on character `characterId`'s
 * sheet, as it reads now, with the die it rolls or the number it adds with `picks` of it: for the roll to build its
 * expression before it spends. A refusal in words when the feature is not
 * there by that name, has no such action, or the action does not fit a roll
 * of `kind`.
 */
export async function dieActionOf(characterId: string, index: number, name: string, kind: string | null, picks = 1): Promise<{ ok: true; action: DieAction; sides: number | undefined; flat: number | undefined } | Refusal> {
  const found = await prisma.character.findUnique({ where: { id: characterId }, select: { data: true } });
  if (!found) return notHere;
  const entry = collectSheetFeatures(found.data)[index];
  if (!entry || entry.name !== name) return refused(`The features changed meanwhile: ${name} is no longer there`);
  if (!entry.die) return refused(`${entry.name} rolls no die`);
  const action = dieActionFor(entry, kind);
  if (!action) return refused(`${entry.name} is not for this roll`);
  const sides = dieActionSides(action, found.data);
  const flat = dieActionFlat(action, found.data);
  if (flat === 0) return refused(`${entry.name} adds nothing now`);
  if (picks > (action.picks ?? 1)) return refused(`${entry.name} adds its number ${action.picks ?? 1} times at most`);
  if (!dieRollsNone(action.do) && sides === undefined && flat === undefined) return refused(`${entry.name} gives no die at this level`);
  return { ok: true, action, sides, flat: flat === undefined ? undefined : flat * picks };
}

/**
 * Pays for the dice action of feature `index` (`name`), under the row's lock:
 * refused when the feature is not there by that name, its action is not the
 * one the roll was built from (`sides`, `flat` and `do` read before), or what pays
 * for it has too little left (rules/effects/dice.ts dieCostAfter).
 */
export async function takeDieCost(tx: Prisma.TransactionClient, characterId: string, index: number, name: string, expected: { do: DieAction['do']; sides: number | undefined; flat?: number }, picks = 1): Promise<Spent> {
  const fresh = (await lockAndRead(tx, [characterId])).get(characterId);
  if (!fresh) return notHere;
  const sheet = sheetOf(fresh);
  const features = collectSheetFeatures(sheet);
  const entry = features[index];
  // The same one the roll was built from: the feature's action, or the other its use buys.
  const action = entry?.die && (entry.die.do === expected.do ? entry.die : entry.die.on.concat(REROLL_ROLL_KINDS).map((kind) => dieActionFor(entry, kind)).find((a) => a?.do === expected.do));
  if (entry?.name !== name || !action) return refused(`The features changed meanwhile: ${name} is no longer there`);
  const flat = dieActionFlat(action, sheet);
  if (action.do !== expected.do || dieActionSides(action, sheet) !== expected.sides || (flat === undefined ? undefined : flat * picks) !== expected.flat) return refused(`${name} changed meanwhile`);
  const charged = dieCostAfter(features, index, sheet, picks);
  if ('problem' in charged) return refused(charged.problem);
  return { ok: true, character: await tx.character.update({ where: { id: characterId }, data: { data: toJson(withFeatures(sheet, charged.features)) } }) };
}

export type Granted = { ok: true; giver: Character; recipient: Character; die: GrantedDie; warning?: string } | Refusal;

/**
 * Character `giverId`'s feature `index` (`name`) grants its die to
 * `recipientId`: one use spent (where it counts uses) and the die added to the
 * recipient's `grantedDice`, both rows locked and read afresh, in one
 * transaction. Refused when the feature is not there by that name, grants no
 * die (or none at the giver's level), has no use left, or the recipient holds
 * a Bardic Inspiration die already or the most granted dice a sheet may; a
 * refusal spends nothing. `from` names the giver on the recipient's sheet
 * (services/sheetHp.ts dieGiverName).
 * The caller has checked who may (grantRefusal).
 */
export async function grantDie(giverId: string, index: number, name: string, recipientId: string, from: string): Promise<Granted> {
  return prisma.$transaction(async (tx): Promise<Granted> => {
    const rows = await lockAndRead(tx, [giverId, recipientId]);
    const giver = rows.get(giverId);
    const recipient = rows.get(recipientId);
    if (!giver || !recipient) return notHere;
    const giverSheet = sheetOf(giver);
    // A state the DM keeps hidden would show in the number.
    const applied = giver.campaignId ? (await heldEffectsOn(tx, giver.campaignId, { characterId: giverId })).filter((h) => !h.hidden).map((h) => h.effect) : [];
    let die: GrantedDie | undefined;
    const giverData = withFeature(giverSheet, index, name, (entry) => {
      const sides = entry.grant && grantDieSides(entry.grant, giverSheet);
      if (!entry.grant) return `${entry.name} grants no die`;
      if (usesNotBegun(entry)) return `${entry.name} has no uses yet`;
      if (!sides) return `${entry.name} grants no die at this level`;
      const { plus, ac } = grantExtras(collectModifiers({ sheet: giverSheet, applied }), entry.name, giverSheet);
      die = { die: sides, from, featureName: entry.name.slice(0, 100), ...(plus > 0 && { plus }), ...(ac && { ac: true as const }) };
      // A feature without a count of uses grants without spending one.
      return entry.uses ? oneUseSpent(entry) : entry;
    });
    if (typeof giverData === 'string') return refused(giverData);
    // The same row when a character grants itself: the die goes onto the sheet just changed.
    const recipientSheet = giverId === recipientId ? giverData : sheetOf(recipient);
    const added = addGrantedDie(readGrantedDice(recipientSheet), die!);
    if ('problem' in added) return refused(added.problem);
    const recipientData = { ...recipientSheet, grantedDice: added.dice };
    if (giverId === recipientId) {
      const both = await tx.character.update({ where: { id: giverId }, data: { data: toJson(recipientData) } });
      return { ok: true, giver: both, recipient: both, die: die!, ...(added.warning && { warning: added.warning }) };
    }
    const updatedGiver = await tx.character.update({ where: { id: giverId }, data: { data: toJson(giverData) } });
    const updatedRecipient = await tx.character.update({ where: { id: recipientId }, data: { data: toJson(recipientData) } });
    return { ok: true, giver: updatedGiver, recipient: updatedRecipient, die: die!, ...(added.warning && { warning: added.warning }) };
  });
}

/**
 * Why `member` may not grant a die from `giverId` to `recipientId`, or null:
 * the giver is their own character (or the GM's to act for), and the
 * recipient a 5E character of the same campaign, whoever owns it.
 */
export async function grantRefusal(member: TableMember, giverId: string, recipientId: string): Promise<Refusal | null> {
  const giverRefused = await spendRefusal(member, giverId, 'granted dice');
  if (giverRefused) return giverRefused;
  const recipient = await prisma.character.findUnique({ where: { id: recipientId }, select: { userId: true, campaignId: true, gameSystem: true } });
  if (!recipient || recipient.campaignId !== member.campaignId || !(await ownerStillIn(recipient.userId, member.campaignId))) return notHere;
  if (recipient.gameSystem !== 'FIFTH_EDITION') return refused('Granted dice are for 5E characters only');
  return null;
}

/**
 * Character `giverId` casts one of the SRD cantrips that give a die (rules/effects/dice.ts SRD_SPELL_DICE: Guidance,
 * Resistance) on `recipientId`: the die added to the recipient's `grantedDice`, naming the rolls it fits. Nothing is
 * spent (a cantrip), and the spell's own duration is the table's to keep. Refused when the giver does not know
 * the cantrip, or the recipient holds the most granted dice a sheet may. Both rows locked and read afresh.
 * The caller has checked who may (grantRefusal).
 */
export async function grantSpellDie(giverId: string, spell: string, recipientId: string, from: string): Promise<Granted> {
  const cantrip = spellDie(spell);
  if (!cantrip) return refused(`${spell.slice(0, 60)} gives no die`);
  return prisma.$transaction(async (tx): Promise<Granted> => {
    const rows = await lockAndRead(tx, [giverId, recipientId]);
    const giver = rows.get(giverId);
    const recipient = rows.get(recipientId);
    if (!giver || !recipient) return notHere;
    const known = (list: unknown) => Array.isArray(list) && list.some((x) => (typeof x === 'string' ? x : (x as { name?: unknown } | null)?.name)?.toString().trim().toLowerCase() === spell.trim().toLowerCase());
    const casting = (sheetOf(giver).spellcasting ?? {}) as { cantrips?: unknown; spells?: unknown };
    if (!known(casting.cantrips) && !known(casting.spells)) return refused(`${giver.name} does not know ${cantrip.name}`);
    const die: GrantedDie = { die: cantrip.die, from, featureName: cantrip.name, on: cantrip.on };
    const recipientSheet = sheetOf(recipient);
    const added = addGrantedDie(readGrantedDice(recipientSheet), die);
    if ('problem' in added) return refused(added.problem);
    const updated = await tx.character.update({ where: { id: recipientId }, data: { data: toJson({ ...recipientSheet, grantedDice: added.dice }) } });
    return { ok: true, giver: giverId === recipientId ? updated : giver, recipient: updated, die, ...(added.warning && { warning: added.warning }) };
  });
}

/**
 * One Inspiration off `fromId`'s sheet and onto `toId`'s (SRD 5.1, "Inspiration": a player may give theirs to another
 * player character), both rows locked. Without `asPoints` a character holds one at most.
 */
export async function passInspiration(tx: Prisma.TransactionClient, fromId: string, toId: string, asPoints: boolean): Promise<{ ok: true; from: Character; to: Character } | { ok: false; status: 404 | 400; error: string }> {
  const rows = await lockAndRead(tx, [fromId, toId]);
  const from = rows.get(fromId);
  const to = rows.get(toId);
  if (!from || !to) return { ok: false, status: 404, error: 'Character not found' };
  const held = inspirationCount(sheetOf(from).inspiration);
  const theirs = inspirationCount(sheetOf(to).inspiration);
  if (held < 1) return { ok: false, status: 400, error: `${from.name} has no Inspiration to give` };
  if (theirs >= (asPoints ? 99 : 1)) return { ok: false, status: 400, error: `${to.name} already has Inspiration` };
  const write = (row: Character, inspiration: number) => tx.character.update({ where: { id: row.id }, data: { data: toJson({ ...sheetOf(row), inspiration }) } });
  // A count kept from when points were on reads as one, so giving it leaves none.
  return { ok: true, from: await write(from, asPoints ? held - 1 : 0), to: await write(to, theirs + 1) };
}
