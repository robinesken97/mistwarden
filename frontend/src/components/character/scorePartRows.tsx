// Added for Mistwarden on 2027-01-01.
/** A sheet's stored score bonuses (utils/rules/scoreParts.ts) as the rows ScoreParts shows, and back. */

import { BookOpen, PenLine } from 'lucide-react';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { classSymbol } from '@/utils/libraryRowContent';
import { CHOICE_RING, originSymbol } from '@/utils/optionIcons';
import type { ScoreBonus } from '@/utils/rules/scoreParts';
import type { ScorePart } from './ScoreParts';

function symbolOf({ kind, source }: ScoreBonus) {
  const ring = { ring: CHOICE_RING, className: 'size-10' };
  if (kind === 'race') return <SymbolDisc src={originSymbol('species', { name: source }).src} {...ring} />;
  if (kind === 'feat') return <SymbolDisc src={originSymbol('feat', { name: source }).src} {...ring} />;
  // "Wizard 4": the class's own.
  if (kind === 'improvement' || kind === 'feature') return <SymbolDisc src={classSymbol({ name: source.replace(/\s*\d+$/, '') }).src} {...ring} />;
  return <SymbolDisc icon={kind === 'item' ? BookOpen : PenLine} {...ring} />;
}

const whatOf = ({ kind, what, level }: ScoreBonus) => {
  const words = what ?? (kind === 'item' ? 'Magic item' : 'Own bonus');
  // A class's source says its level already.
  return kind === 'feat' && level ? `${words}, level ${level}` : words;
};

export const partRows = (bonuses: readonly ScoreBonus[]): ScorePart[] => bonuses.map((b, i) => ({
  id: String(i), source: b.source, what: whatOf(b), amount: b.amount, symbol: symbolOf(b),
  standard: b.standard ?? (b.kind === 'own' ? undefined : b.amount), ...(b.removed && { removed: true }),
}));

/** The bonuses as `rows`, made from them by partRows and changed since, say: what was given first is kept while it differs. */
export const bonusesOf = (bonuses: readonly ScoreBonus[], rows: readonly ScorePart[]): ScoreBonus[] => rows.map((row) => {
  const { standard: _standard, removed: _removed, ...b } = bonuses[Number(row.id)];
  const differs = row.standard !== undefined && (row.removed || row.standard !== row.amount);
  return { ...b, amount: row.amount, ...(differs && { standard: row.standard }), ...(row.removed && { removed: true as const }) };
});
