// Added for Mistwarden on 2027-01-01.
/** What a random table's result does to creatures, in words (RollTableResult.tsx, combat/TableCards.tsx EventCard). */
import type { AppliedTo, TableRoll } from '@/types/rollTables';
import { asSentence } from './format';

/** What it does to a creature, a few words each. */
export const doesWords = ({ damage = [], healing = 0, effects = [] }: Pick<TableRoll, 'damage' | 'healing' | 'effects'>): string[] => [
  ...damage.filter((d) => d.amount > 0).map((d) => `${d.amount}${d.type ? ` ${d.type}` : ''} damage`),
  ...(healing > 0 ? [`${healing} hit points back`] : []),
  ...effects.map((e) => e.name),
];

/** What was done to one creature, and what could not be. */
export const appliedLine = ({ done, problems }: AppliedTo): string => [done.join(', '), ...problems].filter(Boolean).map(asSentence).join(' ');
export const appliedWords = (applied: readonly AppliedTo[]): string => applied.map((a) => `Applied to ${a.name}: ${appliedLine(a)}`).join(' ');
