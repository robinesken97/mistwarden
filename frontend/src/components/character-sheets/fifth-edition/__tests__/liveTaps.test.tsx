// Added for Mistwarden on 2026-12-11.
/** Slice 2a: what a tap on the 5E sheet asks of it, for whoever may edit, and nothing for a reader. */
import { describe, it, expect, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WideSheet from '@/test/wideSheet';
import type { SheetLive } from '../sheetLive';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { settle } from '../components/justShown';

/** One tap on a level's row in the Cast button's menu. */
const pick = (choice: number | 'ritual') => userEvent.click(document.querySelector(`[data-cast-row="${choice}"]`) as HTMLElement);
/** The window's Cast button after a level, where a question stands. */
/** An option of the Metamagic segments over the cast menu, or "None". */
const meta = (name: string) => screen.getByRole('radio', { name: new RegExp(`^${name}`) });

const live = (over: Partial<SheetLive> = {}): SheetLive => ({
  hitPoints: vi.fn(), setMaxHitPoints: vi.fn(), toggleDeathSave: vi.fn(), markSlot: vi.fn(), cast: vi.fn(), slotsOnCast: 'auto',
  concentrationMode: 'suggest', concentrate: vi.fn(), pendingHeal: null, applyHeal: vi.fn(), dismissHeal: vi.fn(), endConcentration: vi.fn(), concentrationCheck: null, dismissConcentrationCheck: vi.fn(), useItem: vi.fn(), setCharges: vi.fn(), addEffect: vi.fn(), endEffect: vi.fn(), recoverSlots: vi.fn(),
  pickEquipment: vi.fn(), followSheet: vi.fn(), setPrepared: vi.fn(), drinkItem: vi.fn(), changeCoins: vi.fn(), toggleCondition: vi.fn(), changeExhaustion: vi.fn(), ...over,
});
const slots = { '1': { total: 2, expended: 1 }, '3': { total: 2, expended: 2 }, '4': { total: 1, expended: 0 } };
const caster = (over: Record<string, unknown> = {}) => fifthEditionCharacter({
  level: 7,
  spellcasting: {
    ability: 'intelligence', spellSaveDC: 13, spellAttackBonus: 5, slots,
    spells: [
      { name: 'Fire Bolt', level: 0, prepared: true, ritual: false, concentration: false },
      { name: 'Detect Magic', level: 1, prepared: true, ritual: true, concentration: true },
      { name: 'Fireball', level: 3, prepared: true, ritual: false, concentration: false },
    ],
  },
  ...over,
});

describe('hit points', () => {



  it('is a plain tile for a reader', () => {
    render(<WideSheet character={fifthEditionCharacter()} />);
    expect(screen.queryByRole('button', { name: /Change hit points/ })).toBeNull();
  });
});

describe('slots and dying', () => {
  it('offers Stabilize to a dying creature on a sheet that has no death saves stored', () => {
    render(<WideSheet character={fifthEditionCharacter({ hp: { current: 0, maximum: 30, temporary: 0 }, deathSaves: undefined })} live={live({ death: { stabilize: vi.fn(), revive: vi.fn() } })} />);
    expect(screen.queryByRole('heading', { name: 'Death Saves' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Stabilize' })).toBeInTheDocument();
  });

  it('shows the pact slots in the spell list under their level, beside that level\'s own', async () => {
    const l = live();
    const both = fifthEditionCharacter({ spellcasting: { ability: 'charisma', spells: [{ name: 'Fly', level: 3, prepared: true, ritual: false, concentration: true }], slots: { '1': { total: 4, expended: 0 }, '3': { total: 2, expended: 0 } }, pactSlots: { total: 2, level: 3, expended: 1 } } });
    render(<WideSheet character={both} live={l} />);
    expect(screen.getByText('1 of 2 pact')).toBeInTheDocument();
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Pact slot 1 of 2, left: mark it used' }));
    expect(l.markSlot).toHaveBeenLastCalledWith('pact', true);
  });


});

describe('Cast', () => {
  it('casts a cantrip at once, without a slot', async () => {
    const l = live();
    render(<WideSheet character={caster()} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fire Bolt' }));
    expect(l.cast).toHaveBeenCalledWith({ name: 'Fire Bolt', spellLevel: 0, slotLevel: null, ritual: false, spend: false });
  });

  it('offers the one higher slot left as a row of its own and spends it only on that tap, in auto', async () => {
    const l = live();
    render(<WideSheet character={caster()} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }));
    expect(l.cast).not.toHaveBeenCalled();
    expect(screen.getAllByRole('menuitem').map((row) => row.getAttribute('data-cast-row'))).toEqual(['4']);
    await pick(4);
    expect(l.cast).toHaveBeenCalledWith({ name: 'Fireball', spellLevel: 3, slotLevel: 4, ritual: false, spend: true });
    expect(document.querySelector('[data-cast-menu]')).toBeNull();
    // The keyboard is back on the button, after the menu and after a window.
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Cast Fireball' })).toHaveFocus();
  });

  it('casting options: the Metamagic the sheet knows that fits, one at a time, sent with the cast; Quickened makes it a bonus action', async () => {
    const l = live();
    const sorcerer = caster({
      class: 'Sorcerer',
      choices: ['subtle spell', 'quickened spell', 'careful spell', 'twinned spell'].map((option) => ({ feature: 'class:sorcerer:metamagic', option })),
      featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 4, recharge: 'long' } }],
      spellcasting: { ability: 'charisma', spellSaveDC: 13, spellAttackBonus: 5, slots, spells: [{ name: 'Fireball', level: 3, prepared: true, ritual: false, concentration: false, castingTime: '1 action' }] },
    });
    render(<WideSheet character={sorcerer} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }));
    // Careful Spell needs a save the sheet cannot read here (no library row): not offered.
    expect(screen.queryByRole('radio', { name: /^Careful/ })).toBeNull();
    // Twinned Spell fits Fireball as far as the sheet reads it, and is still not offered: without a target pick it would only spend points.
    expect(screen.queryByRole('radio', { name: /^Twinned/ })).toBeNull();
    const menu = () => screen.getByRole('dialog', { name: 'Cast Fireball' });
    expect(menu()).toHaveTextContent('One Metamagic option per spell. 1 sorcery point left.');
    // Too few points: the row is off in auto, and a press casts nothing.
    await userEvent.click(meta('Quickened'));
    expect(menu()).toHaveTextContent('Font of Magic has 1 left, and this costs 2.');
    expect(document.querySelector('[data-cast-row="4"]')).toHaveAttribute('aria-disabled', 'true');
    await pick(4);
    expect(l.cast).not.toHaveBeenCalled();
    await userEvent.click(meta('Subtle'));
    expect(meta('Quickened')).toHaveAttribute('aria-checked', 'false');
    expect(menu()).toHaveTextContent('Subtle: no words or gestures. Costs 1 of 1 sorcery point.');
    await pick(4);
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ name: 'Fireball', slotLevel: 4, metamagic: ['Subtle Spell'], cost: 'action' }));
    // A press on Cast again starts without a pick.
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }));
    expect(meta('None')).toHaveAttribute('aria-checked', 'true');
  });

  it('Quickened Spell from the menu makes the cast a bonus action; kept by hand, too few points do not close the row', async () => {
    const l = live({ slotsOnCast: 'manual' });
    const sorcerer = caster({
      class: 'Sorcerer',
      choices: [{ feature: 'class:sorcerer:metamagic', option: 'quickened spell' }],
      featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 4, recharge: 'long' } }],
      spellcasting: { ability: 'charisma', slots, spells: [{ name: 'Fireball', level: 3, prepared: true, ritual: false, concentration: false, castingTime: '1 action' }] },
    });
    render(<WideSheet character={sorcerer} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }));
    await userEvent.click(meta('Quickened'));
    await pick(4);
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ metamagic: ['Quickened Spell'], cost: 'bonus', spend: false }));
  });

  it('a menu closed after a pick casts nothing; a question and Back keep the pick', async () => {
    const l = live({ slotsOnCast: 'suggest' });
    const sorcerer = caster({
      class: 'Sorcerer',
      choices: [{ feature: 'class:sorcerer:metamagic', option: 'subtle spell' }],
      featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 0, recharge: 'long' } }],
      spellcasting: { ability: 'charisma', slots, spells: [{ name: 'Fireball', level: 3, prepared: true, ritual: false, concentration: false }] },
    });
    render(<WideSheet character={sorcerer} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }));
    await userEvent.click(meta('Subtle'));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(l.cast).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }));
    await userEvent.click(meta('Subtle'));
    await pick(4);
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(meta('Subtle')).toHaveAttribute('aria-checked', 'true');
    await pick(4);
    await userEvent.click(screen.getByRole('button', { name: 'Spend slot' }));
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ metamagic: ['Subtle Spell'], spend: true }));
  });

  it('Extended Spell doubles the duration the concentration holds', async () => {
    const l = live();
    const sorcerer = caster({
      class: 'Sorcerer',
      choices: [{ feature: 'class:sorcerer:metamagic', option: 'extended spell' }],
      featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 0, recharge: 'long' } }],
      spellcasting: { ability: 'charisma', spellSaveDC: 13, spellAttackBonus: 5, slots, spells: [{ name: 'Detect Magic', level: 1, prepared: true, ritual: false, concentration: true, duration: 'Concentration, up to 10 minutes' }] },
    });
    render(<WideSheet character={sorcerer} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Detect Magic' }));
    await userEvent.click(meta('Extended'));
    await pick(1);
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ metamagic: ['Extended Spell'], concentration: { spell: 'Detect Magic', duration: 'Concentration, up to 20 minutes' } }));
  });

  it('Escape and a press beside the menu close it without a cast', async () => {
    const l = live();
    render(<WideSheet character={caster()} live={l} />);
    const button = screen.getByRole('button', { name: 'Cast Fireball' });
    await userEvent.click(button);
    await userEvent.keyboard('{Escape}');
    expect(document.querySelector('[data-cast-menu]')).toBeNull();
    expect(button).toHaveFocus();
    await userEvent.click(button);
    await userEvent.click(document.querySelector('[data-cast-backdrop]') as HTMLElement);
    expect(document.querySelector('[data-cast-menu]')).toBeNull();
    expect(button).toHaveFocus();
    expect(l.cast).not.toHaveBeenCalled();
  });

  it('asks whether the effect starts where the table only suggests it, and sends a no with the cast', async () => {
    const l = live({ effectAsks: () => true });
    render(<WideSheet character={caster()} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fire Bolt' }));
    expect(l.cast).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'No effect' }));
    expect(l.cast).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Fire Bolt', noEffect: true }));
    await act(async () => {});
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fire Bolt' }));
    await userEvent.click(screen.getByRole('button', { name: 'Start it' }));
    expect(l.cast).toHaveBeenCalledTimes(2);
    expect(vi.mocked(l.cast).mock.lastCall![0]).not.toHaveProperty('noEffect');
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Cast Fire Bolt' })).toHaveFocus();
  });

  it('one tap spends one slot of the tapped level, and a double click no second one', async () => {
    const l = live();
    render(<WideSheet character={caster()} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Detect Magic' }));
    // The double clicks run with the rule that guards them (justShown.ts), the menu having stood a moment.
    settle.ms = 350;
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 400);
    await userEvent.dblClick(document.querySelector('[data-cast-row="4"]') as HTMLElement);
    expect(l.cast).toHaveBeenCalledTimes(1);
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ slotLevel: 4, spend: true }));
    // The own single level casts from the button, and the second click of a double click does nothing more.
    cleanup();
    const one = live();
    render(<WideSheet character={caster({ spellcasting: { ability: 'intelligence', slots: { '3': { total: 2, expended: 0 } }, spells: [{ name: 'Fireball', level: 3, prepared: true }] } })} live={one} />);
    vi.mocked(Date.now).mockReturnValue(Date.now() + 400);
    await userEvent.dblClick(screen.getByRole('button', { name: 'Cast Fireball' }));
    vi.mocked(Date.now).mockRestore();
    settle.ms = 0;
    expect(one.cast).toHaveBeenCalledTimes(1);
    expect(one.cast).toHaveBeenCalledWith({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true });
    expect(document.querySelector('[data-cast-menu]')).toBeNull();
  });

  it('with no slot left the button is off, keeps the focus and says why; a ritual can still be cast from the menu', async () => {
    const l = live();
    render(<WideSheet character={caster({ class: 'Wizard', spellcasting: { ability: 'intelligence', slots: { '1': { total: 2, expended: 2 } }, spells: [{ name: 'Magic Missile', level: 1, prepared: true }, { name: 'Detect Magic', level: 1, prepared: true, ritual: true }] } })} live={l} />);
    const off = screen.getByRole('button', { name: 'Cast Magic Missile' });
    expect(off).toHaveAttribute('aria-disabled', 'true');
    expect(off).toHaveAttribute('title', 'No spell slot left.');
    await userEvent.click(off);
    expect(document.querySelector('[data-cast-menu]')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Magic Missile' }));
    expect(document.querySelector('[data-cast-off]')).toHaveTextContent('No spell slot left.');
    await userEvent.click(screen.getByRole('button', { name: 'Cast Detect Magic' }));
    expect(screen.getAllByRole('menuitem').map((row) => row.getAttribute('data-cast-row'))).toEqual(['ritual']);
    await pick('ritual');
    expect(l.cast).toHaveBeenCalledWith({ name: 'Detect Magic', spellLevel: 1, slotLevel: null, ritual: true, spend: false });
  });

  it('a ritual says so, and offers as ritual or with a slot', async () => {
    const l = live();
    // A wizard: its class casts rituals (castingOptions.ts ritualCastable).
    render(<WideSheet character={caster({ class: 'Wizard' })} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Detect Magic' }));
    await pick('ritual');
    expect(l.cast).toHaveBeenCalledWith({ name: 'Detect Magic', spellLevel: 1, slotLevel: null, ritual: true, spend: false, concentration: { spell: 'Detect Magic' }, keepConcentration: false });
    await userEvent.click(screen.getByRole('button', { name: 'Cast Detect Magic' }));
    await pick(1);
    expect(l.cast).toHaveBeenLastCalledWith({ name: 'Detect Magic', spellLevel: 1, slotLevel: 1, ritual: false, spend: true, concentration: { spell: 'Detect Magic' }, keepConcentration: false });
  });

  it('suggest asks "Spend a 4th-level slot?" and sends the answer', async () => {
    const l = live({ slotsOnCast: 'suggest' });
    render(<WideSheet character={caster()} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }));
    await pick(4);
    expect(l.cast).not.toHaveBeenCalled();
    expect(screen.getByText('Spend a 4th-level slot?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Just log it' }));
    expect(l.cast).toHaveBeenLastCalledWith({ name: 'Fireball', spellLevel: 3, slotLevel: 4, ritual: false, spend: false });
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }));
    await pick(4);
    await userEvent.click(screen.getByRole('button', { name: 'Spend slot' }));
    expect(l.cast).toHaveBeenLastCalledWith({ name: 'Fireball', spellLevel: 3, slotLevel: 4, ritual: false, spend: true });
  });

  it('manual only logs: any level can be named and no slot is spent', async () => {
    const l = live({ slotsOnCast: 'manual' });
    render(<WideSheet character={caster()} live={l} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }));
    expect(screen.getAllByRole('menuitem').map((row) => row.getAttribute('data-cast-row'))).toEqual(['3', '4']);
    await pick(3);
    expect(l.cast).toHaveBeenCalledWith({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: false });
  });

  it('is not offered to a reader', async () => {
    render(<WideSheet character={caster()} />);
    expect(screen.queryByRole('button', { name: /^Cast / })).toBeNull();
  });
});

