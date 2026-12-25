// Added for Mistwarden on 2026-12-14.
/** The builder's improvements with the campaign's Feats rule (Campaign.optionalRules): off, no feat in place of an improvement and no extra feat. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import { ImprovementsCard } from '../improvements';
import type { BuilderState } from '@/utils/characterBuilder';
import type { SpeciesNumbers } from '@/types/characterOptions';
import type { ClassProgression } from '@/utils/levelUp';

const prog = { hitDie: 10, savingThrows: [], casterKind: 'none', subclassLevel: 3, levels: Array.from({ length: 20 }, (_, i) => ({ features: i === 3 ? ['Ability Score Improvement'] : [] })) } as unknown as ClassProgression;
const state = {
  cls: { name: 'Fighter', level: 4, hitDie: 10 }, improvements: {}, extraFeats: [], speciesFeats: [], base: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
  speciesChoices: [], customOrigin: null, abilityExtras: [],
} as unknown as BuilderState;
const numbers: SpeciesNumbers = { abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: [] };

afterEach(cleanup);

describe('the builder\'s improvements and the Feats rule', () => {
  it('offers a feat and an extra feat with the rule on', () => {
    render(<ImprovementsCard state={state} set={() => {}} numbers={numbers} prog={prog} feats={[]} />);
    expect(screen.getByRole('radio', { name: 'A feat instead' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Extra feat/ })).toBeInTheDocument();
  });

  it('offers neither with the rule off', () => {
    render(<ImprovementsCard state={state} set={() => {}} numbers={numbers} prog={prog} feats={[]} featsAllowed={false} />);
    expect(screen.getByRole('radio', { name: '+2 to one score' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'A feat instead' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Extra feat/ })).toBeNull();
  });
});

// The campaign's free feat at level 1 (Rules tab, utils/rules/tableRules.ts freeFeatAtLevel1): one feat offered from the start, which stays; only with Feats on.
describe('the builder\'s free feat at level 1', () => {
  it('asks for the slot of the first extra feat when the rule is on and none is there', () => {
    const set = vi.fn();
    render(<ImprovementsCard state={state} set={set} numbers={numbers} prog={prog} feats={[]} freeFeat />);
    expect(set).toHaveBeenCalledWith({ extraFeats: [null] });
  });

  it('shows it as the level 1 feat, without a remove button, and the extra feats after it as before', () => {
    const withSlots = { ...state, extraFeats: [null, null] } as unknown as BuilderState;
    render(<ImprovementsCard state={withSlots} set={() => {}} numbers={numbers} prog={prog} feats={[]} freeFeat />);
    const free = screen.getByRole('group', { name: 'Level 1 feat' });
    expect(within(free).queryByRole('button', { name: /Remove extra feat/ })).toBeNull();
    const extra = screen.getByRole('group', { name: 'Extra feat 2' });
    expect(within(extra).getByRole('button', { name: /Remove extra feat/ })).toBeInTheDocument();
  });

  it('offers nothing of the kind with the rule off, or with Feats off', () => {
    const set = vi.fn();
    render(<ImprovementsCard state={state} set={set} numbers={numbers} prog={prog} feats={[]} />);
    expect(set).not.toHaveBeenCalled();
    cleanup();
    render(<ImprovementsCard state={state} set={set} numbers={numbers} prog={prog} feats={[]} freeFeat featsAllowed={false} />);
    expect(set).not.toHaveBeenCalled();
    expect(screen.queryByRole('group', { name: 'Level 1 feat' })).toBeNull();
  });
});
