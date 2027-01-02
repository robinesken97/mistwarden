// Added for Mistwarden on 2026-12-13.
/**
 * The conditions an effect gives (a `condition` modifier, utils/rules/effects/model.ts):
 * Hold Person's paralyzed, put on the target while the effect lasts.
 *
 * - Set: when a row comes into force (applied by the GM or in `auto`, or a
 *   proposal accepted), each condition it names is put on its target, unless
 *   the target is immune (utils/sheetConditions.ts effectImmunities) or has it
 *   already. A 5E character's sheet records it, under the sheet's row lock,
 *   and its tokens follow; a token without a sheet carries it on the token,
 *   under the map's lock. The row keeps the ones it set (`setConditions`), in
 *   the same transaction, so it alone takes them off again.
 * - Clear: when a row ends, by any path, the conditions it set come off,
 *   unless another effect in force on the creature gives the same one: that
 *   row takes them over instead, and clears them when it ends.
 *
 * - Hidden: a condition that hidden effects alone give is marked as the DM's
 *   (`hiddenConditions` on the sheet and the token) in the transaction that
 *   sets it, and marked anew when an effect giving it comes, ends, is hidden
 *   or shown (`settleSecret`). A DM-only condition is sent to no player.
 *
 * - Suspended: what an effect already gives while a state of the creature holds
 *   it back (`conditionImmunity` with `suspends`, Mindless Rage) leaves the
 *   effect for its `suspended` and comes back as the state ends (`settleSuspended`).
 *
 * A condition the creature is immune to is told to the GM ("Immune to
 * Charmed (Mind Blank)"), never to a player. Never throws: the effect is
 * already applied or ended.
 */

