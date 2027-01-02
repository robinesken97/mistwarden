// Added for Mistwarden on 2027-01-01.
/** What one ability score of the edited sheet is made of: its base, and for who may (`bonusesToo`) its bonuses and one of their own. */

import { useState, type ReactNode } from 'react';
import Button from '@/components/ui/Button';
import ScoreParts from '@/components/character/ScoreParts';
import { bonusesOf, partRows } from '@/components/character/scorePartRows';
import { SCORE_BONUSES_MAX, SHEET_SHORT_TEXT_MAX } from '@/constants/sheetLimits';
import type { Ability } from '@/utils/levelUp';
import { NumberEntry, TextEntry, type EditorForm } from './shared';
import { HIGHEST, LOWEST, storedScores } from './storedScores';

export default function EditedScore({ form, ability, bonusesToo, note }: { form: EditorForm; ability: Ability; bonusesToo: boolean; /** Who may change what, under the score's name. */ note?: ReactNode }) {
  const [adding, setAdding] = useState<{ source: string; amount: number } | null>(null);
  const { totalOf, bonuses, baseOf, set } = storedScores(form);
  const held = bonuses(ability);
  const base = baseOf(ability);
  return (
    <>
      <ScoreParts ability={ability} base={base} standardBase={baseOf(ability, form.opened)} parts={partRows(held)}
        note={form.data.scoreParts?.[ability] ? note : 'Made before bonuses were recorded: the base holds all of it.'}
        onBase={(next) => set(ability, next)}
        onParts={bonusesToo ? (rows) => set(ability, base, bonusesOf(held, rows)) : undefined}
        onAdd={bonusesToo && !adding && held.length < SCORE_BONUSES_MAX ? () => setAdding({ source: '', amount: 1 }) : undefined} />
      {adding && (
        <div className="mt-4 flex flex-col gap-4">
          <TextEntry label="Where the bonus is from" id="score-bonus-source" maxLength={SHEET_SHORT_TEXT_MAX} value={adding.source} onChange={(source) => setAdding({ ...adding, source })} />
          <NumberEntry label="Bonus" id="score-bonus-amount" fallback={1} value={adding.amount}
            min={Math.max(-HIGHEST, LOWEST - totalOf(ability))} max={HIGHEST - totalOf(ability)} onChange={(amount) => setAdding({ ...adding, amount })} />
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="soft" onClick={() => setAdding(null)}>Cancel</Button>
            <Button type="button" variant="soft-accent" disabled={!adding.source.trim() || !adding.amount}
              onClick={() => { set(ability, base, [...held, { kind: 'own', source: adding.source.trim(), amount: adding.amount }]); setAdding(null); }}>Add bonus</Button>
          </div>
        </div>
      )}
    </>
  );
}
