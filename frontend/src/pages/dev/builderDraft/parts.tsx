// Added for Mistwarden on 2027-01-02.
/** What the drafts of the builder's steps share: the step's task over both columns, the two columns, the help and its terms. */
import { Fragment, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import Button from '@/components/ui/Button';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';
import { useScrollMore } from '@/components/ui/ScrollCue';
import { PROSE } from '@/components/character/builder/lists';
import { cn } from '@/utils/cn';

const CAP = '[text-box:trim-both_cap_alphabetic]';

/** The step's task in words, what Skip does, and at the right how far it is and the suggestion. */
export function Task({ title, children, end, warning, undo }: { title: string; children: ReactNode; end?: ReactNode; /** What goes past the rules, in the sentences' place: nothing under it moves. */ warning?: ReactNode; undo?: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-6 border-b border-hairline py-4 max-sm:flex-col max-sm:items-stretch max-sm:gap-4">
      <div className={cn('min-w-0', !warning && 'flex-1')}>
        <h3 className={cn(CAP, CARD_TITLE_CLASS, 'leading-6')}>{title}</h3>
        <p role={warning ? 'status' : undefined} className={cn(PROSE, 'mt-3 max-w-[60rem]', !!warning && 'flex gap-1.5 text-warning-ink!')}>{warning ? <><TriangleAlert className="-mt-[calc((1rem-1cap)/2)] size-4 shrink-0" aria-hidden="true" /><span className={CAP}>{warning}</span></> : children}</p>
      </div>
      {warning && undo && <Button type="button" variant="soft" onClick={undo}>Undo</Button>}
      {end && <div className="ml-auto flex shrink-0 items-center gap-4 max-sm:ml-0 max-sm:justify-between">{end}</div>}
    </div>
  );
}

function Column({ children, className }: { children: ReactNode; className?: string }) {
  const { ref, more } = useScrollMore<HTMLDivElement>(undefined, 'y', 8);
  return (
    <div ref={ref} className={cn('-mx-3 min-h-0 min-w-0 overflow-y-auto overscroll-contain px-3 pt-4 pb-4 max-sm:overflow-visible max-sm:[mask-image:none] [&>.row-group:first-child>.group-head]:[--sub-above:1rem] [&>div>.row-group:first-child>.group-head]:[--sub-above:1rem] min-[140rem]:[&>div>.row-group>.group-head]:[--sub-above:1rem]',
      (more === 'end' || more === 'both') && 'sm:[mask-image:linear-gradient(#000_calc(100%_-_32px),transparent)]', className)}>{children}</div>
  );
}

/** The choice at the left as wide as `left` says, what it means at the right over the rest, one divider between. A phone: one under the other. */
export function Halves({ left, children, aside }: { left: string; children: ReactNode; aside: ReactNode }) {
  return (
    <div style={{ '--left': left, '--sheet-accent': 'var(--color-accent)' } as React.CSSProperties} className="grid min-h-0 flex-1 gap-x-6 sm:grid-cols-[var(--left)_1px_minmax(0,1fr)] max-sm:block max-sm:overflow-y-auto max-sm:px-3 max-sm:-mx-3">
      <Column>{children}</Column>
      <span aria-hidden="true" data-divider="" className="my-6 bg-hairline max-sm:hidden" />
      {aside && <Column>{aside}</Column>}
    </div>
  );
}

/** Words a beginner does not know, each in one or two sentences. */
export function Terms({ rows }: { rows: ReadonlyArray<readonly [string, ReactNode, string]> }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-3 text-sm leading-5">
      {rows.map(([word, icon, text]) => (
        <Fragment key={word}>
          <dt className="flex items-center gap-1.5 font-semibold text-ink [&_svg]:size-3.5 [&_svg]:text-ink-secondary"><span className="grid w-4 place-items-center">{icon}</span><span>{word}</span></dt>
          <dd className="text-ink-secondary">{text}</dd>
        </Fragment>
      ))}
    </dl>
  );
}
