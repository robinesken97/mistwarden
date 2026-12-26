/**
 * The new log's stream (Mistwarden, 2026-12-23): rolls, combat events and messages in one list, live and from the history. The behaviour
 * of the old Dice and Chat tabs' tests (paging, resync, cap, clear history, pause, the eye, sending) holds here too.
 */

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignLogItem, CampaignLogPage, DiceRolledEvent, Message, Token } from '@/types';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';

type Listener = (data: never) => void;
const listeners = new Map<string, Set<Listener>>();
const sendChatMessage = vi.fn();
const listen = (name: string) => (fn: Listener) => { listeners.set(name, (listeners.get(name) ?? new Set()).add(fn)); };
const socket = {
  onDiceRolled: listen('dice.rolled'),
  onDiceRolledSecret: listen('dice.rolled.secret'),
  onDiceHistoryCleared: listen('dice.historyCleared'),
  onCombatEvent: listen('combat.event'),
  onChatMessage: listen('chat.message'),
  onChatSystem: listen('chat.system'),
  sendChatMessage: (...a: unknown[]) => sendChatMessage(...a),
  off: (name: string, fn: Listener) => { listeners.get(name)?.delete(fn); },
};
/** The server sends every page online `data`. */
const sent = (name: string, data?: unknown) => act(async () => { listeners.get(name)?.forEach((fn) => fn(data as never)); });

const table = vi.hoisted(() => ({ campaign: 'c-1', role: 'PLAYER', epoch: 1 }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket, joinedEpoch: table.epoch }) }));
const me = { id: 'me', displayName: 'Dana' };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: me }) }));
const member = (userId: string, displayName: string, role: string, characterIds: string[] = []) => ({ id: `ms-${userId}`, userId, role, characterIds, joinedAt: '2026-10-03T18:00:00Z', user: { id: userId, displayName } });
const memberships = [member('gm', 'Robin', 'GM'), member('me', 'Dana', 'PLAYER'), member('them', 'Wilhelma', 'PLAYER', ['ch-brann'])];
const characters = [{ id: 'ch-brann', userId: 'them', name: 'Brann' }];
const campaigns = new Map<string, { id: string; memberships: unknown[]; characters: unknown[] }>();
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => {
    if (!campaigns.has(table.campaign)) campaigns.set(table.campaign, { id: table.campaign, memberships, characters });
    return { campaign: campaigns.get(table.campaign), userRole: table.role };
  },
}));
const getCampaignLog = vi.fn();
const clearJoinLeaveMessages = vi.fn();
vi.mock('@/services/api', () => {
  const api = { getCampaignLog: (...a: unknown[]) => getCampaignLog(...a), clearJoinLeaveMessages: (...a: unknown[]) => clearJoinLeaveMessages(...a) };
  return { api, default: api };
});

import { useGameStore } from '@/stores/gameStore';
import { useLogStream } from '../useLogStream';

// ── A table's log on the server ──

/** Minute n of the evening. */
const at = (n: number) => new Date(Date.UTC(2026, 11, 22, 18, n)).toISOString();
const no = (n: number) => String(n).padStart(4, '0');
const roll = (n: number, more: Partial<DiceRolledEvent> = {}): DiceRolledEvent => ({
  id: `r-${no(n)}`, userId: 'them', userName: 'Wilhelma', characterName: 'Brann', expression: '1d20', result: 11,
  breakdown: { expression: '1d20', rolls: [], total: 11, formula: '11' } as unknown as DiceRolledEvent['breakdown'], purpose: null, timestamp: at(n), secret: false, ...more,
});
const message = (n: number, more: Partial<Message> = {}): Message => ({
  id: `m-${no(n)}`, userId: 'them', user: { id: 'them', displayName: 'Wilhelma' }, type: 'PLAYER', content: `Message ${n}`, metadata: null, createdAt: at(n), ...more,
} as Message);
const creature = (tokenId: string) => ({ tokenId, mapId: 'm1', name: tokenId });
const event = (n: number, more: Partial<CombatEventSent> = {}): CombatEventSent => ({
  id: `e-${no(n)}`, kind: 'attack', stage: 'applied', groupId: null, actor: creature('Brann'), targets: [{ creature: creature('Imp'), outcome: 'hit' }],
  against: { kind: 'ac' }, round: null, turn: null, secret: false, createdAt: at(n), roll: { rollId: `r-${no(n)}`, total: 11, face: 11 }, ...more,
} as CombatEventSent);
const rollItem = (n: number, more?: Partial<DiceRolledEvent>): CampaignLogItem => ({ kind: 'roll', roll: roll(n, more) });
const messageItem = (n: number, more?: Partial<Message>): CampaignLogItem => ({ kind: 'message', message: message(n, more) });
const eventItem = (n: number, more?: Partial<CombatEventSent>, rolls = [roll(n, { combatEventId: `e-${no(n)}` })]): CampaignLogItem => ({ kind: 'event', event: event(n, more), rolls });
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const timeOf = (i: CampaignLogItem) => (i.kind === 'roll' ? i.roll.timestamp : i.kind === 'event' ? i.event.createdAt : i.message.createdAt);
/** What the server holds, in any order. */
let stored: CampaignLogItem[] = [];
const served = (campaignId: string, { limit = 50, cursor }: { limit?: number; cursor?: string } = {}): CampaignLogPage => {
  expect(campaignId).toBe(table.campaign);
  const rest = [...stored].sort((a, b) => timeOf(b).localeCompare(timeOf(a))).filter((i) => !cursor || timeOf(i) < cursor);
  const items = rest.slice(0, limit);
  const hasMore = rest.length > limit;
  return { items, pagination: { limit, hasMore, nextCursor: hasMore ? timeOf(items[items.length - 1]) : null } };
};
/** The next answer waits until it is let go: what it says is read at the time asked, as a server's is. */
function held() {
  let go: () => void = () => undefined;
  getCampaignLog.mockImplementationOnce((id: string, params: { cursor?: string }) => {
    const page = served(id, params);
    return new Promise((resolve) => { go = () => resolve(page); });
  });
  return () => act(async () => { go(); });
}

