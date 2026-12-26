// Added for Mistwarden on 2026-12-12.
/** Magic items' flat bonuses: "+N" in a name or the library's bonus, on attacks and Armor Class, and the SRD items with fixed bonuses. */
import { collectModifiers, collectTriggers, hpMaxBonus, deriveAttacks, magicNameBonus, type LibraryWeapon } from '../effects';
import { CreateItemSchema } from '../../../validators/items';
import { resolveCharacterInitiative } from '../initiative';
import { armorOf, sheetAbilityModifier, sheetAbilityScore, sheetProficiencyBonus, fifthEditionArmorClassBreakdown, fifthEditionSaveBreakdown, fifthEditionSkillBreakdown } from '../fifthEdition';

const scores = { strength: { score: 16 }, dexterity: { score: 14 }, constitution: { score: 10 }, intelligence: { score: 10 }, wisdom: { score: 12 }, charisma: { score: 10 } };
/** Level 5 (+3 proficiency), Strength +3, Dexterity +2. */
const sheet = (inventory: unknown[]) => ({ level: 5, proficiencyBonus: 3, stats: scores, inventory });
const worn = (name: string, more: Record<string, unknown> = {}) => ({ name, equipped: true, ...more });
const chain = { kind: 'heavy', base: 16 };
const shield = { kind: 'shield', base: 2 };
const ac = (inventory: unknown[]) => fifthEditionArmorClassBreakdown(sheet(inventory));

describe('magicNameBonus', () => {
  it.each([
    ['+1 Longsword', 1], ['Longsword +2', 2], ['Longsword, +3', 3], ['+3 Shield', 3], ['  +1 chain mail ', 1],
    ['Longsword', 0], ['Shield', 0], ['Ring of Protection', 0],
    // A family of items, or a "+1" that is not the item's own bonus.
    ['Weapon, +1, +2, or +3', 0], ['Armor, +1, +2, or +3', 0], ['Wand of the War Mage, +1, +2, or +3', 0],
    ['Amulet (+1 any save)', 0], ['Pearl +1 any', 0], ['+1', 0], ['+4 Longsword', 0],
  ])('%s → %i', (name, bonus) => {
    expect(magicNameBonus(name)).toBe(bonus);
  });
});

describe('a magic weapon attack', () => {
  const item: LibraryWeapon = { id: 'lib', kind: 'weapon', subtype: 'Martial Melee Weapons', damage: '1d8 slashing', properties: [], bonus: 2 };
  const derive = (inventory: unknown[], library?: Array<LibraryWeapon | null>) => deriveAttacks(sheet(inventory), collectModifiers({ sheet: sheet(inventory) }), library);

  it("takes the library item's bonus over the name's", () => {
    const [row] = derive([worn('+1 Longsword', { libraryItemId: 'lib' })], [item]);
    expect(row).toMatchObject({ attackBonus: 3 + 3 + 2, damageRoll: '1d8+5' });
    expect(row.toHit.terms).toContainEqual(expect.objectContaining({ label: 'Magic weapon', amount: 2 }));
  });

  it("reads the name's where the library holds none", () => {
    const [row] = derive([worn('+1 Longsword', { libraryItemId: 'lib' })], [{ ...item, bonus: null }]);
    expect(row).toMatchObject({ attackBonus: 7, damageRoll: '1d8+4' });
  });
});

