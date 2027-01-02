// Added for Mistwarden on 2026-12-22.
// ============================================
// The log's list: round heads, turn heads and one box per action (joined entries share it) with its rows ruled by hairlines
// (rules §6 "THE LOG"), and between them what was said (Said.tsx).
// It draws what `model.ts` hands it and decides nothing. Which rows are open is kept here, by their keys.
// ============================================

import { Fragment, memo, useCallback, useState, type ReactNode } from 'react';
import { EyeOff, Heart, Undo2 } from 'lucide-react';
import { useRowMenu } from '@/components/campaign/panelList';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import { cn } from '@/utils/cn';
import LogRow, { Name, Status } from './LogRow';
import { logTime } from './logTime';
import type { LogBlock, LogEntry, LogGroup, LogSum, LogTurnHead } from './model';
import { CAP, Cut, Hidden, LogRing } from './parts';
import { Said, SystemLine, type SaidActions } from './Said';
import { sameData } from './sameData';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';

function RoundHead({ round }: { round: number | null }) {
  return (
    <h3 data-log-round={round ?? 'none'} className="flex items-center gap-3 pt-6 first:pt-0 font-body text-base leading-5 font-semibold tracking-normal text-ink-secondary before:h-px before:flex-1 before:bg-hairline after:h-px after:flex-1 after:bg-hairline">
      <span className={CAP}>{round === null ? 'Outside a fight' : `Round ${round}`}</span>
    </h3>
  );
}

const SUM = 'flex transition-opacity duration-180 ease-out items-center gap-[0.3125rem] text-sm font-semibold text-ink-secondary lining-nums';

/** What the turn's targets took and got back, healing without a plus. */
function Sum({ sum }: { sum: LogSum }) {
  return (
    <>
      {sum.damage && (
        <span data-log-sum="damage" className={cn(SUM, 'ml-1', sum.late && 'opacity-0')}>
          {sum.damage.type
            ? <><span className={CAP}>{sum.damage.total}</span><Cut size={16}><DamageTypeIcon type={sum.damage.type} size={16} /></Cut><Hidden> {damageTypeName(sum.damage.type)} damage</Hidden></>
            // Words alone stand a word space apart, not the symbol's 5 px.
            : <span className={CAP}>{sum.damage.total} damage</span>}
        </span>
      )}
      {sum.heal !== null && (
        <span data-log-sum="heal" className={cn(SUM, 'ml-1 text-success-ink', sum.late && 'opacity-0')}>
          <span className={CAP}>{sum.heal}</span>
          <Cut size={16}><Heart aria-hidden="true" size={16} strokeWidth={1.6} fill="currentColor" /></Cut>
          <Hidden> healing</Hidden>
        </span>
      )}
    </>
  );
}

/** What is taken back, with the damage it did: an old entry's menu stands over the rows that say it. */
function undoWords({ rows }: LogEntry): string {
  const damage = rows.reduce((sum, { result }) => sum + (result?.kind === 'figure' && result.of === 'damage' && result.basis === 'taken' ? result.value : 0), 0);
  return `Undo this${rows.some((r) => r.details?.kind === 'attack') ? ' hit' : ''}${damage > 0 ? `: ${damage} damage` : ''}`;
}

const hiddenWord = ({ own }: { own?: true }) => (own ? 'Secret' : 'DM only');

function TurnHead({ head }: { head: LogTurnHead }) {
  useMinuteClock(); // "just now" moves on while nothing else happens
  return (
    <header data-log-turn="" className="flex min-h-6 items-center gap-2 pr-2 pl-1.5">
      <LogRing ring={head.ring} name={head.name.text} head />
      <h4 className={cn(CAP, 'min-w-0 font-body text-base leading-5 font-bold tracking-normal text-ink [overflow-wrap:anywhere]')}><Name name={head.name} /></h4>
      {head.by && (
        <>
          {head.by.shown && <span data-log-by="" aria-hidden="true" className={cn(CAP, 'text-sm whitespace-nowrap text-ink-muted')}>{head.by.shown}</span>}
          <Hidden> {head.by.said}</Hidden>
        </>
      )}
      {head.sum && <Sum sum={head.sum} />}
      {head.dmOnly && (
        <span className="ml-1 flex items-center gap-[0.3125rem] text-sm whitespace-nowrap text-ink-muted">
          <Cut size={16} mode="name" flat><EyeOff aria-hidden="true" size={16} strokeWidth={1.6} /></Cut>
          <span className={CAP}>{hiddenWord(head)}</span>
        </span>
      )}
      <time dateTime={head.at} className={cn(CAP, 'ml-auto text-sm whitespace-nowrap text-ink-muted lining-nums')}>{logTime(head.at)}</time>
    </header>
  );
}

// Under several rows like a second line: 12 px of ink to them, on the text column.
const STATUS = cn(CAP, '-mt-2 pr-2 pb-3 pl-14 text-sm leading-5 text-ink-muted [p+&]:mt-0 @max-[23.125rem]/log:pl-12');

/** The menu of entries that have one: which stands open, and what a "..." does. */
interface EntryMenu { open: string | null; onPress: (from: HTMLElement) => void }

