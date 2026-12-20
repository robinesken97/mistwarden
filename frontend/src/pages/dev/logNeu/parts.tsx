// Added for Mistwarden on 2026-12-19.
// ============================================
// The parts the new log forms share (/dev/log-neu): the round's bar and the turn's head (the look of the old draft branch log-timeline,
// rules 6, written here for the merged list: that branch's RollTimeline takes rolls alone), a figure with its symbols, what a creature's
// row adds in words, and the rolled dice. Everything else is the app's own (DiceResult, EventLog, ui/*).
// ============================================

import type { CSSProperties, ReactNode } from 'react';
import { BowArrow, Dices, EyeOff, Heart, Shield, Sword, WandSparkles } from 'lucide-react';
import { StatusPill } from '@/components/ui';
import AbilityWord, { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import { CONSEQUENCE_MARKS } from '@/components/ui/ConsequenceMark';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import DcPart from '@/components/ui/DcPart';
import DiceFold, { FOLD_AT } from '@/components/ui/DiceFold';
import { DieIcon } from '@/components/ui/DieButton';
import ElementIcon from '@/components/ui/ElementIcon';
import { What, Who } from '@/components/ui/FeedLine';
import OnLine from '@/components/ui/OnLine';
import StateIcon from '@/components/ui/StateIcon';
import Tooltip from '@/components/ui/Tooltip';
import { Formula, ModeMark, RolledBoxes, stamp, TIME_LINE } from '@/components/campaign/DiceResult';
import type { DiceRolledEvent } from '@/types';
import { cn } from '@/utils/cn';
import type { CombatTargetRow, RowCreature } from '@/utils/combatEventRows';
import type { Ability } from '@/utils/levelUp';
import { dieForExpression } from '@/utils/rollFormula';
import { damageTermTypes, displayExpression, rollMode, type RollKind } from '@/utils/rollKinds';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES } from '@/utils/rules/fifthEdition';
import type { AbilityKey } from '@/utils/rules/effects/model';
import { damageWord, type Act, type Figure } from './model';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
export const CAP = '[text-box:trim-both_cap_alphabetic]';
/** A wrapped line of 16 px words keeps the log's 16 px between its own lines (LOG_AIR). */
export const LINE = cn('text-base leading-(--row-l2-lh) [overflow-wrap:anywhere]', CAP);
export const SMALL = cn('text-sm leading-5 text-ink-muted', CAP);

const abilityOf = (key: AbilityKey) => FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(key)].toLowerCase() as Ability;

// ---- rounds and turns ----

/** The round's bar: 36 px, the fill, corners 10 px, 14 px small capitals centred (Robin 16.12., 18.12. R5); 24 px of ink over it. */
export function RoundBar({ round, first }: { round: number; first: boolean }) {
  return (
    <h3 className={cn('m-0 flex h-9 items-center justify-center rounded-[10px] bg-fill font-body text-sm leading-5 font-bold tracking-[.05em] text-ink uppercase', !first && 'mt-2')}>
      <span className={CAP}>Round {round}</span>
    </h3>
  );
}

/** The time after a name; the turn that runs says so, so the newest entry is the one under it (or the last one there is). */
export const Time = ({ at, now = false, className }: { at: string; now?: boolean; className?: string }) => <span className={cn('ml-2 text-sm font-normal whitespace-nowrap text-ink-muted', TIME_LINE, className)}>{now ? 'now' : stamp(at)}</span>;

/** The turn's head: the name 18/700 flush left between two hairlines, 16 px of ink to each (Robin 16.12.); right under the round's bar it has no upper hairline. */
export function TurnHead({ turn, at, now, underBar }: { turn: RowCreature; at: string; now: boolean; underBar: boolean }) {
  return (
    <div data-turn-head="" className={cn('border-b border-ink/12 py-4', !underBar && 'border-t')}>
      <div className={cn('text-lg leading-6 [overflow-wrap:anywhere]', CAP)}><TurnName turn={turn} /><Time at={at} now={now} /></div>
    </div>
  );
}
export const TurnName = ({ turn }: { turn: RowCreature }) => <><span className="font-bold text-brand-ink">{turn.realName ?? turn.name}</span><span className="text-ink-muted">{'\u2019s\u00a0turn'}</span>{turn.realName && <HiddenMark word />}</>;

// ---- names and deeds ----

