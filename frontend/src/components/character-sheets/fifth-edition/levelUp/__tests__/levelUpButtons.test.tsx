// Added for Mistwarden on 2026-12-06.
/** The sheet offers "Level up" when it may, and "Undo last level-up" only while there is one to undo. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FifthEditionCharacterView } from '../../FifthEditionCharacterView';
import { fifthEditionCharacter } from '../../__tests__/fifthEditionFixture';
import type { Character } from '@/types';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

const withLevelUps = (levelUps: unknown[]): Character => fifthEditionCharacter({ levelUps });

describe('the sheet\'s level-up buttons', () => {
  it('shows no undo while the history is empty', () => {
    render(<FifthEditionCharacterView character={withLevelUps([])} onLevelUp={vi.fn()} onUndoLevelUp={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Level up' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo last level-up' })).not.toBeInTheDocument();
  });

  it('shows undo once a level-up is recorded', () => {
    render(<FifthEditionCharacterView character={withLevelUps([{ level: 2 }])} onLevelUp={vi.fn()} onUndoLevelUp={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Undo last level-up' })).toBeInTheDocument();
  });

  it('shows neither without the handlers (a reader, or no campaign)', () => {
    render(<FifthEditionCharacterView character={withLevelUps([{ level: 2 }])} />);
    expect(screen.queryByRole('button', { name: 'Level up' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo last level-up' })).not.toBeInTheDocument();
  });
});
