// Added for Mistwarden on 2027-01-01.
/**
 * The ability scores of the sheet editor's Stats section: a number for each, and under them what the opened one is made of. A
 * player in a campaign types the base and reads the total; the DM, and an owner outside a campaign, type the total and change
 * the bonuses too. The server holds a save to the same (backend utils/scoreParts.ts).
 */

import { useState } from 'react';
import AbilityIcon from '@/components/ui/AbilityIcon';
import Button from '@/components/ui/Button';
import { Block, Hint } from '@/components/ui/Block';
import NumberField from '@/components/ui/NumberField';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { NUMBER_BOX } from '@/components/campaign/npcEditor/shared';
import ScoreParts from '@/components/character/ScoreParts';
import { bonusesOf, partRows } from '@/components/character/scorePartRows';
import { SCORE_BONUSES_MAX, SHEET_SHORT_TEXT_MAX } from '@/constants/sheetLimits';
import { cn } from '@/utils/cn';
import type { Ability } from '@/utils/levelUp';
import { abilityCode } from '@/utils/libraryRowMeta';
import { formatModifier } from '@/utils/rules/fifthEdition';
import { bonusSum, type ScoreBonus } from '@/utils/rules/scoreParts';
import { NumberEntry, TextEntry, type EditorForm } from './shared';

const ABILITIES: readonly Ability[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const LOWEST = 1;
const HIGHEST = 30;
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const TRIM = '[text-box:trim-both_cap_alphabetic]';

export default function AbilityScores({ form, bonusesToo }: { form: EditorForm; /** The viewer may change the bonuses, not the base alone. */ bonusesToo: boolean }) {
  const { data, errors, update, fieldError, opened } = form;
  const [shown, setShown] = useState<Ability | null>(null);
  const [adding, setAdding] = useState<{ source: string; amount: number } | null>(null);
  const totalOf = (ability: Ability, sheet = data) => sheet.stats?.[ability]?.score ?? 10;
  const bonuses = (ability: Ability, sheet = data) => sheet.scoreParts?.[ability]?.bonuses ?? [];
  // The total counts: what the bonuses do not explain is base.
  const baseOf = (ability: Ability, sheet = data) => totalOf(ability, sheet) - bonusSum(bonuses(ability, sheet));
  /** A score of these parts; one that keeps none gets none by its base alone. */
  const set = (ability: Ability, base: number, next: ScoreBonus[] = bonuses(ability)) => {
    const total = base + bonusSum(next);
    if (total < LOWEST || total > HIGHEST) return;
    update(`stats.${ability}.score`, total);
    if (data.scoreParts?.[ability] || next.length > 0) update(`scoreParts.${ability}`, { base, bonuses: next });
  };
  const show = (ability: Ability) => { setShown(shown === ability ? null : ability); setAdding(null); };

  return (
    <Block>
      <div className="field-row grid grid-cols-6 gap-x-2">
        {ABILITIES.map((ability) => {
          const sum = bonusSum(bonuses(ability));
          const wrong = errors[`stats.${ability}`];
          return (
            <div key={ability} className="min-w-0 text-center">
              <FieldLabel as="div" className="mb-3 justify-center!">
                <button type="button" aria-pressed={shown === ability} aria-label={`What ${capital(ability)} is made of`} title={`What ${capital(ability)} is made of`} onClick={() => show(ability)}
                  className={cn('relative flex cursor-pointer flex-col items-center gap-1 rounded-sm after:absolute after:-inset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand', shown === ability && 'text-brand-ink')}>
                  <AbilityIcon ability={ability} size={14} />
                  <span className={cn(TRIM, 'text-xs font-bold tracking-[.05em]')}>{abilityCode(capital(ability))}</span>
                </button>
              </FieldLabel>
              {bonusesToo ? (
                <NumberField aria-label={`${capital(ability)} score`} min={LOWEST} max={HIGHEST} fallback={10} value={totalOf(ability)}
                  onChange={(value) => set(ability, value - sum)} aria-invalid={wrong ? true : undefined}
                  className={cn(NUMBER_BOX, 'w-full px-1!', wrong && 'border-danger-ink!')} />
              ) : (
                <NumberField aria-label={`${capital(ability)} base score`} min={LOWEST - sum} max={HIGHEST - sum} fallback={10 - sum} value={baseOf(ability)}
                  onChange={(value) => set(ability, value)} aria-invalid={wrong ? true : undefined}
                  className={cn(NUMBER_BOX, 'w-full px-1!', wrong && 'border-danger-ink!')} />
              )}
              {!bonusesToo && <p data-total={ability} className={cn(TRIM, 'mt-3 font-bold')}><span className="sr-only">Total </span>{totalOf(ability)}</p>}
              <p data-modifier={ability} className={cn(TRIM, 'mt-3 text-sm text-ink-muted')}>{formatModifier(data.stats?.[ability]?.modifier ?? 0)}</p>
            </div>
          );
        })}
      </div>
      {!bonusesToo && <Hint>You change the base. The total with its bonuses stands under it. Only your DM changes a bonus.</Hint>}
      {ABILITIES.filter((ability) => errors[`stats.${ability}`]).map((ability) => <div key={ability}>{fieldError(`stats.${ability}`)}</div>)}
      {shown && (
        <div className="mt-4">
          <ScoreParts ability={shown} base={baseOf(shown)} standardBase={baseOf(shown, opened)} parts={partRows(bonuses(shown))}
            note={data.scoreParts?.[shown] ? undefined : 'Made before bonuses were recorded: the base holds all of it.'}
            onBase={(base) => set(shown, base)}
            onParts={bonusesToo ? (rows) => set(shown, baseOf(shown), bonusesOf(bonuses(shown), rows)) : undefined}
            onAdd={bonusesToo && !adding && bonuses(shown).length < SCORE_BONUSES_MAX ? () => setAdding({ source: '', amount: 1 }) : undefined} />
          {adding && (
            <div className="mt-4 flex flex-col gap-4">
              <TextEntry label="Where the bonus is from" id="score-bonus-source" maxLength={SHEET_SHORT_TEXT_MAX} value={adding.source} onChange={(source) => setAdding({ ...adding, source })} />
              <NumberEntry label="Bonus" id="score-bonus-amount" fallback={1} value={adding.amount}
                min={Math.max(-HIGHEST, LOWEST - totalOf(shown))} max={HIGHEST - totalOf(shown)} onChange={(amount) => setAdding({ ...adding, amount })} />
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant="soft" onClick={() => setAdding(null)}>Cancel</Button>
                <Button type="button" variant="soft-accent" disabled={!adding.source.trim() || !adding.amount}
                  onClick={() => { set(shown, baseOf(shown), [...bonuses(shown), { kind: 'own', source: adding.source.trim(), amount: adding.amount }]); setAdding(null); }}>Add bonus</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Block>
  );
}
