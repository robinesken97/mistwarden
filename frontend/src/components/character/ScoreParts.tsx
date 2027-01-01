// Added for Mistwarden on 2027-01-01.
/**
 * What one ability score is made of: Base, a row for every bonus with where it is from, and the sum. Editing a character
 * and the level-up's improvement show the same one. − and + change Base; a bonus only where `onParts` is given (the DM).
 */
import type { ReactNode } from 'react';
import { ChartColumn, Minus, Plus, X } from 'lucide-react';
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
  /** What it is: "Species", "Improvement". */
  what: string;
  amount: number;
  /** Its 40 px ring. */
  symbol: ReactNode;
  /** Comes with the level being gained: the sum shows before and after. */
  added?: boolean;
}

export const partsSum = (base: number, parts: readonly ScorePart[]) => parts.reduce((sum, p) => sum + p.amount, base);
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${-n}`);
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

export default function ScoreParts({ ability, base, parts, onBase, onParts, onAdd, note }: {
  ability: Ability;
  base: number;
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
  // Every figure stands on one line, with − and + round it or not; the DM's × has a slot of its own.
  const figure = (name: string, shown: ReactNode, change?: (by: number) => void, remove?: () => void) => (
    <span className="flex items-center">
      <span className={cn('flex items-center justify-center', onBase && 'w-25')}>
        {change && <IconButton ghost size="hit" icon={Minus} label={`${name} lower`} onClick={() => change(-1)} />}
        <span className={cn('flex justify-center', onBase && 'w-9')}>{shown}</span>
        {change && <IconButton ghost size="hit" icon={Plus} label={`${name} raise`} onClick={() => change(1)} />}
      </span>
      {onParts && <span className="ml-1 flex size-8">{remove && <IconButton ghost size="hit" icon={X} label={`Remove ${name}`} onClick={remove} />}</span>}
    </span>
  );
  return (
    <RowGroup title={capital(ability)} icon={<AbilityIcon ability={ability} size={18} />} note={note}>
      {/* One line only, over the sum: what is added up stands together, as in the log's breakdown. */}
      <BlockRows className="mb-0! [&>*]:border-t-0!">
        <Row lead={<SymbolDisc icon={ChartColumn} ring={CHOICE_RING} className="size-10" />} title="Base" line="Without any bonus"
          trailing={figure('Base', <Value>{base}</Value>, onBase && ((by) => onBase(Math.min(30, Math.max(1, base + by)))))} />
        {parts.map((p) => (
          <Row key={p.id} lead={p.symbol} title={p.source} line={p.what}
            trailing={figure(p.source, <Value><span className={p.added ? 'text-brand-ink' : undefined}>{signed(p.amount)}</span></Value>,
              onParts && ((by) => onParts(parts.map((x) => (x === p ? { ...x, amount: x.amount + by } : x)))),
              onParts && (() => onParts(parts.filter((x) => x !== p))))} />
        ))}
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
