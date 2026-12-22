/**
 * The play page's roll log: one bar at the top of the screen, kept there while
 * the sheet scrolls. Closed it is a single line, the newest roll or cast with
 * its total at the right and, where it is not the sheet's, whose it is in front;
 * it opens to the list, oldest at the top and newest at
 * the bottom as the table's log, which it draws too (campaign/log), a sheet
 * line (a cast) as a card like a roll's. A roll never opens it. Added for Mistwarden on 2026-12-11.
 */

import { Fragment, useEffect, useRef, useState } from 'react';
import { ChevronDown, Trash2 } from 'lucide-react';
import { CAP } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { rollColumns } from '@/components/campaign/DiceResult';
import RollLogList from '@/components/campaign/log/RollLogList';
import { bringIntoView, olderCard } from '@/components/campaign/log/follow';
import { lineRoll } from '@/components/campaign/log/lineRoll';
import { EventLine } from '@/components/campaign/combat/EventLog';
import { combatColumns, eventHead } from '@/utils/combatEventRows';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { Hint } from '@/components/ui/Block';
import { Who, What } from '@/components/ui/FeedLine';
import { KIND_WORD, rollKindLabel } from '@/utils/rollKinds';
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
  /** The characters' pictures by name, for a head with no token. */
  pictures?: Readonly<Record<string, string>>;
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

type LineEntry = Extract<PlayLogEntry, { kind: 'line' }>;
const parts = (entry: LineEntry) => logParts(entry.text, entry.who);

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

export function PlayRollLog({ entries, events = NO_EVENTS, viewerIsGm = false, attackInHead = false, userId, sheetName, gmUserIds, pictures, where, problem, onClear }: PlayRollLogProps) {
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const items = playLogItems(entries, events, viewerIsGm);
  const columns = columnsOf(items);
  const newest = items[items.length - 1];
  // Whose the newest roll is, as this reader is sent it (DiceResult's heading): its creature, or another person's name for a plain roll.
  const subject = newest?.kind === 'roll'
    ? newest.roll.realName || newest.roll.characterName || (newest.roll.userId !== userId ? newest.roll.userName || 'A deleted account' : null)
    : null;
  // An event grows in place as its saves come in.
  const newestEvent = newest?.kind === 'event' ? newest.event : null;

  // The newest entry is in view when the list opens and as each one arrives (a longer list than the room scrolls; a short one does not).
  const newestId = newest?.kind === 'roll' ? newest.roll.id ?? newest.key : newest?.key;
  useEffect(() => {
    if (!open || !list.current) return;
    // Damage joins its attack's card further up.
    const card = newestId === undefined ? null : olderCard(list.current, newestId);
    if (card) bringIntoView(list.current, card);
    else list.current.scrollTop = list.current.scrollHeight;
  }, [open, newestId, newestEvent]);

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
      {problem && <p role="alert" className="border-t border-ink/12 px-3 py-3 text-sm text-danger-ink sm:px-6">{problem}</p>}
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
              // The table's log (campaign/log/RollLogList); the column widths are the events'.
              <RollLogList
                items={items}
                userId={userId}
                isGmRoller={(id) => gmUserIds?.has(id) === true}
                pictures={pictures}
                events={{ columns, viewerIsGm, attackInHead }}
                style={rollColumns([], columns.totals)}
              />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
