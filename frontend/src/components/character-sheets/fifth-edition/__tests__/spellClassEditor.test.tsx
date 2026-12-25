// Added for Mistwarden on 2026-12-25.
/** The class a spell belongs to, chosen in the editor: only with two casting classes, and never on a choice's own spell. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import type { CharacterData, FifthEditionSpell } from '@/types';
import { chooseOption, optionLabels } from '@/test/select';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { openNth } from './editorNav';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

const spell = (name: string, over: Record<string, unknown> = {}) => ({ name, level: 1, prepared: false, ritual: false, concentration: false, ...over });
function open(classes: Array<{ name: string; level: number }>, spells: object[], features: object[] = []) {
  const onSave = vi.fn<(data: CharacterData) => Promise<void>>().mockResolvedValue(undefined);
  const character = fifthEditionCharacter({ class: classes[0].name, level: 6, classes, featuresAndTraits: features as never, spellcasting: { class: classes[0].name, ability: 'Wisdom', cantrips: [], spells } });
  render(<FifthEditionCharacterEditor character={character} onSave={onSave} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('radio', { name: /Spells/ }));
  return async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    return (onSave.mock.calls[0][0] as { spellcasting: { spells: FifthEditionSpell[] } }).spellcasting.spells;
  };
}
const choice = (n: number) => {
  openNth(n);
  return screen.getByRole('combobox', { name: `Class of spell ${n}` });
};

describe('the class of a spell in the editor', () => {
  it('is picked and taken away, and replaces an ability of the row\'s own', async () => {
    const save = open([{ name: 'Cleric', level: 3 }, { name: 'Wizard', level: 3 }], [
      spell('Shield'), spell('Bless', { class: 'Cleric' }), spell('Sleep', { ability: 'cha' }), spell('Guidance', { level: 0, fromChoice: { feature: 'class:warlock:pact boon' } }),
    ]);
    expect(optionLabels(choice(1))).toEqual(['No class', 'Cleric', 'Wizard']);
    expect(optionLabels(choice(3))).toContain('Charisma');
    openNth(4);
    expect(screen.queryByRole('combobox', { name: 'Class of spell 4' })).toBeNull();
    chooseOption(choice(1), 'Wizard');
    chooseOption(choice(2), 'No class');
    chooseOption(choice(3), 'Wizard');
    const saved = await save();
    expect(saved.map((s) => s.class)).toEqual(['Wizard', undefined, 'Wizard', undefined]);
    expect(saved[2].ability).toBeUndefined();
  });

  it('offers the species, whose cantrip has its own ability', async () => {
    const save = open([{ name: 'Cleric', level: 3 }, { name: 'Sorcerer', level: 3 }], [spell('Fire Bolt', { level: 0 }), spell('Light', { level: 0, ability: 'int' })],
      [{ name: 'Cantrip', origin: { kind: 'species', owner: 'High Elf' } }]);
    expect(optionLabels(choice(1))).toEqual(['No class', 'Species (Intelligence)', 'Cleric', 'Sorcerer']);
    chooseOption(choice(1), 'Species (Intelligence)');
    chooseOption(choice(2), 'Sorcerer');
    const saved = await save();
    expect(saved.map((s) => [s.class, s.ability])).toEqual([[undefined, 'int'], ['Sorcerer', undefined]]);
  });

  it('is not asked with one casting class', () => {
    open([{ name: 'Cleric', level: 3 }, { name: 'Fighter', level: 3 }], [spell('Bless')]);
    expect(screen.queryByRole('combobox', { name: 'Class of spell 1' })).toBeNull();
  });
});
