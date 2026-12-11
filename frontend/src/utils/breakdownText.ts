import { formatModifier, type Breakdown } from './rules/fifthEdition';

/**
 * A breakdown as one line: "Dexterity +2 + Proficiency +3 = +5". A "Base" term
 * (the 8 of a save DC, the 10 of a passive score) and a total that is a score
 * rather than a modifier are written without a sign.
 */
export function breakdownText(value: Breakdown, total: 'modifier' | 'score' = 'modifier'): string {
  const terms = value.terms.map((term) => (term.label === 'Base' ? `${term.amount}` : `${term.label} ${formatModifier(term.amount)}`));
  return `${terms.join(' + ')} = ${total === 'score' ? value.total : formatModifier(value.total)}`;
}
