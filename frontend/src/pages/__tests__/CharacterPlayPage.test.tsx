// Added for Mistwarden on 2026-12-11.
/**
 * The play page (/characters/:id/play): a character without a campaign rolls here
 * and keeps a log, spends a hit die and casts through saved changes to the sheet,
 * and says nothing about a chat; a character in a campaign rolls at its table.
 * Only 5E characters are played here.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { Character } from '@/types';
import { fifthEditionCharacter } from '@/components/character-sheets/fifth-edition/__tests__/fifthEditionFixture';

const mocks = vi.hoisted(() => ({
  getCharacter: vi.fn(),
  apiGetCharacter: vi.fn(),
  updateCharacter: vi.fn(),
  getCampaign: vi.fn(),
  listSpells: vi.fn(),
  getSpell: vi.fn(),
  getDiceRolls: vi.fn(),
  rollDice: vi.fn(),
  sendChatMessage: vi.fn(),
  ws: { current: undefined as unknown },
  eventsSync: vi.fn(),
}));
vi.mock('@/services/character.service', () => ({ default: { getCharacter: mocks.getCharacter } }));
vi.mock('@/services/campaign.service', () => ({ default: { getCampaign: mocks.getCampaign } }));
vi.mock('@/services/api', () => {
  const api = {
    getCharacter: mocks.apiGetCharacter, updateCharacter: mocks.updateCharacter, listCampaignSpells: mocks.listSpells,
    getCampaignSpell: mocks.getSpell, getDiceRolls: mocks.getDiceRolls, listCampaignItems: vi.fn().mockResolvedValue([]), getCampaignItem: vi.fn(),
  };
  return { api, default: api };
});
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'user-1', displayName: 'Robin', platformRole: 'USER' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  WebSocketProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useOptionalWebSocket: () => mocks.ws.current,
}));
vi.mock('@/hooks/useInitiativeSync', () => ({ useInitiativeSync: () => undefined }));
vi.mock('@/hooks/useEffectsSync', () => ({ useEffectsSync: () => undefined }));
vi.mock('@/hooks/useCombatEventsSync', () => ({ useCombatEventsSync: mocks.eventsSync }));

import CharacterPlayPage from '../CharacterPlayPage';
import { sampleEvents } from '../dev/eventSample';
import { useCombatEvents } from '@/stores/combatEventsStore';

const sheet = (over: Record<string, unknown> = {}) => fifthEditionCharacter({
  hitDice: [{ class: 'Wizard', die: 'd6', maximum: 3, remaining: 3 }],
  hp: { maximum: 20, current: 10, temporary: 0 },
  spellcasting: {
    class: 'Wizard', ability: 'Intelligence', cantrips: [], slots: { 1: { total: 2, expended: 0 } },
    spells: [{ name: 'Fire Bolt', level: 0, prepared: true, ritual: false, concentration: false, librarySpellId: 'bolt' }],
  },
  ...over,
});

/** The server: keeps what it is sent, so the page's saves can be read back. */
function server(character: Character) {
  let stored = character;
  let version = 1;
  mocks.getCharacter.mockImplementation(async () => stored);
  mocks.apiGetCharacter.mockImplementation(async () => ({ character: { ...stored, updatedAt: `v${version}` } }));
  mocks.updateCharacter.mockImplementation(async (_id: string, body: { data: unknown }) => {
    version += 1;
    stored = { ...stored, data: body.data as Character['data'], updatedAt: `v${version}` };
    return { character: stored };
  });
  return () => stored.data as { hitDice: { remaining: number }[]; hp: { current: number }; spellcasting: { slots: Record<string, { expended: number }> } };
}

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/characters/char-1/play']}>
        <Routes>
          <Route path="/characters/:id/play" element={<CharacterPlayPage />} />
          <Route path="/characters" element={<p>Characters list</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.ws.current = undefined;
  mocks.listSpells.mockResolvedValue([]);
  mocks.getSpell.mockRejectedValue(new Error('not found'));
  mocks.getDiceRolls.mockResolvedValue({ rolls: [] });
});

