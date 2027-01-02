// Added for Mistwarden on 2026-12-25.
/** "First the attack, then the target" for a creature's block (the DM) and a summon's card (its player). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { GameSystem, TokenLayer, TokenType, type Token } from '@/types';
import { ToastProvider } from '@/contexts/ToastContext';
import ToastContainer from '@/components/common/ToastContainer';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { cancelTargets, pressTarget, useTargets } from '@/stores/targetStore';
import ActionsSlot from '@/components/campaign/tokenCard/ActionsSlot';
import StatBlockCards from '../../StatBlockCards';
import { useStatBlockCards } from '../../statCardSlots';
import CreatureBar from '../CreatureBar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactionCard } from '@/components/campaign/TurnPrompts';

const socket = vi.hoisted(() => ({ requestCombat: vi.fn(async () => ({ ok: true, eventId: 'e1' })), resolveReaction: vi.fn(async () => ({ ok: true })), rollDice: vi.fn(async () => ({ ok: true })), on: vi.fn(), off: vi.fn(), emit: vi.fn() }));
const campaign = vi.hoisted(() => ({
  campaign: { gameSystem: 'FIFTH_EDITION', automation: { attackDamage: 'auto' } as Record<string, string> },
  userRole: 'GM', isPreparing: false, viewedMap: { id: 'm', gridSize: 50, width: 1000, height: 1000 },
}));
const rolled = vi.hoisted(() => vi.fn());
const spellcasting = vi.hoisted(() => ({ list: [] as unknown[] }));
/** The legendary actions left: each costs one. */
const legendary = vi.hoisted(() => ({ left: 0, spend: vi.fn(async () => true), giveBack: vi.fn(async () => undefined) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket, status: 'connected' }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => campaign }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));
vi.mock('../../creatureParts', () => ({
  useCreatureParts: () => ({ entry: (list: string, item: { name: string }) => ({ buttons: list === 'legendaryActions' ? [{ label: 'Use', name: `Use: ${item.name}`, disabled: legendary.left === 0, onClick: legendary.spend }] : [], ...(list === 'legendaryActions' && legendary.left > 0 && { legendary }), steps: [], spent: false, otherForm: false }), forms: null, legendary: null, legendaryButtons: [], casting: spellcasting.list, rolled }),
}));

