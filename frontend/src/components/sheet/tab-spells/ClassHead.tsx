// Added for Mistwarden on 2026-12-25.
/**
 * The Spells tab's head for two or more casting classes: a ruled row per class (class, ability with its modifier, save DC, attack, prepared),
 * figures in shared columns under a head each, each with its parts on hover, focus or a long press. From four classes on the rows stand behind a group head.
 */

import { createElement, useState, type ReactNode } from 'react';
import { BookOpen, ChevronDown, ChevronRight, GraduationCap, ShieldCheck } from 'lucide-react';
import { RollPartsTip } from '@/components/character-sheets/RollPartsTip';
import { workingsAttribute, type RollWorkings } from '@/components/character-sheets/RollWorkings';
import { usePartsTipByHand } from '@/components/character-sheets/useRollPartsTip';
import { optionIcon } from '@/components/campaign/OptionIcon';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { BARS } from '@/components/sheet-head/HeadAbilities';
import { BlockHeader, DieIcon } from '@/components/ui';
import AbilityIcon from '@/components/ui/AbilityIcon';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import { breakdownText } from '@/utils/breakdownText';
import { cn } from '@/utils/cn';
import type { Ability } from '@/utils/levelUp';
import { classPicture } from '@/utils/libraryRowContent';
import { abilityCode } from '@/utils/libraryRowMeta';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES, fifthEditionSpellAttackBreakdown, fifthEditionSpellSaveDCBreakdown, spellcastingAbilityModifier, type Breakdown } from '@/utils/rules/fifthEdition';
import { withSpellAbility } from '@/utils/rules/spellAbility';
import type { ClassCast } from './model';

/** Up to this many casting classes all rows stand open. */
export const OPEN_CLASSES_MAX = 3;
const OPEN_KEY = 'mistwarden.sheet.spellClassesOpen';
const TRIM = '[text-box:trim-both_cap_alphabetic]';
const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

const stored = () => { try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; } };

export const workings = (title: string, total: string, { terms }: Breakdown): RollWorkings => ({
  title, total, terms: terms.filter((t) => t.amount !== 0), notes: [], hints: [],
});

/** A column's head: its symbol over its word, so the column is only as wide as the longer of word and figure. */
const Head = ({ icon, className = 'items-center justify-self-center', children }: { icon: ReactNode; className?: string; children: string }) => (
  <span className={cn('flex flex-col gap-1 text-sm text-ink-muted', className)}>{icon}<span className={TRIM}>{children}</span></span>
);

/** A class's symbol alone, the one OriginGlyph sets before a name (a homebrew class has a line icon). */
export function ClassMark({ name, className }: { name: string; className: string }) {
  const src = classPicture({ name });
  return src ? <SymbolGlyph src={src} className={className} /> : createElement(optionIcon('class', name), { className, strokeWidth: 1.8 });
}

