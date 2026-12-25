/**
 * AssetCard: which types are shown as a picture.
 *
 * Maps, tokens and avatars have an image to show. Audio and documents do not,
 * and get an icon. The decision used to be an `=== AUDIO` check written twice,
 * so the first DOCUMENT asset fell through to an <img> with no source and
 * rendered as a broken picture. Pinned per type so the next type added cannot
 * repeat it.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import AssetCard from '../AssetCard';
import type { Asset } from '@/types';
import { AssetType, AssetScope } from '@/types';

vi.mock('../../../services/api', () => ({
  api: {
    getAssetUrl: (id: string, dir: string) => `/api/assets/${dir}/${id}`,
    getAssetThumbnailUrl: (id: string, dir: string) => `/api/assets/${dir}/${id}/thumbnail`,
    getAssetDownloadUrl: (id: string) => `https://api.example.com/api/assets/${id}/download`,
  },
}));

function asset(type: AssetType, originalName: string): Asset {
  return {
    id: 'a1',
    name: 'Thing',
    originalName,
    type,
    scope: AssetScope.USER,
    uploadedById: 'u1',
    fileSize: 1234,
    mimeType: 'application/octet-stream',
    tags: [],
    createdAt: '2026-01-01T00:00:00.000Z',
  } as unknown as Asset;
}

function renderCard(a: Asset, viewMode: 'grid' | 'list' = 'grid') {
  return render(<AssetCard asset={a} viewMode={viewMode} onView={vi.fn()} onDelete={vi.fn()} />);
}

const openMore = () => fireEvent.click(screen.getByRole('button', { name: 'More for Thing' }));

describe('AssetCard', () => {
  it.each([
    [AssetType.MAP, 'maps'],
    [AssetType.TOKEN, 'tokens'],
  ])('shows a %s as its thumbnail, not the full picture', (type, dir) => {
    const { container } = renderCard(asset(type, 'thing.png'));
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe(`/api/assets/${dir}/a1/thumbnail`);
  });

  it('shows an avatar as a picture keyed by its owner', () => {
    const { container } = renderCard(asset(AssetType.AVATAR, 'me.png'));
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/api/assets/avatars/u1');
  });

  it.each(['grid', 'list'] as const)('shows a document as an icon, never an <img>, in %s view', (view) => {
    const { container } = renderCard(asset(AssetType.DOCUMENT, 'rules.pdf'), view);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('shows audio as an icon too', () => {
    const { container } = renderCard(asset(AssetType.AUDIO, 'rain.mp3'));
    expect(container.querySelector('img')).toBeNull();
  });

  it('downloads from the address the API client gives, in a new tab that cannot reach back to this page', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    try {
      renderCard(asset(AssetType.DOCUMENT, 'rules.pdf'), 'list');
      openMore();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Download' }));
      expect(open).toHaveBeenCalledWith('https://api.example.com/api/assets/a1/download', '_blank', 'noopener,noreferrer');
    } finally {
      open.mockRestore();
    }
  });
});

// The card offered Delete to the uploader or an admin by a rule of its own,
// though the server also lets a campaign's GM delete its assets and refuses
// an uploader who has left the campaign. It now goes by what the asset list
// says the server will allow (canChange).
describe('AssetCard Delete', () => {
  it('is offered where the server will allow it, whoever uploaded the asset', () => {
    renderCard({ ...asset(AssetType.MAP, 'm.png'), uploadedById: 'someone-else', scope: AssetScope.CAMPAIGN, canChange: true }, 'list');
    openMore();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
  });

  it('is not offered where the server would refuse it, even to the uploader', () => {
    renderCard({ ...asset(AssetType.MAP, 'm.png'), scope: AssetScope.CAMPAIGN, canChange: false }, 'list');
    openMore();
    expect(screen.getByRole('menuitem', { name: 'Download' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('asks before it deletes', () => {
    const onDelete = vi.fn();
    render(<AssetCard asset={{ ...asset(AssetType.MAP, 'm.png'), canChange: true }} viewMode="grid" onView={vi.fn()} onDelete={onDelete} />);
    openMore();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});

// With transition-all the card's CSS transition also covered its opacity, so
// in Firefox each card faded in twice: once by framer-motion, then again as
// the CSS transition replayed the final opacity it wrote.
describe('AssetCard transitions', () => {
  it.each(['grid', 'list'] as const)('never transitions opacity in %s view', (viewMode) => {
    const { container } = renderCard(asset(AssetType.MAP, 'm.png'), viewMode);
    expect((container.firstElementChild as HTMLElement).className).not.toMatch(/\btransition-(all|opacity)\b/);
  });
});

// The fallback hid the picture and appended an empty element of its own to a
// node React owns, so the card showed nothing at all where the picture was.
describe('AssetCard picture that fails to load', () => {
  it.each(['grid', 'list'] as const)('is replaced by the asset type\'s icon in %s view', (viewMode) => {
    const { container } = renderCard(asset(AssetType.MAP, 'm.png'), viewMode);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg.lucide-map-pin')).not.toBeNull();
  });
});

// The grid card once drew its actions only while the mouse was over it, so Tab could not reach them and a touch screen
// showed them only after a tap. Opening and "..." are always there.
describe('AssetCard actions', () => {
  it.each(['grid', 'list'] as const)('are reachable by name without hovering, in %s view', (viewMode) => {
    const onView = vi.fn();
    render(<AssetCard asset={asset(AssetType.MAP, 'm.png')} viewMode={viewMode} onView={onView} onDelete={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'More for Thing' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View Thing' }));
    expect(onView).toHaveBeenCalledTimes(1);
  });
});

// Heading navigation lists the assets by name; the tile shows two tags and counts the rest, the row three.
describe('AssetCard parts', () => {
  it.each([['grid', '+2'], ['list', '+1']] as const)('names the asset with an h3 and counts the tags that do not fit, in %s view', (viewMode, rest) => {
    renderCard({ ...asset(AssetType.MAP, 'm.png'), tags: ['road', 'night', 'ford', 'keep'] }, viewMode);
    expect(screen.getByRole('heading', { level: 3, name: 'Thing' })).toBeInTheDocument();
    expect(screen.getByText('road')).toBeInTheDocument();
    expect(screen.getByText(rest)).toBeInTheDocument();
    expect(screen.getByText('Personal')).toBeInTheDocument();
  });
});
