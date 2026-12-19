// Added for Mistwarden on 2026-12-14.
/**
 * The campaign's Attack and damage rule (Campaign.automation.attackDamage) on
 * the sheet: what happens once a weapon attack's roll is seen. Pure.
 *
 * - `auto`: a hit rolls the attack's damage at once, the riders that are on
 *   with it (AttacksList damageLine); where the sheet cannot tell a hit, the
 *   damage is offered as `suggest` does.
 * - `suggest`: the damage is offered under the attack, a line with the tile.
 * - `manual`: the damage line only shows, as it always does.
 *
 * A hit is what the SRD says: a natural 20 always hits, a natural 1 always
 * misses, otherwise the total against the target's Armor Class. The client
 * knows that only where it holds the selected token's stat block (the GM's);
 * a player's target is unknown and offered.
 * shortcut: a character's Armor Class is not on the attacker's client, so an attack on a character is never a known hit; read it once the target context carries the AC.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — it exists in
 *   backend/src/utils/rules/attackAutomation.ts
 *   frontend/src/utils/rules/attackAutomation.ts
 * byte for byte. backend/src/__tests__/keepInStep.test.ts compares the two.
 * ---------------------------------------------------------------------------
 */

import { autoCritReason, targetContext, type ContextEffect, type ContextMap, type ContextToken } from './targetContext';

/** A campaign automation rule's mode (the client's types/librarySources.ts AutomationMode). */
export type AutomationMode = 'auto' | 'suggest' | 'manual';

export type AttackOutcome = 'hit' | 'miss' | 'unknown';
/** What follows a weapon attack's roll: its damage rolled, offered, or nothing. */
export type AfterAttack = 'roll' | 'offer' | 'none';

/** Campaign.automation.attackDamage; `suggest` where the campaign never set it (the Rules tab's default) and for a sheet without a campaign. */
export const attackDamageMode = (automation: unknown): AutomationMode => {
  const mode = (automation as { attackDamage?: unknown } | null | undefined)?.attackDamage;
  return mode === 'auto' || mode === 'manual' || mode === 'suggest' ? mode : 'suggest';
};

/** Whether an attack roll hit: a natural 20 or 1 (`face`) decides, else the total against `targetAc`; unknown without an AC. */
export function attackOutcome(total: number, face: 20 | 1 | null, targetAc: number | null): AttackOutcome {
  if (face === 20) return 'hit';
  if (face === 1) return 'miss';
  if (targetAc === null || !Number.isFinite(targetAc)) return 'unknown';
  return total >= targetAc ? 'hit' : 'miss';
}

/** What the rule does after this outcome: auto rolls a known hit and offers an unknown one, suggest offers, manual and a miss do nothing. */
export function afterAttack(mode: AutomationMode, outcome: AttackOutcome): AfterAttack {
  if (mode === 'manual' || outcome === 'miss') return 'none';
  return mode === 'auto' && outcome === 'hit' ? 'roll' : 'offer';
}

/** What the table holds that an automatic critical hit reads: the tokens sent, the one selected, the table's effects, the map on screen. */
export interface CritTable {
  tokens: readonly ContextToken[];
  selectedTokenId: string | null;
  effects: readonly ContextEffect[];
  map: Omit<ContextMap, 'tokens'> | null;
}

/**
 * Why the attack the character just made is a critical hit if it hits, or null: a melee attack on the creature selected
 * on the map (the target the Armor Class is read from too) that is paralyzed or unconscious, from within 5 feet
 * (rules/targetContext.ts autoCritReason). The attacker is the character's token on the token layer.
 */
export function tableAutoCrit(table: CritTable, characterId: string, melee: boolean): string | null {
  if (!melee || !table.map || !table.selectedTokenId) return null;
  const target = table.tokens.find((t) => t.id === table.selectedTokenId);
  const attacker = table.tokens.find((t) => t.characterId === characterId && (t.layer ?? 'token') === 'token');
  if (!target || !attacker || target.id === attacker.id || target.characterId === characterId) return null;
  const ctx = targetContext(attacker, target, { ...table.map, tokens: table.tokens }, table.effects);
  return autoCritReason(ctx, melee);
}
