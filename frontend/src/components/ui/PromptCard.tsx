// Added for Mistwarden on 2026-12-14.
// ============================================
// PromptCard: a question the table puts to one person, answered with one of
// two buttons, the answer on the right and Skip left of it: a reaction (opportunity attack, Shield, Ready) or the DM's
// trigger prompt (Resolve / Skip). Its title has the TitleTile before it (18.12.). Mocks: reaction.body and trig-item.body
// (`.card.rx`), as round 5 left it: the card surface with the hairline border
// and a deep shadow (r5 G2 took the accent rim away), the card title
// (PanelHeader's CARD_TITLE_CLASS) beside the tile, a countdown ring ("24 s") at the head's right when
// the prompt runs out; the lead line 16/20 (who in the accent, what bold:
// FeedLine's Who and What), a muted 14/20 line 12 px of ink under it (the row's text block), then the one
// library row the prompt is about, then two equal buttons, the main action
// on the right in the accent (sketch karte/10-gedraenge). Under them, if given, a hint or an AutomationHint.
// Content blocks are 16 px apart (round 7).
//
// It owns no timer: the caller passes the seconds left and the total.
//
// As an older table notice (noticeFold) it is one line: tile, title, the lead
// muted, the countdown and a chevron; a press opens it. The body stays
// mounted, so what was typed and its live regions are kept. A prompt that is
// no PromptCard (death save, concentration, contest) folds the same way
// (FoldingNotice).
// ============================================

import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { Children, useContext, useEffect, useId, useRef, type ReactElement, type ReactNode } from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';
import Button from './Button';
import { RowText } from './Row';
import TitleTile from './TitleTile';
import { InTableNotice, useNoticeFold } from './noticeFold';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';

/** The card's surface, edge and shadow. */
const CARD = 'relative flex flex-col gap-4 rounded-[.875rem] border bg-surface p-4 text-ink shadow-[0_12px_32px_rgb(0_0_0/0.4)] focus:outline-hidden';

export interface PromptAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  /** The main action without the accent: nothing is asked of the reader yet (Roll the rest and go on, while the saves come in). */
  soft?: boolean;
  /** Its tooltip. */
  title?: string;
}

export interface PromptCardProps {
  /** "Reaction", "Trigger". */
  title: string;
  /** The TitleTile's icon before the title (ui-design-rules §1, Robin 18.12.): a lucide icon or a drawn glyph. */
  icon: LucideIcon | ReactElement;
  /** The countdown at the head's right: the seconds left. */
  countdown?: { left: number };
  /** The lead line: <Who>Brann</Who> hits <What>Bandit Captain</What> with <What>Warhammer</What>. */
  lead: ReactNode;
  /** A muted line under it ("16 to hit against AC 15"). */
  note?: ReactNode;
  /** The one row the prompt is about: a StaticLibraryRow (an li; the card gives it its list). */
  row?: ReactNode;
  /** The result card: the first row 24 px of ink under the head's note, no hairline (framed cards, §1), and a hairline over the buttons with 12 px of air on both sides, as between two rows. */
  ruled?: boolean;
  /** A list in groups (WholeRowsList), ruled as well: 28 px of ink from the lead to the first head, 16 from the list's last line to the buttons (a shut group's head at its end is that line itself), whose two short verbs stand side by side on a phone too. */
  grouped?: boolean;
  /** A row list without the hairline but with the result card's air above it: 24 px of ink from the note to the first row's highest ink (§1). */
  leadAir?: boolean;
  /** The main action, on the right, in the accent (Use, Resolve). */
  primary: PromptAction;
  /** The other (Skip), on the left; left out, the main action is alone, the full width (a trigger's Done). */
  secondary?: PromptAction;
  /** Under the buttons: a Hint or an AutomationHint. */
  children?: ReactNode;
  /** The card came by a press of this reader: the keyboard goes on in it. Read once, as it comes. */
  takesFocus?: boolean;
  className?: string;
  /** Names the card's region; the title by default. */
  'aria-label'?: string;
}

/** The countdown: a ring of 40 px with the seconds left in it. */
function Countdown({ id, left }: { id: string; left: number }) {
  return (
    <span id={id} role="timer" aria-label={`${left} seconds left`} className="grid size-10 shrink-0 place-items-center rounded-full border-2 border-brand text-sm font-bold tabular-nums text-ink">
      <span className={CAP}>{left} s</span>
    </span>
  );
}

/** Tile, title and countdown; folded also the lead, a chevron and the button that opens the card, which names who and what. */
export function PromptHead({ icon, title, countdown, lead, name, folded, onOpen }: Pick<PromptCardProps, 'icon' | 'title' | 'countdown' | 'lead'> & { name: string; folded: boolean; onOpen: () => void }) {
  const id = useId();
  return (
    <>
      {/* Open, the head stays at the top edge of the column that scrolls the card, as the card's own top: title and countdown whole
          however little of the card there is room for (a phone on its side). */}
      <div className={cn('flex min-h-10 shrink-0 items-center gap-3', !folded && 'sticky top-0 z-10 -mx-[1.0625rem] -mt-[1.0625rem] -mb-2 rounded-t-[.875rem] border-x border-t border-float-edge bg-surface px-4 pt-4 pb-2')}>
        <TitleTile icon={icon} />
        <div className="min-w-0 flex-1">
          <h2 className={cn('m-0 break-words leading-[26px]', CARD_TITLE_CLASS, CAP)}>{title}</h2>
          {folded && <p id={`${id}-lead`} className={cn('m-0 mt-3 text-sm leading-5 text-ink-muted [&_*]:font-normal [&_*]:text-ink-muted', CAP)}>{lead}</p>}
        </div>
        {countdown && <Countdown id={`${id}-time`} {...countdown} />}
        {folded && <ChevronRight aria-hidden="true" className="-ml-1 size-5 shrink-0 text-ink-secondary" />}
      </div>
      {folded && (
        <>
          <span id={`${id}-open`} hidden>{`Open: ${name},`}</span>
          <button
            type="button"
            aria-labelledby={`${id}-open ${id}-lead${countdown ? ` ${id}-time` : ''}`}
            onClick={onOpen}
            className="absolute inset-0 rounded-[.875rem] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          />
        </>
      )}
    </>
  );
}

