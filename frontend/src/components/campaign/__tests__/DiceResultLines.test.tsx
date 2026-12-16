/**
 * What the Dice log's entry draws beside the lines of the old layout (O3, decided 16.12.): the formula after the dice on
 * their line with the damage type's symbol behind each dice term it belongs to, the types in the right column (centred on
 * one line down the log), and the one gap token between every two lines.
 */

import { it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { createElement } from 'react';
import DiceResult, { rollColumns } from '../DiceResult';
import type { DiceRolledEvent } from '@/types';
import type { HitPart } from '@/utils/rules/effects';
import { withDamageParts, type DamageRollPart } from '@/utils/rules/effects/damageParts';
import { rollDice } from '@/utils/dice-parser';

vi.mock('framer-motion', () => ({
  useReducedMotionConfig: () => false,
  motion: new Proxy({}, {
    get: () => ({ children, ...rest }: { children?: unknown }) => {
      const plain = Object.fromEntries(Object.entries(rest).filter(([k]) => !/^(initial|animate|exit|transition)$/.test(k)));
      return createElement('div', plain, children as never);
    },
  }),
}));

const hit: DiceRolledEvent = {
  id: 'h1', userId: 'u1', userName: 'Brann', characterName: 'Brann', expression: '2d8+4+1d6', result: 20, kind: 'damage',
  label: "Longbow (piercing, radiant, Hunter's Mark +1d6)", purpose: "Longbow Damage (piercing, radiant, Hunter's Mark +1d6)",
  timestamp: '2026-10-31T23:12:00Z', secret: false,
  breakdown: {
    expression: '2d8+4+1d6', formula: '', total: 20,
    rolls: [
      { type: 'dice', notation: '2d8', count: 2, sides: 8, results: [6, 7], total: 13 },
      { type: 'dice', notation: '1d6', count: 1, sides: 6, results: [3], total: 3 },
      { type: 'modifier', value: 4 },
    ],
  },
};
const TWO: HitPart[] = [{ amount: 17, type: 'piercing' }, { amount: 3, type: 'radiant' }];

function draw(props: Partial<Parameters<typeof DiceResult>[0]> = {}) {
  const view = render(<DiceResult roll={hit} isCurrentUser dense {...props} />);
  const card = view.container.firstElementChild as HTMLElement;
  return { card, text: card.querySelector('.row-text') as HTMLElement, right: card.querySelector('[data-dice-right]') as HTMLElement };
}

/** A damage roll as the table stores it: the real parser with the dice shown, with its typed parts. */
function stored(parts: Array<[string, DamageRollPart['type']]>, shown: number[][], over: Partial<DiceRolledEvent> = {}): DiceRolledEvent {
  const expression = parts.map(([e]) => e).join('+');
  const sides = [...expression.matchAll(/\d*d(\d+)/g)].map((m) => Number(m[1]));
  const queue = shown.flatMap((results, j) => results.map((value) => [value, sides[j]]));
  let at = 0;
  const breakdown = withDamageParts(rollDice(expression, () => { const [value, faces] = queue[at++]; return (value - 0.5) / faces; }), parts.map(([e, type]) => ({ expression: e, type })));
  return { ...hit, expression, result: breakdown.total, breakdown, ...over } as DiceRolledEvent;
}

it('puts the formula after the dice on their line, in the one readable form', () => {
  const { text } = draw();
  const expr = text.querySelector('[data-dice-line="expr"]') as HTMLElement;
  expect(expr).toHaveTextContent('2d8 + 1d6 + 4');
  const line = expr.closest('.log-dice-line') as HTMLElement;
  expect(line).toContainElement(text.querySelector('.h-5'));
  expect(line.previousElementSibling).toBe(text.querySelector('[data-dice-line="what"]'));
  // The old layout a has no second place for it.
  expect(text.querySelectorAll('[data-dice-line="expr"]')).toHaveLength(1);
});

it('puts a gap token between two lines, never a literal', () => {
  const { text } = draw();
  for (const line of [...text.children].slice(1)) expect(line.className).toMatch(/mt-\(--row-l2\)|row-line|log-dice-line/);
  expect(text.innerHTML).not.toMatch(/mt-u8|font-mono text-xs/);
});

it('draws a line per type over the total when a roll has more than one, symbol and sum, every sum centred where the total is', () => {
  const { right } = draw({ damageByType: TWO });
  const lines = [...right.querySelectorAll('[data-dice-type]')];
  expect(lines.map((el) => el.textContent)).toEqual(['Piercing17', 'Radiant3']);
  expect(lines.every((el) => el.querySelector('svg') && /justify-center/.test(el.className))).toBe(true);
  expect(right.lastElementChild).toHaveTextContent('= 20');
  // The symbol is no tab stop and carries no tooltip of its own: its name is text for a screen reader.
  expect(right.querySelector('[tabindex], [aria-label]')).toBeNull();
  expect(right.querySelectorAll('.sr-only')).toHaveLength(3);
  // The total has its symbol too, the plain dice, in the same slot (aria-hidden, no words).
  expect(right.lastElementChild!.querySelector('svg')).not.toBeNull();
  expect(right.querySelectorAll('svg')).toHaveLength(3);
  expect([...right.querySelectorAll('svg')].every((svg) => svg.closest('[aria-hidden="true"]'))).toBe(true);
});

it('puts the one type\'s symbol beside the total, which stays centred, and nothing beside a roll without a split', () => {
  const one = draw({ damageByType: [{ amount: 20, type: 'piercing' }] }).right;
  expect(one.querySelectorAll('[data-dice-type]')).toHaveLength(1);
  expect(one.querySelectorAll('svg')).toHaveLength(1);
  expect(one.querySelector('[data-dice-type]')).toHaveTextContent('Piercing= 20');
  // A total of no split has the plain dice symbol in the slot, never a damage type's.
  expect(draw().right.querySelectorAll('svg')).toHaveLength(1);
  expect(draw().right.querySelector('[data-dice-type]')).toBeNull();
  // A sum of no type shows its number and no symbol; one part of no type is the total alone.
  const mixed = draw({ damageByType: [{ amount: 8, type: null }, { amount: 2, type: 'radiant' }] }).right;
  expect(mixed.querySelectorAll('svg')).toHaveLength(3);
  expect(mixed.querySelectorAll('[data-dice-type]')).toHaveLength(1);
  expect(draw({ damageByType: [{ amount: 20, type: null }] }).right.querySelectorAll('svg')).toHaveLength(1);
});

it('names the kind where the right column shows the types, and keeps the types in the label line where it does not', () => {
  expect(draw({ damageByType: TWO }).text.querySelector('[data-dice-line="what"]')).toHaveTextContent('Damage Longbow');
  expect(draw({ damageByType: TWO }).text.querySelector('[data-dice-line="what"] svg')).toBeNull();
  // Types the roll could not be split by (damageByType null): nothing else shows them.
  expect(draw({ damageByType: null }).text.querySelector('[data-dice-line="what"]')).toHaveTextContent('Piercing Radiant Longbow');
});

it('puts the symbol of the term\'s own type directly behind each dice term, and none behind a flat part', () => {
  const roll = stored([['2d8+4', 'piercing'], ['1d6', 'radiant']], [[6, 7], [3]]);
  const { text } = draw({ roll, damageByType: TWO });
  const expr = text.querySelector('[data-dice-line="expr"]') as HTMLElement;
  expect(expr).toHaveTextContent('2d8Piercing + 1d6Radiant + 4');
  const terms = [...expr.children] as HTMLElement[];
  expect(terms.map((t) => t.textContent)).toEqual(['2d8Piercing', '+ 1d6Radiant']);
  expect(terms.every((t) => t.querySelectorAll('svg').length === 2)).toBe(true);
  expect(expr.querySelector('[tabindex], [aria-label]')).toBeNull();
});

it('shows no symbol where the roll does not say which term is of which type', () => {
  // No parts and no type in the purpose (an older roll): the formula alone.
  const old = { ...hit, purpose: 'Longbow Damage', label: 'Longbow' };
  expect(draw({ roll: old }).text.querySelector('[data-dice-line="expr"] svg + svg')).toBeNull();
  // A roll whose parts name a type for the terms of one part only: the other term has none.
  const some = stored([['1d8+2', null], ['1d4', 'radiant']], [[6], [2]]);
  expect(draw({ roll: some }).text.querySelector('[data-dice-line="expr"]')).toHaveTextContent('1d8 + 1d4Radiant + 2');
});

it('stands every symbol on one line and centres every number on one line: one column width for the list', () => {
  const style = rollColumns([hit, { ...hit, id: 'h2', result: 140 }]);
  expect(style).toEqual({ '--roll-total': '3ch', '--roll-slot': 1 });
  expect(rollColumns([stored([['2d8+4', 'piercing'], ['1d6', 'radiant']], [[6, 7], [3]])])).toEqual({ '--roll-total': '2ch', '--roll-slot': 1 });
  expect(draw().right.firstElementChild!.className).toMatch(/min-w-\[calc\(var\(--roll-total/);
  expect(draw().right.innerHTML).toMatch(/justify-center/);
});

it('shows no empty bonus and no formula for an automatic failure', () => {
  const { card } = draw({ roll: { ...hit, expression: '1d20+0', result: 0, kind: 'save', label: 'Strength', purpose: 'Strength Save (Automatic failure: Paralyzed)', breakdown: { expression: '1d20+0', formula: '', total: 0, rolls: [] } } });
  expect(card.querySelector('[data-dice-line="expr"]')).toBeNull();
  expect(card).not.toHaveTextContent('+ 0');
  expect(card).toHaveTextContent('Automatic failure');
});

it('in the turn look starts with the kind and label: name and time for screen readers only, the Secret pill behind the label', () => {
  const { text } = draw({ nameInTurnLine: true, roll: { ...hit, characterName: 'Brann', secret: true } });
  const name = text.querySelector('[data-dice-line="name"]') as HTMLElement;
  expect(name).toHaveClass('sr-only');
  expect(name).toHaveTextContent(/^Brann/);
  const what = text.querySelector('[data-dice-line="what"]') as HTMLElement;
  expect(text.firstElementChild).toBe(name);
  expect(what).toHaveTextContent('Secret');
  expect(what.className).not.toContain('mt-');
});

it('joins "Critical" to the outcome of an attack alone, and only where the two agree', () => {
  const d20 = (kind: 'attack' | 'save', face: number, text: string, good: boolean): DiceRolledEvent => ({
    ...hit, id: `${kind}${face}${text}`, kind, label: 'Longbow', purpose: 'Longbow', expression: '1d20', result: face,
    breakdown: { expression: '1d20', formula: '', total: face, rolls: [{ type: 'dice', notation: '1d20', count: 1, sides: 20, results: [face], total: face }] },
    aim: { versus: 'AC 13', outcome: { text, good } },
  });
  const outcome = (roll: DiceRolledEvent) => draw({ roll }).right.querySelector('[data-dice-outcome=beside]')!.textContent;
  expect(outcome(d20('attack', 20, 'Hit', true))).toBe('CriticalHit');
  expect(outcome(d20('attack', 1, 'Miss', false))).toBe('CriticalMiss');
  expect(outcome(d20('attack', 1, 'Hit', true))).toBe('Hit');
  expect(outcome(d20('save', 1, 'Fail', false))).toBe('Fail');
});

it('keeps the sign of a formula with the term after it', () => {
  const expr = draw().text.querySelector('[data-dice-line="expr"]') as HTMLElement;
  expect(expr.textContent).toBe('2d8 + 1d6 +\u00a04');
  expect([...expr.querySelectorAll('.whitespace-nowrap')].map((el) => el.textContent)).toEqual(['2d8', '+ 1d6']);
});
