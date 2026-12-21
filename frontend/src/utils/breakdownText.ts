import { formatModifier, type Breakdown, type BreakdownTerm } from './rules/fifthEdition';

/** The label of the part that stands in the place of the proficiency bonus where there is none: it has no amount, so it is no sum of the terms. */
export const NOT_PROFICIENT = 'Not proficient';

/** The terms as one sentence part: "Dexterity +2 + Proficiency +3"; a "Base" term and a die are written without a sign. */
export function termsText(terms: readonly BreakdownTerm[]): string {
  return terms.map((term) => (term.kind === 'die' || term.label === NOT_PROFICIENT ? term.label : term.label === 'Base' ? `${term.amount}` : term.base ? `${term.label} ${term.amount}` : `${term.label} ${formatModifier(term.amount)}`)).join(' + ');
}

/**
 * A breakdown as one line: "Dexterity +2 + Proficiency +3 = +5". A "Base" term
 * (the 8 of a save DC, the 10 of a passive score) and a total that is a score
 * rather than a modifier are written without a sign.
 */
export function breakdownText(value: Breakdown, total: 'modifier' | 'score' = 'modifier'): string {
  return `${termsText(value.terms)} = ${total === 'score' ? value.total : formatModifier(value.total)}`;
}
