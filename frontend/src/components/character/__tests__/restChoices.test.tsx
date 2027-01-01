/** A choice a rest lets the character make again (Fiendish Resilience): picked in the rest window, sent once the rest is saved. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useSheetActions, type SheetActions } from '../useSheetActions';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn(), changeCharacterChoice: vi.fn() }));
vi.mock('@/services/api', () => ({ api: mocks }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
// A choice of two beside the SRD's: a short list, where a tap on the pick takes it back at once.
vi.mock('@/hooks/useFeatureMappings', async (original) => ({
  ...(await original<object>()),
  useFeatureMappingsQuery: () => ({ data: [{ kind: 'class', owner: 'warlock', name: 'wick', mapping: { choice: { name: 'Wick', count: 1, swap: 'shortRest', options: [{ name: 'Tallow' }, { name: 'Wax' }] } } }] }),
}));

const score = { score: 10, modifier: 0 };
const data = {
  characterName: 'Liora', class: 'Warlock', level: 10, classes: [{ name: 'Warlock', level: 10, subclass: 'The Fiend' }], race: 'Human', proficiencyBonus: 4,
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp: { maximum: 40, current: 40, temporary: 0 },
  featuresAndTraits: [{ name: 'Fiendish Resilience (Fire)', description: '', origin: { kind: 'subclass', owner: 'The Fiend', level: 10 } }],
  choices: [{ feature: 'subclass:*:fiendish resilience', option: 'fire', level: 10 }, { feature: 'class:warlock:wick', option: 'tallow', level: 1 }],
} as unknown as FifthEditionCharacterData;
const character = { id: 'c1', userId: 'u', campaignId: 'camp', updatedAt: 'v1', data } as unknown as Character;

let actions: SheetActions;
function Harness() {
  const [held, setCharacter] = useState(character);
  const socket = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => (t[k] ??= vi.fn()) }) as never;
  actions = useSheetActions({ character: held, setCharacter, canEdit: true, isGm: false, socket, logLine: vi.fn().mockResolvedValue(true), campaign: { id: 'camp' } as never });
  return <>{actions.dialogs}</>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCharacter.mockResolvedValue({ character });
  mocks.updateCharacter.mockResolvedValue({ character });
  mocks.changeCharacterChoice.mockResolvedValue({ character });
});

const openRest = () => {
  render(<Harness />);
  act(() => actions.sheetProps.onRest!('short'));
  return screen.getByRole('dialog', { name: 'Short rest' });
};
/** Fire taken back and, with `next`, another picked. */
const repick = async (dialog: HTMLElement, next?: string) => {
  await userEvent.click(within(dialog).getByRole('button', { name: 'Change Fiendish Resilience' }));
  const dialogs = screen.getAllByRole('dialog');
  const picker = dialogs[dialogs.length - 1];
  await userEvent.click(within(picker).getByRole('button', { name: 'Take back Fire' }));
  if (next) await userEvent.click(within(picker).getByRole('button', { name: `Choose ${next}` }));
  await userEvent.click(within(picker).getByRole('button', { name: 'Done' }));
};
const confirm = (dialog: HTMLElement) => userEvent.click(within(dialog).getByRole('button', { name: 'Short rest' }));

describe('a choice in the rest window', () => {
  it('is offered with a short rest and saved with it', async () => {
    const dialog = openRest();
    await repick(dialog, 'Cold');
    expect(mocks.changeCharacterChoice).not.toHaveBeenCalled();
    await confirm(dialog);
    await waitFor(() => expect(mocks.changeCharacterChoice).toHaveBeenCalledWith('c1', [
      { action: 'unpick', feature: 'subclass:*:fiendish resilience', option: 'Fire' },
      { action: 'pick', feature: 'subclass:*:fiendish resilience', option: 'Cold' },
    ]));
  });

  it('stays offered while its pick is taken back', async () => {
    const dialog = openRest();
    const group = () => within(dialog).getByRole('group', { name: 'Wick' });
    await userEvent.click(within(group()).getByRole('button', { name: /Tallow/ }));
    expect(within(group()).getByRole('button', { name: /Tallow/ })).toBeTruthy();
    await userEvent.click(within(group()).getByRole('button', { name: /Wax/ }));
    await confirm(dialog);
    await waitFor(() => expect(mocks.changeCharacterChoice).toHaveBeenCalledWith('c1', [
      { action: 'unpick', feature: 'class:warlock:wick', option: 'Tallow' },
      { action: 'pick', feature: 'class:warlock:wick', option: 'Wax' },
    ]));
  });

  it('is asked of the server one feature at a time', async () => {
    const dialog = openRest();
    await repick(dialog, 'Cold');
    const group = within(dialog).getByRole('group', { name: 'Wick' });
    await userEvent.click(within(group).getByRole('button', { name: /Wax/ }));
    await confirm(dialog);
    await waitFor(() => expect(mocks.changeCharacterChoice).toHaveBeenCalledTimes(2));
    for (const [, changes] of mocks.changeCharacterChoice.mock.calls) expect(new Set((changes as Array<{ feature: string }>).map((c) => c.feature)).size).toBe(1);
  });

  it('that is refused leaves the rest taken and the window closed', async () => {
    mocks.changeCharacterChoice.mockRejectedValue({ isAxiosError: true, response: { status: 400, data: { message: 'Not now.' } } });
    const dialog = openRest();
    await repick(dialog, 'Cold');
    await confirm(dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(actions.sheetProblem).toContain('The rest is taken, but Fiendish Resilience was not changed.');
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(1);
  });
});
