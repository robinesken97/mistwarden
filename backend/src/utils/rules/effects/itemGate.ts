// Added for Mistwarden on 2027-01-01. Duplicated directory: see model.ts.
/**
 * An item only some can use: an `itemGate` among the effects of its inventory row (model.ts) names classes, a level or attunement.
 * Whoever does not meet it has none of the item's own effects (evaluate.ts itemEffects), and casts nothing from it (services/itemUse.ts);
 * the weapon or the armor itself is used as any other. A thief's Use Magic Device ignores classes and levels (SRD 5.1).
 */

import { sheetClassLevels } from '../fifthEdition';
import { hasFeature } from './castingOptions';
import { sheetTotalLevel } from './formula';
import { readEffects, type Modifier } from './model';

type ItemGate = Extract<Modifier, { kind: 'itemGate' }>;
const gatesOf = (row: Record<string, unknown>): ItemGate[] => (readEffects(row.effects) ?? []).flatMap((e) => (e.off ? [] : e.modifiers.filter((m): m is ItemGate => m.kind === 'itemGate')));
const orList = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`);

/** Why this sheet cannot use the item in `row`, in words ("Ember Rod is for a Wizard"), or null where it can. */
export function gateRefusal(sheet: unknown, row: object): string | null {
  const item = row as Record<string, unknown>;
  const gates = gatesOf(item);
  if (gates.length === 0) return null;
  const name = typeof item.name === 'string' ? item.name : 'The item';
  if (gates.some((g) => g.attuned) && item.attuned !== true) return `${name} needs attunement`;
  if (hasFeature(sheet, 'Use Magic Device')) return null;
  const classes = sheetClassLevels(sheet);
  for (const { classes: named, level } of gates) {
    if (named) {
      const wanted = named.map((n) => n.trim().toLowerCase());
      const has = classes.some((c) => wanted.includes(c.name.trim().toLowerCase()) && c.level >= (level ?? 0));
      if (!has) return `${name} is for a ${orList(named)}${level ? ` of level ${level} or higher` : ''}`;
    } else if (level && sheetTotalLevel(sheet) < level) return `${name} needs level ${level}`;
  }
  return null;
}
