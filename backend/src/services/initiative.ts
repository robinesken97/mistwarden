// This file holds material under the ORC License, beside CozyVTT's own code under the AGPL-3.0.
// See GAME_CONTENT_NOTICES.md for the notice and credits.

/**
 * The initiative tracker's operations, for the socket's initiative.* events
 * and REST alike: add, remove, set, roll, reorder, start, next, end, and the
 * sends of the order that follow each.
 *
 * The order lives in memory, kept in the database too (websocket/initiativeState.ts), and every path
 * reads and writes it through these functions, so a change over REST and one
 * over the socket act on the same order and are sent in the same sequence
 * (startSend/latestSend). Each function reads the state itself and keeps it
 * between its own awaits as the handlers did: the caller never hands state in.
 *
 * Who may act is the caller's check: the socket handlers refuse everyone but
 * the GM (and gate a player's own roll), the routes are campaignGM. endTurn is
 * the exception: it checks the token's controller itself, as it reads the token.
 */

import { createHash, randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { Server } from 'socket.io';
import type { AuthenticatedFields } from '../websocket/auth';
import { prisma } from '../config/database';
import { rollDice, parseDiceExpression, DiceParserError } from '../utils/dice-parser';
import {
  resolveCharacterInitiative,
  initiativeGroups,
  initiativeSide,
  hasSecondTurn,
  rolledInitiative,
  setInitiativeValue,
  toFirstTurn,
  toSecondTurn,
  resolveStatBlockInitiative,
  DEFAULT_INITIATIVE_EXPRESSION,
} from '../utils/rules/initiative';
import { formatModifier, rerollLogText, rerollReason, rerollsFor } from '../utils/rules/fifthEdition';
import { tableRulesOf, type InitiativeVariant } from '../utils/rules/tableRules';
import { auraHolderOf } from '../utils/rules/effects/aura';
import { soundRollTerms, type RollTerm } from '../utils/rules/effects/rollTerms';
import { readEffects } from '../utils/rules/effects/model';
import { collectSheetFeatures } from '../utils/featureEntries';
import { sheetWithoutHiddenConditions } from '../utils/sheetConditions';
import logger from '../utils/logger';
// A cycle (planes.ts imports this file), used at call time only.
import { endBlinks } from './planes';
import { readTokens, toJson } from '../utils/prisma-json';
import { formOfToken } from '../utils/creatureState';
import { withMapsLocked } from '../utils/mapTokens';
import { withMagicalDarkness } from './areaZones';
import { dropStaleCrossings } from './areaTriggers';
import { filterTokensByRole, getSpiritVisibilityBatch, TIME_OF_DAY_SELECT, tokensSentTo, type FogCover, type MapTokenSight, type SheetIdSent } from '../utils/spirit-layer';
import { fogCoverOf, FOG_SELECT, partyKnown } from './fogCover';
import { effectiveGlobalIllumination } from '../utils/lightsDecide';
import { canControlToken, canReadMap } from './permissions';
import { formViewOf } from './transform';
import { endOnce } from './combatCosts';
import {
  getState as getCombatState,
  setState as setCombatState,
  clearState as clearCombatState,
  sortCombatants,
  withoutCombatants,
  projectCombatState,
  deathSaveRolledNow,
  deathSavesOwedNow,
  dropDeathSaveOwed,
  clearDeathSaves,
  getVersion,
  startSend,
  latestSend,
  markPlayerRolled,
  rollUnderWay,
  whileRolling,
  freshEconomy,
  startTurn,
  stepBack,
  turnChange,
  storeQuietly,
  turnIdNow,
  type CombatantEntry,
  type CombatantSource,
  type CombatState,
} from '../websocket/initiativeState';
import { bestEffort, campaignSockets, getSocketInstance, stillInCampaign } from '../websocket/utils';
import { sheetAsRead } from '../legacy/sheetConversion';
import type { InitiativeEnd } from '../validators/initiative';
import type { TypedRoll } from '../validators/typedRoll';
import { ChangedOnly } from '../websocket/changedOnly';
import { promptDeathSave } from './deathSavePrompt';
import { ledMounts, seatInOrder } from './riding';
import { onTurnChange } from './effectClock';
import { byHand, type PassedBy } from './idleTurn';
import { settleAfterFight } from './heldSpells';
import { releaseClock } from './calendar';
// A cycle (chase.ts passes the turn here), used at call time only.
import { chaseFollowsFight } from './chase';
import { nightAfterFight, sleepersIntoFight } from './nightWatch';
import { clearPace } from './travelPace';
import { dropFlurryMarks, onFeatureCombatStart, onFeatureInitiative } from './featureTurn';
import { onCreatureCombatStart } from './creatureCombat';
import { lairsAtCombatStart } from './regionalEffects';
import { clearSurpriseAfterTurn, promptSurprise } from './surprise';
import { endAllStealth, forgetAmbushes } from './stealth';
import { forgetAsksTold, openAsks, playedTokens, tellAsks, tellMissing, type InitiativeAsk, type InitiativeMissing } from './initiativeAsks';
import { budgetsOf } from './movement';
import { sheetHpRule, sheetIdsSentTo, sheetReadByAll, sheetReadRule } from './sheetHp';
import { fightMoment, storedFight } from './rollFight';
import { rollFactsSentTo, type StoredRollFacts } from '../utils/logVisibility';
import { campaignSettings, mapTokens, surpriseSkipsTurn } from './turnEconomy';
import { typedExpression, typedWords } from './typedRolls';
// Cycles (both import this file), used at call time only.
import { forgetEncounters, lookFromStart } from './encounters';
import { actTraps, trapsDue, trapsInOrder } from './trapTurns';
import { lairNotice, lairRoundDue, lairTokens, liftStop, sendLairNotice, startsBelow, tellCountPassed, tellHeld, tellLegendary } from './lairTurn';
import { skipCardsOpen, turnPassRefusal } from './combatEvents';
import { cardsOfTurn } from './reactions';
import { leadersOf } from './companionTurn';
import { playsSheet } from '../utils/standIns';

/** What a send needs of a socket; a connected one and a fetched one both have it. */
export type Recipient = Pick<AuthenticatedFields, 'userId' | 'role'> & {
  id?: string;
  emit(event: 'initiative.state', state: CombatState): unknown;
  emit(event: 'initiative.ask', ask: InitiativeAsk): unknown;
  emit(event: 'initiative.missing', missing: InitiativeMissing): unknown;
  emit(event: 'dice.rolled' | 'dice.rolled.secret', roll: Record<string, unknown>): unknown;
};

/**
 * The sockets in the campaign that are sent `token` at all: every GM's, and
 * a player's when the token stands on the map the campaign is showing and the
 * role filter keeps it for them (visible, on their plane). The dice log entry for a token's roll goes to these and no one
 * else, so a hidden or off-plane combatant the tracker keeps from a player is
 * not announced to them by its roll.
 */
async function recipientsSentToken(
  io: Server,
  campaignId: string,
  token: ReturnType<typeof readTokens>[number],
  mapId: string
): Promise<Recipient[]> {
  const recipients = (await campaignSockets(io, campaignId)).map((s) => s as unknown as Recipient);
  const [campaign, map] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }),
    prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true, ...FOG_SELECT } }),
  ]);
  const cover = partyKnown(await fogCoverOf(campaignId, map));
  // A token on a map the table is not showing is sent to no player at all.
  if (campaign?.currentMapId !== mapId) return stillInCampaign(recipients, campaignId).filter((r) => r.role === 'GM');
  const playerIds = recipients.filter((r) => r.role !== 'GM' && r.userId).map((r) => r.userId as string);
  const spiritVisibility = await getSpiritVisibilityBatch(campaignId, playerIds);
  return stillInCampaign(recipients, campaignId).filter((r) => {
    if (r.role === 'GM') return true;
    if (!r.userId) return false;
    return filterTokensByRole(cover, [token], r.role ?? 'PLAYER', spiritVisibility.get(r.userId) ?? false, r.userId).length > 0;
  });
}

/**
 * A player's or a spectator's copy of the table map's tokens, with a token's
 * character named only where the map sends them that token (tokensSentTo,
 * which the map's own copy asks too): on a lit map, one in their sight, and
 * on any other map, every one the role filter keeps. The order still lists
 * a combatant out of their sight, and a player's character under the
 * painted fog (services/fogCover.ts partyKnown), so its name and picture stay; its
 * character goes, so the order tells them no more than the map does. Where
 * the map does send it, an NPC sheet is named only as the map names it
 * (`sheetIdSent`, services/sheetHp.ts sheetIdsSentTo).
 */
function tokensForOrder(cover: FogCover, map: MapTokenSight | undefined, role: string, spiritVisible: boolean, userId: string, sheetIdSent: SheetIdSent): CombatantSource[] {
  if (!map) return [];
  const forRole = filterTokensByRole(partyKnown(cover), readTokens(map.tokens), role, spiritVisible, userId, sheetIdSent);
  const sent = new Set(tokensSentTo(cover, map, role, spiritVisible, userId).map((t) => t.id));
  return forRole.map((t) => (sent.has(t.id) ? t : { ...t, characterId: null }));
}

/**
 * The forms among these combatants, as `reader` may know them. A character's goes with its sheet read whole, as
 * `character.form.started` names it (services/transform.ts), and only where the order names them that character. A
 * creature's is the DM's alone (utils/creatureForms.ts).
 */
async function formsIn(campaignId: string, state: CombatState, readers: readonly Recipient[]): Promise<(reader: Recipient, tokens: CombatantSource[]) => CombatantSource[]> {
  const ids = [...new Set(state.combatants.flatMap((c) => c.characterId ?? []))];
  // The name alone: a sheet may be large, and the order is sent often.
  const rows = ids.length === 0 ? [] : await prisma.$queryRaw<Array<{ id: string; userId: string; npc: boolean | null; form: string }>>`
    SELECT id, "userId", npc, data #>> '{hp,form,name}' AS form FROM "Character"
    WHERE id IN (${Prisma.join(ids)}) AND "campaignId" = ${campaignId} AND data #>> '{hp,form,name}' IS NOT NULL`;
  const whole = rows.length === 0 ? null : (await sheetReadRule(campaignId, rows, readers)).whole;
  const formOf = (reader: Recipient, token: CombatantSource): string | undefined => {
    if (!token.characterId) return reader.role === 'GM' ? formOfToken(token)?.name : undefined;
    const row = rows.find((r) => r.id === token.characterId);
    return row && whole!(reader, row) ? row.form : undefined;
  };
  return (reader, tokens) => tokens.map((token) => ({ ...token, form: formOf(reader, token) }));
}

/** Campaigns with a send started and not yet made: one that is overtaken leaves what it had to say to the send that overtook it, a `changed` one too. */
const owedToAll = new Set<string>();

/** The copy each socket was last sent, as a digest, by campaign: a member whose copy is still that one is sent nothing. */
const lastSent = new Map<string, Map<string, string>>();
/** A socket is gone: its copies go with it. */
export function forgetSocketOrders(socketId: string): void {
  forgetAsksTold(socketId);
  for (const [campaignId, sent] of lastSent) if (sent.delete(socketId) && sent.size === 0) lastSent.delete(campaignId);
}
/** Forget them: for tests that put a fight in place without sending it. */
export const forgetSentOrders = (): void => { lastSent.clear(); forgetAsksTold(); };
/** How many sockets' copies are kept for a campaign: for tests. */
export const sentOrdersKept = (campaignId: string): number => lastSent.get(campaignId)?.size ?? 0;
const digest = (order: CombatState): string => createHash('sha1').update(JSON.stringify(order)).digest('base64');

