// Added for Mistwarden on 2026-12-22.
/**
 * The head's abilities and saving throws: each under a small lined head, six columns on the same six places. A save is a
 * tile, a proficient one tinted; without `buttonProps` (another player's view, a dead creature) a value is a bare figure.
 * `flat` (the wide page's band): no lined heads, the score beside the modifier, "Saves" left of its tiles.
 */

import type { ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { OUT_OF_USE } from '@/components/character-sheets/fifth-edition/sheetStyle';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { abilityCode } from '@/utils/libraryRowMeta';
import type { Ability } from '@/utils/levelUp';
import { cn } from '@/utils/cn';
import { INK, INK_ROW, PRESS, type HeadButtonProps } from './types';
import InkIcon from './InkIcon';
import { endOnInk } from './bearing';

export interface HeadAbility {
  ability: Ability;
  /** "+4" */
  modifier: string;
  score?: number;
  /** Out of use (the own sheet's while a form is on), still readable. */
  dim?: boolean;
  buttonProps?: HeadButtonProps;
}

export interface HeadSave {
  ability: Ability;
  bonus: string;
  proficient?: boolean;
  /** It fails on its own (stunned, unconscious): says "Fail". */
  fail?: boolean;
  dim?: boolean;
  /** The player rolls it at the table: the tile stays as it is, a plain element. */
  still?: boolean;
  buttonProps?: HeadButtonProps;
}

/** The bars of the Character Builder's ability step (CharacterBuilder STEPS). */
export const BARS = 'M4 20V10M10 20V4M16 20v-7M22 20H2';

/** Line, a muted word with its symbol, line: smaller than a group head, only in the pinned head. */
function LinedHead({ icon, children }: { icon: ReactNode; children: string }) {
  return (
    <div className="flex h-3.5 items-center gap-3">
      <span aria-hidden="true" className="h-px flex-1 bg-hairline" />
      <h3 className={cn(INK_ROW, 'gap-1.5 font-body text-sm text-ink-muted')}>
        <InkIcon size={12} cut="all" line={false}>{icon}</InkIcon>
        <span className={INK}>{children}</span>
      </h3>
      <span aria-hidden="true" className="h-px flex-1 bg-hairline" />
    </div>
  );
}

const nameOf = (ability: Ability) => ability[0].toUpperCase() + ability.slice(1);
const COLUMN = 'w-[2.875rem] shrink-0';

/** `creature`: a stat block's sketch draws 16.5 px over "Abilities", a sheet's 14. `quiet`: someone who only looks, no save has a fill. */
export default function HeadAbilities({ abilities, saves, creature, quiet, flat }: { abilities?: HeadAbility[]; saves?: HeadSave[]; creature?: boolean; quiet?: boolean; flat?: boolean }) {
  const width = flat ? 'w-14 shrink-0' : COLUMN;
  return (
    <>
      {abilities && (
        <div data-head-abilities data-tour="sheet-abilities" className={flat ? 'flex' : creature ? 'mt-[1.03125rem]' : 'mt-3.5'}>
          {/* The room of the word "Saves" under it. */}
          {flat && <span aria-hidden="true" className="w-16 shrink-0" />}
          {!flat && <LinedHead icon={<svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={BARS} /></svg>}>
            Abilities
          </LinedHead>}
          <div className={cn('flex justify-between', flat ? 'flex-1' : 'mt-2.75')}>
            {abilities.map(({ ability, modifier, score, dim, buttonProps }, index) => {
              const last = index === abilities.length - 1;
              const said = `${nameOf(ability)} check ${modifier}${score === undefined ? '' : `, score ${score}`}`;
              const content = (
                <>
                  {/* The outer two stand on the text lines. */}
                  <span className={cn('flex h-3 items-center gap-1.5 text-xs font-bold tracking-[.05em] whitespace-nowrap text-ink-secondary uppercase', index === 0 && 'self-start', last && 'self-end')}>
                    <InkIcon size={12} cut="all"><AbilityIcon ability={ability} size={14} /></InkIcon>
                    <span ref={last ? endOnInk : undefined} className={INK}>{abilityCode(ability)}</span>
                  </span>
                  <span className={flat ? 'mt-2 flex items-center gap-1' : 'contents'}>
                    <span className={cn(!flat && 'mt-2 block', 'text-2xl font-bold text-ink', INK)}>{modifier}</span>
                    {score !== undefined && <span className={cn(!flat && 'mt-2 block', 'text-xs text-ink-muted', INK)}>{score}</span>}
                  </span>
                </>
              );
              const column = cn(width, 'flex flex-col items-center', dim && OUT_OF_USE);
              return buttonProps ? (
                <button key={ability} type="button" aria-label={said} title={nameOf(ability)} {...buttonProps} className={cn(column, PRESS, '-my-1.5 py-1.5')}>{content}</button>
              ) : (
                <div key={ability} role="group" aria-label={said} title={nameOf(ability)} className={column}>{content}</div>
              );
            })}
          </div>
        </div>
      )}
      {saves && (
        <div data-head-saves className={cn(flat ? 'mt-2 flex items-center' : abilities ? 'mt-[0.78125rem]' : 'mt-3.5')}>
          {flat ? (
            <h3 className="flex w-16 shrink-0 items-center gap-1.5 font-body text-sm text-ink-muted">
              <InkIcon size={12} cut="all" line={false}><ShieldCheck className="size-3.5" aria-hidden="true" /></InkIcon>
              <span className={INK}>Saves</span>
            </h3>
          ) : <LinedHead icon={<ShieldCheck className="size-3.5" aria-hidden="true" />}>Saves</LinedHead>}
          <div className={cn('flex justify-between', flat ? 'flex-1' : 'mt-2.5')}>
            {saves.map(({ ability, bonus, proficient, fail, dim, still, buttonProps }) => {
              const said = `${still ? `${abilityCode(ability)} save, ${fail ? 'fails' : `d20 ${bonus}`}` : `${nameOf(ability)} saving throw ${fail ? 'fails' : bonus}`}${proficient ? ', proficient' : ''}`;
              const tile = cn(
                width, 'relative flex h-10 items-center justify-center rounded-lg text-base',

                proficient && !dim && !fail ? 'font-bold' : 'font-medium',
                dim || fail ? 'text-ink-muted' : proficient ? 'text-brand-ink' : 'text-ink-secondary',
                // The fill is what says "press me" (a faded one: not on your own); nothing else to press is a bare figure.
                !quiet && (buttonProps || still || fail || dim) && (dim || fail ? 'bg-fill/42' : proficient ? 'bg-brand-ink/22' : 'bg-fill'),
              );
              const content = <span className={INK}>{fail ? 'Fail' : bonus}</span>;
              return buttonProps ? (
                // after: a 50 by 44 px tap area round the 46 by 40 tile.
                <button key={ability} type="button" aria-label={said} title={`${nameOf(ability)} save`} {...buttonProps} className={cn(tile, 'select-none outline-hidden [-webkit-touch-callout:none] after:absolute after:-inset-0.5 focus-visible:outline-2 focus-visible:outline-brand', proficient ? 'hover:bg-brand-ink/30' : 'hover:bg-fill-on')}>{content}</button>
              ) : (
                <div key={ability} role="group" aria-label={said} title={`${nameOf(ability)} save`} className={tile}>{content}</div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
