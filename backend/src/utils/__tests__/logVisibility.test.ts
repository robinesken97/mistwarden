// Added for Mistwarden on 2026-12-19.
import { rollAsSentTo, rollNamedTo, unnamedTo, withoutAudience, withoutNames } from '../logVisibility';

const roll = (breakdown: unknown, extra: Record<string, unknown> = {}) => ({
  userId: 'roller', secret: false, characterName: 'Gorrak', purpose: 'Gorrak Perception', label: 'Gorrak', breakdown, ...extra,
});

describe('a roll for a creature some member is not sent (namedTo)', () => {
  const stored = { total: 7, namedTo: ['bob'] };

  it('reads the list, and none from a roll without one', () => {
    expect(rollNamedTo(stored)).toEqual(['bob']);
    expect(rollNamedTo({ total: 7 })).toBeNull();
    expect(rollNamedTo(null)).toBeNull();
  });

  it('is unnamed to a member off the list, never to the roller or a GM', () => {
    expect(unnamedTo(roll(stored), 'alice', false)).toBe(true);
    expect(unnamedTo(roll(stored), undefined, false)).toBe(true);
    expect(unnamedTo(roll(stored), 'bob', false)).toBe(false);
    expect(unnamedTo(roll(stored), 'roller', false)).toBe(false);
    expect(unnamedTo(roll(stored), 'alice', true)).toBe(false);
    expect(unnamedTo(roll({ total: 7 }), 'alice', false)).toBe(false);
  });

  it('takes the names out of the purpose and label, the longest first', () => {
    expect(withoutNames({ characterName: 'Captain Vex', purpose: 'Captain Vex Attack (Vex)', label: null }, ['Vex', 'Captain Vex', null, 'Unknown creature']))
      .toEqual({ characterName: 'Unknown creature', purpose: 'Unknown creature Attack (Unknown creature)', label: null });
  });

  it('reads to a member off the list as "Unknown creature", the sheet\'s name out of the purpose too', () => {
    const sheet = { ...stored, sheet: { characterId: 'c', name: 'Captain Vex' } };
    expect(rollAsSentTo(roll(sheet, { purpose: 'Captain Vex Attack' }), 'alice', false))
      .toMatchObject({ unnamed: true, characterName: 'Unknown creature', purpose: 'Unknown creature Attack', label: 'Unknown creature' });
    expect(rollAsSentTo(roll(stored), 'bob', false)).toMatchObject({ unnamed: false, characterName: 'Gorrak', purpose: 'Gorrak Perception', label: 'Gorrak' });
    expect(rollAsSentTo(roll(stored), 'gm', true)).toMatchObject({ unnamed: false, characterName: 'Gorrak' });
  });

  it('never leaves the server', () => {
    expect(withoutAudience(stored)).toEqual({ total: 7 });
  });
});

// Added for Mistwarden on 2026-12-20.
describe('withoutNames: whole words only', () => {
  const words = (purpose: string, label: string | null = null) => ({ characterName: 'x', purpose, label });

  it('leaves a word that only starts with the name alone, and takes the name out in any case', () => {
    expect(withoutNames(words('Orc Perception in the Orchard', 'orc'), ['Orc']))
      .toEqual({ characterName: 'Unknown creature', purpose: 'Unknown creature Perception in the Orchard', label: 'Unknown creature' });
    expect(withoutNames(words('ORC SMASH (Orc\'s club)'), ['Orc']).purpose).toBe('Unknown creature SMASH (Unknown creature\'s club)');
  });

  it('takes no name under three letters out', () => {
    expect(withoutNames(words('Ox Attack, Ax'), ['Ox', 'Ax']).purpose).toBe('Ox Attack, Ax');
  });

  it('reads a name outside ASCII as a whole word too', () => {
    expect(withoutNames(words('Ælfwyn Attack, ælfwyn again, Ælfwynne stays'), ['Ælfwyn']).purpose).toBe('Unknown creature Attack, Unknown creature again, Ælfwynne stays');
    expect(withoutNames(words('Đorđe zaklinje'), ['Đorđe']).purpose).toBe('Unknown creature zaklinje');
  });

  it('reads a name with characters a pattern would treat specially as plain text', () => {
    expect(withoutNames(words('Hask (the Elder) Attack'), ['Hask (the Elder)']).purpose).toBe('Unknown creature Attack');
  });
});
