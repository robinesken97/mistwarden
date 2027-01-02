// Added for Mistwarden on 2026-12-25.
// ============================================
// Features the server works out when they are used: feature.heal
// (services/featureHeal.ts), feature.chance (services/featureChance.ts) and
// feature.use (services/featureUse.ts).
//
// Answered through its acknowledgement: `{ ok: true, ... }` or
// `{ ok: false, error, ask? }`, `ask` where the player may go on with `anyway`.
// ============================================

import { Server } from 'socket.io';
import type { Character } from '@prisma/client';
import type { ZodType } from 'zod';
import { prisma } from '../../config/database';
import { characterInCampaign } from '../../utils/characterCampaign';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { chanceByFeature } from '../../services/featureChance';
import { healByFeature, type HealMember } from '../../services/featureHeal';
import { useFeature } from '../../services/featureUse';
import { FeatureUseSchema } from '../../validators/featureUse';
import { FeatureChanceSchema, FeatureHealSchema } from '../../validators/featureHeal';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling, type CeilingEvent } from '../shared';
import { playsSheet } from '../../utils/standIns';

export function registerFeatureHealHandlers(io: Server, socket: AuthenticatedSocket): void {
  /** One use of a feature of a character: who may, then `run`, its answer sent back. `only`: the refusal for a character of another game. */
  async function use<T extends { characterId: string }>(event: CeilingEvent, schema: ZodType<T>, data: unknown, ackArg: unknown, only: string, run: (member: HealMember, character: Character, data: T) => Promise<{ ok: true } | { ok: false; error: string }>): Promise<void> {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, event, ack)) return;
      if (socket.role === 'SPECTATOR') return refuse('Spectators cannot change a character');
      const parsed = schema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That request is not valid');
      const character = await prisma.character.findUnique({ where: { id: parsed.data.characterId } });
      // One answer for a character that is not there, one of another table and one of another player.
      if (!character || !(await characterInCampaign(character, socket.campaignId)) || (!playsSheet(socket.userId, character) && socket.role !== 'GM')) return refuse('You can use the features of your own character only');
      if (character.gameSystem !== 'FIFTH_EDITION') return refuse(only);
      const outcome = await run({ campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, character, parsed.data);
      if (!outcome.ok) return ack ? ack(outcome) : refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error(`${event} failed`, { err: error });
      refuse('That did not work. Try again.');
    }
  }

  /** FEATURE.HEAL — use a feature that heals (Lay on Hands, Preserve Life, Second Wind, Wholeness of Body) on the character or creatures it is sent (FeatureHealSchema); its points or use and its action are spent and the healing given at once; answered with what was spent and, where the sender may know it, what each creature gained. */
  socket.on('feature.heal', (data: unknown, ack?: unknown) => {
    // The first refusal, read here too: the inventory reads who may send an event from its own handler.
    if (socket.role === 'SPECTATOR') { refuseRequest(socket, ackFrom(ack), 'Spectators cannot change a character'); return; }
    void use('feature.heal', FeatureHealSchema, data, ack, 'Features heal this way on a 5E character only', (member, character, d) => healByFeature(io, member, character, d));
  });

  /** FEATURE.CHANCE — use a feature that works by chance (Divine Intervention: percentile dice at or below the cleric level) (FeatureChanceSchema); the server rolls, spends the use and its action, and after a success holds the feature back for its days; answered with `success`, `rolled` and `atMost`. */
  socket.on('feature.chance', (data: unknown, ack?: unknown) => {
    if (socket.role === 'SPECTATOR') { refuseRequest(socket, ackFrom(ack), 'Spectators cannot change a character'); return; }
    void use('feature.chance', FeatureChanceSchema, data, ack, 'Only a 5E character has such a feature', (member, character, d) => chanceByFeature(io, member, character, d));
  });

  /** FEATURE.USE — use a feature whose effect says what it does, by `do`: `trade` points or uses for a spell slot, or a slot for them, `spend` so many points of a price that is chosen, `order` an ally to act at once, `place` its aura or area at a point, `study` a creature's defenses (`shown`), `make` an item, `rollAhead` its dice and `spendAhead` one of them on another's roll (FeatureUseSchema); its price and its action are spent with what it does, and nothing takes a use back: the DM puts it right on the sheet; `spend`, `place` and `rollAhead` take `typed`, what real dice showed, and `rollAhead` with `ask` only answers the dice as `expression`; answered with `{ ok: true }` and what that use tells. */
  socket.on('feature.use', (data: unknown, ack?: unknown) => {
    if (socket.role === 'SPECTATOR') { refuseRequest(socket, ackFrom(ack), 'Spectators cannot change a character'); return; }
    void use('feature.use', FeatureUseSchema, data, ack, 'Only a 5E character has such a feature', (member, character, d) => useFeature(io, member, character, d));
  });
}
