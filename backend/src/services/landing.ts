// Added for Mistwarden on 2027-01-02.
/**
 * What a fall does (SRD 5.1, Falling): "At the end of a fall, a creature takes 1d6 bludgeoning damage for every 10 feet it
 * fell, to a maximum of 20d6. The creature lands prone, unless it avoids taking damage from the fall."
 *
 * - A flyer that cannot stay up is noticed by services/falls.ts; any other fall the DM begins (`token.fall`, GM only). A mount
 *   takes its riders with it.
 * - `automation.effects` decides: `auto` lands it, `suggest` tells the DM with a button (`effect.hook` with `fall`), `manual` only says
 *   it, as it is in any game system but 5E. One the DM begins by hand lands in every mode. Where the campaign rolls its dice at the table, a player's creature
 *   waits for the DM in `auto` too, who types the total; the app rolls for every other.
 * - Before the damage, in a fight and unless `automation.reactions` is `manual`, whoever has a reaction to a fall is asked
 *   (model.ts ReactionHook `falls`): Slow Fall, Feather Fall. All that fall at once are one batch, so one Feather Fall holds up to five of
 *   them: the nearest the caster sees, none of the other side. The cards are ordinary reaction cards (services/reactions.ts), and the
 *   fall goes on once they are closed; the DM landing it closes them as Skip.
 * - Landing takes the token down by the feet it fell, then deals the damage through the usual paths, so defenses, temporary hit
 *   points, death saves and concentration saves act as always, then puts Prone on a creature that took any.
 * - Under Feather Fall it sinks 60 feet a round and lands on its feet. One that is not down yet keeps an effect of that name
 *   and sinks on as each of its turns starts.
 * - What landing changed is kept as the changes of an applied combat event are (services/appliedChanges.ts), under a stored event that goes to
 *   nobody (`record`), whose id is the fall's. The DM's line names it (`fall.undo`), and taking it back is that undo (services/takeBack.ts): the height, the
 *   mount, hit points with all they met, and Prone. What somebody changed since stays and is told; a second press takes that back too.
 *   shortcut: the reaction and the slot stay spent, as they go before it lands; the DM gives those back by hand.
 *
 * What is open is held in memory: after a restart the DM lands it by hand.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { withMapsLocked } from '../utils/mapTokens';
import { fallingDamage } from '../utils/movementCost';
import { opposed } from '../utils/rules/effects/aura';
import type { CombatEvent } from '../utils/rules/effects/combatEvent';
import { FALL_MOMENT, type Effect } from '../utils/rules/effects/model';
import { formulaValue } from '../utils/rules/effects/formula';
import type { ReactionOption } from '../utils/rules/effects/reactions';
import { anchoredFallFt } from '../utils/rules/gearRules';
import { CLIMBERS_KIT_EFFECT } from '../utils/rules/itemUse';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { tokenDisplayName, tokenPublicName } from '../utils/tokenDisplayName';
import type { TokenFall } from '../validators/falls';
import { changeCharacterHitPoints } from '../websocket/handlers/characters';
import { damageToken } from '../websocket/handlers/damage';
import { getState } from '../websocket/initiativeState';
import { broadcastMapData, type Token } from '../websocket/shared';
import { bestEffort } from '../websocket/utils';
// Cycles (each reaches this file through falls.ts), used at call time only.
import { recordApplied } from './appliedChanges';
import { creatureOf, oneAtATime, payReaction, reactionsOf, readEvent, readyToReact, sheetOf, storeEvent } from './combatEvents';
import { gmRoller, rollForMember } from './dice';
import { playerController } from './effectClock';
import { applyEffect, campaignEffectsMode, endEffect, inForce, sentToItsPlayers } from './effects';
import { heldAloft, tellGms } from './falls';
import { mappingRows } from './featureMappings';
import { placedTokens } from './fogCover';
import { playersSeeing, sightAudience } from './forcedMove';
import { endOffer, offerOpen, offerReaction, reactionTimeoutMs, whoNotices, type EventCardClose } from './reactions';
import { sidesOf } from './sides';
import { ridesByRules } from './riding';
import { comeOff } from './unseating';
import { undoEvent } from './takeBack';
import { afterTokenMoved } from './tokenMoved';
import { campaignSettings, isProne, mapTokens, modeOf, type Outcome } from './turnEconomy';

/** A creature that begins to fall, and why. */
export interface FallFrom { tokenId: string; feet: number; reason: string }

