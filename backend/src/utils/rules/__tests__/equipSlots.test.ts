// Added for Mistwarden on 2026-12-14.
/** The Equipment slots rule's pure part (fifthEdition.ts): one body armor, two hands. */
import { equipConflicts, equipSlotUse, equipSlotWarnings, equipSlotsMode, takeOffRows, withOneBodyArmor } from '../fifthEdition';

const worn = (name: string) => ({ name, equipped: true });
const pack = (name: string) => ({ name });

describe('what an equipped row takes', () => {
  it('reads body armor and shields from the armor table, hands from the SRD weapon table', () => {
    expect(equipSlotUse(pack('Chain Mail'))).toEqual({ body: true, hands: 0 });
    expect(equipSlotUse(pack('Leather'))).toEqual({ body: true, hands: 0 });
    expect(equipSlotUse(pack('Shield'))).toEqual({ body: false, hands: 1 });
    expect(equipSlotUse(pack('Greatsword'))).toEqual({ body: false, hands: 2 });
    expect(equipSlotUse(pack('Longbow'))).toEqual({ body: false, hands: 2 });
    expect(equipSlotUse(pack('Dagger'))).toEqual({ body: false, hands: 1 });
    expect(equipSlotUse(pack('+1 Longsword'))).toEqual({ body: false, hands: 1 });
  });
  it('takes no hand for ammunition, a ring or a cloak', () => {
    for (const name of ['Arrows', 'Ring of Protection', 'Cloak of Protection', 'Backpack']) expect(equipSlotUse(pack(name))).toEqual({ body: false, hands: 0 });
  });
});

describe('magic variants take their base slot', () => {
  it('reads magic armor and shields by name', () => {
    for (const name of ['Mithral Armor', 'Adamantine Armor', 'Elven Chain', 'Armor of Resistance (leather)', 'Dragon Scale Mail', 'Plate Armor of Etherealness', '+2 Studded Leather', '+1 Half Plate Armor']) {
      expect(equipSlotUse(pack(name))).toEqual({ body: true, hands: 0 });
    }
    for (const name of ['+1 Shield', 'Animated Shield', 'Shield of Missile Attraction']) expect(equipSlotUse(pack(name))).toEqual({ body: false, hands: 1 });
  });
  it('reads the base weapon inside a magic weapon name', () => {
    expect(equipSlotUse(pack('+1 Greatsword'))).toEqual({ body: false, hands: 2 });
    expect(equipSlotUse(pack('Flame Tongue (greatsword)'))).toEqual({ body: false, hands: 2 });
    expect(equipSlotUse(pack('Vicious Light Crossbow'))).toEqual({ body: false, hands: 2 });
    expect(equipSlotUse(pack('Dwarven Thrower (warhammer)'))).toEqual({ body: false, hands: 1 });
  });
  it('leaves non-gear alone: pouch, plate, scroll, spell, ammunition, unknown homebrew', () => {
    for (const name of ['Leather Pouch', 'Leather Boots', 'Dinner Plate', 'Bracers of Armor', 'Spell Scroll (Shield)', 'Potion of Greatsword Skill', 'Sling Bullets', 'Crossbow Bolts', 'Moonlit Trinket']) {
      expect(equipSlotUse(pack(name))).toEqual({ body: false, hands: 0 });
    }
  });
  it('an armor row with its own data is read from it, not the name', () => {
    expect(equipSlotUse({ name: 'Leather Pouch', armor: { kind: 'light', base: 11 } })).toEqual({ body: true, hands: 0 });
  });
  it('two magic armors worn: the worn one is to come off', () => {
    expect(equipConflicts([worn('Mithral Armor'), pack('+1 Plate')], 1)).toEqual({ reason: 'only one armor can be worn', takeOff: [{ index: 0, name: 'Mithral Armor' }] });
    expect(equipSlotWarnings([worn('Elven Chain'), worn('Dragon Scale Mail')]).size).toBe(2);
  });
  it('a magic shield and a two-hander, and a magic two-hander alone', () => {
    expect(equipConflicts([worn('+1 Shield'), pack('Flame Tongue (greatsword)')], 1)).toEqual({ reason: 'Flame Tongue (greatsword) needs both hands', takeOff: [{ index: 0, name: '+1 Shield' }] });
    expect(equipConflicts([worn('+2 Greatsword'), pack('Animated Shield')], 1)?.takeOff).toEqual([{ index: 0, name: '+2 Greatsword' }]);
    expect(equipConflicts([pack('+1 Maul')], 0)).toBeNull();
  });
  it('a leather pouch beside armor and hands is no conflict', () => {
    expect(equipConflicts([worn('Chain Mail'), worn('Shield'), pack('Leather Pouch')], 2)).toBeNull();
  });
});