describe('Armor Class of magic armor and shields', () => {
  it('+1 armor: a term of its own after the armor', () => {
    const b = ac([worn('+1 Chain Mail', { armor: chain })]);
    expect(b.terms).toEqual([expect.objectContaining({ label: 'Chain Mail', amount: 16 }), expect.objectContaining({ label: 'Magic armor', amount: 1 })]);
    expect(b.total).toBe(17);
  });

  it('+1 shield', () => {
    const b = ac([worn('Shield, +1', { armor: shield })]);
    expect(b.terms).toEqual([expect.objectContaining({ label: 'Base', amount: 10 }), expect.objectContaining({ label: 'Dexterity', amount: 2 }), expect.objectContaining({ label: 'Shield', amount: 2 }), expect.objectContaining({ label: 'Magic shield', amount: 1 })]);
    expect(b.total).toBe(15);
  });

  it("a row's own acBonus wins: the name's bonus is not counted", () => {
    expect(ac([worn('+1 Shield', { armor: shield, acBonus: 1 })]).total).toBe(10 + 2 + 2 + 1);
  });

  it("a row's own armor bonus (by hand, or from its library item) wins too", () => {
    const b = ac([worn('+2 Chain Mail', { armor: { ...chain, bonus: 1 } })]);
    expect(b.terms).toEqual([expect.objectContaining({ label: 'Chain Mail +2', amount: 17 })]);
  });

  it('counts only worn armor, attuned where it asks', () => {
    expect(ac([{ name: '+1 Chain Mail', armor: chain }]).total).toBe(12);
    expect(ac([worn('+1 Chain Mail', { armor: chain, requiresAttunement: true })]).total).toBe(12);
    expect(ac([worn('+1 Chain Mail', { armor: chain, requiresAttunement: true, attuned: true })]).total).toBe(17);
  });

  it('a row without armor data is the SRD armor its name gives, its "+N" still a term', () => {
    expect(ac([worn('+1 Chain Mail')]).terms).toEqual([expect.objectContaining({ label: 'Chain Mail', amount: 16 }), expect.objectContaining({ label: 'Magic armor', amount: 1 })]);
    expect(ac([worn('+1 Shield')]).total).toBe(10 + 2 + 2 + 1);
    expect(ac([worn('Chain mail')]).total).toBe(16);
    expect(ac([worn('+1 Cloak of Shadows')]).total).toBe(12);
  });

  it("a library armor's bonus comes along as the armor's bonus", () => {
    expect(armorOf({ kind: 'shield', subtype: null, armorClass: '+2', strengthReq: null, bonus: 1 })).toEqual({ kind: 'shield', base: 2, bonus: 1 });
    expect(armorOf({ kind: 'armor', subtype: 'Heavy Armor', armorClass: '16', strengthReq: 13, bonus: null })).toEqual({ kind: 'heavy', base: 16, strengthReq: 13 });
  });
});

describe('SRD magic items with fixed bonuses', () => {
  const attuned = (name: string) => worn(name, { requiresAttunement: true, attuned: true });

  it('Cloak of Protection: +1 AC and +1 to every save', () => {
    const inv = [attuned('Cloak of Protection')];
    expect(ac(inv).terms).toContainEqual(expect.objectContaining({ label: 'Cloak of Protection', amount: 1 }));
    expect(ac(inv).total).toBe(13);
    expect(fifthEditionSaveBreakdown(sheet(inv), 'wisdom').terms).toContainEqual(expect.objectContaining({ label: 'Cloak of Protection', amount: 1 }));
  });

  it('not attuned where it asks: nothing', () => {
    const inv = [worn('Cloak of Protection', { requiresAttunement: true })];
    expect(ac(inv).total).toBe(12);
    expect(fifthEditionSaveBreakdown(sheet(inv), 'wisdom').terms.map((t) => t.label)).not.toContain('Cloak of Protection');
  });

  it('a hand-typed acBonus on the row replaces its AC part only', () => {
    const inv = [worn('Cloak of Protection', { acBonus: 2 })];
    expect(ac(inv).total).toBe(14);
    expect(fifthEditionSaveBreakdown(sheet(inv), 'wisdom').terms).toContainEqual(expect.objectContaining({ label: 'Cloak of Protection', amount: 1 }));
  });

  it('Bracers of Defense: +2 AC with no armor and no shield only', () => {
    expect(ac([attuned('Bracers of Defense')]).total).toBe(14);
    expect(ac([attuned('Bracers of Defense'), worn('Chain Mail', { armor: chain })]).total).toBe(16);
    expect(ac([attuned('Bracers of Defense'), worn('Shield', { armor: shield })]).total).toBe(14);
  });

  it('Stone of Good Luck (Luckstone): +1 to skill checks and saves, by its SRD name', () => {
    const inv = [attuned('Stone of Good Luck (Luckstone)')];
    expect(fifthEditionSaveBreakdown(sheet(inv), 'dexterity').terms).toContainEqual(expect.objectContaining({ label: 'Stone of Good Luck', amount: 1 }));
    expect(fifthEditionSkillBreakdown(sheet(inv), 'perception').terms).toContainEqual(expect.objectContaining({ label: 'Stone of Good Luck', amount: 1 }));
    expect(ac(inv).total).toBe(12);
  });
});