/** A fall not over yet. `batch`: those that began with it. `softened`: what reactions take off its damage. `cards`: the open ones that may still change it. */
interface Falling extends FallFrom {
  id: string; batch: string; campaignId: string; mapId: string; softened: number; by: string[]; floats: boolean; cards: Set<string>;
  /** Begun by the DM: it lands without being asked for, with the dice typed. */
  byHand: boolean; typed?: { total: number };
  /** The fall of the mount that took it along. */ under?: Falling;
}
/** What `token.fall` is answered: `waits` where a reaction is asked first; `taken` is the damage that got through. */
export interface FallAnswer { fallId: string; waits?: true; taken?: number; prone?: boolean }

/** The words and ids a fall adds to the DM's line: `id` and `expression` to land it, `types` where the DM types its dice; `undo` to take it back. */
export type FallTold = { id: string; expression: string | null; types?: true } | { undo: string };

const falling = new Map<string, Falling>();
/** Tokens on their way down: taken off `falling`, and not yet hurt and apart from their mount. */
const comingDown = new Set<string>();
/** What a fall that is over came to, for the answer to whoever began it by hand. */
const landed = new Map<string, Pick<FallAnswer, 'taken' | 'prone'>>();
const LANDED_MAX = 500;
/** SRD 5.1, Feather Fall: "A falling creature's rate of descent slows to 60 feet per round until the spell ends." */
const FLOAT_FT = 60;
const FLOATING: Effect = { name: 'Feather Fall', source: { kind: 'spell', name: 'Feather Fall' }, modifiers: [], duration: { rounds: 10 }, tone: 'beneficial' };
const PRONE: Effect = { name: 'Prone', source: { kind: 'condition', name: 'Fall' }, modifiers: [{ kind: 'condition', condition: 'prone' }], duration: { until: 'manual' }, tone: 'harmful' };

/** Whether this creature has a fall that is not over; one the DM set on the ground by hand has none. */
export const fallOpen = (campaignId: string, { id, elevation }: Pick<Token, 'id' | 'elevation'>): boolean =>
  comingDown.has(id) || ((elevation ?? 0) > 0 && [...falling.values()].some((f) => f.campaignId === campaignId && f.tokenId === id));

const refuse = (error: string) => ({ ok: false as const, error });
const FALL_OVER = 'That fall is over';

const say = (fall: Pick<Falling, 'campaignId' | 'tokenId'>, text: string, told?: FallTold) => tellGms(fall.campaignId, 'Falling', text, fall.tokenId, told && { fall: told });

const rowsOn = (campaignId: string, token: Pick<Token, 'id' | 'characterId'>) => prisma.activeEffect.findMany({
  where: { ...inForce(campaignId), OR: [{ targetTokenId: token.id }, ...(token.characterId ? [{ targetCharacterId: token.characterId }] : [])] }, select: { id: true, effect: true },
});
const named = (row: { effect: unknown }, { name, source }: Pick<Effect, 'name' | 'source'>): boolean => {
  const effect = row.effect as { name?: unknown; source?: { kind?: unknown } } | null;
  return effect?.name === name && effect.source?.kind === source.kind;
};

/** Whether the total of this creature's fall is typed: the campaign rolls its dice at the table, and a player plays it. */
const typesDice = async (campaignId: string, token: Token): Promise<boolean> =>
  (await campaignSettings(campaignId)).automation.dice === 'table' && !!(await playerController(campaignId, token.controlledBy ?? null));

const lineOf = async (fall: Falling, token: Token, height: number): Promise<string> => {
  const kept = fall.feet < height && !fall.byHand ? ` (anchored by a climber's kit, ${height} ft up)` : '';
  const less = fall.softened > 0 ? ` ${fall.by.join(' and ')}: ${fall.softened} less damage.` : '';
  return `${tokenDisplayName(token)} falls ${fall.feet} ft${kept}: ${fall.reason}.${less}`;
};

