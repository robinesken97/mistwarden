// Added for Mistwarden on 2026-12-25.
/**
 * "Roll real dice" at a table (useSheetView): no control of the sheet and no notice of the table page sends an event the server
 * rolls dice for, and what costs something is still spent.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { Character } from '@/types';
import { fifthEditionCharacter } from '@/components/character-sheets/fifth-edition/__tests__/fifthEditionFixture';
import { CampaignContext } from '@/contexts/CampaignContext';
import { useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';

/** The events the server answers with a roll of its own (emitDeathSaveRoll only without a typed result). */
const ROLLING = ['rollDice', 'requestCombat', 'healByFeature', 'rollStealth', 'startContest', 'rollContest', 'escapeEffect', 'emitDeathSaveRoll',
  'emitConcentrationRoll', 'emitHitDiceSpend', 'emitInitiativeRoll', 'rollInitiativeGroup', 'readScroll', 'emitEffectDispel', 'answerCheck', 'answerSave'];

const mocks = vi.hoisted(() => {
  const sent: string[] = [];
  const fns: Record<string, ReturnType<typeof vi.fn>> = {};
  /** A table that takes every event and notes its name. */
  const socket = new Proxy({} as Record<string, ReturnType<typeof vi.fn>>, {
    // Not at a table of its own, so hit points are saved with the sheet and can be read back.
    get: (_, name: string) => (fns[name] ??= name === 'on' || name === 'off' ? vi.fn() : name === 'isAtTable' ? vi.fn(() => false) : vi.fn((..._args: unknown[]) => {
      sent.push(name);
      return Promise.resolve({ ok: true, id: 'x', applied: [], pending: [] });
    })),
  });
  return { sent, fns, socket, dropGrantedDie: vi.fn(), getCharacter: vi.fn(), apiGetCharacter: vi.fn(), updateCharacter: vi.fn(), getCampaign: vi.fn(), showToast: vi.fn() };
});
vi.mock('@/services/character.service', () => ({ default: { getCharacter: mocks.getCharacter } }));
vi.mock('@/services/campaign.service', () => ({ default: { getCampaign: mocks.getCampaign } }));
vi.mock('@/services/api', () => {
  const api = {
    getCharacter: mocks.apiGetCharacter, updateCharacter: mocks.updateCharacter, listCampaignSpells: vi.fn().mockResolvedValue([]),
    getCampaignSpell: vi.fn().mockRejectedValue(new Error('not found')), getDiceRolls: vi.fn().mockResolvedValue({ rolls: [] }),
    listCampaignItems: vi.fn().mockResolvedValue([]), getCampaignItem: vi.fn(), dropGrantedDie: mocks.dropGrantedDie,
  };
  return { api, default: api };
});
vi.mock('@/contexts/AuthContext', async () => {
  const { createContext } = await import('react');
  const auth = { user: { id: 'user-1', displayName: 'Robin', platformRole: 'USER' } };
  return { AuthContext: createContext(auth), useAuth: () => auth };
});
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: mocks.showToast }), useOptionalToast: () => ({ showToast: mocks.showToast }) }));
vi.mock('@/contexts/WebSocketContext', () => {
  const ws = { socket: mocks.socket, status: 'connected', joinedEpoch: 1 };
  return { WebSocketProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>, useOptionalWebSocket: () => ws, useWebSocket: () => ws };
});
vi.mock('@/hooks/useInitiativeSync', () => ({ useInitiativeSync: () => undefined }));
vi.mock('@/hooks/useEffectsSync', () => ({ useEffectsSync: () => undefined }));
vi.mock('@/hooks/useCombatEventsSync', () => ({ useCombatEventsSync: () => undefined }));

import CharacterPlayPage from '../CharacterPlayPage';
import { TableCharacterNotices, TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';

const feature = (name: string, more: object = {}) => ({ name, description: '', ...srdFeatureBlocks(name), ...more });
const secondWind = () => ({
  name: 'Second Wind', description: '', uses: { max: 1, used: 0, recharge: 'short' },
  effects: [{ name: 'Second Wind', source: { kind: 'feature', name: 'Second Wind' }, modifiers: [{ kind: 'heal', dice: { count: 1, sides: 10 }, amount: { class: 'fighter' }, to: 'self', action: 'bonus' }] }],
});
const sheet = (over: Record<string, unknown> = {}) => ({
  ...fifthEditionCharacter({
    class: 'Fighter', level: 7, classes: [{ name: 'Fighter', level: 5 }, { name: 'Paladin', level: 2 }], proficiencyBonus: 3,
    hp: { maximum: 40, current: 20, temporary: 0 },
    hitDice: [{ class: 'Fighter', die: 'd10', maximum: 5, remaining: 5 }],
    featuresAndTraits: [secondWind(), feature('Divine Smite')],
    spellcasting: {
      class: 'Paladin', ability: 'charisma', cantrips: [], slots: { 1: { total: 4, expended: 0 }, 3: { total: 2, expended: 0 } },
      spells: [{ name: 'Fire Bolt', level: 0, prepared: true }, { name: 'Dispel Magic', level: 3, prepared: true }],
    },
    inventory: [
      { name: 'Longsword', quantity: 1, equipped: true, equippable: true },
      { name: 'Potion of Healing', quantity: 2, useRoll: '2d4+2', heals: true },
    ],
    ...over,
  }),
  campaignId: 'camp-1',
}) as Character;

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
  return () => stored.data as unknown as {
    hp: { current: number }; featuresAndTraits: { uses?: { used: number } }[]; inventory: { name: string; quantity: number }[];
    concentration?: { spell?: string; pendingSaves?: unknown[] } | null;
  };
}