describe('items that set a score', () => {
  const on = (name: string, more: Record<string, unknown> = {}) => worn(name, { requiresAttunement: true, attuned: true, ...more });
  const at = (ability: string, score: number, inventory: unknown[]) => sheetAbilityScore({ ...sheet(inventory), stats: { ...scores, [ability]: { score } } }, ability, score);

  it.each([
    ['Gauntlets of Ogre Power', 'strength', 19], ['Headband of Intellect', 'intelligence', 19], ['Amulet of Health', 'constitution', 19],
    ['Belt of Hill Giant Strength', 'strength', 21], ['Belt of Stone Giant Strength', 'strength', 23], ['Belt of Frost Giant Strength', 'strength', 23],
    ['Belt of Giant Strength (Fire)', 'strength', 25], ['Belt of Giant Strength (cloud giant)', 'strength', 27], ['belt of storm giant strength', 'strength', 29],
  ])('%s: %s %i, only where it is less', (name, ability, value) => {
    expect(at(ability, 12, [on(name)])).toBe(value);
    expect(at(ability, 30, [on(name)])).toBe(30);
  });

  it('does nothing unequipped, unattuned or switched off, and a belt that names no giant gives none', () => {
    const name = 'Gauntlets of Ogre Power';
    for (const row of [on(name, { equipped: false }), on(name, { attuned: false }), on(name, { effectsOff: true }), on('Belt of Giant Strength')]) expect(at('strength', 12, [row])).toBe(12);
  });

  it('the highest of two counts, and a bonus stands on it up to its own limit', () => {
    expect(at('strength', 12, [on('Belt of Hill Giant Strength'), on('Gauntlets of Ogre Power')])).toBe(21);
    expect(at('constitution', 14, [on('Belt of Dwarvenkind')])).toBe(16);
    expect(at('constitution', 19, [on('Belt of Dwarvenkind')])).toBe(20);
    expect(at('constitution', 14, [on('Belt of Dwarvenkind'), on('Amulet of Health')])).toBe(20);
  });

  it('the Amulet of Health counts for the hit points of every level', () => {
    expect(hpMaxBonus({ ...sheet([on('Amulet of Health')]), hp: { maximum: 30 } })).toBe(4 * 5);
  });
});

describe('a row with effects of its own', () => {
  const effect = (modifiers: unknown[], more: Record<string, unknown> = {}) => ({ name: 'Mist', source: { kind: 'feature', name: 'Mist Gauntlets' }, modifiers, ...more });
  const strength = (inventory: unknown[]) => sheetAbilityScore(sheet(inventory), 'strength', 16);

  it('does what they say in place of its SRD entry, by the same rule of use', () => {
    const effects = [effect([{ kind: 'bonus', target: 'score.str', amount: 1 }])];
    expect(strength([worn('Gauntlets of Ogre Power', { effects })])).toBe(17);
    expect(strength([worn('Gauntlets of Ogre Power', { effects: [] })])).toBe(19);
    for (const more of [{ equipped: false }, { requiresAttunement: true }, { effectsOff: true }]) expect(strength([worn('Mist Gauntlets', { effects, ...more })])).toBe(16);
  });

  it('a plain set stands instead of the score, and one that waits for the sheet only where it holds', () => {
    expect(strength([worn('Lead Gloves', { effects: [effect([{ kind: 'set', target: 'score.str', value: 8 }])] })])).toBe(8);
    const bare = [effect([{ kind: 'set', target: 'score.str', value: 20, ifHigher: true, when: ['noBodyArmor'] }])];
    expect(strength([worn('Bare Belt', { effects: bare })])).toBe(20);
    expect(strength([worn('Bare Belt', { effects: bare }), worn('Chain Mail', { armor: chain })])).toBe(16);
  });

  it('is an item\'s, whatever its source says: a form of its own uses none', () => {
    const data = sheet([worn('Mist Gauntlets', { effects: [effect([{ kind: 'bonus', target: 'ac', amount: 1 }])] })]);
    expect(collectModifiers({ sheet: data })).toEqual([expect.objectContaining({ source: { kind: 'item', name: 'Mist Gauntlets' } })]);
    expect(collectModifiers({ sheet: data, mind: 'own' })).toEqual([]);
  });

  it('adds no Armor Class beside a typed bonus', () => {
    const effects = [effect([{ kind: 'bonus', target: 'ac', amount: 2 }])];
    expect(ac([worn('Mist Cloak', { effects })]).total).toBe(14);
    expect(ac([worn('Mist Cloak', { effects, acBonus: 1 })]).total).toBe(13);
  });

  it('its triggers are read before the SRD\'s, and with effectsOff neither', () => {
    const effects = [effect([], { name: 'Sting', trigger: { on: 'hit', action: { prompt: 'It stings' } } })];
    const names = (row: unknown) => collectTriggers({ sheet: sheet([row]) }, 'hit').map((t) => [t.effectName, t.weapon]);
    expect(names(worn('Net'))).toEqual([['Net', 'Net']]);
    expect(names(worn('Net', { effects }))).toEqual([['Sting', 'Net']]);
    expect(names(worn('Net', { effects, effectsOff: true }))).toEqual([]);
  });
});

