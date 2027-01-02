// Added for Mistwarden on 2027-01-01.
/**
 * A hostile creature and the party come into each other's sight outside a fight: the DM is told, and can open the fight in one step.
 * The campaign's `automation.encounters`: `suggest` (the default) or `off`; 5E campaigns alone.
 *
 * When it looks: after anything was written to the map the table is on (utils/mapTokens.ts onMapWritten: a token put down, shown or hidden, a
 * door, a wall, a light, an area), while a session runs and the map has dynamic lighting. LOOK_DELAY_MS after
 * the first write, so the write is answered by then and those that follow it quickly are judged together; one look at a time
 * for each campaign, and one more after it where something was written meanwhile.
 *
 * Who meets whom: a creature of the hostile side (services/sides.ts), hidden by the DM or not, and a character: a player's, or a creature
 * a player controls. Never an object, a neutral or a friendly creature. Sight both ways is services/stealth.ts whoSeesWhom.
 *
 * What is told (`encounter.spotted`, to the GMs alone): one open encounter a campaign, which grows while it is open. A pair is told once, and
 * again only after neither saw the other at a look, after a fight started or ended, after the table went to another map, or after `encounter.reset`.
 * The open one goes again to a GM's page that asks for the order (`initiative.request_state`, on load and after a reconnect).
 *
 * Before that (`encounter.near`, `automation.encountersNear`, on wherever the above is): hostile creatures within NEAR_FT of a player's
 * character, while nobody of either side sees the other and nobody of the party has a Stealth total, so that the DM can ask for Stealth in time. Worked
 * out in the same look and open in the same place: one of the two at most. Creatures no more than GROUP_FT apart are one group (utils/tokenGroups.ts), which
 * is told once, and again only after all of it was farther than FAR_FT, or by what tells a pair again. Who is deleted, dead or that far leaves the
 * open hint, who joins a group of it is told with it. It closes as the sides see each other (`spotted`, and encounter.spotted follows), as one of the party hides (`sneaking`), with
 * the last of its creatures (`gone`), and as an encounter does.
 *
 * While a fight runs (`duringFight`): a second group. Told are hostile creatures that are not in the order, once each, as the first of the party sees one or is
 * seen by it. Those in sight as the fight starts were left out of it by the DM, so they are known (lookFromStart). `surprise` names the newcomers alone,
 * judged against everyone who fights on the map, and `encounter.join` adds them in one step. There is no hint.
 *
 * `encounter.attack`: an attack was made and no fight runs, for the DM to start one.
 *
 * No player is sent anything, and nothing a player is sent waits for it: a look only reads, and every emit here goes through tellDms.
 *
 * Kept in memory: after a restart those in sight are told once more.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { inBackground, inBackgroundAfter } from '../utils/backgroundWork';
import logger from '../utils/logger';
import { onMapWritten, withMapsLocked } from '../utils/mapTokens';
import { readTokens, toJson } from '../utils/prisma-json';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { groupsOf, within } from '../utils/tokenGroups';
import type { EncounterStart } from '../validators/encounters';
import type { AuthenticatedFields } from '../websocket/auth';
import { getState, onFightEmptied } from '../websocket/initiativeState';
import { broadcastMapData, type Token } from '../websocket/shared';
import { bestEffort, campaignSockets, getSocketInstance, stillInCampaign } from '../websocket/utils';
import { aurasAfterShown } from './areaZones';
import { chaseAfterTable } from './chase';
import { addCombatants, askInitiative, FIGHT_RUNS, NO_FIGHT, resendInitiativeState, rollInitiativeGroup } from './initiative';
import { playedTokens } from './initiativeAsks';
import { resendSheetHp } from './sheetHp';
import { partyCharacters, sidesOf } from './sides';
import { releaseAsSeen } from './calendar';
import { anyHiding, livingOf, onStealthKept, sneaksTooFast, surpriseAmong, whoSeesWhom, type SurpriseSuggestion, type SurpriseWhy } from './stealth';
import { campaignSettings, mapTokens, surpriseSkipsTurn, type EconomyActor, type Outcome } from './turnEconomy';

/** How long after the first write a look begins: after the answer to it, and with what follows at once. */
export const LOOK_DELAY_MS = 250;