/** Creatures fall: ask who can react, then land them or leave them to the DM, by the campaign's setting. Answers the falls it began. */
export async function beginFalls(io: Server, campaignId: string, from: readonly FallFrom[], byHand?: { typed?: { total: number } }): Promise<string[]> {
  const rides = await ridesByRules(campaignId);
  // The rule is 5E's: in any other game system a fall is only said, unless the DM begins it.
  const mode = rides ? await campaignEffectsMode(campaignId) : 'manual';
  const placed = await placedTokens(campaignId);
  const batch = randomUUID();
  const begun: Falling[] = [];
  for (const { tokenId, feet: height, reason } of from) {
    const at = placed.find(({ token }) => token.id === tokenId);
    if (!at) continue;
    const rows = byHand ? [] : await rowsOn(campaignId, at.token);
    if (rows.some((r) => named(r, FLOATING))) continue;
    const feet = anchoredFallFt(height, rows.some((r) => (r.effect as { name?: unknown } | null)?.name === CLIMBERS_KIT_EFFECT.name));
    const fallOf = (token: Token, why: string): Falling =>
      ({ id: randomUUID(), batch, campaignId, mapId: at.mapId, tokenId: token.id, feet, reason: why, softened: 0, by: [], floats: false, cards: new Set(), byHand: !!byHand, ...(byHand?.typed && token.id === tokenId && { typed: byHand.typed }) });
    const fall = fallOf(at.token, reason);
    if (mode === 'manual' && !byHand) {
      await say(fall, await lineOf(fall, at.token, height));
      continue;
    }
    begun.push(fall, ...placed.filter(({ token }) => rides && token.mountedOn === tokenId).map(({ token }) => ({ ...fallOf(token, 'its mount falls'), under: fall })));
  }
  if (begun.length === 0) return [];
  // One that falls anew in the meantime falls once.
  for (const old of [...falling.values()]) if (old.campaignId === campaignId && begun.some((f) => f.tokenId === old.tokenId)) await drop(io, old);
  for (const fall of begun) falling.set(fall.id, fall);
  await oneAtATime(batch, async () => {
    await bestEffort('falls.reactions', () => askReactions(io, campaignId, begun));
    for (const fall of begun) await goOn(io, fall);
  });
  return begun.map((f) => f.id);
}

/** Take a fall off the open ones and close the cards that were for it alone; false where it is over already. */
async function drop(io: Server, fall: Falling): Promise<boolean> {
  if (!falling.delete(fall.id)) return false;
  for (const card of fall.cards) if (![...falling.values()].some((f) => f.cards.has(card))) await endOffer(io, card, 'skip', 'dm');
  return true;
}

/** A fall with no card left to wait for lands, or is left to the DM; one that waits is told of. */
async function goOn(io: Server, fall: Falling): Promise<void> {
  if (!falling.has(fall.id)) return;
  const at = (await placedTokens(fall.campaignId)).find(({ token }) => token.id === fall.tokenId);
  if (!at) return void (await drop(io, fall));
  const types = await typesDice(fall.campaignId, at.token);
  const self = fall.byHand || fall.floats || (!types && (await campaignEffectsMode(fall.campaignId)) === 'auto');
  if (self && fall.cards.size === 0) return void (await land(io, fall, fall.typed));
  const waits = fall.cards.size > 0 ? ' A reaction is asked first.' : '';
  await say(fall, `${await lineOf(fall, at.token, at.token.elevation ?? 0)}${waits}`, { id: fall.id, expression: fallingDamage(fall.feet).expression, ...(types && { types: true as const }) });
}

// ── Reactions ──

const list = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** The falls of a batch a `float` holds up for this creature: the nearest it sees in reach, its own first. */
async function floated(campaignId: string, mapId: string, reactor: Token, { hook }: ReactionOption, falls: readonly Falling[], tokens: readonly Token[]): Promise<Falling[]> {
  if (hook.do !== 'float') return [];
  const map = (await mapTokens(campaignId, mapId))!;
  const sides = await sidesOf(campaignId, [...tokens]);
  const near: Array<{ fall: Falling; away: number }> = [];
  for (const fall of falls) {
    const token = tokens.find((t) => t.id === fall.tokenId);
    if (!token || fall.floats) continue;
    const away = token.id === reactor.id ? -1 : tokenDistanceFt(reactor, token, map);
    if (away > (hook.feet ?? 0) || opposed(sides.get(reactor.id), sides.get(token.id))) continue;
    if (away >= 0 && (!(await sentToItsPlayers(campaignId, reactor, token.id)) || !(await whoNotices(campaignId, mapId, [reactor], token)).has(reactor.id))) continue;
    near.push({ fall, away });
  }
  return near.sort((a, b) => a.away - b.away).slice(0, hook.creatures).map(({ fall }) => fall);
}

