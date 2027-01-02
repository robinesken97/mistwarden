// Added for Mistwarden on 2027-01-01.
/**
 * What a feature, an item or an effect of the table does at a moment of its holder's that is no attack (utils/rules/effects/moments.ts;
 * model.ts Trigger): it has cast a spell, it has brought a creature to 0 hit points, it has used another
 * feature or taken an action, a creature near it has died, it has moved by a foe.
 *
 * - By the campaign's `automation.effects`, as what follows a hit is (services/hitFollowUps.ts): `auto` applies it; `suggest` asks the
 *   holder's player and the DM by a card (services/reactions.ts), which costs no reaction and goes with the turn; `manual` only says
 *   what the text gives. Outside a fight there are no cards, so `suggest` says it there too. One that costs something is always asked.
 * - It falls on the holder: hit points, temporary ones, damage, an effect named after its source, which takes the place of the one
 *   before it. What harms falls on the foe passed, or with `foesWithin` on each foe that near: a save is a combat event of its own, plain damage lands at once.
 * - Nothing for a holder at 0 hit points. So that the order in which one blow's targets fall changes nothing, what a combat event
 *   sets off waits until all of the event has landed (`afterTheBlow`).
 * - A table of the feature's own (model.ts FeatureTable) is rolled on at the moment, and what its row does follows at once. Who throws real dice is
 *   asked for the number by the same card on `auto` too; by hand, and for real dice outside a fight, the whole table is said.
 * - What a player is not shown stays out of what they read, and the DM is told instead: a trigger from an effect hidden from the
 *   players, and a moment that would tell of a creature the holder's player is not sent (`unseen`), or a secret cast.
 *
 * Never throws: what set it off has happened already.
 */

import { AsyncLocalStorage } from 'async_hooks';
import { randomUUID } from 'crypto';
import type { ActiveEffect, Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { takeNamedCost } from '../utils/featureSpend';
import { collectSheetFeatures } from '../utils/featureEntries';
import { gainsText, costText, triggerFollowUps, type PlannedFollowUp } from '../utils/hitFollowUps';
import { damageByType, type DamageRollPart } from '../utils/rules/effects/damageParts';
import { collectModifiers, collectTriggers, type SourcedTrigger } from '../utils/rules/effects/evaluate';
import { opposed } from '../utils/rules/effects/aura';
import { grantExtras, namedLeft } from '../utils/rules/effects/dice';
import { MOMENT_FEET_MAX, momentTriggers, type MomentFacts, type SpellFacts } from '../utils/rules/effects/moments';
import type { Effect } from '../utils/rules/effects/model';
import type { HitPart } from '../utils/rules/effects/res';
import { costAmount, costPayerNames } from '../utils/rules/fifthEdition';
import { DEAD_HEALS_NOTHING } from '../utils/rules/hitPoints';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { heldEffectsOn } from '../utils/sheetConditions';
import { tokenDisplayName, tokenPublicName } from '../utils/tokenDisplayName';
import { straightPath } from '../utils/movementCost';
import { hexFrame } from '../utils/rules/optionalRules';
import { changeCharacterHitPoints, grantCharacterTemporaryHp } from '../websocket/handlers/characters';
import { damageToken, healToken } from '../websocket/handlers/damage';
import { getState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { inBackground } from '../utils/backgroundWork';
// Cycles (each reaches this file), used at call time only.
import { ranOnLater } from './appliedChanges';
import { oneAtATime, requestMomentSave, sheetOf } from './combatEvents';
import { playerController } from './effectClock';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { applyEffect, campaignEffectsMode, endRows, inForce, sentToItsPlayers, takeBackCastEffect } from './effects';
import { gmRoller, rollForMember } from './dice';
import { throwsByHand } from './idleTurn';
import { throwsRealDice } from './realDice';
import { tellGms } from './falls';
import { say } from './featureTurn';
import { placedTokens } from './fogCover';
import { ownDiceReaders } from './forcedMove';
import { refillWard } from './pointWards';
import { endOffer, isDown, offerOpen, offerReaction, reactionTimeoutMs, type EventCardClose } from './reactions';
import { sidesOf } from './sides';
import type { TokenMovedEvent } from './tokenMoved';
import { formOf } from './transform';
import { campaignSettings, mapTokens } from './turnEconomy';

/** The creature whose moment it is, and the map it stands on; no map for a character that stands on none. */
export interface MomentHolder { token: Token; mapId: string | null }
export interface MomentAbout {
  /** The DM's alone: a secret cast, or one of a creature the table does not see. */
  secret?: boolean;
  /** What set it off is a creature: the DM alone is told where the holder's player is not sent it. */
  creature?: { tokenId: string };
  /** A use its player asked for (services/featureUse.ts): what it takes, as its card is used. Refused, the card stays. */
  pay?: () => Promise<{ ok: true } | { ok: false; error: string }>;
  /** What the card says it costs, where `pay` takes it. */
  price?: string;
  /** The effect row that set it off: an effect that comes with it goes with it where it is taken back (services/featureStates.ts). */
  with?: string;
  /** The combat event that set it off: its effect goes with that hit or cast where it is taken back (momentsTakenBack). */
  event?: string;
}

// ── What a combat event sets off waits for the whole of it ──

interface Blow { event: string; spell?: SpellFacts; secret: boolean; later: Array<() => Promise<void>>; /** All of it has run: what comes now waits for nothing. */ over?: true }
const blows = new AsyncLocalStorage<Blow>();

/** Land an event (services/combatEvents.ts applyEvent), and then run what its damage set off. `spell`: the one it deals its damage by; `secret`: the DM's alone. */
export async function afterTheBlow<T>({ event, spell, secret }: { event: string; spell: SpellFacts | null; secret: boolean }, land: () => Promise<T>): Promise<T> {
  const blow: Blow = { event, ...(spell && { spell }), secret, later: [] };
  try {
    return await blows.run(blow, land);
  } finally {
    for (const run of blow.later) await run();
    blow.over = true;
  }
}

/** What the damage that lands now comes by: the spell, if any, and whether the event is the DM's alone. */
export const landing = (): Pick<Blow, 'spell' | 'secret'> => blows.getStore() ?? { secret: false };

/** Where a character stands: its token in the fight first, else its first one, else nowhere. */
export async function holderOfCharacter(campaignId: string, characterId: string): Promise<MomentHolder | null> {
  const placed = (await placedTokens(campaignId)).filter((p) => p.token.characterId === characterId);
  const fighting = placed.find((p) => getState(campaignId).combatants.some((c) => c.tokenId === p.token.id));
  if (fighting ?? placed[0]) return fighting ?? placed[0];
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { name: true, userId: true } });
  return character ? { token: { id: '', name: character.name, characterId, controlledBy: character.userId, visible: true, conditions: [] } as unknown as Token, mapId: null } : null;
}

