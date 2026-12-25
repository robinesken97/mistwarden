// Added for Mistwarden on 2026-12-25.
/** "Edit token" from the Tokens tab saves to the map it was opened on, whatever is on screen by then. */

import { it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import MapManager from '../MapManager';

const table = vi.hoisted(() => ({ viewed: 'map-a' }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'campaign-1', name: 'The Hollow Crown', currentMapId: null },
    currentMap: null,
    viewedMap: { id: table.viewed, name: table.viewed, tokens: [] },
    isPreparing: false,
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/components/assets/AssetPicker', () => ({ default: () => null }));
vi.mock('../TokenRoster', () => ({
  default: ({ onEditToken }: { onEditToken: (token: unknown) => void }) => <button type="button" onClick={() => onEditToken({ id: 'ogre', name: 'Ogre' })}>Edit Ogre</button>,
}));
vi.mock('../NpcQuickEditor', () => ({ default: ({ mapId }: { mapId: string }) => <p>saves to {mapId}</p> }));

it('keeps the map the editor was opened on when the table moves on', () => {
  const { rerender } = render(<MapManager isOpen onClose={() => {}} />);
  fireEvent.click(screen.getByRole('tab', { name: /^Tokens/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit Ogre' }));
  expect(screen.getByText('saves to map-a')).toBeInTheDocument();
  table.viewed = 'map-b';
  rerender(<MapManager isOpen onClose={() => {}} />);
  expect(screen.getByText('saves to map-a')).toBeInTheDocument();
});
