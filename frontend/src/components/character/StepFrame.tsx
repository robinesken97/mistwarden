/**
 * The window of a flow with steps (sketch nacht/skizzen/bauen): the rail of steps, the head with what is chosen, the
 * body in one or two columns and the footer with the step track. The character builder and the level-up share it.
 * A phone keeps the same blocks: the rail opens from "Steps", "Create as it is" stands behind "...".
 * Editing a stored character (`onSave`) saves from every step, with the primary button at the footer's end.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, List, Minus, MoreHorizontal, TriangleAlert, UserPlus, X, type LucideIcon } from 'lucide-react';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import StepTrack from '@/components/ui/StepTrack';
import TitleTile from '@/components/ui/TitleTile';
import { UnsavedDialog } from '@/components/common/ConfirmDialog';
import { moveFocus } from '@/components/ui/menu';
import { useScrollMore, type ScrollMore } from '@/components/ui/ScrollCue';
import { TABLE_CARD } from '@/constants/layout';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';
import { cn } from '@/utils/cn';
import { windowMotion, menuMotion, useMotionRef } from '@/components/ui/slideAway';

export interface FrameStep {
  id: string;
  /** Short word: the rail, the track and the footer's buttons. */
  label: string;
  /** Says what the step is about; heard, not drawn. */
  title: string;
  /** Drawn 17 px in the rail. */
  icon: ReactNode;
  /** Beside the steps, not one of them (every field at once): last in the rail, under a hairline, not counted by the track. */
  apart?: boolean;
}

export interface StepFrameProps {
  /** The window's name and its head line. */
  title: string;
  icon: LucideIcon;
  steps: FrameStep[];
  index: number;
  /** A finished or skipped step's mark on the rail, by index. */
  marks: ReadonlyArray<'done' | 'skipped' | undefined>;
  /** Choices still open, by step index: an empty ring replaces the mark, and the open step's footer counts them. */
  open?: Record<number, number>;
  /** What differs from the rules, by step index, counted: a warning replaces the mark. */
  differs?: Record<number, number>;
  /** What is still open on the step shown and its head does not count already ("2 cantrips"), empty for nothing. Left out: all of `open`. */
  left?: string;
  /** What is chosen, as the head's line. */
  facts: string[];
  onStep: (index: number) => void;
  /** Steps are only ever gone back to: the later ones are dimmed and take no press. */
  backOnly?: boolean;
  onNext: () => void;
  /** Left out, or on the last step, there is no Skip. */
  onSkip?: () => void;
  /** The last step's button, and while it works. */
  finish: string;
  finishing: string;
  busy?: boolean;
  /** What went wrong: over the footer, where it is always seen. */
  problem?: ReactNode;
  /** A word on the step that holds nothing up. */
  note?: ReactNode;
  /** The step is not complete: Next (or the last button) is off. */
  nextDisabled?: boolean;
  /** Ends the flow early with what is chosen. */
  onCreateNow?: () => void;
  /** Editing a stored character: `finish` stands beside Next on every step and saves. */
  onSave?: () => void;
  /** A change can be given up: a Cancel beside Next on every step, on a phone in Back's place on the first. It does what the X does. */
  cancel?: boolean;
  /** Something is chosen that closing loses: Cancel, the X and Escape ask first, in these words where they say what. */
  unsaved?: boolean | string;
  /** Awaited before Cancel, the X and Escape do anything; false, and the window stays as it is. */
  beforeLeave?: () => Promise<boolean>;
  onClose: () => void;
  /** Closing leads to the table one came from: the close button says so, and the first step's Back does it too. */
  toTable?: boolean;
  /** A step's body: StepColumns. */
  children: ReactNode;
}

const CAP = '[text-box:trim-both_cap_alphabetic]';
/** Under the head's line, over the footer's, or both. */
const FADE: Record<ScrollMore, string | undefined> = {
  none: undefined,
  start: '[mask-image:linear-gradient(transparent,#000_24px)]',
  end: '[mask-image:linear-gradient(#000_calc(100%_-_32px),transparent)] max-sm:[mask-image:linear-gradient(#000_calc(100%_-_72px),transparent)]',
  both: '[mask-image:linear-gradient(transparent,#000_24px,#000_calc(100%_-_32px),transparent)] max-sm:[mask-image:linear-gradient(transparent,#000_24px,#000_calc(100%_-_72px),transparent)]',
};

