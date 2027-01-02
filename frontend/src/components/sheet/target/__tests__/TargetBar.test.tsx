// Added for Mistwarden on 2026-12-25.
/** "First the attack, then the target" on the sheet's Longsword: the press, the choice in the bar, and Divine Smite asked at the hit. */
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { turnSheetKey } from '@/hooks/useSheetOf';
import { ToastProvider } from '@/contexts/ToastContext';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { useEffectsOfCharacter, useGameStore } from '@/stores/gameStore';
import { cancelTargets, chooseTargets, clearTargetResult, pressTarget, sendTargets, useTargets, type TargetChoice, type TargetNeed } from '@/stores/targetStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useAreasOnScreen } from '@/components/campaign/map/areasOnScreen';
import type { Token } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { RiderSpend } from '@/utils/sheetMechanics';
import { character, effect } from '../../__tests__/fixtures';
import { sheetCore } from '../../model/core';
import Attacks from '../../tab-sheet/Attacks';
import type { TabProps } from '../../types';
import TargetBar from '../TargetBar';
import { targetLook } from '@/components/campaign/map/layers/drawTargets';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import WholeSheet from '../../Sheet';
import { useSheetRolls } from '@/components/character-sheets/useSheetRolls';
import { askAgain } from '../hits';

const socket = vi.hoisted(() => ({
  requestCombat: vi.fn(async () => ({ ok: true, eventId: 'e1' })), answerDamage: vi.fn(async () => ({ ok: true })), askDamage: vi.fn(async (_answer: object): Promise<object> => ({ ok: true, parts: [] })), emitEffectEnd: vi.fn(), setEconomy: vi.fn(async () => ({ ok: true })), castFormOptions: vi.fn(async () => ({ ok: true, limit: { types: ['beast'], noSpeeds: [] }, options: [{ id: 'ape', name: 'Ape', challengeRating: '1/2', creatureType: 'Medium beast', speed: '30 ft.' }] })), startCastForm: vi.fn(async () => ({ ok: true })), on: vi.fn(), off: vi.fn(),
}));
const campaign = vi.hoisted(() => ({ campaign: { automation: { attackDamage: 'auto' } }, userRole: 'PLAYER', viewedMap: { id: 'm', gridSize: 50, width: 1000, height: 1000 } }));
const slots = vi.hoisted(() => ({ mode: 'auto' }));
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket, status: 'connected' }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => campaign }));
const judged = vi.hoisted(() => vi.fn<(table: { map: { tokens: readonly { id: string }[] } }, target: string) => void>());
vi.mock('../reach', async (importOriginal) => {
  const real = await importOriginal<typeof import('../reach')>();
  return { ...real, judgeTarget: (...args: Parameters<typeof real.judgeTarget>) => { judged(args[0], args[1]); return real.judgeTarget(...args); } };
});
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));

const paladin = {
  level: 5, proficiencyBonus: 3, speed: 30, stats: { strength: { score: 16 }, dexterity: { score: 12 } }, attacks: [],
  classes: [{ name: 'Paladin', level: 5 }], inventory: [{ name: 'Longsword', equipped: true }], featuresAndTraits: [{ name: 'Divine Smite', description: '', ...srdFeatureBlocks('Divine Smite') }],
  spellcasting: { ability: 'charisma', slots: { '1': { total: 4, expended: 0 } }, spells: [] },
} as unknown as FifthEditionCharacterData;
const sheet = { now: paladin };
const token = (id: string, x: number, more: object = {}) => ({ id, name: id === 'orc' ? 'Orc' : 'Aldric', position: { x, y: 2 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, conditions: [], ...more }) as unknown as Token;
const roll = { attack: vi.fn(), damage: vi.fn() };
const spent: RiderSpend[] = [];
const shifted = vi.fn(async () => true);
const cleared = vi.fn();

function Sheet({ realDice }: { realDice?: boolean }) {
  const [openRow, setOpenRow] = useState<string | null>(null);
  const riderPicks = useState({});
  const rolls = useSheetRolls(roll.attack, 'FIFTH_EDITION', 'normal', undefined, { characterId: 'c1' });
  const props = { character: character(sheet.now, { campaignId: 'k1' }), onRoll: roll.damage, realDice };
  const core = sheetCore(props, useEffectsOfCharacter('c1'));
  const live = { slotsOnCast: slots.mode, recordRiders: async (uses: RiderSpend[]) => { spent.push(...uses); return true; }, featurePools: { shift: shifted }, resetRider: cleared } as unknown as SheetLive;
  const sheetRoll = { rollAttack: roll.attack, roll: roll.damage, riderPicks, hitFor: null, critFor: null, killFor: null } as unknown as TabProps['roll'];
  return <div {...rolls.rootProps}>
    {rolls.menu}
    <Attacks data={core.data} mods={core.mods} core={core} roll={sheetRoll} live={live} props={props} openRow={{ key: openRow, toggle: (key) => setOpenRow((now) => (now === key ? null : key)) }} />
    <TargetBar props={{ ...props, live }} core={core} />
  </div>;
}
const draw = (realDice?: boolean) => {
  const client = new QueryClient();
  client.setQueryData(turnSheetKey('c1'), sheet.now);
  return render(<Sheet realDice={realDice} />, { wrapper: ({ children }) => <QueryClientProvider client={client}><ToastProvider>{children}</ToastProvider></QueryClientProvider> });
};
/** The sheet's weapons in place of the Longsword. */
const armed = (...names: string[]) => { sheet.now = { ...paladin, inventory: names.map((name) => ({ name, equipped: true })) } as unknown as FifthEditionCharacterData; };
/** What the last press sent. */
const asked = () => (socket.requestCombat.mock.lastCall as unknown as [Record<string, unknown>])[0];
const button = (name: string | RegExp) => screen.getByRole('button', { name });

const hit = (more: object = {}): CombatEventSent => ({
  id: 'e1', kind: 'attack', stage: 'rolled', groupId: null, actor: { tokenId: 'pc', mapId: 'm', name: 'Aldric' }, against: { kind: 'ac' }, round: 1, turn: null, secret: false,
  createdAt: '2026-12-25T10:00:00.000Z', weapon: { name: 'Longsword' }, roll: { rollId: 'r', total: 24, face: 14, mode: 'normal' },
  targets: [{ creature: { tokenId: 'orc', mapId: 'm', name: 'Orc' }, outcome: 'hit' }], awaitsDamage: true, damageQuestion: {}, ...more,
}) as unknown as CombatEventSent;
const arrives = (event: CombatEventSent) => act(() => useCombatEvents.setState(({ events }) => ({ events: { ...events, [event.id]: event } })));
const attackOrc = async () => { await userEvent.click(button(/^Roll Longsword: to hit/)); await act(async () => pressTarget('orc')); };
/** The row opened, and Divine Smite switched on in it. */
const smiteInRow = async () => {
  act(() => screen.getByRole('button', { name: 'Longsword' }).focus());
  await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
  await userEvent.click(screen.getByRole('switch', { name: 'Divine Smite on Longsword' }));
};
const smiteOn = () => screen.getByRole('switch', { name: 'Divine Smite on Longsword' }).getAttribute('aria-checked') === 'true';
const choose = (need: TargetNeed, more: Partial<TargetChoice> = {}) => act(() => chooseTargets({
  mapId: 'm', actorTokenId: 'pc', secret: false, source: { key: 'spell', name: 'Bless', symbol: null }, need, reachFt: null, self: true, without: null, send: async () => ({ ok: true, eventIds: ['e9'] }), ...more,
}));

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  spent.length = 0;
  sheet.now = paladin;
  useGameStore.getState().clearGameState();
  useGameStore.setState({ tokens: { pc: token('pc', 2, { characterId: 'c1' }), orc: token('orc', 3, { disposition: 'hostile' }) }, tokenOrder: ['pc', 'orc'] });
  useTargets.setState({ choice: null, marks: [], area: null, picked: null, sending: false, refusal: null, result: null, last: null, sent: {}, aside: [], drawn: null });
  useTableChrome.setState({ targetFootSlot: null });
  campaign.userRole = 'PLAYER';
  campaign.campaign.automation.attackDamage = 'auto';
  slots.mode = 'auto';
  useCombatEvents.setState({ events: {} });
});

