/**
 * The play page's roll log: one bar at the top of the screen, kept there while
 * the sheet scrolls. Closed it is a single line, the newest roll or cast with
 * its total at the right; it opens to the list, oldest at the top and newest at
 * the bottom as the table's log, each entry a card: a roll is the dice panel's
 * own DiceResult (dense) in a framed card, a sheet line (a cast) is built like
 * it. A roll never opens it. Added for Mistwarden on 2026-12-11.
 */

import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react';
import { motion } from 'framer-motion';
import { ChevronDown, Trash2, WandSparkles } from 'lucide-react';
import { CAP } from '@/components/character-sheets/fifth-edition/sheetStyle';
import DiceResult from '@/components/campaign/DiceResult';
import { Hint } from '@/components/ui/Block';
import { LayoutContext } from '@/contexts/LayoutContext';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { COMPACT_LAYOUT_QUERY } from '@/constants/layout';
import { Who, What } from '@/components/ui/FeedLine';
import { cn } from '@/utils/cn';
import { DieIcon } from '@/components/ui/DieButton';
import { dieForExpression } from '@/utils/rollFormula';
import { KIND_WORD, rollKindLabel } from '@/utils/rollKinds';
import { logParts } from '@/utils/logLine';
import type { DiceRolledEvent } from '@/types';
import type { PlayLogEntry } from './usePlayRolls';

interface PlayRollLogProps {
  entries: PlayLogEntry[];
  userId: string;
  /** Users who are GMs of the campaign, to name who rolled; none without one. */
  gmUserIds?: ReadonlySet<string>;
  /** Says where the rolls go: the campaign's table, or this page alone. */
  where: string;
  /** The last change that could not be saved: said here, since the bar stays in view while the sheet scrolls. */
  problem?: string | null;
  /** Empties the log; absent for a campaign's, which the server keeps. */
  onClear?: () => void;
}

/** What a roll is for in a few words: its kind, then its label ("Save Intelligence"); the expression when it names neither. */
function rollName(roll: DiceRolledEvent): string {
  const { kind, label } = rollKindLabel(roll);
  return [kind && kind !== 'custom' ? KIND_WORD[kind] : '', label].filter(Boolean).join(' ') || roll.expression;
}

/** A sheet line in parts (utils/logLine.ts): who in the accent, what in ink and bold, the filler muted. Older or foreign text shows plain. */
function LineText({ text, who, short = false }: { text: string; who?: string; /** Without the name, for the one-line bar. */ short?: boolean }) {
  const parts = logParts(text, who);
  if (!parts) return <>{text}</>;
  return (
    <>
      {parts.filter((part) => !(short && part.kind === 'who')).map((part, i) => (
        <Fragment key={i}>
          {(() => {
            const text = short && i === 1 ? part.text.trimStart() : part.text;
            return part.kind === 'who' ? <Who>{text}</Who> : part.kind === 'what' ? <What>{text}</What> : <span className="text-ink-muted">{text}</span>;
          })()}
        </Fragment>
      ))}
    </>
  );
}

/** An entry's card: the card surface and frame, 16 px of ink inside (the row's own 12 px of air plus 4), 8 px between cards (the list's gap). */
const CARD = 'list-none rounded-xl border border-ink/12 bg-surface px-4 py-1 text-ink';
/** The lowercase time beside the name, .25 px over its middle (DiceResult's TIME_LINE). */
const TIME_LINE = '[vertical-align:.069em]';
/** A symbol on the cap band of the 14/20 second line (DiceResult's damage symbols sit the same way). */
const LINE_ICON = 'mr-1 inline-block [vertical-align:calc(.35em-.4375rem)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]';
/** The roll in a line's text ("8d6 = 27", "1d20 = 5: the row"): its expression and what follows the total, and the total itself. */
const LINE_ROLL = /^(.*?)\s*=\s*(-?\d+)(.*)$/;

type LineEntry = Extract<PlayLogEntry, { kind: 'line' }>;
const parts = (entry: LineEntry) => logParts(entry.text, entry.who);

/** The roll a line's text carries after its " · ": its expression (with what follows the total) and the total; null without a total. */
function lineRoll(p: ReturnType<typeof logParts>): { expression: string; total: string } | null {
  const rest = p?.slice(3) ?? [];
  const roll = rest.length >= 2 && rest[rest.length - 2].text.trim() === '·' ? rest[rest.length - 1].text : null;
  const m = roll?.match(LINE_ROLL);
  return m ? { expression: `${m[1]}${m[3]}`.trim(), total: m[2] } : null;
}

/** Figures in the longest total of the entries (a line's too), at least two. */
function totalWidth(entries: PlayLogEntry[]): number {
  return Math.max(2, ...entries.map((e) => (e.kind === 'roll' ? String(e.roll.result).length : (lineRoll(parts(e))?.total.length ?? 0))));
}

/** How long ago, as DiceResult words it ("just now", "30s ago", "5m ago", then the time of day from an hour). */
function stamp(timestamp: string): string {
  const seconds = Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000);
  if (seconds < 10) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** The total's column, one width for every card in the list (--roll-total), as the dice log's. */
const TOTAL = 'min-w-[var(--roll-total,2ch)] text-right text-2xl leading-8 font-extrabold lining-nums tabular-nums text-ink';

/**
 * A sheet line (a cast, an item used) as a card built like a roll's: the roll's die in the ring, who in the accent with the time, then the verb muted and
 * the thing in bold ink with its symbol where one exists, then the roll's expression in the dice log's mono line; the total,
 * when the text carries one, at the right in the dice log's total style.
 */
