// Added for Mistwarden on 2026-12-22.
/**
 * What a damage roll uses of the sheet's feature riders: Divine Smite's slot goes with the roll (not with Add), once;
 * Sneak Attack counts once a turn, in a fight by the server's turn, outside one until Reset.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as React from 'react';
import { act, render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Attacks from '@/components/sheet/tab-sheet/Attacks';
import { sheetCore } from '@/components/sheet/model/core';
import { character } from '@/components/sheet/__tests__/fixtures';
import type { TabProps } from '@/components/sheet/types';
import WideSheet from '@/test/wideSheet';
import { fifthEditionCharacter } from './fifthEditionFixture';
import type { DiceRolledEvent } from '@/types';
import { ToastProvider } from '@/contexts/ToastContext';
import type { SheetLive } from '../sheetLive';
import { recordRiderUses, resetRiderUse, type RiderSpend } from '@/utils/sheetMechanics';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import { useEffectsOfCharacter, useGameStore } from '@/stores/gameStore';
import { settle } from '../components/justShown';
import type { Token } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

/** The linked library rows are read through the query client. */
const Providers = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}><ToastProvider>{children}</ToastProvider></QueryClientProvider>
);

vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket: { emitEffectEnd: vi.fn(), on: vi.fn(), off: vi.fn() } }) }));

const feature = (name: string) => ({ name, description: '', ...srdFeatureBlocks(name) });
const base = { attacks: [], level: 5, proficiencyBonus: 3, stats: { dexterity: { score: 18 }, strength: { score: 16 } } };
const slots = (one: [number, number], two: [number, number]) => ({ 1: { total: one[0], expended: one[1] }, 2: { total: two[0], expended: two[1] } });
const paladin = (spell = slots([4, 0], [2, 0])) => ({
  ...base, class: 'Paladin', classes: [{ name: 'Paladin', level: 5 }], inventory: [{ name: 'Longsword', equipped: true }],
  featuresAndTraits: [feature('Divine Smite')], spellcasting: { ability: 'Charisma', slots: spell, spells: [] },
}) as unknown as FifthEditionCharacterData;
const rogue = {
  ...base, class: 'Rogue', classes: [{ name: 'Rogue', level: 5 }], inventory: [{ name: 'Dagger', equipped: true }], featuresAndTraits: [feature('Sneak Attack')],
} as unknown as FifthEditionCharacterData;

