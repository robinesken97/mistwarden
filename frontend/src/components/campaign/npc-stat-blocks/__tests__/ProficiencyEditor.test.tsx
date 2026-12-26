// Added for Mistwarden on 2026-12-23.
import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NpcStatBlock } from '@/types';
import ProficiencyEditor from '../ProficiencyEditor';

const DRAGON = {
  name: 'Adult Black Dragon',
  challengeRating: '14',
  abilities: { str: 23, dex: 14, con: 21, int: 14, wis: 13, cha: 17 },
  savingThrows: { dex: 7 },
  skills: { perception: 12, stealth: 7, arcana: 25, athletics: 9, Sailing: 7 },
  proficiencies: {
    saves: { dex: 'proficient' },
    skills: { perception: 'expertise', stealth: 'proficient', arcana: 'custom', athletics: 'custom', Sailing: 'custom' },
  },
} as unknown as NpcStatBlock;

function setup(start: NpcStatBlock = DRAGON) {
  const onChange = vi.fn<(s: NpcStatBlock) => void>();
  function Host() {
    const [statBlock, setStatBlock] = useState(start);
    return <ProficiencyEditor statBlock={statBlock} onChange={(next) => { onChange(next); setStatBlock(next); }} />;
  }
  render(<Host />);
  return { onChange, last: () => onChange.mock.calls[onChange.mock.calls.length - 1][0] };
}

const finger = { pointerType: 'touch', pointerId: 1, clientX: 5, clientY: 5, button: 0 };
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
/** A finger held still on `on` until the breakdown is open, then lifted; `detail: 1` is a finger's click, a keyboard's (0) is never swallowed. */
const longPress = (on: HTMLElement) => {
  fireEvent.pointerDown(on, finger);
  wait(1000);
  fireEvent.pointerUp(on, finger);
  fireEvent.click(on, { detail: 1 });
};
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (name: RegExp, text: string, key: 'Enter' | 'Escape' | 'blur' = 'Enter') => {
  press(name);
  const input = screen.getByRole('spinbutton');
  fireEvent.change(input, { target: { value: text } });
  if (key === 'blur') fireEvent.blur(input);
  else fireEvent.keyDown(input, { key });
};
const workings = (name: RegExp) => JSON.parse(screen.getByRole('button', { name }).closest<HTMLElement>('[data-roll-parts]')!.dataset.rollParts!) as {
  terms: { label: string; amount: number }[];
  worked?: { label: string; amount: number };
};

afterEach(() => vi.useRealTimers());

