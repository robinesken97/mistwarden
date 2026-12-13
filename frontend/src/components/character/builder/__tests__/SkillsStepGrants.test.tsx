// Added for Mistwarden on 2026-12-13.
/** The builder's skills step shows what the chosen features let the player pick, as pills, and nothing when they offer none. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { emptyBuilderState, speciesNumbers } from '@/utils/characterBuilder';
import type { GrantOffer } from '@/utils/profGrants';
import { SkillsStep } from '../abilitySkillSteps';

const offer: GrantOffer = { id: 'class:rogue:expertise#0/0', feature: 'Expertise', what: 'skill', expertise: true, count: 2, from: ['Stealth', 'Perception', 'Insight'], chosen: ['Stealth'] };
const show = (offers: GrantOffer[], set = vi.fn()) => {
  render(<SkillsStep state={emptyBuilderState()} set={set} numbers={speciesNumbers(undefined, undefined)} speciesName="" background={undefined} prog={undefined} offers={offers} />);
  return set;
};

describe('the skills step', () => {
  it('has no card for features that offer nothing', () => {
    show([]);
    expect(screen.queryByText('Given by features')).not.toBeInTheDocument();
  });

  it('offers the pills of a feature and records a pick by its offer id', () => {
    const set = show([offer]);
    const group = screen.getByRole('group', { name: 'Expertise: choose two skills to double' });
    expect(within(group).getByRole('button', { name: 'Stealth' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(group).getByRole('button', { name: 'Insight' }));
    expect(set).toHaveBeenCalledWith({ grantPicks: { 'class:rogue:expertise#0/0': ['Stealth', 'Insight'] } });
    fireEvent.click(within(group).getByRole('button', { name: 'Stealth' }));
    expect(set).toHaveBeenLastCalledWith({ grantPicks: { 'class:rogue:expertise#0/0': [] } });
  });
});