type Target = { name?: string; creatureType?: string; obscured?: boolean };
/** A creature the app knows to be neither undead nor fiend. */
const bandit: Target = { name: 'Bandit', creatureType: 'Medium humanoid (any race)' };
let stored: FifthEditionCharacterData;
/** A save from another screen. */
let write: (change: (sheet: FifthEditionCharacterData) => FifthEditionCharacterData) => void;
const record = vi.fn<(uses: readonly RiderSpend[]) => void>();
type Props = { start: FifthEditionCharacterData; mode?: 'auto' | 'suggest' | 'manual'; onRollDamage: () => void | Promise<boolean>; answer?: () => Promise<boolean> };
/** The sheet's Attacks as Sheet.tsx draws them: a use is written and the rows drawn again; `answer` stands for the save. */
function Sheet({ start, mode = 'auto', onRollDamage, answer }: Props) {
  const [sheet, setSheet] = React.useState(start);
  const [openRow, setOpenRow] = React.useState<string | null>(null);
  const riderPicks = React.useState({});
  stored = sheet;
  write = setSheet;
  const live = {
    slotsOnCast: mode,
    recordRiders: async (uses: readonly RiderSpend[]) => {
      record(uses);
      if (answer && !(await answer())) return false;
      setSheet((now) => recordRiderUses(now, uses));
      return true;
    },
    resetRider: (name: string, turn: string | null) => setSheet((now) => resetRiderUse(now, name, turn)),
  } as unknown as SheetLive;
  const props = { character: character(sheet, { campaignId: 'k1' }), onRoll: onRollDamage };
  const core = sheetCore(props, useEffectsOfCharacter('c1'));
  const roll = { rollAttack: vi.fn(), roll: onRollDamage, riderPicks, hitFor: null, critFor: null, killFor: null } as unknown as TabProps['roll'];
  return <Attacks data={core.data} mods={core.mods} core={core} roll={roll} live={live} props={props} openRow={{ key: openRow, toggle: (key) => setOpenRow((now) => (now === key ? null : key)) }} />;
}
/** The creature selected on the map. */
const aimAt = (target: Target) => act(() => useGameStore.setState({
  tokens: { z: { id: 'z', name: target.name ?? '', characterId: null, obscured: target.obscured, statBlock: { creatureType: target.creatureType } } as unknown as Token }, selectedTokenId: 'z',
}));
const draw = ({ target, ...props }: Partial<Props> & { target?: Target } = {}) => {
  const onRollDamage = vi.fn();
  if (target) aimAt(target);
  render(<Sheet start={paladin()} onRollDamage={onRollDamage} {...props} />, { wrapper: Providers });
  return onRollDamage;
};
const toggle = (name = 'Divine Smite', weapon = 'Longsword') => screen.getByRole('switch', { name: `${name} on ${weapon}` });
const noToggle = (name: string, weapon: string) => expect(screen.queryByRole('switch', { name: `${name} on ${weapon}` })).toBeNull();
/** Switches it on, or off again. */
const press = (name?: string, weapon?: string) => userEvent.click(toggle(name, weapon));
/** The switch's row: its name, its dice and what it says. */
const said = (name = 'Divine Smite') => document.querySelector(`[data-attack-switch="${name}"]`)!.textContent;
const pick = (level: number) => userEvent.click(document.querySelector(`[data-cast-row="${level}"]`) as HTMLElement);
const damage = (expression: string) => userEvent.click(screen.getByRole('button', { name: (label) => label.endsWith(`: damage ${expression}`) }));
const left = (level: 1 | 2) => stored.spellcasting!.slots![level]!.total - stored.spellcasting!.slots![level]!.expended;
const fight = (turnId: string, characterId = 'c1') => act(() => useGameStore.setState({
  combat: { active: true, round: 1, currentTokenId: 't', turnId, combatants: [{ tokenId: 't', characterId }] } as never,
}));

const initial = useGameStore.getState();
beforeEach(() => { cleanup(); record.mockClear(); });
afterEach(() => act(() => useGameStore.setState(initial, true)));

