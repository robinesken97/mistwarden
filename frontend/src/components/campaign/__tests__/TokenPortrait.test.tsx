// Added for Mistwarden on 2027-01-01.
/**
 * A token's picture large in its card's head (TokenPortrait.tsx): only where a form is set and the card was given a picture, only that
 * picture, and a press opens it whole.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TokenLayer, TokenType, type Token } from '@/types';
import TokenDetailsCard from '../TokenDetailsCard';
import { PortraitFormContext, type PortraitForm } from '../TokenPortrait';

const owl = {
  id: 'tok-owl', name: 'Owl', imageUrl: '/api/assets/own.webp', position: { x: 4, y: 19 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null, characterId: null,
} as unknown as Token;

const card = (form: PortraitForm | null, props: { imageSrc?: string; onClose?: () => void }) => render(
  <PortraitFormContext.Provider value={form}><TokenDetailsCard token={owl} hp={null} mayMove {...props} /></PortraitFormContext.Provider>,
);
const portrait = () => screen.queryByRole('button', { name: 'Show the picture of Owl' });

describe.each(['banner', 'portrait'] as const)('the %s head', (form) => {
  it('shows the picture the map drew and no other', () => {
    const { container } = card(form, { imageSrc: 'blob:as-drawn', onClose: vi.fn() });

    expect(portrait()).toBeInTheDocument();
    expect([...new Set([...container.querySelectorAll('img')].map((img) => img.getAttribute('src')))]).toEqual(['blob:as-drawn']);
  });

  // A masked token reaches a player without a picture, or its picture has not loaded: the address on the token alone draws nothing large.
  it('keeps the small symbol for a token the map draws without a picture', () => {
    card(form, { onClose: vi.fn() });

    expect(portrait()).toBeNull();
    expect(screen.getByText('Owl')).toBeInTheDocument();
  });

  it('keeps the card under a hovering mouse small', () => {
    card(form, { imageSrc: 'blob:as-drawn' });

    expect(portrait()).toBeNull();
  });

  it('opens the whole picture, which a press or Escape closes', async () => {
    const onClose = vi.fn();
    card(form, { imageSrc: 'blob:as-drawn', onClose });

    fireEvent.click(portrait()!);
    fireEvent.click(await screen.findByRole('img', { name: 'Owl, the whole picture' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(portrait()!);
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
  });
});

it('leaves the card as it is where no form is set', () => {
  card(null, { imageSrc: 'blob:as-drawn', onClose: vi.fn() });

  expect(portrait()).toBeNull();
});
