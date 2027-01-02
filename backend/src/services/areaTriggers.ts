// Added for Mistwarden on 2026-12-14 (C-p10).
/**
 * Triggers: an area of `kind: 'trigger'` waits on the map for a creature to
 * step into it (Glyph of Warding), then asks the DM (p10).
 *
 * - Fires: a token moves into it (token-moved hook, services/tokenMoved.ts):
 *   its centre goes from outside to inside somewhere along the path the move
 *   took (movedInto; a teleport: where it lands). Objects never set one off;
 *   a wall's burning side never on entering (areaZones.ts: a Wall of Fire
 *   deals at a turn's end). One with
 *   `triggerFiresOn: 'kind'` only a creature of its `triggerCreatureType`.
 * - Then: the GM is sent `trigger.fired`, a card with Resolve and Skip
 *   (p10 Q3 a). A once-only trigger is gone at once, so nobody sets it off
 *   twice; one that stays is shown to the players from then on (Q1 a: hidden
 *   until it fires).
 * - Resolve (`trigger.resolve`): the dice and the save as a zone's are
 *   dealt (services/areaZones.ts zoneDamage), by the campaign's
 *   `automation.attackDamage` (the tile the mock names, TRIGGER_RULE):
 *   `manual` says the dice and the DC, `suggest` rolls both and proposes the
 *   damage, `auto` also applies it. Told as `area.damage` with
 *   `when: 'trigger'`. A trigger with a `condition` gives it on a failed save,
 *   with dice or without (services/areaConditions.ts). Skip lets it pass. Either way `trigger.resolved` goes
 *   to the GMs, so every DM page closes the card.
 *
 * - A trap that attacks (`attack`, services/trapAttacks.ts) rolls against Armor Class first, as the card is resolved, and
 *   deals its dice, save and conditions for each hit; the rolls are told to the DMs with `trigger.resolved`.
 * - A zone crossing (proposeCrossing): a creature crossed a zone with dice on
 *   entering as far as a move without a path shows (areaZones.ts
 *   enterDamage). The same card, with `crossingTurn`: Resolve deals the
 *   zone's dice in its `effects` mode and is that turn's entry; Skip leaves
 *   the entry unused.
 *
 * Glyph of Warding (D3):
 * - What sets one off (`triggerOn`): a creature moving in (`enter`), its
 *   door opened (`door`, `triggerDoorId`: triggersAfterDoorOpened, from
 *   every path that opens a door), or the GM (`manual`, `trigger.fire`), for
 *   a chest or a book the map does not know of.
 * - Explosive runes (`burstFt`, 20): every creature in that sphere round the
 *   glyph gets a card, the one that set it off among them; "the sphere
 *   spreads around corners", so walls do not shelter. A spell glyph
 *   (`storedSpellName`, its level, its library id) holds a spell in place of
 *   dice: its card names it, and Resolve deals nothing; the GM casts it at
 *   the creature that set it off with the spell's own flow (the card says
 *   so), since the server has no cast of its own.
 * - Placed by its caster: a player may place one hidden and once only
 *   (services/mapAreas.ts playersGlyph); no player, its caster included, is
 *   sent it until it fires.
 *
 * In the initiative order (`turnOrder`, services/trapTurns.ts): on its count, in every round, it acts on who is in it.
 *
 * The open cards are rows of TriggerCard, read and answered there, so a
 * restart loses none: a DM page gets them again with `areas:request`.
 * Answering deletes the row first; a second answer finds nothing.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import type { MapArea, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { readJsonObject, readTokens, toJson } from '../utils/prisma-json';
import { areaHitFor, areaHitsToken, areaPath, pointReached, tokensInArea, type AreaFrame, type AreaOutline, type CreatureHit, type Pt } from '../utils/areaGeometry';
import { cellAt, cellCentre, isHexGrid, tokenCentre } from '../utils/tokenCentre';
import { withMapsLocked } from '../utils/mapTokens';
import { creatureTypeWord } from '../utils/rules/fifthEdition';
import type { AbilityKey, DamageType, EffectCondition } from '../utils/rules/effects/model';
import type { DamageOnSave, TriggerOn } from '../validators/areaLimits';
import type { TrapAttack } from '../validators/areas';
import logger from '../utils/logger';
import type { Token } from '../websocket/shared';
import type { AuthenticatedFields } from '../websocket/auth';
import { sheetCreatureType } from '../utils/rules/effects/evaluate';
import { bestEffort, campaignSockets, getSocketInstance, stillInCampaign } from '../websocket/utils';
import { onTokenMoved, type TokenMovedEvent } from './tokenMoved';
import { campaignSettings } from './turnEconomy';
import { crossingEntry, frameOf, isBurningSide, turnKey, zoneDamage } from './areaZones';
import { getState as getCombatState } from '../websocket/initiativeState';
// A cycle (combatEvents.ts imports this file), used at call time only.
import { sheetOf } from './combatEvents';
import { campaignEffectsMode } from './effects';
import { everyPlayerSees } from './forcedMove';
import type { AreaActor } from './mapAreas';
import { dropAreas, resendAreas, type AreaOutcome } from './mapAreas';
import { isRandomAttack, trapAttacks, type TrapAttackRoll } from './trapAttacks';
import { playsToken } from '../utils/standIns';

/** The automation tile that decides what Resolve does: "Attack and damage" (mock trig-item legends 12 and 15). */
const TRIGGER_RULE = 'attackDamage';

