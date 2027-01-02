// Added for Mistwarden on 2026-12-18 (table rules).
import fs from 'fs';
import path from 'path';
import {
  automaticSuccess, containerLoads, proficiencyDice, proficiencyDieSides,
  LOAD_SPEED_PENALTY, TABLE_RULE_DEFAULTS, TABLE_RULE_KEYS, carriedWeight, durationWords, heavyLoad, levelUpHpAllowed, levelUpHpDie, levelUpHpWays,
  classMinimums, loadLevel, loadSpeedPenalty, longRestHeals, mayMulticlassInto, restMinutes, restTakes, tableRulesOf,
} from '../tableRules';
import { grantedProficiencyTerms } from '../effects/evaluate';

const root = path.resolve(__dirname, '../../../../..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('tableRules, kept in step', () => {
  it('is the same file on the server and the client, and so is the rules file that reads it', () => {
    expect(read('frontend/src/utils/rules/tableRules.ts')).toBe(read('backend/src/utils/rules/tableRules.ts'));
    expect(read('frontend/src/utils/rules/fifthEdition.ts')).toBe(read('backend/src/utils/rules/fifthEdition.ts'));
  });
});

describe('the table rules, read', () => {
  it('default to the SRD 5.1 rule, and areas to touched squares, whatever is stored or not', () => {
    expect(TABLE_RULE_DEFAULTS).toEqual({ initiativeVariant: 'standard', restVariant: 'normal', longRestHealing: 'full', levelUpHp: 'choose', levelUpTraining: false, freeFeatAtLevel1: false, multiclassMinimums: true, encumbrance: 'simple', unseenKillFeatures: true, playersPushFreely: false, castInForm: false, waterCombat: true, waterFire: true, longCasting: true, longRestLimit: true, healersKitForHitDice: false, hitDiceInFight: false, instantDeath: false, materialComponents: 'off', coinWeight: false, areaHit: 'touch', lineHit: 'centre', wallsStopAreas: true, wallsStopPlayers: true, moralePrompts: false, autoSuccess: false, proficiencyDie: false, skillOtherAbility: true, containerCapacity: false, climbOnto: false, disarm: false, markFoe: false, overrun: false, shoveAside: false, cleave: false, lastingInjuries: false, shockPrompts: false, fortuneDice: false, crowdAttacks: false, firearms: false, rearAdvantage: false, potionMixing: false, scrollMishaps: false, chaseSprintLimit: true, chaseSprintSave: false, chaseComplications: 'turn', chaseExhaustionRest: 'short', chaseOpportunityAttacks: false });
    for (const stored of [undefined, null, {}, [], 'x', { exhaustion: '2024-stacking', equipCostWeapon: 'bonus' }]) expect(tableRulesOf(stored)).toEqual(TABLE_RULE_DEFAULTS);
  });

  it('take each stored choice, and count one that is no choice as left out', () => {
    expect(tableRulesOf({ initiativeVariant: 'side', restVariant: 'gritty', longRestHealing: 'slow', levelUpHp: 'rerollOnes', levelUpTraining: true, freeFeatAtLevel1: true, multiclassMinimums: false, encumbrance: 'variant', unseenKillFeatures: false, playersPushFreely: true, castInForm: true, waterCombat: false, waterFire: false, longCasting: false, longRestLimit: false, healersKitForHitDice: true, hitDiceInFight: true, instantDeath: true, materialComponents: 'costly', coinWeight: true, areaHit: 'centre', lineHit: 'quarter', wallsStopAreas: false, wallsStopPlayers: false, moralePrompts: true, autoSuccess: true, proficiencyDie: true, skillOtherAbility: false, containerCapacity: true, climbOnto: true, disarm: true, markFoe: true, overrun: true, shoveAside: true, cleave: true, lastingInjuries: true, shockPrompts: true, fortuneDice: true, crowdAttacks: true, firearms: true, rearAdvantage: true, potionMixing: true, scrollMishaps: true, chaseSprintLimit: false, chaseSprintSave: true, chaseComplications: 'round', chaseExhaustionRest: 'long', chaseOpportunityAttacks: true }))
      .toEqual({ initiativeVariant: 'side', restVariant: 'gritty', longRestHealing: 'slow', levelUpHp: 'rerollOnes', levelUpTraining: true, freeFeatAtLevel1: true, multiclassMinimums: false, encumbrance: 'variant', unseenKillFeatures: false, playersPushFreely: true, castInForm: true, waterCombat: false, waterFire: false, longCasting: false, longRestLimit: false, healersKitForHitDice: true, hitDiceInFight: true, instantDeath: true, materialComponents: 'costly', coinWeight: true, areaHit: 'centre', lineHit: 'quarter', wallsStopAreas: false, wallsStopPlayers: false, moralePrompts: true, autoSuccess: true, proficiencyDie: true, skillOtherAbility: false, containerCapacity: true, climbOnto: true, disarm: true, markFoe: true, overrun: true, shoveAside: true, cleave: true, lastingInjuries: true, shockPrompts: true, fortuneDice: true, crowdAttacks: true, firearms: true, rearAdvantage: true, potionMixing: true, scrollMishaps: true, chaseSprintLimit: false, chaseSprintSave: true, chaseComplications: 'round', chaseExhaustionRest: 'long', chaseOpportunityAttacks: true });
    expect(tableRulesOf({ restVariant: 'epic' }).restVariant).toBe('epic');
    // `none` was the first name of slow natural healing: it still reads.
    expect(tableRulesOf({ longRestHealing: 'none' }).longRestHealing).toBe('slow');
    expect(tableRulesOf({ initiativeVariant: 'slow', restVariant: 'long', longRestHealing: 1, levelUpHp: null, levelUpTraining: 'yes', freeFeatAtLevel1: 'yes', multiclassMinimums: 0, encumbrance: 'off', unseenKillFeatures: 'no', playersPushFreely: 1, castInForm: 'yes', waterCombat: 'no', waterFire: 0, longCasting: 'off', longRestLimit: 1, healersKitForHitDice: 1, hitDiceInFight: 'yes', instantDeath: 'yes', materialComponents: 'some', coinWeight: 1, areaHit: 'corner', lineHit: 'half', wallsStopAreas: 'no', wallsStopPlayers: 1, moralePrompts: 'yes', chaseSprintLimit: 'no', chaseSprintSave: 1, chaseComplications: 'often', chaseExhaustionRest: 'none', chaseOpportunityAttacks: 'yes' })).toEqual(TABLE_RULE_DEFAULTS);
  });

  it('name exactly their keys', () => {
    expect([...TABLE_RULE_KEYS].sort()).toEqual(['areaHit', 'autoSuccess', 'castInForm', 'chaseComplications', 'chaseExhaustionRest', 'chaseOpportunityAttacks', 'chaseSprintLimit', 'chaseSprintSave', 'cleave', 'climbOnto', 'coinWeight', 'containerCapacity', 'crowdAttacks', 'disarm', 'encumbrance', 'firearms', 'fortuneDice', 'freeFeatAtLevel1', 'healersKitForHitDice', 'hitDiceInFight', 'initiativeVariant', 'instantDeath', 'lastingInjuries', 'levelUpHp', 'levelUpTraining', 'lineHit', 'longCasting', 'longRestHealing', 'longRestLimit', 'markFoe', 'materialComponents', 'moralePrompts', 'multiclassMinimums', 'overrun', 'playersPushFreely', 'potionMixing', 'proficiencyDie', 'rearAdvantage', 'restVariant', 'scrollMishaps', 'shockPrompts', 'shoveAside', 'skillOtherAbility', 'unseenKillFeatures', 'wallsStopAreas', 'wallsStopPlayers', 'waterCombat', 'waterFire'].sort());
  });
});

