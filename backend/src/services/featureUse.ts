// Added for Mistwarden on 2027-01-02.
/**
 * `feature.use`: one use of a feature whose effect says what it does (utils/rules/effects/model.ts), by the character's owner or
 * the GM. What each does stands beside its function; here is what all of them share.
 *
 * - The sheet says what it is and costs, never the request: the feature by its place and name, and the block by `which` among its kind.
 * - Checked first: that the character can act, as any feature's use (services/featureHeal.ts featureUser).
 * - Then the turn's action, by `automation.standardActions`, and then the price and what the use writes, in one transaction on the
 *   sheet read afresh under its lock: a refusal there takes nothing and gives the action back.
 * - A request sent again with its `requestId` gets the first one's answer, so a double press pays once.
 */

import { randomUUID } from 'crypto';
import type { Character, Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { collectSheetFeatures, usesNotBegun, type FeatureEntry } from '../utils/featureEntries';
import { lockAndRead, spellcastingAfterSlot, takeNamedCost, takeOwnUse, takeSpellSlot } from '../utils/featureSpend';
import { aheadDiceOf, aheadRule, claimAhead, takeAheadDie, withAheadDice, type AheadDie } from '../utils/aheadDice';
import { forPoints } from '../utils/chosenCost';
import { formOfToken } from '../utils/creatureState';
import { readTokens, toJson } from '../utils/prisma-json';
import { baseFeatureName } from '../utils/rules/effects';
import { auraGrantEffect, auraReaches, opposed, type Side } from '../utils/rules/effects/aura';
import { areaHitFor, areaPath, tokensInArea } from '../utils/areaGeometry';
import { namedLeft } from '../utils/rules/effects/dice';
import { sheetModifiers } from '../utils/rules/effects/evaluate';
import { formulaValue } from '../utils/rules/effects/formula';
import type { TypedRoll } from '../validators/typedRoll';
import { AHEAD_DICE_MAX, readEffects, type AllyActs, type AuraReach, type DiceFormula, type Effect, type Formula, type Modifier } from '../utils/rules/effects/model';
import { costPayerNames, fifthEditionSpellSaveDC, type FeatureCost } from '../utils/rules/fifthEdition';
import { withSpellAbility } from '../utils/rules/spellAbility';
import { cellAt } from '../utils/tokenCentre';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { sheetAfterTrade, traded } from '../utils/slotTrade';
import { tokenDisplayName, tokenPublicName } from '../utils/tokenDisplayName';
import { NewAreaSchema } from '../validators/areas';
import { GRID_FRAME_SELECT } from '../validators/maps';
import type { FeatureUseOf, FeatureUseRequest } from '../validators/featureUse';
import { economyOf, getState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { answeredOnce, type Repeated } from './answeredOnce';
import { slotClaim, takeClaim } from './combatCosts';
import { oneAtATime, sheetOf } from './combatEvents';
import { rollForMember, TURN_HAD_ITS_DICE } from './dice';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { applyEffect, campaignEffectsMode, endRows, resendEffects, resolveTargets, sentToItsPlayers } from './effects';
import { coveredFrame } from './areaZones';
import { tellGms } from './falls';
import { ownDiceReaders } from './forcedMove';
import { featureUser, oneUseAtATime, type HealMember } from './featureHeal';
import { NotPaid } from './featureSave';
import { say } from './featureTurn';
import { resendInitiativeState } from './initiative';
import { addMade, madeSource, rowToMake } from './madeItems';
import { addArea } from './mapAreas';
import { placedSource, placers } from './placedAuras';
import { afterUse, carryUse, holderOfCharacter, tellsOf, UNNAMED, type MomentHolder } from './moments';
import { endOffer, giveFreeMove, isDown, offerOpen, offerReaction, reactionsBarred, reactionTimeoutMs, skipEventCardsOf, type EventCardClose } from './reactions';
import { defensesShown, defensesText, type ShownDefenses } from './shownDefenses';
import { sidesOf } from './sides';
import { typedExpression, typedWords } from './typedRolls';
import { formOf } from './transform';
import { CANNOT_ACT, campaignSettings, changeEconomy, incapacitatedRefusal, mapTokens, surpriseRefusal } from './turnEconomy';
import { noteSpent } from './turnEvents';

export type FeatureUsed = { ok: true; warning?: string; asked?: true; shown?: ShownDefenses; expression?: string } | { ok: false; error: string };
const refuse = (error: string) => ({ ok: false as const, error });

type User = Extract<Awaited<ReturnType<typeof featureUser>>, { ok: true }>;
/** A use under way: who uses what, and what the asker is told of it. */
interface Using extends Omit<User, 'ok'> { io: Server; member: HealMember; gm: boolean; character: Character; sheet: Record<string, unknown>; entry: FeatureEntry; data: FeatureUseRequest }

/** The blocks of one kind a listed feature has: its own effects', else its mapping's. */
export function blocksOf<K extends Modifier['kind']>(sheet: unknown, entry: Pick<FeatureEntry, 'name' | 'effects'>, kind: K): Array<Extract<Modifier, { kind: K }>> {
  const is = (m: Modifier): m is Extract<Modifier, { kind: K }> => m.kind === kind;
  const own = (readEffects(entry.effects) ?? []).flatMap((e) => (e.off ? [] : e.modifiers)).filter(is);
  const name = baseFeatureName(entry.name);
  return own.length > 0 ? own : sheetModifiers(sheet).flatMap(({ source, modifier }) => (is(modifier) && baseFeatureName(source.name) === name ? [modifier] : []));
}

const once = answeredOnce<FeatureUsed>();
export const useFeature = (io: Server, member: HealMember, character: Character, data: FeatureUseRequest): Promise<FeatureUsed & Repeated> =>
  // What only asks is not remembered as the use (services/doorTry.ts does the same).
  (data.do === 'rollAhead' && data.ask ? runUse(io, member, character, data) : once(member, data.requestId, () => runUse(io, member, character, data)));

const runUse = (io: Server, member: HealMember, character: Character, data: FeatureUseRequest): Promise<FeatureUsed> =>
  oneUseAtATime(member.campaignId, async () => {
    // As it is when its turn comes.
    const now = await prisma.character.findUnique({ where: { id: character.id } });
    if (!now) return refuse('This character is gone');
    const sheet = sheetAsRead(now.gameSystem, now.data) as Record<string, unknown>;
    const entry = collectSheetFeatures(sheet)[data.featureIndex];
    if (entry?.name !== data.featureName) return refuse(`The features changed meanwhile: ${data.featureName} is no longer there`);
    if (formOf(sheet)?.mind === 'form') return refuse('A creature in that form does not have its own features');
    if (usesNotBegun(entry)) return refuse(`${entry.name} has no uses yet`);
    const user = await featureUser(member, now.id);
    if (!user.ok) return user;
    return run({ ...user, io, member, gm: member.role === 'GM', character: now, sheet, entry, data });
  });

const run = (using: Using): Promise<FeatureUsed> => {
  const { data } = using;
  switch (data.do) {
    case 'trade': return trade(using, data);
    case 'spend': return spend(using, data);
    case 'order': return order(using, data);
    case 'place': return placeArea(using, data);
    case 'study': return study(using, data);
    case 'make': return make(using, data);
    case 'rollAhead': return rollAhead(using, data);
    case 'spendAhead': return spendAhead(using, data);
  }
};

const done = ({ warnings }: Using, more: object = {}): FeatureUsed => ({ ok: true, ...more, ...(warnings.length > 0 && { warning: warnings.map((w) => w.replace(/\.$/, '')).join('. ') }) });

/**
 * Take the turn's `action`, then `write` in one transaction: the sheet it gives back is sent. NotPaid in there takes all of it back.
 * `payers`: whose points were spent, which may open a bonus attack (services/turnEvents.ts). `land`: what opens the transaction, where more goes with it.
 */
async function carryOut(using: Using, action: 'action' | 'bonus' | undefined, write: (tx: Prisma.TransactionClient) => Promise<Character | null>, payers: readonly string[] = [], land: (write: (tx: Prisma.TransactionClient) => Promise<Character | null>) => Promise<Character | null> = (run) => prisma.$transaction(run)): Promise<{ ok: true } | { ok: false; error: string }> {
  const { io, member, character, own, settings, entry, data, warnings } = using;
  const { campaignId } = member;
  const claim = own && action && slotClaim(member.role, character.gameSystem, settings, action, data.spend);
  const turn = claim ? takeClaim(campaignId, own.token.id, `use:${data.requestId}`, claim) : { ok: true as const, warnings: [], undo: null };
  if (!turn.ok) return turn;
  warnings.push(...turn.warnings);
  let written: Character | null;
  try {
    written = await land(write);
  } catch (error) {
    if (turn.undo?.()) await resendInitiativeState(io, campaignId);
    if (error instanceof NotPaid) return refuse(error.message);
    throw error;
  }
  // Spent and written: whatever follows, it is not to be pressed again.
  once.acted({ ok: true });
  if (written) await emitCharacterUpdated(campaignId, written, { characterId: character.id, userId: member.userId, tokensChanged: false });
  if (turn.undo) await resendInitiativeState(io, campaignId);
  if (own && payers.length > 0 && action === 'action') await noteSpent(io, campaignId, own.token, payers);
  afterUse(io, campaignId, own ?? { characterId: character.id }, [entry.name], { secret: own?.token.visible === false });
  return { ok: true };
}

/** Where another feature (`payers`) pays, the uses this one counts itself are its limit a rest: one is taken. */
async function takeLimit(tx: Prisma.TransactionClient, { character, entry, data }: Using, payers: readonly string[]): Promise<Character | null> {
  if (!entry.uses || payers.some((n) => baseFeatureName(n) === baseFeatureName(entry.name))) return null;
  const spent = await takeOwnUse(tx, character.id, data.featureIndex, entry.name);
  if (!spent.ok) throw new NotPaid(spent.error);
  return spent.character;
}

/** What a use costs: `cost` of the feature that pays, else one of its own uses where it counts them. The DM goes on without, and is told. */
async function payUse(tx: Prisma.TransactionClient, using: Using, cost: FeatureCost | undefined): Promise<Character | null> {
  const { character, entry, gm, warnings, data } = using;
  const payers = cost ? costPayerNames(cost) : [entry.name];
  if (!cost && !entry.uses) return null;
  const limit = cost ? await takeLimit(tx, using, payers) : null;
  const spent = cost ? await takeNamedCost(tx, character.id, cost) : await takeOwnUse(tx, character.id, data.featureIndex, entry.name);
  if (spent.ok) return spent.character;
  if (!gm) throw new NotPaid(spent.error);
  warnings.push(spent.error);
  return limit;
}

/**
 * The creature a use names, where it stands, or its refusal: one this member may not name is answered as none (services/effects.ts
 * resolveTargets), and one farther off than `feet` is refused to a player and told to the GM.
 */
async function targetOf({ member, gm, own, placed, entry, warnings }: Using, target: { tokenId: string } | { characterId: string } | undefined, feet: number): Promise<{ ok: true; at: MomentHolder } | { ok: false; error: string }> {
  if (!target) return refuse(`Choose the creature for ${entry.name} first`);
  const named = await resolveTargets(member, [target]);
  if (!named.ok) return named;
  const fits = placed.filter((p) => ('tokenId' in target ? p.token.id === target.tokenId : p.token.characterId === target.characterId));
  const at = fits.find((p) => p.mapId === own?.mapId) ?? fits[0] ?? ('characterId' in target ? await holderOfCharacter(member.campaignId, target.characterId) : null);
  if (!at) return refuse('That creature is not there');
  const map = own && at.mapId === own.mapId ? await mapTokens(member.campaignId, own.mapId) : null;
  const near = !own || (!!map && Math.min(...fits.filter((p) => p.mapId === own.mapId).map((p) => tokenDistanceFt(own.token, p.token, map))) <= feet);
  if (!near && !gm) return refuse(`${entry.name} reaches ${feet} feet`);
  if (!near) warnings.push(`${entry.name} reaches ${feet} feet`);
  return { ok: true, at };
}

// ── A trade with the spell slots (model.ts SlotTrade) ──

/** The price and what it buys go together, so the DM too is refused one that is not there. */
async function trade(using: Using, { way, level, which }: FeatureUseOf<'trade'>): Promise<FeatureUsed> {
  const { character, sheet, entry } = using;
  const block = blocksOf(sheet, entry, 'slotTrade')[which ?? 0];
  if (!block) return refuse(`${entry.name} trades no spell slots`);
  const names = traded(block, entry.name);
  const made = await carryOut(using, block.action, async (tx) => {
    const spent = await takeLimit(tx, using, names);
    const fresh = spent ?? (await lockAndRead(tx, [character.id])).get(character.id);
    const after = fresh ? sheetAfterTrade(sheetAsRead(fresh.gameSystem, fresh.data) as Record<string, unknown>, entry.name, block, way, level) : 'This character is gone';
    if (typeof after === 'string') throw new NotPaid(after);
    return tx.character.update({ where: { id: character.id }, data: { data: toJson(after) } });
  }, way === 'slot' ? names : []);
  return made.ok ? done(using) : made;
}

// ── A price that is chosen (model.ts ChosenCost) ──

/** The DM may pay less than is asked: what the sheet lacks is told, as with any feature. What it does is carried out as a moment's (services/moments.ts). */
async function spend(using: Using, { points, target, which, typed }: FeatureUseOf<'spend'>): Promise<FeatureUsed> {
  const { io, member, gm, character, sheet, entry, own, warnings } = using;
  const block = blocksOf(sheet, entry, 'chosenCost')[which ?? 0];
  if (!block) return refuse(`${entry.name} has no price to choose`);
  const least = block.least ?? 1;
  const most = Math.min(block.slot ? 9 : Infinity, Math.max(least, formulaValue(block.most, sheet)));
  if (points < least || points > most) return refuse(`${entry.name} is used for ${least === most ? least : `${least} to ${most}`}`);
  if (block.inForm && formOf(sheet)?.source.kind !== 'feature') {
    if (!gm) return refuse(`${entry.name} is used only in another shape`);
    warnings.push(`${entry.name} is used only in another shape`);
  }
  if (block.slot && !gm && !spellcastingAfterSlot(sheet, points)) return refuse(`No level ${points} slot left`);
  const does = typed ? withTyped(forPoints(block, points), typed.total, sheet) : forPoints(block, points);
  if (typeof does === 'string') return refuse(`${entry.name} ${does}`);
  // A slot is no feature's: what this one counts itself is its limit a rest.
  const payers = block.slot ? [] : block.from ? [block.from].flat() : [entry.name];
  const left = block.slot ? points : namedLeft(collectSheetFeatures(sheet), payers, sheet) ?? 0;
  if (left < points && !gm) return refuse(`${payers[0]} has ${left} left, and this costs ${points}`);
  const onto = block.to ? await targetOf(using, target, block.feet ?? 5) : null;
  if (onto && !onto.ok) return onto;
  const harms = !!block.save || 'damage' in block.does;
  const take = () => carryOut(using, block.action, async (tx) => {
    const limit = await takeLimit(tx, using, payers);
    const spent = block.slot ? await takeSpellSlot(tx, character.id, points) : await takeNamedCost(tx, character.id, { from: payers, amount: points });
    if (spent.ok) return spent.character;
    if (!gm) throw new NotPaid(spent.error);
    warnings.push(spent.error);
    return limit;
  }, payers);
  const holder = own ?? (await holderOfCharacter(member.campaignId, character.id))!;
  const name = entry.name.slice(0, 100);
  // A card is used later than it was asked for: the creature may have gone, or be farther off by then.
  const pay = async () => {
    const now = onto ? await featureUser(member, character.id) : null;
    if (now && !now.ok) return now;
    const there = now ? await targetOf({ ...using, ...now, warnings: [] }, target, block.feet ?? 5) : null;
    if (there?.ok === false) return there;
    const taken = await take();
    // No dice are left to roll in it, so nothing else puts the total in the log: said once the price is taken, on a card later than it was asked.
    if (taken.ok && typed) await logTyped(using, holder, 'damage' in does.action ? 'damage' : 'heal', typed);
    return taken;
  };
  const unit = collectSheetFeatures(sheet).some((f) => f.pool && baseFeatureName(f.name) === baseFeatureName(payers[0] ?? '')) ? 'point' : 'use';
  const used = await carryUse(io, member.campaignId, holder, { source: { kind: 'feature', name }, trigger: { on: 'used', ...does } }, sheet,
    !onto ? undefined : harms ? { tokenId: onto.at.token.id } : { other: onto.at }, { pay, price: block.slot ? `a level ${points} slot` : `${points} ${unit}${points === 1 ? '' : 's'} of ${payers[0]}` });
  return used.ok ? done(using, used.asked && { asked: true }) : used;
}

/** What the dice of a use showed on the table, in the log as the app's own roll of them would be: to who is sent its user, and named for the feature where they may know it. Never throws. */
async function logTyped({ io, member, character, entry }: Using, { token, mapId }: MomentHolder, kind: keyof typeof UNNAMED, typed: TypedRoll): Promise<void> {
  await bestEffort('feature.use typed', async () => {
    const { secret, audience, named } = await ownDiceReaders(member.campaignId, token);
    const words = named ? entry.name.slice(0, 100) : UNNAMED[kind];
    await rollForMember(io, member, {
      expression: typedExpression(typed), kind, purpose: `${words}${typedWords(typed)}`, label: words, characterName: character.name,
      ...(mapId ? { tokenId: token.id, mapId } : { sheetId: character.id }), ...(secret && { secret: true }),
    }, undefined, undefined, undefined, audience);
  });
}

/** What it does with `total`, which its dice showed on the table, in their place; or why that total is not taken. */
function withTyped(does: ReturnType<typeof forPoints>, total: number, sheet: unknown): ReturnType<typeof forPoints> | string {
  const action = does.action as Record<string, unknown>;
  const key = (['heal', 'tempHp', 'damage'] as const).find((k) => typeof action[k] === 'object' && action[k] !== null && 'sides' in action[k]);
  if (!key) return 'rolls no dice of its own';
  const shown = typedNumber(action[key] as DiceFormula, total, sheet);
  return typeof shown === 'string' ? shown : { ...does, action: { ...action, [key]: shown } as typeof does.action };
}

// ── An ally acts at once (model.ts AllyActs) ──

const ACT_WORDS = { attack: 'attack', move: 'move' } as const;
const HIDDEN_BAR = 'It cannot take reactions now';

/**
 * The card goes to the ally's player and the DM, and costs the ally its reaction only as it is used. The attack is then rolled from the ally's own sheet, as
 * in answer to a reaction's card, and a move is its player's to make. Without cards (outside a fight, effects by hand) it is said.
 * Where the ally's player is not sent who orders it, the DM is told in place of the card.
 * An effect or a condition hidden from the players that keeps the ally from reacting is told to the DM alone: the order is given, and no card comes.
 */
async function order(using: Using, { target, which }: FeatureUseOf<'order'>): Promise<FeatureUsed> {
  const { io, member, sheet, entry, own } = using;
  const { campaignId } = member;
  const block = blocksOf(sheet, entry, 'allyActs')[which ?? 0];
  if (!block) return refuse(`${entry.name} lets nobody act`);
  const named = await targetOf(using, target, block.feet);
  if (!named.ok) return named;
  const { token, mapId } = named.at;
  const who = tokenPublicName(token);
  if (own && (token.id === own.token.id || (token.characterId && token.characterId === own.token.characterId))) return refuse(`${entry.name} is for another creature`);
  const sides = own ? await sidesOf(campaignId, [own.token, token]) : null;
  if (sides && opposed(sides.get(own!.token.id), sides.get(token.id))) return refuse(`${entry.name} is for an ally`);
  if (await isDown(campaignId, token)) return refuse(`${who} is at 0 hit points`);
  const fight = getState(campaignId);
  const entryOf = () => getState(campaignId).combatants.find((c) => c.tokenId === token.id);
  const asks = fight.active && !!mapId && !!entryOf() && (await campaignEffectsMode(campaignId)) !== 'manual';
  const unseen = !!own && !(await tellsOf(campaignId, own.token, token));
  const barred = await cannotReact(campaignId, token, using.settings.rules, !!block.reaction);
  if (barred && barred !== HIDDEN_BAR) return refuse(`${who}: ${barred}`);
  const made = await carryOut(using, block.action, (tx) => payUse(tx, using, block.cost), block.cost ? costPayerNames(block.cost) : []);
  if (!made.ok) return made;
  const name = entry.name.slice(0, 100);
  const acts = block.does.map((d) => `${ACT_WORDS[d]}${d === 'move' && block.half ? ' up to half its speed' : ''}`).join(' or ');
  const does = `${who} may ${acts} at once${block.reaction ? ', with its reaction' : ''}`;
  if (unseen) {
    await tellGms(campaignId, name, `${name}: ${does}. Its player is not shown ${tokenDisplayName(own!.token)}, so nobody was asked: do it by hand.`, token.id);
    return done(using);
  }
  if (barred) await tellGms(campaignId, name, `${name}: ${does}, but what is hidden from the players keeps it from ${block.reaction ? 'reacting' : 'acting'}: nobody was asked.`, token.id);
  if (barred || !asks) {
    if (!barred) await sayOf(io, campaignId, named.at, name, `${does} (by hand)`);
    // Answered as where a card went out, so that what is hidden is not read from the answer.
    return done(using, asks ? { asked: true } : {});
  }
  await offerReaction(io, campaignId, token, {
    kind: 'event', reactorTokenId: token.id, mapId: mapId!, reactorName: tokenDisplayName(token), triggerTokenId: own?.token.id ?? null, triggerName: own ? tokenPublicName(own.token) : null,
    title: name, text: `${name}: ${does}.`, mode: 'auto', options: block.does.map((d) => ({ key: d, name: d === 'attack' ? 'Attack' : 'Move' })), ...(!block.reaction && { free: true as const }),
  }, reactionTimeoutMs(using.settings.automation), closeOrder(campaignId, name, block), { on: `order:${randomUUID()}`, turnId: fight.turnId, turnsBegun: fight.turnsBegun?.[token.id] ?? 0, ...(!block.reaction && { free: true as const }) });
  return done(using, { asked: true });
}

/** An open reason first; HIDDEN_BAR where all there are is the DM's alone. */
const bar = ({ refusal }: { refusal?: string }, byEffect: string | undefined): string | null =>
  (refusal && refusal !== CANNOT_ACT ? refusal : byEffect ?? (refusal ? HIDDEN_BAR : null));

/** Why this creature does not act at once now, or null: HIDDEN_BAR for a condition or an effect only the DM sees. Without `reaction` nothing of its reaction is asked, only whether it can act at all. */
async function cannotReact(campaignId: string, token: Token, rules: Parameters<typeof surpriseRefusal>[1], reaction: boolean): Promise<string | null> {
  const fighting = getState(campaignId).active ? getState(campaignId).combatants.find((c) => c.tokenId === token.id) : undefined;
  if (reaction && fighting && economyOf(fighting).reaction) return 'the reaction is used this round';
  // Not by its name, which is the DM's to say (turnEconomy.ts incapacitatedRefusal).
  if (formOfToken(token)?.noActions) return 'it takes no actions in the form it is in';
  if (!reaction) return bar(await incapacitatedRefusal(campaignId, 'PLAYER', token), undefined);
  return surpriseRefusal(fighting, rules, 'react') ?? bar(await incapacitatedRefusal(campaignId, 'PLAYER', token), (await reactionsBarred(campaignId, [token])).get(token.id));
}

const closeOrder = (campaignId: string, name: string, block: AllyActs): EventCardClose => (io, card, choice, by, answer) => oneAtATime(card.id, async () => {
  if (!offerOpen(card.id)) return refuse('That is over');
  if (choice === 'use') {
    const picked = answer.option ?? (card.options!.length === 1 ? card.options![0].key : undefined);
    if (!block.does.some((d) => d === picked)) return refuse('Pick one of those offered');
    const token = (await mapTokens(campaignId, card.mapId))?.tokens.find((t) => t.id === card.reactorTokenId);
    if (!token || (await isDown(campaignId, token))) return refuse('It cannot act now');
    const barred = await cannotReact(campaignId, token, (await campaignSettings(campaignId)).rules, !!block.reaction);
    if (barred === HIDDEN_BAR) await tellGms(campaignId, name, `${name}: ${tokenDisplayName(token)} would act now, but what is hidden from the players keeps it from ${block.reaction ? 'reacting' : 'acting'}.`, token.id);
    if (barred) return refuse(barred === HIDDEN_BAR && !block.reaction ? 'It cannot act now' : barred);
    if (block.reaction) {
      const spent = changeEconomy(campaignId, token.id, (e) => (e.reaction ? 'The reaction is used this round' : { ...e, reaction: true }));
      if (!spent.ok) return spent;
      void skipEventCardsOf(campaignId, token.id, { late: false, exceptId: card.id });
      await resendInitiativeState(io, campaignId);
    }
    if (picked === 'move' && block.safe) giveFreeMove(campaignId, token.id);
    await sayOf(io, campaignId, { token, mapId: card.mapId }, name, picked === 'attack' ? `${tokenPublicName(token)} attacks at once: roll it from its sheet` : `${tokenPublicName(token)} moves at once${block.half ? ', up to half its speed' : ''}${block.safe ? ', without provoking opportunity attacks' : ''}`);
  }
  await endOffer(io, card.id, choice, by);
  return { ok: true };
});

/** Said to the DMs and the creature's owner; of one without a sheet to the DMs alone. */
async function sayOf(io: Server, campaignId: string, { token }: MomentHolder, name: string, text: string): Promise<void> {
  const sheet = await sheetOf(campaignId, token);
  if (sheet) await say(io, campaignId, sheet, name, text, token.visible === false);
  else await tellGms(campaignId, name, `${name}: ${text}`, token.id);
}

// ── Dice rolled ahead (model.ts RollAhead) ──

/** The dice are thrown here, or at the table and typed in (in every campaign, as a typed total is: services/typedRolls.ts), and logged as a secret roll, for the character's owner and the DMs. Those the feature still had give way; other features' stay. */
async function rollAhead(using: Using, { which, ask, typed }: FeatureUseOf<'rollAhead'>): Promise<FeatureUsed> {
  const { io, member, character, sheet, entry, own } = using;
  const block = blocksOf(sheet, entry, 'rollAhead')[which ?? 0];
  if (!block) return refuse(`${entry.name} rolls no dice ahead`);
  const count = Math.min(AHEAD_DICE_MAX, formulaValue(block.count, sheet));
  if (count < 1) return refuse(`${entry.name} rolls no die at this level`);
  const name = entry.name.slice(0, 100);
  const same = (d: AheadDie) => baseFeatureName(d.feature) === baseFeatureName(entry.name) && d.sides === block.sides;
  // Without uses nothing would limit how often they are rolled anew (validators/effects.ts aheadWithoutUses).
  if (!entry.uses) return refuse(`${entry.name} needs uses on the sheet to roll dice ahead`);
  const expression = `${count}d${block.sides}`;
  if (ask) return { ok: true, expression };
  if (typed && (typed.length !== count || typed.some((n) => n > block.sides))) return refuse(`Type what each of the ${expression} showed`);
  const rolled = typed ?? Array.from({ length: count }, () => Math.floor(Math.random() * block.sides) + 1);
  const made = await carryOut(using, undefined, async (tx) => {
    await payUse(tx, using, undefined);
    const fresh = (await lockAndRead(tx, [character.id])).get(character.id);
    if (!fresh) throw new NotPaid('This character is gone');
    const dice = [...aheadDiceOf(fresh.data).filter((d) => !same(d)), ...rolled.map((value) => ({ id: randomUUID(), sides: block.sides, value, feature: name }))];
    if (dice.length > AHEAD_DICE_MAX) throw new NotPaid(`A sheet holds at most ${AHEAD_DICE_MAX} dice rolled ahead`);
    return tx.character.update({ where: { id: character.id }, data: { data: withAheadDice(fresh, dice) } });
  });
  if (!made.ok) return made;
  const shown = [...rolled];
  await rollForMember(io, member, {
    expression, kind: 'custom', purpose: `${name}: rolled ahead${typed ? ' (typed)' : ''}`, label: name, characterName: character.name, secret: true, ...(own ? { tokenId: own.token.id, mapId: own.mapId } : { sheetId: character.id }),
  }, undefined, () => (shown.length > 0 ? (shown.shift()! - 0.5) / block.sides : Math.random()));
  return done(using);
}

async function spendAhead(using: Using, { die: id }: FeatureUseOf<'spendAhead'>): Promise<FeatureUsed> {
  const { io, member: { campaignId }, character, sheet, entry, own } = using;
  const die = aheadDiceOf(character.data).find((d) => d.id === id);
  const rule = die && aheadRule(sheet, die);
  if (!die || !rule || baseFeatureName(die.feature) !== baseFeatureName(entry.name)) return refuse('That die is used already');
  const fight = getState(campaignId);
  const back = claimAhead(campaignId, fight.active ? fight.turnId : undefined, character.id, die.feature, rule.perTurn);
  if (!back) return refuse(TURN_HAD_ITS_DICE);
  const made = await carryOut(using, undefined, async (tx) => {
    const taken = await takeAheadDie(tx, character.id, id);
    if (!taken.ok) throw new NotPaid(taken.error);
    return taken.character;
  }).catch((error: unknown) => { back(); throw error; });
  if (!made.ok) { back(); return made; }
  const what = { add: `${die.value} is added to a roll`, subtract: `${die.value} is taken off a roll`, replace: `${die.value} stands for the d20 of a roll` }[rule.does];
  await say(io, campaignId, character, entry.name.slice(0, 100), `${what} (change it by hand)`, own?.token.visible === false);
  return done(using);
}

// ── An item it makes (model.ts MakesItem) ──

/** One made for a time comes with the effect that counts it, in one transaction: neither stands without the other. */
async function make(using: Using, { which }: FeatureUseOf<'make'>): Promise<FeatureUsed> {
  const { io, member, character, sheet, entry, warnings } = using;
  const { campaignId, userId } = member;
  const block = blocksOf(sheet, entry, 'makesItem')[which ?? 0];
  if (!block) return refuse(`${entry.name} makes no item`);
  const id = randomUUID();
  const feature = entry.name.slice(0, 100);
  // As the sheet's own player reads the library, whoever presses: what the DM hides is not written onto it.
  const owner = await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId: character.userId, campaignId } }, select: { role: true } });
  const row = await rowToMake(campaignId, { userId: character.userId, isGm: owner?.role === 'GM' }, block);
  const made: { written: Character[]; gone: string[] } = { written: [], gone: [] };
  const ended: EndedRow[] = [];
  const write = async (tx: Prisma.TransactionClient): Promise<Character | null> => {
    await payUse(tx, using, block.cost);
    const added = await addMade(tx, campaignId, character.id, { row, id, feature, atMost: Math.max(1, formulaValue(block.atMost, sheet)), oldestGoes: block.oldestGoes === true });
    if ('problem' in added) throw new NotPaid(added.problem);
    Object.assign(made, added);
    // The one that gave way needs no time any more.
    for (const old of added.gone) await endRows(tx, { campaignId, effect: { path: ['source', 'id'], equals: madeSource(old) } }, ended);
    return added.written[added.written.length - 1];
  };
  const { lasts } = block;
  const land = !lasts ? undefined : async (run: typeof write): Promise<Character | null> => {
    let written: Character | null = null;
    const put = await applyEffect(io, { campaignId, userId, role: 'GM' }, {
      targets: [{ characterId: character.id }], sourceCharacterId: character.id,
      effect: { name: row.name as string, source: { kind: 'feature', name: feature, id: madeSource(id) }, modifiers: [], duration: lasts, tone: 'neutral' },
    }, async (tx) => { written = await run(tx); });
    if (!put.ok) throw new NotPaid(put.error);
    return written;
  };
  const spent = await carryOut(using, block.action, write, block.cost ? costPayerNames(block.cost) : [], land);
  if (!spent.ok) return spent;
  for (const other of made.written.slice(0, -1)) await emitCharacterUpdated(campaignId, other, { characterId: other.id, tokensChanged: false });
  if (ended.length > 0) {
    await resendEffects(campaignId, io);
    await clearEffectConditions(ended);
  }
  if (made.gone.length > 0) warnings.push('The oldest is gone');
  return done(using);
}