/** `trigger.fired`: to the GMs alone, one card per creature that set a trigger off. */
export interface TriggerFiredEvent {
  /** The card's id, for `trigger.resolve`. */
  id: string;
  areaId: string;
  mapId: string;
  /** The creature it deals to; null when it went off with nobody to deal to (a warded door opened with no creature on the map). */
  tokenId: string | null;
  /** Where the token is a character's, whose hit points are its sheet's. */
  characterId?: string;
  /** The creature's name; empty with no creature. */
  tokenName: string;
  /** The trigger's label, else "Trigger". */
  name: string;
  spellId: string | null;
  /** As the trigger holds them: "5d8"; null for a trigger without dice. */
  dice: string | null;
  damageType: DamageType | null;
  /** The save; `dc` null where the trigger has none. */
  save?: { ability: AbilityKey; dc: number | null };
  /** The condition a failed save gives (services/areaConditions.ts). */
  condition?: EffectCondition;
  /** It was hidden from the players until now. */
  hidden: boolean;
  /** It is gone (once only), or stays on the map. */
  onceOnly: boolean;
  /** What Resolve will do (automation.attackDamage): `manual` says, `suggest` rolls and proposes, `auto` rolls and applies. */
  mode: 'auto' | 'suggest' | 'manual';
  /** What set it off: a creature moving in, its door opened, the GM (areaLimits.ts TRIGGER_ON). */
  triggerOn: TriggerOn;
  /** Its burst: this creature was caught in it, whoever set it off. */
  burstFt?: number;
  /** The spell it holds, cast in place of dice: the GM casts it with the spell's own flow. */
  storedSpell?: StoredSpell;
  /** What else a trap does (services/trapAttacks.ts): its attack rolls, made as it is resolved, its second kind of damage, what a passed save leaves of each. */
  attack?: TrapAttack;
  extra?: { dice: string; damageType: DamageType | null };
  damageOnSave?: DamageOnSave;
  extraDamageOnSave?: DamageOnSave;
  /** The condition it gives whatever the save says, and the check to get free. */
  conditionAlways?: EffectCondition;
  escape?: { ability: AbilityKey; dc: number };
  /** Feet it drops the creature. */
  fallFt?: number;
  /**
   * A crossing of a zone that only a pathless move's straight line shows (areaZones.ts enterDamage), proposed on this
   * turn of the fight (areaZones.ts turnKey): Resolve counts it as that turn's entry, Skip leaves the entry unused.
   */
  crossingTurn?: string;
  /** The trap acted on its own place in the initiative order (services/trapTurns.ts): which of its actions this is. */
  acts?: { action: number; of: number };
}

/** The spell a trigger holds (Glyph of Warding's spell glyph). */
export interface StoredSpell {
  /** Its library id, where it was picked from the library. */
  id: string | null;
  name: string;
  level: number | null;
}

/** `trigger.resolved`: to the GMs, once a card is answered. */
export interface TriggerResolvedEvent {
  id: string;
  areaId: string;
  mapId: string;
  choice: 'resolve' | 'skip';
  /** The attack rolls a trap made, in order (services/trapAttacks.ts). */
  attacks?: TrapAttackRoll[];
}

/** Open cards one campaign keeps at most; the oldest goes first. */
const PENDING_PER_CAMPAIGN = 50;

export const TRIGGER_NOT_WAITING = 'That trap is no longer waiting';
export const TRIGGER_GM_ONLY = 'Only the DM can resolve a trap';

// ── Who sets it off ──

/** A token's creature type as the trigger reads it: its stat block's first type word; a character's is humanoid (SRD 5.1 player races), unless a feature on its `sheet` names another. */
export function creatureTypeOf(token: Pick<Token, 'type' | 'characterId' | 'statBlock'>, sheet?: unknown): string | null {
  if (token.characterId || token.type === 'player') return sheetCreatureType(sheet) ?? 'humanoid';
  const text = (token.statBlock as { creatureType?: unknown } | null | undefined)?.creatureType;
  // "Medium humanoid (any race)" is a humanoid, as tokenIcons.ts reads it.
  return typeof text === 'string' ? creatureTypeWord(text) : null;
}

