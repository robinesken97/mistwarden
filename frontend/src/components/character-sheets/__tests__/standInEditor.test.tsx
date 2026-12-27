/**
 * A stand-in edits the sheet without its name, picture, class and level, which the server refuses from them; the owner has them all.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps, ReactElement } from 'react';
import { render, screen } from '@testing-library/react';
import { AuthContext } from '@/contexts/AuthContext';
import { useStandIns } from '@/utils/standIns';
import type { Character } from '@/types';
import { FifthEditionCharacterEditor } from '../fifth-edition/FifthEditionCharacterEditor';
import { FantasyD20CharacterEditor } from '../fantasy-d20/FantasyD20CharacterEditor';
import { HorrorD100CharacterEditor } from '../horror-d100/HorrorD100CharacterEditor';
import { FlexibleCharacterSheetEdit } from '../flexible/FlexibleCharacterSheetEdit';
import { fifthEditionCharacter } from '../fifth-edition/__tests__/fifthEditionFixture';
import { fantasyD20Character } from '../fantasy-d20/__tests__/fantasyD20Fixture';
import { horrorD100Character } from '../horror-d100/__tests__/sheetFixture';

vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
}));

const ID = 'stood-in';
const props = { onSave: vi.fn(), onCancel: vi.fn() };
const flexible = { id: ID, name: 'Plain', userId: 'owner', gameSystem: null, data: { sections: [] }, tokenImageUrl: null } as unknown as Character;
const EDITORS: Array<[string, ReactElement, string[]]> = [
  ['5E', <FifthEditionCharacterEditor character={{ ...fifthEditionCharacter(), id: ID }} {...props} />, ['Character name', 'Class', 'Level']],
  ['Fantasy d20', <FantasyD20CharacterEditor character={{ ...fantasyD20Character(), id: ID }} {...props} />, ['Character name', 'Class', 'Level']],
  ['Horror d100', <HorrorD100CharacterEditor character={{ ...horrorD100Character(), id: ID }} {...props} />, ['Character name']],
  ['plain', <FlexibleCharacterSheetEdit character={flexible} {...props} />, []],
];
const as = (userId: string, editor: ReactElement) =>
  render(<AuthContext.Provider value={{ user: { id: userId } } as ComponentProps<typeof AuthContext.Provider>['value']}>{editor}</AuthContext.Provider>);

beforeEach(() => useStandIns.setState({ held: { [ID]: { ownerId: 'owner', userId: 'friend', until: 'manual' } } }));
afterEach(() => useStandIns.setState({ held: {} }));

describe.each(EDITORS)('the %s editor', (_system, editor, fields) => {
  it('offers a stand-in no name, picture, class or level', () => {
    const { container } = as('friend', editor);
    for (const label of fields) expect(screen.getByLabelText(label)).toBeDisabled();
    expect(container.querySelector('input[type=file]')).toBeNull();
    expect(screen.queryByRole('button', { name: /remove portrait/i })).toBeNull();
  });

  it('offers the owner all of them', () => {
    const { container } = as('owner', editor);
    for (const label of fields) expect(screen.getByLabelText(label)).toBeEnabled();
    expect(container.querySelector('input[type=file]')).not.toBeNull();
  });
});
