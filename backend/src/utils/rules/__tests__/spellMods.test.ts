// Added for Mistwarden on 2026-12-13.
/**
 * Spell modifiers (effects/spellMods.ts): Empowered Evocation, Elemental
 * Affinity, Disciple of Life, Blessed Healer and Supreme Healing as the SRD 5.1
 * words them, read from the sheet's listed features.
 */
import { sheetModifiers } from '../effects/evaluate';
import { addFlat, draconicAncestryType, maximizeDice, maximizesHealing, spellHealTerms, spellTermText, withSpellDamageMods } from '../effects/spellMods';
import { critExpression } from '../effects/attacks';
import { leastDamageDie } from '../effects/res';
import { rollDice } from '../../dice-parser';
import { effectSchema } from '../../../validators/effects';
import { SRD_FEATURES } from '../effects/srdFeatures';

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (features: string[], extra: Record<string, unknown> = {}) => ({
  race: 'Human', level: 17, proficiencyBonus: 6, classes: [{ name: 'Wizard', level: 17 }],
  stats: { strength: stat(8), dexterity: stat(14), constitution: stat(14), intelligence: stat(20), wisdom: stat(16), charisma: stat(18) },
  featuresAndTraits: features.map((name) => ({ name })),
  ...extra,
});
const fireball = { level: 3, school: 'Evocation', classes: ['Wizard', 'Sorcerer'] };

describe('Empowered Evocation', () => {
  const data = sheet(['Empowered Evocation']);
  const mods = sheetModifiers(data);
  const parts = [{ expression: '8d6', type: 'fire' }, { expression: '1d4', type: 'cold' }];

  it('adds the Intelligence modifier to the first damage roll of a wizard evocation spell, and says so', () => {
    const out = withSpellDamageMods(parts, data, mods, fireball);
    expect(out.map((p) => p.expression)).toEqual(['8d6+5', '1d4']);
    expect(out[0].terms).toEqual([expect.objectContaining({ label: 'Empowered Evocation', amount: 5 })]);
    expect(spellTermText(out[0].terms[0])).toBe('Empowered Evocation +5');
  });
  it.each([
    ['another school', { ...fireball, school: 'Conjuration' }],
    ['a spell not on the wizard list', { ...fireball, classes: ['Sorcerer'] }],
    ['a spell that does not say what it is', { level: 3 }],
  ])('leaves %s as it is', (_name, cast) => {
    expect(withSpellDamageMods(parts, data, mods, cast).map((p) => p.expression)).toEqual(['8d6', '1d4']);
  });
  it('counts a cantrip, and folds into a flat part already there', () => {
    expect(withSpellDamageMods([{ expression: '1d10', type: 'fire' }], data, mods, { ...fireball, level: 0 })[0].expression).toBe('1d10+5');
    expect(addFlat('2d4+1', 3)).toBe('2d4+4');
    expect(addFlat('8d6+1d4', 5)).toBe('8d6+1d4+5');
    expect(addFlat('2d4+3', -3)).toBe('2d4');
  });
  it('does nothing for a sheet that does not list the feature', () => {
    const plain = sheet([]);
    expect(withSpellDamageMods(parts, plain, sheetModifiers(plain), fireball)[0].expression).toBe('8d6');
  });
});

