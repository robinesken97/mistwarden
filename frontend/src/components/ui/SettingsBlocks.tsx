// Added for Mistwarden on 2026-12-12.
// ============================================
// SettingsBlocks: the page, card and row of a settings board
//
// What the campaign settings (Campaign and Rules tabs) are built from, and
// what a dashboard can import: the page shell (header with a compact Back,
// tabs, the 1360 px column), a card (title row at least 44 px high with a slot
// for an action, a note, rows below) and its rows: a label at the left, the
// control at the right (SettingsRow, 52 px with a top border) or, on a phone,
// under the label (SettingsSegRow). On/Off is a pill (OnOff), never a segment.
// Text in pills and buttons sits on its cap height, a label next to a pill on
// its x-height (text-box, Safari 17 centres the line box instead).
// ============================================

import { useId } from 'react';
import { ChevronLeft } from 'lucide-react';
import CheckChip from '@/components/ui/CheckChip';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';
import { cn } from '@/utils/cn';

/** The page's side padding: a 1360 px column from 1360 px up. */
export const PAGE_PAD = 'px-4 md:px-6 xl:px-[max(24px,calc((100%-1360px)/2))]';
/** Words centred on their cap height, for pills, buttons and titles. */
export const CAP = '[text-box:trim-both_cap_alphabetic]';
/** Mixed-case words beside a pill, a dot or an icon: the lowercase body centred. */
export const EX = '[text-box:trim-both_ex_alphabetic]';

// The spacing scale, in px: 4 / 6 / 8 / 12 / 16 / 20 / 24. Nothing in a card uses another value. Taken from the approved automation tile, library row and settings card.
//   P      the card's padding on all four sides: 16 px, 20 px from the tablet up (p-4 md:p-5)
//   head   a 44 px row at the top (HEAD): the title at the left, the action (a 44 px button) P from the top and P from the right
//   note   6 px under the head
//   rule   a hairline 12 px under the head or note, and the first block 12 px under the hairline
//   row    52 px (ROW: 44 px control + 4 px above and below) with a hairline between rows; blocks of other heights use BLOCK_ROW, the same 52 px minimum and 4 px
//   field  SettingsField: label, 6 px, control, 6 px, hint; the next field 12 px below
//   list   library rows keep their 10 px padding: the body opens with mt-0.5 and closes with -mb-2.5, which puts their content 12 px under the hairline and P above the card's edge
// The last block ends P above the card's bottom edge. Hairlines have the same space above and below. ui-check SPACING reads all of it.
export const CARD = 'rounded-[14px] border border-ink/10 bg-surface p-4 md:p-5';
export const HEAD = 'flex h-11 min-h-11 items-center justify-between gap-3';
const CARD_TITLE = 'flex items-center gap-2.5';
export const CARD_SUB = 'text-sm text-ink-muted';
export const SUB_LINE = 'text-[13px] text-ink-muted';
const BODY = { control: '', list: 'mt-0.5 -mb-2.5' } as const;
/** A row with a control at its right: 52 px, 4 px around a 44 px control, a hairline above (none on the first). */
export const ROW = 'flex min-h-[52px] items-center justify-between gap-4 border-t border-ink/10 py-1 text-[1rem] text-ink first:border-t-0';
/** A row of any other content (a ruleset picker, a heading): 52 px at least, 4 px, a hairline above. */
export const BLOCK_ROW = 'flex min-h-[52px] flex-col justify-center border-t border-ink/10 py-1 first:border-t-0';
/** A row whose control sits at its right from the tablet up, under its label (6 px) on a phone. */
export const SEG_ROW = 'flex min-h-[52px] flex-col gap-1.5 border-t border-ink/10 py-1 text-[1rem] text-ink first:border-t-0 md:flex-row md:items-center md:justify-between md:gap-4';
/** A row whose control wraps under its label until 1280 px (four chips beside a label need that width), then sits at its right. */
export const SEG_ROW_XL = 'flex min-h-[52px] flex-col gap-1.5 border-t border-ink/10 py-1 text-[1rem] text-ink first:border-t-0 xl:flex-row xl:items-center xl:justify-between xl:gap-4';
/** The boards' darker, outlined track for segments. */
export const TRACK = 'bg-canvas! ring-1 ring-inset ring-ink/10';
/** The same track on a segment control inside a tile or row, 44 px high in a row. */
export const TRACK_SEG = '[&_[role=radiogroup]]:bg-canvas [&_[role=radiogroup]]:ring-1 [&_[role=radiogroup]]:ring-inset [&_[role=radiogroup]]:ring-ink/10';
/** A segment control in a SettingsSegRow: 336 px wide from the tablet up, the row's width on a phone. */
/** A segment control's track 44 px high, so a row around it is 52 px with 4 px. */
export const SEG_44 = '[&_[role=radiogroup]]:h-11 [&_[role=radiogroup]]:items-center';
export const SEG = cn('w-full md:w-[336px] md:shrink-0', SEG_44, TRACK_SEG);
/** A text box in a settings card: 48 px high. */
export const FIELD = 'min-h-12 w-full bg-canvas! text-base';

