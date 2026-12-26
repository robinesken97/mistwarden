import { describe, it, expect } from 'vitest';
import { senseHint, senseSquares, sheetSenseFeet } from '../senses';
import type { Effect } from '../rules/effects/model';

const spell = (sense: 'darkvision' | 'blindsight' | 'truesight' | 'tremorsense', feet: number): Effect => ({
  name: 'Test', source: { kind: 'spell', name: 'Test' }, modifiers: [{ kind: 'sense', sense, feet }],
}) as Effect;

describe('sheetSenseFeet', () => {
  it('reads the sheet\'s darkvision', () => {
    expect(sheetSenseFeet({ darkvisionFeet: 60 }, 'darkvision')).toBe(60);
    expect(sheetSenseFeet({ darkvisionFeet: 60 }, 'blindsight')).toBe(0);
  });

  it('reads sense modifiers of active effects on the sheet, and of the effects applied, the strongest counting', () => {
    const sheet = { darkvisionFeet: 60, activeEffects: [{ name: 'Eyes of the Night', modifiers: [{ kind: 'sense', sense: 'darkvision', feet: 120 }, { kind: 'sense', sense: 'truesight', feet: 30 }] }] };
    expect(sheetSenseFeet(sheet, 'darkvision')).toBe(120);
    expect(sheetSenseFeet(sheet, 'truesight')).toBe(30);
    expect(sheetSenseFeet(sheet, 'truesight', [spell('truesight', 120)])).toBe(120);
    expect(sheetSenseFeet({}, 'blindsight', [spell('blindsight', 10)])).toBe(10);
  });

  it('says 0 for no sheet, a bad number or a sense it has none of', () => {
    expect(sheetSenseFeet(undefined, 'darkvision')).toBe(0);
    expect(sheetSenseFeet(null, 'truesight')).toBe(0);
    expect(sheetSenseFeet({ darkvisionFeet: -5 }, 'darkvision')).toBe(0);
    expect(sheetSenseFeet({ darkvisionFeet: 'sixty' }, 'darkvision')).toBe(0);
  });
});

it('a sense that waits for a state is not the token\'s to keep, whatever is on', () => {
  const sheet = { darkvisionFeet: 30, activeEffects: [{ id: 'r', name: 'Rage' }], featuresAndTraits: [{ name: 'Test Eyes', effects: [{ name: 'Test Eyes', source: { kind: 'feature', name: 'Test Eyes' }, modifiers: [{ kind: 'sense', sense: 'darkvision', feet: 120, when: ['state:rage'] }] }] }] };
  expect(sheetSenseFeet(sheet, 'darkvision')).toBe(30);
});

describe('senseSquares and senseHint', () => {
  it('turns feet into squares of the map, not rounded, within the token bound', () => {
    expect(senseSquares(60, 5)).toBe(12);
    expect(senseSquares(60, 25)).toBeCloseTo(2.4);
    expect(senseSquares(60, 0)).toBe(12);
    expect(senseSquares(100000, 5)).toBe(200);
  });

  it('is null where the sheet says nothing, and says whether the token already has the value', () => {
    expect(senseHint({}, 'darkvision', 0, 5)).toBeNull();
    expect(senseHint({ darkvisionFeet: 60 }, 'darkvision', 0, 5)).toEqual({ feet: 60, squares: 12, isSet: false });
    expect(senseHint({ darkvisionFeet: 60 }, 'darkvision', 12, 5)).toEqual({ feet: 60, squares: 12, isSet: true });
    expect(senseHint({ darkvisionFeet: 60 }, 'darkvision', undefined, 5)?.isSet).toBe(false);
  });
});