/** A scrolling column that fades out where more lies past its ends. */
function Column({ children }: { children: ReactNode }) {
  const { ref, more } = useScrollMore<HTMLDivElement>(undefined, 'y', 8);
  return (
    // Fields stand in the middle of their column (rules §5). A head or note that opens the column stands 28 px under the line above, the column's own 16 counted.
    // A head after an add row or a list of values (phone, stacked columns) counts the 12 px that row has under its ink.
    <div ref={ref} className={cn('fields-mid min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-3 -mx-3 pt-4 pb-4 [&>.row-group:first-child>.group-head]:[--sub-above:1rem] [&>:first-child_.row-group:first-child>.group-head]:[--sub-above:1rem] [&_.row-group:has(>button:last-child,>[data-row-air]:last-child)+.row-group>.group-head]:[--sub-above:0.75rem] sm:[&>p:first-child]:mt-3 sm:[&>:first-child>p:first-child]:mt-3', FADE[more])}>
      {children}
    </div>
  );
}

/** The columns give up their own height and scrolling where the window is too low for them under `top` (a phone on its side, a page zoomed in). */
const LOW = {
  body: '[@media(max-height:700px)]:overflow-y-auto',
  columns: '[@media(max-height:700px)]:flex-none [@media(max-height:700px)]:[&>*]:overflow-visible',
};

/** Under a `top` that ends in a row, the columns' first heads and the line between them count the 12 px that row has under its ink. */
const UNDER_ROW = '[&>:first-child:has(>.row-group:last-child)+div>div>.row-group:first-child>.group-head]:[--sub-above:1.75rem] [&>:first-child:has(>.row-group:last-child)+div>[data-divider]]:mt-3';

/**
 * A step's body: one or two columns that scroll on their own, under `top`; a phone has one column. In a low window `top` and the
 * columns scroll as one, by CSS alone: an on-screen keyboard makes a window low, and a field drawn anew would lose it.
 */
export function StepColumns({ children, aside, top, task, left, halves, wide }: { /** The step's task (StepTask): over both columns. */ task?: ReactNode; /** The list's width, where the detail takes the rest. */ left?: string; children: ReactNode; aside?: ReactNode; top?: ReactNode; /** Two equal columns, not a list beside its detail. */ halves?: boolean; /** The detail holds rows of numbers: as wide on a tablet as on a desktop. */ wide?: boolean }) {
  const phone = useMediaQuery('(max-width: 639px)');
  const body = useScrollMore<HTMLDivElement>(undefined, 'y', 8);
  if (phone) return <Column>{task ? <><div className="-mt-4">{task}</div><div className="pt-4">{top}{children}</div></> : <>{top}{children}</>}{aside}</Column>;
  const scrolls = !!(top || task);
  return (
    <div ref={body.ref} data-step-body="" className={cn('-mx-3 flex min-h-0 flex-1 flex-col px-3', scrolls && LOW.body, !!top && UNDER_ROW, FADE[body.more])}>
      {task}
      {top && <div className="shrink-0 pt-4">{top}</div>}
      <div style={left ? { '--left': left } as CSSProperties : undefined} className={cn('grid min-h-0 flex-1 grid-cols-1', aside ? cn('gap-x-6', left ? 'grid-cols-[var(--left)_1px_minmax(0,1fr)]' : halves ? 'grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)]' : cn(/* The list: 51rem, its longest row on one line in both halves. The details: the rest, up to two columns of reading text. */ 'lg:grid-cols-[minmax(0,1fr)_1px_clamp(22.5rem,100%_-_54.0625rem,74rem)]', wide ? 'grid-cols-[minmax(0,1fr)_1px_22.5rem]' : 'grid-cols-[minmax(0,1fr)_1px_19.5rem]')) : '', scrolls && LOW.columns)}>
        <Column>{children}</Column>
        {/* Two columns with different jobs are parted by a hairline in the middle of the gap. */}
        {aside && <span aria-hidden="true" data-divider="" className="my-6 bg-hairline" />}
        {aside && <Column>{aside}</Column>}
      </div>
    </div>
  );
}

