// Added for Mistwarden on 2026-12-12.
/** Attacks worked out from the sheet (effects/attacks.ts) and the critical hit's damage. */
import {
  collectModifiers,
  critExpression,
  deriveAttacks,
  manualAttackRow,
  srdWeaponByName,
  weaponBonus,
  type Effect,
  type LibraryWeapon,
  type SourcedModifier,
} from '../effects';

const scores = (str: number, dex: number) => ({
  strength: { score: str }, dexterity: { score: dex }, constitution: { score: 10 }, intelligence: { score: 10 }, wisdom: { score: 10 }, charisma: { score: 10 },
});
/** Level 5 (+3 proficiency), Strength 16 (+3), Dexterity 14 (+2). */
const sheet = (inventory: unknown[], extra: Record<string, unknown> = {}) => ({ level: 5, proficiencyBonus: 3, stats: scores(16, 14), inventory, ...extra });
const equipped = (name: string, more: Record<string, unknown> = {}) => ({ name, equipped: true, ...more });
const derive = (data: Record<string, unknown>, applied?: Effect[], library?: Array<LibraryWeapon | null>, proficient?: (row: Record<string, unknown>) => boolean | null) =>
  deriveAttacks(data, collectModifiers({ sheet: data, applied }), library, proficient ? { proficient } : {});

