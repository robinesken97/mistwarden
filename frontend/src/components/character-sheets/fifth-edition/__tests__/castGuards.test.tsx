// Added for Mistwarden on 2026-12-22.
/** The cast window's guards: a second click or a held Enter casts nothing more, a slot gone elsewhere closes it for good, and what never casts on the first tap. */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import type { SheetLive } from '../sheetLive';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { settle } from '../components/justShown';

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
/** A tap as WebKit on a touch screen reports each of two fast ones: `detail` 1. */
const tap = (on: Element) => fireEvent.click(on, { detail: 1 });
/** Long enough for what has just appeared to take presses. */
const pause = () => vi.setSystemTime(Date.now() + 400);
const settled = () => act(async () => {});
/** An option of the Metamagic segments over the cast menu, or "None". */
const meta = (name: string) => screen.getByRole('radio', { name: new RegExp(`^${name}`) });

describe('cast guards', () => {
  // Only the clock is faked: what has just appeared takes no press until it is moved on.
  // A minute per test: when something was last shown outlives a test, and a clock starting from the real time could fall right after it and lose the first press.
  let start = Date.now();
  beforeEach(() => { settle.ms = 350; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime((start += 60_000)); });
  afterEach(() => { settle.ms = 0; vi.useRealTimers(); });

  it("a double tap's second tap presses nothing in the menu that has just opened, nor beside it", async () => {
    const l = live();
    const view = await open(caster(), l);
    const inSheet = view.container.querySelectorAll('*').length;
    tap(castButton());
    // Nothing is added to the sheet: an element in the row would take its place as the group's last.
    expect(view.container.querySelectorAll('*')).toHaveLength(inSheet);
    tap(row(4));
    tap(document.querySelector('[data-cast-backdrop]')!);
    expect(l.cast).not.toHaveBeenCalled();
    expect(screen.getByRole('menu', { name: 'Cast Fireball' })).toBeInTheDocument();
    pause();
    // A screen reader's synthetic click, or Enter: no pointer, no detail.
    fireEvent.click(row(4));
    expect(l.cast).toHaveBeenCalledTimes(1);
  });

  it('nor in a question that has just appeared, nor in the one after it', async () => {
    const l = live({ slotsOnCast: 'suggest' });
    const fly = { name: 'Fly', level: 3, prepared: true, ritual: false, concentration: true };
    await open(caster([fly], { concentration: { spell: 'Bless' } }), l);
    tap(castButton('Fly'));
    pause();
    tap(row(4));
    tap(screen.getByRole('button', { name: 'Spend slot' }));
    expect(picker()).toHaveTextContent('Spend a 4th-level slot?');
    pause();
    tap(screen.getByRole('button', { name: 'Spend slot' }));
    tap(screen.getByRole('button', { name: 'End it' }));
    expect(l.cast).not.toHaveBeenCalled();
    expect(picker()).toHaveTextContent('End concentration on Bless?');
    pause();
    screen.getByRole('button', { name: 'End it' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(l.cast).toHaveBeenCalledTimes(1);
  });

  it('a double tap on a Cast that goes at once casts once', async () => {
    const l = live();
    await open(caster([fireball], {}, { '3': { total: 2, expended: 0 } }), l);
    tap(castButton());
    await settled();
    tap(castButton());
    expect(l.cast).toHaveBeenCalledTimes(1);
    pause();
    tap(castButton());
    expect(l.cast).toHaveBeenCalledTimes(2);
  });

  it('the ritual row is off while Quickened Spell is picked', async () => {
    const l = live();
    const sorcerer = caster([{ name: 'Detect Magic', level: 1, prepared: true, ritual: true, concentration: false, castingTime: '1 action' }], {
      choices: [{ feature: 'class:sorcerer:metamagic', option: 'quickened spell' }],
      featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 0, recharge: 'long' } }],
    }, { '1': { total: 2, expended: 0 } });
    await open(sorcerer, l);
    tap(castButton('Detect Magic'));
    pause();
    tap(meta('Quickened'));
    expect(row('ritual')).toHaveAttribute('aria-disabled', 'true');
    expect(row('ritual')).toHaveAttribute('title', 'Quickened Spell needs a casting time of 1 action.');
    tap(row('ritual'));
    expect(l.cast).not.toHaveBeenCalled();
    expect(screen.getByRole('menu', { name: 'Cast Detect Magic' })).toBeInTheDocument();
    tap(meta('None'));
    tap(row('ritual'));
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ ritual: true, slotLevel: null, spend: false }));
    expect((l.cast as ReturnType<typeof vi.fn>).mock.calls[0][0].metamagic).toBeUndefined();
  });

  it.each([
    ["a fighter's known spell", { class: 'Fighter' }, {}],
    ["a sorcerer's spell of a cleric and sorcerer", { class: 'Cleric', classes: [{ name: 'Cleric', level: 3 }, { name: 'Sorcerer', level: 4 }] }, { class: 'Sorcerer' }],
  ])('%s needs no preparing: no label, and one tap casts', async (_, over, spell) => {
    settle.ms = 0;
    const l = live();
    await open(caster([{ ...fireball, prepared: false, ...spell }], over, { '3': { total: 2, expended: 0 } }), l);
    expect(document.querySelector('[data-fact="unprepared"]')).toBeNull();
    await userEvent.click(castButton());
    expect(l.cast).toHaveBeenCalledTimes(1);
  });

  it('a held Enter opens and casts nothing more', async () => {
    settle.ms = 0;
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
    settle.ms = 0;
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
    settle.ms = 0;
    const l = live();
    const sorcerer = caster([{ name: 'Detect Magic', level: 1, prepared: true, ritual: true, concentration: false, duration: '10 minutes' }], {
      choices: [{ feature: 'class:sorcerer:metamagic', option: 'extended spell' }],
      featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 0, recharge: 'long' } }],
    }, { '1': { total: 2, expended: 0 } });
    await open(sorcerer, l);
    await userEvent.click(castButton('Detect Magic'));
    await userEvent.click(meta('Extended'));
    await userEvent.click(row('ritual'));
    // Picked over the menu, it is not asked again: the row casts.
    expect(picker()).toBeNull();
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ ritual: true, slotLevel: null, spend: true, metamagic: ['Extended Spell'] }));
  });

  it('a spell that is not prepared opens the menu first, which says so, and can still be cast', async () => {
    settle.ms = 0;
    const l = live();
    await open(caster([{ ...fireball, prepared: false }], {}, { '3': { total: 2, expended: 0 } }), l);
    await userEvent.click(castButton());
    expect(l.cast).not.toHaveBeenCalled();
    expect(screen.getByRole('menu', { name: 'Cast Fireball' })).toHaveAccessibleDescription('Not prepared.');
    await userEvent.click(row(3));
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ slotLevel: 3, spend: true }));
  });

  it('the window is headed by the spell and the level, and says which slot goes and what is left', async () => {
    settle.ms = 0;
    const l = live({ slotsOnCast: 'suggest' });
    // One level, with a Metamagic option that fits: the menu all the same, the option over its one row.
    const sorcerer = caster([fireball], { choices: [{ feature: 'class:sorcerer:metamagic', option: 'subtle spell' }], featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 0, recharge: 'long' } }] }, { '3': { total: 2, expended: 0 } });
    await open(sorcerer, l);
    await userEvent.click(castButton());
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Subtle Spell' })).toBeNull();
    await userEvent.click(meta('Subtle'));
    await userEvent.click(within(screen.getByRole('menu')).getByRole('menuitem'));
    const window = screen.getByRole('dialog', { name: 'Cast Fireball' });
    expect(within(window).getByRole('heading', { name: 'Cast Fireball' })).toBeInTheDocument();
    expect(within(window).getByText('3rd level')).toBeInTheDocument();
    expect(picker()).toHaveTextContent('Spend a 3rd-level slot?');
    await userEvent.click(within(window).getByRole('button', { name: 'Spend slot' }));
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ slotLevel: 3, metamagic: ['Subtle Spell'] }));
  });
});

