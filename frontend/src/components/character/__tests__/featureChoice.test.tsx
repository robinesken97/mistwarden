// Added for Mistwarden on 2027-01-02.
/** A feature's choices in the builder and the level-up: a press past the number is taken with a warning, never swapped for an earlier pick, and every pick can be taken back. */
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChoicePart, GrantPicker } from '../FeatureChoice';
import { FeatDetails } from '../builder/improvements';
import { addPicks, withPicks, type FeaturePicks } from '@/utils/featureChoices';
import { sheetChoices, type MappingRow } from '@/utils/rules/effects';
import type { GrantOffer } from '@/utils/profGrants';
import type { FeatRow } from '@/types/characterOptions';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

vi.mock('@/services/api', () => ({ api: {}, default: {} }));

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const on = (name: string | RegExp) => screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true';
const OVER = '3 of 2 chosen. Take one back, or keep it if your DM allows it.';

describe('a choice of proficiencies', () => {
  const Picker = ({ from }: { from: string[] }) => {
    const [chosen, setChosen] = useState<string[]>([]);
    const offer: GrantOffer = { id: 'x', feature: 'Expertise', what: 'skill', expertise: true, count: 2, from, chosen };
    return <GrantPicker offer={offer} onPick={setChosen} />;
  };

  it.each([['pills', ['Arcana', 'History', 'Nature']], ['rows', ['Arcana', 'History', 'Nature', 'Stealth', 'Insight', 'Medicine']]])('takes one past the number and warns (%s)', (_form, from) => {
    render(<Picker from={from} />);
    press('Arcana');
    press('History');
    expect(screen.queryByText(OVER)).toBeNull();
    press('Nature');
    expect(['Arcana', 'History', 'Nature'].map(on)).toEqual([true, true, true]);
    expect(screen.getByText(OVER)).toBeInTheDocument();
    press('Arcana');
    expect(['Arcana', 'History', 'Nature'].map(on)).toEqual([false, true, true]);
    expect(screen.queryByText(OVER)).toBeNull();
  });
});

describe("one of the sheet's choices", () => {
  const FEATURE = 'class:test class:rune choice';
  const rows: MappingRow[] = [{ kind: 'class', owner: 'test class', name: 'rune choice', mapping: { choice: { name: 'Rune Choice', count: 1, options: [{ name: 'Ward Rune' }, { name: 'Late Rune', prereq: { level: 4 } }] } } }];
  const base = { classes: [{ name: 'Test Class', level: 1 }], level: 1, featuresAndTraits: [] };
  const Part = () => {
    const [picks, setPicks] = useState<FeaturePicks>({});
    const made = withPicks(base, rows, picks);
    return <ChoicePart choice={sheetChoices(made.sheet, rows).find((v) => v.feature === FEATURE)!} sheet={made.sheet} rows={rows} campaignId={null} onSteps={(feature, steps) => setPicks((p) => addPicks(p, feature, steps))} />;
  };

  it('takes an option without its prerequisite and one past the number, says both, and gives each back', async () => {
    render(<Part />);
    expect(screen.getByText('Needs level 4')).toBeInTheDocument();
    press(/Late Rune/);
    expect(await screen.findByText('Late Rune needs level 4. Take it back, or keep it if your DM allows it.')).toBeInTheDocument();
    // The row still carries its reason.
    expect(screen.getByText('Needs level 4')).toBeInTheDocument();
    press(/Ward Rune/);
    expect(await screen.findByText('2 of 1 chosen. Take one back, or keep it if your DM allows it.')).toBeInTheDocument();
    expect([on(/Late Rune/), on(/Ward Rune/)]).toEqual([true, true]);
    press(/Late Rune/);
    expect([on(/Late Rune/), on(/Ward Rune/)]).toEqual([false, true]);
    expect(screen.queryByText(/if your DM allows it/)).toBeNull();
  });
});

it('a feat taken without its prerequisite says so under its text', () => {
  const feat = { id: 'g', name: 'Grappler', source: 'srd', description: 'Test.', data: { prerequisite: 'Strength 13 or higher' } } as unknown as FeatRow;
  const sheet = (score: number) => ({ stats: { strength: { score, modifier: 0 } }, featuresAndTraits: [] }) as unknown as FifthEditionCharacterData;
  const details = (score: number) => <FeatDetails feat={{ id: 'g', name: 'Grappler' }} feats={[feat]} onChange={() => {}} facts={{ sheet: sheet(score), species: [] }} />;
  const { rerender } = render(details(10));
  expect(screen.getByText('Grappler needs Strength 13 or higher. Take it back, or keep it if your DM allows it.')).toBeInTheDocument();
  rerender(details(13));
  expect(screen.queryByText(/if your DM allows it/)).toBeNull();
});
