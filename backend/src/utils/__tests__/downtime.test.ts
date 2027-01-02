// Added for Mistwarden on 2026-12-25.
import type { DowntimePlan } from '../../validators/downtime';
import { downtimeOf, projectsAfter, ventureGain } from '../downtime';
import { DowntimePreviewSchema } from '../../validators/downtime';
import { purseOf, purseWith } from '../rules/dayRules';

const sheet = (more: object = {}) => ({ currency: { cp: 0, sp: 0, ep: 0, gp: 100, pp: 0 }, ...more });
const plan = (activity: DowntimePlan['activity'], more: Partial<DowntimePlan> = {}) => ({ lifestyle: 'modest' as const, activity, ...more });
const costs = (outcome: ReturnType<typeof downtimeOf>) => outcome.costs.map((c) => [c.what, c.cp]);

describe('the days between adventures (SRD 5.1)', () => {
  it('cost the lifestyle, with nothing else done', () => {
    const outcome = downtimeOf(sheet(), 10, plan({ kind: 'none' }));
    expect(costs(outcome)).toEqual([['Modest lifestyle', 1000]]);
    expect(outcome).toMatchObject({ totalCp: 1000, purseCp: 10000, purse: { gp: 90 } });
    expect(outcome.shortCp).toBeUndefined();
  });

  it('say what a purse lacks and leave it as it is', () => {
    expect(downtimeOf(sheet(), 10, plan({ kind: 'none' }, { lifestyle: 'aristocratic' }))).toMatchObject({ totalCp: 10000 });
    expect(downtimeOf(sheet(), 11, plan({ kind: 'none' }, { lifestyle: 'aristocratic' }))).toMatchObject({ shortCp: 1000, purse: { gp: 100 }, costs: [{ atLeast: true }] });
  });

  it('craft: half the value for materials once, a modest lifestyle free, a comfortable one half', () => {
    const armor = { kind: 'crafting' as const, name: 'Chain shirt', valueCp: 5000 };
    const begun = downtimeOf(sheet(), 4, plan(armor));
    expect(costs(begun)).toEqual([['Raw materials', 2500]]);
    expect(begun.project).toEqual({ kind: 'crafting', name: 'Chain shirt', days: 4, of: 10 });
    const later = downtimeOf(sheet({ downtime: { projects: [begun.project] } }), 8, plan({ ...armor, name: 'chain shirt' }, { lifestyle: 'comfortable' }));
    expect(costs(later)).toEqual([['Comfortable lifestyle', 800]]);
    expect(later.project).toMatchObject({ days: 10, done: true });
    expect(later.notes[0]).toBe('Chain shirt is finished after 6 days');
    expect(downtimeOf(sheet(), 5, plan({ ...armor, crafters: 2 })).project).toMatchObject({ of: 5, done: true });
  });

  it('train for 250 days at 1 gp a day, and pay for no day beyond', () => {
    const elvish = { kind: 'training' as const, name: 'Elvish' };
    const first = downtimeOf(sheet(), 30, plan(elvish, { lifestyle: 'wretched' }));
    expect(costs(first)).toEqual([['Instructor', 3000]]);
    expect(first.project).toEqual({ kind: 'training', name: 'Elvish', days: 30, of: 250 });
    const last = downtimeOf(sheet({ downtime: { projects: [{ ...first.project, days: 245 }] } }), 30, plan(elvish, { lifestyle: 'wretched' }));
    expect(costs(last)).toEqual([['Instructor', 500]]);
    expect(last.project).toMatchObject({ done: true });
  });

  describe('with checks the DM sets', () => {
    const checks = [{ skill: 'deception', dc: 15 }, { skill: 'insight', dc: 12 }];
    const gambling = { kind: 'gambling' as const, checks, costCp: 2000, daysNeeded: 5, gainCp: 1550, complication: 20 };

    it('take their cost and their days, and say what is rolled', () => {
      const outcome = downtimeOf(sheet(), 5, plan(gambling));
      expect(costs(outcome)).toEqual([['Modest lifestyle', 500], ['Stake', 2000]]);
      expect(outcome.venture).toEqual({ checks, gainCp: 1550, complication: 20 });
      expect(outcome.notes).toEqual(['Each check passed brings 15 gp 5 sp', 'Checks: Deception DC 15, Insight DC 12', '20% chance of a complication']);
      expect(downtimeOf(sheet(), 4, plan(gambling)).refused).toBe('That takes 5 days');
      expect(downtimeOf(sheet(), 4, plan({ kind: 'researching', checks: [checks[1]], complication: 5 })).venture).toEqual({ checks: [checks[1]], gainCp: 0, complication: 5 });
      expect(downtimeOf(sheet(), 4, plan({ kind: 'researching' })).venture).toBeUndefined();
    });

    it('bring coins for each check passed, a sale its price once for all of them', () => {
      const venture = { checks, gainCp: 1550, complication: 0 };
      expect([0, 1, 2].map((n) => ventureGain(venture, n))).toEqual([0, 1550, 3100]);
      expect([0, 1, 2].map((n) => ventureGain({ ...venture, all: true }, n))).toEqual([0, 0, 1550]);
      expect(purseWith(purseOf({ pp: 1, gp: 2 }), 1557)).toEqual({ cp: 7, sp: 5, ep: 0, gp: 17, pp: 1 });
    });

    it('are refused without a check, with an unknown skill, and a sale without its item', () => {
      const takes = (activity: object) => DowntimePreviewSchema.safeParse({ days: 5, characters: [{ characterId: 'a', lifestyle: 'modest', activity }] }).success;
      expect([gambling, { ...gambling, kind: 'sellingItem', name: 'Ring' }, { kind: 'researching' }].map(takes)).toEqual([true, true, true]);
      expect([{ ...gambling, checks: [] }, { ...gambling, checks: [{ skill: 'luck', dc: 10 }] }, { ...gambling, kind: 'sellingItem' }, { ...gambling, complication: 101 }, { ...gambling, kind: 'piracy' }].map(takes)).toEqual([false, false, false, false, false]);
    });
  });

  it('work for a lifestyle, research, recuperate', () => {
    expect(costs(downtimeOf(sheet(), 5, plan({ kind: 'profession' })))).toEqual([]);
    expect(costs(downtimeOf(sheet(), 5, plan({ kind: 'profession' }, { lifestyle: 'wealthy' })))).toEqual([['Wealthy lifestyle', 2000]]);
    expect(costs(downtimeOf(sheet(), 5, plan({ kind: 'profession', performance: true }, { lifestyle: 'wealthy' })))).toEqual([]);
    expect(costs(downtimeOf(sheet(), 5, plan({ kind: 'researching' })))).toEqual([['Modest lifestyle', 500], ['Research', 500]]);
    expect(downtimeOf(sheet(), 2, plan({ kind: 'recuperating' })).save).toBeUndefined();
    expect(downtimeOf(sheet(), 3, plan({ kind: 'recuperating' })).save).toEqual({ ability: 'con', dc: 15 });
  });

  it('pay hirelings for each day, and a spell at the DM\'s price', () => {
    const outcome = downtimeOf(sheet(), 3, plan({ kind: 'none' }, { hirelings: { skilled: 1, untrained: 2 }, spellService: { level: 2, costCp: 3000 } }));
    expect(outcome.costs).toEqual([
      { what: 'Modest lifestyle', cp: 300 }, { what: '1 skilled hireling', cp: 600, atLeast: true }, { what: '2 untrained hirelings', cp: 120 }, { what: 'Spellcasting service', cp: 3000 },
    ]);
    expect(outcome.notes).toEqual(['A spell of level 2 might cost 10 gp to 50 gp, expensive materials on top']);
  });

  it('keep what is under way, the last one worked on first, and drop what is done', () => {
    const [sword, elvish] = [{ kind: 'crafting' as const, name: 'Sword', days: 1, of: 3 }, { kind: 'training' as const, name: 'Elvish', days: 9, of: 250 }];
    expect(projectsAfter({ projects: [sword, elvish] }, { ...elvish, days: 12 })).toEqual([{ ...elvish, days: 12 }, sword]);
    expect(projectsAfter({ projects: [sword, elvish] }, { ...sword, days: 3, done: true })).toEqual([elvish]);
    expect(projectsAfter({ projects: [sword] }, undefined)).toEqual([sword]);
  });
});

