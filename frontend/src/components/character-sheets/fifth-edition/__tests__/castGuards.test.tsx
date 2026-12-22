// Added for Mistwarden on 2026-12-22.
/** The cast window's guards: a second click or a held Enter casts nothing more, a slot gone elsewhere closes it for good, and what never casts on the first tap. */
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import type { SheetLive } from '../sheetLive';
import { fifthEditionCharacter } from './fifthEditionFixture';

const live = (over: Partial<SheetLive> = {}): SheetLive => ({
  hitPoints: vi.fn(), setMaxHitPoints: vi.fn(), toggleDeathSave: vi.fn(), markSlot: vi.fn(), cast: vi.fn(), slotsOnCast: 'auto',
  concentrationMode: 'suggest', concentrate: vi.fn(), pendingHeal: null, applyHeal: vi.fn(), dismissHeal: vi.fn(), endConcentration: vi.fn(), concentrationCheck: null, dismissConcentrationCheck: vi.fn(), useItem: vi.fn(), setCharges: vi.fn(), addEffect: vi.fn(), endEffect: vi.fn(), recoverSlots: vi.fn(),
  pickEquipment: vi.fn(), followSheet: vi.fn(), setPrepared: vi.fn(), drinkItem: vi.fn(), changeCoins: vi.fn(), toggleCondition: vi.fn(), changeExhaustion: vi.fn(), ...over,
});
const fireball = { name: 'Fireball', level: 3, prepared: true, ritual: false, concentration: false };
const caster = (spells: Array<Record<string, unknown>> = [fireball], over: Record<string, unknown> = {}, slots: Record<string, unknown> = { '3': { total: 2, expended: 0 }, '4': { total: 1, expended: 0 } }) =>
  fifthEditionCharacter({ class: 'Wizard', level: 7, spellcasting: { ability: 'intelligence', spellSaveDC: 13, spellAttackBonus: 5, slots, spells }, ...over });

const open = async (character: ReturnType<typeof caster>, l: SheetLive) => {
  const view = render(<FifthEditionCharacterView character={character} live={l} />);
  await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
  return view;
};
const castButton = (name = 'Fireball') => screen.getByRole('button', { name: `Cast ${name}` });
const row = (choice: number | 'ritual') => document.querySelector(`[data-cast-row="${choice}"]`) as HTMLElement;
const picker = () => document.querySelector('[data-cast-picker]') as HTMLElement;
const heldEnter = (on: Element) => fireEvent.keyDown(on, { key: 'Enter', repeat: true });

describe('cast guards', () => {
  it("a double click's second click answers no question", async () => {
    const l = live({ slotsOnCast: 'suggest' });
    await open(caster(), l);
    await userEvent.click(castButton());
    await userEvent.click(row(4));
    fireEvent.click(screen.getByRole('button', { name: 'Spend slot' }), { detail: 2 });
    expect(l.cast).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Spend slot' }), { detail: 1 });
    expect(l.cast).toHaveBeenCalledTimes(1);
  });

  it('a held Enter opens and casts nothing more', async () => {
    const l = live({ slotsOnCast: 'suggest' });
    await open(caster(), l);
    // A cancelled keydown is a click the browser does not make.
    expect(heldEnter(castButton())).toBe(false);
    expect(fireEvent.keyDown(castButton(), { key: 'Enter' })).toBe(true);
    await userEvent.click(castButton());
    expect(heldEnter(row(4))).toBe(false);
    await userEvent.click(row(4));
    expect(heldEnter(screen.getByRole('button', { name: 'Spend slot' }))).toBe(false);
    expect(fireEvent.keyDown(screen.getByRole('button', { name: 'Spend slot' }), { key: 'Enter' })).toBe(true);
  });

  it('the last slot gone on another device closes the question for good and gives the button the focus', async () => {
    const l = live({ slotsOnCast: 'suggest' });
    const at = (expended: number) => caster([fireball], {}, { '3': { total: 1, expended } });
    const view = await open(at(0), l);
    await userEvent.click(castButton());
    expect(picker()).not.toBeNull();
    view.rerender(<FifthEditionCharacterView character={at(1)} live={l} />);
    await act(async () => {});
    expect(picker()).toBeNull();
    expect(castButton()).toHaveFocus();
    // A rest brings the slot back: nothing opens by itself.
    view.rerender(<FifthEditionCharacterView character={at(0)} live={l} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it("a ritual's Metamagic spends its points, not a slot", async () => {
    const l = live();
    const sorcerer = caster([{ name: 'Detect Magic', level: 1, prepared: true, ritual: true, concentration: false, duration: '10 minutes' }], {
      choices: [{ feature: 'class:sorcerer:metamagic', option: 'extended spell' }],
      featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 0, recharge: 'long' } }],
    }, { '1': { total: 2, expended: 0 } });
    await open(sorcerer, l);
    await userEvent.click(castButton('Detect Magic'));
    await userEvent.click(row('ritual'));
    await userEvent.click(within(picker()).getByRole('button', { name: 'Extended Spell' }));
    expect(picker()).not.toHaveTextContent('Empowered Spell may join');
    await userEvent.click(within(picker()).getByRole('button', { name: 'Cast' }));
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ ritual: true, slotLevel: null, spend: true, metamagic: ['Extended Spell'] }));
  });

  it('a spell that is not prepared opens the menu first, which says so, and can still be cast', async () => {
    const l = live();
    await open(caster([{ ...fireball, prepared: false }], {}, { '3': { total: 2, expended: 0 } }), l);
    await userEvent.click(castButton());
    expect(l.cast).not.toHaveBeenCalled();
    expect(screen.getByRole('menu', { name: 'Cast Fireball' })).toHaveAccessibleDescription('Not prepared.');
    await userEvent.click(row(3));
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ slotLevel: 3, spend: true }));
  });

  it('the window is headed by the spell and the level, and says which slot goes and what is left', async () => {
    const l = live();
    const sorcerer = caster([fireball], { choices: [{ feature: 'class:sorcerer:metamagic', option: 'subtle spell' }], featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 0, recharge: 'long' } }] });
    await open(sorcerer, l);
    await userEvent.click(castButton());
    await userEvent.click(row(4));
    const window = screen.getByRole('dialog', { name: 'Cast Fireball' });
    expect(within(window).getByRole('heading', { name: 'Cast Fireball' })).toBeInTheDocument();
    expect(within(window).getByText('4th level')).toBeInTheDocument();
    expect(picker()).toHaveTextContent('Spends a 4th-level slot, 1 left.');
  });
});
