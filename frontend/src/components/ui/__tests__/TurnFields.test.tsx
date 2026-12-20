import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TurnFields from '../TurnFields';

const base = { action: false, bonus: true, reaction: false, movementFt: 10 };

describe('TurnFields', () => {
  it('shows three columns and no Movement while the rule is off', () => {
    render(<TurnFields {...base} counted={false} />);
    expect(screen.getByRole('group', { name: 'This turn' }).className).toContain('grid-cols-3');
    expect(screen.queryByText('Movement')).toBeNull();
  });

  it('says the feet moved without a budget, and no bar', () => {
    const { container } = render(<TurnFields {...base} budgetFt={null} />);
    expect(screen.getByText('Moved 10 ft')).toBeTruthy();
    expect(container.querySelector('span.bg-brand')).toBeNull();
  });

  it('shows 0 and the moved feet of the budget with a bar', () => {
    const { container, rerender } = render(<TurnFields {...base} movementFt={0} budgetFt={30} />);
    expect(screen.getByText('0 / 30 ft')).toBeTruthy();
    expect((container.querySelector('span.bg-brand') as HTMLElement).style.width).toBe('0%');
    rerender(<TurnFields {...base} movementFt={10} budgetFt={30} />);
    expect(screen.getByText('10 / 30 ft')).toBeTruthy();
    expect((container.querySelector('span.bg-brand') as HTMLElement).style.width).toMatch(/^33\./);
  });

  it('keeps a control name in both states, state in aria-pressed and description', async () => {
    const onToggle = vi.fn();
    render(<TurnFields {...base} onToggle={onToggle} />);
    const bonus = screen.getByRole('button', { name: 'Bonus action', pressed: true });
    expect(bonus.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(bonus.getAttribute('aria-describedby')!)?.textContent).toBe('Used');
    expect(screen.getByRole('button', { name: 'Action', pressed: false })).toBeTruthy();
    await userEvent.click(bonus);
    expect(onToggle).toHaveBeenCalledWith('bonus');
  });

  it('makes Movement no button', () => {
    render(<TurnFields {...base} budgetFt={30} onToggle={() => {}} />);
    expect(screen.getAllByRole('button')).toHaveLength(3);
  });
});
