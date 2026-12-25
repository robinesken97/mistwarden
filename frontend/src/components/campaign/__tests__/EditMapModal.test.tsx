/**
 * Edit Map keeps the map's spirit layer picture unless the GM changes it.
 *
 * The dialog is opened from the Map Library's list. When that list carried
 * no spirit layer picture, the dialog showed none and sent
 * `spiritLayerUrl: null` with every save, so changing only a map's name
 * removed its spirit layer. It sends only what the GM changed; and since the
 * GM's list carries the picture, it shows it without waiting for the whole map,
 * tokens, walls and fog included, for that one field.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { Asset, CampaignMap, UpdateMapRequest } from '@/types';

const getMap = vi.fn();
const updateMap = vi.fn();
vi.mock('@/services/map.service', () => ({
  default: {
    getMap: (...a: unknown[]) => getMap(...a),
    updateMap: (...a: unknown[]) => updateMap(...a),
  },
}));
vi.mock('@/services/api', () => {
  const client = { getAssetUrl: (id: string) => `/api/assets/maps/${id}`, getAssetThumbnailUrl: (id: string) => `/api/assets/maps/${id}/thumbnail` };
  return { api: client, default: client };
});
vi.mock('@/utils/detectMapGrid', () => ({ detectMapGrid: vi.fn().mockResolvedValue(null) }));

// The picker's own asset loading is not under test: it shows what is
// selected and lets the test pick or clear.
vi.mock('@/components/assets/AssetPicker', () => ({
  default: ({ label, selectedAssetId, onSelect }: { label: string; selectedAssetId: string | null; onSelect: (a: Asset | null) => void }) => (
    <div>
      <span>{`${label}: ${selectedAssetId ?? 'none'}`}</span>
      <button type="button" onClick={() => onSelect(null)}>{`Clear ${label}`}</button>
      <button type="button" onClick={() => onSelect({ id: 'picked-asset' } as Asset)}>{`Pick ${label}`}</button>
    </div>
  ),
}));

import EditMapModal from '../EditMapModal';

const SPIRIT = 'Spirit layer image';

/** A map as the Map Library's list returns it to the GM. */
const listed = {
  id: 'map-1',
  name: 'The Sunken Crown',
  imageUrl: '/api/assets/maps/map-asset',
  width: 20,
  height: 15,
  gridSize: 50,
  feetPerSquare: 5,
  diagonalRule: 'flat',
  lightingEnabled: true,
  fogEnabled: true,
  globalIllumination: false,
  explorationEnabled: true,
  spiritLayerUrl: '/api/assets/maps/spirit-asset',
} as unknown as CampaignMap;

const full = { ...listed, tokens: [] } as unknown as CampaignMap;

function open(map: CampaignMap = listed) {
  const onUpdated = vi.fn();
  const onClose = vi.fn();
  render(<EditMapModal isOpen map={map} campaignId="campaign-1" onClose={onClose} onUpdated={onUpdated} />);
  return { onUpdated, onClose };
}

function sent(): UpdateMapRequest {
  expect(updateMap).toHaveBeenCalledTimes(1);
  return updateMap.mock.calls[0][2] as UpdateMapRequest;
}

beforeEach(() => {
  getMap.mockReset().mockResolvedValue(full);
  updateMap.mockReset().mockImplementation(async (_c: string, _id: string, data: UpdateMapRequest) => ({ ...full, ...data }));
});

describe('Edit Map and the spirit layer', () => {
  it('shows the stored spirit layer picture of a map opened from the list, without waiting for the whole map', async () => {
    // The scene's conditions read it once; nothing above them waits.
    getMap.mockReturnValue(new Promise(() => {}));
    open();
    expect(await screen.findByText(`${SPIRIT}: spirit-asset`)).toBeInTheDocument();
  });

  it('leaves the spirit layer out of a save that only renames the map', async () => {
    open();
    await screen.findByText(`${SPIRIT}: spirit-asset`);
    fireEvent.change(screen.getByPlaceholderText('Map name...'), { target: { value: 'The Drowned Crown' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updateMap).toHaveBeenCalled());
    expect(sent()).toEqual({ name: 'The Drowned Crown' });
  });

  it('leaves it out for a map listed without the picture, as an older list was', async () => {
    const { spiritLayerUrl: _dropped, ...older } = listed as unknown as Record<string, unknown>;
    open(older as unknown as CampaignMap);
    fireEvent.change(screen.getByPlaceholderText('Map name...'), { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updateMap).toHaveBeenCalled());
    expect(sent()).not.toHaveProperty('spiritLayerUrl');
  });

  it('clears the spirit layer when the DM clears it', async () => {
    open();
    await screen.findByText(`${SPIRIT}: spirit-asset`);
    fireEvent.click(screen.getByText(`Clear ${SPIRIT}`));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updateMap).toHaveBeenCalled());
    expect(sent()).toEqual({ spiritLayerUrl: null });
  });

  it('sends the picture the DM picks', async () => {
    open();
    await screen.findByText(`${SPIRIT}: spirit-asset`);
    fireEvent.click(screen.getByText(`Pick ${SPIRIT}`));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updateMap).toHaveBeenCalled());
    expect(sent()).toEqual({ spiritLayerUrl: 'picked-asset' });
  });

  it('sends the fields the DM changed, and only those', async () => {
    open();
    await screen.findByText(`${SPIRIT}: spirit-asset`);
    const fog = screen.getByRole('switch', { name: 'Fog of war' });
    expect(fog).toBeChecked();
    fireEvent.click(fog);
    fireEvent.click(screen.getByText('10 ft'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updateMap).toHaveBeenCalled());
    expect(sent()).toEqual({ fogEnabled: false, feetPerSquare: 10 });
  });
});

