// Added for Mistwarden on 2027-01-01.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ScoreParts, { type ScorePart } from '../ScoreParts';

const ELF: ScorePart = { id: 'elf', source: 'High Elf', what: 'Ability Score Increase', amount: 1, standard: 1, symbol: null };
const WIZARD: ScorePart = { id: 'wizard', source: 'Wizard 4', what: 'Ability Score Improvement', amount: 2, standard: 2, symbol: null };
const names = () => screen.queryAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);

afterEach(() => vi.unstubAllGlobals());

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
    expect(onParts).toHaveBeenLastCalledWith([{ ...ELF, removed: true }, WIZARD]);
    await userEvent.click(screen.getByRole('button', { name: 'Bonus with a custom source' }));
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it('leads back to the default, and only what differs from it', async () => {
    const onBase = vi.fn(), onParts = vi.fn();
    const OWN: ScorePart = { id: 'own', source: 'Blessing', what: 'Custom', amount: 1, symbol: null };
    render(<ScoreParts ability="intelligence" base={14} standardBase={15} parts={[{ ...ELF, removed: true }, { ...WIZARD, amount: 1 }, OWN]} onBase={onBase} onParts={onParts} />);
    // 14 + 1 + 1: what is removed counts for nothing and can only come back.
    expect(screen.getByText('16')).toBeInTheDocument();
    expect(names().filter((n) => /back to|Remove/.test(n!))).toEqual(['Base back to 15', 'High Elf back to +1', 'Wizard 4 back to +2', 'Remove Wizard 4', 'Remove Blessing']);
    await userEvent.click(screen.getByTitle('Back to 15.'));
    expect(onBase).toHaveBeenCalledWith(15);
    await userEvent.click(screen.getByTitle('Back to +1.'));
    expect(onParts.mock.lastCall![0][0]).toEqual(ELF);
    await userEvent.click(screen.getByTitle('Back to +2.'));
    expect(onParts.mock.lastCall![0][1]).toEqual(WIZARD);
    await userEvent.click(screen.getByRole('button', { name: 'Remove Blessing' }));
    expect(onParts.mock.lastCall![0]).toHaveLength(2);
  });

  it('names the default in the second line for a finger, which has no tooltip, and a removed bonus says it once', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<ScoreParts ability="intelligence" base={14} standardBase={15} parts={[{ ...ELF, removed: true }, { ...WIZARD, amount: 1 }]} onBase={vi.fn()} onParts={vi.fn()} />);
    expect(screen.getAllByText(/^Default/).map((e) => e.textContent)).toEqual(['Default 15.', 'Default +2.']);
  });

  it('gives a player the way back for Base only', () => {
    render(<ScoreParts ability="intelligence" base={14} standardBase={15} parts={[{ ...WIZARD, amount: 1 }]} onBase={vi.fn()} />);
    expect(names()).toEqual(['Base lower', 'Base raise', 'Base back to 15']);
  });

  it('shows the sum before and after a level’s improvement', () => {
    render(<ScoreParts ability="intelligence" base={15} parts={[ELF, { ...WIZARD, added: true }]} />);
    expect(screen.getByText('16')).toBeInTheDocument();
    expect(screen.getByText('18')).toBeInTheDocument();
    expect(screen.getByText('Modifier +3 → +4')).toBeInTheDocument();
    expect(names()).toEqual([]);
  });
});
