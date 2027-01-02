/**
 * The play page's log: one bar at the top of the screen, kept there while the
 * sheet scrolls. Closed it is a single line, the newest roll or cast with its
 * total at the right and, where it is not the sheet's, whose it is in front; it
 * opens to the table's log (components/campaign/log/LogList), which takes what
 * the page rolled and wrote through playLogBlocks. A roll never opens it.
 * Added for Mistwarden on 2026-12-11.
 */

import { Fragment, useMemo, useRef, useState } from 'react';
import { ChevronDown, Trash2 } from 'lucide-react';
import { CAP } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { EventLine } from '@/components/campaign/combat/EventLog';
import LogList from '@/components/campaign/log/LogList';
import { RollSymbol } from '@/components/campaign/log/parts';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import { eventHead } from '@/utils/combatEventRows';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { Hint } from '@/components/ui/Block';
import { Who, What } from '@/components/ui/FeedLine';
import { menuMotion } from '@/components/ui/slideAway';
import { TABLE_CARD } from '@/constants/layout';
import { cn } from '@/utils/cn';
import { KIND_WORD, rollKindLabel } from '@/utils/rollKinds';
import { logParts, ROLL_MARK } from '@/utils/logLine';
import { CampaignRole, type DiceRolledEvent } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { playLogBlocks } from './playLogBlocks';
import { playLogItems } from './playLogItems';
import type { PlayLogEntry } from './usePlayRolls';

interface PlayLogProps {
  entries: PlayLogEntry[];
  /** The table's combat events as this viewer was sent them (stores/combatEventsStore); none without a campaign. */
  events?: Readonly<Record<string, CombatEventSent>>;
  /** Sees everything: the table's GM, and the owner of a sheet in no campaign. */
  viewerIsGm?: boolean;
  userId: string;
  /** The sheet's name: the closed bar names the creature or person of a roll that is not its own. */
  sheetName?: string;
  /** The sheet as it stands: a row's own symbol comes from it. */
  sheet?: Parameters<typeof playLogBlocks>[4];
  /** The library's spells, for the damage type under a cast's figure. */
  spells?: Parameters<typeof playLogBlocks>[5];
  /** Whose the sheet is: another who rolled is named in the head; none without one. */
  ownerId?: string | null;
  /** Users who are GMs of the campaign: the role's short label names them. */
  gmUserIds?: ReadonlySet<string>;
  /** Says where the rolls go: the campaign's table, or this page alone. */
  where: string;
  /** The last change that could not be saved: said here, since the bar stays in view while the sheet scrolls. */
  problem?: string | null;
  /** Empties the log; absent for a campaign's, which the server keeps. */
  onClear?: () => void;
  /** Row keys open at first (the dev page). */
  defaultOpen?: readonly string[];
}

/** What a roll is for in a few words: its kind, then its label ("Save Intelligence"); the expression when it names neither. */
function rollName(roll: DiceRolledEvent): string {
  const { kind, label } = rollKindLabel(roll);
  return [kind && kind !== 'custom' ? KIND_WORD[kind] : '', label?.replace(/ · DC \d+$/, '')].filter(Boolean).join(' ') || roll.expression;
}

/** Drawn where a stored line has its mark before a roll (ROLL_MARK): the short hairline that sets facts apart. */
const Mark = () => <><span className="sr-only">, </span><span aria-hidden="true" className="mx-2 inline-block h-3 w-px bg-hairline [vertical-align:calc(.5cap-0.375rem)]" /></>;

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
            if (text === ROLL_MARK) return <Mark />;
            if (parts[parts.indexOf(part) - 1]?.text === ROLL_MARK) return <What>{text.split(ROLL_MARK).map((roll, n) => <Fragment key={n}>{n > 0 && <Mark />}{roll}</Fragment>)}</What>;
            return part.kind === 'who' ? <Who log>{text}</Who> : part.kind === 'what' ? <What>{text}</What> : <span className="text-ink-muted">{text}</span>;
          })()}
        </Fragment>
      ))}
    </>
  );
}

/** An event on the closed bar: what it was, and the damage or the d20 it rolled. */
function EventBar({ event, sheetName }: { event: CombatEventSent; sheetName?: string }) {
  const head = eventHead(event);
  const actor = head.actor?.realName ?? head.actor?.name;
  const total = (head.damage ?? head.roll)?.total;
  return (
    <>
      <span className={`min-w-0 flex-1 text-sm ${CAP}`}>{actor && actor !== sheetName && <><Who log>{actor}</Who>{' '}</>}<EventLine head={head} /></span>
      {total !== undefined && <span className={`shrink-0 text-base font-bold [font-variant-numeric:lining-nums_tabular-nums] ${CAP}`}>{total}</span>}
    </>
  );
}

const NO_EVENTS = {};

// The play page's log is all here at once: nothing older to load, nothing to send again.
const nothing = () => undefined;
const loaded = async () => {};