/**
 * Send the order to the given sockets, or to every socket in the campaign,
 * each as they may see it. The combatants' tokens are read as they are now,
 * so a name, picture or hit points the GM changes follow the token, and a
 * player's copy goes through the same role filter as the map itself: a hidden
 * token's entry, one on a map the campaign is not showing, and hit points
 * behind a bar the GM keeps off, never reach them, nor the character of a
 * combatant the map does not send them (tokensForOrder). The stored state is the GM's view and is not changed.
 * Of a send to everyone a member hears only where their copy is not the one they were last sent, so nobody can tell that
 * something happened to a creature they are not sent; the given sockets are always answered. `changed`: compared with
 * their copy as it stood before the caller's change instead (websocket/changedOnly.ts).
 */
export async function sendInitiativeState(io: Server, campaignId: string, only?: Recipient[], changed: ChangedOnly | undefined = only ? undefined : ChangedOnly.now()): Promise<void> {
  const state = getCombatState(campaignId);
  const version = getVersion(campaignId);
  // A send to everyone is numbered; a reply to one socket takes the number
  // of the last send to everyone.
  // Priming records copies and sends none, so it overtakes no send on its way.
  const sendNumber = only || changed?.priming ? latestSend(campaignId) : startSend(campaignId);
  // Before this one's own: a `changed` send alone tells only what its caller changed.
  const owed = owedToAll.has(campaignId);
  if (!only && !changed?.priming) owedToAll.add(campaignId);
  // A change that lands while this send is still reading starts its own
  // send with the newer state or tokens; this one would arrive after it and
  // show the older, so it is dropped instead. Checked before every emit.
  const overtaken = () => getVersion(campaignId) !== version || latestSend(campaignId) !== sendNumber;
  const recipients: Recipient[] = only ?? (await campaignSockets(io, campaignId)).map((s) => s as unknown as Recipient);
  if (recipients.length === 0 && !only) owedToAll.delete(campaignId);
  if (recipients.length === 0 || overtaken()) return;
  const sent = lastSent.get(campaignId) ?? new Map<string, string>();
  lastSent.set(campaignId, sent);
  // Sockets that are gone.
  if (!only) for (const id of [...sent.keys()]) if (!recipients.some((r) => r.id === id)) sent.delete(id);
  const send = (r: Recipient, order: CombatState) => {
    const copy = digest(order);
    const news = r.id === undefined || sent.get(r.id) !== copy;
    const passes = changed ? changed.passes(r, 'initiative.state', order) || (!changed.priming && news && owed) : !!only || r.role === 'GM' || news;
    if (!passes) return;
    if (r.id !== undefined) sent.set(r.id, copy);
    r.emit('initiative.state', order);
  };

  // Nothing in the order means nothing to look up: every client asks for
  // the state when it opens a campaign, and a reply that costs several
  // queries for an empty list was the most expensive request a member could
  // repeat.
  if (state.combatants.length === 0) {
    const nothing = new Map<string, CombatantSource>();
    for (const r of stillInCampaign(recipients, campaignId)) {
      send(r, projectCombatState(state, nothing, r.role === 'GM', deathSaveRolledNow(campaignId)));
      if (changed?.priming) continue;
      if (r.role === 'GM') tellMissing(campaignId, r, state, [], null, !!only);
      else tellAsks(campaignId, r, state, [], !!only);
    }
    if (!only && !changed?.priming) owedToAll.delete(campaignId);
    return;
  }

  const mapIds = [...new Set(state.combatants.map((c) => c.mapId))];
  const [maps, campaign] = await Promise.all([
    prisma.map.findMany({
      where: { id: { in: mapIds }, campaignId },
      select: { id: true, tokens: true, lightingEnabled: true, globalIllumination: true, wallSegments: true, lights: true, feetPerSquare: true, ...FOG_SELECT },
    }),
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true, automation: true, rules: true, ...TIME_OF_DAY_SELECT } }),
  ]);
  const tokens = maps.flatMap((m) => readTokens(m.tokens));
  // A player is sent the map the campaign is showing and no other, so the
  // order names for them only what stands on it. A combatant on a prepared
  // map, added there or moved there mid-fight, stays the GM's.
  const onTable = maps.find((m) => m.id === campaign?.currentMapId);
  // With its Global light as the time of day leaves it (utils/lightsDecide.ts).
  // Magical darkness counts for what a player is sent (services/areaZones.ts).
  const shown = onTable && await withMagicalDarkness({ ...onTable, globalIllumination: effectiveGlobalIllumination(onTable.globalIllumination, campaign) });
  const playerIds = recipients.filter((r) => r.role !== 'GM' && r.userId).map((r) => r.userId as string);
  const [spiritVisibility, cover] = await Promise.all([getSpiritVisibilityBatch(campaignId, playerIds), fogCoverOf(campaignId, onTable)]);
  const budgets = await budgetsOf(campaignId, state, tokens, campaign);
  const withForms = await formsIn(campaignId, state, recipients);
  if (overtaken()) return;
  const byId = sourcesById(tokens);

  // That the acting creature's death save is made this turn is one of its sheet's death saves: a player hears it only where
  // they may read those (services/sheetHp.ts).
  const savedNow = deathSaveRolledNow(campaignId);
  const actingId = savedNow ? state.combatants.find((c) => c.tokenId === state.currentTokenId)?.characterId : null;
  const acting = actingId ? await prisma.character.findFirst({ where: { id: actingId, campaignId }, select: { id: true, userId: true } }) : null;
  const mayHearSave = acting ? await sheetHpRule(campaignId, [acting], recipients) : null;
  // A combatant's sheet named to a player as the map names it (services/sheetHp.ts sheetIdsSentTo).
  // Without the hit points behind a hidden name (tokenSheetIdsSentTo): the order shows no bound token's, and says nothing new here.
  const sheetIdsOf = await sheetIdsSentTo(campaignId, recipients, shown ? readTokens(shown.tokens).map((t) => t.characterId) : []);
  // A death save still owed from a passed turn: the GM is told of every one, a player of their own characters' only.
  const owedSaves = deathSavesOwedNow(campaignId);
  const owners = owedSaves.length ? await prisma.character.findMany({ where: { id: { in: owedSaves }, campaignId }, select: { id: true, userId: true } }) : [];
  // What those asked for add to their d20, worked out as a player's own roll is.
  const onMap = onTable ? readTokens(onTable.tokens) : [];
  const due = new Set(changed?.priming || playerIds.length === 0 ? [] : openAsks(campaignId, state).map((c) => c.tokenId));
  const asked = onMap.filter((t) => due.has(t.id));
  const resolved = onTable && asked.length > 0 ? await resolveInitiative({ campaignId, userId: '', role: 'PLAYER' }, onTable.id, asked, onMap) : null;
  if (overtaken()) return;
  for (const r of stillInCampaign(recipients, campaignId)) {
    if (r.role === 'GM') {
      send(r, projectCombatState(state, byId(withForms(r, tokens)), true, deathSaveRolledNow(campaignId), undefined, budgets?.gm, owedSaves));
      if (!changed?.priming) tellMissing(campaignId, r, state, tokens, campaign?.currentMapId ?? null, !!only);
      continue;
    }
    if (!r.userId) continue;
    const forRole = tokensForOrder(cover, shown, r.role ?? 'PLAYER', spiritVisibility.get(r.userId) ?? false, r.userId, sheetIdsOf(r));
    const own = r.role === 'SPECTATOR' ? [] : owners.filter((c) => playsSheet(r.userId, c)).map((c) => c.id);
    send(r, projectCombatState(state, byId(withForms(r, forRole)), false, savedNow && !!acting && !!mayHearSave?.(r, acting), r.userId, budgets?.told, own));
    // After the order, which lists the creatures it names; only those this member's order has.
    if (!changed?.priming) tellAsks(campaignId, r, state, tokens.filter((t) => forRole.some((sent) => sent.id === t.id)), !!only, (tokenId) => resolved?.get(tokenId)?.bonus);
  }
  if (!only && !changed?.priming) owedToAll.delete(campaignId);
}

/**
 * Send the order again after something changed, and never let that fail the
 * change: the state or the token is already saved by the time this runs, so
 * a database blip here used to tell the GM "Failed to add to initiative"
 * for an addition that had been made, and a retry was refused as a
 * duplicate. The next change, or a client's request on reconnect, catches
 * everyone up.
 */
export async function resendInitiativeState(io: Server, campaignId: string, changed?: ChangedOnly): Promise<void> {
  try {
    await sendInitiativeState(io, campaignId, undefined, changed);
  } catch (error) {
    logger.warn('initiative.state fan-out failed; the change stands', { err: error, campaignId });
  }
}

/**
 * The same from a REST route, which has no socket server in hand. A member's
 * copy of the order depends on their plane, their role and each token, so
 * the routes that change any of those call this. Skipped while nothing is in
 * the order, unless told otherwise (a deletion that emptied it still has to
 * be sent).
 */
export async function resendInitiative(campaignId: string, options: { evenWhenEmpty?: boolean } = {}): Promise<void> {
  if (!options.evenWhenEmpty && getCombatState(campaignId).combatants.length === 0) return;
  let io: Server;
  try {
    io = getSocketInstance();
  } catch {
    return;
  }
  await resendInitiativeState(io, campaignId);
}

/**
 * Store tokens' initiative on their map, in the list as it is under the map's
 * lock like every other write to a map's tokens, all in one write. A token no
 * longer on the map is left alone; the answer is those that were there, as
 * they were under the lock.
 */
async function setTokenInitiatives(mapId: string, values: ReadonlyMap<string, number | null>): Promise<Map<string, MapToken>> {
  return withMapsLocked([mapId], async (tx) => {
    const fresh = await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } });
    const there = new Map<string, MapToken>();
    const tokens = readTokens(fresh.tokens).map((t) => {
      if (!values.has(t.id)) return t;
      there.set(t.id, t);
      return { ...t, initiative: values.get(t.id) ?? null };
    });
    if (there.size > 0) await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    return there;
  });
}

/** The same for one token; false where it is no longer on the map. */
const setTokenInitiative = async (mapId: string, tokenId: string, value: number | null): Promise<boolean> =>
  (await setTokenInitiatives(mapId, new Map([[tokenId, value]]))).has(tokenId);

type MapToken = ReturnType<typeof readTokens>[number];

/**
 * Tells which of some tokens every member who is not a GM is sent, online or
 * not: they stand on the map the table is showing, and the role filter keeps
 * them for each member (visible, on their plane). A roll for a token some
 * player is not sent is stored and sent as a secret roll.
 */
async function everyPlayersSight(campaignId: string, mapId: string): Promise<(tokens: readonly MapToken[]) => Set<string>> {
  const [campaign, members, map] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }),
    prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } }),
    prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true, ...FOG_SELECT } }),
  ]);
  const cover = partyKnown(await fogCoverOf(campaignId, map));
  if (campaign?.currentMapId !== mapId) return () => new Set();
  const spiritVisibility = await getSpiritVisibilityBatch(campaignId, members.map((m) => m.userId));
  return (tokens) => {
    const sent = members.map((m) => new Set(filterTokensByRole(cover, [...tokens], m.role, spiritVisibility.get(m.userId) ?? false, m.userId).map((t) => t.id)));
    return new Set(tokens.map((t) => t.id).filter((id) => sent.every((ids) => ids.has(id))));
  };
}

