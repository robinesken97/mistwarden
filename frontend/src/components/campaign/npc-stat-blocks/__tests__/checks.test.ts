// Added for Mistwarden on 2026-12-25.
import { describe, expect, it } from 'vitest';
import { readChecks, withDistance, writeChecks } from '../checks';

describe('the lists of a stat block', () => {
  it('keeps a phrase whole, and parts senses at every comma outside brackets', () => {
    expect(readChecks('fire, cold; bludgeoning, piercing, and slashing from nonmagical attacks')).toEqual(['fire', 'cold', 'bludgeoning, piercing, and slashing from nonmagical attacks']);
    const senses = 'darkvision 60 ft. (sees through fog, smoke and darkness), passive Perception 12';
    expect(readChecks(senses, true)).toEqual(['darkvision 60 ft. (sees through fog, smoke and darkness)', 'passive Perception 12']);
    expect(readChecks(writeChecks(readChecks(senses, true)), true)).toEqual(readChecks(senses, true));
  });

  it('takes a distance away with its brackets', () => {
    expect(withDistance('darkvision (60 feet)', '')).toBe('darkvision');
    expect(withDistance('darkvision 60 ft.', '')).toBe('darkvision');
    expect(withDistance('blindsight 10 ft. (blind beyond)', '')).toBe('blindsight (blind beyond)');
  });
});
