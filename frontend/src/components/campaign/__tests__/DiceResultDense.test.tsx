/**
 * A roll in the Dice log is one grid: line 1 whose it is and what for, the
 * time beside it on its baseline; line 2 the expression and its working (the
 * dice as plain text); the total right of both, centred over them. Nothing
 * is cut short. It keeps what a player reads: a critical or a fumble, a
 * secret roll, the die kept and the one dropped, the purpose that says
 * damage, and everything a screen reader said of the full card. A GM's copy
 * of a roll for a token kept from the table names the token, marked hidden.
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

/** The entry's cells: line 1, line 2 and the right column (the time, then the total over any crit's mark). */
function parts(entry: HTMLElement) {
  const [first, second, right] = [...entry.children] as HTMLElement[];
  const [time, totalBox] = [...right.children] as HTMLElement[];
  return { first, second, right, time, totalBox, total: totalBox.firstElementChild as HTMLElement };
}

const classes = (el: Element) => el.className.split(' ');

it('writes a roll on two lines, the time and the total right of them', () => {
  const entry = renderDense(roll());
  const { first, time, second, total } = parts(entry);
  expect(entry.children).toHaveLength(3);
  expect(first).toHaveTextContent("Aria's Sellsword (you rolled) · Longsword attack");
  expect(time).toHaveTextContent('8m ago');
  expect(second).toHaveTextContent('1d20+5 [13] + 5');
  expect(total).toHaveTextContent('= 18');
  expect(classes(total)).toEqual(expect.arrayContaining(['text-2xl', 'font-bold', 'tabular-nums']));
  // No third line: the formula and the dice are the working.
  expect(within(entry).queryByText(/Formula/)).toBeNull();
});

it('puts the time over the total in one right column, both flush right, the total centred under the time', () => {
  const entry = renderDense(roll());
  const { first, second, right, time, totalBox } = parts(entry);
  expect(classes(entry)).toEqual(expect.arrayContaining(['grid', 'grid-cols-[minmax(0,1fr)_auto]']));
  expect(classes(first)).toEqual(expect.arrayContaining(['col-start-1', 'row-start-1']));
  expect(classes(second)).toEqual(expect.arrayContaining(['col-start-1', 'row-start-2']));
  expect(classes(right)).toEqual(expect.arrayContaining(['col-start-2', 'row-start-1', 'row-span-2', 'grid-rows-[auto_1fr]', 'justify-items-end']));
  // The time's line box is line 1's (20 px), so the two share a line.
  expect(classes(time)).toEqual(expect.arrayContaining(['text-xs', 'leading-5', 'text-ink-muted']));
  expect(classes(first)).toContain('leading-5');
  expect(classes(totalBox)).toContain('self-center');
  // The formula and the dice at 13 px or more: text-sm, 14 px.
  expect(classes(second)).toContain('text-sm');
});

it('sets a crit\'s mark under the total, in its column, not on a line of its own', () => {
  const entry = renderDense(advantage([9, 20], 20));
  const { second, totalBox } = parts(entry);
  expect(totalBox).toHaveTextContent('Critical success!');
  expect(second).not.toHaveTextContent('Critical');
});

it('never starts a line with the "·", "(hidden)" or the Secret mark', () => {
  const nbsp = '\u00a0';
  // The dot and "(hidden)" are glued to the word before them by a no-break space.
  const plain = parts(renderDense(roll({ characterName: 'Unknown creature', realName: 'Old Pell the Ferryman' }), false, true)).first;
  const spanReading = (root: HTMLElement, text: string) => [...root.querySelectorAll('span')].find((el) => el.textContent === text);
  const dot = spanReading(plain, `${nbsp}·`);
  expect(dot?.previousSibling?.textContent).toBe(' (GM rolled)');
  expect(spanReading(plain, `${nbsp}(hidden)`)).toBeDefined();
  // The Secret mark is a box a browser breaks before: it sits in a span that does not wrap, after a no-break space, with the dot when nothing else follows.
  const secret = parts(renderDense(roll({ secret: true, characterName: null, purpose: 'Stealth' }))).first;
  const box = within(secret).getByText('Secret').closest('.whitespace-nowrap') as HTMLElement;
  expect(box.firstChild?.textContent).toBe(nbsp);
  expect(box.lastChild?.textContent).toBe(`${nbsp}·`);
});

it('makes the rows tighter on the compact layout', () => {
  const wide = renderDense(roll());
  expect(classes(wide)).toEqual(expect.arrayContaining(['px-u12', 'py-u8']));
  const narrow = renderDense(roll(), true, false, true);
  expect(classes(narrow)).toEqual(expect.arrayContaining(['px-u8', 'py-u4']));
  expect(classes(parts(narrow).total)).toContain('text-[22px]');
});

it('cuts nothing short: a long name, purpose and row of dice wrap', () => {
  const entry = renderDense(roll({
    secret: true,
    characterName: 'Brother Aldwin of the Seventh Lantern, Keeper of Quiet Roads',
    purpose: 'Fireball damage against everyone standing on the old ferry landing',
  }));
  expect(entry.querySelectorAll('.truncate')).toHaveLength(0);
  expect(entry.querySelectorAll('[class*="max-w-"]')).toHaveLength(0);
  const { first, second } = parts(entry);
  expect(classes(first)).toEqual(expect.arrayContaining(['min-w-0', '[overflow-wrap:anywhere]']));
  expect(classes(second)).toEqual(expect.arrayContaining(['min-w-0', '[overflow-wrap:anywhere]']));
  expect(first).toHaveTextContent('Brother Aldwin of the Seventh Lantern, Keeper of Quiet Roads');
  expect(first).toHaveTextContent('Fireball damage against everyone standing on the old ferry landing');
});

