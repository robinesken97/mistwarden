// Added for Mistwarden on 2026-12-14.
// ============================================
// PromptCard: a question the table puts to one person, answered with one of
// two buttons: a reaction (opportunity attack, Shield, Ready) or the DM's
// trigger prompt (Resolve / Skip). Its title has the TitleTile before it (18.12.). Mocks: reaction.body and trig-item.body
// (`.card.rx`), as round 5 left it: the card surface with the hairline border
// and a deep shadow (r5 G2 took the accent rim away), the card title
// (PanelHeader's CARD_TITLE_CLASS) beside the tile, a countdown ring at the head's right when
// the prompt runs out; the lead line 16/20 (who in the accent, what bold:
// FeedLine's Who and What), a muted 14/20 line 12 px of ink under it (the row's text block), then the one
// library row the prompt is about, then two equal buttons, the main action
// first in the accent. Under them, if given, a hint or an AutomationHint.
// Content blocks are 16 px apart (round 7).
//
// It owns no timer: the caller passes the seconds left and the total.
//
// As an older table notice (noticeFold) it is one line: tile, title, the lead
// muted, the countdown and a chevron; a press opens it. The body stays
// mounted, so what was typed and its live regions are kept.
// ============================================

import { useContext, useRef, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';
import Button from './Button';
import { RowText } from './Row';
import TitleTile from './TitleTile';
import { InTableNotice, useNoticeFold } from './noticeFold';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';

export interface PromptAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  /** The main action without the accent: nothing is asked of the reader yet (Resolve now, while the saves come in). */
  soft?: boolean;
}

export interface PromptCardProps {
  /** "Reaction", "Trigger". */
  title: string;
  /** The TitleTile's icon before the title (ui-design-rules §1, Robin 18.12.): a lucide icon or a drawn glyph. */
  icon: LucideIcon | ReactElement;
  /** The countdown ring at the head's right: the seconds left of the total. */
  countdown?: { left: number; total: number };
  /** The lead line: <Who>Brann</Who> hits <What>Bandit Captain</What> with <What>Warhammer</What>. */
  lead: ReactNode;
  /** A muted line under it ("16 to hit against AC 15"). */
  note?: ReactNode;
  /** The one row the prompt is about: a StaticLibraryRow (an li; the card gives it its list). */
  row?: ReactNode;
  /** The result card: the first row 24 px of ink under the head's note, no hairline (framed cards, §1), and a hairline over the buttons with 12 px of air on both sides, as between two rows. */
  ruled?: boolean;
  /** A row list without the hairline but with the result card's air above it: 24 px of ink from the note to the first row's highest ink (§1). */
  leadAir?: boolean;
  /** The main action, first, in the accent (Use, Resolve). */
  primary: PromptAction;
  /** The other (Skip); left out, the main action is alone, the full width (a trigger's Done). */
  secondary?: PromptAction;
  /** Under the buttons: a Hint or an AutomationHint. */
  children?: ReactNode;
  className?: string;
  /** Names the card's region; the title by default. */
  'aria-label'?: string;
}

/** The countdown: a 44 px ring filled in the accent for the share of time left, the seconds in it. */
function Countdown({ left, total }: { left: number; total: number }) {
  const share = total > 0 ? Math.max(0, Math.min(1, left / total)) * 100 : 0;
  return (
    <span
      role="timer"
      aria-label={`${left} seconds left`}
      className="-my-0.5 grid size-11 shrink-0 place-items-center rounded-full"
      style={{ background: `conic-gradient(var(--color-brand) 0 ${share}%, rgb(var(--rgb-ink) / 0.12) ${share}% 100%)` } as CSSProperties}
    >
      <span className="grid size-9 place-items-center rounded-full bg-surface text-base font-bold tabular-nums text-ink">
        <span className={CAP}>{left}</span>
      </span>
    </span>
  );
}