describe('rest variant', () => {
  it('is an hour and eight hours normally, eight hours and seven days gritty, five minutes and an hour epic', () => {
    expect([restMinutes('normal', 'short'), restMinutes('normal', 'long')]).toEqual([60, 480]);
    expect([restMinutes('gritty', 'short'), restMinutes('gritty', 'long')]).toEqual([480, 10080]);
    expect([restMinutes('epic', 'short'), restMinutes('epic', 'long')]).toEqual([5, 60]);
  });

  it('says it in words for the rest dialog and the time control', () => {
    expect([5, 60, 480, 10080, 1440, 90].map(durationWords)).toEqual(['5 minutes', '1 hour', '8 hours', '7 days', '1 day', '90 minutes']);
    expect(restTakes('normal', 'short')).toBe('It takes 1 hour.');
    expect(restTakes('gritty', 'long')).toBe('It takes 7 days.');
    expect(restTakes('epic', 'short')).toBe('It takes 5 minutes.');
  });
});

describe('healing on a long rest', () => {
  it('heals only under the SRD rule', () => {
    expect(longRestHeals('full')).toBe(true);
    expect(longRestHeals('slow')).toBe(false);
  });
});

describe('hit points on level-up', () => {
  it('opens the average and the roll as each rule has it', () => {
    expect(levelUpHpWays('choose')).toEqual({ average: true, roll: true });
    expect(levelUpHpWays('average')).toEqual({ average: true, roll: false });
    expect(levelUpHpWays('roll')).toEqual({ average: false, roll: true });
    expect(levelUpHpWays('rerollOnes')).toEqual({ average: false, roll: true });
  });

  it('judges a recorded level-up by them', () => {
    expect([levelUpHpAllowed('choose', 'average'), levelUpHpAllowed('choose', 'roll')]).toEqual([true, true]);
    expect([levelUpHpAllowed('average', 'average'), levelUpHpAllowed('average', 'roll')]).toEqual([true, false]);
    expect([levelUpHpAllowed('roll', 'average'), levelUpHpAllowed('roll', 'roll')]).toEqual([false, true]);
    expect([levelUpHpAllowed('rerollOnes', 'average'), levelUpHpAllowed('rerollOnes', 'roll')]).toEqual([false, true]);
    expect(levelUpHpAllowed('choose', 'something')).toBe(false);
  });

  it('rolls a 1 once more only where the rule says so, and the second roll stands', () => {
    const seq = (...rolls: number[]) => { const left = [...rolls]; return () => left.shift()!; };
    expect(levelUpHpDie('rerollOnes', 8, seq(1, 5))).toBe(5);
    expect(levelUpHpDie('rerollOnes', 8, seq(1, 1))).toBe(1);
    expect(levelUpHpDie('rerollOnes', 8, seq(4))).toBe(4);
    expect(levelUpHpDie('roll', 8, seq(1))).toBe(1);
    expect(levelUpHpDie('choose', 8, seq(1))).toBe(1);
  });
});

