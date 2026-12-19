// Added for Mistwarden on 2026-12-19.
// ============================================
// Form N, the turn: not a list of rolls but one calm block a turn. Whose turn it is stands at its head with their token as the map and the
// combat list draw it; under it what they did, and then the creatures it met, each with its own token: first what it came to, then why.
// Several swings of one weapon at one creature are one line. The dice are the footnote, a tap away: then every creature is a row of its
// own with its save, the rows of the approved result card (pages/dev/targetPick ResultCard), so a cast keeps one form from its first
// waiting save to its last line in the log.
// ============================================

import { Fragment, type ReactNode } from 'react';
import { EyeOff } from 'lucide-react';
import { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import { Who } from '@/components/ui/FeedLine';
import Tooltip from '@/components/ui/Tooltip';
import { RolledBoxes } from '@/components/campaign/DiceResult';
import type { DiceRolledEvent } from '@/types';
import { Row } from '@/components/ui/Row';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { cn } from '@/utils/cn';
import type { CombatTargetRow, RowCreature } from '@/utils/combatEventRows';
import { LOOKS } from './data';
import { figureOf, ownFigure, type Act, type Figure, type Run } from './model';
import { AgainstDc, CAP, DeedIcon, DeedName, DiceLine, FigureOnLine, Name, NAME_FIRST, notes, outcomeOf, partsOf, Rolled, SMALL, Symbols, Time, TurnName } from './parts';
import Press from './Press';
import type { DiceMode } from './forms';

/** The creature's token as the combat list draws it, 32 px; a creature the viewer is not sent the token of shows the question mark. */
function Token({ creature }: { creature: RowCreature }) {
  const look = creature.tokenId ? LOOKS[creature.tokenId] : undefined;
  const token = look ? { icon: look.icon, name: creature.name, obscured: false, statBlock: undefined, characterId: null } : { icon: undefined, name: '', obscured: true, statBlock: undefined, characterId: null };
  return <TokenSymbolAvatar token={token as never} type={look?.type} disposition={look?.disposition} className="size-8" />;
}

/** A name in a narrow column: "(hidden)" as its symbol, so the name keeps its line; the words are in its tooltip. */
const NameN = ({ creature }: { creature: RowCreature }) => (creature.realName === null ? <Name creature={creature} /> : (
  <span className="whitespace-nowrap">
    <Who>{creature.realName}</Who>{' '}<span className={cn('ml-0.5 inline-flex text-ink-muted', ICON_ON_CAPS_14)}><Tooltip content="Its name is hidden from the players." tap><EyeOff role="img" aria-label="Name hidden from the players" strokeWidth={1.8} className="block size-3.5" /></Tooltip></span>
  </span>
));

/** What a creature did with one weapon to one other, or one cast: the acts it is made of and the creature rows they share. */
interface Deed { key: string; acts: Act[] }
const sameSwing = (a: Act, b: Act) => a.kind === 'attack' && b.kind === 'attack' && a.what === b.what && a.rows.length === 1 && b.rows.length === 1 && a.rows[0].creature.tokenId !== null && a.rows[0].creature.tokenId === b.rows[0].creature.tokenId;
function deedsOf(acts: readonly Act[]): Deed[] {
  const deeds: Deed[] = [];
  for (const act of acts) {
    const last = deeds[deeds.length - 1];
    if (last && sameSwing(last.acts[0], act)) last.acts.push(act);
    else deeds.push({ key: act.key, acts: [act] });
  }
  return deeds;
}

/** Several swings' damage as one figure; null where none of them has one. */
function sum(figures: ReadonlyArray<Figure | null>): Figure | null {
  const real = figures.filter((f): f is Figure => f !== null);
  if (real.length < 2) return real[0] ?? null;
  return { amount: real.reduce((n, f) => n + f.amount, 0), types: [...new Set(real.flatMap((f) => f.types))], heal: false, open: real.some((f) => f.open), tip: null };
}

const WORD = cn('text-sm leading-5 font-bold whitespace-nowrap', CAP);

/** A creature met by one cast of several: its token, its name, then what it came to and its outcome. */
function Tile({ act, row }: { act: Act; row: CombatTargetRow }) {
  const figure = figureOf(act, row);
  const outcome = outcomeOf(act, row);
  const rest = notes(row).filter(Boolean);
  return (
    <div data-target={row.key} className="grid grid-cols-[2rem_minmax(0,1fr)] items-start gap-x-u8">
      <Token creature={row.creature} />
      <div className="flex min-h-8 flex-col justify-center gap-y-u12">
        <span className={cn('text-base leading-[calc(1cap+.5rem)] [overflow-wrap:anywhere]', CAP)}><NameN creature={row.creature} /></span>
        <span className="flex flex-wrap items-center gap-x-u8 gap-y-u12">
          {figure && <span className="flex items-center gap-u4"><span className="-my-1 flex"><Symbols figure={figure} size={14} /></span><span className={cn('text-base leading-5 lining-nums', CAP, figure.open ? 'text-ink-muted' : 'font-extrabold text-ink')}>{figure.amount}</span></span>}
          {outcome && <span className={cn(WORD, outcome.ink)} data-outcome="">{outcome.word}</span>}
          {rest.map((note, i) => <span key={i} className={cn('text-sm leading-5 text-ink-muted', CAP)}>{note}</span>)}
        </span>
      </div>
    </div>
  );
}

/** A creature as the app's row: its token, its name over how it went, at the right what it came to. */
function CreatureRow({ acts, open }: { acts: readonly Act[]; open: boolean }) {
  const row = acts[acts.length - 1].rows[0];
  return (
    <Row
      flush data-target={row.key} lead={<Token creature={row.creature} />} title={<NameN creature={row.creature} />}
      line={partsOf([...acts.map((a) => {
        const o = outcomeOf(a, a.rows[0]);
        return o && <b key={a.key} className={cn('font-bold whitespace-nowrap', o.ink)} data-outcome="">{o.word}</b>;
      }), ...acts.flatMap((a) => notes({ ...a.rows[0], ac: null }))])}
      trailing={<FigureOnLine figure={sum(acts.map((a) => figureOf(a, a.rows[0])))} />}
    >
      {open && (
        <div className="col-span-2 col-start-2 flex flex-col gap-y-4 pt-4" data-footnote="">
          {acts.map((a) => (
            <Fragment key={a.key}>
              {a.roll && <div className="flex flex-wrap items-center justify-between gap-x-u12 gap-y-4"><DiceLine roll={a.roll} kind="attack" /><Rolled act={a} /></div>}
              {a.rolled?.roll && <DiceLine roll={a.rolled.roll} kind="damage" />}
            </Fragment>
          ))}
        </div>
      )}
    </Row>
  );
}

/** Its save as the result card writes it: the die, its bonus, the total. */
function SaveProof({ save, face, total }: { save: DiceRolledEvent; face: number | null; total: number }) {
  const bonus = face === null ? 0 : total - face;
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <RolledBoxes roll={save} kind="save" />
      {bonus !== 0 && <span className={cn('text-base leading-5 lining-nums', CAP)}>{bonus > 0 ? '+' : '\u2212'}{Math.abs(bonus)} = <b className="font-semibold text-ink">{total}</b></span>}
    </span>
  );
}

