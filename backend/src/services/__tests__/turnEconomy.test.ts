// Added for Mistwarden on 2026-12-14 (C-p07).
/**
 * The turn economy's rules without a socket: the reset at turn start, the
 * automation modes, the contest's winner, reach and who may react, and the
 * time to react running out.
 */

import type { Server } from 'socket.io';
import { contestWinner, modeOf, spendsSlot } from '../turnEconomy';
import { canReact, clearOffers, offerReaction, reachFt, resolveReaction, reachesLeft, reactionTimeoutMs, weaponReachFt, withinReach } from '../reactions';
import { clearState, freshEconomy, getState, projectCombatState, setState, startTurn, withoutCombatants, type CombatState, type CombatantEntry } from '../../websocket/initiativeState';
import { CHECK_EXPRESSION, EconomyUseSchema } from '../../validators/economy';
import { AutomationSchema } from '../../validators/campaigns';
import type { Token } from '../../websocket/shared';

const entry = (tokenId: string): CombatantEntry => ({
  tokenId, mapId: 'm', name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: 'hostile', characterId: null,
  economy: { action: true, bonus: true, reaction: true, movementFt: 25, dashed: true, disengaged: true, readied: { trigger: 'x' } },
});
const token = (id: string, x: number, extra: Partial<Token> = {}): Token => ({
  id, name: id, imageUrl: '', position: { x, y: 0 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0,
  conditions: [], metadata: {}, type: 'npc', disposition: 'hostile', ...extra,
});

describe('the economy at turn start', () => {
  it('clears the acting combatant\'s economy and no one else\'s', () => {
    const state: CombatState = { active: true, round: 1, currentTokenId: 'b', combatants: [entry('a'), entry('b')] };
    startTurn(state);
    expect(state.combatants[1].economy).toEqual(freshEconomy());
    expect(state.combatants[0].economy).toMatchObject({ action: true, reaction: true });
  });

  it('clears it when the acting combatant leaves and the turn passes on', () => {
    const state: CombatState = { active: true, round: 1, currentTokenId: 'a', combatants: [entry('a'), entry('b')] };
    const next = withoutCombatants(state, (c) => c.tokenId === 'a')!;
    expect(next.currentTokenId).toBe('b');
    expect(next.combatants[0].economy).toEqual(freshEconomy());
  });

  it('sends a readied trigger to the GM and the token\'s controller alone', () => {
    const state: CombatState = { active: true, round: 1, currentTokenId: 'a', combatants: [entry('a')] };
    const tokens = new Map([['a', { id: 'a', name: 'a', imageUrl: '', controlledBy: 'p1' }]]);
    expect(projectCombatState(state, tokens, true).combatants[0].economy?.readied).toEqual({ trigger: 'x' });
    expect(projectCombatState(state, tokens, false, false, 'p1').combatants[0].economy?.readied).toEqual({ trigger: 'x' });
    expect(projectCombatState(state, tokens, false, false, 'p2').combatants[0].economy).toEqual({ action: true, bonus: true, reaction: true, movementFt: 25, dashed: true, disengaged: true });
  });

  it('is sent fresh for a stored fight from before it existed', () => {
    const old: CombatState = { active: true, round: 1, currentTokenId: 'a', combatants: [{ ...entry('a'), economy: undefined }] };
    expect(projectCombatState(old, new Map(), true).combatants[0].economy).toEqual(freshEconomy());
  });
});

describe('the standard actions automation', () => {
  it('is suggest where never set, and marks the slot in auto, in suggest unless told not to, never by hand', () => {
    expect(modeOf({}, 'standardActions')).toBe('suggest');
    expect(modeOf({ standardActions: 'auto' }, 'standardActions')).toBe('auto');
    expect([spendsSlot('auto', false), spendsSlot('suggest', undefined), spendsSlot('suggest', false), spendsSlot('manual', true)]).toEqual([true, true, false, false]);
  });

  it('and the time to react are stored settings', () => {
    expect(AutomationSchema.safeParse({ standardActions: 'manual', reactionTimeout: '60s' }).success).toBe(true);
    expect(AutomationSchema.safeParse({ reactionTimeout: '10s' }).success).toBe(false);
    expect(['off', 'suggest', 'auto', true].map((encounters) => AutomationSchema.safeParse({ encounters }).success)).toEqual([true, true, false, false]);
    expect(['off', 'suggest', 'auto', true].map((encountersNear) => AutomationSchema.safeParse({ encountersNear }).success)).toEqual([true, true, false, false]);
    expect(['wait', 'apply', 'auto'].map((playerResults) => AutomationSchema.safeParse({ playerResults }).success)).toEqual([true, true, false]);
    expect([reactionTimeoutMs({}), reactionTimeoutMs({ reactionTimeout: 'none' }), reactionTimeoutMs({ reactionTimeout: '30s' }), reactionTimeoutMs({ reactionTimeout: '60s' })])
      .toEqual([null, null, 30_000, 60_000]);
  });

  it('asks Ready for its trigger', () => {
    expect(EconomyUseSchema.safeParse({ tokenId: 't', action: 'ready' }).success).toBe(false);
    expect(EconomyUseSchema.safeParse({ tokenId: 't', action: 'ready', trigger: 'When it opens' }).success).toBe(true);
    expect(EconomyUseSchema.safeParse({ tokenId: 't', action: 'grapple' }).success).toBe(false);
  });
});

describe('a contest', () => {
  it('goes to the attacker only on a higher total: a tie keeps the target free', () => {
    expect([contestWinner(17, 9), contestWinner(12, 12), contestWinner(5, 6)]).toEqual(['attacker', 'target', 'target']);
  });

  it('is rolled with a check\'s dice alone', () => {
    expect(['1d20+5', '1d20', '2d20kh1 - 1', '2D20KL1+12'].every((e) => CHECK_EXPRESSION.test(e))).toBe(true);
    expect(['1d1+19', '20', '1d20+100', '3d20kh1', '1d20+1d6'].some((e) => CHECK_EXPRESSION.test(e))).toBe(false);
  });
});

describe('reach', () => {
  const GRID = { feetPerSquare: 5 };
  it('is 5 feet to a creature next to it, diagonals included, and a stat block\'s longest reach', () => {
    expect(withinReach(token('a', 0), token('b', 1, { position: { x: 1, y: 1 } }), 5, GRID)).toBe(true);
    expect(withinReach(token('a', 0), token('b', 2), 5, GRID)).toBe(false);
    expect(withinReach(token('a', 0), token('b', 2), 10, GRID)).toBe(true);
    // A Large creature (2 squares) next to the one beside it.
    expect(withinReach(token('ogre', 0, { size: { width: 2, height: 2 } }), token('b', 2), 5, GRID)).toBe(true);
    expect(reachFt(token('a', 0))).toBe(5);
    expect(reachFt(token('a', 0, { statBlock: { actions: [{ desc: 'Melee Weapon Attack: +5 to hit, reach 10 ft., one target.' }] } }))).toBe(10);
    // Prose about the creature is no reach.
    expect(reachFt(token('a', 0, { statBlock: { description: 'Its howl has a reach 60 ft. beyond the walls.' } }))).toBe(5);
  });

  it('counts the height, the larger of the two distances, as an attack measures it', () => {
    expect(withinReach(token('a', 0), token('b', 1, { elevation: 5 }), 5, GRID)).toBe(true);
    expect(withinReach(token('a', 0), token('b', 1, { elevation: 10 }), 5, GRID)).toBe(false);
    expect(withinReach(token('a', 0), token('b', 1, { elevation: 10 }), 10, GRID)).toBe(true);
  });

  it('of a sheet is its equipped melee weapons\' (SRD 5.1, the reach property)', () => {
    const row = (name: string, extra: Record<string, unknown> = {}) => ({ name, equipped: true, ...extra });
    expect(['Glaive', 'Halberd', 'Lance', 'Pike', 'Whip'].map((n) => weaponReachFt({ inventory: [row(n)] }))).toEqual([10, 10, 10, 10, 10]);
    expect([[], [row('Longsword')], [row('Longbow')], [row('Glaive', { equipped: false })], [row('Whip', { requiresAttunement: true })]].map((inventory) => weaponReachFt({ inventory }))).toEqual([5, 5, 5, 5, 5]);
    // A library weapon by its own data, whatever its name.
    expect(weaponReachFt({ inventory: [row('Long Fang', { kind: 'weapon', damage: '1d10 slashing', properties: ['reach', 'two-handed'] })] })).toBe(10);
    expect([weaponReachFt(null), weaponReachFt({ inventory: 'x' })]).toEqual([5, 5]);
  });

  it('left offers a foe that can react, on the other side, the move out of its reach', () => {
    const hero = token('hero', 4, { type: 'player', disposition: null, controlledBy: 'u1' });
    const foes = [
      token('near', 2),
      token('far', 0, { statBlock: { actions: 'reach 10 ft.' } }),
      token('down', 2, { hp: { current: 0, max: 7, temp: 0 } }),
      token('stunned', 2, { conditions: ['Stunned'] }),
      token('friend', 2, { disposition: 'friendly' }),
      token('neutral', 2, { disposition: 'neutral' }),
    ];
    // From x 3 (next to x 2, 15 ft from x 0) to x 4.
    expect(reachesLeft(hero, { x: 3, y: 0 }, foes, GRID).map((t) => t.id)).toEqual(['near']);
    // Nor one on the other plane.
    expect(reachesLeft(hero, { x: 3, y: 0 }, [token('ghost', 2, { layer: 'spirit' }), token('near', 2)], GRID).map((t) => t.id)).toEqual(['near']);
    // From x 1 (inside every reach) to x 4: the reach-10 foe too.
    expect(reachesLeft(hero, { x: 1, y: 0 }, foes, GRID).map((t) => t.id)).toEqual(['near', 'far']);
    // A sheet marked an NPC's is a foe, whatever its kind of token (services/sides.ts tells).
    const villain = token('villain', 2, { type: 'player', disposition: null });
    expect([undefined, new Map([['hero', 'party'], ['villain', 'hostile']] as const)].map((sides) => reachesLeft(hero, { x: 3, y: 0 }, [villain], GRID, undefined, null, sides).length)).toEqual([0, 1]);
    expect(canReact(token('x', 0, { conditions: ['incapacitated'] }))).toBe(false);
  });
});

describe('the time to react', () => {
  const campaignId = 'campaign-timeout';
  afterEach(() => {
    jest.useRealTimers();
    clearOffers();
    clearState(campaignId);
  });

  it('counts the card as Skip when it runs out, and leaves the reaction unspent', async () => {
    // The order first, on real timers: its write to the database is not the clock under test.
    setState(campaignId, { active: true, round: 1, currentTokenId: 'a', combatants: [{ ...entry('a'), economy: freshEconomy() }] });
    jest.useFakeTimers();
    const sent: Array<[string, unknown]> = [];
    const gmSocket = { campaignId, role: 'GM', userId: 'gm', emit: (event: string, data: unknown) => { sent.push([event, data]); } };
    const io = { in: () => ({ fetchSockets: async () => [gmSocket] }) } as unknown as Server;
    const offer = await offerReaction(io, campaignId, null, {
      kind: 'opportunityAttack', reactorTokenId: 'a', mapId: 'm', reactorName: 'a', triggerTokenId: 'b', triggerName: 'b', text: 'b leaves your reach.', mode: 'auto',
    }, 30_000);
    expect(offer?.expiresAt).toBe(Date.now() + 30_000);
    // The same card again (a drag back and forth) is not offered twice.
    expect(await offerReaction(io, campaignId, null, { ...offer!, mode: 'auto' }, 30_000)).toBeNull();
    await jest.advanceTimersByTimeAsync(29_999);
    expect(sent.map(([event]) => event)).toEqual(['reaction.offer']);
    await jest.advanceTimersByTimeAsync(1);
    expect(sent[1]).toEqual(['reaction.resolved', { id: offer!.id, choice: 'skip', by: 'timeout' }]);
    expect(getState(campaignId).combatants[0].economy?.reaction).toBe(false);
  });

  it('a Skip landing while a Use reads the campaign closes the card: the reaction is not spent after all (logic audit 2026-12-14)', async () => {
    setState(campaignId, { active: true, round: 1, currentTokenId: 'a', combatants: [{ ...entry('a'), economy: freshEconomy() }] });
    const sent: Array<[string, unknown]> = [];
    const gmSocket = { campaignId, role: 'GM', userId: 'gm', emit: (event: string, data: unknown) => { sent.push([event, data]); } };
    const io = { in: () => ({ fetchSockets: async () => [gmSocket] }) } as unknown as Server;
    const offer = await offerReaction(io, campaignId, null, {
      kind: 'opportunityAttack', reactorTokenId: 'a', mapId: 'm', reactorName: 'a', triggerTokenId: 'b', triggerName: 'b', text: 'b leaves your reach.', mode: 'auto',
    }, null);
    const gm = { campaignId, userId: 'gm', role: 'GM' } as const;
    // The DM taps Use and, at once, Skip (or the player skips): the Use waits on the campaign's rules when the Skip lands.
    const [use, skip] = await Promise.all([resolveReaction(io, gm, offer!.id, 'use'), resolveReaction(io, gm, offer!.id, 'skip')]);
    expect(skip).toEqual({ ok: true });
    expect(use).toEqual({ ok: false, error: 'That reaction is over' });
    expect(getState(campaignId).combatants[0].economy?.reaction).toBe(false);
    expect(sent.filter(([event]) => event === 'reaction.resolved')).toHaveLength(1);
  });
});
