// Added for Mistwarden on 2027-01-01.
/** Which triggers a moment sets off (effects/moments.ts), and what a sheet may store of them (validators/effects.ts). */
import { momentTriggers, type MomentFacts, type SpellFacts } from '../effects/moments';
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

describe('what may be stored', () => {
  it('a trigger comes back as it was sent', () => {
    const effect: Effect = { name: 'Test Feature', source, modifiers: [], trigger: { on: 'castSpell', spell: { least: 1, most: 5, schools: ['evocation'], list: 'Cleric' }, foesWithin: 10, save: { ability: 'dex', dc: 'sourceSpellDC', half: true }, action: { damage: { count: 1, sides: 6 }, type: 'fire' } } };
    expect(effectSchema.parse(effect)).toEqual(effect);
  });
  it.each([
    { on: 'hit', spell: {}, action: { heal: 1 } }, { on: 'hit', foesWithin: 10, action: { push: 5 } }, { on: 'castSpell', foesWithin: 10, action: { heal: 1 } }, { on: 'castSpell', action: { push: 10 } },
    { on: 'used', action: { heal: 1 } }, { on: 'castSpell', used: 'Rage', action: { heal: 1 } },
    { on: 'castSpell', spell: { least: 12 }, action: { heal: 1 } }, { on: 'castSpell', spell: { schools: ['cookery'] }, action: { heal: 1 } },
  ])('refused: %j', (trigger) => { expect(stores(trigger)).toBe(false); });
});
