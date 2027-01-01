/**
 * An open sheet stays on the tab its reader chose when the character changes.
 *
 * Hit points changed at the table, a hit die spent and a save each bring a new
 * version of the character into the open sheet. The sheet shows the new
 * numbers and stays where it was, so a GM watching a player's Spells tab is
 * not sent back to the Overview on every hit.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Character, CampaignMembership } from '@/types';
import CharacterSheetViewerModal from '../CharacterSheetViewerModal';
import { inQueryClient } from './queryClient';
import { fifthEditionCharacter } from '../../character-sheets/fifth-edition/__tests__/fifthEditionFixture';

type Handler = (payload: unknown) => void;
const handlers = new Map<string, Handler>();
const getCharacter = vi.fn();

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }), useOptionalToast: () => undefined }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'dm', platformRole: 'USER' } }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({
  useOptionalWebSocket: () => ({
    socket: {
      rollDice: vi.fn().mockResolvedValue({ ok: true, id: "r" }),
      emitHitDiceSpend: vi.fn(), emitDeathSaveProposalsRequest: vi.fn(),
      // Every listener of an event hears it, as on the real socket (the death saves listen too).
      on: (event: string, handler: Handler) => { const before = handlers.get(event); handlers.set(event, before ? (payload) => { before(payload); handler(payload); } : handler); },
      off: (event: string) => handlers.delete(event),
    },
  }),
}));
vi.mock('@/services/api', () => ({
  api: {
    getUser: vi.fn().mockResolvedValue({ user: { displayName: 'Owner' } }),
    getCharacter: (id: string) => getCharacter(id),
  },
}));

const membership = { userId: 'dm', campaignId: 'camp-1', role: 'GM', characterIds: [] } as unknown as CampaignMembership;

/** The fixture character in the campaign, with these hit points, at this version. */
function aldra(current: number, updatedAt: string): Character {
  const character = fifthEditionCharacter({
    hp: { maximum: 12, current, temporary: 0 },
    spellcasting: { ability: 'Wisdom', cantrips: ['Guidance'] },
  });
  return { ...character, userId: 'owner', campaignId: 'camp-1', updatedAt } as Character;
}

function openOnSpells() {
  render(
    <CharacterSheetViewerModal
      character={aldra(12, '2026-01-01T00:00:00.000Z')}
      campaignId="camp-1"
      membership={membership}
      onClose={() => {}}
    />,
    inQueryClient
  );
  fireEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
  expect(spellsOpen()).toBe(true);
}

const spellsOpen = () => screen.getByRole('tab', { name: /^Spells/ }).getAttribute('aria-selected') === 'true';

/** The hit points the sheet's head says. */
const hitPoints = () => screen.getByRole('button', { name: /^Hit points/ }).getAttribute('aria-label');

describe('the open sheet tab', () => {
  beforeEach(() => {
    handlers.clear();
    getCharacter.mockReset();
  });

  it('stays open when hit points change at the table', async () => {
    getCharacter.mockResolvedValue({ character: aldra(4, '2026-01-01T00:00:05.000Z') });
    openOnSpells();

    await act(async () => {
      handlers.get('character.hp.updated')?.({ characterId: 'char-1', hp: { current: 4, max: 12, temp: 0 } });
    });

    expect(getCharacter).toHaveBeenCalledWith('char-1');
    expect(spellsOpen()).toBe(true);
    expect(hitPoints()).toMatch(/^Hit points 4, of 12/);
  });

  it('stays open when the character is saved', () => {
    openOnSpells();

    act(() => {
      handlers.get('character.updated')?.({ characterId: 'char-1', character: aldra(7, '2026-01-01T00:00:09.000Z') });
    });

    expect(spellsOpen()).toBe(true);
    expect(hitPoints()).toMatch(/^Hit points 7, of 12/);
  });
});