export interface SettingsTab { id: string; label: string }

interface SettingsPageProps {
  /** The campaign's (or dashboard's) name; it may wrap. */
  title: string;
  onBack: () => void;
  tabs: readonly SettingsTab[];
  tab: string;
  onTab: (id: string) => void;
  /** Names the page for screen readers; no visible heading under the tabs. */
  heading: string;
  /** Under the heading, a line saying how changes are kept. */
  note?: string;
  children: React.ReactNode;
}

/** Header (Back at the right), tabs and the column the cards sit in. */
export function SettingsPage({ title, onBack, tabs, tab, onTab, heading, note, children }: SettingsPageProps) {
  return (
    <div className="min-h-page bg-canvas text-ink">
      <header className={cn('flex min-h-16 items-center gap-3 border-b border-ink/10 py-2 xl:gap-3.5', PAGE_PAD)}>
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-brand/18 font-bold text-brand-ink"><span className={CAP}>M</span></span>
        <span className="min-w-0 flex-1 break-words font-heading text-lg font-semibold xl:text-xl">{title}</span>
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to the table"
          className="inline-flex h-11 shrink-0 items-center gap-2 rounded-[10px] border border-ink/15 bg-surface-light pl-3 pr-4 text-[1rem] font-medium text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand"
        >
          <ChevronLeft className="size-[18px]" aria-hidden="true" />
          <span className={CAP}>Table</span>
        </button>
      </header>

      <nav aria-label="Settings sections" className={cn('border-b border-ink/10 py-2.5 xl:py-3', PAGE_PAD)}>
        {/* Equal columns on a phone, so the row is flush; the tabs' own width from the tablet up. */}
        <div className="grid gap-1.5 md:flex" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => onTab(t.id)}
              className={cn(
                'inline-flex h-11 items-center justify-center rounded-[10px] px-2 text-[1rem] md:px-4 focus-visible:outline-2 focus-visible:outline-brand',
                tab === t.id ? 'bg-brand/16 font-semibold text-ink ring-1 ring-inset ring-brand/55' : 'text-ink-secondary hover:bg-ink/5',
              )}
            >
              <span className={CAP}>{t.label}</span>
            </button>
          ))}
        </div>
      </nav>

      <main className={cn('flex flex-col gap-4 pt-5 pb-8 xl:gap-5 xl:pt-6', PAGE_PAD)}>
        <h1 className="sr-only">{heading}</h1>
        {note && <p className="text-sm text-ink-muted">{note}</p>}
        {children}
      </main>
    </div>
  );
}

