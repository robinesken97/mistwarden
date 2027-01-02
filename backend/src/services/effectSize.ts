// Added for Mistwarden on 2027-01-01.
/**
 * A creature's size while an effect changes it (a `size` modifier, utils/rules/effects/model.ts; a state's `size`).
 *
 * - As an effect comes into force or ends, each token of its creature gets the footprint of the size it then has: its own, one
 *   category up or down for each such effect on it. The rules read the same categories (rules/targetContext.ts sizeWith).
 * - What a token was, and what the server made it, is kept on the effects' rows (`sized`, the server's alone), so the last one
 *   to end gives the old footprint back. One the DM resized meanwhile is left as it is.
 * - A form is taken and left at the size without these effects, which then change the size it got (throughForm). What a form
 *   keeps for its end is so never an enlarged size, whichever of the two ends first.
 * - A map's scale changes what the rows keep with the tokens (rescaleSizes). A copy of a map and an export hold each token at
 *   its size without them, as the rows stay behind (withoutSizes).
 * - The token grows from its own corner, as a form's does (services/transform.ts). Whether there is room is the DM's to see.
 *   shortcut: a token placed while the effect runs keeps the size it is placed with until the next such effect comes or ends.
 */
import type { ActiveEffect, Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import { creatureSize, sizeStep, type ContextEffect, type ContextToken } from '../utils/rules/targetContext';
import { cellsForFeet, rescaleTokenSize, SIZE_FEET } from '../utils/tokenSize';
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

/** sizeEffectsOn for many tokens in one question, by token id. */
export async function sizeEffectsOnAll(campaignId: string, tokens: readonly Pick<Token, 'id' | 'characterId'>[]): Promise<Map<string, ContextEffect[]>> {
  const rows = (await prisma.activeEffect.findMany({
    where: { campaignId, pending: false, OR: [{ targetCharacterId: { in: tokens.flatMap((t) => t.characterId || []) } }, { targetTokenId: { in: tokens.flatMap((t) => (t.characterId ? [] : t.id)) } }] },
    select: { effect: true, targetCharacterId: true, targetTokenId: true },
  })).flatMap((row) => { const effect = effectOf(row); return effect && stepsOf(effect) !== 0 ? [{ ...row, effect }] : []; });
  return new Map(tokens.map((t) => [t.id, rows.filter((r) => (t.characterId ? r.targetCharacterId === t.characterId : r.targetTokenId === t.id)).map(({ effect }) => ({ effect, targetTokenId: t.id }))]));
}

const sameSize = (a: Size, b: Size): boolean => a.width === b.width && a.height === b.height;
type Sized = NonNullable<Effect['sized']>;
/** What the rows of effects keep of their creature's tokens. */
const sizedOf = (rows: readonly Pick<ActiveEffect, 'effect'>[]): Sized => rows.flatMap((r) => effectOf(r)?.sized ?? []);
/** A token's size without the effects: what it was, where it is still as the server made it, else the DM's own size. */
const ownSize = (token: Token, kept: Sized): Size => kept.find((k) => k.tokenId === token.id && sameSize(k.set, token.size))?.was ?? token.size;
/** The size a token of size `was` has under effects of so many `steps`. `race`: of a character in no form. */
function sizeUnder(token: Token, was: Size, steps: number, race: unknown, feetPerSquare: number): Size {
  const category = creatureSize({ ...token, size: was, species: race } as unknown as ContextToken, { feetPerSquare });
  if (steps === 0 || !category || sizeStep(category, steps) === category) return was;
  const side = cellsForFeet(SIZE_FEET[sizeStep(category, steps)], feetPerSquare);
  return { width: side, height: side };
}

/** A creature: a character with all its tokens, or a token alone. */
export type SizeHolder = { characterId: string } | { tokenId: string };
const rowsOn = async (tx: Prisma.TransactionClient, campaignId: string, of: SizeHolder) =>
  (await tx.activeEffect.findMany({ where: { campaignId, pending: false, ...('characterId' in of ? { targetCharacterId: of.characterId } : { targetTokenId: of.tokenId }) }, orderBy: { createdAt: 'asc' } })).filter(changesSize);
const isOf = (of: SizeHolder) => (t: Token): boolean => ('characterId' in of ? t.characterId === of.characterId : t.id === of.tokenId);
const raceOf = (sheet: unknown): unknown => (sheet as { race?: unknown } | null | undefined)?.race;

/**
 * A change of a creature's form on one map (`change`; null: none), under the map's lock: made on its tokens at the size they
 * have without effects, which then change the size the form gave. `sheet`: the character's after the change, where it is in no form.
 */
export async function throughForm<T extends { tokens: Token[] }>(
  tx: Prisma.TransactionClient, campaignId: string, of: SizeHolder, map: { feetPerSquare: number }, tokens: Token[], change: (own: Token[]) => T | null, sheet?: unknown,
): Promise<T | null> {
  const on = await rowsOn(tx, campaignId, of);
  if (on.length === 0) return change(tokens);
  const mine = isOf(of);
  const kept = sizedOf(on);
  const own = tokens.map((t) => (mine(t) ? { ...t, size: ownSize(t, kept) } : t));
  const done = change(own);
  if (!done || done.tokens === own) return done && { ...done, tokens };
  const steps = on.reduce((sum, r) => sum + stepsOf(effectOf(r)), 0);
  const made: Sized = [];
  const next = done.tokens.map((t) => {
    if (!mine(t)) return t;
    const set = sizeUnder(t, t.size, steps, raceOf(sheet), map.feetPerSquare || 5);
    made.push({ tokenId: t.id, was: t.size, set });
    return { ...t, size: set };
  });
  const again = new Set(made.map((m) => m.tokenId));
  for (const r of on) await tx.activeEffect.update({ where: { id: r.id }, data: { effect: toJson({ ...(r.effect as object), sized: [...(effectOf(r)?.sized ?? []).filter((k) => !again.has(k.tokenId)), ...made] }) } });
  return { ...done, tokens: next };
}

/** These tokens at their size without effects, for a place the effects do not follow them to: a copy of their map, an export. */
export async function withoutSizes(tx: Prisma.TransactionClient, campaignId: string, tokens: Token[]): Promise<Token[]> {
  const kept = sizedOf(await tx.activeEffect.findMany({ where: { campaignId }, select: { effect: true } }));
  return kept.length === 0 ? tokens : tokens.map((t) => ({ ...t, size: ownSize(t, kept) }));
}

/** What the rows, and a character's form for its end (`looks`, services/transform.ts), keep of these tokens, after their map's feet per square changed. Under the map's lock, with the tokens. Answers the characters whose sheets it wrote, for the caller to send. */
export async function rescaleSizes(tx: Prisma.TransactionClient, campaignId: string, tokens: readonly Token[], from: number, to: number): Promise<Character[]> {
  const here = new Set(tokens.map((t) => t.id));
  for (const row of await tx.activeEffect.findMany({ where: { campaignId } })) {
    const kept = effectOf(row)?.sized;
    if (!kept?.some((k) => here.has(k.tokenId))) continue;
    const sized = kept.map((k) => (here.has(k.tokenId) ? { ...k, was: rescaleTokenSize(k.was, from, to), set: rescaleTokenSize(k.set, from, to) } : k));
    await tx.activeEffect.update({ where: { id: row.id }, data: { effect: toJson({ ...(row.effect as object), sized }) } });
  }
  const written: Character[] = [];
  const characters = await tx.character.findMany({ where: { campaignId, id: { in: tokens.flatMap((t) => t.characterId ?? []) } }, select: { id: true, data: true } });
  for (const { id } of characters.filter((c) => formOf(c.data)?.looks.some((l) => here.has(l.tokenId)))) {
    // Read again under its lock, which every change of a sheet takes.
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${id} FOR UPDATE`;
    const data = (await tx.character.findUniqueOrThrow({ where: { id }, select: { data: true } })).data as { hp: object };
    const form = formOf(data);
    if (!form) continue;
    const looks = form.looks.map((l) => (here.has(l.tokenId) ? { ...l, size: rescaleTokenSize(l.size, from, to) } : l));
    written.push(await tx.character.update({ where: { id }, data: { data: toJson({ ...data, hp: { ...data.hp, form: { ...form, looks } } }) } }));
  }
  return written;
}

/** After effects came into force (in the table still) or ended (`rows` as they were): the tokens of their creatures follow. Never throws. */
export async function settleSizes(campaignId: string, rows: readonly SizedRow[]): Promise<void> {
  const targets = new Map(rows.filter(changesSize).map((row) => [row.targetCharacterId ?? row.targetTokenId, row]));
  for (const { targetCharacterId, targetTokenId } of targets.values()) {
    await bestEffort('effects.size', async () => {
      const of: SizeHolder = targetCharacterId ? { characterId: targetCharacterId } : { tokenId: targetTokenId! };
      const mine = isOf(of);
      const mapIds = (await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } })).filter((m) => readTokens(m.tokens).some(mine)).map((m) => m.id);
      if (mapIds.length === 0) return;
      const sheet = targetCharacterId ? (await sheetOf(campaignId, { characterId: targetCharacterId }))?.data : undefined;
      // In a form the token has the form's footprint, and the species says nothing.
      const race = formOf(sheet) ? undefined : raceOf(sheet);
      const before = new Map<string, FoggedTokens>();
      await withMapsLocked(mapIds, async (tx) => {
        const on = await rowsOn(tx, campaignId, of);
        const steps = on.reduce((sum, r) => sum + stepsOf(effectOf(r)), 0);
        const kept = sizedOf([...on, ...rows]);
        const made: Sized = [];
        for (const map of await tx.map.findMany({ where: { id: { in: mapIds } } })) {
          const tokens = readTokens(map.tokens);
          let changed = false;
          const next = tokens.map((t) => {
            if (!mine(t)) return t;
            const was = ownSize(t, kept);
            const set = sizeUnder(t, was, steps, race, map.feetPerSquare || 5);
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
