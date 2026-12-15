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
// none above the first, 12 px of ink above and below each row, 16 px between label
// and control. Sections stacked in a BLOCKS column are 60 px apart, without a line. Text in buttons sits on its cap height, a label next to a
// switch on its x-height (text-box, Safari 17 centres the line box instead).
// ============================================

import { useId } from 'react';
import { ChevronLeft, type LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';
import { Row, RowGroup, RowText } from './Row';
import { SEGMENT_LABEL } from './ChoiceSegments';
import { headIcon, rowLead } from './headIcons';

/** The page's side padding: a 1360 px column from 1360 px up. */
export const PAGE_PAD = 'px-4 md:px-6 xl:px-[max(24px,calc((100%-1360px)/2))]';
/** Words centred on their cap height, for pills, buttons and titles. */
export const CAP = '[text-box:trim-both_cap_alphabetic]';
/** Mixed-case words beside a pill, a dot or an icon: the lowercase body centred. */
export const EX = '[text-box:trim-both_ex_alphabetic]';
/** A field label in a dialog: cap top to the bottom of the letters that hang (y, p, g), 6 px over the field. In a section index.css trims it to its capitals, 12 px over the field. */
const LABEL = '[text-box:trim-both_cap_text]';

// The spacing scale, in px: 4 / 6 / 8 / 12 / 16 / 20 / 24. Nothing in a section uses another value.
// Between sections and around their heads the rhythm's own tokens, ink to ink (index.css --block-gap, --row-note, --head-gap):
//   head   the bold heading, as high as its capitals; an action at its right (a 44 px button) has no height of its own, so titles line up across sections
//   note   14/20 grey, 12 px under the heading
//   body   24 px under the heading or the note, to its first ink; it ends at its last ink (index.css .card-body)
//   next   the next section's heading 60 px under that (BLOCKS), no hairline
//   row    the app's one row (ui/Row, index.css ROWS): 12 px of ink above and below, title 16/20, grey line 14/20 12 px of ink under it, a hairline between rows; the control at the right, centred on the text block
//   field  SettingsField: label, control and hint 12 px apart, the next field 12 px below (6 px inside a dialog's field)
// Hairlines have the same space above and below. ui-check SPACING reads all of it.
export const CARD = 'flex flex-col';
/** A column of sections: the one gap between blocks. Two columns: add `md:grid md:grid-cols-2`, a row's gap then counts from its taller section. */
export const BLOCKS = 'flex flex-col gap-x-6 gap-y-(--block-gap)';
export const CARD_SUB = 'text-sm text-ink-muted';
export const SUB_LINE = 'text-sm leading-5 text-ink-muted';
/** The row primitive's classes for a row whose markup is its own: <RowLabel> then its control (index.css ROWS). */
export const ROW = 'row';
/** A row of any other content (a ruleset picker, a description box): one column. */
export const BLOCK_ROW = 'row row-stack';
/** A row whose control sits at its right from the tablet up, under its label (12 px) on a phone. */
export const SEG_ROW = 'row row-stack-phone';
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
              <span className={SEGMENT_LABEL}>{t.label}</span>
            </button>
          ))}
        </div>
      </nav>

      <main className={cn('pt-6 pb-8', PAGE_PAD)}>
        <h1 className="sr-only">{heading}</h1>
        {note && <p className={cn('mb-(--head-gap) text-sm text-ink-muted', CAP)}>{note}</p>}
        <div className={BLOCKS}>{children}</div>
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
  /** At the right of the head (an Invite button): a 44 px control centred on the title, without height of its own. */
  action?: React.ReactNode;
  tone?: 'default' | 'danger';
  /** Pilot (head with a gap): the body holds library rows, whose gap counts to the first ring. */
  body?: 'list';
  /** Pilot (/dev/pilot, rules "Card and section head" [pending]): a framed card (card surface, hairline border, radius 12, padding 16). */
  frame?: boolean;
  /**
   * Pilot head variants. 'a': a 44 px head box, the action inside it. 'b': the head is the title line (its capitals),
   * the action centred on it in the trailing column without height of its own (a 32 px ghost icon button, its 44 px hit
   * area the column), 12 px of ink to the first row. Left out: the rhythm of index.css .card-body. 'b' takes no note.
   */
  head?: 'a' | 'b';
  /** Pilot (heads a, H): ink from the head (head 'b': the title's baseline; head 'a': its 44 px box) to the first row's highest ink (a ringed row: its ring). */
  gap?: Gap;
  /** Pilot (headings H): the title's size; left out, 16. */
  titleSize?: 16 | 18 | 20;
  /** Pilot (headings H): the title bold (700) instead of semibold. */
  titleBold?: boolean;
  /** Pilot (headings H): a 20 px accent icon 8 px before the title (rules §1), overhanging its capitals so the head keeps their height. */
  icon?: LucideIcon;
  /**
   * Pilot (owner 15.12.): the head's action and the rows' trailing controls in one column, each centred in it (index.css
   * .card-trail): as wide as --trail-slot (the page measures the widest of them), else 44 px.
   */
  trail?: boolean;
  className?: string;
  children?: React.ReactNode;
}