type Stream = ReturnType<typeof useLogStream>;
/** Every entry and message drawn, oldest first, by its key. */
const keys = ({ blocks }: Stream) => blocks.flatMap((b) => (b.kind === 'group' ? b.entries.map((e) => e.key) : b.kind === 'round' ? [] : [b.key]));
const rollKeys = (...ns: number[]) => ns.map((n) => `r-${no(n)}`);

async function open() {
  const view = renderHook(() => useLogStream(table.campaign));
  await act(async () => undefined);
  return { now: () => view.result.current, again: () => act(async () => { view.rerender(); }), unmount: view.unmount };
}
const rejoin = (log: { again: () => Promise<void> }) => { table.epoch += 1; return log.again(); };

beforeEach(() => {
  Object.assign(table, { campaign: 'c-1', role: 'PLAYER', epoch: 1 });
  listeners.clear();
  campaigns.clear();
  stored = [];
  getCampaignLog.mockReset().mockImplementation(async (id: string, params: { cursor?: string }) => served(id, params));
  sendChatMessage.mockReset().mockReturnValue(new Promise(() => undefined));
  clearJoinLeaveMessages.mockReset().mockResolvedValue({ message: '', deleted: 1 });
  useGameStore.setState({ tokens: {} });
});

describe('one entry each', () => {
  it('shows an attack once, whichever comes first, its roll or its event', async () => {
    const log = await open();
    await sent('dice.rolled', roll(1, { combatEventId: 'e-0001' }));
    expect(keys(log.now())).toEqual(rollKeys(1));
    await sent('combat.event', event(1));
    expect(keys(log.now())).toEqual(['event:e-0001']);

    await sent('combat.event', event(2));
    expect(keys(log.now())).toEqual(['event:e-0001', 'event:e-0002']);
    await sent('dice.rolled', roll(2, { combatEventId: 'e-0002' }));
    expect(keys(log.now())).toEqual(['event:e-0001', 'event:e-0002']);
  });

  it('shows an event only the history has, and one that is in both once', async () => {
    stored = [rollItem(1), eventItem(2)];
    const answer = held();
    const log = await open();
    await sent('dice.rolled', roll(1));
    await sent('combat.event', event(2));
    await answer();
    expect(keys(log.now())).toEqual(['r-0001', 'event:e-0002']);
    expect(log.now().rolls).toHaveLength(2);
  });

  it('draws the rolls of an event it does not draw', async () => {
    stored = [eventItem(1, { kind: 'check' })];
    const log = await open();
    expect(keys(log.now())).toEqual(rollKeys(1));
  });

  it('keeps an event at the stage it has reached', async () => {
    stored = [eventItem(1, { stage: 'rolled' })];
    const answer = held();
    const log = await open();
    await sent('combat.event', event(1, { stage: 'applied', targets: [{ creature: creature('Imp'), outcome: 'miss' }] }));
    // The page was read before that change, and an old copy sent again comes after it.
    await answer();
    await sent('combat.event', event(1, { stage: 'resolved' }));
    const [group] = log.now().blocks;
    expect(group.kind === 'group' && group.entries[0].rows[0].result).toMatchObject({ word: 'Miss' });
  });
});