// ── A moment ──

/** On whom a plan falls: each foe within `feet` of the holder, one creature (by its token's id), the one picked `among` several, `other` than the holder, `several` (hit points alone), else the holder. */
export type Onto = { feet: number } | { tokenId: string } | { among: Token[] } | { other: MomentHolder } | { several: MomentHolder[] } | undefined;
interface Ready { plan: PlannedFollowUp; onto: Onto; /** Of an effect hidden from the players. */ hidden: boolean }

/** Whether what this creature does to another may be told to who plays that one: they are sent it, or nobody but the DM plays the other. */
export const tellsOf = async (campaignId: string, holder: Token, other: Token): Promise<boolean> =>
  !holder.id || !(await playerController(campaignId, other.controlledBy ?? null)) || (await sentToItsPlayers(campaignId, other, holder.id));

/** Whoever plays the other creature would read of a holder they are not sent (tellsOf): the DM is told in place of it. */
const leftToDm = (campaignId: string, { token }: MomentHolder, { name, does }: PlannedFollowUp, other: MomentHolder) =>
  tellGms(campaignId, name, `${name}: ${does.startsWith(tokenPublicName(other.token)) ? '' : `${tokenDisplayName(other.token)} `}${does}. Its player is not shown ${tokenDisplayName(token)}, so nothing was done: apply it by hand.`, token.id || undefined);

/**
 * A use its player asked for does what it does (services/featureUse.ts), as `automation.effects` is: `suggest` asks in a fight by the same card, and takes
 * the price as that is used; else it is spent now, and carried out, or said where effects are kept by hand.
 */
export async function carryUse(io: Server, campaignId: string, holder: MomentHolder, { source, trigger }: Pick<SourcedTrigger, 'source' | 'trigger'>, sheet: unknown, onto: Onto, about: Required<Pick<MomentAbout, 'pay' | 'price'>>): Promise<{ ok: true; asked?: true } | { ok: false; error: string }> {
  const plan = planOf({ source, effectName: source.name, trigger }, sheet);
  if (!plan) return { ok: false, error: `${source.name} does nothing this can carry out` };
  const mode = await campaignEffectsMode(campaignId);
  const other = onto && 'other' in onto ? onto.other : null;
  if (other && !(await tellsOf(campaignId, holder.token, other.token))) {
    const spent = await about.pay();
    if (spent.ok) await leftToDm(campaignId, holder, plan, other);
    return spent;
  }
  const among = onto && 'several' in onto ? onto.several : null;
  if (mode === 'suggest' && getState(campaignId).active && holder.mapId) {
    await ask(io, campaignId, holder, among ? { ...plan, does: `${plan.does}: ${namesOf(among)}` } : other ? { ...plan, does: `${tokenPublicName(other.token)} ${plan.does}` } : plan, onto, about);
    return { ok: true, asked: true };
  }
  const spent = await about.pay();
  if (!spent.ok) return spent;
  if (mode === 'auto') await bestEffort('moments.use', () => act(io, campaignId, holder, plan, onto));
  else await tell(io, campaignId, holder, plan, `${other ? `${tokenPublicName(other.token)} ` : ''}${plan.does}${among ? `: ${namesOf(among)}` : ''} (apply it by hand)`);
  return { ok: true };
}

const namesOf = (creatures: readonly MomentHolder[]): string => creatures.map((c) => tokenPublicName(c.token)).join(', ');

/** What a trigger does, as what follows a hit is planned; an effect for its holder goes by the trigger's own source. */
function planOf(sourced: SourcedTrigger, sheet: unknown, ownTurn = true): PlannedFollowUp | null {
  const [plan] = triggerFollowUps([sourced], sheet, undefined, false, false, undefined, { ownTurn });
  if (!plan) return null;
  const { trigger } = sourced;
  const outward = !!trigger.foesWithin || (trigger.on === 'passes' && !plan.gains);
  // With no attack there is no hit for plain damage to come with.
  const damage = [...plan.plain, ...plan.damage];
  const own: Effect | null = plan.effect && !outward ? { ...plan.effect, name: plan.name.slice(0, 100), source: { ...sourced.source }, tone: undefined } : plan.effect;
  if (own && !own.tone) delete own.tone;
  return { ...plan, damage, plain: [], effect: own, does: wordsOf(plan, sourced) };
}

/** Hit points of a number or dice. What a hit dealt (`healDealt`) goes with a hit alone: at a moment there is none. */
const given = (plan: PlannedFollowUp) => (plan.gains && 'expression' in plan.gains ? plan.gains : undefined);

function wordsOf(plan: PlannedFollowUp, { trigger }: SourcedTrigger): string {
  const gains = given(plan);
  const does = gains ? gainsText(gains.expression, gains.temp)
    : plan.effect && !trigger.foesWithin && trigger.on !== 'passes' ? `gains ${plan.name}`
      : plan.does.replace(/ with the hit$/, '') || plan.notes.join('. ');
  return trigger.foesWithin ? `each foe within ${trigger.foesWithin} feet: ${does}` : does;
}

/** A moment of this creature's has come: what it does at it happens, is asked or is said. */
export async function atMoment(io: Server, campaignId: string, holder: MomentHolder, facts: MomentFacts, about: MomentAbout = {}): Promise<void> {
  const blow = blows.getStore();
  const run = () => bestEffort(`moments.${facts.on}`, () => moment(io, campaignId, holder, facts, { ...(blow && { event: blow.event }), ...about }));
  if (blow && !blow.over) blow.later.push(() => blows.exit(run));
  else await run();
}