/** A cast's creature opened: the same row, its save under its name, its outcome in a column beside the amount (the result card's row). */
function SaveRow({ act, row }: { act: Act; row: CombatTargetRow }) {
  const outcome = outcomeOf(act, row);
  const save = act.item.kind === 'event' && row.roll ? act.item.rolls.find((r) => r.id === row.roll?.rollId) : undefined;
  return (
    <Row
      flush data-target={row.key} lead={<Token creature={row.creature} />} title={<NameN creature={row.creature} />}
      className="[&_.library-row-parts]:items-center!"
      line={partsOf([save && row.roll && <SaveProof key="save" save={save} face={row.roll.face} total={row.roll.total} />, ...notes(row)])}
      trailing={<><span className={cn('w-[4.5rem] text-center text-base leading-5 font-bold whitespace-nowrap', CAP, outcome?.ink)} data-outcome="">{outcome?.word}</span><FigureOnLine figure={figureOf(act, row)} /></>}
    />
  );
}

/** What the attacker rolled, in the attacker's line and in the order of the outcomes: "22 and 11 to hit". */
function toHit({ acts }: Deed): ReactNode {
  const totals = acts.filter((a) => a.kind === 'attack' && a.total !== null);
  return totals.length > 0 && <>{totals.map((a, i) => <Fragment key={a.key}>{i > 0 && (i === totals.length - 1 ? ' and ' : ', ')}<b className="font-semibold text-ink lining-nums">{a.total}</b></Fragment>)} to hit</>;
}