const bite = 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.';
const breath = 'The dragon exhales fire. Each creature in a 15-foot cone must make a DC 13 Dexterity saving throw, taking 21 (6d6) fire damage on a failed save, or half as much damage on a successful one.';
const block = {
  creatureType: 'Large dragon', challengeRating: '5', ac: 15, speed: '30 ft.', hpMax: 40,
  abilities: { str: 14, dex: 12, con: 14, int: 8, wis: 10, cha: 8 },
  actions: [{ name: 'Bite', description: bite }, { name: 'Fire Breath (Recharge 5-6)', description: breath }, { name: 'Multiattack', description: 'The dragon makes two bites.' }],
};
const token = (id: string, x: number, over: Partial<Token> = {}): Token => ({
  id, name: id === 'orc' ? 'Orc' : 'Drake', characterId: null, imageUrl: '', position: { x, y: 2 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN,
  visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, type: TokenType.NPC, disposition: null,
  hp: null, showHpBar: false, initiative: null, ...over,
} as Token);

const onRoll = vi.fn();
const foot = () => document.querySelector('[data-creature-foot]');
const sent = () => (socket.requestCombat.mock.lastCall as unknown as [Record<string, unknown>])[0];
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const choose = (target: string) => act(async () => pressTarget(target));

function place(drake: Partial<Token> = {}) {
  const tokens = [token('drake', 1, { statBlock: block, ...drake } as Partial<Token>), token('orc', 2)];
  useGameStore.getState().setTokens(tokens);
}
function card(drake: Partial<Token> = {}) {
  place(drake);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <CreatureBar />
        <StatBlockCards phone={false} place={{ top: 8, right: 8, bottom: 8 }} gameSystem={GameSystem.FIFTH_EDITION} onRoll={onRoll} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  act(() => { useStatBlockCards.getState().open('drake'); });
  return screen.getByRole('region', { name: 'Drake stat block' });
}
/** The player's summon: the token card's actions, with no stat block sent. */
function summon() {
  campaign.userRole = 'PLAYER';
  const own = token('drake', 1, { statActions: [{ kind: 'action', name: 'Bite', description: bite }, { kind: 'action', name: 'Fire Breath', description: breath }] } as Partial<Token>);
  useGameStore.getState().setTokens([own, token('orc', 2)]);
  render(
    <ToastProvider>
      <CreatureBar />
      <ActionsSlot token={own} interactive gmView={false} docked={false} onRoll={(expression, purpose) => onRoll(own, expression, purpose)} />
    </ToastProvider>,
  );
}

it('tells who controls a companion on command what it does by itself', () => {
  const wolf = token('wolf', 1, { statActions: [{ kind: 'action', name: 'Bite', description: 'Bite.' }] } as Partial<Token>);
  const { rerender } = render(<ToastProvider><ActionsSlot token={wolf} interactive gmView={false} docked={false} onRoll={vi.fn()} /></ToastProvider>);
  expect(screen.queryByText(/bonus action/)).toBeNull();
  rerender(<ToastProvider><ActionsSlot token={{ ...wolf, onCommand: true }} interactive gmView={false} docked={false} onRoll={vi.fn()} /></ToastProvider>);
  expect(screen.getByText(/Anything else takes its owner's bonus action/)).toBeInTheDocument();
});

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  cancelTargets();
  useGameStore.getState().clearGameState();
  useStatBlockCards.setState({ cards: [], slots: 2 });
  useTargets.setState({ choice: null, marks: [], area: null, picked: null, sending: false, refusal: null, result: null, last: null, lost: null, drawn: null, sent: {}, aside: [] });
  useTableChrome.setState({ targetFootSlot: null, creatureFoot: null, playerPreview: false });
  campaign.userRole = 'GM';
  spellcasting.list = [];
  legendary.left = 3;
  legendary.spend.mockImplementation(async () => true);
  campaign.isPreparing = false;
  campaign.campaign.automation = { attackDamage: 'auto' };
});

describe('a creature\'s action with a target on the map', () => {
  it('takes the attack first, from the name or the die, shows the bar at the block\'s foot and sends it', async () => {
    card();
    press(/^To hit \+4/);
    expect(onRoll).not.toHaveBeenCalled();
    expect(useTargets.getState().choice).toMatchObject({ actorTokenId: 'drake', secret: false, need: { kind: 'one' }, source: { key: 'actions:Bite', sheet: 'drake' } });
    expect(within(foot() as HTMLElement).getByText('Choose a target on the map.')).toBeInTheDocument();
    act(cancelTargets);
    expect(foot()).toBeNull();
    press('Bite');
    await choose('orc');
    expect(sent()).toMatchObject({ kind: 'attack', actorTokenId: 'drake', targetTokenId: 'orc' });
    expect(sent().secret).toBeFalsy();
    expect(onRoll).not.toHaveBeenCalled();
  });

  it('offers the attack of a running Spiritual Weapon as a bonus action: the list\'s to hit, the slot\'s dice with its modifier, judged from the weapon', async () => {
    const list = { trait: 'Spellcasting', innate: false, ability: 'wis', saveDc: 15, attackBonus: 7, casterLevel: 9, atWill: [], perDay: [], levels: [{ level: 2, spells: [{ name: 'spiritual weapon' }], slots: null }] };
    spellcasting.list = [{ ...list, trait: 'Innate Spellcasting', ability: 'cha', attackBonus: 3, levels: [] }, list];
    const weapon = (id: string, over: object = {}) => ({
      id, targetTokenId: 'drake', sourceTokenId: 'drake', remainingRounds: 9, pending: false, concentration: false, canEnd: true, canAccept: false,
      effect: { name: 'Spiritual Weapon', source: { kind: 'spell', name: 'Spiritual Weapon' }, modifiers: [{ kind: 'attack', attack: { name: 'Spiritual Weapon', abilities: ['wis'], casting: ['Cleric'], die: { count: 2, sides: 8 }, damageType: 'force' } }] }, ...over,
    });
    card({ statBlock: { ...block, abilities: { ...block.abilities, wis: 18 } } } as Partial<Token>);
    // Its spell list names the spell; no row strikes with it yet.
    const row = () => screen.queryByRole('button', { name: /^To hit \+7/ });
    expect(row()).toBeNull();
    // Another creature's, and one that waits for the DM, give this block nothing.
    act(() => useGameStore.getState().setEffects([weapon('a', { targetTokenId: 'orc' }), weapon('b', { pending: true })] as never));
    expect(row()).toBeNull();
    act(() => useGameStore.getState().setEffects([weapon('c')] as never));
    expect(screen.getByText('Bonus actions')).toBeInTheDocument();
    press(/^To hit \+7/);
    // No token or area of the weapon is on the map: its reach is not judged from the caster.
    expect(useTargets.getState().choice).toMatchObject({ need: { kind: 'one' }, reachFt: null });
    await choose('orc');
    expect(sent()).toMatchObject({ kind: 'attack', actorTokenId: 'drake', targetTokenId: 'orc', roll: { expression: '1d20+7' }, damage: { expression: '2d8+4', parts: [{ expression: '2d8+4', type: 'force' }] }, spell: { name: 'Spiritual Weapon' }, goesOn: {} });
    expect(sent()).not.toHaveProperty('weapon');
    act(() => useGameStore.getState().setEffects([]));
    expect(row()).toBeNull();
  });

  it('sends the attack of a creature with magic weapons as magical, and no other\'s', async () => {
    card({ statBlock: { ...block, actions: [{ name: 'Bite', description: bite }], traits: [{ name: 'Magic Weapons', description: 'The drake\'s weapon attacks are magical.' }] } } as Partial<Token>);
    press('Bite');
    await choose('orc');
    expect(sent()).toMatchObject({ traits: { magical: true } });
    cleanup();
    useStatBlockCards.setState({ cards: [] });
    useTargets.setState({ choice: null });
    card();
    press('Bite');
    await choose('orc');
    expect(socket.requestCombat).toHaveBeenCalledTimes(2);
    expect(sent()).not.toHaveProperty('traits');
  });

  it('keeps the damage die of an attack a plain roll', () => {
    card();
    press(/^Damage 2d4/);
    expect(onRoll).toHaveBeenCalledWith(expect.anything(), '2d4+2', 'Bite Damage');
    expect(useTargets.getState().choice).toBeNull();
  });

  it('sends a hidden attacker\'s attack secretly, and so one on a map still being prepared', async () => {
    card({ visible: false });
    press('Bite');
    await choose('orc');
    expect(sent()).toMatchObject({ secret: true });
    cleanup();
    act(cancelTargets);
    campaign.isPreparing = true;
    card();
    press('Bite');
    expect(useTargets.getState().choice).toMatchObject({ secret: true });
  });

  it('asks an area for a breath and spends its Recharge once, after the answer; the server refusing spends nothing', async () => {
    card();
    press('Fire Breath');
    expect(useTargets.getState().choice).toMatchObject({ need: { kind: 'area', area: { shape: 'cone', sizeFt: 15 } } });
    expect(rolled).not.toHaveBeenCalled();
    const { send } = useTargets.getState().choice!;
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'No' } as never);
    await act(() => send([], { kind: 'area', x: 100, y: 100, angle: 0 } as never));
    expect(rolled).not.toHaveBeenCalled();
    await act(() => send([], { kind: 'area', x: 100, y: 100, angle: 0 } as never));
    expect(rolled).toHaveBeenCalledTimes(1);
    expect(rolled).toHaveBeenCalledWith('actions', expect.objectContaining({ name: 'Fire Breath (Recharge 5-6)' }));
    expect(onRoll).not.toHaveBeenCalled();
  });

  it('opens a row whose action it is on Shift+Enter, and one without attack or save on a press', () => {
    const block = card();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Bite' }), { key: 'Enter', shiftKey: true });
    expect(block).toHaveTextContent('Melee Weapon Attack');
    press('Multiattack');
    expect(block).toHaveTextContent('The dragon makes two bites.');
    expect(useTargets.getState().choice).toBeNull();
  });

  it('rolls as before where damage is rolled by hand', () => {
    campaign.campaign.automation = { attackDamage: 'manual' };
    card();
    press(/^To hit \+4/);
    expect(onRoll).toHaveBeenCalledWith(expect.anything(), '1d20+4', 'Bite Attack');
    expect(useTargets.getState().choice).toBeNull();
  });

  it('rolls as before in the DM\'s Player Preview, so nothing of the creature goes out', () => {
    useTableChrome.setState({ playerPreview: true });
    card();
    press(/^To hit \+4/);
    expect(onRoll).toHaveBeenCalledWith(expect.anything(), '1d20+4', 'Bite Attack');
    expect(useTargets.getState().choice).toBeNull();
  });

  it('keeps the choice while the block is closed, its bar then where the table has a place', () => {
    const slot = document.body.appendChild(document.createElement('div'));
    useTableChrome.setState({ targetFootSlot: slot });
    card();
    press('Bite');
    act(() => { useStatBlockCards.getState().close('drake'); });
    expect(useTargets.getState().choice).not.toBeNull();
    expect(within(slot).getByText('Choose a target on the map.')).toBeInTheDocument();
    slot.remove();
  });

  it('gives a summon\'s player the attack through the choice and leaves the save its row', async () => {
    summon();
    press('Fire Breath');
    expect(useTargets.getState().choice).toBeNull();
    press('Bite');
    await choose('orc');
    expect(sent()).toMatchObject({ kind: 'attack', actorTokenId: 'drake' });
  });
});

