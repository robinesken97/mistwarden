// Added for Mistwarden on 2026-12-13.
/**
 * Temporary hit points an effect gives (effects/tempHp.ts), buffer pools that
 * take damage first (effects/buffers.ts, hitPoints.ts absorbIntoBuffer), and
 * the SRD spells' effects (effects/srdSpells.ts).
 */
import { absorbIntoBuffer, applyHitPointChange, grantTemporaryHitPoints, MAX_TEMPORARY_HIT_POINTS } from '../hitPoints';
import { damageThroughBuffers, hasBuffer } from '../effects/buffers';
import { effectTempHp, givesTempHp, tempHpValue } from '../effects/tempHp';
import { SRD_SPELL_EFFECT_NAMES, srdSpellEffect } from '../effects/srdSpells';
import type { Effect } from '../effects/model';
import { effectSchema } from '../../../validators/effects';

const caster = { classes: [{ name: 'Wizard', level: 6 }], stats: { charisma: { score: 16 }, intelligence: { score: 18 } } };
const gift = (modifiers: Effect['modifiers']): Effect => ({ name: 'Rallying Speech', source: { kind: 'feature', name: 'Rallying Speech' }, modifiers });
const low = (sides: number) => Math.min(sides, 1);
const high = (sides: number) => sides;

describe('effectTempHp', () => {
  it('adds an amount and dice: False Life is 1d4 + 4', () => {
    const falseLife = srdSpellEffect('False Life')!;
    expect(effectTempHp(falseLife, null, low)).toBe(5);
    expect(effectTempHp(falseLife, null, high)).toBe(8);
  });

  it('reads a formula off the sheet it is given: level plus the ability modifier', () => {
    const speech = gift([{ kind: 'tempHp', amount: { sum: [{ class: 'wizard' }, { ability: 'cha' }] } }]);
    expect(effectTempHp(speech, caster, low)).toBe(9);
    expect(effectTempHp(speech, null, low)).toBe(0);
  });

  it('rolls dice whose count is a formula, one die at a time', () => {
    const dice = gift([{ kind: 'tempHp', dice: { count: { class: 'wizard', divideUp: 2 }, sides: 6 } }]);
    const rolled: number[] = [];
    expect(effectTempHp(dice, caster, (sides) => { rolled.push(sides); return 4; })).toBe(12);
    expect(rolled).toEqual([6, 6, 6]);
  });

  it('never gives less than 0', () => {
    expect(effectTempHp(gift([{ kind: 'tempHp', amount: { ability: 'int' } }]), { stats: { intelligence: { score: 3 } } }, low)).toBe(0);
    expect(effectTempHp(gift([{ kind: 'tempHp', amount: 999 }, { kind: 'tempHp', amount: 999 }]), null, low)).toBe(1998);
    // Twenty modifiers of the most a formula gives stay under the cap, which only a hand-edited store could pass.
    expect(effectTempHp(gift(Array.from({ length: 20 }, () => ({ kind: 'tempHp' as const, amount: 999 }))), null, low)).toBeLessThanOrEqual(MAX_TEMPORARY_HIT_POINTS);
  });

  it('knows an effect that gives temporary hit points', () => {
    expect(givesTempHp(gift([{ kind: 'tempHp', amount: 3 }]))).toBe(true);
    expect(givesTempHp(gift([{ kind: 'bonus', target: 'ac', amount: 1 }]))).toBe(false);
  });

  it('reads a hook amount the same way', () => {
    expect(tempHpValue({ ability: 'cha' }, caster, low)).toBe(3);
    expect(tempHpValue({ count: 2, sides: 8 }, null, high)).toBe(16);
  });

  it('never adds to what a creature has: it keeps the higher (grantTemporaryHitPoints)', () => {
    expect(grantTemporaryHitPoints(10, 6, 'FIFTH_EDITION')).toEqual({ keep: 10, take: 6 });
    expect(grantTemporaryHitPoints(0, 6, 'FIFTH_EDITION')).toEqual({ keep: null, take: 6 });
  });
});

const ward = (pool: { max: number; used: number }, extra: Record<string, unknown> = {}) => ({
  name: 'Arcane Ward', pool: { ...pool, recharge: 'long' },
  effects: [{ name: 'Arcane Ward', source: { kind: 'feature', name: 'Arcane Ward' }, modifiers: [{ kind: 'absorb' }] }], ...extra,
});
const sheetWith = (...features: unknown[]) => ({ ...caster, featuresAndTraits: features });
const used = (data: { featuresAndTraits: Array<{ pool?: { used: number } }> }, at = 0) => data.featuresAndTraits[at].pool?.used;

describe('absorbIntoBuffer', () => {
  it('takes what it can and lets the rest through', () => {
    expect(absorbIntoBuffer(5, 8)).toEqual({ absorbed: 5, through: 3 });
    expect(absorbIntoBuffer(9, 4)).toEqual({ absorbed: 4, through: 0 });
    expect(absorbIntoBuffer(0, 4)).toEqual({ absorbed: 0, through: 4 });
  });
});

