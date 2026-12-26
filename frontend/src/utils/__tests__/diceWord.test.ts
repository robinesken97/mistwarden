// Added for Mistwarden on 2026-12-26.
/** Where a character's player rolls, as told to the server (utils/diceWord.ts). */
import { beforeEach, expect, it } from 'vitest';
import { useGameStore } from '@/stores/gameStore';
import { diceOfToken, diceWord } from '../diceWord';

beforeEach(() => {
  localStorage.clear();
  useGameStore.setState((s) => ({ combat: { ...s.combat, combatants: [{ tokenId: 'hero', characterId: 'c1' }, { tokenId: 'orc', characterId: null }] as never } }));
});

it('is on screen until real dice are chosen for that character, and nothing for a creature without a sheet', () => {
  expect(diceOfToken('hero')).toEqual({ dice: 'screen' });
  localStorage.setItem('sheet-view:c1', JSON.stringify({ realDice: true }));
  expect([diceOfToken('hero'), diceWord('c2'), diceOfToken('orc'), diceOfToken('gone')]).toEqual([{ dice: 'hand' }, 'screen', {}, {}]);
});
