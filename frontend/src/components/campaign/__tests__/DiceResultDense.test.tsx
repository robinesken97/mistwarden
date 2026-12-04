/**
 * A roll in the Dice log is a card: a left edge in the kind's colour, line 1
 * whose it is (with the Secret pill), line 2 the kind word, the label and an
 * Advantage/Disadvantage pill, line 3 the dice as chips with the modifier and
 * the expression (its own line above the dice, not on a phone); a right column as wide as its widest line with the time, the total and a
 * critical's text. A GM's copy of a roll for a token kept from the table
 * names the token, marked hidden.
 */

import { it, expect, vi } from 'vitest';
import { render, within } from '@testing-library/react';
import { createElement } from 'react';
import DiceResult from '../DiceResult';
import { LayoutProvider } from '@/contexts/LayoutContext';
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

const NOW = new Date('2026-10-31T23:20:00Z');

const roll = (over: Partial<DiceRolledEvent> = {}): DiceRolledEvent => ({
  id: 'r1',
  userId: 'u1',
  userName: 'Aria Fenwick',
  characterName: "Aria's Sellsword",
  expression: '1d20+5',
  result: 18,
  purpose: 'Longsword attack',
  timestamp: '2026-10-31T23:12:00Z',
  secret: false,
  breakdown: {
    expression: '1d20+5',
    formula: '13 + 5',
    total: 18,
    rolls: [
      { type: 'dice', notation: '1d20', count: 1, sides: 20, results: [13], kept: [13], total: 13 },
      { type: 'modifier', value: 5 },
    ],
  },
  ...over,
});

const advantage = (faces: [number, number], kept: number): DiceRolledEvent => roll({
  characterName: null,
  expression: '2d20kh1',
  result: kept,
  purpose: 'Perception (Advantage)',
  breakdown: {
    expression: '2d20kh1',
    formula: String(kept),
    total: kept,
    rolls: [{ type: 'dice', notation: '2d20kh1', count: 2, sides: 20, results: faces, kept: [kept], total: kept }],
  },
});

/** Drawn at NOW, so the time reads the same in every run. */
function at<T>(draw: () => T): T {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  try {
    return draw();
  } finally {
    vi.useRealTimers();
  }
}

function renderDense(r: DiceRolledEvent, isCurrentUser = true, rollerIsGM = false, compact = false) {
  const view = at(() => render(
    <LayoutProvider compact={compact}>
      <DiceResult roll={r} isCurrentUser={isCurrentUser} rollerIsGM={rollerIsGM} dense />
    </LayoutProvider>
  ));
  return view.container.firstElementChild as HTMLElement;
}

/** The card's parts: the left column's three lines and the right column (time, total, crit). */
function parts(entry: HTMLElement) {
  const [left, right] = [...entry.children] as HTMLElement[];
  const line = (n: string) => left.querySelector(`[data-dice-line="${n}"]`) as HTMLElement;
  const [name, what, expr] = [line('name'), line('what'), line('expr')];
  const dice = left.lastElementChild as HTMLElement;
  const [time, total, crit] = [...right.children] as HTMLElement[];
  return { name, what, expr, dice, right, time, total, crit };
}

it('edges the card in the kind colour and names the kind, label and time', () => {
  const entry = renderDense(roll({ kind: 'attack', label: 'Longsword' }));
  expect(entry.className).toContain('border-l-warning-ink');
  const { name, what, time, total, right } = parts(entry);
  expect(name).toHaveTextContent("Aria's Sellsword");
  expect(what).toHaveTextContent('Attack Longsword');
  expect(within(what).getByText('Attack').className).toContain('text-warning-ink');
  expect(time).toHaveTextContent('8m ago');
  expect(total).toHaveTextContent('18');
  expect(right.className).toContain('items-center');
});

it('keeps a neutral edge for initiative, hit dice and free rolls', () => {
  for (const r of [roll({ kind: 'initiative', label: 'Goblin' }), roll({ purpose: null }), roll({ kind: 'hitdie', label: 'Fighter' })]) {
    expect(renderDense(r).className).toContain('border-l-ink-muted/40');
  }
  expect(parts(renderDense(roll({ purpose: 'Free roll' }))).what).toHaveTextContent('Roll Free roll');
});

it('reads an old row\'s kind and label off its purpose', () => {
  const { what } = parts(renderDense(roll({ purpose: 'Dexterity Saving Throw' })));
  expect(what).toHaveTextContent('Save Dexterity');
});