describe('a sheet\'s casts', () => {
  /** A sheet's line as the socket sends it. */
  const said = (n: number, text: string) => ({ id: `m-${no(n)}`, userId: 'them', userName: 'Wilhelma', content: `Brann ${text}`, type: 'PLAYER', timestamp: at(n), sheetName: 'Brann' });
  const fireball = (n: number, more: Partial<DiceRolledEvent> = {}) => roll(n, { expression: '8d6', result: 27, purpose: 'Fireball Damage (3rd level)', kind: 'damage', label: 'Fireball (3rd level)', ...more });

  it('draws a cast without a die as a row, not as a message', async () => {
    const log = await open();
    await sent('chat.message', said(1, 'casts Misty Step (2nd level)'));
    await sent('chat.message', message(2));
    expect(log.now().blocks.map((b) => b.kind)).toEqual(['group', 'message']);
  });

  it('says a cast\'s damage once, by the server\'s roll, and keeps the message where no roll is it', async () => {
    const log = await open();
    await sent('dice.rolled', fireball(1));
    await sent('chat.message', said(1, 'casts Fireball (3rd level) · 8d6 = 27'));
    expect(keys(log.now())).toEqual(['r-0001']);
    await sent('chat.message', said(2, 'casts Fireball (3rd level) · 8d6 = 30'));
    expect(keys(log.now())).toEqual(['r-0001', 'm-0002']);
  });
});

describe('older entries', () => {
  it('reads page after page, and keeps the keys of what stands', async () => {
    stored = range(1, 120).map((n) => rollItem(n));
    const log = await open();
    expect(keys(log.now())).toEqual(rollKeys(...range(71, 120)));
    expect(log.now()).toMatchObject({ loading: false, hasOlder: true, olderCount: 0 });
    const before = log.now().blocks.map((b) => b.key);

    await act(() => log.now().loadOlder());
    expect(keys(log.now())).toEqual(rollKeys(...range(21, 120)));
    expect(log.now().olderCount).toBe(1);
    // The oldest group of before may have grown upwards.
    expect(log.now().blocks.slice(-before.length).map((b) => b.key)).toEqual(before);

    await act(() => log.now().loadOlder());
    expect(keys(log.now())).toEqual(rollKeys(...range(1, 120)));
    expect(log.now().hasOlder).toBe(false);
  });

  it('goes on over short and empty pages until there is something to show, but not for ever', async () => {
    const page = (items: CampaignLogItem[], nextCursor: string | null): CampaignLogPage => ({ items, pagination: { limit: 50, hasMore: nextCursor !== null, nextCursor } });
    getCampaignLog.mockResolvedValueOnce(page([], 'a')).mockResolvedValueOnce(page([rollItem(90)], 'b')).mockResolvedValueOnce(page(range(60, 85).reverse().map((n) => rollItem(n)), 'c'));
    const log = await open();
    expect(keys(log.now())).toEqual(rollKeys(...range(60, 85), 90));
    expect(getCampaignLog.mock.calls.map(([, params]) => params.cursor)).toEqual([undefined, 'a', 'b']);

    getCampaignLog.mockReset().mockImplementation(async (_: string, { cursor }: { cursor: string }) => page([], `${cursor}+`));
    await act(() => log.now().loadOlder());
    expect(getCampaignLog).toHaveBeenCalledTimes(5);
    expect(log.now()).toMatchObject({ hasOlder: true, loadingOlder: false });
    await act(() => log.now().loadOlder());
    expect(getCampaignLog.mock.calls[5][1].cursor).toBe('c+++++');
  });

  it('asks for a page that failed again', async () => {
    stored = range(1, 80).map((n) => rollItem(n));
    const log = await open();
    getCampaignLog.mockRejectedValueOnce(new Error('offline'));
    await act(() => log.now().loadOlder());
    expect(log.now()).toMatchObject({ error: { of: 'older' }, hasOlder: true, loadingOlder: false });
    await act(() => log.now().loadOlder());
    expect(log.now().error).toBeNull();
    expect(keys(log.now())).toEqual(rollKeys(...range(1, 80)));
  });

  it('leaves an event from before what is read to the page it stands in', async () => {
    stored = [eventItem(1), ...range(2, 60).map((n) => rollItem(n))];
    const log = await open();
    // Sent again on a rejoin, or changed long after it was made.
    await sent('combat.event', event(1));
    expect(keys(log.now())).toEqual(rollKeys(...range(11, 60)));
    await act(() => log.now().loadOlder());
    expect(keys(log.now())[0]).toBe('event:e-0001');
  });

  it('says when history is being put in, and a frame longer', async () => {
    stored = range(1, 80).map((n) => rollItem(n));
    const first = held();
    const log = await open();
    expect(log.now().quiet).toBe(true);
    await first();
    await act(() => new Promise((done) => { requestAnimationFrame(() => done(undefined)); }));
    expect(log.now().quiet).toBe(false);
    const older = held();
    let read: Promise<void> | undefined;
    await act(async () => { read = log.now().loadOlder(); });
    expect(log.now()).toMatchObject({ quiet: true, loadingOlder: true });
    await older();
    await act(async () => { await read; });
    expect(log.now().loadingOlder).toBe(false);
  });
});

