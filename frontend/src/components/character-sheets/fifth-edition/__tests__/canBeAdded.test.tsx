// Added for Mistwarden on 2026-12-20.
/**
 * What can come on top of a weapon's damage, under its attack: every extra is a switch of its own, nothing twice. A running spell's rider is on
 * of itself, a feature the roll menu adds (Sneak Attack) puts its dice on the weapon's next damage roll once, a spell not running has Cast.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as React from 'react';
import { act, render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Attacks from '@/components/sheet/tab-sheet/Attacks';
import { sheetCore } from '@/components/sheet/model/core';
import { character as sheetCharacter } from '@/components/sheet/__tests__/fixtures';
import type { TabProps } from '@/components/sheet/types';
import { ToastProvider } from '@/contexts/ToastContext';
import WideSheet from '@/test/wideSheet';
import type { SheetLive } from '../sheetLive';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import { rollKindLabel, rollParts } from '@/utils/rollKinds';
import { sheetSpellSymbol } from '@/utils/sheetAttacks';
import { useEffectsOfCharacter, useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

/** The cast window's own Cast button, which finishes: the row's button is out of sight while the window is open. */
/** One tap on a level's row in the Cast button's menu. */
const pick = (choice: number | 'ritual') => userEvent.click(document.querySelector(`[data-cast-row="${choice}"]`) as HTMLElement);

vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket: { emitEffectEnd: vi.fn() } }) }));

const rogue = {
  attacks: [], level: 5, classes: [{ name: 'Rogue', level: 5 }], proficiencyBonus: 3, stats: { dexterity: { score: 18 }, strength: { score: 10 } },
  inventory: [{ name: 'Dagger', equipped: true }],
  featuresAndTraits: [{ name: 'Sneak Attack', description: '', ...srdFeatureBlocks('Sneak Attack') }],
} as unknown as FifthEditionCharacterData;
const mark: EffectView = {
  id: 'fx-mark', remainingRounds: 8, pending: false, concentration: true, canEnd: true, canAccept: false, targetCharacterId: 'char-1',
  effect: { ...srdSpellEffect("Hunter's Mark")! },
};
type View = { sheet: FifthEditionCharacterData; applied?: EffectView[]; live?: SheetLive; onRoll?: () => void; critFor?: string };
let update: (next: Partial<View>) => void;
/** The sheet's Attacks as Sheet.tsx draws them. */
function Tab(first: View) {
  const [view, setView] = React.useState(first);
  const [openRow, setOpenRow] = React.useState<string | null>(null);
  const riderPicks = React.useState({});
  update = (next) => setView((now) => ({ ...now, ...next }));
  const onRoll = view.onRoll ?? (() => {});
  const props = { character: sheetCharacter(view.sheet), onRoll };
  const core = sheetCore(props, useEffectsOfCharacter('c1'));
  const roll = { rollAttack: vi.fn(), roll: onRoll, riderPicks, hitFor: null, critFor: view.critFor ?? null, killFor: null } as unknown as TabProps['roll'];
  return <Attacks data={core.data} mods={core.mods} core={core} roll={roll} live={view.live} props={props} openRow={{ key: openRow, toggle: (key) => setOpenRow((now) => (now === key ? null : key)) }} />;
}
const onCharacter = (applied: EffectView[] = []) => useGameStore.setState({ effects: applied.map((view) => ({ ...view, targetCharacterId: 'c1' })) });
const draw = (view: View) => {
  cleanup();
  onCharacter(view.applied);
  return render(<Tab {...view} />, { wrapper: ({ children }) => <QueryClientProvider client={new QueryClient()}><ToastProvider>{children}</ToastProvider></QueryClientProvider> });
};
/** The same sheet, read again with something else on it. */
const redraw = (next: Partial<View>) => act(() => { if (next.applied) onCharacter(next.applied); update(next); });

/** The attack's own block. */
const entry = (weapon: string) => within(document.querySelector(`[data-attack-entry="${weapon}"]`) as HTMLElement);
/** What can be added to it, by name, in the order drawn. */
const rowsOf = (weapon: string) => [...(document.querySelector(`[data-attack-entry="${weapon}"]`)?.querySelectorAll('[data-attack-switch]') ?? [])].map((row) => row.getAttribute('data-attack-switch'));
const rowOf = (weapon: string, name: string) => document.querySelector(`[data-attack-entry="${weapon}"] [data-attack-switch="${name}"]`) as HTMLElement;
const toggle = (weapon: string, name: string) => entry(weapon).getByRole('switch', { name: `${name} on ${weapon}` });
const damageButton = (expression: string, weapon = 'Dagger', word = 'damage') => screen.getByRole('button', { name: `Roll ${weapon}: ${word} ${expression}` });
const firstDamage = (weapon: string) => entry(weapon).getAllByRole('button', { name: /damage / })[0];

