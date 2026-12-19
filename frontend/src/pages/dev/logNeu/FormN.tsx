// Added for Mistwarden on 2026-12-19.
// ============================================
// Form N, the turn: not a list of rolls but one calm block a turn. Whose turn it is stands at its head with their token as the map and the
// combat list draw it; under it what they did, and then the creatures it met, each with its own token: first what it came to, then why.
// Several swings of one weapon at one creature are one line. The dice are the footnote, a tap away: then every creature is a row of its
// own with its save, the rows of the approved result card (pages/dev/targetPick ResultCard), so a cast keeps one form from its first
// waiting save to its last line in the log.
// ============================================

import { Fragment } from 'react';
import { EyeOff } from 'lucide-react';
import { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import { Who } from '@/components/ui/FeedLine';
import Tooltip from '@/components/ui/Tooltip';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { cn } from '@/utils/cn';
import type { CombatTargetRow, RowCreature } from '@/utils/combatEventRows';
import { LOOKS } from './data';
import { figureOf, ownFigure, type Act, type Figure, type Run } from './model';
import { AgainstDc, CAP, DeedIcon, DeedName, DiceLine, FigureOnLine, LINE, Name, notes, outcomeOf, Parts, Rolled, SMALL, Symbols, Time, TurnName } from './parts';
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
          {figure && <span className="flex items-center gap-u4"><Symbols figure={figure} size={14} /><span className={cn('text-base leading-5 lining-nums', CAP, figure.open ? 'text-ink-muted' : 'font-extrabold text-ink')}>{figure.amount}</span></span>}
          {outcome && <span className={cn(WORD, outcome.ink)} data-outcome="">{outcome.word}</span>}
          {rest.map((note, i) => <span key={i} className={cn('text-sm leading-5 text-ink-muted', CAP)}>{note}</span>)}
        </span>
      </div>
    </div>
  );
}