/** A creature's type as far as it is known: a `sheet` seldom names one, so only a player character's (`pcSheet`, services/sheetHp.ts sheetReadByAll) is taken for humanoid, an NPC sheet's without a word of it is null. */
export const knownTypeOf = (token: Pick<Token, 'type' | 'characterId' | 'statBlock'>, pcSheet: boolean, sheet?: unknown): string | null => (token.characterId && !pcSheet ? sheetCreatureType(sheet) : creatureTypeOf(token, sheet));

/**
 * Whether a token stands where a trigger is: on the token layer, not the spirit layer (another plane, utils/spirit-layer.ts),
 * which a trigger drawn on the map neither sees nor reaches.
 */
export function onTheGlyphsPlane(token: Partial<Pick<Token, 'layer'>>): boolean {
  return token.layer !== 'spirit';
}

/** Whether this trigger fires for this token: never for an object; for one kind, only a creature of it. */
export function firesFor(area: Pick<MapArea, 'triggerFiresOn' | 'triggerCreatureType'>, token: Pick<Token, 'type' | 'characterId' | 'statBlock'> & Partial<Pick<Token, 'layer'>>, sheet?: unknown): boolean {
  if (token.type === 'object' || !onTheGlyphsPlane(token)) return false;
  if (area.triggerFiresOn !== 'kind') return true;
  return creatureTypeOf(token, sheet) === area.triggerCreatureType;
}

/**
 * Whether a token moved into the outline: the area hits it (areaHitsToken by
 * `hit`) nowhere at first and then somewhere along the way, or where it
 * stopped; a move that starts inside counts only where it leaves and comes
 * back in. A teleport only lands.
 *
 * By squares (`touch`, `centre`, a share): with a path, the squares it names
 * and the end, each where the token stands there, and nothing between them,
 * so a diagonal step never enters the squares beside it. Without one, the
 * straight line, sampled an odd number of times per square: between whole
 * squares each sample is rounded to the square it lies in (an odd count never
 * lands on a tie), otherwise the token stands where the sample is. On a hex
 * map each sample is the hex under it. By `footprint`, the point its centre
 * passes, a quarter square at a time, as before.
 */
export function movedInto(
  outline: AreaOutline,
  frame: AreaFrame,
  token: Pick<Token, 'position' | 'size'>,
  from: { x: number; y: number },
  to: { x: number; y: number },
  teleport: boolean,
  path?: ReadonlyArray<{ x: number; y: number }>,
  hit: CreatureHit = 'footprint',
): boolean {
  const centreAt = (position: { x: number; y: number }) => tokenCentre({ ...token, position }, frame);
  if (hit === 'footprint') {
    const start = centreAt(from);
    let inside = pointReached(outline, frame, start);
    if (teleport) return !inside && pointReached(outline, frame, centreAt(to));
    // shortcut: the straight line between the two centres stands in for the path walked where the move names none (a hex map,
    // a move out of turn or with the movement rule off).
    const corners = [start, ...(path ?? []).map(centreAt), centreAt(to)];
    for (let c = 1; c < corners.length; c++) {
      const [a, b] = [corners[c - 1], corners[c]];
      const steps = Math.max(1, Math.ceil((Math.hypot(b.x - a.x, b.y - a.y) / frame.gridSize) * 4));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const now = pointReached(outline, frame, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        if (now && !inside) return true;
        inside = now;
      }
    }
    return false;
  }
  const at = (position: { x: number; y: number }) => areaHitsToken(outline, frame, { ...token, position }, hit);
  let inside = at(from);
  if (teleport) return !inside && at(to);
  const enters = (positions: Iterable<{ x: number; y: number }>) => {
    for (const p of positions) {
      const now = at(p);
      if (now && !inside) return true;
      inside = now;
    }
    return false;
  };
  if (path && path.length > 0) return enters([...path, to]);
  return enters(straightSamples(from, to, frame));
}

/** The positions a token passes on the straight line from `from` to `to`, `to` last (movedInto without a path). */
function* straightSamples(from: Pt, to: Pt, frame: AreaFrame): Generator<Pt> {
  const hex = isHexGrid(frame);
  const a = hex ? cellCentre(from, frame) : from;
  const b = hex ? cellCentre(to, frame) : to;
  const squares = Math.hypot(b.x - a.x, b.y - a.y) / (hex ? frame.gridSize : 1);
  // Odd, so a whole start and end never put a sample half way between two squares.
  const steps = 2 * Math.ceil(squares * 2) + 1;
  const whole = [from, to].every((p) => Number.isInteger(p.x) && Number.isInteger(p.y));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    if (hex) yield cellAt(p, frame);
    else yield whole ? { x: Math.round(p.x), y: Math.round(p.y) } : p;
  }
}

