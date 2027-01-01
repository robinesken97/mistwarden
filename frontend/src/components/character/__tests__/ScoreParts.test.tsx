// Added for Mistwarden on 2027-01-01.
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ScoreParts, { type ScorePart } from '../ScoreParts';

const ELF: ScorePart = { id: 'elf', source: 'High Elf', what: 'Species', amount: 1, symbol: null };
const WIZARD: ScorePart = { id: 'wizard', source: 'Wizard 4', what: 'Improvement', amount: 2, symbol: null };
const names = () => screen.queryAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);

describe('ScoreParts', () => {
  it('adds up, and a player changes only Base', async () => {
    const onBase = vi.fn();
    render(<ScoreParts ability="intelligence" base={15} parts={[ELF, WIZARD]} onBase={onBase} />);
    expect(screen.getByText('18')).toBeInTheDocument();
    expect(screen.getByText('Modifier +4')).toBeInTheDocument();
    expect(names()).toEqual(['Base lower', 'Base raise']);
    await userEvent.click(screen.getByRole('button', { name: 'Base raise' }));
    expect(onBase).toHaveBeenCalledWith(16);
  });

  it('lets the DM correct, remove and add a bonus', async () => {
    const onParts = vi.fn(), onAdd = vi.fn();
    render(<ScoreParts ability="intelligence" base={15} parts={[ELF, WIZARD]} onBase={vi.fn()} onParts={onParts} onAdd={onAdd} />);
    await userEvent.click(screen.getByRole('button', { name: 'Wizard 4 lower' }));
    expect(onParts).toHaveBeenLastCalledWith([ELF, { ...WIZARD, amount: 1 }]);
    await userEvent.click(screen.getByRole('button', { name: 'Remove High Elf' }));
    expect(onParts).toHaveBeenLastCalledWith([WIZARD]);
    await userEvent.click(screen.getByRole('button', { name: 'Bonus with a custom source' }));
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it('shows the sum before and after a level’s improvement', () => {
    render(<ScoreParts ability="intelligence" base={15} parts={[ELF, { ...WIZARD, added: true }]} />);
    expect(screen.getByText('16')).toBeInTheDocument();
    expect(screen.getByText('18')).toBeInTheDocument();
    expect(screen.getByText('Modifier +3 → +4')).toBeInTheDocument();
    expect(names()).toEqual([]);
  });
});