export const ENCOUNTER_DM_ONLY = 'Only the DM can do that with an encounter';
const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** A hostile creature and a character that met. */
export interface SpottedPair {
  /** `hidden`: the DM keeps its token from the players. `underFog`: the painted fog does, whatever the token says. */
  creature: { tokenId: string; name: string; hidden: boolean; underFog?: true };
  character: { tokenId: string; name: string };
  creatureSees: boolean;
  characterSees: boolean;
  /** As between two creatures on the map (rules/targetContext.ts tokenDistanceFt), when they met. */
  distanceFt: number;
  /** Told for the first time in this event; false for those of the encounter told before, and in an event sent again. */
  isNew: boolean;
}

/** `encounter.spotted`: the whole open encounter each time, to the GMs alone. */
export interface EncounterSpotted {
  encounterId: string;
  mapId: string;
  pairs: SpottedPair[];
  /** Of exactly the creatures and characters in `pairs`, as `surprise.suggest` answers for combatants. */
  surprise: SurpriseSuggestion;
  /** Why each of them is surprised or not; empty under the 2024 surprise rule. */
  surpriseWhy: SurpriseWhy[];
  /** A fight runs: the creatures are not in it. `surprise` and `surpriseWhy` are of them alone. */
  duringFight?: true;
}

/** How near a hostile creature is to a character as the DM is told of it. */
export const NEAR_FT = 60;
/** Beyond this a group told of is gone, and news again once it is near: farther than NEAR_FT, so that a step back and forth tells nothing twice. */
export const FAR_FT = 90;

/** Hostile creatures that stand together. `nearestFt`: from the nearest of them to the nearest character, when told. */
export interface NearGroup { creatures: SpottedPair['creature'][]; nearestFt: number; /** As SpottedPair's. */ isNew: boolean }
/** `encounter.near`: the whole open hint each time, to the GMs alone. */
export interface EncounterNear { encounterId: string; mapId: string; groups: NearGroup[] }
/** `encounter.attack`: to the GMs alone. `surprise`, `surpriseWhy`: of the two, as EncounterSpotted has them. */
export interface AttackOutsideFight { mapId: string; attacker: { tokenId: string; name: string }; target: { tokenId: string; name: string }; surprise: SurpriseSuggestion; surpriseWhy: SurpriseWhy[] }

/** Why an encounter, or the hint before it, is open no longer. */
export type EncounterCloseReason = 'spotted' | 'sneaking' | 'gone' | 'dismissed' | 'reset' | 'started' | 'joined' | 'ended' | 'map' | 'session' | 'off';
/** `encounter.closed`: to the GMs alone. */
export interface EncounterClosed { encounterId: string; reason: EncounterCloseReason }

interface Met { mapId: string; /** A fight has just started: the next look tells nothing of those in sight. */ quiet?: boolean; /** The pairs told and not out of sight since (pairKey). */ told: Set<string>; /** The creatures of the groups told of or seen, until a group is farther than FAR_FT. */ near: Set<string>; open: EncounterSpotted | EncounterNear | null }
const met = new Map<string, Met>();

const isHint = (open: Met['open']): open is EncounterNear => !!open && 'groups' in open;

const pairKey = (creatureId: string, characterId: string): string => `${creatureId}|${characterId}`;

/** The one way out for what is told of an encounter: the GMs' sockets, by the role each has now. */
async function tellDms(io: Server, campaignId: string, tell: (gm: { emit(event: string, payload: unknown): unknown }) => void): Promise<void> {
  await bestEffort('encounter', async () => {
    for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
      if ((s as unknown as AuthenticatedFields).role === 'GM') tell(s);
    }
  });
}

/** Close the open encounter, if there is one, and say so to the GMs. */
async function closeOpen(io: Server, campaignId: string, reason: EncounterCloseReason): Promise<void> {
  const now = met.get(campaignId);
  if (!now?.open) return;
  const closed: EncounterClosed = { encounterId: now.open.encounterId, reason };
  now.open = null;
  await tellDms(io, campaignId, (gm) => gm.emit('encounter.closed', closed));
}

/** Forget who met, and close the open encounter: a fight started or ended. */
export async function forgetEncounters(io: Server, campaignId: string, reason: EncounterCloseReason): Promise<void> {
  await closeOpen(io, campaignId, reason);
  met.delete(campaignId);
}

/**
 * The table went to another map, its session ended, or the setting was switched: the encounter of before is closed and forgotten, one
 * not opened yet too. A paused session keeps it. Called where each of those is saved, and before an open one is sent again.
 */