/** A feature of this creature has been used, or an action taken (`names`: all it goes by): what its other features do then. Not waited for, as the answer to the use does not hang on it. */
export function afterUse(io: Server, campaignId: string, who: MomentHolder | { characterId: string }, names: readonly string[], about: MomentAbout = {}): void {
  inBackground('what a use sets off', () => bestEffort('moments.used', async () => {
    const holder = 'token' in who ? who : await holderOfCharacter(campaignId, who.characterId);
    if (holder) await atMoment(io, campaignId, holder, { on: 'used', used: names }, about);
  }));
}

/** A character with several tokens on the map is one creature: the nearest of them stands for it. */
function onePerCreature<T extends { token: Token; away: number }>(near: readonly T[]): T[] {
  const kept = new Map<string, T>();
  for (const n of near) {
    const key = n.token.characterId ?? n.token.id;
    if (n.away < (kept.get(key)?.away ?? Infinity)) kept.set(key, n);
  }
  return [...kept.values()];
}

/** A creature of this map has died (not fallen unconscious): what that does for each creature near it. */
export async function afterDeath(io: Server, campaignId: string, { token: fallen, mapId }: { token: Token; mapId: string }): Promise<void> {
  await bestEffort('moments.diesNear', async () => {
    const map = await mapTokens(campaignId, mapId);
    if (!map) return;
    // A creature without a sheet has a trigger by an effect on it alone.
    const affected = new Set((await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), targetTokenId: { not: null } }, select: { targetTokenId: true } })).map((r) => r.targetTokenId));
    const near = onePerCreature(map.tokens.filter((t) => t.id !== fallen.id && (!t.characterId || t.characterId !== fallen.characterId) && t.type !== 'object' && (t.characterId || affected.has(t.id)))
      .map((token) => ({ token, away: tokenDistanceFt(fallen, token, map) })).filter(({ away }) => away <= MOMENT_FEET_MAX));
    if (near.length === 0) return;
    const sides = await sidesOf(campaignId, [fallen, ...near.map((n) => n.token)]);
    for (const { token, away } of near) {
      await atMoment(io, campaignId, { token, mapId }, { on: 'diesNear', away, foe: opposed(sides.get(token.id), sides.get(fallen.id)) }, { secret: landing().secret, creature: { tokenId: fallen.id } });
    }
  });
}

/**
 * What a hit does to a second foe within `plan.second` feet of the one hit (model.ts Trigger `second`): in `auto` at once where only one
 * stands there, else the attacker's player and the DM pick it on a card. Those the player is not sent are no pick, and the DM is told of them.
 */
export async function reachAnother(io: Server, campaignId: string, holder: MomentHolder, planned: PlannedFollowUp, firstId: string, { secret }: { secret: boolean }): Promise<void> {
  const { token: actor, mapId } = holder;
  const map = mapId ? await mapTokens(campaignId, mapId) : null;
  const first = map?.tokens.find((t) => t.id === firstId);
  const mode = await campaignEffectsMode(campaignId);
  if (!map || !first || mode === 'manual') return;
  const { cost: _paid, second = 0, ...rest } = planned;
  const does = planned.does.replace(/, and the same on another foe within \d+ feet of it/, '').replace(/ with the hit$/, '');
  const plan: PlannedFollowUp = { ...rest, damage: [...rest.plain, ...rest.damage], plain: [], does };
  const near = map.tokens.filter((t) => t.id !== actor.id && t.id !== firstId && t.type !== 'object' && (t.layer ?? 'token') === 'token' && tokenDistanceFt(first, t, map) <= second);
  const sides = await sidesOf(campaignId, [actor, ...near]);
  const open: Token[] = [];
  const kept: Token[] = [];
  for (const t of near) {
    if (!opposed(sides.get(actor.id), sides.get(t.id)) || (await isDown(campaignId, t))) continue;
    (!secret && (await sentToItsPlayers(campaignId, actor, t.id)) ? open : kept).push(t);
  }
  if (kept.length > 0) await tellGms(campaignId, plan.name, `${plan.name}: it can also reach ${kept.map(tokenDisplayName).join(', ')}, which players are not to know of: ${does}. Apply it by hand.`, kept[0].id);
  if (open.length === 0) return;
  // As if the hidden ones were not there: a card in place of it would tell of them.
  if (mode === 'auto' && open.length === 1) return act(io, campaignId, holder, plan, { tokenId: open[0].id });
  if (getState(campaignId).active) return ask(io, campaignId, holder, plan, { among: open }, {});
  await tell(io, campaignId, holder, plan, `${does}, on one of ${open.map(tokenPublicName).join(', ')} (apply it by hand)`);
}

/** The squares a creature has walked in its turn now, and the foes it has passed. In memory, as the turn is. */
const walks = new Map<string, { turnId?: string; cells: Array<{ x: number; y: number }>; passed: Set<string> }>();

/** The acting creature of a fight has walked: what its features do to each foe it came near and went on from, once a turn for each. None for what moved it, nor for the GM's "Place anyway". */
export async function afterWalk(io: Server, { campaignId, mapId, tokenId, from, to, path, kind }: TokenMovedEvent): Promise<void> {
  const fight = getState(campaignId);
  if (kind !== 'move' || !fight.active || fight.currentTokenId !== tokenId || (from.x === to.x && from.y === to.y)) return;
  await bestEffort('moments.passes', async () => {
    const map = await mapTokens(campaignId, mapId);
    const token = map?.tokens.find((t) => t.id === tokenId);
    if (!map || !token) return;
    const key = JSON.stringify([campaignId, tokenId]);
    const before = walks.get(key);
    const walk = before?.turnId === fight.turnId && before ? before : { turnId: fight.turnId, cells: [], passed: new Set<string>() };
    walks.set(key, walk);
    // The square it stood in as its turn began, and the one it stands in now, are none it has passed through.
    const left = [...(walk.cells.length > 0 ? [{ x: from.x, y: from.y }] : []), ...(path?.length ? path : straightPath(from, to, hexFrame(map) ?? undefined)).slice(0, -1)];
    walk.cells.push(to);
    const others = map.tokens.filter((t) => t.id !== tokenId && t.type !== 'object' && !walk.passed.has(t.id))
      .map((t) => ({ t, away: Math.min(Infinity, ...left.map((cell) => tokenDistanceFt({ ...token, position: cell }, t, map))) })).filter(({ away }) => away <= MOMENT_FEET_MAX);
    if (others.length === 0) return;
    // Read once for the move: most creatures have nothing of the kind, and then nobody near is looked at.
    const triggers = (await triggersOf(campaignId, token, 'passes')).all;
    if (triggers.length === 0) return;
    const sides = await sidesOf(campaignId, [token, ...others.map((o) => o.t)]);
    for (const { t, away } of others) {
      if (!opposed(sides.get(tokenId), sides.get(t.id)) || momentTriggers(triggers, { on: 'passes', away }).length === 0 || (await isDown(campaignId, t))) continue;
      walk.passed.add(t.id);
      await atMoment(io, campaignId, { token, mapId }, { on: 'passes', away }, { creature: { tokenId: t.id } });
    }
  });
}

