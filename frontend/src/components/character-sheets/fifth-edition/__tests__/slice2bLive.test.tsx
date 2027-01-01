// Added for Mistwarden on 2026-12-11.
/** Slice 2b on the sheet: item charges, the concentration tile and its question, Arcane Recovery and effects, each as the move it asks of `live`. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WideSheet from '@/test/wideSheet';
import type { SheetLive } from '../sheetLive';
import { fifthEditionCharacter } from './fifthEditionFixture';

const live = (over: Partial<SheetLive> = {}): SheetLive => ({
  hitPoints: vi.fn(), setMaxHitPoints: vi.fn(), toggleDeathSave: vi.fn(), markSlot: vi.fn(), cast: vi.fn(), slotsOnCast: 'auto',
  concentrationMode: 'suggest', concentrate: vi.fn(), pendingHeal: null, applyHeal: vi.fn(), dismissHeal: vi.fn(), endConcentration: vi.fn(), concentrationCheck: null, dismissConcentrationCheck: vi.fn(), useItem: vi.fn(), setCharges: vi.fn(), addEffect: vi.fn(), endEffect: vi.fn(), recoverSlots: vi.fn(),
  pickEquipment: vi.fn(), followSheet: vi.fn(), setPrepared: vi.fn(), drinkItem: vi.fn(), changeCoins: vi.fn(), toggleCondition: vi.fn(), changeExhaustion: vi.fn(), ...over,
});
const slots = { '1': { total: 4, expended: 3 }, '2': { total: 3, expended: 2 }, '3': { total: 3, expended: 0 } };
const wizard = (over: Record<string, unknown> = {}) => fifthEditionCharacter({
  class: 'Wizard', level: 9, classes: [{ name: 'Wizard', level: 9 }],
  spellcasting: {
    ability: 'intelligence', spellSaveDC: 15, spellAttackBonus: 7, slots,
    spells: [
      { name: 'Fly', level: 3, prepared: true, ritual: false, concentration: true },
      { name: 'Haste', level: 3, prepared: true, ritual: false, concentration: true },
      { name: 'Guidance', level: 0, prepared: true, ritual: false, concentration: true },
    ],
  },
  featuresAndTraits: [{ name: 'Arcane Recovery', uses: { max: 1, used: 0, recharge: 'long' } }],
  inventory: [
    { name: 'Wand of Fire', charges: { max: 7, used: 2, recharge: 'dawn', rechargeRoll: '1d6+1' }, useRoll: '1d4+1', equippable: true },
    { name: 'Empty Rod', charges: { max: 2, used: 2, recharge: 'long' } },
    { name: 'Potion of Healing', quantity: 1, consumable: true, useRoll: '2d4+2' },
  ],
  ...over,
});

describe('item charges', () => {
  it('says the recharge in the detail and gives a reader no Use', async () => {
    const { unmount } = render(<WideSheet character={wizard()} live={live()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Wand of Fire' }));
    expect(screen.getByText('Recharge').closest('[data-row-item]')!.textContent).toMatch(/1d6 ?\+ ?1 at dawn/);
    unmount();
    render(<WideSheet character={wizard()} />);
    expect(screen.queryByRole('button', { name: /^Use (?!an Object)/ })).toBeNull();
    expect(screen.getByText(/5 of 7 charges|5\/7/)).toBeInTheDocument();
  });
});

describe('concentration', () => {
  const holding = () => wizard({ concentration: { spell: 'Fly', duration: 'Concentration, up to 10 minutes' } });
  it('suggest asks to end the held spell and sends keep or end', async () => {
    const l = live({ concentrationMode: 'suggest' });
    render(<WideSheet character={holding()} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Haste' }));
    expect(l.cast).not.toHaveBeenCalled();
    expect(screen.getByText('End concentration on Fly?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(l.cast).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Haste', keepConcentration: true, concentration: { spell: 'Haste' } }));
    await userEvent.click(screen.getByRole('button', { name: 'Cast Haste' }));
    await userEvent.click(screen.getByRole('button', { name: 'End it' }));
    expect(l.cast).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Haste', keepConcentration: false }));
  });
  it('asks nothing when none is held, in auto, or in manual', async () => {
    for (const [mode, sheet, spell] of [['suggest', wizard(), 'Haste'], ['auto', holding(), 'Haste'], ['manual', holding(), 'Haste']] as const) {
      const l = live({ concentrationMode: mode });
      const { unmount } = render(<WideSheet character={sheet} live={l} />);
      await userEvent.click(screen.getByRole('button', { name: `Cast ${spell}` }));
      expect(screen.queryByText(/End concentration on/)).toBeNull();
      expect(l.cast).toHaveBeenCalledTimes(1);
      unmount();
    }
  });
  it('asks nothing for the same spell again', async () => {
    const l = live();
    render(<WideSheet character={holding()} live={l} />);
    // The running spell's row button ends it; casting it again stands in the opened row.
    await userEvent.click(screen.getByRole('button', { name: 'Fly' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fly again' }));
    expect(screen.queryByText(/End concentration on Fly\?/)).toBeNull();
    expect(l.cast).toHaveBeenCalledTimes(1);
  });
  it('asks for a concentration cantrip too, without a slot question', async () => {
    const l = live();
    render(<WideSheet character={holding()} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Guidance' }));
    expect(l.cast).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'End it' }));
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ name: 'Guidance', spellLevel: 0, slotLevel: null, spend: false }));
  });
  it('words the hint without the numbers of a hidden save', () => {
    const text = () => document.querySelector('[data-foot-strips]')!.textContent;
    const { rerender } = render(<WideSheet character={holding()} live={live({ concentrationCheck: { spell: 'Fly' }, rollConSave: vi.fn() })} />);
    expect(text()).toContain('Concentrating on Fly');
    expect(text()).not.toMatch(/DC|damage taken/);
    rerender(<WideSheet character={holding()} live={live({ concentrationCheck: { spell: 'Fly', result: { total: 15, passed: true } } })} />);
    expect(text()).toContain('Held');
    expect(text()).not.toMatch(/DC|15/);
  });
});

describe('Arcane Recovery', () => {
  /** The row under Recovery on the Spells tab; the feature of the same name stands on the Sheet tab. */
  const recoveryRow = () => within(document.querySelector('[data-spells-tab]') as HTMLElement).queryByText('Arcane Recovery')?.closest('[data-row-item]') ?? null;
  const openRecovery = () => userEvent.click(within(recoveryRow() as HTMLElement).getByRole('button', { name: 'Arcane Recovery' }));
  it('offers spent pact slots too, at their level', async () => {
    const l = live();
    const pact = wizard({ spellcasting: { ability: 'intelligence', spells: [], slots, pactSlots: { total: 2, level: 2, expended: 1 } } });
    render(<WideSheet character={pact} live={l} />);
    await openRecovery();
    const panel = document.querySelector('[data-recover-picker]') as HTMLElement;
    await userEvent.click(within(panel).getByRole('button', { name: 'Recover a pact slot (level 2), 0 of 1 spent chosen' }));
    expect(panel).toHaveTextContent('Slot levels2 of 5'); // the group head and its count
    await userEvent.click(within(panel).getByRole('button', { name: 'Recover' }));
    expect(l.recoverSlots).toHaveBeenCalledWith(['pact']);
  });
  it('is shown used, without the button, once spent; and not at all for another class', async () => {
    const used = wizard({ featuresAndTraits: [{ name: 'Arcane Recovery', uses: { max: 1, used: 1, recharge: 'long' } }] });
    const { unmount } = render(<WideSheet character={used} live={live()} />);
    expect(recoveryRow()!.textContent).toContain('Used until a long rest');
    // Spent: the row opens to nothing.
    expect(within(recoveryRow() as HTMLElement).queryByRole('button', { name: 'Arcane Recovery' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Recover' })).toBeNull();
    unmount();
    render(<WideSheet character={wizard({ class: 'Cleric', classes: [{ name: 'Cleric', level: 9 }] })} live={live()} />);
    expect(recoveryRow()).toBeNull();
  });
});

describe('by hand', () => {
  it('Concentrate in the detail sets concentration without a cast, in every mode', async () => {
    for (const mode of ['auto', 'suggest', 'manual'] as const) {
      const l = live({ concentrationMode: mode });
      const { unmount } = render(<WideSheet character={wizard()} live={l} />);
      await userEvent.click(screen.getByRole('button', { name: 'Fly' }));
      await userEvent.click(screen.getByRole('button', { name: 'Concentrate' }));
      expect(l.concentrate).toHaveBeenCalledWith({ spell: 'Fly' });
      expect(l.cast).not.toHaveBeenCalled();
      unmount();
    }
  });
  it('offers none when already concentrating on it (its row says Running), and nothing for a spell without concentration or to a reader', async () => {
    const { unmount } = render(<WideSheet character={wizard({ concentration: { spell: 'Fly' } })} live={live()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Fly' }));
    expect(screen.queryByRole('button', { name: 'Concentrate' })).toBeNull();
    expect(screen.queryByText('Concentrating on this spell.')).toBeNull();
    expect(screen.getAllByText('Running').length).toBeGreaterThan(0);
    unmount();
    // In another case too: one spell by its name.
    const other = render(<WideSheet character={wizard({ concentration: { spell: 'FLY' } })} live={live()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Fly' }));
    expect(screen.queryByRole('button', { name: 'Concentrate' })).toBeNull();
    other.unmount();
    render(<WideSheet character={wizard()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Fly' }));
    expect(screen.queryByRole('button', { name: 'Concentrate' })).toBeNull();
  });
});

describe('healing item result', () => {
  it('shows the roll with Heal n and Dismiss', async () => {
    const l = live({ pendingHeal: { item: 'Potion of Healing', amount: 8 } });
    render(<WideSheet character={wizard()} live={l} />);
    expect(screen.getByText('Potion of Healing rolled 8')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Heal 8' }));
    expect(l.applyHeal).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(l.dismissHeal).toHaveBeenCalled();
  });
});

describe('the cast menu with a spent level', () => {
  it('has no row for the spent level and waits for a tap on the higher one', async () => {
    const l = live();
    render(<WideSheet character={wizard({ spellcasting: { ability: 'intelligence', slots: { '3': { total: 3, expended: 3 }, '4': { total: 2, expended: 0 } }, spells: [{ name: 'Fly', level: 3, prepared: true, ritual: false, concentration: true }] } })} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fly' }));
    expect(screen.getAllByRole('menuitem').map((r) => r.getAttribute('data-cast-row'))).toEqual(['4']);
    expect(l.cast).not.toHaveBeenCalled();
  });
});
