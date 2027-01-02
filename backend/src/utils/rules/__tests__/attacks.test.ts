// Added for Mistwarden on 2026-12-12.
/** Attacks worked out from the sheet (effects/attacks.ts) and the critical hit's damage. */
import {
  collectModifiers,
  critExpression,
  carriedFlask,
  deriveAttacks,
  manualAttackRow,
  srdWeaponByName,
  weaponBonus,
  type Effect,
  type LibraryWeapon,
  type SourcedModifier,
} from '../effects';
import { srdSpellEffect } from '../effects/srdSpells';

const scores = (str: number, dex: number) => ({
  strength: { score: str }, dexterity: { score: dex }, constitution: { score: 10 }, intelligence: { score: 10 }, wisdom: { score: 10 }, charisma: { score: 10 },
});
/** Level 5 (+3 proficiency), Strength 16 (+3), Dexterity 14 (+2). */
const sheet = (inventory: unknown[], extra: Record<string, unknown> = {}) => ({ level: 5, proficiencyBonus: 3, stats: scores(16, 14), inventory, ...extra });
const equipped = (name: string, more: Record<string, unknown> = {}) => ({ name, equipped: true, ...more });
const deriveAll = (data: Record<string, unknown>, applied?: Effect[], library?: Array<LibraryWeapon | null>, proficient?: (row: Record<string, unknown>) => boolean | null) =>
  deriveAttacks(data, collectModifiers({ sheet: data, applied }), library, proficient ? { proficient } : {});
/** Without the unarmed strike every sheet has, unless a feature (Martial Arts) gives it. */
const derive = (...args: Parameters<typeof deriveAll>) => deriveAll(...args).filter((r) => r.name !== 'Unarmed Strike' || r.derivedFrom.feature !== 'Unarmed Strike');

describe('an attack that takes the whole action, or the bonus action', () => {
  it('is no attack of the Attack action, whatever Extra Attack allows', () => {
    const attack = { name: 'Test Touch', abilities: ['str'], die: { count: 1, sides: 1 }, damageType: 'bludgeoning' };
    const of = (more: object) => {
      const data = { level: 5, proficiencyBonus: 3, classes: [{ name: 'Fighter', level: 5 }], stats: { strength: { score: 16 } }, featuresAndTraits: [{ name: 'Test Gift', effects: [{ name: 'Test Gift', source: { kind: 'feature', name: 'Test Gift' }, modifiers: [{ kind: 'attack', attack: { ...attack, ...more } }] }] }] };
      return deriveAttacks(data, collectModifiers({ sheet: data })).find((row) => row.name === 'Test Touch')!;
    };
    expect([{}, { wholeAction: true }, { bonusAction: true }].map((more) => of(more).attacksPerAction?.count)).toEqual([2, undefined, undefined]);
    expect(of({ bonusAction: true }).properties).toContain('bonus action');
  });
});

