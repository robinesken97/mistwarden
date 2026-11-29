import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CheckChip from '../CheckChip';

it('is a real checkbox named by its text that a press toggles', () => {
  const onChange = vi.fn();
  render(<CheckChip checked={false} onChange={(e) => onChange(e.target.checked)}>Remember me</CheckChip>);
  fireEvent.click(screen.getByText('Remember me'));
  expect(onChange).toHaveBeenCalledWith(true);
  expect(screen.getByRole('checkbox', { name: 'Remember me' })).not.toBeChecked();
});

it('is named by its aria-label when it has no text', () => {
  render(<CheckChip checked aria-label="Death save success 1" onChange={() => {}} />);
  expect(screen.getByRole('checkbox', { name: 'Death save success 1' })).toBeChecked();
});
