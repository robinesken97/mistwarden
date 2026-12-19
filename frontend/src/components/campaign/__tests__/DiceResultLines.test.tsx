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
  expect(expr.parentElement).toContainElement(text.querySelector('.h-5'));
  expect(expr.parentElement!.previousElementSibling).toBe(text.querySelector('[data-dice-line="what"]'));
  // The old layout a has no second place for it.
  expect(text.querySelectorAll('[data-dice-line="expr"]')).toHaveLength(1);
});

it('puts a gap token between two lines, never a literal', () => {
  const { text } = draw();
  for (const line of [...text.children].slice(1)) expect(line.className).toMatch(/mt-\(--row-l2\)|row-line/);
  expect(text.innerHTML).not.toMatch(/mt-u8|font-mono text-xs/);
});

/** What a reader sees of an element: its text without the parts laid in unseen (aria-hidden, OnLine's widest box). */
const seen = (el: Element) => {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((part) => part.remove());
  return copy.textContent;
};

it('draws a line per type over the total when a roll has more than one, each sum on the total\'s line with its symbol in the slot', () => {
  const { right } = draw({ damageByType: TWO });
  const lines = [...right.querySelectorAll('[data-dice-type]')];
  expect(lines.map(seen)).toEqual(['Piercing17', 'Radiant3']);
  // Round 13d: OnLine, the symbol in the slot left of the figure box, the sum in the total's box (the list's widest total laid in it unseen, r14a).
  expect(lines.every((el) => el.querySelector('[aria-hidden="true"] svg') && el.querySelector('.grid-cols-\\(--on-line\\)'))).toBe(true);
  expect(lines.every((el) => el.querySelector('.invisible .after\\:content-\\(--roll-widest\\)'))).toBe(true);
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
  expect(terms.map((t) => t.textContent)).toEqual(['2d8Piercing', '1d6Radiant']);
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

it('centres every entry\'s numbers on one line: one figure box for the list, flush on the right line, the symbol\'s slot left of it', () => {
  // Every distinct total of the list, a line each, laid in the one figure box unseen: the box is as wide as the widest by its advance.
  expect(rollColumns([{ ...hit, result: 140 }, { ...hit, id: 'h2', result: 9 }, { ...hit, id: 'h3', result: 140 }])).toEqual({ '--roll-widest': '"140\\A 9"' });
  expect(rollColumns([{ ...hit, result: 11 }], ['28'])).toEqual({ '--roll-widest': '"11\\A 28"' });
  expect(rollColumns([])).toEqual({});
  // Two tracks (slot, box) and no mirrored slot: the box ends on the column's right edge, on every line of the column.
  const lines = [...draw().right.querySelectorAll<HTMLElement>('.grid-cols-\\(--on-line\\)')];
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.every((l) => l.style.getPropertyValue('--on-line') === 'minmax(1.375rem,1fr) auto')).toBe(true);
  expect(lines.every((l) => l.children.length === 2)).toBe(true);
  expect(draw().right.innerHTML).toMatch(/after:content-\(--roll-widest\)/);
  expect(draw().right.innerHTML).toMatch(/text-center/);
});

it('shows no empty bonus and no formula for an automatic failure', () => {
  const { card } = draw({ roll: { ...hit, expression: '1d20+0', result: 0, kind: 'save', label: 'Strength', purpose: 'Strength Save (Automatic failure: Paralyzed)', breakdown: { expression: '1d20+0', formula: '', total: 0, rolls: [] } } });
  expect(card.querySelector('[data-dice-line="expr"]')).toBeNull();
  expect(card).not.toHaveTextContent('+ 0');
  expect(card).toHaveTextContent('Automatic failure');
});

it('folds a roll of more than twelve dice to "[die] N dice" and a chevron that opens the boxes (r14a, B4)', async () => {
  const many = (n: number): DiceRolledEvent => ({ ...hit, expression: `${n}d6`, result: n * 3, breakdown: { expression: `${n}d6`, formula: '', total: n * 3, rolls: [{ type: 'dice', notation: `${n}d6`, count: n, sides: 6, results: Array(n).fill(3), total: n * 3 }] } });
  const { text } = draw({ roll: many(40) });
  const fold = text.querySelector('[data-dice-fold]');
  expect(fold).toHaveTextContent('40 dice');
  expect(fold!.querySelectorAll('svg').length).toBe(2);
  expect(text.querySelectorAll('.rounded-md.font-mono')).toHaveLength(0);
  const { fireEvent, screen } = await import('@testing-library/react');
  fireEvent.click(screen.getByRole('button', { name: 'Show the dice' }));
  expect(text.querySelectorAll('.rounded-md.font-mono')).toHaveLength(40);
  // Twelve stay open.
  expect(draw({ roll: many(12) }).text.querySelector('[data-dice-fold]')).toBeNull();
});