/** Who acts on the order: the GM over REST or a member's socket. */
export interface InitiativeActor {
  campaignId: string;
  userId: string;
  role: string | undefined;
}

/** A refusal carries the socket's error message; status is what REST answers with it. */
export type InitiativeOutcome<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; status: 400 | 403 | 404 | 409; error: string };

const refuse = (status: 400 | 403 | 404 | 409, error: string) => ({ ok: false as const, status, error });

/** Send the order to every member, each as they may see it, after a change. */
async function broadcastInitiativeState(io: Server, campaignId: string) {
  await resendInitiativeState(io, campaignId);
}

/** A bound token's hit points are its sheet's: what it may still carry from before it was bound is out of date. By `stored`, as a recipient may not be told that it is bound. */
function sourcesById(stored: readonly CombatantSource[]) {
  const bound = new Set(stored.flatMap((t) => (t.characterId ? [t.id] : [])));
  return (list: readonly CombatantSource[]) => new Map(list.map((t) => [t.id, bound.has(t.id) ? { ...t, hp: null } : t]));
}

/**
 * The order as a GM sees it, with each combatant's token as it is now, for
 * REST to answer with. Built as sendInitiativeState builds the GM's copy,
 * without sending anything.
 */
export async function initiativeForGM(campaignId: string): Promise<CombatState> {
  const state = getCombatState(campaignId);
  if (state.combatants.length === 0) return projectCombatState(state, new Map(), true);
  const [maps, campaign] = await Promise.all([
    prisma.map.findMany({
      where: { id: { in: [...new Set(state.combatants.map((c) => c.mapId))] }, campaignId },
      select: { tokens: true },
    }),
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true, rules: true } }),
  ]);
  const tokens = maps.flatMap((m) => readTokens(m.tokens));
  return projectCombatState(state, sourcesById(tokens)(tokens), true, false, undefined, (await budgetsOf(campaignId, state, tokens, campaign))?.gm, deathSavesOwedNow(campaignId));
}

/** Add a token to the combatant list. */
export async function addCombatant(io: Server, actor: InitiativeActor, data: { tokenId: string; mapId: string }): Promise<InitiativeOutcome> {
  const { tokenId, mapId } = data;
  if (!tokenId || !mapId) return refuse(400, 'tokenId and mapId required');
  const outcome = await addCombatants(io, actor, { tokenIds: [tokenId], mapId });
  if (!outcome.ok) return outcome;
  // Idempotent — don't add duplicates
  return outcome.added.length > 0 ? { ok: true } : refuse(409, 'Token is already in initiative');
}

/**
 * Add tokens of one map to the combatant list in one change, sent once: `added` are those that were not in it, `missing` those no longer
 * on the map, left out. Of the added, those of `surprised` are marked so, which the start of the fight keeps (startCombat). `fight`: refused where the
 * fight runs (`before`) or does not (`running`), and while it runs nobody who is in the order already is marked.
 */
export async function addCombatants(io: Server, actor: InitiativeActor, data: { tokenIds: readonly string[]; mapId: string; surprised?: ReadonlySet<string>; fight?: 'before' | 'running' }): Promise<InitiativeOutcome<{ added: string[]; missing: string[] }>> {
  const { mapId } = data;
  const map = await prisma.map.findUnique({ where: { id: mapId } });
  if (!map || map.campaignId !== actor.campaignId) return refuse(404, 'Map not found');

  const onMap = new Map(readTokens(map.tokens).map((t) => [t.id, t]));
  const named = [...new Set(data.tokenIds)];
  const tokens = named.flatMap((id) => onMap.get(id) ?? []);
  const missing = named.filter((id) => !onMap.has(id));
  if (tokens.length === 0) return refuse(404, 'Token not found');
  // Before the order is read: from there to its write nothing is awaited.
  const leaders = await leadersOf(actor.campaignId, tokens);

  const state = getCombatState(actor.campaignId);
  if (data.fight === 'before' && state.active) return refuse(409, FIGHT_RUNS);
  if (data.fight === 'running' && !state.active) return refuse(409, NO_FIGHT);
  const joining = tokens.filter((t) => !state.combatants.some((c) => c.tokenId === t.id));
  if (!state.active) for (const c of state.combatants) if (data.surprised?.has(c.tokenId)) c.surprised = true;
  if (joining.length === 0 && (state.active || !data.surprised?.size)) return { ok: true, added: [], missing };

  const entries = joining.map((token): CombatantEntry => ({
    tokenId: token.id,
    mapId,
    name: token.name,
    imageUrl: token.imageUrl || '',
    // Always null, never `token.initiative`.
    //
    // A rolled value is persisted onto the map token, and ending combat
    // clears only the in-memory order — so the number outlives the fight it
    // was rolled for. Seeding from it meant a token joining a *new* fight
    // arrived carrying its result from the last one, already placed in the
    // order before anyone had rolled.
    //
    // Joining the order and having a place in it are separate steps: a
    // combatant sorts to the bottom as "—" until something rolls for it.
    initiative: null,
    hp: token.characterId ? null : token.hp ?? null,
    type: token.type ?? 'npc',
    disposition: token.disposition ?? null,
    characterId: token.characterId ?? null,
    economy: freshEconomy(),
    ...(data.surprised?.has(token.id) && { surprised: true as const }),
    ...(leaders.has(token.id) && { follows: leaders.get(token.id)! }),
  }));

  state.combatants = sortCombatants([...state.combatants, ...entries]);
  setCombatState(actor.campaignId, state);
  await broadcastInitiativeState(io, actor.campaignId);
  if (state.active) await sleepersIntoFight(actor.campaignId, entries);
  logger.debug('initiative.add', { names: joining.map((t) => t.name), campaignId: actor.campaignId });
  return { ok: true, added: joining.map((t) => t.id), missing };
}

/**
 * Ask the players for initiative (services/initiativeAsks.ts): those of these combatants, or of every one, that have no value yet and a player
 * to roll for them. A combatant whose player rolled already and whose value the DM took away may be rolled for once more. `unasked`: those without a
 * value that nobody is asked for, the DM's to roll.
 */
export async function askInitiative(io: Server, campaignId: string, tokenIds?: readonly string[]): Promise<InitiativeOutcome<{ asked: string[]; unasked: string[] }>> {
  const waiting = () => getCombatState(campaignId).combatants.filter((c) => c.initiative === null && (!tokenIds || tokenIds.includes(c.tokenId)));
  if (getCombatState(campaignId).active) return refuse(409, FIGHT_RUNS);
  if (getCombatState(campaignId).combatants.length === 0) return refuse(409, 'Add combatants before asking for initiative');
  const [campaign, maps] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }),
    prisma.map.findMany({ where: { id: { in: [...new Set(waiting().map((c) => c.mapId))] }, campaignId }, select: { id: true, tokens: true } }),
  ]);
  // A player is sent the map the table is on and no other.
  const playable = await playedTokens(campaignId, readTokens(maps.find((m) => m.id === campaign?.currentMapId)?.tokens));
  // Read again: a roll or the start may have come meanwhile.
  const state = getCombatState(campaignId);
  if (state.active) return refuse(409, FIGHT_RUNS);
  const [asked, unasked] = [true, false].map((ask) => waiting().filter((c) => playable.has(c.tokenId) === ask).map((c) => c.tokenId));
  if (asked.length > 0) {
    // Not one whose player is rolling now: that roll brings the value.
    for (const id of asked) if (!rollUnderWay(campaignId, id)) markPlayerRolled(campaignId, id, false);
    state.asked = [...new Set([...(state.asked ?? []), ...asked])];
    setCombatState(campaignId, state);
    await broadcastInitiativeState(io, campaignId);
    await releaseClock(campaignId);
  }
  return { ok: true, asked, unasked };
}
export const FIGHT_RUNS = 'Combat has started already';
export const NO_FIGHT = 'No fight is running';

/** Remove a token from the combatant list; `removed` is false when it was not in it. */
export async function removeCombatant(io: Server, actor: InitiativeActor, data: { tokenId: string }): Promise<InitiativeOutcome<{ removed: boolean }>> {
  const { tokenId } = data;
  if (!tokenId) return refuse(400, 'tokenId required');

  // The turn passes on, and an emptied order ends the fight, as when a
  // combatant's token is deleted (withoutCombatants).
  const before = { ...getCombatState(actor.campaignId) };
  const next = withoutCombatants(getCombatState(actor.campaignId), (c) => c.tokenId === tokenId);
  if (next) setCombatState(actor.campaignId, next);
  await broadcastInitiativeState(io, actor.campaignId);
  if (next && next.currentTokenId !== before.currentTokenId) {
    await tellCountPassed(io, actor.campaignId, before.lairRound);
    await onTurnChange(io, actor.campaignId, turnChange(before, next));
    await promptDeathSave(io, actor.campaignId);
  }
  if (next) await settleAfterFight(actor.campaignId, before.combatants.filter((c) => c.tokenId === tokenId));
  // The last one left: the fight is over.
  if (before.active && next && !next.active) {
    await forgetEncounters(io, actor.campaignId, 'ended');
    await nightAfterFight(actor.campaignId, before.round);
  }
  await chaseFollowsFight(io, actor.campaignId);
  return { ok: true, removed: next !== null };
}

/** Set a token's initiative value by hand, on its map and in the order. */
export async function setInitiative(
  io: Server,
  actor: InitiativeActor,
  data: { tokenId: string; mapId: string; value: number | null },
): Promise<InitiativeOutcome> {
  const { tokenId, mapId, value } = data;
  if (!tokenId || !mapId) return refuse(400, 'tokenId and mapId required');
  if (value !== null && typeof value !== 'number') return refuse(400, 'value must be a number or null');

  // Persist to DB token record
  const map = await prisma.map.findUnique({ where: { id: mapId } });
  if (!map || map.campaignId !== actor.campaignId) return refuse(404, 'Map not found');

  await setTokenInitiative(mapId, tokenId, value);

  // Update in-memory combat state
  const state = getCombatState(actor.campaignId);
  const combatantIndex = state.combatants.findIndex((c) => c.tokenId === tokenId);
  if (combatantIndex !== -1) {
    const entry = state.combatants[combatantIndex];
    // The DM's own number: for a first turn it is the one the second counts from; for a second turn it stands.
    if (entry.secondTurn?.now) delete entry.secondTurn;
    setInitiativeValue(entry, value);
    state.combatants = sortCombatants(state.combatants);
    setCombatState(actor.campaignId, state);
  }

  await broadcastInitiativeState(io, actor.campaignId);
  logger.debug('initiative.set', { tokenId, value, campaignId: actor.campaignId });
  return { ok: true };
}

/**
 * A player's check before their roll, run where the roll has read the token
 * and the order and before it awaits anything more: the refusal to send, or
 * null to go on. The socket handler supplies it; a GM's roll has none.
 */
export type PlayerRollGate = (
  token: ReturnType<typeof readTokens>[number],
  existingIndex: number,
  state: CombatState,
) => string | null;