export async function closeStaleEncounter(io: Server, campaignId: string): Promise<void> {
  const now = met.get(campaignId);
  if (!now) return;
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true, status: true, automation: true } });
  const reason: EncounterCloseReason | null = campaign?.currentMapId !== now.mapId ? 'map'
    : campaign.status !== 'ACTIVE' && campaign.status !== 'PAUSED' ? 'session'
    : isOff(campaign.automation) ? 'off' : null;
  // Another look may have begun anew meanwhile.
  if (met.get(campaignId) !== now) return;
  if (reason) await forgetEncounters(io, campaignId, reason);
  else if (isHint(now.open) && isNearOff(campaign?.automation)) await closeOpen(io, campaignId, 'off');
}

/** closeStaleEncounter for a route, which has no socket server in hand; the change it follows is saved whatever comes of it. */
export async function afterEncounterSettings(campaignId: string): Promise<void> {
  await bestEffort('the encounter of before', () => closeStaleEncounter(getSocketInstance(), campaignId));
  // A chase says who is in sight on the scene shown.
  chaseAfterTable(campaignId);
}

/** The same without a word, for a campaign that is gone, or every one (a restore, tests). */
export function clearEncounters(campaignId?: string): void {
  for (const kept of [met, startedJust]) {
    if (campaignId === undefined) kept.clear();
    else kept.delete(campaignId);
  }
}

/** Campaigns whose fight started and whose table was not looked at since. */
const startedJust = new Set<string>();
/** A fight starts: look who is in sight of it and was left out, so that only who comes later is told. */
export function lookFromStart(campaignId: string): void {
  startedJust.add(campaignId);
  inBackgroundAfter('the map as a fight starts', 0, async () => {
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
    if (campaign?.currentMapId) lookSoon(campaign.currentMapId);
  });
}

// ── Looking ──

/** What a look needs of the campaign: the map its table is on. Null where nothing is to be looked at. */
async function tableToLookAt(mapId: string): Promise<{ campaignId: string; on: boolean; near: boolean } | null> {
  const map = await prisma.map.findUnique({ where: { id: mapId }, select: { campaignId: true, lightingEnabled: true, campaign: { select: { currentMapId: true, status: true, gameSystem: true, automation: true } } } });
  if (!map || map.campaign.currentMapId !== mapId) return null;
  const { status, gameSystem, automation } = map.campaign;
  if (!map.lightingEnabled || status !== 'ACTIVE' || gameSystem !== 'FIFTH_EDITION') return null;
  return { campaignId: map.campaignId, on: !isOff(automation), near: !isNearOff(automation) };
}

/** Whether the campaign switched the notice off. */
function isOff(automation: unknown): boolean {
  return (automation as { encounters?: unknown } | null)?.encounters === 'off';
}

/** Whether it switched off the hint before it, alone. */
function isNearOff(automation: unknown): boolean {
  return (automation as { encountersNear?: unknown } | null)?.encountersNear === 'off';
}

/** The groups of hostile creatures with one within FAR_FT of a player's character, the dead left out on both sides. */
async function groupsNear(campaignId: string, map: NonNullable<Awaited<ReturnType<typeof mapTokens>>>, hostile: readonly Token[], characters: readonly Token[], fogged: ReadonlyMap<string, boolean>): Promise<NearGroup[]> {
  const sheeted = characters.filter((t) => t.characterId);
  // Mostly nobody is near, and nothing is read.
  if (!hostile.some((h) => sheeted.some((c) => within(h, c, FAR_FT, map)))) return [];
  const living = new Set((await livingOf(campaignId, [...hostile, ...sheeted], new Set(sheeted.map((t) => t.id)))).map((t) => t.id));
  const party = sheeted.filter((t) => living.has(t.id));
  return groupsOf(hostile.filter((t) => living.has(t.id)), map).map((group) => ({
    creatures: group.map((t) => creatureOf(t, fogged)),
    nearestFt: Math.min(...group.flatMap((h) => party.filter((c) => c.layer === h.layer).map((c) => tokenDistanceFt(h, c, map)))), isNew: true,
  })).filter((g) => g.nearestFt <= FAR_FT);
}

/** A hostile creature as the DMs are told of it. */
const creatureOf = (token: Token, fogged: ReadonlyMap<string, boolean>): SpottedPair['creature'] => {
  const hidden = token.visible === false;
  return { tokenId: token.id, name: token.name, hidden, ...(!hidden && fogged.get(token.id) && { underFog: true as const }) };
};

