// Added for Mistwarden on 2026-12-25.
/**
 * The table's other cards: each sends the payload the server takes, is absent for the wrong role, says a refusal and stays, shows nothing
 * the event did not carry, and goes away when it is closed elsewhere. What comes again after a rejoin does not stand twice.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ToastContainer from '@/components/common/ToastContainer';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { ToastProvider } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import { useTableCards } from '@/stores/tableCardsStore';
import { useOpenSheet } from '@/stores/openSheetStore';
import type { Token } from '@/types';
import { useAreasOnScreen } from '@/components/campaign/map/areasOnScreen';
import type { MapArea } from '@/types/areas';
import type { CheckOutcome, CheckPrompt, CheckState, LairNotice, UndeadTurnCard } from '@/types/tableCards';

const rollCampaignTable = vi.hoisted(() => vi.fn());
const getCharacter = vi.hoisted(() => vi.fn());
const applyTableResult = vi.hoisted(() => vi.fn());
const updateToken = vi.hoisted(() => vi.fn());
vi.mock('@/services/api', async (original) => ({ ...(await original<object>()), api: { rollCampaignTable, getCharacter, applyTableResult, updateToken } }));

import { lairOptions, TableCards, type TableCardSocket } from '../TableCards';

type Answer = { ok: true; [key: string]: unknown } | { ok: false; error: string };
const send = () => vi.fn(async (..._: unknown[]): Promise<Answer> => ({ ok: true }));
const socket = { requestCheck: send(), answerCheck: send(), closeCheck: send(), declineRest: send(), closeEventPrompt: send(), markLairAction: send(), resolveTurning: send(), grantDie: send(), advanceAffliction: send(), fall: send(), takeStandardAction: send(), setTrapState: send(), showDoor: send(), disarmTrap: send(), clearStealth: send(), on: send(), off: send() };
const store = () => useTableCards.getState();
const show = (isGm: boolean, dice: 'app' | 'table' = 'app') => render(
  <ToastProvider><ToastContainer /><TableNoticeHost /><TableCards socket={socket as unknown as TableCardSocket} isGm={isGm} campaignId="c1" automation={{ dice }} /></ToastProvider>,
);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const cards = () => screen.queryAllByRole('region');

const PROMPT: CheckPrompt = { requestId: 'q1', creatureId: 'brann', characterId: 'brann', tokenId: null, name: 'Brann', check: { kind: 'skill', ability: 'str', skill: 'athletics' }, label: 'Strength (Athletics) Check' };
const REQUEST: CheckState = {
  requestId: 'q1', check: { kind: 'ability', ability: 'dex' }, label: 'Dexterity Check', dc: 12, showDc: false, status: 'open', successes: 1, missing: ['ogre'], verdict: null,
  creatures: [{ creatureId: 'brann', characterId: 'brann', tokenId: null, name: 'Brann', result: { total: 17, success: true } }, { creatureId: 'ogre', characterId: null, tokenId: 'ogre', name: 'Ogre', result: null }],
};
const LAIR: LairNotice = {
  round: 2, held: true,
  lairs: [{ tokenId: 'wyrm', mapId: 'm1', name: 'Emberwyrm', used: null, usedLast: 'smoke fills the hall.', lairActions: [{ name: 'Lair Actions', description: 'One of these:\n- Smoke fills the hall.\n- The floor shakes.' }] }],
};
const TURNING: UndeadTurnCard = {
  id: 'u1', mode: 'suggest', mapId: 'm1', clericTokenId: 'cleric', clericName: 'Ilse', dc: 14,
  targets: [{ tokenId: 'skeleton', name: 'Skeleton', challengeRating: '1/4', destroyedOnFail: true }, { tokenId: 'wight', name: 'Wight', challengeRating: '3', destroyedOnFail: false }],
};

beforeEach(() => {
  for (const mock of Object.values(socket)) { mock.mockReset(); mock.mockResolvedValue({ ok: true }); }
  rollCampaignTable.mockReset();
  getCharacter.mockRejectedValue(new Error('no'));
  store().reset(true);
  useGameStore.getState().clearGameState();
  useGameStore.setState({ tokens: { wight: { id: 'wight', name: 'Wight', type: 'npc' } as unknown as Token, cleric: { id: 'cleric', name: 'Ilse', type: 'player' } as unknown as Token } });
});

describe('creatures a feature of their summoner would change', () => {
  const ARRIVED = { id: 'b1', labels: ['Lantern Warden'], who: { name: 'Ash Hound', tokenId: 'hound', mapId: 'm1' }, note: '+8 hit points, +1 to hit', boons: { mapId: 'm1', tokenIds: ['hound'] } };

  it.each([['Apply', ['b1', true]], ['Leave as it is', ['b1']]])('says what it gives, and %s closes it', async (name, sent) => {
    store().eventArrived(ARRIVED);
    show(true);
    expect(screen.getByRole('region', { name: 'Summoned creatures: Ash Hound' })).toHaveTextContent('Lantern Warden changes Ash Hound');
    expect(screen.getByText('+8 hit points, +1 to hit')).toBeInTheDocument();
    await press(name);
    expect(socket.closeEventPrompt).toHaveBeenCalledExactlyOnceWith(...sent);
    expect(cards()).toHaveLength(0);
  });

  it('stays where the server refuses', async () => {
    socket.closeEventPrompt.mockResolvedValue({ ok: false, error: 'Failed to close it' });
    store().eventArrived(ARRIVED);
    show(true);
    await press('Apply');
    expect(cards()).toHaveLength(1);
  });
});

describe('the DM\'s rest', () => {
  const OFFER = { offerId: 'o1', characterId: 'brann', name: 'Brann', rest: 'long' as const };

  it('opens the rest window of the character\'s own sheet, and stays until the rest is taken', async () => {
    store().restOffered(OFFER);
    show(false);
    const card = screen.getByRole('region', { name: 'Long rest' });
    expect(card).toHaveTextContent('The party takes a long rest. Does Brann rest too?');
    await press('Long rest');
    expect(useOpenSheet.getState()).toMatchObject({ asked: { characterId: 'brann' }, resting: 'brann' });
    expect(cards()).toHaveLength(1);
    act(() => store().restOver('o1'));
    expect(cards()).toHaveLength(0);
  });

  it('is put off with Not now', async () => {
    store().restOffered({ ...OFFER, rest: 'short' });
    show(false);
    await press('Not now');
    expect(socket.declineRest).toHaveBeenCalledExactlyOnceWith('o1');
    expect(cards()).toHaveLength(0);
  });

  it('goes where another device answered it, and stays where the answer was lost', async () => {
    store().restOffered(OFFER);
    show(false);
    socket.declineRest.mockResolvedValueOnce({ ok: false, error: 'No answer from the server.' });
    await press('Not now');
    expect(cards()).toHaveLength(1);
    socket.declineRest.mockResolvedValueOnce({ ok: false, error: 'No rest is offered to that character of yours now' });
    await press('Not now');
    expect(cards()).toHaveLength(0);
  });

  it('is no card of the DM\'s', () => {
    store().restOffered(OFFER);
    show(true);
    expect(cards()).toHaveLength(0);
  });
});

describe('a check the DM asks for', () => {
  it('is rolled by the asked player with one press, and names no DC the event did not carry', async () => {
    store().checkAsked(PROMPT);
    show(false);
    const card = screen.getByRole('region', { name: 'Check' });
    expect(card).toHaveTextContent('You are asked for a Strength (Athletics) Check');
    expect(card).not.toHaveTextContent('DC');
    expect(card).toHaveTextContent('Real dice? Type the total with your bonus.');
    socket.answerCheck.mockResolvedValue({ ok: true, creatureId: 'brann', total: 14 });
    await press('Roll');
    expect(socket.answerCheck).toHaveBeenCalledExactlyOnceWith({ requestId: 'q1', creatureId: 'brann' });
    expect(cards()).toHaveLength(0);
    // The server kept the outcome: nothing is said of it.
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('takes the total of real dice beside Roll, in every campaign', async () => {
    store().checkAsked(PROMPT);
    show(false);
    const field = screen.getByRole('textbox', { name: 'Total of Brann' });
    await userEvent.type(field, '1x');
    expect(screen.getByRole('button', { name: 'Use total' })).toBeDisabled();
    expect(screen.getByText('A total is a whole number from -20 to 99.')).toBeInTheDocument();
    await userEvent.clear(field);
    expect(screen.getByRole('button', { name: 'Roll' })).toBeEnabled();
    await userEvent.type(field, '19');
    await press('Use total');
    expect(socket.answerCheck).toHaveBeenCalledExactlyOnceWith({ requestId: 'q1', creatureId: 'brann', typed: { total: 19 } });
  });

  it('takes nothing but the total where the campaign rolls at the table, with the DC where it is sent, and says how it went', async () => {
    store().checkAsked({ ...PROMPT, dc: 13, check: { kind: 'save', ability: 'dex' }, label: 'Dexterity Save' });
    show(false, 'table');
    expect(screen.getByRole('region', { name: 'Saving throw' })).toHaveTextContent(/DC 13/);
    expect(screen.queryByRole('button', { name: 'Roll' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Use total' })).toBeDisabled();
    const field = screen.getByRole('textbox', { name: 'Total of Brann' });
    await userEvent.type(field, '{Enter}');
    expect(socket.answerCheck).not.toHaveBeenCalled();
    socket.answerCheck.mockResolvedValue({ ok: true, creatureId: 'brann', total: 16, success: true });
    await userEvent.type(field, '16{Enter}');
    expect(socket.answerCheck).toHaveBeenCalledExactlyOnceWith({ requestId: 'q1', creatureId: 'brann', typed: { total: 16 } });
    expect(screen.getByRole('alert')).toHaveTextContent('Brann: Dexterity Save, 16, success.');
  });

  it('says a refusal and stays; it goes once it is answered or ended elsewhere, and stands once though it is sent twice', async () => {
    store().checkAsked(PROMPT);
    show(false);
    socket.answerCheck.mockResolvedValue({ ok: false, error: 'Brann has no bonus to read for this: the DM can give one' });
    await press('Roll');
    expect(screen.getByRole('alert')).toHaveTextContent('Brann has no bonus to read');
    act(() => store().checkAsked(PROMPT));
    expect(cards()).toHaveLength(1);
    act(() => store().checkAnswered('q1', 'brann'));
    expect(cards()).toHaveLength(0);
    act(() => { store().checkAsked(PROMPT); store().checkAsked({ ...PROMPT, creatureId: 'odo', name: 'Odo' }); });
    expect(document.querySelectorAll('[data-check-prompt]')).toHaveLength(2);
    act(() => store().checkOver('q1'));
    expect(document.querySelectorAll('[data-check-prompt]')).toHaveLength(0);
  });

  const LORE = { key: 'Stonecunning: about old stonework', name: 'Stonecunning', text: 'about old stonework', does: 'expertise' as const, plus: 6 };
  it('has a switch for what the app cannot know, and sends it only where it is on', async () => {
    store().checkAsked({ ...PROMPT, offers: [LORE] });
    show(false);
    expect(within(screen.getByRole('list', { name: 'Situation' })).getByText('Double proficiency +6, only about old stonework')).toBeInTheDocument();
    await press('Roll');
    expect(socket.answerCheck).toHaveBeenLastCalledWith({ requestId: 'q1', creatureId: 'brann' });
    act(() => store().checkAsked({ ...PROMPT, requestId: 'q2', offers: [LORE] }));
    await userEvent.click(screen.getByRole('switch', { name: 'Stonecunning' }));
    await press('Roll');
    expect(socket.answerCheck).toHaveBeenLastCalledWith({ requestId: 'q2', creatureId: 'brann', told: [LORE.key] });
  });

  it('has no Situation where its features offer nothing', () => {
    store().checkAsked(PROMPT);
    show(false);
    expect(screen.queryByRole('list', { name: 'Situation' })).toBeNull();
  });

  it('goes when the server says it is no longer asked', async () => {
    store().checkAsked(PROMPT);
    show(false);
    socket.answerCheck.mockResolvedValue({ ok: false, error: 'No check is asked of that creature of yours now' });
    await press('Roll');
    expect(cards()).toHaveLength(0);
  });
});

describe('a check the DM asks for, with the character\'s switch for real dice', () => {
  const SHEET = { level: 5, proficiencyBonus: 3, stats: { strength: { score: 18 }, dexterity: { score: 12 } }, skills: { athletics: { proficient: true } }, savingThrows: { dexterity: { proficient: true } } };
  const asked = (prompt: CheckPrompt, dice: 'app' | 'table' = 'app') => {
    localStorage.setItem('sheet-view:brann', JSON.stringify({ realDice: true }));
    store().checkAsked(prompt);
    show(false, dice);
  };
  const card = () => screen.getByRole('region');
  beforeEach(() => { getCharacter.mockReset(); getCharacter.mockResolvedValue({ character: { data: SHEET } }); });
  afterEach(() => localStorage.clear());

  it.each(['app', 'table'] as const)('takes only the total and says the bonus that belongs to it (dice in the %s)', async (dice) => {
    asked(PROMPT, dice);
    // Strength +4 and proficiency +3.
    expect(await screen.findByText('Bonus +7')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Roll' })).toBeNull();
    await userEvent.type(screen.getByRole('textbox', { name: 'Total of Brann' }), '19{Enter}');
    expect(socket.answerCheck).toHaveBeenCalledExactlyOnceWith({ requestId: 'q1', creatureId: 'brann', typed: { total: 19 } });
    expect(cards()).toHaveLength(0);
  });

  it('counts what a switch gives into the bonus, and sends the switch with the total', async () => {
    const key = 'Stonecunning: about old stonework';
    asked({ ...PROMPT, offers: [{ key, name: 'Stonecunning', text: 'about old stonework', does: 'double', plus: 3 }] });
    await screen.findByText('Bonus +7');
    await userEvent.click(screen.getByRole('switch', { name: 'Stonecunning' }));
    expect(screen.getByText('Bonus +10')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Total of Brann' }), '22{Enter}');
    expect(socket.answerCheck).toHaveBeenCalledExactlyOnceWith({ requestId: 'q1', creatureId: 'brann', typed: { total: 22 }, told: [key] });
  });

  it('says that a low d20 counts as 10 where Reliable Talent does', async () => {
    getCharacter.mockResolvedValue({ character: { data: { ...SHEET, proficiencyBonus: 4, class: 'Rogue', level: 11, classes: [{ name: 'Rogue', level: 11 }] } } });
    asked(PROMPT);
    expect(await screen.findByText(/A d20 under 10 counts as 10\./)).toBeInTheDocument();
  });

  it('asks for two d20 and the one the server rules, its flat number in the bonus', async () => {
    asked({ ...PROMPT, d20: { mode: 'disadvantage', modifier: -4 } });
    // Strength +4 and proficiency +3, less 4 for exhaustion.
    expect(await screen.findByText('Bonus +3')).toBeInTheDocument();
    expect(card()).toHaveTextContent('Roll the d20 twice and type the total of the lower with your bonus.');
  });

  it('says for Stealth that the total is secret, and which armor makes it two d20', async () => {
    getCharacter.mockResolvedValue({ character: { data: { ...SHEET, conditions: ['Poisoned'], inventory: [{ name: 'Chain Mail', equipped: true }] } } });
    const STEALTH: CheckPrompt = { ...PROMPT, check: { kind: 'skill', ability: 'dex', skill: 'stealth' }, label: 'Dexterity (Stealth) Check', d20: { mode: 'disadvantage' } };
    asked(STEALTH);
    expect(await screen.findByText(/Disadvantage: Poisoned, Chain Mail( \(not proficient\), Chain Mail)?\. Only you and the DM see the total\.$/)).toBeInTheDocument();
    act(() => { store().checkOver('q1'); store().checkAsked({ ...STEALTH, d20: {} }); });
    expect(card()).not.toHaveTextContent('Disadvantage');
    act(() => { store().checkOver('q1'); store().checkAsked(PROMPT); });
    expect(card()).not.toHaveTextContent('Only you and the DM');
  });

  it('names no bonus where the sheet cannot be read, and still says which of two counts', async () => {
    getCharacter.mockRejectedValue(new Error('no'));
    asked({ ...PROMPT, d20: { mode: 'advantage' } });
    expect(card()).toHaveTextContent('Roll the d20 twice and type the total of the higher with your bonus.');
    expect(card()).not.toHaveTextContent(/Bonus \+|No bonus/);
  });
});

describe('the DM\'s running request', () => {
  it('lists who has rolled, rolls for one, ends and withdraws', async () => {
    store().requestArrived(REQUEST);
    show(true);
    const card = screen.getByRole('region', { name: 'Dexterity Check, asked' });
    expect(card).toHaveTextContent('1 of 2 has rolled, 1 with success. Waiting for Ogre.');
    expect(card).toHaveTextContent('Rolled 17');
    await press('Roll for Ogre');
    expect(socket.answerCheck).toHaveBeenCalledWith({ requestId: 'q1', creatureId: 'ogre' });
    // The result that just came in is scrolled to: on a phone it lay under the list's fade.
    const scrolled = vi.fn(function (this: HTMLElement) { return this.dataset.result; });
    Element.prototype.scrollIntoView = scrolled as never;
    act(() => store().requestArrived({ ...REQUEST, creatures: [REQUEST.creatures[0], { ...REQUEST.creatures[1], result: { total: 5, success: false } }] }));
    expect(scrolled.mock.results.map((r) => r.value)).toEqual(['ogre']);
    act(() => store().requestArrived(REQUEST));
    await press('End');
    expect(socket.closeCheck).toHaveBeenLastCalledWith('q1');
    await press('Withdraw');
    expect(socket.closeCheck).toHaveBeenLastCalledWith('q1', true);
    act(() => store().requestArrived({ ...REQUEST, status: 'withdrawn' }));
    expect(cards()).toHaveLength(0);
  });

  it.each(['End', 'Withdraw', 'Roll for Ogre'])('%s takes the card away when the server has dropped the request', async (button) => {
    store().requestArrived(REQUEST);
    show(true);
    for (const send of [socket.closeCheck, socket.answerCheck]) send.mockResolvedValue({ ok: false, error: 'That request is over' });
    await press(button);
    expect(cards()).toHaveLength(0);
  });

  it('asks the DM for a bonus the server cannot read', async () => {
    store().requestArrived(REQUEST);
    show(true);
    socket.answerCheck.mockResolvedValueOnce({ ok: false, error: 'Ogre has no bonus to read for this: the DM can give one' });
    await press('Roll for Ogre');
    const field = screen.getByLabelText('Bonus of Ogre');
    await userEvent.clear(field);
    await userEvent.type(field, '4');
    await press('Roll for Ogre');
    expect(socket.answerCheck).toHaveBeenLastCalledWith({ requestId: 'q1', creatureId: 'ogre', bonus: 4 });
  });

  it('shows the group\'s verdict once all have rolled, until Done', async () => {
    store().requestArrived({ ...REQUEST, status: 'done', missing: [], successes: 1, verdict: 'success', creatures: [REQUEST.creatures[0], { ...REQUEST.creatures[1], result: { total: 5, success: false } }] });
    show(true);
    expect(screen.getByRole('region')).toHaveTextContent('The group succeeds');
    expect(screen.queryByRole('button', { name: 'End' })).toBeNull();
    await press('Done');
    expect(cards()).toHaveLength(0);
  });
});

describe('what an asked check is for', () => {
  const searched = (outcome: CheckOutcome, more: Partial<CheckState> = {}): CheckState => ({
    ...REQUEST, check: { kind: 'skill', ability: 'wis', skill: 'perception' }, label: 'Wisdom (Perception) Check', dc: null, status: 'done', missing: [], successes: 0,
    creatures: [{ ...REQUEST.creatures[0], result: { total: 17, success: null }, outcome }], ...more,
  });
  const PIT = { id: 'pit', label: 'Spiked pit', audience: 'GM', detectDc: 15, disableDc: 13, triggers: [] } as unknown as MapArea;
  beforeEach(() => useAreasOnScreen.setState({ areas: [PIT], walls: [], map: null }));

  it('shows a trap that was found by one press, then says so for good', async () => {
    store().requestArrived(searched({ kind: 'trap', found: true, areaId: 'pit', mapId: 'm1', name: 'Spiked pit' }));
    show(true);
    await press('Show the trap');
    expect(socket.setTrapState).toHaveBeenCalledExactlyOnceWith({ areaId: 'pit', hidden: false });
    act(() => useAreasOnScreen.setState({ areas: [{ ...PIT, audience: 'ALL' }] }));
    expect(screen.getByRole('button', { name: 'Shown' })).toBeDisabled();
    expect(screen.getAllByRole('region')[0]).toHaveTextContent('No longer hidden.');
  });

  it('reads a DC of the DM\'s own off the result', () => {
    store().purposeHeld('q1', { kind: 'trap', areaId: 'pit' });
    store().requestArrived({ ...searched({ kind: 'trap', found: false }), creatures: [{ ...REQUEST.creatures[0], result: { total: 17, success: true } }] });
    show(true);
    expect(screen.getByRole('button', { name: 'Show the trap' })).toBeEnabled();
  });

  it('shows a creature that was found, and says who was not', () => {
    store().requestArrived(searched({ kind: 'hidden', found: true, creatures: [{ tokenId: 'wight', name: 'Wight', stealth: 12, found: true }] } as CheckOutcome));
    show(true);
    expect(screen.getAllByRole('region')[0]).toHaveTextContent('Stealth 12');
    expect(screen.getByRole('button', { name: 'Show Wight' })).toBeInTheDocument();
  });

  it('shows a hiding player character whose token is seen: its Stealth goes, then the row locks', async () => {
    useGameStore.setState({ tokens: { mira: { id: 'mira', name: 'Mira', type: 'PLAYER', visible: true } } as never, tokensMapId: 'm1' });
    store().requestArrived({ ...searched({ kind: 'hidden', found: true, creatures: [{ tokenId: 'mira', name: 'Mira', stealth: 11, found: true }] } as CheckOutcome), creatures: [{ ...REQUEST.creatures[1], result: { total: 14, success: null }, outcome: { kind: 'hidden', found: true, creatures: [{ tokenId: 'mira', name: 'Mira', stealth: 11, found: true }] } as CheckOutcome }] });
    show(true);
    expect(screen.getAllByRole('region')[0]).toHaveTextContent('Still hiding.');
    await press('Show Mira');
    expect(socket.clearStealth).toHaveBeenCalledExactlyOnceWith('mira');
    expect(await screen.findByRole('button', { name: 'Shown' })).toBeDisabled();
  });

  it('shows nothing of a hidden creature while the server keeps its Stealth, and says why once', async () => {
    useGameStore.setState({ tokens: { wight: { id: 'wight', name: 'Wight', type: 'MONSTER', visible: false } } as never, tokensMapId: 'm1' });
    store().requestArrived(searched({ kind: 'hidden', found: true, creatures: [{ tokenId: 'wight', name: 'Wight', stealth: 12, found: true }] } as CheckOutcome));
    socket.clearStealth.mockResolvedValueOnce({ ok: false, error: 'That token is on another map' });
    show(true);
    await press('Show Wight');
    expect(await screen.findAllByText('That token is on another map.')).toHaveLength(1);
    expect(useGameStore.getState().tokens.wight.visible).toBe(false);
    expect(screen.getByRole('button', { name: 'Show Wight' })).toBeEnabled();
  });

  it('says that the Stealth total is gone where the token stays hidden, and shows it on a second press', async () => {
    useGameStore.setState({ tokens: { wight: { id: 'wight', name: 'Wight', type: 'MONSTER', visible: false } } as never, tokensMapId: 'm1' });
    store().requestArrived(searched({ kind: 'hidden', found: true, creatures: [{ tokenId: 'wight', name: 'Wight', stealth: 12, found: true }] } as CheckOutcome));
    updateToken.mockRejectedValueOnce({ response: { data: { message: 'The server is busy' } } }).mockResolvedValue({} as never);
    show(true);
    await press('Show Wight');
    expect(await screen.findByText('The server is busy. Its Stealth total is cleared already. Press Show Wight again to finish.')).toBeInTheDocument();
    expect(useGameStore.getState().tokens.wight.visible).toBe(false);
    await press('Show Wight');
    expect(await screen.findByRole('button', { name: 'Shown' })).toBeDisabled();
    expect(useGameStore.getState().tokens.wight.visible).toBe(true);
  });

  it('locks the trap of another scene once the server took it', async () => {
    useAreasOnScreen.setState({ areas: [], walls: [], map: null });
    store().requestArrived(searched({ kind: 'trap', found: true, areaId: 'far', mapId: 'm2', name: 'Spiked pit' }));
    show(true);
    await press('Show the trap');
    expect(await screen.findByRole('button', { name: 'Shown' })).toBeDisabled();
  });

  it('puts a disarm on the trap with the payload the server gave, once', async () => {
    const disarm = { areaId: 'pit', tokenId: 'brann', total: 17, how: 'tools' as const, setsOff: false, requestId: 'q1' };
    store().requestArrived(searched({ kind: 'disarm', success: true, applied: false, areaId: 'pit', disarm } as CheckOutcome));
    show(true);
    socket.disarmTrap.mockResolvedValue({ ok: true, disabled: true });
    await press('Disarm');
    expect(socket.disarmTrap).toHaveBeenCalledExactlyOnceWith(disarm);
    expect(await screen.findByRole('button', { name: 'Disarmed' })).toBeDisabled();
  });

  it('says who wins a contest', () => {
    store().requestArrived(searched({ kind: 'contest', result: 'won', against: { creatureId: 'ogre', name: 'Ogre', total: 9 } } as unknown as CheckOutcome, {
      creatures: [
        { ...REQUEST.creatures[0], result: { total: 17, success: null }, outcome: { kind: 'contest', result: 'won', against: { creatureId: 'ogre', name: 'Ogre', total: 9 } } as unknown as CheckOutcome },
        { ...REQUEST.creatures[1], result: { total: 9, success: null }, against: true },
      ],
    }));
    show(true);
    expect(screen.getAllByRole('region')[0]).toHaveTextContent('Brann wins against Ogre');
    expect(screen.getAllByRole('region')[0]).toHaveTextContent('Loses');
  });
});

describe('what the player has for the roll', () => {
  const held = { currentHp: 9, maxHp: 9, grantedDice: [{ die: 6, from: 'Mira', featureName: 'Bardic Inspiration' }] };
  beforeEach(() => { getCharacter.mockReset(); getCharacter.mockResolvedValue({ character: { data: held } }); });

  it('says what it is rolled for and that it was helped, and sends the die that is picked', async () => {
    store().checkAsked({ ...PROMPT, check: { kind: 'skill', ability: 'wis', skill: 'perception' }, label: 'Wisdom (Perception) Check', helped: true });
    show(false);
    expect(screen.getAllByRole('region')[0]).toHaveTextContent('Perception to find what is hidden.');
    expect(screen.getAllByRole('region')[0]).toHaveTextContent('Helped: roll two d20, the higher counts.');
    await userEvent.click(await screen.findByRole('button', { name: /^Bardic Inspiration/ }));
    await press('Roll');
    expect(socket.answerCheck).toHaveBeenCalledExactlyOnceWith({ requestId: 'q1', creatureId: 'brann', die: { index: 0, die: 6, from: 'Mira', featureName: 'Bardic Inspiration' } });
  });

  it('has Guidance cast by a caster who knows it', async () => {
    getCharacter.mockResolvedValue({ character: { data: { ...held, grantedDice: [], spellcasting: { cantrips: ['Guidance'] } } } });
    store().checkAsked(PROMPT);
    show(false);
    await userEvent.click(await screen.findByRole('button', { name: 'Cast Guidance' }));
    expect(socket.grantDie).toHaveBeenCalledWith({ fromCharacterId: 'brann', toCharacterId: 'brann', spell: 'Guidance' });
  });
});

describe('a moment of the DM\'s own rules', () => {
  const card = { id: 'p1', labels: ['Lingering injury'], who: { name: 'Brann', characterId: 'brann' }, save: { ability: 'con' as const, dc: 15 }, tableId: 't1', note: 'Mind the leg.' };

  it('asks for the save, rolls on the table and closes for every DM', async () => {
    store().eventArrived(card);
    show(true);
    expect(screen.getByRole('region', { name: 'Reminder for Brann' })).toHaveTextContent('Brann: Lingering injury');
    await press('Ask for save');
    expect(socket.requestCheck).toHaveBeenCalledExactlyOnceWith({ targets: [{ characterId: 'brann' }], check: { kind: 'save', ability: 'con' }, dc: 15 });
    expect(screen.getByRole('button', { name: 'Asked' })).toBeDisabled();
    rollCampaignTable.mockResolvedValue({ steps: [{ tableName: 'Injuries', roll: 4, result: 'A limp for 3 days' }], truncated: false });
    await press('Roll on table');
    expect(rollCampaignTable).toHaveBeenCalledExactlyOnceWith('c1', 't1', false, [{ characterId: 'brann' }], 'p1:0');
    expect(await screen.findByText('Injuries, 4: A limp for 3 days')).toBeInTheDocument();
    await press('Close');
    expect(socket.closeEventPrompt).toHaveBeenCalledExactlyOnceWith('p1');
    expect(cards()).toHaveLength(0);
  });

  it('applies what the table does to the card\'s creature, unless it was done with the roll', async () => {
    const result = { rollId: 'roll-1', steps: [{ tableName: 'Potions mixed', roll: 1, result: 'It burns' }], truncated: false, damage: [{ amount: 7, type: 'poison' }] };
    const done = [{ name: 'Brann', done: ['7 poison damage'], problems: [] }];
    store().eventArrived({ id: 'p1', labels: ['Potions mixed'], who: card.who, tableId: 't1' });
    show(true);
    rollCampaignTable.mockResolvedValue(result);
    applyTableResult.mockResolvedValue(done);
    await press('Roll on table');
    expect(await screen.findByText('Brann gets 7 poison damage.')).toBeInTheDocument();
    await press('Apply');
    expect(applyTableResult).toHaveBeenCalledExactlyOnceWith('c1', { requestId: 'roll-1', targets: [{ characterId: 'brann' }], damage: result.damage });
    expect(await screen.findByText('Applied to Brann: 7 poison damage.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    // A new roll is applied under its own id, whatever this page has counted since it was loaded.
    applyTableResult.mockClear();
    rollCampaignTable.mockResolvedValue({ ...result, rollId: 'roll-2' });
    await press('Roll on table');
    await press('Apply');
    expect(applyTableResult).toHaveBeenCalledExactlyOnceWith('c1', expect.objectContaining({ requestId: 'roll-2' }));
    rollCampaignTable.mockResolvedValue({ ...result, rollId: 'roll-3', applied: done });
    await press('Roll on table');
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    // Done at once, it is not rolled again for this card.
    expect(screen.getByRole('button', { name: 'Roll on table' })).toBeDisabled();
  });

  it('gives each of several entries its own, a creature without a sheet by its token, and says a table that was not rolled', async () => {
    store().eventArrived({ ...card, labels: ['Injury', 'Morale'], who: { name: 'Ogre', tokenId: 'ogre', mapId: 'm1' }, entries: [{ label: 'Injury', tableId: 't1' }, { label: 'Morale', save: { ability: 'wis' } }] });
    show(true);
    await press('Ask for save');
    expect(socket.requestCheck).toHaveBeenCalledWith({ targets: [{ tokenId: 'ogre' }], check: { kind: 'save', ability: 'wis' } });
    rollCampaignTable.mockRejectedValue(new Error('gone'));
    await press('Roll on table');
    expect(await screen.findByRole('alert')).toHaveTextContent('The table was not rolled.');
  });

  it('a known id takes the card\'s place, and one closed by another DM goes', () => {
    store().eventArrived({ id: 'rest', labels: [], who: null, more: 1 });
    show(true);
    expect(screen.getByRole('region')).toHaveTextContent('1 more reminder at once');
    act(() => store().eventArrived({ id: 'rest', labels: [], who: null, more: 3 }));
    expect(cards()).toHaveLength(1);
    expect(screen.getByRole('region')).toHaveTextContent('3 more reminders at once');
    act(() => store().eventClosed('rest'));
    expect(cards()).toHaveLength(0);
  });
});

describe('a light that burns down', () => {
  const low = { effect: 'Burn time', text: 'Mira: the torch goes out in 10 minutes.', characterId: 'mira', burning: { characterId: 'mira', gear: 'torch' as const, minutesLeft: 10 } };
  const out = { ...low, text: 'Mira: the torch has burned out.', burning: { ...low.burning, minutesLeft: 0 } };

  it('is one quiet card for its holder and the DM, which the end takes the place of', async () => {
    for (const isGm of [false, true]) {
      store().toldArrived(low);
      const { unmount } = show(isGm);
      expect(screen.getByRole('region')).toHaveTextContent('Mira: the torch goes out in 10 minutes.');
      act(() => { store().toldArrived(out); store().toldArrived({ ...low, text: 'Mira: the candle goes out in 10 minutes.', burning: { ...low.burning, gear: 'candle' } }); });
      expect(cards()).toHaveLength(2);
      expect(cards()[0]).toHaveTextContent('Mira: the torch has burned out.');
      for (const left of [1, 0]) { await userEvent.click(screen.getAllByRole('button', { name: 'Done' })[0]); await waitFor(() => expect(cards()).toHaveLength(left)); }
      unmount();
    }
  });
});

describe('a fall that waits for the DM', () => {
  const fall = (more: object = {}) => ({ effect: 'Falling', text: 'Wight falls 30 ft: it is prone.', tokenId: 'wight', fall: { id: 'f1', expression: '3d6', ...more } });

  it('stays until it is landed, by the app\'s dice or the total of real ones', async () => {
    store().toldArrived(fall());
    show(true);
    expect(screen.getByRole('region')).toHaveTextContent('Wight falls 30 ft: it is prone.');
    await press('Apply fall damage');
    expect(socket.fall).toHaveBeenCalledExactlyOnceWith({ fallId: 'f1' });
    await waitFor(() => expect(cards()).toHaveLength(0));
    act(() => store().toldArrived(fall({ id: 'f2' })));
    await userEvent.type(screen.getByRole('textbox'), '19');
    expect(screen.getByRole('button', { name: 'Apply fall damage' })).toBeDisabled();
    await userEvent.clear(screen.getByRole('textbox'));
    await userEvent.type(screen.getByRole('textbox'), '11{Enter}');
    expect(socket.fall).toHaveBeenLastCalledWith({ fallId: 'f2', typed: { total: 11 } });
  });

  it('asks for the total where the dice are thrown at the table, and for none where nothing is rolled', async () => {
    store().toldArrived(fall({ types: true }));
    const { unmount } = show(true);
    expect(screen.getByRole('button', { name: 'Apply fall damage' })).toBeDisabled();
    unmount();
    store().reset(true);
    store().toldArrived(fall({ expression: null }));
    show(true);
    expect(screen.queryByRole('textbox')).toBeNull();
    await press('Land it');
    expect(socket.fall).toHaveBeenLastCalledWith({ fallId: 'f1' });
  });

  it('says a refusal and stays, goes where the fall is over, can be put away, and is no player\'s', async () => {
    store().toldArrived(fall());
    const { unmount } = show(true);
    socket.fall.mockResolvedValueOnce({ ok: false, error: 'No answer from the server.' });
    await press('Apply fall damage');
    expect(cards()).toHaveLength(1);
    socket.fall.mockResolvedValueOnce({ ok: false, error: 'That fall is over' });
    await press('Apply fall damage');
    await waitFor(() => expect(cards()).toHaveLength(0));
    act(() => store().toldArrived(fall()));
    await press('Not now');
    expect(cards()).toHaveLength(0);
    unmount();
    store().toldArrived(fall());
    show(false);
    expect(cards()).toHaveLength(0);
  });
});

describe('the saves that are due', () => {
  const save = (effectId: string, over: object = {}) => ({ effectId, affliction: 'cackle-fever', name: 'Cackle Fever', ability: 'con' as const, dc: 13, count: 1, hidden: true, ...over });
  const due = (characterId: string, name: string, ...saves: ReturnType<typeof save>[]) => ({ effect: 'Save due', text: `${name}: save due against x.`, characterId, saves });
  const rows = () => [...document.querySelectorAll('[data-save-due]')].map((r) => r.textContent);

  it('stand on one card for the DM alone, a row a save, with the hidden ones marked', () => {
    store().toldArrived(due('mira', 'Mira', save('e1')));
    store().toldArrived(due('odo', 'Odo', save('e2', { affliction: 'pale-tincture', name: 'Pale Tincture', dc: 16, hidden: false, count: 2 })));
    const { unmount } = show(true);
    expect(cards()).toHaveLength(1);
    expect(screen.getByRole('region')).toHaveTextContent('3 saves against diseases and poisons are due.');
    expect(rows()[0]).toMatch(/Mira.*Cackle Fever.*Hidden from the players.*DC 13/);
    expect(rows()[1]).toMatch(/Odo.*Pale Tincture.*DC 16.*2 saves due/);
    expect(rows()[1]).not.toContain('Hidden');
    unmount();
    show(false);
    expect(document.body.textContent).not.toMatch(/Cackle|Mira|save/);
  });

  it('are rolled one by one or all at once, each save of the same by the id the one before gave', async () => {
    store().toldArrived(due('mira', 'Mira', save('e1')));
    store().toldArrived(due('odo', 'Odo', save('e2', { affliction: 'pale-tincture', name: 'Pale Tincture', count: 2 })));
    socket.advanceAffliction
      .mockResolvedValueOnce({ ok: true, recovered: true, save: { total: 15, passed: true }, text: ['Recovers from Cackle Fever'] })
      .mockResolvedValueOnce({ ok: true, recovered: false, id: 'e3', save: { total: 4, passed: false }, text: ['Failed save. It takes 3 (1d6) poison damage.'] })
      .mockResolvedValueOnce({ ok: true, recovered: false, id: 'e4', save: { total: 18, passed: true }, text: ['Successful saves: 1 of 7.'] });
    show(true);
    await press('Roll Cackle Fever of Mira');
    // What is still to roll stands first.
    expect(rows()[0]).toMatch(/Odo/);
    expect(rows()[1]).toMatch(/Rolled 15.*success.*Recovers from Cackle Fever\./);
    expect(screen.getByRole('region')).toHaveTextContent('2 saves');
    await press('Roll all');
    await waitFor(() => expect(screen.getByRole('region')).toHaveTextContent('Every save is rolled.'));
    expect(socket.advanceAffliction.mock.calls).toEqual([[{ id: 'e1' }], [{ id: 'e2' }], [{ id: 'e3' }]]);
    // What an earlier of several did is not lost: a failed one's damage is put on by hand.
    expect(rows().join()).toMatch(/It takes 3 \(1d6\) poison damage\. Successful saves: 1 of 7\./);
    await press('Done');
    expect(cards()).toHaveLength(0);
  });

  it('take the result by hand at a table with real dice, and where the server cannot roll', async () => {
    store().toldArrived(due('mira', 'Mira', save('e1')));
    const { unmount } = show(true, 'table');
    socket.advanceAffliction.mockResolvedValueOnce({ ok: true, recovered: false, id: 'e2', save: { total: null, passed: false }, text: ['Failed saves: 1.'] });
    await press('Fail, Cackle Fever of Mira');
    expect(socket.advanceAffliction).toHaveBeenLastCalledWith({ id: 'e1', result: 'failure' });
    await waitFor(() => expect(rows()[0]).toMatch(/fail.*Failed saves: 1\./));
    unmount();
    store().reset(true);
    store().toldArrived(due('odo', 'Odo', save('e5')));
    socket.advanceAffliction.mockResolvedValueOnce({ ok: false, error: 'The server cannot roll this save: roll it and send the result' });
    show(true);
    await press('Roll Cackle Fever of Odo');
    socket.advanceAffliction.mockResolvedValueOnce({ ok: true, recovered: true, text: [] });
    await press('Success, Cackle Fever of Odo');
    expect(socket.advanceAffliction).toHaveBeenLastCalledWith({ id: 'e5', result: 'success' });
  });

  it('a new night adds to what is still owed, and one rolled elsewhere is over', async () => {
    store().toldArrived(due('odo', 'Odo', save('e1')));
    store().toldArrived(due('odo', 'Odo', save('e1')));
    show(true);
    expect(rows()[0]).toContain('2 saves');
    socket.advanceAffliction.mockResolvedValueOnce({ ok: false, error: 'Effect not found' });
    await press('Roll all');
    await waitFor(() => expect(rows()[0]).toContain('Rolled elsewhere or over.'));
    expect(socket.advanceAffliction).toHaveBeenCalledTimes(1);
  });
});

describe('a lair and the legendary actions', () => {
  it('reads the actions of a text without names, and a named one with its words', () => {
    expect(lairOptions(LAIR.lairs[0].lairActions)).toEqual({ intro: ['One of these:'], options: [{ action: 'Smoke fills the hall.', title: 'Smoke fills the hall.' }, { action: 'The floor shakes.', title: 'The floor shakes.' }] });
    expect(lairOptions([{ name: 'Tremor', description: 'The floor shakes.' }]).options).toEqual([{ action: 'Tremor', title: 'Tremor', line: 'The floor shakes.' }]);
    expect(lairOptions([{ name: '', description: 'x'.repeat(300) }]).options[0].action).toHaveLength(200);
  });

  it('marks the last round\'s action, sends the picked one, and says the server\'s warning', async () => {
    store().lairArrived(LAIR, 't1');
    show(true);
    expect(screen.getByRole('radio', { name: /Smoke fills the hall\..*Last round/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use' })).toBeDisabled();
    await userEvent.click(screen.getByRole('radio', { name: /Smoke/ }));
    socket.markLairAction.mockResolvedValue({ ok: true, warning: 'It was used last round too' });
    await press('Use');
    expect(socket.markLairAction).toHaveBeenCalledExactlyOnceWith('wyrm', 'Smoke fills the hall.');
    expect(screen.getByRole('alert')).toHaveTextContent('It was used last round too.');
    expect(cards()).toHaveLength(0);
  });

  it('takes the DM\'s own words where the lair lists nothing', async () => {
    store().lairArrived({ ...LAIR, lairs: [{ ...LAIR.lairs[0], lairActions: [], usedLast: null }] }, 't1');
    show(true);
    await userEvent.type(screen.getByRole('textbox', { name: 'What the lair does' }), 'The torches go out');
    await press('Use');
    expect(socket.markLairAction).toHaveBeenCalledExactlyOnceWith('wyrm', 'The torches go out');
  });

  it('goes when the action is marked elsewhere and when the turn passes; a later round\'s card comes up though the last was let pass', async () => {
    store().lairArrived(LAIR, 't1');
    show(true);
    act(() => useGameStore.setState((s) => ({ combat: { ...s.combat, lairs: { wyrm: { used: [{ round: 2, action: 'The floor shakes.' }] } } } })));
    expect(cards()).toHaveLength(0);
    act(() => { useGameStore.setState((s) => ({ combat: { ...s.combat, lairs: { wyrm: {} } } })); store().turnIs('t1'); });
    expect(cards()).toHaveLength(1);
    await press('Let pass');
    expect(cards()).toHaveLength(0);
    act(() => store().lairArrived({ ...LAIR, round: 3 }, 't9'));
    expect(cards()).toHaveLength(1);
    act(() => store().turnIs('t10'));
    expect(cards()).toHaveLength(0);
  });

  it('says in one line who has legendary actions left, as the creature\'s state changes', async () => {
    store().legendaryArrived({ creatures: [{ tokenId: 'wyrm', mapId: 'm1', name: 'Emberwyrm', left: 3 }, { tokenId: 'vampire', mapId: 'm1', name: 'Vampire', left: 1 }] }, 't1');
    show(true);
    expect(screen.getByText('Legendary actions left: Emberwyrm 3, Vampire 1')).toBeInTheDocument();
    act(() => { store().legendaryLeft('wyrm', 2); store().legendaryLeft('vampire', 0); });
    await press('Legendary actions left: Emberwyrm 2. Close');
    expect(screen.queryByText(/Legendary/)).toBeNull();
  });
});

describe('Turn Undead', () => {
  it('has every creature checked, leaves out the ones unchecked, and goes when the server closes it', async () => {
    store().turningArrived(TURNING);
    show(true);
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes.every((b) => (b as HTMLInputElement).checked)).toBe(true);
    await userEvent.click(screen.getByRole('checkbox', { name: /Wight/ }));
    expect(screen.getByRole('region')).toHaveTextContent('1 creature to roll for.');
    await press('Roll saves');
    expect(socket.resolveTurning).toHaveBeenCalledExactlyOnceWith('u1', 'resolve', ['wight']);
    await press('Let pass');
    expect(socket.resolveTurning).toHaveBeenLastCalledWith('u1', 'skip', []);
    act(() => store().turningClosed('u1'));
    expect(cards()).toHaveLength(0);
  });

  it('with nothing to answer only names them; the cleric\'s next card takes its place', async () => {
    store().turningArrived({ ...TURNING, id: null, mode: 'manual', feature: 'Turn the Unholy' });
    show(true);
    expect(screen.getByRole('region', { name: 'Turn the Unholy' })).toHaveTextContent('Roll these saves by hand.');
    expect(screen.queryByRole('checkbox')).toBeNull();
    act(() => store().turningArrived(TURNING));
    expect(cards()).toHaveLength(1);
    act(() => { store().turningClosed('u1'); store().turningArrived({ ...TURNING, id: null, targets: [] }); });
    expect(screen.getByRole('region')).toHaveTextContent('No creature it affects is within 30 feet.');
    await press('Close');
    expect(cards()).toHaveLength(0);
  });

  it('tells a player the result by the tokens they see, with no DC and no total', async () => {
    store().turnedArrived({ mapId: 'm1', clericTokenId: 'cleric', results: [{ tokenId: 'wight', outcome: 'turned' }] });
    show(false);
    const card = screen.getByRole('region', { name: 'Turn Undead, result' });
    expect(within(card).getByText('Wight')).toBeInTheDocument();
    expect(card).toHaveTextContent('Turned');
    expect(card).not.toHaveTextContent(/DC|Rolled/);
    await press('Done');
    expect(cards()).toHaveLength(0);
  });

  it('tells the DM every save', () => {
    store().turnedArrived({ mapId: 'm1', clericTokenId: 'cleric', dc: 14, results: [{ tokenId: 'skeleton', name: 'Skeleton', outcome: 'destroyed', total: 6 }, { tokenId: 'wight', name: 'Wight', outcome: 'stands', total: 17 }] });
    show(true);
    expect(screen.getByRole('region')).toHaveTextContent(/DC 14.*Skeleton.*Rolled 6.*Destroyed.*Wight.*Rolled 17.*Stands/);
  });
});

describe('who sees what', () => {
  it('draws no DM\'s card for a player, and no player\'s prompt for the DM', () => {
    store().requestArrived(REQUEST);
    store().eventArrived({ id: 'p1', labels: ['Injury'], who: { name: 'Brann', characterId: 'brann' } });
    store().lairArrived(LAIR, 't1');
    store().legendaryArrived({ creatures: [{ tokenId: 'wyrm', mapId: 'm1', name: 'Emberwyrm', left: 3 }] }, 't1');
    store().turningArrived(TURNING);
    const { unmount } = show(false);
    expect(document.querySelectorAll('[data-table-card]')).toHaveLength(0);
    unmount();
    store().reset(true);
    store().checkAsked(PROMPT);
    show(true);
    expect(document.querySelectorAll('[data-table-card]')).toHaveLength(0);
  });
});
