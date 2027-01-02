// Added for Mistwarden on 2027-01-02.
/**
 * A zone where no magic works (SRD 5.1, Antimagic Field): an area cast from that spell, or one of the DM's labelled with its name.
 * What a player draws and calls so mutes nothing by itself, as no player's area acts by itself (areaZones.ts landZone).
 *
 * - Each creature in it has a zone row with `knack: noMagic` (areaZones.ts workOutZones), its caster too. While it has, the spells on it
 *   and its magic items do not count (rules/effects/antimagic.ts), their conditions are held back (effectConditions.ts
 *   settleSuspended), their turn hooks do not run (`withoutMuted`), and other spells' areas do nothing to it. Their time runs on.
 * - Spells are not cast in it, into it or out of it (spellResults.ts mindOf, unreached).
 * - A summoned creature is gone while it stands in it: hidden, its token marked `away` (websocket/shared.ts), and back at the
 *   nearest free place once the area is not there any more.
 * - The DMs get the list of what pauses, when it changes (`antimagic.state`) and when asked for (`antimagic.list`), with what the
 *   app cannot pause: a form a spell gave, a control it handed over.
 *
 * With `automation.effects` manual no row is made and nobody vanishes: the list says what would pause. It is undone by moving or
 * ending the area.
 */

import type { Server } from 'socket.io';
import type { ActiveEffect, MapArea, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { areaHitFor, areaHitsToken, areaPath } from '../utils/areaGeometry';
import { withMapsLocked } from '../utils/mapTokens';
import { readTokens, toJson } from '../utils/prisma-json';
import { ANTIMAGIC_SPELL, inAntimagic, isMagicEffect, isMagicRow } from '../utils/rules/effects/antimagic';
import { readEffects } from '../utils/rules/effects/model';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import type { WallSegment } from '../types/walls';
import { broadcastMapData, type Token } from '../websocket/shared';
import { bestEffort } from '../websocket/utils';
import { toGms } from './falls';
// Cycles (each reaches this file), used at call time only.
import { frameOf } from './areaZones';
import { campaignEffectsMode, inForce } from './effects';
import { resendInitiativeState } from './initiative';
import { isAway, placeFor, standingOn, tellShared } from './planes';
import { sidesForSight } from './sides';

/** The zone's effect, set on the areas read in place of the stored one; never stored. */
export const ANTIMAGIC = 'antimagic';
const AWAY = 'antimagic';

type Db = Prisma.TransactionClient | typeof prisma;
const named = (name: string | null | undefined): boolean => name?.trim().toLowerCase() === ANTIMAGIC_SPELL;

/** Of these areas, those no magic works in: by their spell, or by their label where nobody or a DM placed them. */
async function fieldsOf(db: Db, campaignId: string, areas: readonly MapArea[]): Promise<Set<string>> {
  const ids = areas.flatMap((a) => a.spellId ?? []);
  const spells = ids.length > 0 ? await db.spellTemplate.findMany({ where: { id: { in: ids }, name: { equals: ANTIMAGIC_SPELL, mode: 'insensitive' } }, select: { id: true } }) : [];
  const labelled = areas.filter((a) => named(a.label));
  const authors = labelled.flatMap((a) => a.authorId ?? []);
  const gms = authors.length > 0 ? await db.campaignMembership.findMany({ where: { campaignId, userId: { in: authors }, role: 'GM' }, select: { userId: true } }) : [];
  const byLabel = (a: MapArea) => named(a.label) && (!a.authorId || gms.some((m) => m.userId === a.authorId));
  return new Set(areas.filter((a) => a.kind === 'area' && (spells.some((s) => s.id === a.spellId) || byLabel(a))).map((a) => a.id));
}

/** fieldsOf, where the campaign lets the app pause what is in them. */
export async function antimagicAreas(db: Db, campaignId: string, areas: readonly MapArea[]): Promise<Set<string>> {
  const fields = await fieldsOf(db, campaignId, areas);
  return fields.size > 0 && (await campaignEffectsMode(campaignId, db)) === 'manual' ? new Set() : fields;
}

const keyOf = (row: Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId'>): string => row.targetCharacterId ?? row.targetTokenId ?? '';

/** These rows without what magic does to a creature where no magic works. What brings it back from another plane still does. */
export function withoutMuted<R extends Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId' | 'effect'>>(rows: readonly R[]): R[] {
  const quiet = new Set(rows.filter((r) => inAntimagic(readEffects([r.effect]))).map(keyOf));
  return quiet.size === 0 ? [...rows] : rows.flatMap((r) => {
    const effect = readEffects([r.effect])?.[0];
    if (!effect || !quiet.has(keyOf(r)) || !isMagicEffect(effect)) return [r];
    const hooks = (effect.hooks ?? []).filter((h) => 'blink' in h.action && h.action.blink === 'back');
    return hooks.length > 0 ? [{ ...r, effect: { ...effect, hooks } as unknown as R['effect'] }] : [];
  });
}

/** After the zones of a map were worked out: summoned creatures in a field go, those it is not over any more are back, and the DMs get the list. `quiet`: the tokens in one; `changed`: who is in one changed; `tokens`: the map's, as the zones were worked out from. */
export const settleAntimagic = (io: Server, campaignId: string, mapId: string, quiet: ReadonlySet<string>, changed: boolean, tokens: readonly Token[]): Promise<void> => bestEffort('areas.antimagic', async () => {
  const goes = (t: Token) => !!t.summon && !t.summon.released && !t.away && t.visible !== false && quiet.has(t.id);
  const returns = (t: Token) => t.away?.by === AWAY && !quiet.has(t.id);
  const settles = tokens.some((t) => goes(t) || returns(t));
  if (!changed && !settles) return;
  const shared: Array<[Token, ...Token[]]> = [];
  if (settles) {
    await withMapsLocked([mapId], async (tx) => {
      const fresh = await tx.map.findUnique({ where: { id: mapId } });
      if (!fresh) return;
      let tokens = readTokens(fresh.tokens);
      const sides = await sidesForSight(async () => campaignId, tokens, tx);
      for (const t of tokens.filter((k) => goes(k) || returns(k))) {
        const { away: _away, ...rest } = t;
        const next: Token = goes(t) ? { ...t, visible: false, away: { by: AWAY, sees: 0, from: t.position, hid: true } }
          : { ...rest, visible: true, position: placeFor(t, tokens, frameOf(fresh), (fresh.wallSegments ?? []) as unknown as WallSegment[], sides) };
        tokens = tokens.map((k) => (k.id === t.id ? next : k));
        const on = returns(t) ? standingOn(next, tokens, frameOf(fresh)) : [];
        if (on.length > 0) shared.push([next, ...on]);
      }
      await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    });
    await broadcastMapData(io, campaignId, { id: mapId });
    await resendInitiativeState(io, campaignId);
    for (const together of shared) await tellShared(campaignId, 'Antimagic Field', together);
  }
  const state = await antimagicList(campaignId);
  await toGms(campaignId, 'antimagic.state', (s) => s.emit('antimagic.state', state));
});

/** What one creature in a field does without. `byHand`: what the DM has to see to. */
export interface PausedCreature { tokenId: string; name: string; characterId: string | null; effects: Array<{ id: string; name: string }>; items: string[]; gone: boolean; /** On another plane, over the field: it is not in it, and would be if it were here. */ away?: true; byHand: string[] }
export interface AntimagicList { fields: Array<{ areaId: string; mapId: string; label: string; paused: boolean; creatures: PausedCreature[] }> }

/** Every field of the campaign with who is in it and what pauses. The DM's alone: it names hidden creatures, effects and items. */
export async function antimagicList(campaignId: string): Promise<AntimagicList> {
  const maps = await prisma.map.findMany({ where: { campaignId, areas: { some: { kind: 'area', OR: [{ spellId: { not: null } }, { label: { equals: ANTIMAGIC_SPELL, mode: 'insensitive' } }] } } }, include: { areas: { where: { kind: 'area' } }, campaign: { select: { gameSystem: true, rules: true } } } });
  const paused = (await campaignEffectsMode(campaignId)) !== 'manual';
  const fields: AntimagicList['fields'] = [];
  for (const map of maps) {
    const ids = await fieldsOf(prisma, campaignId, map.areas);
    if (ids.size === 0) continue;
    const tokens = readTokens(map.tokens).filter((t) => t.type !== 'object' && (t.layer !== 'spirit' || !!t.away));
    const frame = frameOf(map, map.campaign.gameSystem, map.campaign.rules);
    const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), OR: [{ targetTokenId: { in: tokens.map((t) => t.id) } }, { targetCharacterId: { in: tokens.flatMap((t) => t.characterId ?? []) } }] }, orderBy: { createdAt: 'asc' } });
    const sheets = new Map((await prisma.character.findMany({ where: { campaignId, id: { in: tokens.flatMap((t) => t.characterId ?? []) } }, select: { id: true, gameSystem: true, data: true } })).map((c) => [c.id, sheetAsRead(c.gameSystem, c.data)]));
    for (const area of map.areas.filter((a) => ids.has(a.id))) {
      const { outline } = areaPath(area, frame);
      const inside = tokens.filter((t) => areaHitsToken(outline, frame, t, areaHitFor(area, frame)));
      fields.push({ areaId: area.id, mapId: map.id, label: area.label ?? 'Antimagic Field', paused, creatures: inside.map((t) => creatureOf(t, rows, t.characterId ? sheets.get(t.characterId) : undefined)) });
    }
  }
  return { fields };
}