function Badge({ open, differs, mark }: { open: boolean; differs: boolean; mark?: 'done' | 'skipped' }) {
  if (differs) return <span aria-hidden="true" data-mark="differs" className="absolute -right-[17px] -bottom-1 grid size-4.5 place-items-center rounded-full bg-surface text-warning-ink"><TriangleAlert className="size-3.5" strokeWidth={2.5} /></span>;
  if (open) return <span aria-hidden="true" data-mark="open" className="absolute -right-[15px] -bottom-0.5 size-3.5 rounded-full border-2 border-accent bg-surface shadow-[0_0_0_2px_var(--color-surface)]" />;
  if (!mark) return null;
  return (
    <span aria-hidden="true" data-mark={mark}
      className={cn('absolute -right-[15px] -bottom-0.5 flex size-3.5 items-center justify-center rounded-full shadow-[0_0_0_2px_var(--color-surface)]',
        mark === 'done' ? 'bg-accent text-accent-text' : 'bg-fill-on text-ink-muted')}>
      {mark === 'done' ? <Check className="size-2.5" strokeWidth={3.5} /> : <Minus className="size-2.5" strokeWidth={3.5} />}
    </span>
  );
}

const things = (n: number) => (n === 1 ? '1 thing differs from the rules' : `${n} things differ from the rules`);
const choices = (n: number) => `${n} ${n === 1 ? 'choice' : 'choices'}`;

