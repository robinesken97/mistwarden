// Added for Mistwarden on 2026-12-15 (equipment slots).
/**
 * What changing equipment costs in a fight: the campaign's five house
 * settings (Campaign.rules), read with their defaults, and the cost of one
 * change. House rules, not part of an edition: SRD 5.1 has a free object
 * interaction per turn, drawing or stowing a weapon with it, and an action to
 * don or doff a shield; the table may loosen or tighten that.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — it exists in
 *   backend/src/utils/rules/equipCosts.ts
 *   frontend/src/utils/rules/equipCosts.ts
 * byte for byte. backend/src/utils/rules/__tests__/equipCosts.test.ts
 * compares the two. The server marks the cost (services/turnEconomy.ts
 * equipItem), the equipment menu says it beforehand.
 * ---------------------------------------------------------------------------
 */

/** What a change takes from the creature's turn. */
export type EquipSlotCost = 'none' | 'bonus' | 'action';
/** Which kind of change: a held weapon, a shield, another worn item, or armor. */
export type EquipChange = 'weapon' | 'shield' | 'worn' | 'armor';
/** What one change costs now: `free` is one of the turn's free weapon changes. */
export type EquipCost = 'free' | EquipSlotCost;

export interface EquipRules {
  equipCostWeapon: EquipSlotCost;
  equipCostShield: EquipSlotCost;
  equipCostWorn: EquipSlotCost;
  /** Weapon changes a turn that cost nothing, before `equipCostWeapon` applies. */
  freeWeaponChanges: 0 | 1 | 2;
  /** Armor may be changed in a fight, at the cost of an action; off, armor is not meant to change in a fight. */
  armorInCombat: boolean;
}

export const EQUIP_RULE_DEFAULTS: Readonly<EquipRules> = {
  equipCostWeapon: 'action', equipCostShield: 'action', equipCostWorn: 'action', freeWeaponChanges: 1, armorInCombat: false,
};
export const EQUIP_RULE_KEYS = Object.keys(EQUIP_RULE_DEFAULTS) as readonly (keyof EquipRules)[];

const COSTS: readonly unknown[] = ['none', 'bonus', 'action'];

/** The stored rules read with the defaults: a value that is no choice counts as left out. */
export function equipRulesOf(stored: unknown): EquipRules {
  const map = stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const out: EquipRules = { ...EQUIP_RULE_DEFAULTS };
  for (const key of ['equipCostWeapon', 'equipCostShield', 'equipCostWorn'] as const) if (COSTS.includes(map[key])) out[key] = map[key] as EquipSlotCost;
  if (map.freeWeaponChanges === 0 || map.freeWeaponChanges === 1 || map.freeWeaponChanges === 2) out.freeWeaponChanges = map.freeWeaponChanges;
  if (typeof map.armorInCombat === 'boolean') out.armorInCombat = map.armorInCombat;
  return out;
}

export const ARMOR_WARNING = 'Armor takes minutes to change, not part of a turn';

/**
 * The cost of one change, with `changesSoFar` free weapon changes already
 * made this turn (TurnEconomy.weaponChanges). A weapon change with a free
 * one left is `free`, whatever its setting says, unless that setting is
 * `none` (then nothing is spent and nothing counted). Armor off in a fight
 * costs nothing and says why.
 */
export function equipCost(rules: EquipRules, change: EquipChange, changesSoFar: number): { cost: EquipCost; warning?: string } {
  if (change === 'armor') return rules.armorInCombat ? { cost: 'action' } : { cost: 'none', warning: ARMOR_WARNING };
  if (change === 'shield') return { cost: rules.equipCostShield };
  if (change === 'worn') return { cost: rules.equipCostWorn };
  if (rules.equipCostWeapon !== 'none' && changesSoFar < rules.freeWeaponChanges) return { cost: 'free' };
  return { cost: rules.equipCostWeapon };
}
