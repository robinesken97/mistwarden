// Added for Mistwarden on 2026-12-26.
/** The rating of an encounter (utils/encounterRating.ts) and what a stored table may hold, by a made-up table. */
import { TEST_TABLE } from '../../__tests__/helpers/encounterTable';
import { EncounterRateSchema, EncounterTableSchema } from '../../validators/encounter';
import { rateEncounter } from '../encounterRating';

const one = (points: number | null, count = 1, leftOut = false) => ({ points, count, leftOut });
const party = (size: number, level = 1) => Array.from({ length: size }, () => level);
const { dayBudget: _none, ...NO_BUDGET } = TEST_TABLE;

describe('the rating of an encounter', () => {
  it('rates one creature against two characters', () => {
    expect(rateEncounter(TEST_TABLE, [one(50)], party(2))).toEqual({
      rawXp: 50, counted: 1, factor: 1, rung: { before: 1, after: 1 }, adjustedXp: 50,
      thresholds: [{ name: 'Step A', xp: 20 }, { name: 'Step B', xp: 40 }, { name: 'Step C', xp: 60 }, { name: 'Step D', xp: 80 }],
      step: { index: 1, name: 'Step B' }, perCharacter: { each: 25, rest: 0 }, day: { budget: 200, share: 0.25 },
    });
  });

  it('reads the factor by the number of creatures, and shares the raw XP', () => {
    expect(rateEncounter(TEST_TABLE, [one(5, 3), one(10)], party(3))).toMatchObject({ rawXp: 25, counted: 4, factor: 10, adjustedXp: 250, perCharacter: { each: 8, rest: 1 }, step: { index: 3 } });
  });

  it('leaves a creature out of the number, never out of the XP', () => {
    expect(rateEncounter(TEST_TABLE, [one(50), one(5, 4, true)], party(2))).toMatchObject({ rawXp: 70, counted: 1, factor: 1, adjustedXp: 70, step: { index: 2 } });
    // All of them left out: read as one.
    expect(rateEncounter(TEST_TABLE, [one(50, 1, true)], party(2))).toMatchObject({ rawXp: 50, counted: 0, factor: 1 });
  });

  it('counts a creature without an XP value in the number, for 0 XP', () => {
    expect(rateEncounter(TEST_TABLE, [one(50), one(null)], party(2))).toMatchObject({ rawXp: 50, counted: 2, factor: 10, adjustedXp: 500 });
  });

  it('moves the rung by the size of the party, and stops at either end of the ladder', () => {
    const rung = (count: number, size: number) => { const r = rateEncounter(TEST_TABLE, [one(50, count)], party(size)); return [r.rung.before, r.rung.after, r.factor]; };
    expect(rung(1, 1)).toEqual([1, 2, 10]);
    expect(rung(2, 1)).toEqual([2, 3, 100]);
    expect(rung(2, 5)).toEqual([2, 1, 1]);
    expect(rung(2, 7)).toEqual([2, 0, 0.1]);
    const up = { ...TEST_TABLE, partySizes: [{ from: 1, to: null, shift: 9 }] };
    expect(rateEncounter(up, [one(50, 2)], party(4)).rung).toEqual({ before: 2, after: 3 });
  });

  it('adds up the thresholds and the day of a party of mixed levels', () => {
    const r = rateEncounter(TEST_TABLE, [one(50)], [1, 10, 11]);
    expect(r.thresholds.map((t) => t.xp)).toEqual([120, 240, 360, 480]);
    expect(r.day?.budget).toBe(1200);
  });

  it('reaches a step exactly on its threshold, and none below the first', () => {
    const step = (points: number) => rateEncounter(TEST_TABLE, [one(points)], party(2)).step?.index ?? null;
    expect([19, 20, 39, 40, 80].map(step)).toEqual([null, 0, 0, 1, 3]);
  });

  it('rounds the adjusted XP down, and loses nothing to the factor\'s fraction', () => {
    const by = (factor: number, points: number) => rateEncounter({ ...TEST_TABLE, factors: [factor], counts: [{ from: 1, to: null, rung: 0 }], partySizes: [] }, [one(points)], party(2)).adjustedXp;
    expect(by(0.1, 19)).toBe(1);
    // 100 times 1.1 is a hair above 110 and 100 times 0.29 a hair below 29 in binary fractions.
    expect([by(1.1, 100), by(0.29, 100)]).toEqual([110, 29]);
  });

  it('gives no share of the day where the table has no budget', () => {
    expect(rateEncounter(NO_BUDGET, [one(50)], party(2)).day).toBeNull();
  });
});

