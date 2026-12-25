/**
 * utils/afflictions.ts against SRD 5.1 (Diseases, Poisons, Madness), with the
 * expected values written out by hand.
 */

import {
  playerSource,
  AFFLICTIONS, DISEASES, MADNESS, POISONS, afflictionById, afflictionEffect, afterPoisonSave, afterRest, madnessRow, poisonLasts, readStateId,
  saveOwed, startState, stateId, type Disease, type Madness, type Poison,
} from '../afflictions';
import { effectSchema } from '../../validators/effects';

const disease = (id: string) => afflictionById(id) as Disease;
const poison = (id: string) => afflictionById(id) as Poison;
const madness = (id: string) => afflictionById(id) as Madness;

describe('the data', () => {
  it('has the three sample diseases', () => {
    expect(DISEASES.map((d) => [d.name, d.infectionDc, d.incubation, d.longRestSave?.dc ?? null])).toEqual([
      ['Cackle Fever', 10, { count: 1, sides: 4, unit: 'hours' }, 13],
      ['Sewer Plague', 11, { count: 1, sides: 4, unit: 'days' }, 11],
      ['Sight Rot', 15, { count: 1, unit: 'day' }, null],
    ]);
  });

  // name, type, gp, DC, damage, conditions, duration, repeat
  it('has the fourteen sample poisons', () => {
    const line = (p: Poison) => [
      p.name, p.type, p.priceGp, p.dc,
      p.damage ? `${p.damage.average} (${p.damage.count}d${p.damage.sides})${p.damage.half ? ' half' : ''}` : '',
      p.conditions.join('+'),
      p.duration ? ('rounds' in p.duration ? `${p.duration.rounds}` : `${p.duration.hours.count}d${p.duration.hours.sides} hours`) : '',
      p.repeat ? `${p.repeat.at} x${p.repeat.successes}${p.repeat.damage ? ` ${p.repeat.damage.average} (${p.repeat.damage.count}d${p.repeat.damage.sides})` : ''}` : '',
    ];
    expect(POISONS.map(line)).toEqual([
      ["Assassin's Blood", 'ingested', 150, 10, '6 (1d12) half', 'poisoned', '14400', ''],
      ['Burnt Othur Fumes', 'inhaled', 500, 13, '10 (3d6)', '', '', 'turnStart x3 3 (1d6)'],
      ['Crawler Mucus', 'contact', 200, 13, '', 'poisoned+paralyzed', '10', 'turnEnd x1'],
      ['Drow Poison', 'injury', 200, 13, '', 'poisoned', '600', ''],
      ['Essence of Ether', 'inhaled', 300, 15, '', 'poisoned+unconscious', '4800', ''],
      ['Malice', 'inhaled', 250, 15, '', 'poisoned+blinded', '600', ''],
      ['Midnight Tears', 'ingested', 1500, 17, '31 (9d6) half', '', '', ''],
      ['Oil of Taggit', 'contact', 400, 13, '', 'poisoned+unconscious', '14400', ''],
      ['Pale Tincture', 'ingested', 250, 16, '3 (1d6)', 'poisoned', '', 'day x7 3 (1d6)'],
      ['Purple Worm Poison', 'injury', 2000, 19, '42 (12d6) half', '', '', ''],
      ['Serpent Venom', 'injury', 200, 11, '10 (3d6) half', '', '', ''],
      ['Torpor', 'ingested', 600, 15, '', 'poisoned+incapacitated', '4d6 hours', ''],
      ['Truth Serum', 'ingested', 150, 11, '', 'poisoned', '600', ''],
      ['Wyvern Poison', 'injury', 1200, 15, '24 (7d6) half', '', '', ''],
    ]);
    expect(poison('drow-poison').failedByFive).toBe('unconscious');
    expect(POISONS.filter((p) => !poisonLasts(p)).map((p) => p.id)).toEqual(['purple-worm-poison', 'serpent-venom', 'wyvern-poison']);
  });

  it.each(MADNESS.map((m) => [m.name, m] as const))('%s covers the d100 once', (_name, table) => {
    for (let roll = 1; roll <= 100; roll++) expect(table.rows.filter((r) => roll >= r.from && roll <= r.to)).toHaveLength(1);
    expect(madnessRow(table, 101)).toBeUndefined();
  });

  it('has the ranges and conditions of the three madness tables', () => {
    const rows = (id: string) => madness(id).rows.map((r) => `${r.from}-${r.to}${r.conditions ? ` ${r.conditions.join('+')}` : ''}${r.modifiers ? ` x${r.modifiers.length}` : ''}`);
    expect(rows('madness-short')).toEqual(['1-20 paralyzed', '21-30 incapacitated', '31-40 frightened', '41-50', '51-60', '61-70 x1', '71-75', '76-80', '81-90 stunned', '91-100 unconscious']);
    expect(rows('madness-long')).toEqual(['1-10', '11-20 x1', '21-30 x2', '31-40', '41-45', '46-55', '56-65', '66-75 x4', '76-85', '86-90', '91-95', '96-100 unconscious']);
    expect(rows('madness-indefinite')).toEqual(['1-15', '16-25', '26-30', '31-35', '36-45', '46-50', '51-55', '56-70', '71-80', '81-85', '86-95', '96-100']);
    expect(madness('madness-short').lasts).toEqual({ die: 10, times: 1, unit: 'minutes' });
    expect(madness('madness-long').lasts).toEqual({ die: 10, times: 10, unit: 'hours' });
    expect(madness('madness-indefinite').lasts).toBeNull();
  });
});

