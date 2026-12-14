// Added for Mistwarden on 2026-12-12.
// ============================================
// SettingsBlocks: the page, section and row of a settings board
//
// What the campaign settings (Campaign and Rules tabs) are built from, and
// what a dashboard can import: the page shell (header with a compact Back,
// tabs, the 1360 px column), a section (a bold heading with a slot for an
// action, a note, rows below; no frame) and its rows: a label with a grey line
// under it at the left, the control at the right (SettingsRow) or, on a phone,
// under the label (SettingsSegRow). On/Off is a switch (OnOff), never a segment.
// The flat look Robin approved on 13.12. (style B): hairlines between rows,
// none above the first, 16 px above and below each row, 16 px between label
// and control. Text in buttons sits on its cap height, a label next to a
// switch on its x-height (text-box, Safari 17 centres the line box instead).
// ============================================

import { useId } from 'react';
import { ChevronLeft } from 'lucide-react';
import { cn } from '@/utils/cn';
import { BlockHeader } from './Block';

/** The page's side padding: a 1360 px column from 1360 px up. */
export const PAGE_PAD = 'px-4 md:px-6 xl:px-[max(24px,calc((100%-1360px)/2))]';
/** Words centred on their cap height, for pills, buttons and titles. */
export const CAP = '[text-box:trim-both_cap_alphabetic]';
/** Mixed-case words beside a pill, a dot or an icon: the lowercase body centred. */
export const EX = '[text-box:trim-both_ex_alphabetic]';
/** A field label: cap top to the bottom of the letters that hang (y, p, g), so the 6 px to the field are measured from its ink. */
const LABEL = '[text-box:trim-both_cap_text]';

// The spacing scale, in px: 4 / 6 / 8 / 12 / 16 / 20 / 24. Nothing in a section uses another value.
//   head   the bold heading, 24 px high; an action at its right (a 44 px button) overhangs it by 10 px above and below, so titles line up across sections
//   note   14/20 grey, 6 px under the heading, then 8 px to the first row
//   row    16 px above and below its text block (label 16/20, grey line 14/20 4 px under it), a hairline between rows and none above the first; the control sits at the right, 16 px from the label, centred on the text block
//   field  SettingsField: label, 6 px, control, 6 px, hint; the next field 12 px below
//   list   library rows keep their 10 px padding: the body closes with -mb-2.5
// Sections sit 24 px apart. Hairlines have the same space above and below. ui-check SPACING reads all of it.
export const CARD = 'flex flex-col';
export const HEAD = 'flex min-h-6 items-center justify-between gap-3';
export const CARD_SUB = 'text-sm text-ink-muted';
export const SUB_LINE = 'text-sm leading-5 text-ink-muted';
const BODY = { control: '', fields: 'pt-2', list: '-mb-2.5' } as const;
/** A row with a control at its right: a hairline above (none on the first), 16 px above and below. */
export const ROW = 'flex items-center justify-between gap-4 border-t border-ink/10 py-4 text-[1rem] leading-5 text-ink first:border-t-0';
/** A row of any other content (a ruleset picker, a heading). */
export const BLOCK_ROW = 'flex flex-col justify-center border-t border-ink/10 py-4 first:border-t-0';
/** A row whose control sits at its right from the tablet up, under its label (12 px) on a phone. */
export const SEG_ROW = 'flex flex-col gap-3 border-t border-ink/10 py-4 text-[1rem] leading-5 text-ink first:border-t-0 md:flex-row md:items-center md:justify-between md:gap-4';
/** What a segment looks like in a settings row: the chosen one filled, the others plain on the track. */
const SEG_FILLED = '[&_[role=radio]]:rounded-lg [&_[role=radio]]:text-ink-secondary [&_[role=radio][aria-checked=true]]:bg-fill-on [&_[role=radio][aria-checked=true]]:text-ink [&_[role=radio][aria-checked=true]]:ring-0 [&_[role=radio][aria-checked=true]]:shadow-none';
/** The filled track for a segment control that is the radiogroup itself (the ruleset picker). */
export const TRACK = cn('bg-fill! rounded-[10px]! p-0.5! gap-0.5!', SEG_FILLED);
/** The same track on a segment control inside a row: the wrapper's radiogroup. */
export const TRACK_SEG = cn('[&_[role=radiogroup]]:bg-fill [&_[role=radiogroup]]:rounded-[10px] [&_[role=radiogroup]]:p-0.5 [&_[role=radiogroup]]:gap-0.5', SEG_FILLED);
/** A segment control in a row: 336 px wide from the tablet up, the row's width on a phone. */
export const SEG = cn('w-full md:w-[336px] md:shrink-0', TRACK_SEG);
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
      <header className={cn('flex min-h-16 items-center gap-3 border-b border-ink/10 py-2 xl:gap-4', PAGE_PAD)}>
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

      <main className={cn('flex flex-col gap-6 pt-5 pb-8 xl:pt-6', PAGE_PAD)}>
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