describe('ProficiencyEditor', () => {
  it('steps a pip none, proficient, expertise, none, for skills and saves', () => {
    const { last } = setup();
    for (const [state, value] of [['not proficient', 7], ['proficient', 12], ['expertise', undefined]] as const) {
      press(`Deception: ${state}`);
      expect(last().skills?.deception).toBe(state === 'expertise' ? undefined : value === 7 ? 8 : 13);
    }
    press('STR save: not proficient');
    expect(last().proficiencies?.saves?.str).toBe('proficient');
  });

  it('makes a typed row proficient on a press and drops the typed number', () => {
    const { last } = setup();
    press('Arcana: set by hand');
    expect(last().proficiencies?.skills?.arcana).toBe('proficient');
    expect(last().skills?.arcana).toBe(7);
  });

  it('writes only a changed number, clamps it, and takes typing back on Escape', () => {
    const { onChange, last } = setup();
    type(/^History bonus/, '+2', 'blur');
    type(/^History bonus/, '19', 'Escape');
    press(/^History bonus/);
    // What the browser cannot read comes as "": that is not an emptied field.
    const input = screen.getByRole('spinbutton');
    Object.defineProperty(input, 'validity', { value: { badInput: true } });
    fireEvent.blur(input);
    type(/^History bonus/, '', 'blur');
    expect(onChange).not.toHaveBeenCalled();
    type(/^History bonus/, '99');
    expect(last().skills?.history).toBe(30);
    expect(screen.getByRole('button', { name: 'History bonus +30, set by hand' })).toBeInTheDocument();
    type(/^History bonus/, '', 'blur');
    expect(last().skills?.history).toBeUndefined();
  });

  it('takes a minus and a plain figure, and gives Enter to nobody else', () => {
    const { last } = setup();
    press(/^History bonus/);
    const input = screen.getByRole('spinbutton');
    // No inputMode: the iPhone's pad for "numeric" has no minus.
    expect(input).not.toHaveAttribute('inputmode');
    expect(input).toHaveValue(2);
    fireEvent.change(input, { target: { value: '-1' } });
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false);
    expect(last().skills?.history).toBe(-1);
  });

  it('keeps Escape from the dialog round it', () => {
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    setup();
    type(/^History bonus/, '5', 'Escape');
    document.removeEventListener('keydown', outer);
    expect(outer).not.toHaveBeenCalled();
  });

  it('types the proficiency bonus, 0 to 9, and follows the CR again once emptied', () => {
    const { onChange, last } = setup();
    type(/^Proficiency bonus/, '', 'blur');
    expect(onChange).not.toHaveBeenCalled();
    type(/^Proficiency bonus/, '12');
    expect(last().proficiencies?.bonusOverride).toBe(9);
    expect(screen.getByText('Set by hand')).toBeInTheDocument();
    type(/^Proficiency bonus/, '');
    expect(last().proficiencies?.bonusOverride).toBeUndefined();
    expect(screen.getByText('From CR 14')).toBeInTheDocument();
  });

  it('warns about numbers too high and too low for the CR', () => {
    setup();
    expect(screen.getByText('Arcana +25 is high for CR 14. Empty it for +2.')).toBeInTheDocument();
    expect(screen.queryByText(/Athletics .* for CR/)).toBeNull();
    type(/^History bonus/, '-20');
    expect(screen.getByText('History \u221220 is low for CR 14. Empty it for +2.')).toBeInTheDocument();
  });

  it('keeps an imported skill editable, and only the X removes it', () => {
    const { onChange, last } = setup();
    type(/^Sailing bonus/, '', 'blur');
    expect(onChange).not.toHaveBeenCalled();
    type(/^Sailing bonus/, '4');
    expect(last().skills?.Sailing).toBe(4);
    press('Remove Sailing');
    expect(last().skills?.Sailing).toBeUndefined();
    expect(screen.queryByText('Imported skills')).toBeNull();
  });

  it('breaks a number down into parts that add up to it', () => {
    setup();
    const amounts = (name: RegExp) => workings(name).terms.map((t) => [t.label, t.amount]);
    expect(amounts(/^History bonus/)).toEqual([['Intelligence', 2]]);
    expect(amounts(/^Stealth bonus/)).toEqual([['Dexterity', 2], ['Proficiency', 5]]);
    expect(amounts(/^Perception bonus/)).toEqual([['Wisdom', 1], ['Expertise', 10]]);
    expect(amounts(/^DEX save bonus/)).toEqual([['Dexterity', 2], ['Proficiency', 5]]);
    expect(amounts(/^Arcana bonus/)).toEqual([['Set by hand', 25]]);
    expect(workings(/^Arcana bonus/).worked).toMatchObject({ label: 'Intelligence', amount: 2 });
    expect(workings(/^Sailing bonus/).worked).toBeUndefined();
  });

  it('shows the parts under a resting mouse', () => {
    vi.useFakeTimers();
    setup();
    fireEvent.pointerOver(screen.getByText('Stealth'), { pointerType: 'mouse' });
    act(() => { vi.advanceTimersByTime(500); });
    expect(screen.getByRole('tooltip')).toHaveTextContent('Proficiency');
  });

  it('shows the parts on a long press without changing the pip, until the next tap', () => {
    vi.useFakeTimers();
    const { onChange } = setup();
    longPress(screen.getByRole('button', { name: 'Stealth: proficient' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    wait(1000);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('closes a long press tooltip on a scroll', () => {
    vi.useFakeTimers();
    setup();
    longPress(screen.getByRole('button', { name: 'Stealth: proficient' }));
    fireEvent.scroll(window);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('opens no field on a long press on a number', () => {
    vi.useFakeTimers();
    setup();
    longPress(screen.getByRole('button', { name: /^Stealth bonus/ }));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Proficiency');
    expect(screen.queryByRole('spinbutton')).toBeNull();
  });

  it('opens nothing under a finger that scrolls', () => {
    vi.useFakeTimers();
    setup();
    const pip = screen.getByRole('button', { name: 'Stealth: proficient' });
    fireEvent.pointerDown(pip, finger);
    wait(100);
    fireEvent.pointerCancel(pip, finger);
    wait(1000);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows the parts on keyboard focus, a typed number with what it would be', () => {
    vi.useFakeTimers();
    setup();
    act(() => { screen.getByRole('button', { name: /^Arcana bonus/ }).focus(); });
    wait(500);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Worked out');
    expect(screen.getByRole('tooltip')).toHaveTextContent('INT');
  });

  it('shows no parts over a number that was just typed', () => {
    vi.useFakeTimers();
    setup();
    press(/^Stealth bonus/);
    const input = screen.getByRole('spinbutton');
    fireEvent.change(input, { target: { value: '9' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    wait(1000);
    expect(screen.getByRole('button', { name: /^Stealth bonus/ })).toHaveFocus();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows no parts while a number is being typed, by focus or by hover', () => {
    vi.useFakeTimers();
    setup();
    press(/^Stealth bonus/);
    wait(1000);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.pointerOver(screen.getByText('Stealth'), { pointerType: 'mouse' });
    wait(1000);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('moves the focus from a removed row to the next, the one before, then the editor', () => {
    setup({ ...DRAGON, skills: { ...DRAGON.skills, Brewing: 3, Cooking: 4 }, proficiencies: { skills: { Sailing: 'custom', Brewing: 'custom', Cooking: 'custom' } } } as unknown as NpcStatBlock);
    const names = screen.getAllByRole('button', { name: /^Remove / }).map((x) => x.getAttribute('aria-label')!.slice('Remove '.length));
    const bonusOf = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name} bonus`) });
    press(`Remove ${names[0]}`);
    expect(bonusOf(names[1])).toHaveFocus();
    press(`Remove ${names[2]}`);
    expect(bonusOf(names[1])).toHaveFocus();
    press(`Remove ${names[1]}`);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toContainElement(screen.getByText('Saving throws'));
  });
});
