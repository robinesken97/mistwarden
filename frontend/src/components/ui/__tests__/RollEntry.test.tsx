import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import RollEntry from '../RollEntry';

describe('RollEntry', () => {
  it('a formula without dice keeps the grid and leaves the die slot empty', () => {
    render(<RollEntry expression="5" headline="5" label="Damage 5" />);
    const grid = screen.getByText('5').closest('.grid')!;
    expect(grid.children).toHaveLength(2);
    expect(grid.querySelector('button')).toBeNull();
  });
  it('a formula with dice shows its die', () => {
    render(<RollEntry expression="1d8+2" headline="1d8 +2" label="Damage 1d8+2" />);
    expect(screen.getByText('1d8 +2').closest('.grid')!.querySelector('button')).not.toBeNull();
  });
});