/** The character's turn in a fight. */
const fight = () => useGameStore.setState({
  combat: { active: true, round: 1, currentTokenId: 't', turnId: 'r1-t', combatants: [{ tokenId: 't', mapId: 'm1', name: 'Aldra', characterId: 'char-1', economy: { action: false, bonus: false, reaction: false, movementFt: 0 } }] } as never,
});
const effect = (name: string, more: object = {}) => ({
  id: `fx-${name}`, targetCharacterId: 'char-1', targetTokenId: null, casterCharacterId: null, casterTokenId: null, pending: false, canEnd: true, canAccept: false,
  effect: { name, source: { kind: 'spell', name }, modifiers: [] }, ...more,
}) as unknown as EffectView;

const realDice = () => localStorage.setItem('sheet-view:char-1', JSON.stringify({ realDice: true, oneColumn: true }));
const dialog = () => within(screen.getByRole('dialog'));
const type = async (total: string) => userEvent.type(dialog().getByRole('textbox', { name: 'Total rolled' }), `${total}{Enter}`);
const rolled = () => mocks.sent.filter((name) => ROLLING.includes(name));

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/characters/char-1/play']}>
        <Routes><Route path="/characters/:id/play" element={<CharacterPlayPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const initial = useGameStore.getState();
beforeEach(() => {
  vi.clearAllMocks();
  mocks.sent.length = 0;
  localStorage.clear();
  useGameStore.setState(initial, true);
  mocks.getCampaign.mockResolvedValue({ id: 'camp-1', name: 'The Fen', status: 'ACTIVE', userRole: 'PLAYER' });
});

/** Every button and switch of the sheet, pressed once, dialogs closed unanswered. */
async function pressEverything() {
  const skip = /menu|^Roll log|^Back|Delete|Remove/i;
  const pressed = new Set<string>();
  for (let pass = 0; pass < 3; pass += 1) {
    for (const control of [...document.querySelectorAll<HTMLElement>('button, [role="switch"]')]) {
      const name = control.getAttribute('aria-label') ?? control.textContent ?? '';
      if (!control.isConnected || (control as HTMLButtonElement).disabled || skip.test(name) || pressed.has(name)) continue;
      pressed.add(name);
      await act(async () => { fireEvent.click(control); });
      for (const open of screen.queryAllByRole('dialog')) {
        const cancel = within(open).queryByRole('button', { name: /^(Cancel|Close)$/ });
        await act(async () => { fireEvent.click(cancel ?? document.body); });
      }
    }
  }
  return pressed;
}

const table = () => {
  fight();
  useGameStore.setState({
    effects: [
      effect('Grappled', { effect: { name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] } }),
      effect('Shield of Faith'),
    ],
  });
  return server(sheet());
};

// Each case loads the play page and presses through it: seconds on a busy machine, past the default limits of a test and of a wait.
configure({ asyncUtilTimeout: 10_000 });

