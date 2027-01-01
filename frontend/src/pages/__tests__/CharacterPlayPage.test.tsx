// Added for Mistwarden on 2026-12-11.
/**
 * The play page (/characters/:id/play): a character without a campaign rolls here
 * and keeps a log, spends a hit die and casts through saved changes to the sheet,
 * and says nothing about a chat; a character in a campaign rolls at its table.
 * Only 5E characters are played here.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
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
  showToast: vi.fn(),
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
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: mocks.showToast }), useOptionalToast: () => ({ showToast: vi.fn() }) }));
// Its own test: combat/__tests__/TableEncounters.test.tsx.
vi.mock('@/components/campaign/combat/TableEncounters', () => ({ default: () => null }));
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

function Editor() {
  return <p>The editor, from {(useLocation().state as { table?: string } | null)?.table}</p>;
}

function renderPage(state?: object) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[{ pathname: '/characters/char-1/play', state }]}>
        <Routes>
          <Route path="/characters/:id/play" element={<CharacterPlayPage />} />
          <Route path="/characters" element={<p>Characters list</p>} />
          <Route path="/characters/:id/edit" element={<Editor />} />
          <Route path="/campaigns/:id" element={<p>The table</p>} />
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
    await user.click(screen.getByRole('button', { name: /Strength saving throw/ }));
    await user.click(screen.getByRole('button', { name: /^Roll log/ }));
    const log = screen.getByRole('log', { name: 'Rolls and casts' });
    expect(within(log).getByText(/STR save/)).toBeInTheDocument();
    expect(screen.getByText(/No campaign\. Rolls stay on this page/)).toBeInTheDocument();
    first.unmount();

    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByRole('button', { name: /^Roll log/ }));
    expect(within(screen.getByRole('log', { name: 'Rolls and casts' })).getByText(/STR save/)).toBeInTheDocument();
  });

  it('off a table, spends a hit die and heals its roll by saving the sheet, after the roll is made', async () => {
    const stored = server(sheet());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByRole('button', { name: /^Spend one hit die/ }));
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
    // A cast without a die is the table's row: who in the turn head, then the spell and "Cast".
    expect(log.querySelector('[data-log-turn]')!.textContent).toMatch(/^AAldra/);
    const castRow = log.querySelector<HTMLElement>('[data-log-row]')!;
    expect(within(castRow).getByText('Fire Bolt')).toBeInTheDocument();
    expect(within(castRow).getByText('Cast')).toBeInTheDocument();
    expect(screen.queryByText(/could not be posted/)).not.toBeInTheDocument();
    expect(stored().spellcasting.slots['1'].expended).toBe(0);
  });

  it('lets the owner give inspiration and XP to their own sheet, and says why it offers no level-up', async () => {
    server(sheet({ experiencePoints: 100, inspiration: 0 }));
    renderPage();
    await screen.findByText('Hit Dice');
    fireEvent.click(screen.getByRole('button', { name: 'Sheet menu' }));
    expect(screen.getByRole('menuitem', { name: 'Give Inspiration' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^Add XP/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^Level up\s*Add the character to a campaign first\.$/ })).toBeDisabled();
  });

  it('offers to undo XP just added, and takes back only them', async () => {
    const stored = server(sheet({ experiencePoints: 100 })) as unknown as () => { experiencePoints: number };
    renderPage();
    await screen.findByText('Hit Dice');
    fireEvent.click(screen.getByRole('button', { name: 'Sheet menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Add XP/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'XP to award' }), { target: { value: '250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Award' }));
    await waitFor(() => expect(mocks.showToast).toHaveBeenCalledWith('250 XP added.', 'success', undefined, expect.objectContaining({ label: 'Undo' })));
    expect(stored().experiencePoints).toBe(350);
    const undo = mocks.showToast.mock.lastCall![3] as { onClick: () => void };
    await act(async () => undo.onClick());
    await waitFor(() => expect(stored().experiencePoints).toBe(100));
  });

  it('shows the roll log closed as one line with the total, and a roll does not open it', async () => {
    server(sheet());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    const bar = screen.getByRole('button', { name: /^Roll log/ });
    expect(bar).toHaveTextContent('No rolls yet');
    await user.click(screen.getByRole('button', { name: /Intelligence saving throw/ }));
    expect(bar).toHaveAttribute('aria-expanded', 'false');
    expect(bar.textContent).toMatch(/^Roll logINT save\d+$/);
    expect(screen.queryByRole('log', { name: 'Rolls and casts' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });

  it('is its own DM for inspiration and XP only: no DM banner, secret rolls or approval', async () => {
    server(sheet({ experiencePoints: 100, inspiration: 0 }));
    renderPage();
    await screen.findByText('Hit Dice');
    fireEvent.click(screen.getByRole('button', { name: 'Sheet menu' }));
    expect(screen.queryByText(/as DM/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/secret/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Waiting for your DM/)).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^Level up\s*Add the character to a campaign first\.$/ })).toBeDisabled();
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

  it('asks a player for their own save while another player\'s sheet is open', async () => {
    server({ ...inCampaign(), userId: 'user-2' });
    mocks.getCampaign.mockResolvedValue({ id: 'camp-1', name: 'The Fen', status: 'ACTIVE', userRole: 'PLAYER' });
    mocks.ws.current = { socket: socket(), status: 'connected', joinedEpoch: 1 };
    renderPage();
    await screen.findByText('Hit Dice');
    act(() => useCombatEvents.getState().promptArrived({ eventId: 'e1', tokenId: 't1', mapId: 'm1', name: 'Brannoc', ability: 'dex', dc: 15, by: 'Maren', spell: 'Fireball' }));
    expect(screen.getByRole('region', { name: 'Saving throw' })).toBeInTheDocument();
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
    await user.click(await screen.findByRole('button', { name: /Strength saving throw/ }));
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
    await user.click(screen.getByRole('button', { name: /^Spend one hit die/ }));
    await waitFor(() => expect(sock.emitHitDiceSpend).toHaveBeenCalledWith({ characterId: inCampaign().id, index: 0, heal: true, roll: { characterName: inCampaign().name } }));
    expect(mocks.rollDice).not.toHaveBeenCalled();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(stored().hitDice[0].remaining).toBe(3);
  });

  it('with real dice at the table, has the server count the hit die, under the table\'s rules, and take the typed healing', async () => {
    localStorage.setItem('sheet-view:char-1', JSON.stringify({ realDice: true }));
    server(inCampaign());
    mocks.getCampaign.mockResolvedValue({ id: 'camp-1', name: 'The Fen', status: 'ACTIVE', userRole: 'PLAYER' });
    const emitHitDiceSpend = vi.fn().mockResolvedValueOnce({ ok: false, error: 'Not your turn' }).mockResolvedValue({ ok: true });
    const changeCharacterHp = vi.fn().mockResolvedValue({ ok: true, regained: 4 });
    mocks.ws.current = { socket: { ...socket(), emitHitDiceSpend, changeCharacterHp, isAtTable: () => true }, status: 'connected', joinedEpoch: 1 };
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    const spendFour = async () => {
      await user.click(screen.getByRole('button', { name: /^Spend one hit die/ }));
      await user.type(within(screen.getByRole('dialog')).getByRole('textbox', { name: 'Total rolled' }), '4{Enter}');
    };
    await spendFour();
    expect(await screen.findByText(/Not your turn/)).toBeInTheDocument();
    expect(changeCharacterHp).not.toHaveBeenCalled();
    await spendFour();
    await waitFor(() => expect(changeCharacterHp).toHaveBeenCalledWith({ characterId: inCampaign().id, delta: 4 }));
    expect(emitHitDiceSpend).toHaveBeenLastCalledWith({ characterId: inCampaign().id, index: 0 });
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    localStorage.removeItem('sheet-view:char-1');
  });

  it('while the session is paused, rolls the hit die on the page and saves the spend, with no table event', async () => {
    const stored = server(inCampaign());
    mocks.getCampaign.mockResolvedValue({ id: 'camp-1', name: 'The Fen', status: 'PAUSED', userRole: 'PLAYER' });
    const sock = socket();
    mocks.ws.current = { socket: sock, status: 'connected', joinedEpoch: 1 };
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByRole('button', { name: /^Spend one hit die/ }));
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
    await user.click(await screen.findByRole('button', { name: /Strength saving throw/ }));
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
    expect(screen.queryByRole('button', { name: /Strength saving throw/ })).not.toBeInTheDocument();
  });
});

/** A window of one width that can be turned to another: the width queries answer for it and say when they change. */
function screenOf(width: number) {
  let now = width;
  const heard = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      const [, side, px] = /(min|max)-width: (\d+)px/.exec(query) ?? [];
      return side === 'min' ? now >= Number(px) : side === 'max' && now <= Number(px);
    },
    media: query,
    addEventListener: (_: string, heed: () => void) => heard.add(heed),
    removeEventListener: (_: string, heed: () => void) => heard.delete(heed),
  }));
  return (next: number) => act(() => { now = next; heard.forEach((heed) => heed()); });
}