/** What was done, as a line of parts: "[wand] Fireball | 3rd level", "[sword] Longsword | 22 and 11 to hit". */
const deedParts = (deed: Deed) => {
  const act = deed.acts[0];
  return partsOf([
    <span key="what" className="text-ink"><DeedIcon act={act} die={16} className="mr-1.5 inline-block size-4 [vertical-align:calc(.5cap-.5rem)]" /><DeedName act={act} mode={deed.acts.length === 1} /></span>,
    act.head?.spell?.level, toHit(deed), act.noTarget && 'No target',
  ]);
};
/** At the right of a deed's line: a check's total, a shot's damage, or what a cast over several creatures rolled. */
const DeedFigure = ({ deed }: { deed: Deed }) => {
  const act = deed.acts[0];
  const own = ownFigure(act);
  return act.kind === 'cast' ? <Rolled act={act} /> : own ? <FigureOnLine figure={own} /> : null;
};

/** Under a deed's line: the creatures, and opened the proof of the number beside it. */
function DeedBody({ deed, open }: { deed: Deed; open: boolean }) {
  const act = deed.acts[0];
  const saves = act.kind === 'cast';
  const proof = open && (act.rows.length !== 1 || saves);
  return (
    <>
      {proof && act.head?.against?.kind === 'dc' && <div className={SMALL}><AgainstDc act={act} /></div>}
      {proof && act.roll && <DiceLine roll={act.roll} kind={act.kind === 'attack' ? 'attack' : 'check'} />}
      {proof && act.rolled?.roll && <DiceLine roll={act.rolled.roll} kind="damage" />}
      {(act.rows.length > 1 || (open && saves)) && (open
        ? act.rows.map((row) => <SaveRow key={row.key} act={act} row={row} />)
        : <div className="grid grid-cols-[repeat(auto-fill,minmax(8.25rem,1fr))] gap-x-u12 gap-y-4">{act.rows.map((row) => <Tile key={row.key} act={act} row={row} />)}</div>)}
      {act.rows.length === 1 && !(open && saves) && <CreatureRow acts={deed.acts} open={open} />}
    </>
  );
}

/** A turn (or what one creature did outside a fight, or on another's turn) as one block: the app's row (token, title, second line, figure) and under it the creatures. */
export function BlocksN({ run, dice, now }: { run: Run; dice: DiceMode; now: boolean }) {
  const blocks: Act[][] = [];
  for (const act of run.acts) {
    const last = blocks[blocks.length - 1];
    if (last && last[0].who.tokenId !== null && last[0].who.tokenId === act.who.tokenId) last.push(act);
    else blocks.push([act]);
  }
  return blocks.map((acts) => {
    const first = acts[0];
    const turn = first.own ? run.turn : null;
    const [main, ...more] = deedsOf(acts);
    return (
      <Press key={first.key} label={turn ? `${turn.realName ?? turn.name}, turn` : first.who.realName ?? first.who.name} always={dice === 'open'} className="border-t border-ink/12 py-4 first:border-t-0" data-entry={acts.map((a) => a.key).join(' ')} data-log-entry="" data-row="">
        {(open) => (
          <div className="flex flex-col gap-y-4 [--row-l2:.75rem] [--row-ring:2rem]">
            <Row
              flush lead={<Token creature={first.who} />} className={cn(NAME_FIRST, turn && '[&>.row-text>.row-title]:text-lg', '[&>.row-text>.row-title]:font-normal!')}
              title={<>{turn ? <TurnName turn={turn} /> : <Name creature={first.who} />}<Time at={first.time} now={now} /></>}
              line={deedParts(main)} trailing={<DeedFigure deed={main} />}
            />
            <div className="flex flex-col gap-y-4 pl-11 [--row-lead-gap:.5rem] empty:hidden">
              <DeedBody deed={main} open={open} />
              {more.map((deed) => (
                <Fragment key={deed.key}>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-u12"><div className={cn('parts-line text-sm leading-5', NAME_FIRST)}>{deedParts(deed)}</div><DeedFigure deed={deed} /></div>
                  <DeedBody deed={deed} open={open} />
                </Fragment>
              ))}
            </div>
          </div>
        )}
      </Press>
    );
  });
}
