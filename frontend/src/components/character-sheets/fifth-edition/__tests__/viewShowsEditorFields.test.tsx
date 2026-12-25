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
import { InventoryList } from '../components/InventoryList';
import { FIFTH_EDITION_SHEET, fifthEditionCharacter } from './fifthEditionFixture';

const stats = FIFTH_EDITION_SHEET.stats as Record<string, { score: number; modifier: number }>;

describe('the inventory', () => {
  it("shows an item's value when its row is opened", () => {
    render(<InventoryList inventory={[{ name: 'Silvered dagger', quantity: 1, weight: 1, value: 102.5 }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Details of Silvered dagger' }));
    expect(screen.getByText(/Value 102.5 gp/)).toBeInTheDocument();
  });

  it('weighs the load against the carrying capacity Strength gives, and names push, drag or lift', () => {
    render(<InventoryList inventory={[]} strengthScore={14} />);
    const note = screen.getByText('0 / 210 lb');
    expect(note).toHaveAttribute('title', 'Push, drag or lift 420 lb');
    // The attunement count is the equipment block's, not the inventory's.
    expect(screen.queryByText(/attuned/)).toBeNull();
  });

  it('hides the weight and the capacity when the campaign does not track encumbrance', () => {
    render(<InventoryList inventory={[{ name: 'Anvil', quantity: 1, weight: 50 }]} strengthScore={14} showWeight={false} />);
    expect(screen.queryByText(/lb$/)).toBeNull();
  });
});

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
    fireEvent.click(screen.getByRole('menuitem', { name: 'Notes' }));
    expect(within(screen.getByRole('dialog')).getByText('Player').parentElement!.textContent).toBe('PlayerRobin');
  });
});
