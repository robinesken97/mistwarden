// Added for Mistwarden on 2027-01-01.
/** The number boxes for dice thrown at the table, in the target bar: an attack's d20s, then the dice of its damage. */

import { useEffect, useRef, useState, type FC } from 'react';
import { NUMBER_BOX } from '@/components/campaign/npcEditor/shared';
import { Button, DieIcon, Input } from '@/components/ui';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { cn } from '@/utils/cn';
import { dieForExpression } from '@/utils/rollFormula';
import { signedTerms } from '@/utils/rules/effects/damageParts';
import type { CombatAttackRequest, CombatDamageAsked, CombatDamageThrow, CombatDartsRequest, CombatRequest } from '@/utils/rules/effects/combatEvent';

/** One box: what to type, what it may hold, and what the app adds, said beside it. */
export interface DiceField { label: string; /** The dice, for the line that says what they show. */ dice: string; low: number; high: number; adds?: string; type?: string | null }

const CAPS = '[text-box:trim-both_cap_alphabetic]';
const D20 = /^\s*(\d*)d20(?:k([hl])\d+)?/i;

/** What one attack's d20 is thrown as: how many, which counts, and what is added to it ("+5 +1d4"). */
export function d20Of({ roll }: Pick<CombatAttackRequest, 'roll'>): { count: number; keep: 'higher' | 'lower' | null; adds: string } {
  const [all = '', count, keep] = D20.exec(roll.expression) ?? [];
  return {
    count: Number(count || 1), keep: !keep ? null : keep.toLowerCase() === 'h' ? 'higher' : 'lower',
    adds: roll.expression.slice(all.length).replace(/\s+/g, '').replace(/(?!^)([+-])/g, ' $1').replace(/-/g, '\u2212'),
  };
}

/** The boxes of every attack a press makes, and what is said over them. */
export function d20Question(attacks: readonly Pick<CombatAttackRequest, 'roll'>[]): { fields: DiceField[]; line: string } {
  const thrown = attacks.map(d20Of);
  const fields = thrown.flatMap(({ count, adds }, ray) => Array.from({ length: count }, (_, i): DiceField => ({
    label: `${attacks.length > 1 ? `Attack ${ray + 1}: ` : ''}${count > 1 ? `${i === 0 ? 'first' : 'second'} d20` : 'your d20'}`.replace(/^./, (c) => c.toUpperCase()),
    dice: 'A d20', low: 1, high: 20, ...(adds && i === count - 1 && { adds }),
  })));
  const [{ count, keep }] = thrown;
  const one = thrown.every((t) => t.count === count && t.keep === keep);
  const roll = !one ? 'Roll the d20s and type what each shows.' : count > 1 ? `Roll ${attacks.length > 1 ? 'two d20s for each attack' : 'two d20s'} and type both. The ${keep} counts.`
    : attacks.length > 1 ? 'Roll a d20 for each attack and type what it shows.' : 'Roll a d20 and type what it shows.';
  const adds = thrown.some((t) => /d/.test(t.adds)) ? ' The app adds the bonus and rolls the other dice.' : thrown.some((t) => t.adds) ? ' The app adds the bonus.' : '';
  return { fields, line: `${roll}${adds} On a hit ${adds ? 'it' : 'the app'} asks for the damage.` };
}

/** The attacks with what their d20s showed, in the order of the boxes. */
export function withFaces(requests: readonly CombatRequest[], faces: readonly number[]): CombatRequest[] {
  const left = [...faces];
  return requests.map((request) => (request.kind === 'attack' ? { ...request, typed: left.splice(0, d20Of(request).count) } : request));
}

/** The boxes of a hit's damage: one for each part that has dice. */
export function damageQuestion({ parts, critical }: CombatDamageAsked): { fields: DiceField[]; line: string } {
  const fields = parts.filter((p) => p.dice).map(({ dice, low, high, flat, type }): DiceField => ({
    label: `Your ${dice}`, dice, low, high, type, ...(flat !== 0 && { adds: `${flat < 0 ? '\u2212' : '+'}${Math.abs(flat)}` }),
  }));
  const type = fields.length > 1 ? 'Roll the dice and type the sum of each kind.' : parts.some((p) => /\d{2,}d|[2-9]d|.[+-]/.test(p.dice)) ? 'Roll the dice and type their sum.' : 'Roll the die and type what it shows.';
  const adds = fields.some((f) => f.adds);
  return {
    fields,
    line: `${critical ? 'Critical hit: the boxes already count twice the dice. ' : ''}${type}${adds ? ' The app adds the bonus.' : ''} Then ${adds ? 'it' : 'the app'} works out what the target takes.`,
  };
}

