// Added for Mistwarden on 2027-01-01.
/**
 * A creature's size while an effect changes it (a `size` modifier, utils/rules/effects/model.ts; a state's `size`).
 *
 * - As an effect comes into force or ends, each token of its creature gets the footprint of the size it then has: its own, one
 *   category up or down for each such effect on it. The rules read the same categories (rules/targetContext.ts sizeWith).
 * - What a token was, and what the server made it, is kept on the effects' rows (`sized`, the server's alone), so the last one
 *   to end gives the old footprint back. One the DM resized meanwhile is left as it is.
 * - The token grows from its own corner, as a form's does (services/transform.ts). Whether there is room is the DM's to see.
 *   shortcut: a token placed while the effect runs keeps the size it is placed with until the next such effect comes or ends.
 */
import type { ActiveEffect } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import { creatureSize, sizeStep, type ContextEffect, type ContextToken } from '../utils/rules/targetContext';
import { cellsForFeet, SIZE_FEET } from '../utils/tokenSize';
import { withMapsLocked } from '../utils/mapTokens';
import { bestEffort, getSocketInstance } from '../websocket/utils';
import type { Token } from '../websocket/shared';
// Cycles (each reaches this file), used at call time only.
import { afterMaps } from './effectConditions';
import { afterFogEdited, type FoggedTokens } from './fogChange';
import { sheetOf } from './combatEvents';
import { formOf } from './transform';

type SizedRow = Pick<ActiveEffect, 'id' | 'campaignId' | 'targetCharacterId' | 'targetTokenId' | 'effect'>;
type Size = Token['size'];
const effectOf = (row: Pick<ActiveEffect, 'effect'>): Effect | undefined => readEffects([row.effect])?.[0];
/** How many categories an effect moves its creature's size, 0 for none. */
const stepsOf = (effect: Effect | undefined): number => (effect?.modifiers ?? []).reduce((sum, m) => (m.kind === 'size' ? sum + m.steps : sum), 0);
/** Whether an effect has changed its creature's size, or will. */
export const changesSize = (row: Pick<ActiveEffect, 'effect'>): boolean => { const effect = effectOf(row); return stepsOf(effect) !== 0 || !!effect?.sized?.length; };

/** What changes a creature's size now, as rules/targetContext.ts reads it: an effect hidden from the players counts for the rules too. */
export const sizeEffectsOn = async (campaignId: string, token: Pick<Token, 'id' | 'characterId'>): Promise<ContextEffect[]> =>
  (await prisma.activeEffect.findMany({ where: { campaignId, pending: false, ...(token.characterId ? { targetCharacterId: token.characterId } : { targetTokenId: token.id }) }, select: { effect: true } }))
    .flatMap((row) => { const effect = effectOf(row); return effect && stepsOf(effect) !== 0 ? [{ effect, targetTokenId: token.id }] : []; });

const sameSize = (a: Size, b: Size): boolean => a.width === b.width && a.height === b.height;

/** After effects came into force (in the table still) or ended (`rows` as they were): the tokens of their creatures follow. Never throws. */
export async function settleSizes(campaignId: string, rows: readonly SizedRow[]): Promise<void> {
  const targets = new Map(rows.filter(changesSize).map((row) => [row.targetCharacterId ?? row.targetTokenId, row]));
  for (const { targetCharacterId, targetTokenId } of targets.values()) {
    await bestEffort('effects.size', async () => {
      const isOf = (t: Token) => (targetCharacterId ? t.characterId === targetCharacterId : t.id === targetTokenId);
      const mapIds = (await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } })).filter((m) => readTokens(m.tokens).some(isOf)).map((m) => m.id);
      if (mapIds.length === 0) return;
      const sheet = targetCharacterId ? (await sheetOf(campaignId, { characterId: targetCharacterId }))?.data : undefined;
      // In a form the token has the form's footprint, and the species says nothing.
      const race = formOf(sheet) ? undefined : (sheet as { race?: unknown } | null | undefined)?.race;
      const before = new Map<string, FoggedTokens>();
      await withMapsLocked(mapIds, async (tx) => {
        const on = (await tx.activeEffect.findMany({ where: { campaignId, pending: false, ...(targetCharacterId ? { targetCharacterId } : { targetTokenId }) }, orderBy: { createdAt: 'asc' } })).filter(changesSize);
        const steps = on.reduce((sum, r) => sum + stepsOf(effectOf(r)), 0);
        const kept = [...on, ...rows].flatMap((r) => effectOf(r)?.sized ?? []);
        const made: NonNullable<Effect['sized']> = [];
        for (const map of await tx.map.findMany({ where: { id: { in: mapIds } } })) {
          const tokens = readTokens(map.tokens);
          let changed = false;
          const next = tokens.map((t) => {
            if (!isOf(t)) return t;
            // Still as the server made it: what it was before counts. Else the DM's own size does.
            const was = kept.find((k) => k.tokenId === t.id && sameSize(k.set, t.size))?.was ?? t.size;
            const own = { ...t, size: was, species: race } as unknown as ContextToken;
            const category = creatureSize(own, { feetPerSquare: map.feetPerSquare || 5 });
            const side = steps !== 0 && category ? cellsForFeet(SIZE_FEET[sizeStep(category, steps)], map.feetPerSquare || 5) : null;
            const set = side === null || (category && sizeStep(category, steps) === category) ? was : { width: side, height: side };
            made.push({ tokenId: t.id, was, set });
            if (sameSize(set, t.size)) return t;
            changed = true;
            return { ...t, size: set };
          });
          if (!changed) continue;
          before.set(map.id, map);
          await tx.map.update({ where: { id: map.id }, data: { tokens: toJson(next) } });
        }
        for (const r of on) await tx.activeEffect.update({ where: { id: r.id }, data: { effect: toJson({ ...(r.effect as object), sized: made }) } });
      });
      await afterMaps(campaignId, [...before.keys()]);
      const current = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }))?.currentMapId;
      const was = current ? before.get(current) : undefined;
      const now = was && (await prisma.map.findUnique({ where: { id: current! } }));
      if (was && now) await afterFogEdited(getSocketInstance(), campaignId, current!, was, now);
    });
  }
}
