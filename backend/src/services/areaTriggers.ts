// Added for Mistwarden on 2026-12-14 (C-p10).
/**
 * Triggers: an area of `kind: 'trigger'` waits on the map for a creature to
 * step into it (Glyph of Warding), then asks the DM (p10).
 *
 * - Fires: a token moves into it (token-moved hook, services/tokenMoved.ts):
 *   its centre was outside where it started and is inside somewhere along
 *   the way (a teleport: where it lands). Objects never set one off; one with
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
 *   `when: 'trigger'`. Skip lets it pass. Either way `trigger.resolved` goes
 *   to the GMs, so every DM page closes the card.
 *
 * The cards are held in memory, as reaction cards are: a restart drops the
 * open ones. A DM page that reloads gets them again with `areas:request`.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import type { MapArea, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens } from '../utils/prisma-json';
import { areaPath, pointInArea, type AreaFrame, type AreaOutline } from '../utils/areaGeometry';
import { tokenCentre } from '../utils/tokenCentre';
import { withMapsLocked } from '../utils/mapTokens';
import { CREATURE_TYPES } from '../utils/rules/fifthEdition';
import type { AbilityKey, DamageType } from '../utils/rules/effects/model';
import type { Token } from '../websocket/shared';
import type { AuthenticatedFields } from '../websocket/auth';
import { bestEffort, campaignSockets, getSocketInstance, stillInCampaign } from '../websocket/utils';
import { onTokenMoved, type TokenMovedEvent } from './tokenMoved';
import { campaignSettings } from './turnEconomy';
import { frameOf, zoneDamage } from './areaZones';
import { dropAreas, resendAreas, type AreaOutcome } from './mapAreas';

/** The automation tile that decides what Resolve does: "Attack and damage" (mock trig-item legends 12 and 15). */
const TRIGGER_RULE = 'attackDamage';

/** `trigger.fired`: to the GMs alone, one card per creature that set a trigger off. */
export interface TriggerFiredEvent {
  /** The card's id, for `trigger.resolve`. */
  id: string;
  areaId: string;
  mapId: string;
  tokenId: string;
  /** Where the token is a character's, whose hit points are its sheet's. */
  characterId?: string;
  tokenName: string;
  /** The trigger's label, else "Trigger". */
  name: string;
  spellId: string | null;
  /** As the trigger holds them: "5d8"; null for a trigger without dice. */
  dice: string | null;
  damageType: DamageType | null;
  /** The save; `dc` null where the trigger has none. */
  save?: { ability: AbilityKey; dc: number | null };
  /** It was hidden from the players until now. */
  hidden: boolean;
  /** It is gone (once only), or stays on the map. */
  onceOnly: boolean;
  /** What Resolve will do (automation.attackDamage): `manual` says, `suggest` rolls and proposes, `auto` rolls and applies. */
  mode: 'auto' | 'suggest' | 'manual';
}

/** `trigger.resolved`: to the GMs, once a card is answered. */
export interface TriggerResolvedEvent {
  id: string;
  areaId: string;
  mapId: string;
  choice: 'resolve' | 'skip';
}

interface Pending {
  campaignId: string;
  card: TriggerFiredEvent;
  /** The trigger as it was when it fired: a once-only one is gone from the map by then. */
  area: MapArea;
  token: Token;
}

/** The open cards by id. */
const pending = new Map<string, Pending>();
/** Open cards one campaign keeps at most; the oldest goes first. */
const PENDING_PER_CAMPAIGN = 50;

export const TRIGGER_NOT_WAITING = 'That trigger is no longer waiting';
export const TRIGGER_GM_ONLY = 'Only the DM can resolve a trigger';

// ── Who sets it off ──

/** A token's creature type as the trigger reads it: its stat block's first type word; a character's is humanoid. */
export function creatureTypeOf(token: Pick<Token, 'type' | 'characterId' | 'statBlock'>): string | null {
  // shortcut: every character counts as humanoid (SRD 5.1 player races); read the sheet once a race can be another type.
  if (token.characterId || token.type === 'player') return 'humanoid';
  const text = (token.statBlock as { creatureType?: unknown } | null | undefined)?.creatureType;
  if (typeof text !== 'string') return null;
  // "Medium humanoid (any race)" is a humanoid, as tokenIcons.ts reads it.
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    const named = CREATURE_TYPES.find((type) => word === type || word === `${type}s`);
    if (named) return named;
  }
  return null;
}

/** Whether this trigger fires for this token: never for an object; for one kind, only a creature of it. */
export function firesFor(area: Pick<MapArea, 'triggerFiresOn' | 'triggerCreatureType'>, token: Pick<Token, 'type' | 'characterId' | 'statBlock'>): boolean {
  if (token.type === 'object') return false;
  if (area.triggerFiresOn !== 'kind') return true;
  return creatureTypeOf(token) === area.triggerCreatureType;
}

/**
 * Whether a token moved into the outline: outside where it started, inside
 * somewhere on the way or where it stopped. A teleport only lands.
 */
export function movedInto(
  outline: AreaOutline,
  frame: AreaFrame,
  token: Pick<Token, 'position' | 'size'>,
  from: { x: number; y: number },
  to: { x: number; y: number },
  teleport: boolean,
): boolean {
  const start = tokenCentre({ ...token, position: from }, frame);
  const stop = tokenCentre({ ...token, position: to }, frame);
  if (pointInArea(outline, start)) return false;
  if (teleport) return pointInArea(outline, stop);
  // shortcut: the straight line between the two centres stands in for the path walked (token.move.end sends none); read the path once it does.
  const steps = Math.max(1, Math.ceil((Math.hypot(stop.x - start.x, stop.y - start.y) / frame.gridSize) * 4));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (pointInArea(outline, { x: start.x + (stop.x - start.x) * t, y: start.y + (stop.y - start.y) * t })) return true;
  }
  return false;
}

