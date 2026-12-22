/**
 * The log as a list: what stays in place when an entry drops off or a damage roll arrives, and whose picture stands in a head's ring.
 */

import { it, expect } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RollLogList from '../RollLogList';
import type { LogSource } from '../model';
import { useGameStore } from '@/stores/gameStore';
import type { DiceRolledEvent, Token } from '@/types';

const item = (n: number, over: Partial<DiceRolledEvent> = {}): LogSource => ({
  kind: 'roll',
  key: `r${n}`,
  roll: {
    id: `r${n}`, userId: 'u1', userName: 'Robin', characterName: 'Maren', expression: '1d20', result: 12, purpose: null,
    breakdown: { formula: '1d20', rolls: [], total: 12 }, timestamp: new Date(Date.UTC(2026, 11, 22, 20, n)).toISOString(), ...over,
  } as DiceRolledEvent,
});

const list = (items: LogSource[], pictures?: Record<string, string>) =>
  <RollLogList items={items} userId="u1" isGmRoller={() => false} events={{ columns: { totals: [], digits: 1 } as never }} pictures={pictures} />;

const cards = (c: HTMLElement) => [...c.querySelectorAll('[data-dice-card]')];

it('keeps the cards that stay as they are when the oldest entry drops off and a new one arrives', () => {
  // Heads and rounds that hang on the first entry: two people, two rounds.
  const items = Array.from({ length: 51 }, (_, n) => item(n, {
    characterName: n % 20 < 10 ? 'Maren' : 'Kestrel',
    ...(n < 30 && { fight: { round: n < 15 ? 1 : 2, turn: null } }),
  }));
  const { container, rerender } = render(list(items.slice(0, 50)));
  const before = cards(container);
  const head = container.querySelector('[data-log-head]');
  rerender(list(items.slice(1)));
  const after = cards(container);
  expect(after).toHaveLength(50);
  after.slice(0, 49).forEach((node, i) => expect(node).toBe(before[i + 1]));
  expect(container.querySelector('[data-log-head]')).toBe(head);
});

it('keeps the heads that stay when the whole first group drops off, and when rows move within their minutes', () => {
  const items = [item(1), item(2, { characterName: 'Kestrel' }), item(3, { characterName: 'Kestrel' }), item(9), item(16)];
  const { container, rerender } = render(list(items));
  const heads = () => [...container.querySelectorAll('[data-log-head]')];
  const before = heads();
  expect(before).toHaveLength(4);
  rerender(list(items.slice(1)));
  expect(heads()).toHaveLength(3);
  heads().forEach((node, i) => expect(node).toBe(before[i + 1]));
  rerender(list(items.slice(2)));
  heads().forEach((node, i) => expect(node).toBe(before[i + 1]));
});

it("tells a sheet line's time on the line", async () => {
  const { container } = render(list([{ kind: 'line', key: 'l', text: 'Maren casts Bless', timestamp: new Date().toISOString(), who: 'Maren' }]));
  await userEvent.click(container.querySelector('[data-line-what]')!);
  expect(screen.getByRole('tooltip')).toHaveTextContent('just now');
});

it('finds the ring of a creature players are not named to by the name it is logged under', () => {
  const token = { id: 't7', name: '', imageUrl: '/mask.png', type: 'npc', disposition: 'hostile', characterId: null } as Token;
  act(() => useGameStore.setState({ tokens: { t7: token } }));
  const { container } = render(list([item(1, { characterName: 'Unknown creature', fight: { round: 1, turn: null, tokenId: 't7' } })]));
  expect(container.querySelector('[data-log-head] img')).toHaveAttribute('src', '/mask.png');
  act(() => useGameStore.setState({ tokens: {} }));
});

it('is a list for a screen reader, and a damage roll brings the number as a new node', () => {
  const attack = item(1, { kind: 'attack', label: 'Longbow' });
  const { container, rerender } = render(list([attack]));
  expect(screen.getByRole('list')).toBeInTheDocument();
  expect(screen.getAllByRole('listitem').length).toBeGreaterThan(1);
  const figure = container.querySelector('[data-figure]');
  rerender(list([attack, item(2, { kind: 'damage', label: 'Longbow', result: 8, attackRollId: 'r1' })]));
  expect(container.querySelector('[data-figure]')).not.toBe(figure);
  expect(container.querySelector('[data-figure]')).toHaveTextContent('8');
});

it("shows a token's picture only under the name this reader was sent for it", () => {
  const token = { id: 't1', name: 'Goblin', imageUrl: '/goblin.png', type: 'npc', disposition: 'hostile', characterId: null } as Token;
  act(() => useGameStore.setState({ tokens: { t1: token } }));
  const old = item(1, { characterName: 'Unknown creature', fight: { round: 1, turn: null, tokenId: 't1' } });
  const ring = (c: HTMLElement) => c.querySelector('[data-log-head] img');
  expect(ring(render(list([old])).container)).toBeNull();
  const now = item(2, { characterName: 'Goblin', fight: { round: 1, turn: null, tokenId: 't1' } });
  expect(ring(render(list([now])).container)).toHaveAttribute('src', '/goblin.png');
  // Outside a fight: the one token on the map by that name, else the character's own picture.
  expect(ring(render(list([item(3, { characterName: 'Goblin' })])).container)).toHaveAttribute('src', '/goblin.png');
  expect(ring(render(list([item(4)], { Maren: '/maren.png' })).container)).toHaveAttribute('src', '/maren.png');
  expect(ring(render(list([item(5)])).container)).toBeNull();
  act(() => useGameStore.setState({ tokens: {} }));
});
