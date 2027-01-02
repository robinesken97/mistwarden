// Added for Mistwarden on 2026-12-23.
// ============================================
// The log's scrolling list around LogStream: what stands there while nothing does, "Load more" over the oldest entry and
// "Newest" under the last. It follows what arrives only while the reader is at the end, always for their own entry, and keeps
// them where they read when something above them changes its height or older entries are put in. A row opened at the end is
// scrolled into view. It takes hooks/useLogStream.ts' answer as it is.
// ============================================

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode, useEffect } from 'react';
import { UNFOLD_MS } from '@/components/ui/Unfold';
import { ArrowDown } from 'lucide-react';
import type { useLogStream } from '@/hooks/useLogStream';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import type { Message } from '@/types';
import { cn } from '@/utils/cn';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { useDiceLogOnScreen } from '@/utils/diceLogOnScreen';
import LogStream from './LogStream';
import { LOG_BUTTON } from './Said';
import type { LogBlock } from './model';
import { CAP } from './parts';

type Stream = ReturnType<typeof useLogStream>;

export interface LogListProps extends Pick<Stream,
'blocks' | 'loading' | 'error' | 'reload' | 'hasOlder' | 'loadOlder' | 'loadingOlder' | 'olderCount' | 'quiet' | 'latest' | 'onAtNewest' | 'showSecret' | 'hasSecret' | 'retry' | 'discard'> {
  onWhisperBack?: (message: Message) => void;
  under?: (entryKey: string) => ReactNode;
  onUndo?: (event: CombatEventSent) => void;
  defaultOpen?: readonly string[];
  className?: string;
  /** What the list is read out as. */
  label?: string;
}

/** As far from the end as still counts as at it, in px (the chat's). */
const AT_END = 50;
/** The fade over the list's cut edges, in px. */
const FADE = 24;
const QUIET_LINE = 'text-center text-sm leading-5 text-balance text-ink-muted';

/** What the list can hold the reader by, top to bottom. */
const ANCHORS = '[data-log-row], [data-log-message], [data-log-system], [data-log-turn], [data-log-round]';

/** How far down the content an element stands: scrolling alone does not change it. */
const offsetOf = (scroller: Element, el: Element) => el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;

/** The first of them under the list's top edge and how far under it: what a reader scrolled up looks at. */
function anchorOf(scroller: Element, content: Element) {
  const edge = scroller.getBoundingClientRect().top;
  const all = content.querySelectorAll(ANCHORS);
  // Halved, not walked: this runs on every scroll over up to some hundred rows.
  let from = 0;
  for (let to = all.length; from < to;) {
    const mid = (from + to) >> 1;
    if (all[mid].getBoundingClientRect().top < edge) from = mid + 1;
    else to = mid;
  }
  const el = all[from];
  return el ? { el, offset: offsetOf(scroller, el) } : null;
}

/** When the newest entry shown was made. */
function newestAt(blocks: readonly LogBlock[]): string {
  const last = blocks[blocks.length - 1];
  if (!last || last.kind === 'round') return '';
  return last.kind === 'group' ? last.entries[last.entries.length - 1]?.at ?? '' : last.at;
}

/** A read that failed, and the way to try it again where no button beside it does. */
function Failed({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2">
      <p className="text-center text-sm leading-5 text-danger-ink">{text.replace(/\.$/, '')}.</p>
      {onRetry && <button type="button" onClick={onRetry} className={LOG_BUTTON}>Retry</button>}
    </div>
  );
}

