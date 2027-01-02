// Added for Mistwarden on 2026-12-23.
/** The Sheet tab's Rest group (5d S2): the Hit Dice pools and the two rest buttons; the rest window is S6's. */

import type { FC } from 'react';
import { Dices, FlameKindling, Moon } from 'lucide-react';
import Button from '@/components/ui/Button';
import { BlockHeader } from '@/components/ui/Block';
import { DieIcon } from '@/components/ui';
import { RowGroup } from '@/components/ui/Row';
import DiceTerm from '@/components/ui/DiceTerm';
import { inkRef } from '@/components/ui/inkInset';
import { sheetRoll } from '@/components/character-sheets/useSheetRolls';
import { capitalWords } from '@/utils/capitalWords';
import { cn } from '@/utils/cn';
import { usePending } from '@/hooks/usePending';
import type { DieFace } from '@/utils/rollFormula';
import SheetRow, { SheetRowButton } from '../SheetRow';
import type { TabProps } from '../types';
import { hitDiceViews } from './rest/model';

/** 20 px, cut to its ink: 6 px of ink to the word in the button's gap of 8. */
const SYMBOL = 'size-5 text-ink-secondary ml-[calc(var(--ink-lead,0)*-1.25rem)] mr-[calc(var(--ink-tail,0)*-1.25rem_-_.125rem)]';
const FACES: readonly number[] = [4, 6, 8, 10, 12, 20];

/** The Hit Dice pools, each with its button: on the Sheet tab and in the short rest's window. */
export const HitDice: FC<{ data: TabProps['data'] } & Pick<TabProps['props'], 'onSpendHitDie' | 'realDice'>> = ({ data, onSpendHitDie, realDice }) => {
  const spending = usePending();
  const all = hitDiceViews(data);
  return <>{all.map((pool) => (
    <SheetRow key={pool.index}
      symbol={pool.sides !== null && FACES.includes(pool.sides)
        ? <DieIcon face={pool.sides as DieFace} size={20} className="text-ink-secondary" />
        : <Dices aria-hidden="true" />}
      // Several are told apart by their class.
      title={all.length > 1 && pool.className ? capitalWords(pool.className) : 'Hit Dice'}
      parts={[pool.max === null ? `${pool.left} left` : `${pool.left} of ${pool.max}`, realDice && pool.expression ? <DiceTerm groups={[{ expression: pool.expression.replace(/^d/i, '1d') }]} tap={false} /> : pool.die].filter(Boolean)}
      // A spent pool keeps its button, pale, as a spent feature does; a die the app cannot read has none.
      trailing={onSpendHitDie && pool.expression ? (
        <SheetRowButton aria-label={`Spend one hit die${pool.className ? ` (${pool.className})` : ''}: roll ${pool.expression}`} disabled={!pool.spendable || spending.pending('hd')}
          onClick={() => void spending.run('hd', () => onSpendHitDie(pool.index, { expression: pool.expression, purpose: pool.purpose }))} {...sheetRoll}>
          Use
        </SheetRowButton>
      ) : undefined} />
  ))}</>;
};

const Rest: FC<TabProps> = ({ data, props }) => {
  const { onRest } = props;
  const pools = hitDiceViews(data);
  if (pools.length === 0 && !onRest) return null;
  return (
    <RowGroup as="div" data-rest="" data-tour="rest">
      <BlockHeader tone="sub" size={16}>Rest</BlockHeader>
      <HitDice data={data} onSpendHitDie={props.onRoll && props.onSpendHitDie} realDice={props.realDice} />
      {onRest && (
        // Under the pools' 12 px the hairline and 12 more.
        <div className={cn('grid grid-cols-2 gap-2', pools.length > 0 && 'border-t border-hairline pt-3')}>
          <Button type="button" variant="soft" onClick={() => onRest('short')}><FlameKindling ref={inkRef} aria-hidden="true" className={SYMBOL} /><span className="[text-box:trim-both_cap_alphabetic]">Short rest</span></Button>
          <Button type="button" variant="soft" onClick={() => onRest('long')}><Moon ref={inkRef} aria-hidden="true" className={SYMBOL} /><span className="[text-box:trim-both_cap_alphabetic]">Long rest</span></Button>
        </div>
      )}
    </RowGroup>
  );
};

export default Rest;