const initial = useGameStore.getState();
beforeEach(() => cleanup());
afterEach(() => act(() => useGameStore.setState(initial, true)));

describe('the rows that can be added', () => {
  it('stand on a closed weapon: Sneak Attack and Hunter\'s Mark, each a switch, each once', () => {
    draw({ sheet: rogue, applied: [mark] });
    expect(rowsOf('Dagger')).toEqual(['Sneak Attack', "Hunter's Mark"]);
    expect(rowOf('Dagger', 'Sneak Attack').textContent).toContain('Once per turn');
    expect(toggle('Dagger', 'Sneak Attack')).not.toBeChecked();
    expect(toggle('Dagger', "Hunter's Mark")).toBeTruthy();
  });

  it('the switch puts the dice on the next damage roll once; off takes them away', async () => {
    const onRoll = vi.fn();
    draw({ sheet: rogue, onRoll });
    await userEvent.click(toggle('Dagger', 'Sneak Attack'));
    expect(toggle('Dagger', 'Sneak Attack')).toBeChecked();
    await userEvent.click(damageButton('1d4+4+3d6'));
    expect(onRoll).toHaveBeenLastCalledWith('1d4+4+3d6', 'Dagger Damage (piercing, Sneak Attack +3d6)', [{ expression: '1d4+4', type: 'piercing' }, { expression: '3d6', type: 'piercing' }]);
    // The roll cleared it: the next roll has the weapon's dice alone.
    expect(toggle('Dagger', 'Sneak Attack')).not.toBeChecked();
    await userEvent.click(damageButton('1d4+4'));
    expect(onRoll).toHaveBeenLastCalledWith('1d4+4', 'Dagger Damage (piercing)', [{ expression: '1d4+4', type: 'piercing' }]);

    await userEvent.click(toggle('Dagger', 'Sneak Attack'));
    await userEvent.click(toggle('Dagger', 'Sneak Attack'));
    expect(damageButton('1d4+4')).toBeTruthy();
  });

  it('after a natural 20 the added dice are rolled twice, as the row says', async () => {
    const onRoll = vi.fn();
    draw({ sheet: rogue, onRoll, critFor: 'Dagger' });
    await userEvent.click(toggle('Dagger', 'Sneak Attack'));
    await userEvent.click(damageButton('2d4+4+6d6', 'Dagger', 'Critical damage'));
    expect(onRoll).toHaveBeenLastCalledWith('2d4+4+6d6', 'Dagger Damage (piercing, Sneak Attack +6d6, Critical)', [{ expression: '2d4+4', type: 'piercing' }, { expression: '6d6', type: 'piercing' }]);
  });

  it('are the same on the opened weapon, still once', async () => {
    draw({ sheet: rogue, applied: [mark] });
    await userEvent.click(screen.getByRole('button', { name: /^Dagger/ }));
    expect(document.querySelector('[data-attack-entry="Dagger"]')!.hasAttribute('data-attack-open')).toBe(true);
    expect(rowsOf('Dagger')).toEqual(['Sneak Attack', "Hunter's Mark"]);
  });
});

const paladin = {
  ...rogue, class: 'Paladin', classes: [{ name: 'Paladin', level: 5 }], featuresAndTraits: [],
  spellcasting: { ability: 'Charisma', slots: { 1: { total: 4, expended: 0 }, 2: { total: 2, expended: 0 } }, spells: [{ name: 'Divine Favor', level: 1, prepared: true }, { name: 'Fireball', level: 3, prepared: true }] },
} as unknown as FifthEditionCharacterData;
const liveStub = () => ({ cast: vi.fn(), slotsOnCast: 'auto', concentrationMode: 'suggest', concentrate: vi.fn() }) as unknown as SheetLive;