/** Whether a token may not be named in front of everyone: obscured, or its name hidden by the GM. */
const isUnnamed = (token: MapToken): boolean => token.obscured === true || token.nameHidden === true;

/** What a token rolls: null where nothing system-specific applies. `hiddenCounts`: a condition players are not sent changed it (one only the GM sees, or any of an obscured token), so the dice would tell of it. */
interface ResolvedInitiative { resolution: ReturnType<typeof resolveCharacterInitiative>; hiddenCounts: boolean; /** The character's reroll rules for the d20 (Lucky), named as whoever reads the roll may. */ rerolls: ReturnType<typeof rerollsFor>; /** What is added to the d20, as its player is told before the roll: without an aura whose holder not every player is sent. Undefined where nothing is rolled. */ bonus?: number }

/**
 * What auras add to these tokens' initiative (a generic aura's `initiative`, effects/aura.ts), by token id. `hidden`: one comes
 * from a holder that not every player is sent, so the dice would tell of it.
 * shortcut: any other table effect's bonus is not counted, as before; read every row here once that is wanted.
 */
async function initiativeAuras(campaignId: string, mapId: string, tokens: readonly MapToken[], onMap: readonly MapToken[]): Promise<Map<string, { bonus: number; /** Of it, what holders every player is sent give. */ seen: number; hidden: boolean }>> {
  const rows = await prisma.activeEffect.findMany({
    where: { campaignId, pending: false, effect: { path: ['source', 'kind'], equals: 'area' } }, select: { effect: true, targetTokenId: true, targetCharacterId: true },
  });
  const giving = rows.flatMap((row) => {
    const [effect] = readEffects([row.effect]) ?? [];
    const holder = effect && auraHolderOf(effect);
    const bonus = (effect?.modifiers ?? []).reduce((sum, m) => (m.kind === 'bonus' && m.target === 'initiative' && typeof m.amount === 'number' ? sum + m.amount : sum), 0);
    return holder && bonus !== 0 ? [{ ...row, holder, bonus }] : [];
  });
  if (giving.length === 0) return new Map();
  const sent = await everyPlayersSight(campaignId, mapId).then((sentOf) => sentOf(onMap.filter((t) => giving.some((g) => g.holder === t.id))), () => new Set<string>());
  return new Map(tokens.flatMap((token) => {
    const own = giving.filter((g) => g.targetTokenId === token.id || (!!token.characterId && g.targetCharacterId === token.characterId));
    const bonus = own.reduce((sum, g) => sum + g.bonus, 0);
    const seen = own.reduce((sum, g) => (sent.has(g.holder) ? sum + g.bonus : sum), 0);
    return own.length === 0 ? [] : [[token.id, { bonus, seen, hidden: own.some((g) => !sent.has(g.holder)) }] as const];
  }));
}

/**
 * Work out what initiative actually means for these tokens.
 *
 * The server decides, not the client. It has to: this is the only side
 * holding the character sheet, and Horror d100 has no initiative roll
 * at all — combatants are ranked by Dexterity — which a client-supplied
 * dice expression cannot express. Deciding here also means the tracker's
 * die and the map menu produce the same number by construction rather
 * than by both remembering to compute it the same way.
 */
async function resolveInitiative(actor: InitiativeActor, mapId: string, tokens: readonly MapToken[], onMap: readonly MapToken[]): Promise<Map<string, ResolvedInitiative>> {
  const { campaignId } = actor;
  const characterIds = [...new Set(tokens.flatMap((t) => (t.characterId ? [t.characterId] : [])))];
  const [campaign, characters] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { gameSystem: true, automation: true, rules: true, trackEncumbrance: true } }),
    // Only characters of this campaign. Character ids are visible to
    // every member of any shared campaign, and anyone can be the GM of a
    // campaign they create, so a token bound to someone else's character
    // must not read that sheet.
    characterIds.length ? prisma.character.findMany({ where: { id: { in: characterIds }, campaignId }, select: { id: true, userId: true, gameSystem: true, data: true } }) : [],
  ]);
  const resolved = new Map<string, ResolvedInitiative>();
  const auras = await initiativeAuras(campaignId, mapId, tokens, onMap);
  for (const token of tokens) {
    const tokenConditions = Array.isArray(token.conditions) ? token.conditions : [];
    const table = { automation: campaign?.automation, rules: campaign?.rules, tokenConditions };
    const hidden = new Set((token.hiddenConditions ?? []).map((c) => c.trim().toLowerCase()));
    const shown = tokenConditions.filter((c) => !hidden.has(c.trim().toLowerCase()));
    const character = characters.find((c) => c.id === token.characterId);
    let resolution: ResolvedInitiative['resolution'] = null;
    let hiddenCounts = false;
    let rerolls: ResolvedInitiative['rerolls'] = [];
    if (character) {
      // A sheet still in an older shape is read converted, nothing written. Its conditions and the token's count as on the sheet's own roll.
      const sheet = sheetAsRead(character.gameSystem, character.data);
      const formDexterity = (await formViewOf(sheet))?.abilities.dex.score;
      const resolve = (data: unknown, conditions: readonly string[]) => resolveCharacterInitiative(character.gameSystem, data, { ...table, tokenConditions: conditions, trackEncumbrance: campaign?.trackEncumbrance }, formDexterity);
      const told = resolve(sheetWithoutHiddenConditions(sheet), shown);
      // As below: a player rolls by what they are told of it.
      resolution = actor.role === 'GM' ? resolve(sheet, tokenConditions) : told;
      // The rule's name tells of the sheet: kept as services/dice.ts keeps it.
      if (character.gameSystem === 'FIFTH_EDITION') rerolls = rerollsFor(collectSheetFeatures(sheet), 'initiative');
      if (rerolls.length > 0 && (isUnnamed(token) || !(await sheetReadByAll(campaignId, character)))) rerolls = rerolls.map((r) => ({ ...r, reason: 'Reroll' }));
      hiddenCounts = resolution?.label !== (token.obscured === true ? resolve({ ...(sheet as object), conditions: [] }, []) : told)?.label;
    }
    if (!resolution && token.statBlock) {
      const resolve = (conditions: readonly string[]) => resolveStatBlockInitiative(campaign?.gameSystem ?? null, token.statBlock, { ...table, tokenConditions: conditions });
      // A player rolling for a creature of theirs rolls by what they are told of it.
      resolution = resolve(actor.role === 'GM' ? tokenConditions : shown);
      // The others are sent no condition of an obscured token (utils/tokenMask.ts maskObscuredToken).
      hiddenCounts = resolution?.label !== resolve(token.obscured === true ? [] : shown)?.label;
    }
    // A fixed score is the number itself, which the order shows: what the DM hides is left out of it.
    const fixed = campaign?.gameSystem === 'FIFTH_EDITION' && tableRulesOf(campaign.rules).initiativeVariant === 'fixed';
    if (fixed) {
      const told = (data: unknown) => (token.obscured === true ? [] : data);
      if (character) {
        const sheet = sheetAsRead(character.gameSystem, character.data);
        const open = sheetWithoutHiddenConditions(sheet);
        resolution = resolveCharacterInitiative(character.gameSystem, token.obscured === true ? { ...(open as object), conditions: [] } : open, { ...table, tokenConditions: told(shown) as string[], trackEncumbrance: campaign.trackEncumbrance }, (await formViewOf(sheet))?.abilities.dex.score);
      } else if (token.statBlock) {
        resolution = resolveStatBlockInitiative(campaign.gameSystem, token.statBlock, { ...table, tokenConditions: told(shown) as string[] });
      }
      hiddenCounts = false;
    }
    const aura = auras.get(token.id);
    const auraCounts = !!aura && resolution?.kind === 'roll' && tableRulesOf(campaign?.rules).initiativeVariant !== 'side';
    const bonus = resolution?.kind === 'fixed' ? undefined : Number(/[+-]\d+$/.exec(resolution?.expression ?? '')?.[0] ?? 0) + (auraCounts ? aura.seen : 0);
    if (auraCounts && aura.bonus !== 0 && resolution?.kind === 'roll') {
      resolution = { ...resolution, terms: aura.hidden && actor.role !== 'GM' ? undefined : [...(resolution.terms ?? []), { label: 'Aura', amount: aura.bonus, kind: 'effect' }], expression: `${resolution.expression}${formatModifier(aura.bonus)}`, label: `${resolution.label}${formatModifier(aura.bonus)}` };
      hiddenCounts ||= aura.hidden;
    }
    if (aura && resolution?.kind === 'fixed' && fixed) {
      resolution = { kind: 'fixed', value: resolution.value + aura.seen, label: `Score ${resolution.value + aura.seen}` };
    }
    // A player reads what a roll is made of for their own character alone, as effects.ts termsReadBy.
    if (resolution?.kind === 'roll' && actor.role !== 'GM' && !playsSheet(actor.userId, character)) resolution = { ...resolution, terms: undefined };
    resolved.set(token.id, { resolution, hiddenCounts, rerolls, bonus });
  }
  return resolved;
}

/** A roll made: `dice` null where the value is no roll. */
interface ThrownInitiative { value: number; dice: ReturnType<typeof rollDice> | null; expression: string; /** The total was rolled with real dice. */ typed?: TypedRoll; /** What was added to the die. */ terms?: RollTerm[] | null }

function throwInitiative(campaignId: string, { resolution, rerolls }: Pick<ResolvedInitiative, 'resolution' | 'rerolls'>, fallback: string, typed?: TypedRoll): ThrownInitiative {
  // No dice. The value *is* the answer.
  if (resolution?.kind === 'fixed') return { value: resolution.value, dice: null, expression: '' };
  if (typed) return { value: typed.total, dice: rollDice(typedExpression(typed)), expression: typedExpression(typed), typed };
  let expression = resolution ? resolution.expression : fallback;
  try {
    parseDiceExpression(expression);
  } catch {
    // A derived expression that will not parse is a bug on our side, not
    // the caller's — fall back rather than failing the player's roll.
    logger.warn('initiative.roll derived an unparseable expression', { usedExpression: expression, campaignId });
    expression = DEFAULT_INITIATIVE_EXPRESSION;
  }
  const dice = rollDice(expression, undefined, rerolls.length > 0 ? (sides, value) => rerollReason(rerolls, sides, value) : undefined);
  return { value: dice.total, dice, expression, terms: soundRollTerms(resolution?.terms, expression) };
}

/**
 * Put rolled tokens into the order, or give them their new place in it.
 *
 * Only a GM's roll adds a token, and only one that was not in the order when
 * the roll began (`inOrder`): one that was, and is gone now, was removed
 * meanwhile (or the fight ended), and stays out. A player's roll is refused
 * before unless the token is already a combatant.
 *
 * The order as it is now, not a copy read before the roll's awaits: a
 * concurrent roll re-sorts it, a remove shortens it, and the GM may have ended
 * the fight, which writing the old copy back would undo.
 */
