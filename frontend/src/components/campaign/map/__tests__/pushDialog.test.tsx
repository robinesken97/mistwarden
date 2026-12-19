// Added for Mistwarden on 2026-12-18 (D2).
/**
 * Push or pull... (map/PushDialog.tsx): it asks the server where the token
 * would stop, says so, and sends the push from the chosen creature.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TokenLayer, TokenType, type Token } from '@/types';
import type { ForcedMoveAck, ForcedMoveRequest } from '@/types/movement';
import PushDialog, { pushPreview } from '../PushDialog';

const token = (id: string, name: string, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', characterId: null, position: { x: 2, y: 3 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null,
  metadata: {}, disposition: null, hp: null, showHpBar: false, initiative: null, ...extra,
});

describe('pushPreview', () => {
  it('says how far it goes and what stops it short', () => {
    expect(pushPreview({ to: { x: 4, y: 3 }, path: [], movedFt: 10, stoppedBy: null }, 10)).toBe('It moves 10 ft.');
    expect(pushPreview({ to: { x: 3, y: 3 }, path: [], movedFt: 5, stoppedBy: 'wall' }, 10)).toBe('It moves 5 ft, then a wall stops it.');
    expect(pushPreview({ to: { x: 2, y: 3 }, path: [], movedFt: 0, stoppedBy: 'creature' }, 10)).toBe('It cannot move: another creature is in the way.');
    // A creature this player is not sent: neither named nor called a creature.
    expect(pushPreview({ to: { x: 3, y: 3 }, path: [], movedFt: 5, stoppedBy: 'early' }, 10)).toBe('It moves 5 ft, then it is stopped early.');
    expect(pushPreview({ to: { x: 2, y: 3 }, path: [], movedFt: 0, stoppedBy: 'early' }, 10)).toBe('It is stopped at once.');
  });
});

describe('PushDialog', () => {
  it('previews Thunderwave\'s 10 ft from the first other creature, then pushes and closes', async () => {
    const push = vi.fn(async (data: ForcedMoveRequest): Promise<ForcedMoveAck> => ({
      ok: true, moved: !data.preview, result: { to: { x: 4, y: 3 }, path: [], movedFt: data.feet, stoppedBy: null },
    }));
    const onClose = vi.fn();
    const goblin = token('gob', 'Goblin');
    render(<PushDialog token={goblin} mapId="m" origins={[goblin, token('ilse', 'Ilse')]} push={push} onClose={onClose} />);
    expect(await screen.findByText('It moves 10 ft.')).toBeTruthy();
    expect(push).toHaveBeenCalledWith({ mapId: 'm', tokenId: 'gob', fromTokenId: 'ilse', feet: 10, direction: 'away', source: 'Thunderwave', preview: true });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Push' })); });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(push).toHaveBeenLastCalledWith({ mapId: 'm', tokenId: 'gob', fromTokenId: 'ilse', feet: 10, direction: 'away', source: 'Thunderwave' });
  });

  it('shows the server\'s refusal and stays open', async () => {
    const push = vi.fn(async (data: ForcedMoveRequest): Promise<ForcedMoveAck> => (data.preview
      ? { ok: true, moved: false, result: { to: { x: 2, y: 3 }, path: [], movedFt: 5, stoppedBy: null } }
      : { ok: false, error: 'Players cannot move tokens while the session is paused or ended' }));
    const onClose = vi.fn();
    render(<PushDialog token={token('gob', 'Goblin')} mapId="m" origins={[token('ilse', 'Ilse')]} push={push} onClose={onClose} />);
    await screen.findByText('It moves 5 ft.');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Push' })); });
    expect(await screen.findByText('Players cannot move tokens while the session is paused or ended')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows a refusal as an alert, keeps Push off until the input changes, then turns it on again', async () => {
    const push = vi.fn(async (data: ForcedMoveRequest): Promise<ForcedMoveAck> => (data.preview
      ? { ok: true, moved: false, result: { to: { x: 4, y: 3 }, path: [], movedFt: data.feet, stoppedBy: null } }
      : { ok: false, error: 'That push is already made.' }));
    render(<PushDialog token={token('gob', 'Goblin')} mapId="m" origins={[token('ilse', 'Ilse')]} push={push} onClose={vi.fn()} />);
    await screen.findByText('It moves 10 ft.');
    const button = screen.getByRole('button', { name: 'Push' });
    expect(button).toBeEnabled();
    await act(async () => { fireEvent.click(button); });
    expect((await screen.findByRole('alert')).textContent).toBe('That push is already made.');
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Feet'), { target: { value: '5' } });
    expect(await screen.findByText('It moves 5 ft.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button).toBeEnabled();
  });

  it('in the grant form too: a push made elsewhere is refused at the preview, Push stays off', async () => {
    const push = vi.fn(async (): Promise<ForcedMoveAck> => ({ ok: false, error: 'That push is already made.' }));
    const grant = { eventId: 'ev', fromTokenId: 'ilse', feet: 10, direction: 'away' as const, source: 'Thunderwave' };
    render(<PushDialog token={token('gob', 'Goblin')} mapId="m" origins={[token('ilse', 'Ilse')]} push={push} grant={grant} onClose={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toBe('That push is already made.');
    expect(screen.getByRole('button', { name: 'Push' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Feet'), { target: { value: '12' } });
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(screen.getByText('Thunderwave pushes at most 10 ft.')).toBeTruthy();
  });
});