describe('real dice at a table', { timeout: 30_000 }, () => {
  it('sends no rolling event, whatever is pressed on the sheet', async () => {
    realDice();
    table();
    renderPage();
    await screen.findByText('Hit Dice');
    const pressed = await pressEverything();
    // The sweep reached the rows that would roll.
    for (const name of [/Longsword/, /Grapple/, /Initiative/, /Spend one hit die/, /Use Second Wind/]) expect([...pressed].some((n) => name.test(n))).toBe(true);
    expect(rolled()).toEqual([]);
  });

  it('would send them with the switch off', async () => {
    table();
    renderPage();
    await screen.findByText('Hit Dice');
    await pressEverything();
    expect(rolled()).toContain('rollDice');
  });

  it('asks for Second Wind\'s die, adds the level itself, and spends the use only with a number', async () => {
    realDice();
    fight();
    const stored = server(sheet());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByRole('button', { name: 'Use Second Wind' }));
    expect(dialog().getByRole('heading', { name: 'Second Wind' })).toBeInTheDocument();
    expect(dialog().getByText('Roll the die and type what it shows. 5 is added.')).toBeInTheDocument();
    await user.click(dialog().getByRole('button', { name: 'Cancel' }));
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Use Second Wind' }));
    await type('6');
    await waitFor(() => expect(stored().hp.current).toBe(31));
    expect(stored().featuresAndTraits[0]!.uses!.used).toBe(1);
    expect(mocks.socket.setEconomy).toHaveBeenCalledWith({ tokenId: 't', patch: { bonus: true } });
    expect(rolled()).toEqual([]);
  });

  it('asks before a potion is drunk, and leaves it where the question is closed', async () => {
    realDice();
    const stored = server(sheet());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    const drink = async () => {
      if (!screen.queryByRole('button', { name: /^Drink/ })) await user.click(screen.getByText('Potion of Healing'));
      await user.click(screen.getByRole('button', { name: /^Drink/ }));
    };
    await drink();
    await user.click(dialog().getByRole('button', { name: 'Cancel' }));
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    await drink();
    // What the two d4 show; the potion's 2 is added.
    await type('5');
    await waitFor(() => expect(stored().hp.current).toBe(27));
    expect(stored().inventory[1]!.quantity).toBe(1);
    expect(rolled()).toEqual([]);
  });

  it('asks for initiative, and says what to tell the DM where the sheet cannot set it', async () => {
    realDice();
    server(sheet());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByRole('button', { name: /Initiative/ }));
    await type('17');
    expect(mocks.showToast).toHaveBeenCalledWith('Tell your DM: 17.', 'info');
    expect(rolled()).toEqual([]);
  });

  it('puts the initiative on the tracker as typed where the character is on it', async () => {
    realDice();
    server(sheet());
    fight();
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getAllByRole('button', { name: /Initiative/ })[0]!);
    await type('20');
    expect(mocks.socket.emitInitiativeRoll).toHaveBeenCalledExactlyOnceWith({ tokenId: 't', mapId: 'm1', typed: expect.objectContaining({ natural: 20 }) });
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it('gives a held Bardic Inspiration die away with Used', async () => {
    realDice();
    server(sheet({ grantedDice: [{ die: 8, from: 'Bardo', featureName: 'Bardic Inspiration', on: ['attack'] }] }));
    mocks.dropGrantedDie.mockResolvedValue({ character: sheet() });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Hit Dice');
    await user.click(screen.getByRole('button', { name: /^Used/ }));
    expect(mocks.dropGrantedDie).toHaveBeenCalledWith('char-1', expect.objectContaining({ die: 8 }), 1);
  });

  // The play page loads no tokens: the switch is found through the fight's line.
  it('asks for the die before an escape is sent', async () => {
    table();
    realDice();
    renderPage();
    await screen.findByText('Hit Dice');
    mocks.socket.askThrow!.mockResolvedValueOnce({ ok: true, expression: '1d20+2' });
    await userEvent.click(screen.getByRole('button', { name: 'Escape the grapple' }));
    expect(rolled()).toEqual([]);
    await type('14');
    expect(mocks.socket.escapeEffect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ effectId: 'fx-Grappled', typed: expect.anything() }));
  });
});

describe('the table page\'s concentration notice, with real dice', () => {
  const owing = (dc?: number) => sheet({ concentration: { spell: 'Bless', pendingSaves: [{ damage: 24, ...(dc !== undefined && { dc }) }] } });
  const notice = () => render(<><TableNoticeHost /><TableCharacterNotices userId="user-1" mine={new Set(['char-1'])} isGm={false} /></>);

  it('rolls none by itself and takes the typed number', async () => {
    realDice();
    const stored = server(owing(12));
    mocks.getCampaign.mockResolvedValue(null);
    const user = userEvent.setup();
    notice();
    await user.click(await screen.findByRole('button', { name: /^Roll/ }));
    // The number's field has the focus once the window has settled, so it can be typed at once.
    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(dialog().getByRole('textbox', { name: 'Total rolled' })).toHaveFocus();
    await type('15');
    await waitFor(() => expect(stored().concentration?.pendingSaves ?? []).toEqual([]));
    expect(stored().concentration?.spell).toBe('Bless');
    expect(rolled()).toEqual([]);
  });

  it('can be closed with a hidden DC, and says what to tell the DM', async () => {
    realDice();
    const stored = server(owing());
    const user = userEvent.setup();
    notice();
    expect(await screen.findByText(/Tell the DM your total\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Dismiss|Close/ }));
    await waitFor(() => expect(stored().concentration?.pendingSaves ?? []).toEqual([]));
    expect(rolled()).toEqual([]);
  });

  it('asks the same in a campaign on Hybrid, without the sheet\'s own switch', async () => {
    const stored = server(owing(12));
    const user = userEvent.setup();
    render(<CampaignContext.Provider value={{ campaign: { id: 'camp-1', automation: { dice: 'table', concentration: 'auto' } } } as never}><TableNoticeHost /><TableCharacterNotices userId="user-1" mine={new Set(['char-1'])} isGm={false} /></CampaignContext.Provider>);
    await user.click(await screen.findByRole('button', { name: /^Roll/ }));
    await act(() => new Promise((r) => setTimeout(r, 100)));
    await type('3');
    await waitFor(() => expect(stored().concentration?.spell).not.toBe('Bless'));
    expect(rolled()).toEqual([]);
  });
});