// ── A creature's defenses (model.ts `showsDefenses`) ──

/**
 * The answer to the request alone holds them, so no one else reads them. What only an effect hidden from the players gives is left out, and the DM,
 * who is told of each use, told of that too. Where effects are kept by hand it is the DM who says it.
 */
async function study(using: Using, { target, which }: FeatureUseOf<'study'>): Promise<FeatureUsed> {
  const { member: { campaignId }, character, sheet, entry } = using;
  const block = blocksOf(sheet, entry, 'showsDefenses')[which ?? 0];
  if (!block) return refuse(`${entry.name} shows nothing of a creature`);
  const named = await targetOf(using, target, block.feet);
  if (!named.ok) return named;
  const { token } = named.at;
  if (token.type === 'object') return refuse(`${entry.name} is for a creature`);
  // Read before anything is spent.
  const { open, all, unread } = await defensesShown(campaignId, token);
  const spent = await carryOut(using, block.action, (tx) => payUse(tx, using, block.cost), block.cost ? costPayerNames(block.cost) : []);
  if (!spent.ok) return spent;
  const byHand = (await campaignEffectsMode(campaignId)) === 'manual';
  const secret = defensesText(open) !== defensesText(all);
  await tellGms(campaignId, entry.name.slice(0, 100), [
    `${entry.name}: ${character.name} ${byHand ? 'asks what' : 'learns what'} ${tokenDisplayName(token)} is: ${defensesText(open)}${byHand ? ' (say it by hand)' : ''}`,
    secret && `With what is hidden from the players, left out: ${defensesText(all)}`, unread.length > 0 && `Not read by the app, and not told: ${unread.join('; ')}`,
  ].filter(Boolean).join('. '), token.id || undefined);
  return done(using, byHand ? {} : { shown: open });
}