import type { Server } from 'socket.io';
import type { ActiveEffect, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { readTokens, toJson } from '../utils/prisma-json';
import { sheetAsRead } from '../legacy/sheetConversion';
import { withMapsLocked } from '../utils/mapTokens';
import { collectModifiers, sheetCreatureType } from '../utils/rules/effects/evaluate';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import {
  unsureImmunities, effectImmunities, FIFTH_EDITION_CONDITIONS, heldEffectsOn, hiddenSheetConditions, immunityRefusal, sheetConditions, sheetWithConditions, sheetWithHiddenConditions, tokensFollowSheetConditions,
  type ImmunityInput,
} from '../utils/sheetConditions';
import { broadcastMapData } from '../websocket/shared';
import { resendInitiative } from './initiative';
import { bestEffort, campaignSockets, emitCharacterUpdated, getSocketInstance, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';
import { releaseControl } from './effectControl';
import { endHookEffect, runEndHooks } from './effectEndHooks';
// A cycle as below (transform.ts reaches effects.ts), used at call time only.
import { endFormsOfRows, isFormRow } from './transform';
// A cycle (effects.ts imports this file), used at call time only, as effects.ts and areaZones.ts do.
import { resendEffects } from './effects';
// A cycle too (areaZones.ts imports effects.ts), used at call time only.
import { aurasAfterEffects, zonesAfterConditions } from './areaZones';
import { inAntimagic, isMagicEffect } from '../utils/rules/effects/antimagic';
import { changesSize, settleSizes } from './effectSize';
import { crosses, endPlanes } from './planes';
import { effectChangesReach, effectTouchesAura } from '../utils/rules/effects/aura';
// A cycle (areaConcentration.ts reaches this file), used at call time only.
import { endConcentrationOfEffects } from './areaConcentration';
// Cycles too, used at call time only.
import { knownTypeOf } from './areaTriggers';
import { sheetReadByAll } from './sheetHp';
import { settleIncapacitated } from './bindingConditions';
// As above (frenzy.ts imports this file).
import { settleRageOver } from './frenzy';
import { RAGE_STATE } from '../utils/rules/effects/states';
// A cycle (summons.ts imports this file), used at call time only.
import { isSummonClock, summonsOfEndedRows } from './summons';
import { countsItem, takeMadeItems } from './madeItems';
import { endPlacedAreas, placedAreaOf } from './placedAuras';
import { endLights, shedsLight } from './stateLights';
import { endHanging } from './statePicks';

/** What an ended row must still say for its conditions to come off, and the control it gave to go back (services/effectControl.ts). */
/** `remainingRounds` (Mistwarden, 2026-12-18): at 0, its rounds ran out, which a form reads (services/transform.ts). */
export type EndedRow = Pick<ActiveEffect, 'id' | 'campaignId' | 'targetCharacterId' | 'targetTokenId' | 'sourceCharacterId' | 'setConditions' | 'control' | 'hidden' | 'effect' | 'concentrationOf' | 'pending' | 'createdAt'> & { remainingRounds?: number | null };
export const ENDED_ROW_SELECT = { id: true, campaignId: true, targetCharacterId: true, targetTokenId: true, sourceCharacterId: true, setConditions: true, control: true, hidden: true, effect: true, remainingRounds: true, concentrationOf: true, pending: true, createdAt: true } as const;

/** The conditions a row set or gives (lower case): one it did not set may still be shown because of it. */
const givenBy = (row: Pick<EndedRow, 'effect' | 'setConditions'>): string[] => [...lower([...row.setConditions, ...effectConditions(readEffects([row.effect])?.[0])])];

/** Whether an ended row still has something to do once its transaction commits: conditions to clear or to bring back, control to give back, an end hook to run, a form to end, an aura to take off, a concentration to end, a summoned creature a made item or a placed area whose time it counted. */
export const endsWithWork = (row: EndedRow): boolean => givenBy(row).length > 0 || maySuspend(row) || changesSize(row) || crosses(row) || row.control !== null || endHookEffect(row) !== null || isFormRow(row) || touchesAura(row) || row.concentrationOf !== null || isSummonClock(row) || countsItem(row) || placedAreaOf(row) !== null || inAState(row) || shedsLight(row);
/** A state may have others that go with it (services/statePicks.ts). */
const inAState = (row: Pick<EndedRow, 'effect'>): boolean => !!readEffects([row.effect])?.[0]?.inState;

/** Whether an aura may have ended with a row: it gave its creature one (a generic aura from a spell), or a state an aura may wait for. The map's zones are worked out again once it is gone. */
const touchesAura = (row: Pick<EndedRow, 'effect'>): boolean => { const e = readEffects([row.effect])?.[0]; return !!e && (effectTouchesAura(e) || effectChangesReach(e)); };

/** The conditions an effect gives, as a 5E sheet ticks them (lower case), once each. */
export function effectConditions(effect: Effect | undefined): string[] {
  return [...new Set((effect?.modifiers ?? []).flatMap((m) => (m.kind === 'condition' ? [m.condition] : [])))];
}

/** "paralyzed" as a token shows it: "Paralyzed". */
const label = (condition: string): string => FIFTH_EDITION_CONDITIONS.find((c) => c.toLowerCase() === condition.toLowerCase()) ?? condition;
const lower = (list: readonly string[]): Set<string> => new Set(list.map((c) => c.trim().toLowerCase()));

/** Of a creature's conditions, those only the GM knows the cause of or sees (lower case): marked DM only on its token, or given by hidden effects alone. */
export function secretConditions(held: ReadonlyArray<{ effect: Effect; hidden?: boolean }>, marked: readonly string[] = []): Set<string> {
  const by = (hidden: boolean) => held.filter((h) => (h.hidden === true) === hidden).flatMap((h) => effectConditions(h.effect));
  const open = new Set(by(false));
  return new Set([...marked.map((c) => c.trim().toLowerCase()), ...by(true).filter((c) => !open.has(c))]);
}

/** What a player is never told as the source of a defense: a hidden effect's source, and a condition as secretConditions finds it ("Petrified"). */
export const secretSources = (held: ReadonlyArray<{ effect: Effect; hidden?: boolean }>, marked?: readonly string[]): Set<string> =>
  new Set([...held.filter((h) => h.hidden).map((h) => h.effect.source.name), ...[...secretConditions(held, marked)].map(label)]);

/** A line to the campaign's GMs alone, as a turn hook's notice reaches them. */
async function tellGm(io: Server, campaignId: string, row: ActiveEffect, effect: Effect, text: string): Promise<void> {
  const where = row.targetCharacterId ? { characterId: row.targetCharacterId } : { tokenId: row.targetTokenId };
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    if ((s as unknown as AuthenticatedFields).role === 'GM') s.emit('effect.hook', { effectId: row.id, effect: effect.name, text: `${effect.name}: ${text}`, ...where });
  }
}

/** The map of the campaign that holds a token, by its id (token ids are unique per campaign). */
async function mapOfToken(campaignId: string, tokenId: string): Promise<string | null> {
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
  return maps.find((m) => readTokens(m.tokens).some((t) => t.id === tokenId))?.id ?? null;
}

/** After a sheet's conditions changed: its tokens follow, the table is told. */
async function afterSheet(campaignId: string, characterId: string): Promise<void> {
  const character = await prisma.character.findUnique({ where: { id: characterId } });
  if (!character) return;
  const maps = await tokensFollowSheetConditions(characterId);
  await emitCharacterUpdated(campaignId, character, { characterId, tokensChanged: maps.length > 0 });
  await afterMaps(campaignId, maps);
}

/** After tokens changed on these maps: the map on screen goes out again, and the initiative order. */
export async function afterMaps(campaignId: string, mapIds: readonly string[]): Promise<void> {
  if (mapIds.length === 0) return;
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  if (campaign?.currentMapId && mapIds.includes(campaign.currentMapId)) {
    const map = await prisma.map.findUnique({ where: { id: campaign.currentMapId } });
    if (map) await broadcastMapData(getSocketInstance(), campaignId, map);
  }
  await resendInitiative(campaignId);
}

/**
 * A change to a creature's conditions, made under its lock: given those it
 * has, the table's effects on it and its sheet or stat block, the conditions
 * it is to have, and anything more to write in the same transaction. `settle`:
 * conditions to mark anew once that is written (settleSecret); `shown`:
 * conditions everyone sees from now on.
 */
type Change = (tx: Prisma.TransactionClient, have: readonly string[], applied: Awaited<ReturnType<typeof heldEffectsOn>>, read: { sheet?: unknown; statBlock?: unknown }) => Promise<{ next: string[]; after?: (tx: Prisma.TransactionClient) => Promise<void>; settle?: readonly string[]; shown?: readonly string[] }>;

/** Whether an effect in force gives its creature a condition: not a sleep it did not fall into (Fey Ancestry). */
const gives = (effect: Effect | undefined, condition: string, read: ImmunityInput): boolean =>
  !!effect && effectConditions(effect).includes(condition) && !effectImmunities(effect, [condition], read).some((i) => i.as);

/**
 * Which of a creature's conditions only the DM sees (lower case), after a change made under its lock: of those to
 * settle that an effect in force put on, one that hidden effects alone give; any other stays as it was marked (by hand).
 */
async function settleSecret(tx: Prisma.TransactionClient, campaignId: string, target: { targetCharacterId: string } | { targetTokenId: string }, marked: readonly string[], change: Pick<Awaited<ReturnType<Change>>, 'next' | 'settle' | 'shown'>, read: ImmunityInput): Promise<string[]> {
  const secret = lower(marked);
  for (const c of change.shown ?? []) secret.delete(c.toLowerCase());
  if (change.settle?.length) {
    const rows = (await tx.activeEffect.findMany({ where: { campaignId, pending: false, ...target }, select: { effect: true, hidden: true, setConditions: true } }))
      .map((row) => ({ ...row, effect: readEffects([row.effect])?.[0] }));
    for (const c of change.settle) {
      if (!rows.some((r) => r.setConditions.includes(c))) continue;
      if (rows.some((r) => !r.hidden && gives(r.effect, c, read))) secret.delete(c);
      else secret.add(c);
    }
  }
  const has = lower(change.next);
  return [...secret].filter((c) => has.has(c));
}

const same = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((c) => b.has(c));

/** Run `change` on a character's sheet (5E only) under its row lock; true where the sheet was written. */
export async function onCharacter(campaignId: string, characterId: string, change: Change): Promise<boolean> {
  const written = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} AND "campaignId" = ${campaignId} FOR UPDATE`;
    const fresh = await tx.character.findFirst({ where: { id: characterId, campaignId }, select: { data: true, gameSystem: true } });
    if (!fresh || fresh.gameSystem !== 'FIFTH_EDITION') return false;
    const sheet = sheetAsRead(fresh.gameSystem, fresh.data);
    const have = sheetConditions(fresh.gameSystem, sheet);
    const applied = await heldEffectsOn(tx, campaignId, { characterId });
    const made = await change(tx, have, applied, { sheet });
    const { next, after } = made;
    if (after) await after(tx);
    const marked = hiddenSheetConditions(sheet);
    const secret = await settleSecret(tx, campaignId, { targetCharacterId: characterId }, marked, made, { sheet, applied });
    if (next.length === have.length && next.every((c) => have.includes(c)) && same(lower(marked), lower(secret))) return false;
    await tx.character.update({ where: { id: characterId }, data: { data: toJson(sheetWithHiddenConditions(sheetWithConditions(fresh.gameSystem, sheet, next), secret)) } });
    return true;
  });
  if (written) await afterSheet(campaignId, characterId);
  return written;
}

/** Run `change` on a token's conditions under its map's lock; true where the token was written. */
async function onToken(campaignId: string, tokenId: string, change: Change): Promise<boolean> {
  const mapId = await mapOfToken(campaignId, tokenId);
  if (!mapId) return false;
  const written = await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findUnique({ where: { id: mapId }, select: { tokens: true } });
    const tokens = readTokens(map?.tokens);
    const index = tokens.findIndex((t) => t.id === tokenId);
    if (index === -1) return false;
    const token = tokens[index];
    const have = Array.isArray(token.conditions) ? token.conditions : [];
    const applied = await heldEffectsOn(tx, campaignId, { tokenId });
    const made = await change(tx, have, applied, { statBlock: token.statBlock });
    const { next, after } = made;
    if (after) await after(tx);
    const marked = (token.hiddenConditions ?? []).map((c) => c.trim());
    const secret = await settleSecret(tx, campaignId, { targetTokenId: tokenId }, marked, made, { statBlock: token.statBlock, applied });
    if (next.length === have.length && next.every((c) => have.includes(c)) && same(lower(marked), new Set(secret))) return false;
    const { hiddenConditions: _marks, ...rest } = token;
    tokens[index] = { ...rest, conditions: next, ...(secret.length > 0 && { hiddenConditions: next.filter((c) => secret.includes(c.trim().toLowerCase())) }) };
    await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    return true;
  });
  if (written) {
    await afterMaps(campaignId, [mapId]);
    await zonesAfterConditions(getSocketInstance(), campaignId, mapId);
    await settleIncapacitated(campaignId, { tokenId });
  }
  return written;
}

const onTarget = (row: Pick<ActiveEffect, 'campaignId' | 'targetCharacterId' | 'targetTokenId'>, change: Change): Promise<boolean> =>
  row.targetCharacterId ? onCharacter(row.campaignId, row.targetCharacterId, change) : row.targetTokenId ? onToken(row.campaignId, row.targetTokenId, change) : Promise.resolve(false);

/**
 * Take `condition` off a creature (standing up from prone, services/turnEconomy.ts): off its sheet or token, and
 * every effect in force on it that gives the condition ends in the same transaction (a shove's Prone). A 5E
 * character's sheet holds it for its tokens; anything else carries it on the token. The ended rows, for the caller
 * to send the effects' state again; [] where nothing was written.
 */
export async function takeOffCondition(campaignId: string, target: { characterId: string | null; tokenId: string }, condition: string): Promise<string[]> {
  const ended: EndedRow[] = [];
  const key = condition.toLowerCase();
  const change: Change = async (tx, have) => {
    const where = target.characterId ? { targetCharacterId: target.characterId } : { targetTokenId: target.tokenId };
    const rows = await tx.activeEffect.findMany({ where: { campaignId, pending: false, ...where }, select: ENDED_ROW_SELECT });
    const giving = rows.filter((r) => effectConditions(readEffects([r.effect])?.[0]).includes(key));
    const after = giving.length
      ? async (t: Prisma.TransactionClient) => { await t.activeEffect.deleteMany({ where: { id: { in: giving.map((r) => r.id) } } }); ended.push(...giving); }
      : undefined;
    return { next: have.filter((c) => c.toLowerCase() !== key), after };
  };
  const row = { campaignId, targetCharacterId: target.characterId, targetTokenId: target.characterId ? null : target.tokenId };
  // A character whose sheet is not 5E keeps its conditions on the token.
  const written = await onTarget(row, change);
  if (!written && target.characterId && ended.length === 0) await onToken(campaignId, target.tokenId, change);
  await endConcentrationOfEffects(ended);
  return ended.map((r) => r.id);
}

type GivingRow = Pick<ActiveEffect, 'campaignId' | 'targetCharacterId' | 'targetTokenId' | 'effect' | 'setConditions'>;
async function settleGiven(row: GivingRow, after?: (tx: Prisma.TransactionClient) => Promise<void>): Promise<void> {
  const settle = givenBy(row);
  if (settle.length > 0) await onTarget(row, async (_tx, have) => ({ next: [...have], settle, after }));
}

/** A row was hidden from the players or shown to them: so are the conditions it gives. Never throws. */
export const hideEffectConditions = (row: GivingRow): Promise<void> => bestEffort('effects.conditions.hide', () => settleGiven(row));

/**
 * At the server's start, and after a backup is restored: the effects that were hidden and in force before their conditions were marked as the DM's alone
 * (`conditionsDue`, set by its migration). Once each, so what the DM or a player opened by hand since stays open; one that failed waits for the next start.
 * `campaignIds` keeps it to those campaigns (a test sharing its database with others). Never throws.
 */
export async function markConditionsHiddenBefore(campaignIds?: string[]): Promise<void> {
  await bestEffort('effects.conditions.hiddenBefore', async () => {
    const rows = await prisma.activeEffect.findMany({ where: { conditionsDue: true, ...(campaignIds && { campaignId: { in: campaignIds } }) }, select: ENDED_ROW_SELECT });
    for (const row of rows) {
      await bestEffort('effects.conditions.hiddenBefore', async () => {
        const done = async (tx: Prisma.TransactionClient) => { await tx.activeEffect.updateMany({ where: { id: row.id }, data: { conditionsDue: false } }); };
        // Cleared with the marks in one transaction, so what is opened by hand afterwards is never covered by a second pass.
        if (row.hidden && !row.pending) await settleGiven(row, done);
        await done(prisma);
      });
    }
  });
}

/** Whether an effect may hold conditions back, or stop doing so as it ends: a state a feature waits for, or an effect that suspends by itself. */
const maySuspend = (row: Pick<EndedRow, 'effect'>): boolean => {
  const effect = readEffects([row.effect])?.[0];
  return !!effect && (effect.inState !== undefined || effect.modifiers.some((m) => (m.kind === 'conditionImmunity' && m.suspends) || (m.kind === 'knack' && m.does === 'noMagic')));
};

/**
 * After effects came into force on creatures (`came`, their ids) or ended: what a state of the creature suspends leaves the older effects that
 * give it, and what nothing suspends any more goes back into them and is set anew, where the creature is not immune by then. Never throws.
 * shortcut: a state that only the sheet's own list switches on (a Rage typed there) suspends nothing, as no row comes or ends with it.
 */
async function settleSuspended(io: Server, campaignId: string, rows: ReadonlyArray<Pick<ActiveEffect, 'id' | 'campaignId' | 'targetCharacterId' | 'targetTokenId' | 'effect'>>, came: readonly string[]): Promise<void> {
  const targets = new Map(rows.filter(maySuspend).map((row) => [row.targetCharacterId ?? row.targetTokenId, row]));
  for (const row of targets.values()) {
    await bestEffort('effects.conditions.suspend', async () => {
      const changed: ActiveEffect[] = [];
      const back: string[] = [];
      let byHand: string[] = [];
      await onTarget(row, async (tx, have, applied, { sheet }) => {
        const held = new Set(collectModifiers({ sheet, applied: applied.map((a) => a.effect) }).flatMap(({ modifier: m }) => (m.kind === 'conditionImmunity' && m.suspends && !m.by ? [...lower(m.conditions)] : [])));
        // Where no magic works, every condition magic gave is held back (rules/effects/antimagic.ts).
        const quiet = inAntimagic(applied.map((a) => a.effect));
        const muted = new Set<string>();
        const on = await tx.activeEffect.findMany({ where: { campaignId, pending: false, ...(row.targetCharacterId ? { targetCharacterId: row.targetCharacterId } : { targetTokenId: row.targetTokenId }) }, orderBy: { createdAt: 'asc' } });
        const had = lower(have);
        const set = new Set(on.flatMap((r) => r.setConditions));
        for (const r of on) {
          const effect = readEffects([r.effect])?.[0];
          if (!effect) continue;
          // Only what the creature has as the state begins: an effect that came while it holds was refused (setEffectConditions).
          const holds = (condition: string) => held.has(condition) || (quiet && isMagicEffect(effect));
          const goes = effect.modifiers.flatMap((m) => (m.kind === 'condition' && came.length > 0 && !came.includes(r.id) && holds(m.condition) && had.has(m.condition) ? [m] : []));
          for (const m of goes) if (!held.has(m.condition) && r.setConditions.includes(m.condition)) muted.add(m.condition);
          const returns = (effect.suspended ?? []).filter((m) => !holds(m.condition));
          if (goes.length === 0 && returns.length === 0) continue;
          const { suspended: _was, ...rest } = effect;
          const suspended = [...(effect.suspended ?? []).filter((m) => holds(m.condition)), ...goes];
          const next: Effect = { ...rest, modifiers: [...effect.modifiers.filter((m) => !(goes as unknown[]).includes(m)), ...returns], ...(suspended.length > 0 && { suspended }) };
          await tx.activeEffect.update({ where: { id: r.id }, data: { effect: toJson(next), setConditions: r.setConditions.filter((c) => !goes.some((m) => m.condition === c)) } });
          changed.push(r);
          if (returns.length > 0) back.push(r.id);
        }
        byHand = came.length > 0 ? [...held].filter((c) => had.has(c) && !set.has(c)) : [];
        // One that something without magic gives as well stays.
        for (const r of on) {
          const effect = readEffects([r.effect])?.[0];
          if (effect && !isMagicEffect(effect)) for (const c of effectConditions(effect)) muted.delete(c);
        }
        return { next: have.filter((c) => !muted.has(c.trim().toLowerCase()) && (!held.has(c.trim().toLowerCase()) || !set.has(c.trim().toLowerCase()))) };
      });
      const begun = byHand.length > 0 ? await prisma.activeEffect.findUnique({ where: { id: row.id } }) : null;
      const effect = begun && readEffects([begun.effect])?.[0];
      if (begun && effect) await tellGm(io, campaignId, begun, effect, `${byHand.map(label).join(' and ')} was set by hand and is suspended while this lasts. Take it off and set it again afterwards.`);
      if (changed.length === 0) return;
      await resendEffects(campaignId, io);
      await setEffectConditions(io, campaignId, back);
      await aurasAfterEffects(io, campaignId, changed);
    });
  }
}

/** The creature type of what put an effect there; null where the row names nobody, or the creature's type is not known. */
async function typeOfSource(campaignId: string, row: Pick<ActiveEffect, 'sourceTokenId' | 'sourceCharacterId'>): Promise<string | null> {
  const { sourceTokenId, sourceCharacterId } = row;
  const token = sourceTokenId ? (await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } })).flatMap((m) => readTokens(m.tokens)).find((t) => t.id === sourceTokenId) : undefined;
  const sheetId = token?.characterId ?? (token ? null : sourceCharacterId);
  const sheet = sheetId ? await prisma.character.findFirst({ where: { id: sheetId, campaignId }, select: { id: true, userId: true, npc: true, data: true } }) : null;
  const pc = !!sheet && (await sheetReadByAll(campaignId, sheet));
  return token ? knownTypeOf(token, pc, sheet?.data) : sheetCreatureType(sheet?.data) ?? (pc ? 'humanoid' : null);
}

/**
 * Rows that have just come into force (by id): put on each target the
 * conditions its effect gives, as the head of this file says.
 */
export async function setEffectConditions(io: Server, campaignId: string, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await bestEffort('effects.conditions.set', async () => {
    const rows = await prisma.activeEffect.findMany({ where: { id: { in: [...ids] }, campaignId, pending: false } });
    for (const row of rows) {
      const effect = readEffects([row.effect])?.[0];
      const wanted = effectConditions(effect);
      if (!effect || wanted.length === 0) continue;
      let refusal: string | null = null;
      let unsure: ReturnType<typeof unsureImmunities> = [];
      const from = await typeOfSource(campaignId, row);
      try {
        await onTarget(row, async (tx, have, applied, read) => {
          // Still in force: an effect ended meanwhile sets nothing.
          if (!(await tx.activeEffect.findFirst({ where: { id: row.id, pending: false }, select: { id: true } }))) return { next: [...have] };
          const had = lower(have);
          const missing = wanted.filter((c) => !had.has(c));
          const immune = effectImmunities(effect, missing, { ...read, applied, from });
          // SRD 5.1, Petrified: immune to poison, so a new one does nothing.
          if (had.has('petrified') && missing.includes('poisoned')) immune.push({ condition: 'poisoned', sources: ['Petrified'], secret: false });
          refusal = immunityRefusal(immune, true);
          const blocked = lower(immune.map((i) => i.condition));
          unsure = unsureImmunities(missing.filter((c) => !blocked.has(c)), { ...read, applied, from });
          const added = missing.filter((c) => !blocked.has(c));
          // As the token editor lists them: a sheet's are read and written by those names too.
          const next = [...have, ...added.map(label)];
          const after = added.length
            ? async (t: Prisma.TransactionClient) => { await t.activeEffect.update({ where: { id: row.id }, data: { setConditions: { push: added } } }); }
            : undefined;
          return { next, after, settle: wanted };
        });
      } catch (err) {
        logger.warn('an effect\'s conditions were not set', { err, campaignId, effectId: row.id });
      }
      if (refusal) await tellGm(io, campaignId, row, effect, refusal);
      if (unsure.length > 0) await tellGm(io, campaignId, row, effect, `${unsure[0].source}: ${[...new Set(unsure.map((u) => u.condition))].join(', ')} does not hold if it comes from ${unsure[0].by.join(', ')}. What it comes from is not known: take it off by hand if so`);
    }
    await settleSuspended(io, campaignId, rows, rows.map((r) => r.id));
    await settleSizes(campaignId, rows);
  });
}

/**
 * Rows that have just ended, by any path: take off their targets the
 * conditions each set, unless another effect in force there gives the same
 * one, which then holds it (see the head of this file). The control a row
 * gave goes back too (services/effectControl.ts), every end path being here,
 * and the caster's concentration ends where the spell does (services/areaConcentration.ts
 * endConcentrationOfEffects; `spellOver`: whatever spell it is, as Dispel Magic and a long rest end it).
 * `concentration: false`: the caller has settled it. `undone`: the DM took the rows back (services/takeBack.ts).
 */
export async function clearEffectConditions(rows: readonly EndedRow[], opts: { endHooks?: boolean; concentration?: false; spellOver?: boolean; undone?: true } = {}): Promise<void> {
  await releaseControl(rows);
  // Before any form ends, here or with the concentration: what these rows keep of a token is of the form it is in (services/effectSize.ts).
  await settleSizes(rows[0]?.campaignId, rows.filter((r) => !r.pending));
  if (opts.concentration !== false) await endConcentrationOfEffects(rows, opts.spellOver);
  // A form the row timed ends with it (Wild Shape's hours, Polymorph's concentration).
  if (rows.some(crosses)) await endPlanes(rows, opts.undone);
  if (rows.some(isFormRow)) await bestEffort('effects.forms.end', () => endFormsOfRows(getSocketInstance(), rows));
  // A summoned creature goes with the row that counted its time (services/summons.ts).
  await summonsOfEndedRows(rows);
  // And an item a feature made for that long (services/madeItems.ts).
  await takeMadeItems(rows);
  // And an aura or area a feature placed for that long (services/placedAuras.ts).
  await endPlacedAreas(rows);
  // And the light a state shed, and the states that went with it.
  await endLights(rows);
  await endHanging(rows);
  // An aura that ended with its effect (its concentration, its duration), or with the state it waited for, takes its zone rows with it, and an immunity or a source of fear that ended may change whom one acts on (services/areaZones.ts).
  if (rows.some(touchesAura)) await bestEffort('areas.auras', () => aurasAfterEffects(getSocketInstance(), rows[0].campaignId, rows));
  // A rage that is over takes its frenzy and what it gave others along (services/frenzy.ts).
  for (const { campaignId, targetCharacterId, effect } of rows) {
    if (targetCharacterId && readEffects([effect])?.[0]?.inState?.key === RAGE_STATE) await settleRageOver(getSocketInstance(), campaignId, targetCharacterId);
  }
  // End hooks (Haste's lethargy): their rows go in first, so a condition they give is not cleared below.
  if (opts.endHooks !== false && rows.some((r) => endHookEffect(r) !== null)) {
    await bestEffort('effects.endHooks', async () => {
      const made = await runEndHooks(rows);
      if (made.length === 0) return;
      const campaignId = rows[0].campaignId;
      await resendEffects(campaignId, getSocketInstance());
      await setEffectConditions(getSocketInstance(), campaignId, made);
    });
  }
  // The socket server is asked for only where there is something to settle: a route may run without one.
  const suspending = rows.filter((r) => !r.pending && maySuspend(r));
  if (suspending.length > 0) await settleSuspended(getSocketInstance(), suspending[0].campaignId, suspending, []);
  const setting = rows.filter((r) => !r.pending && givenBy(r).length > 0);
  if (setting.length === 0) return;
  await bestEffort('effects.conditions.clear', async () => {
    for (const row of setting) {
      try {
        await onTarget(row, async (tx, have, applied, read) => {
          const target = row.targetCharacterId ? { targetCharacterId: row.targetCharacterId } : { targetTokenId: row.targetTokenId };
          const others = await tx.activeEffect.findMany({ where: { campaignId: row.campaignId, pending: false, id: { not: row.id }, ...target }, orderBy: { createdAt: 'asc' } });
          const gone = new Set<string>();
          for (const condition of row.setConditions) {
            // Not a sleep its creature did not fall into: it wakes from the knock-out that ends.
            const heir = others.find((o) => gives(readEffects([o.effect])?.[0], condition, { ...read, applied }));
            if (heir) { if (!heir.setConditions.includes(condition)) await tx.activeEffect.update({ where: { id: heir.id }, data: { setConditions: { push: condition } } }); }
            else gone.add(condition.toLowerCase());
          }
          return { next: have.filter((c) => !gone.has(c.toLowerCase())), settle: givenBy(row) };
        });
      } catch (err) {
        logger.warn('an effect\'s conditions were not cleared', { err, campaignId: row.campaignId, effectId: row.id });
      }
    }
  });
}