describe('the encounter table an administrator stores', () => {
  const paths = (change: object) => EncounterTableSchema.safeParse({ ...TEST_TABLE, ...change }).error?.issues.map((i) => i.path.join('.')) ?? [];
  const range = (from: number, to: number | null, rung = 0) => ({ from, to, rung });

  it('is taken as it is, with or without a day\'s budget and party sizes', () => {
    expect(EncounterTableSchema.parse(TEST_TABLE)).toEqual(TEST_TABLE);
    expect(paths({ dayBudget: undefined, partySizes: undefined })).toEqual([]);
  });

  it('is refused with a gap, an overlap, a closed end or a rung the ladder lacks', () => {
    expect(paths({ counts: [range(2, null)] })).toEqual(['counts.0.from']);
    expect(paths({ counts: [range(1, 2), range(4, null)] })).toEqual(['counts.1.from']);
    expect(paths({ counts: [range(1, 3), range(3, null)] })).toEqual(['counts.1.from']);
    expect(paths({ counts: [range(1, null), range(5, null)] })).toEqual(['counts.1.from']);
    expect(paths({ counts: [range(1, 5)] })).toEqual(['counts.0.to']);
    expect(paths({ counts: [range(1, null, 4)] })).toEqual(['counts.0.rung']);
    // Party sizes may leave gaps, never overlap.
    expect(paths({ partySizes: [{ from: 2, to: 2, shift: 1 }, { from: 9, to: 9, shift: -2 }] })).toEqual([]);
    expect(paths({ partySizes: [{ from: 1, to: 4, shift: 1 }, { from: 4, to: 6, shift: -1 }] })).toEqual(['partySizes.1.from']);
    expect(paths({ partySizes: [{ from: 1, to: 4, shift: 0 }] })).toEqual(['partySizes.0.shift']);
  });

  it('is refused with a level missing, thresholds or factors that do not rise, or a name missing', () => {
    expect(paths({ thresholds: TEST_TABLE.thresholds.slice(1) })).toEqual(['thresholds']);
    expect(paths({ thresholds: TEST_TABLE.thresholds.map((t, i) => (i === 3 ? [10, 20, 20, 40] : t)) })).toEqual(['thresholds.3']);
    expect(paths({ factors: [1, 1, 10, 100] })).toEqual(['factors']);
    expect(paths({ factors: [0, 1, 10, 100] })).toEqual(['factors.0']);
    expect(paths({ factors: [0.0001, 1, 10, 100] })).not.toEqual([]);
    expect(paths({ steps: ['A', 'B', 'C'] })).toEqual(['steps']);
    expect(paths({ dayBudget: [100] })).toEqual(['dayBudget']);
    expect(paths({ book: 'x' })).toEqual(['']);
  });
});

it('a rating names at least one creature, and a token once', () => {
  const ok = (body: object) => EncounterRateSchema.safeParse(body).success;
  expect(ok({ tokens: [{ tokenId: 'a' }] })).toBe(true);
  expect(ok({ creatures: [{ creatureId: 'a', count: 3, leftOut: true }, { creatureId: 'a' }] })).toBe(true);
  expect(ok({})).toBe(false);
  expect(ok({ tokens: [{ tokenId: 'a' }, { tokenId: 'a', leftOut: true }] })).toBe(false);
  expect(ok({ creatures: [{ creatureId: 'a', count: 0 }] })).toBe(false);
  expect(ok({ tokens: [{ tokenId: 'a' }], characterIds: [] })).toBe(false);
});