// ── An aura or an area at a point (model.ts PlacesArea) ──

/** The price, the area and the effect that counts its time go together, in the transaction that places the area (services/mapAreas.ts addArea). */
async function placeArea(using: Using, { mapId, at, which, typed }: FeatureUseOf<'place'>): Promise<FeatureUsed> {
  const { io, member, character, sheet, entry, own, gm, warnings } = using;
  const { campaignId, userId, role } = member;
  const block = blocksOf(sheet, entry, 'placesArea')[which ?? 0];
  if (!block) return refuse(`${entry.name} places nothing`);
  const shown = typed && typedNumber(block.tempHp, typed.total, sheet);
  if (typeof shown === 'string') return refuse(`${entry.name} ${shown}`);
  const map = own?.mapId === mapId ? await mapTokens(campaignId, mapId) : null;
  const frame = map && await prisma.map.findUnique({ where: { id: mapId }, select: GRID_FRAME_SELECT });
  if (!own || !map || !frame) return refuse(`${entry.name} is placed on the map its holder stands on`);
  const free = !block.cost && !entry.uses;
  const point = { ...own.token, position: cellAt(at, frame), size: { width: 1, height: 1 } };
  const far = tokenDistanceFt(own.token, point, map) > block.range ? `${entry.name} is placed within ${block.range} feet` : null;
  if (far && !gm) return refuse(far);
  if (far) warnings.push(far);

  const name = entry.name.slice(0, 100);
  const { grants, zone } = block;
  const hidden = own.token.visible === false;
  const count = zone?.damage ? Math.min(99, formulaValue(zone.damage.count, sheet)) : 0;
  const dc = !zone?.save || count < 1 ? null : zone.save.dc === 'spellDC' ? fifthEditionSpellSaveDC(withSpellAbility(sheet, zone.save.class ? { class: zone.save.class } : {})) : formulaValue(zone.save.dc, sheet);
  const parsed = NewAreaSchema.safeParse({
    shape: 'sphere', anchorX: at.x, anchorY: at.y, sizeFt: block.feet, label: name, exact: true, audience: hidden ? 'GM' : 'ALL', casterCharacterId: character.id, ...(zone?.effect && { effect: zone.effect }),
    ...(count > 0 && { damage: `${count}d${zone!.damage!.sides}`, damageType: zone!.type, ...(dc && { saveAbility: zone!.save!.ability, saveDc: dc }), ...(zone!.turnEnd && { damageWhen: 'turnEnd' }) }),
  });
  if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? `${entry.name} cannot be placed there`);

  const areaId = randomUUID();
  const { holderHooks: _none, ...gives } = grants ? auraGrantEffect(grants, sheet) : { modifiers: [], hooks: [], holderHooks: [] };
  const side = grants ? (await sidesOf(campaignId, [own.token])).get(own.token.id) ?? null : null;
  const placed: NonNullable<Effect['placed']> = { ...(block.move && { move: block.move }), ...(grants && { aura: { ...gives, ...(block.reach && { reach: block.reach }), side } }) };
  const effect: Effect = { name, source: { kind: 'feature', name, id: placedSource(areaId) }, modifiers: [], duration: block.lasts, tone: 'neutral', placed };
  const ended: EndedRow[] = [];
  const write = async (tx: Prisma.TransactionClient): Promise<Character | null> => {
    const spent = await payUse(tx, using, block.cost);
    // One at a time: the older one's effect goes now, and takes its area along below.
    const older = (await placers(tx, campaignId)).filter((r) => r.sourceCharacterId === character.id && readEffects([r.effect])?.[0]?.source.name === name);
    await endRows(tx, { id: { in: older.map((r) => r.id) } }, ended);
    await tx.activeEffect.create({ data: {
      campaignId, targetCharacterId: character.id, sourceCharacterId: character.id, appliedById: userId, hidden, effect: toJson(effect),
      clockTokenId: own.token.id, remainingRounds: 'rounds' in block.lasts ? block.lasts.rounds : null,
    } });
    return spent;
  };
  const made = await carryOut(using, block.action, write, block.cost ? costPayerNames(block.cost) : [], async (run) => {
    let spent: Character | null = null;
    const put = await addArea({ campaignId, userId, role }, mapId, parsed.data, false, { id: areaId, free, within: async (tx) => { spent = await run(tx); } });
    if (!put.ok) throw new NotPaid(put.error);
    return spent;
  });
  if (!made.ok) return made;
  await resendEffects(campaignId, io);
  await clearEffectConditions(ended);
  const given = block.tempHp === undefined ? null : await startingTempHp(using, { ...block, tempHp: shown ?? block.tempHp }, { mapId, areaId, side });
  if (typed && !given?.asked) await logTyped(using, { token: own.token, mapId }, 'custom', typed);
  return done(using, given?.asked && { asked: true });
}