it('shows both d20s of an advantage roll, the dropped one struck, with the mode pill and 1d20 as the expression', () => {
  const entry = renderDense(advantage([17, 6], 17));
  const { what, expr, dice } = parts(entry);
  expect(within(what).getByText('Advantage').className).toContain('text-success-ink');
  const [kept, dropped] = [...dice.children] as HTMLElement[];
  expect(kept).toHaveTextContent('17');
  expect(kept.className).toContain('border-success');
  expect(dropped).toHaveTextContent('6 dropped');
  expect(dropped.className).toContain('line-through');
  expect(dropped.className).not.toContain('opacity');
  expect(expr).toHaveTextContent('1d20');
  expect(expr).not.toHaveTextContent('kh');
});

it('puts a critical\'s text under the total, on two lines, by kind', () => {
  const hit = renderDense({ ...advantage([20, 9], 20), kind: 'attack', label: 'Longsword' });
  expect(parts(hit).crit.textContent).toBe('Critical\nHit!');
  expect(parts(hit).crit.className).toContain('text-success-ink');
  expect(parts(renderDense(advantage([20, 9], 20))).crit.textContent).toBe('Critical\nSuccess!');
  const miss = renderDense(advantage([1, 9], 1));
  expect(parts(miss).crit.textContent).toBe('Critical\nMiss!');
  expect(parts(miss).crit.className).toContain('text-danger-ink');
  expect(parts(renderDense({ ...advantage([20, 9], 20), kind: 'damage' })).crit).toBeUndefined();
});

it('marks a secret roll with the Secret pill, yours or one the GM is shown', () => {
  const mine = renderDense(roll({ secret: true, characterName: null, purpose: 'Stealth' }));
  const badge = within(parts(mine).name).getByText('Secret').closest('[title]') as HTMLElement;
  expect(badge).toHaveAttribute('title', 'Hidden from the other players — your GM can still see it');
  const theirs = renderDense(roll({ secret: true }), false, false);
  expect(within(parts(theirs).name).getByText('Secret').closest('[title]')).toHaveTextContent('Secret (GM view)');
});

it("names a GM's roll for a token kept from the table by the token, the suffix muted", () => {
  const { name } = parts(renderDense(roll({ characterName: 'Unknown creature', realName: 'Captain Imelda Sorrowgate', secret: true }), false, true));
  expect(name).toHaveTextContent('Captain Imelda Sorrowgate (hidden)');
  expect(name).not.toHaveTextContent('Unknown creature');
  expect(within(name).getByText('(hidden)', { exact: false }).className).toContain('text-ink-muted');
});

it("shows the placeholder where the roll has no real name, as a player's copy never has", () => {
  const { name } = parts(renderDense(roll({ characterName: 'Unknown creature' }), false, true));
  expect(name).toHaveTextContent('Unknown creature');
  expect(name).not.toHaveTextContent('(hidden)');
});

it('writes the expression on its own line, then each die as a chip, the modifier only on a phone', () => {
  const { expr, dice } = parts(renderDense(roll({
    expression: '1d8+1d6-2', result: 7, kind: 'damage', label: 'Longsword',
    breakdown: {
      expression: '1d8+1d6-2', formula: '5 + 4 - 2', total: 7,
      rolls: [
        { type: 'dice', notation: '1d8', count: 1, sides: 8, results: [5], kept: [5], total: 5 },
        { type: 'dice', notation: '1d6', count: 1, sides: 6, results: [4], kept: [4], total: 4 },
        { type: 'modifier', value: 2 },
      ],
    },
  })));
  expect(expr).toHaveTextContent('1d8+1d6-2');
  expect([...dice.children].map((c) => c.textContent)).toEqual(['5', '4']);
});

it('uses the compact padding and smaller chips on the compact layout, without the expression', () => {
  const entry = renderDense(roll(), true, false, true);
  expect(entry.className).toContain('p-u8');
  expect((parts(entry).dice.firstElementChild as HTMLElement).className).toContain('h-6');
  expect(parts(entry).expr).toBeNull();
  expect(parts(entry).dice).toHaveTextContent('+ 5');
  expect(parts(renderDense(roll())).dice).not.toHaveTextContent('+');
  expect(entry).not.toHaveTextContent('1d20+5');
  expect(renderDense(roll()).className).toContain('p-u12');
});

it('still shows the total of a roll stored without its dice', () => {
  const entry = renderDense(roll({ breakdown: {} as DiceRolledEvent['breakdown'] }));
  expect(parts(entry).total).toHaveTextContent('18');
  expect(parts(entry).expr).toHaveTextContent('1d20+5');
});