describe('dice added to a damage roll', () => {
  const feature = (name: string) => ({ name, description: '', ...srdFeatureBlocks(name) });
  const smiter = (level: number, weapon: string, features: string[]) => ({ ...paladin, level, classes: [{ name: 'Paladin', level }], inventory: [{ name: weapon, equipped: true }], featuresAndTraits: features.map(feature) }) as unknown as FifthEditionCharacterData;
  it.each([
    ['Sneak Attack', rogue, 'Dagger', ['piercing'], ['Sneak Attack +3d6'], ['piercing', 'piercing']],
    ['Divine Smite', smiter(5, 'Longsword', ['Divine Smite']), 'Longsword', ['slashing', 'radiant'], ['Divine Smite +2d8'], ['slashing', 'radiant']],
    ['Improved Divine Smite', smiter(11, 'Longsword', ['Improved Divine Smite']), 'Longsword', ['slashing', 'radiant'], ['Improved Divine Smite +1d8'], ['slashing', 'radiant']],
  ])('%s keeps the roll a damage roll, its types split', async (name, sheet, weapon, types, terms, partTypes) => {
    const onRollDamage = vi.fn();
    draw({ sheet, onRoll: onRollDamage });
    // A smite's row keeps the winged sword, not its class's picture.
    // Improved Divine Smite is on from the start, without a press.
    const always = name === 'Improved Divine Smite';
    expect(!!rowOf(weapon, name).querySelector('[data-smite]')).toBe(name.endsWith('Smite'));
    expect(toggle(weapon, name).getAttribute('aria-checked')).toBe(String(always));
    if (!always) await userEvent.click(toggle(weapon, name));
    await userEvent.click(firstDamage(weapon));
    // No target to read its kind from: the smite's extra die is asked for before the roll.
    if (name === 'Divine Smite') await userEvent.click(screen.getByRole('button', { name: 'No' }));
    const [, purpose, parts] = onRollDamage.mock.lastCall!;
    const { kind, label } = rollKindLabel({ purpose });
    expect(kind).toBe('damage');
    expect(rollParts(kind, label)).toMatchObject({ what: weapon, damageTypes: types, terms: terms.map((text) => ({ text })) });
    expect(parts.map((p: { type: string }) => p.type)).toEqual(partTypes);
  });

  it('Divine Smite only on a melee weapon attack: not on a longbow, on a thrown weapon\'s melee attack', () => {
    const features = ['Divine Smite', 'Improved Divine Smite'];
    draw({ sheet: smiter(11, 'Longbow', features) });
    expect(rowsOf('Longbow')).toEqual([]);
    draw({ sheet: smiter(11, 'Javelin', features) });
    expect(toggle('Javelin', 'Divine Smite')).not.toBeChecked();
    expect(toggle('Javelin', 'Improved Divine Smite')).toBeChecked();
  });

  it('Improved Divine Smite taken off stays off for the rolls after it, until it is added again', async () => {
    const onRollDamage = vi.fn();
    draw({ sheet: smiter(11, 'Longsword', ['Improved Divine Smite']), onRoll: onRollDamage });
    const roll = async () => {
      await userEvent.click(firstDamage('Longsword'));
      return onRollDamage.mock.lastCall![2].length;
    };
    expect(await roll()).toBe(2);
    expect(await roll()).toBe(2);
    await userEvent.click(toggle('Longsword', 'Improved Divine Smite'));
    expect(await roll()).toBe(1);
    expect(await roll()).toBe(1);
    await userEvent.click(toggle('Longsword', 'Improved Divine Smite'));
    expect(await roll()).toBe(2);
  });
});

