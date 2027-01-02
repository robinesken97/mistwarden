// Added for Mistwarden on 2026-12-26.
/** What the DM is told of traps (map/TrapNotices.tsx): who comes near one, and what Find Traps senses. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { ToastProvider } from '@/contexts/ToastContext';
import ToastContainer from '@/components/common/ToastContainer';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import type { Token } from '@/types';
import type { MapArea, TrapCharacter } from '@/types/areas';
import { TableTrapNotices, TrapSenseNotice } from '../TrapNotices';

const listeners = new Map<string, (data: unknown) => void>();
const on = (event: string) => (cb: (d: unknown) => void) => listeners.set(event, cb);
const socket = {
  onTrapNoticed: on('trap.noticed'), onAreasState: on('areas:state'), onAreaAdded: on('area:added'), onAreaRemoved: on('area:removed'), onAreasCleared: on('areas:cleared'), off: vi.fn(),
  senseTraps: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true, line: 'You sense the presence of a trap: bludgeoning damage.', traps: [{ areaId: 'a1', nature: 'bludgeoning damage', distanceFt: 25 }] })),
};
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }), useOptionalWebSocket: () => ({ socket }) }));

const send = (event: string, data: unknown) => act(() => listeners.get(event)!(data));
const pit = (over: Partial<MapArea> = {}) => ({ id: 'a1', label: 'Pit', audience: 'ALL', hiddenFromPlayers: true, detectDc: 15, ...over }) as MapArea;
const who = (tokenId: string, name: string, notices: boolean | null): TrapCharacter => ({ tokenId, name, passive: 14, light: 'clear', notices, distanceFt: 5, inSight: true });
const table = (ui: React.ReactNode) => render(<ToastProvider><TableNoticeHost /><ToastContainer />{ui}</ToastProvider>);

beforeEach(() => { vi.clearAllMocks(); listeners.clear(); });

describe('a creature near a trap', () => {
  it('is one card per trap, a row per character, the later report in place of the earlier', () => {
    table(<TableTrapNotices />);
    send('areas:state', { mapId: 'm1', areas: [pit()] });
    send('trap.noticed', { areaId: 'a1', mapId: 'm1', characters: [who('ilse', 'Ilse', null)] });
    expect(screen.getByRole('region', { name: 'Who notices Pit' })).toHaveTextContent('Ilse may notice Pit.');
    send('trap.noticed', { areaId: 'a1', mapId: 'm1', characters: [who('brann', 'Brann', true)] });
    send('trap.noticed', { areaId: 'a1', mapId: 'm1', characters: [who('ilse', 'Ilse', true)] });
    expect(screen.getAllByRole('region', { name: 'Who notices Pit' })).toHaveLength(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByText('Unclear')).toBeNull();
  });

  it.each([
    ['shown', 'areas:state', { mapId: 'm1', areas: [pit({ hiddenFromPlayers: false })] }],
    ['disabled', 'areas:state', { mapId: 'm1', areas: [pit({ disabled: true })] }],
    ['deleted', 'area:removed', { mapId: 'm1', areaId: 'a1' }],
    ['cleared with the map', 'areas:cleared', { mapId: 'm1' }],
  ])('goes away once the trap is %s elsewhere', (_what, event, data) => {
    table(<TableTrapNotices />);
    send('trap.noticed', { areaId: 'a1', mapId: 'm1', characters: [who('ilse', 'Ilse', true)] });
    expect(screen.getByRole('region')).toBeTruthy();
    send(event, data);
    expect(screen.queryByRole('region')).toBeNull();
  });
});

describe('a creature near a trap, more', () => {
  it("stays where another map or another member's areas are cleared, and goes with its own author's", () => {
    table(<TableTrapNotices />);
    send('areas:state', { mapId: 'm1', areas: [pit({ authorId: 'dm' })] });
    send('trap.noticed', { areaId: 'a1', mapId: 'm1', characters: [who('ilse', 'Ilse', true)] });
    send('areas:cleared', { mapId: 'm2' });
    send('areas:cleared', { mapId: 'm1', authorId: 'player' });
    expect(screen.getByRole('region')).toBeTruthy();
    send('areas:cleared', { mapId: 'm1', authorId: 'dm' });
    expect(screen.queryByRole('region')).toBeNull();
  });
});

describe('Sense traps', () => {
  const cleric = { id: 'ilse', name: 'Ilse', type: 'player' } as unknown as Token;

  it('reads out the line and lists the traps in range', async () => {
    table(<TrapSenseNotice token={cleric} areas={[pit()]} onClose={() => undefined} />);
    expect(await screen.findByText('You sense the presence of a trap: bludgeoning damage.')).toBeTruthy();
    expect(socket.senseTraps).toHaveBeenCalledWith('ilse');
    expect(screen.getByRole('listitem')).toHaveTextContent('PitBludgeoning damage25 ft');
  });

  it('says a refusal and closes', async () => {
    socket.senseTraps.mockResolvedValueOnce({ ok: false, error: 'That token is not on this map' });
    const onClose = vi.fn();
    table(<TrapSenseNotice token={cleric} areas={[]} onClose={onClose} />);
    expect(await screen.findByText('That token is not on this map.')).toBeTruthy();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('region')).toBeNull();
  });
});
