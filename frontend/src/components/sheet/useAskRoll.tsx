// Added for Mistwarden on 2026-12-25.
/**
 * Real dice (useSheetView): where the sheet has to know what was rolled, it asks for the number in this window instead of
 * rolling. The player types what the dice show and the app adds the rest. `total` stands in for useSheetActions'
 * `askTotal`, `dice` for the foretold d20s. Cancel answers null, as a refused roll does, so nothing is saved.
 */

import { Fragment, useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { SymbolGlyph } from '@/components/campaign/OptionIcon';
import { Button, DieIcon, Input, Modal } from '@/components/ui';
import DiceTerm from '@/components/ui/DiceTerm';
import RuleText from '@/components/ui/RuleText';
import { NUMBER_BOX } from '@/components/campaign/npcEditor/shared';
import { cn } from '@/utils/cn';
import { d20Of, d20Question } from './target/TypedDice';
import { choiceSymbol } from '@/utils/optionIcons';
import type { TypedRoll } from '@/types';
import type { AskedThrow } from '@/types/effects';
import { dieForExpression } from '@/utils/rollFormula';
import { ABILITY_KEYS, ABILITY_LABELS } from '@/utils/rules/fifthEdition';

/** Whose roll it is: the window's title and its own symbol, never a die for it. */
export interface AskLook {
  title?: string;
  icon: LucideIcon | ReactElement;
}

interface Question {
  title: string;
  icon: AskLook['icon'];
  /** What to roll; none for the foretold d20s. */
  expression?: string;
  /** How many numbers are asked. */
  count: number;
  /** An attack's d20s, each typed as it fell. */
  faces?: boolean;
  /** The app does not know the bonus: the player types the whole total. */
  whole?: boolean;
  /** The least the d20 counts as (Reliable Talent). */
  floor?: number;
  answer: (values: number[] | null) => void;
}

/** What the log adds to the purpose of a typed total, as the server does (services/typedRolls.ts typedWords). */
export const typedMark = (typed: TypedRoll) => ` (typed${typed.natural ? `, natural ${typed.natural}` : ''})`;

/** An expression taken apart: what the dice can show together, what the app adds to it, and the note saying what to type. */
export function diceToType(expression: string) {
  const text = expression.replace(/\s+/g, '');
  const terms = text.match(/[+-]?(?:\d*d\d+(?:k[hl]\d+)?|\d+)/gi);
  // Terms this does not read: the whole total is typed, as written.
  if (!terms || terms.join('') !== text) return { flat: 0, low: -999, high: 999, note: 'Roll the dice and type the total.' };
  let flat = 0, low = 0, high = 0, dice = 0, minus = false;
  let kept: { sides: string; which: string } | undefined;
  for (const term of terms) {
    const [, count, sides, which, keep] = /^[+-]?(\d*)d(\d+)(?:k([hl])(\d+))?$/i.exec(term) ?? [];
    if (!sides) { flat += Number(term); continue; }
    const n = Number(keep ?? (count || 1));
    const down = term.startsWith('-');
    low += down ? -n * Number(sides) : n;
    high += down ? -n : n * Number(sides);
    dice += n;
    minus ||= down;
    if (which) kept = { sides, which: which.toLowerCase() === 'h' ? 'higher' : 'lower' };
  }
  const roll = kept
    ? `Roll the d${kept.sides} twice ${dice === 1 ? `and type the ${kept.which}` : `and type the ${kept.which} with the other dice`}.`
    : minus ? 'Roll the dice and type their sum, the minus die taken off.'
      : dice === 1 ? 'Roll the die and type what it shows.' : 'Roll the dice and type their sum.';
  return { flat, low, high, note: flat ? `${roll} ${Math.abs(flat)} is ${flat > 0 ? 'added' : 'subtracted'}.` : roll };
}

/** What an attack's typed d20s come to with the app's bonus, for one that is rolled plainly after all. */
export const typedOf = (expression: string, faces: readonly number[]): TypedRoll => {
  const shown = d20Of({ roll: { expression } }).keep === 'lower' ? Math.min(...faces) : Math.max(...faces);
  return { total: shown + diceToType(expression).flat, ...((shown === 1 || shown === 20) && { natural: shown }) };
};

/** A window's title says the roll's ability short, "Escape (STR)", "DEX Save"; null where it names none (an attack called "Strength Drain" does not). */
export const shortAbilities = (title: string) => {
  const short = ABILITY_KEYS.reduce((t, key) => t.replace(new RegExp(`^${ABILITY_LABELS[key]}(?= (Sav|Check)|$)|(?<=\\()${ABILITY_LABELS[key]}(?=\\))`), key.toUpperCase()), title);
  return short === title ? null : short;
};

/** What to type where the total is typed whole, as `expression` (a d20 alone, as ruled) asks for it. */
function wholeNote(expression: string) {
  const kept = /k([hl])/.exec(expression)?.[1];
  const { flat } = diceToType(expression);
  const roll = kept ? `Roll the d20 twice and type the total of the ${kept === 'h' ? 'higher' : 'lower'} with your bonus` : 'Roll the d20 and type the total with your bonus';
  return `${roll}${flat ? `, ${Math.abs(flat)} ${flat > 0 ? 'added' : 'subtracted'}` : ''}.`;
}

const read = (text: string, low: number, high: number): number | null => {
  if (!/^-?\d{1,3}$/.test(text)) return null;
  const n = Number(text);
  return n >= low && n <= high ? n : null;
};

export function useAskRoll() {
  const [question, setQuestion] = useState<Question | null>(null);
  const [typed, setTyped] = useState<string[]>([]);
  const open = useRef<Question | null>(null);
  const latest = useRef<string[]>([]);
  useEffect(() => { latest.current = typed; }, [typed]);
  /** What stands in the field while a question is open, else null: for a window whose card closes under it. */
  const typing = useCallback(() => (open.current ? latest.current[0] ?? '' : null), []);

  const ask = useCallback((next: Omit<Question, 'answer'>) => new Promise<number[] | null>((answer) => {
    // One window: a question still open is answered with nothing.
    open.current?.answer(null);
    open.current = { ...next, answer };
    setTyped(Array<string>(next.count).fill(''));
    setQuestion(open.current);
  }), []);
  const total = useCallback((expression: string, purpose: string, look: AskLook) =>
    // A flat number has nothing to roll.
    !/d\d/i.test(expression) && Number.isFinite(Number(expression)) ? Promise.resolve(Number(expression))
      : ask({ title: purpose || 'Your roll', ...look, expression, count: 1 }).then((values) => (values ? values[0]! + diceToType(expression).flat : null)), [ask]);
  /**
   * A d20 roll the server takes as typed (save, scroll check, initiative): the app adds the bonus and says the d20's own 1 or 20
   * where it can tell it (one d20, no other dice). `expression` null: the bonus is not known here, so the total is typed.
   * `floor`: a lower d20 counts as this. `bare`: the d20 as ruled, shown where the total is typed whole.
   */
  const typedRoll = useCallback((expression: string | null, purpose: string, look: AskLook, floor?: number, bare = '1d20') =>
    ask({ title: purpose, ...look, expression: expression ?? bare, count: 1, whole: expression === null, floor }).then((values): TypedRoll | null => {
      if (!values) return null;
      const shown = values[0]!;
      if (expression === null) return { total: shown };
      const total = Math.max(shown, floor ?? shown) + diceToType(expression).flat;
      const alone = /^(1d20|2d20k[hl]1)([+-]\d+)*$/i.test(expression.replace(/\s+/g, ''));
      return { total, ...(alone && (shown === 1 || shown === 20) && { natural: shown }) };
    }), [ask]);
  /** A check the server rolls, thrown by hand: `what` (socket.askThrow) is what it would roll. The typed total, the server's refusal, or null as the window was cancelled. */
  const serverRoll = useCallback(async (what: Promise<AskedThrow>, purpose: string, look: AskLook) => {
    const answer = await what;
    if (!answer.ok) return answer;
    const thrown = await typedRoll(answer.expression, answer.purpose ?? purpose, look, answer.floor);
    return thrown && { ok: true as const, typed: thrown };
  }, [typedRoll]);
  /** An attack at a target, sent as thrown: each d20's face, two with advantage or disadvantage (combat.request `typed`). */
  const faces = useCallback((expression: string, purpose: string, look: AskLook) =>
    ask({ title: purpose, ...look, expression, count: d20Of({ roll: { expression } }).count, faces: true }), [ask]);
  const dice = useCallback((count: number) => ask({ title: 'Foretold rolls', icon: <SymbolGlyph src={choiceSymbol('wizard').src} />, count }), [ask]);

  const close = (values: number[] | null) => {
    open.current?.answer(values);
    open.current = null;
    setQuestion(null);
  };
  const thrown = question?.faces ? d20Question([{ roll: { expression: question.expression! } }]) : null;
  const toType = thrown ? { low: 1, high: 20, note: thrown.line } : question?.whole ? { low: -20, high: 99, note: wholeNote(question.expression!) }
    : question?.expression ? diceToType(question.expression) : null;
  const values = typed.map((text) => read(text, toType?.low ?? 1, toType?.high ?? 20));
  const complete = values.every((v) => v !== null);

  const dialog: ReactNode = question && (
    <Modal open onClose={() => close(null)} title={shortAbilities(question.title) ?? question.title} titleTip={shortAbilities(question.title) ? question.title : undefined} icon={question.icon} size="sm" layer="overlay"
      footer={
        <>
          <Button type="button" variant="soft" onClick={() => close(null)}>Cancel</Button>
          <Button type="button" variant="soft-accent" disabled={!complete} onClick={() => close(values as number[])}>Done</Button>
        </>
      }>
      <form data-ask-roll="" onSubmit={(e) => { e.preventDefault(); if (complete) close(values as number[]); }} className="flex flex-col items-center gap-3 text-center">
        {/* Each dice part behind the die it means (the one place a die symbol stands before a term). */}
        <p data-ask-dice="" className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-3 text-base text-ink">
          {(question.expression ?? `${question.count}d20`).replace(/k[hl]\d+|\s+|[+-]0(?![\dd])/gi, '').split(/(?=[+-]\d*d\d)/i).map((part, i) => {
            const [, sign = '', term = part] = /^([+-])?(.*)$/.exec(part) ?? [];
            const die = dieForExpression(term);
            const written = term.replace(/^d/i, '1d');
            return (
              <Fragment key={i}>
                {sign && <span className="font-medium text-ink-muted [text-box:trim-both_cap_alphabetic]">{sign === '-' ? '\u2212' : '+'}</span>}
                <span className="flex items-center gap-1">
                  {die && <DieIcon face={die} size={24} />}
                  <DiceTerm groups={[{ expression: written }]} size={20} tap={false} className="[text-box:trim-both_cap_alphabetic]" />
                </span>
              </Fragment>
            );
          })}
        </p>
        {/* Measured in ink: 16 under the die, 12 to the field it explains (the form's own gap of 12 is off by the line's air). */}
        <p className="-my-0.5 text-sm text-ink-muted"><RuleText text={`${toType?.note ?? 'Roll your dice and type each d20.'}${question.floor !== undefined && !question.whole ? ` A d20 under ${question.floor} counts as ${question.floor}.` : ''}`} /></p>
        {/* The field's ring stands 2 outside it: 16 of ink to the buttons. */}
        <div className="mb-0.5 flex justify-center gap-2">
          {/* Not `autoFocus`: the window's focus trap would take the field for the opener and move the focus to the X a frame later. */}
          {typed.map((text, i) => (
            <Input key={i} data-autofocus={i === 0 || undefined} aria-label={thrown ? thrown.fields[i]!.label : question.expression ? 'Total rolled' : `d20 number ${i + 1}`} inputMode="numeric" autoComplete="off" maxLength={3}
              className={cn(NUMBER_BOX, 'w-20!')} value={text} onChange={(e) => setTyped((all) => all.map((t, at) => (at === i ? e.target.value.trim() : t)))} />
          ))}
        </div>
      </form>
    </Modal>
  );

  return { total, typedRoll, serverRoll, faces, dice, dialog, typing };
}