/** A die granted to another character: what the giver's features add for who got it, beside the die (model.ts `grantMore`). Not waited for. */
export function afterGrant(io: Server, campaignId: string, giverId: string, recipientId: string, granting: string): void {
  inBackground('what a granted die brings', () => bestEffort('moments.grant', async () => {
    const [giver, other] = [await holderOfCharacter(campaignId, giverId), await holderOfCharacter(campaignId, recipientId)];
    const sheet = giver && (await sheetOf(campaignId, giver.token))?.data;
    if (!giver || !other || !sheet) return;
    const held = await heldEffectsOn(prisma, campaignId, { characterId: giverId });
    const { more } = grantExtras(collectModifiers({ sheet, applied: held.filter((h) => !h.hidden).map((h) => h.effect), mind: formOf(sheet)?.mind }), granting, sheet);
    const mode = await campaignEffectsMode(campaignId);
    for (const { name, tempHp, gives } of more) {
      const source = { kind: 'feature' as const, name };
      const plan = planOf({ source, effectName: name, trigger: { on: 'used', action: gives ? { modifiers: gives.modifiers } : { tempHp: tempHp! }, ...(gives && { duration: gives.duration }) } }, sheet);
      if (!plan) continue;
      if (mode === 'auto') await act(io, campaignId, giver, plan, { other });
      else if (mode === 'suggest' && getState(campaignId).active && giver.mapId) await ask(io, campaignId, giver, { ...plan, does: `${tokenPublicName(other.token)} ${plan.does}` }, { other }, {});
      else await tell(io, campaignId, other, plan, `${plan.does} (apply it by hand)`);
    }
  }));
}

/** What an effect that came with the row, or the combat event, `id` carries as its source's id. */
export const cameWith = (id: string): string => `with:${id}`;

/** By the effect that came with a hit or cast, what it took the place of. In memory, as the open cards are: after a restart it does not come back. */
const inPlaceOf = new Map<string, ActiveEffect[]>();
const KEPT = 500;

type Db = Prisma.TransactionClient | typeof prisma;
const useTakenBack = async (db: Db, campaignId: string, event: string): Promise<boolean> => (await db.combatEvent.count({ where: { id: event, campaignId, useTakenBack: true } })) > 0;
/** The hit or cast this effect came with, where its use of the turn was taken back. */
export async function fromTakenBack(db: Db, campaignId: string, effect: unknown): Promise<string | undefined> {
  const id = (effect as { source?: { id?: unknown } } | null)?.source?.id;
  const event = typeof id === 'string' && id.startsWith(cameWith('')) ? id.slice(cameWith('').length) : undefined;
  return event !== undefined && (await useTakenBack(db, campaignId, event)) ? event : undefined;
}

/** What comes back where this row goes: what it took the place of, and for one whose own hit was taken back what that had replaced, fewer the rounds it stood. */
async function stoodBefore(campaignId: string, rowId: string, gone = 0): Promise<ActiveEffect[]> {
  const back: ActiveEffect[] = [];
  for (const row of inPlaceOf.get(rowId) ?? []) {
    if (await fromTakenBack(prisma, campaignId, row.effect)) {
      const { duration } = row.effect as unknown as Effect;
      const stood = duration && 'rounds' in duration && row.remainingRounds !== null ? duration.rounds - row.remainingRounds : 0;
      back.push(...(await stoodBefore(campaignId, row.id, gone + stood)));
    } else if (row.remainingRounds === null || row.remainingRounds > gone) back.push({ ...row, remainingRounds: row.remainingRounds === null ? null : row.remainingRounds - gone });
  }
  return back;
}

/**
 * The use of the turn of a hit or a cast was taken back (turnEconomy.ts setEconomy, siege.ts undoSiege): the effects its moments set go, and what
 * each took the place of comes back. A card still open from it has nothing left to use (`stands`). Hit points a moment changed stay, as the hit's own damage does.
 */
export async function momentsTakenBack(io: Server, campaignId: string, event: string): Promise<void> {
  // Before the rows are read, so that one put on meanwhile finds it (`put`). Without `updatedAt`, which says when the event was applied.
  await prisma.$executeRaw`UPDATE "CombatEvent" SET "useTakenBack" = true WHERE id = ${event} AND "campaignId" = ${campaignId}`;
  const set = await prisma.activeEffect.findMany({ where: { campaignId, effect: { path: ['source', 'id'], equals: cameWith(event) } }, select: { id: true } });
  if (set.length === 0) return;
  const rows = set.map((r) => r.id);
  const replaced: ActiveEffect[] = [];
  for (const id of rows) replaced.push(...(await stoodBefore(campaignId, id)));
  for (const id of rows) inPlaceOf.delete(id);
  await takeBackCastEffect(io, campaignId, null, { rows, replaced, temporary: 0 }, false);
}

/** What a creature has for this kind of moment: `all` of it, and what is `open`, not of an effect hidden from the players. */
async function triggersOf(campaignId: string, token: Token, on: MomentFacts['on']): Promise<{ sheet: unknown; all: SourcedTrigger[]; open: () => SourcedTrigger[] }> {
  const [character, held] = await Promise.all([sheetOf(campaignId, token), heldEffectsOn(prisma, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id })]);
  const sheet = character?.data;
  const of = (effects: typeof held) => collectTriggers({ sheet, applied: effects.map((h) => h.effect), mind: formOf(sheet)?.mind }, on);
  return { sheet, all: of(held), open: () => of(held.filter((h) => !h.hidden)) };
}