describe('deriveAttacks', () => {
  it('melee: Strength and proficiency to hit, Strength to damage', () => {
    const [row] = derive(sheet([equipped('Longsword', { quantity: 1 })]));
    expect(row).toMatchObject({ name: 'Longsword', mode: 'computed', source: 'srd', ability: 'str', attackBonus: 6, damageRoll: '1d8+3', damageType: 'slashing', range: 5, derivedFrom: { inventoryIndex: 0 } });
    expect(row.toHit.terms).toEqual([{ label: 'Strength', amount: 3 }, { label: 'Proficiency', amount: 3 }]);
  });

  it('versatile: both dice', () => {
    const [row] = derive(sheet([equipped('Longsword')]));
    expect(row.additionalDamage).toEqual([{ label: 'Two-handed', damageRoll: '1d10+3', damageType: 'slashing' }]);
  });

  it('ranged: Dexterity, and the normal range', () => {
    const [row] = derive(sheet([equipped('Longbow')]));
    expect(row).toMatchObject({ ability: 'dex', attackBonus: 5, damageRoll: '1d8+2', range: 150 });
    expect(row.properties).toContain('range 150/600');
  });

  it('finesse: the higher of Strength and Dexterity', () => {
    expect(derive(sheet([equipped('Rapier')]))[0]).toMatchObject({ ability: 'str', attackBonus: 6 });
    const nimble = sheet([equipped('Rapier')], { stats: scores(8, 18) });
    expect(derive(nimble)[0]).toMatchObject({ ability: 'dex', attackBonus: 7, damageRoll: '1d8+4' });
  });

  it('thrown: Strength unless finesse, and melee reach', () => {
    const quick = { stats: scores(10, 18) };
    expect(derive(sheet([equipped('Handaxe')], quick))[0]).toMatchObject({ ability: 'str', range: 5, properties: ['light', 'thrown (20/60)'] });
    expect(derive(sheet([equipped('Dagger')], quick))[0]).toMatchObject({ ability: 'dex' });
  });

  it('not proficient: no proficiency bonus', () => {
    const [row] = derive(sheet([equipped('Greatsword')]), undefined, undefined, () => false);
    expect(row).toMatchObject({ proficient: false, attackBonus: 3, damageRoll: '2d6+3' });
    expect(row.toHit.terms.map((t) => t.label)).toEqual(['Strength']);
  });

  it('library item first, by its row; the SRD table by name without one', () => {
    const item: LibraryWeapon = { id: 'lib-1', kind: 'weapon', subtype: 'Martial Melee Weapons', damage: '1d10 piercing', properties: ['Finesse', 'Versatile (1d12)'] };
    const data = sheet([equipped('Dueling blade', { libraryItemId: 'lib-1' }), equipped('Mace')]);
    const [fromLibrary, fromSrd] = derive(data, undefined, [item, null]);
    expect(fromLibrary).toMatchObject({ source: 'library', damageRoll: '1d10+3', damageType: 'piercing', derivedFrom: { inventoryIndex: 0, libraryItemId: 'lib-1' } });
    expect(fromLibrary.additionalDamage?.[0].damageRoll).toBe('1d12+3');
    expect(fromSrd).toMatchObject({ source: 'srd', name: 'Mace', damageRoll: '1d6+3' });
    // Neither a library weapon nor an SRD name: no row.
    expect(derive(sheet([equipped('Lantern')]))).toEqual([]);
  });

  it('a magic bonus in the name adds to hit and damage', () => {
    const [row] = derive(sheet([equipped('+1 Longsword')]));
    expect(row).toMatchObject({ attackBonus: 7, damageRoll: '1d8+4' });
    expect(row.toHit.terms).toContainEqual({ label: 'Longsword +1', amount: 1 });
  });

  it('a ranged magic weapon: "+2 Shortbow" adds 2 to hit and damage', () => {
    const [row] = derive(sheet([equipped('+2 Shortbow')]));
    expect(row).toMatchObject({ ability: 'dex', attackBonus: 7, damageRoll: '1d6+4', range: 80 });
  });

  it('a name without a bonus adds nothing', () => {
    const [row] = derive(sheet([equipped('Shortbow')]));
    expect(row).toMatchObject({ attackBonus: 5, damageRoll: '1d6+2' });
    expect(row.toHit.terms.map((t) => t.label)).toEqual(['Dexterity', 'Proficiency']);
  });

  it("the library item's own bonus comes before the name's", () => {
    const item: LibraryWeapon = { id: 'lib-2', kind: 'weapon', subtype: 'Martial Melee Weapons', damage: '1d8 slashing', properties: ['Versatile (1d10)'], bonus: 3 };
    const [row] = derive(sheet([equipped('+1 Longsword', { libraryItemId: 'lib-2' })]), undefined, [item]);
    expect(row).toMatchObject({ attackBonus: 9, damageRoll: '1d8+6' });
    expect(weaponBonus('+1 Longsword', { bonus: null })).toBe(1);
    expect(weaponBonus('Longsword')).toBe(0);
  });

  it('effect bonuses: flat terms count, Bless dice give no flat term', () => {
    const effects: Effect[] = [
      { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [{ kind: 'bonus', target: 'attack.all', dice: { count: 1, sides: 4 } }] },
      { name: 'Sharp', source: { kind: 'manual', name: 'Sharp' }, modifiers: [{ kind: 'bonus', target: 'attack.melee', amount: 1 }, { kind: 'bonus', target: 'damage.all', amount: 2 }] },
      { name: 'Archery', source: { kind: 'manual', name: 'Archery' }, modifiers: [{ kind: 'bonus', target: 'attack.ranged', amount: 2 }] },
    ];
    const [row] = derive(sheet([equipped('Longsword')]), effects);
    expect(row.attackBonus).toBe(7);
    expect(row.toHit.terms).toEqual([{ label: 'Strength', amount: 3 }, { label: 'Proficiency', amount: 3 }, { label: 'Sharp', amount: 1 }]);
    expect(row.toHitDice).toEqual([{ label: 'Bless', dice: '1d4', source: { kind: 'spell', name: 'Bless' } }]);
    expect(row.damageRoll).toBe('1d8+5');
  });

  it('a feature\'s rider is listed as the roll menu offers it, off and never added', () => {
    const rage: Effect = { name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [{ kind: 'rider', rider: { bonus: 2 } }] };
    const [row] = derive(sheet([equipped('Greataxe')]), [rage]);
    expect(row.damageRoll).toBe('1d12+3');
    expect(row.riders).toEqual([{ name: 'Rage', effectName: 'Rage', source: { kind: 'feature', name: 'Rage' }, on: false, type: null, damage: expect.objectContaining({ expression: '+2', bonus: 2 }) }]);
  });

  it('skips a weapon put away, or not attuned where it asks', () => {
    expect(derive(sheet([{ name: 'Longsword', equipped: false }, equipped('Dagger', { requiresAttunement: true })]))).toEqual([]);
  });

  it('a weapon with a stored attack row, by origin or by name, gives none', () => {
    const named = sheet([equipped('Longsword')], { attacks: [{ name: 'longsword', attackBonus: 9 }] });
    expect(derive(named)).toEqual([]);
    const made = sheet([equipped('Longsword')], { attacks: [{ name: 'My blade', attackBonus: 9, derivedFrom: { inventoryIndex: 0 }, mode: 'manual' }] });
    expect(derive(made)).toEqual([]);
  });

  it('Martial Arts: an unarmed strike with the better ability and the Monk die', () => {
    const monk = { level: 5, proficiencyBonus: 3, stats: scores(10, 16), classes: [{ name: 'Monk', level: 5 }], inventory: [] };
    const rows = derive(monk);
    expect(rows).toEqual([expect.objectContaining({ name: 'Unarmed Strike', source: 'feature', ability: 'dex', attackBonus: 6, damageRoll: '1d6+3', damageType: 'bludgeoning', derivedFrom: { feature: 'Martial Arts' } })]);
    expect(derive({ ...monk, attacks: [{ name: 'Unarmed Strike', attackBonus: 5 }] })).toEqual([]);
  });

  describe('two-weapon fighting', () => {
    const pair = [equipped('Shortsword'), equipped('Dagger')];
    it('two equipped light melee weapons: the second also gives a bonus-action row, without the ability modifier', () => {
      const rows = derive(sheet(pair));
      expect(rows.map((r) => r.name)).toEqual(['Shortsword', 'Dagger', 'Dagger (Off-hand)']);
      expect(rows[2]).toMatchObject({ attackBonus: 6, damageRoll: '1d4', damageType: 'piercing', derivedFrom: { inventoryIndex: 1, feature: 'Off-hand' } });
      expect(rows[2].properties).toContain('bonus action');
      expect(rows[2].damage.terms).toEqual([]);
      expect(rows[1].damageRoll).toBe('1d4+3');
    });

    it('a negative modifier still counts, a magic bonus too', () => {
      const weak = sheet([equipped('Club'), equipped('+1 Sickle')], { stats: scores(8, 8) });
      const off = derive(weak).find((r) => r.name.endsWith('(Off-hand)'))!;
      expect(off.damageRoll).toBe('1d4');
      expect(off.attackBonus).toBe(3);
      expect(off.damage.terms).toEqual([{ label: 'Strength', amount: -1 }, { label: 'Sickle (Off-hand) +1', amount: 1 }]);
      const frail = sheet([equipped('Club'), equipped('Sickle')], { stats: scores(8, 8) });
      expect(derive(frail)[2].damageRoll).toBe('1d4-1');
    });

    it('the Two-Weapon Fighting style adds the ability modifier', () => {
      const styled = sheet(pair, { featuresAndTraits: [{ name: 'Fighting Style: Two-Weapon Fighting' }] });
      expect(derive(styled)[2]).toMatchObject({ name: 'Dagger (Off-hand)', damageRoll: '1d4+3' });
    });

    it('needs two light melee weapons: not a ranged one, not a heavier one, not a third', () => {
      expect(derive(sheet([equipped('Shortsword'), equipped('Longsword')])).map((r) => r.name)).toEqual(['Shortsword', 'Longsword']);
      expect(derive(sheet([equipped('Shortsword'), equipped('Hand Crossbow')])).map((r) => r.name)).toEqual(['Shortsword', 'Hand Crossbow']);
      expect(derive(sheet([equipped('Shortsword'), equipped('Dagger'), equipped('Handaxe')])).map((r) => r.name)).toEqual(['Shortsword', 'Dagger', 'Dagger (Off-hand)', 'Handaxe']);
      expect(derive(sheet([equipped('Shortsword'), { name: 'Dagger', equipped: false }])).map((r) => r.name)).toEqual(['Shortsword']);
    });

    it('a shield in use takes a hand: no Off-hand row', () => {
      expect(derive(sheet([...pair, equipped('Shield')])).map((r) => r.name)).toEqual(['Shortsword', 'Dagger']);
      expect(derive(sheet([...pair, { name: 'Shield', equipped: false }])).map((r) => r.name)).toEqual(['Shortsword', 'Dagger', 'Dagger (Off-hand)']);
      const library: Array<LibraryWeapon | null> = [null, null, { id: 'lib-s', kind: 'shield', subtype: null, damage: null, properties: [] }];
      expect(derive(sheet([...pair, equipped('Buckler of the Watch')]), undefined, library).map((r) => r.name)).toEqual(['Shortsword', 'Dagger']);
    });

    it('a stored row stands for the off-hand row by name or origin, and apart from the main row', () => {
      const named = sheet(pair, { attacks: [{ name: 'dagger (off-hand)', attackBonus: 1 }] });
      expect(derive(named).map((r) => r.name)).toEqual(['Shortsword', 'Dagger']);
      const made = sheet(pair, { attacks: [{ name: 'Left', attackBonus: 1, derivedFrom: { inventoryIndex: 1, feature: 'Off-hand' }, mode: 'manual' }] });
      expect(derive(made).map((r) => r.name)).toEqual(['Shortsword', 'Dagger']);
      const main = sheet(pair, { attacks: [{ name: 'Right', attackBonus: 1, derivedFrom: { inventoryIndex: 1 }, mode: 'manual' }] });
      expect(derive(main).map((r) => r.name)).toEqual(['Shortsword', 'Dagger (Off-hand)']);
    });
  });

  it('a manual row keeps its numbers and its origin', () => {
    const [row] = derive(sheet([equipped('Longsword', { libraryItemId: 'x' })]));
    expect(manualAttackRow(row)).toEqual({
      name: 'Longsword', attackBonus: 6, damageRoll: '1d8+3', damageType: 'slashing', range: 5, properties: ['versatile'],
      additionalDamage: [{ label: 'Two-handed', damageRoll: '1d10+3', damageType: 'slashing' }],
      derivedFrom: { inventoryIndex: 0, libraryItemId: 'x' }, mode: 'manual',
    });
  });

  it('reads stored data defensively', () => {
    const mods: SourcedModifier[] = [];
    expect(deriveAttacks(null, mods)).toEqual([]);
    expect(deriveAttacks({ inventory: 'x', attacks: 3 }, mods)).toEqual([]);
  });
});

describe('srdWeaponByName', () => {
  it('reads the table names a sheet writes', () => {
    expect(srdWeaponByName('Crossbow, light')?.damage).toBe('1d8');
    expect(srdWeaponByName('Daggers')?.damage).toBe('1d4');
    expect(srdWeaponByName('Glaives')?.damage).toBe('1d10');
    expect(srdWeaponByName('a Longsword +2')?.damage).toBe('1d8');
    expect(srdWeaponByName('Sword of the dawn')).toBeUndefined();
  });
});

describe('critExpression', () => {
  it.each([
    ['1d8+3', '2d8+3'],
    ['2d6+1d8+4', '4d6+2d8+4'],
    ['d6-1', '2d6-1'],
    ['1d10', '2d10'],
    ['4', '4'],
  ])('%s → %s: the dice doubled, the bonus not', (damage, crit) => {
    expect(critExpression(damage)).toBe(crit);
  });
});
