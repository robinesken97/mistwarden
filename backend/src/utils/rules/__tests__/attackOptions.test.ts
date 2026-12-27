// Added for Mistwarden on 2026-12-14.
/**
 * Attack options and notes (effects/attacks.ts attackOptions, attackNotes): a switch offered on the weapon attacks it
 * fits, what it does to the roll and the damage while on, and Reckless Attack's effect. The two feat-like options are
 * given as a feature entry's own effects under invented names, as an instance's mapping would give them.
 */
import {
  attackDamage, attackNotes, attackOptions, collectModifiers, critExpression, deriveAttacks, mappedEntry, optionRider, recklessEffect, RECKLESS, type Effect, type FeatureMapping, type Modifier,
} from '../effects';
import { modifierSchema } from '../../../validators/effects';
import { featureMappingSchema } from '../../../validators/featureMappings';

const scores = { strength: { score: 16 }, dexterity: { score: 18 }, constitution: { score: 14 }, intelligence: { score: 10 }, wisdom: { score: 10 }, charisma: { score: 10 } };
const own = (name: string, ...modifiers: Modifier[]): { name: string; effects: Effect[] } => ({ name, effects: [{ name, source: { kind: 'feature', name }, modifiers }] });
const HEAVY = own('Heavy Swing', { kind: 'attackOption', on: 'heavyMelee', toHit: -5, damage: 10, proficient: true }, { kind: 'attackNote', on: 'melee', text: 'Bonus action: one melee weapon attack', after: 'critOrKill' });
const AIMED = own('Aimed Shot', { kind: 'attackOption', on: 'ranged', toHit: -5, damage: 10, proficient: true }, { kind: 'attackNote', on: 'ranged', text: 'No disadvantage at long range, half and three-quarters cover ignored' });
const WEAPONS = ['Greatsword', 'Longbow', 'Dagger', 'Rapier', 'Longsword', 'Handaxe'].map((name) => ({ name, equipped: true }));

const sheet = (features: unknown[], classes = [{ name: 'Fighter', level: 5 }]) => ({
  level: 5, proficiencyBonus: 3, stats: scores, classes, featuresAndTraits: features, inventory: WEAPONS,
});
const derive = (data: Record<string, unknown>, proficient?: (row: Record<string, unknown>) => boolean) => {
  const mods = collectModifiers({ sheet: data });
  const rows = deriveAttacks(data, mods, undefined, proficient && { proficient });
  return { mods, row: (name: string) => rows.find((r) => r.name === name)! };
};
const offered = (data: Record<string, unknown>, proficient?: (row: Record<string, unknown>) => boolean) => {
  const { mods, row } = derive(data, proficient);
  return (name: string) => attackOptions(row(name), mods).map((o) => o.name);
};

describe('a heavy melee option (−5 to hit, +10 damage)', () => {
  const on = offered(sheet([HEAVY]));
  it('is offered on a heavy melee weapon only', () => {
    expect(on('Greatsword')).toEqual(['Heavy Swing']);
    // A longbow is heavy, but ranged; a dagger is light, thrown or not.
    expect(on('Longbow')).toEqual([]);
    expect(on('Dagger')).toEqual([]);
    expect(on('Longsword')).toEqual([]);
  });

  it('is not offered on a weapon the holder is not proficient with', () => {
    expect(offered(sheet([HEAVY]), () => false)('Greatsword')).toEqual([]);
  });

  it('is not offered without the feature', () => {
    expect(offered(sheet([]))('Greatsword')).toEqual([]);
  });

  it('takes 5 from the roll and adds 10 to the damage, the 10 never doubled by a critical hit', () => {
    const { mods, row } = derive(sheet([HEAVY]));
    const sword = row('Greatsword');
    const [offer] = attackOptions(sword, mods);
    expect(offer).toEqual({ name: 'Heavy Swing', toHit: -5, damage: 10, reckless: false });
    expect(sword.attackBonus + offer.toHit).toBe(1); // +3 Strength, +3 proficiency, -5
    const withIt = { ...sword, riders: [...sword.riders, optionRider(offer)] };
    expect(attackDamage(sword).expression).toBe('2d6+3');
    expect(attackDamage(withIt).expression).toBe('2d6+3+10');
    expect(attackDamage(withIt, { critical: true }).expression).toBe('4d6+3+10');
    expect(critExpression('10')).toBe('10');
  });

  it('says what real dice must do themselves only to who rolls them, on attacks with its type of damage', () => {
    const { mods, row } = derive(sheet([own('Test Pierce', { kind: 'attackNote', text: 'Once a turn roll one damage die again', on: 'any', damageType: 'piercing', realDice: true })]));
    const said = ['Once a turn roll one damage die again (Test Pierce)'];
    expect(attackNotes(row('Longbow'), mods, false, true).prose).toEqual(said);
    expect(attackNotes(row('Longbow'), mods).prose).toEqual([]);
    expect(attackNotes(row('Greatsword'), mods, false, true).prose).toEqual([]);
  });

  it('says the bonus attack with every melee attack, and alone after a critical hit', () => {
    const { mods, row } = derive(sheet([HEAVY]));
    expect(attackNotes(row('Longsword'), mods)).toEqual({ prose: ['Bonus action: one melee weapon attack after a critical hit or a kill (Heavy Swing)'], afterCrit: [] });
    expect(attackNotes(row('Greatsword'), mods, true)).toEqual({ prose: [], afterCrit: ['Bonus action: one melee weapon attack (Heavy Swing)'] });
    expect(attackNotes(row('Longbow'), mods, true)).toEqual({ prose: [], afterCrit: [] });
  });
});

