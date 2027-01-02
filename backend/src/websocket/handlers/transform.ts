// Added for Mistwarden on 2026-12-18.
// ============================================
// A character's form (services/transform.ts): character.form.start,
// character.form.revert, character.form.view, character.form.options. Each answers through its
// acknowledgement; the service holds the rules of who may.
// ============================================

import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { FormCharacterSchema, FormOptionsSchema, FormStartSchema } from '../../validators/transform';
import { formOptions, revertForm, startForm, viewForm, type FormMember } from '../../services/transform';
import { castFormOptions, startCastForm } from '../../services/castForms';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling } from '../shared';

export function registerTransformHandlers(io: Server, socket: AuthenticatedSocket): void {
  const member = (): FormMember => ({ campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role });

  /**
   * CHARACTER.FORM.START: the character takes a creature's shape from the Creature Library, by a feature use or a spell; the character's owner or the GM, never a spectator.
   * Takes `{ characterId, creatureId, source }`, `source` `{ kind: 'feature' }` (a use of the sheet's transforming
   * feature, Wild Shape) or `{ kind: 'spell', name, casterCharacterId? }` (Polymorph, True Polymorph; the GM's word alone).
   * Or takes `{ cast: { eventId, tokenId }, creatureId }`: what a cast at the table (`awaitsForm` of its event) makes of that
   * target, by the GM or whoever controls the caster; answered `{ ok: true }`.
   * Answered `{ ok: true, form, view, warning? }` or `{ ok: false, error }`.
   */
  socket.on('character.form.start', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId || !socket.userId) return refuse('Not authenticated to a campaign');
      if (socket.role === 'SPECTATOR') return refuse('A spectator cannot change a character');
      if (!withinCeiling(socket, 'character.form.start', ack)) return;
      const parsed = FormStartSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That is no form to take');
      const outcome = 'cast' in parsed.data ? await startCastForm(io, member(), parsed.data.cast, parsed.data.creatureId) : await startForm(io, member(), parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error('character.form.start failed', { err: error });
      refuse('Failed to take the form');
    }
  });

  /** CHARACTER.FORM.REVERT: back to the character's own shape; of a feature the character's owner or the GM, of a spell the GM or whoever runs its caster, never a spectator. Takes `{ characterId }`, answered `{ ok: true, warning? }` or `{ ok: false, error }`. */
  socket.on('character.form.revert', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId || !socket.userId) return refuse('Not authenticated to a campaign');
      if (socket.role === 'SPECTATOR') return refuse('A spectator cannot change a character');
      if (!withinCeiling(socket, 'character.form.revert', ack)) return;
      const parsed = FormCharacterSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Name the character');
      const outcome = await revertForm(io, member(), parsed.data.characterId);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error('character.form.revert failed', { err: error });
      refuse('Failed to revert the form');
    }
  });

  /** CHARACTER.FORM.VIEW: the form and its values over the sheet; whoever reads the sheet whole (services/sheetHp.ts sheetReadRule). Takes `{ characterId }`, answered `{ ok: true, form, view, remainingRounds }`. */
  socket.on('character.form.view', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId || !socket.userId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'character.form.view', ack)) return;
      const parsed = FormCharacterSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Name the character');
      const outcome = await viewForm(member(), parsed.data.characterId);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error('character.form.view failed', { err: error });
      refuse('Failed to read the form');
    }
  });

  /**
   * CHARACTER.FORM.OPTIONS: the creatures the character's transforming feature allows now; the character's owner or the GM, never a spectator.
   * Takes `{ characterId }`, answered `{ ok: true, options, limit: { maxCr, types, noSpeeds } }`, each `{ id, name, challengeRating, creatureType, speed }`, or `{ ok: false, error }`.
   * Or takes `{ cast: { eventId, tokenId } }` of a cast that waits for its form: whoever may choose it; `limit` without `maxCr` to who does not read the target's sheet.
   */
  socket.on('character.form.options', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId || !socket.userId) return refuse('Not authenticated to a campaign');
      if (socket.role === 'SPECTATOR') return refuse('A spectator cannot change a character');
      if (!withinCeiling(socket, 'character.form.options', ack)) return;
      const parsed = FormOptionsSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Name the character');
      const outcome = 'cast' in parsed.data ? await castFormOptions(io, member(), parsed.data.cast) : await formOptions(member(), parsed.data.characterId);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error('character.form.options failed', { err: error });
      refuse('Failed to list the forms');
    }
  });
}