describe('a spell\'s damage a feature empowers while it is switched on', () => {
  const effect = (name: string, mod: object) => effectSchema.parse({ name, source: { kind: 'feature', name }, state: { key: 'surge', duration: { rounds: 1 } }, modifiers: [{ kind: 'spellMod', when: ['state:surge'], mod }] });
  const most = effect('Test Fury', { do: 'maximize', on: 'damage', types: ['lightning', 'thunder'] });
  const force = effect('Test Surge', { do: 'damage', amount: { class: 'wizard', steps: [{ level: 6, value: 3 }, { level: 17, value: 8 }] }, list: 'Wizard', as: 'force', once: true });
  const data = { ...sheet(['Empowered Evocation']), featuresAndTraits: [{ name: 'Empowered Evocation' }, { name: 'Test Fury', effects: [most] }, { name: 'Test Surge', effects: [force] }] };
  const on = { ...data, activeEffects: [{ name: 'Test Fury' }] };
  const bolt = [{ expression: '8d6', type: 'lightning' }];

  it('counts its dice of the named types at their highest, after what others add, and says what they are worth', () => {
    const [part] = withSpellDamageMods(bolt, on, sheetModifiers(on), { ...fireball, classes: [], class: 'Sorcerer' });
    expect(part).toMatchObject({ expression: '48', terms: [{ label: 'Test Fury', amount: 48 }] });
    expect(withSpellDamageMods(bolt, on, sheetModifiers(on), fireball)[0]).toMatchObject({ expression: '48+5', terms: [{ label: 'Empowered Evocation', amount: 5 }, { label: 'Test Fury', amount: 48 }] });
    expect(withSpellDamageMods([{ expression: '8d6', type: 'fire' }], on, sheetModifiers(on), fireball)[0].expression).toBe('8d6+5');
    expect(maximizesHealing(sheetModifiers(on))).toBeUndefined();
  });
  it('leaves an attack its dice, which a critical hit doubles, and the server counts each at its highest', () => {
    const [part] = withSpellDamageMods([{ expression: '3d8', type: 'lightning' }], on, sheetModifiers(on), { ...fireball, class: 'Sorcerer', attack: true });
    expect(part).toMatchObject({ expression: '3d8', terms: [] });
    const least = leastDamageDie(sheetModifiers(on), 'lightning');
    expect(least?.reason).toBe('Test Fury');
    expect(rollDice(critExpression(part.expression), () => 0, undefined, () => least).total).toBe(48);
    expect([leastDamageDie(sheetModifiers(on), 'fire'), leastDamageDie(sheetModifiers(data), 'lightning')]).toEqual([null, null]);
  });
  it('adds damage of another type as a part of its own, to one roll of the cast', () => {
    expect(withSpellDamageMods(bolt, on, sheetModifiers(on), fireball)[1]).toMatchObject({ expression: '8', type: 'force', added: true, terms: [{ label: 'Test Surge', amount: 8 }] });
    expect(withSpellDamageMods(bolt, on, sheetModifiers(on), fireball, true)).toHaveLength(1);
    expect(withSpellDamageMods([], on, sheetModifiers(on), fireball)).toEqual([]);
    expect(withSpellDamageMods(bolt, on, sheetModifiers(on), { ...fireball, class: 'Sorcerer' })).toHaveLength(1);
  });
  it('is nothing while it is off, and names its types', () => {
    expect(withSpellDamageMods(bolt, data, sheetModifiers(data), fireball)).toEqual([expect.objectContaining({ expression: '8d6+5' })]);
    const parse = (mod: object) => effectSchema.safeParse({ ...most, modifiers: [{ kind: 'spellMod', mod }] }).success;
    expect([{ do: 'maximize', on: 'damage' }, { do: 'maximize', on: 'healing', types: ['fire'] }, { do: 'maximize', on: 'damage', types: ['fire'], atZeroHp: true }].map(parse)).toEqual([false, false, false]);
  });
});

describe('a character with two casting classes', () => {
  const data = sheet(['Empowered Evocation', 'Elemental Affinity (Fire)', 'Dragon Ancestor'], { classes: [{ name: 'Wizard', level: 10 }, { name: 'Sorcerer', level: 6 }] });
  const cast = (over: object) => withSpellDamageMods([{ expression: '8d6', type: 'fire' }], data, sheetModifiers(data), { ...fireball, ...over })[0].terms.map((t) => t.label);
  it('a feature for a class\'s spells counts for that class alone, by the spell\'s lists where its class is unclear, one that names no class for every spell', () => {
    expect(cast({ class: 'Wizard' })).toEqual(['Empowered Evocation', 'Elemental Affinity']);
    expect(cast({ class: 'Sorcerer' })).toEqual(['Elemental Affinity']);
    expect(cast({})).toEqual(['Empowered Evocation', 'Elemental Affinity']);
  });
});

