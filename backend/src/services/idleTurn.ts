// Added for Mistwarden on 2026-12-26.
/**
 * A state that ends as its holder is `idle` (rules/effects/model.ts STATE_ENDS; SRD 5.1, Rage: "if your turn ends and you haven't
 * attacked a hostile creature since your last turn or taken damage since then"). `stirred` is told of each attack and each hit in a
 * fight, `idleTurnEnd` asks as the turn ends (services/featureTurn.ts).
 *
 * The server knows only what it was told of, so the state ends by itself only where `automation.effectClock` is `auto`; else it is
 * said. The marks are stored with the fight and sent to nobody.
 */

import { getState, setQuietly } from '../websocket/initiativeState';

/** This creature has attacked an enemy or taken damage: kept until its next turn ends. In a fight only. */
export function stirred(campaignId: string, who: { characterId?: string | null; tokenId?: string | null }): void {
  const state = getState(campaignId);
  if (!state.active) return;
  const ids = state.combatants.filter((c) => (!!who.tokenId && c.tokenId === who.tokenId) || (!!who.characterId && c.characterId === who.characterId)).map((c) => c.tokenId);
  const news = ids.filter((id) => !state.stirred?.includes(id));
  if (news.length > 0) setQuietly(campaignId, { stirred: [...(state.stirred ?? []), ...news] });
}

/** The turn of `tokenId` has ended: whether it was idle since its last one. The count starts anew. */
export function idleTurnEnd(campaignId: string, tokenId: string): boolean {
  const { stirred: marks = [] } = getState(campaignId);
  if (!marks.includes(tokenId)) return true;
  setQuietly(campaignId, { stirred: marks.filter((id) => id !== tokenId) });
  return false;
}
