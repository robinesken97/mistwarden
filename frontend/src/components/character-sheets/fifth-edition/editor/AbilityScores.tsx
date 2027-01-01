// Added for Mistwarden on 2027-01-01.
/**
 * The ability scores of the sheet editor's Stats section: a number for each, and under them what the opened one is made of. A
 * player in a campaign types the base and reads the total; the DM, and an owner outside a campaign, type the total and change
 * the bonuses too. The server holds a save to the same (backend utils/scoreParts.ts).
 */

import { useState } from 'react';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { Block, Hint } from '@/components/ui/Block';
import NumberField from '@/components/ui/NumberField';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { NUMBER_BOX } from '@/components/campaign/npcEditor/shared';
import { cn } from '@/utils/cn';
import type { Ability } from '@/utils/levelUp';
import { abilityCode } from '@/utils/libraryRowMeta';
import { formatModifier } from '@/utils/rules/fifthEdition';
import { bonusSum } from '@/utils/rules/scoreParts';
import EditedScore from './EditedScore';
import { HIGHEST, LOWEST, storedScores } from './storedScores';
import type { EditorForm } from './shared';

const ABILITIES: readonly Ability[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const TRIM = '[text-box:trim-both_cap_alphabetic]';

export default function AbilityScores({ form, bonusesToo }: { form: EditorForm; /** The viewer may change the bonuses, not the base alone. */ bonusesToo: boolean }) {
  const { data, errors, fieldError } = form;
  const [shown, setShown] = useState<Ability | null>(null);
  const { totalOf, bonuses, baseOf, set } = storedScores(form);
  const show = (ability: Ability) => setShown(shown === ability ? null : ability);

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
      {shown && <div className="mt-4"><EditedScore key={shown} form={form} ability={shown} bonusesToo={bonusesToo} /></div>}
    </Block>
  );
}
