// Added for Mistwarden on 2026-12-25.
import type { DowntimePlan } from '../../validators/downtime';
import { downtimeOf, projectsAfter } from '../downtime';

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