describe('multiclass minimums', () => {
  const scores = (s: Record<string, number>) => (a: string) => s[a] ?? 10;
  it('ask 13 in the new class and in every class held, under the SRD rule', () => {
    const on = { multiclassMinimums: true };
    expect(mayMulticlassInto(on, 'Wizard', ['Fighter'], scores({ intelligence: 13, strength: 13 }))).toBe(true);
    expect(mayMulticlassInto(on, 'Wizard', ['Fighter'], scores({ intelligence: 12, strength: 15 }))).toBe(false);
    expect(mayMulticlassInto(on, 'Wizard', ['Fighter'], scores({ intelligence: 15, strength: 8, dexterity: 8 }))).toBe(false);
    expect(mayMulticlassInto(on, 'Monk', ['Rogue'], scores({ dexterity: 14, wisdom: 12 }))).toBe(false);
    expect(mayMulticlassInto(on, 'Fighter', ['Rogue'], scores({ strength: 8, dexterity: 14 }))).toBe(true);
  });

  it('ask nothing of a class the SRD does not list, or when the table ignores them', () => {
    expect(mayMulticlassInto({ multiclassMinimums: true }, 'Artificer', ['Fighter'], scores({ strength: 14 }))).toBe(true);
    expect(mayMulticlassInto({ multiclassMinimums: false }, 'Wizard', ['Fighter'], scores({}))).toBe(true);
  });

  it('come from the class row where it states them, the SRD table being the fallback', () => {
    const own = classMinimums([
      { name: 'Test Tinker', progression: { multiclass: { minimums: { all: ['intelligence'], any: ['strength', 'dexterity'], score: 15 } } } },
      { name: 'Wizard', progression: { multiclass: { minimums: {} } } },
      // The first row of a name counts, also where it states nothing.
      { name: 'Rogue', progression: {} },
      { name: 'rogue', progression: { multiclass: { minimums: { all: ['wisdom'] } } } },
    ]);
    const may = (into: string, held: string, s: Record<string, number>) => mayMulticlassInto({ multiclassMinimums: true }, into, [held], scores(s), own);
    expect(may('Test Tinker', 'Fighter', { intelligence: 15, dexterity: 15 })).toBe(true);
    expect(may('Test Tinker', 'Fighter', { intelligence: 14, dexterity: 15 })).toBe(false);
    expect(may('Test Tinker', 'Fighter', { intelligence: 15, dexterity: 14 })).toBe(false);
    // The row's own `{}` asks nothing of a wizard; the fighter beside it still needs 13.
    expect(may('Wizard', 'Fighter', { intelligence: 8, strength: 13 })).toBe(true);
    expect(may('Wizard', 'Fighter', { intelligence: 8, strength: 12, dexterity: 12 })).toBe(false);
    expect(may('Rogue', 'Fighter', { dexterity: 13, wisdom: 8 })).toBe(true);
  });
});