/** Ask everyone in the fight who can react to these falls, one card a creature. A fall too short to hurt asks nobody. */
async function askReactions(io: Server, campaignId: string, begun: readonly Falling[]): Promise<void> {
  const fight = getState(campaignId);
  const { automation, rules } = await campaignSettings(campaignId);
  const mode = modeOf(automation, 'reactions');
  const falls = begun.filter((f) => fallingDamage(f.feet).dice > 0);
  if (!fight.active || mode === 'manual' || falls.length === 0) return;
  const rows = await mappingRows();
  for (const mapId of new Set(falls.map((f) => f.mapId))) {
    const here = falls.filter((f) => f.mapId === mapId);
    const tokens = (await mapTokens(campaignId, mapId))?.tokens ?? [];
    for (const reactor of tokens.filter((t) => t.type !== 'object' && fight.combatants.some((c) => c.tokenId === t.id))) {
      const choices: Array<{ option: ReactionOption; for: Falling[] }> = [];
      for (const option of await reactionsOf(campaignId, reactor, FALL_MOMENT, rules, rows)) {
        const own = option.hook.do === 'soften' ? here.filter((f) => f.tokenId === reactor.id) : await floated(campaignId, mapId, reactor, option, here, tokens);
        if (own.length > 0) choices.push({ option, for: own });
      }
      if (choices.length === 0) continue;
      const nameOf = (f: Falling) => tokenPublicName(tokens.find((t) => t.id === f.tokenId)!);
      const shown = [...new Set(choices.flatMap((c) => c.for))];
      const card = await offerReaction(io, campaignId, reactor, {
        kind: 'event', eventId: begun[0].batch, reactorTokenId: reactor.id, mapId, reactorName: tokenPublicName(reactor), triggerTokenId: shown[0].tokenId, triggerName: nameOf(shown[0]),
        text: `${list(shown.map((f) => `${nameOf(f)} falls ${f.feet} ft`))}.`, mode,
        options: choices.map(({ option: o, for: f }) => ({ key: o.key, name: o.hook.do === 'float' && f.some((x) => x.tokenId !== reactor.id) ? `${o.name}: ${list(f.map(nameOf))}` : o.name, ...(o.slotLevels && { slotLevels: o.slotLevels }) })),
      }, reactionTimeoutMs(automation), closeCard(campaignId, choices), { on: FALL_MOMENT, turnId: fight.turnId, turnsBegun: fight.turnsBegun?.[reactor.id] ?? 0 });
      if (card) for (const fall of shown) fall.cards.add(card.id);
    }
  }
}

/** A card is answered: what the reaction does to the falls it was offered for, then those that wait for nothing more go on. */
const closeCard = (campaignId: string, choices: ReadonlyArray<{ option: ReactionOption; for: Falling[] }>): EventCardClose => (io, card, choice, by, answer, actor) => oneAtATime(card.eventId!, async () => {
  if (!offerOpen(card.id)) return refuse('That reaction is over');
  const mine = [...falling.values()].filter((f) => f.cards.has(card.id));
  if (choice === 'use') {
    const ready = await readyToReact(campaignId, card, FALL_MOMENT, answer);
    if (!ready.ok) return ready;
    const { option } = ready;
    const helped = (choices.find((c) => c.option.key === option.key)?.for ?? []).filter((f) => falling.has(f.id) && !f.floats);
    if (helped.length === 0) return refuse(FALL_OVER);
    const spent = await payReaction(io, campaignId, card, ready, actor);
    if (!spent.ok) return spent;
    for (const fall of helped) {
      if (option.hook.do === 'float') fall.floats = true;
      else if (option.hook.do === 'soften') fall.softened += Math.max(0, formulaValue(option.hook.amount, ready.sheet?.data));
      fall.by.push(option.name);
    }
  }
  await endOffer(io, card.id, choice, by);
  for (const fall of mine) fall.cards.delete(card.id);
  // Nothing is left to do for one that floats: the cards for such falls alone go.
  for (const open of new Set(mine.flatMap((f) => [...f.cards]))) {
    const held = [...falling.values()].filter((f) => f.cards.has(open));
    if (held.some((f) => !f.floats)) continue;
    await endOffer(io, open, 'skip', 'dm');
    for (const fall of held) fall.cards.delete(open);
  }
  for (const fall of mine) if (fall.cards.size === 0) await bestEffort('falls.land', () => goOn(io, fall));
  return { ok: true };
});

