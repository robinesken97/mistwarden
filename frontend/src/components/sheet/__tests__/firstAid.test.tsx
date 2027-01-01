// Added for Mistwarden on 2027-01-01.
/** Medicine with another character's fallen token selected (tab-sheet/Skills.tsx): the server's check in place of the sheet's roll. */
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import Skills from '../tab-sheet/Skills';
import { sheetCore } from '../model/core';
import { aldric, character } from './fixtures';

const socket = { rollFirstAid: vi.fn(async (_data: unknown) => ({ ok: true, total: 15, firstAid: 'stable' })) };
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }) }));
const table = vi.hoisted(() => ({ shown: 'm' }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => ({ campaign: { currentMapId: table.shown }, viewedMap: { id: 'm' } }) }));

const showToast = vi.fn();
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));

const token = (id: string, characterId: string, more: object = {}) => ({ id, name: id, characterId, layer: 'token', position: { x: 0, y: 0 }, conditions: [], ...more }) as unknown as Token;
const roll = { rollCheck: vi.fn() };
const press = async () => {
  const sheet = character({ ...aldric, skills: { medicine: { proficient: true } } });
  render(<Skills {...({ core: sheetCore({ character: sheet }, []), roll, props: { character: sheet, onRoll: vi.fn() } } as unknown as ComponentProps<typeof Skills>)} />);
  await userEvent.click(screen.getByRole('button', { name: /Medicine/ }));
};

beforeEach(() => {
  vi.clearAllMocks();
  table.shown = 'm';
  useGameStore.setState({ tokens: { own: token('own', 'c1'), ada: token('ada', 'c2', { down: true }) }, selectedTokenId: null });
});

describe('Medicine on a fallen character', () => {
  it('asks the server and says what came of it', async () => {
    useGameStore.setState({ selectedTokenId: 'ada' });
    await press();
    expect(socket.rollFirstAid).toHaveBeenCalledWith({ tokenId: 'own', targetTokenId: 'ada' });
    expect(roll.rollCheck).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('ada: stable', 'success');
  });

  it('rolls as ever while the DM views a map the table is not on', async () => {
    table.shown = 'elsewhere';
    useGameStore.setState({ selectedTokenId: 'ada' });
    await press();
    expect(socket.rollFirstAid).not.toHaveBeenCalled();
    expect(roll.rollCheck).toHaveBeenCalled();
  });

  it('rolls as ever with nobody fallen selected', async () => {
    await press();
    expect(socket.rollFirstAid).not.toHaveBeenCalled();
    expect(roll.rollCheck).toHaveBeenCalled();
  });
});
