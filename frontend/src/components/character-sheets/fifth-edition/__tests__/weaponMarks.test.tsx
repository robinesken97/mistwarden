// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1 class features on the sheet's side: the pact weapon and the Sacred Weapon marked in the inventory, Lifedrinker on the
 * marked weapon alone, the condition a state gives by hand (Empty Body), a land's Circle Spells at a level-up, and Stroke of
 * Luck in the roll menu.
 */
import { describe, expect, it } from 'vitest';
import { addableRiders } from '../components/attackParts';
import { dieRows } from '@/utils/featureBlocks';
import { takeRest } from '@/utils/featureUses';
import { alwaysPreparedSpells } from '@/utils/levelUp';
import { deriveAttacks, sheetModifiers } from '@/utils/rules/effects';
import { addEffect, endEffect, markWeapon, weaponMarksOf } from '@/utils/sheetMechanics';
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems/fifthEdition';

const stats = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: 16, modifier: 3 }]));
const sheet = (name: string, level: number, extra: object = {}) => ({ class: name, level, classes: [{ name, level }], stats, proficiencyBonus: 4, hp: { current: 20, maximum: 20, temporary: 0 }, ...extra }) as unknown as Sheet;
const listed = (...names: string[]) => names.map((name) => ({ name, description: '' }));
const inventory = [{ name: 'Mace', equipped: true }, { name: 'Shortbow', equipped: true }, { name: 'Rope' }];
const warlock = sheet('Warlock', 12, { featuresAndTraits: listed('Pact of the Blade').concat([{ name: 'Lifedrinker', description: '', rider: { bonus: { ability: 'cha' }, type: 'necrotic' } } as never]), inventory });

describe('marking a weapon', () => {
  it('sets the mark on one row and takes it off the others; the two marks do not touch each other', () => {
    const one = markWeapon(warlock, 0, 'Mace', 'pactWeapon', true);
    const both = markWeapon(one, 0, 'Mace', 'sacredWeapon', true);
    const moved = markWeapon(both, 1, 'Shortbow', 'sacredWeapon', true);
    expect(moved.inventory).toEqual([{ ...inventory[0], pactWeapon: true }, { ...inventory[1], sacredWeapon: true }, inventory[2]]);
    expect(markWeapon(one, 0, 'Mace', 'pactWeapon', false).inventory).toEqual(inventory);
    expect(() => markWeapon(warlock, 0, 'Longsword', 'pactWeapon', true)).toThrow();
  });

  it('is offered only with the feature', () => {
    const paladin = (level: number) => sheet('Paladin', level, { classes: [{ name: 'Paladin', level, subclass: 'Oath of Devotion' }] });
    expect([weaponMarksOf(warlock), weaponMarksOf(paladin(3)), weaponMarksOf(paladin(2)), weaponMarksOf(sheet('Fighter', 5))]).toEqual([['pactWeapon'], ['sacredWeapon'], [], []]);
    const chosen = sheet('Fighter', 5, { featuresAndTraits: [{ name: 'Clockwork Hands', description: '', effects: [{ name: 'Clockwork Hands', source: { kind: 'feature', name: 'Clockwork Hands' }, modifiers: [{ kind: 'weaponAs', onWeapon: 'chosenWeapon', ability: 'int' }] }] }] });
    expect(weaponMarksOf(chosen)).toEqual(['chosenWeapon']);
  });
});

it('Lifedrinker is offered on the marked weapon alone, on every weapon without a mark', () => {
  const offered = (data: Sheet) => deriveAttacks(data, sheetModifiers(data)).filter((a) => addableRiders(a, data).some((r) => r.name === 'Lifedrinker')).map((a) => a.name);
  expect(offered(warlock)).toEqual(['Mace', 'Shortbow', 'Unarmed Strike']);
  expect(offered(markWeapon(warlock, 0, 'Mace', 'pactWeapon', true))).toEqual(['Mace']);
});

describe('Empty Body by name on the sheet', () => {
  const monk = sheet('Monk', 18, { conditions: ['poisoned'], activeEffects: [] });
  const on = { id: 'e', name: 'Empty Body', until: 'manual' } as const;

  it('ticks Invisible with it and takes it off as it ends', () => {
    const invisible = addEffect(monk, on);
    expect(invisible.conditions).toEqual(['poisoned', 'invisible']);
    expect(endEffect(invisible, 'e')).toMatchObject({ conditions: ['poisoned'], activeEffects: [] });
    expect(takeRest(addEffect(monk, { ...on, until: 'short' }), 'short').sheet.conditions).toEqual(['poisoned']);
  });

  it('leaves an Invisible from elsewhere, and ticks none on a sheet without the feature', () => {
    const before = { ...monk, conditions: ['invisible'] };
    expect(endEffect(addEffect(before, on), 'e').conditions).toEqual(['invisible']);
    expect(addEffect(sheet('Monk', 17, { conditions: [], activeEffects: [] }), on).conditions).toEqual([]);
  });
});

it('a level-up adds the next spells of the land chosen, and none while no land is', () => {
  const spells = (name: string, level: number) => alwaysPreparedSpells([{ name, description: '', origin: { kind: 'subclass', owner: 'Circle of the Land', level: 3 } }], { name: 'Druid', subclass: 'Circle of the Land', level, casterKind: 'full' }, []);
  expect(spells('Circle Spells (Mountain)', 5).map((s) => [s.name, s.level])).toEqual([['Spider Climb', 2], ['Spike Growth', 2], ['Lightning Bolt', 3], ['Meld into Stone', 3]]);
  expect(spells('Circle Spells (Mountain)', 3)[0]).toMatchObject({ alwaysPrepared: true, fromChoice: { feature: 'subclass:circle of the land:circle spells', option: 'mountain' } });
  expect(spells('Circle Spells', 9)).toEqual([]);
});

it('Stroke of Luck is a row of the attack\'s roll menu while its use is left', () => {
  const rogue = (used: number) => sheet('Rogue', 20, { featuresAndTraits: [{ name: 'Stroke of Luck', description: '', uses: { max: 1, used, recharge: 'short' }, die: { do: 'set20', on: ['check'], whose: 'own' } }] });
  expect(dieRows(rogue(0), 'attack', '2d20kh1+9').map((r) => r.label)).toEqual(['The missed attack hits (Stroke of Luck, 1 left)']);
  expect(dieRows(rogue(0), 'check', '1d20+9').map((r) => r.label)).toEqual(['The d20 counts as 20 (Stroke of Luck, 1 left)']);
  expect(dieRows(rogue(1), 'attack', '1d20+9')).toEqual([]);
});