type Gap = 12 | 16 | 20 | 24;
const TITLE_SIZE = { 16: 'text-base', 18: 'text-lg', 20: 'text-xl' } as const;
/** The body's margin for a head gap, to the first ink: rows start at their capitals (BlockRows gives their air back). */
const GAP_ROWS: Record<Gap, string> = { 12: 'mt-3', 16: 'mt-4', 20: 'mt-5', 24: 'mt-6' };
/** A list body (library rows): the gap counts to the first ring, which sits under the row box's own 12 px of air. */
const GAP_LIST: Record<Gap, string> = { 12: 'mt-0', 16: 'mt-1', 20: 'mt-2', 24: 'mt-3' };
/** The trailing column's width: measured into --trail-slot, else a switch's or a 44 px hit area's. */
const SLOT = 'flex w-[var(--trail-slot,2.75rem)] shrink-0 justify-center';

/** A section: heading, note, then the body. No frame; its body is a column that fills what is left of a tall section. */
export function SettingsCard({ title, note, noteId, action, tone = 'default', body, frame = false, head, gap, titleSize = 16, titleBold = false, icon: Icon, trail = false, className, children }: SettingsCardProps) {
  const pilot = Icon ? undefined : headIcon(title, tone === 'danger');
  titleBold = titleBold || !!pilot;
  const titleId = useId();
  const list = body === 'list';
  const spacing = head ? cn(gap ? (list ? GAP_LIST : GAP_ROWS)[gap] : head === 'b' && 'mt-3', !!gap && list && '-mb-(--row-air)') : 'card-body';
  return (
    <section data-card="" className={cn(CARD, frame && 'rounded-xl border border-ink/12 bg-surface p-4', trail && 'card-trail', className)} aria-labelledby={titleId}>
      <div className={cn('flex items-center justify-between gap-3', head === 'a' && 'h-11')}>
        {/* The heading itself cap-trimmed, so the section starts at its capitals. */}
        {Icon || pilot
          ? <h2 id={titleId} className={cn('flex items-center gap-2 font-body leading-6', TITLE_SIZE[titleSize], titleBold ? 'font-bold' : 'font-semibold', tone === 'danger' ? 'text-danger-ink' : 'text-ink')}>{Icon ? <Icon aria-hidden="true" className="my-[calc(.5cap-.625rem)] size-5 shrink-0 text-brand-ink" /> : pilot}<span className={CAP}>{title}</span></h2>
          : <h2 id={titleId} className={cn('font-body leading-6', TITLE_SIZE[titleSize], titleBold ? 'font-bold' : 'font-semibold', CAP, tone === 'danger' ? 'text-danger-ink' : 'text-ink')}>{title}</h2>}
        {/* No height of its own: the title stays on the line of the titles beside it. Head 'b': in the trailing column. */}
        {action && (head === 'a' ? (trail ? <div data-head-action="" className={SLOT}>{action}</div> : action) : head === 'b' ? <div data-head-action="" className={cn(SLOT, 'h-0 items-center')}>{action}</div> : <div className="flex h-0 items-center">{action}</div>)}
      </div>
      {note && head !== 'b' && <p id={noteId} className={cn(CARD_SUB, 'card-note')}>{note}</p>}
      <div className={cn('flex flex-1 flex-col', spacing)}>{children}</div>
    </section>
  );
}

interface SettingsFieldProps {
  label: React.ReactNode;
  /** The control the label names; none for a group of controls that names itself (a radiogroup's aria-label). */
  htmlFor?: string;
  /** A grey line under the control. */
  hint?: React.ReactNode;
  /** Fills what is left of a tall card (a description box). */
  grow?: boolean;
  className?: string;
  children: React.ReactNode;
}

/** Label, control and hint, 12 px of ink apart in a section (index.css .settings-field), 6 in a dialog; the next field 12 px below. */
export function SettingsField({ label, htmlFor, hint, grow, className, children }: SettingsFieldProps) {
  return (
    <div className={cn('settings-field flex flex-col [&+&]:mt-3', grow && 'flex-1', className)}>
      <label htmlFor={htmlFor} className="mb-1.5 flex items-center text-sm text-ink-muted"><span className={LABEL}>{label}</span></label>
      {children}
      {hint && <p className="settings-hint mt-1.5 text-xs text-ink-muted in-[.card-body]:text-sm">{hint}</p>}
    </div>
  );
}

