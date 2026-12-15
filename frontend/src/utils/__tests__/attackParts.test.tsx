// Added for Mistwarden on 2026-12-14.
/** An attack's breakdown and sentence as parts, and the sheet's English lines they say, byte for byte. */
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { attackLineText, attackSentenceParts, attackSentenceText, derivedAttackParts } from '../attackParts';
import { derivedAttackLines, sheetDerivedAttacks } from '../sheetAttacks';
import { deriveAttacks } from '../rules/effects';
import { srdSpellEffect } from '../rules/effects/srdSpells';
import { AttacksList } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { ItemSummary } from '@/types/items';

const sheet = (over: Record<string, unknown> = {}) => ({ level: 5, proficiencyBonus: 3, stats: { dexterity: { score: 18 }, strength: { score: 16 } }, ...over }) as unknown as FifthEditionCharacterData;
const bow = { inventory: [{ name: 'Longbow', equipped: true }] };
const spell = (name: string): EffectView => ({
  id: name, remainingRounds: 600, pending: false, concentration: true, canEnd: true, canAccept: false, targetCharacterId: 'c',
  effect: { ...srdSpellEffect(name)!, markTargetId: 'tok' },
}) as EffectView;
const dueling = { id: 'lib-1', name: 'Dueling blade', kind: 'weapon', subtype: 'Martial Melee Weapons', damage: '1d8 slashing', properties: ['Finesse'], bonus: 1 } as unknown as ItemSummary;

describe('derivedAttackLines, said from the parts', () => {
  it('a ranged Dexterity weapon, proficient', () => {
    expect(derivedAttackLines(sheetDerivedAttacks(sheet(bow))[0])).toEqual([
      'To hit +7 = Dexterity +4 + Proficiency +3', 'Damage 1d8+4 = 1d8 + Dexterity +4', 'Dice from SRD weapon table',
    ]);
  });

  it('a magic melee weapon named with its bonus first, and a finesse one beside it', () => {
    const [sword, rapier] = sheetDerivedAttacks(sheet({ inventory: [{ name: '+1 Longsword', equipped: true }, { name: 'Rapier', equipped: true }] }));
    expect(derivedAttackLines(sword)).toEqual([
      'To hit +7 = Strength +3 + Proficiency +3 + Longsword +1 +1', 'Damage 1d8+4 = 1d8 + Strength +3 + Longsword +1 +1', 'Dice from SRD weapon table',
    ]);
    expect(derivedAttackLines(rapier)[0]).toBe('To hit +7 = Dexterity +4 + Proficiency +3');
  });

  it('not proficient', () => {
    const attacks = deriveAttacks(sheet({ inventory: [{ name: 'Longsword', equipped: true }] }), [], undefined, { proficient: () => false });
    expect(derivedAttackLines(attacks[0])).toEqual([
      'To hit +3 = Strength +3', 'Damage 1d8+3 = 1d8 + Strength +3', 'Dice from SRD weapon table', 'Not proficient, so no proficiency bonus',
    ]);
  });

  it('an off-hand die with no ability in the damage keeps its trailing plus', () => {
    const lines = sheetDerivedAttacks(sheet({ inventory: [{ name: 'Shortsword', equipped: true }, { name: 'Dagger', equipped: true }] })).map(derivedAttackLines);
    expect(lines[2][1]).toBe('Damage 1d4 = 1d4 + ');
  });

  it('riders on and off', () => {
    const on = sheetDerivedAttacks(sheet(bow), [], { applied: [spell("Hunter's Mark")], target: { tokenId: 'tok' } })[0];
    const off = sheetDerivedAttacks(sheet(bow), [], { applied: [spell("Hunter's Mark")] })[0];
    expect(derivedAttackLines(on)[3]).toBe("Hunter's Mark +1d6 is added on a hit");
    expect(derivedAttackLines(off)[3]).toBe("Hunter's Mark +1d6 is not included");
  });

  it('dice an effect adds to or takes off the roll, and a rider on by default', () => {
    const lines = derivedAttackLines(sheetDerivedAttacks(sheet(bow), [], { applied: [spell('Bless'), spell('Bane'), spell('Divine Favor')] })[0]);
    expect(lines.slice(3)).toEqual(['Bless adds 1d4 to the roll, not to this number', 'Bane takes 1d4 off the roll, not off this number', 'Divine Favor +1d4 is added on a hit']);
  });

  it('a library weapon with a magic bonus', () => {
    expect(derivedAttackLines(sheetDerivedAttacks(sheet({ inventory: [{ name: 'Dueling blade', equipped: true, libraryItemId: 'lib-1' }] }), [dueling])[0])).toEqual([
      'To hit +8 = Dexterity +4 + Proficiency +3 + Dueling blade +1', 'Damage 1d8+5 = 1d8 + Dexterity +4 + Dueling blade +1', 'Dice from Item Library',
    ]);
  });

  it('a feature attack (a spell effect gives one)', () => {
    expect(derivedAttackLines(sheetDerivedAttacks(sheet({ stats: { wisdom: { score: 16 } } }), [], { applied: [spell('Spiritual Weapon')] })[0])).toEqual([
      'To hit +6 = Wisdom +3 + Proficiency +3', 'Damage 1d8+3 = 1d8 + Wisdom +3', 'Dice from Spiritual Weapon',
    ]);
  });

  it('a flat bonus from an effect-less feature (Archery) is an effect term', () => {
    const [attack] = sheetDerivedAttacks(sheet({ featuresAndTraits: [{ name: 'Fighting Style: Archery' }], inventory: [{ name: 'Shortbow', equipped: true }] }));
    expect(derivedAttackLines(attack)[0]).toBe('To hit +9 = Dexterity +4 + Proficiency +3 + Archery +2');
  });
});

