// Added for Mistwarden on 2026-12-23.
/** The Sheet tab's Rest group (5d S2): the Hit Dice pools and the two rest buttons; the rest window is S6's. */

import type { FC } from 'react';
import { Dices, FlameKindling, Moon } from 'lucide-react';
import Button from '@/components/ui/Button';
import { BlockHeader } from '@/components/ui/Block';
import { DieIcon } from '@/components/ui';
import { RowGroup } from '@/components/ui/Row';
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
    <RowGroup as="div">
      <BlockHeader tone="sub" size={16}>Rest</BlockHeader>
      {pools.map((pool) => (
        <SheetRow key={pool.index}
          symbol={pool.sides !== null && FACES.includes(pool.sides)
            ? <DieIcon face={pool.sides as DieFace} size={20} className="text-ink-secondary" />
            : <Dices aria-hidden="true" />}
          title="Hit Dice"
          parts={[...(pools.length > 1 && pool.className ? [<span className="capitalize">{pool.className}</span>] : []), pool.max === null ? `${pool.left} left` : `${pool.left} of ${pool.max}`, pool.die].filter(Boolean)}
          trailing={onRoll && onSpendHitDie && pool.spendable ? (
            <SheetRowButton aria-label={`Spend one hit die: roll ${pool.expression}`} disabled={spending.pending('hd')}
              onClick={() => void spending.run('hd', () => onSpendHitDie(pool.index, { expression: pool.expression, purpose: pool.purpose }))} {...sheetRoll}>
              Use
            </SheetRowButton>
          ) : undefined} />
      ))}
      {onRest && (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="soft" onClick={() => onRest('short')}><FlameKindling aria-hidden="true" className="size-5 text-ink-secondary" />Short rest</Button>
          <Button type="button" variant="soft" onClick={() => onRest('long')}><Moon aria-hidden="true" className="size-5 text-ink-secondary" />Long rest</Button>
        </div>
      )}
    </RowGroup>
  );
};

export default Rest;