describe('after a rejoin', () => {
  it('fills the gap and takes the server\'s copy of all it holds', async () => {
    stored = [eventItem(1, { stage: 'rolled', targets: [{ creature: creature('Imp') }] }), ...range(2, 40).map((n) => rollItem(n))];
    const log = await open();
    // While away: 100 rolls, an event applied, a roll taken out.
    stored = [eventItem(1, { targets: [{ creature: creature('Imp'), outcome: 'miss' }] }), ...range(3, 140).map((n) => rollItem(n))];
    await rejoin(log);
    expect(keys(log.now())).toEqual(['event:e-0001', ...rollKeys(...range(3, 140))]);
    const [group] = log.now().blocks;
    expect(group.kind === 'group' && group.entries[0].rows[0].result).toMatchObject({ word: 'Miss' });
  });

  it('starts again from what it read where too much was missed, and reads on from there', async () => {
    stored = range(1, 10).map((n) => rollItem(n));
    const log = await open();
    stored = range(1, 700).map((n) => rollItem(n));
    await act(async () => log.now().onAtNewest(false));
    await rejoin(log);
    expect(keys(log.now())).toEqual(rollKeys(...range(201, 700)));
    await act(() => log.now().loadOlder());
    expect(keys(log.now())).toEqual(rollKeys(...range(151, 700)));
  });

  it('leaves out an older page asked for before, where the list ends elsewhere now', async () => {
    stored = range(1, 60).map((n) => rollItem(n));
    const log = await open();
    const older = held();
    await act(async () => { void log.now().loadOlder(); });
    stored = range(1, 700).map((n) => rollItem(n));
    await act(async () => log.now().onAtNewest(false));
    await rejoin(log);
    await older();
    expect(keys(log.now())).toEqual(rollKeys(...range(201, 700)));
    expect(log.now()).toMatchObject({ hasOlder: true, loadingOlder: false });
  });

  it('keeps an older page that answers while it reads, each entry once, as the server has it now', async () => {
    stored = range(1, 120).map((n) => rollItem(n));
    const log = await open();
    const newest = held();
    await rejoin(log);
    await act(() => log.now().loadOlder());
    stored = stored.filter((i) => timeOf(i) !== at(30));
    await newest();
    // One older than before: the server's second page reaches one further back without r-0030.
    expect(keys(log.now())).toEqual(rollKeys(...range(20, 29), ...range(31, 120)));
  });

  it('drops what the DM cleared meanwhile, and keeps a pause\'s rolls and what came during the read', async () => {
    stored = [rollItem(1), messageItem(2)];
    const log = await open();
    await act(async () => log.now().addLocalRoll(roll(3, { id: undefined, userId: 'me' })));
    stored = [messageItem(2)];
    const answer = held();
    await rejoin(log);
    await sent('dice.rolled', roll(4));
    await answer();
    expect(log.now().rolls.map((r) => r.timestamp)).toEqual([at(4), at(3)]);
  });

  it('reads again once the page has joined, where it read before', async () => {
    table.epoch = 0;
    const log = await open();
    stored = [rollItem(1)];
    await rejoin(log);
    expect(keys(log.now())).toEqual(rollKeys(1));
    expect(getCampaignLog).toHaveBeenCalledTimes(2);
  });

  it('keeps what it has when the read fails, says so, and reads again when asked', async () => {
    stored = [rollItem(1)];
    const log = await open();
    getCampaignLog.mockRejectedValueOnce(new Error('offline'));
    await rejoin(log);
    expect(log.now().error?.of).toBe('newest');
    expect(keys(log.now())).toEqual(rollKeys(1));
    stored.push(rollItem(2));
    await act(async () => log.now().reload());
    expect(log.now().error).toBeNull();
    expect(keys(log.now())).toEqual(rollKeys(1, 2));
  });
});

