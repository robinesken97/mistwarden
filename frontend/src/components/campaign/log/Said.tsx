// Added for Mistwarden on 2026-12-23.
// ============================================
// What was said in the log's list: a message under a head like a turn's, and the system's quiet centred line
// (sketches nacht/skizzen/leiste-neu, log boards; distances nacht/werkzeug/abstaende/REFERENZ.md).
// ============================================

import { Lock } from 'lucide-react';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import type { Message } from '@/types';
import Tooltip from '@/components/ui/Tooltip';
import { cn } from '@/utils/cn';
import { logTime } from './logTime';
import type { LogMessage, LogSystemLine } from './model';
import { CAP, LogRing } from './parts';
import { DM } from './saidEntry';
import { dayText } from '@/utils/format';

const CLOCK = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

/** The log's own buttons: Load more, Newest, Retry, Discard. */
export const LOG_BUTTON = 'touch-target inline-flex h-11 shrink-0 items-center gap-2 rounded-xl bg-fill px-3 text-sm font-semibold text-ink [-webkit-font-smoothing:auto] hover:bg-fill-on focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-60';

export interface SaidActions {
  /** A whisper's note was chosen: whisper back to the other one. */
  onWhisperBack?: (message: Message) => void;
  onRetry?: (message: Message) => void;
  onDiscard?: (message: Message) => void;
}

// A long name wraps, it is never cut.
const NOTE = 'ml-1 flex min-w-0 items-center gap-[0.3125rem] text-left text-sm text-ink-muted';

export function Said({ block, className, onWhisperBack, onRetry, onDiscard }: { block: LogMessage; className?: string } & SaidActions) {
  useMinuteClock();
  const { name, dm, whisper, state, message } = block;
  const failed = state.kind === 'notSent' ? state.reason : null;
  const note = whisper && (
    <>
      <Lock aria-hidden="true" size={14} strokeWidth={1.6} absoluteStrokeWidth className="shrink-0" />
      <span className={cn(CAP, 'min-w-0 [overflow-wrap:anywhere]')}>{whisper.mine ? `Whisper to ${whisper.peer}` : 'Whisper to you'}</span>
    </>
  );
  return (
    <section data-log-message={block.key} className={cn('flex flex-col gap-2', className)}>
      <header className="flex min-h-6 items-center gap-2 pr-2 pl-1.5">
        {dm
          ? <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-fill text-sm font-bold text-ink"><span className={CAP}>D</span></span>
          : <LogRing ring={{ kind: 'creature', token: null, player: true }} name={name} head />}
        <h4 className={cn(CAP, 'min-w-0 font-body text-base leading-5 font-bold tracking-normal text-ink [overflow-wrap:anywhere]')}>{name}</h4>
        {whisper && (whisper.canReply && onWhisperBack
          ? <button type="button" onClick={() => onWhisperBack(message)} title={`Whisper to ${whisper.peer}`} className={cn(NOTE, 'touch-hit hover:text-ink')}>{note}</button>
          : <span title={`Only you and ${whisper.peer === DM ? 'the DM' : whisper.peer} can see this.`} className={NOTE}>{note}</span>)}
        <Tooltip content={`${dayText(block.at, new Date(), true)}, ${CLOCK.format(new Date(block.at))}`} side="bottom" flash={2500} className="ml-auto">
          <time dateTime={block.at} className={cn(CAP, 'text-sm whitespace-nowrap text-ink-muted lining-nums')}>{state.kind === 'sending' ? 'Sending.' : logTime(block.at)}</time>
        </Tooltip>
      </header>
      <p className={cn(
        CAP, 'text-base leading-[1.375rem] whitespace-pre-wrap text-ink [overflow-wrap:anywhere]',
        whisper ? 'rounded-xl border border-dashed border-ink/40 p-3 pl-[2.3125rem]' : '-mt-0.5 pr-3 pl-[2.375rem]',
      )}>
        {block.text}
      </p>
      {failed !== null && (
        <div role="status" className="-mt-0.5 flex flex-wrap items-center gap-2 pr-2.5 pl-[2.375rem] text-sm text-danger-ink">
          <span className="min-w-0 flex-1">Not sent: {failed.replace(/\.$/, '')}.</span>
          <button type="button" onClick={() => onRetry?.(message)} className={LOG_BUTTON}>Retry</button>
          <button type="button" onClick={() => onDiscard?.(message)} className={LOG_BUTTON}>Discard</button>
        </div>
      )}
    </section>
  );
}

/** A figure or a dice term ("5", "2d12"), not the number in "3rd". */
const FIGURE = /\b(\d+(?:d\d+)?)\b/;

export function SystemLine({ block, className }: { block: LogSystemLine; className?: string }) {
  useMinuteClock();
  const when = logTime(block.at);
  // Like an entry's head, a line from another day says which.
  const old = new Date(block.at).toDateString() !== new Date().toDateString();
  return (
    <p data-log-system={block.key} title={when} className={cn(CAP, 'px-2 text-center text-sm leading-5 text-ink-muted [overflow-wrap:anywhere]', className)}>
      {block.inkNumbers ? block.text.split(FIGURE).map((part, i) => (i % 2 ? <span key={i} className="text-ink">{part}</span> : part)) : block.text}
      {old && <> <span aria-hidden="true" className="mx-1 inline-block h-3 w-px bg-hairline [vertical-align:calc(.5cap-0.375rem)]" /> <time dateTime={block.at} className="whitespace-nowrap lining-nums">{when}</time></>}
    </p>
  );
}