describe('equipConflicts', () => {
  it('two armors: the worn one is to come off', () => {
    expect(equipConflicts([worn('Leather'), pack('Chain Mail')], 1)).toEqual({ reason: 'only one armor can be worn', takeOff: [{ index: 0, name: 'Leather' }] });
  });
  it('shield plus two-handed: the shield comes off, either way round', () => {
    expect(equipConflicts([worn('Shield'), pack('Greatsword')], 1)).toEqual({ reason: 'Greatsword needs both hands', takeOff: [{ index: 0, name: 'Shield' }] });
    expect(equipConflicts([worn('Greatsword'), pack('Shield')], 1)).toEqual({ reason: 'Shield needs a free hand', takeOff: [{ index: 0, name: 'Greatsword' }] });
  });
  it('versatile: one hand, so it fits beside a shield', () => {
    expect(equipConflicts([worn('Shield'), pack('Longsword')], 1)).toBeNull();
    expect(equipConflicts([worn('Shield'), worn('Chain Mail'), worn('Arrows'), pack('Quarterstaff')], 3)).toBeNull();
  });
  it('three one-handed weapons: the first held comes off', () => {
    expect(equipConflicts([worn('Dagger'), worn('Handaxe'), pack('Shortsword')], 2)).toEqual({ reason: 'Shortsword needs a free hand', takeOff: [{ index: 0, name: 'Dagger' }] });
  });
  it('a two-handed weapon clears both hands', () => {
    expect(equipConflicts([worn('Dagger'), worn('Shield'), pack('Maul')], 2)?.takeOff.map((t) => t.name)).toEqual(['Dagger', 'Shield']);
  });
  it('nothing for a row already equipped, a row that takes no slot, or an index past the list', () => {
    expect(equipConflicts([worn('Leather'), worn('Chain Mail')], 1)).toBeNull();
    expect(equipConflicts([worn('Greatsword'), pack('Ring of Protection')], 1)).toBeNull();
    expect(equipConflicts([worn('Greatsword')], 4)).toBeNull();
  });
  it('takeOffRows only takes off a row whose name still matches', () => {
    expect(takeOffRows([worn('Shield'), worn('Dagger')], [{ index: 0, name: 'Shield' }, { index: 1, name: 'Club' }])).toEqual([{ name: 'Shield', equipped: false }, worn('Dagger')]);
  });
});

describe('equipSlotWarnings', () => {
  it('says two armors on each armor and three hands on each held item', () => {
    const warnings = equipSlotWarnings([worn('Leather'), worn('Chain Mail'), worn('Shield'), worn('Greatsword'), worn('Arrows'), pack('Dagger')]);
    expect([...warnings]).toEqual([[0, 'Two armors equipped'], [1, 'Two armors equipped'], [2, 'Three hands in use'], [3, 'Three hands in use']]);
  });
  it('says nothing for one armor, a shield and a versatile weapon', () => {
    expect(equipSlotWarnings([worn('Chain Mail'), worn('Shield'), worn('Longsword'), worn('Ring of Protection')]).size).toBe(0);
  });
});

describe('the rule on a save', () => {
  it('reads suggest where the campaign never set it', () => {
    expect([equipSlotsMode(undefined), equipSlotsMode({}), equipSlotsMode({ equipSlots: 'auto' }), equipSlotsMode({ equipSlots: 'manual' })]).toEqual(['suggest', 'suggest', 'auto', 'manual']);
  });
  it('keeps the armor newly put on and takes the old one off', () => {
    const before = { inventory: [worn('Leather'), pack('Chain Mail')] };
    const after = { inventory: [worn('Leather'), worn('Chain Mail')] };
    expect(withOneBodyArmor(before, after).inventory).toEqual([{ name: 'Leather', equipped: false }, worn('Chain Mail')]);
  });
  it('leaves a sheet with one armor, and hands, as sent', () => {
    const after = { inventory: [worn('Chain Mail'), worn('Shield'), worn('Greatsword')] };
    expect(withOneBodyArmor({}, after)).toBe(after);
  });
});