interface SettingsCardProps {
  title: string;
  /** A line under the title. */
  note?: React.ReactNode;
  /** The note's id, for a control it describes. */
  noteId?: string;
  /** At the right of the head (an Invite button): a 44 px control, P from the top and the right. */
  action?: React.ReactNode;
  tone?: 'default' | 'danger';
  /** What the body holds: rows and fields (default) or library rows (their own 10 px padding). */
  body?: keyof typeof BODY;
  className?: string;
  children?: React.ReactNode;
}

/** A card: head, note, a hairline, then the body. Its body is a column that fills what is left of a tall card. */
export function SettingsCard({ title, note, noteId, action, tone = 'default', body = 'control', className, children }: SettingsCardProps) {
  const titleId = useId();
  return (
    <section data-card="" className={cn(CARD, 'flex flex-col', tone === 'danger' && 'border-danger/45', className)} aria-labelledby={titleId}>
      <div className={HEAD}>
        <h2 id={titleId} className={cn(CARD_TITLE, tone === 'danger' ? CARD_TITLE_CLASS.replace('text-brand-ink', 'text-danger-ink') : CARD_TITLE_CLASS)}><span className={EX}>{title}</span></h2>
        {action}
      </div>
      {note && <p id={noteId} className={cn(CARD_SUB, 'mt-1.5')}>{note}</p>}
      <hr className="my-3 border-0 border-t border-ink/10" />
      <div className={cn('flex flex-1 flex-col', BODY[body])}>{children}</div>
    </section>
  );
}

interface SettingsFieldProps {
  label: React.ReactNode;
  htmlFor: string;
  /** A grey line under the control. */
  hint?: React.ReactNode;
  /** Fills what is left of a tall card (a description box). */
  grow?: boolean;
  className?: string;
  children: React.ReactNode;
}

/** Label, control and hint: label 6 px over the control, hint 6 px under it, the next field 12 px below. */
export function SettingsField({ label, htmlFor, hint, grow, className, children }: SettingsFieldProps) {
  return (
    <div className={cn('flex flex-col [&+&]:mt-3', grow && 'flex-1', className)}>
      <label htmlFor={htmlFor} className="mb-1.5 flex items-center text-sm text-ink-muted"><span className={EX}>{label}</span></label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

interface SettingsRowProps {
  label: string;
  /** A grey line under the label. */
  hint?: string;
  className?: string;
  children: React.ReactNode;
}

/** A label at the left and its control at the right. */
export function SettingsRow({ label, hint, className, children }: SettingsRowProps) {
  return (
    <div className={cn(ROW, className)}>
      {hint ? <span className="flex flex-col gap-1">{label}<span className={SUB_LINE}>{hint}</span></span> : <span className={EX}>{label}</span>}
      {children}
    </div>
  );
}

/** A row with a text or field at the left and a 240 px action (a button) at the right from the tablet up, under it on a phone; the same hairline and 4 px as every row. */
export function SettingsSplitRow({ children, action, align = 'center' }: { children: React.ReactNode; action: React.ReactNode; align?: 'center' | 'end' }) {
  return (
    <div className={cn('grid min-h-[52px] gap-3 border-t border-ink/10 py-1 first:border-t-0 md:grid-cols-[minmax(0,1fr)_240px]', align === 'end' ? 'items-end' : 'items-center')}>
      {children}
      {action}
    </div>
  );
}

/** A label (and an optional grey line) with a segment control at its right, under it on a phone. */
export function SettingsSegRow({ label, hint, children }: { label: React.ReactNode; hint?: string; children: React.ReactNode }) {
  return (
    <div className={SEG_ROW}>
      {hint ? <span className="flex flex-col gap-1">{label}<span className={SUB_LINE}>{hint}</span></span> : <span>{label}</span>}
      {children}
    </div>
  );
}

/** An On/Off pill, 80 px wide and 44 high. */
export function OnOff({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  return (
    <CheckChip aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="min-h-11! w-20">
      {checked ? 'On' : 'Off'}
    </CheckChip>
  );
}