describe('Elemental Affinity', () => {
  const cast = { level: 3, school: 'Evocation', classes: ['Sorcerer'] };
  const parts = [{ expression: '8d6', type: 'fire' }, { expression: '1d8', type: 'cold' }];
  const draconic = (ancestor: string) => sheet(['Elemental Affinity', ancestor], { classes: [{ name: 'Sorcerer', level: 6 }] });

  it('reads the ancestry from a listed feature and adds the Charisma modifier to the roll of that type', () => {
    const data = draconic('Dragon Ancestor (Silver)');
    expect(draconicAncestryType(data)).toBe('cold');
    const out = withSpellDamageMods(parts, data, sheetModifiers(data), cast);
    expect(out.map((p) => p.expression)).toEqual(['8d6', '1d8+4']);
    expect(out[1].terms).toEqual([expect.objectContaining({ label: 'Elemental Affinity', amount: 4 })]);
  });
  it('reads a damage type as well as a colour, and counts nothing for a spell of another type', () => {
    const data = draconic('Elemental Affinity (Fire)');
    expect(withSpellDamageMods([{ expression: '1d6', type: 'cold' }], data, sheetModifiers(data), cast)[0].expression).toBe('1d6');
    expect(withSpellDamageMods(parts, data, sheetModifiers(data), cast)[0].expression).toBe('8d6+4');
  });
  it('counts nothing where the sheet names no ancestry', () => {
    const data = sheet(['Elemental Affinity']);
    expect(draconicAncestryType(data)).toBeUndefined();
    expect(withSpellDamageMods(parts, data, sheetModifiers(data), cast).every((p) => p.terms.length === 0)).toBe(true);
  });
  it('stacks with Empowered Evocation on separate rolls where the types differ', () => {
    const data = sheet(['Empowered Evocation', 'Elemental Affinity (Cold)', 'Dragon Ancestor']);
    const out = withSpellDamageMods(parts, data, sheetModifiers(data), { ...cast, classes: ['Wizard'] });
    expect(out.map((p) => p.expression)).toEqual(['8d6+5', '1d8+4']);
  });
});

describe('healing spells', () => {
  const data = sheet(['Disciple of Life', 'Blessed Healer', 'Supreme Healing'], { classes: [{ name: 'Cleric', level: 17 }] });
  const mods = sheetModifiers(data);
  it('Disciple of Life: 2 + the spell level to the creature healed; Blessed Healer: the same to the caster', () => {
    expect(spellHealTerms(mods, { level: 3 }, 'target')).toEqual([expect.objectContaining({ label: 'Disciple of Life', amount: 5 })]);
    expect(spellHealTerms(mods, { level: 1 }, 'caster')).toEqual([expect.objectContaining({ label: 'Blessed Healer', amount: 3 })]);
  });
  it('a spell below 1st level adds nothing', () => {
    expect(spellHealTerms(mods, { level: 0 }, 'target')).toEqual([]);
  });
  it('Supreme Healing puts every die at its highest', () => {
    expect(maximizesHealing(mods)).toBe('Supreme Healing');
    expect(maximizeDice('2d8+3')).toBe('16+3');
    expect(maximizeDice('1d4')).toBe('4');
    expect(maximizesHealing(sheetModifiers(sheet([])))).toBeUndefined();
  });
});

describe('the SRD rows', () => {
  it.each([
    'subclass:school of evocation:empowered evocation', 'subclass:draconic bloodline:elemental affinity',
    'subclass:life domain:disciple of life', 'subclass:life domain:blessed healer', 'subclass:life domain:supreme healing',
  ])('%s is a valid effect', (key) => {
    for (const effect of SRD_FEATURES[key].effects!) expect(effectSchema.safeParse(effect).success).toBe(true);
  });
  it('the validator refuses a spell modifier it does not know', () => {
    const effect = { name: 'X', source: { kind: 'manual', name: 'X' }, modifiers: [{ kind: 'spellMod', mod: { do: 'damage', amount: 1, extra: true } }] };
    expect(effectSchema.safeParse(effect).success).toBe(false);
    expect(effectSchema.safeParse({ ...effect, modifiers: [{ kind: 'spellMod', mod: { do: 'heal', flat: 2, to: 'target' } }] }).success).toBe(true);
  });
});