// ── Landing ──

/** The dice of a fall, rolled as the faller's own, or the total typed; read by who is sent the creature. Null where they could not be rolled. */
async function rollFall(io: Server, fall: Falling, token: Token, expression: string, typed?: { total: number }): Promise<number | null> {
  const { campaignId, mapId, feet } = fall;
  const sight = token.visible === false ? null : await playersSeeing(campaignId, token.id);
  const roller = (sight?.every ? await playerController(campaignId, token.controlledBy ?? null) : null) ?? (await gmRoller(campaignId));
  const made = roller && await rollForMember(io, roller, {
    expression: typed ? String(typed.total) : expression, damageParts: [{ expression: typed ? String(typed.total) : expression, type: 'bludgeoning' }], kind: 'damage',
    purpose: `Falling damage (bludgeoning, ${feet} ft)${typed ? ' (typed)' : ''}`, label: 'Falling damage', characterName: token.name, tokenId: token.id, mapId, ...(!sight?.every && { secret: true }),
  }, undefined, undefined, undefined, sight && !sight.every ? sightAudience(sight) : undefined);
  return made?.ok ? made.roll.result : null;
}

/** Take the token down by `feet`, no lower than the ground; the height it had and has. Null where it is gone. */
async function lower(io: Server, campaignId: string, mapId: string, tokenId: string, to: (from: number) => number): Promise<{ from: number; to: number } | null> {
  const moved = await withMapsLocked([mapId], async (tx) => {
    const tokens = readTokens((await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } }))?.tokens ?? null);
    const token = tokens.find((t) => t.id === tokenId);
    if (!token) return null;
    const from = token.elevation ?? 0;
    const at = Math.max(0, to(from));
    if (at !== from) await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens.map((t) => (t.id === tokenId ? { ...t, elevation: at } : t))) } });
    return { from, to: at, position: token.position };
  });
  if (!moved || moved.from === moved.to) return moved;
  await bestEffort('falls.map', async () => { await broadcastMapData(io, campaignId, { id: mapId }); });
  // SRD 5.1, Opportunity Attacks: none for one that falls past a foe, as for any move that is not its own.
  await afterTokenMoved({ campaignId, mapId, tokenId, from: moved.position, to: moved.position, fromElevation: moved.from, kind: 'push' });
  return moved;
}

/** The fall is over: the token comes down, takes the damage and lies prone. */
async function land(io: Server, fall: Falling, typed?: { total: number }): Promise<Outcome<FallAnswer>> {
  const { campaignId, mapId, tokenId } = fall;
  const token = (await placedTokens(campaignId)).find((p) => p.token.id === tokenId && p.mapId === mapId)?.token;
  if (!token) { await drop(io, fall); return refuse('Token not found'); }
  const { dice, expression } = fallingDamage(fall.feet);
  if (typed && !fall.floats && (typed.total < dice || typed.total > dice * 6)) return refuse(expression ? `${expression} shows ${dice} to ${dice * 6}` : 'A fall of less than 10 feet deals no damage');
  comingDown.add(tokenId);
  try {
    if (!(await drop(io, fall))) return refuse(FALL_OVER);
    const fight = getState(campaignId);
    const record: CombatEvent = {
      id: fall.id, kind: 'effect', stage: 'applied', record: true, groupId: null, actor: null, targets: [{ creature: creatureOf(token, mapId) }], against: null,
      round: fight.active ? fight.round : null, turn: null, secret: true, createdAt: new Date().toISOString(),
    };
    await storeEvent(campaignId, record);
    return await recordApplied(campaignId, record, () => comeDown(io, fall, token, expression, typed));
  } finally {
    comingDown.delete(tokenId);
  }
}