function placeRolled(actor: InitiativeActor, mapId: string, rolled: ReadonlyArray<{ token: MapToken; value: number }>, inOrder: ReadonlySet<string>, /** leadersOf the tokens. */ leaders: ReadonlyMap<string, string>, arrange?: (sorted: CombatantEntry[]) => CombatantEntry[]): void {
  const current = getCombatState(actor.campaignId);
  let changed = false;
  for (const { token, value } of rolled) {
    const entry = current.combatants.find((c) => c.tokenId === token.id);
    if (!entry && (actor.role !== 'GM' || inOrder.has(token.id))) continue;
    changed = true;
    if (entry) {
      setInitiativeValue(entry, value);
      continue;
    }
    current.combatants.push({
      tokenId: token.id,
      mapId,
      name: token.name,
      imageUrl: token.imageUrl || '',
      initiative: value,
      hp: token.characterId ? null : token.hp ?? null,
      type: token.type ?? 'npc',
      disposition: token.disposition ?? null,
      characterId: token.characterId ?? null,
      ...(leaders.has(token.id) && { follows: leaders.get(token.id)! }),
    });
  }
  if (!changed) return;
  const sorted = sortCombatants(current.combatants);
  current.combatants = arrange ? arrange(sorted) : sorted;
  setCombatState(actor.campaignId, current);
}

/**
 * Store a roll in the dice history and announce it, but only when dice
 * were actually thrown. A Horror d100 character's initiative is
 * simply their Dexterity, and a dice-log entry claiming otherwise would
 * be a lie. The value still reaches everyone through the initiative
 * broadcast.
 *
 * The roll is stored and ordered by now: a failure to write its dice
 * log entry is logged, and the new order still goes out. `secret`: the roller
 * and the GM see it, in the history too. `together` is what a GM is told of a
 * roll made for several, beside the name everyone reads.
 */
async function logInitiative(io: Server, actor: InitiativeActor, mapId: string, { token, rolled, secret, together }: { token: MapToken; rolled: ThrownInitiative; secret: boolean; together?: string }): Promise<void> {
  const { campaignId } = actor;
  const { dice } = rolled;
  if (!dice) return;
  if (!secret) await bestEffort('initiative.once', () => endOnce(io, campaignId, { characterId: token.characterId, tokenId: token.id }, { kind: 'check', says: 'initiative' }));
  await bestEffort('initiative.roll dice log', async () => {
    const user = await prisma.user.findUnique({ where: { id: actor.userId }, select: { displayName: true } });
    // The server names the token; a name the client sends is not used.
    // An obscured token is stored and sent under the placeholder, except
    // to the player who rolled for it, who knows it. So is one whose name
    // the GM hides (Mistwarden, 2026-11-27).
    const publicName = isUnnamed(token) ? 'Unknown creature' : token.name;
    const again = dice.rolls.flatMap((r) => r.rerolls ?? []);
    const purposeFor = (name: string) => `${name} Initiative${again.length > 0 ? ` (${rerollLogText(again)})` : ''}${rolled.typed ? typedWords(rolled.typed) : ''}`;
    // Rolled while the fight runs (a creature that joins it): the round and turn, as services/dice.ts keeps them.
    const moment = fightMoment(campaignId);
    const facts: StoredRollFacts = { ...(moment && { fight: await storedFight(campaignId, moment, { userId: actor.userId, tokenId: token.id }) }), ...(rolled.terms && { terms: rolled.terms }) };
    const factsFor = (r: Recipient) => rollFactsSentTo({ userId: actor.userId, breakdown: facts }, r.userId, r.role === 'GM');
    const stored = await prisma.diceRoll.create({
      data: {
        campaignId,
        userId: actor.userId,
        expression: rolled.expression,
        result: rolled.value,
        breakdown: toJson({ ...dice, ...facts }),
        characterName: publicName,
        realName: together ?? (publicName !== token.name && token.name ? token.name : null),
        purpose: purposeFor(publicName),
        kind: 'initiative',
        label: publicName,
        secret,
      },
    });
    const rollData = {
      id: stored.id,
      userId: actor.userId,
      userName: user?.displayName ?? 'GM',
      characterName: publicName,
      expression: rolled.expression,
      result: rolled.value,
      breakdown: dice,
      purpose: purposeFor(publicName),
      kind: 'initiative',
      label: publicName,
      timestamp: stored.rolledAt.toISOString(),
      secret,
    };
    const named = { ...rollData, characterName: token.name, purpose: purposeFor(token.name), label: token.name };
    // A GM's copies also carry the name behind the placeholder; no one else's does.
    const forRole = <T extends object>(copy: T, role: string | undefined) => (role === 'GM' ? { ...copy, realName: stored.realName } : copy);
    const recipients = await recipientsSentToken(io, campaignId, token, mapId);
    for (const r of recipients) {
      const isRoller = r.userId === actor.userId;
      if (secret && !isRoller && r.role !== 'GM') continue;
      if (secret && !isRoller) {
        r.emit('dice.rolled.secret', { ...forRole(rollData, 'GM'), ...factsFor(r), originalRoller: actor.userId, isAuditView: true });
      } else {
        r.emit('dice.rolled', { ...forRole(isRoller ? named : rollData, r.role), ...factsFor(r) });
      }
    }
  });
}

/** The campaign's initiative variant; only 5E has any. */
export async function initiativeVariantOf(campaignId: string): Promise<InitiativeVariant> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { gameSystem: true, rules: true } });
  return campaign?.gameSystem === 'FIFTH_EDITION' ? tableRulesOf(campaign.rules).initiativeVariant : 'standard';
}

type Side = ReturnType<typeof initiativeSide>;

/** What a side has rolled, from `own` where it has a value, else from any of its combatants in the order but `not`. */
function sideValue(campaignId: string, side: Side, not: ReadonlySet<string> = new Set(), own?: string): number | null {
  const of = getCombatState(campaignId).combatants.filter((c) => initiativeSide(c) === side && !not.has(c.tokenId) && c.initiative !== null);
  const from = of.find((c) => c.tokenId === own) ?? of[0];
  return from ? rolledInitiative(from) : null;
}

/**
 * Side initiative: one die for a side. A side's other value is not taken, so that no die of the two leaves the sides mixed.
 */
function throwForSide(campaignId: string, what: Pick<ResolvedInitiative, 'resolution' | 'rerolls'>, other: number | null, typed?: TypedRoll): ThrownInitiative {
  let rolled = throwInitiative(campaignId, what, DEFAULT_INITIATIVE_EXPRESSION, typed);
  for (let tries = 0; !typed && rolled.value === other && tries < 20; tries += 1) rolled = throwInitiative(campaignId, what, DEFAULT_INITIATIVE_EXPRESSION);
  return rolled;
}

/** Give every combatant of a side its side's value, in the order and on its map token; with `unsetOnly` those that have none. */
async function shareWithSide(campaignId: string, side: Side, value: number, unsetOnly = false): Promise<void> {
  const mine = getCombatState(campaignId).combatants.filter((c) => initiativeSide(c) === side && rolledInitiative(c) !== value && (!unsetOnly || c.initiative === null));
  // Nobody to change: the order stays as it is, sorted by hand too.
  if (mine.length === 0) return;
  for (const mapId of new Set(mine.map((c) => c.mapId))) {
    await setTokenInitiatives(mapId, new Map(mine.filter((c) => c.mapId === mapId).map((c) => [c.tokenId, value])));
  }
  const state = getCombatState(campaignId);
  const ids = new Set(mine.map((c) => c.tokenId));
  for (const c of state.combatants) if (ids.has(c.tokenId)) setInitiativeValue(c, value);
  state.combatants = sortCombatants(state.combatants);
  setCombatState(campaignId, state);
}

/**
 * Roll initiative for a token. The GM may roll for anything on the map; any
 * other role only through `playerGate`, which decides whether they may. The
 * server works out what is rolled; a client's `expression` is a fallback
 * used for the GM alone. `typed` is the total rolled with real dice, taken for a combatant that has none yet.
 */
export async function rollInitiative(
  io: Server,
  actor: InitiativeActor,
  data: { tokenId: string; mapId: string; expression?: unknown; typed?: TypedRoll },
  playerGate: PlayerRollGate | null,
): Promise<InitiativeOutcome<{ value: number; rolled: boolean }>> {
  const { tokenId, mapId, expression } = data;
  if (!tokenId || !mapId) return refuse(400, 'tokenId and mapId required');
  if (expression !== undefined && typeof expression !== 'string') {
    return refuse(400, 'Invalid expression: it must be text, like 1d20+2');
  }

  // `expression` is now only a fallback for combatants the server cannot
  // work initiative out for itself — see the resolution below. Validate it
  // when one is sent, since it still reaches the dice roller in that case.
  if (expression !== undefined) {
    try { parseDiceExpression(expression); } catch (err) {
      if (err instanceof DiceParserError) return refuse(400, `Invalid expression: ${err.message}`);
      throw err;
    }
  }

  // Fetch token name from DB for logging, with the campaign's current map:
  // a prepared map is the GM's until they switch to it (canReadMap).
  const map = await prisma.map.findUnique({ where: { id: mapId }, include: { campaign: { select: { currentMapId: true } } } });
  if (!map || map.campaignId !== actor.campaignId || !canReadMap(actor.role, mapId, map.campaign.currentMapId)) {
    return refuse(404, 'Map not found');
  }

  const tokens = readTokens(map.tokens);
  const tokenIndex = tokens.findIndex((t) => t.id === tokenId);
  if (tokenIndex === -1) return refuse(404, 'Token not found');

  const token = tokens[tokenIndex];
  const state = getCombatState(actor.campaignId);
  const existingIndex = state.combatants.findIndex((c) => c.tokenId === tokenId);

  if (actor.role !== 'GM') {
    const refusal = playerGate ? playerGate(token, existingIndex, state) : 'Only the DM can roll initiative for any token';
    if (refusal) return refuse(403, refusal);
  }

  const work = async (): Promise<InitiativeOutcome<{ value: number; rolled: boolean }>> => {
    const what = (await resolveInitiative(actor, mapId, [token], tokens)).get(tokenId)!;
    // Nothing system-specific applies (a flexible sheet, a bare NPC token).
    //
    // A client-supplied expression is honoured only for the GM, who can set
    // any initiative value by hand anyway so gains nothing by lying. A player
    // always gets the default: they may control a token with no sheet and no
    // stat block (a GM can assign one to them), and without this they could
    // send `1d20+9999` and hand themselves the top of the order.
    const side = await initiativeVariantOf(actor.campaignId) === 'side' ? initiativeSide(token) : null;
    // A side is rolled once a fight. Only the DM's roll for one that has its value rolls the side anew.
    const hasValue = (getCombatState(actor.campaignId).combatants.find((c) => c.tokenId === tokenId)?.initiative ?? null) !== null;
    const shared = side && (actor.role !== 'GM' || !hasValue) ? sideValue(actor.campaignId, side, new Set(), tokenId) : null;
    const rolled: ThrownInitiative = shared !== null ? { value: shared, dice: null, expression: '' }
      : side ? throwForSide(actor.campaignId, what, sideValue(actor.campaignId, side === 'party' ? 'others' : 'party'), data.typed)
      : throwInitiative(actor.campaignId, what, actor.role === 'GM' && expression ? expression : DEFAULT_INITIATIVE_EXPRESSION, data.typed);

    // Persist to token, in the list as it is under the map's lock: the
    // copy fetched before the character lookups above is stale by now. A
    // token deleted meanwhile is not rolled for at all: the GM's roll used
    // to add it to the order anyway.
    if (!(await setTokenInitiative(mapId, tokenId, rolled.value))) {
      if (actor.role !== 'GM') markPlayerRolled(actor.campaignId, tokenId, false);
      return refuse(404, 'Token not found');
    }

    if (rolled.typed) byHand(actor.campaignId, { tokenId });
    const leaders = await leadersOf(actor.campaignId, [token]);
    placeRolled(actor, mapId, [{ token, value: rolled.value }], new Set(existingIndex === -1 ? [] : [tokenId]), leaders);
    if (side) await shareWithSide(actor.campaignId, side, rolled.value);

    const campaignId = actor.campaignId;
    // Where that cannot be read the roll stands, and its log entry is a secret one.
    const sent = await everyPlayersSight(campaignId, mapId).then((sentOf) => sentOf([token]), () => new Set<string>());
    await logInitiative(io, actor, mapId, { token, rolled, secret: what.hiddenCounts || !sent.has(tokenId) });

    await broadcastInitiativeState(io, campaignId);
    await onFeatureInitiative(io, campaignId, token.characterId);
    logger.debug('initiative.roll', {
      rolled: !!rolled.dice, result: rolled.value, name: token.name, campaignId,
    });
    return { ok: true, value: rolled.value, rolled: !!rolled.dice };
  };
  return actor.role === 'GM' ? work() : whileRolling(actor.campaignId, tokenId, work);
}

