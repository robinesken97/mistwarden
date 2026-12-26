// Added for Mistwarden on 2026-12-13.
/**
 * What a character's features do as the turn passes (utils/rules/effects/turn.ts),
 * run beside the effect rows' own turn hooks (services/effectClock.ts):
 *
 * - at a turn's start, hit points back (Survivor), and the temporary hit points a feature gives then (effects/featureTempHp.ts: the best, never added to what is held);
 * - at a turn's end, a rage that was not kept up ends (services/idleTurn.ts), with `effectClock` on `auto`; else, and
 *   where the turn's action was marked by hand, the hint that it does (neither with Persistent Rage);
 * - where a combat starts, a line for a feature that gives an extra turn (Thief's Reflexes);
 * - where a character rolls initiative, points back to an empty pool or count of uses (Superior Inspiration, Perfect Self).
 *
 * The campaign's `effectClock` setting `manual` (the Table preset) only says
 * what to do by hand; `suggest` and `auto` change the sheet (the same rule for
 * the heal and damage hooks of effect rows). Said to the GM and the character's
 * owner as `effect.hook { effect, text }`, as a turn hook of an effect is.
 * Never throws: the turn or the roll is already made.
 */

import type { Server } from 'socket.io';
import type { Character } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { holdCharacter } from '../utils/memberCharacters';
import { sheetAsRead } from '../legacy/sheetConversion';
import { combatStartPrompts, rageEndHint, regainAtInitiative, turnStartHealing } from '../utils/rules/effects/turn';
import { getState as getCombatState } from '../websocket/initiativeState';
import { changeCharacterHitPoints, grantCharacterTemporaryHp } from '../websocket/handlers/characters';
// A cycle (effectClock.ts imports this file), used at call time only.
import { effectsOn } from './effectClock';
import { idleTurnEnd } from './idleTurn';
import { endStates } from './unconsciousStates';
import { bestFeatureTempHp } from '../utils/rules/effects/featureTempHp';
import { rollDice } from '../utils/dice-parser';
import { bestEffort, campaignSockets, emitCharacterUpdated, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';

/** One die, rolled as every other roll on the server is (as effectClock.ts rollOneDie; not imported, which would be a cycle). */
const rollOneDie = (sides: number): number => rollDice(`1d${sides}`).total;

/** Whether the campaign lets the turn clock change sheets: its `effectClock` setting is not `manual`. */
export async function clockWritesSheets(campaignId: string): Promise<boolean> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true } });
  return (campaign?.automation as { effectClock?: unknown } | null | undefined)?.effectClock !== 'manual';
}

/** Whether what the turn clock finds over ends by itself: `effectClock` on `auto`, as it is where the campaign never set it. */
async function clockEndsStates(campaignId: string): Promise<boolean> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true } });
  const mode = (campaign?.automation as { effectClock?: unknown } | null | undefined)?.effectClock;
  return mode !== 'manual' && mode !== 'suggest';
}

/** The campaign's 5E character, with the sheet as it reads now, or null. */
async function fiveE(campaignId: string, characterId: string | null | undefined): Promise<(Character & { sheet: unknown }) | null> {
  const found = characterId ? await prisma.character.findFirst({ where: { id: characterId, campaignId } }) : null;
  return found?.gameSystem === 'FIFTH_EDITION' ? { ...found, sheet: sheetAsRead(found.gameSystem, found.data) } : null;
}

/** Says "`feature`: `text`" to the GM and, unless `gmOnly`, the character's owner, as a turn hook of an effect does. */
export async function say(io: Server, campaignId: string, character: Pick<Character, 'id' | 'userId'>, feature: string, text: string, gmOnly = false): Promise<void> {
  const payload = { effect: feature, text: `${feature}: ${text}`, characterId: character.id };
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    const { role, userId } = s as unknown as AuthenticatedFields;
    if (role === 'GM' || (!gmOnly && role !== 'SPECTATOR' && userId === character.userId)) s.emit('effect.hook', payload);
  }
}

const characterOf = (campaignId: string, tokenId: string | null): string | null | undefined =>
  tokenId ? getCombatState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.characterId : null;

/** The turn of a raging character has ended: the head of this file. A rage the DM keeps hidden is the DM's to hear of. */
async function rageTurnEnd(io: Server, campaignId: string, character: Character & { sheet: unknown }, tokenId: string, idle: boolean): Promise<void> {
  const on = { targetCharacterId: character.id, targetTokenId: null };
  const hint = rageEndHint(character.sheet, await effectsOn(campaignId, on, true));
  if (!hint) return;
  const spent = getCombatState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;
  // Marked with nothing the server knows of behind it: it may have been the attack.
  const byHand = !!spent?.action && !spent.counted?.some((act) => act.took === 'action' || act.took === 'attack') && !spent.taken?.some((t) => !t.bonus);
  if (byHand || !(await clockEndsStates(campaignId))) return say(io, campaignId, character, 'Rage', hint, rageEndHint(character.sheet, await effectsOn(campaignId, on, false)) === null);
  if (idle) await endStates(io, campaignId, { characterId: character.id }, 'idle');
}

