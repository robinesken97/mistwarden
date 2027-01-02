// Added for Mistwarden on 2026-12-22.
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { knownStateIcon } from '@/utils/tokenStates';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { LogBlock, LogRollLine } from '../model';
import LogStream from '../LogStream';
import { rollEntry } from '../rollEntry';
import { rollDice } from '@/utils/dice-parser';
import { statesBelow } from '../LogRow';
import { creatureGlyph } from '@/components/sheet/tab-sheet/fight/creatureGlyph';
import { Cut, LogRing } from '../parts';
import { EVENING, LONG, STATES, openable } from '@/pages/dev/logRows/samples';

const row = (container: HTMLElement, key: string) => container.querySelector<HTMLElement>(`[data-log-row="${key}"]`)!;

describe('the log rows', () => {
  it('opens a row with details and closes it again', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    const button = row(container, 'brann-longsword').querySelector('button')!;
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(row(container, 'brann-longsword').querySelector('[data-ledger]')).toBeNull();
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const details = document.getElementById(button.getAttribute('aria-controls')!)!;
    expect([...details.querySelectorAll('[data-ledger]')].map((line) => line.getAttribute('data-ledger'))).toEqual(['hit', 'damage']);
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(row(container, 'brann-longsword').querySelector('[data-ledger]')).toBeNull();
  });

  it('has a menu with Undo on an entry the DM may take back, by right click and by "..." in the open row, and on no other', () => {
    const event = { id: 'e1' } as CombatEventSent;
    const blocks = EVENING.map((b) => (b.kind === 'group' ? { ...b, entries: b.entries.map((e) => (e.rows.some((r) => r.key === 'brann-longsword') ? { ...e, undo: event } : e)) } : b));
    const onUndo = vi.fn();
    const { container, rerender } = render(<LogStream blocks={blocks} onUndo={onUndo} />);
    fireEvent.contextMenu(row(container, 'brann-critical'));
    expect(screen.queryByRole('menuitem')).toBeNull();
    fireEvent.contextMenu(row(container, 'brann-longsword'), { button: 2, clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByText('Undo this hit: 17 damage'));
    expect(onUndo).toHaveBeenLastCalledWith(event);
    expect(screen.queryByText('Undo this hit: 17 damage')).toBeNull();
    fireEvent.click(row(container, 'brann-longsword').querySelector('button')!);
    expect(row(container, 'brann-longsword').querySelector('[data-ledger="damage"]')).toContainElement(screen.getByRole('button', { name: 'More for Bandit' }));
    fireEvent.click(screen.getByRole('button', { name: 'More for Bandit' }));
    fireEvent.click(screen.getByText('Undo this hit: 17 damage'));
    expect(onUndo).toHaveBeenCalledTimes(2);
    rerender(<LogStream blocks={blocks} />);
    expect(screen.queryByRole('button', { name: 'More for Bandit' })).toBeNull();
  });

  it('has "..." on an undoable entry with nothing to open, so a keyboard reaches its menu', () => {
    const event = { id: 'e2' } as CombatEventSent;
    const blocks = EVENING.map((b) => (b.kind === 'group' ? { ...b, entries: b.entries.map((e) => (e.rows.some((r) => r.key === 'misty') ? { ...e, undo: event } : e)) } : b));
    const onUndo = vi.fn();
    const { container } = render(<LogStream blocks={blocks} onUndo={onUndo} />);
    fireEvent.click(row(container, 'misty').querySelector('button')!);
    fireEvent.click(screen.getByText('Undo this'));
    expect(onUndo).toHaveBeenCalledWith(event);
  });

  it('names a row by its whole content', () => {
    render(<LogStream blocks={EVENING} />);
    expect(screen.getByRole('button', { name: /^Bandit,\s*Longsword,\s*d20, rolled 15,\s*22,\s*Advantage\s*to hit,\s*17\s*Slashing damage$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Down.*Longsword.*Critical,\s*24\s*Slashing damage/ })).toBeInTheDocument();
  });

  it('draws a row with nothing to open as no button', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    expect(row(container, 'misty').querySelector('button')).toBeNull();
    expect(row(container, 'misty')).toHaveTextContent('2nd level');
  });

  it('puts joined entries into one box', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    const box = row(container, 'brann-longsword').closest('[data-log-entry]');
    expect(box).toContainElement(row(container, 'brann-fumble'));
    expect(box!.parentElement!.querySelectorAll('[data-log-entry]')).toHaveLength(1);
  });

  it('keeps a hairline between closed rows and none beside an open one', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    const ruled = () => ['brann-longsword', 'brann-critical', 'brann-fumble'].map((key) => row(container, key).className.includes('before:bg-hairline'));
    expect(ruled()).toEqual([false, true, true]);
    fireEvent.click(row(container, 'brann-critical').querySelector('button')!);
    expect(ruled()).toEqual([false, false, false]);
  });

  it('shows no result figure where no amount was sent', () => {
    const { container } = render(<LogStream blocks={STATES} />);
    for (const key of ['waiting', 'dm-call', 'hit', 'no-effect', 'not-healed']) {
      expect(row(container, key).querySelector('[data-log-figure]')).toBeNull();
    }
    expect(row(container, 'waiting').querySelector('[data-log-result]')).toHaveTextContent('Waiting');
    // Why nobody was healed stands under the name, the column holds the outcome alone.
    expect(row(container, 'not-healed').querySelector('[data-log-result]')).toHaveTextContent(/^, Not healed$/);
    expect(row(container, 'not-healed').querySelector('[data-log-second]')).toHaveTextContent('Undead');
  });

  it('shows three damage types and more as their sum, two each with its own figure', () => {
    const split = (types: Array<{ type: 'slashing' | 'fire' | 'radiant'; amount: number }>) => {
      const group = STATES.find((block) => block.kind === 'group')!;
      if (group.kind !== 'group') throw new Error('no group');
      const base = group.entries[0].rows[0];
      const { container } = render(<LogStream blocks={[{ ...group, head: null, entries: [{ ...group.entries[0], rows: [{ ...base, key: 'typed', result: { kind: 'figure', value: 20, of: 'damage', basis: 'taken', applied: true, types } }] }] }]} />);
      return row(container, 'typed').querySelector('[data-log-result]')!;
    };
    const three = split([{ type: 'slashing', amount: 8 }, { type: 'fire', amount: 7 }, { type: 'radiant', amount: 5 }]);
    expect(three).toHaveTextContent(/^, 20 total damage$/);
    expect(three.querySelector('[data-log-split], svg')).toBeNull();
    expect(split([{ type: 'slashing', amount: 12 }, { type: 'fire', amount: 8 }]).querySelector('[data-log-split]')).toHaveTextContent(/12 Slashing, 8 Fire damage/);
  });

  it('says the states the sketch lacks', () => {
    const { container } = render(<LogStream blocks={STATES} />);
    expect(container).toHaveTextContent('Not applied yet.');
    expect(container).toHaveTextContent('Cancelled by Kesh: Counterspell.');
    expect(row(container, 'not-set')).toHaveTextContent('Prone not set');
    expect(row(container, 'not-healed')).toHaveTextContent('Hidden');
    expect(container.querySelector('[data-log-entry="no-effect"]')).toHaveAttribute('data-dm-only');
    expect(container.querySelector('[data-log-entry="no-effect"]')).toHaveTextContent('DM only');
  });

  it('makes what became of an entry the third line of its row', () => {
    const { container } = render(<LogStream blocks={STATES} />);
    for (const key of ['proposed', 'cancelled']) expect(row(container, key).querySelector('[data-log-status]')).toBeInTheDocument();
    const group = STATES.find((block) => block.kind === 'group');
    if (group?.kind !== 'group') throw new Error('no group');
    const first = group.entries.find((entry) => entry.key === 'not-applied')!;
    const two: LogBlock[] = [{ ...group, head: null, entries: [{ ...first, rows: [first.rows[0], { ...first.rows[0], key: 'second-target' }] }] }];
    const { container: many } = render(<LogStream blocks={two} />);
    expect(many.querySelector('[data-log-entry] > p[data-log-status]')).toHaveTextContent('Not applied yet.');
    expect(many.querySelector('[data-log-row] [data-log-status]')).toBeNull();
  });

  it('moves a state with no room beside the name into the second line', () => {
    expect(statesBelow(100, 40, [30, 40], 6)).toEqual([1]);
    expect(statesBelow(100, 40, [70, 20], 6)).toEqual([0]);
    expect(statesBelow(100, 40, [30, 13], 6)).toEqual([]);
    // 12 between two states.
    expect(statesBelow(100, 40, [30, 16], 6)).toEqual([1]);
    // 2.45 px too wide.
    expect(statesBelow(108, 50.31, [54.14], 6)).toEqual([0]);
    // 1 px over, as the sketch draws it.
    expect(statesBelow(118, 61.2, [51.84], 6)).toEqual([]);
    // Spans and their rounded widths: the column 90 wide, the name 40, each state 60.
    const measured = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return { width: this.hasAttribute('data-state-at') ? 60 : this.hasAttribute('data-log-last-word') ? 40 : 90 } as DOMRect;
    });
    const { container, rerender } = render(<LogStream blocks={STATES} />);
    expect(row(container, 'not-set').querySelector('[data-log-name] [data-state]')).toBeNull();
    expect(row(container, 'not-set').querySelectorAll('[data-log-second] [data-state]')).toHaveLength(2);
    // A row that loses its states keeps none of their places.
    rerender(<LogStream blocks={STATES.map((block) => (block.kind === 'group' ? { ...block, entries: block.entries.map((e) => ({ ...e, rows: e.rows.map((r) => ({ ...r, states: [] })) })) } : block))} />);
    measured.mockRestore();
    expect(container.querySelector('[data-state]')).toBeNull();
  });

  it('drops the second line beside an empty result, and both columns where nothing stands in either', () => {
    const { container } = render(<LogStream blocks={[...EVENING, ...STATES]} />);
    const lines = (key: string) => row(container, key).querySelector('[data-log-result]')!.previousElementSibling!.className.includes('invisible');
    expect(row(container, 'cancelled').querySelector('[data-log-result]')).toBeNull();
    expect(lines('proposed')).toBe(false);
    expect(lines('misty')).toBe(true);
  });

  it('says "DM only" once: in the head where the whole turn is, else in the row', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    const skarn = container.querySelector<HTMLElement>('[data-log-group="skarn"]')!;
    expect(skarn.querySelector('header')).toHaveTextContent('DM only');
    expect(row(container, 'scimitar')).not.toHaveTextContent('DM only');
    expect(row(container, 'stealth')).toHaveTextContent('DM only');
  });

  it('says "Secret" where it is the player\'s own roll, in the head and in the row', () => {
    const own = EVENING.map((block) => (block.kind === 'group' ? {
      ...block,
      head: block.head && { ...block.head, ...(block.head.dmOnly && { own: true as const }) },
      entries: block.entries.map((e) => ({ ...e, ...(e.dmOnly && { own: true as const }) })),
    } : block));
    const { container } = render(<LogStream blocks={own} />);
    expect(container.querySelector('[data-log-group="skarn"] header')).toHaveTextContent('Secret');
    expect(row(container, 'stealth')).toHaveTextContent('Secret');
    expect(container).not.toHaveTextContent('DM only');
  });

  it('heads what happened outside a fight', () => {
    render(<LogStream blocks={EVENING} />);
    expect(screen.getAllByRole('heading', { name: 'Outside a fight' })).toHaveLength(2);
  });

  it("finds a spell's ring by the spell's name, not as a school", () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    // The drawing alone: the two rings differ in colour anyway.
    const ring = (key: string) => row(container, key).querySelector('[aria-hidden="true"]')!.firstElementChild!.innerHTML;
    expect(ring('fireball-head')).not.toBe(ring('misty'));
  });

  it('says why something was decided without the dice', () => {
    const { container } = render(<LogStream blocks={[...EVENING, ...STATES]} defaultOpen={['paralyzed', 'auto-critical']} />);
    expect(row(container, 'paralyzed').querySelector('[data-log-notes]')).toHaveTextContent('A paralyzed creature automatically fails STR and DEX saves.');
    expect(row(container, 'auto-critical').querySelector('[data-log-notes]')).toHaveTextContent('A hit from within 5 feet of a paralyzed creature is automatically a critical hit.');
  });

  it('writes a single d20 as its face and bonus and shows more dice under their formula', () => {
    const { container } = render(<LogStream blocks={LONG} defaultOpen={openable(LONG)} />);
    expect(row(container, 'dragon').querySelector('[data-log-formula]')).toHaveTextContent('DEX save20 + 7=27');
    expect(row(container, 'twelve').querySelectorAll('[data-log-details] [role="img"][aria-label^="d6"]')).toHaveLength(12);
  });

  it("writes a skill check's formula under the skill's name", () => {
    const { container } = render(<LogStream blocks={EVENING} defaultOpen={['perception']} />);
    expect(row(container, 'perception').querySelector('[data-log-formula]')).toHaveTextContent('Perception12 + 5=17');
  });

  it('lists what the bonus is made of under the row, with what its die showed', () => {
    const blocks = EVENING.map((b) => (b.kind !== 'group' ? b : { ...b, entries: b.entries.map((e) => ({ ...e, rows: e.rows.map((r) => (r.key === 'perception' && r.details?.kind === 'roll'
      ? { ...r, details: { ...r.details, roll: { ...r.details.roll!, parts: [{ label: 'Wisdom', amount: 3, kind: 'ability' as const, key: 'wisdom' }, { label: 'Proficiency', amount: 2, kind: 'proficiency' as const }, { label: 'Bless', amount: 0, kind: 'spell' as const, dice: '1d4', rolled: 3 }, { label: 'Bane', amount: 0, kind: 'spell' as const, dice: '-1d4' }] } } } : r)) })) }));
    const { container } = render(<LogStream blocks={blocks} defaultOpen={['perception']} />);
    expect(row(container, 'perception').querySelector('[data-log-formula]')).toBeNull();
    expect(row(container, 'perception').querySelector('[data-log-parts]')!.textContent).toBe('WIS+3Proficiency+2Bless+3Bane\u22121d4');
  });

  it('reads dice the row already shows as their faces, without showing them again', () => {
    const { container } = render(<LogStream blocks={EVENING} defaultOpen={openable(EVENING)} />);
    const plain = [...container.querySelectorAll('[data-log-formula]')].find((f) => f.textContent?.startsWith('Roll'))!;
    expect(plain).toHaveTextContent('Roll4 + 6 + 3=13');
    expect(plain.parentElement!.querySelector('[data-log-dice]')).toBeNull();
  });

  it("keeps a state with the name's last word, and a ledger's last die with what is added", () => {
    const { container } = render(<LogStream blocks={[...EVENING, ...LONG]} defaultOpen={openable(EVENING)} />);
    const name = row(container, 'veteran-fire').querySelector('[data-log-name]')!;
    expect(name).toHaveTextContent('Hobgoblin Veteran, Down');
    expect(name.querySelector('[data-state]')!.parentElement).toHaveTextContent(/^Veteran, Down/);
    for (const tail of container.querySelectorAll('[data-log-tail]')) expect(tail.querySelectorAll('[data-die], svg, [role="img"]').length).toBeGreaterThan(0);
    expect(container.querySelector('[data-ledger="damage"] [data-log-tail]')).toHaveTextContent(/[+-] \d/);
  });

  it('leaves the sentence under a ledger outside the part its line runs through', () => {
    const { container } = render(<LogStream blocks={STATES} defaultOpen={openable(STATES)} />);
    expect(container.querySelector('[data-log-ledger]')).toBeInTheDocument();
    expect(container.querySelector('[data-log-ledger] [data-log-notes]')).toBeNull();
  });

  it('sums a turn without a plus before healing', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    expect(container.querySelector('[data-log-group="tamsin"] [data-log-sum="heal"]')).toHaveTextContent(/^7 healing$/);
    expect(container.querySelector('[data-log-group="tamsin"] [data-log-sum="damage"]')).toHaveTextContent('11 Fire damage');
  });

  it('says why a roll was straight, and both of two dice rolled again', () => {
    const rerolled = { from: 1, reason: 'Lucky' };
    const hit: LogRollLine = {
      terms: [{ dice: [{ faces: 20, value: 12, rerolled }, { faces: 20, value: 14, rerolled }], bonus: 2, type: null }],
      total: 28, expression: null, mode: null, reason: 'Invisible, Poisoned cancel', added: [],
    };
    const base = EVENING.find((block) => block.kind === 'group')!;
    if (base.kind !== 'group') throw new Error('no group');
    const [entry] = base.entries;
    const blocks: LogBlock[] = [{ ...base, entries: [{ ...entry, head: null, rows: [{ ...entry.rows[0], key: 'straight', details: { kind: 'roll', of: 'roll', roll: hit, notes: [] } }] }] }];
    const errors = vi.spyOn(console, 'error');
    const { container } = render(<LogStream blocks={blocks} defaultOpen={['straight']} />);
    const lines = [...container.querySelectorAll('[data-log-notes] p')].map((p) => p.textContent);
    expect(lines).toEqual(['Invisible, Poisoned cancel.', 'Rerolled a 1 (Lucky).', 'Rerolled a 1 (Lucky).']);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('shows the dice a keep rule dropped, dimmed, with the formula', () => {
    let at = 0;
    const breakdown = rollDice('4d6kh2', () => ([6, 5, 2, 1][at++] - 0.5) / 6);
    const entry = rollEntry('keep', { userId: 'u', userName: 'Player One', characterName: 'Brann', expression: '4d6kh2', result: breakdown.total, breakdown, purpose: null, timestamp: '2026-12-22T20:14:00.000Z' });
    const base = EVENING.find((block) => block.kind === 'group')!;
    if (base.kind !== 'group') throw new Error('no group');
    const { container } = render(<LogStream blocks={[{ ...base, entries: [entry] }]} defaultOpen={['keep']} />);
    const details = container.querySelector('[data-log-details]')!;
    expect(details.querySelector('[data-log-formula]')).toHaveTextContent(/4d6.*=11/);
    expect([...details.querySelectorAll('[data-log-dice] [role="img"]')].map((die) => die.getAttribute('aria-label')))
      .toEqual(['d6, rolled 6', 'd6, rolled 5', 'd6, rolled 2, dropped', 'd6, rolled 1, dropped']);
  });

  it('gives every row of a box its own list item, one that does not open too', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(container.querySelectorAll('[data-log-row]').length);
    expect(row(container, 'misty').closest('[role="list"]')).not.toBeNull();
  });

  it('gives the "Poison" effect its symbol here only, never to a damage term', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    expect(row(container, 'poisoned').querySelector('[data-state] svg')).not.toBeNull();
    expect(knownStateIcon('Poison')).toBeFalsy();
  });

  it('moves "just now" on while nothing else happens', () => {
    vi.useFakeTimers();
    const base = EVENING.find((block) => block.kind === 'group' && block.head)!;
    if (base.kind !== 'group' || !base.head) throw new Error('no turn head');
    const { container } = render(<LogStream blocks={[{ ...base, head: { ...base.head, at: new Date().toISOString() } }]} />);
    expect(container.querySelector('time')).toHaveTextContent('just now');
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(container.querySelector('time')).toHaveTextContent('2 min ago');
    vi.useRealTimers();
  });

  it('measures a symbol again only when the symbol or its size changes', () => {
    const measure = vi.fn(() => ({ x: 4, y: 2, width: 16, height: 20 }) as DOMRect);
    const svgs = SVGElement.prototype as SVGElement & { getBBox?: () => DOMRect };
    svgs.getBBox = measure;
    const cut = (size: number, d: string) => createElement(Cut, { size, children: <svg viewBox="0 0 24 24"><path d={d} /></svg> });
    const { rerender } = render(cut(16, 'M4 2h16'));
    rerender(cut(16, 'M4 2h16'));
    expect(measure).toHaveBeenCalledTimes(1);
    rerender(cut(12, 'M4 2h16'));
    rerender(cut(12, 'M4 2v20'));
    expect(measure).toHaveBeenCalledTimes(3);
    delete svgs.getBBox;
  });

  it('says a message\'s full date in a tooltip on its time', () => {
    vi.useFakeTimers();
    const block: LogBlock = { kind: 'message', key: 'm', at: '2026-12-23T19:00:00Z', name: 'Mira', dm: false, own: false, text: 'Hello', whisper: null, state: { kind: 'sent' }, message: {} as never };
    const { container } = render(<LogStream blocks={[block]} />);
    fireEvent.mouseEnter(container.querySelector('time')!.parentElement!);
    act(() => { vi.advanceTimersByTime(500); });
    expect(screen.getByRole('tooltip')).toHaveTextContent(String(new Date(block.at).getFullYear()));
    vi.useRealTimers();
  });
});