/** The hostile creatures and the characters among these tokens. */
async function partiesOf(campaignId: string, tokens: readonly Token[]): Promise<{ hostile: Token[]; characters: Token[] }> {
  const creatures = tokens.filter((t) => t.type !== 'object');
  const [sides, party] = await Promise.all([sidesOf(campaignId, creatures), partyCharacters(campaignId, creatures)]);
  return { hostile: creatures.filter((t) => sides.get(t.id) === 'hostile'), characters: creatures.filter((t) => party.has(t.id)) };
}

/** Look at the map the table is on and tell the DMs who met since the look before. */
export async function lookForEncounters(io: Server, mapId: string): Promise<void> {
  const table = await tableToLookAt(mapId);
  if (!table) return;
  const { campaignId } = table;
  const running = getState(campaignId).active;
  if (!table.on) return forgetEncounters(io, campaignId, 'off');
  if (met.get(campaignId)?.mapId !== mapId) {
    await closeOpen(io, campaignId, 'map');
    met.set(campaignId, { mapId, told: new Set(), near: new Set(), open: null, quiet: running && startedJust.has(campaignId) });
    startedJust.delete(campaignId);
  }
  // A fight, a reset or another map meanwhile puts another in its place: this look is then of no use.
  const now = met.get(campaignId)!;
  const before = now.open;

  const [stored, read] = await Promise.all([mapTokens(campaignId, mapId, true), mapTokens(campaignId, mapId)]);
  if (!stored || !read) return;
  const inOrder = new Set(getState(campaignId).combatants.map((c) => c.tokenId));
  const { characters, hostile: foes } = await partiesOf(campaignId, stored.tokens);
  const hostile = running ? foes.filter((t) => !inOrder.has(t.id)) : foes;
  const seen = hostile.length > 0 && characters.length > 0
    ? await whoSeesWhom(campaignId, mapId, [...hostile.map((viewer) => ({ viewer, targets: characters })), ...characters.map((viewer) => ({ viewer, targets: hostile }))], new Set(characters.map((t) => t.id)))
    : new Map<string, Set<string>>();
  if (!seen) return;

  const fogged = new Map(read.tokens.map((t) => [t.id, t.visible === false]));
  const inSight = new Set<string>();
  const seenNow = new Set<string>();
  const fresh: SpottedPair[] = [];
  // In a fight a creature is news once, whoever of the party sees it next.
  const toldOf = new Set([...now.told].map((key) => key.split('|')[0]));
  const known = (creatureId: string) => toldOf.has(creatureId);
  for (const creature of hostile) {
    for (const character of characters) {
      const [creatureSees, characterSees] = [seen.get(creature.id)?.has(character.id) === true, seen.get(character.id)?.has(creature.id) === true];
      if (!creatureSees && !characterSees) continue;
      const key = pairKey(creature.id, character.id);
      inSight.add(key);
      seenNow.add(creature.id);
      // Both in the order already: the DM is setting up that fight.
      if (now.told.has(key) || (running ? now.quiet || known(creature.id) : inOrder.has(creature.id) && inOrder.has(character.id))) continue;
      fresh.push({
        creature: creatureOf(creature, fogged),
        character: { tokenId: character.id, name: character.name },
        creatureSees, characterSees, distanceFt: tokenDistanceFt(creature, character, stored), isNew: true,
      });
    }
  }
  const isFresh = new Set(fresh.map((p) => pairKey(p.creature.tokenId, p.character.tokenId)));
  // One that comes into sight again while the encounter is open takes the place of what was told of it.
  const opened = before && !isHint(before) ? before : null;
  const kept = (opened?.pairs ?? []).filter((p) => !(running && inOrder.has(p.creature.tokenId)) && !isFresh.has(pairKey(p.creature.tokenId, p.character.tokenId)) && fogged.has(p.creature.tokenId) && fogged.has(p.character.tokenId));
  const pairs = [...fresh, ...kept.map((p) => ({ ...p, isNew: false }))];
  const among = [...new Set(pairs.flatMap((p) => [p.creature.tokenId, p.character.tokenId]))].map((tokenId) => ({ tokenId, mapId }));
  // Somebody of it was deleted or moved to another scene: told again without them, judged anew.
  const fewer = !!opened && kept.length + fresh.length < opened.pairs.length;
  const surprise = fresh.length > 0 || (fewer && pairs.length > 0) ? (running ? await surpriseOfNewcomers(campaignId, among, new Set(pairs.map((p) => p.creature.tokenId))) : await surpriseAmong(campaignId, among)) : null;
  const sneaks = !surprise && await anyHiding(campaignId, { mapId, tokens: stored.tokens }, characters);
  const groups = table.near && !running ? await groupsNear(campaignId, stored, hostile.filter((t) => !inOrder.has(t.id)), characters, fogged) : [];

  // From here on nothing is awaited until it is stored.
  if (met.get(campaignId) !== now || getState(campaignId).active !== running) return;
  // Dismissed meanwhile: what was told before must not come back with what is new.
  if (now.open !== before) return lookSoon(mapId);
  // One the DM takes out of the order while it is in sight is no news either.
  now.told = running ? new Set([...inSight, ...foes.filter((t) => inOrder.has(t.id)).map((t) => pairKey(t.id, 'in the order'))]) : inSight;
  now.quiet = false;
  const hint = isHint(before) ? before : null;
  const has = (ids: ReadonlySet<string>) => (g: NearGroup) => g.creatures.some((c) => ids.has(c.tokenId));
  const idsOf = (list: readonly NearGroup[]) => new Set(list.flatMap((g) => g.creatures.map((c) => c.tokenId)));
  // Known: told of before or seen now, and not farther than FAR_FT since. Whoever joined a known group is known with it.
  const knownGroups = groups.filter((g) => has(now.near)(g) || has(seenNow)(g));
  now.near = idsOf(knownGroups);
  if (!surprise) {
    // Added by hand, or gone: nobody is left to join.
    if (running) return opened && kept.length === 0 ? closeOpen(io, campaignId, 'joined') : undefined;
    if (hint && (inSight.size > 0 || sneaks || !table.near)) return closeOpen(io, campaignId, inSight.size > 0 ? 'spotted' : sneaks ? 'sneaking' : 'off');
    if (fewer) {
      await closeOpen(io, campaignId, 'gone');
      // For the hint that the encounter kept back.
      return lookSoon(mapId);
    }
    if (opened || inSight.size > 0 || sneaks) return;
    const news = groups.filter((g) => g.nearestFt <= NEAR_FT && !knownGroups.includes(g));
    const told = idsOf(hint?.groups ?? []);
    // A group told of whom others have joined is news again.
    const stay = knownGroups.filter(has(told)).map((g) => ({ ...g, isNew: g.creatures.some((c) => !told.has(c.tokenId)) }));
    const all = [...news, ...stay];
    if (all.length === 0) return hint ? closeOpen(io, campaignId, 'gone') : undefined;
    now.near = idsOf([...knownGroups, ...news]);
    const left = idsOf(stay);
    if (news.length === 0 && left.size === told.size && [...told].every((id) => left.has(id))) return;
    const near: EncounterNear = { encounterId: hint?.encounterId ?? randomUUID(), mapId, groups: all };
    now.open = near;
    return tellDms(io, campaignId, (gm) => gm.emit('encounter.near', near));
  }
  if (hint) await closeOpen(io, campaignId, 'spotted');
  if (met.get(campaignId) !== now || getState(campaignId).active !== running) return;
  now.open = { encounterId: opened?.encounterId ?? randomUUID(), mapId, pairs, surprise: surprise.suggestion, surpriseWhy: surprise.why, ...(running && { duringFight: true as const }) };
  const spotted = now.open;
  await tellDms(io, campaignId, (gm) => gm.emit('encounter.spotted', spotted));
}