describe('Ioun Stones', () => {
  const stone = (name: string, more: Record<string, unknown> = {}) => worn(name, { requiresAttunement: true, attuned: true, ...more });

  it.each([
    ['Ioun Stone (Agility)', 'dexterity', 14, 16], ['Ioun Stone of Fortitude', 'constitution', 10, 12], ['ioun stone (insight)', 'wisdom', 12, 14],
    ['Ioun Stone (Intellect)', 'intelligence', 10, 12], ['Ioun Stone of Leadership', 'charisma', 10, 12], ['Ioun Stone (Strength)', 'strength', 16, 18],
  ])('%s raises %s by 2', (name, ability, before, after) => {
    const inv = [stone(name)];
    expect(sheetAbilityModifier(sheet([]), ability)).toBe(Math.floor((before - 10) / 2));
    expect(sheetAbilityModifier(sheet(inv), ability)).toBe(Math.floor((after - 10) / 2));
  });

  it('Agility counts in Armor Class, and stops at 20', () => {
    expect(ac([stone('Ioun Stone (Agility)')]).total).toBe(13);
    const high = (dexterity: number) => ({ ...sheet([stone('Ioun Stone of Agility')]), stats: { ...scores, dexterity: { score: dexterity } } });
    expect(sheetAbilityModifier(high(19), 'dexterity')).toBe(5);
    expect(sheetAbilityModifier(high(22), 'dexterity')).toBe(6);
  });

  it('Protection: +1 AC; Mastery: +1 proficiency bonus', () => {
    expect(ac([stone('Ioun Stone (Protection)')]).total).toBe(13);
    expect(ac([stone('Ioun Stone of Protection')]).total).toBe(13);
    expect(sheetProficiencyBonus(sheet([stone('Ioun Stone (Mastery)')]))).toBe(4);
    expect(fifthEditionSaveBreakdown({ ...sheet([stone('Ioun Stone (Mastery)')]), saves: { wisdom: { proficient: true } } }, 'wisdom').total).toBeGreaterThan(0);
  });

  it('needs to be attuned, and the other variants give no number', () => {
    expect(ac([worn('Ioun Stone (Protection)', { requiresAttunement: true })]).total).toBe(12);
    expect(sheetProficiencyBonus(sheet([worn('Ioun Stone (Mastery)', { requiresAttunement: true })]))).toBe(3);
    expect(ac([stone('Ioun Stone (Absorption)'), stone('Ioun Stone'), stone('Ioun Stone (Sustenance)')]).total).toBe(12);
  });
  it('a sheet without an Ioun Stone reads exactly its stored numbers', () => {
    const plain = sheet([worn('Chain Mail', { armor: chain }), worn('Ring of Protection', { requiresAttunement: true, attuned: true })]);
    expect(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => sheetAbilityModifier(plain, a))).toEqual([3, 2, 0, 0, 1, 0]);
    expect(sheetProficiencyBonus(plain)).toBe(3);
    expect(fifthEditionArmorClassBreakdown(plain).total).toBe(17);
    expect(fifthEditionSaveBreakdown(plain, 'wisdom').total).toBe(1 + 1);
  });
});

describe("an Item Library item's bonus", () => {
  it('is a whole number from -5 to +5, or none', () => {
    const parse = (bonus: unknown) => CreateItemSchema.safeParse({ name: 'Blade', bonus }).success;
    expect([parse(-5), parse(0), parse(5), parse(null), parse(undefined)]).toEqual([true, true, true, true, true]);
    expect([parse(6), parse(-6), parse(1.5), parse('1')]).toEqual([false, false, false, false]);
  });
});

describe('a form and the items worn', () => {
  it('rolls initiative with the form\'s Dexterity, which no item changes', () => {
    const stone = worn('Ioun Stone of Agility');
    const bear = { hp: { form: { current: 5, creature: { statBlock: { abilities: { dex: 10 } } } } } };
    expect(resolveCharacterInitiative('FIFTH_EDITION', sheet([stone]))).toMatchObject({ expression: '1d20+3' });
    expect(resolveCharacterInitiative('FIFTH_EDITION', { ...sheet([stone]), ...bear })).toMatchObject({ expression: '1d20+0' });
  });
});