describe('cleared, or another reader', () => {
  it('drops an older page that answers after the clear and before the newest is read again', async () => {
    stored = range(1, 60).map((n) => rollItem(n));
    const log = await open();
    const older = held();
    await act(async () => { void log.now().loadOlder(); });
    const newest = held();
    await sent('dice.historyCleared');
    await older();
    expect(log.now().rolls).toEqual([]);
    await newest();
  });

  it('never draws one role\'s entries for another, not for one frame', async () => {
    table.role = 'GM';
    // Not marked secret, as a roll by a creature hidden from the players is not.
    stored = [rollItem(1)];
    const seen: string[] = [];
    const view = renderHook(() => {
      const stream = useLogStream(table.campaign);
      seen.push(`${table.role}:${stream.blocks.length}:${stream.loading}`);
      return stream;
    });
    await act(async () => undefined);
    expect(seen).toContain('GM:1:false');
    stored = [];
    table.role = 'PLAYER';
    await act(async () => { view.rerender(); });
    expect(new Set(seen.filter((s) => s.startsWith('PLAYER')))).toEqual(new Set(['PLAYER:0:true', 'PLAYER:0:false']));
  });

  it('drops rolls and events when the dice history is cleared, a page on its way too', async () => {
    stored = [...range(1, 60).map((n) => rollItem(n)), eventItem(61), messageItem(62)];
    const log = await open();
    await act(async () => log.now().addLocalRoll(roll(63, { id: undefined, userId: 'me' })));
    const older = held();
    await act(async () => { void log.now().loadOlder(); });
    stored = [messageItem(62)];
    await sent('dice.historyCleared');
    await older();
    expect(log.now()).toMatchObject({ rolls: [], hasOlder: false, loadingOlder: false });
    expect(keys(log.now()).filter((k) => !k.startsWith('m-'))).toEqual([]);
  });

  it('starts anew for a DM made a player, a page on its way included', async () => {
    table.role = 'GM';
    stored = range(1, 60).map((n) => rollItem(n, { secret: true }));
    const log = await open();
    expect(log.now().rolls).toHaveLength(50);
    const older = held();
    await act(async () => { void log.now().loadOlder(); });
    stored = [rollItem(61)];
    const first = held();
    table.role = 'PLAYER';
    await log.again();
    expect(log.now()).toMatchObject({ blocks: [], rolls: [], hasSecret: false, loading: true });
    await older();
    expect(log.now().rolls).toEqual([]);
    await first();
    expect(keys(log.now())).toEqual(rollKeys(61));
  });

  it('starts anew in another campaign', async () => {
    stored = [rollItem(1)];
    const log = await open();
    stored = [rollItem(2)];
    table.campaign = 'c-2';
    await log.again();
    expect(keys(log.now())).toEqual(rollKeys(2));
  });
});

describe('the cap', () => {
  it('lets whole oldest pages go at the newest, and reads on where they were', async () => {
    stored = range(1, 380).map((n) => rollItem(n));
    const log = await open();
    for (let n = 0; n < 7; n++) await act(() => log.now().loadOlder());
    expect(keys(log.now())).toHaveLength(380);
    await act(async () => { for (const n of range(381, 401)) { stored.push(rollItem(n)); listeners.get('dice.rolled')?.forEach((fn) => fn(roll(n) as never)); } });
    // The page of 1 to 30.
    expect(keys(log.now())).toEqual(rollKeys(...range(31, 401)));
    await act(() => log.now().loadOlder());
    expect(keys(log.now())).toEqual(rollKeys(...range(1, 401)));
  });

  it('keeps the reader\'s place while they are scrolled up', async () => {
    stored = range(1, 380).map((n) => rollItem(n));
    const log = await open();
    await act(async () => log.now().onAtNewest(false));
    for (let n = 0; n < 7; n++) await act(() => log.now().loadOlder());
    await act(async () => { for (const n of range(381, 700)) listeners.get('dice.rolled')?.forEach((fn) => fn(roll(n) as never)); });
    expect(keys(log.now())).toHaveLength(700);
    await act(async () => log.now().onAtNewest(true));
    expect(keys(log.now())[0]).toBe('r-0331');
  });

  const arrive = (from: number, to: number) => act(async () => {
    for (const n of range(from, to)) { stored.push(rollItem(n)); listeners.get('dice.rolled')?.forEach((fn) => fn(roll(n) as never)); }
  });

  it('holds at most 800 while the reader is scrolled up', async () => {
    stored = range(1, 380).map((n) => rollItem(n));
    const log = await open();
    await act(async () => log.now().onAtNewest(false));
    for (let n = 0; n < 7; n++) await act(() => log.now().loadOlder());
    await arrive(381, 900);
    expect(keys(log.now())).toEqual(rollKeys(...range(131, 900)));
  });

  it('holds 400 after a rejoin at the newest that read back more', async () => {
    stored = range(1, 10).map((n) => rollItem(n));
    const log = await open();
    stored = range(1, 700).map((n) => rollItem(n));
    await rejoin(log);
    expect(keys(log.now())).toEqual(rollKeys(...range(301, 700)));
    await act(() => log.now().loadOlder());
    expect(keys(log.now())).toEqual(rollKeys(...range(251, 700)));
  });

  it('takes no older page that answers after the cap let go of its neighbour', async () => {
    stored = range(1, 400).map((n) => rollItem(n));
    const log = await open();
    for (let n = 0; n < 6; n++) await act(() => log.now().loadOlder());
    const answer = held();
    let older: Promise<unknown> = Promise.resolve();
    await act(async () => { older = Promise.resolve(log.now().loadOlder()); });
    await arrive(401, 501);
    await answer();
    await act(async () => { await older; });
    expect(keys(log.now())).toEqual(rollKeys(...range(151, 501)));
    await act(() => log.now().loadOlder());
    expect(keys(log.now())).toEqual(rollKeys(...range(101, 501)));
  });

  it('reads the newest again where it holds one page and a long evening', async () => {
    stored = range(1, 60).map((n) => rollItem(n));
    const log = await open();
    await act(async () => { for (const n of range(61, 420)) { stored.push(rollItem(n)); listeners.get('dice.rolled')?.forEach((fn) => fn(roll(n) as never)); } });
    expect(keys(log.now())).toEqual(rollKeys(...range(212, 420)));
    expect(log.now().hasOlder).toBe(true);
  });
});