/** A refill by the level of the spell just cast, as the number it comes to. */
function byLevel(sourced: SourcedTrigger, { spell }: MomentFacts): SourcedTrigger {
  const { action } = sourced.trigger;
  if (!('refill' in action) || !action.perSpellLevel) return sourced;
  return { ...sourced, trigger: { ...sourced.trigger, action: { refill: action.refill, amount: action.perSpellLevel * (spell?.level ?? 0) } } };
}

async function readyAt(campaignId: string, { token }: MomentHolder, facts: MomentFacts, about: MomentAbout): Promise<Ready[]> {
  const { sheet, all: has, open: shown } = await triggersOf(campaignId, token, facts.on);
  const all = momentTriggers(has, facts);
  if (all.length === 0) return [];
  const open = momentTriggers(shown(), facts).map((t) => JSON.stringify(t));
  const fight = getState(campaignId);
  return all.flatMap((sourced) => {
    const plan = planOf(byLevel(sourced, facts), sheet, !fight.active || fight.currentTokenId === token.id);
    const { foesWithin, on } = sourced.trigger;
    const onto: Onto = foesWithin ? { feet: foesWithin } : on === 'passes' && !plan?.gains && about.creature ? { tokenId: about.creature.tokenId } : undefined;
    return plan ? [{ plan, onto, hidden: !open.includes(JSON.stringify(sourced)) }] : [];
  });
}

/** The turn each creature last had a feature's once-a-turn trigger in, by campaign, token and feature. In memory, as the follow-ups of a hit are. */
const usedInTurn = new Map<string, string>();

async function moment(io: Server, campaignId: string, holder: MomentHolder, facts: MomentFacts, about: MomentAbout): Promise<void> {
  const ready = await readyAt(campaignId, holder, facts, about);
  if (ready.length === 0 || (await isDown(campaignId, holder.token))) return;
  const mode = await campaignEffectsMode(campaignId);
  const unseen = about.secret === true || (!!about.creature && !(await sentToItsPlayers(campaignId, holder.token, about.creature.tokenId)));
  for (const { plan: planned, onto, hidden } of ready) {
    if (!(await stands(campaignId, about))) return;
    const from = about.with ?? about.event;
    const plan =
      about.with && planned.table
        ? { ...planned, table: { ...planned.table, ...(await stateOfRow(about.with)) } }
        : from && planned.effect
          ? { ...planned, effect: { ...planned.effect, source: { ...planned.effect.source, id: cameWith(from) } } }
          : planned;
    // One asked about has had its turn too, whatever the answer: as a hit's is.
    const { active, turnId } = getState(campaignId);
    // A character's whichever of its tokens stands near.
    const key = JSON.stringify([campaignId, holder.token.characterId ?? holder.token.id, plan.name]);
    const once = plan.oncePerTurn && active && turnId;
    if (once && usedInTurn.get(key) === turnId) continue;
    if (unseen || hidden) {
      await tellGms(campaignId, plan.name, `${plan.name}: ${tokenDisplayName(holder.token)}: ${plan.does}. ${hidden ? 'The effect' : 'What set it off'} is hidden from the players, so nothing was done: apply it by hand.`, holder.token.id || undefined);
      continue;
    }
    // Only now: a turn used up by what its player is not shown would tell of it, as the next one in sight would set off nothing.
    if (once) usedInTurn.set(key, turnId);
    const thrown = !!plan.table && mode !== 'manual' && (throwsByHand(campaignId, { tokenId: holder.token.id, characterId: holder.token.characterId }, (await campaignSettings(campaignId)).automation)
      || (await throwsRealDice(campaignId, { targetCharacterId: holder.token.characterId, targetTokenId: holder.token.id })));
    const asks = mode !== 'manual' && (mode === 'suggest' || !!plan.cost || thrown);
    if (asks && getState(campaignId).active && holder.mapId) await ask(io, campaignId, holder, plan, onto, about);
    // By hand nothing happens by itself, and outside a fight nobody is asked; a line to read out is said in every mode.
    else if (mode === 'manual' || asks) await tell(io, campaignId, holder, plan, `${plan.table ? tableWords(plan.table) : plan.does}${plan.cost ? `, for ${await priceOf(campaignId, holder, plan)}` : ''} (apply it by hand)`);
    else await act(io, campaignId, holder, plan, onto, about);
  }
}

/** The state the effect `id` put its creature in, for what a table gives while it lasts. */
async function stateOfRow(id: string): Promise<{ state?: string }> {
  const row = await prisma.activeEffect.findUnique({ where: { id }, select: { effect: true } });
  const key = (row?.effect as { inState?: { key?: unknown } } | null)?.inState?.key;
  return typeof key === 'string' ? { state: key } : {};
}

/** A table in words, to roll on by hand: "roll 1d8: 1 to 2, ...; 3, ...". */
const tableWords = ({ sides, rows }: NonNullable<PlannedFollowUp['table']>): string => `roll 1d${sides}: ${rows.map((r, i) => {
  const from = (rows[i - 1]?.upTo ?? 0) + 1;
  return `${from === r.upTo ? from : `${from} to ${r.upTo}`}, ${r.text.replace(/\.$/, '')}`;
}).join('; ')}`;

