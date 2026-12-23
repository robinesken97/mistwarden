// Added for Mistwarden on 2026-12-22.
// ============================================
// The log's list: round heads, turn heads and one box per action (joined entries share it) with its rows ruled by hairlines
// (rules §6 "THE LOG").
// It draws what `model.ts` hands it and decides nothing. Which rows are open is kept here, by their keys.
// ============================================

import { useCallback, useState } from 'react';
import { EyeOff, Heart } from 'lucide-react';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import { cn } from '@/utils/cn';
import LogRow, { Name, Status } from './LogRow';
import type { LogBlock, LogEntry, LogGroup, LogSum, LogTurnHead } from './model';
import { CAP, Cut, Hidden, LogRing } from './parts';

/** As the approved log: how long ago within the hour, else the clock. `formatRelativeTime` writes "31m ago" or "31 minutes ago", not the sketch's "31 min ago". */
function time(iso: string) {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes >= 0 && minutes < 60) return minutes < 1 ? 'just now' : `${minutes} min ago`;
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

function RoundHead({ round }: { round: number | null }) {
  return (
    <h3 data-log-round={round ?? 'none'} className="flex items-center gap-3 pt-6 font-body text-base leading-5 font-semibold tracking-normal text-ink-secondary before:h-px before:flex-1 before:bg-hairline after:h-px after:flex-1 after:bg-hairline">
      <span className={CAP}>{round === null ? 'Outside a fight' : `Round ${round}`}</span>
    </h3>
  );
}

const SUM = 'flex items-center gap-[0.3125rem] text-sm font-semibold text-ink-secondary lining-nums';

/** What the turn's targets took and got back, healing without a plus. */
function Sum({ sum }: { sum: LogSum }) {
  return (
    <>
      {sum.damage && (
        <span data-log-sum="damage" className={cn(SUM, 'ml-1')}>
          {sum.damage.type
            ? <><span className={CAP}>{sum.damage.total}</span><Cut size={16}><DamageTypeIcon type={sum.damage.type} size={16} /></Cut><Hidden> {damageTypeName(sum.damage.type)} damage</Hidden></>
            // Words alone stand a word space apart, not the symbol's 5 px.
            : <span className={CAP}>{sum.damage.total} damage</span>}
        </span>
      )}
      {sum.heal !== null && (
        <span data-log-sum="heal" className={cn(SUM, 'ml-1 text-success-ink')}>
          <span className={CAP}>{sum.heal}</span>
          <Cut size={16}><Heart aria-hidden="true" size={16} strokeWidth={1.6} fill="currentColor" /></Cut>
          <Hidden> healing</Hidden>
        </span>
      )}
    </>
  );
}

function TurnHead({ head }: { head: LogTurnHead }) {
  useMinuteClock(); // "just now" moves on while nothing else happens
  return (
    <header data-log-turn="" className="flex min-h-6 items-center gap-2 pr-2 pl-1.5">
      <LogRing ring={head.ring} name={head.name.text} head />
      <h4 className={cn(CAP, 'min-w-0 font-body text-base leading-5 font-bold tracking-normal text-ink [overflow-wrap:anywhere]')}><Name name={head.name} /></h4>
      {head.sum && <Sum sum={head.sum} />}
      {head.dmOnly && (
        <span className="ml-1 flex items-center gap-[0.3125rem] text-sm whitespace-nowrap text-ink-muted">
          <Cut size={16} mode="name" flat><EyeOff aria-hidden="true" size={16} strokeWidth={1.6} /></Cut>
          <span className={CAP}>DM only</span>
        </span>
      )}
      <time dateTime={head.at} className={cn(CAP, 'ml-auto text-sm whitespace-nowrap text-ink-muted lining-nums')}>{time(head.at)}</time>
    </header>
  );
}

// Under several rows like a second line: 12 px of ink to them, on the text column.
const STATUS = cn(CAP, '-mt-2 pr-2 pb-3 pl-14 text-sm leading-5 text-ink-muted [p+&]:mt-0 @max-[23.125rem]/log:pl-12');