/** A creature as a full row: token, name over how it went, at the right what it came to. */
function CreatureRow({ acts, open }: { acts: readonly Act[]; open: boolean }) {
  const row = acts[acts.length - 1].rows[0];
  return (
    <div data-target={row.key} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-u8">
      <Token creature={row.creature} />
      <div className="flex min-w-0 flex-col gap-y-u12">
        <span className={cn('text-base leading-5', CAP)}><NameN creature={row.creature} /></span>
        <Parts parts={[...acts.map((a) => {
          const o = outcomeOf(a, a.rows[0]);
          return o && <b key={a.key} className={cn('font-bold whitespace-nowrap', o.ink)} data-outcome="">{o.word}</b>;
        }), ...acts.flatMap((a) => notes({ ...a.rows[0], ac: null }))]} />
      </div>
      <FigureOnLine figure={sum(acts.map((a) => figureOf(a, a.rows[0])))} />
      {open && (
        <div className="col-span-2 col-start-2 flex flex-col gap-y-(--row-l2) pt-(--row-l2)" data-footnote="">
          {acts.map((a) => (
            <div key={a.key} className="flex flex-col gap-y-(--row-l2)">
              {a.roll && <div className="flex flex-wrap items-center justify-between gap-x-u12 gap-y-(--row-l2)"><DiceLine roll={a.roll} kind="attack" /><Rolled act={a} /></div>}
              {a.rolled?.roll && <DiceLine roll={a.rolled.roll} kind="damage" />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** A cast's creature opened: the result card's row (its save under the name, the outcome, the amount). */
function SaveRow({ act, row }: { act: Act; row: CombatTargetRow }) {
  const outcome = outcomeOf(act, row);
  const save = act.item.kind === 'event' && row.roll ? act.item.rolls.find((r) => r.id === row.roll?.rollId) : undefined;
  return (
    <div data-target={row.key} className="grid grid-cols-[2rem_minmax(0,1fr)_4.5rem_auto] items-center gap-x-u8">
      <Token creature={row.creature} />
      <div className="flex min-w-0 flex-col gap-y-u12">
        <span className={cn('text-base leading-5', CAP)}><NameN creature={row.creature} /></span>
        <Parts parts={notes(row)} />
      </div>
      <span className={cn('text-center text-base leading-5 font-bold whitespace-nowrap', CAP, outcome?.ink)} data-outcome="">{outcome?.word}</span>
      <FigureOnLine figure={figureOf(act, row)} />
      {save && (
        <div className="col-span-3 col-start-2 flex items-center gap-x-u12 pt-u12"><DiceLine roll={save} kind="save" /><span className={cn('text-base leading-5 text-ink-muted lining-nums', CAP)}>= <b className="font-semibold text-ink">{row.roll?.total}</b></span></div>
      )}
    </div>
  );
}

/** What was done, in one line: "[wand] Fireball | 3rd level", "[sword] Longsword [up] | 2 attacks". */
function DeedLine({ deed }: { deed: Deed }) {
  const act = deed.acts[0];
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-u8">
      <DeedIcon act={act} className="size-4" />
      <Parts className="[&>.library-row-parts]:items-center" parts={[<span key="what" className={LINE}><DeedName act={act} mode={deed.acts.length === 1} /></span>, act.head?.spell?.level, deed.acts.length > 1 && `${deed.acts.length} attacks`, act.noTarget && 'No target']} />
    </div>
  );
}
/** At the right of a deed's line: a check's total, a shot's damage, or what a cast over several creatures rolled. */
const DeedFigure = ({ deed }: { deed: Deed }) => {
  const act = deed.acts[0];
  const own = ownFigure(act);
  return act.kind === 'cast' ? <Rolled act={act} /> : own ? <FigureOnLine figure={own} /> : null;
};

/** Under a deed's line: the creatures, and opened the proof of the number beside it. */
function DeedBody({ deed, open }: { deed: Deed; open: boolean }) {
  const act = deed.acts[0];
  const proof = open && act.rows.length !== 1;
  return (
    <>
      {proof && act.head?.against?.kind === 'dc' && <div className={SMALL}><AgainstDc act={act} /></div>}
      {proof && act.roll && <DiceLine roll={act.roll} kind={act.kind === 'attack' ? 'attack' : 'check'} />}
      {proof && act.rolled?.roll && <DiceLine roll={act.rolled.roll} kind="damage" />}
      {act.rows.length > 1 && (open
        ? act.rows.map((row) => <SaveRow key={row.key} act={act} row={row} />)
        : <div className="grid grid-cols-[repeat(auto-fill,minmax(8.25rem,1fr))] gap-x-u12 gap-y-(--row-l2)">{act.rows.map((row) => <Tile key={row.key} act={act} row={row} />)}</div>)}
      {act.rows.length === 1 && <CreatureRow acts={deed.acts} open={open} />}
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
      <Press key={first.key} label={turn ? `${turn.name}, turn` : first.who.name} always={dice === 'open'} className="border-t border-ink/12 py-4 first:border-t-0" data-entry={acts.map((a) => a.key).join(' ')} data-log-entry="">
        {(open) => (
          <div className="flex flex-col gap-y-(--row-l2)">
            <div className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-u12">
              <Token creature={first.who} />
              <div className="flex min-w-0 flex-col gap-y-u12">
                <span className={cn('row-title [overflow-wrap:anywhere]', CAP, turn ? 'text-lg leading-6' : LINE, 'font-normal')}>{turn ? <TurnName turn={turn} /> : <Name creature={first.who} />}<Time at={first.time} now={now} /></span>
                <DeedLine deed={main} />
              </div>
              <DeedFigure deed={main} />
            </div>
            <div className="flex flex-col gap-y-(--row-l2) pl-11 empty:hidden">
              <DeedBody deed={main} open={open} />
              {more.map((deed) => (
                <Fragment key={deed.key}>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-u12"><DeedLine deed={deed} /><DeedFigure deed={deed} /></div>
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
