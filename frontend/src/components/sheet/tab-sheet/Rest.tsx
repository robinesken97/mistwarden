// Added for Mistwarden on 2026-12-23.
/** The Sheet tab's Rest group (5d S2): the Hit Dice pools and the two rest buttons; the rest window is S6's. */

import type { FC } from 'react';
import { Dices, FlameKindling, Moon } from 'lucide-react';
import Button from '@/components/ui/Button';
import { BlockHeader } from '@/components/ui/Block';
import { DieIcon } from '@/components/ui';
import { RowGroup } from '@/components/ui/Row';
import DiceTerm from '@/components/ui/DiceTerm';
import { sheetRoll } from '@/components/character-sheets/useSheetRolls';
import { usePending } from '@/hooks/usePending';
import type { DieFace } from '@/utils/rollFormula';
import SheetRow, { SheetRowButton } from '../SheetRow';
import type { TabProps } from '../types';
import { hitDiceViews } from './rest/model';

const FACES: readonly number[] = [4, 6, 8, 10, 12, 20];

const Rest: FC<TabProps> = ({ data, props }) => {
  const { onRoll, onRest, onSpendHitDie } = props;
  const spending = usePending();
  const pools = hitDiceViews(data);
  if (pools.length === 0 && !onRest) return null;
  return (
    <RowGroup as="div" data-rest="" data-tour="rest">
      <BlockHeader tone="sub" size={16}>Rest</BlockHeader>
      {pools.map((pool) => (
        <SheetRow key={pool.index}
          symbol={pool.sides !== null && FACES.includes(pool.sides)
            ? <DieIcon face={pool.sides as DieFace} size={20} className="text-ink-secondary" />
            : <Dices aria-hidden="true" />}
          title="Hit Dice"
          parts={[...(pools.length > 1 && pool.className ? [<span className="capitalize">{pool.className}</span>] : []), pool.max === null ? `${pool.left} left` : `${pool.left} of ${pool.max}`, props.realDice && pool.expression ? <DiceTerm groups={[{ expression: pool.expression.replace(/^d/i, '1d') }]} tap={false} /> : pool.die].filter(Boolean)}
          // A spent pool keeps its button, pale, as a spent feature does; a die the app cannot read has none.
          trailing={onRoll && onSpendHitDie && pool.expression ? (
            <SheetRowButton aria-label={`Spend one hit die${pool.className ? ` (${pool.className})` : ''}: roll ${pool.expression}`} disabled={!pool.spendable || spending.pending('hd')}
              onClick={() => void spending.run('hd', () => onSpendHitDie(pool.index, { expression: pool.expression, purpose: pool.purpose }))} {...sheetRoll}>
              Use
            </SheetRowButton>
          ) : undefined} />
      ))}
      {onRest && (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="soft" onClick={() => onRest('short')}><FlameKindling aria-hidden="true" className="size-5 text-ink-secondary" /><span className="[text-box:trim-both_cap_alphabetic]">Short rest</span></Button>
          <Button type="button" variant="soft" onClick={() => onRest('long')}><Moon aria-hidden="true" className="size-5 text-ink-secondary" /><span className="[text-box:trim-both_cap_alphabetic]">Long rest</span></Button>
        </div>
      )}
    </RowGroup>
  );
};

export default Rest;