describe('an opportunity attack from the turn prompt', () => {
  const offer = { id: 'o1', kind: 'opportunityAttack' as const, reactorTokenId: 'drake', mapId: 'm', reactorName: 'Drake', triggerTokenId: 'orc', triggerName: 'Orc', text: 'Orc leaves your reach.', mode: 'auto' as const, expiresAt: null };
  const answer = async (drake: Partial<Token> = {}) => {
    place(drake);
    render(<QueryClientProvider client={new QueryClient()}><ToastProvider><ReactionCard offer={offer} isGm /><ToastContainer /></ToastProvider></QueryClientProvider>);
    await act(async () => press('Attack'));
  };

  it('sends the creature\'s attack at the one who left, in one press', async () => {
    await answer();
    expect(socket.resolveReaction).toHaveBeenCalledWith('o1', 'use');
    expect(sent()).toMatchObject({ kind: 'attack', actorTokenId: 'drake', targetTokenId: 'orc' });
    expect(sent().secret).toBeFalsy();
  });

  it('goes to the rider picked in place of the mount', async () => {
    place();
    useGameStore.getState().setTokens([...Object.values(useGameStore.getState().tokens), token('imp', 2)]);
    render(<QueryClientProvider client={new QueryClient()}><ToastProvider><ReactionCard offer={{ ...offer, options: [{ key: 'attack', name: 'Attack Orc' }, { key: 'attack>imp', name: 'Attack Imp' }] }} isGm /><ToastContainer /></ToastProvider></QueryClientProvider>);
    fireEvent.click(screen.getByRole('combobox', { name: 'Reaction' }));
    await act(async () => fireEvent.click(screen.getByRole('option', { name: 'Attack Imp' })));
    await act(async () => press('Attack'));
    expect(socket.resolveReaction).toHaveBeenCalledWith('o1', 'use', { option: 'attack>imp' });
    expect(sent()).toMatchObject({ kind: 'attack', actorTokenId: 'drake', targetTokenId: 'imp' });
  });

  it('keeps a hidden attacker\'s secret', async () => {
    await answer({ visible: false });
    expect(sent()).toMatchObject({ secret: true });
  });

  it('rolls plainly what the server refuses, the reaction being spent', async () => {
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'Total cover. It cannot be targeted.' } as never);
    await answer();
    expect(socket.rollDice).toHaveBeenCalledOnce();
    expect(screen.getByText('Total cover. It cannot be targeted.')).toBeTruthy();
  });

  it('after a lost answer, holds another creature pressed to the usual rules', async () => {
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'No answer from the server.', local: true } as never);
    useGameStore.getState().setTokens([token('drake', 1, { statBlock: block } as Partial<Token>), token('orc', 2), token('imp', 3)]);
    render(<QueryClientProvider client={new QueryClient()}><ToastProvider><ReactionCard offer={offer} isGm /><ToastContainer /></ToastProvider></QueryClientProvider>);
    await act(async () => press('Attack'));
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'Out of reach.' } as never);
    await choose('imp');
    expect(socket.rollDice).not.toHaveBeenCalled();
    expect(useTargets.getState().refusal?.text).toBe('Out of reach.');
  });

  it('rolls nothing of what the server may have taken', async () => {
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'No answer from the server.', local: true } as never);
    await answer();
    expect(socket.rollDice).not.toHaveBeenCalled();
  });

  it('rolls plainly at a mover that is no longer drawn', async () => {
    useTargets.setState({ drawn: new Set(['drake']) });
    await answer();
    expect(socket.requestCombat).not.toHaveBeenCalled();
    expect(socket.rollDice).toHaveBeenCalledOnce();
  });

  it('stays the plain roll where damage is rolled by hand', async () => {
    campaign.campaign.automation = { attackDamage: 'manual' };
    await answer();
    expect(socket.requestCombat).not.toHaveBeenCalled();
    expect(socket.rollDice).toHaveBeenCalled();
  });
});