// ── Firing ──

const MAP_FRAME = {
  tokens: true, width: true, height: true, gridSize: true, gridType: true, gridOffsetX: true, gridOffsetY: true, feetPerSquare: true,
  campaign: { select: { gameSystem: true, rules: true } },
} as const satisfies Prisma.MapSelect;

async function toGms(io: Server, campaignId: string, send: (socket: { emit: (event: string, data: unknown) => unknown }) => void): Promise<void> {
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    if ((s as unknown as AuthenticatedFields).role === 'GM') send(s);
  }
}

async function triggerMode(campaignId: string): Promise<TriggerFiredEvent['mode']> {
  const mode = (await campaignSettings(campaignId)).automation[TRIGGER_RULE];
  return mode === 'auto' || mode === 'manual' ? mode : 'suggest';
}

/** Keep open cards, in the transaction that sets their trigger off, and let the campaign's oldest go past PENDING_PER_CAMPAIGN. */
async function hold(tx: Prisma.TransactionClient, campaignId: string, held: ReadonlyArray<{ card: TriggerFiredEvent; area: MapArea; token: Token | null }>): Promise<void> {
  if (held.length === 0) return;
  await tx.triggerCard.createMany({
    data: held.map(({ card, area, token }) => ({ id: card.id, campaignId, mapId: card.mapId, card: toJson(card), area: toJson(area), token: toJson(token ?? {}) })),
  });
  const past = await tx.triggerCard.findMany({
    where: { campaignId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: PENDING_PER_CAMPAIGN, select: { id: true },
  });
  if (past.length) await tx.triggerCard.deleteMany({ where: { id: { in: past.map((p) => p.id) } } });
}

/** Whom a fired trigger deals to: with a burst, every creature in it (a sphere, areaHitFor); else the creature that set it off. */
export function targetsOf(area: Pick<MapArea, 'burstFt' | 'anchorX' | 'anchorY' | 'exact'>, setter: Token | null, tokens: readonly Token[], frame: AreaFrame): Token[] {
  if (!area.burstFt) return setter ? [setter] : [];
  const burst = { shape: 'sphere', anchorX: area.anchorX, anchorY: area.anchorY, angle: 0, sizeFt: area.burstFt, widthFt: null, exact: area.exact };
  const creatures = tokens.filter((t) => t.type !== 'object' && onTheGlyphsPlane(t));
  return tokensInArea(creatures, areaPath(burst, frame).outline, frame, areaHitFor(burst, frame));
}

/** A trigger fired for this creature, as its card says it; for nobody (`null`) when it went off with no creature to deal to. */
function cardFor(area: MapArea, token: Token | null, mode: TriggerFiredEvent['mode']): TriggerFiredEvent {
  const ability = area.saveAbility as AbilityKey | null;
  return {
    id: randomUUID(), areaId: area.id, mapId: area.mapId, tokenId: token?.id ?? null, ...(token?.characterId && { characterId: token.characterId }),
    tokenName: token?.name ?? '', name: area.label ?? 'Trap', spellId: area.spellId,
    dice: area.damage, damageType: (area.damageType as DamageType | null) ?? null, ...(ability && { save: { ability, dc: area.saveDc } }),
    ...(area.condition && { condition: area.condition as EffectCondition }),
    hidden: area.hiddenFromPlayers, onceOnly: area.onceOnly, mode, triggerOn: (area.triggerOn as TriggerOn) ?? 'enter',
    ...(area.burstFt && { burstFt: area.burstFt }),
    ...(area.storedSpellName && { storedSpell: { id: area.storedSpellId, name: area.storedSpellName, level: area.storedSpellLevel } }),
    ...(area.attack && { attack: area.attack as unknown as TrapAttack }),
    ...(area.extraDamage && { extra: { dice: area.extraDamage, damageType: area.extraDamageType as DamageType | null } }),
    ...(area.damageOnSave && { damageOnSave: area.damageOnSave as DamageOnSave }),
    ...(area.extraDamageOnSave && { extraDamageOnSave: area.extraDamageOnSave as DamageOnSave }),
    ...(area.conditionAlways && { conditionAlways: area.conditionAlways as EffectCondition }),
    ...(area.escapeAbility && area.escapeDc !== null && { escape: { ability: area.escapeAbility as AbilityKey, dc: area.escapeDc } }),
    ...(area.fallFt && { fallFt: area.fallFt }),
  };
}

/**
 * A creature crossed a zone with dice on entering, as far as a move without a path shows (areaZones.ts enterDamage): a
 * card to the GMs alone, as a trigger's, so nothing is rolled or told until a GM resolves it. Its mode is the zone's
 * (`effects`), so Resolve does what entering would have done.
 */
export async function proposeCrossing(io: Server, campaignId: string, area: MapArea, token: Token, turn: string): Promise<void> {
  const card: TriggerFiredEvent = {
    ...cardFor(area, token, await campaignEffectsMode(campaignId)),
    name: area.label ?? 'Area', hidden: area.audience === 'GM', onceOnly: false, triggerOn: 'enter', crossingTurn: turn,
  };
  // One card per zone, creature and turn: under the map's lock, since a guessed crossing does not mark the turn's entry.
  const fresh = await withMapsLocked([area.mapId], async (tx) => {
    const open = await tx.triggerCard.findMany({ where: { campaignId, mapId: area.mapId }, select: { id: true, card: true } });
    const same = open.find((r) => { const c = cardOf(r); return c.crossingTurn === turn && c.areaId === area.id && c.tokenId === token.id; });
    // A second crossing refreshes the card it makes no second of: its snapshots and its place in the queue, nothing sent.
    if (same) await tx.triggerCard.update({ where: { id: same.id }, data: { area: toJson(area), token: toJson(token), createdAt: new Date() } });
    else await hold(tx, campaignId, [{ card, area, token }]);
    return !same;
  });
  if (fresh) await toGms(io, campaignId, (s) => s.emit('trigger.fired', card));
}

/**
 * Drop the crossing cards that are no more: their turn is over (a turn change, the fight's end), their zone is gone, or
 * their creature has left the map. Silent as far as anyone but a DM page goes: no log line, no message, nothing to a
 * player's socket; each DM page closes the card as a Skip does (`trigger.resolved`, no toast). Nothing is rolled, so
 * damage left unanswered leaves no trace. A trigger's own card (no `crossingTurn`) is never touched.
 */
export async function dropStaleCrossings(io: Server, campaignId: string, quiet = false): Promise<void> {
  const rows = (await prisma.triggerCard.findMany({ where: { campaignId }, select: { id: true, mapId: true, card: true } }))
    .filter((r) => cardOf(r).crossingTurn !== undefined);
  if (rows.length === 0) return;
  const turn = turnKey(getCombatState(campaignId));
  const zones = new Set((await prisma.mapArea.findMany({ where: { id: { in: rows.map((r) => cardOf(r).areaId) } }, select: { id: true } })).map((a) => a.id));
  const maps = await prisma.map.findMany({ where: { campaignId, id: { in: [...new Set(rows.map((r) => r.mapId))] } }, select: { id: true, tokens: true } });
  const present = new Map(maps.map((m) => [m.id, new Set(readTokens(m.tokens).map((t) => t.id))]));
  const stale = rows.filter((r) => {
    const c = cardOf(r);
    return c.crossingTurn !== turn || !zones.has(c.areaId) || !present.get(r.mapId)?.has(c.tokenId ?? '');
  });
  if (stale.length === 0) return;
  await prisma.triggerCard.deleteMany({ where: { campaignId, id: { in: stale.map((r) => r.id) } } });
  if (!quiet) {
    for (const r of stale) await toGms(io, campaignId, (s) => s.emit('trigger.resolved', { id: r.id, areaId: cardOf(r).areaId, mapId: r.mapId, choice: 'skip' } satisfies TriggerResolvedEvent));
  }
}

/** A trigger that fires, and the creature that set it off (none: a door opened with nobody near, the GM's with nobody named). */
type Firing = { area: MapArea; setter: Token | null; acts?: TriggerFiredEvent['acts'] };

/**
 * Set off the triggers `choose` picks from a map's, under the map's lock: a
 * once-only one is deleted and a hidden one that stays is shown (one acting in its turn: shownByActing), so a second
 * creature never sets off what is already gone. Then a card for each
 * creature each deals to (targetsOf). Answers how many fired. A disabled trap never
 * fires (services/trapDetection.ts, which decides a disarming in `choose`, under this lock).
 */
export async function setOff(
  io: Server,
  campaignId: string,
  mapId: string,
  choose: (triggers: MapArea[], tokens: Token[], frame: AreaFrame, tx: Prisma.TransactionClient) => Firing[] | Promise<Firing[]>,
  /** Called once what was decided is stored, before anybody is told: how many fired. */
  stands?: (fired: number) => void,
): Promise<number> {
  const mode = await triggerMode(campaignId);
  const result = await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: MAP_FRAME });
    if (!map) return null;
    const frame = frameOf(map, map.campaign.gameSystem, map.campaign.rules);
    const tokens = readTokens(map.tokens);
    const triggers = await tx.mapArea.findMany({ where: { mapId, kind: 'trigger' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const firings = (await choose(triggers, tokens, frame, tx)).filter((f) => !f.area.disabled);
    const gone = firings.map((f) => f.area).filter((a) => a.onceOnly);
    const secret = firings.filter((f) => !f.area.onceOnly && f.area.hiddenFromPlayers);
    const shown = secret.filter((f) => !f.acts).map((f) => f.area);
    if (gone.length) await tx.mapArea.deleteMany({ where: { id: { in: gone.map((a) => a.id) } } });
    if (shown.length) await tx.mapArea.updateMany({ where: { id: { in: shown.map((a) => a.id) } }, data: { hiddenFromPlayers: false } });
    // A card for each creature each deals to, or one for nobody when none is there: written with the deletion, so a
    // glyph is never gone without its card, nor its card kept for a glyph still there.
    const held = firings.flatMap(({ area, setter, acts }) => {
      // Attacks at random are one card, whoever is near: each picks its creature at Resolve. The card names who set it off.
      const targets: Array<Token | null> = isRandomAttack(area) ? [setter] : targetsOf(area, setter, tokens, frame);
      return (targets.length ? targets : [null]).map((token) => ({ card: { ...cardFor(area, token, mode), ...(acts && { acts }) }, area, token }));
    });
    await hold(tx, campaignId, held);
    return { firings, gone, shown, held, acting: new Set(secret.filter((f) => f.acts).map((f) => f.area.id)) };
  });
  if (result) stands?.(result.firings.length);
  if (!result || result.firings.length === 0) return 0;
  const { firings, gone, shown, held, acting } = result;
  // Deleted already: this only tells the readers who had them (a hidden one, the GMs alone).
  if (gone.length) await dropAreas(campaignId, mapId, gone);
  if (shown.length) await resendAreas(campaignId, mapId);
  for (const areaId of acting) await shownByActing(campaignId, mapId, areaId, held.flatMap(({ area, token }) => (area.id === areaId && token ? [token.id] : [])));
  for (const { card } of held) await toGms(io, campaignId, (s) => s.emit('trigger.fired', card));
  return firings.length;
}