/** "Hidden" one way everywhere: the eye, its words in the tooltip and for screen readers; the word beside it only where there is room (a turn's head). */
export function HiddenMark({ word = false }: { word?: boolean }) {
  return (
    <span className="whitespace-nowrap font-normal text-ink-muted">{' '}
      <span className={cn('ml-0.5 inline-flex', ICON_ON_CAPS_14)}><Tooltip content="Its name is hidden from the players." tap><EyeOff role="img" aria-label="Name hidden from the players" strokeWidth={1.8} className="block size-3.5" /></Tooltip></span>
      {word && <span className={cn('ml-1 text-sm', TIME_LINE)} aria-hidden="true">hidden</span>}
    </span>
  );
}
/** A creature by the name the viewer is sent; the DM's own name of one kept from the table, marked as the live log marks it. */
export const Name = ({ creature }: { creature: RowCreature }) => <><Who>{creature.realName ?? creature.name}</Who>{creature.realName && <HiddenMark />}</>;

/** The symbol of what was done: sword, wand, heart, or the die that was rolled. */
export function DeedIcon({ act, className = 'size-5', die = 20 }: { act: Act; className?: string; die?: number }) {
  const cls = cn('shrink-0 text-brand-ink', className);
  if (act.kind === 'attack') return act.ranged ? <BowArrow aria-hidden="true" strokeWidth={1.8} className={cls} /> : <Sword aria-hidden="true" strokeWidth={1.8} className={cls} />;
  if (act.kind === 'cast') return <WandSparkles aria-hidden="true" strokeWidth={1.8} className={cls} />;
  if (act.kind === 'heal') return <Heart aria-hidden="true" strokeWidth={1.8} className={cls} />;
  const face = dieForExpression(displayExpression(act.roll?.expression ?? '', act.roll?.breakdown));
  return face === null ? <Dices aria-hidden="true" strokeWidth={1.8} className={cls} /> : <DieIcon face={face} size={die} className={cn('shrink-0', className.replace(/size-\S+/, ''))} />;
}

/** "Longsword [up]", "Perception check", "Stealth check [Secret]": what was done, with its mode. */
export function DeedName({ act, mode: shown = true }: { act: Act; /** Off where the line stands for several rolls: the advantage is one roll's. */ mode?: boolean }) {
  const mode = shown ? rollMode(act.roll?.breakdown) : null;
  return (
    <>
      <What>{act.what}</What>
      {act.word && <span className="text-ink-muted"> {act.word}</span>}
      {mode && <>{' '}<ModeMark mode={mode} /></>}
      {/* The 20 px pill hangs on the 1cap box, centred; the box sits on the capitals like the 16 px icon (ICON_ON_CAPS_16, same fallback), 0.27rem being the pill's overhang. */}
      {act.secret && <span className="ml-2 inline-flex h-[1cap] items-center [vertical-align:calc(.35em-.27rem)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.27rem)]"><StatusPill tone="brand">Secret</StatusPill></span>}
    </>
  );
}

/** Parts of one 14 px line with the short hairlines between them; a part that does not fit goes whole to the next line (the library rows' own line 2). */
export const Parts = ({ parts, className }: { parts: ReactNode[]; className?: string }) => {
  const line = partsOf(parts);
  return line && <div className={cn('parts-line text-sm leading-5', className)}>{line}</div>;
};
/** The same parts for a ui/Row's second line, which brings their air; null without one. */
export const partsOf = (parts: ReactNode[]) => {
  const shown = parts.filter(Boolean);
  return shown.length === 0 ? null : <span className="library-row-parts">{shown.map((part, i) => <span key={i}>{part}</span>)}</span>;
};
/** The first part as the line's name, 16 px; set on the part itself, so its own capitals are the ones trimmed and centred on. */
export const NAME_FIRST = '[&_.library-row-parts]:items-center! [&_.library-row-parts>:first-child]:text-base';

/** What a cast's saves are against: "[target] DC 15 [symbol] DEX save", without the DC where the viewer is not sent it. */
export function AgainstDc({ act }: { act: Act }) {
  const against = act.head?.against;
  if (against?.kind !== 'dc') return null;
  return <span className="whitespace-nowrap">{against.dc !== null ? <DcPart dc={against.dc} ability={abilityOf(against.ability)} /> : <AbilityWord ability={abilityOf(against.ability)} />} save</span>;
}
/** A cast's level after its name, behind the rows' short hairline ("Fireball | 3rd level"), glued to the name's last word (as ui/SpellAndLevel). */
export const Level = ({ act }: { act: Act }) => act.head?.spell && <span className="relative ml-4 inline-block text-sm font-normal whitespace-nowrap text-ink-muted before:absolute before:top-1/2 before:-left-2 before:h-3.5 before:w-px before:-translate-y-1/2 before:bg-ink/18">{act.head.spell.level}</span>;

