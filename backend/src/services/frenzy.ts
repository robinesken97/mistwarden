// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1, Frenzy (Path of the Berserker): "When your rage ends, you suffer one level of exhaustion."
 *
 * A character in a frenzy carries the effect Frenzy: the server puts it on with the first Frenzy attack of a rage
 * (services/combatCosts.ts startFrenzy), and a client may with `effect.apply` as the rage starts. Once its character no
 * longer rages, by whatever ended the rage, the effect goes and one level of exhaustion is written to the sheet, both in
 * one transaction, so it happens once. `automation.effectClock` manual writes nothing: the owner and the DM are told to.
 *
 * What a raging character gave others for as long as it rages (model.ts FeatureGives `whileRage`) ends with the rage too.
 *
 * The one hook into the rage: `settleRageOver` runs after every sheet sent (websocket/utils.ts onCharacterUpdated), which is
 * where a Rage on the sheet's active effects ends, and where a rage of the table's effects ends (services/effectConditions.ts
 * clearEffectConditions).
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { toJson } from '../utils/prisma-json';
import { heldEffectsOn } from '../utils/sheetConditions';
import { readEffects } from '../utils/rules/effects/model';
import { RAGE_STATE, statesOn } from '../utils/rules/effects/states';
import { exhaustionLevel, MAX_EXHAUSTION_LEVEL } from '../utils/rules/fifthEdition';
import { inBackground } from '../utils/backgroundWork';
import { bestEffort, emitCharacterUpdated, getSocketInstance, onCharacterUpdated } from '../websocket/utils';
import { FRENZY } from './combatCosts';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { GIVEN_IN_RAGE, GIVEN_ONLY_IN_RAGE, endRows, inForce, sendEffectsState } from './effects';
import { clockWritesSheets, say } from './featureTurn';
import { emitHitPoints } from './sheetHp';

/** End the frenzy of a character that no longer rages, with its level of exhaustion. Never throws. */
async function settleFrenzy(io: Server, campaignId: string, characterId: string): Promise<void> {
  await bestEffort('features.frenzy', async () => {
    const rows = (await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), targetCharacterId: characterId }, select: { id: true, effect: true } }))
      .filter((row) => readEffects([row.effect])?.some((e) => e.name === FRENZY && e.source.kind === 'feature'));
    if (rows.length === 0) return;
    const writes = await clockWritesSheets(campaignId);
    const ended: EndedRow[] = [];
    const done = await prisma.$transaction(async (tx) => {
      // Read afresh under the row's lock: two sends of one sheet end one frenzy.
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
      const character = await tx.character.findFirst({ where: { id: characterId, campaignId } });
      if (character?.gameSystem !== 'FIFTH_EDITION') return null;
      const sheet = sheetAsRead(character.gameSystem, character.data);
      const applied = (await heldEffectsOn(tx, campaignId, { characterId })).map((h) => h.effect);
      if (statesOn({ sheet, applied }).has(RAGE_STATE)) return null;
      if ((await endRows(tx, { campaignId, id: { in: rows.map((r) => r.id) } }, ended)) === 0) return null;
      const level = Math.min(MAX_EXHAUSTION_LEVEL, exhaustionLevel((sheet as { exhaustionLevel?: unknown }).exhaustionLevel) + 1);
      const updated = writes ? await tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...(sheet as object), exhaustionLevel: level }) } }) : null;
      return { character, level, updated };
    });
    if (!done) return;
    await sendEffectsState(io, campaignId);
    await clearEffectConditions(ended);
    if (done.updated) {
      await emitCharacterUpdated(campaignId, done.updated, { characterId, tokensChanged: false });
      // The fourth level halves the maximum, the sixth kills.
      await emitHitPoints(io, campaignId, characterId);
    }
    await say(io, campaignId, done.character, FRENZY, done.updated
      ? `the rage is over: one level of exhaustion (now ${done.level})`
      : 'the rage is over: one level of exhaustion (apply it by hand)');
  });
}

/** End what the character gave others while it raged, once it no longer does; what still waits for the DM too. Never throws. */
async function endGivenInRage(io: Server, campaignId: string, characterId: string): Promise<void> {
  await bestEffort('features.rageGifts', async () => {
    const where = { campaignId, sourceCharacterId: characterId, OR: [GIVEN_IN_RAGE, GIVEN_ONLY_IN_RAGE].map((start) => ({ effect: { path: ['source', 'id'], string_starts_with: start } })) };
    if ((await prisma.activeEffect.count({ where })) === 0 || (await rages(campaignId, characterId))) return;
    const ended: EndedRow[] = [];
    if ((await endRows(prisma, where, ended)) === 0) return;
    await sendEffectsState(io, campaignId);
    await clearEffectConditions(ended);
  });
}

/** Whether a 5E character is in a rage now, by the table's effects or its sheet. */
export async function rages(campaignId: string, characterId: string): Promise<boolean> {
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId, gameSystem: 'FIFTH_EDITION' }, select: { gameSystem: true, data: true } });
  return !!character && statesOn({ sheet: sheetAsRead(character.gameSystem, character.data), applied: (await heldEffectsOn(prisma, campaignId, { characterId })).map((h) => h.effect) }).has(RAGE_STATE);
}

/** What is over once a character no longer rages. Never throws. */
export async function settleRageOver(io: Server, campaignId: string, characterId: string): Promise<void> {
  await settleFrenzy(io, campaignId, characterId);
  await endGivenInRage(io, campaignId, characterId);
}

let unhook: (() => void) | null = null;

/** Once per process (websocket/events.ts). */
export function registerFrenzyHooks(): void {
  if (unhook) return;
  unhook = onCharacterUpdated(({ campaignId, characterId, gameSystem }) => {
    if (gameSystem === 'FIFTH_EDITION') inBackground('frenzy', async () => { await settleRageOver(getSocketInstance(), campaignId, characterId); });
  });
}