/**
 * A hidden trap acted in its place in the initiative order, which comes round whoever is in it: it is shown at once only where it
 * caught a creature every player is shown, since showing it tells that something is there. Any other is shown as the DM resolves it (resolveTrigger).
 */
async function shownByActing(campaignId: string, mapId: string, areaId: string, caught: readonly string[]): Promise<void> {
  for (const tokenId of new Set(caught)) if (await everyPlayerSees(campaignId, tokenId)) return showTrap(campaignId, mapId, areaId);
}

async function showTrap(campaignId: string, mapId: string, areaId: string): Promise<void> {
  const { count } = await prisma.mapArea.updateMany({ where: { id: areaId, hiddenFromPlayers: true }, data: { hiddenFromPlayers: false } });
  if (count > 0) await resendAreas(campaignId, mapId);
}

/** After a token moved: each trigger set off by moving in that it moved into fires. */
export async function triggersAfterMove(io: Server, event: TokenMovedEvent): Promise<void> {
  // Most maps hold no trigger: a move there costs one count, no lock.
  if ((await prisma.mapArea.count({ where: { mapId: event.mapId, kind: 'trigger', triggerOn: 'enter', disabled: false } })) === 0) return;
  const mover = (await prisma.map.findFirst({ where: { id: event.mapId }, select: { tokens: true } }).then((m) => readTokens(m?.tokens))).find((t) => t.id === event.tokenId);
  const sheet = mover && (await sheetOf(event.campaignId, mover))?.data;
  await setOff(io, event.campaignId, event.mapId, (triggers, tokens, frame) => {
    const token = tokens.find((t) => t.id === event.tokenId);
    if (!token) return [];
    return triggers
      .filter((a) => a.triggerOn === 'enter' && !isBurningSide(a) && firesFor(a, token, sheet) && movedInto(areaPath(a, frame).outline, frame, token, event.from, event.to, event.kind === 'teleport', event.path, areaHitFor(a, frame)))
      .map((area) => ({ area, setter: token }));
  });
}