describe('secret rolls', () => {
  it('shows a DM others\' secret rolls, once, and a player none that came by mistake', async () => {
    table.role = 'GM';
    const log = await open();
    const secret = roll(1, { secret: true });
    await sent('dice.rolled.secret', { ...secret, secret: undefined, originalRoller: 'Wilhelma', isAuditView: true });
    await sent('dice.rolled', secret);
    expect(log.now().rolls).toHaveLength(1);
    expect(log.now().hasSecret).toBe(true);

    table.role = 'PLAYER';
    await log.again();
    await sent('dice.rolled', roll(2, { secret: true }));
    await sent('dice.rolled.secret', roll(3, { secret: true }));
    expect(log.now()).toMatchObject({ rolls: [], latest: null });
    await sent('dice.rolled', roll(4, { secret: true, userId: 'me' }));
    expect(log.now().rolls).toHaveLength(1);
  });

  it('shows them until the eye is closed, then neither them nor their figures, from an older page neither', async () => {
    table.role = 'GM';
    const save = (n: number) => eventItem(n, { kind: 'save', against: { kind: 'dc', dc: 15, ability: 'dex' }, roll: undefined, targets: [{ creature: creature('Imp'), outcome: 'fail', roll: { rollId: `r-${no(n)}`, total: 11, face: 11 } }] } as Partial<CombatEventSent>, [roll(n, { secret: true, combatEventId: `e-${no(n)}` })]);
    stored = [save(1), ...range(2, 60).map((n) => rollItem(n)), save(61), rollItem(62, { secret: true }), eventItem(63, { secret: true }, [])];
    const log = await open();
    const middles = () => log.now().blocks.flatMap((b) => (b.kind === 'group' ? b.entries : [])).filter((e) => /^event:e-(0001|0061)/.test(e.key)).map((e) => e.rows[0].middle?.show?.kind ?? null);
    expect(keys(log.now()).slice(-3)).toEqual(['event:e-0061', 'r-0062', 'event:e-0063']);
    expect(middles()).toEqual(['die']);
    await act(async () => log.now().setShowSecret(false));
    expect(keys(log.now()).slice(-2)).toEqual(['r-0060', 'event:e-0061']);
    expect(middles()).not.toContain('die');
    await act(() => log.now().loadOlder());
    expect(keys(log.now())[0]).toBe('event:e-0001');
    expect(middles()).toHaveLength(2);
    expect(middles()).not.toContain('die');
    expect(log.now().hasSecret).toBe(true);
  });
});

describe('what came last', () => {
  it('says whose it is, and nothing of history', async () => {
    stored = [rollItem(1)];
    const log = await open();
    expect(log.now().latest).toBeNull();
    await sent('dice.rolled', roll(2, { userId: 'me', combatEventId: 'e-0002' }));
    expect(log.now().latest).toMatchObject({ own: true });
    await sent('combat.event', event(2));
    expect(log.now().latest).toMatchObject({ own: true });
    await sent('dice.rolled', roll(3));
    const { latest } = log.now();
    expect(latest).toMatchObject({ own: false });
    // A change of an entry that stands is nothing new.
    await sent('combat.event', event(2, { targets: [] }));
    expect(log.now().latest?.key).toBe(latest?.key);
  });

  it('puts a roll of this browser last, also where its clock is slow, under a key of its own', async () => {
    stored = [rollItem(30)];
    const log = await open();
    await act(async () => { log.now().addLocalRoll(roll(5, { id: undefined, userId: 'me' })); log.now().addLocalRoll(roll(5, { id: undefined, userId: 'me' })); });
    const [first, ...local] = keys(log.now());
    expect(first).toBe('r-0030');
    expect(new Set(local).size).toBe(2);
    expect(log.now().latest?.own).toBe(true);
    await sent('dice.rolled', roll(31));
    expect(keys(log.now())).toEqual(['r-0030', ...local, 'r-0031']);
  });
});