describe('which weapon a feature\'s dice are offered on', () => {
  const sheet = (name: string, cls: string, weapons: string[], stats = { strength: { score: 16 }, dexterity: { score: 14 } }) => ({
    ...rogue, classes: [{ name: cls, level: 8 }], level: 8, stats, inventory: weapons.map((weapon) => ({ name: weapon, equipped: true })),
    featuresAndTraits: [{ name, description: '', ...srdFeatureBlocks(name) }],
  }) as unknown as FifthEditionCharacterData;
  const offered = (data: FifthEditionCharacterData, weapon: string, name: string, onRoll = vi.fn()) => {
    draw({ sheet: data, onRoll });
    return entry(weapon).queryByRole('switch', { name: `${name} on ${weapon}` });
  };

  it('Rage: on a melee attack made with Strength only', () => {
    const rager = sheet('Rage', 'Barbarian', ['Greataxe', 'Longbow']);
    expect(offered(rager, 'Greataxe', 'Rage')).toBeTruthy();
    expect(offered(rager, 'Longbow', 'Rage')).toBeNull();
    // A finesse weapon swung with Dexterity.
    expect(offered(sheet('Rage', 'Barbarian', ['Rapier'], { strength: { score: 10 }, dexterity: { score: 16 } }), 'Rapier', 'Rage')).toBeNull();
  });

  it('a feature named "Sneak Attack (2d6)" follows the Sneak Attack rule, and the log reads its damage types', async () => {
    const data = sheet('Sneak Attack (2d6)', 'Rogue', ['Dagger', 'Greataxe']);
    expect(offered(data, 'Greataxe', 'Sneak Attack (2d6)')).toBeNull();
    const onRollDamage = vi.fn();
    await userEvent.click(offered(data, 'Dagger', 'Sneak Attack (2d6)', onRollDamage)!);
    await userEvent.click(firstDamage('Dagger'));
    const { kind, label } = rollKindLabel({ purpose: onRollDamage.mock.lastCall![1] });
    expect(rollParts(kind, label)).toMatchObject({ what: 'Dagger', damageTypes: ['piercing'], terms: [{ text: 'Sneak Attack +4d6' }] });
  });

  it('Divine Strike is radiant, a stored block without a type too', async () => {
    const data = sheet('Divine Strike', 'Cleric', ['Mace']);
    delete (data.featuresAndTraits![0] as { rider?: { type?: string } }).rider!.type;
    const onRollDamage = vi.fn();
    await userEvent.click(offered(data, 'Mace', 'Divine Strike', onRollDamage)!);
    await userEvent.click(firstDamage('Mace'));
    expect(onRollDamage.mock.lastCall![2]).toEqual([{ expression: '1d6+3', type: 'bludgeoning' }, { expression: '1d8', type: 'radiant' }]);
  });
});

