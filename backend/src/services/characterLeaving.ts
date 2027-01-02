// Added for Mistwarden on 2026-12-26.
/**
 * What a character set in motion ends when it goes: unassigned, moved to another campaign, deleted, or its player left the
 * campaign, was removed from it or deleted their account. One way for all of them.
 *
 * - In the transaction that takes it out (endEffectsLeaving, or services/effects.ts endEffectsOfCharacter): the effects on
 *   it, those it cast (a hold, a grapple) and those its concentration held, and what passing time counted for it (TimeClock).
 * - Once that has committed (effectsLeft): the conditions and the control those gave go back, the concentration of another
 *   caster ends with the last effect it held, the map areas its own concentration held end, the creatures it had summoned
 *   go as with any broken concentration (services/summons.ts), a spell it readied or was casting is lost, and the reaction
 *   cards of its tokens go on as Skip, so no event waits for a creature nobody plays.
 *
 * Its tokens and its place in the order stay, the DM's from then on. What it summoned without concentration (Animate Dead)
 * stays until its clock runs out.
 *
 * A member made a spectator ends nothing: the character stays in the campaign, and the DM may act for it, end what it cast
 * and answer its cards, as for any creature whose player cannot act (services/permissions.ts canControlToken).
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { readTokens } from '../utils/prisma-json';
import { bestEffort, getSocketInstance } from '../websocket/utils';
import { endAreas } from './areaZones';
import { clearEffectConditions, endEffectsOfCharacter, resendEffects, type EndedRow } from './effects';
import { loseHeldSpells } from './heldSpells';
import { skipCardsOf } from './reactions';
import { syncStandIns } from './standIn';
import { summonsAfterCharacter } from './summons';

/** What ended with one character, for effectsLeft once the transaction has committed. */
export interface LeftEffects { campaignId: string; characterId: string; ended: EndedRow[] }

/** End the effects of every character `where` names that is in a campaign, inside the transaction that takes them out of it. */
export async function endEffectsLeaving(tx: Prisma.TransactionClient, where: Prisma.CharacterWhereInput): Promise<LeftEffects[]> {
  const left: LeftEffects[] = [];
  for (const { id: characterId, campaignId } of await tx.character.findMany({ where, select: { id: true, campaignId: true }, orderBy: { id: 'asc' } })) {
    if (!campaignId) continue;
    const ended: EndedRow[] = [];
    await endEffectsOfCharacter(characterId, campaignId, tx, ended);
    // `stable:<id>`, `light:<id>:<gear>` and `save:<id>:<affliction>` (services/timePassing.ts), `potion:<id>` (services/potions.ts).
    await tx.timeClock.deleteMany({ where: { campaignId, OR: [{ key: { endsWith: `:${characterId}` } }, { key: { contains: `:${characterId}:` } }] } });
    left.push({ campaignId, characterId, ended });
  }
  return left;
}

/** What follows once they are out, at the table left behind (the head of this file). Never throws: the change it follows stands. */
export async function effectsLeft(left: readonly LeftEffects[]): Promise<void> {
  for (const { campaignId, characterId, ended } of left) {
    await syncStandIns(campaignId);
    try {
      const io = getSocketInstance();
      // Whether anything ended or not: sent only then, it would tell the players of an effect the DM hides.
      await resendEffects(campaignId, io);
      await clearEffectConditions(ended);
      await bestEffort('character left: areas', async () => {
        const areas = await prisma.mapArea.findMany({ where: { concentrationOf: characterId, map: { campaignId } } });
        if (areas.length > 0) await endAreas(io, campaignId, areas);
      });
      await summonsAfterCharacter(campaignId, characterId);
      await loseHeldSpells(campaignId, characterId);
      await bestEffort('character left: cards', async () => {
        const maps = await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } });
        await skipCardsOf(io, campaignId, new Set(maps.flatMap((m) => readTokens(m.tokens)).filter((t) => t.characterId === characterId).map((t) => t.id)));
      });
    } catch (err) {
      logger.warn('what a character set in motion was not ended with it', { err, campaignId, characterId });
    }
  }
}
