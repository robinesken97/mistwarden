import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import StepTrack from '../StepTrack';

describe('StepTrack', () => {
  it('names the open step and lets only a done step be pressed', () => {
    const onBack = vi.fn();
    render(<StepTrack labels={['Welcome', 'Account', 'Review']} current={1} onBack={onBack} />);

    expect(screen.getByRole('group', { name: 'Step 2 of 3' })).toHaveTextContent('Account2 of 3');
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Back to Welcome' }));
    expect(onBack).toHaveBeenCalledWith(0);
  });
});

it('shows the flow\'s own name and no way back where it cannot jump', () => {
  render(<StepTrack name="DM tour" labels={['a', 'b', 'c']} current={2} />);
  expect(screen.getByRole('group', { name: 'Step 3 of 3' })).toHaveTextContent('DM tour3 of 3');
  expect(screen.queryByRole('button')).toBeNull();
});
