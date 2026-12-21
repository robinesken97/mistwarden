// Added for Mistwarden on 2026-12-12.
/**
 * What an SRD feature gives the read-only sheet: a term in a skill's breakdown
 * with the feature's name, advantage on the initiative roll, and the note of a
 * roll that holds only in a context the sheet cannot know.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { getCharacterRolls } from '@/utils/characterRolls';
import { fifthEditionCharacter } from './fifthEditionFixture';

const view = (overrides: Record<string, unknown>, automation: unknown = {}) => {
  const onRoll = vi.fn();
  render(<FifthEditionCharacterView character={fifthEditionCharacter(overrides)} onRoll={onRoll} rollRules={{ automation, rules: {}, tokenConditions: [] }} />);
  return onRoll;
};
const bard = { class: 'Bard', level: 5, proficiencyBonus: 3, classes: [{ name: 'Bard', level: 5 }] };

describe('a skill row', () => {
  it('rolls and explains the half proficiency of Jack of All Trades by name', () => {
    view(bard);
    const row = screen.getByText('Perception', { selector: 'span' }).closest('[data-roll]') as HTMLElement;
    expect(row).toHaveAttribute('data-roll', '1d20+1');
    expect(row.getAttribute('data-roll-parts')).toContain('Jack of All Trades');
  });

  it('shows no such term without the feature', () => {
    view({ ...bard, class: 'Fighter', classes: [{ name: 'Fighter', level: 5 }] });
    const row = screen.getByText('Perception', { selector: 'span' }).closest('[data-roll]') as HTMLElement;
    expect(row).toHaveAttribute('data-roll', '1d20+0');
  });
});

describe('the dice effects add to a d20 test', () => {
  const die = (target: string) => ({ kind: 'bonus', target, dice: { count: 1, sides: 4 } });
  const charm = (...modifiers: unknown[]) => ({ featuresAndTraits: [{ name: 'Charm', description: '', effects: [{ name: 'Charm', source: { kind: 'feature', name: 'Charm' }, modifiers }] }] });

  it('a save rolls the die of Bless and the minus die of Bane', () => {
    const onRoll = view(charm(die('save.all'), { kind: 'minusDice', target: 'save.wis', dice: { count: 1, sides: 4 } }));
    const wis = screen.getByRole('button', { name: /^Wisdom Save/ });
    fireEvent.click(wis);
    expect(onRoll.mock.calls[0][0]).toMatch(/^1d20\+1d4-1d4[+-]\d+$/);
    fireEvent.click(screen.getByRole('button', { name: /^Strength Save/ }));
    expect(onRoll.mock.calls[1][0]).toMatch(/^1d20\+1d4[+-]\d+$/);
  });

  it('an ability check and a skill roll a die on checks, a save does not', () => {
    const onRoll = view(charm(die('check.all')));
    fireEvent.click(screen.getByText('Perception', { selector: 'span' }).closest('button')!);
    fireEvent.click(screen.getByTitle('Wisdom').closest('button')!);
    fireEvent.click(screen.getByRole('button', { name: /^Wisdom Save/ }));
    expect(onRoll.mock.calls.map((c) => /1d4/.test(c[0]))).toEqual([true, true, false]);
  });
});

describe('the roll picker', () => {
  it('rolls the same dice', () => {
    const dice = { count: 1, sides: 4 };
    const modifiers = [{ kind: 'bonus', target: 'save.all', dice }, { kind: 'minusDice', target: 'check.all', dice }];
    const { data } = fifthEditionCharacter({ featuresAndTraits: [{ name: 'Charm', description: '', effects: [{ name: 'Charm', source: { kind: 'feature', name: 'Charm' }, modifiers }] }] });
    const rolls = getCharacterRolls('FIFTH_EDITION', data);
    expect(rolls.savingThrows.length).toBeGreaterThan(0);
    expect(rolls.savingThrows.every((r) => r.expression.startsWith('1d20+1d4'))).toBe(true);
    expect([...rolls.abilities, ...rolls.skills].every((r) => r.expression.startsWith('1d20-1d4'))).toBe(true);
  });
});

describe('the roll menu draws the numbers as parts', () => {
  it('a skill: its own symbol and name first, each term with its symbol, a feature with its class symbol', () => {
    view(bard);
    const row = screen.getByText('Perception', { selector: 'span' }).closest('[data-roll]') as HTMLElement;
    fireEvent.contextMenu(row);
    const parts = document.querySelector('[data-roll-workings]') as HTMLElement;
    expect(parts).toBeTruthy();
    expect(parts.querySelector('[data-term="skill"] svg')).not.toBeNull();
    expect(parts.querySelector('[data-term="ability"] svg')).not.toBeNull();
    // The class feature carries its class's picture, not a bare word.
    expect(parts.querySelector('[data-term="feature"] [style*="mask-image"]')).not.toBeNull();
    expect(parts).toHaveTextContent('Jack of All Trades');
  });

  it('a save: what a feature says that the dice do not count is a feature part and its words', () => {
    view({ featuresAndTraits: [{ name: 'Brave', description: '' }] });
    const save = screen.getByRole('button', { name: /^Wisdom Save/ });
    expect(JSON.parse(save.getAttribute('data-roll-parts')!).notes).toEqual([{ term: { label: 'Brave', amount: 0, kind: 'feature', key: 'species' }, text: 'Advantage against being frightened' }]);
    fireEvent.contextMenu(save);
    expect(document.querySelector('[data-roll-workings]')).toHaveTextContent('BraveAdvantage against being frightened');
  });
});

describe('the rolls', () => {
  it('Initiative rolls with advantage from Feral Instinct and says so', () => {
    const onRoll = view({ class: 'Barbarian', level: 7, classes: [{ name: 'Barbarian', level: 7 }] });
    fireEvent.click(screen.getByText('Initiative', { selector: '[data-tile-label] span' }).closest('button')!);
    expect(onRoll).toHaveBeenCalledWith('2d20kh1+0', 'Initiative (Advantage: Feral Instinct)');
  });

  it('a save a feature helps in a context the sheet cannot know rolls as it is, and its breakdown says the "if"', () => {
    const onRoll = view({ featuresAndTraits: [{ name: 'Brave', description: '' }] });
    const save = screen.getByRole('button', { name: /^Wisdom Save/ });
    expect(save.getAttribute('data-roll-breakdown')).toContain('Advantage against being frightened: Brave');
    fireEvent.click(save);
    expect(onRoll).toHaveBeenCalledWith('1d20+0', 'Wisdom Save');
  });
});

describe('a campaign that keeps conditions on rolls by hand (Table)', () => {
  const manual = { conditionsOnRolls: 'manual' };
  it('rolls initiative as one d20 whatever Feral Instinct says', () => {
    const onRoll = view({ class: 'Barbarian', level: 7, classes: [{ name: 'Barbarian', level: 7 }] }, manual);
    fireEvent.click(screen.getByText('Initiative', { selector: '[data-tile-label] span' }).closest('button')!);
    expect(onRoll).toHaveBeenCalledWith('1d20+0', 'Initiative');
  });

  it('says nothing of a feature in the breakdown of a save, and still shows the number terms', () => {
    view({ featuresAndTraits: [{ name: 'Brave', description: '' }] }, manual);
    expect(screen.getByRole('button', { name: /^Wisdom Save/ }).getAttribute('data-roll-breakdown')).not.toContain('Brave');
  });
});