/** The roll on a feature's table, and what its row says and does. */
async function rollOnTable(io: Server, campaignId: string, holder: MomentHolder, { name, table }: PlannedFollowUp, about: MomentAbout): Promise<void> {
  const { sides, rows, state, rolled: shown } = table!;
  const parts = shown === undefined ? await rolled(io, campaignId, holder, [{ expression: `1d${sides}`, type: null }], 'custom', name) : [{ amount: shown, type: null }];
  const row = parts && rows.find((r) => totalOf(parts) <= r.upTo);
  if (!row) return tell(io, campaignId, holder, { name }, `${tableWords(table!)} (by hand)`);
  await tell(io, campaignId, holder, { name }, `${totalOf(parts)}${shown === undefined ? '' : ' (typed)'}: ${row.text}`);
  if (!row.does) return;
  const { does, duration, save, foesWithin } = row;
  const kept = 'modifiers' in does && !duration && !foesWithin;
  const from = about.with ?? about.event;
  const sheet = (await sheetOf(campaignId, holder.token))?.data;
  const plan = planOf({ source: { kind: 'feature', name }, effectName: name, trigger: { on: 'used', action: does, ...(save && { save }), ...(foesWithin && { foesWithin }), ...(duration ? { duration } : kept && state ? { duration: { until: 'long' } } : {}) } }, sheet);
  if (!plan) return;
  // Under a name of its own, so that it takes the place of no other effect of the feature, its state's least of all.
  const effect = plan.effect && { ...plan.effect, ...(!foesWithin && { name: `${name} (${row.text})`.slice(0, 100) }), ...(from && { source: { ...plan.effect.source, id: cameWith(from) } }), ...(kept && state && { inState: { key: TABLE_STATE, with: state } }) };
  await act(io, campaignId, holder, { ...plan, effect }, foesWithin ? { feet: foesWithin } : undefined);
}
/** What a table's effect is in, so that it ends with the state that set the roll off (services/statePicks.ts endHanging). */
const TABLE_STATE = 'rolled-on-a-table';

/** Say it to the DMs and the holder's owner; of a creature without a sheet to the DMs alone. */
async function tell(io: Server, campaignId: string, { token }: MomentHolder, plan: Pick<PlannedFollowUp, 'name'>, text: string): Promise<void> {
  const sheet = await sheetOf(campaignId, token);
  if (sheet) await say(io, campaignId, sheet, plan.name, text, token.visible === false);
  else await tellGms(campaignId, plan.name, `${plan.name}: ${tokenDisplayName(token)} ${text}`, token.id);
}

const priceOf = async (campaignId: string, { token }: MomentHolder, plan: PlannedFollowUp): Promise<string> => costText(plan.cost!, (await sheetOf(campaignId, token))?.data, plan.name);

/** The holder's player and the DM are asked. Each time is a card of its own, and a price the holder cannot meet asks nobody. */
async function ask(io: Server, campaignId: string, holder: MomentHolder, plan: PlannedFollowUp, onto: Onto, about: MomentAbout): Promise<void> {
  const { token, mapId } = holder;
  if (plan.cost) {
    const sheet = (await sheetOf(campaignId, token))?.data;
    if ((namedLeft(collectSheetFeatures(sheet), costPayerNames(plan.cost), sheet) ?? 0) < costAmount(plan.cost, sheet)) return;
  }
  const { automation } = await campaignSettings(campaignId);
  const among = onto && 'among' in onto ? onto.among : null;
  const price = about.price ? ` (${about.price})` : plan.cost ? ` (${await priceOf(campaignId, holder, plan)})` : '';
  const fight = getState(campaignId);
  const other = onto && 'tokenId' in onto ? (await mapTokens(campaignId, mapId!))?.tokens.find((t) => t.id === onto.tokenId) : undefined;
  const named = other ? ` on ${tokenPublicName(other)}` : '';
  await offerReaction(io, campaignId, token, {
    kind: 'event', reactorTokenId: token.id, mapId: mapId!, reactorName: tokenDisplayName(token), triggerTokenId: about.creature?.tokenId ?? null, triggerName: null, title: plan.name,
    text: `${plan.name}${named}: ${plan.does}${among ? ' on one more foe' : ''}?`, mode: 'suggest', options: among ? among.map((t) => ({ key: t.id, name: tokenPublicName(t) })) : [{ key: plan.name, name: `${plan.name}${price}`, ...(plan.table && { dice: `1d${plan.table.sides}` }) }], free: true,
  }, reactionTimeoutMs(automation), closeAsk(campaignId, plan, onto, about, ranOnLater()), { on: `moment:${randomUUID()}`, turnId: fight.turnId, turnsBegun: fight.turnsBegun?.[token.id] ?? 0, free: true });
}

/** Whether what set it off still stands: a state (`with`), or a hit or cast (`event`), taken back meanwhile takes with it what came of it, or was still to come. */
const stands = async (campaignId: string, { with: row, event }: MomentAbout): Promise<boolean> => !(event && (await useTakenBack(prisma, campaignId, event))) && (!row || (await prisma.activeEffect.count({ where: { id: row, campaignId } })) > 0);

/** `ranOn`: where an event set it off, which does not take it along when it is taken back. */
const closeAsk = (campaignId: string, plan: PlannedFollowUp, onto: Onto, about: MomentAbout, ranOn: ReturnType<typeof ranOnLater>): EventCardClose => (io, card, choice, by, answer) => oneAtATime(card.id, async () => {
  if (!offerOpen(card.id)) return { ok: false, error: 'That is over' };
  if (choice === 'use') {
    if (!(await stands(campaignId, about))) {
      await endOffer(io, card.id, 'skip', by);
      return { ok: false, error: `${plan.name}: what set it off was taken back` };
    }
    const token = (await mapTokens(campaignId, card.mapId))?.tokens.find((t) => t.id === card.reactorTokenId);
    const picked = answer.option ?? (card.options!.length === 1 ? card.options![0].key : undefined);
    if (!card.options!.some((o) => o.key === picked)) return { ok: false, error: 'Pick one of those offered' };
    if (!token || (await isDown(campaignId, token))) return { ok: false, error: `${plan.name} cannot be used now` };
    const shown = answer.typed?.total;
    if (shown !== undefined && !(plan.table && shown >= 1 && shown <= plan.table.sides)) return { ok: false, error: plan.table ? `1d${plan.table.sides} shows 1 to ${plan.table.sides}` : `${plan.name} takes no typed dice` };
    if (plan.cost) {
      const taken = token.characterId ? await prisma.$transaction((tx) => takeNamedCost(tx, token.characterId!, plan.cost!)) : null;
      if (!taken?.ok) return { ok: false, error: taken?.error ?? `${plan.name} cannot be used now` };
      await emitCharacterUpdated(campaignId, taken.character, { characterId: taken.character.id, tokensChanged: false });
    }
    const spent = await about.pay?.();
    if (spent?.ok === false) return spent;
    const holder = { token, mapId: card.mapId };
    const other = onto && 'other' in onto ? onto.other : null;
    if (other && !(await tellsOf(campaignId, token, other.token))) await leftToDm(campaignId, holder, plan, other);
    else await bestEffort('moments.use', () => act(io, campaignId, holder, plan.table && shown !== undefined ? { ...plan, table: { ...plan.table, rolled: shown } } : plan, onto && 'among' in onto ? { tokenId: picked! } : onto, about));
    if (ranOn) await bestEffort('moments.ranOn', () => ranOn(`${plan.name} of ${tokenDisplayName(token)}`));
  }
  await endOffer(io, card.id, choice, by);
  return { ok: true };
});

