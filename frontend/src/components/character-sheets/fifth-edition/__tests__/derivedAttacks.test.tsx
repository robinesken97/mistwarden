// Added for Mistwarden on 2026-12-12.
/**
 * Worked-out attacks on the 5E sheet (utils/rules/effects/attacks.ts): an
 * equipped weapon's row beside the stored ones, its Auto tag and Make
 * manual, the critical hit's damage after a natural 20, and a stored sheet
 * that is never written by being shown.
 */
import { describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import type { DiceRolledEvent } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { addManualAttack, sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import { getCharacterRolls } from '@/utils/characterRolls';
import type { ItemSummary } from '@/types/items';
import { AttacksList } from '../components/AttacksList';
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
const actions = () => screen.getByRole('heading', { name: 'Actions' }).closest('section')!;

describe('worked-out attacks on the sheet', () => {
  it('has an arrow at the weapon\'s name, not a calculator button, and no native title', () => {
    render(<FifthEditionCharacterView character={fighter()} onRoll={vi.fn()} />);
    const auto = within(actions()).getByRole('button', { name: 'How Longsword is worked out' });
    expect(auto.title).toBe('');
    expect(auto).toHaveAttribute('aria-expanded', 'false');
  });

  it('lists a flask without damage to roll, and prints a dash for it', async () => {
    const onRoll = vi.fn();
    const data = fighter({ inventory: [{ name: 'Oil (flask)', quantity: 2 }] });
    const { unmount } = render(<FifthEditionCharacterView character={data} onRoll={onRoll} />);
    const section = within(actions());
    expect(section.getByText(/\+0 to hit, range 20 ft\./)).toBeInTheDocument();
    await userEvent.click(section.getByRole('button', { name: 'To hit +0' }));
    expect(onRoll.mock.calls[0].slice(0, 2)).toEqual(['1d20+0', 'Oil (flask) Attack']);
    unmount();
    render(<PrintSheet character={data} />);
    expect(screen.getAllByText('Oil (flask)', { selector: 'td *' }).map((cell) => cell.closest('tr')!.textContent)).toContainEqual(expect.stringMatching(/\+0—20 ft$/));
  });

  it('shows an equipped weapon in the attack row layout, with a breakdown button that says what it is made of', async () => {
    render(<FifthEditionCharacterView character={fighter()} onRoll={vi.fn()} />);
    const section = within(actions());
    expect(section.getByText(/\+5 to hit, reach 5 ft\./)).toBeInTheDocument();
    expect(section.getByRole('button', { name: /To hit \+5/ })).toBeInTheDocument();
    expect(section.getByText((_, el) => !!el?.matches('[data-dice-term]') && el.textContent === '1d8 + 3')).toBeInTheDocument();
    const auto = section.getByRole('button', { name: 'How Longsword is worked out' });
    expect(auto.querySelector('svg')).toBeInTheDocument();
    expect(auto.textContent).toBe('');
    await userEvent.click(auto);
    expect(auto).toHaveAttribute('aria-expanded', 'true');
    const parts = auto.closest('[data-attack-entry]')!.textContent!;
    expect(parts).toContain('STR +3');
    expect(parts).toContain('Proficiency +2');
    expect(actions().querySelector('[data-attack-source]')).toBeNull();
    expect(parts).not.toMatch(/[;…]/);
  });

  it('shows a stored row named as the weapon in its place, as always', () => {
    render(<FifthEditionCharacterView character={fighter({ attacks: [FIST, { name: 'Longsword', attackBonus: 9, damageRoll: '1d8+7', damageType: 'slashing' }] })} />);
    expect(screen.getByText(/\+9 to hit/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /is worked out$/ })).not.toBeInTheDocument();
  });

  it('after a natural 20 rolls the damage as a critical hit: the dice twice, named Critical', async () => {
    const onRoll = vi.fn().mockResolvedValue(true);
    const onRollForResult = vi.fn().mockResolvedValueOnce({ made: true, result: rolled(20) }).mockResolvedValueOnce({ made: true, result: rolled(11) });
    render(<FifthEditionCharacterView character={fighter()} onRoll={onRoll} onRollForResult={onRollForResult} />);
    await userEvent.click(within(actions()).getByRole('button', { name: /To hit \+5/ }));
    expect(onRollForResult).toHaveBeenCalledWith('1d20+5', 'Longsword Attack');
    await userEvent.click(await screen.findByRole('button', { name: /Crit damage 2d8\+3/ }));
    expect(onRoll).toHaveBeenLastCalledWith('2d8+3', 'Longsword Damage (slashing, Critical)', [{ expression: '2d8+3', type: 'slashing' }]);
    // Once a crit's damage is rolled the chips are plain again, and an attack that is no 20 leaves them so.
    expect(screen.queryByRole('button', { name: /Crit damage/ })).not.toBeInTheDocument();
    await userEvent.click(within(actions()).getByRole('button', { name: /To hit \+5/ }));
    expect(within(actions()).getByRole('button', { name: /Damage 1d8\+3/ })).toBeInTheDocument();
  });

  it.each([
    ['with Improved Critical', ['Improved Critical'], true],
    ['without it', [], false],
  ])('a 19 %s', async (_name, features, critical) => {
    const character = fighter({ level: 3, classes: [{ name: 'Fighter', level: 3 }], featuresAndTraits: features.map((name) => ({ name, description: '', ...srdFeatureBlocks(name) })) });
    const onRollForResult = vi.fn().mockResolvedValue({ made: true, result: rolled(19) });
    render(<FifthEditionCharacterView character={character} onRoll={vi.fn()} onRollForResult={onRollForResult} />);
    await userEvent.click(within(actions()).getByRole('button', { name: /To hit \+5/ }));
    await within(actions()).findByText(/the damage if it hits/);
    expect(!!within(actions()).queryByRole('button', { name: /Crit damage 2d8\+3/ })).toBe(critical);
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
    render(<FifthEditionCharacterView character={character} onRoll={vi.fn()} onRollForResult={onRollForResult} />);
    const row = within(within(actions()).getByRole('button', { name: /Damage 1d10/ }).closest('[data-attack-entry]') as HTMLElement);
    await userEvent.click(row.getByRole('button', { name: /To hit \+5/ }));
    await row.findByText(/the damage if it hits/);
    expect(!!row.queryByRole('button', { name: /Crit damage 2d10/ })).toBe(critical);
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
      render(<FifthEditionCharacterView character={character} onRoll={vi.fn()} onRollForResult={onRollForResult} />);
      const row = () => within(within(actions()).getByRole('button', { name: 'How Spiritual Weapon is worked out' }).closest('[data-attack-entry]') as HTMLElement);
      await userEvent.click(row().getByRole('button', { name: /To hit/ }));
      await row().findByText(/the damage if it hits/);
      expect(!!row().queryByRole('button', { name: /Crit damage/ })).toBe(critical);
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
  /** The tags and classes a row is made of, without its words and the symbols' drawings. */
  const shape = (el: Element): string => el instanceof SVGElement ? 'svg' : `${el.tagName}.${el.className}(${[...el.children].map(shape).join(',')})`;

  it('the unarmed strike row is built like a weapon row, to the last class', () => {
    // A blowgun deals a flat 1 as the unarmed strike deals its flat number: both have no die on the damage (RollEntry), so the rows are alike.
    render(<FifthEditionCharacterView character={fighter({ attacks: [], inventory: [{ name: 'Blowgun', equipped: true }] })} onRoll={vi.fn()} />);
    const rowOf = (text: RegExp) => within(actions()).getByText(text).closest('[data-attack-entry]')!.children[1];
    // The rolls are built alike (the head differs: a weapon has properties to list).
    expect(shape(rowOf(/Unarmed Strike\./))).toBe(shape(rowOf(/Blowgun\./)));
  });

  it('every sheet lists an unarmed strike like a weapon row: Auto tag, to hit, reach, damage chip, print and roll picker', async () => {
    const character = fighter({ attacks: [], inventory: [] });
    render(<FifthEditionCharacterView character={character} onRoll={vi.fn()} />);
    const section = within(actions());
    expect(section.getByText(/Unarmed Strike\./)).toBeInTheDocument();
    expect(section.getByText(/\+5 to hit, reach 5 ft\./)).toBeInTheDocument();
    // Flat damage has no die to roll (RollEntry): its number stands alone.
    expect(section.getByText('4')).toBeInTheDocument();
    await userEvent.click(section.getByRole('button', { name: 'How Unarmed Strike is worked out' }));
    const entry = section.getByRole('button', { name: 'How Unarmed Strike is worked out' }).closest('[data-attack-entry]')!.textContent!;
    expect(entry).toContain('STR +3');
    expect(entry).toContain('Unarmed Strike 1');
    expect(entry).not.toContain('Die from');
    cleanup();
    const derived = sheetDerivedAttacks(character.data as unknown as FifthEditionCharacterData, []);
    render(<PrintSheet character={character} derived={derived} />);
    const row = within(screen.getByRole('heading', { name: 'Attacks' }).nextElementSibling as HTMLElement).getByText('Unarmed Strike').closest('tr')!;
    expect([...row.querySelectorAll('td')].slice(1, 4).map((td) => td.textContent)).toEqual(['+5', '4', '5 ft']);
    expect(within(row).getByRole('img', { name: 'Bludgeoning' })).toBeInTheDocument();
    expect(getCharacterRolls('FIFTH_EDITION', character.data, derived).combat.map((o) => o.label)).toEqual(['Unarmed Strike (Attack +5)', 'Unarmed Strike (Damage 4)']);
  });

  it('a monk gets the Martial Arts die on it, and on a monk weapon where it is higher', async () => {
    render(<FifthEditionCharacterView character={monk(11)} onRoll={vi.fn()} />);
    const section = within(actions());
    // Level 11: the die is 1d8, Dexterity 16 gives +3, for the unarmed strike and the shortsword (1d6) alike.
    expect(section.getAllByRole('button', { name: /Damage 1d8\+3$/ })).toHaveLength(2);
    expect(section.getByText(/Unarmed Strike\./)).toBeInTheDocument();
    expect(section.getAllByText(/Shortsword/).length).toBeGreaterThan(0);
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
    render(<AttacksList attacks={[]} derived={derived} onRollAttack={vi.fn()} onRollDamage={vi.fn()} />);
    expect(screen.getByText(/\+6 to hit/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Damage 1d8\+4/ })).toBeInTheDocument();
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
  it('is the weapon\'s, never the bag, for an inventory row without a kind, and the bow\'s for a Dart', () => {
    render(<FifthEditionCharacterView character={fighter({ inventory: [{ name: 'Longsword', equipped: true }, { name: 'Dart', equipped: true }] })} />);
    const pictures = [...actions().querySelectorAll('.symbol-disc [data-symbol]')].map((symbol) => symbol.getAttribute('data-symbol'));
    expect(pictures).toEqual(expect.arrayContaining([itemSymbol('weapon').src, itemSymbol('bow').src]));
    expect(pictures).not.toContain(itemSymbol('').src);
  });
});

describe('two-weapon fighting on the sheet', () => {
  const pair = (over: Record<string, unknown> = {}) => fighter({ inventory: [{ name: 'Shortsword', equipped: true }, { name: 'Dagger', equipped: true }], ...over });

  it('lists an Off-hand row for the second light weapon: a bonus action, no Strength in the damage', () => {
    render(<FifthEditionCharacterView character={pair()} onRoll={vi.fn()} />);
    const section = within(actions());
    expect(section.getByText(/Dagger \(Off-hand\)\./)).toBeInTheDocument();
    expect(section.getByText(/Finesse, light, thrown 20\/60 ft, bonus action\./)).toBeInTheDocument();
    // Strength 16 and proficiency +2: +5 to hit, and 1d4 with no +3.
    fireEvent.click(section.getByRole('button', { name: 'How Dagger (Off-hand) is worked out' }));
    const damageLine = [...actions().querySelectorAll('.parts-line')].find((p) => p.textContent!.includes('1d4') && p.querySelector('[data-term="die"]'))!;
    expect(damageLine.textContent).not.toContain('STR');
    expect(section.getAllByRole('button', { name: /Damage 1d4$/ })).toHaveLength(1);
    expect(section.getAllByRole('button', { name: /Damage 1d4\+3$/ })).toHaveLength(1);
  });

  it('gets no Off-hand row while a shield is equipped (it takes a hand)', () => {
    render(<FifthEditionCharacterView character={pair({ inventory: [{ name: 'Shortsword', equipped: true }, { name: 'Dagger', equipped: true }, { name: 'Shield', equipped: true }] })} />);
    expect(within(actions()).queryByText(/Off-hand/)).not.toBeInTheDocument();
  });

  it('is no Opportunity Attack', () => {
    render(<FifthEditionCharacterView character={pair()} />);
    expect(screen.getByText(/Opportunity Attack\./).closest('p')!.textContent).toContain('Shortsword or Dagger when');
  });

  it('adds the modifier with the Two-Weapon Fighting style', () => {
    render(<FifthEditionCharacterView character={pair({ featuresAndTraits: [{ name: 'Fighting Style: Two-Weapon Fighting' }] })} onRoll={vi.fn()} />);
    expect(within(actions()).getAllByRole('button', { name: /Damage 1d4\+3$/ })).toHaveLength(2);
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
    render(<FifthEditionCharacterView character={fifthEditionCharacter(data as unknown as Record<string, unknown>)} />);
    expect(JSON.stringify(data)).toBe(before);
  });
});
