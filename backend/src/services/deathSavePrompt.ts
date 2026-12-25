// Added for Mistwarden on 2026-12-12.
/**
 * The turn prompt for a death saving throw: when the turn passes to a
 * combatant whose token is bound to a 5E character at 0 hit points, neither
 * dead nor stable, `deathSave.prompt { characterId, tokenId, round }` goes
 * to that character's owner's sockets and to the GM's. No other player is
 * told.
 *
 * Only for a token the owner is sent: on the map the table is showing, and
 * kept for them by the role filter (visible, on their plane). For a token
 * hidden from its owner nobody is prompted, the GM included, so nothing
 * about a hidden combatant goes out. Sent in every `deathSaves` mode: in
 * `manual` the roll is still made and logged, and the player marks the pips.
 * The roll itself is `deathSave.roll` (websocket/handlers/characters.ts).
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { readTokens } from '../utils/prisma-json';
import { filterTokensByRole, getSpiritVisibility } from '../utils/spirit-layer';
import { makesDeathSave as sheetMakesDeathSave, type DeathSaves } from '../utils/rules/hitPoints';
import { deathSaveRolledNow, dropDeathSaveOwed, getState as getCombatState, oweDeathSave } from '../websocket/initiativeState';
import { bestEffort, campaignSockets, onCharacterUpdated, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';

export interface DeathSavePrompt {
  characterId: string;
  tokenId: string;
  round: number;
}

/** `beside`: the owner is sent the token beside their character's id; not where its name is hidden and somebody else, or nobody, controls it (utils/tokenMask.ts tokenSentTo). */
interface FoundPrompt { prompt: DeathSavePrompt; ownerId: string; beside: boolean }

/** Whether a stored 5E sheet makes a death save: at 0 hit points, neither dead (three failures, exhaustion 6) nor stable. */
export function makesDeathSave(sheet: unknown): boolean {
  const s = sheet as { hp?: { current?: unknown; maximum?: unknown }; deathSaves?: DeathSaves; exhaustionLevel?: unknown } | null;
  // Exhaustion 6 is death: no death save is asked for.
  return sheetMakesDeathSave(s?.hp, s?.deathSaves, s?.exhaustionLevel);
}

/** The prompt for the combatant whose turn it is now, and who gets it; null when there is none to send. */
async function promptForTurn(campaignId: string): Promise<FoundPrompt | null> {
  const state = getCombatState(campaignId);
  if (!state.active || !state.currentTokenId) return null;
  const entry = state.combatants.find((c) => c.tokenId === state.currentTokenId);
  if (!entry) return null;

  const [map, campaign] = await Promise.all([
    prisma.map.findUnique({ where: { id: entry.mapId }, select: { campaignId: true, tokens: true } }),
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }),
  ]);
  if (!map || map.campaignId !== campaignId || !campaign || campaign.currentMapId !== entry.mapId) return null;
  const token = readTokens(map.tokens).find((t) => t.id === entry.tokenId);
  if (!token?.characterId) return null;

  // Only a character of this campaign, as rollInitiative reads it.
  const character = await prisma.character.findFirst({
    where: { id: token.characterId, campaignId },
    select: { id: true, userId: true, gameSystem: true, data: true },
  });
  if (!character || character.gameSystem !== 'FIFTH_EDITION' || !makesDeathSave(character.data)) return null;

  const owner = await prisma.campaignMembership.findFirst({ where: { campaignId, userId: character.userId }, select: { role: true } });
  if (!owner || owner.role === 'SPECTATOR') return null;
  if (owner.role !== 'GM') {
    const spiritVisible = await getSpiritVisibility(campaignId, character.userId);
    if (filterTokensByRole([token], owner.role, spiritVisible, character.userId).length === 0) return null;
  }
  return { prompt: { characterId: character.id, tokenId: token.id, round: state.round }, ownerId: character.userId, beside: token.nameHidden !== true || token.controlledBy === character.userId };
}

/**
 * Send the death save prompt for the turn just begun, if it calls for one.
 * After a turn change has been made and sent; a failure here is logged and
 * the change stands. A prompt overtaken by a later turn change is dropped.
 * `passed`: the turn ends at once (the GM's Next Round passes it over), so
 * the save is owed after it (initiativeState.ts oweDeathSave) and the prompt
 * still goes out.
 */
export async function promptDeathSave(io: Server, campaignId: string, passed = false): Promise<void> {
  await bestEffort('deathSave.prompt', async () => {
    const found = await promptForTurn(campaignId);
    if (!found) return;
    const now = getCombatState(campaignId);
    if (now.currentTokenId !== found.prompt.tokenId || now.round !== found.prompt.round) return;
    // The order brought a turn of this round back whose save is made: neither asked nor owed again.
    if (deathSaveRolledNow(campaignId)) return;
    if (passed) oweDeathSave(campaignId, found.prompt.characterId);
    for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
      const { role, userId } = s as unknown as AuthenticatedFields;
      const { tokenId, ...unlinked } = found.prompt;
      if (role === 'GM' || userId === found.ownerId) s.emit('deathSave.prompt', role === 'GM' || found.beside ? { ...unlinked, tokenId } : unlinked);
    }
  });
}

let unhook: (() => void) | null = null;

/** A creature healed, stable or dead owes no death save any more (a later drop asks its own). Once per process; the order is sent again by services/movement.ts. */
export function registerDeathSaveHooks(): void {
  if (unhook) return;
  unhook = onCharacterUpdated(({ campaignId, characterId, data }) => {
    if (!makesDeathSave(data)) dropDeathSaveOwed(campaignId, characterId);
  });
}