/**
 * Who opened a door, as a trigger on it reads it: the opener's own creature
 * nearest the door, else any creature nearest it; none on a map without one.
 * shortcut: a door toggle names no token, so the nearest stands in for the one that opened it.
 */
export function openerOf(door: { x1: number; y1: number; x2: number; y2: number }, tokens: readonly Token[], frame: AreaFrame, openerUserId: string | null): Token | null {
  const mid = { x: (door.x1 + door.x2) / 2, y: (door.y1 + door.y2) / 2 };
  const creatures = tokens.filter((t) => t.type !== 'object' && onTheGlyphsPlane(t));
  const near = (list: Token[]) => list
    .map((t) => ({ t, d: Math.hypot(tokenCentre(t, frame).x - mid.x, tokenCentre(t, frame).y - mid.y) }))
    .sort((a, b) => a.d - b.d)[0]?.t ?? null;
  return (openerUserId ? near(creatures.filter((t) => playsToken(openerUserId, t))) : null) ?? near(creatures);
}

/**
 * Doors were opened (wall:update, walls:replace, the REST wall route, Knock
 * does not open one): each trigger set off by one of them fires, for its
 * opener (openerOf). A no-op, one count, for a map with no such trigger.
 * Never fails the door change.
 */
export async function triggersAfterDoorOpened(
  io: Server,
  campaignId: string,
  mapId: string,
  doors: ReadonlyArray<{ id: string; x1: number; y1: number; x2: number; y2: number }>,
  openerUserId: string | null,
): Promise<void> {
  if (doors.length === 0) return;
  try {
    const ids = doors.map((d) => d.id);
    if ((await prisma.mapArea.count({ where: { mapId, kind: 'trigger', triggerOn: 'door', triggerDoorId: { in: ids }, disabled: false } })) === 0) return;
    await setOff(io, campaignId, mapId, (triggers, tokens, frame) => triggers.flatMap((area) => {
      const door = area.triggerOn === 'door' ? doors.find((d) => d.id === area.triggerDoorId) : undefined;
      return door ? [{ area, setter: openerOf(door, tokens, frame, openerUserId) }] : [];
    }));
  } catch (error) {
    logger.warn('Door triggers not set off; the door change stands', { err: error, mapId });
  }
}

