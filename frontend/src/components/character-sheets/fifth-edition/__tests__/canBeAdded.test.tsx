// Added for Mistwarden on 2026-12-20.
/**
 * The weapon's "Can be added" block (calculation round 8, owner's look B): every extra that can come on top of this weapon's damage is a row of
 * its own, nothing twice. A running spell's rider has its switch, a feature the roll menu adds (Sneak Attack) has Add / Undo: Add puts its dice
 * on the weapon's next damage roll once, Undo takes them off, the roll clears it. The block shows closed too.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AttacksList, type SheetCasting } from '../components/AttacksList';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import type { SheetLive } from '../sheetLive';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import { rollKindLabel, rollParts } from '@/utils/rollKinds';
import { useGameStore } from '@/stores/gameStore';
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
const list = (onRollDamage = vi.fn(), applied: EffectView[] = [mark], open = false) => {
  const derived = sheetDerivedAttacks(rogue, [], { applied });
  render(<AttacksList attacks={[]} derived={derived} applied={applied} turn={{ data: rogue }} opened={open ? { keys: new Set(derived.map((d) => `auto-${d.derivedFrom.inventoryIndex ?? d.derivedFrom.feature}-${d.name}`)), toggle: vi.fn() } : undefined} onRollAttack={vi.fn()} onRollDamage={onRollDamage} />);
  return onRollDamage;
};
const dagger = () => screen.getByRole('list', { name: 'Can be added on Dagger' });

beforeEach(() => cleanup());

describe('the Can be added block', () => {
  it('shows on a closed weapon: Sneak Attack with Add, Hunter\'s Mark with its switch, each once', () => {
    list();
    const rows = within(dagger());
    expect(rows.getAllByRole('listitem')).toHaveLength(2);
    expect(rows.getByText('Sneak Attack')).toBeTruthy();
    expect(rows.getByText('Once per turn')).toBeTruthy();
    expect(rows.getByRole('button', { name: 'Add Sneak Attack to Dagger' })).toBeTruthy();
    expect(rows.getByRole('switch', { name: "Hunter's Mark on Dagger" })).toBeTruthy();
    expect(rows.getAllByText("Hunter's Mark")).toHaveLength(1);
    expect(screen.getAllByText('Can be added')).toHaveLength(2);
    // The same short sentence under every head.
    expect(screen.getAllByText(/^Dice that can come on top of this weapon's damage\./)).toHaveLength(2);
    expect(screen.queryByText('Riders')).toBeNull();
  });

  it('Add puts the dice on the next damage roll once; Undo takes them off', async () => {
    const onRollDamage = list(vi.fn(), []);
    const rows = within(dagger());
    await userEvent.click(rows.getByRole('button', { name: 'Add Sneak Attack to Dagger' }));
    expect(rows.getByRole('button', { name: 'Undo Sneak Attack on Dagger' })).toBeTruthy();
    expect(rows.getByText('Added to the next roll')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Damage 1d4+4+3d6' }));
    expect(onRollDamage).toHaveBeenLastCalledWith('1d4+4+3d6', 'Dagger Damage (piercing, Sneak Attack +3d6)', [{ expression: '1d4+4', type: 'piercing' }, { expression: '3d6', type: 'piercing' }]);
    // The roll cleared it: Add again, the next roll has the weapon's dice alone.
    expect(rows.getByRole('button', { name: 'Add Sneak Attack to Dagger' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Damage 1d4+4' }));
    expect(onRollDamage).toHaveBeenLastCalledWith('1d4+4', 'Dagger Damage (piercing)', [{ expression: '1d4+4', type: 'piercing' }]);

    await userEvent.click(rows.getByRole('button', { name: 'Add Sneak Attack to Dagger' }));
    await userEvent.click(rows.getByRole('button', { name: 'Undo Sneak Attack on Dagger' }));
    expect(screen.getByRole('button', { name: 'Damage 1d4+4' })).toBeTruthy();
  });

  it('after a natural 20 the added dice are rolled twice, as the row says', async () => {
    const onRollDamage = vi.fn();
    render(<AttacksList attacks={[]} derived={sheetDerivedAttacks(rogue)} turn={{ data: rogue }} critFor="Dagger" onRollAttack={vi.fn()} onRollDamage={onRollDamage} />);
    await userEvent.click(within(dagger()).getByRole('button', { name: 'Add Sneak Attack to Dagger' }));
    await userEvent.click(screen.getByRole('button', { name: 'Crit damage 2d4+4+6d6' }));
    expect(onRollDamage).toHaveBeenLastCalledWith('2d4+4+6d6', 'Dagger Damage (piercing, Sneak Attack +6d6, Critical)', [{ expression: '2d4+4', type: 'piercing' }, { expression: '6d6', type: 'piercing' }]);
  });

  it('the opened weapon shows the same block, still once', () => {
    list(vi.fn(), [mark], true);
    expect(within(dagger()).getAllByRole('listitem')).toHaveLength(2);
  });
});

const paladin = {
  ...rogue, class: 'Paladin', classes: [{ name: 'Paladin', level: 5 }], featuresAndTraits: [],
  spellcasting: { ability: 'Charisma', slots: { 1: { total: 4, expended: 0 }, 2: { total: 2, expended: 0 } }, spells: [{ name: 'Divine Favor', level: 1, prepared: true }, { name: 'Fireball', level: 3, prepared: true }] },
} as unknown as FifthEditionCharacterData;
const liveStub = () => ({ cast: vi.fn(), slotsOnCast: 'auto', concentrationMode: 'suggest', concentrate: vi.fn() }) as unknown as SheetLive;
const addedTo = (weapon: string) => within(screen.getByRole('list', { name: `Can be added on ${weapon}` }));

describe('dice added to a damage roll', () => {
  const feature = (name: string) => ({ name, description: '', ...srdFeatureBlocks(name) });
  const smiter = (level: number, weapon: string, features: string[]) => ({ ...paladin, level, classes: [{ name: 'Paladin', level }], inventory: [{ name: weapon, equipped: true }], featuresAndTraits: features.map(feature) }) as unknown as FifthEditionCharacterData;
  const draw = (sheet: FifthEditionCharacterData, onRollDamage = vi.fn()) => {
    cleanup();
    render(<AttacksList attacks={[]} derived={sheetDerivedAttacks(sheet)} turn={{ data: sheet }} onRollAttack={vi.fn()} onRollDamage={onRollDamage} />);
    return onRollDamage;
  };

  it.each([
    ['Sneak Attack', rogue, 'Dagger', ['piercing'], ['Sneak Attack +3d6'], ['piercing', 'piercing']],
    ['Divine Smite', smiter(5, 'Longsword', ['Divine Smite']), 'Longsword', ['slashing', 'radiant'], ['Divine Smite +2d8'], ['slashing', 'radiant']],
    ['Improved Divine Smite', smiter(11, 'Longsword', ['Improved Divine Smite']), 'Longsword', ['slashing', 'radiant'], ['Improved Divine Smite +1d8'], ['slashing', 'radiant']],
  ])('%s keeps the roll a damage roll, its types split', async (name, sheet, weapon, types, terms, partTypes) => {
    const onRollDamage = draw(sheet);
    // A smite's row keeps the winged sword, not its class's picture.
    // Improved Divine Smite is on from the start: Undo is there without a press.
    const always = name === 'Improved Divine Smite';
    const button = addedTo(weapon).getByRole('button', { name: always ? `Undo ${name} on ${weapon}` : `Add ${name} to ${weapon}` });
    expect(!!button.closest('li')!.querySelector('[data-smite]')).toBe(name.endsWith('Smite'));
    if (!always) await userEvent.click(button);
    await userEvent.click(screen.getAllByRole('button', { name: /^Damage / })[0]);
    const [, purpose, parts] = onRollDamage.mock.lastCall!;
    const { kind, label } = rollKindLabel({ purpose });
    expect(kind).toBe('damage');
    expect(rollParts(kind, label)).toMatchObject({ what: weapon, damageTypes: types, terms: terms.map((text) => ({ text })) });
    expect(parts.map((p: { type: string }) => p.type)).toEqual(partTypes);
  });

  it('Divine Smite only on a melee weapon attack: not on a longbow, on a thrown weapon\'s melee attack', () => {
    const features = ['Divine Smite', 'Improved Divine Smite'];
    draw(smiter(11, 'Longbow', features));
    const bow = screen.queryByRole('list', { name: 'Can be added on Longbow' });
    expect(bow && within(bow).queryByText(/Divine Smite/)).toBeFalsy();
    draw(smiter(11, 'Javelin', features));
    expect(addedTo('Javelin').getByRole('button', { name: 'Add Divine Smite to Javelin' })).toBeTruthy();
    expect(addedTo('Javelin').getByRole('button', { name: 'Undo Improved Divine Smite on Javelin' })).toBeTruthy();
  });

  it('Improved Divine Smite taken off stays off for the rolls after it, until it is added again', async () => {
    const onRollDamage = draw(smiter(11, 'Longsword', ['Improved Divine Smite']));
    const roll = async () => {
      await userEvent.click(screen.getAllByRole('button', { name: /^Damage / })[0]);
      return onRollDamage.mock.lastCall![2].length;
    };
    expect(await roll()).toBe(2);
    expect(await roll()).toBe(2);
    await userEvent.click(addedTo('Longsword').getByRole('button', { name: 'Undo Improved Divine Smite on Longsword' }));
    expect(await roll()).toBe(1);
    expect(await roll()).toBe(1);
    await userEvent.click(addedTo('Longsword').getByRole('button', { name: 'Add Improved Divine Smite to Longsword' }));
    expect(await roll()).toBe(2);
  });
});

describe('which weapon a feature\'s dice are offered on', () => {
  const sheet = (name: string, cls: string, weapons: string[], stats = { strength: { score: 16 }, dexterity: { score: 14 } }) => ({
    ...rogue, classes: [{ name: cls, level: 8 }], level: 8, stats, inventory: weapons.map((weapon) => ({ name: weapon, equipped: true })),
    featuresAndTraits: [{ name, description: '', ...srdFeatureBlocks(name) }],
  }) as unknown as FifthEditionCharacterData;
  const offered = (data: FifthEditionCharacterData, weapon: string, name: string, onRollDamage = vi.fn()) => {
    cleanup();
    render(<AttacksList attacks={[]} derived={sheetDerivedAttacks(data)} turn={{ data }} onRollAttack={vi.fn()} onRollDamage={onRollDamage} />);
    const block = screen.queryByRole('list', { name: `Can be added on ${weapon}` });
    return block ? within(block).queryByRole('button', { name: `Add ${name} to ${weapon}` }) : null;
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
    await userEvent.click(screen.getAllByRole('button', { name: /^Damage 1d4/ })[0]);
    const { kind, label } = rollKindLabel({ purpose: onRollDamage.mock.lastCall![1] });
    expect(rollParts(kind, label)).toMatchObject({ what: 'Dagger', damageTypes: ['piercing'], terms: [{ text: 'Sneak Attack +4d6' }] });
  });

  it('Divine Strike is radiant, a stored block without a type too', async () => {
    const data = sheet('Divine Strike', 'Cleric', ['Mace']);
    delete (data.featuresAndTraits![0] as { rider?: { type?: string } }).rider!.type;
    const onRollDamage = vi.fn();
    await userEvent.click(offered(data, 'Mace', 'Divine Strike', onRollDamage)!);
    await userEvent.click(screen.getAllByRole('button', { name: /^Damage 1d6/ })[0]);
    expect(onRollDamage.mock.lastCall![2]).toEqual([{ expression: '1d6+3', type: 'bludgeoning' }, { expression: '1d8', type: 'radiant' }]);
  });
});

describe('a spell that adds dice and is not running', () => {
  const favor: EffectView = { ...mark, id: 'fx-favor', effect: { ...srdSpellEffect('Divine Favor')! } };
  const sheetList = (casting?: SheetCasting, applied: EffectView[] = [], sheet = paladin) => (
    <AttacksList attacks={[]} derived={sheetDerivedAttacks(sheet, [], { applied })} applied={applied} turn={{ data: sheet }} casting={casting} onRollAttack={vi.fn()} onRollDamage={vi.fn()} />
  );
  const draw = (...args: Parameters<typeof sheetList>) => { cleanup(); return render(sheetList(...args)); };
  const casting = (live = liveStub()): SheetCasting => ({ live, campaignId: null });

  it('has a Cast button, in the switch\'s slot, that opens the cast window under the weapon and casts there', async () => {
    const live = liveStub();
    draw(casting(live));
    const rows = addedTo('Unarmed Strike');
    expect(rows.queryByRole('switch')).toBeNull();
    await userEvent.click(rows.getByRole('button', { name: 'Cast Divine Favor' }));
    expect(live.cast).not.toHaveBeenCalled();
    await pick(2);
    expect(live.cast).toHaveBeenCalledWith(expect.objectContaining({ name: 'Divine Favor', slotLevel: 2, spend: true }));
    expect(document.querySelector('[data-cast-menu]')).toBeNull();
    // Only a spell with a rider on weapon damage: no row for Fireball.
    expect(rows.queryByText('Fireball')).toBeNull();
  });

  it('opens the menu on the own level, and Escape closes it and gives the focus back', async () => {
    const live = liveStub();
    draw(casting(live));
    const button = () => addedTo('Dagger').getByRole('button', { name: 'Cast Divine Favor' });
    await userEvent.click(button());
    expect(document.activeElement).toBe(document.querySelector('[data-cast-row="1"]'));
    await userEvent.keyboard('{Escape}');
    expect(document.querySelector('[data-cast-menu]')).toBeNull();
    expect(document.activeElement).toBe(button());
    expect(live.cast).not.toHaveBeenCalled();
  });

  it('hands the keyboard to the switch the row turns into once the spell runs', async () => {
    const same = casting();
    const view = draw(same);
    await userEvent.click(addedTo('Dagger').getByRole('button', { name: 'Cast Divine Favor' }));
    await userEvent.keyboard('{Enter}');
    expect(same.live.cast).toHaveBeenCalledTimes(1);
    view.rerender(sheetList(same, [favor]));
    await act(async () => {});
    expect(document.activeElement).toBe(addedTo('Dagger').getByRole('switch', { name: 'Divine Favor on Dagger' }));
  });

  it('opens one window at a time: the same spell stands under every weapon', async () => {
    draw(casting());
    await userEvent.click(addedTo('Dagger').getByRole('button', { name: 'Cast Divine Favor' }));
    await userEvent.click(addedTo('Unarmed Strike').getByRole('button', { name: 'Cast Divine Favor' }));
    expect(document.querySelectorAll('[data-cast-menu]')).toHaveLength(1);
    expect(addedTo('Dagger').getByRole('button', { name: 'Cast Divine Favor' })).toHaveAttribute('aria-expanded', 'false');
    expect(addedTo('Unarmed Strike').getByRole('button', { name: 'Cast Divine Favor' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('goes back to the menu when the level a question asks about was spent elsewhere meanwhile', async () => {
    const same = casting({ ...liveStub(), slotsOnCast: 'suggest' });
    const view = draw(same);
    await userEvent.click(addedTo('Dagger').getByRole('button', { name: 'Cast Divine Favor' }));
    await pick(2);
    expect(screen.getByText('Spend a 2nd-level slot?')).toBeTruthy();
    const spent = { ...paladin, spellcasting: { ...paladin.spellcasting, slots: { 1: { total: 4, expended: 0 }, 2: { total: 2, expended: 2 } } } } as FifthEditionCharacterData;
    view.rerender(sheetList(same, [], spent));
    expect(screen.getAllByRole('menuitem').map((row) => row.getAttribute('data-cast-row'))).toEqual(['1']);
    expect(same.live.cast).not.toHaveBeenCalled();
  });

  it('asks before the cast in armor the character is not proficient with, and Auto turns the button off', async () => {
    const armored = { ...paladin, inventory: [...paladin.inventory!, { name: 'Plate', equipped: true }], proficiencies: { armor: 'Light armor', weapons: '' } } as unknown as FifthEditionCharacterData;
    const live = liveStub();
    draw(casting(live), [], armored);
    await userEvent.click(addedTo('Dagger').getByRole('button', { name: 'Cast Divine Favor' }));
    await pick(1);
    expect(screen.getByText(/Cast anyway\?/)).toBeTruthy();
    expect(live.cast).not.toHaveBeenCalled();
    draw(casting({ ...live, equipSlots: 'auto' }), [], armored);
    const button = addedTo('Dagger').getByRole('button', { name: 'Cast Divine Favor' });
    expect(button).toBeDisabled();
    expect(document.getElementById(button.getAttribute('aria-describedby')!)).toHaveTextContent('Cast is off');
  });

  it('shows Branding Smite with the winged sword, before the cast and while it runs', () => {
    const sheet = { ...paladin, spellcasting: { ...paladin.spellcasting, spells: [{ name: 'Branding Smite', level: 2, prepared: true }] } } as unknown as FifthEditionCharacterData;
    const sword = () => addedTo('Dagger').getByRole('listitem').querySelector('[data-smite]');
    draw(casting(), [], sheet);
    expect(addedTo('Dagger').getByRole('button', { name: 'Cast Branding Smite' })).toBeTruthy();
    expect(sword()).toBeTruthy();
    draw(casting(), [{ ...mark, id: 'fx-brand', effect: { ...srdSpellEffect('Branding Smite')! } }], sheet);
    expect(addedTo('Dagger').getByRole('switch', { name: 'Branding Smite on Dagger' })).toBeTruthy();
    expect(sword()).toBeTruthy();
  });

  it('is a switch once the spell runs, and the Cast button is gone', () => {
    draw(casting(), [favor]);
    const rows = addedTo('Unarmed Strike');
    expect(rows.getByRole('switch', { name: 'Divine Favor on Unarmed Strike' })).toBeTruthy();
    expect(rows.queryByRole('button', { name: 'Cast Divine Favor' })).toBeNull();
  });

  it('switched off by hand, stays off for this cast and is on again at the next one', async () => {
    const view = draw(casting(), [favor]);
    const toggle = () => addedTo('Unarmed Strike').getByRole('switch', { name: 'Divine Favor on Unarmed Strike' });
    await userEvent.click(toggle());
    view.rerender(sheetList(casting(), [{ ...favor }]));
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    view.rerender(sheetList(casting(), [{ ...favor, id: 'fx-favor-2' }]));
    expect(toggle().getAttribute('aria-checked')).toBe('true');
  });

  it('keeps every row in its place when its spell starts running: the sheet\'s spell order', () => {
    const both = { ...paladin, featuresAndTraits: [{ name: 'Divine Smite', description: '', ...srdFeatureBlocks('Divine Smite') }], spellcasting: { ...paladin.spellcasting, spells: [{ name: 'Divine Favor', level: 1, prepared: true }, { name: 'Hunter\u2019s Mark', level: 1, prepared: true }] } } as unknown as FifthEditionCharacterData;
    const order = (applied: EffectView[]) => {
      cleanup();
      draw(casting(), applied, both);
      return within(dagger()).getAllByRole('listitem').map((row) => row.dataset.attackAddable ?? row.dataset.attackCastable ?? row.dataset.attackRider);
    };
    const still = order([]).map((name) => name!.replace('\u2019', "'"));
    expect(still).toEqual(['Divine Smite', 'Divine Favor', "Hunter's Mark"]);
    expect(order([mark]).map((name) => name!.replace('\u2019', "'"))).toEqual(still);
    expect(order([favor]).map((name) => name!.replace('\u2019', "'"))).toEqual(still);
    // A spell that is not on this sheet (another's, a DM's) comes after the sheet's own.
    expect(order([{ ...mark, id: 'fx-brand', effect: { ...srdSpellEffect('Branding Smite')! } }]).pop()).toBe('Branding Smite');
  });

  it('is not offered on an attack a spell gives (Spiritual Weapon): it adds to weapon attacks only', () => {
    draw(casting(), [{ ...favor, id: 'fx-weapon', effect: { ...srdSpellEffect('Spiritual Weapon')! } }]);
    expect(screen.getAllByText('Spiritual Weapon').length).toBeGreaterThan(0);
    expect(screen.queryByRole('list', { name: 'Can be added on Spiritual Weapon' })).toBeNull();
    expect(dagger()).toBeTruthy();
  });

  it('has no Cast row where the sheet cannot cast (read only)', () => {
    draw();
    expect(screen.queryByRole('button', { name: /^Cast / })).toBeNull();
  });
});

describe('casting from the weapon on the sheet', () => {
  const character = fifthEditionCharacter({ class: 'Paladin', classes: paladin.classes, level: 5, inventory: paladin.inventory, spellcasting: paladin.spellcasting });
  const cast = async (live: SheetLive, button: () => HTMLElement) => {
    await userEvent.click(button());
    await pick(2);
    return vi.mocked(live.cast).mock.lastCall![0];
  };

  it('stays on its tab and asks for the same cast as the Spells tab does', async () => {
    const live = liveStub();
    render(<FifthEditionCharacterView character={character} live={live} />);
    const tab = screen.getByRole('tab', { selected: true }).textContent;
    const here = await cast(live, () => addedTo('Dagger').getByRole('button', { name: 'Cast Divine Favor' }));
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe(tab);
    await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    const there = await cast(live, () => screen.getByRole('button', { name: 'Cast Divine Favor' }));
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
      render(<FifthEditionCharacterView character={sheet} live={liveStub()} onRoll={vi.fn()} rollRules={{ automation: {}, rules: {}, tokenConditions: [], secret }} />);
      expect(screen.queryByRole('button', { name: "Cast Hunter's Mark" })).toBeNull();
      const row = addedTo('Dagger').getByRole('switch', { name: "Hunter's Mark on Dagger" });
      return { row, said: row.closest('li')!.textContent, damage: screen.getAllByRole('button', { name: /^Damage 1d4/ })[0].getAttribute('aria-label') };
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
