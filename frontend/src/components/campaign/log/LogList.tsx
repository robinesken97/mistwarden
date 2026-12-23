// Added for Mistwarden on 2026-12-23.
// ============================================
// The log's scrolling list around LogStream: what stands there while nothing does, "Load more" over the oldest entry and
// "Newest" under the last. It follows what arrives only while the reader is at the end, always for their own entry, and keeps
// them where they read when older entries are put in above. It takes hooks/useLogStream.ts' answer as it is.
// ============================================

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown } from 'lucide-react';
import type { useLogStream } from '@/hooks/useLogStream';
import type { Message } from '@/types';
import { cn } from '@/utils/cn';
import LogStream from './LogStream';
import { LOG_BUTTON } from './Said';
import { CAP } from './parts';

type Stream = ReturnType<typeof useLogStream>;

export interface LogListProps extends Pick<Stream,
'blocks' | 'loading' | 'error' | 'reload' | 'hasOlder' | 'loadOlder' | 'loadingOlder' | 'olderCount' | 'quiet' | 'latest' | 'onAtNewest' | 'showSecret' | 'hasSecret' | 'retry' | 'discard'> {
  onWhisperBack?: (message: Message) => void;
  under?: (entryKey: string) => ReactNode;
  defaultOpen?: readonly string[];
  className?: string;
}

/** As far from the end as still counts as at it, in px (the chat's). */
const AT_END = 50;
const QUIET_LINE = 'text-center text-sm leading-5 text-balance text-ink-muted';

/** A read that failed, and the way to try it again where no button beside it does. */
function Failed({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2">
      <p className="text-center text-sm leading-5 text-danger-ink">{text.replace(/\.$/, '')}.</p>
      {onRetry && <button type="button" onClick={onRetry} className={LOG_BUTTON}>Retry</button>}
    </div>
  );
}

export default function LogList({ blocks, loading, error, reload, hasOlder, loadOlder, loadingOlder, olderCount, quiet, latest, onAtNewest, showSecret, hasSecret, retry, discard, onWhisperBack, under, defaultOpen, className }: LogListProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  /** The distance from the content's end to the reader's top edge: what stays when older entries come in above. */
  const fromEnd = useRef(0);
  const seen = useRef({ key: latest?.key, older: olderCount });
  const [fresh, setFresh] = useState(false);
  const [fade, setFade] = useState({ top: false, end: false });

  /** Where the reader stands now. */
  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const below = el.scrollHeight - el.scrollTop - el.clientHeight;
    atEnd.current = below < AT_END;
    fromEnd.current = el.scrollHeight - el.scrollTop;
    if (atEnd.current) setFresh(false);
    setFade((was) => (was.top === el.scrollTop > 1 && was.end === below > 1 ? was : { top: el.scrollTop > 1, end: below > 1 }));
    onAtNewest(atEnd.current);
  }, [onAtNewest]);

  const toEnd = useCallback(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const { key, older } = seen.current;
    seen.current = { key: latest?.key ?? key, older: olderCount };
    const arrived = !!latest && latest.key !== key;
    // Another campaign or role starts over, at the end.
    if (loading) atEnd.current = true;
    if (arrived && latest.own) atEnd.current = true;
    else if (arrived && !atEnd.current) setFresh(true);
    if (olderCount !== older && !(arrived && latest.own)) el.scrollTop = el.scrollHeight - fromEnd.current;
    else if (atEnd.current) toEnd();
    measure();
  }, [blocks, loading, latest, olderCount, measure, toEnd]);

  // The panel got another height (the keyboard, the foot): at the end it stays there. The list got one (a row opened): look again.
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver((entries) => {
      if (entries.some((e) => e.target === scroller.current) && atEnd.current) toEnd();
      measure();
    });
    watch.observe(scroller.current!);
    watch.observe(content.current!);
    return () => watch.disconnect();
  }, [measure, toEnd]);

  const empty = blocks.length === 0;
  const older = error?.of === 'older' ? error.text : null;
  const newest = error?.of === 'newest' ? error.text : null;
  const nothing = loading ? 'Loading the log.' : !showSecret && hasSecret ? 'Secret rolls are hidden. Use the eye button to show them.' : 'No messages yet.';
  const mask = fade.top || fade.end ? `linear-gradient(transparent, #000 ${fade.top ? 24 : 0}px, #000 calc(100% - ${fade.end ? 24 : 0}px), transparent)` : undefined;

  return (
    <div className={cn('@container/feed flex min-h-0 flex-1 flex-col', className)}>
      <div
        ref={scroller}
        data-log-scroll=""
        role="log"
        aria-label="Table log"
        aria-live={quiet ? 'off' : 'polite'}
        onScroll={measure}
        className="min-h-0 flex-1 overflow-y-auto"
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
                <LogStream blocks={blocks} defaultOpen={defaultOpen} under={under} onWhisperBack={onWhisperBack} onRetry={retry} onDiscard={discard} />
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
            <ArrowDown aria-hidden="true" className="size-4" />
            <span className={CAP}>Newest</span>
          </button>
        </div>
      )}
    </div>
  );
}
