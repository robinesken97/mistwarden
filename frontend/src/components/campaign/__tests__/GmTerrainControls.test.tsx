// Added for Mistwarden on 2026-12-14 (terrain mock 5 and 6).
/** GM tools' Terrain tab: the paint switch, the count of marked squares, and Clear all asked once ("Confirm?", as Fog's Reveal all). */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import GmTerrainControls from '../GmTerrainControls';

const renderTab = (count: number, painting = false) => {
  const props = { painting, onPaintingChange: vi.fn(), count, onClearAll: vi.fn() };
  render(<GmTerrainControls {...props} />);
  return props;
};

describe('GmTerrainControls', () => {
  it('turns the paint on with its switch', () => {
    const props = renderTab(0);
    fireEvent.click(screen.getByRole('switch', { name: 'Paint difficult terrain' }));
    expect(props.onPaintingChange).toHaveBeenCalledWith(true);
  });

  it('shows no count and no Clear all while nothing is marked', () => {
    renderTab(0);
    expect(screen.queryByRole('button', { name: /Clear all/ })).toBeNull();
    expect(screen.queryByText(/marked/)).toBeNull();
  });

  it('asks once before Clear all, and a press elsewhere puts the question back', () => {
    const props = renderTab(9, true);
    expect(screen.getByText('9 squares marked')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Clear all' });
    fireEvent.click(button);
    expect(props.onClearAll).not.toHaveBeenCalled();
    expect(button.textContent).toBe('Confirm?');
    fireEvent.blur(button);
    expect(button.textContent).toBe('Clear all');
    fireEvent.click(button);
    fireEvent.click(button);
    expect(props.onClearAll).toHaveBeenCalledTimes(1);
  });
});
