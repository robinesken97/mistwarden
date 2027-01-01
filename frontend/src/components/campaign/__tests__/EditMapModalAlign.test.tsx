/**
 * Edit Map with a grid laid on the picture: Align on map fills the grid, the
 * offsets and the picture's own size, which are saved as a pair; the scene is
 * told what a changed grid does to its tokens; a grid size changed by hand
 * keeps the picture's size in step; and a map with a grid of its own hides
 * the lines for everyone.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { Asset, CampaignMap, UpdateMapRequest } from '@/types';

const updateMap = vi.fn();
vi.mock('@/services/map.service', () => ({
  default: { getMap: () => Promise.resolve({}), updateMap: (...a: unknown[]) => updateMap(...a) },
}));
vi.mock('@/services/api', () => {
  const client = { getAssetUrl: (id: string) => `/api/assets/maps/${id}`, getAssetThumbnailUrl: (id: string) => `/api/assets/maps/${id}/thumbnail` };
  return { api: client, default: client };
});
vi.mock('@/utils/detectMapGrid', () => ({ detectMapGrid: vi.fn().mockResolvedValue(null) }));
vi.mock('@/components/assets/AssetPicker', () => ({
  default: ({ label, onSelect }: { label: string; onSelect: (a: Asset | null) => void }) => (
    <button type="button" onClick={() => onSelect({ id: 'new-picture' } as Asset)}>{`Pick ${label}`}</button>
  ),
}));
// The aligning view draws on a canvas; here it only hands back a grid.
vi.mock('../GridAlign', () => ({
  default: ({ onApply, cellsAcross }: { onApply: (r: unknown) => void; cellsAcross: number }) => (
    <div>
      <span>{`guess ${cellsAcross}`}</span>
      <button
        type="button"
        onClick={() => onApply({
          gridType: 'hexPointy', gridSize: 117.35, gridOffsetX: 23.4, gridOffsetY: 11.7, width: 28, height: 21,
          pictureWidth: 3200, pictureHeight: 2400, pitch: 117.35, offAxis: 0,
        })}
      >
        Use this grid
      </button>
    </div>
  ),
}));

import EditMapModal from '../EditMapModal';

const token = (i: number) => ({ id: `t${i}`, name: `Scout ${i}`, position: { x: i, y: i } });
const map = {
  id: 'map-1', name: 'Crossing', imageUrl: '/api/assets/maps/old-picture', width: 20, height: 15, gridSize: 50,
  feetPerSquare: 5, diagonalRule: 'flat', lightingEnabled: false, fogEnabled: true, globalIllumination: true, explorationEnabled: true,
  spiritLayerUrl: null, tokens: [token(1), token(2), token(3)],
} as unknown as CampaignMap;

function sent(): UpdateMapRequest {
  expect(updateMap).toHaveBeenCalledTimes(1);
  return updateMap.mock.calls[0][2] as UpdateMapRequest;
}

beforeEach(() => {
  updateMap.mockReset().mockImplementation(async (_c: string, _id: string, data: UpdateMapRequest) => ({ ...map, ...data }));
});

describe('Edit Map, Align on map', () => {
  it('saves the aligned grid with the picture size as a pair', async () => {
    render(<EditMapModal isOpen map={map} campaignId="c" onClose={vi.fn()} onUpdated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Align on map' }));
    expect(screen.getByText('guess 20')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Use this grid'));
    // Back in the form, which shows the offsets as decimals, and tells what the save does to the scene.
    expect((screen.getByLabelText('Grid offset X') as HTMLInputElement).value).toBe('23.4');
    expect((screen.getByLabelText('Grid offset Y') as HTMLInputElement).value).toBe('11.7');
    expect(screen.getByTestId('grid-change-notice')).toHaveTextContent('3 tokens will be re-snapped to the nearest cell of the new grid.');
    expect(screen.getByTestId('grid-change-notice')).toHaveTextContent('Walls, lights, drawings, fog and explored areas stay where they are on the picture.');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateMap).toHaveBeenCalled());
    expect(sent()).toEqual({
      width: 28, height: 21, gridSize: 117.35, gridType: 'hexPointy', gridOffsetX: 23.4, gridOffsetY: 11.7, pictureWidth: 3200, pictureHeight: 2400,
    });
  });

  it('is "Fit the grid" while aligning, and its X leaves the fitting, not the dialog', () => {
    const onClose = vi.fn();
    render(<EditMapModal isOpen map={map} campaignId="c" onClose={onClose} onUpdated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Align on map' }));
    expect(screen.getByRole('dialog', { name: 'Fit the grid' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(screen.getByRole('dialog', { name: 'Edit scene' })).toBeInTheDocument();
    expect(screen.queryByText('guess 20')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('has no warning for a form whose grid is as it was', () => {
    render(<EditMapModal isOpen map={map} campaignId="c" onClose={vi.fn()} onUpdated={vi.fn()} />);
    expect(screen.queryByTestId('grid-change-notice')).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Scene name'), { target: { value: 'Crossing 2' } });
    expect(screen.queryByTestId('grid-change-notice')).not.toBeInTheDocument();
  });

  it('keeps the picture in step when the grid size alone is changed by hand', async () => {
    const aligned = { ...map, gridSize: 100, pictureWidth: 2000, pictureHeight: 1500 } as CampaignMap;
    render(<EditMapModal isOpen map={aligned} campaignId="c" onClose={vi.fn()} onUpdated={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Grid size (px)'), { target: { value: '117.35' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateMap).toHaveBeenCalled());
    expect(sent()).toEqual({ gridSize: 117.35, pictureWidth: 2347, pictureHeight: 1760.25 });
  });

  it('sends the picture back to stretched with a new picture', async () => {
    const aligned = { ...map, pictureWidth: 2000, pictureHeight: 1500 } as CampaignMap;
    render(<EditMapModal isOpen map={aligned} campaignId="c" onClose={vi.fn()} onUpdated={vi.fn()} />);
    fireEvent.click(screen.getByText('Pick Map image'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateMap).toHaveBeenCalled());
    expect(sent()).toEqual({ imageUrl: 'new-picture', pictureWidth: null, pictureHeight: null });
  });

  // The same name and the same way round as in the map's Grid card.
  it('turns the grid lines off for everyone, for a picture with a grid of its own', async () => {
    render(<EditMapModal isOpen map={map} campaignId="c" onClose={vi.fn()} onUpdated={vi.fn()} />);
    const lines = screen.getByRole('switch', { name: 'Grid lines' });
    expect(lines).toBeChecked();
    fireEvent.click(lines);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateMap).toHaveBeenCalled());
    expect(sent()).toEqual({ gridLinesHidden: true });
  });
});