// ── What happens ──

/** What a roll is called to who is not told the feature. */
export const UNNAMED = { heal: 'Healing', damage: 'Damage', custom: 'Roll' } as const;

/** Dice of the holder's, in the log as its own to who is sent it (ownDiceReaders); a number as it is. Null where nobody can roll them. */
export async function rolled(io: Server, campaignId: string, { token, mapId }: MomentHolder, parts: readonly DamageRollPart[], kind: 'heal' | 'damage' | 'custom', name: string): Promise<HitPart[] | null> {
  if (parts.every((p) => !/d/i.test(p.expression))) return parts.map((p) => ({ amount: Math.max(0, Number(p.expression) || 0), type: p.type }));
  // A hidden creature whose player is not sent it either: a GM rolls, as its player reads their own secret rolls.
  const gmsAlone = token.visible === false && !(await sentToItsPlayers(campaignId, token, token.id));
  const roller = (gmsAlone ? null : await playerController(campaignId, token.controlledBy ?? null)) ?? (await gmRoller(campaignId));
  const { secret, audience, named } = await ownDiceReaders(campaignId, token);
  const words = named ? name.slice(0, 100) : UNNAMED[kind];
  const made = roller && await rollForMember(io, roller, {
    expression: parts.map((p) => p.expression).join('+'), ...(kind === 'damage' && { damageParts: parts }), kind, purpose: words, label: words, characterName: tokenDisplayName(token),
    ...(mapId ? { tokenId: token.id, mapId } : token.characterId ? { characterId: token.characterId, sheetId: token.characterId } : {}), ...(secret && { secret: true }),
  }, undefined, undefined, undefined, audience);
  if (!made?.ok) return null;
  const { roll } = made;
  return ((kind === 'damage' ? damageByType({ result: roll.result, kind: 'damage', breakdown: roll.breakdown }) : undefined) ?? [{ amount: roll.result, type: parts[0].type }])
    .map((p) => ({ amount: Math.max(0, p.amount), type: p.type ?? null }));
}

/** Damage on one creature, through its own defenses; false where it could not land. `by`: the character it is credited to. */
async function hurt(io: Server, campaignId: string, target: Token, mapId: string, parts: readonly HitPart[], by?: string | null): Promise<boolean> {
  const traits = { magical: false, attack: false };
  const real = parts.filter((p) => p.amount > 0);
  if (!target.characterId) return real.length === 0 || !('error' in (await damageToken(io, campaignId, { mapId, tokenId: target.id, parts: real.map((p) => ({ amount: p.amount, type: p.type ?? null })), traits, attackerCharacterId: by })));
  let landed = true;
  for (const p of real) landed = !!(await changeCharacterHitPoints(io, campaignId, target.characterId, -p.amount, p.type ? { type: p.type, ...traits } : undefined, by)) && landed;
  return landed;
}

const totalOf = (parts: readonly HitPart[]): number => parts.reduce((sum, p) => sum + p.amount, 0);

/** Put an effect on these creatures for the holder, in place of its earlier one of that name on each. */
async function put(io: Server, campaignId: string, { token }: MomentHolder, effect: Effect, targets: readonly Token[], clock: 'source' | 'target'): Promise<boolean> {
  const gm = await gmRoller(campaignId);
  if (!gm) return false;
  let all = true;
  for (const target of targets) {
    const ended: EndedRow[] = [];
    const done = await applyEffect(io, gm, {
      targets: [target.id ? { tokenId: target.id } : { characterId: target.characterId! }], effect,
      ...(token.id ? { sourceTokenId: token.id, clockTokenId: clock === 'target' && target.id ? target.id : token.id } : { sourceCharacterId: token.characterId! }),
    }, async (tx, applied) => {
      const row = await tx.activeEffect.findUniqueOrThrow({ where: { id: applied[0] } });
      const older = {
        ...inForce(campaignId), id: { not: row.id }, targetCharacterId: row.targetCharacterId, targetTokenId: row.targetTokenId, sourceCharacterId: row.sourceCharacterId, sourceTokenId: row.sourceTokenId,
        AND: [{ effect: { path: ['name'], equals: effect.name } }, { effect: { path: ['source', 'kind'], equals: effect.source.kind } }],
      };
      const gone = await tx.activeEffect.findMany({ where: older });
      if (gone.length > 0) inPlaceOf.set(row.id, gone);
      for (const id of [...inPlaceOf.keys()].slice(0, -KEPT)) inPlaceOf.delete(id);
      await endRows(tx, older, ended);
    });
    // The conditions the older one held are the new one's now.
    if (done.ok && ended.length > 0) await clearEffectConditions(ended, { endHooks: false, concentration: false });
    all = done.ok && all;
  }
  // Taken back while it was put on.
  const over = await fromTakenBack(prisma, campaignId, effect);
  if (over) await momentsTakenBack(io, campaignId, over);
  return all;
}