/** A token as the groups are made (initiativeGroups): no kind for one that rolls alone, and a mark on dice that would tell. */
function groupMember(token: MapToken, { resolution, hiddenCounts, rerolls }: ResolvedInitiative) {
  const expression = resolution?.kind === 'fixed' ? resolution.label : resolution?.expression ?? DEFAULT_INITIATIVE_EXPRESSION;
  const kind = { creatureTemplateId: isUnnamed(token) ? null : token.creatureTemplateId, expression: hiddenCounts ? `${expression} hidden` : expression };
  return { tokenId: token.id, characterId: token.characterId, ...kind, resolution, hiddenCounts, rerolls };
}

/**
 * Roll initiative for several tokens of a map at once, the GM's: identical
 * creatures share one roll (utils/rules/initiative.ts initiativeGroups), all
 * others roll alone. Resolved, rolled, stored and logged as rollInitiative
 * does each, with one write of the map, one change of the order and one send.
 * A creature that may not be named rolls alone: beside a named one with its
 * value, it would be known for the same. One whose dice a condition players are
 * not sent has changed shares a roll only with its like, never with one that
 * has the condition openly.
 *
 * Players are sent the order and the log as after single rolls. Nothing tells
 * them which tokens rolled together: a log row names one creature, no count,
 * and only one that all of them are sent by name; the count is in `realName`,
 * the GMs' alone, and the groups in the answer.
 */
export async function rollInitiativeGroup(
  io: Server,
  actor: InitiativeActor,
  data: { tokenIds: string[]; mapId: string; /** Leaves alone who has a value by the time the dice are placed (services/encounters.ts). */ unsetOnly?: true },
): Promise<InitiativeOutcome<{ rolls: Array<{ tokenIds: string[]; value: number }> }>> {
  const { campaignId } = actor;
  const map = await prisma.map.findUnique({ where: { id: data.mapId }, select: { campaignId: true, tokens: true } });
  if (!map || map.campaignId !== campaignId) return refuse(404, 'Map not found');
  const onMap = new Map(readTokens(map.tokens).map((t) => [t.id, t]));
  const tokens = [...new Set(data.tokenIds)].flatMap((id) => onMap.get(id) ?? []);
  if (tokens.length === 0) return refuse(404, 'Token not found');
  const inOrder = new Set(getCombatState(campaignId).combatants.map((c) => c.tokenId));

  const what = await resolveInitiative(actor, data.mapId, tokens, [...onMap.values()]);
  const members = tokens.map((token) => groupMember(token, what.get(token.id)!));
  const bySide = await initiativeVariantOf(campaignId) === 'side';
  const sides: Side[] = bySide ? [...new Set(tokens.map((t) => initiativeSide(t)))] : [];
  const inRoll = new Set(tokens.map((t) => t.id));
  let first: number | null = null;
  const thrown = bySide ? sides.map((side) => {
    const group = members.filter((m) => initiativeSide(onMap.get(m.tokenId)!) === side);
    // Those added to a side that has its value take it; a side rolled whole again is rolled anew.
    const held = sideValue(campaignId, side, inRoll);
    const other = first ?? sideValue(campaignId, side === 'party' ? 'others' : 'party', inRoll);
    const rolled: ThrownInitiative = held !== null ? { value: held, dice: null, expression: '' } : throwForSide(campaignId, group[0], other);
    first = rolled.value;
    return { group, rolled };
  }) : initiativeGroups(members).map((group) => ({ group, rolled: throwInitiative(campaignId, group[0], DEFAULT_INITIATIVE_EXPRESSION) }));

  const sentOf = await everyPlayersSight(campaignId, data.mapId);
  /** Who was given a value while this was worked out, with that value. */
  const valued = () => new Map(!data.unsetOnly ? [] : getCombatState(campaignId).combatants.flatMap((c) => (inRoll.has(c.tokenId) && c.initiative !== null ? [[c.tokenId, c.initiative] as const] : [])));
  const early = valued();
  const there = await setTokenInitiatives(data.mapId, new Map(thrown.flatMap(({ group, rolled }) => group.flatMap((m) => (early.has(m.tokenId) ? [] : [[m.tokenId, rolled.value] as const])))));
  const leaders = await leadersOf(campaignId, tokens);
  // From here to placeRolled nothing is awaited.
  const late = valued();
  const groups = thrown.map(({ group, rolled }) => ({ rolled, group: group.filter((m) => there.has(m.tokenId) && !late.has(m.tokenId)) })).filter(({ group }) => group.length > 0);
  if (groups.length === 0 && early.size + late.size === 0) return refuse(404, 'Token not found');

  // Of the tokens as they were under the lock: one hidden or obscured while the dice were worked out is not named.
  const sent = sentOf([...there.values()]);
  const values = new Map(groups.flatMap(({ group, rolled }) => group.map((m) => [m.tokenId, rolled.value] as const)));
  placeRolled(actor, data.mapId, tokens.flatMap(({ id }) => (values.has(id) ? [{ token: there.get(id)!, value: values.get(id)! }] : [])), inOrder, leaders, (sorted) =>
    groups.reduce((order, { group }) => standTogether(order, group.map((m) => m.tokenId), sent), sorted));
  // One valued between the two writes: its token says what the order says.
  const back = new Map([...late].filter(([id]) => there.has(id)));
  if (back.size > 0) await setTokenInitiatives(data.mapId, back);
  for (const { group, rolled } of groups) if (bySide) await shareWithSide(campaignId, initiativeSide(there.get(group[0].tokenId)!), rolled.value, data.unsetOnly);

  // One row for each roll, named for a member that may be named to everyone. In the order of those names, and the secret
  // ones last: a player can tell from neither place nor time that a creature they are not sent rolled too.
  const mayBeNamed = (m: (typeof members)[number]) => sent.has(m.tokenId) && !m.hiddenCounts && !isUnnamed(there.get(m.tokenId)!);
  const place = new Map(tokens.map((t, n) => [t.id, n]));
  const rows = groups.map(({ group, rolled }) => ({ group, rolled, named: group.find(mayBeNamed) }));
  const position = (row: (typeof rows)[number]) => (row.named ? place.get(row.named.tokenId)! : tokens.length + place.get(row.group[0].tokenId)!);
  rows.sort((a, b) => position(a) - position(b));
  const templateIds = rows.flatMap(({ group }) => (group.length > 1 ? [group[0].creatureTemplateId!] : []));
  const kinds = new Map<string, string>();
  if (templateIds.length > 0) {
    await bestEffort('initiative.rollGroup names', async () => {
      for (const t of await prisma.creatureTemplate.findMany({ where: { id: { in: templateIds } }, select: { id: true, name: true } })) kinds.set(t.id, t.name);
    });
  }
  const log = async (which: typeof rows) => {
    for (const { group, rolled, named } of which) {
      const { tokenId, creatureTemplateId } = named ?? group[0];
      const token = there.get(tokenId)!;
      const together = group.length > 1 && !bySide ? `${kinds.get(creatureTemplateId ?? '') ?? token.name} x${group.length}` : undefined;
      await logInitiative(io, actor, data.mapId, { token, rolled, secret: !named, together });
    }
  };
  await log(rows.filter((r) => r.named));
  await broadcastInitiativeState(io, campaignId);
  // After the order, which their number would delay.
  await log(rows.filter((r) => !r.named));
  for (const characterId of new Set(groups.flatMap(({ group }) => group.flatMap((m) => m.characterId ?? [])))) {
    await onFeatureInitiative(io, campaignId, characterId);
  }
  logger.debug('initiative.rollGroup', { tokens: tokens.length, rolls: groups.length, campaignId });
  return { ok: true, rolls: groups.map(({ group, rolled }) => ({ tokenIds: group.map((m) => m.tokenId), value: rolled.value })) };
}

/**
 * The order with a group side by side, in the order it has them: where the
 * first member stands that every player is sent, so that a player sees no
 * creature moved by one they are not sent; where none is, at the first member.
 */
export function standTogether(order: CombatantEntry[], tokenIds: readonly string[], sent: ReadonlySet<string>): CombatantEntry[] {
  const inGroup = new Set(tokenIds);
  const group = order.filter((c) => inGroup.has(c.tokenId));
  const anchor = group.find((c) => sent.has(c.tokenId)) ?? group[0];
  return order.flatMap((c) => (c === anchor ? group : inGroup.has(c.tokenId) ? [] : [c]));
}

/**
 * Put the combatants into the order `orderedTokenIds` gives; any it leaves
 * out keep their places after those it names, and an id that is not a
 * combatant is passed over.
 */
export async function reorderCombatants(io: Server, actor: InitiativeActor, data: { orderedTokenIds: string[] }): Promise<InitiativeOutcome> {
  const { orderedTokenIds } = data;
  if (!Array.isArray(orderedTokenIds)) return refuse(400, 'orderedTokenIds must be an array');

  const state = getCombatState(actor.campaignId);
  const combatantMap = new Map(state.combatants.map((c) => [c.tokenId, c]));
  const reordered: CombatantEntry[] = [];
  for (const id of orderedTokenIds) {
    const c = combatantMap.get(id);
    if (c) reordered.push(c);
  }
  // Keep any combatants not in the orderedTokenIds at the end
  for (const c of state.combatants) {
    if (!reordered.includes(c)) reordered.push(c);
  }
  state.combatants = reordered;
  setCombatState(actor.campaignId, state);
  await broadcastInitiativeState(io, actor.campaignId);
  return { ok: true };
}

/** The characters of the order who take a second turn in the first round. */
async function secondTurnCharacters(campaignId: string, state: CombatState): Promise<Set<string>> {
  const ids = state.combatants.flatMap((c) => c.characterId ?? []);
  if (ids.length === 0) return new Set();
  const rows = await prisma.character.findMany({ where: { id: { in: ids }, campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, gameSystem: true, data: true } });
  return new Set(rows.filter((r) => hasSecondTurn(sheetAsRead(r.gameSystem, r.data))).map((r) => r.id));
}

/**
 * Speed factor: the dice of a new round for everyone in the order, rolled with all that counts on each (identical creatures
 * together). Read and rolled before the pass, which awaits nothing; not written to the dice log.
 */