/** A table prompt that is no PromptCard (a death save, a concentration save, a contest): as an older notice the same one line. */
export function FoldingNotice({ title, icon, lead, danger, children }: Pick<PromptCardProps, 'title' | 'icon' | 'lead'> & { /** A red edge, as a death save and a concentration save have. */ danger?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const { folded, unfold } = useNoticeFold(useContext(InTableNotice), box);
  return (
    <div ref={box} tabIndex={-1} className="flex min-h-0 flex-col rounded-[.875rem] focus:outline-hidden">
      {folded && (
        <section aria-label={title} className={cn(CARD, 'float-edge shrink-0', danger ? 'border-danger' : 'border-float-edge')}>
          <PromptHead icon={icon} title={title} lead={lead} name={title} folded onOpen={() => { unfold(); box.current?.focus({ preventScroll: true }); }} />
        </section>
      )}
      <div hidden={folded} className="flex min-h-0 flex-col">{children}</div>
    </div>
  );
}

export default function PromptCard({ title, icon, countdown, lead, note, row, ruled, grouped, leadAir, primary, secondary, children, takesFocus, className, 'aria-label': label }: PromptCardProps) {
  const card = useRef<HTMLElement>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (takesFocus) card.current?.focus({ preventScroll: true }); }, []);
  const { folded, unfold } = useNoticeFold(useContext(InTableNotice), card);
  const { ref: scroller, more } = useScrollMore<HTMLDivElement>(undefined, 'y');
  return (
    <section
      ref={card}
      tabIndex={-1}
      aria-label={label ?? title}
      className={cn(CARD, 'float-edge min-h-0 border-float-edge', folded && 'shrink-0', className)}
    >
      <PromptHead icon={icon} title={title} countdown={countdown} lead={lead} name={label ?? title} folded={folded} onOpen={() => { unfold(); card.current?.focus({ preventScroll: true }); }} />
      {/* The lead and its note: the row's text block (ui/Row RowText), title 16/20 over the note 14/20, 12 px of ink apart. 20 px of
          ink from the head's tile to the lead's capitals (Robin 18.12.: more air under the title, one step from the 15 the tile left; the title's
          baseline is 31.5 px above them at 24 px, 33 at 20; it was 24 nominal, 19.5 before that). The lead's own words are semibold full ink (who accent, what bold) over the muted
          14 px regular note: it reads as the card's sub-head (Robin 18.12., 03: "Maren casts ..." did not stand out from the sentence below). */}
      {/* A card held to less than its height (a waiting card on a phone) keeps its title and buttons: a list that scrolls in itself (data-scroll) gives way first, then all between them. The margins the rows reach out with stand here, outside the scroll. */}
      <div ref={scroller} hidden={folded} className={cn('-mx-2 flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-2', scrollFade(more, { axis: 'y' }), !row ? '-mb-1 pb-1' : grouped ? '[&:has(.group-head:last-child):not(:has(>ul>li+li:not([hidden])))]:-mb-4' : ruled ? '-mb-1' : '-mb-3')}>
        <div className="mt-2 shrink-0"><RowText title={<span className="font-semibold text-ink">{lead}</span>} line={note} /></div>
        {/* Ruled: a hairline over the first row and one over the action row at the list's end (ui-design-rules §2), 12 px of air on both sides of it. */}
        {row && <ul className={cn('shrink-0 has-[>[data-scroll]]:flex has-[>[data-scroll]]:overflow-y-clip has-[>[data-scroll]]:min-h-16 has-[>[data-scroll]]:shrink has-[>[data-scroll]]:flex-col', grouped ? 'border-b border-hairline [&:has(.group-head:last-child):not(:has(>li+li:not([hidden])))]:border-b-0' : ruled ? '-mt-1 border-b border-hairline' : leadAir ? '-mt-1' : '-mt-2.5')}>{row}</ul>}
      </div>
      {/* A long verb ("Apply 177 damage") does not fit half a phone: there the two stand one over the other. */}
      {/* On a screen too short for the card (a phone on its side, its keyboard up) the buttons go to the foot, where the column rests, and the notes scroll above them. */}
      <div hidden={folded} className={cn('grid shrink-0 gap-2 [@media(max-height:360px)]:order-1', secondary && (primary.label.length > 14 && !grouped ? 'sm:grid-cols-2' : 'grid-cols-2'))}>
        {secondary && <Button variant="soft" title={secondary.title} onClick={secondary.onClick} disabled={secondary.disabled} loading={secondary.loading}>{secondary.label}</Button>}
        <Button variant={primary.soft ? 'soft' : 'soft-accent'} title={primary.title} onClick={primary.onClick} disabled={primary.disabled} loading={primary.loading}>{primary.label}</Button>
      </div>
      {/* The notes under the buttons: 12 px of ink from them, not the card's 16, and from each other. */}
      {Children.toArray(children).length > 0 && <div hidden={folded} className="-mt-1 flex shrink-0 flex-col gap-3">{children}</div>}
    </section>
  );
}
