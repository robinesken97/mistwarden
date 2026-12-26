// Added for Mistwarden on 2026-12-25.
// 5d S6c: the head tells what AC, Speed and Initiative are made of, flags a typed number or missing armor data, shows the other
// movement speeds and Initiative's advantage.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from '@/stores/gameStore';
import Sheet from '../Sheet';
import { aldric, bear, character, effect, inForm } from './fixtures';

vi.mock('@/components/character-sheets/fifth-edition/components/LibraryLink', async (original) => ({ ...(await original<object>()), useLinkedItems: () => ({ linked: [] }) }));
vi.mock('../states/FootStrips', () => ({ default: () => null }));
const menu = vi.hoisted(() => vi.fn());
vi.mock('../SheetMenu', () => ({ default: () => <button type="button" data-sheet-menu="" onClick={menu}>menu</button> }));

const plate = { name: 'Chain Mail', equipped: true, armor: { kind: 'heavy', base: 16 } };
const shield = { name: 'Shield', equipped: true, armor: { kind: 'shield', base: 2 } };
const computed = { ...aldric, inventory: [plate, shield], acMode: 'computed', baseSpeed: 30, speedMode: 'computed' };

const speeds = (...list: [string, number][]) => useGameStore.setState({
  effects: list.map(([kind, value]) => effect(`${kind} spell`, { effect: { name: `${kind} spell`, source: { kind: 'spell', name: `${kind} spell` }, modifiers: [{ kind: 'set', target: `speed.${kind}`, value }] } } as never)),
});

const fact = (word: string) => document.querySelector<HTMLElement>(`[data-head-facts] [aria-label^="${word} "]`)!;
const wait = (ms = 400) => act(() => { vi.advanceTimersByTime(ms); });
const tips = () => screen.queryAllByRole('tooltip').filter((el) => el.hasAttribute('data-roll-parts-tip'));
const hover = (word: string) => { fireEvent.pointerOver(fact(word), { pointerType: 'mouse' }); wait(); return tips().map((t) => t.textContent).join(''); };
const leave = (word: string) => fireEvent.pointerOut(fact(word), { pointerType: 'mouse' });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); useGameStore.setState({ effects: [] }); });