/** The number the actor rolled, in words: "22 vs AC 15", "20 to hit", "[fire] 28 rolled". `children`: the d20 itself, which costs no line there. */
export function Rolled({ act, children }: { act: Act; children?: ReactNode }) {
  // One creature attacked: what the number had to reach stands beside it, where the viewer is sent it.
  const ac = act.rows.length === 1 ? act.rows[0].ac : null;
  const [number, word] = act.kind === 'attack' ? [act.total, ac === null ? 'to hit' : `vs AC ${ac}`] : act.kind === 'cast' ? [act.rolled?.total ?? null, 'rolled'] : [null, ''];
  if (number === null) return null;
  return (
    <span className="flex items-center gap-u8 whitespace-nowrap" data-rolled="">
      {children && <span className="-my-1 flex">{children}</span>}
      {act.kind === 'cast' && act.rolled && <span className="-my-1 flex"><Symbols figure={{ amount: 0, heal: false, open: false, tip: null, types: act.rolled.parts.flatMap((p) => (p.type ? [p.type] : [])) }} /></span>}
      {/* The number and its words in boxes of fixed width: every roll's number and every d20 stand on one x, whatever the words ("to hit", "vs AC 15", "rolled"). */}
      <span className={cn('text-base leading-5 text-ink-muted lining-nums', CAP)}><b className="inline-block w-[2.25ch] text-right font-semibold text-ink">{number}</b><span className="ml-1 inline-block w-[4rem] text-left">{word}</span></span>
    </span>
  );
}

/** What a d20 came to against what it had to reach: "22 vs AC 15", "10 vs DC 15"; "22 to hit" / "17 save" where the viewer is not sent the number to reach. The advantage arrow stands behind it. */
export function RollVs({ total, against, word, mode }: { total: number; against: { label: 'AC' | 'DC'; value: number | null }; word: string; mode?: 'advantage' | 'disadvantage' | null }) {
  return (
    <span className="whitespace-nowrap lining-nums"><b className="font-semibold text-ink">{total}</b> {against.value === null ? word : `vs ${against.label} ${against.value}`}{mode && <>{' '}<ModeMark mode={mode} /></>}</span>
  );
}

// ---- what a creature's row says beside its outcome ----

const symbolWord = (key: string, symbol: ReactNode, word: string, className?: string) => <span key={key} className={cn('whitespace-nowrap', className)}><span className={cn('mr-1 inline-flex', ICON_ON_CAPS_14)}>{symbol}</span>{word}</span>;

/** "AC 15", "Immune", "Paralyzed", "Down": symbol and word, never a symbol alone. Half is left out: a passed save says it. `down` false: the state word stands after the amount instead (FigureWord). */
export function notes(row: CombatTargetRow, { down = true }: { down?: boolean } = {}): ReactNode[] {
  return [
    row.ac !== null && <span key="ac" className="whitespace-nowrap"><Shield aria-hidden="true" strokeWidth={1.6} className={cn('mr-1 inline-block size-3.5', ICON_ON_CAPS_14)} />AC {row.ac}</span>,
    ...(row.damage?.marks ?? []).filter((m) => m !== 'half').map((m) => symbolWord(m, <ElementIcon name={CONSEQUENCE_MARKS[m].icon} size={14} />, CONSEQUENCE_MARKS[m].word)),
    ...row.consequences.map((c, i) => (c.kind === 'condition' ? symbolWord(`c${i}`, <StateIcon name={c.condition} size={14} />, c.condition[0].toUpperCase() + c.condition.slice(1), 'font-bold text-warning-ink')
      : down && (c.kind === 'down' || c.kind === 'killed') ? symbolWord(`c${i}`, <StateIcon name="unconscious" size={14} />, c.kind === 'down' ? 'Down' : 'Killed', 'font-bold text-danger-ink') : null)),
  ];
}

/** Several damage types named in words, for the second line of the row that carries the first figure ("Slashing + radiant"); one type is named under its figure already. */
export const typesNote = (figure: Figure | null): ReactNode => (figure && figure.types.length > 1 ? <span key="types" className="whitespace-nowrap">{figure.types.map((t, i) => (i === 0 ? damageTypeName(t) : damageTypeName(t).toLowerCase())).join(' + ')}</span> : null);

/** The row's outcome as one plain word and its ink: the same words and colours as the live log's. */
export function outcomeOf(act: Act, row: CombatTargetRow): { word: string; ink: string } | null {
  if (row.state === 'waiting') return { word: 'Waiting', ink: 'text-ink-muted' };
  if (row.state === 'gmCall') return { word: 'DM\u2019s call', ink: 'text-ink-muted' };
  if (act.kind === 'heal') return { word: 'Healed', ink: 'text-success-ink' };
  if (!row.outcome) return null;
  const good = row.outcome === 'hit' || row.outcome === 'success';
  return { word: row.critical ? `Critical ${row.outcome}` : row.outcome[0].toUpperCase() + row.outcome.slice(1), ink: good ? 'text-success-ink' : 'text-danger-ink' };
}