/** Who of these newcomers to the fight is surprised, by everyone who fights on the map and by those they met. */
async function surpriseOfNewcomers(campaignId: string, among: ReadonlyArray<{ tokenId: string; mapId: string }>, newcomers: ReadonlySet<string>): Promise<Awaited<ReturnType<typeof surpriseAmong>>> {
  const all = new Map([...getState(campaignId).combatants.filter((c) => c.mapId === among[0].mapId), ...among].map(({ tokenId, mapId }) => [tokenId, { tokenId, mapId }]));
  const { suggestion, why } = await surpriseAmong(campaignId, [...all.values()]);
  const [surprised, unknown, byHearingOnly = []] = [suggestion.surprised, suggestion.unknown, suggestion.byHearingOnly].map((ids) => ids?.filter((id) => newcomers.has(id)));
  return { suggestion: { ...suggestion, surprised: surprised!, unknown: unknown!, byHearingOnly: byHearingOnly.length ? byHearingOnly : undefined }, why: why.filter((w) => newcomers.has(w.tokenId)) };
}

/** The maps to look at: `waiting` before its look begins, `looking` during it, `again` where it was written to meanwhile. */
const looks = new Map<string, 'waiting' | 'looking' | 'again'>();

/** Look at a map soon. */
function lookSoon(mapId: string): void {
  const state = looks.get(mapId);
  if (state) {
    if (state === 'looking') looks.set(mapId, 'again');
    return;
  }
  looks.set(mapId, 'waiting');
  inBackgroundAfter('a look for an encounter', LOOK_DELAY_MS, async () => {
    looks.set(mapId, 'looking');
    try {
      await lookForEncounters(getSocketInstance(), mapId);
    } catch (err) {
      logger.warn('A look for an encounter failed; the next change looks again', { err, mapId });
    } finally {
      const again = looks.get(mapId) === 'again';
      looks.delete(mapId);
      if (again) lookSoon(mapId);
    }
  });
}

