// Added for Mistwarden on 2026-12-13.
/**
 * What a sheet's features do as the turn passes (effects/turn.ts): SRD 5.1
 * Survivor, Superior Inspiration, Perfect Self, Persistent Rage and the
 * Thief's Reflexes line; the SRD spell effects of Regenerate and Time Stop.
 */

import { combatStartPrompts, rageEndHint, regainAtInitiative, turnStartHealing } from '../effects/turn';
import { srdSpellEffect } from '../effects/srdSpells';
import { modifierSchema } from '../../../validators/effects';

const con = (score: number) => ({ stats: { constitution: { score } } });
const champion = (current: number, maximum = 100, extra: Record<string, unknown> = {}) => ({
  classes: [{ name: 'Fighter', level: 18 }], hp: { current, maximum, temporary: 0 }, ...con(16), // +3
  featuresAndTraits: [{ name: 'Survivor' }], ...extra,
});

describe('Survivor', () => {
  it('heals 5 + Constitution modifier at half hit points or less, and not above half or at 0', () => {
    expect(turnStartHealing(champion(50))).toEqual([{ name: 'Survivor', amount: 8 }]);
    expect(turnStartHealing(champion(1))).toEqual([{ name: 'Survivor', amount: 8 }]);
    expect(turnStartHealing(champion(51))).toEqual([]);
    expect(turnStartHealing(champion(0))).toEqual([]);
  });

  it('reads a form\'s hit points while the character is in one (Wild Shape), as the heal goes to them', () => {
    const shaped = (current: number, form: { current: number; maximum: number }) => champion(current, 100, { hp: { current, maximum: 100, temporary: 0, form } });
    expect(turnStartHealing(shaped(100, { current: 4, maximum: 11 }))).toEqual([{ name: 'Survivor', amount: 8 }]);
    expect(turnStartHealing(shaped(0, { current: 5, maximum: 11 }))).toEqual([{ name: 'Survivor', amount: 8 }]);
    expect(turnStartHealing(shaped(10, { current: 11, maximum: 11 }))).toEqual([]);
  });

  it('is had by listing it, not by the class alone', () => {
    expect(turnStartHealing(champion(10, 100, { featuresAndTraits: [] }))).toEqual([]);
  });
});

describe('a healing with dice as the turn starts', () => {
  const healer = (hook: Record<string, unknown>, current = 90, when?: string[]) => ({ ...con(16), hp: { current, maximum: 100, temporary: 0 }, featuresAndTraits: [{ name: 'Test Vigor', effects: [{ name: 'Test Vigor', source: { kind: 'feature', name: 'Test Vigor' }, modifiers: [{ kind: 'turn', hook: { at: 'turnStart', do: 'heal', ...hook }, ...(when && { when }) }] }] }] });
  const dice = { count: { proficiency: true }, sides: 6 };
  it('gives its dice and its number, above half too unless it asks', () => {
    expect(turnStartHealing(healer({ dice, amount: { ability: 'con' } }))).toEqual([{ name: 'Test Vigor', amount: 3, dice: '2d6' }]);
    expect(turnStartHealing(healer({ dice }))).toEqual([{ name: 'Test Vigor', amount: 0, dice: '2d6' }]);
    expect(turnStartHealing(healer({ dice, atMostHalf: true }))).toEqual([]);
    expect(turnStartHealing(healer({ dice }, 0))).toEqual([]);
  });
  it('waits for a state the table\'s effects put its holder in', () => {
    const on = [{ name: 'Test Stance', source: { kind: 'feature' as const, name: 'Test Stance' }, modifiers: [], inState: { key: 'test-stance' } }];
    expect(turnStartHealing(healer({ dice }, 90, ['state:test-stance']))).toEqual([]);
    expect(turnStartHealing(healer({ dice }, 90, ['state:test-stance']), on)).toHaveLength(1);
  });
  it('is stored with dice, a number or both', () => {
    const ok = (hook: Record<string, unknown>) => modifierSchema.safeParse({ kind: 'turn', hook: { at: 'turnStart', do: 'heal', ...hook }, when: ['state:test'] }).success;
    expect([ok({ dice }), ok({ amount: 3 }), ok({ dice, amount: 3, atMostHalf: true }), ok({})]).toEqual([true, true, true, false]);
  });
});

