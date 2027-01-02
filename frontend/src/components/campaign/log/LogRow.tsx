// Added for Mistwarden on 2026-12-22.
// ============================================
// One row of the log (sketch nacht/skizzen/log-a6): ring and words | die, total and caption | result. Every column stands on
// the row's middle by itself. A row with details is one button named by its whole content; the details stand under it, on the
// same lighter surface.
// ============================================

import Unfold from '@/components/ui/Unfold';
import { Fragment, memo, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { BowArrow, EyeOff, Heart, ShieldCheck, ShieldHalf, Skull, Sword } from 'lucide-react';
import { RowMore } from '@/components/campaign/panelList';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { CONSEQUENCE_MARKS } from '@/components/ui/ConsequenceMark';
import DiceTerm from '@/components/ui/DiceTerm';
import ElementIcon from '@/components/ui/ElementIcon';
import RolledDie from '@/components/ui/RolledDie';
import StateIcon from '@/components/ui/StateIcon';
import { cn } from '@/utils/cn';
import { isRangedWeapon } from '@/utils/libraryRowContent';
import { abilityCode } from '@/utils/libraryRowMeta';
import { knownStateIcon } from '@/utils/tokenStates';
import DamageShares, { TotalWord } from './DamageShares';
import LogDetails from './LogDetails';
import type { LogCaption, LogEntry, LogMiddle, LogName, LogPart, LogResult, LogRow as LogRowData, LogState } from './model';
import { sameData } from './sameData';
import { CAP, ConcentrationDisc, Cut, Hidden, LineDisc, LogGem, LogRing, ModeArrow, fullAbility, glyphOf } from './parts';
import { creatureGlyph } from '@/components/sheet/tab-sheet/fight/creatureGlyph';

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** Between two things read one after the other. */
const PAUSE = <Hidden>, </Hidden>;

export function Name({ name }: { name: LogName }) {
  if (name.term) return <DiceTerm groups={[{ expression: name.text }]} tap={false} fontSpace />;
  return (
    <>
      {name.text}
      {/* Hidden as everywhere: the struck eye before the muted word. */}
      {name.hidden && (
        <span className="text-sm font-normal text-ink-muted">
          {/* 6 px to the name; as a space it is gone where the mark wraps. */}
          <Hidden>,</Hidden><span className="[word-spacing:0.125rem]">{' '}</span>
          <span className="whitespace-nowrap">
            <Cut size={14} mode="name" className="mr-[0.3125rem] inline-flex [vertical-align:calc(.35em-0.4375rem)]"><EyeOff aria-hidden="true" size={14} strokeWidth={1.6} /></Cut>
            Hidden
          </span>
        </span>
      )}
    </>
  );
}

/** `at`: its place among the row's states, for the measure. `line`: it stands in the second line, not beside the name. */
function State({ state, at, line = false }: { state: LogState; at: number; line?: boolean }) {
  const concentration = state.text === 'Concentration broken';
  const down = state.kind === 'down' || state.kind === 'killed';
  // The sketch's "Poison" effect wears the Poisoned symbol here; elsewhere "Poison" is a damage type.
  const icon = state.kind === 'condition' || state.kind === 'effect' ? knownStateIcon(/^poison$/i.test(state.text) ? 'Poisoned' : state.text) : null;
  const word = state.kind === 'down' ? 'Down' : state.kind === 'killed' ? 'Killed' : capital(state.text);
  const pending = state.status !== 'set';
  const words = (
    <>
      {word}
      {state.status === 'notSet' && ' not set'}
      {state.status === 'proposed' && <Hidden> proposed</Hidden>}
      {state.dmOnly && <Hidden>, the players are not told</Hidden>}
    </>
  );
  return (
    <span
      data-state={state.status}
      data-state-at={at}
      className={cn(
        // Concentration's disc stands on the first line's capitals; the words wrap beside it, or under it where one does not fit.
        concentration ? 'flex flex-wrap items-start gap-x-[0.3125rem] gap-y-3' : cn(CAP, !line && 'whitespace-nowrap'),
        // Beside the name it keeps its full width, else the measure reads a squeezed one.
        !line && 'relative top-[calc(-1cap/14)] max-w-full shrink-0',
        // 6 to the name, 12 between two states.
        !line && '[[data-state]+&]:ml-1.5',
        'text-sm leading-5 font-normal',
        down && !pending ? 'text-danger-ink' : 'text-ink-muted',
      )}
    >
      {/* The second line pauses before each of its parts already. */}
      {!line && <Hidden>, </Hidden>}
      {(down || icon) && (
        <Cut size={14} mode="name" className={cn('mr-[0.3125rem] inline-flex [vertical-align:calc(.35em-0.4375rem)]', icon && !pending && 'text-ink')}>
          {icon ? <StateIcon name={icon} size={14} /> : <Skull aria-hidden="true" size={14} strokeWidth={1.6} />}
        </Cut>
      )}
      {concentration ? <><span className="flex h-[1cap] items-center"><ConcentrationDisc /></span><span className={cn(CAP, 'flex-1')}>{words}</span></> : words}
    </span>
  );
}

/**
 * The name with its states beside it, on one baseline. A state takes the name's last word down with it where the two fit a
 * line of their own; one with no room beside that word stands in the second line (`below`, their places).
 */
function Title({ name, states, below }: { name: LogName; states: readonly LogState[]; below: readonly number[] }) {
  if (states.length === 0) return <span className={cn(CAP, 'block')}><Name name={name} /></span>;
  const cut = name.term ? 0 : name.text.lastIndexOf(' ') + 1;
  return (
    <span className="flex flex-wrap items-baseline gap-x-1 gap-y-2">
      {cut > 0 && <span className={CAP}>{name.text.slice(0, cut)}</span>}
      {/* Never wraps by itself: what has no room is already in `below`. */}
      <span className="flex min-w-0 items-baseline gap-x-1.5">
        {/* Keeps its width beside a state (the measure needs it); only a word wider than the column breaks. */}
        <span data-log-last-word="" className={cn(CAP, 'max-w-full shrink-0')}><Name name={{ ...name, text: name.text.slice(cut) }} /></span>
        {states.map((state, i) => !below.includes(i) && <State key={i} at={i} state={state} />)}
      </span>
    </span>
  );
}

/** The states with no room beside the name's last word, filled in their order: their places. */
export function statesBelow(room: number, name: number, widths: readonly number[], gap: number): number[] {
  let used = name, before = gap;
  return widths.flatMap((width, i) => {
    // The sketch lets "Warlord, Down" hang 1 px over the column, into the gap before the line.
    if (used + before + width > room + 1.5) return [i];
    used += before + width;
    before = gap * 2;
    return [];
  });
}

/** Measures the text column: on the first draw, when its width changes and when the fonts are there. */
function useStatesBelow(states: readonly LogState[]) {
  const ref = useRef<HTMLSpanElement>(null);
  const [below, setBelow] = useState('');
  useLayoutEffect(() => {
    const column = ref.current;
    if (!column || states.length === 0) return;
    const width = (element: Element | null) => element?.getBoundingClientRect().width ?? 0;
    const place = () => {
      const room = width(column);
      // A hidden log measures nothing: the states stay where they are until it is shown.
      if (!room) return;
      const widths = states.map((_, i) => width(column.querySelector(`[data-state-at="${i}"]`)));
      const gap = parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.375;
      setBelow(statesBelow(room, width(column.querySelector('[data-log-last-word]')), widths, gap).join());
    };
    place();
    void document.fonts?.ready.then(place);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(place);
    observer.observe(column);
    return () => observer.disconnect();
  }, [states]);
  // Until the next measure a place may point past a row that has lost a state.
  return { ref, below: (below ? below.split(',').map(Number) : []).filter((i) => i < states.length) };
}

/** A symbol of the second line: 18 px, cut to its ink, hanging out of the line. */
function LineSymbol({ children }: { children: ReactNode }) {
  return <Cut size={18} mode="word" flat>{children}</Cut>;
}

const STROKE = { size: 18, strokeWidth: 1.6, 'aria-hidden': true } as const;

function Part({ part }: { part: LogPart }) {
  switch (part.kind) {
    case 'spell':
      return <><span aria-hidden="true" className="flex"><LineDisc spell={part.name} tone={part.tone} /></span><span className={CAP}>{part.name}</span></>;
    case 'weapon': {
      const Weapon = isRangedWeapon({ name: part.name }) ? BowArrow : Sword;
      const own = creatureGlyph(part.name);
      return <><LineSymbol>{own ? glyphOf({ src: own }, 'block size-4.5') : <Weapon {...STROKE} />}</LineSymbol><span className={CAP}>{part.name}</span></>;
    }
    case 'save':
      return (
        <>
          {part.dc !== null && <><LineSymbol>{part.check ? <ElementIcon name="dc" size={18} /> : <ShieldCheck {...STROKE} />}</LineSymbol><span className={CAP}>DC {part.dc}</span></>}
          {part.abilities.map((a, i) => (
            <Fragment key={a}>
              {i > 0 && <span className={CAP}>or</span>}
              <span title={capital(fullAbility(a))} className={cn('flex items-center gap-[0.3125rem]', part.dc !== null && i === 0 && 'ml-[0.1875rem]')}>
                <span className="flex text-ink-secondary"><LineSymbol><AbilityIcon ability={fullAbility(a)} size={18} /></LineSymbol></span>
                <span className={cn(CAP, 'uppercase')}>{abilityCode(fullAbility(a))}</span>
              </span>
            </Fragment>
          ))}
          {part.dc === null && <span className={CAP}>save</span>}
        </>
      );
    case 'mark': {
      const { word, icon } = CONSEQUENCE_MARKS[part.mark];
      return (
        <span data-log-mark="" className="flex items-center gap-[0.3125rem]">
          <LineSymbol>{part.mark === 'resistance' ? <ShieldHalf {...STROKE} /> : <ElementIcon name={icon} size={18} />}</LineSymbol>
          <span className={CAP}>{part.mark === 'half' ? 'Half' : part.mark === 'resistance' ? 'Resists' : word}</span>
        </span>
      );
    }
    default:
      // A concentration save names what it is for (rollEntry.ts).
      return <>{part.text === 'Concentration' && <span className="flex"><ConcentrationDisc /></span>}<span className={CAP}>{part.text}</span></>;
  }
}

/**
 * The second line: whole parts, a short hairline between them. On a narrow log a part wraps whole; every part carries its
 * hairline before it, and the one at a line's start falls outside the clipped box.
 */
function Second({ parts, states, dmNote }: { parts: readonly LogPart[]; states: ReactNode[]; dmNote?: string }) {
  const all = [
    ...parts.map((part, i) => <Part key={i} part={part} />),
    ...states,
    ...(dmNote ? [<Fragment key="dm"><LineSymbol><EyeOff {...STROKE} /></LineSymbol><span className={CAP}>{dmNote}</span></Fragment>] : []),
  ];
  return (
    <span className="mt-3 block overflow-x-clip">
      <span data-log-second="" className="-ml-[0.9375rem] flex flex-wrap items-center gap-y-3 text-sm text-ink-muted">
        {all.map((content, i) => (
          <span key={i} className="relative flex flex-wrap items-center gap-x-[0.3125rem] gap-y-3 pl-[0.9375rem] before:absolute before:left-[0.4375rem] before:h-3 before:w-px before:bg-hairline">
            {PAUSE}
            {content}
          </span>
        ))}
      </span>
    </span>
  );
}

const TONE: Record<LogCaption['tone'], string> = { muted: 'text-ink-muted', critical: 'text-warning-ink', danger: 'text-danger-ink', success: 'text-success-ink' };
/** A save's outcome under its die stands in the outcome words' style. */
const OUTCOME = new Set(['Fail', 'Success']);

/** One caption line, as high as its capitals: its word on the column's middle, the arrow or the gem hanging beside it. */
function Caption({ caption, mode }: { caption: LogCaption | null; mode: 'advantage' | 'disadvantage' | null }) {
  if (!caption && !mode) return null;
  return (
    <span data-log-caption="" className="flex items-center justify-center gap-[0.3125rem] whitespace-nowrap">
      {PAUSE}
      {caption?.slot && <LogGem />}
      <span className="relative flex">
        {/* Left of its word; alone it takes the column's middle. */}
        {mode && <span className={caption ? 'absolute top-1/2 right-full mr-1.5 flex -translate-y-1/2' : 'flex'}><ModeArrow mode={mode} /></span>}
        {caption && <span className={cn(CAP, TONE[caption.tone], OUTCOME.has(caption.text) ? 'text-base font-bold' : 'text-sm font-semibold')}>{caption.text}</span>}
      </span>
    </span>
  );
}

const FIGURE = 'flex justify-center text-xl font-bold text-ink-secondary lining-nums';

function Middle({ middle }: { middle: LogMiddle }) {
  const { show, mode } = middle;
  let line: ReactNode = null;
  let reason: LogCaption | null = null;
  if (show?.kind === 'die') {
    const die = <RolledDie faces={show.die.faces} value={show.die.value} state={show.die.state} size={32} trim="y" />;
    line = show.figure === null ? die : (
      <span className="grid grid-cols-[2rem_2rem] items-center justify-items-center gap-x-1">
        {die}
        {PAUSE}
        <span className={cn(CAP, 'text-xl font-bold text-ink-secondary lining-nums')}>{show.figure}</span>
      </span>
    );
  } else if (show?.kind === 'dice') {
    line = <span className="flex items-center gap-1">{show.dice.map((die, i) => <RolledDie key={i} faces={die.faces} value={die.value} state={die.state} size={32} trim="y" />)}</span>;
  } else if (show?.kind === 'term') {
    line = <span className={FIGURE}><DiceTerm groups={[{ expression: show.expression }]} tap={false} fontSpace wrap className={CAP} /></span>;
  } else if (show?.kind === 'total') {
    line = <span className={cn(FIGURE, 'text-ink')}><span className={CAP}>{show.total}</span></span>;
  } else if (show?.kind === 'reason') {
    const icon = knownStateIcon(show.name);
    line = icon && <Cut size={18} mode="tall" className="text-danger-ink"><StateIcon name={icon} size={18} /></Cut>;
    reason = { text: capital(show.name), tone: 'danger' };
  }
  return (
    <>
      {PAUSE}
      {line}
      {/* What decided it stands where the caption does, over one that is there too. */}
      {reason && <Caption caption={reason} mode={null} />}
      <Caption caption={middle.caption} mode={mode} />
      {show?.kind === 'reason' && show.dmOnly && <Hidden>, the players are not told why</Hidden>}
    </>
  );
}

const WORD_TONE = { success: 'text-success-ink', danger: 'text-danger-ink', plain: 'text-ink', muted: 'text-ink-muted' } as const;

/** At 16 px it fills the column to 5 px from the line and the box's edge: 14 px leaves it 9. */
const ONE_LINE = "DM's call";

function Result({ result }: { result: LogResult }) {
  if (result.kind === 'word') {
    return (
      <>
        {PAUSE}
        <span className={cn(CAP, 'text-center leading-5 font-bold', result.word === ONE_LINE ? 'whitespace-nowrap text-sm' : 'text-base', WORD_TONE[result.tone])}>{result.word}</span>
        {result.caption && <><Hidden> </Hidden><span className={cn(CAP, 'text-sm font-semibold text-ink-muted')}>{result.caption}</span></>}
      </>
    );
  }
  const { value, of, types, applied } = result;
  return (
    <>
      {PAUSE}
      <span data-log-figure="" className={cn(CAP, 'text-xl font-bold lining-nums', !applied ? 'text-ink-muted' : of === 'heal' ? 'text-success-ink' : 'text-ink')}>{value}</span>
      {of === 'total' && <TotalWord />}
      {of === 'heal' && <><Cut size={14} className="text-success-ink"><Heart aria-hidden="true" size={14} strokeWidth={1.6} fill="currentColor" /></Cut><Hidden> healing</Hidden></>}
      {of === 'damage' && <DamageShares types={types} />}
    </>
  );
}

/** What became of the whole thing, where there is something to say. */
export function Status({ status }: { status: NonNullable<LogEntry['status']> }) {
  return <>{status.kind === 'notApplied' ? 'Not applied yet.' : status.kind === 'unanswered' ? 'Not answered.' : status.by === null ? 'Cancelled.' : <>Cancelled by <Name name={status.by} />: {status.name}.</>}</>;
}

const GRID = 'grid w-full grid-cols-[2.5rem_minmax(0,1fr)_1px_6.25rem_1px_5.125rem] items-center rounded-[inherit] py-3 pl-2 text-left min-h-[4.75rem] @max-[23.125rem]/log:grid-cols-[2rem_minmax(0,1fr)_1px_6.25rem_1px_5rem]';
// As tall as the tallest column; the ring is left out of that (it takes no height), as the sketch has it.
const LINE_DOWN = 'w-px self-stretch bg-hairline';

// What the dice still keep to themselves: unseen, not gone, so nothing moves when it comes and a screen reader has it at once.
const LATE = '[&_:is([data-log-result],[data-state],[data-log-mark],[data-log-details])]:opacity-0';
const LATE_ALL = '[&_[data-log-middle]]:opacity-0';
const COMES = 'transition-opacity duration-180 ease-out';

interface LogRowProps {
  row: LogRowData;
  open: boolean;
  onToggle: (key: string) => void;
  /** A hairline over it: every row but a box's first, and none beside an open one. */
  ruled?: boolean;
  /** Said in the second line: who else reads it ("DM only", "Secret"). */
  dmNote?: string;
  /** What a single roll in its details is called, where the box says it ("DEX save"). */
  label?: string;
  /** A third line under the second: the ring, die and result stand on the middle of all three. */
  status?: LogEntry['status'];
  /** Its entry has a menu (LogStream): right click, a long press, and "...": on the row itself, or in its details where it opens. */
  menu?: { key: string; open: boolean; onPress: (from: HTMLElement) => void };
  className?: string;
}

function LogRow({ row, open, onToggle, ruled = false, dmNote, label, status, menu, className }: LogRowProps) {
  const detailsId = useId();
  const { ring, name, states, second, middle, result, details, late } = row;
  const tint = late === 'all' ? null : row.tint;
  const opens = details !== null;
  const Tag = opens ? 'button' : 'div';
  const beside = useStatesBelow(states);
  // Why nobody was healed is a key fact of the row, not a second word in the narrow result column.
  const why = result?.kind === 'word' && result.word === 'Not healed' ? result.caption : null;
  const parts: LogPart[] = why ? [...second, { kind: 'text', text: capital(why) }] : second;
  const moved = beside.below.map((i) => <State key={`state-${i}`} at={i} state={states[i]} line />);
  // Over an opened ledger the lines run from 12.5 px under the row's edge to 12.5 px over it, where the ledger's line starts.
  const through = open && details?.kind === 'attack';
  // Nothing was rolled and nothing came of it (a cancelled cast): no lines round empty columns, the sentence takes them.
  const bare = !middle && !result;
  // A row that waits for its roll has a word alone: its lines stay as tall as in a full row (the row's height less its padding).
  const waits = result?.kind === 'word' && !middle?.show;
  const line = cn(LINE_DOWN, through && 'my-[0.03125rem]', waits && 'min-h-13');
  const more = menu && <RowMore name={name.text} menuKey={menu.key} open={menu.open} onPress={menu.onPress} />;
  return (
    <div
      role="listitem"
      data-log-row={row.key}
      data-menu={menu?.key}
      data-open={open && opens ? '' : undefined}
      data-tint={tint ?? undefined}
      data-late={late}
      className={cn(
        'relative transition-[background-color,box-shadow] duration-180 ease-out',
        ruled && 'before:absolute before:top-0 before:right-2 before:left-14 before:h-px before:bg-hairline @max-[23.125rem]/log:before:left-12',
        tint === 'critical' ? cn('bg-warning-ink/14', opens && 'hover:bg-warning-ink/22')
          : tint === 'fumble' ? cn('bg-danger-ink/14', opens && 'hover:bg-danger-ink/22')
            : open && opens ? 'bg-fill-on' : opens && 'hover:bg-fill-on',
        open && opens && 'ring-1 ring-brand-ink/50 ring-inset',
        // No text selection or callout from a held finger.
        menu && 'pointer-coarse:select-none [-webkit-touch-callout:none]',
        late && LATE, late === 'all' && LATE_ALL,
        className,
      )}
    >
      <Tag
        {...(opens ? { type: 'button' as const, onClick: () => onToggle(row.key), 'aria-expanded': open, 'aria-controls': open ? detailsId : undefined } : {})}
        className={cn(GRID, through ? 'content-stretch' : 'content-center', opens && 'cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink')}
      >
        <span className="flex h-0 items-center justify-center"><LogRing ring={ring} name={name.text} /></span>
        <span ref={beside.ref} className={cn('mr-3 ml-2 flex min-w-0 flex-col @max-[23.125rem]/log:mr-1.5', bare && 'col-span-5', !opens && menu && 'relative pr-11')}>
          <span data-log-name="" className="text-base leading-5 font-bold [overflow-wrap:anywhere] text-ink">
            <Title name={name} states={states} below={beside.below} />
          </span>
          {(parts.length > 0 || moved.length > 0 || dmNote) && <Second parts={parts} states={moved} dmNote={dmNote} />}
          {status && <span data-log-status={status.kind} className={cn(CAP, 'mt-3 block text-sm leading-5 text-ink-muted')}>{PAUSE}<Status status={status} /></span>}
          {!opens && more && <span className="absolute top-1/2 right-0 -translate-y-1/2">{more}</span>}
        </span>
        {!bare && <>
          <span aria-hidden="true" className={line} />
          <span data-log-middle="" className={cn('flex min-w-0 flex-col items-center gap-2.5', COMES)}>{middle && <Middle middle={middle} />}</span>
            {/* The second line goes where no result stands beside it (a cast without a roll). */}
          <span aria-hidden="true" className={cn(line, !result && 'invisible')} />
          {/* A word keeps 8 px to the line and to the box's edge; a figure's split types may use the room. */}
          <span data-log-result="" className={cn('flex min-w-0 flex-col items-center gap-3', COMES, result?.kind === 'word' && result.word !== ONE_LINE && 'px-2')}>{result && <Result result={why ? { ...result, caption: null } as LogResult : result} />}</span>
        </>}
      </Tag>
      {details && <Unfold open={open}><div id={detailsId} data-log-details=""><LogDetails details={details} more={more} shown={middle?.show?.kind === 'dice'} label={label ?? (ring.kind === 'symbol' && ring.symbol.kind === 'skill' ? ring.symbol.name : undefined)} /></div></Unfold>}
    </div>
  );
}

export default memo(LogRow, sameData);