function creatureOf(token: Token, rows: readonly ActiveEffect[], sheet: unknown): PausedCreature {
  const mine = rows.filter((r) => (r.targetTokenId ? r.targetTokenId === token.id : r.targetCharacterId === token.characterId)).flatMap((row) => { const effect = readEffects([row.effect])?.[0]; return effect && isMagicEffect(effect) ? [{ row, effect }] : []; });
  const inventory = (sheet as { inventory?: unknown } | null | undefined)?.inventory;
  const items = (Array.isArray(inventory) ? inventory : []).filter((row) => row?.equipped === true && isMagicRow(row)).flatMap((row) => (typeof row.name === 'string' ? [row.name] : []));
  return {
    tokenId: token.id, name: tokenDisplayName(token), characterId: token.characterId ?? null,
    effects: mine.map(({ row, effect }) => ({ id: row.id, name: effect.name })), items, gone: token.away?.by === AWAY, ...(isAway(token) && { away: true as const }),
    byHand: mine.flatMap(({ row, effect }) => [
      ...(effect.form ? [`${effect.name}: it has its own shape while it is here`] : []),
      ...(row.control ? [`${effect.name}: nobody controls it while it is here`] : []),
      ...(effect.modifiers.some((m) => m.kind === 'size') ? [`${effect.name}: it has its own size while it is here`] : []),
    ]),
  };
}
