// Added for Mistwarden on 2026-12-11.
/** Slice 2b on the sheet: item charges, the concentration tile and its question, Arcane Recovery and effects, each as the move it asks of `live`. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import type { SheetLive } from '../sheetLive';
import { fifthEditionCharacter } from './fifthEditionFixture';

/** The cast window's own Cast button, which finishes: the row's button is out of sight while the window is open. */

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
const spellsTab = () => userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));

describe('item charges', () => {
  it('shows n / max in the grey line and a Use button that asks for the move', async () => {
    const l = live();
    render(<FifthEditionCharacterView character={wizard()} live={l} />);
    expect(screen.getByText(/5 \/ 7 charges/)).toBeInTheDocument();
    // Use waits in the open row (mock itemvar 18: the row holds only the quantity and the Equipped switch).
    await userEvent.click(screen.getByRole('button', { name: 'Details of Wand of Fire' }));
    await userEvent.click(screen.getByRole('button', { name: /^Use Wand of Fire, rolls 1d4\+1, 5 charges left/ }));
    // A sheet with no ammunition and charges rule spends, as the wand die does (sheetMechanics chargeSpendChoice).
    expect(l.useItem).toHaveBeenCalledWith(0, 'Wand of Fire', 1, true);
  });
  it('disables Use when none is left, and offers Drink for a potion', async () => {
    const l = live();
    render(<FifthEditionCharacterView character={wizard()} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Details of Empty Rod' }));
    await userEvent.click(screen.getByRole('button', { name: 'Details of Potion of Healing' }));
    expect(screen.getByRole('button', { name: /^Use Empty Rod/ })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Drink Potion of Healing' }));
    expect(l.drinkItem).toHaveBeenCalledWith(2, 'Potion of Healing');
  });
  it('says the recharge in the detail and gives a reader no Use', async () => {
    const { unmount } = render(<FifthEditionCharacterView character={wizard()} live={live()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Details of Wand of Fire' }));
    expect(screen.getByText(/Regains 1d6\+1 charges at dawn/)).toBeInTheDocument();
    unmount();
    render(<FifthEditionCharacterView character={wizard()} />);
    expect(screen.queryByRole('button', { name: /^Use / })).toBeNull();
    expect(screen.getByText(/5 \/ 7 charges/)).toBeInTheDocument();
  });
});

describe('concentration', () => {
  const holding = () => wizard({ concentration: { spell: 'Fly', duration: 'Concentration, up to 10 minutes' } });
  it('shows the tile with an End button only while concentrating', async () => {
    const l = live();
    const { unmount } = render(<FifthEditionCharacterView character={holding()} live={l} />);
    await spellsTab();
    const tile = document.querySelector('[data-spell-tile=concentrating]') as HTMLElement;
    expect(within(tile).getByText('Fly')).toBeInTheDocument();
    expect(tile).toHaveTextContent('up to 10 minutes');
    await userEvent.click(within(tile).getByRole('button', { name: 'End concentration on Fly' }));
    expect(l.endConcentration).toHaveBeenCalled();
    unmount();
    render(<FifthEditionCharacterView character={wizard()} live={l} />);
    await spellsTab();
    expect(document.querySelector('[data-spell-tile=concentrating]')).toBeNull();
  });
  it('suggest asks to end the held spell and sends keep or end', async () => {
    const l = live({ concentrationMode: 'suggest' });
    render(<FifthEditionCharacterView character={holding()} live={l} />);
    await spellsTab();
    await userEvent.click(screen.getByRole('button', { name: 'Cast Haste' }));
    expect(l.cast).not.toHaveBeenCalled();
    expect(screen.getByText('End concentration on Fly?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(l.cast).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Haste', keepConcentration: true, concentration: { spell: 'Haste' } }));
    await userEvent.click(screen.getByRole('button', { name: 'Cast Haste' }));
    await userEvent.click(screen.getByRole('button', { name: 'End it' }));
    expect(l.cast).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Haste', keepConcentration: false }));
  });
  it('asks nothing when none is held, in auto, or in manual, and the same spell again', async () => {
    for (const [mode, sheet, spell] of [['suggest', wizard(), 'Haste'], ['auto', holding(), 'Haste'], ['manual', holding(), 'Haste'], ['suggest', holding(), 'Fly']] as const) {
      const l = live({ concentrationMode: mode });
      const { unmount } = render(<FifthEditionCharacterView character={sheet} live={l} />);
      await spellsTab();
      await userEvent.click(screen.getByRole('button', { name: `Cast ${spell}` }));
      expect(screen.queryByText(/End concentration on/)).toBeNull();
      expect(l.cast).toHaveBeenCalledTimes(1);
      unmount();
    }
  });
  it('asks for a concentration cantrip too, without a slot question', async () => {
    const l = live();
    render(<FifthEditionCharacterView character={holding()} live={l} />);
    await spellsTab();
    await userEvent.click(screen.getByRole('button', { name: 'Cast Guidance' }));
    expect(l.cast).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'End it' }));
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ name: 'Guidance', spellLevel: 0, slotLevel: null, spend: false }));
  });
  it('shows the CON save hint with its DC and the Roll button, then the result', async () => {
    const roll = vi.fn();
    const check = { dc: 15, damage: 30, spell: 'Fly' };
    const { rerender } = render(<FifthEditionCharacterView character={holding()} live={live({ concentrationCheck: check, rollConSave: roll })} />);
    const hint = document.querySelector('[data-concentration-hint]') as HTMLElement;
    expect(hint).toHaveTextContent('30 damage while concentrating on Fly');
    expect(hint).toHaveTextContent(/DC 15\s?CON save\./);
    await userEvent.click(screen.getByRole('button', { name: 'Roll CON save' }));
    expect(roll).toHaveBeenCalled();
    // a save rolled at the table: Dismiss closes the hint without rolling
    const dismiss = vi.fn();
    const { unmount } = render(<FifthEditionCharacterView character={holding()} live={live({ concentrationCheck: check, rollConSave: roll, dismissConcentrationCheck: dismiss })} />);
    await userEvent.click(screen.getAllByRole('button', { name: 'Dismiss' }).slice(-1)[0]);
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(roll).toHaveBeenCalledTimes(1);
    unmount();
    const l = live({ concentrationCheck: { ...check, result: { total: 9, passed: false } }, rollConSave: roll });
    rerender(<FifthEditionCharacterView character={holding()} live={l} />);
    expect(screen.queryByRole('button', { name: 'Roll CON save' })).toBeNull();
    expect(document.querySelector('[data-concentration-hint]')).toHaveTextContent('Broken · Constitution save 9 against DC 15');
    await userEvent.click(screen.getByRole('button', { name: 'End concentration' }));
    expect(l.endConcentration).toHaveBeenCalled();
  });
  it('words the hint without the numbers of a hidden save', () => {
    const text = () => document.querySelector('[data-concentration-hint] p')!.textContent;
    const { rerender } = render(<FifthEditionCharacterView character={holding()} live={live({ concentrationCheck: { spell: 'Fly' }, rollConSave: vi.fn() })} />);
    expect(text()).toBe('Damage while concentrating on Fly. CON save.');
    rerender(<FifthEditionCharacterView character={holding()} live={live({ concentrationCheck: { spell: 'Fly', result: { total: 15, passed: true } } })} />);
    expect(text()).toBe('Damage while concentrating on Fly. Held · Constitution save 15.');
  });
});