describe('copying spells, magic items and level training', () => {
  const copy = { kind: 'copying' as const, name: 'Fireball', level: 3, school: 'evocation' as const };

  it('copies a spell for 50 gp and 2 hours a level, halved by Evocation Savant', () => {
    const full = downtimeOf(sheet({ currency: { gp: 200 } }), 2, plan(copy, { lifestyle: 'wretched' }));
    expect(costs(full)).toEqual([['Copying Fireball', 15000]]);
    expect(full.notes).toContain('6 hours of the days');
    for (const savant of [{ features: [{ name: 'Evocation Savant' }] }, { classes: [{ name: 'Wizard', subclass: 'School of Evocation', level: 2 }] }]) {
      const half = downtimeOf(sheet({ currency: { gp: 200 }, ...savant }), 2, plan(copy, { lifestyle: 'wretched' }));
      expect(costs(half)).toEqual([['Copying Fireball', 7500]]);
      expect(half.notes).toContain('3 hours of the days, halved by Evocation Savant');
      expect(costs(downtimeOf(sheet({ currency: { gp: 200 }, ...savant }), 2, plan({ ...copy, school: 'illusion' }, { lifestyle: 'wretched' })))).toEqual([['Copying Fireball', 15000]]);
    }
  });

  it('halves no other school, whatever feature the sheet lists', () => {
    const outcome = downtimeOf(sheet({ currency: { gp: 200 }, features: [{ name: 'Illusion Savant' }] }), 2, plan({ ...copy, school: 'illusion' }, { lifestyle: 'wretched' }));
    expect(costs(outcome)).toEqual([['Copying Fireball', 15000]]);
  });

  it('charges no training that is already done, and counts levels as the level-up rule does', () => {
    const train = plan({ kind: 'levelTraining', costCp: 2000, daysNeeded: 5 }, { lifestyle: 'wretched' });
    const done = downtimeOf(sheet({ level: 3 }), 5, train, 4);
    expect(done.costs).toEqual([]);
    expect(done.project).toBeUndefined();
    expect(done.notes).toContain('Already trained for level 4');
    expect(downtimeOf(sheet({ level: 4, classes: [{ name: 'Fighter', level: 3 }] }), 5, train, 4).trainedFor).toBe(5);
  });

  it('refuses a copy whose hours do not fit the days', () => {
    const nine = plan({ ...copy, level: 9 }, { lifestyle: 'wretched' });
    expect(downtimeOf(sheet({ currency: { gp: 500 } }), 2, nine).refused).toBe('Copying takes 18 hours: choose at least 3 days');
    expect(downtimeOf(sheet({ currency: { gp: 500 } }), 3, nine).refused).toBeUndefined();
  });

  it('copies an own spell into another book for 10 gp a level', () => {
    expect(costs(downtimeOf(sheet(), 1, plan({ ...copy, own: true }, { lifestyle: 'wretched' })))).toEqual([['Copying Fireball', 3000]]);
  });

  it("takes the DM's price for a magic item once, and the days over several stretches", () => {
    const wand = { kind: 'magicItem' as const, name: 'Wand', costCp: 5000, daysNeeded: 10 };
    const begun = downtimeOf(sheet(), 4, plan(wand));
    expect(costs(begun)).toEqual([['Materials', 5000]]);
    const done = downtimeOf(sheet({ downtime: { projects: [begun.project] } }), 8, plan(wand));
    expect(costs(done)).toEqual([]);
    expect(done.project).toMatchObject({ days: 10, done: true });
    expect(done.notes).toContain('Wand is finished after 6 days');
  });

  it('trains for the next level and says which once done', () => {
    const train = { kind: 'levelTraining' as const, costCp: 2000, daysNeeded: 5 };
    const begun = downtimeOf(sheet({ level: 3 }), 2, plan(train, { lifestyle: 'wretched' }));
    expect(costs(begun)).toEqual([['Level training', 2000]]);
    expect(begun.trainedFor).toBeUndefined();
    expect(downtimeOf(sheet({ level: 3, downtime: { projects: [begun.project] } }), 3, plan(train, { lifestyle: 'wretched' })).trainedFor).toBe(4);
    expect(downtimeOf(sheet({ level: 20 }), 5, plan(train, { lifestyle: 'wretched' })).costs).toEqual([]);
  });
});