it('builds the list anew when a token looks different, not when it moves', async () => {
  stored = [eventItem(1)];
  const token = { id: 'Imp', name: 'Imp', position: { x: 1, y: 1 } } as unknown as Token;
  useGameStore.setState({ tokens: { Imp: token } });
  const log = await open();
  const { blocks } = log.now();
  await act(async () => useGameStore.setState({ tokens: { Imp: { ...token, position: { x: 2, y: 2 } } } }));
  expect(log.now().blocks).toBe(blocks);
  await act(async () => useGameStore.setState({ tokens: { Imp: { ...token, name: 'Skarn' } } }));
  expect(log.now().blocks).not.toBe(blocks);
});

describe('messages', () => {
  const said = (log: { now: () => Stream }) => log.now().blocks.filter((b) => b.kind === 'message');
  const broadcast = (n: number, more: object = {}) => ({ id: `m-${no(n)}`, userId: 'them', userName: 'Wilhelma', content: `Message ${n}`, type: 'PLAYER', timestamp: at(n), ...more });
  const say = async (log: { now: () => Stream }, text: string, to: string | null = null) => {
    let taken: boolean | undefined;
    await act(async () => { taken = log.now().send(text, to); });
    return taken;
  };

  it('stand between the rolls where their time puts them, each once', async () => {
    stored = [rollItem(1), messageItem(2), rollItem(3)];
    const log = await open();
    expect(keys(log.now())).toEqual(['r-0001', 'm-0002', 'r-0003']);
    await sent('chat.message', broadcast(2));
    expect(log.now().latest).toBeNull();
    await sent('chat.message', broadcast(4));
    await sent('chat.system', { id: 'm-0005', type: 'SYSTEM', content: 'Session paused', timestamp: at(5) });
    expect(keys(log.now())).toEqual(['r-0001', 'm-0002', 'r-0003', 'm-0004', 'm-0005']);
    expect(log.now().blocks.slice(-2)).toMatchObject([{ kind: 'message', name: 'Brann', own: false, dm: false }, { kind: 'system', text: 'Session paused' }]);
    expect(log.now().latest).toMatchObject({ key: 'm-0005', own: false });
  });

  it('shows a whisper that arrives live as one', async () => {
    const log = await open();
    await sent('chat.message', broadcast(1, { type: 'WHISPER', recipientId: 'me', recipientName: 'Dana' }));
    expect(said(log)).toMatchObject([{ whisper: { mine: false, canReply: true } }]);
  });

  it('keeps one that came before the history did', async () => {
    const answer = held();
    const log = await open();
    await sent('chat.message', broadcast(1));
    await answer();
    expect(keys(log.now())).toEqual(['m-0001']);
  });

  it('shows one as sending until the server has it, under one key, at the server\'s time', async () => {
    stored = [rollItem(1)];
    const log = await open();
    expect(await say(log, '  Hello  ')).toBe(true);
    const [{ key, at: shownAt }] = said(log);
    expect(said(log)).toMatchObject([{ text: 'Hello', name: 'Dana', own: true, state: { kind: 'sending' } }]);
    expect(shownAt > at(1)).toBe(true);
    expect(log.now().latest).toMatchObject({ key, own: true });
    const [{ clientId, ...asked }] = sendChatMessage.mock.calls[0];
    expect(asked).toEqual({ content: 'Hello', type: 'PLAYER' });
    // What the server takes for a name.
    expect(clientId).toMatch(/^[A-Za-z0-9_-]{1,64}$/);

    // Known by that name, not by its words.
    await sent('chat.message', broadcast(2, { userId: 'me', userName: 'Dana', content: 'Hello, as stored', clientId }));
    expect(said(log)).toMatchObject([{ key, at: at(2), text: 'Hello, as stored', state: { kind: 'sent' }, message: { id: 'm-0002' } }]);
    expect(log.now().latest).toMatchObject({ key, own: true });
  });

  it('takes the answer where it comes before the message itself', async () => {
    const log = await open();
    let answer: (a: unknown) => void = () => undefined;
    sendChatMessage.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    await say(log, 'Hello');
    const [{ key }] = said(log);
    const [{ clientId }] = sendChatMessage.mock.calls[0];
    // The newest is being read again meanwhile, from before the message was stored.
    const newest = held();
    await rejoin(log);
    await act(async () => answer({ ok: true, id: 'm-0002' }));
    await newest();
    expect(said(log)).toMatchObject([{ key, state: { kind: 'sent' } }]);
    await sent('chat.message', broadcast(2, { userId: 'me', clientId }));
    expect(said(log)).toMatchObject([{ key, at: at(2) }]);
  });

  it('marks one the server refused, sends it again under its name to whom it was for, and drops it when asked', async () => {
    sendChatMessage.mockResolvedValue({ ok: false, error: 'Rate limit exceeded' });
    const log = await open();
    await say(log, 'Psst', 'them');
    const [refused] = said(log);
    expect(refused).toMatchObject({ whisper: { mine: true, peer: 'Wilhelma', canReply: true }, state: { kind: 'notSent', reason: 'Rate limit exceeded' } });
    // A rejoin keeps it.
    await rejoin(log);
    expect(said(log)).toHaveLength(1);

    let answer: (a: unknown) => void = () => undefined;
    sendChatMessage.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    await act(async () => log.now().retry(refused.message));
    expect(said(log)).toMatchObject([{ state: { kind: 'sending' } }]);
    expect(sendChatMessage.mock.calls[1]).toEqual(sendChatMessage.mock.calls[0]);
    expect(sendChatMessage.mock.calls[1][0]).toMatchObject({ recipientId: 'them' });
    await act(async () => answer({ ok: false, error: 'No answer from the server.' }));
    await act(async () => log.now().discard(refused.message));
    expect(said(log)).toEqual([]);
  });

  it('is not marked not sent where the message came back though the answer was lost', async () => {
    let answer: (a: unknown) => void = () => undefined;
    sendChatMessage.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const log = await open();
    await say(log, 'Hello');
    const [{ clientId }] = sendChatMessage.mock.calls[0];
    await sent('chat.message', broadcast(2, { userId: 'me', clientId }));
    await act(async () => answer({ ok: false, error: 'No answer from the server.' }));
    expect(said(log)).toMatchObject([{ state: { kind: 'sent' } }]);
  });

  it('sends nothing empty', async () => {
    const log = await open();
    expect(await say(log, '   ')).toBe(false);
    expect(sendChatMessage).not.toHaveBeenCalled();
  });

  it('never lets go of one that was not sent', async () => {
    stored = range(1, 380).map((n) => rollItem(n));
    const log = await open();
    for (let n = 0; n < 7; n++) await act(() => log.now().loadOlder());
    sendChatMessage.mockResolvedValue({ ok: false, error: 'No answer from the server.' });
    await say(log, 'Hello');
    await act(async () => { for (const n of range(381, 401)) listeners.get('dice.rolled')?.forEach((fn) => fn(roll(n) as never)); });
    expect(log.now().rolls.length).toBeLessThan(400);
    expect(said(log)).toHaveLength(1);
  });

  it('stay when the dice history is cleared', async () => {
    stored = [rollItem(1), messageItem(2)];
    const log = await open();
    stored = [messageItem(2)];
    const answer = held();
    await sent('dice.historyCleared');
    expect(keys(log.now())).toEqual(['m-0002']);
    await answer();
    expect(keys(log.now())).toEqual(['m-0002']);
  });

  it('lets the DM take out the old join lines', async () => {
    table.role = 'GM';
    stored = [messageItem(1, { type: 'SYSTEM', userId: null, content: 'Dana joined', metadata: { action: 'user.joined' } } as Partial<Message>), messageItem(2)];
    const log = await open();
    clearJoinLeaveMessages.mockRejectedValueOnce(new Error('offline'));
    await act(async () => { expect(await log.now().removeJoinLeave()).toBe(false); });
    expect(keys(log.now())).toEqual(['m-0001', 'm-0002']);
    await act(async () => { expect(await log.now().removeJoinLeave()).toBe(true); });
    expect(keys(log.now())).toEqual(['m-0002']);
  });

  it('leaves another campaign as it is where the removal answers after the change', async () => {
    table.role = 'GM';
    const log = await open();
    let answer: (a: unknown) => void = () => undefined;
    clearJoinLeaveMessages.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    let removal: Promise<boolean> | undefined;
    await act(async () => { removal = log.now().removeJoinLeave(); });
    stored = [messageItem(1, { type: 'SYSTEM', userId: null, content: 'Dana joined', metadata: { action: 'user.joined' } } as Partial<Message>)];
    table.campaign = 'c-2';
    await log.again();
    await act(async () => { answer({}); await removal; });
    expect(keys(log.now())).toEqual(['m-0001']);
  });
});