describe('with real dice', () => {
  const SWORD = { dice: '1d8', low: 1, high: 8, flat: 3, type: 'slashing' };
  const box = (name: string | RegExp) => screen.getByRole('textbox', { name });
  /** The name pressed, then the orc: the bar asks for the d20. */
  const aimAtOrc = async () => { await userEvent.click(button('Roll Longsword: to hit +6')); await act(async () => pressTarget('orc')); };
  const typed = async (name: string | RegExp, value: string) => userEvent.type(box(name), `${value}{Enter}`);

  it('asks what the d20 shows once the target is chosen, with the bonus beside it and what comes next', async () => {
    draw(true);
    await aimAtOrc();
    expect(socket.requestCombat).not.toHaveBeenCalled();
    expect(screen.getByText('Your d20')).toBeInTheDocument();
    expect(box('Your d20, +6 is added')).toHaveFocus();
    expect(screen.getByText('Roll a d20 and type what it shows. The app adds the bonus. On a hit it asks for the damage.')).toBeInTheDocument();
    await typed(/^Your d20/, '14');
    expect(asked()).toMatchObject({ targetTokenId: 'orc', roll: { expression: '1d20+6' }, typed: [14] });
    expect(roll.attack).not.toHaveBeenCalled();
  });

  it('takes no number a d20 does not show, and says so', async () => {
    draw(true);
    await aimAtOrc();
    await typed(/^Your d20/, '21');
    expect(screen.getByRole('alert')).toHaveTextContent('A d20 shows 1 to 20.');
    expect(button('Attack')).toBeDisabled();
    expect(socket.requestCombat).not.toHaveBeenCalled();
  });

  it('asks for both faces with advantage', async () => {
    draw(true);
    await userEvent.click(button('Roll Longsword: to hit +6'));
    await userEvent.click(screen.getByRole('radio', { name: 'Advantage' }));
    await act(async () => pressTarget('orc'));
    expect(screen.getByText(/^Roll two d20s and type both\. The higher counts\./)).toBeInTheDocument();
    await userEvent.type(box('First d20'), '4');
    await typed(/^Second d20/, '17');
    expect(asked()).toMatchObject({ roll: { expression: '2d20kh1+6' }, typed: [4, 17] });
  });

  it('goes back to the choice of the target with nothing sent, and Cancel ends it', async () => {
    draw(true);
    await aimAtOrc();
    await userEvent.click(button('Back'));
    expect(screen.getByText('Choose a target on the map.')).toBeInTheDocument();
    await act(async () => pressTarget('orc'));
    await userEvent.click(button('Cancel'));
    expect(screen.queryByRole('group', { name: 'Target' })).toBeNull();
    expect(useTargets.getState()).toMatchObject({ choice: null, throwing: null, sending: false, refusal: null });
    expect(socket.requestCombat).not.toHaveBeenCalled();
  });

  it('asks for the damage by itself after a hit, one box for each part, and sends the totals', async () => {
    socket.askDamage.mockResolvedValueOnce({ ok: true, critical: true, parts: [SWORD, { dice: '2d6', low: 2, high: 12, flat: 0, type: 'fire' }] });
    sheet.now = { ...paladin, featuresAndTraits: [] } as FifthEditionCharacterData;
    draw(true);
    await aimAtOrc();
    await typed(/^Your d20/, '20');
    arrives(hit());
    await screen.findByText(/^Critical hit: the boxes already count twice the dice\./);
    expect(socket.askDamage).toHaveBeenCalledExactlyOnceWith({ eventId: 'e1', additions: [] });
    await userEvent.type(box('Your 1d8 slashing, +3 is added'), '5');
    await typed('Your 2d6 fire', '13');
    expect(screen.getByRole('alert')).toHaveTextContent('2d6 shows 2 to 12.');
    expect(socket.answerDamage).not.toHaveBeenCalled();
    await userEvent.clear(box('Your 2d6 fire'));
    await typed('Your 2d6 fire', '9');
    expect(socket.answerDamage).toHaveBeenCalledExactlyOnceWith({ eventId: 'e1', additions: [], typed: [5, 9] });
  });

  it('asks about Divine Smite first, then for its dice too', async () => {
    socket.askDamage.mockResolvedValueOnce({ ok: true, parts: [SWORD, { dice: '2d8', low: 2, high: 16, flat: 0, type: 'radiant' }] });
    draw(true);
    await aimAtOrc();
    await typed(/^Your d20/, '14');
    arrives(hit({ damageQuestion: { targetType: 'humanoid' } }));
    expect(socket.askDamage).not.toHaveBeenCalled();
    await userEvent.click(button(/^Yes, \+2d8/));
    await userEvent.type(box(/^Your 1d8/), '5');
    await typed(/^Your 2d8/, '11');
    expect(socket.answerDamage).toHaveBeenCalledWith({ eventId: 'e1', additions: [expect.objectContaining({ name: 'Divine Smite', expression: '2d8', spend: 1 })], typed: [5, 11] });
  });

  it('sends the damage at once where it has no dice', async () => {
    sheet.now = { ...paladin, featuresAndTraits: [] } as FifthEditionCharacterData;
    draw(true);
    await aimAtOrc();
    await typed(/^Your d20/, '14');
    arrives(hit());
    await act(async () => {});
    expect(socket.answerDamage).toHaveBeenCalledExactlyOnceWith({ eventId: 'e1', additions: [] });
  });

  it('with app dice nothing is asked', async () => {
    draw();
    await attackOrc();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(asked()).not.toHaveProperty('typed');
  });
});

