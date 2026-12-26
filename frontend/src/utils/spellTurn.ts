// Added for Mistwarden on 2026-12-14.
/**
 * The spells a character cast on its turn, and the warning a further cast gets
 * (SRD 5.1, Casting a Spell: Bonus Action; the campaign's `rules.oneSlotPerTurn`):
 *
 * - A bonus-action spell cast this turn: the other spell of the turn can only
 *   be a cantrip with a casting time of 1 action. A reaction spell is never
 *   held back. Always, as the 2014 rules have it.
 * - One slot per turn (the toggle, on in the 2024 preset): a second spell cast
 *   with a slot in the turn.
 *
 * Only a warning: the cast goes through, the table decides. Counted only on
 * the character's own turn in a fight (castTurnKey); out of one, nothing is
 * kept. Held in this module, per character, for the turn it was cast in.
 * shortcut: kept in the browser that cast them, so a reload or a cast from another device forgets the turn's casts; move it to the turn economy if that matters.
 */

import type { CombatState } from '@/types';

/** How long a spell takes to cast, as the sheet's casting time reads (SpellcastingBlock spellCost); null unknown. */
export type CastCost = 'action' | 'bonus' | 'reaction' | null;

/** One cast: its spell's level (0 a cantrip), whether a slot was spent on it, and its casting time. */
export interface TurnCast { level: number; slot: boolean; cost: CastCost }

/** The warning `next` gets after the casts `before` of the same turn, or null. */
export function spellTurnWarning(before: readonly TurnCast[], next: TurnCast, oneSlotPerTurn: boolean): string | null {
  if (oneSlotPerTurn && next.slot && before.some((c) => c.slot)) return 'Cast anyway. One spell slot per turn: a slot was already spent on a spell this turn.';
  if (next.cost === 'reaction') return null;
  const bonusBefore = before.some((c) => c.cost === 'bonus');
  const leveledActionBefore = before.some((c) => c.cost !== 'bonus' && c.cost !== 'reaction' && c.level > 0);
  if ((next.cost === 'bonus' && leveledActionBefore) || (next.cost !== 'bonus' && next.level > 0 && bonusBefore)) {
    return 'Cast anyway. A bonus-action spell is cast this turn: the other spell can only be a cantrip with a casting time of 1 action';
  }
  return null;
}

/** The turn the character's casts count in: its own turn in an active fight ("round:token"), else null. */
export function castTurnKey(combat: Pick<CombatState, 'active' | 'round' | 'currentTokenId' | 'combatants'>, characterId: string): string | null {
  if (!combat.active || !combat.currentTokenId) return null;
  const acting = combat.combatants.find((c) => c.tokenId === combat.currentTokenId);
  return acting?.characterId === characterId ? `${combat.round}:${combat.currentTokenId}` : null;
}

const casts = new Map<string, { turn: string; list: TurnCast[] }>();

/** The casts of this turn (castTurnKey), oldest first. */
export function castsThisTurn(characterId: string, turn: string | null): TurnCast[] {
  const held = casts.get(characterId);
  return turn && held?.turn === turn ? held.list : [];
}

/** Count a cast in its turn; a cast in another turn starts the list again. */
export function noteCast(characterId: string, turn: string | null, cast: TurnCast): void {
  if (!turn) return;
  casts.set(characterId, { turn, list: [...castsThisTurn(characterId, turn), cast] });
}

/** For tests: forget every turn's casts. */
export const forgetCasts = (): void => { casts.clear(); dispelCasts.clear(); };

/**
 * Dispel Magic cast from the spell list, its slot spent there: the effect row's Dispel within DISPEL_CAST_MS
 * is that same cast, so the server spends nothing more (`slotSpent`). One charge per cast, whichever way it starts.
 * shortcut: held in this browser like the turn's casts; a Dispel pressed on another device spends again.
 */
export const DISPEL_CAST_MS = 60_000;
/** The spell whose cast from the list the effect row's Dispel takes over, and that the sheet needs for Dispel at all (ActiveEffects). */
export const DISPEL_MAGIC = 'Dispel Magic';
const dispelCasts = new Map<string, { level: number; at: number }>();

/** Note a Dispel Magic the sheet cast with a slot of `level`. */
export function noteDispelCast(characterId: string, level: number): void {
  dispelCasts.set(characterId, { level, at: Date.now() });
}

/** The slot level of the character's Dispel Magic cast from the list that no Dispel has used yet, or null. */
export function dispelCastLeft(characterId: string): number | null {
  const cast = dispelCasts.get(characterId);
  return cast && Date.now() - cast.at <= DISPEL_CAST_MS ? cast.level : null;
}

/** The noted cast is used by a Dispel. */
export const forgetDispelCast = (characterId: string): void => { dispelCasts.delete(characterId); };