function LineCard({ entry }: { entry: LineEntry }) {
  const p = parts(entry);
  const verb = p?.[1]?.text.trim();
  const what = p?.[2]?.text;
  const rest = p?.slice(3) ?? [];
  // The parenthesis after the thing; the roll after the " · " is the expression line and the total.
  const filler = rest.filter((part) => part.kind === 'filler' && part.text.trim() !== '·').map((part) => part.text).join('');
  const rolled = lineRoll(p);
  const lastWhat = rest.length >= 2 && rest[rest.length - 2].text.trim() === '·' ? rest[rest.length - 1].text : null;
  const total = rolled?.total ?? null;
  const expression = rolled?.expression ?? lastWhat;
  const face = expression ? dieForExpression(expression) : null;
  return (
    <li className={CARD}>
      <motion.div
        initial={{ opacity: 0, y: -10, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        data-log-line
        className="row row-lead"
      >
        {/* The ring holds the roll's die where the line has one, and stays empty otherwise, so every card's words start in one column. */}
        <span aria-hidden="true" className="row-ring">
          {face !== null && (
            <span className="grid size-full place-items-center rounded-full bg-surface-light text-ink ring-2 ring-inset ring-ink-muted"><DieIcon face={face} size={24} /></span>
          )}
        </span>
        <div className="row-text">
          <div className="row-title flex items-start gap-2 text-base">
            <span className={cn('min-w-0 [overflow-wrap:anywhere]', CAP)}>
              {entry.who && <Who>{entry.who}</Who>}
              <span className={cn('whitespace-nowrap text-sm font-normal text-ink-muted', entry.who && 'ml-2', TIME_LINE)}>{stamp(entry.timestamp)}</span>
            </span>
          </div>
          <div className="row-line text-sm [overflow-wrap:anywhere]">
            {p && verb && what ? (
              <>
                {verb}{' '}
                {verb === 'casts' && <WandSparkles aria-hidden="true" strokeWidth={1.6} className={cn(LINE_ICON, 'size-3.5 text-ink')} />}
                <What>{what}</What>{filler}
              </>
            ) : entry.who && entry.text.startsWith(entry.who) ? entry.text.slice(entry.who.length).trim() : entry.text}
          </div>
          {expression && <div className="mt-u8 font-mono text-xs leading-4 text-ink-muted [text-box:trim-end_cap_alphabetic] [overflow-wrap:anywhere]">{expression}</div>}
        </div>
        {total !== null && (
          <span className="row-trail">
            <span className={TOTAL}><span className="sr-only">= </span>{total}</span>
          </span>
        )}
      </motion.div>
    </li>
  );
}

export function PlayRollLog({ entries, userId, gmUserIds, where, problem, onClear }: PlayRollLogProps) {
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  // The play page has no table layout above it, so DiceResult would draw its wide card at every width; the phone's is drawn below 1,024 px, as the dice panel does.
  const compact = useMediaQuery(COMPACT_LAYOUT_QUERY);
  const newest = entries[entries.length - 1];

  // The newest entry is in view when the list opens and as each one arrives (a longer list than the room scrolls; a short one does not).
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
        {!newest ? (
          <span className={`min-w-0 flex-1 text-sm text-ink-secondary ${CAP}`}>No rolls yet</span>
        ) : newest.kind === 'line' ? (
          <span className={`min-w-0 flex-1 text-sm ${CAP}`}><LineText text={newest.text} who={newest.who} short /></span>
        ) : (
          <>
            <span className={`min-w-0 flex-1 text-sm font-bold ${CAP}`}>{rollName(newest.roll)}</span>
            <span className={`shrink-0 text-base font-bold [font-variant-numeric:lining-nums_tabular-nums] ${CAP}`}>{newest.roll.result}</span>
          </>
        )}
        <ChevronDown className={`size-5 shrink-0 text-ink-secondary transition-transform ${open ? 'rotate-180' : 'translate-y-px'}`} aria-hidden="true" />
      </button>
      {problem && <p role="alert" className="border-t border-ink/12 px-3 py-3 text-sm text-danger-ink sm:px-6">{problem}</p>}
      {open && (
        <div className="absolute inset-x-0 top-full z-20 -mx-0.5 flex max-h-[50dvh] flex-col border-2 border-t-0 border-moss-green/30 bg-soft-cream shadow-xl max-sm:mx-0 max-sm:border-x-0 sm:rounded-b-xl">
          <div className="flex min-h-11 shrink-0 items-center justify-between gap-3 px-3 sm:px-6">
            <Hint className="min-w-0">{where}</Hint>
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
          <div ref={list} role="log" aria-live="polite" aria-label="Rolls and casts" className="min-h-0 overflow-y-auto overscroll-contain px-3 pb-3 pt-1 sm:px-6">
            {entries.length === 0 ? (
              <p className="py-3 text-sm text-ink-muted">Nothing rolled yet. Tap a stat on the sheet to roll it.</p>
            ) : (
              // One total column for the log, as the dice panel's: the longest total sets it.
              <LayoutContext.Provider value={compact ? 'phone' : 'wide'}>
                <ul className="flex flex-col gap-2" style={{ '--roll-total': `${totalWidth(entries)}ch` } as CSSProperties}>
                  {entries.map((entry) => entry.kind === 'line' ? <LineCard key={entry.key} entry={entry} /> : (
                    <li key={entry.key} className={CARD}>
                      <DiceResult roll={entry.roll} isCurrentUser={entry.roll.userId === userId} rollerIsGM={entry.roll.userId !== null && gmUserIds?.has(entry.roll.userId)} dense />
                    </li>
                  ))}
                </ul>
              </LayoutContext.Provider>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
