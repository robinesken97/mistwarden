import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RollEntry from '../RollEntry';

describe('RollEntry', () => {
  it('a formula without dice keeps the grid and leaves the die slot empty', () => {
    render(<RollEntry expression="5" headline="5" label="Damage 5" />);
    const grid = screen.getByText('5').closest('.grid')!;
    expect(grid.children).toHaveLength(2);
    expect(grid.querySelector('button')).toBeNull();
  });
  it('a formula with dice shows its die', () => {
    render(<RollEntry expression="1d8+2" headline="1d8 + 2" label="Damage 1d8+2" />);
    const term = document.querySelector('[data-dice-term]')!;
    expect(term).toHaveTextContent('1d8 + 2');
    expect(term.closest('.grid')!.querySelector('button')).not.toBeNull();
  });
  it('the line under the formula stands 12 px of ink below it and is trimmed to its capitals', () => {
    render(<RollEntry expression="1d8+2" headline="1d8 + 2" label="Damage" >Slashing</RollEntry>);
    const line = screen.getByText('Slashing');
    expect(line).toHaveClass('mt-3');
    expect(line.className).toContain('text-box:trim-both_cap_alphabetic');
  });
  describe('a fixed damage ("5 Bludgeoning")', () => {
    it('gets the die button\'s square with the damage type\'s symbol, and pressing it rolls', () => {
      const onRoll = vi.fn();
      render(<RollEntry expression="5" headline="5" label="Damage 5" damageType="bludgeoning" onRoll={onRoll} />);
      const button = screen.getByRole('button', { name: 'Damage 5' });
      expect(button).toHaveClass('size-11', 'rounded-xl');
      expect(button.querySelector('svg')).not.toBeNull();
      fireEvent.click(button);
      expect(onRoll).toHaveBeenCalledTimes(1);
      expect(screen.getByText('5').closest('.grid')!.children).toHaveLength(2);
    });
    it('writes the symbol once: in the square, not behind the figure too', () => {
      const { container } = render(<RollEntry expression="5" headline="5" dice={[{ expression: '5', type: 'piercing' }]} label="Damage 5" damageType="piercing" />);
      expect(container.querySelectorAll('svg')).toHaveLength(1);
      expect(container.querySelector('[data-dice-term] svg')).toBeNull();
    });
    it('shows the square disabled where nothing can roll it, as a die is', () => {
      render(<RollEntry expression="5" headline="5" label="Damage 5" damageType="fire" />);
      expect(screen.getByRole('button', { name: 'Damage 5' })).toBeDisabled();
    });
    it('keeps the die for a formula with dice, and the empty slot for a flat number with no type', () => {
      const { unmount } = render(<RollEntry expression="1d8+2" headline="1d8 + 2" label="Damage" damageType="fire" onRoll={vi.fn()} />);
      expect(screen.getByRole('button', { name: 'Damage' }).querySelector('svg')).not.toBeNull();
      unmount();
      render(<RollEntry expression="5" headline="5" label="Damage 5" onRoll={vi.fn()} />);
      expect(screen.queryByRole('button')).toBeNull();
    });
  });
});
