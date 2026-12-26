// Added for Mistwarden on 2026-12-13.
/** The builder's skills step shows what the chosen features let the player pick, as pills, and nothing when they offer none. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { emptyBuilderState, speciesNumbers } from '@/utils/characterBuilder';
import type { GrantOffer } from '@/utils/profGrants';
import { SkillsStep } from '../abilitySkillSteps';
import { sheetChoices } from '@/utils/rules/effects';

const offer: GrantOffer = { id: 'class:rogue:expertise#0/0', feature: 'Expertise', what: 'skill', expertise: true, count: 2, from: ['Stealth', 'Perception', 'Insight'], chosen: ['Stealth'] };
const show = (offers: GrantOffer[], set = vi.fn(), sheet?: unknown) => {
  render(<SkillsStep state={emptyBuilderState()} set={set} numbers={speciesNumbers(undefined, undefined)} speciesName="" background={undefined} prog={undefined} offers={offers}
    sheet={sheet} rows={[]} choices={sheet ? sheetChoices(sheet, []) : []} picks={{}} campaignId={null} />);
  return set;
};

describe('the skills step', () => {
  it('has no card for features that offer nothing', () => {
    show([]);
    expect(screen.queryByRole('heading', { name: /Expertise/ })).not.toBeInTheDocument();
  });

  it('offers the pills of a feature and records a pick by its offer id', () => {
    const set = show([offer]);
    // The level-up's form: the feature's row, then a head naming what is chosen.
    expect(screen.getByText('Expertise')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Skills to double.*1 of 2/ })).toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Expertise: choose two skills to double' });
    expect(within(group).getByRole('button', { name: 'Stealth' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(group).getByRole('button', { name: 'Insight' }));
    expect(set).toHaveBeenCalledWith({ grantPicks: { 'class:rogue:expertise#0/0': ['Stealth', 'Insight'] } });
    fireEvent.click(within(group).getByRole('button', { name: 'Stealth' }));
    expect(set).toHaveBeenLastCalledWith({ grantPicks: { 'class:rogue:expertise#0/0': [] } });
  });

  it('offers a feature\'s choice and records the pick', () => {
    const set = show([], vi.fn(), { classes: [{ name: 'Fighter', level: 1 }], level: 1, featuresAndTraits: [{ name: 'Fighting Style', description: '' }] });
    // A choice that is all the feature asks is said once, in the feature's row: no head of its own.
    expect(screen.queryByRole('heading', { name: /Options/ })).not.toBeInTheDocument();
    expect(screen.getByText('0 of 1 chosen')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Archery/ }));
    expect(set).toHaveBeenCalledWith({ choicePicks: { 'class:fighter:fighting style': [{ action: 'pick', feature: 'class:fighter:fighting style', option: 'Archery' }] } });
  });
});