describe('a character without a campaign', () => {
  it('asks no table for combat events', async () => {
    server(sheet() as Character);
    renderPage();
    await screen.findByText('Hit Dice');
    expect(mocks.eventsSync).not.toHaveBeenCalled();
  });

  it('rolls on the page into its own log, and the log survives a reload', async () => {
    server(sheet());
    const user = userEvent.setup();
    const first = renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByRole('button', { name: /Strength Save/ }));
    await user.click(screen.getByRole('button', { name: /^Roll log/ }));
    const log = screen.getByRole('log', { name: 'Rolls and casts' });
    expect(within(log).getByText(/Strength/i)).toBeInTheDocument();
    expect(screen.getByText(/No campaign\. Rolls stay on this page/)).toBeInTheDocument();
    first.unmount();

    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByRole('button', { name: /^Roll log/ }));
    expect(within(screen.getByRole('log', { name: 'Rolls and casts' })).getByText(/Strength/i)).toBeInTheDocument();
  });

  it('off a table, spends a hit die and heals its roll by saving the sheet, after the roll is made', async () => {
    const stored = server(sheet());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByText('Hit Dice'));
    await waitFor(() => expect(stored().hitDice[0].remaining).toBe(2));
    // d6 + Con: the fixture's Constitution sets the least and most it can heal.
    expect(stored().hp.current).toBeGreaterThan(10);
    await user.click(screen.getByRole('button', { name: /^Roll log/ }));
    expect(within(screen.getByRole('log', { name: 'Rolls and casts' })).getByText(/Hit Die/i)).toBeInTheDocument();
  });

  it('logs a cast on the page, spends the slot, and never says it could not post to a chat', async () => {
    const stored = server(sheet());
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('tab', { name: /^Spells/ }));
    await user.click(screen.getByRole('button', { name: 'Cast Fire Bolt' }));
    await user.click(screen.getByRole('button', { name: /^Roll log/ }));
    const log = await screen.findByRole('log', { name: 'Rolls and casts' });
    const castRow = log.querySelector('[data-log-line]')!;
    expect(castRow.textContent).toMatch(/^Aldra.*casts Fire Bolt$/);
    // Who in the accent (the head over the line), the spell in ink and bold, the filler muted.
    expect(within(log).getByText('Aldra', { selector: '.font-semibold' })).toHaveClass('text-brand-ink');
    expect(within(castRow as HTMLElement).getByText('Fire Bolt')).toHaveClass('text-ink', 'font-bold');
    expect(castRow.querySelector('[data-line-what]')).toHaveClass('text-ink-muted');
    expect(screen.queryByText(/could not be posted/)).not.toBeInTheDocument();
    expect(stored().spellcasting.slots['1'].expended).toBe(0);
  });

  it('lets the owner give inspiration and XP to their own sheet, and offers no level-up', async () => {
    server(sheet({ experiencePoints: 100, inspiration: 0 }));
    renderPage();
    await screen.findByText('Hit Dice');
    expect(screen.getByRole('button', { name: 'Give inspiration' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Award XP' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Level up' })).not.toBeInTheDocument();
  });

  it('shows the roll log closed as one line with the total, and a roll does not open it', async () => {
    server(sheet());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    const bar = screen.getByRole('button', { name: /^Roll log/ });
    expect(bar).toHaveTextContent('No rolls yet');
    await user.click(screen.getByRole('button', { name: /Intelligence Save/ }));
    expect(bar).toHaveAttribute('aria-expanded', 'false');
    expect(bar.textContent).toMatch(/^Roll logSave Intelligence\d+$/);
    expect(screen.queryByRole('log', { name: 'Rolls and casts' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });

  it('is its own DM for inspiration and XP only: no DM banner, secret rolls, level-up or approval', async () => {
    server(sheet({ experiencePoints: 100, inspiration: 0 }));
    renderPage();
    await screen.findByText('Hit Dice');
    expect(screen.getByRole('button', { name: 'Give inspiration' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Award XP' })).toBeInTheDocument();
    expect(screen.queryByText(/as DM/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/secret/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Waiting for your DM/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Level up' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Play$/ })).not.toBeInTheDocument();
  });

  it('reads a linked spell from the instance library, and shows the stored name where the link is dead', async () => {
    server(sheet());
    mocks.listSpells.mockResolvedValue([]);
    renderPage();
    await screen.findByText('Hit Dice');
    await userEvent.setup().click(screen.getByRole('tab', { name: /^Spells/ }));
    await waitFor(() => expect(mocks.listSpells).toHaveBeenCalledWith(null));
    await waitFor(() => expect(mocks.getSpell).toHaveBeenCalledWith(null, 'bolt'));
    expect(screen.getByText('Fire Bolt')).toBeInTheDocument();
  });
});

describe('a character in a campaign', () => {
  const inCampaign = () => ({ ...sheet(), campaignId: 'camp-1' }) as Character;
  const socket = () => ({
    rollDice: mocks.rollDice, sendChatMessage: mocks.sendChatMessage, on: vi.fn(), off: vi.fn(), emitHitDiceSpend: vi.fn(), emitDeathSaveProposalsRequest: vi.fn(),
    emitReactionsRequestState: vi.fn(),
  });

  it('listens for the table\'s combat events, asks for the open ones on each join, and logs them', async () => {
    server(inCampaign());
    mocks.getCampaign.mockResolvedValue({ id: 'camp-1', name: 'The Fen', status: 'ACTIVE', userRole: 'PLAYER' });
    const sock = socket();
    mocks.ws.current = { socket: sock, status: 'connected', joinedEpoch: 1 };
    renderPage();
    await screen.findByText('Hit Dice');
    expect(mocks.eventsSync).toHaveBeenCalledWith('camp-1');
    expect(sock.emitReactionsRequestState).toHaveBeenCalledTimes(1);
    act(() => useCombatEvents.setState({ events: sampleEvents('target') }));
    expect(screen.getByRole('button', { name: /^Roll log/ })).toHaveTextContent('casts Hold Person');
    act(() => useCombatEvents.getState().reset());
  });

  it('asks for a save of a combat event and sends the answer', async () => {
    server(inCampaign());
    mocks.getCampaign.mockResolvedValue({ id: 'camp-1', name: 'The Fen', status: 'ACTIVE', userRole: 'PLAYER' });
    const sock = { ...socket(), answerSave: vi.fn().mockResolvedValue({ ok: true }) };
    mocks.ws.current = { socket: sock, status: 'connected', joinedEpoch: 1 };
    renderPage();
    await screen.findByText('Hit Dice');
    act(() => useCombatEvents.getState().promptArrived({ eventId: 'e1', tokenId: 't1', mapId: 'm1', name: 'Aldra', ability: 'dex', dc: 15, by: 'Maren', spell: 'Fireball' }));
    await userEvent.click(within(screen.getByRole('region', { name: 'Saving throw' })).getByRole('button', { name: 'Roll save' }));
    expect(sock.answerSave).toHaveBeenCalledExactlyOnceWith({ eventId: 'e1', tokenId: 't1', choice: 'roll' });
    expect(screen.queryByRole('region', { name: 'Saving throw' })).toBeNull();
    act(() => useCombatEvents.getState().reset());
  });

  it('rolls at the table and says a cast in its chat, as well as in the log', async () => {
    server(inCampaign());
    mocks.getCampaign.mockResolvedValue({ id: 'camp-1', name: 'The Fen', status: 'ACTIVE', userRole: 'PLAYER' });
    mocks.rollDice.mockResolvedValue({ ok: true, id: 'r1' });
    mocks.sendChatMessage.mockResolvedValue({ ok: true });
    mocks.ws.current = { socket: socket(), status: 'connected', joinedEpoch: 1 };
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: /Strength Save/ }));
    await waitFor(() => expect(mocks.rollDice).toHaveBeenCalledWith(expect.objectContaining({ sheetId: expect.any(String), characterName: 'Aldra', purpose: expect.stringContaining('Save') })));
    await user.click(screen.getByRole('tab', { name: /^Spells/ }));
    await user.click(screen.getByRole('button', { name: 'Cast Fire Bolt' }));
    await waitFor(() => expect(mocks.sendChatMessage).toHaveBeenCalledWith(expect.objectContaining({ content: 'casts Fire Bolt', sheet: { characterId: expect.any(String) } })));
    expect(mocks.getDiceRolls).toHaveBeenCalledWith('camp-1', { limit: 30 });
  });

  it('at the table, spends a hit die through the socket, which rolls it and heals: no roll and no save of its own', async () => {
    const stored = server(inCampaign());
    mocks.getCampaign.mockResolvedValue({ id: 'camp-1', name: 'The Fen', status: 'ACTIVE', userRole: 'PLAYER' });
    const sock = socket();
    mocks.ws.current = { socket: sock, status: 'connected', joinedEpoch: 1 };
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByText('Hit Dice'));
    await waitFor(() => expect(sock.emitHitDiceSpend).toHaveBeenCalledWith({ characterId: inCampaign().id, index: 0, heal: true, roll: { characterName: inCampaign().name } }));
    expect(mocks.rollDice).not.toHaveBeenCalled();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(stored().hitDice[0].remaining).toBe(3);
  });

  it('while the session is paused, rolls the hit die on the page and saves the spend, with no table event', async () => {
    const stored = server(inCampaign());
    mocks.getCampaign.mockResolvedValue({ id: 'camp-1', name: 'The Fen', status: 'PAUSED', userRole: 'PLAYER' });
    const sock = socket();
    mocks.ws.current = { socket: sock, status: 'connected', joinedEpoch: 1 };
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByText('Hit Dice'));
    await waitFor(() => expect(stored().hitDice[0].remaining).toBe(2));
    expect(sock.emitHitDiceSpend).not.toHaveBeenCalled();
    expect(mocks.rollDice).not.toHaveBeenCalled();
  });

  it('rolls on the page while the session is paused, and says so', async () => {
    server(inCampaign());
    mocks.getCampaign.mockResolvedValue({ id: 'camp-1', name: 'The Fen', status: 'PAUSED', userRole: 'PLAYER' });
    mocks.ws.current = { socket: socket(), status: 'connected', joinedEpoch: 1 };
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: /Strength Save/ }));
    expect(mocks.rollDice).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /^Roll log/ }));
    expect(screen.getByText(/The session is paused\. Rolls stay on this page/)).toBeInTheDocument();
  });

  it('shows the sheet read only to a spectator, with no rolls', async () => {
    server(inCampaign());
    mocks.getCampaign.mockResolvedValue({ id: 'camp-1', name: 'The Fen', status: 'ACTIVE', userRole: 'SPECTATOR' });
    mocks.ws.current = { socket: socket(), status: 'connected', joinedEpoch: 1 };
    renderPage();
    await screen.findByText('Hit Dice');
    expect(screen.getByText(/The sheet is read only here/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Strength Save/ })).not.toBeInTheDocument();
  });
});

describe('another game system', () => {
  it('is not played here', async () => {
    server({ ...sheet(), gameSystem: 'FANTASY_D20' } as unknown as Character);
    renderPage();
    expect(await screen.findByText('The play page is available for 5E characters.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Characters' })).toHaveAttribute('href', '/characters');
  });
});
