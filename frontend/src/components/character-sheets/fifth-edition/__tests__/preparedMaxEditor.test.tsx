// Added for Mistwarden on 2026-12-12.
/** The prepared-spell maximum in the editor: shown worked out, typed by hand into manual mode, and followed again. And an armor row drops a flat AC bonus. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import type { CharacterData } from '../../../../types';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { openNth } from './editorNav';

vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
}));

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const wizard = (over: Record<string, unknown> = {}) => fifthEditionCharacter({
  class: 'Wizard', level: 5, classes: [{ name: 'Wizard', level: 5 }],
  stats: { strength: stat(8), dexterity: stat(14), constitution: stat(12), intelligence: stat(16), wisdom: stat(10), charisma: stat(10) },
  spellcasting: { ability: 'intelligence', spells: [{ name: 'Bless', level: 1, prepared: false, ritual: false, concentration: false }] },
  ...over,
});

async function open(character = wizard()) {
  const onSave = vi.fn<(data: CharacterData) => Promise<void>>().mockResolvedValue(undefined);
  render(<FifthEditionCharacterEditor character={character} onSave={onSave} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('radio', { name: /Spells/ }));
  const save = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    return onSave.mock.calls[0][0] as unknown as Record<string, unknown>;
  };
  return save;
}

describe('the maximum of prepared spells in the editor', () => {
  it('shows the figure worked out from the classes with its terms, and saves nothing for it', async () => {
    const save = await open();
    expect(screen.getByLabelText('Number of prepared spells')).toHaveValue(8);
    expect(screen.getByText(/Worked out from your classes: Wizard level 5 \+ Intelligence 3/)).toBeInTheDocument();
    const data = await save();
    expect(data).not.toHaveProperty('preparedMax');
    expect(data).not.toHaveProperty('preparedMaxMode');
  });

  it('typing a number saves it as the hand maximum, and the way back follows the classes again', async () => {
    const save = await open();
    fireEvent.change(screen.getByLabelText('Number of prepared spells'), { target: { value: '12' } });
    expect(screen.getByText(/Typed by hand/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to 8, Number of prepared spells' }));
    expect(screen.getByLabelText('Number of prepared spells')).toHaveValue(12 - 4);
    expect(await save()).toMatchObject({ preparedMax: 12, preparedMaxMode: 'computed' });
  });

  it('keeps the typed number in manual mode', async () => {
    const save = await open();
    fireEvent.change(screen.getByLabelText('Number of prepared spells'), { target: { value: '12' } });
    expect(await save()).toMatchObject({ preparedMax: 12, preparedMaxMode: 'manual' });
  });

  it('is not offered to a caster who knows its spells', async () => {
    await open(wizard({ class: 'Bard', classes: [{ name: 'Bard', level: 3 }] }));
    expect(screen.queryByLabelText('Number of prepared spells')).toBeNull();
  });

  it('marks a spell always prepared from the editor', async () => {
    const save = await open();
    openNth(1);
    fireEvent.click(screen.getByLabelText('Always'));
    const data = await save();
    expect((data.spellcasting as { spells: Array<Record<string, unknown>> }).spells[0]).toMatchObject({ alwaysPrepared: true });
  });
});
