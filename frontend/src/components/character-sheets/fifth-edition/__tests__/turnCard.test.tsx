// Added for Mistwarden on 2026-12-14 (p07 act).
/**
 * In a fight the sheet's standard actions are buttons and rows with Use, an action in force reads Active; out of a
 * fight the one line stays. The contest card rolls the side this
 * member rolls for with its bonus; the reaction card spends the reaction and rolls the weapon's attack.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, within, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { orList } from '../components/AttacksList';
import { StandardActionParts, TurnActions } from '@/components/sheet/tab-sheet/Actions';
import { ContestCard, MoveRefusedCard, ReactionCard, TableTurnPrompts } from '@/components/campaign/TurnPrompts';
import { turnSheetKey } from '@/hooks/useSheetOf';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { ToastProvider } from '@/contexts/ToastContext';
import ToastContainer from '@/components/common/ToastContainer';
import { useState } from 'react';
import { useGameStore } from '@/stores/gameStore';
import { useCombatEvents } from '@/stores/combatEventsStore';
import type { Token } from '@/types';
import type { Contest, ReactionOffer, TurnEconomy } from '@/types/economy';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { activeUntil, checkExpression, contestBonus } from '@/utils/turnActions';
import { api } from '@/services/api';
import { formView } from '@/utils/rules/transform';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';

const ok = vi.fn(async () => ({ ok: true }));
const socket = {
  takeStandardAction: vi.fn(async () => ({ ok: true })), setEconomy: vi.fn(async () => ({ ok: true })), startContest: vi.fn(async () => ({ ok: true })),
  rollContest: vi.fn(async () => ({ ok: true })), resolveReaction: vi.fn(async () => ({ ok: true })), rollDice: ok, requestCombat: vi.fn(async () => ({ ok: true, eventId: 'e1' })), viewForm: vi.fn(async (): Promise<unknown> => ({ ok: false, error: 'none' })), emitEffectEnd: vi.fn(), escapeEffect: vi.fn(async () => ({ ok: true, free: true, total: 15 })), emitTokenMoveEnd: vi.fn(), on: vi.fn(), off: vi.fn(),
};
const table = vi.hoisted(() => ({ automation: {} as Record<string, string>, optionalRules: undefined as Record<string, boolean> | undefined, map: undefined as { id: string; gridSize: number; [key: string]: unknown } | undefined }));
vi.mock('@/contexts/CampaignContext', async (original) => ({ ...(await original<object>()), useOptionalCampaign: () => ({ campaign: { id: 'camp', automation: table.automation, optionalRules: table.optionalRules }, userRole: 'PLAYER', viewedMap: table.map }) }));
const heard: Record<string, (data: unknown) => void> = {};
const listen = (event: string) => (cb: (data: never) => void) => { heard[event] = cb as (data: unknown) => void; };
const listening = {
  ...socket, onTokenMoveRefused: listen('refused'), onTokenMoved: listen('moved'), onReactionOffer: listen('offer'), onReactionResolved: listen('resolved'), onContestState: listen('contest'), onLastingOffer: listen('lasting'), onLastingClosed: listen('lastingClosed'),
};
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }), useWebSocket: () => ({ socket: listening, joinedEpoch: 0 }) }));

const SHEET = { level: 5, proficiencyBonus: 3, speed: 30, stats: { strength: { score: 16 } }, skills: { athletics: { proficient: true } },
  attacks: [{ name: 'Longsword', attackBonus: 5, range: 5, damageRoll: '1d8+3', damageType: 'slashing' }] } as unknown as FifthEditionCharacterData;
const token = (id: string, name: string, extra: Partial<Token> = {}) => ({ id, name, characterId: null, controlledBy: null, position: { x: 0, y: 0 }, ...extra }) as unknown as Token;

function fight(economy: TurnEconomy) {
  useGameStore.setState({
    combat: { active: true, round: 1, currentTokenId: 'brann', combatants: [{ tokenId: 'brann', mapId: 'm1', name: 'Brann', imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: 'friendly', characterId: 'char-brann', economy }] },
  });
}

const wrap = (ui: React.ReactNode, sheet: FifthEditionCharacterData = SHEET) => {
  const client = new QueryClient();
  client.setQueryData(turnSheetKey('char-brann'), sheet);
  return render(<QueryClientProvider client={client}><ToastProvider>{ui}<ToastContainer /></ToastProvider></QueryClientProvider>);
};
function Card() {
  const combatant = useGameStore((s) => s.combat.combatants[0]!);
  return <TurnActions characterId="char-brann" combatant={combatant} socket={socket as never} sheet={SHEET} />;
}
const more = () => userEvent.click(screen.getByRole('button', { name: 'More' }));

beforeEach(() => {
  cleanup();
  for (const f of Object.values(socket)) f.mockClear();
  table.map = undefined;
  table.optionalRules = undefined;
  // A card reads its sheet anew: no answer here, so the one set into the cache stands.
  vi.spyOn(api, 'getCharacter').mockReturnValue(new Promise(() => {}));
  useGameStore.getState().clearGameState();
  useGameStore.setState({ tokens: { brann: token('brann', 'Brann', { characterId: 'char-brann', controlledBy: 'u1' }), fanatic: token('fanatic', 'Cult Fanatic') }, tokenOrder: ['brann', 'fanatic'] });
});

describe('the standard actions', () => {
  it('reads each one in a line out of a fight, with its symbol', () => {
    wrap(<StandardActionParts />);
    for (const name of ['Dash', 'Disengage', 'Dodge', 'Help', 'Hide', 'Ready', 'Search', 'Use an Object', 'Grapple', 'Shove']) expect(screen.getByText(name)).toBeTruthy();
    expect(document.querySelectorAll('.parts-line .library-row-parts > * svg')).toHaveLength(10);
  });

  it('offers the ten actions in a fight and takes one', async () => {
    fight({ action: false, bonus: true, reaction: false, movementFt: 10, budgetFt: 30 });
    wrap(<Card />);
    await more();
    expect(document.querySelectorAll('[data-turn-action]')).toHaveLength(10);
    await userEvent.click(screen.getByRole('button', { name: 'Use Dash' }));
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'dash' });
  });

  it('names one, two or three attacks for an Opportunity Attack with a verb', () => {
    expect(orList(['Bite'])).toBe('Bite');
    expect(orList(['Bite', 'Claws'])).toBe('Bite or Claws');
    expect(orList(['A', 'B', 'C'])).toBe('A, B or C');
  });

  it('asks Ready for its trigger and Shove for prone or push, against the selected creature', async () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    useGameStore.setState({ selectedTokenId: 'fanatic' });
    wrap(<Card />);
    await more();
    await userEvent.click(screen.getByRole('button', { name: 'Use Ready' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Trigger' }), 'The door opens');
    await userEvent.click(screen.getByRole('button', { name: 'Ready the action with this trigger' }));
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'brann', action: 'ready', trigger: 'The door opens' });
    await userEvent.click(screen.getByRole('button', { name: 'Use Shove' }));
    await userEvent.click(screen.getByRole('button', { name: 'Shove Cult Fanatic prone' }));
    expect(socket.startContest).toHaveBeenCalledWith({ tokenId: 'brann', targetTokenId: 'fanatic', mapId: 'm1', kind: 'shove', shove: 'prone' });
  });

  it('reads Dash as active until the turn ends, and takes it back', async () => {
    fight({ action: true, bonus: false, reaction: false, movementFt: 0, dashed: true });
    wrap(<Card />);
    const dash = screen.getByRole('button', { name: 'Dash is active. Take it back' });
    expect(dash.title).toBe('Until your turn ends');
    await more();
    expect(screen.getByRole('button', { name: 'Use Help' })).toBeDisabled();
    await userEvent.click(dash);
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'brann', patch: { dashed: false } });
  });
});

describe('the contest and reaction cards', () => {
  const contest: Contest = {
    id: 'c1', kind: 'grapple', shove: null, mapId: 'm1', result: null,
    attacker: { tokenId: 'brann', name: 'Brann', skill: 'athletics', total: 17 },
    target: { tokenId: 'fanatic', name: 'Cult Fanatic', skill: null, total: null },
  };

  it('lets the DM roll the target with the skill it picks', async () => {
    useGameStore.setState({ tokens: { ...useGameStore.getState().tokens, fanatic: token('fanatic', 'Cult Fanatic', { statBlock: { abilities: { str: 12, dex: 14 } } as Token['statBlock'] }) } });
    wrap(<ContestCard contest={contest} isGm userId="gm" onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Acrobatics +2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Roll Acrobatics for Cult Fanatic' }));
    expect(socket.rollContest).toHaveBeenCalledWith({ contestId: 'c1', side: 'target', skill: 'acrobatics', expression: '1d20+2' });
  });

  it('names a creature hidden from the table for the DM alone', () => {
    useGameStore.setState({ tokens: { ...useGameStore.getState().tokens, fanatic: token('fanatic', 'Ogre', { nameHidden: true }) } });
    const veiled: Contest = { ...contest, target: { ...contest.target, name: 'Unknown creature' } };
    wrap(<ContestCard contest={veiled} isGm userId="gm" onDone={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Roll Athletics for Ogre' })).toBeTruthy();
    expect(screen.queryByText(/Unknown creature/)).toBeNull();
    cleanup();
    wrap(<ContestCard contest={veiled} isGm={false} userId="u1" onDone={vi.fn()} />);
    expect(screen.queryByText(/Ogre/)).toBeNull();
  });

  it('offers Release to who grapples and Escape to who is held', async () => {
    const won: Contest = { ...contest, result: { winner: 'attacker', effect: 'applied', text: '' } };
    const hold = (canEnd: boolean) => useGameStore.setState({ effects: [{ id: 'hold', targetTokenId: 'fanatic', pending: false, canEnd, effect: { name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] } }] } as never);
    useGameStore.setState({ tokens: { ...useGameStore.getState().tokens, fanatic: token('fanatic', 'Cult Fanatic', { controlledBy: 'u2' }) } });
    hold(true);
    wrap(<ContestCard contest={won} isGm={false} userId="u1" onDone={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Release Cult Fanatic' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Escape/ })).toBeNull();
    cleanup();
    // By hand the one held may end it too: the card still says Escape.
    for (const canEnd of [false, true]) {
      hold(canEnd);
      wrap(<ContestCard contest={won} isGm={false} userId="u2" onDone={vi.fn()} />);
      expect(screen.queryByRole('button', { name: /^Release/ })).toBeNull();
      // On the grappler's turn it waits.
      fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Escape the grapple of Brann' })).toBeDisabled());
      cleanup();
      useGameStore.setState({ combat: { ...useGameStore.getState().combat, active: false } });
    }
    wrap(<ContestCard contest={won} isGm={false} userId="u2" onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Escape the grapple of Brann' }));
    expect(socket.escapeEffect).toHaveBeenCalledWith({ effectId: 'hold', tokenId: 'fanatic', requestId: expect.any(String) });
    expect(socket.emitEffectEnd).not.toHaveBeenCalled();
  });

  it('spends the reaction and rolls the weapon on Attack', async () => {
    const offer: ReactionOffer = { id: 'r1', kind: 'opportunityAttack', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic', text: '', mode: 'auto', expiresAt: null };
    wrap(<ReactionCard offer={offer} isGm={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Attack' }));
    expect(socket.resolveReaction).toHaveBeenCalledWith('r1', 'use');
    expect(ok).toHaveBeenCalledWith(expect.objectContaining({ expression: '1d20+5', purpose: 'Longsword Attack', tokenId: 'brann', mapId: 'm1', characterId: 'char-brann' }));
  });

  it('draws the symbol of the feature it names, the class\'s where that has none, and a reaction\'s else', async () => {
    const offer = (name: string): ReactionOffer => ({
      id: 'r1', kind: 'event', eventId: 'ev', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic', text: "Cult Fanatic's attack hits you.", mode: 'auto', expiresAt: null,
      options: [{ key: name, name, ...(name.includes('d8') && { dice: '1d8' }) }],
    });
    const cleric = { ...SHEET, classes: [{ name: 'Cleric', level: 5 }], featuresAndTraits: [{ name: 'Warding Guard', origin: { kind: 'class', owner: 'Cleric' } }] } as unknown as FifthEditionCharacterData;
    for (const [name, drawn] of [['Warding Guard: Mira', true], ['Bardic Inspiration: d8 on Armor Class', true], ['Test Parry', false]] as const) {
      const { container, unmount } = wrap(<ReactionCard offer={offer(name)} isGm={false} />, cleric);
      await waitFor(() => expect(!!container.querySelector('.library-row [data-symbol]')).toBe(drawn));
      unmount();
    }
  });

  it('says what the reaction does, with a shield for one that guards', async () => {
    const offer: ReactionOffer = {
      id: 'r1', kind: 'event', eventId: 'ev', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic', text: "Cult Fanatic's attack hits Mira.", mode: 'auto', expiresAt: null,
      options: [{ key: 'a>mira', name: 'Warding Guard: Mira' }],
    };
    const guard = { ...SHEET, classes: [{ name: 'Cleric', level: 5 }], featuresAndTraits: [{ name: 'Warding Guard', origin: { kind: 'class', owner: 'Cleric' }, effects: [{ name: 'Warding Guard', source: { kind: 'feature', name: 'Warding Guard' }, modifiers: [{ kind: 'reaction', reaction: { on: 'allyHit', do: 'halve' } }] }] }] } as unknown as FifthEditionCharacterData;
    const { container } = wrap(<ReactionCard offer={offer} isGm={false} />, guard);
    expect(await screen.findByText('Half the damage')).toBeTruthy();
    expect(container.querySelector('.library-row .lucide-shield')).toBeTruthy();
  });

  it('draws the symbols of the rules in its sentence, never one in a creature\'s name', () => {
    const offer: ReactionOffer = {
      id: 'r1', kind: 'event', eventId: 'ev', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'villager', triggerName: 'Frightened Villager (2)', text: "Frightened Villager (2)'s attack makes you frightened.", mode: 'auto', expiresAt: null,
      options: [{ key: 'a', name: 'Test Parry' }],
    };
    wrap(<ReactionCard offer={offer} isGm={false} />);
    const name = screen.getByText('Frightened Villager (2)', { selector: '.font-bold' });
    expect(name.parentElement).toHaveTextContent("Frightened Villager (2)'s attack makes you frightened.");
    expect([...name.parentElement!.querySelectorAll('[data-rule-term]')].map((t) => t.textContent)).toEqual(['frightened']);
  });

  it('lists what a reactor can do for several creatures in a menu, none taken by a slip', async () => {
    const offer: ReactionOffer = {
      id: 'r1', kind: 'event', eventId: 'ev', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic', text: "Cult Fanatic's attack hits creatures near you.", mode: 'auto', expiresAt: null,
      options: [{ key: 'a', name: 'Warding Guard: Brann' }, { key: 'a>mira', name: 'Warding Guard: Mira' }],
    };
    wrap(<ReactionCard offer={offer} isGm={false} />);
    expect(screen.getByRole('button', { name: 'Use' })).toBeDisabled();
    await userEvent.click(screen.getByRole('combobox', { name: 'Reaction' }));
    await userEvent.click(screen.getByRole('option', { name: 'Warding Guard: Mira' }));
    await userEvent.click(screen.getByRole('button', { name: 'Use' }));
    expect(socket.resolveReaction).toHaveBeenCalledWith('r1', 'use', { option: 'a>mira' });
  });

  it('holds Attack back until the reactor\'s sheet is here, and says where to roll it after a failed read', async () => {
    const offer: ReactionOffer = { id: 'r1', kind: 'opportunityAttack', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic', text: '', mode: 'auto', expiresAt: null };
    let fail!: (error: Error) => void;
    vi.spyOn(api, 'getCharacter').mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><ReactionCard offer={offer} isGm={false} /></ToastProvider></QueryClientProvider>);
    expect(await screen.findByRole('button', { name: 'Attack' })).toBeDisabled();
    await act(async () => fail(new Error('gone')));
    expect(await screen.findByText('Roll it from the sheet.')).toBeTruthy();
  });

  // On the map the attack is a combat event, as a row of the sheet sends it: the server takes it for the opportunity attack.
  const passing: ReactionOffer = { id: 'r1', kind: 'opportunityAttack', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic', text: '', mode: 'auto', expiresAt: null };

  it('sends the weapon against the one that leaves, hit and damage, and rolls nothing of its own', async () => {
    table.map = { id: 'm1', gridSize: 50 };
    wrap(<ReactionCard offer={passing} isGm={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Attack' }));
    expect(socket.requestCombat).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'attack', mapId: 'm1', actorTokenId: 'brann', targetTokenId: 'fanatic', weapon: { name: 'Longsword' },
      roll: expect.objectContaining({ expression: '1d20+5' }), damage: expect.objectContaining({ expression: '1d8+3' }),
    }), true);
    expect(socket.resolveReaction).toHaveBeenCalledWith('r1', 'use');
    expect(ok).not.toHaveBeenCalled();
  });

  it('counts no wall between the reactor and the one that has left its reach', async () => {
    table.map = { id: 'm1', gridSize: 50, width: 10, height: 10, feetPerSquare: 5, gridType: 'square', wallSegments: [{ x1: 100, y1: 350, x2: 100, y2: 500, type: 'wall' }] };
    table.optionalRules = { cover: true };
    useGameStore.setState({ tokens: {
      brann: token('brann', 'Brann', { characterId: 'char-brann', controlledBy: 'u1', size: { width: 1, height: 1 } }),
      fanatic: token('fanatic', 'Cult Fanatic', { position: { x: 3, y: 0 }, size: { width: 1, height: 1 } }),
    } });
    wrap(<ReactionCard offer={passing} isGm={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Attack' }));
    expect(socket.requestCombat).toHaveBeenCalledOnce();
    expect(ok).not.toHaveBeenCalled();
  });

  it('offers the melee weapons as the choice where there are several, never a bow', async () => {
    table.map = { id: 'm1', gridSize: 50 };
    wrap(<ReactionCard offer={passing} isGm={false} />, { ...SHEET, attacks: [...SHEET.attacks!,
      { name: 'Dagger', attackBonus: 4, range: 5, damageRoll: '1d4+2', damageType: 'piercing' },
      { name: 'Longbow', attackBonus: 6, range: 150, damageRoll: '1d8+2', damageType: 'piercing' }] } as FifthEditionCharacterData);
    const choice = await screen.findByRole('radiogroup', { name: 'Weapon' });
    expect(within(choice).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Longsword', 'Dagger']);
    await userEvent.click(within(choice).getByRole('radio', { name: 'Dagger' }));
    await userEvent.click(screen.getByRole('button', { name: 'Attack' }));
    expect(socket.requestCombat).toHaveBeenCalledWith(expect.objectContaining({ weapon: { name: 'Dagger' }, targetTokenId: 'fanatic' }), true);
  });

  it('offers no spell attack: a running Spiritual Weapon strikes with the bonus action alone', async () => {
    useGameStore.setState({ effects: [{ id: 'sw', targetCharacterId: 'char-brann', pending: false, effect: srdSpellEffect('Spiritual Weapon')! }] as never });
    wrap(<ReactionCard offer={passing} isGm={false} />, { ...SHEET, spellcasting: { ability: 'wisdom' }, attacks: [...SHEET.attacks!, { name: 'Dagger', attackBonus: 4, range: 5, damageRoll: '1d4+2', damageType: 'piercing' }] } as unknown as FifthEditionCharacterData);
    const choice = await screen.findByRole('radiogroup', { name: 'Weapon' });
    expect(within(choice).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Longsword', 'Dagger']);
  });

  it.each([
    ['what the server refuses is rolled plainly', { ok: false, error: 'Token not found' }, 1],
    ['what the server may have taken is not', { ok: false, error: 'No answer from the server.', local: true }, 0],
  ])('after the reaction is spent, %s', async (_name, answer, rolls) => {
    table.map = { id: 'm1', gridSize: 50 };
    socket.requestCombat.mockResolvedValueOnce(answer as never);
    ok.mockClear();
    wrap(<ReactionCard offer={passing} isGm={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Attack' }));
    expect(socket.requestCombat).toHaveBeenCalledOnce();
    expect(ok).toHaveBeenCalledTimes(rolls);
    expect(await screen.findByText(answer.error, { exact: false })).toBeTruthy();
  });

  it('offers a form\'s own melee attacks, never the character\'s weapons', async () => {
    const sheet = { ...SHEET, hp: { current: 30, maximum: 30, form: { creatureId: 'bear', name: 'Brown Bear', current: 34, maximum: 34, source: { kind: 'feature', name: 'wild shape' }, mind: 'own' } } } as unknown as FifthEditionCharacterData;
    const bite = { name: 'Bite', description: 'Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) piercing damage.' };
    const view = formView(sheet, { name: 'Brown Bear', statBlock: { abilities: { str: 19, dex: 10, con: 16, int: 2, wis: 13, cha: 7 }, actions: [bite] } } as never, { mind: 'own', keepsProficiencies: true } as never, 3);
    socket.viewForm.mockResolvedValueOnce({ ok: true, form: sheet.hp!.form, view, picture: null, remainingRounds: null, canRevert: true });
    wrap(<ReactionCard offer={passing} isGm={false} />, sheet);
    expect(await screen.findByText('Bite')).toBeTruthy();
    expect(screen.queryByText('Longsword')).toBeNull();
  });

  it('spends nothing while the form\'s page is under way', async () => {
    socket.viewForm.mockReturnValueOnce(new Promise(() => {}));
    wrap(<ReactionCard offer={passing} isGm={false} />, { ...SHEET, hp: { form: { creatureId: 'bear', name: 'Brown Bear' } } } as unknown as FifthEditionCharacterData);
    expect((await screen.findByRole<HTMLButtonElement>('button', { name: 'Attack' })).disabled).toBe(true);
  });

  it('offers no weapon while the form\'s page is not read', async () => {
    wrap(<ReactionCard offer={passing} isGm={false} />, { ...SHEET, hp: { form: { creatureId: 'bear', name: 'Brown Bear' } } } as unknown as FifthEditionCharacterData);
    expect(await screen.findByText('Melee attack')).toBeTruthy();
    // The page could not be read: the plain card, which answers.
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Attack' }).disabled).toBe(false));
    expect(screen.queryByText('Longsword')).toBeNull();
  });

  it('does not let a stored ranged row hide the melee one of the same name', async () => {
    wrap(<ReactionCard offer={passing} isGm={false} />, { ...SHEET,
      attacks: [{ name: 'Spear', attackBonus: 5, range: 20, damageRoll: '1d6+3', damageType: 'piercing' }],
      inventory: [{ name: 'Spear', quantity: 1, equipped: true, type: 'weapon' }] } as unknown as FifthEditionCharacterData);
    expect(await screen.findByText('Spear')).toBeTruthy();
    expect(screen.getByText('Reach 5 ft')).toBeTruthy();
  });

  it('reads the sheet anew when the card appears', async () => {
    vi.spyOn(api, 'getCharacter').mockResolvedValue({ character: { data: { ...SHEET, attacks: [{ name: 'Dagger', attackBonus: 4, range: 5, damageRoll: '1d4+2', damageType: 'piercing' }] } } } as never);
    wrap(<ReactionCard offer={passing} isGm={false} />);
    expect(await screen.findByText('Dagger')).toBeTruthy();
  });

  it('asks about a hit in its own words, takes the one reaction offered on one tap and rolls nothing', async () => {
    const offer: ReactionOffer = {
      id: 'r2', kind: 'event', eventId: 'ev', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic',
      text: 'Cult Fanatic\'s attack hits you.', mode: 'auto', expiresAt: null, options: [{ key: 'shield', name: 'Shield', slotLevels: [1, 2] }],
    };
    ok.mockClear();
    const { unmount } = wrap(<ReactionCard offer={offer} isGm={false} />);
    expect(screen.getByRole('heading', { name: 'Reaction' })).toBeTruthy();
    expect(screen.getByText('Cult Fanatic').parentElement).toHaveTextContent('Cult Fanatic\'s attack hits you.');
    expect(screen.getByText('Shield')).toBeTruthy();
    expect(screen.getByText('1st level')).toBeTruthy();
    expect(screen.queryByText(/readied/i)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Use' }));
    expect(socket.resolveReaction).toHaveBeenCalledWith('r2', 'use', { option: 'shield', slotLevel: 1 });
    expect(ok).not.toHaveBeenCalled();
    unmount();
    // The DM, where a player answers: folded, naming who was hit.
    wrap(<ReactionCard offer={offer} isGm />);
    expect(screen.getByRole('button', { name: 'Open the reaction card of Brann' })).toHaveTextContent('Cult Fanatic\'s attack hits Brann');
  });
});

describe('the contest and reaction cards with the switch for real dice', () => {
  const contest: Contest = {
    id: 'c1', kind: 'grapple', shove: null, mapId: 'm1', result: null,
    attacker: { tokenId: 'brann', name: 'Brann', skill: 'athletics', total: null },
    target: { tokenId: 'fanatic', name: 'Cult Fanatic', skill: null, total: null },
  };
  const offer: ReactionOffer = { id: 'r1', kind: 'opportunityAttack', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic', text: '', mode: 'auto', expiresAt: null };
  beforeEach(() => localStorage.setItem('sheet-view:char-brann', JSON.stringify({ realDice: true })));
  afterEach(() => localStorage.clear());
  const type = async (value: string) => userEvent.type(within(await screen.findByRole('dialog')).getByRole('textbox', { name: 'Total rolled' }), `${value}{Enter}`);

  it('says of what costs no reaction that it costs none, and is used on the one creature picked', async () => {
    const offer: ReactionOffer = {
      id: 'r9', kind: 'event', eventId: 'e9', reactorTokenId: 'reactor', reactorName: 'Wren', triggerTokenId: null, triggerName: null, mapId: 'm', text: 'Arc Strike: 4 lightning damage on one more foe?', mode: 'auto', expiresAt: null, free: true,
      options: [{ key: 'ogre', name: 'Ogre' }, { key: 'rat', name: 'Rat' }],
    } as ReactionOffer;
    wrap(<ReactionCard offer={offer} isGm={false} />);
    expect(screen.getByText('Use it now?')).toBeInTheDocument();
    expect(screen.getByText('Pick one. It costs no reaction.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Rat' }));
    expect(screen.getByRole('button', { name: 'Use' })).toBeEnabled();
  });

  it('asks which weapon by the question alone', () => {
    const offer = { id: 'r8', kind: 'event', reactorTokenId: 'reactor', reactorName: 'Wren', triggerTokenId: null, triggerName: null, mapId: 'm', title: 'Test Maw', text: 'Test Maw: which weapon?', mode: 'auto', expiresAt: null, free: true, options: [{ key: 'a', name: 'Fangs' }, { key: 'b', name: 'Claws' }] } as ReactionOffer;
    wrap(<ReactionCard offer={offer} isGm={false} />);
    expect(screen.getByText('Which weapon?')).toBeInTheDocument();
    expect(screen.getByText('It costs no reaction.')).toBeInTheDocument();
  });

  it('sends the typed total of a grapple, with the sheet\'s bonus added', async () => {
    wrap(<ContestCard contest={contest} isGm={false} userId="u1" onDone={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Roll Athletics for Brann' }));
    expect(socket.rollContest).not.toHaveBeenCalled();
    await type('15');
    expect(socket.rollContest).toHaveBeenCalledExactlyOnceWith({ contestId: 'c1', side: 'attacker', skill: 'athletics', typed: { total: 21 } });
  });

  it('asks for two d20 of a grapple where the server rules it, and says which counts', async () => {
    wrap(<ContestCard contest={{ ...contest, attacker: { ...contest.attacker, d20: { athletics: { mode: 'disadvantage' } } } }} isGm={false} userId="u1" onDone={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Roll Athletics for Brann' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Roll the d20 twice and type the lower.');
    await type('4');
    expect(socket.rollContest).toHaveBeenCalledExactlyOnceWith({ contestId: 'c1', side: 'attacker', skill: 'athletics', typed: { total: 10 } });
  });

  it('sends what the dice of a reaction came to, with the number that goes with them', async () => {
    const given: ReactionOffer = { id: 'r9', kind: 'event', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: null, triggerName: null, text: 'Goblin hits you.', mode: 'auto', expiresAt: null, options: [{ key: 'die:0:test verse', name: 'Test Verse: d6+2 on Armor Class', dice: '1d6+2' }] };
    wrap(<ReactionCard offer={given} isGm={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Use' }));
    await type('5');
    await waitFor(() => expect(socket.resolveReaction).toHaveBeenCalledExactlyOnceWith('r9', 'use', { option: 'die:0:test verse', typed: { total: 7 } }));
  });

  it('asks for the reaction\'s attack before it spends the reaction, and logs the typed total where no map shows the two', async () => {
    ok.mockClear();
    wrap(<ReactionCard offer={offer} isGm={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Attack' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(socket.resolveReaction).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Attack' }));
    await type('20');
    expect(socket.resolveReaction).toHaveBeenCalledExactlyOnceWith('r1', 'use');
    expect(ok).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expression: '25', purpose: 'Longsword Attack (typed, natural 20)', characterId: 'char-brann' }));
    expect(socket.requestCombat).not.toHaveBeenCalled();
  });

  it('sends the reaction\'s attack at the mover with the d20 as it fell, asked before the reaction is spent', async () => {
    ok.mockClear();
    table.map = { id: 'm1', gridSize: 50 };
    wrap(<ReactionCard offer={offer} isGm={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Attack' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(socket.resolveReaction).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Attack' }));
    const window = within(await screen.findByRole('dialog'));
    expect(window.getByText(/The app adds the bonus\. On a hit it asks for the damage\.$/)).toBeInTheDocument();
    await userEvent.type(window.getByRole('textbox', { name: 'Your d20' }), '20{Enter}');
    expect(socket.resolveReaction).toHaveBeenCalledExactlyOnceWith('r1', 'use');
    expect(socket.requestCombat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'attack', targetTokenId: 'fanatic', typed: [20] }), true);
    expect(ok).not.toHaveBeenCalled();
  });

  it('says what was typed where the card closes under the number window', async () => {
    // The time runs out: the store drops the offer and the card goes, its window with it.
    const Host = () => {
      const [open, setOpen] = useState(true);
      return <>{open && <ReactionCard offer={offer} isGm={false} />}<button type="button" data-testid="time-out" onClick={() => setOpen(false)} /></>;
    };
    wrap(<Host />);
    await userEvent.click(await screen.findByRole('button', { name: 'Attack' }));
    await userEvent.type(within(await screen.findByRole('dialog')).getByRole('textbox', { name: 'Total rolled' }), '17');
    fireEvent.click(screen.getByTestId('time-out'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('The reaction closed before Done was pressed. You had typed 17.')).toBeInTheDocument();
  });
});

describe('a reaction with a choice', () => {
  const offer: ReactionOffer = {
    id: 'r3', kind: 'event', eventId: 'ev', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic',
    text: 'Cult Fanatic\'s attack hits you.', mode: 'auto', expiresAt: null, options: [{ key: 'dodge', name: 'Uncanny Dodge' }, { key: 'shield', name: 'Shield', slotLevels: [1, 3] }],
  };

  it('asks about a feature just used in its name, not as a reaction', () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    wrap(<><TableNoticeHost /><TableTurnPrompts userId="u1" isGm={false} /></>);
    act(() => useCombatEvents.getState().offerArrived({ ...offer, id: 'r5', title: 'Test Gift', text: 'Test Gift: heal 8?', options: [{ key: 'Test Gift', name: 'Test Gift (1 point)' }] }));
    expect(screen.getByRole('heading', { name: 'Test Gift' })).toBeInTheDocument();
    expect(screen.queryByText('Reaction')).toBeNull();
    act(() => useCombatEvents.getState().reset());
  });

  it('asks for the new total where the failed save was typed, and sends it', async () => {
    wrap(<ReactionCard offer={{ ...offer, text: "You failed the save against Orc's Fireball.", options: [{ key: 'again', name: 'Test Resolve', typed: true }] }} isGm={false} />);
    const use = screen.getByRole('button', { name: 'Use' });
    expect(use).toBeDisabled();
    await userEvent.type(screen.getByLabelText('New total of the save'), 'x');
    expect(use).toBeDisabled();
    await userEvent.clear(screen.getByLabelText('New total of the save'));
    await userEvent.type(screen.getByLabelText('New total of the save'), '17');
    await userEvent.click(use);
    expect(socket.resolveReaction).toHaveBeenLastCalledWith('r3', 'use', { option: 'again', typed: { total: 17 } });
  });

  it('comes up at the table and is answered where no event stands behind it: a turn that starts near the reactor', async () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    const { eventId: _event, ...moment } = { ...offer, id: 'r4', text: 'Cult Fanatic starts its turn near you.', options: [{ key: 'ward', name: 'Test Ward' }] };
    for (const isGm of [false, true]) {
      socket.resolveReaction.mockClear();
      const { unmount } = wrap(<><TableNoticeHost /><TableTurnPrompts userId={isGm ? 'gm' : 'u1'} isGm={isGm} /></>);
      act(() => useCombatEvents.getState().offerArrived(moment));
      if (isGm) {
        const folded = screen.getByRole('button', { name: 'Open the reaction card of Brann' });
        expect(folded).toHaveTextContent('Cult Fanatic starts its turn near Brann');
        await userEvent.click(folded);
      } else expect(screen.getByText('Cult Fanatic').parentElement).toHaveTextContent('Cult Fanatic starts its turn near you.');
      expect(screen.getByText('Test Ward')).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Use' }));
      expect(socket.resolveReaction).toHaveBeenLastCalledWith('r4', 'use', { option: 'ward' });
      await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
      expect(socket.resolveReaction).toHaveBeenLastCalledWith('r4', 'skip');
      act(() => useCombatEvents.getState().reset());
      unmount();
    }
  });

  it('waits for the pick, then sends it with the slot chosen, and none where the pick has none', async () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    socket.resolveReaction.mockClear();
    wrap(<ReactionCard offer={offer} isGm={false} />);
    expect(screen.getByRole('button', { name: 'Use' })).toHaveProperty('disabled', true);
    expect(screen.queryByText('Reaction ready')).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Shield' }));
    await userEvent.click(screen.getByRole('combobox', { name: /Slot for Shield/ }));
    await userEvent.click(screen.getByRole('option', { name: '3rd level slot' }));
    await userEvent.click(screen.getByRole('button', { name: 'Use' }));
    expect(socket.resolveReaction).toHaveBeenLastCalledWith('r3', 'use', { option: 'shield', slotLevel: 3 });
    await userEvent.click(screen.getByRole('radio', { name: 'Uncanny Dodge' }));
    await userEvent.click(screen.getByRole('button', { name: 'Use' }));
    expect(socket.resolveReaction).toHaveBeenLastCalledWith('r3', 'use', { option: 'dodge' });
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(socket.resolveReaction).toHaveBeenLastCalledWith('r3', 'skip');
  });

  it('says enters where the event does, and rolls no attack where a spell is cast in its place', async () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    const attack: ReactionOffer = { ...offer, id: 'r4', kind: 'opportunityAttack', eventId: undefined, text: 'Cult Fanatic enters your reach.', options: [{ key: 'attack', name: 'Attack' }, { key: 'spell', name: 'Cast a spell' }] };
    ok.mockClear();
    wrap(<ReactionCard offer={attack} isGm={false} />);
    expect(screen.getByRole('region').textContent).toContain('Cult Fanatic enters your reach.');
    expect(screen.queryByText(/Disengage/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Attack' })).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'Cast a spell' }));
    await userEvent.click(screen.getByRole('button', { name: 'Use' }));
    expect(socket.resolveReaction).toHaveBeenLastCalledWith('r4', 'use', { option: 'spell' });
    expect(ok).not.toHaveBeenCalled();
  });

  it('attacks with the weapon the card names, not with the sheet\'s first', async () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    const attack: ReactionOffer = { ...offer, id: 'r6', kind: 'opportunityAttack', eventId: undefined, text: 'Cult Fanatic enters your reach.', options: [{ key: 'attack', name: 'Attack with Glaive', weapons: ['Glaive'] }] };
    const two = { ...SHEET, attacks: [...SHEET.attacks!, { name: 'Glaive', attackBonus: 4, range: 10, damageRoll: '1d10+3', damageType: 'slashing' }] } as FifthEditionCharacterData;
    ok.mockClear();
    wrap(<ReactionCard offer={attack} isGm={false} />, two);
    expect(screen.queryByRole('radio', { name: 'Longsword' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Attack' }));
    await waitFor(() => expect(ok).toHaveBeenCalledWith(expect.objectContaining({ expression: '1d20+4', purpose: expect.stringContaining('Glaive') })));
  });

  it('says Reaction ready only of a readied action', () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    wrap(<ReactionCard offer={{ ...offer, id: 'r5', kind: 'ready', text: 'The door opens.', options: undefined }} isGm={false} />);
    expect(screen.getByText('Reaction ready')).toBeTruthy();
  });
});

describe('the DM\'s drop past the speed', () => {
  const move = { tokenId: 'fanatic', mapId: 'm1', x: 4, y: 2, with: [{ tokenId: 'brann', x: 9, y: 2 }], reason: 'That is 40 ft, 30 ft left this turn' };
  it('names the creature held back and the reason, and Place anyway sends the same drop again', async () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    const close = vi.fn();
    wrap(<MoveRefusedCard move={move} onClose={close} />);
    expect(screen.getByText('Brann')).toBeTruthy();
    expect(screen.getByText('That is 40 ft, 30 ft left this turn')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Place anyway' }));
    const { reason: _reason, ...drop } = move;
    expect(socket.emitTokenMoveEnd).toHaveBeenCalledWith({ ...drop, placeAnyway: true });
    expect(close).toHaveBeenCalled();
  });

  it('comes up at the table when the server refuses, stays through the correction, and goes once the token moves or the turn passes', () => {
    fight({ action: false, bonus: false, reaction: false, movementFt: 0 });
    wrap(<><TableNoticeHost /><TableTurnPrompts userId="gm" isGm /></>);
    const asked = () => screen.queryByRole('button', { name: 'Place anyway' }) !== null;
    const tell = (event: string, data: unknown) => act(() => heard[event]!(data));
    expect(asked()).toBe(false);
    tell('refused', move);
    tell('moved', { tokenId: 'fanatic', mapId: 'm1', x: 1, y: 1, movedBy: null });
    expect(asked()).toBe(true);
    tell('moved', { tokenId: 'fanatic', mapId: 'm1', x: 2, y: 1, movedBy: 'gm' });
    expect(asked()).toBe(false);
    tell('refused', move);
    act(() => useGameStore.setState((s) => ({ combat: { ...s.combat, currentTokenId: 'fanatic' } })));
    expect(asked()).toBe(false);
  });

  it('is left with nothing sent', async () => {
    const close = vi.fn();
    wrap(<MoveRefusedCard move={move} onClose={close} />);
    await userEvent.click(screen.getByRole('button', { name: 'Leave it' }));
    expect(socket.emitTokenMoveEnd).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });
});

describe('turn helpers', () => {
  it('says what is in force and builds a check', () => {
    const e: TurnEconomy = { action: true, bonus: false, reaction: false, movementFt: 0, disengaged: true, readied: { trigger: 'The door opens' } };
    expect(activeUntil('disengage', e, false)).toBe('This turn');
    expect(activeUntil('ready', e, false)).toBe('The door opens');
    expect(activeUntil('dash', e, false)).toBeNull();
    expect(activeUntil('dodge', undefined, true)).toBe('Until your next turn');
    expect(checkExpression(0)).toBe('1d20+0');
    expect(checkExpression(-1)).toBe('1d20-1');
    expect(checkExpression(140)).toBe('1d20+99');
    expect(contestBonus('athletics', null, { abilities: { str: 8 }, skills: { athletics: 4 } } as never)).toBe(4);
    expect(contestBonus('acrobatics', null, { abilities: { dex: 15 } } as never)).toBe(2);
    expect(contestBonus('athletics', null, null)).toBeNull();
  });
});