describe('afterRest', () => {
  it('Cackle Fever lowers its DC by the d6 on a success and recovers at 0', () => {
    const fever = disease('cackle-fever');
    const start = startState(fever);
    expect(start).toEqual({ dc: 13, failures: 0 });
    expect(afterRest(fever, start, 'success', 6).state).toEqual({ dc: 7, failures: 0 });
    expect(afterRest(fever, { dc: 7, failures: 0 }, 'success', 6).state).toEqual({ dc: 1, failures: 0 });
    expect(afterRest(fever, { dc: 1, failures: 0 }, 'success', 1).state).toBeNull();
    expect(afterRest(fever, { dc: 4, failures: 0 }, 'success', 6).state).toBeNull();
  });

  it('Cackle Fever brings madness at the third failure, once', () => {
    const fever = disease('cackle-fever');
    const second = afterRest(fever, { dc: 13, failures: 1 }, 'failure', 1);
    expect(second.state).toEqual({ dc: 13, failures: 2 });
    expect(second.madness).toBeUndefined();
    const third = afterRest(fever, second.state!, 'failure', 1);
    expect(third).toMatchObject({ state: { failures: 3 }, madness: true });
    expect(afterRest(fever, third.state!, 'failure', 1).madness).toBeUndefined();
  });

  it('Sewer Plague moves one exhaustion level and ends below 1', () => {
    const plague = disease('sewer-plague');
    expect(afterRest(plague, { exhaustion: 1 }, 'failure', 1).state).toEqual({ exhaustion: 2 });
    expect(afterRest(plague, { exhaustion: 2 }, 'success', 1).state).toEqual({ exhaustion: 1 });
    expect(afterRest(plague, { exhaustion: 1 }, 'success', 1).state).toBeNull();
    expect(afterRest(plague, { exhaustion: 6 }, 'failure', 1).state).toEqual({ exhaustion: 6 });
  });

  it('Sight Rot worsens by 1 without a save, to -5 and blinded', () => {
    const rot = disease('sight-rot');
    let state = startState(rot);
    expect(saveOwed(rot, state)).toBeNull();
    const seen = [state.penalty];
    for (let rest = 0; rest < 6; rest++) {
      state = afterRest(rot, state, null, 1).state!;
      seen.push(state.penalty);
    }
    expect(seen).toEqual([1, 2, 3, 4, 5, 5, 5]);
    expect(afflictionEffect(rot, { penalty: 4 }).effect.modifiers).toEqual([{ kind: 'bonus', target: 'attack.all', amount: -4 }]);
    expect(afflictionEffect(rot, state).effect.modifiers).toEqual([{ kind: 'bonus', target: 'attack.all', amount: -5 }, { kind: 'condition', condition: 'blinded' }]);
  });

  it('a dose of Eyebright holds Sight Rot for the rest, and the third cures it', () => {
    const rot = disease('sight-rot');
    const one = afterRest(rot, startState(rot), null, 1, true).state!;
    expect(one).toEqual({ penalty: 1, doses: 1 });
    const two = afterRest(rot, one, null, 1, true).state!;
    const cured = afterRest(rot, two, null, 1, true);
    expect(cured.state).toBeNull();
    expect(cured.blinded).toBeUndefined();
    expect(afterRest(rot, { penalty: 5, doses: 2 }, null, 1, true)).toMatchObject({ state: null, blinded: true });
  });

  it('an incubating disease first shows its symptoms, with no save', () => {
    const plague = disease('sewer-plague');
    const state = startState(plague, { incubating: true });
    expect(saveOwed(plague, state)).toBeNull();
    expect(afflictionEffect(plague, state).effect.modifiers).toEqual([]);
    expect(afterRest(plague, state, null, 1).state).toEqual({ exhaustion: 1 });
  });
});