/** One of the party hides: the hint has done its work. */
function closeHintAsPartyHides(campaignId: string, token: Token): void {
  if (!isHint(met.get(campaignId)?.open ?? null)) return;
  void bestEffort('the hint as the party hides', async () => {
    if ((await partyCharacters(campaignId, [token])).has(token.id) && !(await sneaksTooFast(campaignId, token)) && isHint(met.get(campaignId)?.open ?? null)) await closeOpen(getSocketInstance(), campaignId, 'sneaking');
  });
}

/** An attack was made: where no fight runs the DMs are told who attacked whom, as `encounter.start` takes them. */
export function tellAttackOutsideFight(io: Server, campaignId: string, mapId: string, attacker: Token, target: Token): void {
  if (getState(campaignId).active) return;
  // Who is surprised takes a look at the whole map: the attack's answer does not wait for it.
  inBackground('encounter', async () => {
    const { suggestion, why } = await surpriseAmong(campaignId, [attacker, target].map((t) => ({ tokenId: t.id, mapId })));
    if (getState(campaignId).active) return;
    const attack: AttackOutsideFight = { mapId, attacker: { tokenId: attacker.id, name: attacker.name }, target: { tokenId: target.id, name: target.name }, surprise: suggestion, surpriseWhy: why };
    await tellDms(io, campaignId, (gm) => gm.emit('encounter.attack', attack));
  });
}

let unhook: (() => void) | null = null;
/** Look after every write to a map, and forget who met as a fight's last token is deleted; once per process. */
export function registerEncounterHooks(): void {
  if (unhook) return;
  const stops = [
    onMapWritten(lookSoon), onStealthKept(closeHintAsPartyHides),
    onFightEmptied((campaignId) => inBackground('encounter', () => forgetEncounters(getSocketInstance(), campaignId, 'ended'))),
  ];
  unhook = () => stops.forEach((stop) => stop());
}

/** Send the open encounter again to one socket of a GM, if it still holds; anybody else is sent nothing. */
export async function resendEncounter(io: Server, campaignId: string, socket: { campaignId?: string; role?: string; emit(event: string, payload: unknown): unknown }): Promise<void> {
  if (socket.role !== 'GM' || !met.get(campaignId)?.open) return;
  await closeStaleEncounter(io, campaignId);
  if (socket.campaignId !== campaignId) return;
  const open = met.get(campaignId)?.open;
  if (!open || socket.role !== 'GM') return;
  const told = <T extends { isNew: boolean }>(list: readonly T[]) => list.map((entry) => ({ ...entry, isNew: false }));
  if (isHint(open)) socket.emit('encounter.near', { ...open, groups: told(open.groups) });
  else socket.emit('encounter.spotted', { ...open, pairs: told(open.pairs) });
}

/** `encounter.dismiss`: the open encounter closes for every GM; its pairs are not told again while they stay in sight. */
export async function dismissEncounter(io: Server, actor: EconomyActor, data: { encounterId: string }): Promise<Outcome<{ dismissed: boolean }>> {
  if (actor.role !== 'GM') return refuse(ENCOUNTER_DM_ONLY);
  if (met.get(actor.campaignId)?.open?.encounterId !== data.encounterId) return { ok: true, dismissed: false };
  await closeOpen(io, actor.campaignId, 'dismissed');
  return { ok: true, dismissed: true };
}

/** `encounter.reset`: everything told is forgotten, and the map the table is on looked at anew. */
export async function resetEncounters(io: Server, actor: EconomyActor): Promise<Outcome> {
  if (actor.role !== 'GM') return refuse(ENCOUNTER_DM_ONLY);
  await forgetEncounters(io, actor.campaignId, 'reset');
  const campaign = await prisma.campaign.findUnique({ where: { id: actor.campaignId }, select: { currentMapId: true } });
  if (campaign?.currentMapId) lookSoon(campaign.currentMapId);
  return { ok: true };
}

