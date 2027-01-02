// Added for Mistwarden on 2027-01-02.
/** The species' bonuses in the builder and the change of race: "Custom origin" moves the ones the race has, and a free +1 always has somewhere to go. */
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { chooseOption, optionLabels } from '@/test/select';
import { emptyBuilderState, type BuilderState } from '@/utils/characterBuilder';
import { SRD_SPECIES } from '@/test/srdOrigins';
import { speciesNumbers } from '@/utils/characterBuilder';
import type { SpeciesNumbers } from '@/types/characterOptions';
import { CustomOrigin, FreeBonus } from '../abilitySkillSteps';

vi.mock('@/services/api', () => ({ api: {}, default: {} }));

const of = (name: string, sub?: string) => speciesNumbers(SRD_SPECIES.find((s) => s.name === name), sub);
let now: BuilderState;
function Part({ numbers, start, free }: { numbers: SpeciesNumbers; start?: Partial<BuilderState>; free?: boolean }) {
  const [state, setState] = useState<BuilderState>({ ...emptyBuilderState(), ...start });
  now = state;
  const Of = free ? FreeBonus : CustomOrigin;
  return <Of state={state} set={(patch: Partial<BuilderState>) => setState((s) => ({ ...s, ...patch }))} numbers={numbers} at={0} />;
}
const boxes = () => screen.queryAllByRole('combobox').map((b) => b.getAttribute('aria-label'));
const flip = () => fireEvent.click(screen.getByRole('switch', { name: 'Custom origin' }));

describe('Custom origin', () => {
  it("moves all a Half-Elf has, each to a different ability", () => {
    render(<Part numbers={of('Half-Elf')} />);
    expect(screen.getByText("Place your race's +2, +1 and +1 where you like, if your DM allows it.")).toBeInTheDocument();
    flip();
    expect(boxes()).toEqual(['Custom origin +2', 'Custom origin +1', 'Custom origin +1, number 2']);
    chooseOption(screen.getByRole('combobox', { name: 'Custom origin +2' }), 'strength');
    chooseOption(screen.getByRole('combobox', { name: 'Custom origin +1' }), 'dexterity');
    const last = screen.getByRole('combobox', { name: 'Custom origin +1, number 2' });
    expect(optionLabels(last)).toEqual(['Choose', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma']);
    chooseOption(last, 'wisdom');
    expect(now.customOrigin).toEqual({ strength: 2, dexterity: 1, wisdom: 1 });
    flip();
    expect(now.customOrigin).toBeNull();
  });

  it('is not offered where every ability has the same bonus, or the bonuses are placed freely anyway', () => {
    const { rerender } = render(<Part numbers={of('Human')} />);
    expect(screen.queryByRole('switch')).toBeNull();
    rerender(<Part numbers={{ ...of('Half-Elf'), flexibleAbilities: true }} />);
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('shows what an older draft placed beyond the race, with a warning, and lets it be taken back', () => {
    render(<Part numbers={{ ...of('Half-Elf'), abilityBonuses: [{ ability: 'strength', value: 2 }, { ability: 'constitution', value: 2 }], abilityChoices: undefined }} start={{ customOrigin: { strength: 2, constitution: 1 } }} />);
    expect(boxes()).toEqual(['Custom origin +2', 'Custom origin +2, number 2', 'Custom origin +1']);
    expect(screen.getByText('+2 and +1 placed. Your race gives +2 and +2. Take one back, or keep it if your DM allows it.')).toBeInTheDocument();
    chooseOption(screen.getByRole('combobox', { name: 'Custom origin +1' }), '');
    expect(now.customOrigin).toEqual({ strength: 2 });
    expect(boxes()).toEqual(['Custom origin +2', 'Custom origin +2, number 2']);
  });
});

it('a free +1 beside six fixed ones goes to any ability', () => {
  const six = (['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const).map((ability) => ({ ability, value: 1 }));
  render(<Part free numbers={{ ...of('Human'), abilityBonuses: six, abilityChoices: 1 }} />);
  expect(optionLabels(screen.getByRole('combobox'))).toHaveLength(7);
  chooseOption(screen.getByRole('combobox'), 'wisdom');
  expect(now.speciesChoices).toEqual(['wisdom']);
});
