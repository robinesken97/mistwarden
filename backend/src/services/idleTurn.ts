// Added for Mistwarden on 2026-12-26.
/**
 * A state that ends as its holder is `idle` (rules/effects/model.ts STATE_ENDS; SRD 5.1, Rage: "if your turn ends and you haven't
 * attacked a hostile creature since your last turn or taken damage since then"). `stirred` is told of each attack and each hit in a
 * fight, `idleTurnEnd` asks as the turn ends (services/featureTurn.ts). Whom an attack was made at is not weighed: its player knows.
 *
 * The server knows only what it was told of: with real dice, or damage by hand, an attack may never reach it. So the state ends by
 * itself only where the turn is known to be idle (`knownIdle`); else it is said. `diceSaid` keeps the player's word on where they
 * roll: "on screen" holds for the turn, "by hand" for the fight, whichever of their devices says it. All of it is stored with the
 * fight and sent to nobody.
 */

import { attackDamageMode } from '../utils/rules/attackAutomation';
import { extractCharacterHp } from '../utils/characterHp';
import { getState, setQuietly, type CombatState, type TurnEconomy } from '../websocket/initiativeState';
import { modeOf, type CampaignSettings } from './turnEconomy';

export type DiceWord = 'screen' | 'hand';
/** Who passed the turn: its own player with End turn, or the DM with Next. Absent for Next round, a surprised creature's turn and a creature taken out of the order. */
export type PassedBy = 'player' | 'dm';

type Who = { characterId?: string | null; tokenId?: string | null };
const tokensOf = (state: CombatState, who: Who): string[] =>
  state.combatants.filter((c) => (!!who.tokenId && c.tokenId === who.tokenId) || (!!who.characterId && c.characterId === who.characterId)).map((c) => c.tokenId);

/** This creature has made an attack or taken damage: kept until its next turn ends. In a fight only. */
export function stirred(campaignId: string, who: Who): void {
  const state = getState(campaignId);
  if (!state.active) return;
  const news = tokensOf(state, who).filter((id) => !state.stirred?.includes(id));
  if (news.length > 0) setQuietly(campaignId, { stirred: [...(state.stirred ?? []), ...news] });
}

/** Where the player of this creature rolls, by the device that just asked for something. */
export function diceSaid(campaignId: string, who: Who, word: DiceWord | undefined): void {
  const state = getState(campaignId);
  if (!state.active || !word) return;
  const news = tokensOf(state, who).filter((id) => state.dice?.[id] !== 'hand' && state.dice?.[id] !== word);
  if (news.length > 0) setQuietly(campaignId, { dice: { ...state.dice, ...Object.fromEntries(news.map((id) => [id, word])) } });
}

/** The turn of `tokenId` has ended: whether nothing was told of since its last one, and whether its player rolled on screen. Both start anew. */
export function idleTurnEnd(campaignId: string, tokenId: string): { idle: boolean; onScreen: boolean } {
  const { stirred: marks = [], dice = {} } = getState(campaignId);
  const outcome = { idle: !marks.includes(tokenId), onScreen: dice[tokenId] === 'screen' };
  if (!outcome.idle || outcome.onScreen) {
    setQuietly(campaignId, { stirred: marks.filter((id) => id !== tokenId), dice: Object.fromEntries(Object.entries(dice).filter(([id, word]) => id !== tokenId || word === 'hand')) });
  }
  return outcome;
}

/** Whether an idle turn is known to be one: every attack would have come through the server, and what the turn spent went on something else. `own`: the effects on its holder, as starting a state is no sign of a turn that is done. */
export function knownIdle({ automation }: Pick<CampaignSettings, 'automation'>, { onScreen, by, spent, own }: { onScreen: boolean; by?: PassedBy; spent?: TurnEconomy; own: readonly string[] }): boolean {
  if (!by || !onScreen || automation.dice === 'table' || attackDamageMode(automation) === 'manual' || modeOf(automation, 'standardActions') === 'manual') return false;
  const acts = spent?.counted ?? [];
  const moves = spent?.taken?.filter((t) => t.spent) ?? [];
  const onAction = acts.some((a) => a.took === 'action' || a.took === 'attack') || moves.some((t) => !t.bonus);
  const onBonus = acts.some((a) => a.took === 'bonus') || moves.some((t) => t.bonus);
  // Marked with nothing the server knows of behind it: it may have been the attack.
  if ((spent?.action && !onAction) || (spent?.bonus && !onBonus)) return false;
  return by === 'player' || moves.length > 0 || acts.some((a) => (a.took === 'action' || a.took === 'bonus') && !own.includes(a.id));
}

/** Whether hit points set or saved by hand fell: the character's own, a form's while it lasts, or the temporary ones. */
export function hitPointsFell(before: unknown, after: unknown): boolean {
  const [was, is] = [before, after].map((sheet) => extractCharacterHp('FIFTH_EDITION', (sheet ?? null) as Record<string, unknown> | null));
  if (!was || !is) return false;
  return is.current < was.current || is.temp < was.temp || (!!was.form && !!is.form && is.form.current < was.form.current);
}
