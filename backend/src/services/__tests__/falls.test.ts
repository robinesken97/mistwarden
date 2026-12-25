// Added for Mistwarden on 2026-12-25.
/** What makes a flying creature fall (services/falls.ts; SRD 5.1, Flying Movement). */
import { fallReason } from '../falls';

const speeds = (fly: number | null) => ({ walk: 10, fly, burrow: null, climb: null, swim: null });
const flight = (more: Partial<Parameters<typeof fallReason>[2]> = {}) => ({ flyFt: 60 as number | null, hovers: false, byMagic: false, ...more });

describe('fallReason', () => {
  it('is prone, stopped or unable to move, else none', () => {
    expect(fallReason(['Prone'], speeds(60), flight(), true)).toBe('it is prone');
    expect(fallReason(['Grappled'], speeds(0), flight(), true)).toBe('its speed is 0');
    expect(['paralyzed', 'petrified', 'stunned', 'unconscious'].map((c) => fallReason([c], speeds(60), flight(), true))).toEqual(['it is paralyzed', 'it is petrified', 'it is stunned', 'it is unconscious']);
    expect(fallReason(['Poisoned'], speeds(60), flight(), true)).toBeNull();
  });

  it('spares one that hovers or is held aloft by magic', () => {
    expect([fallReason(['Prone'], speeds(60), flight({ hovers: true }), true), fallReason(['Prone'], speeds(0), flight({ byMagic: true }), true)]).toEqual([null, null]);
  });

  it('is the flight lost, only for a creature that had one', () => {
    expect([fallReason([], speeds(null), flight({ flyFt: null }), true), fallReason(['Prone'], speeds(null), flight({ flyFt: null }), false)]).toEqual(['it no longer flies', null]);
  });
});