/** A section: heading, note, then the body. No frame; its body is a column that fills what is left of a tall section. */
export function SettingsCard({ title, note, noteId, action, tone = 'default', body = 'control', className, children }: SettingsCardProps) {
  const titleId = useId();
  return (
    <section data-card="" className={cn(CARD, className)} aria-labelledby={titleId}>
      <div className={HEAD}>
        <h2 id={titleId} className={cn('font-body text-base font-semibold leading-6', tone === 'danger' ? 'text-danger-ink' : 'text-ink')}>{title}</h2>
        {/* 44 px around a 24 px head: the title stays on the line of the titles beside it. */}
        {action && <div className="-my-2.5">{action}</div>}
      </div>
      {note && <p id={noteId} className={cn(CARD_SUB, 'mt-1.5')}>{note}</p>}
      <div className={cn('mt-2 flex flex-1 flex-col', BODY[body])}>{children}</div>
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
      <label htmlFor={htmlFor} className="mb-1.5 flex items-center text-sm text-ink-muted"><span className={LABEL}>{label}</span></label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

/** A small muted pill beside a label (Coming, Campaign). */
export function Tag({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-ink/10 px-2 text-xs leading-5 text-ink-muted"><span className={CAP}>{children}</span></span>;
}

/** A row's label (16/20) with its grey line (14/20) 4 px under it and an optional tag beside the label. */
export function RowLabel({ label, hint, hintId, tag, small }: { label: React.ReactNode; hint?: React.ReactNode; hintId?: string; tag?: string; /** A form's scale: the grey line 12 px, as a field's hint. */ small?: boolean }) {
  if (!hint && !tag) return <span className={cn('min-w-0', EX)}>{label}</span>;
  return (
    <span className="flex min-w-0 flex-col gap-1">
      {/* The first line is 20 px high with or without a tag, and the label is plain text in it, so labels line up across rows. */}
      <span className="flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1">{label}{tag && <Tag>{tag}</Tag>}</span>
      {hint && <span id={hintId} className={small ? 'text-xs text-ink-muted' : SUB_LINE}>{hint}</span>}
    </span>
  );
}

/**
 * A row inside a dialog's sub-header group (Robin 14.12., three-tier rhythm, mock itemedit `.srow`): 12 px above and
 * below its text, a hairline above it but none on the first row under the sub-header (SettingsGroup), the title 16/20
 * on its cap band, the grey line 13/18 10 px of ink under it. A control at the right (a switch, a ghost select)
 * overhangs the padding; a filled control under the text (`stacked`) sits 12 px under its ink.
 */
export const GROUP_ROW = 'border-t border-ink/12 py-3 text-[1rem] leading-5 text-ink first:border-t-0';
/** A group row's grey line: it keeps its 18 px line boxes (it may wrap) and gives back their air over the caps and under the baseline. */
const GROUP_HINT = 'mt-1.5 -mb-1 text-[13px] leading-[18px] text-ink-muted';

/** A group row's title and grey line. */
export function GroupRowLabel({ label, hint, hintId }: { label: React.ReactNode; hint?: React.ReactNode; hintId?: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className={cn('block h-3', CAP)}>{label}</span>
      {hint && <span id={hintId} className={GROUP_HINT}>{hint}</span>}
    </span>
  );
}

/**
 * A sub-header group of a dialog (Robin 14.12., group gap > row gap): a full-width hairline 12 px of ink under the last
 * row, 24 px from the line to the sub-header's cap top, then its rows, the first 12 px of ink under it. Two rows inside a
 * group are 12/line/12 apart; a new group 12/line/24, so the group break reads larger than a row break.
 */
export function SettingsGroup({ title, className, children }: { title: string; className?: string; children: React.ReactNode }) {
  const titleId = useId();
  return (
    <section data-group="" aria-labelledby={titleId} className={cn('mt-3 border-t border-ink/12 pt-6 [[data-group]+&]:mt-0', className)}>
      <BlockHeader as="h3" id={titleId} tone="sub">{title}</BlockHeader>
      <div className="flex flex-col">{children}</div>
    </section>
  );
}

interface SettingsRowProps {
  label: string;
  /** A grey line under the label. */
  hint?: React.ReactNode;
  /** The grey line's id, for a control it describes. */
  hintId?: string;
  /** A muted pill beside the label. */
  tag?: string;
  /** A row among a form's fields: no hairline and no padding, the form's own gaps space it, and the form's type scale (label 14 as a field label, grey line 12 as a hint). */
  bare?: boolean;
  /** A row in a dialog's sub-header group (SettingsGroup, GROUP_ROW): the three-tier rhythm. */
  group?: boolean;
  /** In a group: the controls under the text, each 12 px under what is above it, at the row's full width. */
  stacked?: boolean;
  className?: string;
  children: React.ReactNode;
}

/** A label at the left and its control at the right. */
export function SettingsRow({ label, hint, hintId, tag, bare, group, stacked, className, children }: SettingsRowProps) {
  if (group) {
    return (
      <div className={cn(GROUP_ROW, stacked ? 'flex flex-col [&>*+*]:mt-3' : 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3', className)}>
        <GroupRowLabel label={label} hint={hint} hintId={hintId} />
        {children}
      </div>
    );
  }
  return (
    <div className={cn(ROW, bare && 'min-h-11 border-t-0! py-0! text-sm! font-medium text-ink-muted!', className)}>
      <RowLabel label={label} hint={hint} hintId={hintId} tag={tag} small={bare} />
      {children}
    </div>
  );
}

/** A row with a text or field at the left and a 240 px action (a button) at the right from the tablet up, under it on a phone; the same hairline and 16 px as every row. */
export function SettingsSplitRow({ children, action, align = 'center' }: { children: React.ReactNode; action: React.ReactNode; align?: 'center' | 'end' }) {
  return (
    <div className={cn('grid gap-3 border-t border-ink/10 py-4 first:border-t-0 md:grid-cols-[minmax(0,1fr)_240px] md:gap-4', align === 'end' ? 'items-end' : 'items-center')}>
      {children}
      {action}
    </div>
  );
}

/** A label (and an optional grey line) with a segment control at its right, under it on a phone. */
export function SettingsSegRow({ label, hint, tag, children }: { label: React.ReactNode; hint?: string; tag?: string; children: React.ReactNode }) {
  return (
    <div className={SEG_ROW}>
      <RowLabel label={label} hint={hint} tag={tag} />
      {children}
    </div>
  );
}

/**
 * An on/off switch: a 44 x 26 track, a 20 px knob, the accent fill while on. A real switch for the keyboard and
 * screen readers; the button is 44 px high around the track (the padding), so a finger finds it, and the row does not grow.
 */
export function OnOff({ label, checked, onChange, disabled, describedBy, title }: { label: string; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; describedBy?: string; title?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-describedby={describedBy}
      title={title}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group -my-2.5 shrink-0 py-2.5 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
    >
      <span className="relative block h-6.5 w-11 rounded-full bg-ink/25 transition-colors group-hover:bg-ink/35 group-aria-checked:bg-brand group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-brand">
        <span className="absolute left-0.75 top-0.75 size-5 rounded-full bg-white shadow-sm transition-transform group-aria-checked:translate-x-4.5" />
      </span>
    </button>
  );
}