describe('encumbrance', () => {
  const pack = (weight: number) => [{ name: 'Pack', weight, quantity: 1 }];

  it('adds up weight times quantity, an item with no weight counting nothing and one with no quantity one', () => {
    expect(carriedWeight([{ weight: 2, quantity: 3 }, { weight: 5 }, { quantity: 9 }, null, { weight: -4 }])).toBe(11);
    expect(carriedWeight(undefined)).toBe(0);
  });

  it('is light up to 5 times Strength, encumbered over it, heavy over 10 times', () => {
    expect(['light', 'light', 'encumbered', 'encumbered', 'heavy'].every((level, i) => loadLevel([50, 80, 81, 160, 161][i], 16) === level)).toBe(true);
    expect(loadLevel(500, 0)).toBe('light');
  });

  it('takes 10 feet off the speed when encumbered and 20 when heavy, under the variant only', () => {
    const variant = { encumbrance: 'variant' as const };
    expect(loadSpeedPenalty(variant, true, pack(81), 16)).toBe(10);
    expect(loadSpeedPenalty(variant, true, pack(161), 16)).toBe(20);
    expect(loadSpeedPenalty(variant, true, pack(40), 16)).toBe(0);
    expect(LOAD_SPEED_PENALTY).toEqual({ light: 0, encumbered: 10, heavy: 20 });
    // The SRD's simple rule, and a campaign that tracks no weight: nothing.
    expect(loadSpeedPenalty({ encumbrance: 'simple' }, true, pack(400), 16)).toBe(0);
    expect(loadSpeedPenalty(variant, false, pack(400), 16)).toBe(0);
  });

  it('gives disadvantage only when heavily encumbered under the variant', () => {
    expect(heavyLoad({ encumbrance: 'variant' }, true, pack(161), 16)).toBe(true);
    expect(heavyLoad({ encumbrance: 'variant' }, true, pack(100), 16)).toBe(false);
    expect(heavyLoad({ encumbrance: 'simple' }, true, pack(400), 16)).toBe(false);
    expect(heavyLoad({ encumbrance: 'variant' }, false, pack(400), 16)).toBe(false);
  });
});

describe('the weight of coins', () => {
  const purse = { cp: 100, sp: 100, ep: 100, gp: 150, pp: 50 };
  it('is a pound for fifty of any metal, and nothing where the rule is off or there are none', () => {
    expect(carriedWeight([{ weight: 5 }], { coinWeight: true }, purse)).toBe(15);
    expect(carriedWeight(undefined, { coinWeight: true }, purse)).toBe(10);
    expect(carriedWeight([{ weight: 5 }], { coinWeight: false }, purse)).toBe(5);
    expect(carriedWeight([{ weight: 5 }], {}, purse)).toBe(5);
    for (const none of [undefined, null, [], 'x', { gp: -50 }, { gp: 'many' }]) expect(carriedWeight([], { coinWeight: true }, none)).toBe(0);
  });

  it('counts in the load, and not where the campaign tracks no weight', () => {
    const rules = { encumbrance: 'variant' as const, coinWeight: true };
    const [rows, coins] = [[{ weight: 45 }], { gp: 500 }];
    expect([loadSpeedPenalty(rules, true, rows, 10, coins), loadSpeedPenalty({ ...rules, coinWeight: false }, true, rows, 10, coins), loadSpeedPenalty(rules, false, rows, 10, coins)]).toEqual([10, 0, 0]);
    expect([heavyLoad(rules, true, [{ weight: 95 }], 10, coins), heavyLoad({ ...rules, coinWeight: false }, true, [{ weight: 95 }], 10, coins)]).toEqual([true, false]);
  });
});