/** `total` in the place of these dice, which showed it on the table; or why it is not taken. */
function typedNumber(of: Formula | DiceFormula | undefined, total: number, sheet: unknown): number | string {
  if (typeof of !== 'object' || !('sides' in of)) return 'rolls no dice of its own';
  const dice = formulaValue(of.count, sheet);
  return total < dice || total > dice * of.sides ? `gives ${dice} to ${dice * of.sides}` : total;
}

/**
 * The temporary hit points its aura gives as it is placed, by `automation.effects` as what any use does (moments.ts carryUse). The area stands
 * and keeps its price, whatever the answer. A creature its user is not sent, or whose player is not sent its user, is the DM's to give them to.
 */
async function startingTempHp({ io, member, sheet, entry, own, character }: Using, { tempHp, reach }: { tempHp: Formula | DiceFormula; reach?: AuraReach }, { mapId, areaId, side }: { mapId: string; areaId: string; side: Side | null }): Promise<{ asked?: true } | null> {
  const { campaignId } = member;
  const [area, map] = await Promise.all([prisma.mapArea.findUnique({ where: { id: areaId } }), prisma.map.findUnique({ where: { id: mapId }, include: { campaign: { select: { gameSystem: true, rules: true } } } })]);
  if (!area || !map || !own) return null;
  const frame = await coveredFrame(prisma, map);
  const inside = tokensInArea(readTokens(map.tokens).filter((t) => t.type !== 'object' && (t.layer ?? 'token') === 'token'), areaPath(area, frame).outline, frame, areaHitFor(area, frame));
  const sides = await sidesOf(campaignId, inside);
  // A character with several tokens in it is one creature.
  const reached = inside.filter((t, i) => auraReaches(reach, sides.get(t.id), side ?? undefined, t.characterId === character.id) && (!t.characterId || inside.findIndex((o) => o.characterId === t.characterId) === i));
  const [open, kept]: [MomentHolder[], Token[]] = [[], []];
  for (const token of reached) {
    if ((await sentToItsPlayers(campaignId, own.token, token.id)) && (await tellsOf(campaignId, own.token, token))) open.push({ token, mapId });
    else kept.push(token);
  }
  const name = entry.name.slice(0, 100);
  if (kept.length > 0) await tellGms(campaignId, name, `${name}: it also gives temporary hit points to ${kept.map(tokenDisplayName).join(', ')}, which players are not to know of. Apply them by hand.`, kept[0].id);
  if (open.length === 0) return null;
  const used = await carryUse(io, campaignId, own, { source: { kind: 'feature', name }, trigger: { on: 'used', action: { tempHp } } }, sheet, { several: open }, { pay: async () => ({ ok: true }), price: '' });
  return used.ok ? used : null;
}
