// Added for Mistwarden on 2026-12-25.
/**
 * A sheet without other bonuses, as the builder writes it, saved from the editor while an item raises a score: what is saved says
 * nothing of the item, so the numbers are right with it on and as they were once it is off.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { CharacterData } from '@/types';
import { fifthEditionSaveBreakdown, fifthEditionSkillBreakdown, fifthEditionSpellAttackBonus, fifthEditionSpellSaveDC } from '@/utils/rules/fifthEdition';
import { fifthEditionInitiativeModifier } from '@/utils/rules/initiative';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import { fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

const worn = (name: string) => ({ name, quantity: 1, equipped: true, requiresAttunement: true, attuned: true });
const slots = Object.fromEntries(['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((l) => [l, { total: 0, expended: 0 }]));
const numbers = (data: object) => [
  fifthEditionSaveBreakdown(data, 'strength').total, fifthEditionSkillBreakdown(data, 'athletics').total, fifthEditionInitiativeModifier(data),
  fifthEditionSpellSaveDC(data), fifthEditionSpellAttackBonus(data),
];

it('saves no trace of the Gauntlets, the Headband and the stone', async () => {
  const character = fifthEditionCharacter({
    inventory: [worn('Gauntlets of Ogre Power'), worn('Headband of Intellect'), worn('Ioun Stone of Agility')],
    initiativeBonus: undefined, initiative: 2,
    spellcasting: { ability: 'intelligence', spellSaveDC: 12, spellAttackBonus: 4, cantrips: [], spells: [], slots },
  });
  const data = character.data as unknown as { stats: Record<string, object>; skills: Record<string, object> };
  data.stats.dexterity = { score: 14, modifier: 2 };
  data.stats.intelligence = { score: 14, modifier: 2 };
  data.skills.athletics = { proficient: true, expertise: false, bonus: 2 };
  const onSave = vi.fn<(data: CharacterData) => Promise<void>>().mockResolvedValue(undefined);
  render(<FifthEditionCharacterEditor character={character} onSave={onSave} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSave).toHaveBeenCalled());

  const saved = onSave.mock.calls[0][0] as unknown as Record<string, unknown>;
  expect(numbers(saved)).toEqual([4, 6, 3, 14, 6]);
  expect(numbers({ ...saved, inventory: [] })).toEqual([0, 2, 2, 12, 4]);
  expect(saved.initiative).toBe(2);
});
