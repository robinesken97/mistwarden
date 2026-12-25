// Added for Mistwarden on 2026-12-25.
/** Who notices a secret door: asked for, told unasked, refused, gone with the door, and never a player's. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { DoorNoticedEvent, DoorNoticer, WallSegment } from '@/types/walls';
import { useDoorNotices } from '../DoorNotices';

vi.mock('@/components/campaign/DeathSaveTurnNotice', () => ({ TableNotice: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

const door: WallSegment = { id: 'w', x1: 0, y1: 0, x2: 50, y2: 0, type: 'door-closed', secret: true, findDc: 15 };
const who = (tokenId: string, name: string, extra: Partial<DoorNoticer> = {}): DoorNoticer => ({ tokenId, name, passive: 16, light: 'clear', notices: true, distanceFt: 10, inSight: true, ...extra });

let tell: (e: DoorNoticedEvent) => void = () => undefined;
const socket = { noticeDoor: vi.fn(), onDoorNoticed: vi.fn((cb: typeof tell) => { tell = cb; }), off: vi.fn() };
const say = vi.fn();
function Host({ walls = [door], isGM = true, mapId = 'm', away = false }: { walls?: WallSegment[]; isGM?: boolean; mapId?: string; away?: boolean }) {
  const { ask, cards } = useDoorNotices({ socket: socket as never, isGM, mapId, walls, away, say });
  return <><button onClick={() => void ask(door)}>ask</button>{cards}</>;
}
const card = () => screen.queryByRole('group', { name: 'Who notices the secret door' }) ?? screen.queryByLabelText('Who notices the secret door');

beforeEach(() => { vi.clearAllMocks(); tell = () => undefined; });

describe('useDoorNotices', () => {
  it('asks for the door on its map and shows each character with what it was judged by', async () => {
    socket.noticeDoor.mockResolvedValue({ ok: true, mapId: 'm', wallId: 'w', findDc: 15, characters: [who('i', 'Ilse'), who('o', 'Odo', { passive: null, light: 'dark', notices: null, inSight: false })] });
    render(<Host />);
    await act(async () => { fireEvent.click(screen.getByText('ask')); });
    expect(socket.noticeDoor).toHaveBeenCalledWith('m', 'w');
    for (const words of ['Notices', 'Unclear', 'Passive 16', 'No passive Perception', 'Darkness', 'Behind a wall', 'DC 15']) expect(screen.getByText(words)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(card()).toBeNull();
  });

  it('says a refusal, with no card', async () => {
    socket.noticeDoor.mockResolvedValue({ ok: false, error: 'That is no secret door on this map' });
    render(<Host />);
    await act(async () => { fireEvent.click(screen.getByText('ask')); });
    expect(say).toHaveBeenCalledWith('That is no secret door on this map.', 'error');
    expect(card()).toBeNull();
  });

  it('shows what is told unasked, a second creature on the same card', () => {
    render(<Host />);
    act(() => tell({ mapId: 'm', wallId: 'w', characters: [who('i', 'Ilse')] }));
    expect(card()).toHaveTextContent('Ilse notices a secret door.');
    act(() => tell({ mapId: 'm', wallId: 'w', characters: [who('o', 'Odo', { notices: null })] }));
    expect(screen.getByText('Notices')).toBeInTheDocument();
    expect(screen.getByText('Unclear')).toBeInTheDocument();
  });

  it('goes once the door is open, no longer secret or gone, on another map, and in the player preview', () => {
    const { rerender } = render(<Host />);
    act(() => tell({ mapId: 'm', wallId: 'w', characters: [who('i', 'Ilse')] }));
    expect(card()).not.toBeNull();
    for (const props of [{ walls: [{ ...door, type: 'door-open' as const }] }, { walls: [{ ...door, secret: undefined }] }, { walls: [] }, { mapId: 'other' }, { away: true }, { isGM: false }]) {
      rerender(<Host {...props} />);
      expect(card()).toBeNull();
    }
  });

  it('listens for the DM alone', () => {
    render(<Host isGM={false} />);
    expect(socket.onDoorNoticed).not.toHaveBeenCalled();
  });
});
