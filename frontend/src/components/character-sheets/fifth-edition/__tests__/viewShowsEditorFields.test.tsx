/**
 * The 5E read-only sheet shows what the editor records.
 *
 * An item's value and the player's name were typed or filled in through the
 * editor and shown nowhere else, and the sheet gave no carrying capacity,
 * which the rules work out from Strength: 15 times the score, and twice that
 * to push, drag or lift (SRD 5.1, "Lifting and Carrying").
 */
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import WideSheet from '@/test/wideSheet';
import { FIFTH_EDITION_SHEET, fifthEditionCharacter } from './fifthEditionFixture';

const stats = FIFTH_EDITION_SHEET.stats as Record<string, { score: number; modifier: number }>;

describe('the read-only sheet', () => {
  it("works the carrying capacity out from the character's Strength", () => {
    render(<WideSheet character={fifthEditionCharacter({ stats: { ...stats, strength: { score: 16, modifier: 3 } } })} />);
    expect(screen.getByText(/^[0-9]+ \/ 240 lb$/)).toBeInTheDocument();
  });

  it('hides the carry line from the whole sheet when the campaign does not track encumbrance', () => {
    render(<WideSheet trackEncumbrance={false} character={fifthEditionCharacter({ stats: { ...stats, strength: { score: 16, modifier: 3 } } })} />);
    expect(screen.queryByText(/lb$/)).toBeNull();
  });

  it('names the player', () => {
    render(<WideSheet character={fifthEditionCharacter({ playerName: 'Robin' })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sheet menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Biography' }));
    expect(within(screen.getByRole('dialog')).getByText('Player').parentElement!.textContent).toBe('PlayerRobin');
  });
});