describe('a spell that adds dice and is not running', () => {
  const favor: EffectView = { ...mark, id: 'fx-favor', effect: { ...srdSpellEffect('Divine Favor')! } };
  const cast = (name: string, weapon = 'Dagger') => entry(weapon).getByRole('button', { name: `Cast ${name}` });
  const casting = (applied: EffectView[] = [], sheet = paladin, live = liveStub()) => { draw({ sheet, applied, live }); return live; };

  it('has a Cast button, in the switch\'s place, that opens the cast window under the weapon and casts there', async () => {
    const live = casting();
    expect(entry('Unarmed Strike').queryByRole('switch')).toBeNull();
    await userEvent.click(cast('Divine Favor', 'Unarmed Strike'));
    expect(live.cast).not.toHaveBeenCalled();
    await pick(2);
    expect(live.cast).toHaveBeenCalledWith(expect.objectContaining({ name: 'Divine Favor', slotLevel: 2, spend: true }));
    expect(document.querySelector('[data-cast-menu]')).toBeNull();
    // Only a spell with a rider on weapon damage: no row for Fireball.
    expect(rowsOf('Unarmed Strike')).toEqual(['Divine Favor']);
  });

  it('opens the menu on the own level, and Escape closes it and gives the focus back', async () => {
    const live = casting();
    await userEvent.click(cast('Divine Favor'));
    expect(document.activeElement).toBe(document.querySelector('[data-cast-row="1"]'));
    await userEvent.keyboard('{Escape}');
    expect(document.querySelector('[data-cast-menu]')).toBeNull();
    expect(document.activeElement).toBe(cast('Divine Favor'));
    expect(live.cast).not.toHaveBeenCalled();
  });

  it('hands the keyboard to the switch the row turns into once the spell runs', async () => {
    const live = casting();
    await userEvent.click(cast('Divine Favor'));
    await userEvent.keyboard('{Enter}');
    expect(live.cast).toHaveBeenCalledTimes(1);
    redraw({ applied: [favor] });
    await act(async () => {});
    expect(document.activeElement).toBe(toggle('Dagger', 'Divine Favor'));
  });

  it('opens one window at a time: the same spell stands under every weapon', async () => {
    casting();
    await userEvent.click(cast('Divine Favor'));
    await userEvent.click(cast('Divine Favor', 'Unarmed Strike'));
    expect(document.querySelectorAll('[data-cast-menu]')).toHaveLength(1);
    expect(cast('Divine Favor')).toHaveAttribute('aria-expanded', 'false');
    expect(cast('Divine Favor', 'Unarmed Strike')).toHaveAttribute('aria-expanded', 'true');
  });

  it('goes back to the menu when the level a question asks about was spent elsewhere meanwhile', async () => {
    const live = casting([], paladin, { ...liveStub(), slotsOnCast: 'suggest' });
    await userEvent.click(cast('Divine Favor'));
    await pick(2);
    expect(screen.getByText('Spend a 2nd-level slot?')).toBeTruthy();
    redraw({ sheet: { ...paladin, spellcasting: { ...paladin.spellcasting, slots: { 1: { total: 4, expended: 0 }, 2: { total: 2, expended: 2 } } } } as FifthEditionCharacterData });
    expect(screen.getAllByRole('menuitem').map((row) => row.getAttribute('data-cast-row'))).toEqual(['1']);
    expect(live.cast).not.toHaveBeenCalled();
  });

  it('asks before the cast in armor the character is not proficient with, and Auto turns the button off', async () => {
    const armored = { ...paladin, inventory: [...paladin.inventory!, { name: 'Plate', equipped: true }], proficiencies: { armor: 'Light armor', weapons: '' } } as unknown as FifthEditionCharacterData;
    const live = casting([], armored);
    await userEvent.click(cast('Divine Favor'));
    await pick(1);
    expect(screen.getByText(/Cast anyway\?/)).toBeTruthy();
    expect(live.cast).not.toHaveBeenCalled();
    casting([], armored, { ...liveStub(), equipSlots: 'auto' });
    expect(cast('Divine Favor')).toBeDisabled();
    expect(document.getElementById(cast('Divine Favor').getAttribute('aria-describedby')!)).toHaveTextContent('Cast is off');
  });

  it('shows Branding Smite with the winged sword, before the cast and while it runs', () => {
    const sheet = { ...paladin, spellcasting: { ...paladin.spellcasting, spells: [{ name: 'Branding Smite', level: 2, prepared: true }] } } as unknown as FifthEditionCharacterData;
    const sword = () => rowOf('Dagger', 'Branding Smite').querySelector('[data-smite]');
    casting([], sheet);
    expect(cast('Branding Smite')).toBeTruthy();
    expect(sword()).toBeTruthy();
    casting([{ ...mark, id: 'fx-brand', effect: { ...srdSpellEffect('Branding Smite')! } }], sheet);
    expect(toggle('Dagger', 'Branding Smite')).toBeTruthy();
    expect(sword()).toBeTruthy();
  });

  it.each(['Divine Favor', 'Hunter\u2019s Mark', 'Branding Smite'])('draws %s with the Spells tab\'s symbol while it runs', (name) => {
    const sheet = { ...paladin, spellcasting: { ...paladin.spellcasting, spells: [{ name, level: 1, prepared: true, school: 'evocation' }] } } as unknown as FifthEditionCharacterData;
    casting([{ ...mark, id: 'fx-run', effect: { ...srdSpellEffect(name)! } }], sheet);
    // The rider is named as its effect spells it.
    const drawn = rowOf('Dagger', name.replace('\u2019', "'"));
    const { icon: Icon, src } = sheetSpellSymbol(sheet, name)!;
    if (!Icon) return void expect(drawn.querySelector('[data-symbol]')!.getAttribute('data-symbol')).toBe(src);
    const { container } = render(<Icon />);
    expect(drawn.querySelector('svg, [data-smite]')!.innerHTML).toBe((container.firstElementChild as HTMLElement).innerHTML);
  });

  it('is a switch once the spell runs, and the Cast button is gone', () => {
    casting([favor]);
    expect(toggle('Unarmed Strike', 'Divine Favor')).toBeTruthy();
    expect(entry('Unarmed Strike').queryByRole('button', { name: 'Cast Divine Favor' })).toBeNull();
  });

  it('switched off by hand, stays off for this cast and is on again at the next one', async () => {
    casting([favor]);
    await userEvent.click(toggle('Unarmed Strike', 'Divine Favor'));
    redraw({ applied: [{ ...favor }] });
    expect(toggle('Unarmed Strike', 'Divine Favor')).not.toBeChecked();
    redraw({ applied: [{ ...favor, id: 'fx-favor-2' }] });
    expect(toggle('Unarmed Strike', 'Divine Favor')).toBeChecked();
  });

  it('keeps every row in its place when its spell starts running: the sheet\'s spell order', () => {
    const both = { ...paladin, featuresAndTraits: [{ name: 'Divine Smite', description: '', ...srdFeatureBlocks('Divine Smite') }], spellcasting: { ...paladin.spellcasting, spells: [{ name: 'Divine Favor', level: 1, prepared: true }, { name: 'Hunter\u2019s Mark', level: 1, prepared: true }] } } as unknown as FifthEditionCharacterData;
    const order = (applied: EffectView[]) => {
      casting(applied, both);
      return rowsOf('Dagger').map((name) => name!.replace('\u2019', "'"));
    };
    const still = order([]);
    expect(still).toEqual(['Divine Smite', 'Divine Favor', "Hunter's Mark"]);
    expect(order([mark])).toEqual(still);
    expect(order([favor])).toEqual(still);
    // A spell that is not on this sheet (another's, a DM's) comes after the sheet's own.
    expect(order([{ ...mark, id: 'fx-brand', effect: { ...srdSpellEffect('Branding Smite')! } }]).pop()).toBe('Branding Smite');
  });

  it('is not offered on an attack a spell gives (Spiritual Weapon): it adds to weapon attacks only', () => {
    casting([{ ...favor, id: 'fx-weapon', effect: { ...srdSpellEffect('Spiritual Weapon')! } }]);
    expect(document.querySelector('[data-attack-entry="Spiritual Weapon"]')).toBeTruthy();
    expect(rowsOf('Spiritual Weapon')).toEqual([]);
    expect(rowsOf('Dagger')).toEqual(['Divine Favor']);
  });

  it('has no Cast row where the sheet cannot cast (read only)', () => {
    draw({ sheet: paladin });
    expect(screen.queryByRole('button', { name: /^Cast / })).toBeNull();
  });
});