export default function LogList({ blocks, loading, error, reload, hasOlder, loadOlder, loadingOlder, olderCount, quiet, latest, onAtNewest, showSecret, hasSecret, retry, discard, onWhisperBack, under, onUndo, defaultOpen, className, label = 'Table log' }: LogListProps) {
  const scroller = useRef<HTMLDivElement>(null);
  // The list itself: a panel whose foot leaves the list no height shows no roll.
  useDiceLogOnScreen(scroller);
  const content = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  /** The distance from the content's end to the reader's top edge: what stays when older entries come in above. */
  const fromEnd = useRef(0);
  const seen = useRef({ key: latest?.key, older: olderCount, at: '' });
  /** Held where it is for a reader above the end: Safari anchors nothing by itself, so the list does it everywhere. */
  const anchor = useRef<ReturnType<typeof anchorOf>>(null);
  /** The reader just opened or closed a row: the list leaves it where they pressed. */
  const pressed = useRef(false);
  /** Ends it once what they pressed has finished opening or closing (ui/Unfold). */
  const settled = useRef<number | undefined>(undefined);
  const following = useRef(0);
  const [fresh, setFresh] = useState(false);
  const hidden = useRef(false);
  const [fade, setFade] = useState({ top: false, end: false });
  const reduced = useReducedMotion();

  /** Where the reader stands now. */
  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    // Hidden with no height (a sheet that is its head alone): it comes back at its newest entry.
    if (!el.clientHeight) {
      hidden.current = true;
      atEnd.current = true;
      onAtNewest(true);
      return;
    }
    // Back from no height, WebKit tells of a list scrolled to its start before its new size is told: go to the end first.
    if (hidden.current) {
      hidden.current = false;
      el.scrollTop = el.scrollHeight;
    }
    const below = el.scrollHeight - el.scrollTop - el.clientHeight;
    atEnd.current = below < AT_END;
    fromEnd.current = el.scrollHeight - el.scrollTop;
    anchor.current = atEnd.current ? null : anchorOf(el, content.current!);
    if (atEnd.current) setFresh(false);
    setFade((was) => (was.top === el.scrollTop > 1 && was.end === below > 1 ? was : { top: el.scrollTop > 1, end: below > 1 }));
    onAtNewest(atEnd.current);
  }, [onAtNewest]);

  const toEnd = useCallback(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  /** At the end stays at the end; above it, what the reader looks at stays where it was. */
  const stay = useCallback(() => {
    const el = scroller.current;
    const held = anchor.current;
    if (atEnd.current) toEnd();
    else if (el && held?.el.isConnected) {
      const offset = offsetOf(el, held.el);
      const moved = offset - held.offset;
      // Only when something moved: writing the place stops a finger's momentum on an iPad.
      if (Math.abs(moved) < 0.5) return;
      held.offset = offset;
      el.scrollTop += moved;
    }
  }, [toEnd]);

  /** Just far enough that the opened row and its details are whole; of one too tall, its top. */
  const reveal = (row: Element) => {
    const el = scroller.current;
    if (!el || !row.querySelector('[aria-expanded="true"]')) return;
    const box = el.getBoundingClientRect();
    const at = row.getBoundingClientRect();
    const by = Math.min(at.bottom - box.bottom + FADE, at.top - box.top - FADE);
    if (by > 0) el.scrollTo({ top: el.scrollTop + by, behavior: 'auto' });
  };

  /** Follows the row while it grows, frame by frame, so that the two are one movement. The next press ends it. */
  const follow = (row: Element) => {
    const end = performance.now() + (reduced ? 0 : UNFOLD_MS + 40);
    const step = () => {
      reveal(row);
      if (performance.now() < end) following.current = requestAnimationFrame(step);
    };
    following.current = requestAnimationFrame(step);
  };

  useEffect(() => () => {
    window.clearTimeout(settled.current);
    cancelAnimationFrame(following.current);
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const { key, older, at } = seen.current;
    const newest = newestAt(blocks);
    seen.current = { key: latest?.key ?? key, older: olderCount, at: loading ? '' : newest };
    // Live ones are told by `latest`; what a rejoin brings is only newer than what was here.
    const arrived = !!latest && latest.key !== key;
    // Another campaign or role starts over, at the end.
    if (loading) atEnd.current = true;
    if (arrived && latest.own) atEnd.current = true;
    else if ((arrived || (at && newest > at)) && !atEnd.current) setFresh(true);
    if (olderCount !== older && !(arrived && latest.own)) el.scrollTop = el.scrollHeight - fromEnd.current;
    else stay();
    pressed.current = false;
    measure();
  }, [blocks, loading, latest, olderCount, measure, stay]);

  // The panel got another height (the keyboard, the foot), or the list did (a state wraps, a button or a font comes in).
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver((entries) => {
      if (!pressed.current || entries.some((e) => e.target === scroller.current)) stay();
      measure();
    });
    watch.observe(scroller.current!);
    watch.observe(content.current!);
    return () => watch.disconnect();
  }, [measure, stay]);

  const empty = blocks.length === 0;
  const older = error?.of === 'older' ? error.text : null;
  const newest = error?.of === 'newest' ? error.text : null;
  const nothing = loading ? 'Loading the log.' : !showSecret && hasSecret ? 'Secret rolls are hidden. Use the eye button to show them.' : 'No messages yet.';
  const mask = fade.top || fade.end ? `linear-gradient(transparent, #000 ${fade.top ? FADE : 0}px, #000 calc(100% - ${fade.end ? FADE : 0}px), transparent)` : undefined;

  return (
    <div className={cn('@container/feed flex min-h-0 flex-1 flex-col', className)}>
      <div
        ref={scroller}
        data-log-scroll=""
        role="log"
        aria-label={label}
        aria-live={quiet ? 'off' : 'polite'}
        // Not the text changes: "6 min ago" would be read out every minute.
        aria-relevant="additions"
        onScroll={measure}
        onClickCapture={(e) => {
          const opener = (e.target as Element).closest('[aria-expanded]');
          if (!opener) return;
          pressed.current = true;
          cancelAnimationFrame(following.current);
          window.clearTimeout(settled.current);
          settled.current = window.setTimeout(() => { pressed.current = false; }, UNFOLD_MS + 80);
          // A reader further up stays where they pressed.
          const row = opener.closest('[data-log-row]');
          if (row && atEnd.current) follow(row);
        }}
        className="min-h-0 flex-1 overflow-y-auto [overflow-anchor:none]"
        style={{ maskImage: mask, WebkitMaskImage: mask }}
      >
        {/* Empty: the same space above and below, so the line stands in the middle of the list. */}
        <div ref={content} className={cn('flex min-h-full flex-col justify-end px-1.5 pb-4 @max-[23.125rem]/feed:px-1', empty ? 'pt-4' : 'pt-6')}>
          {(hasOlder || older) && (
            <div className="flex flex-col items-center gap-2">
              {older && <Failed text={older} />}
              {hasOlder && (
                <button
                  type="button"
                  disabled={loadingOlder}
                  onClick={() => {
                    measure();
                    void loadOlder();
                  }}
                  className={LOG_BUTTON}
                >
                  Load more
                </button>
              )}
            </div>
          )}
          {empty
            ? !newest && <p className={cn(QUIET_LINE, 'flex flex-1 items-center justify-center px-4')}>{nothing}</p>
            : (
              <div className={cn(hasOlder && 'mt-6')}>
                <LogStream blocks={blocks} defaultOpen={defaultOpen} under={under} onUndo={onUndo} onWhisperBack={onWhisperBack} onRetry={retry} onDiscard={discard} />
              </div>
            )}
          {newest && <div className={cn(!empty && 'mt-6', empty && 'my-auto')}><Failed text={newest} onRetry={reload} /></div>}
        </div>
      </div>
      {fresh && (
        <div className="flex shrink-0 justify-center pt-2 pb-4">
          <button
            type="button"
            onClick={() => {
              atEnd.current = true;
              toEnd();
              measure();
            }}
            className={LOG_BUTTON}
          >
            <ArrowDown aria-hidden="true" size={16} strokeWidth={1.6} absoluteStrokeWidth />
            <span className={CAP}>Newest</span>
          </button>
        </div>
      )}
    </div>
  );
}
