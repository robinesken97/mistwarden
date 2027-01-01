// Added for Mistwarden on 2027-01-01.
/** An injury poison read off an item's text as it is imported (services/itemMarkdown.ts); what it does is rules/effects/poisons.ts. */

import { DICE_SIDES, EFFECT_CONDITIONS, type Effect } from './rules/effects/model';
import { poisonEffect } from './rules/effects/poisons';

const ROUNDS: Record<string, number> = { round: 1, minute: 10, hour: 600 };

/**
 * An injury poison read off an item's text, as a book prints one: "(injury)" or "injury poison", a Constitution save with its DC,
 * and what a failed one does. Null for any other text, and for one with no DC: nothing is guessed.
 */
export function readInjuryPoison(name: string, text: string): Effect | null {
  const plain = text.replace(/[*_]/g, '').replace(/\s+/g, ' ');
  if (!/\binjury\b/i.test(`${name} ${plain}`) || !/\bpoison\b|\bvenom\b/i.test(`${name} ${plain}`)) return null;
  const save = /\bDC (\d{1,2}) Constitution sav/i.exec(plain);
  const dc = save ? Number(save[1]) : 0;
  if (dc < 1 || dc > 30) return null;
  const rest = plain.slice(save!.index);
  const dice = /(\d{1,2})d(\d{1,2})\)? poison damage/i.exec(rest);
  const sides = dice && Number(dice[2]);
  const damage = dice && Number(dice[1]) >= 1 && (DICE_SIDES as readonly number[]).includes(sides!) ? { count: Number(dice[1]), sides: sides!, half: /\bhalf (?:as much|the|that)\b/i.test(rest) } : undefined;
  // What a save failed by 5 or more adds is apart from what every failed one gives.
  const deep = /\bfails? by 5 or more[^.]*/i.exec(rest)?.[0] ?? '';
  const named = (words: string) => EFFECT_CONDITIONS.filter((c) => new RegExp(`\\b${c}\\b(?! condition| in this way)`, 'i').test(words));
  const first = rest.split(/\bfails? by 5 or more|\bwhile poisoned|\bwakes? up\b/i)[0];
  const conditions = named(first);
  const lasts = /\bfor (\d{1,3}|an?|one) (round|minute|hour)s?\b/i.exec(first);
  const count = lasts ? Number(lasts[1]) || 1 : 0;
  const failedBy5 = named(deep).find((c) => !conditions.includes(c));
  if (!damage && conditions.length === 0) return null;
  return poisonEffect(name, {
    dc, damage, conditions, ...(lasts && { rounds: Math.min(14400, count * ROUNDS[lasts[2].toLowerCase()]) }),
    again: conditions.length > 0 && /\brepeat the sav/i.test(rest) && /\bend of each of its turns\b/i.test(rest), failedBy5,
  });
}