/** The campaign's `materialComponents` rule in the cast window (rules/effects/castMaterials.ts). */
describe('a material component the caster lacks', () => {
  const mending = { ...fireball, name: 'Opal Mending', components: 'V, S, M (a blue opal worth 300 gp, which the spell consumes)' };
  const slots = { '3': { total: 2, expended: 0 } };
  const needs = 'Missing material component: a blue opal worth 300 gp, which the spell consumes (300 gp not covered).';
  const press = async (materials: SheetLive['materials'], inventory: Array<Record<string, unknown>> = []) => {
    const l = live({ materials });
    await open(caster([mending], { inventory }, slots), l);
    await userEvent.click(castButton('Opal Mending'));
    return l;
  };

  it('refuses the cast in auto, with the reason and no Cast button', async () => {
    const l = await press({ asked: 'costly', rule: 'auto', dm: false });
    expect(picker()).toHaveTextContent(needs);
    expect(picker()).not.toHaveTextContent('Cast anyway?');
    expect(within(picker()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancel']);
    expect(l.cast).not.toHaveBeenCalled();
  });

  it.each([['suggest', false], ['auto', true]] as const)('asks in %s (the DM: %s), and casts on a yes', async (rule, dm) => {
    const l = await press({ asked: 'costly', rule, dm });
    expect(picker()).toHaveTextContent(`${needs} Cast anyway?`);
    await userEvent.click(within(picker()).getByRole('button', { name: 'Cast' }));
    expect(l.cast).toHaveBeenCalledTimes(1);
  });

  it.each([['by hand', { asked: 'costly', rule: 'manual', dm: false }, []], ['with the material', { asked: 'costly', rule: 'auto', dm: false }, [{ name: 'Blue opal', value: 300 }]], ['with the rule off', undefined, []]] as const)(
    'asks nothing %s', async (_when, materials, inventory) => {
      const l = await press(materials, [...inventory]);
      expect(l.cast).toHaveBeenCalledTimes(1);
      expect(!!vi.mocked(l.cast).mock.calls[0][0].material).toBe(!!materials);
    });
});