/** One box: an entry and those joined to it. Its head row where it has one, a row per target, and what became of the whole thing. */
function EntryBox({ entries, open, onToggle, headSaysDm, menu }: { entries: readonly LogEntry[]; menu?: EntryMenu; open: ReadonlySet<string>; onToggle: (key: string) => void; headSaysDm: boolean }) {
  const [entry] = entries;
  const rows = entries.flatMap((e) => (e.head ? [e.head, ...e.rows] : e.rows));
  const entryOf = new Map(entries.flatMap((e) => (e.head ? [e.head, ...e.rows] : e.rows).map((row) => [row.key, e] as const)));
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
  const menuOf = (row: string) => {
    const { key, undo } = entryOf.get(row)!;
    return menu && undo ? { key, open: menu.open === key, onPress: menu.onPress } : undefined;
  };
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
            menu={menuOf(row.key)}
            ruled={i > 0 && !isOpen(i) && !isOpen(i - 1)}
            // The head over the box says it where all of it is the DM's; else the box's first row does.
            dmNote={i === 0 && entry.dmOnly && !headSaysDm ? hiddenWord(entry) : undefined}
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

/** What stands under a box, for each of its entries (a reroll), or under a message (a summoning cast's Place creatures); the same function from one drawing to the next, or every group is drawn again. */
type Under = (entryKey: string) => ReactNode;

/** The space over a block of its own: none at the top, less under a round head. */
const spaceOver = (first: boolean, afterRound: boolean) => (first ? '' : afterRound ? 'mt-4' : 'mt-6');

function GroupOf({ group, open, onToggle, className, under, menu }: { menu?: EntryMenu; group: LogGroup; open: ReadonlySet<string>; onToggle: (key: string) => void; className: string; under?: Under }) {
  const boxes: LogEntry[][] = [];
  for (const entry of group.entries) {
    if (entry.joined && boxes.length > 0) boxes[boxes.length - 1].push(entry);
    else boxes.push([entry]);
  }
  return (
    <section data-log-group={group.key} className={cn('flex flex-col gap-2', className)}>
      {group.head && <TurnHead head={group.head} />}
      {boxes.map((entries) => (
        <Fragment key={entries[0].key}>
          <EntryBox entries={entries} open={open} onToggle={onToggle} headSaysDm={group.head?.dmOnly === true} menu={menu} />
          {under && <div className="flex justify-center gap-2 empty:hidden">{entries.map((entry) => <Fragment key={entry.key}>{under(entry.key)}</Fragment>)}</div>}
        </Fragment>
      ))}
    </section>
  );
}

const Group = memo(GroupOf, sameData);
const Message = memo(Said, sameData);
const System = memo(SystemLine, sameData);

interface LogStreamProps extends SaidActions {
  blocks: readonly LogBlock[];
  /** Row keys open at first. */
  defaultOpen?: readonly string[];
  under?: Under;
  /** The DM's: opens the card that takes an applied event back. */
  onUndo?: (event: CombatEventSent) => void;
}

export default function LogStream({ blocks, defaultOpen, under, onUndo, onWhisperBack, onRetry, onDiscard }: LogStreamProps) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(defaultOpen));
  // The same function for good, so a row that did not change is not drawn again.
  const toggle = useCallback((key: string) => setOpen((before) => {
    const next = new Set(before);
    if (!next.delete(key)) next.add(key);
    return next;
  }), []);
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(!!onUndo);
  const chosen = menu ? blocks.flatMap((b) => (b.kind === 'group' ? b.entries : [])).find((e) => e.key === menu.key) : undefined;
  const title = chosen && ((chosen.head ?? chosen.rows[0])?.name.text ?? '');
  return (
    // Text as the approved sketch draws it: the browser's own smoothing, not the app's thinner one, and figures that are not tabular in formulas.
    <div className="@container/log [-webkit-font-smoothing:auto] [&_[data-dice-term]]:[font-variant-numeric:lining-nums]!" {...handlers}>
      {blocks.map((block, i) => {
        if (block.kind === 'round') return <RoundHead key={block.key} round={block.round} />;
        const className = spaceOver(i === 0, blocks[i - 1]?.kind === 'round');
        if (block.kind === 'message') {
          const offer = under?.(block.key);
          return (
            <Fragment key={block.key}>
              <Message block={block} className={className} onWhisperBack={onWhisperBack} onRetry={onRetry} onDiscard={onDiscard} />
              {offer && <div className="flex justify-center gap-2 pt-2">{offer}</div>}
            </Fragment>
          );
        }
        if (block.kind === 'system') return <System key={block.key} block={block} className={className} />;
        return <Group key={block.key} group={block} open={open} onToggle={toggle} className={className} under={under} menu={onUndo && { open: menu?.key ?? null, onPress: toggleMenu }} />;
      })}
      {menu && chosen?.undo && onUndo && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
          label={`More for ${title}`}
          sheetTitle={title}
          asPanel
          items={[{ kind: 'command', id: 'undo', icon: Undo2, label: undoWords(chosen), run: () => onUndo(chosen.undo!) }]}
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
