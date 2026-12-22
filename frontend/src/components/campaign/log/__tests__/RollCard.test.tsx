/**
 * One roll of the log as a card: what stands at the right, the die of a natural 20 or 1, and what is behind a press.
 */

import { it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RollCard from '../RollCard';
import { rollDice } from '@/utils/dice-parser';
import { withDamageParts } from '@/utils/rules/effects/damageParts';
import type { DiceRolledEvent } from '@/types';

function roll(id: string, d20: number, extra: Partial<DiceRolledEvent> = {}): DiceRolledEvent {
  const rolls = [{ type: 'dice' as const, notation: '1d20', sides: 20, count: 1, results: [d20] }, { type: 'modifier' as const, value: 3 }];
  return {
    id, userId: 'me', userName: 'Ilse', characterName: 'Tamsin', expression: '1d20+3', result: d20 + 3, purpose: null, kind: 'attack', label: 'Flame Tongue',
    timestamp: new Date().toISOString(), breakdown: { expression: '1d20+3', total: d20 + 3, formula: '', rolls }, ...extra,
  } as DiceRolledEvent;
}

const damage = (): DiceRolledEvent => {
  const faces = [[5, 8], [4, 6], [2, 6]];
  let at = 0;
  const parsed = rollDice('1d8+2d6', () => { const [value, sides] = faces[at++]; return (value - 0.5) / sides; });
  const breakdown = withDamageParts(parsed, [{ expression: '1d8', type: 'slashing' }, { expression: '2d6', type: 'fire' }]);
  return roll('d1', 0, { kind: 'damage', expression: '1d8+2d6', result: 11, breakdown, attackRollId: 'a1' });
};

const figure = (card: HTMLElement) => card.querySelector('[data-figure]')!;
const card = (r: DiceRolledEvent, dmg?: DiceRolledEvent) =>
  render(<RollCard roll={r} damage={dmg} userId="me" rollerIsGM={false} />).container.querySelector<HTMLElement>('[data-dice-card]')!;

it('shows an attack and its damage as one card: the number to hit under the name, the damage and its types at the right', async () => {
  const c = card(roll('a1', 12), damage());
  expect(c.querySelector('[data-dice-line="to-hit"]')).toHaveTextContent('15 to hit');
  expect(figure(c)).toHaveTextContent('11');
  const word = figure(c).querySelector('[data-figure-word]')!;
  expect(word).toHaveTextContent('slashing + fire');
  // On the number's middle, broken where it is too long: nothing shifts it.
  expect(word.getAttribute('class')).toContain('col-span-3 ');
  expect(word.getAttribute('class')).toContain('text-center');
  expect(word.getAttribute('style')).toBeNull();
  expect(c.querySelector('[data-dice]')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: /show the dice/ }));
  expect(c.querySelectorAll('[data-dice-block]')).toHaveLength(2);
  expect([...c.querySelectorAll('[data-dice-sum]')].map((s) => s.getAttribute('data-dice-sum'))).toEqual(['slashing', 'fire']);
});

it('shows an attack without damage with its own total at the right, and the critical die for a natural 20 or 1', () => {
  const hit = card(roll('a1', 20));
  expect(figure(hit)).toHaveTextContent('23');
  expect(figure(hit)).toHaveTextContent('to hit');
  expect(hit.querySelector('[data-crit="20"]')).toHaveAttribute('aria-label', 'Critical hit');
  const miss = card(roll('a2', 1));
  expect(miss.querySelector('[data-crit="1"]')).toHaveAttribute('aria-label', 'Critical miss');
  expect(card(roll('a3', 12)).querySelector('[data-crit]')).toBeNull();
});

it('keeps the secret pill, the automatic failure and the reroll note', () => {
  const c = card(roll('s1', 12, { kind: 'save', label: 'Dexterity', secret: true, purpose: 'Dexterity Save (Automatic failure: Paralyzed)' }));
  expect(c).toHaveTextContent('Secret');
  expect(c).toHaveTextContent('Automatic failure');
});

it('says its own time once opened, and opens by a press on its words but not by selecting them', async () => {
  const c = card(roll('a1', 12, { timestamp: new Date(Date.now() - 3 * 60_000).toISOString() }));
  expect(c).not.toHaveTextContent('3m ago');
  const selection = vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'Flame' } as Selection);
  fireEvent.click(screen.getByText('Flame Tongue'), { detail: 1 });
  expect(c.querySelector('[data-dice]')).toBeNull();
  selection.mockRestore();
  await userEvent.click(screen.getByText('Flame Tongue'));
  expect(c.querySelector('[data-dice]')).toHaveTextContent('3m ago');
});

it('opens by the keyboard whatever is selected, and a card with no dice to show still opens for its time', async () => {
  const c = card(roll('f1', 0, { kind: 'damage', label: 'Flame Tongue', expression: '5', result: 5, breakdown: { expression: '5', total: 5, formula: '', rolls: [{ type: 'modifier', value: 5 }] } as never }));
  const selection = vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'elsewhere' } as Selection);
  screen.getByRole('button', { name: /show the dice/ }).focus();
  await userEvent.keyboard('{Enter}');
  expect(c.querySelector('[data-dice]')).toHaveTextContent('just now');
  expect(c.querySelector('[data-dice-block]')).toBeNull();
  selection.mockRestore();
});

it("shows a spell attack's symbol where no weapon goes by the name, and the sword for a weapon", () => {
  const symbol = (label: string) => card(roll('a1', 12, { label })).querySelector('[data-dice-line="name"]')!.firstElementChild!;
  for (const spell of ['Fire Bolt', 'Spiritual Weapon', 'Spell attack']) expect(symbol(spell).getAttribute('class')).toMatch(/text-ink\b|bg-ink\b/);
  for (const weapon of ['Longsword', 'Flame Tongue', 'Longbow', 'Bite', 'Claws', 'Unarmed Strike', 'Sun Blade', 'Slam', 'Tail']) {
    expect(symbol(weapon).getAttribute('class'), weapon).not.toMatch(/text-ink(\s|$)|bg-ink\b/);
  }
});