describe('regain at initiative', () => {
  const bard = (used: number, extra: Record<string, unknown> = {}) => ({
    classes: [{ name: 'Bard', level: 20 }],
    featuresAndTraits: [{ name: 'Bardic Inspiration', uses: { max: 4, used, recharge: 'long' } }], ...extra,
  });
  const monk = (used: number, level = 20) => ({
    classes: [{ name: 'Monk', level }],
    featuresAndTraits: [{ name: 'Ki', pool: { max: { class: 'monk' }, used, recharge: 'short' } }],
  });

  it('Superior Inspiration gives back one use when none is left', () => {
    const { data, regained } = regainAtInitiative(bard(4));
    expect(regained).toEqual([{ name: 'Superior Inspiration', feature: 'Bardic Inspiration', amount: 1 }]);
    expect((data.featuresAndTraits[0] as { uses: { used: number } }).uses.used).toBe(3);
  });

  it('gives nothing while a use is left, or below 20th level', () => {
    const left = bard(3);
    expect(regainAtInitiative(left)).toEqual({ data: left, regained: [] });
    const low = bard(4, { classes: [{ name: 'Bard', level: 19 }] });
    expect(regainAtInitiative(low).regained).toEqual([]);
  });

  it('Perfect Self gives back 4 ki points at 0, never more than were spent', () => {
    const { data, regained } = regainAtInitiative(monk(20));
    expect(regained).toEqual([{ name: 'Perfect Self', feature: 'Ki', amount: 4 }]);
    expect((data.featuresAndTraits[0] as { pool: { used: number } }).pool.used).toBe(16);
    expect(regainAtInitiative(monk(19)).regained).toEqual([]);
    expect(regainAtInitiative(monk(20, 19)).regained).toEqual([]);
  });
});

describe('rage', () => {
  const barbarian = (level: number, raging = true) => ({ classes: [{ name: 'Barbarian', level }], activeEffects: raging ? [{ name: 'Rage' }] : [] });

  it('says at the end of the turn that a rage ends unless it was kept up', () => {
    expect(rageEndHint(barbarian(5))).toMatch(/^ends now unless you attacked a hostile creature or took damage/);
    expect(rageEndHint(barbarian(5, false))).toBeNull();
  });

  it('says nothing with Persistent Rage, from 15th level', () => {
    expect(rageEndHint(barbarian(15))).toBeNull();
    expect(rageEndHint(barbarian(14))).not.toBeNull();
  });
});

describe('Thief\'s Reflexes', () => {
  it('says the second turn where the combat starts', () => {
    const sheet = { classes: [{ name: 'Rogue', level: 17 }], featuresAndTraits: [{ name: "Thief's Reflexes" }] };
    expect(combatStartPrompts(sheet)).toEqual([{ name: "Thief's Reflexes", text: expect.stringContaining('initiative minus 10') }]);
    expect(combatStartPrompts({ classes: [{ name: 'Rogue', level: 17 }] })).toEqual([]);
  });
});

describe('the SRD spell effects', () => {
  it('Regenerate heals 1 hit point at the start of the target\'s turn for an hour', () => {
    expect(srdSpellEffect('Regenerate')).toMatchObject({ duration: { rounds: 600 }, hooks: [{ at: 'turnStart', of: 'target', action: { heal: 1 } }] });
  });

  it('Time Stop only says the extra turns, at the end of the caster\'s turn', () => {
    const effect = srdSpellEffect('Time Stop')!;
    expect(effect.hooks).toEqual([{ at: 'turnEnd', of: 'target', action: { prompt: expect.stringContaining('1d4 + 1 turns in a row') } }]);
  });

  it('Blink goes at the end of a turn and is back at the start of the next, and Delayed Blast Fireball only says its growth', () => {
    expect(srdSpellEffect('Blink')!.hooks).toEqual([{ at: 'turnEnd', of: 'target', action: { blink: 'away' } }, { at: 'turnStart', of: 'target', action: { blink: 'back' } }]);
    expect(srdSpellEffect('Delayed Blast Fireball')).toMatchObject({ concentration: true, hooks: [{ at: 'turnEnd', of: 'source', action: { prompt: expect.stringContaining('1d6') } }] });
  });

  it('a turn modifier passes the effect schema, and an unknown hook does not', () => {
    const turn = { kind: 'turn', hook: { at: 'turnEnd', do: 'rage', persistent: true } };
    expect(modifierSchema.safeParse(turn).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'turn', hook: { at: 'turnEnd', do: 'rage', extra: 1 } }).success).toBe(false);
  });
});