describe('the bar at the sheet\'s foot', () => {
  it('says nothing of a creature\'s choice, and leaves it when the sheet goes', () => {
    const view = draw();
    choose({ kind: 'one' }, { actorTokenId: 'orc', source: { key: 'actions:Bite', name: 'Bite', symbol: null, sheet: 'orc' } });
    expect(screen.queryByRole('group', { name: 'Target' })).toBeNull();
    view.unmount();
    expect(useTargets.getState().choice).not.toBeNull();
  });

  // The press judges with the sheet's own senses (useWeaponAim's `attackerSheet`): without it the darkness would not blind.
  it.each([['no special sense', {}, false], ['a form with blindsight', { hp: { current: 9, maximum: 9, form: { current: 22, maximum: 22, mind: 'own', creature: { statBlock: { senses: 'blindsight 60 ft.' } } } } }, true]])(
    'attacks out of magical darkness with %s', async (_what, more, seesOut) => {
      sheet.now = { ...paladin, ...more } as FifthEditionCharacterData;
      useGameStore.setState({ tokens: { pc: token('pc', 2, { characterId: 'c1', controlledBy: 'u' }), orc: token('orc', 6, { disposition: 'hostile' }) }, tokenOrder: ['pc', 'orc'] });
      useAreasOnScreen.setState({ areas: [{ shape: 'sphere', anchorX: 125, anchorY: (1000 - 2.5) * 50, angle: 0, sizeFt: 5, widthFt: null, exact: true, element: 'none', effect: 'magicalDarkness', audience: 'ALL', kind: 'area' } as never] });
      draw();
      await userEvent.click(button(/^Roll Longsword: to hit/));
      await act(async () => pressTarget('orc'));
      // Unseen by the target either way; the target unseen too where nothing sees out, and the two cancel.
      expect(asked()).toMatchObject({ roll: { expression: expect.stringMatching(seesOut ? /^2d20kh1/ : /^1d20/) } });
      useAreasOnScreen.setState({ areas: [] });
    });

  it('takes the attack first, sends it at the pressed target, and asks for Divine Smite at the hit', async () => {
    draw();
    await userEvent.click(button(/^Roll Longsword: to hit/));
    expect(roll.attack).not.toHaveBeenCalled();
    expect(screen.getByText('Choose a target on the map.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();

    await act(async () => pressTarget('orc'));
    expect(socket.requestCombat).toHaveBeenCalledWith(expect.objectContaining({ kind: 'attack', targetTokenId: 'orc', stopAfterHit: true }), true);
    expect(spent).toEqual([]);

    arrives(hit());
    await userEvent.click(button(/^Yes, \+2d8/));
    expect(socket.answerDamage).not.toHaveBeenCalled();
    expect(screen.getByText('Is Orc undead or a fiend?')).toBeInTheDocument();
    await userEvent.click(button(/^Yes, \+1d8/));
    expect(socket.answerDamage).toHaveBeenCalledWith({
      eventId: 'e1', additions: [expect.objectContaining({ name: 'Divine Smite', expression: '3d8', type: 'radiant', versus: { types: ['undead', 'fiend'], answer: true }, spend: 1 })],
    });
    expect(spent).toEqual([]); // the server takes the slot with the damage
  });

  // A rider that needs a hurt target (Colossus Slayer): by itself where its hit points are sent, the player's switch where not.
  it.each([
    ['a hurt target', { hp: { current: 4, max: 15, temp: 0 } }, false, true], ['an unhurt one', { hp: { current: 15, max: 15, temp: 0 } }, false, false],
    ['one whose hit points are kept', { hp: null }, false, false], ['the same, with the switch on', { hp: null }, true, true],
  ])('adds a rider that needs something of the target: %s', async (_what, more, press, adds) => {
    sheet.now = { ...paladin, spellcasting: undefined, featuresAndTraits: [{ name: 'Test Slayer', description: '', rider: { dice: { count: 1, sides: 8 }, oncePer: 'turn', needs: ['hurt'] } }] } as unknown as FifthEditionCharacterData;
    useGameStore.setState({ tokens: { pc: token('pc', 2, { characterId: 'c1' }), orc: token('orc', 3, { disposition: 'hostile', ...more }) } });
    draw();
    if (press) {
      act(() => screen.getByRole('button', { name: 'Longsword' }).focus());
      await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
      await userEvent.click(screen.getByRole('switch', { name: 'Test Slayer on Longsword' }));
    }
    await attackOrc();
    expect((asked().damage as { expression: string }).expression).toBe(adds ? '1d8+3+1d8' : '1d8+3');
  });

  // Once a combat (Surprise Attack): once a turn, and only in the holder's first.
  it.each([['the first hit', [], 't1', 1, true], ['the second hit of that turn', [{ id: 'u1', name: 'Test Ambush', turn: 't1' }], 't1', 1, false], ['a later round', [], 't9', 2, false]] as const)(
    'adds a rider for a surprised target on the first turn once a combat: %s', async (_what, riderUses, turnId, round, adds) => {
      sheet.now = { ...paladin, spellcasting: undefined, riderUses, featuresAndTraits: [{ name: 'Test Ambush', description: '', rider: { dice: { count: 2, sides: 6 }, oncePer: 'turn', needs: ['surprised', 'firstTurn'] } }] } as unknown as FifthEditionCharacterData;
      const at = (tokenId: string, more: object) => ({ tokenId, mapId: 'm', name: tokenId, economy: { action: false, bonus: false, reaction: false, movementFt: 0 }, ...more });
      useGameStore.setState({ combat: { active: true, round, currentTokenId: 'pc', turnId, combatants: [at('pc', { characterId: 'c1' }), at('orc', { characterId: null, surprised: true })] } as never });
      draw();
      await attackOrc();
      expect((asked().damage as { expression: string }).expression).toBe(adds ? '1d8+3+2d6' : '1d8+3');
    });

  it('says a refusal in the server\'s words and casts anyway only when pressed again', async () => {
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'No action left', anyway: true } as never);
    draw();
    await userEvent.click(button(/^Roll Longsword: to hit/));
    await act(async () => pressTarget('orc'));
    expect(screen.getByText('No action left')).toBeInTheDocument();
    await userEvent.click(button('Cast anyway'));
    expect(socket.requestCombat).toHaveBeenLastCalledWith(expect.objectContaining({ anyway: true }), true);
  });

  it('Without target rolls as before and takes the bar away', async () => {
    draw();
    await userEvent.click(button(/^Roll Longsword: to hit/));
    await userEvent.click(button('Without target'));
    expect(roll.attack).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Choose a target on the map.')).toBeNull();
  });

  it('Shift+Enter on the name opens the details, Enter starts the attack', async () => {
    draw();
    const name = screen.getByRole('button', { name: 'Longsword' });
    act(() => name.focus());
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    expect(screen.getByRole('button', { name: 'Longsword' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Longsword' })).toHaveFocus();
    expect(useTargets.getState().choice).toBeNull();
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}{Enter}');
    expect(useTargets.getState().choice).not.toBeNull();
  });

  it('a selection made elsewhere sends nothing', async () => {
    draw();
    await userEvent.click(button(/^Roll Longsword: to hit/));
    await act(async () => useGameStore.getState().selectToken('orc'));
    expect(socket.requestCombat).not.toHaveBeenCalled();
    expect(useTargets.getState().choice).not.toBeNull();
  });

  it('Fast Hands: a flask thrown from its row\'s menu is sent as the bonus action', async () => {
    const thief = { ...paladin, classes: [{ name: 'Rogue', level: 3 }], inventory: [{ name: "Alchemist's fire (flask)", quantity: 2 }], featuresAndTraits: [{ name: 'Fast Hands', description: '', ...srdFeatureBlocks('Fast Hands') }] } as unknown as FifthEditionCharacterData;
    useGameStore.setState({ combat: { active: true, round: 1, currentTokenId: 'pc', turnId: 'r1', combatants: [{ tokenId: 'pc', mapId: 'm', name: 'Aldric', characterId: 'c1', economy: { action: false, bonus: false, reaction: false, movementFt: 0 } }] } as never });
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><ToastProvider><WholeSheet character={character(thief, { campaignId: 'k1' })} live={{ pickEquipment: vi.fn(), ammoCharges: 'auto', changeItem: vi.fn(), removeItem: vi.fn(), addItems: vi.fn(), setItemQuantity: vi.fn(), changeCoins: vi.fn() } as unknown as SheetLive} onRoll={roll.damage} /></ToastProvider></QueryClientProvider>);
    await userEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
    await userEvent.click(screen.getAllByRole('button', { name: "Alchemist's fire (flask)" })[0]);
    await userEvent.click(button("More for Alchemist's fire (flask)"));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Throw as a bonus action' }));
    await act(async () => pressTarget('orc'));
    expect(asked()).toMatchObject({ kind: 'attack', targetTokenId: 'orc', bonus: 'feature' });
  });

  const monk = (used: number, more: object = {}) => ({ ...paladin, classes: [{ name: 'Monk', level: 5 }], spellcasting: undefined, inventory: [],
    featuresAndTraits: [{ name: 'Flurry of Blows', description: '' }, { name: 'Ki', description: '', pool: { max: 5, used, recharge: 'short' } }], ...more }) as unknown as FifthEditionCharacterData;
  const inFight = (economy: object = {}, currentTokenId = 'pc') => act(() => useGameStore.setState({ combat: { active: true, round: 1, currentTokenId, turnId: 'r1',
    combatants: [{ tokenId: 'pc', mapId: 'm', name: 'Aldric', characterId: 'c1', economy: { action: true, bonus: false, reaction: false, movementFt: 0, ...economy } }] } as never }));
  const strike = async () => { await userEvent.click(button(/^Roll Flurry of Blows: to hit/)); await act(async () => pressTarget('orc')); };
  const row = () => screen.getByRole('button', { name: /^Roll Flurry of Blows: to hit/ }).closest('[data-attack-entry]')!;
  const answers = (ki: boolean) => socket.requestCombat.mockResolvedValueOnce({ ok: true, eventId: 'e1', ki } as never);

  it('Flurry of Blows: the unarmed strike as the bonus action, 1 ki where the server says one begins; none left says so', async () => {
    sheet.now = monk(0);
    inFight();
    draw();
    answers(true);
    await strike();
    expect(asked()).toMatchObject({ bonus: 'flurry', weapon: { name: 'Unarmed Strike' } });
    answers(false);
    await strike();
    expect(shifted).toHaveBeenCalledTimes(1);
    expect(shifted).toHaveBeenCalledWith(1, 'Ki', -1);
    expect(spent).toEqual([]);
    cleanup();
    vi.clearAllMocks();
    sheet.now = monk(5);
    draw();
    await strike();
    expect(socket.requestCombat).not.toHaveBeenCalled();
    expect(screen.getByText(/No ki left/)).toBeTruthy();
  });

  it('a Flurry in a fight reads the turn the server sends: the second strike is free, a third says Used, off the turn it is refused', async () => {
    sheet.now = monk(5);
    inFight({ bonus: true, flurry: ['e0'] });
    draw();
    expect(row()).toHaveTextContent('Second strike');
    answers(false);
    await strike();
    expect(socket.requestCombat).toHaveBeenCalled();
    expect(shifted).not.toHaveBeenCalled();
    vi.clearAllMocks();
    sheet.now = monk(0);
    inFight({ bonus: true, flurry: ['e0', 'e1'] });
    expect(row()).toHaveTextContent('Used');
    await strike();
    expect(screen.getByText('Used.')).toBeTruthy();
    act(() => cancelTargets());
    inFight({}, 'orc');
    await strike();
    expect(screen.getByText('Not your turn.')).toBeTruthy();
    expect(socket.requestCombat).not.toHaveBeenCalled();
  });

  it('a feature that adds strikes to a Flurry lets a third be made, for no ki; one the server refuses is said, and a last says Used', async () => {
    const more = monk(1);
    sheet.now = { ...more, featuresAndTraits: [...more.featuresAndTraits!, { name: 'Test Extra', description: '', effects: [{ name: 'Test Extra', source: { kind: 'feature', name: 'Test Extra' }, modifiers: [{ kind: 'extraAttack', after: 'flurry', attacks: 1 }] }] }] } as unknown as FifthEditionCharacterData;
    const two = [{ id: 'e0', took: 'bonus' }, { id: 'e1', took: 'bonus' }];
    inFight({ bonus: true, flurry: ['e0', 'e1'], counted: two });
    draw();
    expect(row()).toHaveTextContent('Extra strike');
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'The bonus action is used' } as never);
    await strike();
    expect(await screen.findByText(/The bonus action is used/)).toBeTruthy();
    act(() => cancelTargets());
    answers(false);
    await strike();
    expect(asked()).toMatchObject({ bonus: 'flurry', targetTokenId: 'orc' });
    expect(shifted).not.toHaveBeenCalled();
    inFight({ bonus: true, flurry: ['e0', 'e1'], counted: [...two, { id: 'e2', took: 'bonus', extra: 'Test Extra' }] });
    expect(row()).toHaveTextContent('Used');
  });

  it('outside a fight the sheet keeps which strike is next, over closing it', async () => {
    sheet.now = monk(0);
    const view = draw();
    await strike();
    expect(shifted).toHaveBeenCalledTimes(1);
    expect(spent).toEqual([expect.objectContaining({ name: 'Flurry of Blows' })]);
    view.unmount();
    sheet.now = monk(1, { riderUses: spent });
    draw();
    expect(row()).toHaveTextContent('Second strike');
    await strike();
    expect(shifted).toHaveBeenCalledTimes(1);
    expect(cleared).toHaveBeenCalledWith('Flurry of Blows', null);
  });

  it('a Flurry with damage rolled by hand: the to-hit is the strike, ki and bonus action are spent', async () => {
    campaign.campaign.automation.attackDamage = 'manual';
    sheet.now = monk(0);
    inFight();
    draw();
    await userEvent.click(button(/^Roll Flurry of Blows: to hit/));
    expect(roll.attack).toHaveBeenCalledTimes(1);
    expect(shifted).toHaveBeenCalledWith(1, 'Ki', -1);
    expect(spent).toEqual([expect.objectContaining({ name: 'Flurry of Blows', turn: 'r1' })]);
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'pc', patch: { bonus: true } });
    campaign.campaign.automation.attackDamage = 'auto';
  });

  it('a Flurry with real dice is taken with Use where nothing goes to the server', async () => {
    campaign.campaign.automation.attackDamage = 'manual';
    sheet.now = monk(0);
    inFight();
    draw(true);
    await userEvent.click(button('Use Flurry of Blows'));
    expect(shifted).toHaveBeenCalledWith(1, 'Ki', -1);
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'pc', patch: { bonus: true } });
    expect(socket.requestCombat).not.toHaveBeenCalled();
  });

  it('a double tap on Use before the sheet has saved spends one strike and 1 ki', async () => {
    campaign.campaign.automation.attackDamage = 'manual';
    sheet.now = monk(0);
    inFight();
    draw(true);
    shifted.mockReturnValueOnce(new Promise<boolean>(() => {}));
    await userEvent.dblClick(button('Use Flurry of Blows'));
    expect(shifted).toHaveBeenCalledTimes(1);
    expect(spent).toHaveLength(1);
  });

  it('a to-hit rolled from the die\'s menu is the strike too, and is not rolled where it is refused', async () => {
    campaign.campaign.automation.attackDamage = 'manual';
    sheet.now = monk(0);
    inFight();
    draw();
    const fromMenu = async () => {
      fireEvent.contextMenu(button(/^Roll Flurry of Blows: to hit/));
      await userEvent.click(screen.getByRole('radio', { name: 'Advantage' }));
      await userEvent.click(button(/^Roll 1d20 .* with advantage$/));
    };
    await fromMenu();
    expect(roll.attack).toHaveBeenCalledTimes(1);
    expect(shifted).toHaveBeenCalledWith(1, 'Ki', -1);
    expect(spent).toHaveLength(1);
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'pc', patch: { bonus: true } });
    inFight({}, 'orc');
    await fromMenu();
    expect(roll.attack).toHaveBeenCalledTimes(1);
    expect(spent).toHaveLength(1);
    expect(screen.getByText('Not your turn.')).toBeInTheDocument();
  });

  it('a to-hit from the die\'s menu at a chosen target spends the Flurry\'s ki like the row does, without one nothing', async () => {
    sheet.now = monk(0);
    inFight();
    draw();
    const fromMenu = async () => {
      fireEvent.contextMenu(button(/^Roll Flurry of Blows: to hit/));
      await userEvent.click(button(/^Roll 1d20 /));
    };
    await fromMenu();
    expect(shifted).not.toHaveBeenCalled();
    await act(async () => useGameStore.getState().selectToken('orc'));
    await fromMenu();
    expect(shifted).toHaveBeenCalledWith(1, 'Ki', -1);
    expect(spent).toEqual([expect.objectContaining({ name: 'Flurry of Blows', turn: 'r1' })]);
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'pc', patch: { bonus: true } });
    await act(async () => useGameStore.getState().selectToken(null));
  });

  it.each([['real dice', true], ['damage by hand', false]])('Flurry is off when the bonus action went to something else (%s)', async (_, realDice) => {
    campaign.campaign.automation.attackDamage = 'manual';
    sheet.now = monk(0);
    inFight({ bonus: true });
    draw(realDice);
    await userEvent.click(button(realDice ? 'Use Flurry of Blows' : /^Roll Flurry of Blows: to hit/));
    expect(screen.getByText('Used.')).toBeInTheDocument();
    expect(shifted).not.toHaveBeenCalled();
    expect(roll.attack).not.toHaveBeenCalled();
  });

  it('an off-hand weapon goes as the bonus action, the main one as the action\'s', async () => {
    armed('Shortsword', 'Scimitar');
    draw();
    await userEvent.click(button(/^Roll Scimitar \(Off-hand\): to hit/));
    await act(async () => pressTarget('orc'));
    expect(asked().bonus).toBe('offHand');
    arrives(hit());
    await userEvent.click(button(/^Roll Shortsword: to hit/));
    await act(async () => pressTarget('orc'));
    expect(asked().bonus).toBeUndefined();
  });

  it('only the pressed target is judged, among the creatures drawn for the viewer', async () => {
    useGameStore.setState(({ tokens }) => ({ tokens: { ...tokens, lurker: token('lurker', 1, { disposition: 'hostile' }) }, tokenOrder: ['pc', 'orc', 'lurker'] }));
    useTargets.setState({ drawn: new Set(['pc', 'orc']) });
    draw();
    await userEvent.click(button(/^Roll Longsword: to hit/));
    await act(async () => pressTarget('lurker'));
    expect(judged).not.toHaveBeenCalled();
    await act(async () => pressTarget('orc'));
    expect(judged).toHaveBeenCalled();
    for (const [table, target] of judged.mock.calls) expect([target, table.map.tokens.map((t) => t.id)]).toEqual(['orc', ['pc', 'orc']]);
  });

  it('several: the primary button counts them and is off at none', async () => {
    draw();
    const send = vi.fn(async () => ({ ok: true as const, eventIds: ['e9'] }));
    choose({ kind: 'several', max: 3 }, { send });
    expect(screen.getByText('Choose up to 3 targets on the map.')).toBeInTheDocument();
    expect(button('Cast on 0')).toBeDisabled();
    expect(screen.queryByRole('radio')).toBeNull();
    act(() => { pressTarget('orc'); pressTarget('pc'); });
    await userEvent.click(button('Cast on 2'));
    expect(send).toHaveBeenCalledWith(['orc', 'pc'], undefined, {});
  });

  it('nothing to choose, refused: the button tries again and counts no targets', async () => {
    draw();
    const send = vi.fn(async () => ({ ok: false as const, error: 'Misty Step is not prepared' }));
    choose({ kind: 'several', min: 0, max: 0 }, { send });
    await act(async () => { await sendTargets(); });
    expect(screen.getByText('Misty Step is not prepared')).toBeInTheDocument();
    await userEvent.click(button('Try again'));
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('rays: named one by one, taken back in the bar, sent once all are', async () => {
    draw();
    const send = vi.fn(async () => ({ ok: true as const, eventIds: ['e9'] }));
    choose({ kind: 'rays', count: 3 }, { send });
    act(() => { pressTarget('orc'); pressTarget('orc'); });
    expect(button('Cast 2 of 3')).toBeDisabled();
    await userEvent.click(button('Take back a ray from Orc'));
    expect(button('Cast 1 of 3')).toBeDisabled();
    act(() => { pressTarget('orc'); pressTarget('pc'); });
    await userEvent.click(button('Cast 3 of 3'));
    expect(send).toHaveBeenCalledWith(['orc', 'orc', 'pc'], undefined, {});
  });

  it('an area says so and has no button to send', () => {
    draw();
    choose({ kind: 'area', area: { shape: 'sphere', sizeFt: 20 } } as TargetNeed, { without: () => undefined });
    expect(screen.getByText('Place the area on the map.')).toBeInTheDocument();
    expect(button('Without target')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Cast/ })).toBeNull();
  });

  it('stands in the table\'s place for it while the sheet is folded, and only there', async () => {
    const slot = document.body.appendChild(document.createElement('div'));
    draw();
    act(() => useTableChrome.setState({ targetFootSlot: slot }));
    await userEvent.click(button(/^Roll Longsword: to hit/));
    expect(document.querySelectorAll('[data-target-bar]')).toHaveLength(1);
    expect(slot.querySelector('[data-target-bar]')).not.toBeNull();
    act(() => useTableChrome.setState({ targetFootSlot: null }));
    expect(document.querySelectorAll('[data-target-bar]')).toHaveLength(1);
    expect(slot).toBeEmptyDOMElement();
    slot.remove();
  });
});