describe('casting from the weapon on the sheet', () => {
  const character = fifthEditionCharacter({ class: 'Paladin', classes: paladin.classes, level: 5, inventory: paladin.inventory, spellcasting: paladin.spellcasting });
  const castAt = async (live: SheetLive, button: () => HTMLElement) => {
    await userEvent.click(button());
    await pick(2);
    return vi.mocked(live.cast).mock.lastCall![0];
  };

  it('asks for the same cast as the Spells tab does', async () => {
    const live = liveStub();
    render(<WideSheet character={character} live={live} onRoll={vi.fn()} />);
    const here = await castAt(live, () => entry('Dagger').getByRole('button', { name: 'Cast Divine Favor' }));
    const there = await castAt(live, () => screen.getAllByRole('button', { name: 'Cast Divine Favor' }).find((b) => !b.closest('[data-attack-entry]'))!);
    expect(here).toEqual(there);
    expect(live.cast).toHaveBeenCalledTimes(2);
  });

  it('a running spell only the DM sees keeps its switch, off and not to press, and is neither cast again nor in an open roll', () => {
    const initial = useGameStore.getState();
    const sheet = fifthEditionCharacter({ ...paladin, spellcasting: { ...paladin.spellcasting, spells: [{ name: "Hunter's Mark", level: 1, prepared: true }] } });
    /** The spell's row under the dagger, and the dagger's damage. */
    const drawn = (secret: boolean) => {
      cleanup();
      useGameStore.setState({ effects: [{ ...mark, targetCharacterId: sheet.id, hidden: true, effect: { ...mark.effect, markTargetId: 'orc' } } as unknown as EffectView], tokens: { orc: { id: 'orc', characterId: 'orc', name: 'Orc' } } as never, selectedTokenId: 'orc' });
      render(<WideSheet character={sheet} live={liveStub()} onRoll={vi.fn()} rollRules={{ automation: {}, rules: {}, tokenConditions: [], secret }} />);
      expect(document.querySelector('[data-attack-entry="Dagger"] .sheet-cast')).toBeNull();
      const row = entry('Dagger').getByRole('switch', { name: "Hunter's Mark on Dagger" });
      return { row, said: row.closest('[data-attack-switch]')!.textContent, damage: screen.getAllByRole('button', { name: /damage 1d4/ })[0].getAttribute('aria-label') };
    };
    try {
      const open = drawn(false);
      expect(open.row).not.toBeChecked();
      expect(open.row).toBeDisabled();
      expect(open.said).toContain('Hidden, not counted in open rolls.');
      expect(open.damage).not.toContain('1d6');
      const secret = drawn(true);
      expect(secret.row).toBeChecked();
      expect(secret.said).not.toContain('Hidden');
      expect(secret.damage).toContain('1d6');
    } finally { useGameStore.setState(initial, true); }
  });
});
