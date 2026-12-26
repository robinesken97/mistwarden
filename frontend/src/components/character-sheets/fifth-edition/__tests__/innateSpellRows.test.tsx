// Added for Mistwarden on 2026-12-13.
/**
 * Spells a feature gives without a slot (utils/innateSpells.ts) on the Spells tab: a row in the spell's level group with
 * the feature and its uses in the second line, a Cast that spends the feature's use and no slot, and the feature's own ability.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { SpellsSheet, openSpells } from './spellsSheet';
import type { SheetLive } from '../sheetLive';

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const tiefling = (level: number, innate?: Array<{ key: string; used: number }>, spells: unknown[] = []) => ({
  level, proficiencyBonus: 3, race: 'Tiefling', class: 'Fighter', classes: [{ name: 'Fighter', level }],
  stats: { strength: stat(16), dexterity: stat(14), constitution: stat(14), intelligence: stat(10), wisdom: stat(10), charisma: stat(16) },
  featuresAndTraits: [{ name: 'Infernal Legacy' }],
  spellcasting: { ability: 'Intelligence', slots: { 1: { total: 4, expended: 0 }, 2: { total: 2, expended: 0 } }, spells, ...(innate && { innate }) },
});

// The row of a spell, found by its Cast button: its second line holds the feature and what is left, as parts of their own.
const row = (name: string) => within(screen.getByRole('button', { name: `Cast ${name}` }).closest<HTMLElement>('[data-row-item]')!);

const show = (data: ReturnType<typeof tiefling>, live?: Partial<SheetLive>) => {
  const shown = render(
  <SpellsSheet spellcasting={data.spellcasting as never} character={data} live={{ slotsOnCast: 'auto', concentrationMode: 'auto', ...live } as SheetLive} />,
  );
  openSpells();
  return shown;
};

describe('a spell the player picks for a feature', () => {
  const pick = { kind: 'spell', pick: { id: 'first', level: 1, list: 'wizard' }, noSlot: true, uses: { max: 1, recharge: 'long' } };
  const data = (innate?: unknown[], more: object = {}) => ({
    ...tiefling(1), race: 'Human', featuresAndTraits: [{ name: 'Test Gift', effects: [{ name: 'Test Gift', source: { kind: 'feature', name: 'Test Gift' }, modifiers: [{ ...pick, pick: { ...pick.pick, ...more } }] }] }],
    spellcasting: { ...tiefling(1).spellcasting, ...(innate && { innate }) },
  }) as unknown as ReturnType<typeof tiefling>;
  const choose = (button: string) => {
    fireEvent.click(screen.getByRole('button', { name: button }));
    const window = within(screen.getByRole('dialog', { name: /Choose a 1st-level spell/ }));
    fireEvent.change(window.getByLabelText('Name'), { target: { value: 'Shield' } });
    fireEvent.click(window.getByRole('button', { name: 'Choose' }));
  };

  it('is a row until it is made, and stands on the sheet then', () => {
    const changeSpells = vi.fn();
    show(data(), { changeSpells });
    choose('Choose a 1st-level spell');
    expect(changeSpells.mock.calls[0][0](data())).toMatchObject({ spellcasting: { innate: [{ key: 'test gift|first', spell: 'Shield' }] } });
  });
  it('can be changed in the opened row of the spell', () => {
    const changeSpells = vi.fn();
    show(data([{ key: 'test gift|first', spell: 'Sleep' }]), { changeSpells });
    expect(screen.queryByRole('button', { name: 'Choose a 1st-level spell' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Sleep/ }));
    choose('Change Sleep');
    expect(changeSpells.mock.calls[0][0](data([{ key: 'test gift|first', spell: 'Sleep' }]))).toMatchObject({ spellcasting: { innate: [{ key: 'test gift|first', spell: 'Shield' }] } });
  });
  it('takes one of the names the feature gives, where it names them', () => {
    const changeSpells = vi.fn();
    show(data(undefined, { names: ['Sleep', 'Shield'] }), { changeSpells });
    fireEvent.click(screen.getByRole('button', { name: 'Choose a 1st-level spell' }));
    const name = screen.getByLabelText('Name');
    expect(name).toHaveAccessibleDescription('One of Sleep, Shield.');
    fireEvent.change(name, { target: { value: 'Fog Cloud' } });
    expect(screen.getByRole('button', { name: 'Choose' })).toBeDisabled();
    fireEvent.change(name, { target: { value: 'sleep' } });
    expect(screen.getByRole('button', { name: 'Choose' })).toBeEnabled();
  });
  it('is no row for a reader', () => {
    show(data());
    expect(screen.queryByRole('button', { name: 'Choose a 1st-level spell' })).toBeNull();
  });
});

describe('an innate spell row', () => {
  it('shows the feature and its uses in the level group of the spell, from the level the feature gives it', () => {
    const { unmount } = show(tiefling(2));
    expect(row('Thaumaturgy').getByText('Infernal Legacy')).toBeInTheDocument();
    expect(row('Thaumaturgy').getByText('At will')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cast Hellish Rebuke' })).toBeNull();
    unmount();
    show(tiefling(5));
    for (const name of ['Hellish Rebuke', 'Darkness']) {
      expect(row(name).getByText('Infernal Legacy')).toBeInTheDocument();
      expect(row(name).getByText('1 of 1 left')).toBeInTheDocument();
    }
  });
  it('casts without a slot, spending the feature\'s use', () => {
    const cast = vi.fn();
    show(tiefling(5), { cast });
    fireEvent.click(screen.getByRole('button', { name: 'Cast Hellish Rebuke' }));
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ name: 'Hellish Rebuke', spellLevel: 2, slotLevel: null, spend: true, ritual: false, innate: { key: 'infernal legacy|hellish rebuke', source: 'Infernal Legacy', level: 2 } }));
  });
  it('casts Thaumaturgy at will, spending nothing', () => {
    const cast = vi.fn();
    show(tiefling(1), { cast });
    fireEvent.click(screen.getByRole('button', { name: 'Cast Thaumaturgy' }));
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ name: 'Thaumaturgy', spend: false, innate: expect.anything() }));
  });
  it('cannot cast once its use is spent, and says so', () => {
    show(tiefling(5, [{ key: 'infernal legacy|hellish rebuke', used: 1 }]));
    const button = screen.getByRole('button', { name: 'Cast Hellish Rebuke' });
    // Off, and still in the tab order, so casting the last use does not drop the keyboard to the page.
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAttribute('title', 'No use left');
    fireEvent.click(button);
    expect(document.querySelector('[data-cast-picker]')).toBeNull();
    expect(row('Hellish Rebuke').getByText('0 of 1 left')).toBeInTheDocument();
  });
  it('asks before spending the use where the campaign suggests slots, and logs without spending on Just log it', () => {
    const cast = vi.fn();
    show(tiefling(5), { cast, slotsOnCast: 'suggest' });
    fireEvent.click(screen.getByRole('button', { name: 'Cast Hellish Rebuke' }));
    expect(cast).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Just log it' }));
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ name: 'Hellish Rebuke', spend: false, slotLevel: null }));
  });
  it('spends the use of a concentration spell when it first asks to end the concentration held', () => {
    const cast = vi.fn();
    show({ ...tiefling(5), concentration: { spell: 'Bless' } } as never, { cast, concentrationMode: 'suggest' });
    fireEvent.click(screen.getByRole('button', { name: 'Cast Darkness' }));
    expect(cast).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'End it' }));
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ name: 'Darkness', spend: true, slotLevel: null }));
  });
  it('leaves the use alone where the campaign leaves slots to the player', () => {
    const cast = vi.fn();
    show(tiefling(5), { cast, slotsOnCast: 'manual' });
    fireEvent.click(screen.getByRole('button', { name: 'Cast Hellish Rebuke' }));
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ spend: false }));
  });
  it('opens to the feature\'s own pips, which set the uses by hand', () => {
    const setInnateUsed = vi.fn();
    show(tiefling(5), { setInnateUsed });
    fireEvent.click(screen.getByRole('button', { name: 'Hellish Rebuke' }));
    const pips = within(screen.getByRole('group', { name: 'Hellish Rebuke uses' })).getAllByRole('button');
    expect(pips).toHaveLength(1);
    fireEvent.click(pips[0]);
    expect(setInnateUsed).toHaveBeenCalledWith('infernal legacy|hellish rebuke', 1);
  });
  it('is not shown twice where the sheet lists the cantrip already', () => {
    show(tiefling(1, undefined, [{ name: 'Thaumaturgy', level: 0, prepared: true, ritual: false, concentration: false }]));
    expect(screen.getAllByRole('button', { name: 'Cast Thaumaturgy' })).toHaveLength(1);
  });
});