async function act(io: Server, campaignId: string, holder: MomentHolder, plan: PlannedFollowUp, onto: Onto, about: MomentAbout = {}): Promise<void> {
  if (plan.table) return rollOnTable(io, campaignId, holder, plan, about);
  const byHand = () => tell(io, campaignId, holder, plan, `${plan.does} (apply it by hand)`);
  const { token } = holder;
  if (onto && 'feet' in onto) return onFoes(io, campaignId, holder, plan, onto.feet);
  // What it has is for the other, who is told as of its own.
  if (onto && 'other' in onto) {
    if (!plan.effect) return act(io, campaignId, onto.other, plan, undefined);
    return (await put(io, campaignId, holder, plan.effect, [onto.other.token], 'target')) ? tell(io, campaignId, onto.other, plan, plan.does) : tell(io, campaignId, onto.other, plan, `${plan.does} (apply it by hand)`);
  }
  if (onto && 'several' in onto) {
    const gains = given(plan);
    const parts = gains && await rolled(io, campaignId, holder, [{ expression: gains.expression, type: null }], gains.temp ? 'custom' : 'heal', plan.name);
    if (!gains || !parts) return byHand();
    for (const each of onto.several) await act(io, campaignId, each, { ...plan, gains: { ...gains, expression: String(totalOf(parts)) } }, undefined);
    return;
  }
  if (onto && 'tokenId' in onto) {
    const other = holder.mapId ? (await mapTokens(campaignId, holder.mapId))?.tokens.find((t) => t.id === onto.tokenId) : undefined;
    if (!other || !(await isDown(campaignId, other))) await onCreatures(io, campaignId, holder, plan, other ? [other] : []);
    return;
  }
  if (plan.save) return byHand();
  if (plan.refill) {
    const back = token.characterId ? await refillWard(io, campaignId, token.characterId, plan.refill.ward, plan.refill.points) : null;
    // Whole already: nothing to tell of.
    return back === null ? byHand() : back > 0 ? tell(io, campaignId, holder, plan, `refills ${plan.refill.ward} by ${back}`) : undefined;
  }
  const gains = given(plan);
  if (gains) {
    const parts = await rolled(io, campaignId, holder, [{ expression: gains.expression, type: null }], gains.temp ? 'custom' : 'heal', plan.name);
    if (!parts) return byHand();
    const amount = totalOf(parts);
    if (amount <= 0) return;
    const words = gainsText(amount, gains.temp);
    if (!token.characterId) {
      const healed = await healToken(io, campaignId, token.id, amount, undefined, gains.temp);
      return tell(io, campaignId, holder, plan, healed ? words : `${words} (apply it by hand)`);
    }
    if (gains.temp) {
      const got = await grantCharacterTemporaryHp(io, campaignId, token.characterId, amount);
      return tell(io, campaignId, holder, plan, got ? (got.kept ? `would give ${amount} temporary hit points, ${got.temp} kept` : words) : `${words} (apply it by hand)`);
    }
    const healed = await changeCharacterHitPoints(io, campaignId, token.characterId, amount);
    return tell(io, campaignId, holder, plan, healed ? (healed.dead ? DEAD_HEALS_NOTHING : words) : `${words} (apply it by hand)`);
  }
  if (plan.damage.length > 0) {
    const parts = await rolled(io, campaignId, holder, plan.damage, 'damage', plan.name);
    return parts && (await hurt(io, campaignId, token, holder.mapId ?? '', parts)) ? tell(io, campaignId, holder, plan, `takes ${damageText(parts)}`) : byHand();
  }
  if (plan.effect) return (await put(io, campaignId, holder, plan.effect, [token], 'source')) ? tell(io, campaignId, holder, plan, plan.does) : byHand();
  await tell(io, campaignId, holder, plan, plan.does);
}

const damageText = (parts: readonly HitPart[]): string => parts.map((p) => `${p.amount} ${p.type ? `${p.type} ` : ''}damage`).join(' and ');

/** What falls on each foe of the holder's that near: those its player is not sent are the DM's to do. */
async function onFoes(io: Server, campaignId: string, holder: MomentHolder, plan: PlannedFollowUp, feet: number): Promise<void> {
  const map = holder.mapId ? await mapTokens(campaignId, holder.mapId) : null;
  if (!map) return tell(io, campaignId, holder, plan, `${plan.does} (apply it by hand)`);
  const near = map.tokens.filter((t) => t.id !== holder.token.id && t.type !== 'object' && (t.layer ?? 'token') === 'token' && tokenDistanceFt(holder.token, t, map) <= feet);
  const sides = await sidesOf(campaignId, [holder.token, ...near]);
  const foes: Token[] = [];
  for (const t of near) if (opposed(sides.get(holder.token.id), sides.get(t.id)) && !(await isDown(campaignId, t))) foes.push(t);
  await onCreatures(io, campaignId, { token: map.tokens.find((t) => t.id === holder.token.id) ?? holder.token, mapId: holder.mapId }, plan, foes);
}

/** What a plan does to these creatures of the holder's map: with a save as an event of its own, else at once. */
export async function onCreatures(io: Server, campaignId: string, holder: MomentHolder, plan: PlannedFollowUp, creatures: readonly Token[]): Promise<void> {
  const { token, mapId } = holder;
  const seen: Token[] = [];
  for (const t of creatures) {
    if (await sentToItsPlayers(campaignId, token, t.id)) seen.push(t);
    else await tellGms(campaignId, plan.name, `${plan.name}: ${tokenDisplayName(t)}, which the player of ${tokenDisplayName(token)} is not shown: ${plan.does}. Apply it by hand.`, t.id);
  }
  if (seen.length === 0 || !mapId) return;
  const byHand = () => tell(io, campaignId, holder, plan, `${plan.does} (apply it by hand)`);
  if (plan.save) {
    const ranOn = ranOnLater();
    const asked = await requestMomentSave(io, campaignId, { mapId, actor: token, targets: seen, name: plan.name, save: plan.save, damage: plan.damage, ...(plan.effect && { effect: plan.effect }), ...(plan.push && { move: plan.push }) });
    if (!asked) return byHand();
    return void (await bestEffort('moments.ranOn', async () => { await ranOn?.(`${plan.name} of ${tokenDisplayName(token)}`); }));
  }
  if (plan.damage.length > 0) {
    const parts = await rolled(io, campaignId, holder, plan.damage, 'damage', plan.name);
    if (!parts) return byHand();
    let landed = true;
    for (const t of seen) landed = (await hurt(io, campaignId, t, mapId, parts, token.characterId)) && landed;
    return landed ? tell(io, campaignId, holder, plan, `deals ${damageText(parts)} to ${seen.map(tokenPublicName).join(', ')}`) : byHand();
  }
  if (plan.effect) return (await put(io, campaignId, holder, plan.effect, seen, plan.clock)) ? tell(io, campaignId, holder, plan, plan.does) : byHand();
  await byHand();
}