async function comeDown(io: Server, fall: Falling, token: Token, expression: string | null, typed?: { total: number }): Promise<Outcome<FallAnswer>> {
  const { campaignId, mapId, tokenId } = fall;
  const who = tokenDisplayName(token);
  const down = await lower(io, campaignId, mapId, tokenId, (from) => from - (fall.floats ? Math.min(FLOAT_FT, fall.feet) : fall.feet));
  if (!down) return refuse('Token not found');
  const keep = (came: Pick<FallAnswer, 'taken' | 'prone'>) => {
    if (landed.size >= LANDED_MAX) landed.delete(landed.keys().next().value!);
    landed.set(fall.id, came);
  };
  const apart = async () => { if (token.mountedOn && await ridesByRules(campaignId)) await comeOff(io, campaignId, mapId, tokenId, { prone: false, words: '', quiet: true }); };
  if (fall.floats) {
    // Held up alone, its mount gone from under it.
    if (!fall.under?.floats) await apart();
    keep({ taken: 0, prone: false });
    if (down.to > 0) await putOn(io, campaignId, token, FLOATING);
    await say(fall, down.to > 0 ? `${who} sinks 60 ft a round under Feather Fall: ${down.to} ft up.` : `${who} lands on its feet under Feather Fall.`, { undo: fall.id });
    return { ok: true, fallId: fall.id, taken: 0, prone: false };
  }
  const total = expression ? await rollFall(io, fall, token, expression, typed) : 0;
  if (total === null) {
    keep({ taken: 0, prone: false });
    await say(fall, `${who} is down. The damage was not rolled (${expression}): deal it by hand.`, { undo: fall.id });
    return { ok: true, fallId: fall.id };
  }
  // Its mount fell with it: on the ground the two are apart.
  await apart();
  const taken = await hurt(io, campaignId, mapId, token, Math.max(0, total - fall.softened));
  // One that keeps no hit points here is hurt all the same where anything is left of the damage.
  const hit = (taken ?? total - fall.softened) > 0;
  const proneId = hit && token.type !== 'object' && !isProne(token) ? await putOn(io, campaignId, token, PRONE) : null;
  // Also where dropping to 0 hit points laid it down first (services/bindingConditions.ts): it is this fall's, and goes with it.
  if (proneId) await prisma.activeEffect.updateMany({ where: { id: proneId }, data: { setConditions: ['prone'] } });
  const prone = hit && (proneId !== null || isProne(token));
  keep({ taken: taken ?? 0, prone });
  const less = fall.softened > 0 ? ` (${fall.by.join(' and ')}: ${Math.min(total, fall.softened)} less)` : '';
  const damage = !expression ? 'no damage' : taken === null && hit ? `${total - fall.softened} bludgeoning damage, to deal by hand` : `${taken ?? 0} bludgeoning damage`;
  await say(fall, `${who} fell ${fall.feet} ft: ${damage}${less}${prone ? ', prone' : ''}.`, { undo: fall.id });
  return { ok: true, fallId: fall.id, taken: taken ?? 0, prone };
}

/** Deal the damage through the creature's defenses; what got through, or null where its hit points are not kept here. */
async function hurt(io: Server, campaignId: string, mapId: string, token: Token, amount: number): Promise<number | null> {
  if (amount === 0) return 0;
  const traits = { magical: false, attack: false };
  if (token.characterId) {
    const done = await changeCharacterHitPoints(io, campaignId, token.characterId, -amount, { type: 'bludgeoning', ...traits });
    return done ? done.taken : null;
  }
  const done = await damageToken(io, campaignId, { mapId, tokenId: token.id, parts: [{ amount, type: 'bludgeoning' }], traits });
  return 'error' in done ? null : done.amount;
}

/** Put an effect of the rules on the creature; its row, or null where it takes none (immune to being prone). */
async function putOn(io: Server, campaignId: string, token: Token, effect: Effect): Promise<string | null> {
  const gm = await gmRoller(campaignId);
  const target = token.characterId && (await sheetOf(campaignId, token)) ? { characterId: token.characterId } : { tokenId: token.id };
  const done = gm && await applyEffect(io, gm, { targets: [target], effect, clockTokenId: token.id, ...(token.visible === false && { hidden: true }) });
  return done?.ok ? done.applied[0] ?? null : null;
}