describe('a ranged option (−5 to hit, +10 damage)', () => {
  const on = offered(sheet([AIMED]));
  it('is offered on a ranged weapon only', () => {
    expect(on('Longbow')).toEqual(['Aimed Shot']);
    expect(on('Greatsword')).toEqual([]);
    // A thrown dagger is worked out as a melee row.
    expect(on('Dagger')).toEqual([]);
  });

  it('says its passive with every ranged attack, never with a melee one', () => {
    const { mods, row } = derive(sheet([AIMED]));
    const passive = ['No disadvantage at long range, half and three-quarters cover ignored (Aimed Shot)'];
    expect(attackNotes(row('Longbow'), mods)).toEqual({ prose: passive, afterCrit: [] });
    expect(attackNotes(row('Longbow'), mods, true)).toEqual({ prose: passive, afterCrit: [] });
    expect(attackNotes(row('Rapier'), mods)).toEqual({ prose: [], afterCrit: [] });
  });
});

describe('Reckless Attack (SRD 5.1, Barbarian 2nd level)', () => {
  const barbarian = (level: number) => sheet([], [{ name: 'Barbarian', level }]);
  it('is offered on a melee attack with Strength from 2nd level', () => {
    const on = offered(barbarian(2));
    expect(on('Greatsword')).toEqual(['Reckless Attack']);
    expect(on('Handaxe')).toEqual(['Reckless Attack']);
    expect(offered(barbarian(1))('Greatsword')).toEqual([]);
  });

  it('is not offered on a ranged attack, nor on a finesse weapon used with Dexterity', () => {
    const on = offered(barbarian(2));
    expect(on('Longbow')).toEqual([]);
    expect(on('Rapier')).toEqual([]); // Dexterity 18 over Strength 16
  });

  it('is offered with no to-hit or damage change, and puts Reckless on its holder', () => {
    const { mods, row } = derive(barbarian(2));
    expect(attackOptions(row('Greatsword'), mods)).toEqual([{ name: 'Reckless Attack', toHit: 0, damage: 0, reckless: true }]);
  });

  it('Reckless: advantage on its attacks and on attacks against it, ending as its next turn starts (one round on its own clock)', () => {
    const effect = recklessEffect('Reckless Attack');
    expect(effect.name).toBe(RECKLESS);
    expect(effect.duration).toEqual({ rounds: 1 });
    expect(effect.modifiers).toEqual([
      { kind: 'roll', on: { kind: 'attack' }, mode: 'adv' },
      { kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv' },
    ]);
  });
});

describe('stored attack rows', () => {
  it('fit by their range and properties; with no ability named they count as Strength', () => {
    const data = sheet([HEAVY, AIMED], [{ name: 'Barbarian', level: 3 }]);
    const mods = collectModifiers({ sheet: data });
    expect(attackOptions({ range: 5, properties: ['heavy', 'two-handed'] }, mods).map((o) => o.name)).toEqual(['Reckless Attack', 'Heavy Swing']);
    expect(attackOptions({ range: 150, properties: ['heavy'] }, mods).map((o) => o.name)).toEqual(['Aimed Shot']);
  });
});

describe('the modifiers as stored', () => {
  it('are accepted with known fields only', () => {
    expect(modifierSchema.safeParse({ kind: 'attackOption', on: 'heavyMelee', toHit: -5, damage: 10, proficient: true }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'attackOption', on: 'strengthMelee', reckless: true }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'attackOption', on: 'thrown' }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'attackOption', on: 'ranged', extra: 1 }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'attackNote', on: 'melee', text: 'A line', after: 'critOrKill' }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'attackNote', on: 'melee', text: '' }).success).toBe(false);
    expect(modifierSchema.parse({ kind: 'attackOption', on: 'any', forgo: true })).toEqual({ kind: 'attackOption', on: 'any', forgo: true });
    const extra = { kind: 'extraAttack', after: 'firstTurn', dice: { count: 1, sides: 8 } };
    expect(modifierSchema.parse(extra)).toEqual(extra);
    expect(modifierSchema.safeParse({ kind: 'extraAttack', after: 'flurry' }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'extraAttack', after: 'miss', attacks: 2 }).success).toBe(false);
  });
});

describe("an instance's mapping", () => {
  // A feat the repository does not name reaches a sheet through the instance's FeatureMapping table, as this one does.
  const mapping: FeatureMapping = { effects: HEAVY.effects };

  it('is accepted with the option and the note', () => {
    expect(featureMappingSchema.safeParse(mapping).success).toBe(true);
  });

  it('writes its effects onto the sheet entry of that name, which then offers the option', () => {
    const entry = mappedEntry({ name: 'Heavy Swing' }, { kind: 'feat', owner: '*' }, [{ kind: 'feat', owner: '*', name: 'heavy swing', mapping }], {});
    expect(entry.effects).toEqual(HEAVY.effects);
    expect(offered(sheet([entry]))('Greatsword')).toEqual(['Heavy Swing']);
  });
});