/** One dart's damage as real dice throw it: each part's dice, what they can show together, and the number the app adds (backend services/typedRolls.ts damageThrows). */
export const dartThrows = ({ expression, parts }: CombatDartsRequest['damage']): CombatDamageThrow[] => (parts ?? [{ expression, type: null }]).map((part) => {
  const thrown: CombatDamageThrow = { dice: '', low: 0, high: 0, flat: 0, type: part.type };
  for (const { sign, term } of signedTerms(part.expression) ?? []) {
    const [, count, sides] = /^(\d*)d(\d+)$/.exec(term) ?? [];
    if (!sides) { thrown.flat += sign * (Number(term) || 0); continue; }
    thrown.dice += `${thrown.dice && '+'}${term}`;
    thrown.low += Number(count || 1);
    thrown.high += Number(count || 1) * Number(sides);
  }
  return thrown;
});

/** The boxes of the one roll that counts for every dart. */
export function dartsQuestion(damage: CombatDartsRequest['damage']): { fields: DiceField[]; line: string } {
  const { fields, line } = damageQuestion({ parts: dartThrows(damage) });
  return { fields, line: `One roll counts for every dart. ${line.replace('what the target takes', 'what each target takes')}` };
}

const TypedDice: FC<{ fields: readonly DiceField[]; line: string; done: string; busy?: boolean; onDone: (values: number[]) => void; back?: { word: string; run: () => void } }> = ({ fields, line, done, busy = false, onDone, back }) => {
  const [typed, setTyped] = useState<string[]>(() => fields.map(() => ''));
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, []);
  const values = fields.map(({ low, high }, i) => (/^-?\d{1,3}$/.test(typed[i]) && Number(typed[i]) >= low && Number(typed[i]) <= high ? Number(typed[i]) : null));
  // Said once the number is as long as it can get, so that the 1 of a 12 is not called wrong.
  const wrong = fields.find(({ high }, i) => values[i] === null && typed[i].length >= String(high).length);
  const complete = !busy && values.every((v) => v !== null);
  return (
    <form data-typed-dice="" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (complete) onDone(values as number[]); }}>
      <p role={wrong ? 'alert' : undefined} className={cn('text-sm leading-5', wrong ? 'text-danger-ink' : 'text-ink-muted')}>{wrong ? `${wrong.dice} shows ${wrong.low} to ${wrong.high}.` : line}</p>
      <div className="flex flex-wrap gap-x-6 gap-y-4">
        {fields.map(({ label, dice, adds, type }, i) => (
          <label key={i} className="flex min-w-0 items-center gap-2 text-base text-ink">
            <DieIcon face={dieForExpression(dice) ?? 20} size={24} className="shrink-0" />
            <span className={CAPS}>{label}</span>
            <Input ref={i === 0 ? first : undefined} aria-label={`${label}${type ? ` ${type}` : ''}${adds ? `, ${adds} is added` : ''}`} inputMode="numeric" autoComplete="off" maxLength={3} disabled={busy}
              className={cn(NUMBER_BOX, 'w-16!')} value={typed[i]} onChange={(e) => { const { value } = e.target; setTyped((all) => all.map((t, at) => (at === i ? value.trim() : t))); }} />
            {adds && <span aria-hidden="true" className={cn('font-semibold whitespace-nowrap text-brand-ink', CAPS)}>{adds}</span>}
            {type && <DamageTypeIcon type={type as never} size={18} />}
          </label>
        ))}
      </div>
      <div className="flex gap-2">
        {back && <Button type="button" variant="soft" className="flex-1 basis-0 bg-fill-on!" onClick={back.run}>{back.word}</Button>}
        <Button type="submit" variant="soft-accent" className="flex-1 basis-0" disabled={!complete}>{done}</Button>
      </div>
    </form>
  );
};
export default TypedDice;
