// Added for Mistwarden on 2026-12-20.
// ============================================
// What a figure is made of, as a card at the element a mouse rests on, the keyboard reaches or a finger holds (Robin 20.12.;
// form of 22.12., nacht/skizzen/bogen-final/saves-3x.png): the roll's or figure's name with its total, a hairline, then one part
// per row with its symbol, the values centred in one column on the right. One card for the sheet's rolls, its head and a stat
// block's proficiencies. It is for the eyes: the element's own description says the same in words.
// ============================================

import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Pencil } from 'lucide-react';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { DieIcon } from '@/components/ui/DieButton';
import DiceTerm from '@/components/ui/DiceTerm';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { symbolOf, TermAmount } from '@/components/ui/TermParts';
import { hintMotion } from '@/components/ui/slideAway';
import InkIcon from '@/components/sheet-head/InkIcon';
import type { Ability } from '@/utils/levelUp';
import { abilityCode } from '@/utils/libraryRowMeta';
import { cn } from '@/utils/cn';
import { NOT_PROFICIENT } from '@/utils/breakdownText';
import type { BreakdownTerm } from '@/utils/rules/fifthEdition';
import type { RollWorkings } from './RollWorkings';

const TRIM = '[text-box:trim-both_cap_alphabetic]';
/** A sentence wraps at the width the rows give the card, it never widens it. */
const SENTENCE = 'w-0 min-w-full';
/** A value in its column, centred on the column's line. */
const VALUE = 'justify-self-center whitespace-nowrap font-bold';

/** A term's symbol in the card's slot: an ability's own, the typed figures' pencil, else the app's symbol for it. */
const symbol = (term: BreakdownTerm): ReactNode => {
  if (term.label === 'Set by hand') return <Pencil strokeWidth={1.6} />;
  return term.kind === 'ability' && term.key ? <AbilityIcon ability={term.key as Ability} size={18} /> : symbolOf(term);
};

/** One part: its symbol, its name, and its value where it has one. */
function Part({ term, name = term.label, value }: { term: BreakdownTerm; name?: ReactNode; value?: ReactNode }) {
  return (
    <>
      {/* As the sketch draws them: cut to their ink, 16 px high and no wider than 17. Alone in its slot, so the word keeps its place. */}
      <span aria-hidden="true" className="flex h-4 w-[0.96875rem] items-center justify-center text-ink-secondary [&_*]:m-0! [&_svg]:max-w-[1.0625rem] [&>span>span]:size-4!"><InkIcon size={16} cut="all">{symbol(term)}</InkIcon></span>
      <span className={cn('flex min-h-8 items-center', term.label === NOT_PROFICIENT && 'text-ink-muted')}><span className={TRIM}>{name}</span></span>{' '}
      <span className={VALUE}>{value}</span>
    </>
  );
}

const amountOf = (term: BreakdownTerm): ReactNode => (term.kind === 'die'
  ? <DiceTerm groups={[{ expression: term.label }]} />
  : <span className={cn(TRIM, 'block [&>*]:font-bold! [&>*]:normal-nums! [&>*]:lining-nums!')}><TermAmount term={term} /></span>);

function Card({ workings: { title, total, terms, dice = [], worked, notes, hints } }: { workings: RollWorkings }) {
  return (
    <div data-roll-workings className="grid grid-cols-[0.96875rem_1fr_auto] items-center gap-x-2 px-3 lining-nums">
      {title && (
        <div className="col-span-3 -mx-3 mb-1 grid h-[2.125rem] grid-cols-subgrid items-center border-b border-hairline px-3 font-bold">
          <span className={cn(TRIM, 'col-span-2')}>{title}</span>{' '}
          <span className={VALUE}><span className={cn(TRIM, 'block')}>{total}</span></span>
        </div>
      )}
      {terms.map((term, i) => <Part key={`${term.label}-${i}`} term={term} value={amountOf(term)} />)}
      {dice.map((die, i) => <Part key={`dice-${i}`} term={die} value={<DiceTerm groups={[{ expression: die.dice.startsWith('-') ? die.dice : `+${die.dice}` }]} />} />)}
      {/* A typed skill's sum starts from an ability: its symbol gets its name. */}
      {worked && <Part term={worked} name={worked.kind === 'ability' && worked.key ? `Worked out from ${abilityCode(worked.key as Ability)}` : 'Worked out'} value={amountOf(worked)} />}
      {/* Another speed is a figure and stands in the column, its unit said once in the title; every other note is a sentence under its source. */}
      {notes.map((note, i) => (note.term.kind === 'speed' ? <Part key={`note-${i}`} term={note.term} value={<span className={cn(TRIM, 'block')}>{note.text.replace(/ ft$/, '')}</span>} /> : (
        <Fragment key={`note-${i}`}>
          <Part term={note.term} />
          <span className={cn(SENTENCE, 'col-span-2 col-start-2 -mt-1 pb-1 text-ink-secondary')}>
            {note.die && <DieIcon face={note.die} size={14} className="mr-1 inline-block align-text-bottom" />}{note.text}
          </span>
        </Fragment>
      )))}
      {hints.map((hint, i) => <p key={`hint-${i}`} className={cn(SENTENCE, 'col-span-3 py-1.5 text-ink-muted')}>{hint}</p>)}
    </div>
  );
}

/** Under `anchor`, or over it where there is no room below; 8 px from the window's edges. */
export function RollPartsTip({ anchor, workings }: { anchor: HTMLElement; workings: RollWorkings }) {
  const bubble = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = bubble.current;
    if (!el) return;
    const a = anchor.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(a.left + a.width / 2 - b.width / 2, window.innerWidth - 8 - b.width));
    const top = a.bottom + 8 + b.height > window.innerHeight - 8 ? a.top - 8 - b.height : a.bottom + 8;
    // Whole pixels: half a pixel would blur the card's hairlines.
    setAt({ left: Math.round(left), top: Math.round(top) });
  }, [anchor, workings]);
  // A longer sentence gets a wider card, or it breaks into three short lines.
  const wide = [...workings.hints, ...workings.notes.map((note) => (note.term.kind === 'speed' ? '' : note.text))].some((text) => text.length > 40);
  return (
    <FloatingLayer motion={hintMotion}>
      <div ref={bubble} role="tooltip" data-roll-parts-tip style={{ position: 'fixed', left: at?.left ?? 0, top: at?.top ?? 0, visibility: at ? 'visible' : 'hidden' }}
        className={cn('pointer-events-none z-70 w-max max-w-[min(26rem,calc(100vw-1rem))] rounded-xl border border-float-edge bg-surface py-1 text-sm leading-5 text-ink antialiased shadow-[0_12px_32px_rgba(0,0,0,.6)]', wide ? 'min-w-72' : 'min-w-50')}>
        <Card workings={workings} />
      </div>
    </FloatingLayer>
  );
}