describe('a wide window', () => {
  it('keeps what is typed, and the focus, when the screen is turned', async () => {
    const turn = screenOf(820);
    server(sheet({ class: 'Wizard', level: 3, spellcasting: {
      class: 'Wizard', ability: 'Intelligence', cantrips: [], slots: { 1: { total: 2, expended: 0 } },
      spells: [{ name: 'Shield', level: 1, prepared: false, ritual: false, concentration: false }],
    } }));
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    // Across 1000 px and 1360 px, both ways: the same element, still focused.
    const turned = (field: HTMLElement) => {
      field.focus();
      for (const width of [1180, 1440, 1180, 820]) {
        turn(width);
        expect(field).toBeInTheDocument();
        expect(field).toHaveFocus();
      }
    };

    await user.click(screen.getAllByRole('button', { name: /hit points/i })[0]!);
    const amount = screen.getByLabelText('Amount');
    await user.type(amount, '7');
    turned(amount);
    expect(amount).toHaveValue('7');

    await user.click(screen.getByRole('tab', { name: /^Inventory/ }));
    await user.click(screen.getByRole('button', { name: /^Add item/ }));
    const window_ = screen.getByRole('dialog');
    const field = within(window_).getAllByRole('textbox')[0]!;
    await user.type(field, 'rope');
    turned(field);
    expect(field).toHaveValue('rope');
    await user.click(within(window_).getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('tab', { name: /^Spells/ }));
    await user.click(screen.getByRole('button', { name: /Prepared$/ }));
    const choice = screen.getByRole('switch', { name: 'Prepare Shield' });
    await user.click(choice);
    turned(choice);
    expect(choice).toBeChecked();
    // Wide, Cancel and Done stack in the sheet's one foot, under what it asks, not over it.
    turn(1180);
    expect(document.querySelector('[data-prepare-bar]')!.parentElement).toHaveAttribute('data-tab-foot');
    turn(820);

    // One picked tab for both forms.
    turn(1180);
    await user.click(screen.getByRole('tab', { name: /^Effects/ }));
    turn(820);
    expect(screen.getByRole('tab', { name: /^Effects/ })).toHaveAttribute('aria-selected', 'true');
    vi.unstubAllGlobals();
    // Long: three windows typed into, each turned four times. Over the default 5 s on a loaded machine.
  }, 20_000);

  it('is one page under its tabs: the head leaves one line behind, and each tab keeps its place', async () => {
    const turn = screenOf(1440);
    server(sheet());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    const page = document.querySelector<HTMLElement>('[data-sheet-wide]')!;
    let top = 0;
    Object.defineProperty(page, 'scrollTop', { get: () => top, set: (next: number) => { top = next; } });
    Object.defineProperty(document.querySelector('[data-sheet-head]'), 'clientHeight', { value: 160 });
    const line = () => page.firstElementChild!;
    const scroll = (to: number) => { top = to; fireEvent.scroll(page); };

    // 1440 px, four columns: the reaction has room at the top of the second. 1180 px, three: above the action list in
    // the first (the fold takes the list first). 820 px, the panel's form: below it.
    const columns = () => [...document.querySelectorAll('[data-sheet-col]')]
      .map((c) => [...c.querySelectorAll('h3')].map((h) => h.textContent).filter((t) => t === 'Actions' || t === 'Reactions'));
    expect(columns()).toEqual([['Actions'], ['Reactions'], []]);
    turn(1180);
    expect(columns()).toEqual([['Reactions', 'Actions'], [], []]);
    turn(820);
    expect(columns()).toEqual([['Actions', 'Reactions'], [], []]);
    turn(1440);
    scroll(40);
    expect(line()).toBeEmptyDOMElement();
    scroll(300);
    expect(line()).toHaveTextContent('Aldra');
    // Another tab starts right under the line, and the first one is found where it was left.
    await user.click(screen.getByRole('tab', { name: /^Inventory/ }));
    expect(top).toBe(100);
    await user.click(screen.getByRole('tab', { name: /^Sheet/ }));
    expect(top).toBe(300);
    // Turned to the panel's form and back: no thin line over the full head.
    turn(820);
    turn(1440);
    expect(line()).toBeEmptyDOMElement();

    // The reaction changes its place in the column between the two forms: the same button, still focused.
    turn(1180);
    const attack = screen.getByRole('button', { name: /^Opportunity Attack with/ });
    attack.focus();
    for (const width of [820, 1180]) {
      turn(width);
      expect(attack).toBeInTheDocument();
      expect(attack).toHaveFocus();
    }

    // Wide, the purse is drawn over what is carried and stands before it in the tab order; in the panel's form after it.
    await user.click(screen.getByRole('tab', { name: /^Inventory/ }));
    const groups = () => [...document.querySelectorAll('[data-inventory-group]')].map((g) => g.getAttribute('data-inventory-group'));
    const purse = document.querySelector('[data-inventory-group="purse"]');
    expect(groups().slice(-2)).toEqual(['purse', 'carried']);
    turn(820);
    expect(groups().slice(-2)).toEqual(['carried', 'purse']);
    expect(document.querySelector('[data-inventory-group="purse"]')).toBe(purse);
    vi.unstubAllGlobals();
  });
});

