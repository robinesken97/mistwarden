/**
 * The play page's roll log: one bar at the top of the screen, kept there while
 * the sheet scrolls. Closed it is a single line, the newest roll or cast with
 * its total at the right and, where it is not the sheet's, whose it is in front;
 * it opens to the list, oldest at the top and newest at
 * the bottom as the table's log, each entry a card: a roll is the dice panel's
 * own DiceResult (dense) in a framed card, a sheet line (a cast) is built like
 * it. A roll never opens it. Added for Mistwarden on 2026-12-11.
 */

import { Fragment, type CSSProperties, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronDown, Trash2 } from 'lucide-react';
import { CAP } from '@/components/character-sheets/fifth-edition/sheetStyle';
import DiceResult, { Formula, LOG_AIR, ON_RESULT_COLUMN, RIGHT_COLUMN, rollColumns, stamp, TIME_LINE, TotalOnLine } from '@/components/campaign/DiceResult';
import EventEntry, { EventLine, resultWidth } from '@/components/campaign/combat/EventLog';
import { combatColumns, eventHead } from '@/utils/combatEventRows';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { Hint } from '@/components/ui/Block';
import SpellAndLevel, { CastSymbol } from '@/components/ui/SpellAndLevel';
import { Who, What } from '@/components/ui/FeedLine';
import { cn } from '@/utils/cn';
import { DieIcon } from '@/components/ui/DieButton';
import { dieForExpression } from '@/utils/rollFormula';
import { displayExpression, KIND_WORD, rollKindLabel } from '@/utils/rollKinds';
import { damageByType } from '@/utils/rules/effects/damageParts';
import { logParts } from '@/utils/logLine';
import type { DiceRolledEvent } from '@/types';
import { playLogItems, type PlayLogItem } from './playLogItems';
import type { PlayLogEntry } from './usePlayRolls';

interface PlayRollLogProps {
  entries: PlayLogEntry[];
  /** The table's combat events as this viewer was sent them (stores/combatEventsStore); none without a campaign. */
  events?: Readonly<Record<string, CombatEventSent>>;
  viewerIsGm?: boolean;
  /** The dev page's ?attack=head variant of an attack's entry (EventLog); the app keeps the default. */
  attackInHead?: boolean;
  userId: string;
  /** The sheet's name: the closed bar names the creature or person of a roll that is not its own. */
  sheetName?: string;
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
const CARD = 'list-none rounded-xl border border-ink/12 bg-surface px-4 text-ink';
/** A 16 px symbol on the cap band of the 16/20 second line (DiceResult's damage symbols sit the same way, at 14 px). */
const LINE_ICON = 'mr-1 inline-block size-4 [vertical-align:calc(.35em-.5rem)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.5rem)]';
/** The filler of a cast at a level, " (3rd level)": the level alone. */
const CAST_LEVEL = /^\s*\((\d+(?:st|nd|rd|th) level)\)$/;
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

/** The log's own columns: its total column (the dice panel's) is as wide as the longest total of the entries, a line's and an event's too. */
const columnsOf = (items: PlayLogItem[]) => combatColumns(
  items.flatMap((e) => (e.kind === 'event' ? [e.event] : [])),
  items.flatMap((e) => (e.kind === 'roll' ? [String(e.roll.result)] : e.kind === 'line' ? [lineRoll(parts(e))?.total ?? ''] : [])),
);

/** An event on the closed bar: what it was, and the damage or the d20 it rolled. */
function EventBar({ event, sheetName }: { event: CombatEventSent; sheetName?: string }) {
  const head = eventHead(event);
  const actor = head.actor?.realName ?? head.actor?.name;
  const total = (head.damage ?? head.roll)?.total;
  return (
    <>
      <span className={`min-w-0 flex-1 text-sm ${CAP}`}>{actor && actor !== sheetName && <><Who>{actor}</Who>{' '}</>}<EventLine head={head} /></span>
      {total !== undefined && <span className={`shrink-0 text-base font-bold [font-variant-numeric:lining-nums_tabular-nums] ${CAP}`}>{total}</span>}
    </>
  );
}

const NO_EVENTS = {};

/**
 * A sheet line (a cast, an item used) as a card built like a roll's: the roll's die in the ring, who in the accent with the time, then the verb muted and
 * the thing in bold ink with its symbol where one exists, then the roll's expression in the dice log's mono line; the total,
 * when the text carries one, at the right in the dice log's total style.
 */
function LineCard({ entry, onResultColumn }: { entry: LineEntry; onResultColumn: boolean }) {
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
  // A cast at a level ("casts Fireball (3rd level)") as the dice log's cast head: "casts [wand] Fireball | 3rd level" (round 13d).
  const spellLevel = verb === 'casts' ? filler.match(CAST_LEVEL)?.[1] ?? null : null;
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
          <div className="row-line [overflow-wrap:anywhere]">
            {p && verb && what && spellLevel ? (
              <SpellAndLevel name={what} level={spellLevel} />
            ) : p && verb && what ? (
              <>
                {verb}{' '}
                {verb === 'casts' && <CastSymbol name={what} className={LINE_ICON} />}
                <What>{what}</What>{filler}
              </>
            ) : entry.who && entry.text.startsWith(entry.who) ? entry.text.slice(entry.who.length).trim() : entry.text}
          </div>
          {expression && <div className="row-line text-base lining-nums [overflow-wrap:anywhere]"><Formula text={displayExpression(expression)} /></div>}
        </div>
        {total !== null && (
          <span className="row-trail">
            <span className={cn(RIGHT_COLUMN, onResultColumn && ON_RESULT_COLUMN.column)}><TotalOnLine centre={onResultColumn} className={onResultColumn ? ON_RESULT_COLUMN.line : undefined}><span className="sr-only">= </span>{total}</TotalOnLine></span>
          </span>
        )}
      </motion.div>
    </li>
  );
}