describe('what the head tells of its figures', () => {
  it('shows the parts of AC, Speed and Initiative on a hover, one tooltip without the roll hint on a value that does not roll', () => {
    render(<Sheet character={character(computed)} onRoll={vi.fn()} />);
    expect(hover('AC')).toBe('AC 18Chain Mail 16Shield +2');
    expect(tips()).toHaveLength(1);
    leave('AC');
    expect(tips()).toHaveLength(0);
    expect(hover('Speed')).toContain('Base 30');
    leave('Speed');
    // Initiative rolls: the sheet's own card, once.
    expect(hover('Initiative')).toBe('Initiative +0Dexterity +0');
    expect(tips()).toHaveLength(1);
  });

  it('gives a reader who cannot roll the same parts, Initiative included', () => {
    render(<Sheet character={character(computed)} />);
    expect(hover('AC')).toContain('Chain Mail 16');
    leave('AC');
    expect(hover('Initiative')).toContain('Dexterity +0');
  });

  it('opens them on a long press and keeps them after the finger lifts, without opening the head menu', () => {
    render(<Sheet character={character(computed)} onRoll={vi.fn()} />);
    const ac = fact('AC');
    fireEvent.pointerDown(ac, { pointerType: 'touch', pointerId: 1, isPrimary: true });
    wait(600);
    expect(fireEvent.contextMenu(ac)).toBe(false);
    fireEvent.pointerUp(ac, { pointerType: 'touch', pointerId: 1 });
    fireEvent.pointerOut(ac, { pointerType: 'touch', pointerId: 1 });
    expect(tips()).toHaveLength(1);
    expect(menu).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body, { pointerType: 'touch', pointerId: 2 });
    expect(tips()).toHaveLength(0);
    // A mouse's right click still opens the head's menu there.
    fireEvent.contextMenu(ac);
    expect(menu).toHaveBeenCalledTimes(1);
  });

  it('marks a typed number and says what it would be, and says when armor data is missing', () => {
    const view = render(<Sheet character={character({ ...computed, acMode: undefined, armorClass: 15 })} />);
    expect(fact('AC').getAttribute('aria-label')).toBe('AC 15, typed by hand');
    expect(fact('AC').querySelector('[data-fact-mark="typed"]')).toBeTruthy();
    expect(hover('AC')).toMatch(/Set by hand 15Worked out 18/);
    view.unmount();

    const bare = [{ name: 'Mithral Armor', equipped: true, notes: 'AC 16, Heavy Armor' }];
    render(<Sheet character={character({ ...computed, inventory: bare })} />);
    expect(fact('AC').querySelector('[data-fact-mark="missing"]')).toBeTruthy();
    expect(hover('AC')).toContain('Armor in use has no armor data, so the sum leaves it out.');
  });

  it('marks nothing on a worked-out number', () => {
    render(<Sheet character={character(computed)} />);
    expect(document.querySelector('[data-fact-mark]')).toBeNull();
  });

  it('lists the other speeds and shows the fastest at the figure where it beats walking', () => {
    speeds(['swim', 20], ['fly', 60]);
    render(<Sheet character={character(computed)} />);
    expect(fact('Speed').getAttribute('aria-label')).toBe('Speed 30, fly 60 ft');
    expect(fact('Speed').querySelector('[data-fact-mark="fly"]')!.textContent).toBe('60');
    const tip = hover('Speed');
    expect(tip).toContain('Fly 60');
    expect(tip).toContain('Swim 20');
  });

  it('keeps a slower speed in the tooltip only', () => {
    speeds(['swim', 20]);
    render(<Sheet character={character(computed)} />);
    expect(fact('Speed').querySelector('[data-fact-mark]')).toBeNull();
    expect(hover('Speed')).toContain('Swim 20');
  });

  it('tells a form\'s own Armor Class and ways to move, and marks nothing typed there', () => {
    const form = { ...bear, acTerms: [{ label: 'Natural armor', amount: 11, base: true as const }], speeds: { walk: 30, swim: 40 }, printed: { armorDescription: 'natural armor' } } as typeof bear;
    render(<Sheet character={inForm()} form={form} />);
    expect(hover('AC')).toContain('Natural armor 11');
    expect(tips()[0]!.textContent).toContain('natural armor');
    leave('AC');
    expect(hover('Speed')).toContain('Swim 40');
    expect(fact('Speed').querySelector('[data-fact-mark="swim"]')!.textContent).toBe('40');
    expect(fact('AC').querySelector('[data-fact-mark]')).toBeNull();
  });

  it('says advantage on Initiative, and that it is cancelled', () => {
    const view = render(<Sheet character={character({ ...computed, initiativeAdvantage: true, conditions: [] })} onRoll={vi.fn()} />);
    expect(fact('Initiative').getAttribute('aria-label')).toBe('Initiative +0, with advantage');
    expect(fact('Initiative').querySelector('[data-fact-mark="advantage"]')).toBeTruthy();
    expect(hover('Initiative')).toContain('With advantage.');
    view.unmount();

    render(<Sheet character={character({ ...computed, initiativeAdvantage: true, conditions: ['Poisoned'] })} />);
    expect(fact('Initiative').querySelector('[data-fact-mark]')).toBeNull();
    expect(hover('Initiative')).toContain('Advantage cancelled.');
  });

  const figures = () => Object.fromEntries(Array.from(document.querySelectorAll('[data-head-facts] > *')).map((el) => [
    el.getAttribute('aria-label')!.split(' ')[0], el.querySelector('.text-2xl')!.textContent]));

  it('stops every way to move under a condition that stops the speed, the sheet\'s or the token\'s', () => {
    speeds(['fly', 60]);
    for (const extra of [{ character: character({ ...computed, conditions: ['Grappled'] }) }, { character: character(computed), rollRules: { tokenConditions: ['Grappled'] } as never }]) {
      render(<Sheet {...extra} />);
      expect(figures().Speed).toBe('0');
      expect(fact('Speed').getAttribute('aria-label')).toBe('Speed 0');
      expect(fact('Speed').querySelector('[data-fact-mark]')).toBeNull();
      const tip = hover('Speed');
      expect(tip).toContain('Grappled');
      expect(tip).toContain('Fly 0');
      expect(document.getElementById(fact('Speed').getAttribute('aria-describedby')!)!.textContent!.match(/Grappled/g)).toHaveLength(1);
      cleanup();
    }
  });

  it('stops a form\'s walking, climbing and swimming too', () => {
    const form = { ...bear, speeds: { walk: 40, swim: 60, climb: 30 } } as typeof bear;
    render(<Sheet character={inForm()} form={form} rollRules={{ tokenConditions: ['Restrained'] } as never} />);
    expect(figures()).toMatchObject({ Walk: '0', Climb: '0' });
    expect(fact('Walk').querySelector('[data-fact-mark]')).toBeNull();
    expect(hover('Walk')).toContain('Swim 0');
  });

  it('takes the load off a typed speed and says so', () => {
    const loaded = { ...aldric, speed: 30, inventory: [{ name: 'Anvil', weight: 200, quantity: 1 }] };
    render(<Sheet character={character(loaded)} rollRules={{ rules: { encumbrance: 'variant' } } as never} />);
    expect(figures().Speed).toBe('10');
    expect(hover('Speed')).toMatch(/Set by hand 30Heavily encumbered -20/);
  });

  it('counts exhaustion on a typed speed and a typed maximum, and says so', () => {
    const tired = (exhaustionLevel: number) => ({ ...aldric, speed: 30, speedMode: 'manual' as const, exhaustionLevel, hp: { ...aldric.hp!, maximum: 41, current: 20 } });
    const view = render(<Sheet character={character(tired(4))} />);
    expect(figures().Speed).toBe('15');
    expect(hover('Speed')).toMatch(/Set by hand 30Exhaustion 4 -15/);
    expect(document.body.textContent).toContain('max 20 while exhausted');
    view.unmount();
    render(<Sheet character={character(tired(5))} />);
    expect(figures().Speed).toBe('0');
  });

  it('shows a speed of 0 as a figure with its parts', () => {
    render(<Sheet character={character({ ...aldric, speed: 0 })} />);
    expect(figures().Speed).toBe('0');
    expect(hover('Speed')).toContain('Set by hand 0');
  });

  it('opens the parts of a fact the keyboard reaches', () => {
    render(<Sheet character={character(computed)} />);
    act(() => { fact('AC').focus(); });
    wait();
    expect(tips()[0]!.textContent).toContain('Chain Mail 16');
    act(() => { fact('AC').blur(); });
    expect(tips()).toHaveLength(0);
  });

  it('tells a screen reader the parts, what was worked out, the other speeds and the notes', () => {
    speeds(['swim', 20]);
    render(<Sheet character={character({ ...computed, acMode: undefined, armorClass: 15, initiativeAdvantage: true, conditions: [] })} onRoll={vi.fn()} />);
    const described = (word: string) => document.getElementById(fact(word).getAttribute('aria-describedby')!)!;
    expect(described('AC').textContent).toBe('Set by hand 15. Worked out: AC 18.');
    expect(described('Speed').textContent).toBe('30. Swim 20 ft.');
    expect(described('Initiative').textContent).toBe('Dexterity +0. With advantage.');
    expect(described('AC').className).toBe('sr-only');
    expect(fact('Prof.').getAttribute('aria-describedby')).toBeNull();
  });

  it('counts a token\'s condition against Initiative\'s advantage', () => {
    render(<Sheet character={character({ ...computed, initiativeAdvantage: true, conditions: [] })} rollRules={{ tokenConditions: ['Poisoned'] } as never} onRoll={vi.fn()} />);
    expect(fact('Initiative').querySelector('[data-fact-mark]')).toBeNull();
    expect(fact('Initiative').getAttribute('aria-label')).toBe('Initiative +0, advantage cancelled');
  });

  it('says what the click rolls: an effect that hinders Dexterity cancels the advantage, stacking exhaustion does not', () => {
    const sheet = { ...computed, initiativeAdvantage: true, conditions: [] };
    useGameStore.setState({ effects: [effect('Hex', { effect: { name: 'Hex', source: { kind: 'spell', name: 'Hex' }, modifiers: [{ kind: 'roll', on: { kind: 'check', ability: 'dex' }, mode: 'dis' }] } } as never)] });
    const view = render(<Sheet character={character(sheet)} onRoll={vi.fn()} />);
    expect(fact('Initiative').getAttribute('aria-label')).toBe('Initiative +0, advantage cancelled');
    view.unmount();
    useGameStore.setState({ effects: [] });
    render(<Sheet character={character({ ...sheet, exhaustionLevel: 1 })} rollRules={{ rules: { exhaustion: '2024-stacking' } } as never} onRoll={vi.fn()} />);
    expect(fact('Initiative').querySelector('[data-fact-mark="advantage"]')).toBeTruthy();
  });

  it.each([
    ['with advantage', true, [], 'Advantage', '2d20kh1+0'],
    ['with advantage and Poisoned, which cancel', true, ['Poisoned'], 'Normal', '1d20+0'],
    ['Poisoned', false, ['Poisoned'], 'Disadvantage', '2d20kl1+0'],
  ])('opens Initiative\'s roll menu in the mode a click rolls (%s)', (_, initiativeAdvantage, conditions, mode, rolled) => {
    const onRoll = vi.fn();
    render(<Sheet character={character({ ...computed, initiativeAdvantage, conditions })} onRoll={onRoll} />);
    fireEvent.click(fact('Initiative'));
    fireEvent.contextMenu(fact('Initiative'));
    expect(screen.getByRole('radio', { checked: true }).textContent).toBe(mode);
    fireEvent.click(screen.getByRole('button', { name: /^Roll 1d20/ }));
    expect(onRoll.mock.calls[0]![0]).toBe(rolled);
    expect(onRoll.mock.calls[1]).toEqual(onRoll.mock.calls[0]);
  });
});

describe('the card of a roll (bogen-final/saves-3x.png)', () => {
  it('names the roll with its figure, then one part a row, the dice an effect adds under its source', () => {
    useGameStore.setState({ effects: [effect('Bless', { effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }] } } as never)] });
    render(<Sheet character={character(computed)} onRoll={vi.fn()} />);
    fireEvent.pointerOver(document.querySelector('[aria-label^="Wisdom saving throw"]')!, { pointerType: 'mouse' });
    wait();
    const [card] = tips();
    expect(card!.textContent).toMatch(/^WIS save [+-]\d+Wisdom [+-]\d+.*Bless \+1d4$/);
    expect(card!.textContent).not.toContain('Click to roll');
  });
});

it('gives the head\'s buttons a focus ring a keyboard can see', () => {
  render(<Sheet character={character(computed)} onRoll={vi.fn()} />);
  // An outline colour and width alone draw nothing here: the button starts out without an outline style.
  expect(fact('Initiative').className).toContain('focus-visible:outline-solid');
});
