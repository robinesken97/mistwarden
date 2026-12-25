/**
 * A roll in the Dice log is a row (ui/Row, ruled by the list): a ring with the die, then the text block, then the total.
 * Line 1 is whose it is (in the accent, with the time after it and the Secret pill), line 2 the kind word (in the kind's
 * colour), the label and an Advantage/Disadvantage pill, then the expression (its own line above the dice, not on a
 * phone), the dice as chips with the modifier, and the chips (a critical's word, the rules' terms). A GM's copy of a roll
 * for a token kept from the table names the token, marked hidden.
 */

import { describe, it, expect, vi } from 'vitest';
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

/** The row's parts: the text block's lines (the time is on line 1), the dice, the chips, and the total's column. */
function parts(entry: HTMLElement) {
  const [ring, left, right] = [...entry.children] as HTMLElement[];
  const line = (n: string) => left.querySelector(`[data-dice-line="${n}"]`) as HTMLElement;
  const [name, what, expr] = [line('name'), line('what'), line('expr')];
  // The dice row (DieBox's DieRow, the last two boxes kept together in a span of their own) and its boxes.
  const dice = left.querySelector('[data-die-row]') as HTMLElement;
  const boxes = [...(dice?.querySelectorAll<HTMLElement>('.h-5') ?? [])];
  const chips = left.querySelector('[data-dice-terms]') as HTMLElement | null;
  const total = right.firstElementChild as HTMLElement;
  return { ring, name, what, expr, dice, boxes, chips, crit: chips?.firstElementChild as HTMLElement | undefined, right, total };
}

it('names the kind in its colour, then the label, and the time after the name, with no box or edge', () => {
  const entry = renderDense(roll({ kind: 'attack', label: 'Longsword' }));
  expect(entry.className.split(' ')).toEqual(expect.arrayContaining(['row', 'row-lead']));
  expect(entry.className).not.toMatch(/border|bg-|rounded/);
  const { name, what, total, right } = parts(entry);
  expect(name).toHaveTextContent("Aria's Sellsword");
  expect(what).toHaveTextContent('Attack Longsword');
  expect(within(what).getByText('Attack').className).toContain('text-warning-ink');
  expect(name).toHaveTextContent('8m ago');
  expect(total).toHaveTextContent('18');
  expect(right.className).toContain('row-trail');
});

it('keeps a neutral word for initiative, hit dice and free rolls', () => {
  for (const [r, word] of [[roll({ kind: 'initiative', label: 'Goblin' }), 'Initiative'], [roll({ purpose: null }), 'Roll'], [roll({ kind: 'hitdie', label: 'Fighter' }), 'Hit Die']] as const) {
    expect(within(parts(renderDense(r)).what).getByText(word).className).toContain('text-ink-muted');
  }
  expect(parts(renderDense(roll({ purpose: 'Free roll' }))).what).toHaveTextContent('Roll Free roll');
});

it('reads an old row\'s kind and label off its purpose', () => {
  const { what } = parts(renderDense(roll({ purpose: 'Dexterity Saving Throw' })));
  expect(what).toHaveTextContent('Save Dexterity');
});

it('shows both d20s of an advantage roll, the dropped one struck, with the mode mark and 1d20 as the expression', () => {
  const entry = renderDense(advantage([17, 6], 17));
  const { what, expr, boxes } = parts(entry);
  // The mode is the big arrow alone in the success ink (Robin 19.12., B21 "B"), its name for a screen reader and in a tooltip; no pill, no word.
  const mark = what.querySelector('[data-dice-mode="advantage"]')!;
  expect(mark.className).toContain('text-success-ink');
  expect(mark).toHaveTextContent('');
  expect(mark.querySelector('svg[aria-label="Advantage"]')).not.toBeNull();
  const [kept, dropped] = boxes;
  expect(kept).toHaveTextContent('17');
  expect(kept.className).toContain('border-success');
  expect(dropped).toHaveTextContent('6 dropped');
  expect(dropped.className).toContain('line-through');
  expect(dropped.className).not.toContain('opacity');
  expect(expr).toHaveTextContent('1d20');
  expect(expr).not.toHaveTextContent('kh');
});

it('with Bless the mode arrow and the kept mark belong to the d20 alone, the d4 stays plain', () => {
  const blessed = advantage([17, 6], 17);
  blessed.breakdown!.rolls.push({ type: 'dice', notation: '1d4', count: 1, sides: 4, results: [3], kept: [3], total: 3 });
  const { what, boxes } = parts(renderDense(blessed));
  expect(what.querySelector('[data-dice-mode="advantage"]')).not.toBeNull();
  expect(boxes[0].className).toContain('border-success');
  const d4 = boxes[boxes.length - 1];
  expect(d4).toHaveTextContent('3');
  expect(d4.className).not.toContain('border-success');
});

