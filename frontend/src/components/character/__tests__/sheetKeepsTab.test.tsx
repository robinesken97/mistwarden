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
import { fifthEditionCharacter } from '../../character-sheets/fifth-edition/__tests__/fifthEditionFixture';

type Handler = (payload: unknown) => void;
const handlers = new Map<string, Handler>();
const getCharacter = vi.fn();

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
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
vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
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
    />
  );
  fireEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
  expect(screen.getByRole('heading', { name: /^Spellcasting/ })).toBeInTheDocument();
}

/** The hit points the sheet's tile shows, as "current / maximum". */
const hitPoints = () => document.querySelector('[data-hit-points]')?.textContent;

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
    expect(screen.getByRole('heading', { name: /^Spellcasting/ })).toBeInTheDocument();
    expect(hitPoints()).toBe('4 / 12');
  });

  it('stays open when the character is saved', () => {
    openOnSpells();

    act(() => {
      handlers.get('character.updated')?.({ characterId: 'char-1', character: aldra(7, '2026-01-01T00:00:09.000Z') });
    });

    expect(screen.getByRole('heading', { name: /^Spellcasting/ })).toBeInTheDocument();
    expect(hitPoints()).toBe('7 / 12');
  });
});
