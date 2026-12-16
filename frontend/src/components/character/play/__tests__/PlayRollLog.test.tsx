/**
 * The play page's roll log: every entry is a card. A roll is the dice panel's own dense DiceResult, a sheet line (a cast, an
 * item used) a card built like it with its total, when the text carries one, at the right.
 */

import { it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { PlayRollLog } from '../PlayRollLog';
import { lineText } from '@/utils/logLine';
import type { DiceRolledEvent } from '@/types';
import type { PlayLogEntry } from '../usePlayRolls';

vi.mock('framer-motion', () => ({
  useReducedMotionConfig: () => false,
  motion: new Proxy({}, {
    get: () => ({ children, ...rest }: { children?: unknown }) => {
      const plain = Object.fromEntries(Object.entries(rest).filter(([k]) => !/^(initial|animate|exit|transition)$/.test(k)));
      return createElement('div', plain, children as never);
    },
  }),
}));

const roll: DiceRolledEvent = {
  id: 'r1', userId: 'me', userName: 'Ilse', characterName: 'Tamsin', expression: '1d20+3', result: 17, purpose: 'Initiative', timestamp: new Date().toISOString(),
  breakdown: { expression: '1d20+3', total: 17, formula: '', rolls: [{ type: 'dice', notation: '1d20', sides: 20, count: 1, results: [14] }, { type: 'modifier', value: 3 }] },
} as unknown as DiceRolledEvent;

const entries: PlayLogEntry[] = [
  { key: 'r1', kind: 'roll', roll },
  { key: 'l1', kind: 'line', who: 'Tamsin', text: `Tamsin ${lineText('casts', 'Fireball', '3rd level', '8d6 = 27')}`, timestamp: new Date().toISOString() },
  { key: 'l2', kind: 'line', who: 'Tamsin', text: `Tamsin ${lineText('regains', '5 HP', 'Second Wind')}`, timestamp: new Date().toISOString() },
];

async function open() {
  render(<PlayRollLog entries={entries} userId="me" where="Rolls stay here." />);
  await userEvent.click(screen.getByRole('button', { name: /roll log/i }));
  return within(screen.getByRole('log'));
}

it('draws a roll as the dice panel\'s dense DiceResult in a framed card', async () => {
  const log = await open();
  const card = log.getAllByRole('listitem')[0];
  expect(card.className).toMatch(/border-ink\/12/);
  expect(card.querySelector('[data-dice-card]')).not.toBeNull();
  expect(card).toHaveTextContent('Initiative');
  expect(card).toHaveTextContent('17');
});

it('draws a cast as a card with its total at the right and its expression on its own line', async () => {
  const log = await open();
  const card = log.getAllByRole('listitem')[1];
  expect(card.className).toMatch(/border-ink\/12/);
  expect(card).toHaveTextContent('Tamsin');
  expect(card).toHaveTextContent('casts');
  expect(card.querySelector('b')).toHaveTextContent('Fireball');
  expect(card.querySelector('.row-trail')).toHaveTextContent('27');
  expect(card).toHaveTextContent('8d6');
  expect(card).not.toHaveTextContent('8d6 = 27');
});

it('gives a line without a roll no total', async () => {
  const log = await open();
  const card = log.getAllByRole('listitem')[2];
  expect(card).toHaveTextContent('regains');
  expect(card.querySelector('.row-trail')).toBeNull();
});