// ── Opening the fight ──

/** A part of `encounter.start` that did not happen, for the creatures it names; the others did. */
export interface EncounterFailure { step: 'show' | 'add' | 'surprise' | 'roll' | 'ask'; tokenIds: string[]; error: string }
export interface EncounterStarted {
  mapId: string;
  shown: string[];
  /** Those that came into the order; one that was in it already is in neither list. */
  added: string[];
  surprised: string[];
  /** As `initiative.rollGroup` answers. */
  rolls: Array<{ tokenIds: string[]; value: number }>;
  /** Whose players were asked. */
  asked: string[];
  failed: EncounterFailure[];
}

const FAILED = 'That did not work. Try again.';
const GONE = 'No longer on the map';
const NO_FOE = 'None of the opponents is on the map any more';
/** Campaigns whose encounter is being started: a second press meanwhile would roll twice. */
const starting = new Set<string>();

/** Show these tokens to the players, in one write, and what follows it as where the DM shows one by hand (routes/maps.ts); answers those that were hidden. */
async function showTokens(io: Server, campaignId: string, mapId: string, tokenIds: ReadonlySet<string>): Promise<string[]> {
  const shown = await withMapsLocked([mapId], async (tx) => {
    const tokens = readTokens((await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } })).tokens);
    const hidden = tokens.filter((t) => tokenIds.has(t.id) && t.visible === false);
    if (hidden.length > 0) await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens.map((t) => (hidden.includes(t) ? { ...t, visible: true } : t))) } });
    return hidden;
  });
  if (shown.length === 0) return [];
  const ids = shown.map((t) => t.id);
  // Where the players see what broke their rest they may know the time.
  await releaseAsSeen(campaignId, mapId, shown.map((t) => ({ ...t, visible: true })));
  await bestEffort('the map after an encounter was shown', () => broadcastMapData(io, campaignId, { id: mapId }));
  await resendInitiativeState(io, campaignId);
  await bestEffort('auras after an encounter was shown', () => aurasAfterShown(io, campaignId, mapId, ids));
  for (const sheet of new Set(shown.flatMap((t) => t.characterId ?? []))) await bestEffort('sheet hit points after an encounter was shown', () => resendSheetHp(io, campaignId, sheet));
  return ids;
}

/**
 * `encounter.start`: the fight is made ready in one step, each part by the function that does it alone. In this order: the hidden
 * tokens named are shown, all join the order with the surprise marks Start combat keeps, those no player rolls for are rolled as a group
 * (services/initiative.ts rollInitiativeGroup), and the players of the others are asked. The DM starts the combat itself (`initiative.start`).
 *
 * Refused as a whole before anything is done where it cannot be meant: a fight runs, the map is not the one the table is on, nobody
 * named is there, or those gone leave no opponent. After that a part that fails is named in `failed`, and the others go on.
 *
 * `joinEncounter` (`encounter.join`) is the same for a fight that runs, and only then: the creatures not in it yet join it with their initiative. Nobody
 * who fights already is marked surprised or rolled for, and no player is asked: one whose creature joins rolls in the tracker.
 */
export const startEncounter = (io: Server, actor: EconomyActor, data: EncounterStart) => openFight(io, actor, data, false);
export const joinEncounter = (io: Server, actor: EconomyActor, data: EncounterStart) => openFight(io, actor, data, true);