it('puts a critical\'s word in a chip under the dice, by kind', () => {
  const hit = renderDense({ ...advantage([20, 9], 20), kind: 'attack', label: 'Longsword' });
  expect(parts(hit).crit!.textContent).toBe('Critical Hit!');
  expect(parts(hit).crit!.className).toContain('text-success-ink');
  expect(parts(renderDense(advantage([20, 9], 20))).crit!.textContent).toBe('Critical Success!');
  const miss = renderDense(advantage([1, 9], 1));
  expect(parts(miss).crit!.textContent).toBe('Critical Miss!');
  expect(parts(miss).crit!.className).toContain('text-danger-ink');
  expect(parts(renderDense({ ...advantage([20, 9], 20), kind: 'damage' })).crit).toBeUndefined();
});

it('marks a secret roll with the Secret pill, yours or one the DM is shown', () => {
  const mine = renderDense(roll({ secret: true, characterName: null, purpose: 'Stealth' }));
  const badge = within(parts(mine).name).getByText('Secret').closest('[title]') as HTMLElement;
  expect(badge).toHaveAttribute('title', 'Hidden from the other players — your DM can still see it.');
  const theirs = renderDense(roll({ secret: true }), false, false);
  expect(within(parts(theirs).name).getByText('Secret').closest('[title]')).toHaveTextContent('Secret (DM view)');
});

it("names a DM's roll for a token kept from the table by the token, the suffix muted", () => {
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

it('marks no group initiative of creatures the table reads as hidden, though the DM\'s copy carries the count', () => {
  const { name } = parts(renderDense(roll({ kind: 'initiative', characterName: 'Wolf', realName: 'Wolf x3' }), false, true));
  expect(name).toHaveTextContent('Wolf x3');
  expect(name).not.toHaveTextContent('(hidden)');
});

it('writes the formula on its own line, then each die as a chip, the bonus in the formula only', () => {
  const { expr, boxes } = parts(renderDense(roll({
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
  expect(expr).toHaveTextContent('1d8 + 1d6 - 2');
  expect(boxes.map((c) => c.textContent)).toEqual(['5', '4']);
});

it('has the same formula on every layout, a phone included, and no bonus beside the dice', () => {
  for (const compact of [false, true]) {
    const entry = renderDense(roll(), true, false, compact);
    expect(parts(entry).boxes).toHaveLength(1);
    expect(parts(entry).expr).toHaveTextContent('1d20 + 5');
    expect(parts(entry).dice).not.toHaveTextContent('+');
  }
});

it('gives every dice term of the formula its die and leaves the rest as written', () => {
  const { expr } = parts(renderDense(roll({ expression: '2d8+4+1d6', result: 20 })));
  expect(expr).toHaveTextContent('2d8 + 1d6 + 4');
  expect(expr.querySelectorAll('svg')).toHaveLength(2);
  const written = parts(renderDense(roll({ expression: '(1d6+2)*2', result: 12 }))).expr;
  expect(written).toHaveTextContent('(1d6+2)*2');
});

it('has no formula for a flat number or a roll that rolled nothing', () => {
  expect(parts(renderDense(roll({ expression: '16+3+4', result: 23, breakdown: {} as DiceRolledEvent['breakdown'] }))).expr).toBeNull();
  const failed = renderDense(roll({ expression: '1d20+0', result: 0, kind: 'save', label: 'Strength', purpose: 'Strength Save (Automatic failure: Paralyzed)' }));
  expect(parts(failed).expr).toBeNull();
  expect(failed).not.toHaveTextContent('+ 0');
});

it('shows the die the roll is made of in the ring, the plain dice for a roll with none', () => {
  expect(parts(renderDense(roll())).ring.querySelector('svg')).not.toBeNull();
  expect(parts(renderDense(roll({ breakdown: {} as DiceRolledEvent['breakdown'] }))).ring.querySelector('svg')).not.toBeNull();
});

it('still shows the total of a roll stored without its dice', () => {
  const entry = renderDense(roll({ breakdown: {} as DiceRolledEvent['breakdown'] }));
  expect(parts(entry).total).toHaveTextContent('18');
  expect(parts(entry).expr).toHaveTextContent('1d20 + 5');
});

/** A die a feature rolled again stands in the purpose alone, and the log draws the label: it is said from the roll's dice. */
describe('a die rolled again', () => {
  const lucky = (over: Partial<DiceRolledEvent>) => roll({
    kind: 'attack', label: 'Longsword', purpose: 'Longsword Attack (Lucky: 1 → 14)',
    breakdown: { expression: '1d20', formula: '14', total: 14, rolls: [{ type: 'dice', notation: '1d20', count: 1, sides: 20, results: [14], kept: [14], total: 14, rerolls: [{ index: 0, from: 1, to: 14, reason: 'Lucky' }] }] },
    ...over,
  });
  const text = (r: DiceRolledEvent) => render(<LayoutProvider compact={false}><DiceResult roll={r} isCurrentUser dense /></LayoutProvider>).container.textContent ?? '';

  it('is said once, with its reason', () => {
    expect(text(lucky({})).split('Lucky: 1 → 14')).toHaveLength(2);
  });

  it('is not said twice where the label read off the purpose holds it', () => {
    expect(text(lucky({ kind: null, label: null })).split('Lucky: 1 → 14')).toHaveLength(2);
  });

  it('is not there for a roll without one', () => {
    expect(text(roll())).not.toContain('→');
  });
});
