// Added for Mistwarden on 2027-01-01. Duplicated directory: see model.ts.
/**
 * What a character's features and items in use give the creatures it summons or commands (model.ts `summonBuff`), worked out on
 * its sheet for one creature. Pure: utils/companionGrowth.ts writes it into the creature's stat block, services/companions.ts
 * says when.
 */

import { creatureTypeWord } from '../fifthEdition';
import { collectModifiers } from './evaluate';
import { formulaValue } from './formula';
import type { Formula } from './model';
import { spellKey } from './summons';

/** What one feature gives one creature, in numbers. Kept on its stat block under `growth.boons`, which is how its card names it. */
export interface CreatureBoon { name: string; hp?: number; toHit?: number; damage?: number; magical?: true; saves?: number; tempHp?: number }
/** The most a creature's stat block keeps, and the bounds of each number. */
export const BOONS_MAX = 20;
export const BOON_LIMITS = { hp: [-999, 9999], toHit: [-20, 20], damage: [-20, 50], saves: [-20, 20], tempHp: [0, 999] } as const;

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** How many Hit Dice a stat block has ("6d8 + 12": 6), 0 where it does not say. */
export const hitDiceOf = (statBlock: unknown): number => Number(/^\s*(\d{1,3})\s*d\s*\d/i.exec(String(rec(statBlock).hitDice ?? ''))?.[1] ?? 0);

/** What the sheet gives this creature, one entry for each feature or item that gives any. `spell`: the one that summoned it, null for a companion. */
export function creatureBoons(sheet: unknown, statBlock: unknown, spell: string | null): CreatureBoon[] {
  const type = creatureTypeWord(rec(statBlock).creatureType as string | undefined);
  const within = (key: keyof typeof BOON_LIMITS, n: number) => Math.min(BOON_LIMITS[key][1], Math.max(BOON_LIMITS[key][0], n));
  return collectModifiers({ sheet }).flatMap(({ source, modifier: m }): CreatureBoon[] => {
    if (m.kind !== 'summonBuff') return [];
    if (m.spells && !(spell && m.spells.some((s) => spellKey(s) === spellKey(spell)))) return [];
    if (m.types && !(type && m.types.some((t) => t.trim().toLowerCase() === type))) return [];
    const of = (formula: Formula | undefined) => (formula === undefined ? 0 : formulaValue(formula, sheet));
    const numbers = { hp: of(m.hp) + of(m.hpPerHitDie) * hitDiceOf(statBlock), toHit: of(m.toHit), damage: of(m.damage), saves: of(m.saves), tempHp: of(m.tempHp) };
    const boon: CreatureBoon = { name: source.name.slice(0, 200) };
    for (const key of ['hp', 'toHit', 'damage', 'saves', 'tempHp'] as const) if (within(key, numbers[key]) !== 0) boon[key] = within(key, numbers[key]);
    if (m.magical) boon.magical = true;
    return Object.keys(boon).length > 1 ? [boon] : [];
  }).slice(0, BOONS_MAX);
}

const signed = (n: number) => `${n < 0 ? '−' : '+'}${Math.abs(n)}`;
/** "+10 hit points, +1 to hit, attacks count as magical". */
export const boonWords = ({ hp, toHit, damage, magical, saves, tempHp }: CreatureBoon): string => [
  hp && `${signed(hp)} hit points`, toHit && `${signed(toHit)} to hit`, damage && `${signed(damage)} damage`, magical && 'attacks count as magical',
  saves && `${signed(saves)} to saving throws`, tempHp && `${tempHp} temporary hit points`,
].filter(Boolean).join(', ');

/** What a stat block was given (`growth.boons`), none for one that was given nothing. */
export function boonsOn(statBlock: unknown): CreatureBoon[] {
  const { boons } = rec(rec(statBlock).growth);
  return Array.isArray(boons) ? boons.filter((b): b is CreatureBoon => typeof rec(b).name === 'string') : [];
}
