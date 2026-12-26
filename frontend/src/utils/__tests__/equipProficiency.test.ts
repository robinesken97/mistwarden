/** Proficiency with what is equipped: read from free text, singular or plural, an armor's kind, a weapon's category. SRD names only. */
import { describe, it, expect } from 'vitest';
import { equipProficiency } from '../equipProficiency';
import { armorProficient } from '../rules/fifthEdition';

const wizard = { armor: '', weapons: 'Daggers, darts, slings, quarterstaffs, light crossbows' };
const fighter = { armor: 'All armor, shields', weapons: 'Simple weapons, martial weapons' };
const cleric = { armor: 'Light armor, medium armor, shields', weapons: 'Simple weapons' };

describe('equipProficiency', () => {
  it('reads armor proficiency by kind, singular or plural, in either spelling', () => {
    expect(equipProficiency({ name: 'Ring mail' }, null, { armor: 'Light armor, Medium Armour, Shields', weapons: '' })).toMatchObject({ what: 'armor', category: 'heavy armor', proficient: false });
    expect(equipProficiency({ name: 'Ring mail' }, null, fighter)).toMatchObject({ proficient: true });
    expect(equipProficiency({ name: 'Scale mail' }, null, cleric)).toMatchObject({ category: 'medium armor', proficient: true });
    expect(equipProficiency({ name: 'Shield' }, null, cleric)).toMatchObject({ category: 'shield', proficient: true });
    expect(equipProficiency({ name: 'Shield' }, null, { armor: 'Light armor', weapons: '' })).toMatchObject({ proficient: false });
  });
  it('reads past a note in brackets, as the SRD writes a druid\'s shields', () => {
    expect(armorProficient('shield', 'Wooden shield', 'Light armor, Shields (druids will not wear armor or use shields made of metal)')).toBe(true);
  });
  it('takes the kind from the row\'s armor data first', () => {
    expect(equipProficiency({ name: 'Odd mail', armor: { kind: 'heavy', base: 15 } }, null, cleric)).toMatchObject({ category: 'heavy armor', proficient: false });
  });
  it('reads weapons by category and by name', () => {
    expect(equipProficiency({ name: 'Longbow' }, null, wizard)).toMatchObject({ what: 'weapon', category: 'martial weapon', proficient: false });
    expect(equipProficiency({ name: 'Dagger' }, null, wizard)).toMatchObject({ proficient: true });
    expect(equipProficiency({ name: 'Light crossbow' }, null, wizard)).toMatchObject({ proficient: true });
    expect(equipProficiency({ name: 'Longbow' }, null, fighter)).toMatchObject({ proficient: true });
    expect(equipProficiency({ name: '+1 Longsword' }, null, { armor: '', weapons: 'Longswords, rapiers' })).toMatchObject({ proficient: true });
    expect(equipProficiency({ name: 'Mace' }, null, cleric)).toMatchObject({ category: 'simple weapon', proficient: true });
  });
  it('takes a weapon\'s category from the library subtype', () => {
    const item = { kind: 'weapon', subtype: 'Martial Ranged Weapons' } as never;
    expect(equipProficiency({ name: 'Warbow of Moths' }, item, cleric)).toMatchObject({ category: 'martial weapon', proficient: false });
  });
  it('says nothing for an item that is neither, or where the proficiencies are blank', () => {
    expect(equipProficiency({ name: 'Clothes, common' }, null, fighter)).toBeNull();
    expect(equipProficiency({ name: 'Ring mail' }, null, { armor: '  ', weapons: 'Simple weapons' })).toBeNull();
    expect(equipProficiency({ name: 'Longbow' }, null, { armor: 'Light armor', weapons: '' })).toBeNull();
    expect(equipProficiency({ name: 'Moth Lamp' }, null, wizard)).toBeNull();
  });
});