describe('the form a cast leaves to choose', () => {
  const cast = (more: object = {}) => hit({
    kind: 'cast', stage: 'applied', awaitsDamage: undefined, damageQuestion: undefined, weapon: undefined, roll: undefined, against: { kind: 'dc', dc: 15, ability: 'wisdom' },
    spell: { name: 'Polymorph', slotLevel: 4 }, targets: [{ creature: { tokenId: 'orc', mapId: 'm', name: 'Orc' }, outcome: 'fail' }], ...more,
  });

  it('comes up by itself once the DM applied the cast, takes the pick, and says no limit the server left out', async () => {
    draw();
    act(() => useTargets.setState({ result: { source: { key: 's', name: 'Polymorph', symbol: null, sheet: 'c1' }, actorTokenId: 'pc', targets: [], eventIds: ['e1'] } }));
    arrives(cast({ stage: 'resolved' }));
    expect(screen.getByRole('status')).toHaveTextContent('The DM applies the result, then you choose the beast.');
    expect(screen.queryByRole('button', { name: 'Choose a beast' })).toBeNull();
    // The bar was put away in between, as by a reload.
    act(() => useTargets.setState({ result: null, sent: {}, aside: [] }));
    arrives(cast({ awaitsForm: ['orc'] }));
    await userEvent.click(button('Choose a beast'));
    expect(await screen.findByRole('dialog', { name: /Polymorph/ })).toHaveTextContent('Orc');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('CR 5');
    await act(() => new Promise((done) => setTimeout(done, 450)));
    await userEvent.click(button(/Ape/));
    expect(socket.castFormOptions).toHaveBeenCalledWith({ eventId: 'e1', tokenId: 'orc' });
    expect(socket.startCastForm).toHaveBeenCalledWith({ eventId: 'e1', tokenId: 'orc' }, 'ape');
    arrives(cast());
    expect(screen.queryByRole('button', { name: 'Choose a beast' })).toBeNull();
  });

  it('goes through several creatures one after the other, and says a refusal', async () => {
    draw();
    socket.startCastForm.mockResolvedValueOnce({ ok: false, error: 'The spell has ended' } as never);
    arrives(cast({ spell: { name: 'True Polymorph', slotLevel: 9 }, awaitsForm: ['orc', 'pc'] }));
    expect(screen.getByRole('status')).toHaveTextContent('Choose a creature for Orc, then for Aldric.');
    await userEvent.click(button('Choose a creature'));
    await screen.findByRole('dialog');
    await act(() => new Promise((done) => setTimeout(done, 450)));
    await userEvent.click(button(/Ape/));
    expect(await screen.findByText('The spell has ended.')).toBeInTheDocument();
  });

  it('gives each creature that waits its own row with its ring, the button under the one in question', async () => {
    draw();
    const targets = ['pc', 'orc', 'wolf'].map((tokenId) => ({ creature: { tokenId, mapId: 'm', name: { pc: 'Aldric', orc: 'Orc', wolf: 'Wolf' }[tokenId] } }));
    const animal = (awaitsForm: string[]) => cast({ kind: 'effect', against: null, spell: { name: 'Animal Shapes', slotLevel: 8 }, targets, awaitsForm });
    const order = () => screen.getByRole('status').textContent!.replace(/Animal Shapes/g, '');
    arrives(animal(['orc', 'pc']));
    // The head names the spell and holds the one Close, for the whole question: no row has one of its own.
    const bar = screen.getByRole('status');
    expect(within(bar).getAllByRole('button', { name: 'Close' })).toHaveLength(1);
    expect(within(bar).getByRole('group', { name: 'Results' })).not.toContainElement(button('Close'));
    expect(within(bar).getAllByText('Animal Shapes')).toHaveLength(1);
    await userEvent.hover(button('Close'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Close. Choose the beast later from the log.');
    // The wolf has its form already.
    // The order stands under the head, before the rows.
    expect(order()).toMatch(/^Choose a beast for Orc, then for Aldric\..*Orc.*Choose a beast.*Aldric/);
    expect(order()).not.toContain('Wolf');
    arrives(animal(['orc', 'pc', 'wolf']));
    expect(order()).toContain('Choose a beast for Orc, then for 2 more.');
    arrives(animal(['pc']));
    expect(order()).toMatch(/Aldric.*Choose a beast/);
    expect(order()).not.toMatch(/Orc|for Aldric/);
  });

  it.each([['Polymorph', 'beast'], ['Animal Shapes', 'beast'], ['True Polymorph', 'creature'], ['Shapechange', 'creature']])('%s lets you choose a %s', (name, word) => {
    draw();
    arrives(cast({ spell: { name, slotLevel: 9 }, awaitsForm: ['orc'] }));
    expect(button(`Choose a ${word}`)).toBeEnabled();
    // Put away and brought back by the next action's bar: the strip names the same thing, never a form.
    act(() => useTargets.setState({ result: null }));
    choose({ kind: 'one' });
    const strip = document.querySelector('[data-target-bar]')!.textContent;
    expect(strip).toContain(`${name}: ${word} not chosen yet.`);
    expect(strip).not.toMatch(/\bform\b/i);
  });
});

describe('the result after a cast on several targets', () => {
  const on = (name: string, more: object = {}) => ({ creature: { tokenId: name, mapId: 'm', name }, ...more });
  const resulted = (event: object) => {
    draw();
    choose({ kind: 'one' });
    useTargets.setState({ choice: null, result: { source: { key: 'spell', name: 'Bless', symbol: null }, actorTokenId: 'pc', targets: [], eventIds: ['e9'] } });
    arrives(hit({ id: 'e9', stage: 'resolved', awaitsDamage: undefined, damageQuestion: undefined, weapon: undefined, roll: undefined, against: null, spell: { name: 'Bless', slotLevel: 1 }, ...event }));
    return screen.getByRole('status');
  };

  it('names all of them in one strip, with no die column where nothing was rolled', () => {
    const strip = resulted({ kind: 'cast', targets: [on('Orc'), on('Wolf'), on('Bren')] });
    expect(strip).toHaveTextContent('Orc, Wolf, Bren');
    expect(within(strip).getAllByRole('button', { name: 'Close' })).toHaveLength(1);
    expect(strip.querySelector('.min-w-18')).toBeNull();
  });

  it('keeps a natural 1 on one line: the word does not wrap, and its column takes the width', () => {
    const strip = resulted({ kind: 'attack', spell: undefined, weapon: { name: 'Shortbow' }, roll: { rollId: 'r', total: 5, face: 1, mode: 'disadvantage' }, against: { kind: 'ac' }, targets: [{ creature: { tokenId: 'orc', mapId: 'm', name: 'Orc' }, outcome: 'miss' }] });
    const word = within(strip).getByText('Natural 1');
    expect(word.parentElement).toHaveClass('whitespace-nowrap');
    expect(word.closest('.min-w-18')).not.toBeNull();
  });

  it('gives their count where the names do not fit', () => {
    const tall = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(72);
    expect(resulted({ kind: 'cast', targets: [on('Orc'), on('Wolf'), on('Bren')] })).toHaveTextContent('3 targets');
    tall.mockRestore();
  });

  it('counts the targets by the rows, not by the commas in their names', () => {
    const tall = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(72);
    expect(resulted({ kind: 'cast', targets: [on('Orc, the Loud'), on('Wolf')] })).toHaveTextContent('2 targets');
    tall.mockRestore();
  });

  it('scrolls a line per target inside a height limit, under one Close', () => {
    const targets = Array.from({ length: 10 }, (_, i) => on(`Orc ${i + 1}`, { outcome: 'fail' }));
    const strip = resulted({ kind: 'save', against: { kind: 'dc', dc: 13, abilities: ['dex'] }, targets });
    const list = within(strip).getByRole('group', { name: 'Results' });
    expect(list).toHaveClass('max-h-44', 'overflow-y-auto');
    expect(list).toHaveTextContent(/Orc 1\D.*Orc 10/);
    const close = within(strip).getAllByRole('button', { name: 'Close' });
    expect(close).toHaveLength(1);
    expect(list).not.toContainElement(close[0]);
  });

  it('gives each its own strip where each has its own roll or outcome', () => {
    const strip = resulted({ kind: 'save', against: { kind: 'dc', dc: 13, abilities: ['cha'] }, targets: [on('Orc', { outcome: 'fail' }), on('Wolf', { outcome: 'success' })] });
    expect(strip).toHaveTextContent(/Orc.*Fail.*Wolf.*Success/);
  });
});

describe('what a hit may use, and only a hit', () => {
  it('a smite switched on in the row costs nothing before the d20 or on a miss, and stays on', async () => {
    draw();
    await smiteInRow();
    await attackOrc();
    expect(socket.requestCombat).toHaveBeenCalledWith(expect.objectContaining({ stopAfterHit: true }), true);
    expect(socket.requestCombat).not.toHaveBeenCalledWith(expect.objectContaining({ additions: expect.arrayContaining([expect.objectContaining({ name: 'Divine Smite' })]) }), true);
    arrives(hit({ stage: 'resolved', awaitsDamage: undefined, damageQuestion: undefined, targets: [{ creature: { tokenId: 'orc', mapId: 'm', name: 'Orc' }, outcome: 'miss' }] }));
    expect(spent).toEqual([]);
    expect(smiteOn()).toBe(true);
  });

  // The last slot taken off by hand ("Keep slot" too): the hit still asks for the kind, and only for the kind.
  const lastSlot = (expended: number) => ({ ...paladin, spellcasting: { ...paladin.spellcasting!, slots: { '1': { total: 4, expended } } as never } });
  /** Smite on with a slot left, that slot then marked off on the sheet. */
  const smiteThenNoSlot = async (mode = 'manual') => {
    slots.mode = mode;
    sheet.now = lastSlot(3);
    const view = draw();
    await smiteInRow();
    if (mode === 'suggest') await userEvent.click(button(/Keep slot/));
    sheet.now = lastSlot(4);
    view.rerender(<Sheet />);
  };
  const smiteSent = (expression: string, answer: boolean) => ({ eventId: 'e1', additions: [{ name: 'Divine Smite', expression, type: 'radiant', versus: { types: ['undead', 'fiend'], answer } }] });

  it.each([
    ['manual', 'No', '2d8', false],
    ['manual', /^Yes, \+1d8/, '3d8', true],
    ['suggest', 'No', '2d8', false],
    ['suggest', /^Yes, \+1d8/, '3d8', true],
  ])('no slot left (%s): the kind is asked once at the hit, no level, nothing spent (%s)', async (mode, press, dice, answer) => {
    await smiteThenNoSlot(mode);
    await attackOrc();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(socket.requestCombat).toHaveBeenCalledWith(expect.objectContaining({ stopAfterHit: true, damage: expect.objectContaining({ expression: '1d8+3' }) }), true);
    arrives(hit());
    expect(screen.getByText('Is Orc undead or a fiend?')).toBeInTheDocument();
    expect(screen.queryByText(/level slot/)).toBeNull();
    await userEvent.click(button(press));
    expect(socket.answerDamage).toHaveBeenCalledTimes(1);
    expect(socket.answerDamage).toHaveBeenCalledWith(smiteSent(dice, answer));
    expect(spent).toEqual([]);
    expect(smiteOn()).toBe(false);
  });

  it('switched on with every slot already marked off: asked at the hit, not at the switch', async () => {
    slots.mode = 'manual';
    sheet.now = lastSlot(4);
    draw();
    await smiteInRow();
    expect(screen.queryByRole('dialog')).toBeNull();
    await attackOrc();
    arrives(hit());
    await userEvent.click(button(/^Yes, \+1d8/));
    expect(socket.answerDamage).toHaveBeenCalledWith(smiteSent('3d8', true));
  });

  it('switched on while the target is chosen, every slot marked off: still asked at the hit', async () => {
    slots.mode = 'manual';
    sheet.now = lastSlot(4);
    draw();
    await userEvent.click(button(/^Roll Longsword: to hit/));
    await smiteInRow();
    await act(async () => pressTarget('orc'));
    arrives(hit());
    await userEvent.click(button(/^Yes, \+1d8/));
    expect(socket.answerDamage).toHaveBeenCalledWith(smiteSent('3d8', true));
  });

  // Spent by the switch with real dice, then "Roll real dice" off in the same turn: the slot is gone, so the dice come with it.
  it.each([['a slot left', 1], ['the last one', 3]])('a smite whose slot is already spent goes with the attack and takes no second slot (%s)', async (_, expended) => {
    sheet.now = lastSlot(expended);
    const view = draw();
    view.rerender(<Sheet realDice />);
    await userEvent.click(screen.getByRole('switch', { name: 'Divine Smite on Longsword' }));
    sheet.now = { ...lastSlot(expended + 1), riderUses: [{ id: spent[0].id, name: 'Divine Smite' }] } as FifthEditionCharacterData;
    view.rerender(<Sheet />);
    spent.length = 0;
    await attackOrc();
    arrives(hit());
    await userEvent.click(button('No'));
    expect(socket.answerDamage).toHaveBeenCalledWith(smiteSent('2d8', false));
    expect(spent).toEqual([]);
  });

  it('no slot left, a kind the server says: the die without a question', async () => {
    await smiteThenNoSlot();
    await attackOrc();
    arrives(hit({ damageQuestion: { targetType: 'undead' } }));
    expect(screen.queryByText(/undead or a fiend/)).toBeNull();
    await userEvent.click(button('Roll damage'));
    expect(socket.answerDamage).toHaveBeenCalledWith(smiteSent('3d8', true));
  });

  it('no slot left, a kind the viewer sees: the die goes with the attack', async () => {
    campaign.userRole = 'GM';
    useGameStore.setState({ tokens: { pc: token('pc', 2, { characterId: 'c1' }), orc: token('orc', 3, { disposition: 'hostile', statBlock: { creatureType: 'Medium undead' } }) } });
    await smiteThenNoSlot();
    await attackOrc();
    expect(asked()).toMatchObject({ damage: { expression: '1d8+3+3d8' } });
    expect(asked()).not.toHaveProperty('stopAfterHit', true);
  });

  it('no slot left: a miss asks nothing, the next attack is asked afresh', async () => {
    await smiteThenNoSlot();
    await attackOrc();
    arrives(hit({ stage: 'resolved', awaitsDamage: undefined, damageQuestion: undefined, targets: [{ creature: { tokenId: 'orc', mapId: 'm', name: 'Orc' }, outcome: 'miss' }] }));
    expect(screen.queryByText(/undead or a fiend/)).toBeNull();
    expect(smiteOn()).toBe(true);
    socket.requestCombat.mockResolvedValueOnce({ ok: true, eventId: 'e2' });
    await attackOrc();
    arrives(hit({ id: 'e2' }));
    expect(screen.getByText('Is Orc undead or a fiend?')).toBeInTheDocument();
  });

  it('no slot left: a covered creature changes nothing, an NPC with a sheet is asked about', async () => {
    useGameStore.setState({ tokens: { pc: token('pc', 2, { characterId: 'c1' }), orc: token('orc', 3, { characterId: 'npc' }), lurker: token('lurker', 1) }, tokenOrder: ['pc', 'orc', 'lurker'] });
    useTargets.setState({ drawn: new Set(['pc', 'orc']) });
    await smiteThenNoSlot();
    await userEvent.click(button(/^Roll Longsword: to hit/));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useTargets.getState().choice).not.toBeNull();
    await act(async () => pressTarget('orc'));
    arrives(hit());
    expect(screen.getByText('Is Orc undead or a fiend?')).toBeInTheDocument();
  });

  it('switching it on asks nothing about undead while a target can still be chosen', async () => {
    draw();
    await smiteInRow();
    expect(smiteOn()).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    sheet.now = { ...paladin, spellcasting: { ...paladin.spellcasting!, slots: { '1': { total: 4, expended: 0 }, '2': { total: 2, expended: 0 } } as never } };
    draw();
    await smiteInRow();
    expect(screen.getByRole('dialog', { name: 'Divine Smite' })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Undead or fiend' })).toBeNull();
  });

  it.each([
    ['No', 'No', '1d8+3+2d8'],
    ['Yes', 'Yes, +1d8', '1d8+3+3d8'],
  ])('Without target: the kind is asked at the damage roll, one roll and one slot: %s', async (_, answer, dice) => {
    draw();
    await smiteInRow();
    await userEvent.click(button(/^Roll Longsword: to hit/));
    await userEvent.click(button('Without target'));
    await userEvent.click(button(/^Roll Longsword: damage/));
    expect(roll.damage).not.toHaveBeenCalled();
    expect(spent).toEqual([]);
    await userEvent.click(button(answer));
    expect(roll.damage).toHaveBeenCalledTimes(1);
    expect(roll.damage.mock.lastCall![0]).toBe(dice);
    expect(spent).toEqual([expect.objectContaining({ name: 'Divine Smite', spend: 1 })]);
    expect(smiteOn()).toBe(false);
  });

  it('a refusal costs nothing', async () => {
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'Total cover' } as never);
    draw();
    await smiteInRow();
    await attackOrc();
    expect(spent).toEqual([]);
    expect(smiteOn()).toBe(true);
  });

  it.each([
    ['No', /^No$/, []],
    ['Yes', /^Yes, \+2d8/, [1]],
  ])('a smite of the row goes off once the damage is rolled: %s', async (_, answer, levels) => {
    draw();
    await smiteInRow();
    await attackOrc();
    arrives(hit({ damageQuestion: { targetType: 'humanoid' } }));
    await userEvent.click(button(answer));
    expect(socket.answerDamage).toHaveBeenCalledTimes(1);
    expect((socket.answerDamage.mock.lastCall as unknown as [{ additions: { spend?: number }[] }])[0].additions.flatMap((x) => x.spend ?? [])).toEqual(levels);
    expect(spent).toEqual([]);
    expect(smiteOn()).toBe(false);
  });

  it('an answer that is refused keeps the question and the switch', async () => {
    socket.answerDamage.mockResolvedValueOnce({ ok: false, error: 'Too late' } as never);
    draw();
    await smiteInRow();
    await attackOrc();
    arrives(hit({ damageQuestion: { targetType: 'humanoid' } }));
    await userEvent.click(button(/^Yes, \+2d8/));
    expect(spent).toEqual([]);
    expect(smiteOn()).toBe(true);
    expect(button('No')).toBeEnabled();
  });

  it('with slots by hand the smite is rolled and no slot taken', async () => {
    slots.mode = 'manual';
    draw();
    await attackOrc();
    arrives(hit({ damageQuestion: { targetType: 'humanoid' } }));
    expect(screen.getByText('1st level slot, taken off by hand')).toBeInTheDocument();
    await userEvent.click(button(/^Yes, \+2d8/));
    expect(socket.answerDamage).toHaveBeenCalledWith(expect.objectContaining({ additions: [expect.objectContaining({ name: 'Divine Smite' })] }));
    expect(spent).toEqual([]);
  });

  it('a hit put away comes back when the bar opens next, and with it its question', async () => {
    draw();
    await attackOrc();
    arrives(hit());
    await userEvent.click(button('Close'));
    expect(document.querySelector('[data-target-bar]')).toBeNull();

    await userEvent.click(button(/^Roll Longsword: to hit/));
    expect(screen.getByText('Longsword: damage not rolled yet.')).toBeInTheDocument();
    act(() => cancelTargets());
    expect(button(/^Yes, \+2d8/)).toBeInTheDocument();
  });

  it('neither the end of the turn nor a new sheet loses an open hit', async () => {
    const first = draw();
    await attackOrc();
    arrives(hit());
    act(() => clearTargetResult());
    expect(button('No')).toBeInTheDocument();
    first.unmount();
    expect(useTargets.getState().result).toBeNull();
    draw();
    expect(button('No')).toBeInTheDocument();
  });

  it('a hit of another character is not asked for on this sheet, so none of its slots go', () => {
    draw();
    const other = hit({ actor: { tokenId: 'pc2', mapId: 'm', name: 'Brannoc' } });
    arrives(other);
    act(() => askAgain(other, 'c2'));
    expect(useTargets.getState().result?.source.sheet).toBe('c2');
    expect(screen.queryByRole('button', { name: /^Yes|^No$|Roll damage/ })).toBeNull();
    expect(spent).toEqual([]);
  });

  it('after a reload a player is asked for their own token\'s hit, the DM is not', () => {
    arrives(hit());
    draw();
    expect(button('No')).toBeInTheDocument();
    cleanup();
    useTargets.setState({ sent: {} });
    campaign.userRole = 'GM';
    draw();
    expect(screen.queryByRole('button', { name: 'No' })).toBeNull();
  });

  it('a second press while the first is on its way sends nothing more, and the first result is not lost', async () => {
    let answer = (_: { ok: true; eventId: string }) => undefined as void;
    socket.requestCombat.mockReturnValueOnce(new Promise((r) => { answer = r; }) as never);
    draw();
    await attackOrc();
    await act(async () => pressTarget('orc'));
    expect(socket.requestCombat).toHaveBeenCalledTimes(1);
    // Another action while it is on its way.
    choose({ kind: 'several', max: 3 });
    await act(async () => answer({ ok: true, eventId: 'e1' }));
    arrives(hit());
    expect(screen.getByText('Longsword: damage not rolled yet.')).toBeInTheDocument();
    await userEvent.click(button('Damage'));
    expect(button('No')).toBeInTheDocument();
  });
});

