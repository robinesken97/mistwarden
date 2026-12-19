// Added for Mistwarden on 2026-12-18.
/**
 * The reactions a sheet can take (effects/reactions.ts): SRD 5.1 Shield (a prepared spell with a slot left) and Uncanny
 * Dodge (rogue 5th level), a feature's own reaction, and the `reaction` modifier's schema.
 */

import { reactionEffect, reactionOptions, slotLevelsLeft } from '../effects/reactions';
import { modifierSchema } from '../../../validators/effects';

const slots = (by: Record<number, [number, number]>) => Object.fromEntries(Object.entries(by).map(([level, [total, expended]]) => [level, { total, expended }]));
const wizard = (spell: Record<string, unknown>, slotsBy: Record<number, [number, number]> = { 1: [2, 0], 2: [1, 0] }) => ({
  classes: [{ name: 'Wizard', level: 3 }],
  spellcasting: { slots: slots(slotsBy), spells: [{ name: 'Shield', level: 1, prepared: true, ritual: false, concentration: false, ...spell }] },
});

describe('the modifiers counted', () => {
  const rogue = { classes: [{ name: 'Rogue', level: 5 }] };
  const cloak = { source: { kind: 'item' as const, name: 'Cloak' }, effectName: 'Cloak', modifier: { kind: 'reaction' as const, reaction: { on: 'hit' as const, do: 'halve' as const } } };

  it('reads the given ones instead of the sheet\'s own: a form leaves its items out', () => {
    expect(reactionOptions(rogue, 'hit').map((o) => o.key)).toEqual(['feature:uncanny dodge']);
    expect(reactionOptions(rogue, 'hit', [], [])).toEqual([]);
    expect(reactionOptions(rogue, 'hit', [], [cloak]).map((o) => o.key)).toEqual(['feature:cloak']);
  });
});

describe('a spell taken as a reaction', () => {
  it('offers a prepared Shield with the slot levels left, lowest first', () => {
    expect(reactionOptions(wizard({}), 'hit')).toEqual([
      { key: 'spell:shield', name: 'Shield', source: 'spell', hook: { on: 'hit', do: 'ac', amount: 5, rounds: 1 }, slotLevels: [1, 2] },
    ]);
    expect(reactionOptions(wizard({}, { 1: [2, 2], 2: [1, 0] }), 'hit')[0].slotLevels).toEqual([2]);
  });

  it('offers nothing without a slot, nor a spell a preparing caster has not prepared', () => {
    expect(reactionOptions(wizard({}, { 1: [2, 2] }), 'hit')).toEqual([]);
    expect(reactionOptions(wizard({ prepared: false }), 'hit')).toEqual([]);
    expect(reactionOptions(wizard({ prepared: false, alwaysPrepared: true }), 'hit')).toHaveLength(1);
  });

  it('offers a known spell of a caster who knows its spells, prepared or not', () => {
    const sorcerer = { ...wizard({ prepared: false }), classes: [{ name: 'Sorcerer', level: 3 }] };
    expect(reactionOptions(sorcerer, 'hit').map((o) => o.key)).toEqual(['spell:shield']);
  });

  it('counts pact slots of the level or higher', () => {
    const warlock = { classes: [{ name: 'Warlock', level: 3 }], spellcasting: { pactSlots: { level: 2, total: 2, expended: 1 } } };
    expect(slotLevelsLeft(warlock, 1)).toEqual([2]);
    expect(slotLevelsLeft(warlock, 3)).toEqual([]);
  });

  it('reads a spell the instance maps first, so a mapping without the reaction takes it away', () => {
    const rows = [{ kind: 'spell', owner: '*', name: 'shield', mapping: { effects: [{ name: 'Shield', source: { kind: 'spell' as const, name: 'Shield' }, modifiers: [{ kind: 'bonus' as const, target: 'ac' as const, amount: 5 }] }] } }];
    expect(reactionOptions(wizard({}), 'hit', rows)).toEqual([]);
  });

  it('puts the Armor Class bonus on its holder for one round', () => {
    expect(reactionEffect(reactionOptions(wizard({}), 'hit')[0])).toEqual({
      name: 'Shield', source: { kind: 'spell', name: 'Shield' }, duration: { rounds: 1 }, tone: 'beneficial', modifiers: [{ kind: 'bonus', target: 'ac', amount: 5 }],
    });
  });
});

describe('a feature taken as a reaction', () => {
  const rogue = (level: number) => ({ classes: [{ name: 'Rogue', level }] });

  it('offers Uncanny Dodge from rogue level 5, by the class alone', () => {
    expect(reactionOptions(rogue(5), 'hit')).toEqual([{ key: 'feature:uncanny dodge', name: 'Uncanny Dodge', source: 'feature', hook: { on: 'hit', do: 'halve' } }]);
    expect(reactionOptions(rogue(4), 'hit')).toEqual([]);
    expect(reactionEffect(reactionOptions(rogue(5), 'hit')[0])).toBeNull();
  });

  it("offers a listed feature's own reaction, and a spell's effect kept on the sheet as no feature", () => {
    const own = { name: 'Steel Ward', source: { kind: 'feature', name: 'Steel Ward' }, modifiers: [{ kind: 'reaction', reaction: { on: 'hit', do: 'ac', amount: 2, rounds: 1 } }] };
    const sheet = { classes: [{ name: 'Fighter', level: 3 }], featuresAndTraits: [{ name: 'Steel Ward', effects: [own] }] };
    expect(reactionOptions(sheet, 'hit').map((o) => [o.key, o.source])).toEqual([['feature:steel ward', 'feature']]);
  });

  it('offers both to a creature that has both, each once', () => {
    const both = { ...wizard({}), classes: [{ name: 'Rogue', level: 5 }, { name: 'Wizard', level: 3 }] };
    expect(reactionOptions(both, 'hit').map((o) => o.key)).toEqual(['feature:uncanny dodge', 'spell:shield']);
  });
});

describe('the reaction modifier', () => {
  it('is accepted for a bonus to AC or halved damage, and refused otherwise', () => {
    expect(modifierSchema.safeParse({ kind: 'reaction', reaction: { on: 'hit', do: 'ac', amount: 5, rounds: 1 } }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'reaction', reaction: { on: 'hit', do: 'halve' } }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'reaction', reaction: { on: 'hit', do: 'ac', amount: 50, rounds: 1 } }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'reaction', reaction: { on: 'damaged', do: 'halve' } }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'reaction', reaction: { on: 'hit', do: 'halve', extra: 1 } }).success).toBe(false);
  });
});