describe('a poison\'s repeated save', () => {
  it('counts successes to the number that ends it', () => {
    const othur = poison('burnt-othur-fumes');
    expect(saveOwed(othur, startState(othur))).toEqual({ ability: 'con', dc: 13 });
    expect(afterPoisonSave(othur, { successes: 1 }, 'failure')).toMatchObject({ state: { successes: 1 }, text: ['Failed save. It takes 3 (1d6) poison damage.'] });
    expect(afterPoisonSave(othur, { successes: 1 }, 'success').state).toEqual({ successes: 2 });
    expect(afterPoisonSave(othur, { successes: 2 }, 'success').state).toBeNull();
    expect(afterPoisonSave(poison('pale-tincture'), { successes: 5 }, 'success').state).toEqual({ successes: 6 });
    expect(afterPoisonSave(poison('crawler-mucus'), { successes: 0 }, 'success').state).toBeNull();
  });
});

describe('the effect', () => {
  it('passes the effect schema in every state, with its state in source.id', () => {
    for (const affliction of AFFLICTIONS) {
      const rolls = affliction.kind === 'madness' ? affliction.rows.map((r) => r.from) : [undefined];
      for (const roll of rolls) {
        const state = startState(affliction, { roll, senseRoll: 1, failedByFive: true });
        const { effect, text } = afflictionEffect(affliction, state);
        expect(effectSchema.safeParse(effect).error?.issues).toBeUndefined();
        expect(effect.source.id!.length).toBeLessThanOrEqual(100);
        expect(readStateId(effect.source.id)).toEqual({ affliction, state });
        expect(text.length).toBeGreaterThan(0);
      }
    }
    const longest = stateId(madness('madness-indefinite'), { roll: 100, dc: 13, failures: 3, exhaustion: 6, penalty: 5, doses: 2, successes: 6, incubating: true, deep: true, sense: 'deafened' });
    expect(longest.length).toBeLessThanOrEqual(100);
    expect(readStateId('a spell')).toBeNull();
  });

  it('gives drow poison its unconsciousness only on a save failed by 5 or more', () => {
    const drow = poison('drow-poison');
    const conditions = (deep: boolean) => afflictionEffect(drow, startState(drow, { failedByFive: deep })).effect.modifiers;
    expect(conditions(false)).toEqual([{ kind: 'condition', condition: 'poisoned' }]);
    expect(conditions(true)).toEqual([{ kind: 'condition', condition: 'poisoned' }, { kind: 'condition', condition: 'unconscious' }]);
  });

  it('decides blinded or deafened on a quarter', () => {
    const long = madness('madness-long');
    expect(startState(long, { roll: 60, senseRoll: 1 }).sense).toBe('blinded');
    for (const senseRoll of [2, 3, 4]) expect(startState(long, { roll: 60, senseRoll }).sense).toBe('deafened');
  });
});

describe('the source a player is sent', () => {
  it('keeps an ordinary id and drops one that holds a state or names tokens', () => {
    expect(playerSource({ kind: 'spell', id: 'spell-1' })).toEqual({ kind: 'spell', id: 'spell-1' });
    for (const id of ['aff:cackle-fever;dc=9', 'named:token-a token-b', 'once:token-a']) expect(playerSource({ kind: 'feature', id })).toEqual({ kind: 'feature' });
  });
});