describe('a legendary action', () => {
  const unicorn = (actions: Array<{ name: string; description: string }>) => card({ statBlock: { ...block, actions: [{ name: 'Hooves', description: bite }, ...block.actions], legendaryActions: actions } } as Partial<Token>);
  const hooves = { name: 'Hooves (Costs 1 Action)', description: 'The unicorn makes one attack with its hooves.' };
  const use = async (name: string) => { await act(async () => { press(name); }); };

  it('counts with one press and starts the attack it names', async () => {
    unicorn([hooves]);
    await use('Use: Hooves (Costs 1 Action)');
    expect(legendary.spend).toHaveBeenCalledTimes(1);
    expect(useTargets.getState().choice).toMatchObject({ actorTokenId: 'drake', source: { name: 'Hooves' }, need: { kind: 'one' } });
    await choose('orc');
    expect(sent()).toMatchObject({ kind: 'attack', targetTokenId: 'orc', weapon: { name: 'Hooves' } });
    act(cancelTargets);
    expect(legendary.giveBack).not.toHaveBeenCalled();
  });

  it('called off, or refused and left, the count comes back once', async () => {
    unicorn([hooves]);
    await use('Use: Hooves (Costs 1 Action)');
    act(cancelTargets);
    expect(legendary.giveBack).toHaveBeenCalledTimes(1);
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'Out of reach' } as never);
    await use('Use: Hooves (Costs 1 Action)');
    await choose('orc');
    expect(legendary.giveBack).toHaveBeenCalledTimes(1);
    act(cancelTargets);
    expect(legendary.giveBack).toHaveBeenCalledTimes(2);
  });

  it('left where no answer came it stays counted; one lost in another turn, or of another creature, holds nothing back', async () => {
    unicorn([hooves]);
    const lost = { key: 'legendaryActions:Hooves (Costs 1 Action)', actorTokenId: 'drake', aimed: '', turn: '', at: Date.now() };
    for (const [more, back] of [[{}, 0], [{ turn: '1:orc' }, 1], [{ actorTokenId: 'wyrm' }, 2], [{ at: Date.now() - 11 * 60 * 1000 }, 3]] as const) {
      useTargets.setState({ lost: null });
      await use('Use: Hooves (Costs 1 Action)');
      act(() => useTargets.setState({ lost: { ...lost, ...more } }));
      act(cancelTargets);
      expect(legendary.giveBack).toHaveBeenCalledTimes(back);
    }
  });

  it('pressed again while its target is chosen calls it off, and counts nothing more', async () => {
    unicorn([hooves]);
    await use('Use: Hooves (Costs 1 Action)');
    await use('Use: Hooves (Costs 1 Action)');
    expect(legendary.spend).toHaveBeenCalledTimes(1);
    expect(legendary.giveBack).toHaveBeenCalledTimes(1);
    expect(useTargets.getState().choice).toBeNull();
  });

  it('with its own attack or save is started the same way; not counted, nothing starts', async () => {
    unicorn([{ name: 'Wing Attack', description: 'Each creature within 10 feet must succeed on a DC 15 Dexterity saving throw or take 9 (2d6 + 2) bludgeoning damage.' }]);
    await use('Use: Wing Attack');
    expect(useTargets.getState().choice).toMatchObject({ source: { name: 'Wing Attack' } });
    act(cancelTargets);
    legendary.spend.mockResolvedValueOnce(false);
    await use('Use: Wing Attack');
    expect(useTargets.getState().choice).toBeNull();
  });

  it('that names no attack, or one of two, is only counted', async () => {
    unicorn([{ name: 'Detect', description: 'The dragon makes a Wisdom (Perception) check.' }, { name: 'Attack', description: 'The dragon makes one bite attack or uses its Hooves.' }]);
    await use('Use: Detect');
    await use('Use: Attack');
    expect(legendary.spend).toHaveBeenCalledTimes(2);
    expect(useTargets.getState().choice).toBeNull();
  });
});
