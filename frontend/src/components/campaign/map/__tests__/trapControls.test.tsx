// Added for Mistwarden on 2026-12-26.
/** The DM's part of a trap's card (map/TrapControls.tsx): what each button asks the server, and that the answer is shown, not a guess. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/contexts/ToastContext';
import ToastContainer from '@/components/common/ToastContainer';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { chooseOption, optionLabels } from '@/test/select';
import type { Token } from '@/types';
import type { MapArea } from '@/types/areas';
import AreaCard from '../AreaCard';
import TrapControls from '../TrapControls';

const socket = {
  setTrapState: vi.fn(async (_data: unknown): Promise<unknown> => ({ ok: true, areaId: 'a1', hidden: false, disabled: false })),
  noticeTrap: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true, areaId: 'a1', mapId: 'm1', detectDc: 15, checks: [], characters: [{ tokenId: 'ilse', name: 'Ilse', passive: 16, light: 'dim', notices: true, distanceFt: 10, inSight: true }] })),
  disarmTrap: vi.fn(async (_data: unknown): Promise<unknown> => ({ ok: true, areaId: 'a1', disabled: true, setOff: false, checks: [] })),
};
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }), useOptionalWebSocket: () => ({ socket }) }));

const trap = (over: Partial<MapArea> = {}) => ({ id: 'a1', label: 'Pit', audience: 'ALL', kind: 'trigger', hiddenFromPlayers: true, detectDc: 15, disableDc: 12, ...over }) as MapArea;
const tokens = [{ id: 'gob', name: 'Goblin', type: 'npc' }, { id: 'ilse', name: 'Ilse', type: 'player' }, { id: 'chest', name: 'Chest', type: 'object' }] as unknown as Token[];
const show = (over: Partial<MapArea> = {}, who?: string) => render(<ToastProvider><TableNoticeHost /><ToastContainer /><TrapControls area={trap(over)} tokens={tokens} who={who} /></ToastProvider>);
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => vi.clearAllMocks());

describe('a trap on its card', () => {
  it('says its DCs and state, and each button asks for the other state', async () => {
    show();
    expect(screen.getByText('Hidden')).toBeTruthy();
    expect(screen.getByText('Armed')).toBeTruthy();
    expect(document.body.textContent).toContain('Notice DC 15');
    await press('Show');
    expect(socket.setTrapState).toHaveBeenLastCalledWith({ areaId: 'a1', hidden: false });
    // The card waits for the area as the server sends it.
    expect(screen.getByText('Hidden')).toBeTruthy();
    await press('Turn off');
    expect(socket.setTrapState).toHaveBeenLastCalledWith({ areaId: 'a1', disabled: true });
  });

  it('offers a found and disabled trap the way back, and no check against it', async () => {
    show({ hiddenFromPlayers: false, disabled: true });
    expect(screen.getByText('Found')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Disarm' })).toBeNull();
    await press('Hide');
    expect(socket.setTrapState).toHaveBeenLastCalledWith({ areaId: 'a1', hidden: true });
    await press('Turn on');
    expect(socket.setTrapState).toHaveBeenLastCalledWith({ areaId: 'a1', disabled: false });
  });

  it('sends the check with who makes it and how, and says what came of it', async () => {
    show();
    await press('Disarm');
    expect(screen.getByRole('button', { name: 'Check' })).toBeDisabled();
    // A character comes first, an object is not offered.
    expect(screen.getByRole('combobox', { name: 'Who disarms it' })).toHaveValue('ilse');
    expect(optionLabels(screen.getByRole('combobox', { name: 'Who disarms it' }))).toEqual(['Goblin', 'Ilse']);
    expect(optionLabels(screen.getByRole('combobox', { name: 'How it is disarmed' }))).toEqual(["Thieves' tools"]);
    await userEvent.type(screen.getByRole('textbox', { name: 'Total of the check' }), '17');
    await userEvent.click(screen.getByRole('switch', { name: 'Failure sets it off' }));
    await press('Check');
    expect(socket.disarmTrap).toHaveBeenCalledWith({ areaId: 'a1', tokenId: 'ilse', total: 17, how: 'tools', setsOff: true });
    expect(await screen.findByText('The trap is disabled.')).toBeTruthy();
  });

  it('offers Arcana on a magical trap and Dispel Magic where it has a DC, at the creature chosen on the map', async () => {
    socket.disarmTrap.mockResolvedValueOnce({ ok: true, areaId: 'a1', disabled: false, setOff: true, checks: [] });
    show({ magical: true, dispelDc: 14 }, 'gob');
    await press('Disarm');
    const how = screen.getByRole('combobox', { name: 'How it is disarmed' });
    expect(optionLabels(how)).toEqual(["Thieves' tools", 'Arcana', 'Dispel Magic']);
    chooseOption(how, 'dispel');
    await userEvent.type(screen.getByRole('textbox', { name: 'Total of the check' }), '-1');
    await press('Check');
    expect(socket.disarmTrap).toHaveBeenCalledWith({ areaId: 'a1', tokenId: 'gob', total: -1, how: 'dispel', setsOff: false });
    expect(await screen.findByText('The check fails and the trap goes off.')).toBeTruthy();
  });

  it('has no Disarm for a trap with no DC for it', () => {
    show({ disableDc: null });
    expect(screen.queryByRole('button', { name: 'Disarm' })).toBeNull();
  });

  it('shows who notices it, a row per character', async () => {
    show();
    await press('Who notices');
    expect(socket.noticeTrap).toHaveBeenCalledWith('a1');
    const row = await screen.findByRole('listitem');
    for (const part of ['Ilse', 'Passive 16', 'Dim light', '10 ft', 'Notices']) expect(row).toHaveTextContent(part);
    await press('Done');
    await waitFor(() => expect(screen.queryByRole('listitem')).toBeNull());
  });

  it("says the server's refusal in its own words", async () => {
    socket.setTrapState.mockResolvedValueOnce({ ok: false, error: 'That trap is gone' });
    show();
    await press('Show');
    expect(await screen.findByText('That trap is gone.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show' })).toBeEnabled();
  });

  it('is not on the card of a member who is not handed it', () => {
    const move = { reach: null, armed: false, refused: false, words: null, ready: true, busy: false, go: vi.fn(async () => undefined) };
    render(<ToastProvider><AreaCard area={trap()} covers={[]} move={move} onClose={() => undefined} /></ToastProvider>);
    for (const name of ['Show', 'Turn off', 'Who notices', 'Disarm']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(document.body.textContent).not.toContain('DC 15');
  });
});