export default function PromptCard({ title, icon, countdown, lead, note, row, ruled, leadAir, primary, secondary, children, className, 'aria-label': label }: PromptCardProps) {
  const card = useRef<HTMLElement>(null);
  const { folded, unfold } = useNoticeFold(useContext(InTableNotice), card);
  return (
    <section
      ref={card}
      tabIndex={-1}
      aria-label={label ?? title}
      className={cn('float-edge relative flex min-h-0 flex-col gap-4 rounded-[.875rem] border border-float-edge bg-surface p-4 text-ink shadow-[0_12px_32px_rgb(0_0_0/0.4)] focus:outline-hidden', folded && 'shrink-0', className)}
    >
      <div className="flex min-h-10 shrink-0 items-center gap-3">
        <TitleTile icon={icon} />
        <div className="min-w-0 flex-1">
          <h2 className={cn('m-0 break-words leading-[26px]', CARD_TITLE_CLASS, CAP)}>{title}</h2>
          {folded && <p className={cn('m-0 mt-3 text-sm leading-5 text-ink-muted [&_*]:font-normal [&_*]:text-ink-muted', CAP)}>{lead}</p>}
        </div>
        {countdown && <Countdown {...countdown} />}
        {folded && <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-secondary" />}
      </div>
      {folded && (
        <button
          type="button"
          aria-label={`Open: ${label ?? title}`}
          onClick={() => { unfold(); card.current?.focus({ preventScroll: true }); }}
          className="absolute inset-0 rounded-[.875rem] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        />
      )}
      {/* The lead and its note: the row's text block (ui/Row RowText), title 16/20 over the note 14/20, 12 px of ink apart. 20 px of
          ink from the head's tile to the lead's capitals (Robin 18.12.: more air under the title, one step from the 15 the tile left; the title's
          baseline is 31.5 px above them at 24 px, 33 at 20; it was 24 nominal, 19.5 before that). The lead's own words are semibold full ink (who accent, what bold) over the muted
          14 px regular note: it reads as the card's sub-head (Robin 18.12., 03: "Maren casts ..." did not stand out from the sentence below). */}
      {/* A card held to less than its height (a waiting card on a phone) keeps its title and buttons: a list that scrolls in itself (data-scroll) gives way first, then all between them. The margins the rows reach out with stand here, outside the scroll. */}
      <div hidden={folded} className={cn('-mx-2 flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-2', !row ? '-mb-1 pb-1' : ruled ? '-mb-1' : '-mb-2.5')}>
        <div className="mt-2 shrink-0"><RowText title={<span className="font-semibold text-ink">{lead}</span>} line={note} /></div>
        {/* Ruled: a hairline over the first row and one over the action row at the list's end (ui-design-rules §2), 12 px of air on both sides of it. */}
        {row && <ul className={cn('shrink-0 has-[>[data-scroll]]:flex has-[>[data-scroll]]:min-h-16 has-[>[data-scroll]]:shrink has-[>[data-scroll]]:flex-col', ruled ? '-mt-1 border-b border-hairline' : leadAir ? '-mt-1' : '-mt-2.5')}>{row}</ul>}
      </div>
      {/* A long verb ("Apply 177 damage") does not fit half a phone: there the two stand one over the other. */}
      <div hidden={folded} className={cn('grid shrink-0 gap-3', secondary && (primary.label.length > 14 ? 'sm:grid-cols-2' : 'grid-cols-2'))}>
        <Button variant={primary.soft ? 'soft' : 'soft-accent'} onClick={primary.onClick} disabled={primary.disabled} loading={primary.loading}>{primary.label}</Button>
        {secondary && <Button variant="soft" onClick={secondary.onClick} disabled={secondary.disabled} loading={secondary.loading}>{secondary.label}</Button>}
      </div>
      {/* The notes under the buttons: 12 px of ink from them, not the card's 16, and from each other. */}
      {children && <div hidden={folded} className="-mt-1 flex shrink-0 flex-col gap-3">{children}</div>}
    </section>
  );
}
