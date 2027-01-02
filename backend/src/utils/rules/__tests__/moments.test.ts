// Added for Mistwarden on 2027-01-01.
/** Which triggers a moment sets off (effects/moments.ts), and what a sheet may store of them (validators/effects.ts). */
import { momentTriggers, poisonClash, type MomentFacts, type SpellFacts } from '../effects/moments';
import type { Effect, Trigger } from '../effects/model';
import { effectSchema } from '../../../validators/effects';

const source = { kind: 'feature' as const, name: 'Test Feature' };
const sets = (trigger: Trigger, facts: MomentFacts): boolean => momentTriggers([{ source, effectName: 'Test Feature', trigger }], facts).length === 1;
const stores = (trigger: unknown): boolean => effectSchema.safeParse({ name: 'Test Feature', source, modifiers: [], trigger }).success;

describe('a spell', () => {
  const flare: SpellFacts = { level: 2, school: 'Evocation', lists: ['Wizard', 'Cleric'] };
  it.each<[Trigger['spell'], boolean]>([
    [undefined, true], [{}, true], [{ least: 2, most: 2 }, true], [{ least: 3 }, false], [{ most: 1 }, false],
    [{ schools: ['abjuration', 'evocation'] }, true], [{ schools: ['abjuration'] }, false], [{ list: 'cleric' }, true], [{ list: 'Druid' }, false], [{ least: 1, schools: ['evocation'], list: 'Druid' }, false],
  ])('%j', (spell, fits) => {
    for (const on of ['castSpell', 'zeroHp'] as const) expect(sets({ on, ...(spell && { spell }), action: { heal: 1 } }, { on, spell: flare })).toBe(fits);
  });

  it('is asked for where there is none, and never at another moment', () => {
    expect(sets({ on: 'zeroHp', spell: {}, action: { heal: 1 } }, { on: 'zeroHp' })).toBe(false);
    expect(sets({ on: 'zeroHp', action: { heal: 1 } }, { on: 'zeroHp' })).toBe(true);
    expect(sets({ on: 'castSpell', action: { heal: 1 } }, { on: 'zeroHp', spell: flare })).toBe(false);
  });
});

it('a use is known by the feature\'s base name, or the action\'s', () => {
  const on = (used: string, names: string[]) => sets({ on: 'used', used, action: { heal: 1 } }, { on: 'used', used: names });
  expect([on('Second Wind', ['Second Wind']), on('breath weapon', ['Breath Weapon (Fire)']), on('dash', ['dash'])]).toEqual([true, true, true]);
  expect([on('Second Wind', ['Action Surge']), on('dash', ['dodge'])]).toEqual([false, false]);
});

it('a death counts within its feet, 5 where none are named, and a foe\'s alone where it says so', () => {
  const on = (trigger: Partial<Trigger>, away: number, foe = true) => sets({ on: 'diesNear', action: { heal: 1 }, ...trigger }, { on: 'diesNear', away, foe });
  expect([on({}, 5), on({ feet: 30 }, 30), on({ feet: 30, foe: true }, 10), on({ feet: 30 }, 10, false)]).toEqual([true, true, true, true]);
  expect([on({}, 10), on({ feet: 30 }, 35), on({ feet: 30, foe: true }, 10, false)]).toEqual([false, false, false]);
});

it('a poison goes with the one creature a hit delivers it to, and says so where it is asked for another', () => {
  const save = { ability: 'con' as const, dc: 11 };
  const poisoned: Trigger['action'] = { modifiers: [{ kind: 'condition', condition: 'poisoned' }] };
  const said = (trigger: Trigger) => {
    const { error } = effectSchema.safeParse({ name: 'Test Feature', source, modifiers: [], trigger });
    expect(error?.issues.map((i) => i.message) ?? []).toEqual(poisonClash(trigger) ? expect.arrayContaining([poisonClash(trigger)]) : []);
    return poisonClash(trigger);
  };
  for (const more of [{ coats: { pieces: 1 } }, { uses: 1 }]) expect(said({ on: 'hit', save, second: 5, action: poisoned, ...more })).toBe('A poison is gone from the weapon with the hit that delivers it, so it reaches no second creature');
  expect(said({ on: 'hit', save, second: 5, failedBy5: 'unconscious', action: poisoned })).toBe('What a save failed by 5 adds is for the creature hit alone, so it does not go with a second one');
  expect(said({ on: 'castSpell', save, foesWithin: 10, failedBy5: 'unconscious', action: poisoned })).toBe('A poison, and what a save failed by 5 adds, follow a hit and no other moment');
  expect([said({ on: 'hit', save, failedBy5: 'unconscious', coats: { pieces: 1 }, action: poisoned }), said({ on: 'hit', save, second: 5, action: poisoned })]).toEqual([null, null]);
});

describe('what may be stored', () => {
  it('a trigger comes back as it was sent', () => {
    const effect: Effect = { name: 'Test Feature', source, modifiers: [], trigger: { on: 'castSpell', spell: { least: 1, most: 5, schools: ['evocation'], list: 'Cleric' }, foesWithin: 10, save: { ability: 'dex', dc: 'sourceSpellDC', half: true }, action: { damage: { count: 1, sides: 6 }, type: 'fire' } } };
    expect(effectSchema.parse(effect)).toEqual(effect);
  });
  it('once a turn goes with damage too, where no attack rolls it', () => {
    expect(stores({ on: 'castSpell', oncePerTurn: true, ownTurn: true, foesWithin: 10, action: { damage: 2, type: 'fire' } })).toBe(true);
    expect(stores({ on: 'hit', oncePerTurn: true, action: { damage: 2, type: 'fire' } })).toBe(false);
  });
  it.each([
    { on: 'hit', spell: {}, action: { heal: 1 } }, { on: 'hit', foesWithin: 10, action: { push: 5 } }, { on: 'castSpell', foesWithin: 10, action: { heal: 1 } }, { on: 'castSpell', action: { push: 10 } },
    { on: 'used', action: { heal: 1 } }, { on: 'castSpell', used: 'Rage', action: { heal: 1 } },
    { on: 'zeroHp', feet: 10, action: { heal: 1 } }, { on: 'castSpell', foe: true, action: { heal: 1 } },
    { on: 'castSpell', runUp: 20, action: { heal: 1 } }, { on: 'passes', action: { push: 5 } }, { on: 'passes', foesWithin: 10, action: { damage: 1, type: 'fire' } },
    { on: 'castSpell', second: 5, action: { damage: 1, type: 'fire' } }, { on: 'hit', second: 5, action: { heal: 1 } },
    // An injury poison is of a weapon's hit, and of the one creature hit.
    { on: 'castSpell', save: { ability: 'con', dc: 11 }, failedBy5: 'unconscious', action: { modifiers: [{ kind: 'condition', condition: 'poisoned' }] } }, { on: 'hit', second: 5, uses: 1, save: { ability: 'con', dc: 11 }, action: { damage: 1, type: 'poison' } },
    { on: 'castSpell', critical: true, action: { heal: 1 } }, { on: 'diesNear', melee: true, action: { heal: 1 } },
    { on: 'castSpell', spell: { least: 12 }, action: { heal: 1 } }, { on: 'castSpell', spell: { schools: ['cookery'] }, action: { heal: 1 } },
  ])('refused: %j', (trigger) => { expect(stores(trigger)).toBe(false); });
});