export default function ClassHead({ data, casts, counts, total, max, computed, prepares, onPrepare }: {
  data: FifthEditionCharacterData;
  casts: readonly ClassCast[];
  /** Each class's own prepared spells; `total` over all. */
  counts: ReadonlyMap<string, number>;
  total: number;
  /** The maximum for all, typed or summed. */
  max: number | undefined;
  /** Each class has its own maximum (computed); a typed one stands in a row for all. */
  computed: boolean;
  prepares: boolean;
  onPrepare?: () => void;
}) {
  const { tip, props: tipProps } = usePartsTipByHand();
  const [open, setOpen] = useState(stored);
  const folds = casts.length > OPEN_CLASSES_MAX;
  const shown = !folds || open;
  const toggle = () => {
    try { localStorage.setItem(OPEN_KEY, open ? '0' : '1'); } catch { /* private mode: closed again next time */ }
    setOpen(!open);
  };
  const Chevron = open ? ChevronDown : ChevronRight;

  const prepared = (name: string, count: number, limit: number | undefined, parts?: RollWorkings) => (
    <button type="button" aria-disabled={!onPrepare || undefined} onClick={onPrepare} data-figure={`Prepared ${name}`} data-roll-parts={parts && workingsAttribute(parts)}
      aria-label={`Prepared ${name}: ${limit === undefined ? count : `${count} of ${limit}`}`}
      className="group relative -my-4 flex min-h-11 min-w-11 items-center justify-center justify-self-center rounded-lg focus-visible:outline-2 focus-visible:outline-brand">
      {/* The fill is lower than the 44 px hit area: it keeps 8 px from the column words. */}
      <span aria-hidden="true" className="absolute inset-x-0 inset-y-2 rounded-lg group-hover:bg-fill group-aria-disabled:group-hover:bg-transparent" />
      <span className={cn(TRIM, 'relative', limit !== undefined && count > limit && 'text-warning-ink')}>{limit === undefined ? count : `${count}/${limit}`}</span>
    </button>
  );
  const figure = (label: string, value: string, parts: Breakdown, sign: 'score' | 'modifier') => (
    <span tabIndex={0} role="group" data-figure={label} data-roll-parts={workingsAttribute(workings(label, value, parts))}
      aria-label={`${label}: ${breakdownText(parts, sign)}`} className="-mx-1 -my-4 flex min-h-11 min-w-9 items-center justify-center justify-self-center rounded-lg focus-visible:outline-2 focus-visible:outline-brand">
      <span className={TRIM}>{value}</span>
    </span>
  );

  return (
    <div data-class-head="" className="@container" {...tipProps}>
      {!folds && <BlockHeader tone="sub" className="mt-7">Spellcasting</BlockHeader>}
      {folds && (
        <BlockHeader tone="sub" className="relative mt-7" count={`${casts.length} classes`} end={<Chevron aria-hidden="true" className="size-4 text-ink-muted" />}>
          <button type="button" aria-expanded={open} onClick={toggle}
            className="min-h-0! min-w-0! outline-hidden after:absolute after:-inset-y-3.5 after:inset-x-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-brand">
            Spellcasting
          </button>
        </BlockHeader>
      )}
      {shown && (
        <div className={cn('grid gap-x-1.5 text-base font-semibold text-ink lining-nums tabular-nums', prepares ? 'grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]' : 'grid-cols-[minmax(0,1fr)_auto_auto_auto]')}>
          {/* With the first row's pt-2: 16 px of ink from the column words to the first row. */}
          <div className="col-span-full grid grid-cols-subgrid items-end pb-1.5 font-normal">
            {/* On the names' line: the symbol's slot and its gap stand before the rows' names. */}
            <Head className="items-center justify-self-start pl-6" icon={<GraduationCap size={14} aria-hidden="true" />}>Class</Head>
            <Head icon={<svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={BARS} /></svg>}>Ability</Head>
            <Head icon={<ShieldCheck size={14} aria-hidden="true" />}>DC</Head>
            <Head icon={<DieIcon face={20} size={14} className="text-ink-muted" />}>Attack</Head>
            {prepares && <Head icon={<BookOpen size={14} aria-hidden="true" />}>Prepared</Head>}
          </div>
          {casts.map((cast, i) => {
            const sheet = withSpellAbility(data, { class: cast.name });
            const dc = fifthEditionSpellSaveDCBreakdown(sheet);
            const attack = fifthEditionSpellAttackBreakdown(sheet);
            const ability = FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(cast.ability)] as Ability;
            const mod = spellcastingAbilityModifier(sheet);
            return (
              <div key={cast.name} data-class-row={cast.name} className={cn('col-span-full grid grid-cols-subgrid items-center pb-3', i > 0 ? 'border-t border-hairline pt-3' : 'pt-2')}>
                {/* One slot for every class's symbol, whatever its drawing's width: all names start on one line. */}
                <span className="flex min-w-0 items-center gap-1.5"><ClassMark name={cast.name} className="size-4.5 shrink-0" /><span className={cn('min-w-0 break-words', TRIM)}>{cast.name}</span></span>
                {/* One width for every cell: symbols and words stand on one line each, the modifier 6 px after its word. */}
                <span className="-my-1 flex w-[4.875rem] items-center justify-self-center text-ink-secondary @max-[22rem]:w-[2.625rem]" title={`${ability[0].toUpperCase()}${ability.slice(1)} ${signed(mod)}`}>
                  <AbilityIcon ability={ability} size={18} />
                  <span className={cn(TRIM, 'ml-1.5 text-sm font-bold uppercase tracking-[.05em] @max-[22rem]:sr-only')}>{abilityCode(ability)}</span>
                  <span data-ability-mod="" className={cn(TRIM, 'ml-1.5 text-sm')}>{signed(mod)}</span>
                </span>
                {figure(`${cast.name} save DC`, String(dc.total), dc, 'score')}
                {figure(`${cast.name} attack`, signed(attack.total), attack, 'modifier')}
                {prepares && (computed && cast.prepared
                  ? prepared(cast.name, counts.get(cast.name) ?? 0, cast.prepared.total, workings(`${cast.name} prepared`, String(cast.prepared.total), cast.prepared))
                  : <span />)}
              </div>
            );
          })}
          {prepares && !computed && (
            <div data-class-row="all" className="col-span-full grid grid-cols-subgrid items-center border-t border-hairline py-3">
              <span className={cn('col-span-4', TRIM)}>All classes</span>
              {prepared('All classes', total, max)}
            </div>
          )}
        </div>
      )}
      {tip && <RollPartsTip anchor={tip.el} workings={tip.workings} />}
    </div>
  );
}
