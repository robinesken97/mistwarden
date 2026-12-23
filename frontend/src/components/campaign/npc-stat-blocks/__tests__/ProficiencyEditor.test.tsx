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

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (name: RegExp, text: string, key: 'Enter' | 'Escape' | 'blur' = 'Enter') => {
  press(name);
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: text } });
  if (key === 'blur') fireEvent.blur(input);
  else fireEvent.keyDown(input, { key });
};
const workings = (name: RegExp) => JSON.parse(screen.getByRole('button', { name }).closest<HTMLElement>('[data-roll-parts]')!.dataset.rollParts!) as {
  terms: { label: string; amount: number }[];
  hints: string[];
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
    type(/^History bonus/, 'abc');
    type(/^History bonus/, '', 'blur');
    expect(onChange).not.toHaveBeenCalled();
    type(/^History bonus/, '99');
    expect(last().skills?.history).toBe(30);
    expect(screen.getByRole('button', { name: 'History bonus +30, set by hand' })).toBeInTheDocument();
    type(/^History bonus/, '', 'blur');
    expect(last().skills?.history).toBeUndefined();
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
    expect(workings(/^Arcana bonus/).hints).toEqual(['Worked out: +2 (INT).']);
    expect(workings(/^Sailing bonus/).hints).toEqual([]);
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
    const pip = screen.getByRole('button', { name: 'Stealth: proficient' });
    const finger = { pointerType: 'touch', pointerId: 1, clientX: 5, clientY: 5, button: 0 };
    fireEvent.pointerDown(pip, finger);
    act(() => { vi.advanceTimersByTime(1000); });
    fireEvent.pointerUp(pip, finger);
    // detail 1: a finger's click; a keyboard's (0) is never swallowed.
    fireEvent.click(pip, { detail: 1 });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(1000); });
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
