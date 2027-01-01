// Added for Mistwarden on 2027-01-01.
/**
 * The two properties the house rule `firearms` reads off a weapon's row, and what it counts on it. Pure.
 *
 * - "Reload (6)": after six shots the weapon is reloaded, with an action or a bonus action.
 * - "Spray fire": ten pieces of ammunition sprayed into a 10-foot cube in place of one shot.
 */

import type { UseRow } from './rules/itemUse';

export const SPRAY_SHOTS = 10;
export const SPRAY_DC = 15;
export const SPRAY_FEET = 10;

const words = (row: { properties?: unknown } | null | undefined): string[] =>
  (Array.isArray(row?.properties) ? row.properties.filter((p): p is string => typeof p === 'string') : []);

/** How many shots the weapon takes before it is reloaded; null for one that says nothing. */
export function reloadSize(row: { properties?: unknown } | null | undefined): number | null {
  for (const property of words(row)) {
    const size = /^\s*reload\s*\(?\s*(\d{1,3})\b/i.exec(property)?.[1];
    if (size && Number(size) > 0) return Number(size);
  }
  return null;
}

export const spraysFire = (row: { properties?: unknown } | null | undefined): boolean => words(row).some((p) => /^\s*spray(?:\s+fire)?\s*$/i.test(p));

export const shotsFired = (row: { shotsFired?: unknown } | null | undefined): number =>
  (typeof row?.shotsFired === 'number' && row.shotsFired > 0 ? Math.floor(row.shotsFired) : 0);

/** The inventory row an attack of the sheet is made with, by the row it was worked out from or by name (rules/itemUse.ts ammoWeapon). */
export function weaponRowOf(sheet: unknown, attack: string): number | null {
  const data = (sheet ?? {}) as { inventory?: unknown; attacks?: unknown };
  const inventory = (Array.isArray(data.inventory) ? data.inventory : []) as Array<UseRow | null>;
  const name = attack.trim().toLowerCase();
  const stored = ((Array.isArray(data.attacks) ? data.attacks : []) as Array<{ name?: unknown; derivedFrom?: { inventoryIndex?: unknown } } | null>)
    .find((a) => typeof a?.name === 'string' && a.name.trim().toLowerCase() === name);
  const from = stored?.derivedFrom?.inventoryIndex;
  if (typeof from === 'number' && inventory[from]) return from;
  const at = inventory.findIndex((r) => {
    const own = typeof r?.name === 'string' ? r.name.trim().toLowerCase() : '';
    return !!own && (own === name || name.startsWith(`${own} (`));
  });
  return at < 0 ? null : at;
}

/** The inventory with `shots` more (or, below 0, fewer) fired from the row. */
export const countShots = (inventory: readonly UseRow[], at: number, shots: number): UseRow[] =>
  inventory.map((row, i) => (i === at ? { ...row, shotsFired: Math.max(0, shotsFired(row) + shots) } : row));