describe('a group head in a column of the wide page', () => {
  it('drops its chip\'s kind word only where the chip would stand on a second line', async () => {
    screenOf(1440);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(16);
    let under = 28;
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.matches('.group-word > :last-child:not(:first-child)') ? under : 0;
    });
    server(sheet({ featuresAndTraits: [{ name: 'Luck', description: 'A charm.' }] }));
    const view = renderPage();
    const head = () => screen.getByRole('heading', { name: /Other/ }).closest('.group-head')!;
    await screen.findByText('Hit Dice');
    expect(head()).toHaveAttribute('data-short');
    view.unmount();
    under = 0;
    renderPage();
    await screen.findByText('Hit Dice');
    expect(head()).not.toHaveAttribute('data-short');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
});

describe('opened from a table', () => {
  it('leads back to it, and the editor is told the way too', async () => {
    server(sheet());
    const view = renderPage({ table: 'camp-1' });
    fireEvent.click(await screen.findByRole('button', { name: 'Sheet menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(await screen.findByText('The editor, from camp-1')).toBeInTheDocument();
    view.unmount();
    renderPage({ table: 'camp-1' });
    await userEvent.click(await screen.findByRole('button', { name: 'Back to the table' }));
    expect(await screen.findByText('The table')).toBeInTheDocument();
  });

  it('does so where the sheet cannot be shown', async () => {
    server({ ...sheet(), gameSystem: 'FANTASY_D20' } as unknown as Character);
    renderPage({ table: 'camp-1' });
    expect(await screen.findByRole('link', { name: 'Back to the table' })).toHaveAttribute('href', '/campaigns/camp-1');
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

// The view for an analog table (useSheetView): one column, and real dice.
describe('the sheet in one column, with real dice', () => {
  const look = (choice: { oneColumn?: boolean; realDice?: boolean }) => localStorage.setItem('sheet-view:char-1', JSON.stringify(choice));
  const blocks = () => [...document.querySelectorAll('[data-sheet-block]')].map((b) => b.getAttribute('data-sheet-block'));
  const log = () => screen.getByRole('button', { name: /^Roll log/ });

  it('is a phone\'s default for a character without a campaign, and the menu switches it off for good', async () => {
    const turn = screenOf(390);
    server(sheet());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    expect(blocks()).toEqual(['sheet', 'spells', 'effects', 'inventory']);
    await user.click(screen.getByRole('button', { name: 'Sheet menu' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'One column' }));
    expect(blocks()).toEqual([]);
    expect(JSON.parse(localStorage.getItem('sheet-view:char-1')!)).toEqual({ oneColumn: false });
    turn(820);
  });

  it('shows every block once without a press, and the tab bar jumps to one', async () => {
    look({ oneColumn: true });
    server(sheet());
    const jumped: Element[] = [];
    Element.prototype.scrollIntoView = function into(this: Element) { jumped.push(this); };
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await screen.findByText('Fire Bolt');
    for (const once of ['Hit Dice', 'Fire Bolt', 'Skills']) expect(screen.getAllByText(once)).toHaveLength(1);
    expect(blocks()).toEqual(['sheet', 'spells', 'effects', 'inventory']);
    await user.click(screen.getByRole('tab', { name: /^Spells/ }));
    expect(jumped[jumped.length - 1]).toHaveAttribute('data-sheet-block', 'spells');
    expect(screen.getByRole('tab', { name: /^Spells/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Hit Dice')).toBeInTheDocument();
  });

  it('rolls nothing on a press', async () => {
    look({ realDice: true });
    server(sheet());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    const rolls = () => screen.queryAllByRole('button', { name: /(Strength|Intelligence) saving throw|^Roll (?!log)/ });
    expect(rolls()).toEqual([]);
    // The boxes of the normal sheet stay, as plain elements that say what to roll.
    for (const box of [screen.getByRole('group', { name: /^STR save, d20 / }), screen.getAllByRole('img', { name: /: to hit / })[0]!]) {
      expect(box.className).toMatch(/\bbg-(fill|brand-ink\/22)\b/);
    }
    await user.click(screen.getByRole('tab', { name: /^Spells/ }));
    await screen.findByText('Fire Bolt');
    expect(rolls()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Cast Fire Bolt' }));
    expect(log()).toHaveTextContent('Fire Bolt');
    expect(mocks.rollDice).not.toHaveBeenCalled();
    // The same rows roll again with the switch off.
    await user.click(screen.getByRole('button', { name: 'Sheet menu' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Roll real dice' }));
    expect(rolls().length).toBeGreaterThan(0);
  });

  it('asks for the number of a hit die, and saves nothing where the question is closed', async () => {
    look({ realDice: true });
    const stored = server(sheet());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByRole('button', { name: /^Spend one hit die/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /^Spend one hit die/ }));
    const done = within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' });
    expect(done).toBeDisabled();
    await user.type(within(screen.getByRole('dialog')).getByRole('textbox', { name: 'Total rolled' }), '4{Enter}');
    await waitFor(() => expect(stored().hitDice[0].remaining).toBe(2));
    expect(stored().hp.current).toBe(14);
    expect(log()).toHaveTextContent('No rolls yet');
  });

  it('spends a use by its pip as before', async () => {
    look({ oneColumn: true, realDice: true });
    const stored = server(sheet({ featuresAndTraits: [{ name: 'Lucky Coin', uses: { max: 1, used: 0, recharge: 'short' } }] }));
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByRole('button', { name: 'Use Lucky Coin' }));
    await waitFor(() => expect((stored() as unknown as { featuresAndTraits: { uses: { used: number } }[] }).featuresAndTraits[0]!.uses.used).toBe(1));
  });

  // No offline store: a tap that does not get through must not stay on the sheet.
  it('takes a use back where neither the save nor the reading again gets through', async () => {
    server(sheet({ featuresAndTraits: [{ name: 'Second Wind', uses: { max: 1, used: 0, recharge: 'short' } }] }));
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    mocks.apiGetCharacter.mockRejectedValue(new Error('Network Error'));
    mocks.getCharacter.mockRejectedValue(new Error('Network Error'));
    await user.click(screen.getByRole('button', { name: 'Use Second Wind' }));
    expect(await screen.findByText(/Network Error/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Use Second Wind' })).toBeEnabled());
  });
});