describe('damageThroughBuffers', () => {
  it('spends the feature pool and passes the rest on', () => {
    const out = damageThroughBuffers(sheetWith(ward({ max: 10, used: 3 })), 9);
    expect(used(out.data as never)).toBe(10);
    expect(out).toMatchObject({ damage: 2, absorbed: 7 });
  });

  it('takes all of a small hit and leaves nothing for hit points', () => {
    const out = damageThroughBuffers(sheetWith(ward({ max: 10, used: 0 })), 4);
    expect(used(out.data as never)).toBe(4);
    expect(out).toMatchObject({ damage: 0, absorbed: 4 });
  });

  it('meets the pools in the order the features are listed', () => {
    const out = damageThroughBuffers(sheetWith(ward({ max: 3, used: 0 }), ward({ max: 5, used: 0 }, { name: 'Second Ward' })), 6);
    expect([used(out.data as never, 0), used(out.data as never, 1)]).toEqual([3, 3]);
    expect(out.damage).toBe(0);
  });

  it('leaves the sheet as it is where no pool takes anything', () => {
    const empty = sheetWith(ward({ max: 4, used: 4 }));
    expect(damageThroughBuffers(empty, 5).data).toBe(empty);
    const plain = sheetWith({ name: 'Ki', pool: { max: 5, used: 0, recharge: 'short' } });
    expect(damageThroughBuffers(plain, 5)).toMatchObject({ data: plain, damage: 5, absorbed: 0 });
  });

  it('ignores a pool whose effect is switched off, and a pool that no effect marks', () => {
    const off = ward({ max: 10, used: 0 });
    off.effects[0] = { ...off.effects[0], off: true } as never;
    expect(hasBuffer(sheetWith(off))).toBe(false);
    expect(hasBuffer(sheetWith({ name: 'Ki', pool: { max: 5, used: 0, recharge: 'short' } }))).toBe(false);
    expect(hasBuffer(sheetWith(ward({ max: 10, used: 0 })))).toBe(true);
    expect(hasBuffer(null)).toBe(false);
  });

  it('follows a class formula for the maximum, as the sheet shows the pool', () => {
    const levelled = ward({ max: 0, used: 0 }, { pool: { max: { class: 'wizard', times: 2 }, used: 11, recharge: 'long' } });
    expect(damageThroughBuffers(sheetWith(levelled), 5)).toMatchObject({ damage: 4, absorbed: 1 });
  });

  it('does not touch what it was given', () => {
    const before = sheetWith(ward({ max: 10, used: 0 }));
    const copy = JSON.parse(JSON.stringify(before));
    damageThroughBuffers(before, 6);
    expect(before).toEqual(copy);
  });

  it('puts the pool before temporary hit points and hit points', () => {
    const { damage } = damageThroughBuffers(sheetWith(ward({ max: 5, used: 0 })), 9);
    expect(applyHitPointChange({ current: 20, max: 30, temp: 2 }, -damage)).toEqual({ current: 18, max: 30, temp: 0 });
  });
});

describe('SRD spell effects', () => {
  it('lists the SRD 5.1 spells with a mechanic the model carries', () => {
    expect([...SRD_SPELL_EFFECT_NAMES].sort()).toEqual([
      'aid', 'bane', 'barkskin', 'beacon of hope',
      'bestow curse (charisma)', 'bestow curse (constitution)', 'bestow curse (dexterity)', 'bestow curse (intelligence)', 'bestow curse (strength)', 'bestow curse (wisdom)',
      'bless', 'blindness/deafness (blinded)', 'blindness/deafness (deafened)', 'blink', 'blur', 'branding smite', 'charm person', 'confusion',
      'contagion (blinding sickness)', 'contagion (filth fever)', 'contagion (flesh rot)', 'contagion (mindfire)', 'contagion (seizure)', 'contagion (slimy doom)', 'darkvision', 'delayed blast fireball', 'divine favor', 'dominate beast', 'dominate monster', 'dominate person',
      "enhance ability (bear's endurance)", "enhance ability (bull's strength)", "enhance ability (cat's grace)", "enhance ability (eagle's splendor)",
      "enhance ability (fox's cunning)", "enhance ability (owl's wisdom)", 'enlarge/reduce (enlarge)', 'enlarge/reduce (reduce)', 'entangle', 'enthrall', 'etherealness',
      'faerie fire', 'false life', 'fear', 'feeblemind', 'fire shield (chill)', 'fire shield (warm)', 'flesh to stone', 'fly', 'foresight', 'gaseous form', 'geas', 'greater invisibility', 'haste', 'heat metal', "heroes' feast", 'heroism',
      'hideous laughter', 'hold monster', 'hold person', 'holy aura', "hunter's mark", 'hypnotic pattern', 'invisibility', 'irresistible dance', 'levitate', 'longstrider', 'mage armor', 'mind blank', 'mislead',
      'pass without trace', 'phantasmal killer', 'power word stun',
      'protection from energy (acid)', 'protection from energy (cold)', 'protection from energy (fire)',
      'protection from energy (lightning)', 'protection from energy (thunder)', 'protection from evil and good', 'protection from poison', 'ray of frost', 'regenerate', 'sanctuary', 'shield', 'shield of faith', 'sleep', 'slow', 'spider climb', 'spiritual weapon', 'stoneskin', 'sunburst', 'time stop', 'true seeing',
      'warding bond', 'water breathing', 'water walk', 'web', 'weird',
    ]);
  });

  it.each(SRD_SPELL_EFFECT_NAMES)('%s passes the effect schema as it is', (name) => {
    const effect = srdSpellEffect(name)!;
    expect(effectSchema.parse(effect)).toEqual(effect);
  });

  it('is a fresh copy, found by any case', () => {
    const a = srdSpellEffect('  HEROISM ')!;
    a.modifiers.length = 0;
    expect(srdSpellEffect('heroism')!.modifiers).toHaveLength(1);
    expect(srdSpellEffect('Armor of Nothing')).toBeUndefined();
  });

  it('gives Heroism its temporary hit points each turn from the spellcasting ability, and immunity to fear', () => {
    const heroism = srdSpellEffect('Heroism')!;
    expect(heroism.concentration).toBe(true);
    expect(heroism.modifiers).toEqual([{ kind: 'conditionImmunity', conditions: ['frightened'] }]);
    expect(heroism.hooks).toEqual([{ at: 'turnStart', of: 'target', action: { tempHp: { ability: 'cha' } } }]);
  });
});