export default function StepFrame({ title, icon, steps, index, marks, open = {}, differs = {}, left, facts, onStep, backOnly = false, onNext, onSkip, finish, finishing, busy = false, nextDisabled = false, onCreateNow, onSave, cancel = false, unsaved = false, beforeLeave, onClose, toTable = false, problem, note, children }: StepFrameProps) {
  // Escape waits for a running save, as the X does.
  const [asking, setAsking] = useState(false);
  const away = unsaved ? () => setAsking(true) : onClose;
  const leave = beforeLeave ? () => void beforeLeave().then((ok) => { if (ok) away(); }) : away;
  const frame = useFocusTrap(true, busy ? undefined : leave);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const rail = useFocusTrap(stepsOpen, () => setStepsOpen(false)) as RefObject<HTMLElement | null>;
  const menu = useFocusTrap(menuOpen, () => setMenuOpen(false));
  const moreMenu = useMotionRef(menuMotion, menu);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  const step = steps[index];
  const track = steps.filter((s) => !s.apart);
  const last = index >= track.length - 1;
  const previous = steps[index - 1];
  const editing = !!onSave;
  // On a phone the facts have a row of their own under the title, which then has room beside it.
  const stacked = editing || cancel;
  const phone = useMediaQuery('(max-width: 639px)');
  const cancelFirst = cancel && phone && !previous;

  // A change of step puts the keyboard and a screen reader at the new step's head.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setStepsOpen(false);
    heading.current?.focus({ preventScroll: true });
  }, [index]);

  return createPortal(
    <div ref={windowMotion} className="fixed inset-0 z-50 bg-canvas text-ink">
      <div ref={frame} role="dialog" aria-modal="true" aria-label={title}
        className="relative flex h-full w-full sm:gap-2 sm:p-2">
        {stepsOpen && <div className="absolute inset-0 z-10 sm:hidden" onClick={() => setStepsOpen(false)} />}
        <nav ref={rail} aria-label="Steps" onKeyDown={moveFocus}
          className={cn(TABLE_CARD, 'shrink-0 self-start p-1 sm:min-w-23 sm:px-0.5 sm:max-h-full sm:overflow-y-auto', stepsOpen ? cn('max-sm:absolute max-sm:right-2 max-sm:z-20 max-sm:w-60 max-sm:overflow-y-auto',
            // With the facts under the title the menu opens over them, never through a line.
            stacked ? 'max-sm:top-[53px] max-sm:max-h-[calc(100%_-_61px)]' : 'max-sm:top-[68px] max-sm:max-h-[calc(100%_-_76px)]') : 'max-sm:hidden')}>
          <ol className="flex flex-col gap-1">
            {steps.map((s, i) => (
              <li key={s.id} className={cn(s.apart && 'mt-1 border-t border-hairline pt-2')}>
                <button type="button" aria-disabled={(backOnly && i > index) || undefined} onClick={() => { if (backOnly && i > index) return; setStepsOpen(false); onStep(i); }} aria-current={i === index ? 'step' : undefined}
                  aria-label={`${s.label}${marks[i] ? ` (${marks[i]})` : ''}`} title={differs[i] ? `${things(differs[i])}.` : open[i] ? `${choices(open[i])} open.` : undefined}
                  className={cn('flex w-full items-center rounded-xl text-xs font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
                    'sm:h-14 sm:short:h-[2.625rem] sm:flex-col sm:justify-center sm:gap-1.5 sm:px-2 sm:whitespace-nowrap max-sm:h-11 max-sm:px-3 max-sm:text-base', editing ? 'max-sm:gap-1.5' : 'max-sm:gap-4',
                    i === index ? 'bg-fill-on text-brand-ink' : backOnly && i > index ? 'cursor-default text-ink-muted opacity-50' : 'text-ink-muted hover:bg-fill hover:text-ink')}>
                  {/* Editing has no marks, so the word stands 6 px from its symbol; else the gap holds the mark. */}
                  <span aria-hidden="true" className={cn('relative flex h-[1.0625rem] w-5 shrink-0 items-center justify-center [&>svg]:size-[1.0625rem]', editing && 'max-sm:w-[1.0625rem]')}>
                    {s.icon}
                    <Badge open={!!open[i]} differs={!!differs[i]} mark={i === index ? undefined : marks[i]} />
                  </span>
                  <span className={cn(CAP, !editing && 'max-sm:ml-1')}>{s.label}</span>
                  {editing && i === index && <Check className="ml-auto size-4 shrink-0 sm:hidden" aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <div className={cn(TABLE_CARD, 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden max-sm:rounded-none max-sm:border-0')}>
          <header className={cn('flex shrink-0 items-center gap-3 border-b border-hairline p-4 max-sm:gap-2 short:py-1.5', stacked && 'max-sm:flex-wrap')}>
            <TitleTile icon={icon} className="rounded-lg short:hidden" />
            {/* A low window (a phone on its side): head and foot are one line high each, for the step itself. */}
            {/* On a phone the text still starts where the rows' text does, 12 px after the tile, or the facts have a row of their own under it. */}
            <div className={cn('flex min-w-0 flex-1 flex-col gap-3 max-sm:ml-1 short:flex-row short:items-center short:gap-4', stacked && 'max-sm:contents')}>
              <h1 className={cn(CAP, CARD_TITLE_CLASS, 'leading-5 short:shrink-0', stacked && 'max-sm:ml-1 max-sm:min-w-0 max-sm:flex-1')}>{title}</h1>
              {facts.length > 0 && <p data-facts className={cn('min-w-0 overflow-x-clip text-sm leading-5 whitespace-nowrap text-ink-muted', stacked && 'max-sm:order-last max-sm:mt-1 max-sm:basis-full')}>
                {/* Pulled left by a separator's width, so that the one at the start of a line is clipped away. */}
                <span className="flex items-center max-sm:-ml-[9px] max-sm:flex-wrap max-sm:gap-y-3">
                  {facts.map((fact, i) => (
                    <span key={i} className={cn(CAP, 'min-w-0 overflow-x-clip text-ellipsis max-sm:mr-2 max-sm:border-l max-sm:border-hairline max-sm:pl-2',
                      i > 0 && 'sm:ml-2 sm:border-l sm:border-hairline sm:pl-2')}>{fact}</span>
                  ))}
                </span>
              </p>}
            </div>
            <Button type="button" variant="soft-ghost" className="-my-0.5 !px-2 sm:hidden" aria-expanded={stepsOpen} aria-label="Steps" onClick={() => setStepsOpen((o) => !o)}>
              <List className={cn('size-4 shrink-0', !onCreateNow && !cancel && 'ink-gap')} aria-hidden="true" />{/* Beside the menu, or a title as long as "Change background", a phone has no room for the word too. */}<span className={cn(CAP, (onCreateNow || cancel) && 'sr-only')}>Steps</span>
            </Button>
            <div className="-my-0.5 flex shrink-0 items-center gap-3 sm:gap-3.5">
              {onCreateNow && <Button type="button" variant="soft-ghost" className="max-sm:hidden" disabled={busy} onClick={onCreateNow}>Create as it is</Button>}
              {onCreateNow && <IconButton ghost size="hit" icon={MoreHorizontal} label="More" aria-haspopup="menu" aria-expanded={menuOpen} className="sm:hidden [&>svg]:size-5" onClick={() => setMenuOpen((o) => !o)} />}
              <IconButton ghost size="hit" icon={X} label={toTable ? 'Back to the table' : 'Close'} disabled={busy} onClick={leave} className="-mr-[2px] sm:-mr-[7px] [&>svg]:size-5" />
            </div>
          </header>

          {menuOpen && (
            <>
              <div className="absolute inset-0 z-10" data-menu-backdrop="" onClick={() => setMenuOpen(false)} />
              <div ref={moreMenu} role="menu" aria-label="More" className="absolute right-2 top-16 z-20 min-w-48 rounded-xl border border-float-edge bg-surface p-1 shadow-[0_12px_32px_rgba(0,0,0,.6)]">
                <button type="button" role="menuitem" disabled={busy} onClick={() => { setMenuOpen(false); onCreateNow?.(); }} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-base hover:bg-fill focus-visible:bg-fill">
                  <UserPlus className="size-[18px] shrink-0" aria-hidden="true" /><span className={CAP}>Create as it is</span>
                </button>
              </div>
            </>
          )}

          <h2 ref={heading} tabIndex={-1} data-autofocus className="sr-only">{step.title}</h2>
          <main className="flex min-h-0 flex-1 flex-col px-4">{children}</main>

          {problem && <p role="alert" className="shrink-0 border-t border-hairline px-4 py-3 text-sm leading-5 text-danger-ink">{problem}</p>}
          {note && <p role="status" className="shrink-0 border-t border-hairline px-4 py-3 text-sm leading-5 text-balance text-ink-muted">{note}</p>}
          <footer className="flex shrink-0 items-center gap-6 border-t border-hairline p-4 max-sm:flex-wrap max-sm:gap-2 sm:short:py-1.5">
            {/* A long last button takes a line of its own on a phone: Back then fills its line too. */}
            {cancelFirst ? <Button type="button" variant="soft" className="min-w-0 grow" disabled={busy} onClick={leave}>Cancel</Button> : <Button type="button" variant="soft" className="min-w-28 max-sm:min-w-0 max-sm:grow disabled:opacity-100 disabled:text-ink-muted" disabled={(!previous && !toTable) || busy}
              aria-label={previous ? `Back: ${previous.label}` : toTable ? 'Back to the table' : 'Back'} onClick={() => (previous ? onStep(index - 1) : leave())}>
              <ArrowLeft className="ink-gap -ml-[.1875rem] size-[1.125rem] shrink-0" aria-hidden="true" />
              <span className={cn(CAP, 'max-sm:hidden')}>{previous?.label ?? (toTable ? 'Table' : 'Back')}</span><span className={cn(CAP, 'sm:hidden')}>Back</span>
            </Button>}
            {step.apart ? <span className="flex-1 max-sm:hidden" />
              : <StepTrack className="min-w-0 flex-1 max-sm:order-first max-sm:w-[calc(100%_+_4px)] max-sm:flex-none" labels={track.map((s) => s.label)} current={index} onBack={onStep} disabled={busy} />}
            {(differs[index] || (left ?? open[index])) ? (
              <p data-left="" className={cn('flex shrink-0 items-center gap-1.5 text-sm leading-5 max-sm:order-first max-sm:w-full max-sm:justify-center max-sm:py-1 sm:-mr-3 sm:after:ml-2.5 sm:after:h-7 sm:after:w-px sm:after:bg-hairline', differs[index] ? 'text-warning-ink' : 'text-ink-muted')}>
                {differs[index] ? <><TriangleAlert className="size-4 shrink-0" aria-hidden="true" /><span className={CAP}>{things(differs[index])}</span></> : <span className={CAP}>{`${left ?? choices(open[index])} left`}</span>}
              </p>
            ) : null}
            <div className="flex shrink-0 items-center gap-2 max-sm:flex-[999_1_0%]">
              {onSkip && !last && <Button type="button" variant="soft-ghost" className="sm:-ml-3 !px-3" disabled={busy} onClick={onSkip}>Skip</Button>}
              {cancel && !phone && <Button type="button" variant="soft-ghost" className="-ml-3 !px-3" disabled={busy} onClick={leave}>Cancel</Button>}
              {!(editing && last) && <Button type="button" variant={editing ? 'soft' : 'soft-accent'} className="max-sm:flex-1" loading={last && busy} disabled={busy || nextDisabled} aria-label={last ? undefined : `Next: ${steps[index + 1].label}`} onClick={onNext}>
                {last ? <>{!busy && <Check className="ink-gap size-[1.125rem] shrink-0" aria-hidden="true" />}<span className={CAP}>{busy ? finishing : finish}</span></>
                  : <><span className={CAP}>{steps[index + 1].label}</span><ArrowRight className="-mr-[.1875rem] -ml-1.5 size-[1.125rem] shrink-0" aria-hidden="true" /></>}
              </Button>}
              {onSave && <Button type="button" variant="soft-accent" className={cn(last && 'max-sm:flex-1')} loading={busy} onClick={onSave}>{busy ? finishing : finish}</Button>}
            </div>
          </footer>
        </div>
      </div>
      <UnsavedDialog isOpen={asking} message={typeof unsaved === 'string' ? unsaved : undefined} onConfirm={onClose} onCancel={() => setAsking(false)} />
    </div>,
    document.body,
  );
}
