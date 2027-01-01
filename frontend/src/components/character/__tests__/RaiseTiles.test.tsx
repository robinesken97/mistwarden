// Added for Mistwarden on 2026-12-25.
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RaiseTiles, { nextPicks } from '../RaiseTiles';

const SCORES = { strength: 8, dexterity: 16, constitution: 13, intelligence: 19, wisdom: 13, charisma: 20 };

describe('the tiles of an ability score improvement', () => {
  it('a press picks, a second takes it back, and a full choice gives up the older pick', () => {
    expect(nextPicks([], 'wisdom', 1)).toEqual(['wisdom']);
    expect(nextPicks(['wisdom'], 'strength', 1)).toEqual(['strength']);
    expect(nextPicks(['wisdom'], 'wisdom', 1)).toEqual([]);
    expect(nextPicks(['wisdom'], 'strength', 2)).toEqual(['wisdom', 'strength']);
    expect(nextPicks(['wisdom', 'strength'], 'dexterity', 2)).toEqual(['strength', 'dexterity']);
  });

  it('shows the modifier over the score, a picked one before and after, stops at 20 and refuses a score that is there', async () => {
    const onPick = vi.fn();
    render(<RaiseTiles scores={SCORES} picked={['dexterity']} places={1} label="Level 4" onPick={onPick} />);
    expect(screen.getByRole('button', { name: 'Level 4: +2 to dexterity' })).toHaveTextContent('+416 → 18');
    expect(screen.getByRole('button', { name: 'Level 4: +2 to dexterity' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Level 4: +2 to intelligence' })).toHaveTextContent('+419');
    expect(screen.getByRole('button', { name: 'Level 4: +2 to charisma' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Level 4: +2 to charisma' })).toHaveTextContent('+520Max');
    await userEvent.click(screen.getByRole('button', { name: 'Level 4: +2 to wisdom' }));
    expect(onPick).toHaveBeenCalledWith(['wisdom']);
  });

  it('with whole, a score that cannot take both points is off', () => {
    render(<RaiseTiles scores={SCORES} picked={[]} places={1} label="Level 4" onPick={vi.fn()} whole />);
    expect(screen.getByRole('button', { name: 'Level 4: +2 to intelligence' })).toBeDisabled();
  });
});
