// Added for Mistwarden on 2026-12-26.
/**
 * A state that ends as its holder is `idle` (rules/effects/model.ts STATE_ENDS; SRD 5.1, Rage: "if your turn ends and you haven't
 * attacked a hostile creature since your last turn or taken damage since then"). `stirred` is told of each attack and each hit in a
 * fight, `idleTurnEnd` asks as the turn ends (services/featureTurn.ts). Whom an attack was made at is not weighed: its player knows.
 *
 * The server knows only what it was told of: with real dice, or damage by hand, an attack may never reach it. So the state ends by
 * itself only where the turn is known to be idle (`knownIdle`); else it is said. That dice are rolled on screen takes evidence: an
 * attack roll of this creature on screen in this fight (`attackMade`), and in the whole fight nothing typed, nothing of its turn
 * marked by hand, and no device of its player that says it rolls real dice (`byHand`). All of it is stored with the fight and
 * sent to nobody.
 */

import { attackDamageMode } from '../utils/rules/attackAutomation';
import { extractCharacterHp } from '../utils/characterHp';
import { getState, setQuietly, type CombatState, type TurnEconomy } from '../websocket/initiativeState';
import { modeOf, type CampaignSettings } from './turnEconomy';

type Slot = 'action' | 'bonus';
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

function diceAre(campaignId: string, who: Who, word: 'screen' | 'hand'): void {
  const state = getState(campaignId);
  if (!state.active) return;
  const news = tokensOf(state, who).filter((id) => state.dice?.[id] !== 'hand' && state.dice?.[id] !== word);
  if (news.length > 0) setQuietly(campaignId, { dice: { ...state.dice, ...Object.fromEntries(news.map((id) => [id, word])) } });
}

/** Something of this creature was rolled or marked by hand: for the rest of the fight the server may not know of its attacks. */
export const byHand = (campaignId: string, who: Who): void => diceAre(campaignId, who, 'hand');

/** Whether this creature's dice are known to be thrown at the table: the campaign's are, or something of it was typed or said to be in this fight. */
export const throwsByHand = (campaignId: string, who: Who, { dice }: CampaignSettings['automation']): boolean => {
  const state = getState(campaignId);
  return dice === 'table' || tokensOf(state, who).some((id) => state.dice?.[id] === 'hand');
};

/** An attack of this creature, with the dice the server rolls for it: a bare number was rolled at the table. */
export function attackMade(campaignId: string, who: Who, expression: string): void {
  stirred(campaignId, who);
  // A die added to the attack and rolled alone (Bardic Inspiration's 1d8) says nothing of where its d20 is rolled.
  if (/d20/i.test(expression)) diceAre(campaignId, who, 'screen');
  else if (!/d\d/i.test(expression)) diceAre(campaignId, who, 'hand');
}

/** A standard action took this slot: it went on something that is no attack. */
export function spentElsewhere(campaignId: string, tokenId: string, slot: Slot): void {
  const state = getState(campaignId);
  if (!state.active || state.elsewhere?.[tokenId]?.includes(slot)) return;
  setQuietly(campaignId, { elsewhere: { ...state.elsewhere, [tokenId]: [...(state.elsewhere?.[tokenId] ?? []), slot] } });
}

/** The turn of `tokenId` has ended: what is known of it. What it did starts anew, where its dice are rolled stays for the fight. */
export function idleTurnEnd(campaignId: string, tokenId: string): { idle: boolean; onScreen: boolean; elsewhere: Slot[] } {
  const { stirred: marks = [], dice = {}, elsewhere = {} } = getState(campaignId);
  const outcome = { idle: !marks.includes(tokenId), onScreen: dice[tokenId] === 'screen', elsewhere: elsewhere[tokenId] ?? [] };
  if (!outcome.idle || outcome.elsewhere.length > 0) {
    const { [tokenId]: _over, ...others } = elsewhere;
    setQuietly(campaignId, { stirred: marks.filter((id) => id !== tokenId), elsewhere: others });
  }
  return outcome;
}

/** Whether an idle turn is known to be one: every attack would have come through the server, and what the turn spent went on something else. `own`: the effects on its holder, as starting a state is no sign of a turn that is done. */
export function knownIdle({ automation }: Pick<CampaignSettings, 'automation'>, { onScreen, elsewhere, by, spent, own }: { onScreen: boolean; elsewhere: readonly Slot[]; by?: PassedBy; spent?: TurnEconomy; own: readonly string[] }): boolean {
  if (!by || !onScreen || automation.dice === 'table' || attackDamageMode(automation) === 'manual' || modeOf(automation, 'standardActions') === 'manual') return false;
  const acts = spent?.counted ?? [];
  const went = (slot: Slot) => spent?.[slot] === true && elsewhere.includes(slot);
  // Marked with nothing the server knows of behind it: it may have been the attack.
  if (spent?.action && !went('action') && !acts.some((a) => a.took === 'action' || a.took === 'attack')) return false;
  if (spent?.bonus && !went('bonus') && !acts.some((a) => a.took === 'bonus')) return false;
  return by === 'player' || went('action') || went('bonus') || acts.some((a) => (a.took === 'action' || a.took === 'bonus') && !own.includes(a.id));
}

/** Whether hit points set or saved by hand fell: the character's own, a form's while it lasts, or the temporary ones. */
export function hitPointsFell(before: unknown, after: unknown): boolean {
  const [was, is] = [before, after].map((sheet) => extractCharacterHp('FIFTH_EDITION', (sheet ?? null) as Record<string, unknown> | null));
  if (!was || !is) return false;
  return is.current < was.current || is.temp < was.temp || (!!was.form && !!is.form && is.form.current < was.form.current);
}