async function newRoundRolls(actor: InitiativeActor, state: CombatState): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const mapId of new Set(state.combatants.map((c) => c.mapId))) {
    const map = await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } });
    const onMap = readTokens(map?.tokens);
    const inOrder = new Set(state.combatants.filter((c) => c.mapId === mapId).map((c) => c.tokenId));
    const tokens = onMap.filter((t) => inOrder.has(t.id));
    const what = await resolveInitiative({ ...actor, role: 'GM' }, mapId, tokens, onMap);
    for (const group of initiativeGroups(tokens.map((t) => groupMember(t, what.get(t.id)!)))) {
      const { value } = throwInitiative(actor.campaignId, group[0], DEFAULT_INITIATIVE_EXPRESSION);
      for (const m of group) out.set(m.tokenId, value);
    }
  }
  return out;
}

/** The order a new round begins with: whoever stands at a second turn back at its first, and under speed factor sorted by the new dice. The entries are copies. */
function newRoundOrder(order: readonly CombatantEntry[], rolls: ReadonlyMap<string, number> | null): CombatantEntry[] {
  let next = order.map((c) => (c.secondTurn ? { ...c, secondTurn: { ...c.secondTurn } } : { ...c }));
  for (const c of [...next]) if (c.secondTurn?.now) next = toFirstTurn(next, c.tokenId);
  if (!rolls) return next;
  for (const c of next) if (rolls.has(c.tokenId)) setInitiativeValue(c, rolls.get(c.tokenId)!);
  return sortCombatants(next);
}

/**
 * Begin combat: round 1, the first combatant acting. `surprised`, where sent, names the combatants that are surprised
 * (SRD 5.1, Surprise): exactly those are marked, every other mark is taken off. Left out, the marks the GM set on the
 * token card stand. Under the campaign's 2024 surprise rule every mark is taken off: that rule skips no turn.
 * Where the first turn comes below initiative count 20 the DMs are told which lairs act before it; the start is never held.
 * With `beforeStart` a fight that runs by now, another DM's start, goes on as it is.
 */
export async function startCombat(io: Server, actor: InitiativeActor, data: { surprised?: string[]; beforeStart?: boolean } = {}): Promise<InitiativeOutcome> {
  if (getCombatState(actor.campaignId).combatants.length === 0) return refuse(409, 'Add combatants before starting combat');
  const skips = surpriseSkipsTurn((await campaignSettings(actor.campaignId)).rules);
  await lairsAtCombatStart(actor.campaignId);
  const lairs = await lairTokens(actor.campaignId, getCombatState(actor.campaignId));
  const traps = await trapsInOrder(actor.campaignId, getCombatState(actor.campaignId));
  const secondTurns = await secondTurnCharacters(actor.campaignId, getCombatState(actor.campaignId));

  if (!(data.beforeStart && getCombatState(actor.campaignId).active)) await seatInOrder(actor.campaignId);

  // Read again: the order may have changed while the rules were read.
  const state = getCombatState(actor.campaignId);
  if (data.beforeStart && state.active) return refuse(409, FIGHT_RUNS);
  if (state.combatants.length === 0) return refuse(409, 'Add combatants before starting combat');
  // Under the 2024 rule every mark goes, so one set before the rule was switched cannot come back with it.
  if (data.surprised !== undefined || !skips) {
    const surprised = new Set(skips ? data.surprised : []);
    for (const c of state.combatants) {
      if (surprised.has(c.tokenId)) c.surprised = true;
      else delete c.surprised;
    }
  }
  for (const c of state.combatants) {
    // Not while surprised.
    if (c.characterId && secondTurns.has(c.characterId) && !c.surprised && c.initiative !== null) c.secondTurn = { first: c.initiative };
    else delete c.secondTurn;
  }
  state.active = true;
  state.round = 1;
  state.currentTokenId = state.combatants[0].tokenId;
  // No turn of a fight before is one of this fight.
  delete state.turns;
  delete state.turnId;
  delete state.stirred;
  delete state.dice;
  delete state.elsewhere;
  delete state.asked;
  // A new fight: nobody has spent anything (C-p07 turn economy).
  for (const c of state.combatants) c.economy = freshEconomy();
  clearDeathSaves(actor.campaignId);
  for (const mark of Object.values(state.lairs ?? {})) delete mark.used;
  delete state.lairRound;
  if (startsBelow(state)) state.lairRound = 1;
  const lair = state.lairRound ? lairNotice(state, lairs, 1, false, null) : null;
  delete state.trapRounds;
  const trapsNow = trapsDue(state, traps, null, false);
  setCombatState(actor.campaignId, startTurn(state));
  forgetAmbushes(actor.campaignId);
  await broadcastInitiativeState(io, actor.campaignId);
  // Whoever meets after this fight meets anew.
  await forgetEncounters(io, actor.campaignId, 'started');
  lookFromStart(actor.campaignId);
  // Who is surprised is judged: from here on nobody travels.
  await clearPace(actor.campaignId);
  await sleepersIntoFight(actor.campaignId, state.combatants);
  if (lair) await sendLairNotice(io, actor.campaignId, lair);
  await onCreatureCombatStart(io, actor.campaignId);
  await onTurnChange(io, actor.campaignId, { prev: null, next: state.currentTokenId, roundWrapped: false });
  await onFeatureCombatStart(io, actor.campaignId);
  await dropFlurryMarks(actor.campaignId, state.combatants);
  await promptSurprise(io, actor.campaignId);
  await promptDeathSave(io, actor.campaignId);
  await actTraps(io, actor.campaignId, trapsNow);
  // A mount its rider leads stands first: the rider's turn begins.
  if (getCombatState(actor.campaignId).turnId === state.turnId && (await ledMounts(actor.campaignId)).has(state.combatants[0].tokenId)) await passTurn(io, actor, { turnId: turnIdNow(state) });
  logger.info('initiative.start', { campaignId: actor.campaignId, first: state.combatants[0].name });
  return { ok: true };
}

/**
 * What a pass of the turn asks for: the turn it ends (absent: whichever is now), and `overRound` for Next round: a turn
 * passed over at once has no surprise line and its death save is owed, and a stop at count 20 is told of, not held.
 */
interface TurnPass { turnId?: string; overRound?: boolean; /** Whose press it is, for one turn alone. */ by?: PassedBy }

/**
 * End the acting combatant's turn and start the next one: the next combatant, or the top of the order in a new round
 * after the last one. The GM's Next and Next round and a player's End turn all come here, so each runs the same hooks: the turn's end (effects' turnEnd hooks and repeat saves, the surprise mark
 * off), the next turn's start (its economy, the reaction with it, cleared; turnStart hooks; the round's clocks when the
 * round wraps), the surprise and death save prompts.
 *
 * `turnId` names the turn to end: where it is no longer the turn now (sent twice, or after the turn passed) nothing
 * passes and `advanced` is false. The check and the pass are one step, with nothing awaited between them.
 *
 * Where the pass would cross initiative count 20 and a creature in its lair can act, it is held instead (services/lairTurn.ts):
 * the stop is stored, the DMs alone are told, and everything else waits for the next press, which names the stop's id. The
 * answer is that of a pass, since a player's End turn may be the one held.
 */
async function passTurn(io: Server, actor: InitiativeActor, pass: TurnPass): Promise<InitiativeOutcome<{ advanced: boolean }>> {
  const seen = getCombatState(actor.campaignId);
  const lairs = seen.active && seen.lairs ? await lairTokens(actor.campaignId, seen) : null;
  const traps = seen.active ? await trapsInOrder(actor.campaignId, seen) : [];
  // A mount its rider leads acts on the rider's turn: its own passes by itself (services/riding.ts).
  const led = seen.active ? await ledMounts(actor.campaignId) : new Set<string>();
  const ends = seen.combatants.findIndex((c) => c.tokenId === seen.currentTokenId) + 1 >= seen.combatants.length;
  // The dice that decided a stop at the round's end are the new round's.
  const kept = seen.lairStop && seen.lairRolls;
  const rolls = kept ? new Map(Object.entries(kept)) : seen.active && ends && await initiativeVariantOf(actor.campaignId) === 'speedFactor' ? await newRoundRolls(actor, seen) : null;

  // From here to the stored pass, or stop, nothing is awaited.
  const state = getCombatState(actor.campaignId);
  if (!state.active || state.combatants.length === 0) return refuse(409, 'Combat is not active');
  if (pass.turnId !== undefined && pass.turnId !== turnIdNow(state)) return { ok: true, advanced: false };

  const before = { ...state };
  const { currentTokenId: prev, round: roundBefore } = state;
  const leavesStop = !!state.lairStop;
  const leaving = state.combatants.findIndex((c) => c.tokenId === state.currentTokenId);
  const ending = state.combatants[leaving];
  // Its first turn of the first round ends: it goes on to its second one.
  const moved = state.round === 1 && ending?.secondTurn && !ending.secondTurn.now && !ending.surprised
    ? toSecondTurn(state.combatants.map((c) => (c === ending ? { ...c, secondTurn: { ...c.secondTurn! } } : c)), ending.tokenId)
    : null;
  const order = moved ?? state.combatants;
  // Whoever now stands where it stood is next.
  const nextIndex = moved ? leaving : leaving + 1;
  const wraps = nextIndex >= order.length;
  const due = lairRoundDue(state, wraps ? newRoundOrder(order, rolls)[0] : order[nextIndex], wraps);
  let lair: ReturnType<typeof lairNotice> = null;
  if (due !== null) {
    state.lairRound = due;
    lair = lairs && lairNotice(state, lairs, due, !pass.overRound, prev);
    if (lair?.held) {
      state.lairStop = { turnId: randomUUID(), round: due };
      if (wraps && rolls) state.lairRolls = Object.fromEntries(rolls);
      else delete state.lairRolls;
      storeQuietly(actor.campaignId);
      await tellHeld(io, actor.campaignId, lair);
      return { ok: true, advanced: true };
    }
  }
  const trapsNow = trapsDue(state, traps, wraps ? newRoundOrder(order, rolls)[0] : order[nextIndex], wraps);
  const surprised = ending?.surprised === true;
  // Marked surprised since the start: no second turn.
  if (surprised && state.round === 1) delete ending.secondTurn;
  if (moved) state.combatants = moved;

  if (wraps) {
    // Wrap around — new round
    state.round += 1;
    state.combatants = newRoundOrder(state.combatants, rolls);
    state.currentTokenId = state.combatants[0].tokenId;
  } else {
    state.currentTokenId = state.combatants[nextIndex].tokenId;
  }
  // A turn Next round passes over at once; the one that starts the round is an ordinary turn.
  const quiet = pass.overRound === true && state.round === roundBefore;

  setCombatState(actor.campaignId, startTurn(state));
  const change = turnChange(before, state);
  // The DM went back over this turn (previousTurn): it goes on, and nothing of its start comes a second time.
  const goesOn = change.next === null;
  // Its own turn asks for its death save: one owed from a turn passed over earlier lapses.
  if (!goesOn) dropDeathSaveOwed(actor.campaignId, state.combatants.find((c) => c.tokenId === state.currentTokenId)?.characterId);
  // The turn that ended was the surprised combatant's first: its surprise is over (services/surprise.ts).
  clearSurpriseAfterTurn(actor.campaignId, prev);
  if (rolls && state.round !== roundBefore) {
    for (const mapId of new Set(state.combatants.map((c) => c.mapId))) {
      const values = new Map(state.combatants.filter((c) => c.mapId === mapId).map((c) => [c.tokenId, c.initiative]));
      await bestEffort('initiative.next token values', async () => { await setTokenInitiatives(mapId, values); });
    }
  }
  // Also one the DM went back over: nobody stands at a led mount's turn.
  const passesOn = led.has(state.currentTokenId) && state.combatants.length > 1;
  if (!passesOn) await broadcastInitiativeState(io, actor.campaignId);
  if (lair) await sendLairNotice(io, actor.campaignId, lair);
  await actTraps(io, actor.campaignId, trapsNow);
  await onTurnChange(io, actor.campaignId, { ...change, ...(pass.by && !surprised && { by: pass.by }) });
  if (!quiet && !leavesStop && change.prev !== null) await tellLegendary(io, actor.campaignId, prev);
  if (passesOn) return passTurn(io, actor, { turnId: state.turnId, overRound: pass.overRound });
  // A turn passed over still owes its death save (SRD 5.1: at the start of each of its turns); only the surprise line is left out.
  if (!quiet && !goesOn) await promptSurprise(io, actor.campaignId);
  // Owed from a turn passed over: Next Round passes the next turn at once, and that pass sends the order with it.
  if (!goesOn) await promptDeathSave(io, actor.campaignId, quiet);
  await chaseFollowsFight(io, actor.campaignId);
  logger.debug('initiative.next', { round: state.round, current: state.currentTokenId, campaignId: actor.campaignId });
  return { ok: true, advanced: true };
}

