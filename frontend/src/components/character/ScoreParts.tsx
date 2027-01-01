// Added for Mistwarden on 2027-01-01.
/**
 * What one ability score is made of: Base, a row for every bonus with where it is from, and the sum. Editing a character
 * and the level-up's improvement show the same one. − and + change Base; a bonus only where `onParts` is given (the DM).
 * What differs from its default has the way back to it.
 */
import type { ReactNode } from 'react';
import { ChartColumn, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { Change, Value } from '@/components/common/ChangeList';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { BlockRows } from '@/components/ui/Block';
import IconButton from '@/components/ui/IconButton';
import { Row, RowGroup } from '@/components/ui/Row';
import { cn } from '@/utils/cn';
import type { Ability } from '@/utils/levelUp';
import { CHOICE_RING } from '@/utils/optionIcons';
import { abilityModifier } from '@/utils/rules/fifthEdition';
import { AddRow } from './builder/lists';

export interface ScorePart {
  id: string;
  /** Who gives it: "High Elf", "Wizard 4". */
  source: string;
  /** What it is, in the book's words: "Ability Score Increase", "Ability Score Improvement", "Feat". */
  what: string;
  amount: number;
  /** What the book gives, to go back to; a bonus of one's own has none. */
  standard?: number;
  /** Taken away by the DM: a bonus with a `standard` stays as a muted row that counts for nothing. */
  removed?: boolean;
  /** Its 40 px ring. */
  symbol: ReactNode;
  /** Comes with the level being gained: the sum shows before and after. */
  added?: boolean;
}

export const partsSum = (base: number, parts: readonly ScorePart[]) => parts.reduce((sum, p) => sum + (p.removed ? 0 : p.amount), base);
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${-n}`);
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

export default function ScoreParts({ ability, base, standardBase, parts, onBase, onParts, onAdd, note }: {
  ability: Ability;
  base: number;
  /** What was set at creation, to go back to. */
  standardBase?: number;
  parts: readonly ScorePart[];
  onBase?: (base: number) => void;
  /** The DM corrects a bonus or takes it away. */
  onParts?: (parts: ScorePart[]) => void;
  onAdd?: () => void;
  note?: ReactNode;
}) {
  const total = partsSum(base, parts);
  const before = partsSum(base, parts.filter((p) => !p.added));
  const grows = parts.some((p) => p.added);
  // Every figure stands on one line, with − and + round it or not; the way back and the DM's × have slots of their own, 44 px apart.
  const figure = (name: string, shown: ReactNode, change?: (by: number) => void, back?: { to: string; go: () => void }, remove?: () => void) => (
    <span className={cn('flex items-center', onBase && '-mr-2')}>
      <span className={cn('flex items-center justify-center', onBase && 'w-25')}>
        {change && <IconButton ghost size="hit" icon={Minus} label={`${name} lower`} onClick={() => change(-1)} />}
        <span className={cn('flex justify-center', onBase && 'w-9')}>{shown}</span>
        {change && <IconButton ghost size="hit" icon={Plus} label={`${name} raise`} onClick={() => change(1)} />}
      </span>
      {onBase && <span className="ml-3 flex size-8">{back && <IconButton ghost size="hit" icon={RotateCcw} label={`${name} back to ${back.to}`} title={`Back to ${back.to}.`} onClick={back.go} />}</span>}
      {onParts && <span className="ml-3 flex size-8">{remove && <IconButton ghost size="hit" icon={X} label={`Remove ${name}`} onClick={remove} />}</span>}
    </span>
  );
  return (
    <RowGroup title={capital(ability)} icon={<AbilityIcon ability={ability} size={18} />} note={note}>
      {/* One line only, over the sum: what is added up stands together, as in the log's breakdown. */}
      <BlockRows className="mb-0! [&>*]:border-t-0!">
        <Row lead={<SymbolDisc icon={ChartColumn} ring={CHOICE_RING} className="size-10" />} title="Base"
          trailing={figure('Base', <Value>{base}</Value>, onBase && ((by) => onBase(Math.min(30, Math.max(1, base + by)))),
            onBase && standardBase !== undefined && standardBase !== base ? { to: String(standardBase), go: () => onBase(standardBase) } : undefined)} />
        {parts.map((p) => {
          const patch = (change: Partial<ScorePart>) => onParts!(parts.map((x) => (x === p ? { ...x, ...change } : x)));
          const { standard, removed } = p;
          return (
            <Row key={p.id} lead={p.symbol} title={p.source} line={p.what} off={removed}
              trailing={figure(p.source,
                <Value>{removed ? <s className="font-normal text-ink-muted">{signed(standard ?? p.amount)}</s> : <span className={p.added ? 'text-brand-ink' : undefined}>{signed(p.amount)}</span>}</Value>,
                onParts && !removed ? (by) => patch({ amount: p.amount + by }) : undefined,
                onParts && standard !== undefined && (removed || standard !== p.amount) ? { to: signed(standard), go: () => patch({ amount: standard, removed: undefined }) } : undefined,
                onParts && !removed ? () => (standard === undefined ? onParts(parts.filter((x) => x !== p)) : patch({ removed: true })) : undefined)} />
          );
        })}
        {onAdd && <AddRow label="Bonus with a custom source" onClick={onAdd} />}
      </BlockRows>
      <BlockRows ruleFirst>
        <Row lead={<SymbolDisc ring={CHOICE_RING} className="size-10"><AbilityIcon ability={ability} size={20} /></SymbolDisc>} title="Total"
          line={`Modifier ${grows ? `${signed(abilityModifier(before))} → ` : ''}${signed(abilityModifier(total))}`}
          trailing={figure('Total', grows ? <Change from={before} to={total} /> : <Value>{total}</Value>)} />
      </BlockRows>
    </RowGroup>
  );
}