async function openFight(io: Server, actor: EconomyActor, data: EncounterStart, running: boolean): Promise<Outcome<EncounterStarted>> {
  if (actor.role !== 'GM') return refuse(ENCOUNTER_DM_ONLY);
  const { campaignId } = actor;
  const { mapId } = data;
  if (starting.has(campaignId)) return refuse('The encounter is being started');
  starting.add(campaignId);
  try {
    if (getState(campaignId).active !== running) return refuse(running ? NO_FIGHT : FIGHT_RUNS);
    const [campaign, map] = await Promise.all([prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }), mapTokens(campaignId, mapId, true)]);
    if (!map || campaign?.currentMapId !== mapId) return refuse('An encounter starts on the map the table is on');
    const there = new Set(map.tokens.map((t) => t.id));
    const named = [...new Set(data.tokenIds)].filter((id) => there.has(id));
    if (named.length === 0) return refuse('None of those creatures is on the map');
    const fighting = new Set(running ? getState(campaignId).combatants.map((c) => c.tokenId) : []);
    const joining = named.filter((id) => !fighting.has(id));
    if (joining.length === 0) return refuse('Those creatures are in the fight already');

    const gone = [...new Set(data.tokenIds)].filter((id) => !there.has(id));
    // Deleted as the DM pressed: nobody is left to fight, unless one is in the order already.
    const meant = new Set([...joining, ...getState(campaignId).combatants.map((c) => c.tokenId)]);
    if (gone.length > 0 && (await partiesOf(campaignId, map.tokens.filter((t) => meant.has(t.id)))).hostile.length === 0) return refuse(NO_FOE);

    const out: EncounterStarted = { mapId, shown: [], added: [], surprised: [], rolls: [], asked: [], failed: [] };
    const failed = (step: EncounterFailure['step'], tokenIds: string[], error: string) => { if (tokenIds.length > 0) out.failed.push({ step, tokenIds, error }); };
    /** One part: what it throws is a failure of this part alone. */
    const part = async (step: EncounterFailure['step'], tokenIds: string[], run: () => Promise<void>): Promise<void> => {
      if (tokenIds.length === 0) return;
      try {
        await run();
      } catch (err) {
        logger.error('encounter.start: a part failed', { err, step, campaignId });
        failed(step, tokenIds, FAILED);
      }
    };
    failed('add', gone, GONE);
    failed('add', named.filter((id) => fighting.has(id)), 'In the fight already');

    const show = (data.show ?? []).filter((id) => joining.includes(id));
    await part('show', show, async () => {
      out.shown = await showTokens(io, campaignId, mapId, new Set(show));
      const after = new Map((await mapTokens(campaignId, mapId))?.tokens.map((t) => [t.id, t]));
      failed('show', show.filter((id) => after.get(id)?.visible === false), 'Still under the fog: reveal the fog there to show it');
    });

    const marked = (data.surprised ?? []).filter((id) => joining.includes(id));
    const skips = surpriseSkipsTurn((await campaignSettings(campaignId)).rules);
    if (!skips) failed('surprise', marked, 'Under this campaign\'s surprise rule nobody skips a turn: no mark was set');
    await part('add', joining, async () => {
      const outcome = await addCombatants(io, actor, { tokenIds: joining, mapId, surprised: new Set(skips ? marked : []), fight: running ? 'running' : 'before' });
      if (!outcome.ok) return failed('add', joining, outcome.error);
      out.added = outcome.added;
      failed('add', outcome.missing, GONE);
      out.surprised = getState(campaignId).combatants.filter((c) => c.surprised && marked.includes(c.tokenId)).map((c) => c.tokenId);
    });

    // Nobody came into the order: what was spotted stands, and the DM can try again.
    const isIn = () => getState(campaignId).combatants.some((c) => joining.includes(c.tokenId));
    // As they stand now: one shown above can be asked for.
    const waiting = () => getState(campaignId).combatants.filter((c) => c.initiative === null && joining.includes(c.tokenId)).map((c) => c.tokenId);
    if (!isIn()) return { ok: true, ...out };
    if (!running && getState(campaignId).active) {
      if (!out.failed.some((f) => f.error === FIGHT_RUNS)) failed('ask', waiting(), FIGHT_RUNS);
      return { ok: true, ...out };
    }
    let players: ReadonlySet<string> = new Set();
    await part('ask', waiting(), async () => {
      players = await playedTokens(campaignId, (await mapTokens(campaignId, mapId, true))?.tokens ?? []);
      const ask = waiting().filter((id) => players.has(id));
      if (ask.length === 0) return;
      if (running) return failed('roll', ask, 'Its player rolls in the tracker');
      const outcome = await askInitiative(io, campaignId, ask);
      if (outcome.ok) out.asked = outcome.asked;
      else failed('ask', ask, outcome.error);
    });
    // Where it could not be told who plays what, nobody is rolled for: a player's roll would be taken from them.
    if (!out.failed.some((f) => f.step === 'ask')) {
      const roll = waiting().filter((id) => !players.has(id));
      await part('roll', roll, async () => {
        const outcome = await rollInitiativeGroup(io, actor, { tokenIds: roll, mapId, unsetOnly: true });
        if (outcome.ok) out.rolls = outcome.rolls;
        else failed('roll', roll, outcome.error);
      });
    }
    if (isIn()) await closeOpen(io, campaignId, running ? 'joined' : 'started');
    return { ok: true, ...out };
  } finally {
    starting.delete(campaignId);
  }
}