// The dialog's two columns are the grid's settings and the preview of that
// grid. The lighting and fog switches were cells of the same grid, so they
// pushed the preview down to the bottom of the right column, far from the
// settings it shows.
describe('Edit Map layout', () => {
  it('puts the grid preview beside the grid settings, in a two-column row of its own', async () => {
    open();
    const preview = await screen.findByText('Grid preview');
    const dimensions = screen.getByText('Size');
    const row = preview.closest('.grid');
    expect(row).not.toBeNull();
    expect(dimensions.closest('.grid')).toBe(row);
    expect(row?.children).toHaveLength(2);
  });

  // As sketched (bibliothek/7b-scenes-forms): under the preview, so the preview keeps its place at the top.
  it('puts the lighting and fog switches in a section of their own under the preview', async () => {
    open();
    const preview = await screen.findByText('Grid preview');
    const row = preview.closest('.grid');
    const section = screen.getByRole('group', { name: 'Lighting and fog' });
    for (const name of ['Dynamic lighting', 'Fog of war', 'Global light', 'Remember explored areas']) {
      expect(section.contains(screen.getByRole('switch', { name }))).toBe(true);
    }
    expect(row?.children[1].contains(section)).toBe(true);
    expect(Boolean(preview.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });
});

describe('Edit Map while a time of day has lights decide', () => {
  it('keeps the stored Global light to edit, and says why it is off for now', async () => {
    render(<EditMapModal isOpen map={{ ...listed, globalIllumination: true } as CampaignMap} campaignId="campaign-1" onClose={vi.fn()} onUpdated={vi.fn()} lightsDecideBy="night" />);
    const box = await screen.findByRole('switch', { name: 'Global light' });
    expect(box).toBeChecked();
    expect(screen.getByText('Off while Night is active: lights decide. This setting applies again after it.')).toBeTruthy();
  });
});

// The alternating rule was described as 5/10/5/10 ft diagonals whatever the
// Grid Scale.
describe("Edit Map's diagonal rules", () => {
  it('describes the alternating rule at the Grid Scale chosen', async () => {
    open({ ...listed, feetPerSquare: 10 } as CampaignMap);
    expect(await screen.findByText(/Alternating: 10\/20\/10\/20 ft diagonals/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('5 ft'));

    expect(screen.getByText(/Alternating: 5\/10\/5\/10 ft diagonals/)).toBeInTheDocument();
  });
});

describe('Edit Map\'s buttons', () => {
  // They stood in a see-through bar inside the scrolling form, inset from its
  // sides, so on a phone the form's fields showed through and around them.
  it('stand under the scrolling form, in the dialog\'s own footer', () => {
    open();
    const form = screen.getByText('Size').closest('.overflow-y-auto');
    expect(form).not.toBeNull();
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(screen.getByRole('dialog', { name: 'Edit scene' })).toContainElement(cancel);
    expect(form).not.toContainElement(cancel);
  });
});

describe('Edit Map\'s size boxes', () => {
  it('are named by their labels', () => {
    open();
    for (const name of ['Width (squares)', 'Height (squares)', 'Grid size (px)']) {
      expect(screen.getByRole('spinbutton', { name })).toBeInTheDocument();
    }
  });
});

describe('Edit Map and the diagonal rules', () => {
  it('names the game system whose default the flat rule is by its short name', async () => {
    open();
    expect(await screen.findByText(/Flat: every square costs the same \(5E default\)/)).toBeInTheDocument();
  });

  it('names the game system whose default the alternating rule is by its short name', async () => {
    open();
    expect(await screen.findByText(/ft diagonals \(ORC d20 default\)/)).toBeInTheDocument();
  });
});