export const TRIGGER_NOT_FOUND = 'That trap is not on this scene';
export const TRIGGER_DISABLED = 'That trap is disabled. Arm it first.';
export const TRIGGER_FIRE_TOKEN_NOT_FOUND = 'That creature is not on this map';

/**
 * The GM sets a trigger off (`trigger.fire`): a glyph on a chest or a book
 * opened, which the map does not know of, or any trigger at the GM's word.
 * `tokenId` the creature that set it off; none for a burst with nobody named.
 */
export async function fireTrigger(io: Server, actor: Pick<AreaActor, 'campaignId' | 'role'>, mapId: string, areaId: string, tokenId: string | null): Promise<AreaOutcome> {
  if (actor.role !== 'GM') return { ok: false, error: TRIGGER_GM_ONLY_FIRE };
  // Stays so where the map is not this campaign's: setOff asks nothing then.
  let refused: string | null = TRIGGER_NOT_FOUND;
  await setOff(io, actor.campaignId, mapId, (triggers, tokens) => {
    const area = triggers.find((a) => a.id === areaId);
    if (!area) return [];
    if (area.disabled) { refused = TRIGGER_DISABLED; return []; }
    const setter = tokenId ? tokens.find((t) => t.id === tokenId) ?? null : null;
    if (tokenId && !setter) { refused = TRIGGER_FIRE_TOKEN_NOT_FOUND; return []; }
    refused = null;
    // The card says the DM set it off, not what the trigger waits for.
    return [{ area: { ...area, triggerOn: 'manual' }, setter }];
  });
  return refused ? { ok: false, error: refused } : { ok: true, id: areaId };
}

export const TRIGGER_GM_ONLY_FIRE = 'Only the DM can set a trap off';

// ── The cards ──

/** A stored card as it was sent. */
function cardOf(row: { card: Prisma.JsonValue }): TriggerFiredEvent {
  return row.card as unknown as TriggerFiredEvent;
}

