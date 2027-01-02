// Added for Mistwarden on 2026-12-27.
/**
 * What a feature's teleport asks before services/teleport.ts moves: `token.teleport` with `feature`, the place of the teleport
 * among the feature's own (rules/effects/teleport.ts).
 *
 * - The range, the action and the price are the sheet's, never the request's. By the sheet's owner or the GM.
 * - A player is refused without a use or without the action; the GM is told and goes on.
 * - With Action Surge (`surge`): in a counted fight only on a turn the surge was taken, once for it. Outside one, at will.
 */

import type { Server } from 'socket.io';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { prisma } from '../config/database';
import { collectSheetFeatures } from '../utils/featureEntries';
import { spendRefusal, takeNamedCost } from '../utils/featureSpend';
import { costPayerNames, totalLevel } from '../utils/rules/fifthEdition';
import { noteSpent } from './turnEvents';
import { featureTeleportsOf } from '../utils/rules/effects/teleport';
import type { FeatureTeleport } from '../utils/rules/effects/model';
import { sheetAsRead } from '../legacy/sheetConversion';
import { emitCharacterUpdated } from '../websocket/utils';
import { economyOf, getState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { slotClaim, takeClaim } from './combatCosts';
import { applyEffect, campaignEffectsMode } from './effects';
import { featureUser } from './featureHeal';
import { NotPaid } from './featureSave';
import { resendInitiativeState } from './initiative';
import { afterUse } from './moments';
import { campaignSettings, changeEconomy, modeOf, type EconomyActor } from './turnEconomy';
import { formOf } from './transform';

const NO_SURGE = 'This teleport goes with Action Surge, once for each';

/** What was taken of the turn: the warnings, and how to give it back. */
type Taken = { ok: true; warnings: string[]; undo: () => Promise<void> } | { ok: false; error: string };

export interface TeleportUse {
  name: string;
  teleport: FeatureTeleport;
  /** Takes the action, or the surge's one teleport, of the turn: in one step with the check. */
  take: (requestId: string | undefined) => Promise<Taken>;
  /** Spends the use in the move's own transaction. Throws NotPaid for a player with nothing left. */
  pay: (tx: Prisma.TransactionClient) => Promise<void>;
  /** After the move: the sheet sent, the effect on the user put on. */
  done: () => Promise<void>;
  /** What the asker is told: filled by all the steps above. */
  warnings: string[];
}

export async function featureTeleport(io: Server, actor: EconomyActor, token: Token, name: string, index: number): Promise<TeleportUse | { error: string }> {
  const { campaignId, userId, role } = actor;
  const gm = role === 'GM';
  const nobody = { error: `${name} teleports nobody` };
  const characterId = token.characterId;
  if (!characterId) return nobody;
  const refused = await spendRefusal(actor, characterId, 'features');
  if (refused) return { error: refused.error };
  const character = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
  const sheet = sheetAsRead(character.gameSystem, character.data);
  const entry = collectSheetFeatures(sheet).find((f) => f.name === name);
  const teleport = entry && featureTeleportsOf(sheet, entry)[index];
  if (!entry || !teleport) return nobody;
  if (formOf(sheet)?.mind === 'form') return { error: 'A creature in that form does not have its own features' };
  const cost = teleport.cost ?? (entry.uses ? { from: entry.name } : undefined);

  const warnings: string[] = [];
  let written: Awaited<ReturnType<typeof prisma.character.findUniqueOrThrow>> | undefined;
  const take = async (requestId: string | undefined): Promise<Taken> => {
    const user = await featureUser(actor, characterId);
    if (!user.ok) return user;
    const told = [...user.warnings];
    const settings = await campaignSettings(campaignId);
    const fight = getState(campaignId);
    const combatant = fight.active ? fight.combatants.find((c) => c.tokenId === token.id) : undefined;
    const undos: Array<() => unknown> = [];
    if (teleport.surge && combatant && modeOf(settings.automation, 'standardActions') !== 'manual') {
      const e = economyOf(combatant);
      if (fight.currentTokenId === token.id && e.surged && !e.surgeStep) {
        changeEconomy(campaignId, token.id, (now) => ({ ...now, surgeStep: true }));
        undos.push(() => changeEconomy(campaignId, token.id, ({ surgeStep: _step, ...now }) => now));
      } else if (!gm && modeOf(settings.automation, 'standardActions') === 'auto') return { ok: false, error: NO_SURGE };
      else told.push(NO_SURGE);
    }
    const claim = teleport.action && slotClaim(role, character.gameSystem, settings, teleport.action, undefined);
    if (claim) {
      // Prefixed: the client's own id may be that of an earlier act, which undoing this one would give back.
      const turn = takeClaim(campaignId, token.id, requestId ? `teleport:${requestId}` : randomUUID(), claim);
      if (!turn.ok) {
        for (const undo of undos) undo();
        return turn;
      }
      told.push(...turn.warnings);
      if (turn.undo) undos.push(turn.undo);
    }
    warnings.push(...told);
    if (undos.length > 0) await resendInitiativeState(io, campaignId);
    return {
      ok: true,
      warnings: told,
      undo: async () => {
        for (const undo of undos) undo();
        if (undos.length > 0) await resendInitiativeState(io, campaignId);
      },
    };
  };

  const pay = async (tx: Prisma.TransactionClient): Promise<void> => {
    if (!cost) return;
    const spent = await takeNamedCost(tx, characterId, cost);
    if (spent.ok) written = spent.character;
    else if (gm) warnings.push(spent.error);
    else throw new NotPaid(spent.error);
  };

  const done = async (): Promise<void> => {
    if (written) await emitCharacterUpdated(campaignId, written, { characterId, userId, tokensChanged: false });
    // Points spent as part of the action may open a bonus attack (services/turnEvents.ts).
    if (written && cost && teleport.action === 'action') await noteSpent(io, campaignId, token, costPayerNames(cost));
    afterUse(io, campaignId, { characterId }, [entry.name], { secret: token.visible === false });
    const { after } = teleport;
    if (!after || totalLevel(sheet) < (after.level ?? 1)) return;
    const label = entry.name.slice(0, 100);
    if ((await campaignEffectsMode(campaignId)) === 'manual') { warnings.push(`${label}: put its effect on by hand`); return; }
    const put = await applyEffect(io, { campaignId, userId, role: 'GM' }, {
      targets: [{ characterId }], sourceCharacterId: characterId, clockTokenId: token.id,
      effect: { name: label, source: { kind: 'feature', name: label }, modifiers: after.modifiers, duration: { rounds: 1 }, tone: 'beneficial', ...(after.once && { once: after.once }), ...(after.turnEnd && { hooks: [{ at: 'turnEnd', of: 'target', action: { end: true } }] }) },
    });
    if (!put.ok) warnings.push(`${label}: its effect could not be put on: ${put.error}`);
  };

  return { name: entry.name, teleport, take, pay, done, warnings };
}
