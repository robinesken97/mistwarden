// Added for Mistwarden on 2026-12-14.
/**
 * Surprise in a fight (SRD 5.1, Combat: Surprise; the campaign's `rules.surprise`
 * 2014-skip-turn, its default). The DM marks a combatant surprised
 * (`economy.set` `surprised`, services/turnEconomy.ts markSurprised).
 *
 * - Its first turn: said to the DM and the creature's player as a turn prompt
 *   (`effect.hook`, as a feature's turn line is): no move, no action, no
 *   reaction this turn. `economy.use` and `contest.start` refuse it.
 * - Its reactions: none until that turn ends (services/reactions.ts).
 * - That turn's end takes the mark off (clearSurpriseAfterTurn, nextTurn).
 *
 * Never throws: the turn has already passed.
 */

import type { Server } from 'socket.io';
import { getState, setState } from '../websocket/initiativeState';
import { bestEffort } from '../websocket/utils';
import { collectModifiers, switchableStates } from '../utils/rules/effects/evaluate';
import { tokenDisplayName, UNKNOWN_CREATURE } from '../utils/tokenDisplayName';
import { campaignSettings, emitToTokenPeople, mapTokens, surpriseSkipsTurn, tokenSheet } from './turnEconomy';

/** The line a surprised combatant's turn says, and the button that ends it: the DM's or the player's own. */
const surprisedText = (name: string) => `${name} is surprised: no move, no action and no reaction this turn.`;

/** The turn of `prevTokenId` has ended: its surprise is over. Changes the stored state; true where it took a mark off. */
export function clearSurpriseAfterTurn(campaignId: string, prevTokenId: string | null): boolean {
  if (!prevTokenId) return false;
  const state = getState(campaignId);
  const entry = state.combatants.find((c) => c.tokenId === prevTokenId);
  if (!entry?.surprised) return false;
  delete entry.surprised;
  setState(campaignId, state);
  return true;
}

/** The acting combatant's turn has begun: a surprised one is told it skips it. */
export async function promptSurprise(io: Server, campaignId: string): Promise<void> {
  await bestEffort('surprise.prompt', async () => {
    const state = getState(campaignId);
    const entry = state.active ? state.combatants.find((c) => c.tokenId === state.currentTokenId) : undefined;
    if (!entry?.surprised) return;
    if (!surpriseSkipsTurn((await campaignSettings(campaignId)).rules)) return;
    const token = (await mapTokens(campaignId, entry.mapId))?.tokens.find((t) => t.id === entry.tokenId);
    // What ends it, where a feature of its own does (services/featureStates.ts).
    const sheet = token && (await tokenSheet(campaignId, token));
    const wakes = sheet ? collectModifiers({ sheet }).flatMap(({ source, modifier: m }) => (m.kind === 'actSurprised' ? [`${source.name}: use ${switchableStates(sheet).find((s) => s.key === m.state)?.name ?? m.state} first, then it can act.`] : [])) : [];
    // The DM and who plays the token read its name whole, also one kept from the others (utils/tokenMask.ts).
    const name = token ? tokenDisplayName(token) : UNKNOWN_CREATURE;
    await emitToTokenPeople(io, campaignId, [token], 'effect.hook', (role: string) => ({
      effect: 'Surprised', text: [surprisedText(name), ...wakes, `Press ${role === 'GM' ? 'Next turn' : 'End turn'} when you are ready to go on.`].join(' '), tokenId: entry.tokenId, ...(entry.characterId && { characterId: entry.characterId }),
    }));
  });
}