describe('optional check rules', () => {
  it('are off by default but for the SRD variant of another ability', () => {
    expect(tableRulesOf({})).toMatchObject({ autoSuccess: false, proficiencyDie: false, skillOtherAbility: true, containerCapacity: false });
  });

  it('pass a low DC by the score, or by proficiency', () => {
    const at = (dc: number, extra: object = {}) => automaticSuccess({ dc, score: 18, proficient: false, level: 5, ...extra });
    expect([at(13), at(14)]).toEqual([true, false]);
    expect([at(10, { score: 8, proficient: true }), at(11, { score: 8, proficient: true }), at(15, { score: 8, proficient: true, level: 11 })]).toEqual([true, false, true]);
    expect(at(1, { score: null })).toBe(false);
  });

  it('roll the proficiency bonus as a die, twice for expertise, and leave a half as it is', () => {
    const terms = [{ amount: 3, kind: 'ability' }, { amount: 6, kind: 'expertise' }, { amount: 1, kind: 'proficiency' }];
    expect(proficiencyDice(terms, 3)).toEqual({ dice: '+2d6', removed: 6, terms: [terms[0], { amount: 0, kind: 'expertise', dice: '2d6' }, terms[2]] });
    expect(proficiencyDice(terms, 0)).toEqual({ dice: '', removed: 0, terms });
    expect([1, 2, 6, 7].map(proficiencyDieSides)).toEqual([null, 4, 12, null]);
  });

  it('count a proficiency a feature gives as one, and leave a half a number', () => {
    const sheet = { level: 5, proficiencyBonus: 3 };
    const given = (level: 'half' | 'proficient' | 'expertise', have: 'none' | 'proficient' = 'none') => grantedProficiencyTerms(
      { what: 'save', ability: 'wis' }, have, [{ source: { kind: 'feature', name: 'Gift' }, effectName: 'Gift', modifier: { kind: 'proficiency', what: 'save', key: 'wis', level } }], sheet);
    expect(proficiencyDice(given('proficient'), 3)).toMatchObject({ dice: '+1d6', removed: 3 });
    expect(proficiencyDice(given('expertise'), 3)).toMatchObject({ dice: '+2d6', removed: 6 });
    expect(proficiencyDice(given('expertise', 'proficient'), 3)).toMatchObject({ dice: '+1d6', removed: 3 });
    expect(proficiencyDice(given('half'), 3)).toMatchObject({ dice: '', removed: 0 });
    expect(given('half')[0].granted).toBeUndefined();
  });

  it('weigh what a container holds against what it may', () => {
    const inventory = [{ name: 'Backpack' }, { name: 'Rations', weight: 2, quantity: 20, containedIn: 'Backpack' }, { name: 'Sack' }, { name: 'Rope', weight: 10 }];
    expect(containerLoads(inventory)).toEqual([{ name: 'Backpack', weight: 40, capacity: 30 }]);
  });

  it('count what a container inside another holds, but not a Bag of Holding\'s, and end where two name each other', () => {
    const nested = [{ name: 'Backpack' }, { name: 'Sack', weight: 1, containedIn: 'Backpack' }, { name: 'Iron', weight: 20, containedIn: 'Sack' }];
    expect(containerLoads(nested)).toEqual([{ name: 'Backpack', weight: 21, capacity: 30 }, { name: 'Sack', weight: 20, capacity: 30 }]);
    const magic = [{ name: 'Chest' }, { name: 'Bag of Holding', weight: 15, containedIn: 'Chest' }, { name: 'Iron', weight: 200, containedIn: 'Bag of Holding' }];
    expect(containerLoads(magic).find((l) => l.name === 'Chest')?.weight).toBe(15);
    const round = [{ name: 'Sack', weight: 1, containedIn: 'Pouch' }, { name: 'Pouch', weight: 2, containedIn: 'Sack' }];
    expect(containerLoads(round).map((l) => l.weight)).toEqual([2, 1]);
  });
});
