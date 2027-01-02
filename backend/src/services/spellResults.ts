// Added for Mistwarden on 2027-01-02.
/**
 * What a failed save against some SRD 5.1 spells leaves for long:
 *
 * - Feeblemind on a character is a lasting change of its sheet (rules/effects/lasting.ts LASTING_RESULTS), as no effect of the
 *   table lowers an ability score; a creature without a sheet has the spell's effect, its save every 30 days the DM's to ask.
 * - Geas and Contagion are effects of the table (rules/effects/srdSpells.ts). Contagion counts three saves each way (`tallyOf`).
 *   That a creature defied its geas is the DM's to say: `defyGeas` deals the 5d10 psychic damage, once in 24 hours.
 * - The spells that end one of these, cast at its bearer, end it as they end a lasting change (services/lastingChanges.ts).
 */

import type { Server } from 'socket.io';
import type { ActiveEffect } from '@prisma/client';
import { prisma } from '../config/database';
import { rollDice } from '../utils/dice-parser';
import { heldEffectsOn } from '../utils/sheetConditions';
import { collectModifiers, hasKnack } from '../utils/rules/effects/evaluate';
import { inAntimagic } from '../utils/rules/effects/antimagic';
import { endsSpell, type LastingSpell } from '../utils/rules/effects/lasting';
import { readEffects, type DamageType, type Effect, type HookAction } from '../utils/rules/effects/model';
import type { Token } from '../websocket/shared';
import { bestEffort } from '../websocket/utils';
import { changeCharacterHitPoints } from '../websocket/handlers/characters';
import { damageToken } from '../websocket/handlers/damage';
import type { Voice } from './castComponents';
import { tellGms } from './falls';
// Cycles (effectClock.ts and effects.ts come round to this file), used at call time only.
import { mapOfToken } from './effectClock';
import { campaignEffectsMode, inForce, type EffectMember, type EffectOutcome } from './effects';

/** Whether something keeps a creature from casting at all (`noCasting`): `shown` what its players are sent, `kept` what the DM alone knows of. */
export async function mindOf(campaignId: string, token: Pick<Token, 'id' | 'characterId'>, sheet: unknown): Promise<Voice> {
  const held = await heldEffectsOn(prisma, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id });
  const by = (hidden: boolean) => hasKnack(collectModifiers({ ...(!hidden && { sheet }), applied: held.filter((h) => !!h.hidden === hidden).map((h) => h.effect) }), 'noCasting') || (held.some((h) => !!h.hidden === hidden && inAntimagic([h.effect])));
  return { shown: by(false), kept: by(true) };
}

/** Whether no magic reaches a creature, as Voice says it: `shown` by an area its players are sent. */
export async function unreached(campaignId: string, token: Pick<Token, 'id' | 'characterId'>): Promise<Voice> {
  const held = await heldEffectsOn(prisma, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id });
  return { shown: held.some((h) => !h.hidden && inAntimagic([h.effect])), kept: held.some((h) => !!h.hidden && inAntimagic([h.effect])) };
}

/** Why a character cannot use a magic item's spell now, or null; what only the DM knows of is not told. */
export async function mindRefusal(campaignId: string, characterId: string, sheet: unknown): Promise<string | null> {
  return (await mindOf(campaignId, { id: '', characterId }, sheet)).shown ? 'You cannot cast spells or use the magic of items now' : null;
}

/** What a cast is refused or warned with. */
export const MINDLESS = 'The caster cannot cast spells now';

type Tally = { passed: number; failed: number };

/** The count of a hook's saves after this one, and what it came to: `over` ends the effect, `held` keeps it; either ends its saves. */
export function tallyOf(effect: Pick<Effect, 'tallied'>, of: number, passed: boolean): { tallied: Tally; over: boolean; held: boolean } {
  const was = effect.tallied ?? { passed: 0, failed: 0 };
  const tallied = { passed: was.passed + (passed ? 1 : 0), failed: was.failed + (passed ? 0 : 1) };
  return { tallied, over: tallied.passed >= of, held: tallied.failed >= of };
}

const tallies = (action: HookAction): boolean => 'save' in action && action.tally !== undefined;

