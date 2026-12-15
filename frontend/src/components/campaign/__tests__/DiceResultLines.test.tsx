/**
 * What the Dice log's entry draws beside the lines of the old layout (Robin 15.12., O3): the formula in its two places
 * (layout a: its own line above the dice, b: after the dice on their line), the damage types in the right column, and the
 * one gap token between every two lines.
 */

import { it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { createElement } from 'react';
import DiceResult, { DiceLogDev, type DamageSum, type DiceLogLayout } from '../DiceResult';
import type { DiceRolledEvent } from '@/types';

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
const TWO: DamageSum[] = [{ amount: 17, type: 'piercing' }, { amount: 3, type: 'radiant' }];

function draw(layout: DiceLogLayout, props: Partial<Parameters<typeof DiceResult>[0]> = {}) {
  const view = render(
    <DiceLogDev.Provider value={{ layout, sums: {} }}>
      <DiceResult roll={hit} isCurrentUser dense {...props} />
    </DiceLogDev.Provider>,
  );
  const card = view.container.firstElementChild as HTMLElement;
  return { card, text: card.querySelector('.row-text') as HTMLElement, right: card.querySelector('[data-dice-right]') as HTMLElement };
}

it('layout a: the formula is the line over the dice, in the one readable form', () => {
  const { text } = draw('a');
  const lines = [...text.children] as HTMLElement[];
  const at = lines.findIndex((el) => el.getAttribute('data-dice-line') === 'expr');
  expect(lines[at]).toHaveTextContent('2d8 + 1d6 + 4');
  expect(lines[at + 1].querySelector('.h-6')).not.toBeNull();
});

it('layout b: the formula follows the dice on their line', () => {
  const { text } = draw('b');
  const expr = text.querySelector('[data-dice-line="expr"]') as HTMLElement;
  expect(expr).toHaveTextContent('2d8 + 1d6 + 4');
  expect(expr.parentElement).toContainElement(text.querySelector('.h-6'));
  expect(expr.parentElement!.previousElementSibling).toBe(text.querySelector('[data-dice-line="what"]'));
});

it('puts a gap token between two lines, never a literal', () => {
  const { text } = draw('a');
  for (const line of [...text.children].slice(1)) expect(line.className).toMatch(/mt-\(--row-l2\)|row-line/);
  expect(text.innerHTML).not.toMatch(/mt-u8|font-mono text-xs/);
});

it('draws a line per type over the total when a roll has more than one, symbol and sum, one column wide', () => {
  const { right } = draw('a', { damageByType: TWO });
  const lines = [...right.querySelectorAll('[data-dice-type]')];
  expect(lines.map((el) => el.textContent)).toEqual(['17', '3']);
  expect(lines.map((el) => el.querySelector('svg')?.getAttribute('aria-label'))).toEqual(['Piercing', 'Radiant']);
  expect(right.lastElementChild!.lastElementChild).toHaveTextContent('= 20');
});

it('puts the one type\'s symbol beside the total, and nothing beside a roll without a split', () => {
  const one = draw('a', { damageByType: [{ amount: 20, type: 'piercing' }] }).right;
  expect(one.querySelectorAll('[data-dice-type]')).toHaveLength(1);
  expect(one.querySelector('svg')?.getAttribute('aria-label')).toBe('Piercing');
  const none = draw('a').right;
  expect(none.querySelector('svg')).toBeNull();
  expect(none.firstElementChild).toHaveTextContent('= 20');
});

it('layout b names the kind where the right column shows the types, and layout a keeps the types in the label line', () => {
  const b = draw('b', { damageByType: TWO });
  expect(b.text.querySelector('[data-dice-line="what"]')).toHaveTextContent('Damage Longbow');
  expect(b.text.querySelector('[data-dice-line="what"] svg')).toBeNull();
  const a = draw('a', { damageByType: TWO });
  expect(a.text.querySelector('[data-dice-line="what"]')).toHaveTextContent('Piercing Radiant Longbow');
  // Without sums, layout b keeps the types in the line: nothing else shows them.
  expect(draw('b').text.querySelector('[data-dice-line="what"]')).toHaveTextContent('Piercing Radiant Longbow');
});

it('shows no empty bonus and no formula for an automatic failure', () => {
  const { card } = draw('a', { roll: { ...hit, expression: '1d20+0', result: 0, kind: 'save', label: 'Strength', purpose: 'Strength Save (Automatic failure: Paralyzed)', breakdown: { expression: '1d20+0', formula: '', total: 0, rolls: [] } } });
  expect(card.querySelector('[data-dice-line="expr"]')).toBeNull();
  expect(card).not.toHaveTextContent('+ 0');
  expect(card).toHaveTextContent('Automatic failure');
});