it('strikes through the die advantage dropped, and says so to a screen reader', () => {
  const entry = renderDense(advantage([9, 14], 14));
  const { first, second } = parts(entry);
  expect(first).toHaveTextContent('Perception (Advantage)');
  expect(second).toHaveTextContent('2d20kh1 [9 dropped 14]');
  const dropped = within(second).getByText('9');
  expect(dropped.className).toContain('line-through');
  expect(within(second).getByText('14').className).not.toContain('line-through');
});

it('colours a critical and a fumble, and names them', () => {
  const crit = renderDense(advantage([9, 20], 20));
  expect(parts(crit).total.className).toContain('text-success-ink');
  expect(crit.className).toContain('bg-success/10');
  expect(parts(crit).totalBox).toHaveTextContent('Critical success!');
  expect(within(parts(crit).second).getByText('20').className).toContain('text-success-ink');

  const fumble = renderDense(roll({ result: 6, breakdown: { expression: '1d20+5', formula: '1 + 5', total: 6, rolls: [{ type: 'dice', notation: '1d20', count: 1, sides: 20, results: [1], kept: [1], total: 1 }, { type: 'modifier', value: 5 }] } }));
  expect(parts(fumble).total.className).toContain('text-danger-ink');
  expect(fumble.className).toContain('bg-danger/10');
  expect(parts(fumble).totalBox).toHaveTextContent('Critical fail!');
});

it('marks a secret roll as secret, yours or one the GM is shown', () => {
  const mine = renderDense(roll({ secret: true, characterName: null, purpose: 'Stealth' }));
  const badge = within(parts(mine).first).getByText('Secret').closest('[title]') as HTMLElement;
  expect(badge).toHaveTextContent('Secret');
  expect(badge).toHaveAttribute('title', 'Hidden from the other players — your GM can still see it');

  const theirs = renderDense(roll({ secret: true }), false, false);
  expect(within(parts(theirs).first).getByText('Secret').closest('[title]')).toHaveTextContent('Secret (GM view)');
});

it("names a GM's roll for a token kept from the table by the token, the suffix muted", () => {
  const entry = renderDense(roll({ characterName: 'Unknown creature', realName: 'Captain Imelda Sorrowgate', secret: true }), false, true);
  const { first } = parts(entry);
  expect(first).toHaveTextContent('Captain Imelda Sorrowgate (hidden)');
  expect(first).not.toHaveTextContent('Unknown creature');
  expect(within(first).getByText('(hidden)', { exact: false }).className).toContain('text-ink-muted');
  // The suffix is glued to the name, so it never opens a line on its own.
  expect(within(first).getByText('(hidden)', { exact: false }).textContent).toBe('\u00a0(hidden)');
});

it("shows the placeholder where the roll has no real name, as a player's copy never has", () => {
  const entry = renderDense(roll({ characterName: 'Unknown creature' }), false, true);
  expect(parts(entry).first).toHaveTextContent('Unknown creature (GM rolled)');
  expect(parts(entry).first).not.toHaveTextContent('(hidden)');
});

it('leaves a secret initiative roll that keeps the real name in characterName as it is', () => {
  const entry = renderDense(roll({ characterName: 'Skeleton', purpose: 'Initiative', secret: true, realName: null }), false, true);
  expect(parts(entry).first).toHaveTextContent('Skeleton Secret (GM view) (GM rolled) · Initiative');
  expect(parts(entry).first).not.toHaveTextContent('(hidden)');
});

it('keeps the purpose that says a roll is damage, and the working of every group', () => {
  const entry = renderDense(roll({
    expression: '1d8+1d6-2',
    result: 7,
    purpose: 'Longsword damage',
    breakdown: {
      expression: '1d8+1d6-2',
      formula: '5 + 4 - 2',
      total: 7,
      rolls: [
        { type: 'dice', notation: '1d8', count: 1, sides: 8, results: [5], kept: [5], total: 5 },
        { type: 'dice', notation: '1d6', count: 1, sides: 6, results: [4], kept: [4], total: 4 },
        { type: 'modifier', value: 2 },
      ],
    },
  }));
  expect(parts(entry).first).toHaveTextContent('Longsword damage');
  expect(parts(entry).second).toHaveTextContent('1d8+1d6-2 [5] + [4] - 2');
});

it('says as much to a screen reader as the full card does', () => {
  const r = advantage([20, 9], 20);
  const full = at(() => render(<DiceResult roll={r} isCurrentUser={false} rollerIsGM />)).container;
  const dense = renderDense(r, false, true);
  // Word by word, each text node apart: elements side by side join their text.
  const words = (el: Element) => {
    const out: string[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) out.push(...((node.textContent ?? '').toLowerCase().match(/[a-z0-9()+]+/g) ?? []));
    return out;
  };
  // The full card's words, less its label for the formula.
  const needed = new Set(words(full).filter((w) => w !== 'formula'));
  expect(needed).toEqual(new Set(['aria', 'fenwick', 'perception', '(advantage)', '8m', 'ago', '2d20kh1', '20', '9', 'critical', 'success']));
  const said = new Set(words(dense));
  for (const word of needed) expect(said, word).toContain(word);
});

it('still shows the expression and the total of a roll stored without its dice', () => {
  const entry = renderDense(roll({ breakdown: {} as DiceRolledEvent['breakdown'] }));
  expect(parts(entry).second).toHaveTextContent('1d20+5');
  expect(parts(entry).total).toHaveTextContent('18');
});
