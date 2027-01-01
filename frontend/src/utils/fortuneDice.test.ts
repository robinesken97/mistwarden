// Added for Mistwarden on 2027-01-01.
import { describe, expect, it } from 'vitest';
import { fortuneDiceLeft, setFortuneDice, spendFortuneDie } from './fortuneDice';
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
});