// ── Firing ──

const MAP_FRAME = {
  tokens: true, width: true, height: true, gridSize: true, gridType: true, gridOffsetX: true, gridOffsetY: true, feetPerSquare: true,
  campaign: { select: { gameSystem: true } },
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

function hold(entry: Pending): void {
  pending.set(entry.card.id, entry);
  const mine = [...pending.values()].filter((p) => p.campaignId === entry.campaignId);
  for (const old of mine.slice(0, Math.max(0, mine.length - PENDING_PER_CAMPAIGN))) pending.delete(old.card.id);
}

/**
 * After a token moved: each trigger it moved into fires. Under the map's
 * lock a once-only one is deleted and a hidden one that stays is shown, so a
 * second creature never sets off what is already gone.
 */
export async function triggersAfterMove(io: Server, event: TokenMovedEvent): Promise<void> {
  // Most maps hold no trigger: a move there costs one count, no lock.
  if ((await prisma.mapArea.count({ where: { mapId: event.mapId, kind: 'trigger' } })) === 0) return;
  const result = await withMapsLocked([event.mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: event.mapId, campaignId: event.campaignId }, select: MAP_FRAME });
    const token = map && readTokens(map.tokens).find((t) => t.id === event.tokenId);
    if (!map || !token) return null;
    const frame = frameOf(map, map.campaign.gameSystem);
    const triggers = await tx.mapArea.findMany({ where: { mapId: event.mapId, kind: 'trigger' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const hits = triggers.filter((a) => firesFor(a, token) && movedInto(areaPath(a, frame).outline, frame, token, event.from, event.to, event.kind === 'teleport'));
    const gone = hits.filter((a) => a.onceOnly);
    const shown = hits.filter((a) => !a.onceOnly && a.hiddenFromPlayers);
    if (gone.length) await tx.mapArea.deleteMany({ where: { id: { in: gone.map((a) => a.id) } } });
    if (shown.length) await tx.mapArea.updateMany({ where: { id: { in: shown.map((a) => a.id) } }, data: { hiddenFromPlayers: false } });
    return { token, hits, gone, shown };
  });
  if (!result || result.hits.length === 0) return;
  const { token, hits, gone, shown } = result;
  // Deleted already: this only tells the readers who had them (a hidden one, the GMs alone).
  if (gone.length) await dropAreas(event.campaignId, event.mapId, gone);
  if (shown.length) await resendAreas(event.campaignId, event.mapId);
  const mode = await triggerMode(event.campaignId);
  for (const area of hits) {
    const ability = area.saveAbility as AbilityKey | null;
    const card: TriggerFiredEvent = {
      id: randomUUID(), areaId: area.id, mapId: area.mapId, tokenId: token.id, ...(token.characterId && { characterId: token.characterId }),
      tokenName: token.name, name: area.label ?? 'Trigger', spellId: area.spellId,
      dice: area.damage, damageType: (area.damageType as DamageType | null) ?? null, ...(ability && { save: { ability, dc: area.saveDc } }),
      hidden: area.hiddenFromPlayers, onceOnly: area.onceOnly, mode,
    };
    hold({ campaignId: event.campaignId, card, area, token });
    await toGms(io, event.campaignId, (s) => s.emit('trigger.fired', card));
  }
}

/** The open cards of one map, for a DM page that asks for its areas again. */
export function openTriggers(campaignId: string, mapId: string): TriggerFiredEvent[] {
  return [...pending.values()].filter((p) => p.campaignId === campaignId && p.card.mapId === mapId).map((p) => p.card);
}

/**
 * The DM answers a card: `resolve` deals the trigger's dice and save as
 * the head of this file says, `skip` lets it pass. A card answered already
 * (a second DM page, a double tap) is no longer waiting.
 */
export async function resolveTrigger(io: Server, actor: { campaignId: string; role: string | undefined }, id: string, choice: 'resolve' | 'skip'): Promise<AreaOutcome> {
  if (actor.role !== 'GM') return { ok: false, error: TRIGGER_GM_ONLY };
  const open = pending.get(id);
  if (!open || open.campaignId !== actor.campaignId) return { ok: false, error: TRIGGER_NOT_WAITING };
  // Taken before any wait, so a second answer finds nothing.
  pending.delete(id);
  const { card, area } = open;
  await toGms(io, actor.campaignId, (s) => s.emit('trigger.resolved', { id, areaId: card.areaId, mapId: card.mapId, choice } satisfies TriggerResolvedEvent));
  if (choice === 'resolve' && area.damage) {
    // The creature where it stands now; the one that set it off if it is gone from the map meanwhile.
    const map = await prisma.map.findUnique({ where: { id: card.mapId }, select: { tokens: true } });
    const token = (map && readTokens(map.tokens).find((t) => t.id === card.tokenId)) ?? open.token;
    const target = { targetCharacterId: token.characterId ?? null, targetTokenId: token.characterId ? null : token.id, hidden: false, effect: { name: card.name } };
    await bestEffort('trigger.resolve', () => zoneDamage(io, actor.campaignId, area, target, token, undefined, 'trigger', card.mode));
  }
  return { ok: true, id };
}

let unhook: (() => void) | null = null;

/** Hook the triggers onto token moves, once per process. */
export function registerTriggerHooks(): void {
  if (unhook) return;
  unhook = onTokenMoved((event) => triggersAfterMove(getSocketInstance(), event));
}
