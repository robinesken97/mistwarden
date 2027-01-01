// Added for Mistwarden on 2027-01-01.
import { describe, expect, it } from 'vitest';
import { fortuneDiceLeft, setFortuneDice, spendFortuneDie, turnDeathSave } from './fortuneDice';
import type { FifthEditionCharacterData } from '@/types/game-systems';

const sheet = (more: object) => ({ level: 4, ...more }) as unknown as FifthEditionCharacterData;

describe('fortune dice', () => {
  it('are 5 plus half the level, and new at a new level', () => {
    expect(fortuneDiceLeft(sheet({}))).toBe(7);
    const spent = spendFortuneDie(sheet({}));
    expect(spent.fortuneDice).toEqual({ level: 4, left: 6 });
    expect(fortuneDiceLeft({ ...spent, level: 5 })).toBe(7);
    expect(() => spendFortuneDie(setFortuneDice(sheet({}), 0))).toThrow('No fortune dice left.');
  });

  it('turn a failed death save into a success', () => {
    const turned = turnDeathSave(sheet({ deathSaves: { successes: 1, failures: 3 } }));
    expect(turned.deathSaves).toEqual({ successes: 2, failures: 2 });
    expect(fortuneDiceLeft(turned)).toBe(6);
    expect(() => turnDeathSave(sheet({ deathSaves: { successes: 0, failures: 0 } }))).toThrow('No failed death save');
  });
});
