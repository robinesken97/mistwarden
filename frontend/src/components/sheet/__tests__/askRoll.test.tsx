// Added for Mistwarden on 2026-12-25.
/** Real dice: the player types what the dice show, the app adds the rest (useAskRoll). */

import { describe, expect, it } from 'vitest';
import { diceToType, shortAbilities } from '../useAskRoll';

describe('what the number window asks for', () => {
  it.each([
    ['1d10+5', 5, 1, 10, 'Roll the die and type what it shows. 5 is added.'],
    ['2d4+2', 2, 2, 8, 'Roll the dice and type their sum. 2 is added.'],
    ['1d20-1', -1, 1, 20, 'Roll the die and type what it shows. 1 is subtracted.'],
    ['2d20kh1+5', 5, 1, 20, 'Roll the d20 twice and type the higher. 5 is added.'],
    ['2d20kl1+1d4', 0, 2, 24, 'Roll the d20 twice and type the lower with the other dice.'],
    ['1d20-1d4+3', 3, -3, 19, 'Roll the dice and type their sum, the minus die taken off. 3 is added.'],
    ['4d6dl1', 0, -999, 999, 'Roll the dice and type the total.'],
  ])('%s', (expression, flat, low, high, note) => {
    expect(diceToType(expression)).toEqual({ flat, low, high, note });
  });
});

describe('the title of the number window', () => {
  it.each([
    ['Escape (Strength)', 'Escape (STR)'], ['Dexterity Save', 'DEX Save'], ['Wisdom Saving Throw', 'WIS Saving Throw'], ['Charisma Check', 'CHA Check'],
    ['Strength Drain Attack', null], ['Stealth', null],
  ])('%s', (title, short) => {
    expect(shortAbilities(title)).toBe(short);
  });
});
