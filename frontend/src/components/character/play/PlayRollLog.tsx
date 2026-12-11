/**
 * The play page's roll log: one bar under the page's heading, kept at the top of
 * the screen while the sheet scrolls, that shows the latest roll or cast and opens to the list (entries drawn by the table's
 * own DiceResult). Oldest at the top, newest at the bottom, as the table's log.
 * Added for Mistwarden on 2026-12-11.
 */

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Trash2 } from 'lucide-react';
import { CAP } from '@/components/character-sheets/fifth-edition/sheetStyle';
import DiceResult from '@/components/campaign/DiceResult';
import { KIND_WORD, rollKindLabel } from '@/utils/rollKinds';
import type { PlayLogEntry } from './usePlayRolls';

interface PlayRollLogProps {
  entries: PlayLogEntry[];
  userId: string;
  /** Users who are GMs of the campaign, to name who rolled; none without one. */
  gmUserIds?: ReadonlySet<string>;
  /** Says where the rolls go: the campaign's table, or this page alone. */
  where: string;
  /** Empties the log; absent for a campaign's, which the server keeps. */
  onClear?: () => void;
}

/** The newest entry in a few words, for the closed bar. */
function latest(entry: PlayLogEntry | undefined): string {
  if (!entry) return 'No rolls yet';
  if (entry.kind === 'line') return entry.text;
  const { label, kind } = rollKindLabel(entry.roll);
  const name = [label, kind ? KIND_WORD[kind] : ''].filter(Boolean).join(' ') || entry.roll.expression;
  return `${name}: ${entry.roll.result}`;
}

export function PlayRollLog({ entries, userId, gmUserIds, where, onClear }: PlayRollLogProps) {
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const newest = entries[entries.length - 1];

  // The newest entry is in view when the list opens and as each one arrives.
  useEffect(() => {
    if (open && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [open, newest?.key]);

  return (
    <section
      aria-label="Roll log"
      data-play-log
      className={`sticky top-0 z-20 mx-auto mb-3 w-full max-w-[1100px] border-moss-green/30 bg-soft-cream shadow-md sm:border-2 ${open ? 'border-t-2 border-b-0 sm:border-b-0 sm:rounded-t-xl' : 'border-y-2 sm:rounded-xl'}`}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="touch-target flex min-h-11 w-full items-center gap-3 rounded-t-[inherit] px-3 text-left text-ink sm:px-6 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
      >
        <span className={`shrink-0 text-sm font-semibold ${CAP}`}>Roll log</span>
        <span className={`min-w-0 flex-1 text-sm text-ink-secondary ${CAP}`}>{latest(newest)}</span>
        <ChevronDown className={`size-5 shrink-0 text-ink-secondary transition-transform ${open ? 'rotate-180' : 'translate-y-px'}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full z-20 -mx-0.5 border-2 border-t-0 border-moss-green/30 bg-soft-cream shadow-xl max-sm:mx-0 max-sm:border-x-0 sm:rounded-b-xl">
          <div className="flex min-h-11 items-center justify-between gap-3 px-3 sm:px-6">
            <p className="min-w-0 text-xs text-ink-secondary">{where}</p>
            {onClear && (
              <button
                type="button"
                onClick={onClear}
                disabled={entries.length === 0}
                className="touch-target inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm text-ink-secondary hover:bg-ink/10 disabled:opacity-40"
              >
                <Trash2 className="size-4" aria-hidden="true" />
                <span className={CAP}>Clear</span>
              </button>
            )}
          </div>
          <div ref={list} role="log" aria-live="polite" aria-label="Rolls and casts" className="max-h-[55vh] overflow-y-auto overscroll-contain px-3 pb-3 sm:px-6">
            {entries.length === 0 ? (
              <p className="py-3 text-sm text-ink-muted">Nothing rolled yet. Tap a stat on the sheet to roll it.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {entries.map((entry) => (
                  <li key={entry.key}>
                    {entry.kind === 'roll' ? (
                      <DiceResult roll={entry.roll} isCurrentUser={entry.roll.userId === userId} rollerIsGM={entry.roll.userId !== null && !!gmUserIds?.has(entry.roll.userId)} dense />
                    ) : (
                      <p className="rounded-lg border border-ink/15 bg-paper px-3 py-2 text-sm text-ink">{entry.text}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
