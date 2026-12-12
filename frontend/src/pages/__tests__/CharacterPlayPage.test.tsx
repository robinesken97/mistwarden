// Added for Mistwarden on 2026-12-11.
/**
 * The play page (/characters/:id/play): a character without a campaign rolls here
 * and keeps a log, spends a hit die and casts through saved changes to the sheet,
 * and says nothing about a chat; a character in a campaign rolls at its table.
 * Only 5E characters are played here.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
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

import CharacterPlayPage from '../CharacterPlayPage';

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
  return () => stored.data as { hitDice: { remaining: number }[]; spellcasting: { slots: Record<string, { expended: number }> } };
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

  it('spends a hit die by saving the sheet, after the roll is made', async () => {
    const stored = server(sheet());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByText(/d6 · spend/));
    await waitFor(() => expect(stored().hitDice[0].remaining).toBe(2));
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
    const castRow = (await screen.findByRole('log', { name: 'Rolls and casts' })).querySelector('li')!;
    expect(castRow.textContent).toBe('Aldra casts Fire Bolt');
    // Who in the accent, the spell in ink and bold, the filler muted.
    expect(within(castRow).getByText('Aldra')).toHaveClass('text-brand-ink', 'font-semibold');
    expect(within(castRow).getByText('Fire Bolt')).toHaveClass('text-ink', 'font-bold');
    expect(within(castRow).getByText('casts')).toHaveClass('text-ink-muted');
    expect(screen.queryByText(/could not be posted/)).not.toBeInTheDocument();
    expect(stored().spellcasting.slots['1'].expended).toBe(0);
  });

  it('lets the owner give inspiration and XP to their own sheet, and offers no level-up', async () => {
    server(sheet({ experiencePoints: 100, inspiration: 0 }));
    renderPage();
    await screen.findByText('Hit Dice');
    expect(screen.getByRole('button', { name: 'Give one inspiration' })).toBeInTheDocument();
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

  it('is its own GM for inspiration and XP only: no GM banner, secret rolls, level-up or approval', async () => {
    server(sheet({ experiencePoints: 100, inspiration: 0 }));
    renderPage();
    await screen.findByText('Hit Dice');
    expect(screen.getByRole('button', { name: 'Give one inspiration' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Award XP' })).toBeInTheDocument();
    expect(screen.queryByText(/as GM/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/secret/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Waiting for your GM/)).not.toBeInTheDocument();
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
    await waitFor(() => expect(mocks.rollDice).toHaveBeenCalledWith(expect.objectContaining({ characterName: 'Aldra', purpose: expect.stringContaining('Save') })));
    await user.click(screen.getByRole('tab', { name: /^Spells/ }));
    await user.click(screen.getByRole('button', { name: 'Cast Fire Bolt' }));
    await waitFor(() => expect(mocks.sendChatMessage).toHaveBeenCalledWith(expect.objectContaining({ content: 'Aldra casts Fire Bolt' })));
    expect(mocks.getDiceRolls).toHaveBeenCalledWith('camp-1', { limit: 30 });
  });

  it('spends a hit die only on its own roll\'s answer, whatever other players roll, and says a failed save', async () => {
    const stored = server(inCampaign());
    mocks.getCampaign.mockResolvedValue({ id: 'camp-1', name: 'The Fen', status: 'ACTIVE', userRole: 'PLAYER' });
    const handlers: Record<string, (roll: unknown) => void> = {};
    const sock = { ...socket(), on: vi.fn((event: string, fn: (roll: unknown) => void) => { handlers[event] = fn; }) };
    mocks.ws.current = { socket: sock, status: 'connected', joinedEpoch: 1 };
    let answer!: (a: { ok: boolean; id?: string; error?: string }) => void;
    mocks.rollDice.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByText(/d6 · spend/));
    // Another player's roll arrives first: no die is spent for it.
    handlers['dice.rolled']?.({ id: 'other', userId: 'user-2', userName: 'Wenna', characterName: 'Wenna', expression: '1d6', result: 4, breakdown: { expression: '1d6', rolls: [], total: 4, formula: '' }, purpose: 'Spend a Hit Die', timestamp: '2026-12-11T20:00:00.000Z' });
    await new Promise((r) => setTimeout(r, 50));
    expect(stored().hitDice[0].remaining).toBe(3);
    // Its own answer is a refusal: still none spent.
    answer({ ok: false, error: 'Too many rolls' });
    await new Promise((r) => setTimeout(r, 50));
    expect(stored().hitDice[0].remaining).toBe(3);
    // Its own answer is ok, but the save is refused: the roll stands, the page says the die was not saved.
    mocks.updateCharacter.mockRejectedValueOnce(Object.assign(new Error('Server error'), { response: { status: 500, data: { error: 'Server error' } } }));
    await user.click(screen.getByText(/d6 · spend/));
    answer({ ok: true, id: 'mine' });
    expect(await screen.findByRole('alert')).toHaveTextContent(/Server error|could not be saved/);
    expect(stored().hitDice[0].remaining).toBe(3);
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