describe('the row a lasting spell gives (Spiritual Weapon, on a later turn)', () => {
  const cleric = () => ({
    ...paladin, stats: { wisdom: { score: 16 } }, classes: [{ name: 'Cleric', level: 5 }], inventory: [], featuresAndTraits: [],
    spellcasting: { ability: 'wisdom', slots: {}, spells: [] },
  }) as unknown as FifthEditionCharacterData;
  /** The effect row the cast left on the caster. */
  const running = () => useGameStore.setState({ effects: [effect('Spiritual Weapon', { effect: srdSpellEffect('Spiritual Weapon')! })] });
  const press = async () => {
    running();
    draw();
    await userEvent.click(button(/^Roll Spiritual Weapon: to hit/));
  };
  const look = () => {
    const { choice, marks } = useTargets.getState();
    const { tokens } = useGameStore.getState();
    return targetLook(choice, marks, Object.values(tokens), tokens.pc, campaign.viewedMap as never)!.marks;
  };
  /** The caster at x 2, the orc far off at x 12. */
  const apart = (...more: Token[]) => useGameStore.setState({
    tokens: Object.fromEntries([token('pc', 2, { characterId: 'c1' }), token('orc', 12, { disposition: 'hostile' }), ...more].map((t) => [t.id, t])),
    tokenOrder: ['pc', 'orc', ...more.map((t) => t.id)],
  });
  const weapon = token('sw', 11, { name: 'Spiritual Weapon' });

  it('is a spell attack at the chosen target: no weapon, no action of an Attack action', async () => {
    sheet.now = cleric();
    await press();
    await act(async () => pressTarget('orc'));
    const request = asked();
    expect(request).toMatchObject({
      kind: 'attack', targetTokenId: 'orc', spell: { name: 'Spiritual Weapon' }, goesOn: { slot: 'action' },
      roll: { expression: '1d20+6' }, damage: { expression: '1d8+3', parts: [{ expression: '1d8+3', type: 'force' }] },
    });
    for (const key of ['weapon', 'weaponAttack', 'traits', 'bonus', 'stopAfterHit']) expect(request).not.toHaveProperty(key);
    expect(request.damage).not.toHaveProperty('weapon');
  });

  it('judges no reach where the weapon is nowhere on the map', async () => {
    sheet.now = cleric();
    apart();
    await press();
    expect(useTargets.getState().choice!.reachFt).toBeNull();
    expect(look().get('orc')).toBe('can');
  });

  it.each([['token', () => apart(weapon)], ['area', () => {
    apart();
    useAreasOnScreen.setState({ areas: [{ shape: 'cube', anchorX: 11.5 * 50, anchorY: (1000 - 2.5) * 50, sizeFt: 5, label: 'Spiritual Weapon' } as never] });
  }]])('measures its reach from the weapon\'s %s', async (_what, put) => {
    sheet.now = cleric();
    put();
    await press();
    expect(useTargets.getState().choice!.reachFt).toEqual({ near: 5 });
    expect(look().get('orc')).toBe('can');
    act(() => useGameStore.setState(({ tokens }) => ({ tokens: { ...tokens, orc: { ...tokens.orc, position: { x: 3, y: 2 } } } })));
    expect(look().get('orc')).toBe('dim');
    useAreasOnScreen.setState({ areas: [] });
  });

  it('is gone when the spell ends', () => {
    sheet.now = cleric();
    running();
    draw();
    expect(button(/^Roll Spiritual Weapon: to hit/)).toBeInTheDocument();
    act(() => useGameStore.setState({ effects: [] }));
    expect(screen.queryByRole('button', { name: /Spiritual Weapon/ })).toBeNull();
  });
});
