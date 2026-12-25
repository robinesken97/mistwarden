// Added for Mistwarden on 2026-12-25.
/** Behind a shown handout picture the map is 70 % dark; every other window stays at 50 %. */

import { describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import Modal from '@/components/ui/Modal';
import GalleryPopup from '../GalleryPopup';
import { BigPicture } from '../HandoutsDialogs';
import type { GalleryPicture } from '@/types';

let show: (data: { campaignId: string; picture: GalleryPicture }) => void;
const socket = { onGalleryShown: (fn: typeof show) => { show = fn; }, onGalleryChanged: vi.fn(), off: vi.fn() };
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: { id: 'c1' }, userRole: 'PLAYER' }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }) }));

const picture = { id: 'p1', name: 'Harbour map', url: '/a.png' } as GalleryPicture;
const backdrop = () => screen.getByRole('dialog').parentElement!.previousElementSibling as HTMLElement;

describe('backdrop behind a shown handout', () => {
  it('is 70 % for the picture a player is shown', () => {
    render(<GalleryPopup />);
    act(() => show({ campaignId: 'c1', picture }));
    expect(backdrop()).toHaveClass('bg-black/70');
    expect(backdrop()).not.toHaveClass('bg-black/50');
  });

  it('is 70 % for the big picture opened from Handouts', () => {
    render(<BigPicture row={{ kind: 'picture', picture, name: picture.name } as never} onClose={vi.fn()} />);
    expect(backdrop()).toHaveClass('bg-black/70');
  });

  it('stays 50 % for any other window', () => {
    render(<Modal open onClose={vi.fn()} title="Invite Player">x</Modal>);
    expect(backdrop()).toHaveClass('bg-black/50');
  });
});
