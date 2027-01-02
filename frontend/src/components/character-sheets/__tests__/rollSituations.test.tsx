// Added for Mistwarden on 2027-01-01.
/**
 * The switch a feature adds to a check's roll menu for what the app cannot know (rules/effects/model.ts `situation`): SRD 5.1
 * Stonecunning, Favored Enemy and Natural Explorer, off until the player says it holds.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { rollTarget, useSheetRolls, type RollTest } from '../useSheetRolls';
import { collectModifiers, rollNotes, situationOffers } from '@/utils/rules/effects/evaluate';

type Sheet = Record<string, unknown>;
const dwarf = (history: object = {}): Sheet => ({ classes: [{ name: 'Fighter', level: 5 }], proficiencyBonus: 3, skills: { history }, featuresAndTraits: [{ name: 'Stonecunning' }] });
const ranger = (skills: object = {}): Sheet => ({ classes: [{ name: 'Ranger', level: 5 }], proficiencyBonus: 3, skills, featuresAndTraits: [{ name: 'Favored Enemy (Beasts)' }, { name: 'Natural Explorer (Forest)' }] });
const HISTORY: RollTest = { kind: 'check', ability: 'intelligence', skill: 'history' };
const SURVIVAL: RollTest = { kind: 'check', ability: 'wisdom', skill: 'survival' };

function Host({ sheet, purpose, test, onRoll, automation }: { sheet: Sheet; purpose: string; test: RollTest; onRoll: (expression: string, purpose: string) => void; automation?: string }) {
  const { rollTest, rootProps, menu } = useSheetRolls(onRoll, 'FIFTH_EDITION', 'normal', undefined, {
    sheet, effects: collectModifiers({ sheet }), testOf: () => test, ...(automation && { automation: { conditionsOnRolls: automation } }),
  });
  return <div {...rootProps}><button type="button" {...rollTarget('1d20+2', purpose, 'FIFTH_EDITION')} onClick={() => rollTest('1d20+2', purpose, test)}>Roll it</button>{menu}</div>;
}
const open = (sheet: Sheet, purpose: string, test: RollTest, automation?: string) => {
  const onRoll = vi.fn();
  render(<Host sheet={sheet} purpose={purpose} test={test} onRoll={onRoll} automation={automation} />);
  fireEvent.contextMenu(screen.getByText('Roll it'));
  return onRoll;
};
const rollIt = async () => userEvent.click(screen.getByRole('button', { name: /^Roll .*(Check|1d20|2d20)/ }));

describe('Stonecunning on a History check', () => {
  it('adds double the proficiency bonus once switched on, and nothing before', async () => {
    const onRoll = open(dwarf(), 'History Check', HISTORY);
    expect(screen.getByRole('switch', { name: 'Stonecunning' })).not.toBeChecked();
    await userEvent.click(screen.getByRole('switch', { name: 'Stonecunning' }));
    expect(screen.getByRole('button', { name: /^Roll .*6/ })).toBeInTheDocument();
    await rollIt();
    expect(onRoll).toHaveBeenCalledWith('1d20+2+6', 'History Check (Stonecunning: double proficiency)');
  });

  it('left off, and on a plain click, the roll is as it was', async () => {
    const onRoll = open(dwarf(), 'History Check', HISTORY);
    await rollIt();
    expect(onRoll).toHaveBeenLastCalledWith('1d20+2', 'History Check');
    await userEvent.click(screen.getByText('Roll it'));
    expect(onRoll).toHaveBeenLastCalledWith('1d20+2', 'History Check');
  });

  it('keeps its number where the player picks another mode', async () => {
    const onRoll = open(dwarf({ proficient: true }), 'History Check', HISTORY);
    await userEvent.click(screen.getByRole('switch', { name: 'Stonecunning' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Advantage' }));
    await rollIt();
    expect(onRoll).toHaveBeenCalledWith('2d20kh1+2+3', 'History Check (Stonecunning: double proficiency) (Advantage)');
  });

  it('is not offered on another check, where conditions on rolls are by hand, or where the bonus is doubled already', () => {
    open(dwarf(), 'Survival Check', SURVIVAL);
    expect(screen.queryByRole('switch', { name: 'Stonecunning' })).toBeNull();
    expect(situationOffers(dwarf({ proficient: true, expertise: true }), { kind: 'check', ability: 'int', skill: 'history' }, collectModifiers({ sheet: dwarf() }))).toEqual([]);
  });

  it('by hand the roll says it in a note alone', () => {
    open(dwarf(), 'History Check', HISTORY, 'manual');
    expect(screen.queryByRole('switch', { name: 'Stonecunning' })).toBeNull();
    expect(rollNotes(dwarf(), { kind: 'check', ability: 'int', skill: 'history' }, collectModifiers({ sheet: dwarf() }))).toEqual(['Double proficiency +6 about the origin of stonework: Stonecunning']);
  });
});

describe('a ranger\'s Survival check', () => {
  it.each(['auto', 'suggest'])('has advantage to track a favored enemy, and the bonus doubled in a favored terrain: each its own switch (%s)', async (automation) => {
    const onRoll = open(ranger({ survival: { proficient: true } }), 'Survival Check', SURVIVAL, automation);
    await userEvent.click(screen.getByRole('switch', { name: 'Favored Enemy' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Natural Explorer' }));
    await rollIt();
    expect(onRoll.mock.calls[0][0]).toBe('2d20kh1+2+3');
    expect(onRoll.mock.calls[0][1]).toMatch(/^Survival Check \(Natural Explorer: double proficiency\) \(Advantage/);
  });

  it('a skill without proficiency has nothing to double', () => {
    open(ranger(), 'Survival Check', SURVIVAL);
    expect(screen.getByRole('switch', { name: 'Favored Enemy' })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Natural Explorer' })).toBeNull();
  });
});
