/** A choice a rest lets the character make again (Fiendish Resilience): picked in the rest window, sent once the rest is saved. */
import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useSheetActions, type SheetActions } from '../useSheetActions';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn(), changeCharacterChoice: vi.fn() }));
vi.mock('@/services/api', () => ({ api: mocks }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

const score = { score: 10, modifier: 0 };
const data = {
  characterName: 'Liora', class: 'Warlock', level: 10, classes: [{ name: 'Warlock', level: 10, subclass: 'The Fiend' }], race: 'Human', proficiencyBonus: 4,
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp: { maximum: 40, current: 40, temporary: 0 },
  featuresAndTraits: [{ name: 'Fiendish Resilience (Fire)', description: '', origin: { kind: 'subclass', owner: 'The Fiend', level: 10 } }],
  choices: [{ feature: 'subclass:*:fiendish resilience', option: 'fire', level: 10 }],
} as unknown as FifthEditionCharacterData;
const character = { id: 'c1', userId: 'u', campaignId: 'camp', updatedAt: 'v1', data } as unknown as Character;

let actions: SheetActions;
function Harness() {
  const [held, setCharacter] = useState(character);
  const socket = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => (t[k] ??= vi.fn()) }) as never;
  actions = useSheetActions({ character: held, setCharacter, canEdit: true, isGm: false, socket, logLine: vi.fn().mockResolvedValue(true), campaign: { id: 'camp' } as never });
  return <>{actions.dialogs}</>;
}

describe('a choice in the rest window', () => {
  it('is offered with a short rest and saved with it', async () => {
    mocks.getCharacter.mockResolvedValue({ character });
    mocks.updateCharacter.mockResolvedValue({ character });
    mocks.changeCharacterChoice.mockResolvedValue({ character });
    render(<Harness />);
    act(() => actions.sheetProps.onRest!('short'));
    const dialog = screen.getByRole('dialog', { name: 'Short rest' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change Fiendish Resilience' }));
    const dialogs = screen.getAllByRole('dialog');
    const picker = dialogs[dialogs.length - 1];
    await userEvent.click(within(picker).getByRole('button', { name: 'Take back Fire' }));
    await userEvent.click(within(picker).getByRole('button', { name: 'Choose Cold' }));
    await userEvent.click(within(picker).getByRole('button', { name: 'Done' }));
    expect(mocks.changeCharacterChoice).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Short rest' }));
    await waitFor(() => expect(mocks.changeCharacterChoice).toHaveBeenCalledWith('c1', [
      { action: 'unpick', feature: 'subclass:*:fiendish resilience', option: 'Fire' },
      { action: 'pick', feature: 'subclass:*:fiendish resilience', option: 'Cold' },
    ]));
  });
});