describe('Divine Smite on a weapon', () => {
  it('spends the picked slot with the damage roll, not with the switch, once', async () => {
    const onRollDamage = draw();
    await press();
    await pick(2);
    expect(record).not.toHaveBeenCalled();
    expect(said()).toContain('2nd level');
    expect(toggle()).toBeChecked();
    await damage('1d8+3+3d8');
    expect(onRollDamage).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledTimes(1);
    expect([left(1), left(2)]).toEqual([4, 1]);
    // The next roll has the weapon's dice alone and spends nothing.
    await damage('1d8+3');
    expect([left(1), left(2)]).toEqual([4, 1]);
    expect(said()).not.toContain('Used');
  });

  it('spends nothing when it is switched off before the roll', async () => {
    draw();
    await press();
    await pick(1);
    await press();
    await damage('1d8+3');
    expect(record).not.toHaveBeenCalled();
  });

  it('takes the only level left without a menu, and says so when no slot is left', async () => {
    draw({ start: paladin(slots([4, 3], [2, 2])), target: bandit });
    await press();
    expect(document.querySelector('[data-cast-menu]')).toBeNull();
    await damage('1d8+3+2d8');
    expect(left(1)).toBe(0);
    expect(said()).toContain('No slot left');
    expect(toggle()).toBeDisabled();
  });

  it('rolls once and spends once on a double tap while the save is on its way', async () => {
    let done!: (ok: boolean) => void;
    const onRollDamage = draw({ answer: () => new Promise((resolve) => { done = resolve; }) });
    await press();
    await pick(1);
    await damage('1d8+3+2d8');
    await damage('1d8+3+2d8');
    expect(record).toHaveBeenCalledTimes(1);
    expect(onRollDamage).not.toHaveBeenCalled();
    await act(async () => done(true));
    expect(onRollDamage).toHaveBeenCalledTimes(1);
    expect(left(1)).toBe(3);
  });

  it('keeps the use and rolls nothing when the save fails; the next try hands over the same id', async () => {
    let ok = false;
    const onRollDamage = draw({ answer: () => Promise.resolve(ok) });
    await press();
    await pick(1);
    await damage('1d8+3+2d8');
    expect(onRollDamage).not.toHaveBeenCalled();
    expect(toggle()).toBeChecked();
    ok = true;
    await damage('1d8+3+2d8');
    expect(onRollDamage).toHaveBeenCalledTimes(1);
    expect(record.mock.calls[1][0][0].id).toBe(record.mock.calls[0][0][0].id);
  });

  it('keeps the pick when the roll is refused; the next try rolls it and spends nothing more', async () => {
    let made = false;
    const onRollDamage = vi.fn(() => Promise.resolve(made));
    draw({ onRollDamage });
    await press();
    await pick(1);
    await damage('1d8+3+2d8');
    expect(toggle()).toBeChecked();
    made = true;
    await damage('1d8+3+2d8');
    expect(onRollDamage).toHaveBeenCalledTimes(2);
    expect(left(1)).toBe(3);
    expect(toggle()).not.toBeChecked();
  });

  it('after a lost answer and off, on is the same smite again: no second slot', async () => {
    let ok = false;
    const onRollDamage = draw({ answer: () => Promise.resolve(ok), start: paladin(slots([4, 3], [2, 2])), target: bandit });
    await press();
    await damage('1d8+3+2d8');
    // The server had saved it: the sheet read again shows the slot spent.
    act(() => write((sheet) => recordRiderUses(sheet, record.mock.calls[0][0])));
    await press();
    expect(toggle()).not.toBeChecked();
    expect(said()).not.toContain('No slot left');
    await press();
    expect(document.querySelector('[data-cast-menu]')).toBeNull();
    ok = true;
    await damage('1d8+3+2d8');
    expect(record.mock.calls[1][0][0].id).toBe(record.mock.calls[0][0][0].id);
    expect(onRollDamage).toHaveBeenCalledTimes(1);
    expect(left(1)).toBe(0);
  });

  it('after switching off a smite whose slot is not spent, on asks again', async () => {
    const onRollDamage = draw({ answer: () => Promise.resolve(false) });
    await press();
    await pick(1);
    await damage('1d8+3+2d8');
    await press();
    await press();
    expect(document.querySelector('[data-cast-menu]')).not.toBeNull();
    await pick(2);
    await damage('1d8+3+3d8');
    expect(record.mock.calls[1][0][0].id).not.toBe(record.mock.calls[0][0][0].id);
    expect(onRollDamage).not.toHaveBeenCalled();
  });

  it('asks on suggest, and keeps the slot where the player says so', async () => {
    const onRollDamage = draw({ mode: 'suggest' });
    await press();
    await pick(1);
    expect(screen.getByText('Spend a 1st-level slot?')).toBeTruthy();
    // The window's head carries the row's symbol, the winged sword, not the wand of a cast.
    const tile = screen.getByRole('dialog').querySelector('[data-title-tile]')!;
    expect(tile.querySelector('.lucide-wand-sparkles')).toBeNull();
    expect(tile.querySelector('svg')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Keep slot' }));
    await damage('1d8+3+2d8');
    expect(onRollDamage).toHaveBeenCalledTimes(1);
    expect(left(1)).toBe(4);
    await press();
    await pick(1);
    await userEvent.click(screen.getByRole('button', { name: 'Spend slot' }));
    await damage('1d8+3+2d8');
    expect(left(1)).toBe(3);
  });

  it('by hand offers every level and spends none', async () => {
    draw({ mode: 'manual', start: paladin(slots([4, 4], [2, 2])) });
    await press();
    await pick(2);
    await damage('1d8+3+3d8');
    expect([left(1), left(2)]).toEqual([0, 0]);
    expect(record).not.toHaveBeenCalled();
  });

  it.each([
    ['an undead', { name: 'Zombie', creatureType: 'Medium undead' }, '1d8+3+3d8'],
    ['a humanoid', bandit, '1d8+3+2d8'],
  ])('against %s, known to the app, takes its one level at once with the dice that allows', async (_, target, expression) => {
    draw({ target, start: paladin(slots([4, 0], [0, 0])) });
    await press();
    expect(document.querySelector('[data-cast-menu]')).toBeNull();
    await damage(expression);
    expect(record).toHaveBeenCalledTimes(1);
  });

  const versus = () => screen.queryByRole('switch', { name: 'Undead or fiend' });

  it.each([
    ['nothing is targeted', undefined],
    ['the player may not name the target', { creatureType: 'undead', obscured: true }],
    ['the target has no type', { name: 'Thing' }],
  ])('where %s, asks even for one level, the switch off and by hand', async (_, target) => {
    draw({ target, start: paladin(slots([4, 0], [0, 0])) });
    await press();
    expect(versus()!.getAttribute('aria-checked')).toBe('false');
    await userEvent.click(versus()!);
    await pick(1);
    await damage('1d8+3+3d8');
    expect(left(1)).toBe(3);
  });

  it('has the switch on in the slot window for an undead the app knows; switched off, the die stays out', async () => {
    draw({ target: { name: 'Zombie', creatureType: 'Medium undead' } });
    await press();
    expect(versus()!.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(versus()!);
    await pick(1);
    await damage('1d8+3+2d8');
    expect(left(1)).toBe(3);
  });

  it('on suggest with one level asks with the switch too', async () => {
    draw({ mode: 'suggest', start: paladin(slots([4, 0], [0, 0])) });
    await press();
    await userEvent.click(versus()!);
    await userEvent.click(screen.getByRole('button', { name: 'Spend slot' }));
    await damage('1d8+3+3d8');
  });

  it.each([
    ['two levels and a target known to be neither', bandit, slots([4, 0], [2, 0]), '6 slots left'],
    ['one level and no target', undefined, slots([4, 3], [0, 0]), '1 slot left'],
    ['one level and a humanoid', bandit, slots([4, 0], [0, 0]), '4 slots left'],
    ['one level and an undead', { name: 'Zombie', creatureType: 'undead' }, slots([4, 0], [0, 0]), '4 slots left'],
  ])('counts the slots left before it is switched on: %s', (_, target, spell, fact) => {
    draw({ target, start: paladin(spell) });
    expect(said()).toContain(fact);
  });
});

describe('Sneak Attack, once per turn', () => {
  const sneak = () => press('Sneak Attack', 'Dagger');
  const sneakSays = () => said('Sneak Attack');
  const reset = () => userEvent.click(screen.getByRole('button', { name: 'Reset Sneak Attack on Dagger' }));

  it('in a fight is used until the turn passes, also after a reload', async () => {
    fight('t1');
    draw({ start: rogue });
    await sneak();
    await damage('1d4+4+3d6');
    expect(sneakSays()).toContain('Used this turn');
    noToggle('Sneak Attack', 'Dagger');
    const saved = stored;
    cleanup();
    draw({ start: saved });
    expect(sneakSays()).toContain('Used this turn');
    fight('t2');
    expect(sneakSays()).toContain('Once per turn');
    expect(toggle('Sneak Attack', 'Dagger')).not.toBeChecked();
  });

  it('outside a fight, or for a character who is not in it, stays used until Reset', async () => {
    fight('t1', 'someone else');
    draw({ start: rogue });
    await sneak();
    await damage('1d4+4+3d6');
    expect(sneakSays()).toContain('Used');
    await reset();
    expect(toggle('Sneak Attack', 'Dagger')).not.toBeChecked();
    expect(stored.riderUses).toEqual([]);
  });

  it('is switched on at once, with no kind to answer and no slots to count', async () => {
    draw({ start: rogue });
    await sneak();
    expect(screen.queryByRole('switch', { name: 'Undead or fiend' })).toBeNull();
    expect(sneakSays()).not.toMatch(/slot|or more/);
  });

  it('is not used by a roll that was refused', async () => {
    fight('t1');
    draw({ start: rogue, onRollDamage: () => Promise.resolve(false) });
    await sneak();
    await damage('1d4+4+3d6');
    expect(record).not.toHaveBeenCalled();
    expect(toggle('Sneak Attack', 'Dagger')).toBeChecked();
  });

  it('rolls once and counts once on a double tap while the roll is on its way', async () => {
    fight('t1');
    let done!: (made: boolean) => void;
    const onRollDamage = vi.fn(() => new Promise<boolean>((resolve) => { done = resolve; }));
    draw({ start: rogue, onRollDamage });
    await sneak();
    await damage('1d4+4+3d6');
    await damage('1d4+4+3d6');
    expect(onRollDamage).toHaveBeenCalledTimes(1);
    await act(async () => done(true));
    expect(record).toHaveBeenCalledTimes(1);
    expect(sneakSays()).toContain('Used this turn');
  });

  it('a double tap on the switch keeps it on; a later tap switches it off', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    settle.ms = 350;
    try {
      draw({ start: rogue });
      // Past whatever the test before pressed.
      vi.setSystemTime(Date.now() + 1000);
      await sneak();
      await sneak();
      expect(toggle('Sneak Attack', 'Dagger')).toBeChecked();
      vi.setSystemTime(Date.now() + 400);
      await sneak();
      expect(toggle('Sneak Attack', 'Dagger')).not.toBeChecked();
    } finally {
      settle.ms = 0;
      vi.useRealTimers();
    }
  });

  it('leaves out of the roll a use another screen made meanwhile', async () => {
    fight('t1');
    const onRollDamage = draw({ start: rogue });
    await sneak();
    act(() => write((sheet) => recordRiderUses(sheet, [{ id: 'other', name: 'Sneak Attack', turn: 't1' }])));
    expect(sneakSays()).toContain('Used this turn');
    await damage('1d4+4');
    expect(onRollDamage).toHaveBeenCalledTimes(1);
    expect(record).not.toHaveBeenCalled();
  });
});

describe('once per turn, in another creature\u2019s turn', () => {
  const cleric = {
    ...base, class: 'Cleric', classes: [{ name: 'Cleric', level: 8, subclass: 'Life Domain' }], inventory: [{ name: 'Mace', equipped: true }], featuresAndTraits: [feature('Divine Strike')],
  } as unknown as FifthEditionCharacterData;
  const turnOf = (tokenId: string) => act(() => useGameStore.setState({
    combat: { active: true, round: 1, currentTokenId: tokenId, turnId: `turn of ${tokenId}`, combatants: [{ tokenId: 't', characterId: 'c1' }, { tokenId: 'foe', characterId: null }] } as never,
  }));
  const reset = (name: string, weapon: string) => screen.queryByRole('button', { name: `Reset ${name} on ${weapon}` });

  it('Divine Strike is for the own turn: in another it is not offered, with the reason, until Reset', async () => {
    turnOf('foe');
    draw({ start: cleric });
    expect(said('Divine Strike')).toContain('Not your turn');
    noToggle('Divine Strike', 'Mace');
    await userEvent.click(reset('Divine Strike', 'Mace')!);
    await press('Divine Strike', 'Mace');
    await damage('1d6+3+1d8');
    expect(record.mock.calls[0][0][0]).toMatchObject({ name: 'Divine Strike', turn: 'turn of foe' });
  });

  it('a Divine Strike switched on in the own turn stays out of a roll in the next creature\u2019s', async () => {
    turnOf('t');
    draw({ start: cleric });
    await press('Divine Strike', 'Mace');
    turnOf('foe');
    await damage('1d6+3');
    expect(record).not.toHaveBeenCalled();
  });

  const ranger = (name: string) => ({
    ...base, class: 'Ranger', level: 20, classes: [{ name: 'Ranger', level: 20, subclass: 'Hunter' }], inventory: [{ name: 'Shortsword', equipped: true }], stats: { ...base.stats, wisdom: { score: 16 } },
    featuresAndTraits: [feature(name)],
  }) as unknown as FifthEditionCharacterData;

  it('Foe Slayer is for the own turn too', () => {
    turnOf('foe');
    draw({ start: ranger('Foe Slayer') });
    expect(said('Foe Slayer')).toContain('Not your turn');
    noToggle('Foe Slayer', 'Shortsword');
  });

  it('Colossus Slayer is offered in any turn', () => {
    turnOf('foe');
    draw({ start: ranger('Colossus Slayer') });
    expect(toggle('Colossus Slayer', 'Shortsword')).toBeTruthy();
    expect(said('Colossus Slayer')).not.toContain('Not your turn');
  });

  it('Sneak Attack is offered in any turn', () => {
    turnOf('foe');
    draw({ start: rogue });
    expect(toggle('Sneak Attack', 'Dagger')).toBeTruthy();
    expect(said('Sneak Attack')).not.toContain('Not your turn');
  });
});

describe('Divine Smite on the whole sheet', () => {
  const sword = () => document.querySelector('[data-attack-entry="Longsword"]') as HTMLElement;
  const smite = () => userEvent.click(toggle());
  const hitFor = (expression: string) => userEvent.click(screen.getByRole('button', { name: `Roll Longsword: damage ${expression}` }));
  /** The view over a sheet that is written as useSheetActions writes it. */
  function View({ onRoll, onRollForResult }: { onRoll: () => Promise<boolean>; onRollForResult?: () => Promise<{ made: boolean; result: DiceRolledEvent }> }) {
    const [sheet, setSheet] = React.useState(paladin());
    stored = sheet;
    const live = {
      slotsOnCast: 'auto', cast: async () => {}, concentrate: () => {}, markSlot: () => {},
      recordRiders: async (uses: readonly RiderSpend[]) => { record(uses); setSheet((now) => recordRiderUses(now, uses)); return true; },
    } as unknown as SheetLive;
    return <WideSheet character={fifthEditionCharacter(sheet as unknown as Record<string, unknown>)} live={live} onRoll={onRoll} onRollForResult={onRollForResult} />;
  }

  it('keeps the pick after a refused roll, says its slot is spent, and the next try spends nothing more', async () => {
    let made = false;
    render(<View onRoll={() => Promise.resolve(made)} />, { wrapper: Providers });
    await smite();
    await pick(1);
    await hitFor('1d8+3+2d8');
    expect(toggle()).toBeChecked();
    expect(sword().textContent).toContain('Slot already spent');
    made = true;
    await hitFor('1d8+3+2d8');
    expect(left(1)).toBe(3);
    expect(toggle()).not.toBeChecked();
    expect(sword().textContent).not.toContain('Slot already spent');
  });

  it('after a refused critical roll the next try is the critical hit still', async () => {
    let made = false;
    const onRoll = vi.fn(() => Promise.resolve(made));
    const nat20 = { result: 26, breakdown: { rolls: [{ type: 'dice', sides: 20, count: 1, results: [20] }] } } as unknown as DiceRolledEvent;
    render(<View onRoll={onRoll} onRollForResult={async () => ({ made: true, result: nat20 })} />, { wrapper: Providers });
    await userEvent.click(screen.getByRole('button', { name: /^Roll Longsword: to hit/ }));
    await smite();
    await pick(1);
    const crit = () => userEvent.click(screen.getByRole('button', { name: 'Roll Longsword: Critical damage 2d8+3+4d8' }));
    await crit();
    made = true;
    await crit();
    expect(onRoll).toHaveBeenLastCalledWith('2d8+3+4d8', expect.stringMatching(/critical\)$/i), expect.anything());
    expect(screen.queryByRole('button', { name: /: Critical damage/ })).toBeNull();
  });
});

describe('riders on a typed attack', () => {
  const typed = (name: string) => ({ name, attackBonus: 5, damageRoll: '1d8+3', damageType: 'slashing', range: 5 });
  const menu = (start: FifthEditionCharacterData, name: string) => {
    cleanup();
    draw({ start: { ...start, inventory: [], attacks: [typed(name)] } as unknown as FifthEditionCharacterData });
    return [...document.querySelector(`[data-attack-entry="${name}"]`)!.querySelectorAll('[data-attack-switch]')].map((row) => row.getAttribute('data-attack-switch')).join();
  };

  it('offers what the SRD weapon of that name allows, never by the typed range', () => {
    expect(menu(paladin(), 'Longsword')).toBe('Divine Smite');
    expect(menu(paladin(), '+1 Longsword')).toBe('Divine Smite');
    expect(menu(rogue, 'Rapier')).toBe('Sneak Attack');
    expect(menu(rogue, 'Longsword')).toBe('');
    expect(menu(paladin(), 'Shocking Grasp')).toBe('');
    expect(menu(paladin(), 'Longsword of Fire')).toBe('');
  });
});