describe('Arcane Recovery', () => {
  it('shows half the wizard level and recovers the chosen slots within it', async () => {
    const l = live();
    render(<FifthEditionCharacterView character={wizard()} live={l} />);
    await spellsTab();
    const tile = document.querySelector('[data-spell-tile=recovery]') as HTMLElement;
    expect(tile).toHaveTextContent('5');
    await userEvent.click(within(tile).getByRole('button', { name: 'Recover' }));
    const panel = document.querySelector('[data-recover-picker]') as HTMLElement;
    await userEvent.click(within(panel).getByRole('button', { name: /^Recover a level 2 slot/ }));
    await userEvent.click(within(panel).getByRole('button', { name: /^Recover a level 2 slot/ }));
    expect(panel).toHaveTextContent('4 of 5 slot levels');
    // a third 2nd level slot is not spent, and 4 + 2 is past the 5
    expect(within(panel).getByRole('button', { name: /^Recover a level 2 slot/ })).toBeDisabled();
    await userEvent.click(within(panel).getByRole('button', { name: /^Recover a level 1 slot/ }));
    expect(within(panel).getByRole('button', { name: /^Recover a level 1 slot/ })).toBeDisabled();
    await userEvent.click(within(panel).getByRole('button', { name: 'Recover' }));
    expect(l.recoverSlots).toHaveBeenCalledWith([2, 2, 1]);
  });
  it('offers spent pact slots too, at their level', async () => {
    const l = live();
    const pact = wizard({ spellcasting: { ability: 'intelligence', spells: [], slots, pactSlots: { total: 2, level: 2, expended: 1 } } });
    render(<FifthEditionCharacterView character={pact} live={l} />);
    await spellsTab();
    await userEvent.click(within(document.querySelector('[data-spell-tile=recovery]') as HTMLElement).getByRole('button', { name: 'Recover' }));
    const panel = document.querySelector('[data-recover-picker]') as HTMLElement;
    await userEvent.click(within(panel).getByRole('button', { name: 'Recover a pact slot (level 2), 0 of 1 spent chosen' }));
    expect(panel).toHaveTextContent('2 of 5 slot levels');
    await userEvent.click(within(panel).getByRole('button', { name: 'Recover' }));
    expect(l.recoverSlots).toHaveBeenCalledWith(['pact']);
  });
  it('is shown used, without the button, once spent; and not at all for another class', async () => {
    const used = wizard({ featuresAndTraits: [{ name: 'Arcane Recovery', uses: { max: 1, used: 1, recharge: 'long' } }] });
    const { unmount } = render(<FifthEditionCharacterView character={used} live={live()} />);
    await spellsTab();
    expect(document.querySelector('[data-spell-tile=recovery]')).toHaveTextContent('used until long rest');
    expect(screen.queryByRole('button', { name: 'Recover' })).toBeNull();
    unmount();
    render(<FifthEditionCharacterView character={wizard({ class: 'Cleric', classes: [{ name: 'Cleric', level: 9 }] })} live={live()} />);
    await spellsTab();
    expect(document.querySelector('[data-spell-tile=recovery]')).toBeNull();
  });
});

