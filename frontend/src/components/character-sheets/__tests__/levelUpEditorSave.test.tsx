// Added for Mistwarden on 2026-12-06.
/**
 * A level-up survives the 5E editor's save: the editor saves what the
 * level-up wrote as it is, so undoing it afterwards finds every field as it
 * wrote it and takes it all back (utils/levelUp.ts). Class data is SRD 5.1's;
 * the texts keep the trailing spaces Open5e serves.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { FifthEditionCharacterEditor } from '../fifth-edition/FifthEditionCharacterEditor';
import type { Character, CharacterData } from '../../../types';
import type { FifthEditionCharacterData } from '../../../types/game-systems/fifthEdition';
import { levelUp, undoLastLevelUp, type ClassProgression, type LibraryClass } from '@/utils/levelUp';
import minimal from './storedSheets/minimal/5e.json';

vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
}));

const levels = (features: Record<number, string[]>) => Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [] }));
const FIGHTER: LibraryClass = {
  name: 'Fighter',
  source: 'srd',
  progression: { hitDie: 10, savingThrows: ['strength', 'constitution'], casterKind: 'none', subclassLevel: 3, levels: levels({ 2: ['Action Surge (one use)'] }) },
  featureTexts: { 'Action Surge': 'Starting at 2nd level, you can push yourself beyond your normal limits for a moment. \n \nOnce you use this feature, you must finish a short or long rest before you can use it again. ' },
};
const WIZARD: LibraryClass = {
  name: 'Wizard',
  source: 'srd',
  progression: {
    hitDie: 6, savingThrows: ['intelligence', 'wisdom'], casterKind: 'full', spellcastingAbility: 'intelligence', subclassLevel: 2,
    levels: levels({ 1: ['Spellcasting', 'Arcane Recovery'] }),
  } satisfies ClassProgression,
};

async function savedByEditor(sheet: FifthEditionCharacterData): Promise<FifthEditionCharacterData> {
  const onSave = vi.fn<(data: CharacterData) => Promise<void>>().mockResolvedValue(undefined);
  const character = {
    id: 'char-1', userId: 'user-1', name: sheet.characterName, gameSystem: 'FIFTH_EDITION', campaignId: null, tokenImageUrl: null,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', data: JSON.parse(JSON.stringify(sheet)),
  } as unknown as Character;
  render(<FifthEditionCharacterEditor character={character} onSave={onSave} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  cleanup();
  return JSON.parse(JSON.stringify(onSave.mock.calls[0][0])) as FifthEditionCharacterData;
}

describe('a level-up saved by the 5E editor', () => {
  it('is undone whole: the editor kept every field as the level-up wrote it', async () => {
    const start = await savedByEditor(minimal as unknown as FifthEditionCharacterData);
    const once = levelUp(start, { cls: FIGHTER, hp: { roll: 7 }, classes: [{ name: 'Fighter', level: start.level }] }).sheet;
    const twice = levelUp(once, { cls: WIZARD, hp: 'average', library: [FIGHTER, WIZARD], spells: [{ name: 'Fire Bolt', level: 0 }, { name: 'Shield', level: 1 }] }).sheet;

    const stored = await savedByEditor(twice);
    const undone = undoLastLevelUp(stored)!;
    expect(undone.kept).toEqual([]);
    expect(undone.sheet.class).toBe('Fighter');
    expect(undone.sheet.level).toBe(2);
    expect(undone.sheet.spellcasting?.spells ?? []).toEqual([]);
    const first = undoLastLevelUp(undone.sheet)!;
    expect(first.kept).toEqual([]);
    expect(first.sheet.level).toBe(1);
  });
});
