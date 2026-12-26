// Added for Mistwarden on 2026-12-12.
/**
 * Worked-out attacks on the 5E sheet (utils/rules/effects/attacks.ts): an
 * equipped weapon's row beside the stored ones, its Auto tag and Make
 * manual, the critical hit's damage after a natural 20, and a stored sheet
 * that is never written by being shown.
 */
import { describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WideSheet from '@/test/wideSheet';
import type { DiceRolledEvent } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { addManualAttack, sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import { getCharacterRolls } from '@/utils/characterRolls';
import type { ItemSummary } from '@/types/items';
import AttackBlock from '@/components/sheet/tab-sheet/fight/AttackBlock';
import { dieTips } from '../components/attackParts';
import { PrintSheet } from '../print/PrintSheet';
import { itemSymbol } from '@/utils/libraryRowContent';
import { fifthEditionCharacter } from './fifthEditionFixture';
import storedSheet from '../../__tests__/storedSheets/5e.json';
import minimalSheet from '../../__tests__/storedSheets/minimal/5e.json';
import { useGameStore } from '@/stores/gameStore';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import type { EffectView } from '@/types/effects';

const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
/** Every sheet has an unarmed strike (deriveAttacks); a stored one keeps these weapon tests to the weapons. */
const FIST = { name: 'Unarmed Strike', attackBonus: 1, damageRoll: '1', damageType: 'bludgeoning' };
/** Strength 16, the rest 10, proficiency +2: a longsword hits at +5 for 1d8+3. */
const fighter = (over: Record<string, unknown> = {}) => fifthEditionCharacter({
  stats: Object.fromEntries(ABILITIES.map((a) => [a, { score: a === 'strength' ? 16 : 10 }])),
  inventory: [{ name: 'Longsword', quantity: 1, equipped: true }],
  attacks: [FIST],
  ...over,
});
/** A roll as the server sends it back, its d20 showing `face`. */
const rolled = (face: number): DiceRolledEvent => ({ result: face + 5, breakdown: { rolls: [{ type: 'dice', sides: 20, count: 1, results: [face] }] } }) as unknown as DiceRolledEvent;
const actions = () => screen.getByRole('heading', { name: 'Attacks' }).closest('section')!;
const entry = (name: string) => document.querySelector<HTMLElement>(`[data-attack-entry="${name}"]`)!;
/** A row's title opens it: its facts and what the figures are made of. */
const openRow = (name: string) => userEvent.click(entry(name).querySelector<HTMLElement>('[aria-expanded]')!);

describe('worked-out attacks on the sheet', () => {
  it('lists a flask without damage to roll, and prints a dash for it', async () => {
    const onRoll = vi.fn();
    const data = fighter({ inventory: [{ name: 'Oil (flask)', quantity: 2 }] });
    const { unmount } = render(<WideSheet character={data} onRoll={onRoll} />);
    const section = within(actions());
    expect(entry('Oil (flask)')).toHaveTextContent('Ranged 20 ft');
    await userEvent.click(section.getByRole('button', { name: 'Roll Oil (flask): to hit +0' }));
    expect(onRoll.mock.calls[0].slice(0, 2)).toEqual(['1d20+0', 'Oil (flask) Attack']);
    unmount();
    render(<PrintSheet character={data} />);
    expect(screen.getAllByText('Oil (flask)', { selector: 'td *' }).map((cell) => cell.closest('tr')!.textContent)).toContainEqual(expect.stringMatching(/\+0—20 ft$/));
  });

  it('shows an equipped weapon as an attack row that says opened what it is made of', async () => {
    render(<WideSheet character={fighter()} onRoll={vi.fn()} />);
    expect(entry('Longsword')).toHaveTextContent('Melee 5 ft');
    expect(screen.getByRole('button', { name: 'Roll Longsword: to hit +5' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Roll Longsword: damage 1d8+3' })).toBeInTheDocument();
    await openRow('Longsword');
    expect(entry('Longsword')).toHaveTextContent('STR +3');
    expect(entry('Longsword')).toHaveTextContent('Proficiency +2');
    expect(entry('Longsword').textContent).not.toMatch(/[;…]/);
  });

  it('shows a stored row named as the weapon in its place, as always', async () => {
    render(<WideSheet character={fighter({ attacks: [FIST, { name: 'Longsword', attackBonus: 9, damageRoll: '1d8+7', damageType: 'slashing' }] })} onRoll={vi.fn()} />);
    expect(document.querySelectorAll('[data-attack-entry="Longsword"]')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Roll Longsword: to hit +9' })).toBeInTheDocument();
    await openRow('Longsword');
    expect(entry('Longsword')).not.toHaveTextContent('Proficiency');
  });

  it('after a natural 20 rolls the damage as a critical hit: the dice twice, named Critical', async () => {
    const onRoll = vi.fn().mockResolvedValue(true);
    const onRollForResult = vi.fn().mockResolvedValueOnce({ made: true, result: rolled(20) }).mockResolvedValueOnce({ made: true, result: rolled(11) });
    render(<WideSheet character={fighter()} onRoll={onRoll} onRollForResult={onRollForResult} />);
    await userEvent.click(within(actions()).getByRole('button', { name: /: to hit \+5$/ }));
    expect(onRollForResult).toHaveBeenCalledWith('1d20+5', 'Longsword Attack');
    await userEvent.click(await screen.findByRole('button', { name: /: Critical damage 2d8\+3$/ }));
    expect(onRoll).toHaveBeenLastCalledWith('2d8+3', 'Longsword Damage (slashing, Critical)', [{ expression: '2d8+3', type: 'slashing' }]);
    // Once a crit's damage is rolled the chips are plain again, and an attack that is no 20 leaves them so.
    expect(screen.queryByRole('button', { name: /Critical/ })).not.toBeInTheDocument();
    await userEvent.click(within(actions()).getByRole('button', { name: /: to hit \+5$/ }));
    expect(within(actions()).getByRole('button', { name: /: damage 1d8\+3$/ })).toBeInTheDocument();
  });

  it.each([
    ['with Improved Critical', ['Improved Critical'], true],
    ['without it', [], false],
  ])('a 19 %s', async (_name, features, critical) => {
    const character = fighter({ level: 3, classes: [{ name: 'Fighter', level: 3 }], featuresAndTraits: features.map((name) => ({ name, description: '', ...srdFeatureBlocks(name) })) });
    const onRollForResult = vi.fn().mockResolvedValue({ made: true, result: rolled(19) });
    render(<WideSheet character={character} onRoll={vi.fn()} onRollForResult={onRollForResult} />);
    await userEvent.click(within(actions()).getByRole('button', { name: /: to hit \+5$/ }));
    await within(actions()).findByText(/the damage if it hits/);
    expect(!!within(actions()).queryByRole('button', { name: /: Critical damage 2d8\+3$/ })).toBe(critical);
  });

  it.each([
    [19, false],
    [20, true],
  ])('Improved Critical is for weapon attacks: a %i on a stored Fire Bolt row', async (face, critical) => {
    const character = fighter({
      level: 3, classes: [{ name: 'Fighter', level: 3 }], featuresAndTraits: [{ name: 'Improved Critical', description: '', ...srdFeatureBlocks('Improved Critical') }],
      attacks: [FIST, { name: 'Fire Bolt', attackBonus: 5, damageRoll: '1d10', damageType: 'fire' }],
      spellcasting: { ability: 'Intelligence', spellSaveDC: 12, spellAttackBonus: 5, slots: {}, spells: [{ name: 'Fire Bolt', level: 0, prepared: true }] },
    });
    const onRollForResult = vi.fn().mockResolvedValue({ made: true, result: rolled(face) });
    render(<WideSheet character={character} onRoll={vi.fn()} onRollForResult={onRollForResult} />);
    const row = within(within(actions()).getByRole('button', { name: /damage 1d10$/ }).closest('[data-attack-entry]') as HTMLElement);
    await userEvent.click(row.getByRole('button', { name: /: to hit \+5$/ }));
    await row.findByText(/the damage if it hits/);
    expect(!!row.queryByRole('button', { name: /: Critical damage 2d10$/ })).toBe(critical);
  });

  // A spell attack is critical on a 20 too, and Improved Critical's 19 is for weapon attacks only.
  it.each([
    [19, false],
    [20, true],
  ])('Spiritual Weapon from the effect on the character: a %i offers the critical damage or not', async (face, critical) => {
    const character = fighter({
      level: 3, classes: [{ name: 'Fighter', level: 3 }], featuresAndTraits: [{ name: 'Improved Critical', description: '', ...srdFeatureBlocks('Improved Critical') }],
      spellcasting: { ability: 'Wisdom', spellSaveDC: 12, spellAttackBonus: 5, slots: {}, spells: [{ name: 'Spiritual Weapon', level: 2, prepared: true }] },
    });
    const initial = useGameStore.getState();
    useGameStore.setState({ effects: [{ id: 'fx-weapon', remainingRounds: 10, pending: false, concentration: false, canEnd: true, canAccept: false, targetCharacterId: character.id, effect: srdSpellEffect('Spiritual Weapon')! } as EffectView] });
    try {
      const onRollForResult = vi.fn().mockResolvedValue({ made: true, result: rolled(face) });
      render(<WideSheet character={character} onRoll={vi.fn()} onRollForResult={onRollForResult} />);
      const row = () => within(entry('Spiritual Weapon'));
      await userEvent.click(row().getByRole('button', { name: /: to hit/ }));
      await row().findByText(/the damage if it hits/);
      expect(!!row().queryByRole('button', { name: /Critical/ })).toBe(critical);
    } finally { useGameStore.setState(initial, true); }
  });

  it('a manual row is added to the stored attacks with its origin, the rest untouched', () => {
    const data = fighter().data as unknown as FifthEditionCharacterData;
    const [row] = sheetDerivedAttacks(data, [null]);
    const after = addManualAttack(data, row);
    expect(after.attacks).toEqual([FIST, expect.objectContaining({ name: 'Longsword', derivedFrom: { inventoryIndex: 0 }, mode: 'manual' })]);
    expect({ ...after, attacks: data.attacks }).toEqual(data);
    // Made manual, it is no longer worked out.
    expect(sheetDerivedAttacks(after, [null])).toEqual([]);
  });
});

describe('the unarmed strike and Martial Arts rows', () => {
  const monk = (level: number) => fifthEditionCharacter({
    level,
    classes: [{ name: 'Monk', level }],
    stats: Object.fromEntries(ABILITIES.map((a) => [a, { score: a === 'dexterity' ? 16 : 10 }])),
    inventory: [{ name: 'Shortsword', equipped: true }],
    attacks: [],
  });
  it('every sheet lists an unarmed strike like a weapon row: Auto tag, to hit, reach, damage chip, print and roll picker', async () => {
    const character = fighter({ attacks: [], inventory: [] });
    render(<WideSheet character={character} onRoll={vi.fn()} />);
    expect(entry('Unarmed Strike')).toHaveTextContent('Melee 5 ft');
    expect(screen.getByRole('button', { name: 'Roll Unarmed Strike: to hit +5' })).toBeInTheDocument();
    // Flat damage has no die: its number is the roll.
    expect(screen.getByRole('button', { name: 'Roll Unarmed Strike: damage 4' })).toBeInTheDocument();
    await openRow('Unarmed Strike');
    expect(entry('Unarmed Strike')).toHaveTextContent('STR +3');
    expect(entry('Unarmed Strike')).toHaveTextContent('Unarmed Strike 1');
    expect(entry('Unarmed Strike')).not.toHaveTextContent('Die from');
    cleanup();
    const derived = sheetDerivedAttacks(character.data as unknown as FifthEditionCharacterData, []);
    render(<PrintSheet character={character} derived={derived} />);
    const row = within(screen.getByRole('heading', { name: 'Attacks' }).nextElementSibling as HTMLElement).getByText('Unarmed Strike').closest('tr')!;
    expect([...row.querySelectorAll('td')].slice(1, 4).map((td) => td.textContent)).toEqual(['+5', '4', '5 ft']);
    expect(within(row).getByRole('img', { name: 'Bludgeoning' })).toBeInTheDocument();
    expect(getCharacterRolls('FIFTH_EDITION', character.data, derived).combat.map((o) => o.label)).toEqual(['Unarmed Strike (Attack +5)', 'Unarmed Strike (Damage 4)']);
  });

  it('a monk gets the Martial Arts die on it, and on a monk weapon where it is higher', async () => {
    render(<WideSheet character={monk(11)} onRoll={vi.fn()} />);
    const section = within(actions());
    // Level 11: the die is 1d8, Dexterity 16 gives +3, for the unarmed strike and the shortsword (1d6) alike.
    expect(section.getByRole('button', { name: 'Roll Unarmed Strike: damage 1d8+3' })).toBeInTheDocument();
    expect(section.getByRole('button', { name: 'Roll Shortsword: damage 1d8+3' })).toBeInTheDocument();
    const arts = sheetDerivedAttacks(monk(11).data as unknown as FifthEditionCharacterData, []);
    expect(dieTips(arts.find((d) => d.name === 'Unarmed Strike')!, '1d8+3')).toEqual({ '1d8': 'Die from Martial Arts.' });
    expect(dieTips(arts.find((d) => d.name === 'Shortsword')!, '1d8+3')).toEqual({ '1d8': 'Die from Martial Arts (d8).' });
  });
});

describe('a library weapon with a +1 bonus reads the same on the sheet, the print view and the roll picker', () => {
  const item = { id: 'lib-1', name: 'Dueling blade', kind: 'weapon', subtype: 'Martial Melee Weapons', damage: '1d8 slashing', properties: ['Finesse'], bonus: 1 } as unknown as ItemSummary;
  const character = fighter({ inventory: [{ name: 'Dueling blade', equipped: true, libraryItemId: 'lib-1' }] });
  const derived = sheetDerivedAttacks(character.data as unknown as FifthEditionCharacterData, [item]);

  it('+6 to hit and 1d8+4 everywhere', () => {
    expect(derived[0]).toMatchObject({ attackBonus: 6, damageRoll: '1d8+4' });
    render(<AttackBlock attack={derived[0]} derived={derived[0]} glyph="" rowKey="a" openRow={{ key: null, toggle: () => {} }} crit={false} kill={false} hit={null} riders={[]} heldRiders={[]}
      riderContext={{ viewOf: () => undefined, nameOf: () => undefined }} mods={[]} turnKey={null} othersTurn={false} added={[]} setAdded={() => {}} onRollAttack={vi.fn()} onRollDamage={vi.fn()} dim={false} locked={false} quiet={false} />);
    expect(screen.getByRole('button', { name: 'Roll Dueling blade: to hit +6' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Roll Dueling blade: damage 1d8+4' })).toBeInTheDocument();
    cleanup();
    render(<PrintSheet character={character} derived={derived} />);
    const row = within(screen.getByRole('heading', { name: 'Attacks' }).nextElementSibling as HTMLElement).getByText('Dueling blade').closest('tr')!;
    expect([...row.querySelectorAll('td')].slice(1, 3).map((td) => td.textContent)).toEqual(['+6', '1d8 + 4']);
    expect(within(row).getByRole('img', { name: 'Slashing' })).toBeInTheDocument();
    const labels = getCharacterRolls('FIFTH_EDITION', character.data, derived).combat.map((o) => o.label);
    expect(labels).toEqual(['Unarmed Strike (Attack +1)', 'Unarmed Strike (Damage 1)', 'Dueling blade (Attack +6)', 'Dueling blade (Damage 1d8+4)']);
  });
});

describe('the symbol before an attack', () => {
  it('is never the bag\'s, for an inventory row without a kind, and the bow\'s for a Dart', () => {
    render(<WideSheet character={fighter({ inventory: [{ name: 'Longsword', equipped: true }, { name: 'Dart', equipped: true }] })} />);
    const pictures = [...actions().querySelectorAll('[data-attack-entry] [data-symbol]')].map((symbol) => symbol.getAttribute('data-symbol'));
    // The longsword and the fist have the sketch's own drawings (fight.test).
    expect(pictures).toContain(itemSymbol('bow').src);
    expect(pictures).not.toContain(itemSymbol('').src);
  });
});

describe('two-weapon fighting on the sheet', () => {
  const pair = (over: Record<string, unknown> = {}) => fighter({ inventory: [{ name: 'Shortsword', equipped: true }, { name: 'Dagger', equipped: true }], ...over });

  it('lists an Off-hand row for the second light weapon: a bonus action, no Strength in the damage', async () => {
    render(<WideSheet character={pair()} onRoll={vi.fn()} />);
    expect(entry('Dagger (Off-hand)')).toHaveTextContent('Thrown 20/60 ft');
    // Strength 16 and proficiency +2: +5 to hit, and 1d4 with no +3.
    expect(screen.getByRole('button', { name: 'Roll Dagger (Off-hand): damage 1d4' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Roll Dagger: damage 1d4+3' })).toBeInTheDocument();
    await openRow('Dagger (Off-hand)');
    const damageLine = [...entry('Dagger (Off-hand)').querySelectorAll('.parts-line')].find((p) => p.textContent!.includes('1d4'))!;
    expect(damageLine.textContent).not.toContain('STR');
  });

  it('gets no Off-hand row while a shield is equipped (it takes a hand)', () => {
    render(<WideSheet character={pair({ inventory: [{ name: 'Shortsword', equipped: true }, { name: 'Dagger', equipped: true }, { name: 'Shield', equipped: true }] })} />);
    expect(within(actions()).queryByText(/Off-hand/)).not.toBeInTheDocument();
  });

  it('is no Opportunity Attack', async () => {
    render(<WideSheet character={pair()} onRoll={vi.fn()} />);
    await userEvent.click(screen.getByText('Opportunity Attack'));
    expect(screen.getByRole('button', { name: 'Opportunity Attack with Shortsword' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Opportunity Attack with Dagger (Off-hand)' })).not.toBeInTheDocument();
  });

  it('adds the modifier with the Two-Weapon Fighting style', () => {
    render(<WideSheet character={pair({ featuresAndTraits: [{ name: 'Fighting Style: Two-Weapon Fighting' }] })} onRoll={vi.fn()} />);
    expect(within(actions()).getByRole('button', { name: 'Roll Dagger (Off-hand): damage 1d4+3' })).toBeInTheDocument();
  });
});

describe('a stored sheet shown with worked-out attacks', () => {
  it.each([
    ['the full stored sheet', storedSheet],
    ['the minimal stored sheet', minimalSheet],
    ['a sheet with an equipped weapon and no attack row', { ...minimalSheet, inventory: [{ name: 'Rapier', equipped: true }] }],
  ])('%s round-trips byte-identical', (_name, sheet) => {
    const before = JSON.stringify(sheet);
    const data = JSON.parse(before) as FifthEditionCharacterData;
    sheetDerivedAttacks(data, (data.inventory ?? []).map(() => null));
    render(<WideSheet character={fifthEditionCharacter(data as unknown as Record<string, unknown>)} />);
    expect(JSON.stringify(data)).toBe(before);
  });
});
