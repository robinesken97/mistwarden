// Added for Mistwarden on 2026-12-14.
/**
 * What a sheet's features do when its holder reduces a creature to 0 hit
 * points (effects/kill.ts): SRD 5.1 Dark One's Blessing, the `kill` modifier's
 * schema, and the attack notes said after a kill as after a critical hit.
 */

import { killHooks, killTempHp } from '../effects/kill';
import { attackNotes } from '../effects/attacks';
import type { SourcedModifier } from '../effects';
import { modifierSchema } from '../../../validators/effects';

const fiend = (cha: number, level: number, extra: Record<string, unknown> = {}) => ({
  classes: [{ name: 'Warlock', level }], stats: { charisma: { score: cha } },
  featuresAndTraits: [{ name: "Dark One's Blessing" }], ...extra,
});

describe("Dark One's Blessing", () => {
  it('gives Charisma modifier + warlock level on a hostile kill', () => {
    expect(killTempHp(fiend(16, 5), { hostile: true })).toEqual([{ name: "Dark One's Blessing", amount: 8 }]);
    expect(killTempHp(fiend(20, 20), { hostile: true })).toEqual([{ name: "Dark One's Blessing", amount: 25 }]);
  });

  it('gives at least 1', () => {
    expect(killTempHp(fiend(6, 1), { hostile: true })).toEqual([{ name: "Dark One's Blessing", amount: 1 }]);
  });

  it('gives nothing for a creature that was not hostile', () => {
    expect(killTempHp(fiend(16, 5), { hostile: false })).toEqual([]);
  });

  it('is had by listing it, not by the class alone', () => {
    expect(killHooks(fiend(16, 5, { featuresAndTraits: [] }))).toEqual([]);
    expect(killTempHp(fiend(16, 5, { featuresAndTraits: [] }), { hostile: true })).toEqual([]);
  });
});

describe('the kill modifier', () => {
  it('is accepted with a formula, and refused with anything else it does', () => {
    expect(modifierSchema.safeParse({ kind: 'kill', hook: { do: 'tempHp', amount: { sum: [{ ability: 'cha' }, { class: 'warlock' }] }, min: 1, hostile: true } }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'kill', hook: { do: 'tempHp', amount: 5 } }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'kill', hook: { do: 'heal', amount: 5 } }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'kill', hook: { do: 'tempHp', amount: 5, hostile: false } }).success).toBe(false);
  });

  it('acts from a feature entry of its own, as every modifier does', () => {
    const sheet = { classes: [{ name: 'Fighter', level: 3 }], featuresAndTraits: [{ name: 'Homebrew Rite', effects: [{ name: 'Homebrew Rite', source: { kind: 'feature', name: 'Homebrew Rite' }, modifiers: [{ kind: 'kill', hook: { do: 'tempHp', amount: 4 } }] }] }] };
    expect(killTempHp(sheet, { hostile: false })).toEqual([{ name: 'Homebrew Rite', amount: 4 }]);
  });
});

describe('a note said after a critical hit or a kill', () => {
  const mods: SourcedModifier[] = [{ source: { kind: 'feature', name: 'Heavy Swing' }, effectName: 'Heavy Swing', modifier: { kind: 'attackNote', on: 'melee', text: 'Bonus action: one melee weapon attack', after: 'critOrKill' } }];
  const sword = { range: 5, properties: [] };
  it('waits in the attack line until then, and is said once the attack crit or killed', () => {
    expect(attackNotes(sword, mods)).toEqual({ prose: ['Bonus action: one melee weapon attack after a critical hit or a kill (Heavy Swing)'], afterCrit: [] });
    expect(attackNotes(sword, mods, true)).toEqual({ prose: [], afterCrit: ['Bonus action: one melee weapon attack (Heavy Swing)'] });
  });
});
