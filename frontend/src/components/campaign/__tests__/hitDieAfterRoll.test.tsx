/**
 * A hit die is rolled once, by its spend.
 *
 * The roll picker and the 5E sheet used to roll the die themselves and then
 * send the decrement. The spend now makes the roll (at the table the server
 * rolls and heals, character.hitdice.spend with heal), so they hand it the
 * roll they would have made and make none of their own: no double roll. A
 * roll the server refuses keeps the die (server side).
 */

import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CharacterRollPicker from '../CharacterRollPicker';
import WideSheet from '@/test/wideSheet';
import type { Character, CharacterData, GameSystem } from '@/types';

// The parts of a roll are the hook's own test (sheetRollTerms.test.ts); here it would read the library.
vi.mock('@/components/sheet/useSheetRollTerms', () => ({ useSheetRollTerms: () => () => ({}) }));

const corvel: Character = {
  id: 'char-2',
  userId: 'bob',
  campaignId: 'camp-1',
  gameSystem: 'FIFTH_EDITION' as GameSystem,
  name: 'Corvel',
  data: {
    characterName: 'Corvel',
    stats: {
      strength: { score: 16, modifier: 3 }, dexterity: { score: 12, modifier: 1 }, constitution: { score: 14, modifier: 2 },
      intelligence: { score: 10, modifier: 0 }, wisdom: { score: 10, modifier: 0 }, charisma: { score: 8, modifier: -1 },
    },
    hitDice: [{ class: 'Fighter', die: '1d10', total: '5d10', remaining: 3 }],
  } as unknown as CharacterData,
  tokenImageUrl: null,
  createdAt: '',
  updatedAt: '',
};

it('the roll picker hands the spend its roll, filed under the name it shows, and rolls nothing itself', () => {
  const onSpendHitDie = vi.fn();
  const onRoll = vi.fn();
  render(
    <CharacterRollPicker character={corvel} publicName="Someone hooded" onRoll={onRoll} onSpendHitDie={onSpendHitDie} onClose={() => undefined} anchorX={0} anchorY={0} />
  );
  fireEvent.click(screen.getByRole('button', { name: /Fighter 1d10/ }));
  expect(onSpendHitDie).toHaveBeenCalledWith(0, { expression: '1d10+2', purpose: 'Spend a Hit Die (Fighter)', characterName: 'Someone hooded' });
  expect(onRoll).not.toHaveBeenCalled();
});

it('the 5E sheet hands the spend its roll and rolls nothing itself', () => {
  const onSpendHitDie = vi.fn();
  const onRoll = vi.fn();
  render(<WideSheet character={corvel} onRoll={onRoll} onSpendHitDie={onSpendHitDie} />);
  fireEvent.click(screen.getByRole('button', { name: /Spend one hit die \(Fighter\): roll 1d10\+2/ }));
  expect(onSpendHitDie).toHaveBeenCalledWith(0, { expression: '1d10+2', purpose: 'Spend a Hit Die (Fighter)' });
  expect(onRoll).not.toHaveBeenCalled();
});