/**
 * A label over the one control it names, in a block or a rail card (index.css .field-label): muted 14, its capitals one
 * 10 px line, so the column's 12 px gap runs ink to ink; a value may sit at its right. `slider`: over a slider, whose
 * track sits in the middle of its 40 px hit area.
 */
export function FieldLabel({ children, value, slider, as: Tag = 'label', htmlFor, id, className }: {
  children: React.ReactNode; value?: React.ReactNode; slider?: boolean; as?: 'label' | 'div'; htmlFor?: string; id?: string; className?: string;
}) {
  return (
    <Tag id={id} htmlFor={Tag === 'label' ? htmlFor : undefined} className={cn('field-label text-sm', slider && 'field-label-slider', className)}>
      <span>{children}</span>
      {value !== undefined && value !== null && <b>{value}</b>}
    </Tag>
  );
}

/** A small muted pill beside a label (Coming, Campaign). */
export function Tag({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-ink/10 px-2 text-xs leading-5 text-ink-muted"><span className={CAP}>{children}</span></span>;
}

/** A row's text block (ui/Row RowText): the label (16/20) over its grey line (14/20, 12 px of ink under it), an optional tag word starting that line. */
export function RowLabel({ label, hint, hintId, tag }: { label: React.ReactNode; hint?: React.ReactNode; hintId?: string; tag?: string }) {
  return <RowText title={label} line={hint} lineId={hintId} tag={tag} />;
}

/**
 * A sub-header group of a dialog (ui/Row RowGroup): a hairline 16 px of ink under what is above, 16 px from the line to
 * the sub-header's capitals, then its rows, the first 16 px of ink under it.
 */
export function SettingsGroup({ title, className, children }: { title: string; className?: string; children: React.ReactNode }) {
  return <RowGroup title={title} data-group="" className={cn('row-group-ruled', className)}>{children}</RowGroup>;
}

interface SettingsRowProps {
  label: string;
  /** A grey line under the label. */
  hint?: React.ReactNode;
  /** The grey line's id, for a control it describes. */
  hintId?: string;
  /** A status word starting the grey line. */
  tag?: string;
  /** A lone row among a form's fields: no row air and no hairline, the form's own gaps space it. */
  bare?: boolean;
  /** The controls under the text at every width (a segment row, a field), 12 px apart. */
  stacked?: boolean;
  className?: string;
  children: React.ReactNode;
}

/** A label at the left and its control at the right: the app's row (ui/Row), nothing of its own. */
export function SettingsRow({ label, hint, hintId, tag, bare, stacked, className, children }: SettingsRowProps) {
  const lead = rowLead(label);
  return stacked
    ? <Row lead={lead} title={label} line={hint} lineId={hintId} tag={tag} stack="always" flush={bare} className={className}>{children}</Row>
    : <Row lead={lead} title={label} line={hint} lineId={hintId} tag={tag} flush={bare} className={className} trailing={children} />;
}

/** A row with a text or field at the left and a 240 px action (a button) at the right from the tablet up, under it on a phone. */
export function SettingsSplitRow({ children, action, align = 'center' }: { children: React.ReactNode; action: React.ReactNode; align?: 'center' | 'end' }) {
  return (
    <div className={cn('row row-split', align === 'end' && 'row-end')}>
      {children}
      {action}
    </div>
  );
}

/** A label (and an optional grey line) with a segment control at its right, under it on a phone. */
export function SettingsSegRow({ label, hint, tag, children }: { label: React.ReactNode; hint?: string; tag?: string; children: React.ReactNode }) {
  return <Row title={label} line={hint} tag={tag} stack="phone">{children}</Row>;
}

/**
 * An on/off switch: a 44 x 26 track, a 20 px knob, the accent fill while on. A real switch for the keyboard and
 * screen readers; the button is 44 px high around the track (the padding), so a finger finds it, and the row does not grow.
 */
export function OnOff({ label, checked, onChange, disabled, describedBy, title, hit44 = false }: {
  label: string; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; describedBy?: string; title?: string;
  /** Pilot (/dev/pilot): the hit area exactly 44 px high (the padding's 10 + 26 + 10 is 46), the track centred in it. */
  hit44?: boolean;
}) {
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
      className={cn('group -my-2.5 shrink-0 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40', hit44 ? 'flex h-11 items-center' : 'py-2.5')}
    >
      <span className="relative block h-6.5 w-11 rounded-full bg-ink/25 transition-colors group-hover:bg-ink/35 group-aria-checked:bg-brand group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-brand">
        <span className="absolute left-0.75 top-0.75 size-5 rounded-full bg-white shadow-sm transition-transform group-aria-checked:translate-x-4.5" />
      </span>
    </button>
  );
}
