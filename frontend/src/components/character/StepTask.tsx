// Added for Mistwarden on 2027-01-02.
/** What every step of the builder begins with: its task in words, how far it is, what goes past the rules, and the words a beginner does not know. */
import { Fragment, useState, type ReactNode } from 'react';
import { ChevronDown, TriangleAlert, Undo2, WandSparkles } from 'lucide-react';
import Button from '@/components/ui/Button';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';
import { RowGroup } from '@/components/ui/Row';
import { PROSE } from '@/components/character/builder/lists';
import { cn } from '@/utils/cn';

const CAP = '[text-box:trim-both_cap_alphabetic]';

/** What goes past the rules, a line each with its symbol. Never a stop. */
export function Warnings({ of, className }: { of: readonly string[]; className?: string }) {
  return of.map((w) => (
    <p key={w} className={cn(PROSE, 'mt-3 flex max-w-[60rem] gap-1.5 text-warning-ink!', className)}><TriangleAlert className="-mt-[calc((1rem-1cap)/2)] size-4 shrink-0" aria-hidden="true" /><span className={CAP}>{w}</span></p>
  ));
}

/** The step's task in words and at the right how far it is and the suggestion (`end`). `warnings` stand in the sentences' place. */
export function Task({ title, children, end, warnings = [], undo }: { title: string; children: ReactNode; end?: ReactNode; warnings?: readonly string[]; undo?: () => void }) {
  return (
    <div data-step-task="" className="flex shrink-0 items-center gap-6 border-b border-hairline py-4 max-lg:flex-col max-lg:items-stretch max-lg:gap-4">
      <div className={cn('min-w-0', (!warnings.length || !undo) && 'flex-1')}>
        <h3 className={cn(CAP, CARD_TITLE_CLASS, 'leading-6 text-balance')}>{title}</h3>
        <div role="status"><Warnings of={warnings} /></div>
        {!warnings.length && <p className={cn(PROSE, 'mt-3 max-w-[60rem]')}>{children}</p>}
      </div>
      {warnings.length > 0 && undo && <Button type="button" variant="soft" onClick={undo} className="sm:max-lg:self-start">Undo</Button>}
      {end && <div className="ml-auto flex shrink-0 items-center gap-4 max-lg:ml-0 max-lg:flex-wrap max-lg:justify-between">{end}</div>}
    </div>
  );
}

/** "Prepared 2 of 6": neutral while open, a warning with its symbol past the rules. */
export function TaskCount({ word, count, limit, over }: { word: string; count: number; limit?: number; over?: boolean }) {
  return (
    <span className={cn('flex items-center gap-1.5 text-base font-semibold whitespace-nowrap', over ? 'text-warning-ink' : 'text-ink')}>
      {over && <TriangleAlert className="size-4.5" aria-hidden="true" />}{word}
      <span className={over ? undefined : 'font-normal text-ink-muted'}>{limit === undefined ? count : `${count} of ${limit}`}</span>
    </span>
  );
}

/** Fills what is open, and after it the way back. */
export function SuggestButton({ label, onSuggest, onUndo }: { label: string; onSuggest?: () => void; onUndo?: () => void }) {
  if (!onSuggest && !onUndo) return null;
  return onUndo
    ? <Button type="button" variant="soft" onClick={onUndo}><Undo2 className="size-4.5" aria-hidden="true" />Undo suggestion</Button>
    : <Button type="button" variant="soft" onClick={onSuggest}><WandSparkles className="size-4.5" aria-hidden="true" />{label}</Button>;
}

/** A word a beginner does not know: the word, its symbol, one or two sentences. */
export type Term = readonly [word: string, icon: ReactNode, text: string];

/** The step's words under one head that opens and closes. `start`: whether it is open until somebody presses it. */
export function HowItWorks({ title = 'How it works', rows, start }: { title?: string; rows: readonly Term[]; start: boolean }) {
  const [pressed, setPressed] = useState<boolean | null>(null);
  const open = pressed ?? start;
  return (
    <RowGroup as="div" title={<button type="button" aria-expanded={open} onClick={() => setPressed(!open)} className="relative flex items-center gap-1.5 before:absolute before:-inset-3 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"><span className={CAP}>{title}</span><ChevronDown className={cn('-my-1 size-4', open && 'rotate-180')} aria-hidden="true" /></button>}>
      {open && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-5 text-sm leading-5">
          {rows.map(([word, icon, text]) => (
            <Fragment key={word}>
              <dt className="flex items-center gap-1.5 font-semibold text-ink [&_svg]:size-3.5 [&_svg]:text-ink-secondary"><span className="-my-1 grid w-4 place-items-center">{icon}</span><span className={CAP}>{word}</span></dt>
              <dd className={cn(CAP, 'text-ink-secondary')}>{text}</dd>
            </Fragment>
          ))}
        </dl>
      )}
    </RowGroup>
  );
}