/** As a creature's turn starts: one under Feather Fall still in the air sinks on, and the spell ends for it as it lands. */
export async function sinkAtTurn(io: Server, campaignId: string, tokenId: string | null): Promise<void> {
  await bestEffort('falls.sink', async () => {
    const at = tokenId ? (await placedTokens(campaignId)).find(({ token }) => token.id === tokenId) : undefined;
    if (!at || !(at.token.elevation ?? 0)) return;
    const row = (await rowsOn(campaignId, at.token)).find((r) => named(r, FLOATING));
    const down = row && await lower(io, campaignId, at.mapId, at.token.id, (from) => from - FLOAT_FT);
    if (!row || !down) return;
    const gm = await gmRoller(campaignId);
    if (down.to === 0 && gm) await endEffect(io, gm, row.id);
    await tellGms(campaignId, 'Falling', `${tokenDisplayName(at.token)} ${down.to === 0 ? 'lands on its feet under Feather Fall' : `sinks under Feather Fall: ${down.to} ft up`}.`, at.token.id);
  });
}

// ── By hand ──

/** The DM lands a fall, begins one or takes one back (validators/falls.ts). */
export async function fallByHand(io: Server, campaignId: string, data: TokenFall): Promise<Outcome<FallAnswer>> {
  if ('undo' in data) return takeBack(io, campaignId, data.undo);
  if ('fallId' in data) {
    const fall = falling.get(data.fallId);
    if (!fall || fall.campaignId !== campaignId) return refuse(FALL_OVER);
    return oneAtATime(fall.batch, () => land(io, fall, data.typed));
  }
  const token = (await mapTokens(campaignId, data.mapId, true))?.tokens.find((t) => t.id === data.tokenId);
  if (!token) return refuse('Token not found');
  const feet = data.feet ?? token.elevation ?? 0;
  if (feet <= 0) return refuse('It stands on the ground: say how many feet it falls');
  const { dice, expression } = fallingDamage(feet);
  if (data.typed && (data.typed.total < dice || data.typed.total > dice * 6)) return refuse(expression ? `${expression} shows ${dice} to ${dice * 6}` : 'A fall of less than 10 feet deals no damage');
  const [fallId] = await beginFalls(io, campaignId, [{ tokenId: token.id, feet, reason: 'by the DM\'s word' }], { typed: data.typed });
  if (!fallId) return refuse('Token not found');
  const over = landed.get(fallId);
  return over ? { ok: true, fallId, taken: over.taken, prone: over.prone } : { ok: true, fallId, waits: true };
}

/** Take back a fall that is over, or, pressed again, what was left because somebody had changed it since. */
async function takeBack(io: Server, campaignId: string, id: string): Promise<Outcome<FallAnswer>> {
  const gone = refuse('That fall is taken back already, or too long ago');
  const was = await readEvent(campaignId, id);
  const gm = await gmRoller(campaignId);
  if (!was?.record || !gm) return gone;
  const { creature, takenBack, leftAsIs } = was.targets[0];
  if (takenBack && !leftAsIs) return gone;
  const done = await heldAloft(campaignId, creature.tokenId, () => undoEvent(io, { campaignId, userId: gm.userId, role: 'GM' }, { eventId: id, ...(takenBack && { changedToo: true }) }));
  if (!done.ok) return refuse(done.error);
  const now = (await readEvent(campaignId, id))?.targets[0];
  const left = (now?.leftAsIs ?? []).map((l) => `${l.what} changed since: ${l.now} stays, without the fall it would be ${l.back}.`);
  await tellGms(campaignId, 'Falling', [`The fall of ${creature.realName ?? creature.name} is taken back.`, ...left, ...(now?.ranOn ?? [])].join(' '), creature.tokenId, left.length > 0 ? { fall: { undo: id } } : undefined);
  return { ok: true, fallId: id };
}

/** Forget every fall (tests). */
export function clearFalls(): void {
  falling.clear();
  comingDown.clear();
  landed.clear();
}