describe('a creature\'s own attack in the log', () => {
  it('has its own drawing in the ring and beside its name', () => {
    const blocks = EVENING.map((block) => (block.kind !== 'group' ? block : {
      ...block,
      entries: block.entries.map((e) => ({ ...e, rows: e.rows.map((r) => ({ ...r, ring: { kind: 'symbol' as const, symbol: { kind: 'weapon' as const, name: 'Bite' }, tone: 'plain' as const }, second: [{ kind: 'weapon' as const, name: 'Bite' }] })) })),
    }));
    const { container } = render(<LogStream blocks={blocks} />);
    const fangs = [...container.querySelectorAll<HTMLElement>('span')].filter((s) => s.style.maskImage.includes('fangs') || s.style.maskImage.includes(creatureGlyph('Bite')!));
    // One in each row's ring and one in its second line.
    expect(fangs.length).toBeGreaterThanOrEqual(2);
    expect(container.querySelectorAll('.lucide-sword')).toHaveLength(0);
  });
});

describe('a thing\'s own die in the ring', () => {
  it('is 22 px like the ring\'s other symbols', () => {
    const { container } = render(createElement(LogRing, { ring: { kind: 'symbol', symbol: { kind: 'die', faces: 8, own: true }, tone: 'plain' }, name: 'Hit Die' }));
    expect(container.querySelector<SVGElement>('svg[data-die]')?.style.width).toBe('1.375rem');
  });
});
