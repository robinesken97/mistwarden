/**
 * GM tools' Walls tab: the modes, one Snap control in place of two boxes,
 * the colour grid, the clear that asks twice behind More, and the selection that takes the card.
 */

import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import GmWallControls, { type GmWallControlsProps } from '../GmWallControls';
import { choose, radio } from '@/test/railCards';
import { chooseOption } from '@/test/select';

function renderTab(over: Partial<GmWallControlsProps> = {}) {
  const props: GmWallControlsProps = {
    wallMode: null,
    onWallModeChange: vi.fn(),
    wallType: 'wall',
    onWallTypeChange: vi.fn(),
    snapToGrid: true,
    onSnapToGridChange: vi.fn(),
    snapToEndpoint: false,
    onSnapToEndpointChange: vi.fn(),
    wallCount: 3,
    onClearAll: vi.fn(),
    wallColor: '#f97316',
    onWallColorChange: vi.fn(),
    ...over,
  };
  render(<GmWallControls {...props} />);
  return props;
}

it('arms a mode, and a press on the armed one puts it down', () => {
  const props = renderTab({ wallMode: 'wall-draw' });
  choose('Tool', 'Polygon');
  expect(props.onWallModeChange).toHaveBeenLastCalledWith('wall-polygon');
  choose('Tool', 'Draw');
  expect(props.onWallModeChange).toHaveBeenLastCalledWith(null);
});

it('shows Snap as one choice, grid winning over endpoints as the old boxes did', () => {
  renderTab({ snapToGrid: true, snapToEndpoint: true });
  expect(radio('Snap', 'Grid')).toHaveAttribute('aria-checked', 'true');
});

it('sets both old flags from one Snap choice', () => {
  const props = renderTab();
  choose('Snap', 'Endpoints');
  expect(props.onSnapToGridChange).toHaveBeenLastCalledWith(false);
  expect(props.onSnapToEndpointChange).toHaveBeenLastCalledWith(true);
  choose('Snap', 'Off');
  expect(props.onSnapToGridChange).toHaveBeenLastCalledWith(false);
  expect(props.onSnapToEndpointChange).toHaveBeenLastCalledWith(false);
});

it('offers the draw type only while a drawing mode is armed', () => {
  renderTab();
  expect(screen.queryByRole('combobox', { name: 'New walls' })).toBeNull();
});

it('sets the draw type from its select', () => {
  const props = renderTab({ wallMode: 'wall-brush' });
  chooseOption(screen.getByRole('combobox', { name: 'New walls' }), 'door-closed');
  expect(props.onWallTypeChange).toHaveBeenCalledWith('door-closed');
});

it('picks a named colour, and takes a typed hex once it is whole', () => {
  const props = renderTab();
  choose('Color', 'Red');
  expect(props.onWallColorChange).toHaveBeenLastCalledWith('#ef4444');
  fireEvent.click(screen.getByLabelText('Pick a custom colour'));
  const hex = screen.getByRole('textbox', { name: 'Custom colour hex code' });
  fireEvent.change(hex, { target: { value: '#12' } });
  expect(props.onWallColorChange).toHaveBeenCalledTimes(1);
  fireEvent.change(hex, { target: { value: '123ABC' } });
  expect(props.onWallColorChange).toHaveBeenLastCalledWith('#123abc');
});

it('clears all walls on the second press only', () => {
  const props = renderTab();
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Clear all (3)' }));
  expect(props.onClearAll).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Press again to clear all walls.' }));
  expect(props.onClearAll).toHaveBeenCalledTimes(1);
});

it('gives the card to a chosen wall: tool, snap and colour are away until it is let go', () => {
  renderTab({ wallMode: 'wall-select', selectedCount: 1, selectedSegmentType: 'wall' });
  expect(screen.getByRole('combobox', { name: 'Type' })).toBeTruthy();
  expect(screen.queryByRole('radiogroup', { name: 'Tool' })).toBeNull();
  expect(screen.queryByRole('radiogroup', { name: 'Snap' })).toBeNull();
  expect(screen.queryByRole('radiogroup', { name: 'Color' })).toBeNull();
});

it('shows one selected door\'s lock: its DC, and Arcane Lock with the DC it makes (D3)', () => {
  const props = renderTab({
    wallMode: 'wall-select', selectedCount: 1, selectedSegmentType: 'door-locked',
    selectedDoorLock: { lockDc: 15, arcaneLock: true, suppressedRounds: 0 }, onSelectedDoorLockChange: vi.fn(),
  });
  expect(screen.getByText('DC 25 with the spell.')).toBeTruthy();
  chooseOption(screen.getByRole('combobox', { name: 'Lock DC' }), '20');
  expect(props.onSelectedDoorLockChange).toHaveBeenLastCalledWith({ lockDc: 20 });
  chooseOption(screen.getByRole('combobox', { name: 'Lock DC' }), '');
  expect(props.onSelectedDoorLockChange).toHaveBeenLastCalledWith({ lockDc: null });
  fireEvent.click(screen.getByRole('switch', { name: 'Arcane Lock' }));
  expect(props.onSelectedDoorLockChange).toHaveBeenLastCalledWith({ arcaneLock: false });
});

it('shows no lock for a selection that is no single door', () => {
  renderTab({ wallMode: 'wall-select', selectedCount: 2, selectedSegmentType: 'wall', selectedDoorLock: null });
  expect(screen.queryByRole('combobox', { name: 'Lock DC' })).toBeNull();
  expect(screen.queryByRole('switch', { name: 'Arcane Lock' })).toBeNull();
});

it('sets a door secret or stuck and its DCs, the Find DC only for a secret one', () => {
  const plain = { lockDc: null, arcaneLock: false, suppressedRounds: 0 };
  const change = vi.fn();
  const at = { wallMode: 'wall-select' as const, selectedCount: 1, selectedSegmentType: 'door-locked' as const, onSelectedDoorLockChange: change };
  renderTab({ ...at, selectedDoorLock: plain });
  expect(screen.queryByRole('combobox', { name: 'Find DC' })).toBeNull();
  fireEvent.click(screen.getByRole('switch', { name: 'Secret' }));
  fireEvent.click(screen.getByRole('switch', { name: 'Stuck' }));
  chooseOption(screen.getByRole('combobox', { name: 'Break DC' }), '18');
  expect(change.mock.calls).toEqual([[{ secret: true }], [{ stuck: true }], [{ breakDc: 18 }]]);
});

it('takes the DCs of a secret, stuck door off again', () => {
  const change = vi.fn();
  renderTab({ wallMode: 'wall-select', selectedCount: 1, selectedSegmentType: 'door-locked', onSelectedDoorLockChange: change, selectedDoorLock: { lockDc: 12, arcaneLock: false, suppressedRounds: 0, breakDc: 18, stuck: true, secret: true, findDc: 15 } });
  chooseOption(screen.getByRole('combobox', { name: 'Find DC' }), 'No DC');
  chooseOption(screen.getByRole('combobox', { name: 'Break DC' }), 'As the lock');
  fireEvent.click(screen.getByRole('switch', { name: 'Secret' }));
  fireEvent.click(screen.getByRole('switch', { name: 'Stuck' }));
  expect(change.mock.calls).toEqual([[{ findDc: null }], [{ breakDc: null }], [{ secret: false }], [{ stuck: false }]]);
});
