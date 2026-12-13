// Added for Mistwarden on 2026-12-13.
/**
 * What a character's features do as the turn passes (utils/rules/effects/turn.ts),
 * run beside the effect rows' own turn hooks (services/effectClock.ts):
 *
 * - at a turn's start, hit points back (Survivor);
 * - at a turn's end, the hint that a rage ends unless it was kept up (Persistent Rage ends the hint);
 * - where a combat starts, a line for a feature that gives an extra turn (Thief's Reflexes);
 * - where a character rolls initiative, points back to an empty pool or count of uses (Superior Inspiration, Perfect Self).
 *
 * Only the campaign's `effectClock` setting `auto` changes a sheet; any other
 * says what to do by hand. Said to the GM and the character's owner as
 * `effect.hook { text }`, as a turn hook of an effect is. Never throws: the
 * turn or the roll is already made.
 */

import type { Server } from 'socket.io';
import type { Character } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { sheetAsRead } from '../legacy/sheetConversion';
import { combatStartPrompts, rageEndHint, regainAtInitiative, turnStartHealing } from '../utils/rules/effects/turn';
import { getState as getCombatState } from '../websocket/initiativeState';
import { changeCharacterHitPoints } from '../websocket/handlers/characters';
import { bestEffort, campaignSockets, emitCharacterUpdated, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';

/** Whether the campaign lets the clock change sheets: its `effectClock` setting is `auto`, as a missing one is. */
async function writesSheets(campaignId: string): Promise<boolean> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true } });
  const mode = (campaign?.automation as { effectClock?: unknown } | null | undefined)?.effectClock;
  return mode === undefined || mode === 'auto';
}

/** The campaign's 5E character, with the sheet as it reads now, or null. */
async function fiveE(campaignId: string, characterId: string | null | undefined): Promise<(Character & { sheet: unknown }) | null> {
  const found = characterId ? await prisma.character.findFirst({ where: { id: characterId, campaignId } }) : null;
  return found?.gameSystem === 'FIFTH_EDITION' ? { ...found, sheet: sheetAsRead(found.gameSystem, found.data) } : null;
}

/** Says `text` to the GM and the character's owner. */
async function say(io: Server, campaignId: string, character: Character, text: string): Promise<void> {
  const payload = { effect: '', text, characterId: character.id };
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    const { role, userId } = s as unknown as AuthenticatedFields;
    if (role === 'GM' || (role !== 'SPECTATOR' && userId === character.userId)) s.emit('effect.hook', payload);
  }
}

const characterOf = (campaignId: string, tokenId: string | null): string | null | undefined =>
  tokenId ? getCombatState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.characterId : null;

/** A turn has passed: the turn that ended says its rage hint, the one that begins takes its hit points. */
export async function onFeatureTurn(io: Server, campaignId: string, change: { prev: string | null; next: string | null }): Promise<void> {
  await bestEffort('features.turn', async () => {
    const ended = await fiveE(campaignId, characterOf(campaignId, change.prev));
    const hint = ended && rageEndHint(ended.sheet);
    if (ended && hint) await say(io, campaignId, ended, `${ended.name}: ${hint}`);

    const begun = await fiveE(campaignId, characterOf(campaignId, change.next));
    if (!begun) return;
    const auto = await writesSheets(campaignId);
    for (const { name, amount } of turnStartHealing(begun.sheet)) {
      const done = auto && (await changeCharacterHitPoints(io, campaignId, begun.id, amount));
      await say(io, campaignId, begun, `${begun.name}: ${name} heals ${amount}${done ? '' : ' (apply it by hand)'}`);
    }
  });
}

/** A combat has begun: each character's features that say something at its start. */
export async function onFeatureCombatStart(io: Server, campaignId: string): Promise<void> {
  await bestEffort('features.combatStart', async () => {
    for (const { characterId } of getCombatState(campaignId).combatants) {
      const character = await fiveE(campaignId, characterId);
      if (!character) continue;
      for (const { name, text } of combatStartPrompts(character.sheet)) await say(io, campaignId, character, `${character.name}: ${name}: ${text}`);
    }
  });
}

/** A character has rolled initiative: its features give points back to what is empty. */
export async function onFeatureInitiative(io: Server, campaignId: string, characterId: string | null | undefined): Promise<void> {
  await bestEffort('features.initiative', async () => {
    const found = await fiveE(campaignId, characterId);
    if (!found || regainAtInitiative(found.sheet).regained.length === 0) return;
    const auto = await writesSheets(campaignId);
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
      await say(io, campaignId, found, `${found.name}: ${name} gives back ${amount} to ${feature}${outcome.updated ? '' : ' (apply it by hand)'}`);
    }
  });
}