/** One box: an entry and those joined to it. Its head row where it has one, a row per target, and what became of the whole thing. */
function EntryBox({ entries, open, onToggle, headSaysDm }: { entries: readonly LogEntry[]; open: ReadonlySet<string>; onToggle: (key: string) => void; headSaysDm: boolean }) {
  const [entry] = entries;
  const rows = entries.flatMap((e) => (e.head ? [e.head, ...e.rows] : e.rows));
  const isOpen = (i: number) => i >= 0 && rows[i].details !== null && open.has(rows[i].key);
  // A target's save is named by what the head over it asks for ("DEX save").
  const asked = new Map(entries.flatMap((e) => {
    const save = e.head?.second.find((part) => part.kind === 'save');
    return save?.kind === 'save' && save.abilities.length ? e.rows.map((row) => [row.key, `${save.abilities.map((a) => a.toUpperCase()).join(' or ')} save`] as const) : [];
  }));
  // What became of an entry is the third line of its head or only row; over several targets alone it stands under them all.
  const third = new Map(entries.flatMap((e) => {
    const row = e.head ?? (e.rows.length === 1 ? e.rows[0] : null);
    return e.status && row ? [[row.key, e.status] as const] : [];
  }));
  const under = entries.filter((e) => e.status && !e.head && e.rows.length !== 1);
  return (
    <div data-log-entry={entry.key} data-dm-only={entry.dmOnly ? '' : undefined} className={cn('rounded-xl bg-fill', entry.dmOnly && 'outline-1 -outline-offset-1 outline-ink/40 outline-dashed')}>
      {entry.who && <p className="px-2 pt-3 text-sm font-semibold text-ink-secondary"><Name name={entry.who} /></p>}
      <div role="list">
        {rows.map((row, i) => (
          <LogRow
            key={row.key}
            row={row}
            label={asked.get(row.key)}
            status={third.get(row.key)}
            open={open.has(row.key)}
            onToggle={onToggle}
            ruled={i > 0 && !isOpen(i) && !isOpen(i - 1)}
            // The head over the box says it where all of it is the DM's; else the box's first row does.
            dmNote={i === 0 && entry.dmOnly && !headSaysDm}
            // An open row is rounded all round, a closed one only where it meets the box's corners.
            className={isOpen(i)
              ? cn('rounded-xl', isOpen(i - 1) && 'mt-1')
              : cn(i === 0 && !entry.who && 'rounded-t-xl', i === rows.length - 1 && under.length === 0 && 'rounded-b-xl')}
          />
        ))}
      </div>
      {under.map(({ key, status }) => status && <p key={key} data-log-status={status.kind} className={STATUS}><Status status={status} /></p>)}
    </div>
  );
}

function Group({ group, open, onToggle, afterRound, first }: { group: LogGroup; open: ReadonlySet<string>; onToggle: (key: string) => void; afterRound: boolean; first: boolean }) {
  const boxes: LogEntry[][] = [];
  for (const entry of group.entries) {
    if (entry.joined && boxes.length > 0) boxes[boxes.length - 1].push(entry);
    else boxes.push([entry]);
  }
  return (
    <section data-log-group={group.key} className={cn('flex flex-col gap-2', first ? '' : afterRound ? 'mt-4' : 'mt-6')}>
      {group.head && <TurnHead head={group.head} />}
      {boxes.map((entries) => <EntryBox key={entries[0].key} entries={entries} open={open} onToggle={onToggle} headSaysDm={group.head?.dmOnly === true} />)}
    </section>
  );
}

export default function LogStream({ blocks, defaultOpen }: { blocks: readonly LogBlock[]; /** Row keys open at first. */ defaultOpen?: readonly string[] }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(defaultOpen));
  // The same function for good, so a row that did not change is not drawn again.
  const toggle = useCallback((key: string) => setOpen((before) => {
    const next = new Set(before);
    if (!next.delete(key)) next.add(key);
    return next;
  }), []);
  return (
    // Text as the approved sketch draws it: the browser's own smoothing, not the app's thinner one, and figures that are not tabular in formulas.
    <div className="@container/log [-webkit-font-smoothing:auto] [&_[data-dice-term]]:[font-variant-numeric:lining-nums]!">
      {blocks.map((block, i) => {
        if (block.kind === 'round') return <RoundHead key={block.key} round={block.round} />;
        return <Group key={block.key} group={block} open={open} onToggle={toggle} first={i === 0} afterRound={blocks[i - 1]?.kind === 'round'} />;
      })}
    </div>
  );
}