describe('derivedAttackParts', () => {
  it('types each term and keeps the keys a symbol is picked by', () => {
    const [sword] = sheetDerivedAttacks(sheet({ inventory: [{ name: '+1 Longsword', equipped: true }] }), [], { applied: [spell('Bless'), spell("Hunter's Mark")], target: { tokenId: 'tok' } });
    expect(derivedAttackParts(sword)).toEqual([
      { kind: 'toHit', total: '+7', terms: [
        { type: 'ability', key: 'str', label: 'Strength', value: '+3' }, { type: 'proficiency', label: 'Proficiency', value: '+3' }, { type: 'item', label: 'Longsword +1', value: '+1' },
      ] },
      { kind: 'damage', total: '1d8+4', damageType: 'slashing', terms: [
        { type: 'die', label: '1d8', value: '1d8' }, { type: 'ability', key: 'str', label: 'Strength', value: '+3' }, { type: 'item', label: 'Longsword +1', value: '+1' },
      ] },
      { kind: 'source', terms: [{ type: 'item', key: 'srd', label: 'SRD weapon table' }] },
      { kind: 'rollDie', terms: [{ type: 'spell', key: 'Bless', label: 'Bless' }, { type: 'die', label: '1d4', value: '1d4' }] },
      { kind: 'rider', on: true, terms: [{ type: 'spell', key: "Hunter's Mark", label: "Hunter's Mark" }, { type: 'die', label: '+1d6', value: '+1d6' }] },
    ]);
  });

  it('says a library item and a feature by their keys', () => {
    const [blade] = sheetDerivedAttacks(sheet({ inventory: [{ name: 'Dueling blade', equipped: true, libraryItemId: 'lib-1' }] }), [dueling]);
    expect(derivedAttackParts(blade)[2].terms).toEqual([{ type: 'item', key: 'lib-1', label: 'Item Library' }]);
    const [ghost] = sheetDerivedAttacks(sheet({ stats: { wisdom: { score: 16 } } }), [], { applied: [spell('Spiritual Weapon')] });
    expect(derivedAttackParts(ghost)[2].terms).toEqual([{ type: 'feature', key: 'Spiritual Weapon', label: 'Spiritual Weapon' }]);
    expect(attackLineText(derivedAttackParts(ghost)[2])).toBe('Dice from Spiritual Weapon');
  });

  it('a rider whose dice cannot be worked out is not included, with no die', () => {
    expect(attackLineText({ kind: 'rider', on: true, terms: [{ type: 'effect', label: 'Smite' }] })).toBe('Smite is not included');
  });
});

