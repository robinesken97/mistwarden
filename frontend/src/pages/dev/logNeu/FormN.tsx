// Added for Mistwarden on 2026-12-19.
// ============================================
// Form N, the turn: not a list of rolls but one calm block a turn. Whose turn it is stands at its head with their token as the map and the
// combat list draw it; under it what they did, and then the creatures it met, each with its own token: first what it came to, then why.
// Every attack is a line of its own with its own roll ("22 vs AC 15", the advantage arrow beside it) and under it its target's outcome;
// nothing is merged. What a roll has to reach (AC, DC) and a creature's save total stand without a tap, as far as the viewer is sent them;
// the dice's faces and the formula are a tap away, under the line of the roll they belong to (never in a target's row): then every creature is a row of its own with its save, the rows of the
// approved result card (pages/dev/targetPick ResultCard), so a cast keeps one form from its first waiting save to its last line in the log.
// ============================================

import { Fragment, type ReactNode } from 'react';
import { RolledBoxes } from '@/components/campaign/DiceResult';
import type { DiceRolledEvent } from '@/types';
import { rollMode } from '@/utils/rollKinds';
import { Row } from '@/components/ui/Row';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { cn } from '@/utils/cn';
import type { CombatTargetRow, RowCreature } from '@/utils/combatEventRows';
import { LOOKS } from './data';
import { figureOf, ownFigure, wordRow, type Act, type Run } from './model';
import { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import { AgainstDc, CAP, DeedIcon, DeedName, DiceLine, FigureOnLine, FigureWord, Name, NAME_FIRST, notes, outcomeOf, partsOf, RollVs, Rolled, Symbols, Time, TurnName } from './parts';
import Press from './Press';
import type { DiceMode } from './forms';

/** The creature's token as the combat list draws it, 32 px; a creature the viewer is not sent the token of shows the question mark. */
export function Token({ creature }: { creature: RowCreature }) {
  const look = creature.tokenId ? LOOKS[creature.tokenId] : undefined;
  const token = look ? { icon: look.icon, name: creature.name, obscured: false, statBlock: undefined, characterId: null } : { icon: undefined, name: '', obscured: true, statBlock: undefined, characterId: null };
  return <TokenSymbolAvatar token={token as never} type={look?.type} disposition={look?.disposition} className="size-(--row-ring,2rem)" />;
}

const WORD = cn('text-sm leading-5 font-bold whitespace-nowrap', CAP);

/** A creature's own save against what the cast set: "10 vs DC 15", or "17 save" where the viewer is not sent the DC. Null: it rolled none (or the viewer is not sent it). */
function saveOf(act: Act, row: CombatTargetRow): ReactNode {
  const against = act.head?.against;
  return row.roll && <RollVs total={row.roll.total} against={{ label: 'DC', value: against?.kind === 'dc' ? against.dc : null }} word="save" />;
}

/** What a creature's save came to under its row once it is opened: the die, its bonus, the total. The row keeps its place; the dice come under it. */
function SaveUnder({ act, row, indent = false }: { act: Act; row: CombatTargetRow; indent?: boolean }) {
  const save = act.item.kind === 'event' && row.roll ? act.item.rolls.find((r) => r.id === row.roll?.rollId) : undefined;
  if (!save || !row.roll) return null;
  const proof = <SaveProof save={save} face={row.roll.face} total={row.roll.total} />;
  return indent ? <div className="pt-4 pl-10">{proof}</div> : proof;
}

/** A creature met by one cast of several: its token, its name, then line by line its outcome (one x in every tile), what it came to with its words, its save and marks. */
function Tile({ act, row, open, word }: { act: Act; row: CombatTargetRow; open: boolean; word: boolean }) {
  const figure = figureOf(act, row);
  const outcome = outcomeOf(act, row);
  const rest = [saveOf(act, row), ...notes(row, { down: false })].filter(Boolean);
  return (
    <div data-target={row.key} className="grid grid-cols-[2rem_minmax(0,1fr)] items-start gap-x-u8">
      <Token creature={row.creature} />
      <div className="flex min-h-8 flex-col justify-center gap-y-u12">
        <span className={cn('text-base leading-[calc(1cap+.5rem)] [overflow-wrap:anywhere]', CAP)}><Name creature={row.creature} /></span>
        {outcome && <span className={cn(WORD, outcome.ink)} data-outcome="">{outcome.word}</span>}
        {figure && (
          <span className="flex flex-wrap items-center gap-x-u8 gap-y-u12">
            <span className="flex items-center gap-u4"><span className="-my-1 flex"><Symbols figure={figure} size={14} /></span><span className={cn('text-base leading-5 lining-nums', CAP, figure.open ? 'text-ink-muted' : 'font-extrabold text-ink')}>{figure.amount}</span></span>
            <FigureWord figure={figure} row={row} word={word} className="justify-start" />
          </span>
        )}
        {rest.length > 0 && <span className="flex flex-wrap items-center gap-x-u8 gap-y-u12">{rest.map((note, i) => <span key={i} className={cn('text-sm leading-5 text-ink-muted', CAP)}>{note}</span>)}</span>}
        {open && <SaveUnder act={act} row={row} />}
      </div>
    </div>
  );
}

/** A creature as the app's row: its token, its name over how it went (outcome, its own save if it rolled one, its marks), at the right what it came to with its words under it. */
function CreatureRow({ act, open }: { act: Act; open: boolean }) {
  const row = act.rows[0];
  const o = outcomeOf(act, row);
  const figure = figureOf(act, row);
  const word = wordRow(act) === row;
  return (
    <div>
      <Row
        flush data-target={row.key} lead={<Token creature={row.creature} />} title={<Name creature={row.creature} />}
        line={partsOf([o && <b key="outcome" className={cn('font-bold whitespace-nowrap', o.ink)} data-outcome="">{o.word}</b>, saveOf(act, row), ...notes({ ...row, ac: null }, { down: false })])}
        trailing={<FigureOnLine figure={figure} under={<FigureWord figure={figure} row={row} word={word} />} />}
      />
      {open && <SaveUnder act={act} row={row} indent />}
    </div>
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

/** What was done, as a line of parts: "[wand] Fireball | 3rd level | DC 15 DEX save", "[sword] Longsword [up] | 22 vs AC 15". An attack's roll is its own line's. */
const deedParts = (act: Act) => {
  const attack = act.kind === 'attack' && act.total !== null;
  return partsOf([
    <span key="what" className="text-ink"><DeedIcon act={act} die={16} className={cn('mr-1.5 inline-block size-4', ICON_ON_CAPS_16)} /><DeedName act={act} mode={!attack} /></span>,
    act.head?.spell?.level, act.kind === 'cast' && <AgainstDc key="dc" act={act} />,
    attack && <RollVs key="roll" total={act.total as number} against={{ label: 'AC', value: act.rows.length === 1 ? act.rows[0].ac : null }} word="to hit" mode={rollMode(act.roll?.breakdown)} />,
    act.noTarget && 'No target',
  ]);
};
/** At the right of a deed's line: a check's total, a shot's damage, or what a cast over several creatures rolled. */
const DeedFigure = ({ act }: { act: Act }) => {
  const own = ownFigure(act);
  return act.kind === 'cast' ? <Rolled act={act} /> : own ? <FigureOnLine figure={own} under={<FigureWord figure={own} row={null} word />} /> : null;
};

/** Under a deed's line: the creatures, and opened the dice of the roll above them. Opening never re-lays the creatures: each keeps its place, its own dice come under it. */
function DeedBody({ act, open }: { act: Act; open: boolean }) {
  const first = wordRow(act);
  return (
    <>
      {open && act.roll && <DiceLine roll={act.roll} kind={act.kind === 'attack' ? 'attack' : 'check'} />}
      {open && act.rolled?.roll && <DiceLine roll={act.rolled.roll} kind="damage" />}
      {act.rows.length > 1 && <div className="grid grid-cols-[repeat(auto-fill,minmax(8.25rem,1fr))] gap-x-u12 gap-y-(--tile-gap,1rem)">{act.rows.map((row) => <Tile key={row.key} act={act} row={row} open={open} word={row === first} />)}</div>}
      {act.rows.length === 1 && <CreatureRow act={act} open={open} />}
    </>
  );
}

/** A run's acts as blocks of one creature each. */
export function actorBlocks(run: Run): Act[][] {
  const blocks: Act[][] = [];
  for (const act of run.acts) {
    const last = blocks[blocks.length - 1];
    if (last && last[0].who.tokenId !== null && last[0].who.tokenId === act.who.tokenId) last.push(act);
    else blocks.push([act]);
  }
  return blocks;
}

/** A turn (or what one creature did outside a fight, or on another's turn) as one block: the app's row (token, title, second line, figure) and under it the creatures. */
export function BlocksN({ run, dice, now, first: topOfRound, grouped = false }: { /** Form N1 (20.12.): N with its gaps alone repaired, 24 px from creature to creature, 32 at a group (a deed to its creatures, a deed to the next). */ grouped?: boolean; run: Run; dice: DiceMode; now: boolean; /** The round's first turn: under the round's bar, no hairline above its first block. */ first: boolean }) {
  const group = grouped ? 'gap-y-8' : 'gap-y-4';
  return actorBlocks(run).map((acts, i) => {
    const first = acts[0];
    const turn = first.own ? run.turn : null;
    const [main, ...more] = acts;
    return (
      <Press key={first.key} label={turn ? `${turn.realName ?? turn.name}, turn` : first.who.realName ?? first.who.name} always={dice === 'open'} className={cn(grouped ? (topOfRound && i === 0 ? 'pt-4 pb-6' : 'py-6') : 'py-4', !(topOfRound && i === 0) && 'border-t border-ink/12')} data-entry={acts.map((a) => a.key).join(' ')} data-log-entry="" data-row="">
        {(open) => (
          <div className={cn('flex flex-col [--row-l2:.75rem] [--row-ring:2rem]', group, grouped && '[--tile-gap:1.5rem]')}>
            <Row
              flush data-act={main.key} lead={<Token creature={first.who} />} className={cn(NAME_FIRST, turn && '[&>.row-text>.row-title]:text-lg', '[&>.row-text>.row-title]:font-normal!')}
              title={<>{turn ? <TurnName turn={turn} /> : <Name creature={first.who} />}<Time at={first.time} now={now} /></>}
              line={deedParts(main)} trailing={<DeedFigure act={main} />}
            />
            <div className={cn('flex flex-col pl-11 [--row-lead-gap:.5rem] empty:hidden', group)}>
              <DeedBody act={main} open={open} />
              {more.map((act) => (
                <Fragment key={act.key}>
                  <div data-act={act.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-u12"><div className={cn('parts-line text-sm leading-5', NAME_FIRST)}>{deedParts(act)}</div><DeedFigure act={act} /></div>
                  <DeedBody act={act} open={open} />
                </Fragment>
              ))}
            </div>
          </div>
        )}
      </Press>
    );
  });
}