export function PlayRollLog({ entries, events = NO_EVENTS, viewerIsGm = false, attackInHead = false, userId, sheetName, gmUserIds, where, problem, onClear }: PlayRollLogProps) {
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const items = playLogItems(entries, events, viewerIsGm);
  const columns = columnsOf(items);
  const hasEvents = items.some((item) => item.kind === 'event');
  const newest = items[items.length - 1];
  // Whose the newest roll is, as this reader is sent it (DiceResult's heading): its creature, or another person's name for a plain roll.
  const subject = newest?.kind === 'roll'
    ? newest.roll.realName || newest.roll.characterName || (newest.roll.userId !== userId ? newest.roll.userName || 'A deleted account' : null)
    : null;
  // An event grows in place as its saves come in.
  const newestEvent = newest?.kind === 'event' ? newest.event : null;

  // The newest entry is in view when the list opens and as each one arrives (a longer list than the room scrolls; a short one does not).
  useEffect(() => {
    if (open && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [open, newest?.key, newestEvent]);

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
        className="touch-target flex min-h-11 w-full items-center gap-3 rounded-t-[inherit] px-3 py-3 text-left text-ink sm:px-6 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
      >
        <span className={`shrink-0 text-sm font-semibold ${CAP}`}>Roll log</span>
        {!newest ? (
          <span className={`min-w-0 flex-1 text-sm text-ink-secondary ${CAP}`}>No rolls yet</span>
        ) : newest.kind === 'event' ? <EventBar event={newest.event} sheetName={sheetName} /> : newest.kind === 'line' ? (
          <span className={`min-w-0 flex-1 text-sm ${CAP}`}><LineText text={newest.text} who={newest.who} short /></span>
        ) : (
          <>
            <span className={`min-w-0 flex-1 text-sm font-bold ${CAP}`}>{subject && subject !== sheetName && <><Who>{subject}</Who>{' '}</>}{rollName(newest.roll)}</span>
            <span className={`shrink-0 text-base font-bold [font-variant-numeric:lining-nums_tabular-nums] ${CAP}`}>{newest.roll.result}</span>
          </>
        )}
        <ChevronDown className={`size-5 shrink-0 text-ink-secondary transition-transform ${open ? 'rotate-180' : 'translate-y-px'}`} aria-hidden="true" />
      </button>
      {problem && <p role="alert" className="border-t border-hairline px-3 py-3 text-sm text-danger-ink sm:px-6">{problem}</p>}
      {open && (
        <div className="absolute inset-x-0 top-full z-20 -mx-0.5 flex max-h-[var(--play-log-max,calc(100dvh-9rem))] flex-col border-2 border-t-0 border-moss-green/30 bg-soft-cream shadow-xl max-sm:mx-0 max-sm:border-x-0 sm:rounded-b-xl">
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
            {items.length === 0 ? (
              <p className="py-3 text-sm text-ink-muted">Nothing rolled yet. Tap a stat on the sheet to roll it.</p>
            ) : (
              // One total column for the log, as the dice panel's: the widest total sets it, flush on the cards' right line (RIGHT_COLUMN).
              // With events in it, every total stands on the events' one result line (DiceResult ON_RESULT_COLUMN); the list is the container of its 56 rem switch.
              <ul className={cn('flex flex-col gap-2 @container', LOG_AIR)} style={{ ...rollColumns([], columns.totals), ...(hasEvents && { '--roll-result': resultWidth(columns) }) } as CSSProperties}>
                {items.map((entry) => entry.kind === 'line' ? <LineCard key={entry.key} entry={entry} onResultColumn={hasEvents} /> : entry.kind === 'event' ? (
                  <li key={entry.key} className={CARD}><EventEntry event={entry.event} rolls={entry.rolls} columns={columns} viewerIsGm={viewerIsGm} form="auto" time attackInHead={attackInHead} /></li>
                ) : (
                  <li key={entry.key} className={CARD}>
                    <DiceResult roll={entry.roll} isCurrentUser={entry.roll.userId === userId} rollerIsGM={entry.roll.userId !== null && gmUserIds?.has(entry.roll.userId)} dense showRoller={entry.roll.userId !== userId} damageByType={damageByType(entry.roll)} onResultColumn={hasEvents} />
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