export function PlayLog({ entries, events = NO_EVENTS, viewerIsGm = false, userId, sheetName, sheet, spells, ownerId, gmUserIds, where, problem, onClear, defaultOpen }: PlayLogProps) {
  const [open, setOpen] = useState(false);
  const items = useMemo(() => playLogItems(entries, events, viewerIsGm), [entries, events, viewerIsGm]);
  // A group keeps its key while the oldest entries drop off.
  const kept = useRef(new Map<string, string>());
  const blocks = useMemo(() => {
    const rolledBy = (roll: DiceRolledEvent) => {
      if (!ownerId || !roll.userId) return null;
      const gm = gmUserIds?.has(roll.userId);
      const name = roll.userName ?? 'a deleted account';
      return {
        // A plain roll already heads with the person's name.
        shown: roll.userId === ownerId ? null : gm ? CAMPAIGN_ROLE_SHORT[CampaignRole.GM] : roll.characterName ? name : null,
        said: roll.userId === userId ? '(you rolled)' : gm ? `(${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]} rolled)` : `(rolled by ${name})`,
      };
    };
    return playLogBlocks(items, { isGm: viewerIsGm, lookup: () => null, controls: () => true, players: new Set([userId]), rolledBy }, userId, kept.current, sheet, spells);
  }, [items, viewerIsGm, userId, ownerId, gmUserIds, sheet, spells]);
  const newest = items[items.length - 1];
  // Whose the newest roll is, as this reader is sent it (the log's head): its creature, or another person's name for a plain roll.
  const subject = newest?.kind === 'roll'
    ? newest.roll.realName || newest.roll.characterName || (newest.roll.userId !== userId ? newest.roll.userName || 'A deleted account' : null)
    : null;
  // The newest roll or cast as the open log's row has it; a line that makes no row is read from its own words.
  const row = newest && newest.kind !== 'event'
    ? blocks.flatMap((b) => (b.kind === 'group' ? b.entries.flatMap((e) => [e.head, ...e.rows]) : [])).find((r) => r?.key === newest.key)
    : undefined;
  const who = newest?.kind === 'line' ? newest.who : subject;
  const total = newest?.kind === 'roll' ? newest.roll.result : row?.result?.kind === 'figure' ? row.result.value : undefined;
  return (
    <section
      aria-label="Roll log"
      data-play-log
      className={cn(TABLE_CARD, 'w-full', open && 'sm:rounded-b-none')}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="touch-target flex min-h-12.5 w-full items-center gap-3 rounded-[inherit] px-4 py-3 text-left text-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
      >
        <span className={`shrink-0 text-sm font-semibold ${CAP}`}>Roll log</span>
        {!newest ? (
          <span className={`min-w-0 flex-1 text-sm text-ink-secondary ${CAP}`}>No rolls yet</span>
        ) : newest.kind === 'event' ? <EventBar event={newest.event} sheetName={sheetName} /> : (
          <>
            <span className={`min-w-0 flex-1 text-sm ${CAP}`}>
              {row ? (
                <>
                  {who && who !== sheetName && <><Who log>{who}</Who>{' '}</>}
                  {row.ring.kind === 'symbol' && <span className={cn('mr-1.5 ml-0.5 inline-flex', ICON_ON_CAPS_18)}><RollSymbol symbol={row.ring.symbol} /></span>}
                  <What>{row.name.text}</What>
                  {row.second[0]?.kind === 'text' && <span className="text-ink-muted">{' '}{row.second[0].text}</span>}
                </>
              ) : newest.kind === 'line' ? <LineText text={newest.text} who={newest.who} short /> : (
                <>{who && who !== sheetName && <><Who log>{who}</Who>{' '}</>}<What>{rollName(newest.roll)}</What></>
              )}
            </span>
            {total !== undefined && <span className={`shrink-0 text-base font-bold [font-variant-numeric:lining-nums_tabular-nums] ${CAP}`}>{total}</span>}
          </>
        )}
        <ChevronDown className={`size-5 shrink-0 text-ink-secondary transition-transform ${open ? 'rotate-180' : 'translate-y-px'}`} aria-hidden="true" />
      </button>
      {problem && <p role="alert" className="border-t border-hairline px-4 py-3 text-sm text-danger-ink">{problem}</p>}
      {open && (
        <div ref={menuMotion} className="absolute inset-x-0 top-full z-20 flex max-h-[var(--play-log-max,calc(100dvh-9rem))] flex-col rounded-2xl border border-float-edge bg-surface shadow-xl max-sm:mt-2 sm:-mx-px sm:rounded-t-none">
          <div className="flex min-h-11 shrink-0 items-center justify-between gap-3 border-b border-hairline px-4 py-2">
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
          <LogList
            label="Rolls and casts"
            blocks={blocks}
            // The newest entry is in view when the list opens and as each one arrives.
            latest={newest ? { key: newest.key, own: true, secret: false } : null}
            loading={false}
            error={null}
            reload={nothing}
            hasOlder={false}
            loadOlder={loaded}
            loadingOlder={false}
            olderCount={0}
            quiet={false}
            onAtNewest={nothing}
            showSecret
            hasSecret={false}
            retry={nothing}
            discard={nothing}
            defaultOpen={defaultOpen}
          />
        </div>
      )}
    </section>
  );
}
