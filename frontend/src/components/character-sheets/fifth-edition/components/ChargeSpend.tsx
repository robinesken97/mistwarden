// Added for Mistwarden on 2026-12-14 (p10 trig-item).
// ============================================
// Spend charges (mock trig-item 18 and 19), in an opened inventory row of an
// item whose roll grows with each charge spent past the first (its
// `useRollPerCharge`, a Wand of Magic Missiles' 1d4+1): how many as a one-of-
// three toggle (more than three, or more than are left, cannot be picked),
// then the roll as the roll block draws it, the die that rolls it left of the
// formula with its damage type's symbol. The campaign's Ammunition and
// charges rule decides whether the charges go: auto takes them, suggest asks
// first (Spend or Just roll, as Cast at asks for a slot), by hand never.
// ============================================

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FifthEditionInventoryItem as InventoryItem } from '@/types/game-systems';
import type { FeatureUses } from '@/utils/featureEntries';
import { chargedUseRoll, chargeSpendChoice, chargesHint, rowThen, type RowSeen } from '@/utils/sheetMechanics';
import { formatFormula } from '@/utils/rollFormula';
import { Block, BlockHeader, Hint } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import RuleText from '@/components/ui/RuleText';
import AutomationHint from '@/components/ui/AutomationHint';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import RollEntry from '@/components/ui/RollEntry';
import { WINDOW_ACTIONS } from '@/components/ui/Modal';
import { sheetRoll } from '../../useSheetRolls';
import type { SheetLive } from '../sheetLive';

/** The most charges one use spends: the mock's three segments (SRD 5.1 Wand of Magic Missiles). */
const MOST = 3;
const COUNTS = Array.from({ length: MOST }, (_, i) => String(i + 1));

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The focus back on the control a SpendAsk replaced, once that is drawn again (`find` reads it from the page). */
export function useFocusBack(asking: boolean, find: () => HTMLElement | null | undefined) {
  const was = useRef(asking);
  useLayoutEffect(() => {
    if (was.current && !asking) find()?.focus({ preventScroll: true });
    was.current = asking;
  });
}

/** Suggest's question before charges are taken off (as Cast at asks for a slot): Spend, or Just roll without spending. Also one-tap Use's. Its footer is the cast window's. */
export function SpendAsk({ count, without = 'Just roll', onBack, onAnswer }: { count: number; /** The button that goes on without spending. */ without?: string; onBack: () => void; onAnswer: (spend: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  const question = `Spend ${plural(count, 'charge')}?`;
  return (
    <div ref={box} data-spend-ask role="group" aria-label={question} tabIndex={-1} className="@container outline-none"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onBack(); } }}>
      <BlockHeader as="div">{question}</BlockHeader>
      <div className={WINDOW_ACTIONS}>
        <Button variant="soft" onClick={onBack}>Back</Button>
        <Button variant="soft" onClick={() => onAnswer(false)}>{without}</Button>
        <Button variant="soft-accent" onClick={() => onAnswer(true)}>Spend</Button>
      </div>
    </div>
  );
}

export default function ChargeSpend({ item, index, charges, live }: { item: InventoryItem; index: number; charges: FeatureUses; live: SheetLive }) {
  const left = charges.max - charges.used;
  const [chosen, setChosen] = useState('1');
  const [asking, setAsking] = useState(false);
  const n = Math.min(Number(chosen), Math.max(1, left));
  const expression = chargedUseRoll(item, n) ?? '';
  const mode = live.ammoCharges ?? 'auto';
  // The row as it stood when the question opened; the press itself means the row now.
  const asked = useRef<RowSeen | undefined>(undefined);
  const spendAndRoll = (spend: boolean) => { setAsking(false); live.useItem(index, asked.current?.row.name ?? item.name, n, spend, ...rowThen(asked.current, item)); };
  const roll = () => { const choice = chargeSpendChoice(mode); asked.current = choice === 'ask' ? live.rowSeen?.(index) : undefined; if (choice === 'ask') setAsking(true); else spendAndRoll(choice === 'spend'); };
  const type = item.useRollType;
  const hintId = `charge-spend-${index}`;
  // The die stands in the roll entry after the charges' block.
  useFocusBack(asking, () => document.getElementById(hintId)?.closest('[data-charge-spend]')?.nextElementSibling?.querySelector('button'));

  if (asking) return <SpendAsk count={n} onBack={() => setAsking(false)} onAnswer={spendAndRoll} />;

  return (<>
    <Block data-charge-spend className="fields-mid">
      <FieldLabel as="div">Spend charges</FieldLabel>
      <ChoiceSegments
        label={`Charges of ${item.name} to spend`}
        hideLabel
        value={String(n)}
        options={COUNTS.map((c) => [c, c] as const)}
        onChange={setChosen}
        disabledValues={COUNTS.filter((c) => Number(c) > left)}
        describedBy={hintId}
      />
      <Hint id={hintId}><RuleText text={`Each charge past the first adds ${item.useRollPerCharge}. ${left === 0 ? 'No charge is left' : `${plural(left, 'charge')} left`}.`} /></Hint>
    </Block>
    <RollEntry
      expression={expression}
      headline={formatFormula(expression)}
      damageType={type}
      label={`Use ${item.name} with ${plural(n, 'charge')}, rolls ${expression}${type ? ` ${type}` : ''}`}
      onRoll={left > 0 ? roll : undefined}
      dieAttrs={sheetRoll}
    >
      {/* The damage type stands with the dice above. */}
      {!type && <>Roll<span aria-hidden="true" className="mx-2 inline-block h-3.5 w-px bg-hairline align-[-2px]" /></>}
      {plural(n, 'charge')}
    </RollEntry>
    <AutomationHint ruleKey="ammoCharges">{chargesHint(mode)}</AutomationHint>
  </>);
}
