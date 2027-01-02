// Added for Mistwarden on 2027-01-02. Duplicated directory: see model.ts.
/**
 * A zone that suppresses magic (SRD 5.1, Antimagic Field). Each creature in it has an effect of the table with `knack: noMagic`
 * (backend services/areaZones.ts), and while it has, what magic gives it does not count: the spells on it, and its magic items.
 * Nothing stored changes, so it all counts again as the creature leaves. Their time runs on.
 */

import type { Effect } from './model';

/** The spell's name: an area cast from it, or one the DM labels so. */
export const ANTIMAGIC_SPELL = 'antimagic field';

/** What a mundane item puts on a creature, by the item's name. Any other item's effect is taken as magical. */
const MUNDANE: ReadonlySet<string> = new Set(['net', 'oil', 'antitoxin', "alchemist's fire", "climber's kit", "healer's kit"]);
const POISONED_BY = /\bpoison\b|\bvenom\b/i;

const of = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** Whether an effect on a creature is magic's: a spell's, or a magic item's. */
export const isMagicEffect = ({ source }: Pick<Effect, 'source'>): boolean =>
  source.kind === 'spell' || (source.kind === 'item' && !MUNDANE.has(source.name.trim().toLowerCase()) && !POISONED_BY.test(source.name));

/** Whether these effects hold a creature where no magic works. */
export const inAntimagic = (applied: ReadonlyArray<Pick<Effect, 'modifiers' | 'off'>> | undefined): boolean =>
  !!applied?.some((e) => !e.off && e.modifiers.some((m) => m.kind === 'knack' && m.does === 'noMagic'));

/** Whether an inventory row is a magic item that the zone suppresses, as it does all but an artifact: it has a rarity, a bonus, asks for attunement, or carries effects or another's magic. */
export function isMagicRow(raw: unknown): boolean {
  const row = of(raw);
  const number = (value: unknown) => typeof value === 'number' && value !== 0;
  const name = typeof row.name === 'string' ? row.name.trim() : '';
  if (MUNDANE.has(name.toLowerCase()) || row.rarity === 'artifact') return false;
  return (typeof row.rarity === 'string' && row.rarity !== '') || row.requiresAttunement === true || number(row.bonus) || number(row.libraryBonus) || number(of(row.armor).bonus)
    || !!row.imbued || (Array.isArray(row.effects) && row.effects.length > 0) || /(?:^|\s|\()\+\d/.test(name);
}

/** A magic item as the plain one it then is: its bonuses gone, the "+1" of its name too. */
export function plainRow(raw: unknown): Record<string, unknown> {
  const row = of(raw);
  if (!isMagicRow(row)) return row;
  return {
    ...row, bonus: 0, acBonus: 0, effectsOff: true, ...(row.armor !== undefined && { armor: { ...of(row.armor), bonus: 0 } }),
    ...(typeof row.name === 'string' && { name: row.name.replace(/^\s*\+\d\s+/, '').replace(/,?\s*\(?\+\d\)?\s*$/, '') }),
  };
}