/**
 * Why the turn `turnId` names may not pass now (combatEvents.ts turnPassRefusal: a reaction card of it is open; the
 * GM's `skipCards` closes those as Skip). Null where it may, or where it is no longer the turn now: passTurn then passes nothing.
 */
async function cardsRefusal(actor: InitiativeActor, turnId: string | undefined, skipCards: boolean | undefined): Promise<string | null> {
  const now = getCombatState(actor.campaignId);
  if (turnId !== undefined && turnId !== (actor.role === 'GM' ? turnIdNow(now) : now.turnId)) return null;
  return turnPassRefusal(actor, skipCards === true);
}

/**
 * Pass the turn to the next combatant, or round to the top of the order in a new round. With `turnId`, only while
 * that turn is the one now: a double click passes one turn. Refused while a reaction card of the turn is open, unless `skipCards`.
 */
export async function nextTurn(io: Server, actor: InitiativeActor, data: { turnId?: string; skipCards?: boolean } = {}): Promise<InitiativeOutcome<{ advanced: boolean }>> {
  const open = await cardsRefusal(actor, data.turnId, data.skipCards);
  if (open) return refuse(409, open);
  return passTurn(io, actor, { turnId: data.turnId, by: 'dm' });
}

/**
 * The GM's Previous turn: the marker goes one combatant back, over the start of a round into the round before, never before
 * the fight's first turn. It undoes nothing: no effect, use, recharge or save is taken back or rolled, and no start or end
 * of a turn comes of it (initiativeState.ts stepBack). Next then goes on in the turns that had begun already, without
 * their start or end a second time. Guarded and refused as Next is. While the turn is held at count 20 the stop is one
 * step: it is lifted, the turn goes on, and only the DMs are told, as of the stop.
 */
export async function previousTurn(io: Server, actor: InitiativeActor, data: { turnId?: string; skipCards?: boolean } = {}): Promise<InitiativeOutcome<{ advanced: boolean }>> {
  const open = await cardsRefusal(actor, data.turnId, data.skipCards);
  if (open) return refuse(409, open);
  // Read before the turn is checked: from there to the step nothing waits, so a request sent twice goes back once.
  const led = await ledMounts(actor.campaignId);
  const state = getCombatState(actor.campaignId);
  if (!state.active || state.combatants.length === 0) return refuse(409, 'Combat is not active');
  if (data.turnId !== undefined && data.turnId !== turnIdNow(state)) return { ok: true, advanced: false };
  if (state.lairStop) {
    await liftStop(io, actor.campaignId);
    return { ok: true, advanced: true };
  }
  if (state.round > 1 && state.combatants[0]?.tokenId === state.currentTokenId && await initiativeVariantOf(actor.campaignId) === 'speedFactor') {
    return refuse(409, 'Each round has its own order under Weapon speed: the turn cannot go back into the round before');
  }
  // Over the turn of a mount its rider leads, which nobody stood at.
  const start = { ...state };
  let back = stepBackSecondTurn(state) || stepBack(state);
  for (let over = state.combatants.length; back && over > 0 && led.has(state.currentTokenId!); over--) back = stepBackSecondTurn(state) || stepBack(state);
  if (!back) {
    Object.assign(state, start);
    return refuse(409, 'This is the first turn of the fight');
  }
  setCombatState(actor.campaignId, state);
  await broadcastInitiativeState(io, actor.campaignId);
  await bestEffort('areas.crossings', () => dropStaleCrossings(io, actor.campaignId));
  await chaseFollowsFight(io, actor.campaignId);
  logger.debug('initiative.previous', { round: state.round, current: state.currentTokenId, campaignId: actor.campaignId });
  return { ok: true, advanced: true };
}

/**
 * Previous turn in a fight with a second turn: the order alone does not tell which turn came before, so the turns begun
 * do, and the order is put as it stood then. False without one, for stepBack.
 */
function stepBackSecondTurn(state: CombatState): boolean {
  if (!state.combatants.some((c) => c.secondTurn)) return false;
  const turns = state.turns ?? [];
  const here = turns.findIndex((t) => t.turnId === state.turnId);
  const before = here > 0 ? turns[here - 1] : undefined;
  if (!before || !state.combatants.some((c) => c.tokenId === before.tokenId)) return false;
  for (const c of [...state.combatants]) {
    if (!c.secondTurn) continue;
    const second = before.round === 1 && turns.slice(0, here - 1).some((t) => t.round === 1 && t.tokenId === c.tokenId);
    state.combatants = (second ? toSecondTurn : toFirstTurn)(state.combatants, c.tokenId);
  }
  state.currentTokenId = before.tokenId;
  state.round = before.round;
  state.turnId = before.turnId;
  return true;
}

/**
 * The GM's Next round: the turns left in this round pass one after another, each as Next passes it (its turn-end and
 * turn-start hooks, its round clocks, a surprise ending with it), with no surprise line for a turn passed over, and the
 * next round starts at the top of the order. A dying character's turn passed over still owes its death save: prompted,
 * and taken after that turn (initiativeState.ts oweDeathSave). On the last combatant it is Next. A turn passed by someone else meanwhile
 * stops it where that left the order.
 */
export async function nextRound(io: Server, actor: InitiativeActor, data: { turnId?: string; skipCards?: boolean } = {}): Promise<InitiativeOutcome<{ advanced: boolean }>> {
  // The turn now ends first: refused, as Next is, while a reaction card of it is open.
  const open = await cardsRefusal(actor, data.turnId, data.skipCards);
  if (open) return refuse(409, open);
  const start = getCombatState(actor.campaignId);
  if (!start.active || start.combatants.length === 0) return refuse(409, 'Combat is not active');
  let turnId = turnIdNow(start);
  if (data.turnId !== undefined && data.turnId !== turnId) return { ok: true, advanced: false };
  const roundBefore = start.round;
  // A second turn in the first round is one pass more.
  const turns = start.combatants.length + start.combatants.filter((c) => c.secondTurn).length;
  for (let passes = 0; passes <= turns; passes += 1) {
    const outcome = await passTurn(io, actor, { turnId, overRound: true });
    if (!outcome.ok || !outcome.advanced) return passes === 0 ? outcome : { ok: true, advanced: true };
    const after = getCombatState(actor.campaignId);
    if (!after.active || after.round > roundBefore) break;
    turnId = after.turnId;
  }
  return { ok: true, advanced: true };
}

/**
 * A combatant's own End turn: allowed to the GM, and to the player who controls the token whose turn it is
 * (canControlToken, as for moving it). `turnId` is the turn the client saw: once it has passed, the request ends
 * nothing (`advanced` false), so a second tap or a late request never ends the next combatant's turn.
 *
 * While the turn is held at count 20 (services/lairTurn.ts) only a GM knows of it and names the stop. Everyone else is
 * answered by the turn as they see it: refused where it is not theirs, else as if it had passed, which the GM's next
 * press does.
 */
export async function endTurn(io: Server, actor: InitiativeActor, data: { tokenId: string; turnId: string; skipCards?: boolean; dice?: 'screen' | 'hand' }): Promise<InitiativeOutcome<{ advanced: boolean }>> {
  const state = getCombatState(actor.campaignId);
  if (!state.active) return refuse(409, 'Combat is not active');
  const isGM = actor.role === 'GM';
  if ((isGM ? turnIdNow(state) : state.turnId) !== data.turnId || state.currentTokenId !== data.tokenId) return { ok: true, advanced: false };
  if (!isGM) {
    const entry = state.combatants.find((c) => c.tokenId === data.tokenId);
    const token = entry ? (await mapTokens(actor.campaignId, entry.mapId))?.tokens.find((t) => t.id === data.tokenId) : undefined;
    if (!token || !canControlToken(actor.role, token, actor.userId)) return refuse(403, 'You can only end your own turn');
  }
  const open = await cardsRefusal(actor, data.turnId, data.skipCards);
  if (open) return refuse(409, open);
  const held = getCombatState(actor.campaignId);
  if (!isGM && held.lairStop && held.turnId === data.turnId) return { ok: true, advanced: true };
  // Checked again in the pass itself: the turn may have passed while the token was read.
  if (!isGM && data.dice === 'hand') byHand(actor.campaignId, { tokenId: data.tokenId });
  return passTurn(io, actor, { turnId: data.turnId, by: isGM ? 'dm' : 'player' });
}

/** End combat and clear the order. `beforeStart`: refused once the fight runs, which another DM may have started meanwhile. */
export async function endCombat(io: Server, actor: InitiativeActor, data: InitiativeEnd = {}): Promise<InitiativeOutcome> {
  if (data.beforeStart && getCombatState(actor.campaignId).active) return refuse(409, FIGHT_RUNS);
  // What waits for an open card (a cast, its effect) would wait until somebody asked again: closed while the fight still stands.
  if (getCombatState(actor.campaignId).active) await skipCardsOpen(actor.campaignId, () => cardsOfTurn(actor.campaignId));
  // Read as it is cleared: of two DMs who end it together only the first ends a fight.
  const { active, combatants, round } = getCombatState(actor.campaignId);
  clearCombatState(actor.campaignId);
  // An order that never started is only called off: who sneaked up is still sneaking when they meet again.
  if (active) await bestEffort('stealth.end', () => endAllStealth(actor.campaignId));
  if (active) await endBlinks(io, actor.campaignId);
  await forgetEncounters(io, actor.campaignId, 'ended');
  await dropFlurryMarks(actor.campaignId, combatants);
  // The turn's open crossing cards go with the fight (services/areaTriggers.ts).
  await bestEffort('areas.crossings', () => dropStaleCrossings(io, actor.campaignId));
  await broadcastInitiativeState(io, actor.campaignId);
  await settleAfterFight(actor.campaignId, combatants);
  if (active) await nightAfterFight(actor.campaignId, round);
  await chaseFollowsFight(io, actor.campaignId);
  logger.info('initiative.end', { campaignId: actor.campaignId });
  return { ok: true };
}