describe('deriveAttacks', () => {
  it('melee: Strength and proficiency to hit, Strength to damage', () => {
    const [row] = derive(sheet([equipped('Longsword', { quantity: 1 })]));
    expect(row).toMatchObject({ name: 'Longsword', mode: 'computed', source: 'srd', ability: 'str', attackBonus: 6, damageRoll: '1d8+3', damageType: 'slashing', range: 5, derivedFrom: { inventoryIndex: 0 } });
    expect(row.toHit.terms).toEqual([expect.objectContaining({ label: 'Strength', amount: 3 }), expect.objectContaining({ label: 'Proficiency', amount: 3 })]);
    // What each term is, for the screen's symbols (frontend ui/TermParts); the words stay as they were.
    expect(row.toHit.terms).toEqual([{ label: 'Strength', amount: 3, kind: 'ability', key: 'strength' }, { label: 'Proficiency', amount: 3, kind: 'proficiency' }]);
    expect(row.damage.terms).toEqual([{ label: 'Strength', amount: 3, kind: 'ability', key: 'strength' }]);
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
    expect(row.toHit.terms).toContainEqual(expect.objectContaining({ label: 'Magic weapon', amount: 1 }));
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
    expect(row.toHit.terms).toEqual([expect.objectContaining({ label: 'Strength', amount: 3 }), expect.objectContaining({ label: 'Proficiency', amount: 3 }), expect.objectContaining({ label: 'Sharp', amount: 1 })]);
    expect(row.toHitDice).toEqual([{ label: 'Bless', dice: '1d4' }]);
    expect(row.damageRoll).toBe('1d8+5');
  });

  it('a feature\'s rider is listed as the roll menu offers it, off and never added', () => {
    const rage: Effect = { name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [{ kind: 'rider', rider: { bonus: 2 } }] };
    const [row] = derive(sheet([equipped('Greataxe')]), [rage]);
    expect(row.damageRoll).toBe('1d12+3');
    expect(row.riders).toEqual([{ name: 'Rage', effectName: 'Rage', on: false, type: null, damage: expect.objectContaining({ expression: '+2', bonus: 2 }) }]);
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

  describe('unarmed strike', () => {
    it('everyone has one: 1 + Strength bludgeoning, proficient, after the weapons', () => {
      const rows = deriveAll(sheet([equipped('Longsword')]));
      expect(rows.map((r) => r.name)).toEqual(['Longsword', 'Unarmed Strike']);
      expect(rows[1]).toMatchObject({ source: 'srd', ability: 'str', attackBonus: 6, damageRoll: '4', damageType: 'bludgeoning', range: 5, derivedFrom: { feature: 'Unarmed Strike' } });
      expect(rows[1].damage.terms).toEqual([expect.objectContaining({ label: 'Unarmed Strike', amount: 1 }), expect.objectContaining({ label: 'Strength', amount: 3 })]);
      expect(deriveAll(sheet([], { stats: scores(10, 10) }))[0]).toMatchObject({ attackBonus: 3, damageRoll: '1' });
      expect(deriveAll(sheet([], { stats: scores(1, 10) }))[0].damageRoll).toBe('0');
    });

    it('a stored row of that name, or made from it, stands in its place', () => {
      expect(deriveAll(sheet([], { attacks: [{ name: 'unarmed strike', attackBonus: 1 }] }))).toEqual([]);
      expect(deriveAll(sheet([], { attacks: [{ name: 'Fist', attackBonus: 1, derivedFrom: { feature: 'Unarmed Strike' }, mode: 'manual' }] }))).toEqual([]);
    });

    it('takes the effects\' melee bonuses like a weapon', () => {
      const sharp: Effect = { name: 'Sharp', source: { kind: 'manual', name: 'Sharp' }, modifiers: [{ kind: 'bonus', target: 'attack.melee', amount: 1 }, { kind: 'bonus', target: 'damage.melee', amount: 2 }] };
      expect(deriveAll(sheet([]), [sharp])[0]).toMatchObject({ attackBonus: 7, damageRoll: '6' });
    });
  });

  it('Dueling adds to the one melee weapon, never to an unarmed strike (SRD: "damage rolls with that weapon")', () => {
    const duelist = sheet([equipped('Longsword')], { featuresAndTraits: ['Fighting Style: Dueling'] });
    expect(deriveAll(duelist).map((r) => r.damageRoll)).toEqual(['1d8+5', '4']);
    const monk = sheet([equipped('Shortsword')], { stats: scores(10, 16), classes: [{ name: 'Monk', level: 5 }], featuresAndTraits: ['Fighting Style: Dueling'] });
    expect(deriveAll(monk).map((r) => r.damageRoll)).toEqual(['1d6+5', '1d6+3']);
  });

  it('Dueling adds nothing to the weapon a spell gives (Spiritual Weapon), and still adds to the one held', () => {
    const duelist = sheet([equipped('Longsword')], { featuresAndTraits: ['Fighting Style: Dueling'] });
    const rows = deriveAll(duelist, [srdSpellEffect('Spiritual Weapon')!]);
    expect(rows.find((r) => r.name === 'Spiritual Weapon')!.damageRoll).toBe('1d8');
    expect(rows.find((r) => r.name === 'Longsword')!.damageRoll).toBe('1d8+5');
  });

  it('a feature\'s critical range is on the weapon\'s row, not on a spell\'s attack', () => {
    const rows = deriveAll(sheet([equipped('Longsword')], { featuresAndTraits: ['Improved Critical'] }), [srdSpellEffect('Spiritual Weapon')!]);
    expect(rows.find((r) => r.name === 'Longsword')!.critRange).toMatchObject({ min: 19 });
    expect(rows.find((r) => r.name === 'Spiritual Weapon')!.critRange).toBeUndefined();
  });

  describe('Martial Arts', () => {
    const monkSheet = (level: number, inventory: unknown[] = [], extra: Record<string, unknown> = {}) =>
      ({ level, proficiencyBonus: 3, stats: scores(10, 16), classes: [{ name: 'Monk', level }], inventory, ...extra });

    it('the die follows the Monk table at levels 1, 5, 11 and 17, and the better ability counts', () => {
      expect([1, 4, 5, 10, 11, 16, 17, 20].map((l) => deriveAll(monkSheet(l))[0].damageRoll)).toEqual(['1d4+3', '1d4+3', '1d6+3', '1d6+3', '1d8+3', '1d8+3', '1d10+3', '1d10+3']);
      expect(deriveAll(monkSheet(5, [], { stats: scores(18, 10) }))[0]).toMatchObject({ ability: 'str', damageRoll: '1d6+4' });
      expect(deriveAll(monkSheet(5)).map((r) => r.name)).toEqual(['Unarmed Strike']);
    });

    it('monk weapons: the better ability, and the die where it is higher than the weapon\'s own', () => {
      const rows = deriveAll(monkSheet(11, [equipped('Quarterstaff'), equipped('Shortsword'), equipped('Longsword'), equipped('Greatclub'), equipped('Light Crossbow')]));
      const by = Object.fromEntries(rows.map((r) => [r.name, r]));
      // Quarterstaff 1d6 (versatile 1d8) and shortsword 1d6 rise to the 1d8; the quarterstaff's two-handed die stays 1d8.
      expect(by.Quarterstaff).toMatchObject({ ability: 'dex', damageRoll: '1d8+3' });
      expect(by.Quarterstaff.additionalDamage?.[0].damageRoll).toBe('1d8+3');
      expect(by.Shortsword).toMatchObject({ ability: 'dex', damageRoll: '1d8+3' });
      expect(by.Shortsword.dieFrom).toBe('Martial Arts (d8)');
      expect(by.Longsword.dieFrom).toBeUndefined();
      // Not monk weapons: martial, two-handed, ranged.
      expect(by.Longsword).toMatchObject({ ability: 'str', damageRoll: '1d8' });
      expect(by.Greatclub).toMatchObject({ ability: 'str', damageRoll: '1d8' });
      expect(by['Light Crossbow']).toMatchObject({ ability: 'dex', damageRoll: '1d8+3' });
    });

    it('a weapon\'s own higher die stays: a level 1 monk with a shortsword rolls 1d6', () => {
      expect(deriveAll(monkSheet(1, [equipped('Shortsword')]))[0]).toMatchObject({ damageRoll: '1d6+3' });
      expect(deriveAll(monkSheet(1, [equipped('Shortsword')]))[0].dieFrom).toBeUndefined();
    });

    it('not with body armor or a shield: the plain unarmed strike and plain weapons', () => {
      const armored = monkSheet(11, [equipped('Quarterstaff'), equipped('Chain Mail')]);
      const rows = deriveAll(armored);
      expect(rows.find((r) => r.name === 'Unarmed Strike')).toMatchObject({ ability: 'str', damageRoll: '1', derivedFrom: { feature: 'Unarmed Strike' } });
      expect(rows.find((r) => r.name === 'Quarterstaff')).toMatchObject({ ability: 'str', damageRoll: '1d6' });
      const shielded = monkSheet(11, [equipped('Shield')]);
      expect(deriveAll(shielded)[0]).toMatchObject({ damageRoll: '1', derivedFrom: { feature: 'Unarmed Strike' } });
    });
  });

  describe('a feature attack of its own', () => {
    // A neutral feature with a chosen ability, a die by level, reach and properties.
    const fangs: Effect[] = [{
      name: 'Fangs', source: { kind: 'feature', name: 'Fangs' },
      modifiers: [{ kind: 'attack', attack: { name: 'Bite', abilities: ['str', 'dex'], die: { count: 1, sides: { class: 'fighter', steps: [{ level: 1, value: 6 }, { level: 5, value: 8 }] } }, damageType: 'piercing', range: 10, properties: ['reach'] } }],
    }];
    const fighter = (level: number) => sheet([], { level, classes: [{ name: 'Fighter', level }], stats: scores(8, 14) });
    it('the row reads like a weapon row: best ability, die by level, type, reach, properties', () => {
      expect(deriveAll(fighter(4), fangs)[0]).toMatchObject({ name: 'Bite', source: 'feature', ability: 'dex', attackBonus: 5, damageRoll: '1d6+2', damageType: 'piercing', range: 10, properties: ['reach'], derivedFrom: { feature: 'Fangs' } });
      expect(deriveAll(fighter(5), fangs)[0].damageRoll).toBe('1d8+2');
      expect(manualAttackRow(deriveAll(fighter(5), fangs)[0])).toMatchObject({ name: 'Bite', properties: ['reach'], derivedFrom: { feature: 'Fangs' }, mode: 'manual' });
    });
    it('a die of one side is a flat number, by level too', () => {
      const touch: Effect[] = [{ name: 'Touch', source: { kind: 'feature', name: 'Touch' }, modifiers: [{ kind: 'attack', attack: { name: 'Touch', abilities: ['str'], die: { count: 1, sides: 1 }, damageType: 'necrotic' } }] }];
      expect(deriveAll(sheet([], { stats: scores(16, 10) }), touch)[0]).toMatchObject({ name: 'Touch', attackBonus: 6, damageRoll: '4' });
    });
    it('a feature the sheet stores with its own effects gives the same row, properties and condition kept', () => {
      const stored = (inventory: unknown[] = []) => ({ ...fighter(4), inventory, featuresAndTraits: [{ name: 'Fangs', effects: fangs.map((e) => ({ ...e, modifiers: e.modifiers.map((m) => (m.kind === 'attack' ? { ...m, attack: { ...m.attack, when: ['noShield'] } } : m)) })) }] });
      expect(deriveAll(stored())[0]).toMatchObject({ name: 'Bite', properties: ['reach'], range: 10, derivedFrom: { feature: 'Fangs' } });
      expect(deriveAll(stored([equipped('Shield')])).map((r) => r.name)).not.toContain('Bite');
    });

    it('a condition that does not hold gives no row', () => {
      const bare: Effect[] = [{ ...fangs[0], modifiers: fangs[0].modifiers.map((m) => (m.kind === 'attack' ? { ...m, attack: { ...m.attack, when: ['noBodyArmor' as const] } } : m)) }];
      expect(deriveAll(fighter(4), bare)[0].name).toBe('Bite');
      expect(deriveAll({ ...fighter(4), inventory: [equipped('Chain Mail')] }, bare).map((r) => r.name)).not.toContain('Bite');
    });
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
      expect(off.damage.terms).toEqual([expect.objectContaining({ label: 'Strength', amount: -1 }), expect.objectContaining({ label: 'Magic weapon', amount: 1 })]);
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

    it('the weapon in the other hand counts its own proficiency, not the main one\'s', () => {
      const rows = (skilled: string) => deriveAll(sheet([equipped('Shortsword'), equipped('Dagger')]), undefined, undefined, (row) => row.name === skilled).filter((r) => r.derivedFrom.inventoryIndex !== undefined).map((r) => [r.name, r.proficient, r.attackBonus]);
      expect(rows('Shortsword')).toEqual([['Shortsword', true, 6], ['Dagger', false, 3], ['Dagger (Off-hand)', false, 3]]);
      expect(rows('Dagger')).toEqual([['Shortsword', false, 3], ['Dagger', true, 6], ['Dagger (Off-hand)', true, 6]]);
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
    expect(deriveAttacks(null, mods).map((r) => r.name)).toEqual(['Unarmed Strike']);
    expect(deriveAttacks({ inventory: 'x', attacks: 3 }, mods).map((r) => r.name)).toEqual(['Unarmed Strike']);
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

describe('a carried flask', () => {
  const stats = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: a === 'dexterity' ? 16 : 10 }]));
  const sheet = (over: object = {}) => ({ stats, proficiencyBonus: 3, inventory: [{ name: 'Acid (vial)', quantity: 2 }, { name: 'Holy Water' }, { name: "Alchemist\u2019s Fire (flask)", quantity: 1 }, { name: 'Lamp Oil (flask)' }, { name: 'Acid (vial)' }], ...over });
  const flasks = (data: object, mods: SourcedModifier[] = []) => deriveAttacks(data, mods).filter((a) => a.name !== 'Unarmed Strike');

  it('is an attack with Dexterity alone at 20 feet, equipped or not; its damage has no modifier', () => {
    expect(flasks(sheet()).map((a) => [a.name, a.attackBonus, a.damageRoll, a.damageType, a.range, a.proficient, a.derivedFrom.inventoryIndex])).toEqual([
      ['Acid (vial)', 3, '2d6', 'acid', 20, false, 0], ['Holy Water', 3, '2d6', 'radiant', 20, false, 1], ['Alchemist\u2019s Fire (flask)', 3, '', '', 20, false, 2], ['Lamp Oil (flask)', 3, '', '', 20, false, 3],
    ]);
  });

  it('takes a bonus to every attack roll, none of ranged weapons, no damage bonus and no rider', () => {
    const bonus = (target: string): SourcedModifier => ({ source: { kind: 'feature', name: target }, effectName: target, modifier: { kind: 'bonus', target: target as 'attack.all', amount: 2 } });
    const skilled: SourcedModifier = { effectName: 'Test Brawl', source: { kind: 'feature', name: 'Test Brawl' }, modifier: { kind: 'proficiency', what: 'weapon', key: 'improvised', level: 'proficient' } };
    expect(flasks(sheet(), [skilled]).slice(0, 2).map((a) => [a.attackBonus, a.proficient])).toEqual([[6, true], [6, true]]);
    const [acid] = flasks(sheet(), [bonus('attack.all'), bonus('attack.ranged'), bonus('damage.all')]);
    expect([acid.attackBonus, acid.damageRoll, acid.riders, acid.attacksPerAction]).toEqual([5, '2d6', [], undefined]);
  });

  it('is none once it is used up, or where a stored attack row stands for it, and the server reads the same', () => {
    expect(flasks(sheet({ inventory: [{ name: 'Acid (vial)', quantity: 0 }, { name: 'Acid of Another Kind' }] }))).toEqual([]);
    expect(carriedFlask(sheet({ inventory: [{ name: 'Acid (vial)', quantity: 0 }] }), 'Acid (vial)')).toEqual({ flask: 'acid', index: null });
    expect(carriedFlask(sheet(), 'acid (vial)')).toEqual({ flask: 'acid', index: 0 });
    const stored = sheet({ attacks: [{ name: 'Acid (vial)', attackBonus: 1 }, { name: 'Splash', attackBonus: 1, derivedFrom: { inventoryIndex: 1 } }] });
    expect(flasks(stored).map((a) => a.derivedFrom.inventoryIndex)).toEqual([2, 3]);
    expect([carriedFlask(stored, 'Acid (vial)'), carriedFlask(stored, 'Holy Water'), carriedFlask(stored, 'Longsword')]).toEqual([null, null, null]);
  });
});

describe('an equipped net', () => {
  const nets = (row: object, proficient = true) => deriveAttacks({ stats: { dexterity: { score: 14 } }, proficiencyBonus: 3, inventory: [{ name: 'Net', ...row }] }, [], undefined, { proficient: () => proficient }).filter((a) => a.name !== 'Unarmed Strike');

  it('is an attack with no damage, thrown 5/15', () => {
    expect(nets({ equipped: true }).map((a) => [a.name, a.attackBonus, a.damageRoll, a.damageType, a.range, a.properties])).toEqual([['Net', 5, '', '', 15, ['special', 'thrown', 'range 5/15']]]);
    expect(nets({ equipped: true }, false)[0]!.attackBonus).toBe(2);
  });

  it('is one attack for a character with two: its row says no count', () => {
    const two: SourcedModifier = { source: { kind: 'feature', name: 'Extra Attack' }, effectName: 'Extra Attack', modifier: { kind: 'attackCount', count: 2 } };
    const rows = deriveAttacks({ stats: { dexterity: { score: 14 } }, proficiencyBonus: 3, inventory: [{ name: 'Net', equipped: true }, { name: 'Longbow', equipped: true }] }, [two]);
    expect(rows.map((a) => [a.name, a.attacksPerAction?.count])).toEqual(expect.arrayContaining([['Longbow', 2], ['Net', undefined]]));
  });

  it('is none while it lies in the pack', () => {
    expect(nets({ equipped: false })).toEqual([]);
  });
});
