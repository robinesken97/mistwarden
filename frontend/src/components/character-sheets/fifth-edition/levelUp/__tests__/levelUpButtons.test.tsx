// Added for Mistwarden on 2026-12-06.
/** The sheet's menu offers "Level up" when it may, and "Undo level-up" only while there is one to undo. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import WideSheet from '@/test/wideSheet';
import { fifthEditionCharacter } from '../../__tests__/fifthEditionFixture';
import type { Character } from '@/types';

vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
  useCampaignItemsQuery: () => ({ data: undefined }),
  useCampaignSpellsQuery: () => ({ data: undefined }),
}));

const withLevelUps = (levelUps: unknown[]): Character => fifthEditionCharacter({ levelUps });

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Sheet menu' }));
const entry = (name: string) => screen.queryByRole('menuitem', { name });

describe('the sheet\'s level-up entries', () => {
  it('shows no undo while the history is empty', () => {
    render(<WideSheet character={withLevelUps([])} onLevelUp={vi.fn()} onUndoLevelUp={vi.fn()} />);
    openMenu();
    expect(entry('Level up')).toBeInTheDocument();
    expect(entry('Undo level-up')).not.toBeInTheDocument();
  });

  it('shows undo once a level-up is recorded', () => {
    render(<WideSheet character={withLevelUps([{ level: 2 }])} onLevelUp={vi.fn()} onUndoLevelUp={vi.fn()} />);
    openMenu();
    expect(entry('Undo level-up')).toBeInTheDocument();
  });

  it('shows neither without the handlers (a reader, or no campaign)', () => {
    render(<WideSheet character={withLevelUps([{ level: 2 }])} />);
    openMenu();
    expect(entry('Notes')).toBeInTheDocument();
    expect(entry('Level up')).not.toBeInTheDocument();
    expect(entry('Undo level-up')).not.toBeInTheDocument();
  });
});
