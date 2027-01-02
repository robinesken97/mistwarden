// Added for Mistwarden on 2027-01-02.
// ============================================
// Siege weapons (services/siege.ts) and hits on doors and wall pieces
// (services/structures.ts): siege.step, siege.undo, wall.damage,
// wall.dismiss, wall.attack, wall.attack.damage.
//
// Each answers through its acknowledgement: `{ ok: true, ... }` or
// `{ ok: false, error }`.
// ============================================

import { Server } from 'socket.io';
import type { ZodType } from 'zod';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { canRollDice } from '../../services/permissions';
import type { CombatMember, CombatOutcomeOf } from '../../services/combatEvents';
import { stepSiege, undoSiege } from '../../services/siege';
import { attackWall, dealWallDamage, dismissStrike, typedStrikeDamage } from '../../services/structures';
import { SiegeStepSchema, SiegeUndoSchema } from '../../validators/siege';
import { WallAttackDamageSchema, WallAttackSchema, WallDamageSchema, WallDismissSchema } from '../../validators/walls';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling, type CeilingEvent } from '../shared';

export function registerSiegeHandlers(io: Server, socket: AuthenticatedSocket): void {
  async function handle<T>(event: CeilingEvent, schema: ZodType<T>, data: unknown, ackArg: unknown, run: (member: CombatMember, data: T) => Promise<CombatOutcomeOf<object>>): Promise<void> {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, event, ack)) return;
      if (!canRollDice(socket.role)) return refuse('Spectators cannot act in a fight');
      const parsed = schema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That request is not valid');
      const outcome = await run({ campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ...outcome });
    } catch (error) {
      logger.error(`${event} failed`, { err: error });
      refuse('That did not work. Try again.');
    }
  }

  /** SIEGE.STEP — the next step of a siege weapon, by a creature beside it: load, aim, or fire at a target (SiegeStepSchema). */
  socket.on('siege.step', (data: unknown, ack?: unknown) => handle('siege.step', SiegeStepSchema, data, ack, (member, d) => stepSiege(io, member, d)));

  /** SIEGE.UNDO — the weapon's last step taken back: the DM any, a player their own that is no shot (SiegeUndoSchema). */
  socket.on('siege.undo', (data: unknown, ack?: unknown) => handle('siege.undo', SiegeUndoSchema, data, ack, (member, d) => undoSiege(io, member, d)));

  /** WALL.DAMAGE — the DM damages a door or a wall piece with hit points, or puts on a hit that waits for them (WallDamageSchema). */
  socket.on('wall.damage', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can damage a wall by hand'); return; }
    void handle('wall.damage', WallDamageSchema, data, ack, (member, d) => dealWallDamage(io, member, d));
  });

  /** WALL.DISMISS — the DM lets a hit go that waits for them: nothing of it lands (WallDismissSchema). */
  socket.on('wall.dismiss', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can let that hit go'); return; }
    void handle('wall.dismiss', WallDismissSchema, data, ack, async (member, d) => dismissStrike(member, d));
  });

  /** WALL.ATTACK — a creature attacks a door or a wall piece with hit points (WallAttackSchema). */
  socket.on('wall.attack', (data: unknown, ack?: unknown) => handle('wall.attack', WallAttackSchema, data, ack, (member, d) => attackWall(io, member, d)));

  /** WALL.ATTACK.DAMAGE — what the damage dice of such a hit showed, its d20 typed before (WallAttackDamageSchema). */
  socket.on('wall.attack.damage', (data: unknown, ack?: unknown) => handle('wall.attack.damage', WallAttackDamageSchema, data, ack, (member, d) => typedStrikeDamage(io, member, d)));
}