describe('the sentence above the rolls, said from its parts', () => {
  const said = (...args: Parameters<typeof attackSentenceParts>) => attackSentenceText(attackSentenceParts(...args));

  it('an equipped ranged weapon', () => {
    expect(said({ name: 'Longbow', attackBonus: 7, damageRoll: '1d8+4', damageType: 'piercing', range: 150, properties: ['ammunition', 'heavy', 'two-handed', 'range 150/600'] }, { fromItem: true }))
      .toBe('Longbow (equipped item). Ranged Weapon Attack: +7 to hit, range 150 ft. Hit: 1d8+4 piercing damage. ammunition, heavy, two-handed, range 150/600.');
  });

  it('a stored melee row with a negative bonus, its own note and the features\' lines', () => {
    expect(said({ name: 'Club', attackBonus: -1, damageRoll: '1d4', damageType: 'bludgeoning', range: 5, properties: ['light', ''], notes: 'Sap.' }, { notes: ['Advantage on the first (Assassinate)'] }))
      .toBe('Club. Melee Weapon Attack: -1 to hit, reach 5 ft. Hit: 1d4 bludgeoning damage. light. Sap. Advantage on the first (Assassinate).');
  });

  it('no range, no damage, a magic name shown bonus last', () => {
    expect(said({ name: '+2 Longsword', attackBonus: 0, damageRoll: '' } as never)).toBe('Longsword +2. Weapon Attack: +0 to hit');
  });

  it('a damage roll without a type', () => {
    expect(said({ name: 'Spear', attackBonus: 4, damageRoll: '1d6', damageType: '', range: 10 })).toBe('Spear. Melee Weapon Attack: +4 to hit, reach 10 ft. Hit: 1d6 damage.');
  });

  it('types the parts', () => {
    expect(attackSentenceParts({ name: 'Longbow', attackBonus: 7, damageRoll: '1d8+4', damageType: 'piercing', range: 150, properties: ['heavy'] }, { fromItem: true })).toEqual([
      { kind: 'name', terms: [{ type: 'item', label: 'Longbow' }] },
      { kind: 'attackKind', terms: [{ type: 'attack', key: 'ranged', label: 'Ranged Weapon Attack' }] },
      { kind: 'toHit', total: '+7', terms: [] },
      { kind: 'reach', terms: [{ type: 'flat', key: 'range', label: 'range', value: '150' }] },
      { kind: 'damage', total: '1d8+4', damageType: 'piercing', terms: [] },
      { kind: 'properties', terms: [{ type: 'text', label: 'heavy' }] },
    ]);
  });

  it('is the sentence the Actions list draws, for a stored and a worked-out row', () => {
    const inventory = [{ name: 'Longbow', equipped: true }];
    const derived = sheetDerivedAttacks(sheet({ inventory }));
    const stored = { name: 'Club', attackBonus: -1, damageRoll: '1d4', damageType: 'bludgeoning', range: 5, properties: ['light'], notes: 'Sap.' };
    const { container } = render(<AttacksList attacks={[stored as never]} inventory={inventory as never} derived={derived} />);
    const [club, longbow] = [...container.querySelectorAll('[data-attack-entry] > p')].map((p) => p.textContent);
    expect(club).toBe(said(stored));
    expect(longbow).toBe(said(derived[0], { fromItem: true }));
  });
});

describe('derivedAttackParts: the source kind of a rider and of a die on the roll', () => {
  const feature = (name: string, modifiers: unknown[]): EffectView => ({
    id: name, remainingRounds: 600, pending: false, concentration: false, canEnd: true, canAccept: false, targetCharacterId: 'c',
    effect: { name, source: { kind: 'feature', name }, modifiers },
  }) as EffectView;

  it('a spell\'s rider is a spell term, keyed by the spell', () => {
    const [longbow] = sheetDerivedAttacks(sheet(bow), [], { applied: [spell("Hunter's Mark")], target: { tokenId: 'tok' } });
    expect(derivedAttackParts(longbow).find((p) => p.kind === 'rider')!.terms[0]).toEqual({ type: 'spell', key: "Hunter's Mark", label: "Hunter's Mark" });
  });

  it('a feature\'s rider is a feature term', () => {
    const rage = feature('Rage', [{ kind: 'rider', rider: { bonus: 2 } }]);
    const [axe] = sheetDerivedAttacks(sheet({ inventory: [{ name: 'Greataxe', equipped: true }] }), [], { applied: [rage] });
    expect(derivedAttackParts(axe).find((p) => p.kind === 'rider')!.terms[0]).toEqual({ type: 'feature', key: 'Rage', label: 'Rage' });
  });

  it('a spell\'s die on the to-hit roll is a spell term, a feature\'s a feature term', () => {
    const die = feature('Rage', [{ kind: 'bonus', target: 'attack.all', dice: { count: 1, sides: 4 } }]);
    const [attack] = sheetDerivedAttacks(sheet(bow), [], { applied: [spell('Bless'), die] });
    expect(derivedAttackParts(attack).filter((p) => p.kind === 'rollDie').map((p) => p.terms[0])).toEqual([
      { type: 'spell', key: 'Bless', label: 'Bless' }, { type: 'feature', key: 'Rage', label: 'Rage' },
    ]);
  });
});