/** A turn has passed: the rage of the turn that ended is over or says its hint, the one that begins takes its hit points. */
export async function onFeatureTurn(io: Server, campaignId: string, change: { prev: string | null; next: string | null }): Promise<void> {
  await bestEffort('features.turn', async () => {
    const ended = await fiveE(campaignId, characterOf(campaignId, change.prev));
    const idle = change.prev !== null && idleTurnEnd(campaignId, change.prev);
    if (ended) await rageTurnEnd(io, campaignId, ended, change.prev!, idle);

    const begun = await fiveE(campaignId, characterOf(campaignId, change.next));
    if (!begun) return;
    const auto = await clockWritesSheets(campaignId);
    for (const { name, amount } of turnStartHealing(begun.sheet)) {
      const done = auto && (await changeCharacterHitPoints(io, campaignId, begun.id, amount));
      if (done && done.dead) continue;
      await say(io, campaignId, begun, name, `heals ${amount}${done ? '' : ' (apply it by hand)'}`);
    }
    // A state the DM keeps hidden counts for nothing here: the owner is told what the feature gives.
    const temp = bestFeatureTempHp(begun.sheet, 'turnStart', rollOneDie, await effectsOn(campaignId, { targetCharacterId: begun.id, targetTokenId: null }, false));
    if (temp) {
      const got = auto ? await grantCharacterTemporaryHp(io, campaignId, begun.id, temp.amount) : null;
      await say(io, campaignId, begun, temp.name, got
        ? `gains ${temp.amount} temporary hit points${got.kept ? `, and keeps the ${got.temp} it has, which is more` : ''}`
        : `gains ${temp.amount} temporary hit points (apply it by hand)`);
    }
  });
}

/** A combat has begun: each character's features that say something at its start. */
export async function onFeatureCombatStart(io: Server, campaignId: string): Promise<void> {
  await bestEffort('features.combatStart', async () => {
    for (const { characterId } of getCombatState(campaignId).combatants) {
      const character = await fiveE(campaignId, characterId);
      if (!character) continue;
      for (const { name, text } of combatStartPrompts(character.sheet)) await say(io, campaignId, character, name, text);
    }
  });
}

/**
 * A fight begins or ends: half a Flurry of Blows the sheet noted itself (`riderUses`: real dice, damage by hand) ends with it.
 * `combatants` left out: a rest the DM passed, for every character of the campaign.
 */
export async function dropFlurryMarks(campaignId: string, combatants?: ReadonlyArray<{ characterId?: string | null }>): Promise<void> {
  await bestEffort('features.flurryMarks', async () => {
    for (const { characterId } of combatants ?? (await prisma.character.findMany({ where: { campaignId }, select: { id: true } })).map(({ id }) => ({ characterId: id }))) {
      if (!characterId) continue;
      const updated = await prisma.$transaction(async (tx) => {
        if ((await holdCharacter(tx, characterId))?.campaignId !== campaignId) return null;
        const fresh = await tx.character.findUniqueOrThrow({ where: { id: characterId } });
        if (fresh.gameSystem !== 'FIFTH_EDITION') return null;
        const data = sheetAsRead(fresh.gameSystem, fresh.data) as { riderUses?: Array<{ name: string }> };
        const kept = (data.riderUses ?? []).filter((u) => u.name !== 'Flurry of Blows');
        if (kept.length === (data.riderUses?.length ?? 0)) return null;
        return tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...data, riderUses: kept }) } });
      });
      if (updated) await emitCharacterUpdated(campaignId, updated, { characterId: updated.id, tokensChanged: false });
    }
  });
}

/** A character has rolled initiative: its features give points back to what is empty. */
export async function onFeatureInitiative(io: Server, campaignId: string, characterId: string | null | undefined): Promise<void> {
  await bestEffort('features.initiative', async () => {
    const found = await fiveE(campaignId, characterId);
    if (!found || regainAtInitiative(found.sheet).regained.length === 0) return;
    const auto = await clockWritesSheets(campaignId);
    const outcome = await prisma.$transaction(async (tx) => {
      // Read afresh under the row's lock, so a spend at the same moment is not undone.
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${found.id} FOR UPDATE`;
      const fresh = await tx.character.findUnique({ where: { id: found.id } });
      if (!fresh) return null;
      const { data, regained } = regainAtInitiative(sheetAsRead(fresh.gameSystem, fresh.data));
      if (!auto || regained.length === 0) return { regained, updated: null };
      return { regained, updated: await tx.character.update({ where: { id: found.id }, data: { data: toJson(data) } }) };
    });
    if (!outcome) return;
    if (outcome.updated) await emitCharacterUpdated(campaignId, outcome.updated, { characterId: found.id, tokensChanged: false });
    for (const { name, feature, amount } of outcome.regained) {
      await say(io, campaignId, found, name, `gives back ${amount} to ${feature}${outcome.updated ? '' : ' (apply it by hand)'}`);
    }
  });
}