/** The open cards of one map, oldest first, for a DM page that asks for its areas again (a reload, a restart). */
export async function openTriggers(campaignId: string, mapId: string): Promise<TriggerFiredEvent[]> {
  // A crossing card whose turn went by while no page was listening is not brought back.
  await bestEffort('trigger.stale', () => dropStaleCrossings(getSocketInstance(), campaignId, true));
  const rows = await prisma.triggerCard.findMany({ where: { campaignId, mapId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { card: true } });
  return rows.map(cardOf);
}

/** The trigger a card was held with, as a row again: its time was stored as text. */
function areaOf(stored: Prisma.JsonValue): MapArea {
  const area = readJsonObject(stored) ?? {};
  // A card from before these fields has none of them.
  const unsaid = { turnOrder: null, attack: null, extraDamage: null, extraDamageType: null, damageOnSave: null, extraDamageOnSave: null, conditionAlways: null, escapeDc: null, escapeAbility: null, fallFt: null };
  return { ...unsaid, ...area, createdAt: new Date(String(area.createdAt)) } as unknown as MapArea;
}

/** The row a trigger deals to a creature through: one hidden from the players when it went off keeps its dice and save the GMs' (zoneDamage, effectClock.ts rollRowSave). */
const rowOf = (card: TriggerFiredEvent, token: Token) =>
  ({ targetCharacterId: token.characterId ?? null, targetTokenId: token.characterId ? null : token.id, hidden: card.hidden === true, effect: { name: card.name } });

/**
 * The DM answers a card: `resolve` deals the trigger's dice and save as
 * the head of this file says, `skip` lets it pass. A card answered already
 * (a second DM page, a double tap) is no longer waiting.
 */
export async function resolveTrigger(io: Server, actor: { campaignId: string; role: string | undefined }, id: string, choice: 'resolve' | 'skip'): Promise<AreaOutcome> {
  if (actor.role !== 'GM') return { ok: false, error: TRIGGER_GM_ONLY };
  const open = await prisma.triggerCard.findUnique({ where: { id } });
  if (!open || open.campaignId !== actor.campaignId) return { ok: false, error: TRIGGER_NOT_WAITING };
  // Taken before any wait, so a second answer finds nothing.
  const { count } = await prisma.triggerCard.deleteMany({ where: { id, campaignId: actor.campaignId } });
  if (count === 0) return { ok: false, error: TRIGGER_NOT_WAITING };
  const card = cardOf(open);
  const area = areaOf(open.area);
  const held = card.tokenId ? (open.token as unknown as Token) : null;
  // A crossing of a turn gone by (Resolve a few milliseconds after the change, before the sweep): not waiting any more.
  // The row is gone; the other DM pages are told, and this one closes itself from the refusal.
  if (choice === 'resolve' && card.crossingTurn !== undefined && card.crossingTurn !== turnKey(getCombatState(actor.campaignId))) {
    await toGms(io, actor.campaignId, (s) => s.emit('trigger.resolved', { id, areaId: card.areaId, mapId: card.mapId, choice: 'skip' } satisfies TriggerResolvedEvent));
    return { ok: false, error: TRIGGER_NOT_WAITING };
  }
  if (choice === 'resolve' && card.acts) await bestEffort('trigger.show', () => showTrap(actor.campaignId, card.mapId, card.areaId));
  // A trap that attacks: the rolls are made now, and told with the answer; each hit is dealt after it.
  const strikes = choice === 'resolve' && !!area.attack && !card.storedSpell && (!!held || isRandomAttack(area));
  const struck = strikes ? await trapAttacks(io, actor.campaignId, area, card.name, card.mode, held).catch((err: unknown) => {
    logger.warn('trap attacks failed', { err, areaId: area.id });
    return null;
  }) : null;
  await toGms(io, actor.campaignId, (s) => s.emit('trigger.resolved', { id, areaId: card.areaId, mapId: card.mapId, choice, ...(struck && struck.attacks.length > 0 && { attacks: struck.attacks }) } satisfies TriggerResolvedEvent));
  if (strikes) {
    for (const { token: struckThen, critical } of struck?.hits ?? []) {
      // Read again for each hit: the one before may have changed its conditions.
      const map = await prisma.map.findUnique({ where: { id: card.mapId }, select: { tokens: true } });
      const token = readTokens(map?.tokens).find((t) => t.id === struckThen.id) ?? struckThen;
      await bestEffort('trigger.resolve', () => zoneDamage(io, actor.campaignId, area, rowOf(card, token), token, undefined, 'trigger', card.mode, undefined, critical));
    }
    return { ok: true, id };
  }
  // A spell glyph deals no dice of its own: the GM casts the spell it holds. A crossing resolved is its turn's entry, and
  // deals nothing where that turn has met the creature on entering already, nor where its zone or creature is gone.
  if (choice === 'resolve' && (area.damage || area.condition || area.extraDamage || area.conditionAlways || area.fallFt) && !card.storedSpell && held) {
    // The creature where it stands now; the one that set it off if it is gone from the map meanwhile (a crossing's is not dealt to then).
    const map = await prisma.map.findUnique({ where: { id: card.mapId }, select: { tokens: true } });
    const found = map && readTokens(map.tokens).find((t) => t.id === card.tokenId);
    const live = card.crossingTurn ? await prisma.mapArea.findUnique({ where: { id: card.areaId } }) : area;
    if (!live || (card.crossingTurn && (!found || !crossingEntry(actor.campaignId, card.crossingTurn, card.areaId, held.id)))) return { ok: true, id };
    const token = found ?? held;
    await bestEffort('trigger.resolve', () => zoneDamage(io, actor.campaignId, live, rowOf(card, token), token, undefined, 'trigger', card.mode));
  }
  return { ok: true, id };
}

let unhook: (() => void) | null = null;

/** Hook the triggers onto token moves, once per process. */
export function registerTriggerHooks(): void {
  if (unhook) return;
  unhook = onTokenMoved((event) => (event.kind === 'undo' ? undefined : triggersAfterMove(getSocketInstance(), event)));
}
