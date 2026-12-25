// Added for Mistwarden on 2026-12-18 (table rules: the encumbrance variant on the speed and on d20 rolls).
import { fifthEditionOtherSpeeds, fifthEditionSpeed, rollModeFor } from '../fifthEdition';

const sheet = (more: Record<string, unknown> = {}) => ({ baseSpeed: 30, speedMode: 'computed', ...more });

describe('speed with a load', () => {
  it('takes the load off the worked-out speed and names it in the breakdown', () => {
    expect(fifthEditionSpeed(sheet()).value).toBe(30);
    const light = fifthEditionSpeed(sheet(), undefined, undefined, { feet: 10 });
    expect(light.value).toBe(20);
    expect(light.computed?.terms.map((t) => `${t.label} ${t.amount}`)).toEqual(['Base 30', 'Encumbered -10']);
    const heavy = fifthEditionSpeed(sheet(), undefined, undefined, { feet: 20 });
    expect(heavy.value).toBe(10);
    expect(heavy.computed?.terms.at(-1)).toMatchObject({ label: 'Heavily encumbered', amount: -20 });
  });

  it('stops at 0, counts exhaustion after the load, and leaves a typed speed alone', () => {
    expect(fifthEditionSpeed(sheet({ baseSpeed: 10 }), undefined, undefined, { feet: 20 }).value).toBe(0);
    expect(fifthEditionSpeed(sheet({ baseSpeed: 40 }), '2014-levels', undefined, { feet: 10 }).value).toBe(30);
    expect(fifthEditionSpeed(sheet({ exhaustionLevel: 2 }), '2014-levels', undefined, { feet: 10 }).value).toBe(10);
    expect(fifthEditionSpeed({ speed: 25, speedMode: 'manual' }, undefined, undefined, { feet: 10 }).value).toBe(25);
  });

  it('takes it off the other speeds the features give, never below 0', () => {
    const wings = [{ source: { kind: 'manual' as const, name: 'Wings' }, effectName: 'Wings', modifier: { kind: 'set' as const, target: 'speed.fly' as const, value: 60 } }];
    expect(fifthEditionOtherSpeeds(sheet(), undefined, wings).map((s) => [s.kind, s.feet])).toEqual([['fly', 60]]);
    expect(fifthEditionOtherSpeeds(sheet(), undefined, wings, { feet: 20 }).map((s) => [s.kind, s.feet])).toEqual([['fly', 40]]);
    expect(fifthEditionOtherSpeeds(sheet(), undefined, wings.map((w) => ({ ...w, modifier: { ...w.modifier, value: 10 } })), { feet: 20 }).map((s) => s.feet)).toEqual([0]);
  });
});

describe('a heavy load on d20 rolls', () => {
  const mode = (input: Parameters<typeof rollModeFor>[0]) => rollModeFor({ heavyLoad: true, ...input });

  it('gives disadvantage on Strength, Dexterity and Constitution checks and saves', () => {
    for (const ability of ['strength', 'dexterity', 'constitution'] as const) {
      for (const kind of ['check', 'save'] as const) {
        const ruled = mode({ kind, ability });
        expect(ruled.mode).toBe('disadvantage');
        expect(ruled.reasons).toContainEqual({ label: 'Heavily encumbered', effect: 'dis' });
      }
    }
  });

  it('gives it to an attack, unless the attack names a mental ability', () => {
    expect(mode({ kind: 'attack' }).mode).toBe('disadvantage');
    expect(mode({ kind: 'attack', ability: 'strength' }).mode).toBe('disadvantage');
    expect(mode({ kind: 'attack', ability: 'wisdom' }).mode).toBe('normal');
  });

  it('leaves the other abilities, the rolls against the creature and a load that is not heavy alone', () => {
    for (const ability of ['intelligence', 'wisdom', 'charisma'] as const) expect(mode({ kind: 'check', ability }).mode).toBe('normal');
    expect(mode({ kind: 'check' }).mode).toBe('normal');
    expect(mode({ kind: 'attackAgainst' }).mode).toBe('normal');
    expect(rollModeFor({ kind: 'check', ability: 'strength' }).mode).toBe('normal');
    expect(rollModeFor({ kind: 'check', ability: 'strength', heavyLoad: false }).mode).toBe('normal');
  });

  it('cancels against an advantage, as any disadvantage does', () => {
    expect(mode({ kind: 'check', ability: 'strength', chosenMode: 'advantage' }).mode).toBe('normal');
  });
});