describe('active effects', () => {
  const effect = { id: 'e1', name: 'Mage Armor', until: 'long' as const, source: 'Self' };
  it('lists them with what they last until and ends one by id', async () => {
    const l = live();
    render(<FifthEditionCharacterView character={wizard({ activeEffects: [effect] })} live={l} />);
    const block = document.querySelector('[data-active-effects]') as HTMLElement;
    expect(block).toHaveTextContent('Mage Armor');
    // The meta line's parts, split by hairlines (effect rows).
    expect(block).toHaveTextContent('until a long rest');
    expect(block).toHaveTextContent('Self');
    await userEvent.click(within(block).getByRole('button', { name: 'End Mage Armor' }));
    expect(l.endEffect).toHaveBeenCalledWith('e1');
  });
  it('adds one by hand with a name and what ends it, and refuses an empty name', async () => {
    const l = live();
    render(<FifthEditionCharacterView character={wizard()} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add effect' }));
    const form = document.querySelector('[data-effect-form]') as HTMLElement;
    await userEvent.click(within(form).getByRole('button', { name: 'Add' }));
    expect(l.addEffect).not.toHaveBeenCalled();
    expect(within(form).getByRole('alert')).toHaveTextContent('name');
    await userEvent.type(within(form).getByLabelText('Effect name'), 'Bless');
    await userEvent.click(within(form).getByRole('button', { name: 'Short rest' }));
    await userEvent.click(within(form).getByRole('button', { name: 'Add' }));
    expect(l.addEffect).toHaveBeenCalledWith('Bless', 'short');
  });
  it('shows a reader the list without buttons, and nothing when empty', () => {
    const { unmount } = render(<FifthEditionCharacterView character={wizard({ activeEffects: [effect] })} />);
    expect(screen.queryByRole('button', { name: /^End Mage Armor/ })).toBeNull();
    expect(screen.getByText('Mage Armor')).toBeInTheDocument();
    unmount();
    render(<FifthEditionCharacterView character={wizard()} />);
    expect(document.querySelector('[data-active-effects]')).toBeNull();
  });
});

describe('by hand', () => {
  it('Concentrate in the detail sets concentration without a cast, in every mode', async () => {
    for (const mode of ['auto', 'suggest', 'manual'] as const) {
      const l = live({ concentrationMode: mode });
      const { unmount } = render(<FifthEditionCharacterView character={wizard()} live={l} />);
      await spellsTab();
      await userEvent.click(screen.getByRole('button', { name: 'Details of Fly' }));
      await userEvent.click(screen.getByRole('button', { name: 'Concentrate on Fly' }));
      expect(l.concentrate).toHaveBeenCalledWith({ spell: 'Fly' });
      expect(l.cast).not.toHaveBeenCalled();
      unmount();
    }
  });
  it('says so instead when already concentrating on it, and offers nothing for a spell without concentration or to a reader', async () => {
    const { unmount } = render(<FifthEditionCharacterView character={wizard({ concentration: { spell: 'Fly' } })} live={live()} />);
    await spellsTab();
    await userEvent.click(screen.getByRole('button', { name: 'Details of Fly' }));
    expect(screen.queryByRole('button', { name: 'Concentrate on Fly' })).toBeNull();
    expect(screen.getByText('Concentrating on this spell.')).toBeInTheDocument();
    unmount();
    render(<FifthEditionCharacterView character={wizard()} />);
    await spellsTab();
    await userEvent.click(screen.getByRole('button', { name: 'Details of Fly' }));
    expect(screen.queryByRole('button', { name: /^Concentrate on/ })).toBeNull();
  });
});

describe('healing item result', () => {
  it('shows the roll with Heal n and Dismiss', async () => {
    const l = live({ pendingHeal: { item: 'Potion of Healing', amount: 8 } });
    render(<FifthEditionCharacterView character={wizard()} live={l} />);
    expect(document.querySelector('[data-heal-hint]')).toHaveTextContent('Potion of Healing rolled 8');
    await userEvent.click(screen.getByRole('button', { name: 'Heal 8' }));
    expect(l.applyHeal).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(l.dismissHeal).toHaveBeenCalled();
  });
});

describe('charges by hand', () => {
  it('the count opens a spend and get-back stepper', async () => {
    const l = live();
    render(<FifthEditionCharacterView character={wizard()} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Details of Wand of Fire' }));
    await userEvent.click(screen.getByRole('button', { name: /^Change charges of Wand of Fire, 5 \/ 7 charges/ }));
    const editor = document.querySelector('[data-charges-editor]') as HTMLElement;
    // More than five: the number and a stepper, with the recharge as a tag.
    expect(editor).toHaveTextContent('5/7');
    expect(within(editor).getByText('Dawn')).toBeInTheDocument();
    await userEvent.click(within(editor).getByRole('button', { name: 'Spend a charge of Wand of Fire' }));
    expect(l.setCharges).toHaveBeenLastCalledWith(0, 'Wand of Fire', 3);
    await userEvent.click(within(editor).getByRole('button', { name: 'Get a charge of Wand of Fire back' }));
    expect(l.setCharges).toHaveBeenLastCalledWith(0, 'Wand of Fire', 1);
    await userEvent.click(within(editor).getByRole('button', { name: 'Done' }));
    expect(document.querySelector('[data-charges-editor]')).toBeNull();
  });
  it('disables each way at its end, and is plain text for a reader', async () => {
    const l = live();
    const { unmount } = render(<FifthEditionCharacterView character={wizard()} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Details of Empty Rod' }));
    await userEvent.click(screen.getByRole('button', { name: /^Change charges of Empty Rod/ }));
    const editor = document.querySelector('[data-charges-editor]') as HTMLElement;
    // Two charges, both spent: pips like a feature's uses, each a ring; one tapped gives it back.
    const pips = within(editor).getAllByRole('button', { name: /^Empty Rod: charge/ });
    expect(pips.map((p) => p.getAttribute('aria-pressed'))).toEqual(['true', 'true']);
    await userEvent.click(pips[0]);
    expect(l.setCharges).toHaveBeenLastCalledWith(1, 'Empty Rod', 1);
    unmount();
    render(<FifthEditionCharacterView character={wizard()} />);
    expect(screen.queryByRole('button', { name: /^Change charges/ })).toBeNull();
  });
});

describe('the cast menu with a spent level', () => {
  it('has no row for the spent level and waits for a tap on the higher one', async () => {
    const l = live();
    render(<FifthEditionCharacterView character={wizard({ spellcasting: { ability: 'intelligence', slots: { '3': { total: 3, expended: 3 }, '4': { total: 2, expended: 0 } }, spells: [{ name: 'Fly', level: 3, prepared: true, ritual: false, concentration: true }] } })} live={l} />);
    await spellsTab();
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fly' }));
    expect(screen.getAllByRole('menuitem').map((r) => r.getAttribute('data-cast-row'))).toEqual(['4']);
    expect(l.cast).not.toHaveBeenCalled();
  });
});
