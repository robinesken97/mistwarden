/**
 * GM tools' Fog tab: the scene's switch, the tools while it is on, and the
 * bulk actions behind More that ask twice.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import GmFogControls, { type FogToolMode } from '../GmFogControls';
import type { FogShape } from '../map/tools/useFogTool';
import { choose, pressMenu, pressMore, radio, switchOf, turn } from '@/test/railCards';

function renderTab(over: Partial<{ fogMode: FogToolMode; fogEnabled: boolean; fogShape: FogShape; onResetExploration: () => void }> = {}) {
  const props = {
    fogMode: null as FogToolMode,
    onFogModeChange: vi.fn(),
    onRevealAll: vi.fn(),
    onHideAll: vi.fn(),
    fogEnabled: true,
    onFogEnabledChange: vi.fn(),
    onFogShapeChange: vi.fn(),
    onBrushSquaresChange: vi.fn(),
    ...over,
  };
  render(<GmFogControls {...props} />);
  return props;
}

describe('GmFogControls', () => {
  it('offers the modes, shapes and bulk actions while fog is on', () => {
    renderTab();
    expect(switchOf('Fog')).toBeChecked();
    expect(radio('Mode', 'Reveal')).toBeTruthy();
    expect(radio('Shape', 'Box')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('menuitem', { name: 'Reveal all' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Hide all' })).toBeTruthy();
  });

  it('replaces the tools with an explanation while fog is off', () => {
    renderTab({ fogEnabled: false });
    expect(switchOf('Fog')).not.toBeChecked();
    expect(screen.queryByRole('radiogroup', { name: 'Mode' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
    expect(screen.getByText(/Players see the whole map/)).toBeTruthy();
  });

  it('turning fog off puts an armed tool down and reports the change', () => {
    const props = renderTab({ fogMode: 'fog-reveal' });
    turn('Fog', false);
    expect(props.onFogModeChange).toHaveBeenCalledWith(null);
    expect(props.onFogEnabledChange).toHaveBeenCalledWith(false);
  });

  it('turning fog on reports the change and leaves the tool alone', () => {
    const props = renderTab({ fogEnabled: false });
    turn('Fog', true);
    expect(props.onFogEnabledChange).toHaveBeenCalledWith(true);
    expect(props.onFogModeChange).not.toHaveBeenCalled();
  });

  it('arms a mode, and a press on the armed one puts it down', () => {
    const props = renderTab({ fogMode: 'fog-reveal' });
    choose('Mode', 'Hide');
    expect(props.onFogModeChange).toHaveBeenLastCalledWith('fog-hide');
    choose('Mode', 'Reveal');
    expect(props.onFogModeChange).toHaveBeenLastCalledWith(null);
  });

  it('shows the help only while a mode is armed', () => {
    renderTab();
    expect(screen.queryByText(/Esc or right-drag cancels/)).toBeNull();
  });

  it('offers Brush size only with the brush, in squares', () => {
    renderTab();
    expect(screen.queryByRole('radiogroup', { name: 'Brush size' })).toBeNull();
  });

  it('sets the brush size in squares', () => {
    const props = renderTab({ fogShape: 'brush' });
    choose('Brush size', 'Large');
    expect(props.onBrushSquaresChange).toHaveBeenCalledWith(2);
  });

  it('reveals the whole map on the second press only', () => {
    const props = renderTab();
    pressMore('Reveal all');
    expect(props.onRevealAll).not.toHaveBeenCalled();
    pressMenu('Press again to reveal all.');
    expect(props.onRevealAll).toHaveBeenCalledTimes(1);
  });

  it('offers to reset explored areas only when there is memory to forget', () => {
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.queryByRole('menuitem', { name: 'Reset explored areas' })).toBeNull();
  });

  it('resets explored areas on the second press', () => {
    const onResetExploration = vi.fn();
    renderTab({ onResetExploration });
    pressMore('Reset explored areas');
    expect(onResetExploration).not.toHaveBeenCalled();
    pressMenu('Press again to reset explored areas.');
    expect(onResetExploration).toHaveBeenCalledTimes(1);
  });

  // An iPad has neither key nor right button.
  it('names the keys that cancel only where there is a mouse', () => {
    const { unmount } = render(<GmFogControls fogMode="fog-reveal" onFogModeChange={vi.fn()} onRevealAll={vi.fn()} onHideAll={vi.fn()} fogEnabled onFogEnabledChange={vi.fn()} />);
    expect(screen.getByText(/Esc or right-drag cancels/)).toBeInTheDocument();
    unmount();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    try {
      renderTab({ fogMode: 'fog-reveal' });
      expect(screen.getByText(/Tap a single square/)).toBeInTheDocument();
      expect(screen.queryByText(/Esc/)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
