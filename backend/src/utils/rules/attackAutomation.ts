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

import { readFormHp } from '../characterHp';
import { deriveAttacks, isHeavy, srdWeaponByName } from './effects/attacks';
import { collectModifiers, type SourcedModifier } from './effects/evaluate';
import type { Effect } from './effects/model';
import { fifthEditionOtherSpeeds, type RollModeReason } from './fifthEdition';
import { autoCritReason, speciesSize, targetContext, type AttackerWeapon, type ContextEffect, type ContextMap, type ContextToken } from './targetContext';
import { baseWeaponName } from './worldRules';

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

/** Whether an attack roll hit: a natural 20 or 1 (`face`) decides, else the total against `targetAc`; unknown without an AC, but for a total of 0 or less, which hits nothing (an attack that misses by itself is logged as 0). */
export function attackOutcome(total: number, face: 20 | 1 | null, targetAc: number | null): AttackOutcome {
  if (face === 20) return 'hit';
  if (face === 1 || total <= 0) return 'miss';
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
 * Why the attack the character just made is a critical hit if it hits, or null: an attack on the creature selected
 * on the map (the target the Armor Class is read from too) that is paralyzed or unconscious, from within 5 feet
 * (rules/targetContext.ts autoCritReason). The attacker is the character's token on the token layer.
 */
export function tableAutoCrit(table: CritTable, characterId: string): string | null {
  if (!table.map || !table.selectedTokenId) return null;
  const target = table.tokens.find((t) => t.id === table.selectedTokenId);
  const attacker = table.tokens.find((t) => t.characterId === characterId && (t.layer ?? 'token') === 'token');
  if (!target || !attacker || target.id === attacker.id || target.characterId === characterId) return null;
  const ctx = targetContext(attacker, target, { ...table.map, tokens: table.tokens }, table.effects);
  return autoCritReason(ctx);
}

/** SRD 5.1, Freedom of Movement: "being underwater imposes no penalties on the target's movement or attacks". */
const FREE_UNDER_WATER = 'freedom of movement';

/**
 * The weapon the attack `name` of this sheet is made with, as water reads it (targetContext.ts AttackSurroundings), or null
 * for a spell's attack and for a character under Freedom of Movement: water does nothing to either. `applied` are the table's effects on the character: one may give a swimming speed. An attack row
 * worked out from an inventory row is that row's weapon, else the one its own name holds.
 */
export function attackerWeapon(sheet: unknown, name: string, applied: readonly Effect[] = []): AttackerWeapon | null {
  const named = (as: string) => (row: { name?: unknown }) => typeof row.name === 'string' && row.name.trim().toLowerCase() === as.trim().toLowerCase();
  const data = (sheet ?? {}) as { attacks?: unknown; inventory?: unknown; activeEffects?: unknown; hp?: { form?: unknown } | null };
  const rows = (value: unknown) => (Array.isArray(value) ? value : []).filter((r): r is Record<string, unknown> => !!r && typeof r === 'object');
  if ([...applied, ...rows(data.activeEffects)].some(named(FREE_UNDER_WATER))) return null;
  const mods = collectModifiers({ sheet, applied });
  const derived = deriveAttacks(sheet, mods).find(named(name));
  if (derived?.spellAttack) return null;
  const from = (derived ?? rows(data.attacks).find(named(name)))?.derivedFrom as { inventoryIndex?: unknown } | undefined;
  const item = Array.isArray(data.inventory) && typeof from?.inventoryIndex === 'number' ? (data.inventory[from.inventoryIndex] as { name?: unknown } | undefined) : undefined;
  const swim = fifthEditionOtherSpeeds(sheet, undefined, mods).find((s) => s.kind === 'swim')?.feet ?? 0;
  return {
    name: baseWeaponName(typeof item?.name === 'string' ? item.name : name),
    // A form's speeds are its stat block's, which the sheet does not hold.
    swimSpeedFt: swim === 0 && readFormHp(data.hp?.form) ? null : swim,
  };
}

/** Why a Small creature has disadvantage with a heavy weapon (SRD 5.1, Heavy). It tells the creature's size: said to its roller and the DM, never in a roll's text. */
export const HEAVY_FOR_SMALL = 'Heavy weapon for a Small creature';

/**
 * The disadvantage of the attack `name` of this sheet where a Small character makes it with a heavy weapon, or null. The
 * weapon is the row's, worked out or stored, else the SRD's of that name. In a form the size is the form's, which the sheet
 * does not hold: null.
 */
export function heavyReason(sheet: unknown, name: string, mods: readonly SourcedModifier[]): RollModeReason | null {
  const data = (sheet ?? {}) as { race?: unknown; attacks?: unknown; hp?: { form?: unknown } | null };
  if (speciesSize(data.race) !== 'Small' || readFormHp(data.hp?.form)) return null;
  const key = name.trim().toLowerCase();
  const rows = [...deriveAttacks(sheet, mods), ...(Array.isArray(data.attacks) ? data.attacks : [])] as Array<{ name?: unknown; properties?: unknown; spellAttack?: unknown } | null>;
  const row = rows.find((r) => typeof r?.name === 'string' && r.name.trim().toLowerCase() === key);
  if (row?.spellAttack) return null;
  const properties = Array.isArray(row?.properties) && row.properties.length > 0 ? row.properties.filter((p): p is string => typeof p === 'string') : srdWeaponByName(name)?.properties;
  return isHeavy(properties) ? { label: HEAVY_FOR_SMALL, effect: 'dis' } : null;
}