// ---- figures ----

/** 20 px extrabold, on its capitals: what it came to. */
const FIGURE = cn('text-xl leading-6 lining-nums', CAP);

export function Symbols({ figure, size = 16 }: { figure: Figure; size?: number }) {
  return (
    <span className="flex items-center gap-0.5">
      {figure.heal && <Heart aria-hidden="true" className="size-4 text-success-ink" strokeWidth={2} />}
      {figure.types.map((t) => <span key={t} className="flex"><DamageTypeIcon type={t} size={size} /><span className="sr-only">{damageTypeName(t)}</span></span>)}
    </span>
  );
}

/** --fig-widest: the list's figures (a line each), so every figure is centred in one box, flush on the list's right line (DiceResult widestTotal's way); --fig-slot: its symbols. */
export const figureColumn = (figures: readonly string[], types: number): CSSProperties => ({ '--fig-widest': `"${[...new Set(figures)].join('\\A ')}"`, '--fig-slot': types > 1 ? '2.5rem' : '1.375rem' } as CSSProperties);
export function FigureOnLine({ figure, before, under }: { figure: Figure | null; /** In the symbol's slot instead of it: a check's d20. */ before?: ReactNode; /** Under the figure, 12 px of ink down (FigureWord). */ under?: ReactNode }) {
  const value = <span className={cn(FIGURE, figure?.open ? 'font-medium text-ink-muted' : figure?.heal ? 'font-extrabold text-success-ink' : 'font-extrabold text-ink')}>{figure?.amount}</span>;
  const line = (
    <span data-figure="" className={cn('flex', !figure && 'invisible')} aria-hidden={figure ? undefined : true}>
      <OnLine end slot="var(--fig-slot)" symbol={before ? <span className="mr-u8 -my-1 flex">{before}</span> : figure && <span className="-my-1 mr-1.5 flex"><Symbols figure={figure} /></span>} widest={[<span key="w" className={cn(FIGURE, 'font-extrabold text-center after:whitespace-pre after:content-(--fig-widest)')} />]}>
        {figure?.tip ? <Tooltip content={figure.tip} side="bottom" tap>{value}</Tooltip> : value}
      </OnLine>
    </span>
  );
  return under ? <span className="flex flex-col items-end gap-y-u12">{line}{under}</span> : line;
}

/** Under a figure, right on its line: what it is in words (the first row of an act: its type, or "damage" for several) and the state it brought, after the amount ("Down"). Null: nothing to say. */
export function FigureWord({ figure, row, word, className }: { figure: Figure | null; row: CombatTargetRow | null; /** This row carries the words (the first with damage). */ word: boolean; className?: string }) {
  const kind = word && figure ? damageWord(figure) : null;
  const state = row?.consequences.find((c) => c.kind === 'down' || c.kind === 'killed');
  if (!kind && !state) return null;
  return (
    <span data-figure-word="" className={cn('flex items-center justify-end gap-x-u12 text-sm leading-5 whitespace-nowrap text-ink-muted', className)}>
      {kind && <span className={CAP}>{kind}</span>}
      {state && symbolWord('state', <StateIcon name="unconscious" size={14} />, state.kind === 'down' ? 'Down' : 'Killed', cn(CAP, 'font-bold text-danger-ink'))}
    </span>
  );
}

// ---- the dice ----

const diceCount = (roll: DiceRolledEvent) => (Array.isArray(roll.breakdown?.rolls) ? roll.breakdown.rolls : []).reduce((n, g) => n + (g.type === 'dice' ? g.results?.length ?? 0 : 0), 0);
/** A roll as its proof: the boxes, then the formula with its dice and damage symbols. */
export function DiceLine({ roll, kind }: { roll: DiceRolledEvent; kind: RollKind | null }) {
  const boxes = <RolledBoxes roll={roll} kind={kind} />;
  const count = diceCount(roll);
  return (
    <div className="flex flex-wrap items-center gap-x-u12 gap-y-(--row-l2)" data-dice-proof="">
      {count > FOLD_AT ? <DiceFold count={count} face={null}>{boxes}</DiceFold> : boxes}
      <span className={cn('text-sm leading-(--row-l2-lh) text-ink-muted lining-nums', CAP)}><Formula text={displayExpression(roll.expression, roll.breakdown)} types={damageTermTypes(roll)} /></span>
    </div>
  );
}
