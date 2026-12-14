// Added for Mistwarden on 2026-12-14.
/** The builder's improvements with the campaign's Feats rule (Campaign.optionalRules): off, no feat in place of an improvement and no extra feat. */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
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
    expect(screen.getByRole('radio', { name: 'Feat' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Extra feat/ })).toBeInTheDocument();
  });

  it('offers neither with the rule off', () => {
    render(<ImprovementsCard state={state} set={() => {}} numbers={numbers} prog={prog} feats={[]} featsAllowed={false} />);
    expect(screen.getByRole('radio', { name: '+2 to one' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Feat' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Extra feat/ })).toBeNull();
  });
});
