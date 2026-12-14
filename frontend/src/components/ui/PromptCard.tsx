// Added for Mistwarden on 2026-12-14.
// ============================================
// PromptCard: a question the table puts to one person, answered with one of
// two buttons: a reaction (opportunity attack, Shield, Ready) or the DM's
// trigger prompt (Resolve / Skip). Mocks: reaction.body and trig-item.body
// (`.card.rx`), as round 5 left it: the card surface with the hairline border
// and a deep shadow (r5 G2 took the accent rim away), the dialog title 20/26
// (24 from 640 px) in a 44 px head, a countdown ring at the head's right when
// the prompt runs out; the lead line 16/22 (who in the accent, what bold:
// FeedLine's Who and What), a muted 14/20 line 10 px of ink under it, then the one
// library row the prompt is about, then two equal buttons, the main action
// first in the accent. Under them, if given, a hint or an AutomationHint.
// Content blocks are 16 px apart (round 7).
//
// It owns no timer: the caller passes the seconds left and the total.
// ============================================

import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/utils/cn';
import Button from './Button';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';

export interface PromptAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
}

export interface PromptCardProps {
  /** "Reaction", "Trigger". */
  title: string;
  /** The countdown ring at the head's right: the seconds left of the total. */
  countdown?: { left: number; total: number };
  /** The lead line: <Who>Brann</Who> hits <What>Bandit Captain</What> with <What>Warhammer</What>. */
  lead: ReactNode;
  /** A muted line under it ("16 to hit against AC 15"). */
  note?: ReactNode;
  /** The one row the prompt is about: a StaticLibraryRow (an li; the card gives it its list). */
  row?: ReactNode;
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
      className="grid size-11 shrink-0 place-items-center rounded-full"
      style={{ background: `conic-gradient(var(--color-brand) 0 ${share}%, rgb(var(--rgb-ink) / 0.12) ${share}% 100%)` } as CSSProperties}
    >
      <span className="grid size-9 place-items-center rounded-full bg-surface text-base font-bold tabular-nums text-ink">
        <span className={CAP}>{left}</span>
      </span>
    </span>
  );
}

export default function PromptCard({ title, countdown, lead, note, row, primary, secondary, children, className, 'aria-label': label }: PromptCardProps) {
  return (
    <section
      aria-label={label ?? title}
      className={cn('flex flex-col gap-4 rounded-[.875rem] border border-ink/12 bg-surface p-4 text-ink shadow-[0_12px_32px_rgb(0_0_0/0.4)]', className)}
    >
      <div className="flex h-11 items-center justify-between gap-3">
        <h2 className={cn('m-0 min-w-0 font-heading text-xl leading-[1.625rem] font-bold text-ink sm:text-2xl', CAP)}>{title}</h2>
        {countdown && <Countdown {...countdown} />}
      </div>
      {/* The lead 10 px of ink under the title's baseline (title -> its grey line, three-tier rhythm): the title's caps sit centred in the
          44 px head, so the lead is pulled up past the head's lower air (heading font, 20 px on a phone, 24 px from 640). In rem, so it holds at 1920. */}
      <div className="-mt-[1.3094rem] flex flex-col gap-1.5 sm:-mt-[1.2219rem]">
        <p className="m-0 text-base leading-[1.375rem] text-ink-muted [text-box:trim-start_cap_alphabetic]">{lead}</p>
        {/* 10 px of ink under the lead (three-tier rhythm): the note's air over its capitals trimmed. */}
        {note && <p className="m-0 -mt-[.0625rem] text-sm leading-5 text-ink-muted [text-box:trim-start_cap_alphabetic]">{note}</p>}
      </div>
      {row && <ul className="-my-2.5">{row}</ul>}
      <div className={cn('grid gap-3', secondary && 'grid-cols-2')}>
        <Button variant="soft-accent" onClick={primary.onClick} disabled={primary.disabled} loading={primary.loading}>{primary.label}</Button>
        {secondary && <Button variant="soft" onClick={secondary.onClick} disabled={secondary.disabled} loading={secondary.loading}>{secondary.label}</Button>}
      </div>
      {children}
    </section>
  );
}