describe('inventory', () => {
  const items = [
    { name: 'Dagger', quantity: 1, equipped: false },
    { name: 'Ring of Warmth', quantity: 1, equipped: true, requiresAttunement: true, attuned: false },
    { name: 'Potion of Healing', quantity: 2, consumable: true },
  ];
  const character = () => fifthEditionCharacter({ inventory: items, attacks: [{ name: 'Dagger', attackBonus: 5, damageRoll: '1d4+3' }] });




  it('shows a reader plain tiles and plain pills', () => {
    render(<WideSheet character={character()} />);
    expect(screen.queryByRole('button', { name: /^Change .* coins/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dagger: Equip' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Drink/ })).toBeNull();
  });
});

describe('XP by campaign', () => {
  const sheet = () => fifthEditionCharacter({ level: 3, experiencePoints: 1200 });
  /** The XP line stands in the Biography window, which the sheet menu opens. */
  const notes = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Sheet menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Biography' }));
    return screen.getByRole('dialog').textContent;
  };
  it('milestone hides the XP line', () => {
    render(<WideSheet character={sheet()} advancement="milestone" />);
    expect(notes()).not.toContain('XP');
  });
  it('xp shows "XP n / next"', () => {
    render(<WideSheet character={sheet()} advancement="xp" live={live({ awardXp: vi.fn() })} />);
    expect(notes()).toMatch(/XP1\.?200 \/ 2\.?700/);
  });
  it('a player has no award button', () => {
    render(<WideSheet character={sheet()} advancement="xp" live={live()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sheet menu' }));
    expect(screen.queryByRole('menuitem', { name: /Add XP/ })).toBeNull();
  });
  it('without a campaign the XP shows as it always did', () => {
    render(<WideSheet character={sheet()} />);
    expect(notes()).toMatch(/XP1\.?200 \/ 2\.?700/);
  });
});