/** Write one save into the row it belongs to, under its lock; null where the row is gone or asks for no more. */
export async function countSave(campaignId: string, rowId: string, of: number, passed: boolean): Promise<ReturnType<typeof tallyOf> | null> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "ActiveEffect" WHERE id = ${rowId} FOR UPDATE`;
    const row = await tx.activeEffect.findFirst({ where: { ...inForce(campaignId), id: rowId } });
    const effect = row && readEffects([row.effect])?.[0];
    if (!effect?.hooks?.some((h) => tallies(h.action))) return null;
    const count = tallyOf(effect, of, passed);
    const next: Effect = { ...effect, tallied: count.tallied, ...((count.held || count.over) && { hooks: effect.hooks.filter((h) => !tallies(h.action)) }) };
    await tx.activeEffect.update({ where: { id: rowId }, data: { effect: next as object } });
    return count;
  });
}

// ── Geas ──

/** Deal a spell's damage to the creature of its effect, whose defenses count; false where that could not be written. */
export async function dealTo(io: Server, campaignId: string, row: Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId' | 'sourceCharacterId'>, amount: number, type: DamageType): Promise<boolean> {
  const traits = { magical: true, spell: true };
  if (row.targetCharacterId) return !!(await changeCharacterHitPoints(io, campaignId, row.targetCharacterId, -amount, { type, ...traits }, row.sourceCharacterId));
  const at = row.targetTokenId ? await mapOfToken(campaignId, row.targetTokenId) : null;
  return !!at && !('error' in await damageToken(io, campaignId, { mapId: at.mapId, tokenId: at.token.id, parts: [{ amount, type }], traits, attackerCharacterId: row.sourceCharacterId }));
}

const GEAS_DICE = '5d10';
const KEY = 'geas:';
const DAY = 1440;

export interface Defied { damage: number; applied: boolean }

/**
 * The DM says that a creature acted against its geas: 5d10 psychic damage, no more than once each day. Dealt at once, as the DM asked
 * for it; with `automation.effects` manual it is rolled and told to the DM alone.
 */
export async function defyGeas(io: Server, member: EffectMember, id: string): Promise<EffectOutcome<Defied>> {
  const { campaignId } = member;
  if (member.role !== 'GM') return { ok: false, error: 'Only the DM can say that a geas was defied' };
  const row = await prisma.activeEffect.findFirst({ where: { ...inForce(campaignId), id } });
  const effect = row && readEffects([row.effect])?.[0];
  if (!row || !effect) return { ok: false, error: 'Effect not found' };
  if (effect.source.kind !== 'spell' || effect.source.name.trim().toLowerCase() !== 'geas') return { ok: false, error: 'That effect is no geas' };
  const key = { campaignId, key: KEY + id };
  // Created, never updated: of two requests at once the second finds the day taken.
  const { count } = await prisma.timeClock.createMany({ data: [{ ...key, minutes: DAY }], skipDuplicates: true });
  if (count === 0) return { ok: false, error: 'This geas has dealt its damage for the day' };
  const damage = rollDice(GEAS_DICE).total;
  let applied = false;
  try {
    if ((await campaignEffectsMode(campaignId)) !== 'manual') applied = await dealTo(io, campaignId, row, damage, 'psychic');
  } catch (err) {
    await prisma.timeClock.deleteMany({ where: key });
    throw err;
  }
  await tellGms(campaignId, 'Geas', `Geas: ${damage} psychic damage (${GEAS_DICE}) for acting against the command${applied ? '' : '. Apply it by hand'}.`, row.targetTokenId ?? undefined);
  return { ok: true, damage, applied };
}

/** Time passes: the day a geas has dealt its damage for, and the clocks of those that are over. */
export async function passGeas(campaignId: string, minutes: number): Promise<void> {
  if (minutes < 1) return;
  await bestEffort('time.geas', async () => {
    const mine = { campaignId, key: { startsWith: KEY } };
    await prisma.timeClock.deleteMany({ where: { ...mine, minutes: { lte: minutes } } });
    const clocks = await prisma.timeClock.findMany({ where: mine, select: { key: true } });
    if (clocks.length === 0) return;
    const rows = await prisma.activeEffect.findMany({ where: { campaignId, id: { in: clocks.map((c) => c.key.slice(KEY.length)) } }, select: { id: true } });
    await prisma.timeClock.deleteMany({ where: { campaignId, key: { in: clocks.map((c) => c.key).filter((k) => !rows.some((r) => KEY + r.id === k)) } } });
    await prisma.timeClock.updateMany({ where: mine, data: { minutes: { decrement: minutes } } });
  });
}

// ── What ends them ──

/** The effects in force on these creatures that a casting of `by` ends, with their names and whose they are. */
export async function endedOn(campaignId: string, by: LastingSpell, on: { characterIds?: readonly string[]; tokenIds?: readonly string[] }): Promise<Array<{ id: string; name: string; characterId: string | null; tokenId: string | null }>> {
  const rows = await prisma.activeEffect.findMany({
    where: { ...inForce(campaignId), OR: [{ targetCharacterId: { in: [...on.characterIds ?? []] } }, { targetTokenId: { in: [...on.tokenIds ?? []] } }] }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows.flatMap((row) => {
    const effect = readEffects([row.effect])?.[0];
    return effect?.source.kind === 'spell' && endsSpell(by, effect.source.name) ? [{ id: row.id, name: effect.name, characterId: row.targetCharacterId, tokenId: row.targetTokenId }] : [];
  });
}
