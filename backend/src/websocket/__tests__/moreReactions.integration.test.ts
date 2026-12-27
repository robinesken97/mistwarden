// Added for Mistwarden on 2026-12-25.
/**
 * The reaction windows beyond a hit (services/combatEvents.ts), end to end over real sockets, in a fight:
 * - a spell cast (Counterspell), an attack on a creature next to the reactor (Protection), both before anything is rolled,
 *   and damage taken (Hellish Rebuke), each: taken, declined, time over, two reactors, a spent reaction, incapacitated, a
 *   hidden attacker or caster, a reactor on another map, an answer sent twice;
 * - Deflect Missiles against a ranged weapon attack, and a stat block's Parry, the DM's alone;
 * - the attacks of one cast wait together; the DM resolves at once; the turn waits for its own asker; several windows of one event.
 *
 * SRD 5.1: Counterspell, Hellish Rebuke, Fighting Style (Protection), Deflect Missiles, Knight (Parry).
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import { openCombatEvents, TURN_ATTACK_OPEN } from '../../services/combatEvents';
import { spellEffectFor, srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import type { CombatEvent, CombatEventSent } from '../../utils/rules/effects/combatEvent';

jest.setTimeout(40000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
let server: WsTestServer;
const ids = {} as Record<Who, string>;
let campaignId: string, mapId: string, otherMapId: string, aliceId: string, bobId: string;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };

const stats = {
  strength: { score: 10, modifier: 0 }, dexterity: { score: 16, modifier: 3 }, constitution: { score: 14, modifier: 2 },
  intelligence: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 16, modifier: 3 },
};
const base5e = { level: 5, race: 'Human', proficiencyBonus: 3, acMode: 'manual', armorClass: 14, stats, hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 } };
const casts = (cls: string, spell: string, level: number, slots: Record<number, { total: number; expended: number }>, ability: string) => ({
  ...base5e, classes: [{ name: cls, level: 9 }], spellcasting: { ability, slots, spells: [{ name: spell, level, prepared: true, ritual: false, concentration: false }] },
});
const counterMage = () => casts('Wizard', 'Counterspell', 3, { 3: { total: 2, expended: 0 }, 5: { total: 1, expended: 0 } }, 'intelligence');
const rebuker = () => casts('Warlock', 'Hellish Rebuke', 1, { 1: { total: 2, expended: 0 }, 3: { total: 1, expended: 0 } }, 'charisma');
const guard = () => ({
  ...base5e, classes: [{ name: 'Fighter', level: 5 }], featuresAndTraits: [{ name: 'Fighting Style: Protection' }],
  inventory: [{ id: 'shield', name: 'Shield', quantity: 1, equipped: true, armor: { kind: 'shield', base: 2 } }],
});
/** The knight as the DM's Captain with this sheet: what a player casts, the other side alone may counter. */
const captain = async (data: object) => {
  const { id } = await prisma.character.create({ data: { userId: ids.gm, campaignId, name: 'Captain', gameSystem: 'FIFTH_EDITION', npc: true, data: toJson(data) } });
  await setTokens((t) => (t.id === 'knight' ? { ...t, characterId: id, statBlock: null } : t));
};
const monk = () => ({ ...base5e, classes: [{ name: 'Monk', level: 5 }] });
const plain = () => ({ ...base5e, classes: [{ name: 'Fighter', level: 5 }] });

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const KNIGHT = {
  ac: 18, actions: [{ name: 'Greatsword', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) slashing damage.' }],
  reactions: [{ name: 'Parry', description: 'The knight adds 2 to its AC against one melee attack that would hit it. To do so, the knight must see the attacker and be wielding a melee weapon.' }],
};
type Tok = Record<string, unknown> & { id: string };
/** The guard dog stands next to both characters; the orc 10 to 20 feet away; the knight beside the orc. */
const tokens = (): Tok[] => [
  { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: aliceId, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 3, y: 1 }, characterId: bobId, controlledBy: ids.bob, type: 'player', hp: null },
  { ...base, id: 'dog', name: 'Mastiff', position: { x: 2, y: 1 }, controlledBy: null, type: 'npc', disposition: 'friendly', hp: { current: 200, max: 200, temp: 0 }, statBlock: { ac: 12, savingThrows: { dex: 0, wis: 0 } } },
  { ...base, id: 'orc', name: 'Orc', position: { x: 5, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 200, max: 200, temp: 0 }, statBlock: { ac: 13, savingThrows: { dex: 0 } } },
  { ...base, id: 'knight', name: 'Knight', position: { x: 4, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 200, max: 200, temp: 0 }, statBlock: KNIGHT },
];
const combatant = (tokenId: string, type: 'player' | 'npc', onMap = mapId): CombatantEntry => ({
  tokenId, mapId: onMap, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null,
});
/** The orc's turn in round 1; the order bob, then pc. */
const fight = (currentTokenId = 'orc') => setState(campaignId, {
  active: true, round: 1, currentTokenId, turnId: randomUUID(), combatants: [combatant('orc', 'npc'), combatant('bob', 'player'), combatant('pc', 'player'), combatant('dog', 'npc'), combatant('knight', 'npc')],
});
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;

const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<{ ok: boolean; error?: string; eventId?: string; groupId?: string }>;
const copies = (who: Who, id?: string) => heard[who].filter(([e, p]) => e === 'combat.event' && (!id || (p as CombatEventSent).id === id)).map(([, p]) => p as CombatEventSent);
const last = (who: Who, id: string) => copies(who, id).at(-1);
const offersTo = (who: Who) => heard[who].filter(([e]) => e === 'reaction.offer').map(([, p]) => p as ReactionOffer);
const resolvedTo = (who: Who) => heard[who].filter(([e]) => e === 'reaction.resolved').map(([, p]) => p as { id: string; choice: string; by: string });
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const quiet = () => new Promise((resolve) => setTimeout(resolve, 300));
const slotsOf = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as ReturnType<typeof counterMage>).spellcasting.slots;
const hpOf = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as typeof base5e).hp.current;
const setSheet = (id: string, data: object) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
const setTokens = (change: (t: Tok) => Tok) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map(change)) } });
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const stored = async (id: string) => (await prisma.combatEvent.findUnique({ where: { id } }))?.data as unknown as CombatEvent | undefined;

/** The orc casts Fireball (3rd level unless `slotLevel`) on the dog: 28 fire damage. */
const fireball = (extra: Record<string, unknown> = {}, slotLevel = 3, name = 'Fireball') => ask('gm', 'combat.request', {
  kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['dog'], ability: 'dex', dc: 30, damage: { expression: '1d1+27', parts: [{ expression: '1d1+27', type: 'fire' }] }, spell: { name, slotLevel }, ...extra,
});
/** The orc attacks `targetTokenId`: `total` without a d20, 20 damage. */
const orcAttack = (targetTokenId: string, extra: Record<string, unknown> = {}, expression = '1d1+29') => ask('gm', 'combat.request', {
  kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId, roll: { expression }, damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'slashing' }] }, ...extra,
});
const dogHp = async () => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<{ id: string; hp: { current: number } | null }>).find((t) => t.id === 'dog')!.hp!.current;

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `more-reactions-${who}-${runId}@test.mistwarden.local`, displayName: `More ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `More reactions ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  const make = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', npc: false, data: toJson(plain()) } })).id;
  aliceId = await make(ids.alice, 'Aldra');
  bobId = await make(ids.bob, 'Brannoc');
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [aliceId] },
      { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [bobId] },
    ],
  });
  const map = (name: string, toks: unknown) => prisma.map.create({
    data: { campaignId, name, imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(toks) },
  });
  mapId = (await map('Hall', tokens())).id;
  otherMapId = (await map('Cellar', [])).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  clearOffers();
  clearState(campaignId);
  fight();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await setTokens((t) => t);
  await setSheet(aliceId, plain());
  await setSheet(bobId, plain());
  await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto' } } });
  await quiet();
  for (const who of WHO) heard[who] = [];
});

/** What holds of each moment alike; `reactor`: a sheet that can answer it, `set` what sets it off, `undone` what an answer that did nothing leaves. */
const MOMENTS = [
  {
    moment: 'a spell cast', reactor: counterMage, set: () => fireball(), option: 'spell:counterspell', slot: 3, text: 'Orc casts a spell.', waits: true,
    taken: async (id: string) => {
      expect(last('gm', id)).toMatchObject({ stage: 'applied', reactions: [{ name: 'Counterspell', cancels: true, by: { tokenId: 'pc' } }] });
      expect(last('gm', id)?.damage).toBeUndefined();
      expect(await dogHp()).toBe(200);
    },
    undone: async () => { expect(await dogHp()).toBe(172); },
  },
  {
    moment: 'an attack on a creature next to the reactor', reactor: guard, set: () => orcAttack('dog'), option: 'feature:protection', slot: null, text: 'Orc attacks Mastiff near you.', waits: true,
    taken: async (id: string) => { expect(last('gm', id)).toMatchObject({ stage: 'applied', targets: [{ reactions: [{ name: 'Protection', disadvantage: true, by: { tokenId: 'pc' } }] }] }); },
    undone: async () => { expect(await dogHp()).toBe(180); },
  },
  {
    moment: 'damage taken', reactor: rebuker, set: () => orcAttack('pc'), option: 'spell:hellish rebuke', slot: 1, text: 'Orc damages you.', waits: false,
    taken: async (id: string) => {
      await until(() => copies('gm').some((e) => e.id !== id && e.spell?.name === 'Hellish Rebuke' && e.stage === 'resolved'), 'the rebuke');
      expect(copies('gm').filter((e) => e.id !== id).at(-1)).toMatchObject({ actor: { tokenId: 'pc' }, against: { ability: 'dex', dc: 14 }, targets: [{ creature: { tokenId: 'orc' } }] });
    },
    undone: async (id: string) => { expect(copies('gm').filter((e) => e.id !== id)).toEqual([]); },
  },
] as const;

describe.each(MOMENTS)('$moment', ({ reactor, set, option, slot, text, waits, taken, undone }) => {
  const slotLeft = async () => { if (slot) expect((await slotsOf(aliceId))[slot as 1 | 3]!.expended).toBe(0); };
  const goesOn = (id: string) => until(() => last('gm', id)?.stage === 'applied', 'the event applied');

  it('offers it to the reactor\'s player and the DM, and does it once it is taken', async () => {
    await setSheet(aliceId, reactor());
    const { ok, eventId } = await set();
    expect(ok).toBe(true);
    await until(() => offersTo('alice').length === 1 && offersTo('gm').length === 1, 'the card');
    const card = offersTo('alice')[0];
    expect(card).toMatchObject({ kind: 'event', eventId, reactorTokenId: 'pc', triggerTokenId: 'orc', triggerName: 'Orc', text });
    expect(card.options?.map((o) => o.key)).toEqual([option]);
    if (waits) {
      // Nothing is rolled, and nobody but the DM is told that something waits.
      expect(last('gm', eventId!)).toMatchObject({ stage: 'rolled' });
      expect(last('gm', eventId!)?.roll ?? last('gm', eventId!)?.damage).toBeUndefined();
      expect([...copies('alice'), ...copies('bob')]).toEqual([]);
      expect(await prisma.diceRoll.count({ where: { combatEventId: eventId } })).toBe(0);
    }
    expect(await ask('alice', 'reaction.resolve', { id: card.id, choice: 'use' })).toEqual({ ok: true });
    await goesOn(eventId!);
    await taken(eventId!);
    expect(economy('pc')).toMatchObject({ reaction: true });
    if (slot) expect((await slotsOf(aliceId))[slot as 1 | 3]!.expended).toBe(1);
    expect(offersTo('bob')).toEqual([]);
    expect(resolvedTo('bob')).toEqual([]);
  });

  it('goes on as if nothing had been asked where it is declined, or its time is over', async () => {
    await setSheet(aliceId, reactor());
    await automation({ effects: 'auto', reactionTimeout: '30s' });
    const timers = jest.spyOn(global, 'setTimeout');
    try {
      const { eventId } = await set();
      await until(() => offersTo('alice').length === 1, 'the card');
      const timeout = timers.mock.calls.find(([, ms]) => ms === 30_000)?.[0] as () => void;
      timeout();
      await until(() => resolvedTo('alice').length === 1, 'the card closed');
      expect(resolvedTo('alice')[0]).toMatchObject({ choice: 'skip', by: 'timeout' });
      await goesOn(eventId!);
      await undone(eventId!);
    } finally {
      timers.mockRestore();
    }
    await slotLeft();
    expect(economy('pc')?.reaction ?? false).toBe(false);
    // Too late: the card is gone.
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toEqual({ ok: false, error: 'That reaction is over' });
    await slotLeft();

    for (const who of WHO) heard[who] = [];
    await setTokens((t) => t);
    const again = await set();
    await until(() => offersTo('alice').length === 1, 'the second card');
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'skip' })).toEqual({ ok: true });
    await goesOn(again.eventId!);
    await undone(again.eventId!);
    await slotLeft();
  });

  it('spends one reaction and one slot where the answer is sent twice', async () => {
    await setSheet(aliceId, reactor());
    const { eventId } = await set();
    await until(() => offersTo('alice').length === 1, 'the card');
    const answer = { id: offersTo('alice')[0].id, choice: 'use' };
    const both = await Promise.all([ask('alice', 'reaction.resolve', answer), ask('gm', 'reaction.resolve', answer)]);
    expect(both.filter((a) => a.ok)).toHaveLength(1);
    expect(both.find((a) => !a.ok)).toEqual({ ok: false, error: 'That reaction is over' });
    await goesOn(eventId!);
    if (slot) expect((await slotsOf(aliceId))[slot as 1 | 3]!.expended).toBe(1);
  });

  it('asks nobody whose reaction is spent, who is incapacitated, confused or surprised', async () => {
    const asksNobody = async () => {
      for (const who of WHO) heard[who] = [];
      await setTokens((t) => t);
      const { eventId } = await set();
      await goesOn(eventId!);
      await quiet();
      expect([...offersTo('alice'), ...offersTo('gm')]).toEqual([]);
    };
    await setSheet(aliceId, reactor());
    const mark = (change: Partial<CombatantEntry>) => {
      const state = getState(campaignId);
      Object.assign(state.combatants.find((c) => c.tokenId === 'pc')!, change);
      setState(campaignId, state);
    };
    mark({ economy: { action: false, bonus: false, reaction: true, movementFt: 0 } });
    await asksNobody();
    fight();
    mark({ surprised: true });
    await asksNobody();
    fight();
    await setSheet(aliceId, { ...reactor(), conditions: ['incapacitated'] });
    await asksNobody();
    await setSheet(aliceId, reactor());
    expect(await ask('gm', 'effect.apply', { targets: [{ characterId: aliceId }], sourceTokenId: 'orc', effect: srdSpellEffect('Confusion') })).toMatchObject({ ok: true });
    await asksNobody();
  });

  it('asks nobody where the one who acts is hidden, invisible or the reactor blinded, on another map, or secret', async () => {
    await setSheet(aliceId, reactor());
    const asksNobody = async (change: (t: Tok) => Tok, extra = set) => {
      for (const who of WHO) heard[who] = [];
      await setTokens(change);
      const { eventId } = await extra();
      await goesOn(eventId!);
      await quiet();
      expect([...offersTo('alice'), ...offersTo('gm')]).toEqual([]);
    };
    const orc = (change: object) => (t: Tok) => (t.id === 'orc' ? { ...t, ...change } : t);
    await asksNobody(orc({ visible: false }));
    await asksNobody(orc({ conditions: ['invisible'] }));
    await asksNobody((t) => (t.id === 'pc' ? { ...t, conditions: ['blinded'] } : t));
    if (waits) {
      const state = getState(campaignId);
      state.combatants.find((c) => c.tokenId === 'pc')!.mapId = otherMapId;
      setState(campaignId, state);
      await asksNobody((t) => t);
    }
  });

  it('asks nobody in manual mode, nor outside a fight', async () => {
    await setSheet(aliceId, reactor());
    await automation({ effects: 'auto', reactions: 'manual' });
    await goesOn((await set()).eventId!);
    await automation({ effects: 'auto' });
    clearState(campaignId);
    await goesOn((await set()).eventId!);
    await quiet();
    expect(offersTo('gm')).toEqual([]);
  });
});

describe('a mapped reaction that does not say it needs sight', () => {
  it.each([
    ['castSpell', { on: 'castSpell', do: 'counter', level: 9 }, () => fireball()],
    ['allyAttacked', { on: 'allyAttacked', do: 'disadvantage' }, () => orcAttack('dog')],
    ['damaged', { on: 'damaged', do: 'save', ability: 'dex', dice: { count: 1, sides: 6 }, type: 'fire' }, () => orcAttack('pc')],
  ] as const)('is offered at %s only against who the reactor sees, all the same', async (_on, reaction, set) => {
    const effects = [{ name: 'Steel Ward', source: { kind: 'feature', name: 'Steel Ward' }, modifiers: [{ kind: 'reaction', reaction }] }];
    await setSheet(aliceId, { ...plain(), featuresAndTraits: [{ name: 'Steel Ward', effects }] });
    await setTokens((t) => (t.id === 'orc' ? { ...t, conditions: ['invisible'] } : t));
    const { eventId } = await set();
    await until(() => last('gm', eventId!)?.stage === 'applied' || offersTo('gm').length > 0, 'the event');
    await quiet();
    expect(offersTo('gm')).toEqual([]);
    await setTokens((t) => t);
    await set();
    await until(() => offersTo('alice').length === 1, 'the card against one in sight');
  });
});

describe('two that can answer the same', () => {
  it('Counterspell: both are asked at once in the order of the fight; the first that works closes the other\'s card, unspent', async () => {
    await setSheet(aliceId, counterMage());
    await setSheet(bobId, counterMage());
    const { eventId } = await fireball();
    await until(() => offersTo('gm').length === 2 && offersTo('alice').length === 1 && offersTo('bob').length === 1, 'both cards');
    expect(offersTo('gm').map((o) => o.reactorTokenId)).toEqual(['bob', 'pc']);
    // Neither player hears of the other's.
    expect(offersTo('alice').map((o) => o.reactorTokenId)).toEqual(['pc']);
    expect(offersTo('bob').map((o) => o.reactorTokenId)).toEqual(['bob']);
    // One declines: the window stays open for the other, and nothing goes on.
    expect(await ask('bob', 'reaction.resolve', { id: offersTo('bob')[0].id, choice: 'skip' })).toEqual({ ok: true });
    await quiet();
    expect((await stored(eventId!))?.announced?.at).toBe('castSpell');
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the countered cast');

    fight();
    for (const who of WHO) heard[who] = [];
    await setSheet(aliceId, counterMage());
    const second = await fireball();
    await until(() => offersTo('gm').length === 2 && offersTo('alice').length === 1 && offersTo('bob').length === 1, 'both cards again');
    expect(await ask('bob', 'reaction.resolve', { id: offersTo('bob')[0].id, choice: 'use' })).toEqual({ ok: true });
    await until(() => last('gm', second.eventId!)?.stage === 'applied', 'the second countered cast');
    expect(resolvedTo('alice')).toEqual([{ id: offersTo('alice')[0].id, choice: 'skip', by: 'dm' }]);
    expect((await slotsOf(aliceId))[3]!.expended).toBe(0);
    expect(economy('pc')?.reaction ?? false).toBe(false);
  });

  it('Protection: one disadvantage is enough, the other keeps its reaction', async () => {
    await setSheet(aliceId, guard());
    await setSheet(bobId, guard());
    const { eventId } = await orcAttack('dog', {}, '1d20+40');
    await until(() => offersTo('gm').length === 2 && offersTo('alice').length === 1 && offersTo('bob').length === 1, 'both cards');
    expect(await ask('bob', 'reaction.resolve', { id: offersTo('bob')[0].id, choice: 'use' })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the attack');
    expect(last('gm', eventId!)?.roll?.mode).toBe('disadvantage');
    expect(economy('bob')).toMatchObject({ reaction: true });
    expect(economy('pc')?.reaction ?? false).toBe(false);
  });

  it('Hellish Rebuke: asked once, as the damage lands, where the rest of a player\'s cast is left to the DM; nothing says that it is', async () => {
    const name = `Fireball ${runId}`;
    const spell = await prisma.spellTemplate.create({ data: { name, campaignId, level: 3, saveAbility: 'dexterity', saveEffect: 'half' } });
    try {
      await automation({ effects: 'auto', playerResults: 'apply' });
      await setSheet(aliceId, { ...casts('Wizard', name, 3, { 3: { total: 2, expended: 0 } }, 'intelligence'), proficiencyBonus: 25 });
      await setSheet(bobId, rebuker());
      // One nobody is sent: its damage is the DM's to put on.
      await setTokens((t) => (t.id === 'orc' ? { ...t, visible: false } : ['dog', 'knight'].includes(t.id) ? { ...t, position: { x: 4, y: 12 } } : t));
      const { eventId, error } = await ask('alice', 'combat.request', {
        kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['bob'], area: { shape: 'sphere', anchorX: 225, anchorY: 925, sizeFt: 10 }, ability: 'dex',
        damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'fire' }] }, spell: { name, slotLevel: 3 },
      });
      expect(error).toBeUndefined();
      await until(() => heard.bob.some(([e]) => e === 'combat.save.prompt'), 'the save prompt');
      expect(await ask('bob', 'combat.save', { eventId, tokenId: 'bob', choice: 'roll' })).toEqual({ ok: true });
      await until(() => offersTo('bob').length === 1, 'the card as the damage lands');
      expect(last('gm', eventId!)).toMatchObject({ stage: 'resolved', open: ['orc'] });
      await quiet();
      expect(last('bob', eventId!)?.stage).toBe('applied');
      expect(JSON.stringify([...heard.alice, ...heard.bob])).not.toMatch(/"open"|"orc"/);
      // Answered or not, the DM's Apply of the rest asks no second time.
      expect(await ask('bob', 'reaction.resolve', { id: offersTo('bob')[0].id, choice: 'skip' })).toEqual({ ok: true });
      expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
      await until(() => last('gm', eventId!)?.stage === 'applied', 'the rest');
      await quiet();
      expect([offersTo('bob').length, offersTo('gm').length]).toEqual([1, 1]);
    } finally {
      await prisma.spellTemplate.delete({ where: { id: spell.id } });
    }
  });

  it('Hellish Rebuke: each whom one spell damaged answers for itself', async () => {
    await setSheet(aliceId, rebuker());
    await setSheet(bobId, rebuker());
    const { eventId } = await fireball({ targetTokenIds: ['pc', 'bob'] });
    // Both saves are their players': let them fail.
    await until(() => heard.gm.filter(([e]) => e === 'combat.save.prompt').length === 2, 'the save prompts');
    for (const tokenId of ['pc', 'bob']) expect(await ask('gm', 'combat.save', { eventId, tokenId, choice: 'fail' })).toEqual({ ok: true });
    await until(() => offersTo('gm').length === 2 && offersTo('alice').length === 1 && offersTo('bob').length === 1, 'both cards');
    for (const who of ['alice', 'bob'] as const) expect(await ask(who, 'reaction.resolve', { id: offersTo(who)[0].id, choice: 'use' })).toEqual({ ok: true });
    await until(() => new Set(copies('gm').filter((e) => e.spell?.name === 'Hellish Rebuke').map((e) => e.id)).size === 2, 'two rebukes');
  });
});

describe('Counterspell', () => {
  /** The d20 of the check: every die shows `face`. */
  const withFace = async (face: number, run: () => Promise<void>) => {
    const dice = jest.spyOn(Math, 'random').mockReturnValue((face - 0.5) / 20);
    try { await run(); } finally { dice.mockRestore(); }
  };

  it.each([
    // A spell of 5th level against a slot of 3rd: DC 15, Intelligence +3.
    { face: 12, countered: true }, { face: 11, countered: false },
  ])('asks a check of 10 + the level for a spell above the slot: a $face + 3 against 15 counters: $countered', async ({ face, countered }) => {
    await setSheet(aliceId, counterMage());
    const { eventId } = await fireball({}, 5, 'Cone of Cold');
    await until(() => offersTo('alice').length === 1, 'the card');
    await withFace(face, async () => {
      expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use', slotLevel: 3 })).toEqual({ ok: true });
      await until(() => last('gm', eventId!)?.stage === 'applied', 'the cast over');
    });
    const [reaction] = last('gm', eventId!)!.reactions!;
    expect(reaction).toMatchObject(countered ? { cancels: true } : { failed: true });
    const roll = await prisma.diceRoll.findUniqueOrThrow({ where: { id: reaction.rollId } });
    expect(roll).toMatchObject({ kind: 'check', result: face + 3, secret: false, userId: ids.alice });
    expect((roll.breakdown as { terms?: unknown }).terms).toEqual([{ label: 'Intelligence', amount: 3, kind: 'ability', key: 'intelligence' }]);
    // The roll says neither the spell nor its level.
    expect(JSON.stringify([roll.purpose, roll.label])).not.toMatch(/Cone|5|15/);
    expect(await dogHp()).toBe(countered ? 200 : 172);
    // Tried is spent, whether or not it worked.
    expect((await slotsOf(aliceId))[3]!.expended).toBe(1);
  });

  it('needs no check with a slot of the spell\'s level', async () => {
    await setSheet(aliceId, counterMage());
    const { eventId } = await fireball({}, 5, 'Cone of Cold');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0].options).toEqual([{ key: 'spell:counterspell', name: 'Counterspell', slotLevels: [3, 5] }]);
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use', slotLevel: 5 })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the cast over');
    expect(last('gm', eventId!)?.reactions).toEqual([expect.objectContaining({ cancels: true })]);
    expect(last('gm', eventId!)?.reactions?.[0].rollId).toBeUndefined();
  });

  it.each([{ choice: 'use' as const, offers: 0 }, { choice: 'skip' as const, offers: 1 }])('offers no lasting change for a countered Remove Curse ($choice: $offers)', async ({ choice, offers }) => {
    await automation({ effects: 'suggest' });
    await setSheet(aliceId, counterMage());
    await setSheet(bobId, { ...base5e, activeEffects: [{ id: 'rot', name: 'Mummy rot', source: 'Mummy', until: null, modifiers: [], lasting: { ends: 'removeCurse', givenAt: '2026-12-26T10:00:00.000Z' } }] });
    const { eventId } = await ask('gm', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'orc', targetTokenIds: ['bob'], spell: { name: 'Remove Curse', slotLevel: 3 } });
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice, ...(choice === 'use' && { slotLevel: 3 }) })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the cast over');
    await quiet();
    expect(heard.gm.filter(([e]) => e === 'character.lasting.offer')).toHaveLength(offers);
  });

  it('ends the concentration a creature began with the cast', async () => {
    const held = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'orc')!.creatureState?.concentration?.spell;
    await setSheet(aliceId, counterMage());
    const { eventId } = await fireball({ ability: 'wis', damage: undefined }, 3, 'Hold Person');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await held()).toBe('Hold Person');
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use', slotLevel: 3 })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the cast over');
    await quiet();
    expect(await held()).toBeUndefined();
  });

  it('tells the spell and its level to the DM, and to the player only where the table shows its numbers', async () => {
    await setSheet(aliceId, counterMage());
    await fireball({}, 5, 'Cone of Cold');
    await until(() => offersTo('gm').length === 1 && offersTo('alice').length === 1, 'the card');
    expect(offersTo('gm')[0].text).toBe('Orc casts Cone of Cold (level 5) near Aldra.');
    expect(JSON.stringify(heard.alice)).not.toMatch(/Cone of Cold|level 5|"slotLevel"/);
    clearOffers();
    for (const who of WHO) heard[who] = [];
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: true } });
    await fireball({}, 5, 'Cone of Cold');
    await until(() => offersTo('alice').length === 1, 'the card with its numbers');
    expect(offersTo('alice')[0].text).toBe('Orc casts Cone of Cold (level 5).');
  });

  it('is not offered beyond 60 feet, to the caster\'s own side, nor for a spell cast with Subtle Spell', async () => {
    await setSheet(aliceId, counterMage());
    const over = async (id: string) => { await until(() => ['applied', 'resolved'].includes(last('gm', id)?.stage ?? ''), 'the cast'); await quiet(); };
    await setTokens((t) => (t.id === 'orc' ? { ...t, position: { x: 14, y: 1 } } : t));
    await over((await fireball()).eventId!);
    expect(offersTo('gm')).toEqual([]);
    await setTokens((t) => (t.id === 'orc' ? { ...t, position: { x: 13, y: 1 } } : t));
    await fireball();
    await until(() => offersTo('gm').length === 1, 'the card at 60 feet');
    clearOffers();
    for (const who of WHO) heard[who] = [];
    await setTokens((t) => t);
    await over((await ask('gm', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'bob', targetTokenIds: [], spell: { name: 'Misty Step', slotLevel: 2 } })).eventId!);
    expect(offersTo('gm')).toEqual([]);
    const sorcerer = { ...plain(), classes: [{ name: 'Sorcerer', level: 5 }], featuresAndTraits: [], choices: { 'class:sorcerer:metamagic': ['Subtle Spell'] } };
    await setSheet(bobId, sorcerer);
    await captain(counterMage());
    const subtle = await ask('gm', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'bob', targetTokenIds: [], spell: { name: 'Misty Step', slotLevel: 2 }, casting: { metamagic: ['Subtle Spell'] } });
    // Known or not, the request is judged by the sheet's own rule; where it is let through no card follows.
    if (subtle.ok) await over(subtle.eventId!);
    expect(offersTo('gm')).toEqual([]);
  });

  it('stops every kind of cast: healing, an effect, one only told', async () => {
    await setSheet(aliceId, counterMage());
    const common = { mapId, actorTokenId: 'orc', targetTokenIds: ['knight'] };
    for (const request of [
      { kind: 'heal', ...common, heal: { expression: '1d8+3' }, spell: { name: 'Cure Wounds', slotLevel: 1 } },
      { kind: 'effect', ...common, spell: { name: 'Bless', slotLevel: 1 } },
      { kind: 'cast', ...common, targetTokenIds: [], spell: { name: 'Misty Step', slotLevel: 2 } },
      { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'dog', roll: { expression: '1d1+29' }, damage: { expression: '1d1' }, spell: { name: 'Fire Bolt' } },
    ]) {
      fight();
      await setSheet(aliceId, counterMage());
      for (const who of WHO) heard[who] = [];
      const { eventId } = await ask('gm', 'combat.request', request);
      await until(() => offersTo('alice').length === 1, `the card for ${request.kind}`);
      expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toEqual({ ok: true });
      await until(() => last('alice', eventId!)?.stage === 'applied', `the ${request.kind} countered`);
      expect(last('alice', eventId!)?.reactions).toEqual([expect.objectContaining({ name: 'Counterspell', cancels: true })]);
      expect(await prisma.diceRoll.count({ where: { combatEventId: eventId } })).toBe(0);
    }
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
  });

  /** What bob is asked to have ready: he can be countered by the Captain, casts `spell` on himself and holds `temporary` hit points of an older cast of it. */
  const bobCasts = async (spell: string, level: number, sheet: object = {}) => {
    await captain(counterMage());
    await setSheet(bobId, { ...casts('Wizard', spell, level, { [level]: { total: 2, expended: 0 } }, 'intelligence'), ...sheet });
    const effect = spellEffectFor(spell, [], level)!;
    const { eventId } = await ask('bob', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'bob', targetTokenIds: [], spell: { name: spell, slotLevel: level } });
    await until(() => offersTo('gm').length === 1, 'the card');
    return {
      eventId: eventId!,
      apply: () => ask('bob', 'effect.apply', { targets: [{ characterId: bobId }], sourceCharacterId: bobId, effect, castEventId: eventId }) as Promise<{ ok: boolean; applied?: string[] }>,
      answer: async (choice: string) => {
        expect(await ask('gm', 'reaction.resolve', { id: offersTo('gm')[0].id, choice })).toEqual({ ok: true });
        await until(() => ['applied', 'resolved'].includes(last('gm', eventId!)?.stage ?? ''), 'the cast over');
        await quiet();
      },
    };
  };
  const olderRow = (spell: string, level: number, over: object = {}) => prisma.activeEffect.create({
    data: { campaignId, targetCharacterId: bobId, sourceCharacterId: bobId, appliedById: ids.bob, effect: toJson(spellEffectFor(spell, [], level)!), createdAt: new Date(Date.now() - 60_000), ...over },
  });
  const rowsNow = () => prisma.activeEffect.findMany({ where: { campaignId } });
  const pointsOf = async () => {
    const { temporary, temporaryFrom } = ((await prisma.character.findUniqueOrThrow({ where: { id: bobId } })).data as { hp: { temporary: number; temporaryFrom?: { effectId: string } } }).hp;
    return { temporary, from: temporaryFrom?.effectId };
  };

  it.each(['use', 'skip'])('puts the caster\'s own effect on at once, and takes it off with its temporary hit points on a counter (%s)', async (choice) => {
    const older = await olderRow('False Life', 1);
    const cast = await bobCasts('False Life', 1, { hp: { maximum: 300, current: 300, temporary: 2, temporaryFrom: { effectId: older.id, amount: 5 } } });
    const answer = await cast.apply();
    expect(answer).toEqual({ ok: true, applied: [expect.any(String)], pending: [] });
    const [id] = answer.applied!;
    expect((await rowsNow()).map((r) => r.id)).toEqual([id]);
    expect(id).not.toBe(older.id);
    const { temporary } = await pointsOf();
    expect(temporary).toBeGreaterThan(4);
    await cast.answer(choice);
    expect((await rowsNow()).map((r) => r.id)).toEqual([choice === 'use' ? older.id : id]);
    expect(await pointsOf()).toEqual(choice === 'use' ? { temporary: 2, from: older.id } : { temporary, from: id });
  });

  it('puts nothing on where the counter came first', async () => {
    const cast = await bobCasts('False Life', 1);
    await cast.answer('use');
    expect(await cast.apply()).toEqual({ ok: true, applied: [], pending: [] });
    expect([await rowsNow(), await pointsOf()]).toEqual([[], { temporary: 0, from: undefined }]);
  });

  it('gives back no temporary hit points lost while the card was open', async () => {
    const cast = await bobCasts('False Life', 1, { hp: { maximum: 300, current: 300, temporary: 3 } });
    await cast.apply();
    const { temporary } = await pointsOf();
    expect(await ask('gm', 'character.hp.update', { characterId: bobId, delta: -(temporary - 1) })).toMatchObject({ ok: true });
    expect(await pointsOf()).toMatchObject({ temporary: 1 });
    await cast.answer('use');
    expect([await rowsNow(), await pointsOf()]).toEqual([[], { temporary: 1, from: undefined }]);
  });

  it.each([['Longstrider', 1, false], ['Blur', 2, true]] as const)('a countered recast of %s: the older one comes back unless the new concentration ended it (level %s, concentration %s)', async (spell, level, concentration) => {
    const older = await olderRow(spell, level, { remainingRounds: 4, clockTokenId: 'bob', ...(concentration && { concentrationOf: bobId }) });
    const cast = await bobCasts(spell, level, concentration ? { concentration: { spell } } : {});
    await cast.apply();
    expect((await rowsNow()).map((r) => r.id)).not.toContain(older.id);
    // A round goes by on the new one while the card is open.
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { remainingRounds: { decrement: 1 } } });
    await cast.answer('use');
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: bobId } });
    expect((data as { concentration?: unknown }).concentration ?? null).toBeNull();
    expect(await rowsNow()).toEqual(concentration ? [] : [expect.objectContaining({ id: older.id, remainingRounds: 3, clockTokenId: 'bob', createdAt: older.createdAt })]);
  });

  it('a character another player controls attacks with a spell once the card is answered', async () => {
    await captain(counterMage());
    // Handed over with the Captain in place (setTokens starts from the plain board).
    const board = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Tok[];
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(board.map((t) => (t.id === 'bob' ? { ...t, controlledBy: ids.alice } : t))) } });
    await setSheet(bobId, casts('Wizard', 'Fire Bolt', 1, { 1: { total: 2, expended: 0 } }, 'intelligence'));
    const { eventId, ...answer } = await ask('alice', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'bob', targetTokenId: 'orc', roll: { expression: '1d1+29' }, damage: { expression: '1d1+9', parts: [{ expression: '1d1+9', type: 'fire' }] }, spell: { name: 'Fire Bolt', slotLevel: 1 } });
    expect(answer).toMatchObject({ ok: true });
    await until(() => offersTo('gm').length === 1, 'the card');
    expect(await ask('gm', 'reaction.resolve', { id: offersTo('gm')[0].id, choice: 'skip' })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the attack');
    expect(last('gm', eventId!)).toMatchObject({ roll: { total: 30 }, targets: [{ outcome: 'hit', damage: { amount: 10 } }] });
  });

  it.each(['use', 'skip'])('a creature\'s own effect (Spiritual Weapon) is on at once, and gone again on a counter (%s)', async (choice) => {
    await setSheet(aliceId, counterMage());
    const older = await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', sourceTokenId: 'orc', appliedById: ids.gm, remainingRounds: 4, clockTokenId: 'orc', effect: toJson(spellEffectFor('Spiritual Weapon', [], 2)!), createdAt: new Date(Date.now() - 60_000) } });
    const { eventId } = await orcAttack('dog', { spell: { name: 'Spiritual Weapon', slotLevel: 2 } });
    await until(() => offersTo('alice').length === 1, 'the card');
    const put = () => ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }], sourceTokenId: 'orc', effect: spellEffectFor('Spiritual Weapon', [], 2), castEventId: eventId }) as Promise<{ ok: boolean; applied?: string[] }>;
    const { applied } = await put();
    expect((await rowsNow()).map((r) => r.id)).toEqual(applied);
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the cast over');
    await quiet();
    expect((await rowsNow()).map((r) => r.id)).toEqual(choice === 'use' ? [older.id] : applied);
    // Countered before the effect came: nothing is put on.
    if (choice === 'use') expect(await put()).toMatchObject({ ok: true, applied: [] });
    expect((await rowsNow()).map((r) => r.id)).toEqual(choice === 'use' ? [older.id] : applied);
  });

  it('brings nothing back where the effect ended before the counter', async () => {
    await olderRow('Longstrider', 1);
    const cast = await bobCasts('Longstrider', 1);
    const { applied } = await cast.apply();
    expect(await ask('bob', 'effect.end', { id: applied![0] })).toEqual({ ok: true });
    await cast.answer('use');
    expect(await rowsNow()).toEqual([]);
  });

  it('ends a one-round effect when it should, though its card was open as the turn passed', async () => {
    fight('bob');
    const cast = await bobCasts('Blur', 2);
    const { applied } = await cast.apply();
    await prisma.activeEffect.updateMany({ where: { id: applied![0] }, data: { remainingRounds: 1, clockTokenId: 'bob' } });
    // Round the table to bob's next turn, past the open card.
    for (const _turn of getState(campaignId).combatants) expect(await ask('gm', 'initiative.next', { skipCards: true })).toMatchObject({ ok: true });
    await quiet();
    expect(getState(campaignId)).toMatchObject({ round: 2, currentTokenId: 'bob' });
    expect(await rowsNow()).toEqual([]);
  });

  it('closes an open card as Skip when the fight ends, and the caster\'s own effect stays', async () => {
    await captain(counterMage());
    await setSheet(bobId, casts('Wizard', 'False Life', 1, { 1: { total: 2, expended: 0 } }, 'intelligence'));
    const { eventId } = await ask('bob', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'bob', targetTokenIds: [], spell: { name: 'False Life', slotLevel: 1 } });
    await until(() => offersTo('gm').length === 1, 'the card');
    expect(await ask('bob', 'effect.apply', { targets: [{ characterId: bobId }], sourceCharacterId: bobId, effect: spellEffectFor('False Life', [], 1)!, castEventId: eventId })).toMatchObject({ ok: true });
    sockets.gm.emit('initiative.end');
    await until(() => resolvedTo('gm').length === 1, 'the card closed');
    expect(resolvedTo('gm')[0]).toMatchObject({ choice: 'skip' });
    await until(() => ['applied', 'resolved'].includes(last('gm', eventId!)?.stage ?? ''), 'the cast over');
    await quiet();
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(1);
  });

  /** bob casts Blur, told and not rolled, as his sheet does: the request, then the effect it sends itself. */
  const blurs = async () => {
    fight('bob');
    await setSheet(bobId, { ...casts('Wizard', 'Blur', 2, { 2: { total: 2, expended: 0 } }, 'intelligence'), concentration: { spell: 'Blur' } });
    await quiet();
    for (const who of WHO) heard[who] = [];
    const { eventId } = await ask('bob', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'bob', targetTokenIds: [], spell: { name: 'Blur', slotLevel: 2 } });
    await until(() => copies('bob', eventId).length === 1, 'the cast told');
    return eventId!;
  };
  /** What of the cast bob is sent, without what differs from cast to cast. */
  const toBob = (id: string) => copies('bob', id).map(({ id: _id, createdAt: _at, ...rest }: CombatEventSent & { createdAt?: string }) => rest);

  it('tells a player of a cast only told what it tells them where nobody can counter it, End turn included', async () => {
    const endTurn = () => ask('bob', 'initiative.endTurn', { tokenId: 'bob', turnId: getState(campaignId).turnId });
    const free = await blurs();
    await quiet();
    expect(offersTo('gm')).toEqual([]);
    const plainly = toBob(free);
    expect(plainly).toEqual([expect.objectContaining({ kind: 'cast', stage: 'applied' })]);
    const ended = await endTurn();
    expect(ended).toMatchObject({ ok: true });

    await captain(counterMage());
    const countable = await blurs();
    await until(() => offersTo('gm').length === 1, 'the card');
    expect(toBob(countable)).toEqual(plainly);
    expect(await endTurn()).toEqual(ended);
    expect(await ask('gm', 'reaction.resolve', { id: offersTo('gm')[0].id, choice: 'skip' })).toEqual({ ok: true });
    await until(() => last('gm', countable)?.stage === 'applied', 'the cast over');
    await quiet();
    // No second copy: it would say that somebody could have answered.
    expect(toBob(countable)).toEqual(plainly);
  });

  it('tells them that it was countered, with its concentration over', async () => {
    await captain(counterMage());
    const id = await blurs();
    await until(() => offersTo('gm').length === 1, 'the card');
    expect(await ask('gm', 'reaction.resolve', { id: offersTo('gm')[0].id, choice: 'use' })).toEqual({ ok: true });
    await until(() => copies('bob', id).length === 2, 'the countered cast told');
    expect(last('bob', id)?.reactions).toEqual([expect.objectContaining({ name: 'Counterspell', cancels: true })]);
    await quiet();
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: bobId } });
    expect((data as { concentration?: unknown }).concentration ?? null).toBeNull();
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
  });

  it('ends a creature\'s concentration on a countered cast only told, which no player is sent while it can be answered', async () => {
    await setSheet(aliceId, counterMage());
    const held = async () => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<{ id: string; creatureState?: { concentration?: { spell: string } } }>).find((t) => t.id === 'orc')!.creatureState?.concentration;
    const { eventId } = await ask('gm', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'orc', targetTokenIds: [], spell: { name: 'Blur', slotLevel: 2 } });
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await held()).toMatchObject({ spell: 'Blur' });
    await quiet();
    expect([...copies('alice', eventId), ...copies('bob', eventId)]).toEqual([]);
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toEqual({ ok: true });
    await until(() => last('alice', eventId!)?.stage === 'applied', 'the countered cast');
    await quiet();
    expect(await held()).toBeUndefined();
  });

  it('ends the concentration on the countered spell', async () => {
    await setSheet(aliceId, counterMage());
    await setSheet(bobId, { ...plain(), classes: [{ name: 'Wizard', level: 5 }], concentration: { spell: 'Hold Person' } });
    await captain(counterMage());
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'bob', targetTokenIds: ['dog'], ability: 'wis', dc: 12, spell: { name: 'Hold Person', slotLevel: 2 } });
    await until(() => offersTo('gm').length === 1, 'the card');
    expect(await ask('gm', 'reaction.resolve', { id: offersTo('gm')[0].id, choice: 'use' })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the countered cast');
    await quiet();
    expect(((await prisma.character.findUniqueOrThrow({ where: { id: bobId } })).data as { concentration?: unknown }).concentration ?? null).toBeNull();
  });

  it('asks the same of an area that holds nobody, and tells nobody that it did', async () => {
    await setSheet(aliceId, counterMage());
    const area = { shape: 'sphere', anchorX: 900, anchorY: 900, sizeFt: 5 };
    const { eventId } = await fireball({ targetTokenIds: [], area });
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(copies('gm', eventId)).toEqual([]);
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'skip' })).toEqual({ ok: true });
    // End turn of who asked answers the same, whoever stood in the area.
    fight('bob');
    await captain(counterMage());
    await setSheet(bobId, { ...plain(), classes: [{ name: 'Wizard', level: 5 }], spellcasting: { ability: 'intelligence' } });
    const endTurn = async (over: object) => {
      const asked = await ask('bob', 'combat.request', { kind: 'save', mapId, actorTokenId: 'bob', targetTokenIds: [], ability: 'dex', spell: { name: 'Fireball', slotLevel: 3 }, area: { ...area, ...over } });
      expect(asked).toMatchObject({ ok: true });
      await until(() => offersTo('gm').some((o) => o.eventId === asked.eventId), 'the card of the area');
      const answer = await ask('bob', 'initiative.endTurn', { tokenId: 'bob', turnId: getState(campaignId).turnId });
      expect(await ask('gm', 'reaction.resolve', { id: offersTo('gm').find((o) => o.eventId === asked.eventId)!.id, choice: 'skip' })).toEqual({ ok: true });
      return answer;
    };
    const nobody = await endTurn({});
    expect(nobody).toEqual({ ok: false, error: TURN_ATTACK_OPEN });
    // The dog stands at 2, 1 (50 pixels a square).
    expect(await endTurn({ anchorX: 125, anchorY: 75 })).toEqual(nobody);
    fight();
    await setTokens((t) => t);
    for (const who of WHO) heard[who] = [];
    await quiet();
    expect(await stored(eventId!)).toBeUndefined();
    expect([...copies('gm', eventId), ...copies('alice', eventId)]).toEqual([]);
    const moments = () => WHO.map((who) => heard[who].filter(([e]) => e === 'combat.area').length);
    expect(moments()).toEqual(WHO.map(() => 0));
    const second = await fireball({ targetTokenIds: [], area });
    await until(() => offersTo('alice').length === 1, 'the second card');
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toEqual({ ok: true });
    await until(() => last('bob', second.eventId!)?.stage === 'applied', 'the countered cast told');
    expect(last('bob', second.eventId!)).toMatchObject({ kind: 'cast', targets: [], against: null });
    // Its area went off nowhere; one that nobody counters does, once the card is closed.
    expect(moments()).toEqual(WHO.map(() => 0));
    expect(last('gm', second.eventId!)).not.toHaveProperty('area');
    await setSheet(aliceId, counterMage());
    fight();
    const third = await fireball({ targetTokenIds: ['dog'], area });
    await until(() => offersTo('alice').some((o) => o.eventId === third.eventId), 'the third card');
    expect(last('gm', third.eventId!)).not.toHaveProperty('area');
    expect(moments()).toEqual(WHO.map(() => 0));
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice').find((o) => o.eventId === third.eventId)!.id, choice: 'skip' })).toEqual({ ok: true });
    await until(() => moments().every((n) => n === 1), 'the area on every map');
  });

  describe('a cast of several attacks', () => {
    const ray = (groupId?: string) => ask('gm', 'combat.request', {
      kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'dog', roll: { expression: '1d1+29' }, damage: { expression: '1d1+9' }, spell: { name: 'Scorching Ray', slotLevel: 2 }, ...(groupId && { groupId }),
    });

    it('asks once for all of them; the later ones wait and go on with the first', async () => {
      await setSheet(aliceId, counterMage());
      const first = await ray();
      const second = await ray(first.groupId!);
      expect(second.ok).toBe(true);
      await until(() => offersTo('alice').length === 1, 'the card');
      await quiet();
      expect(offersTo('alice')).toHaveLength(1);
      expect((await stored(second.eventId!))?.announced).toMatchObject({ at: 'castSpell', behind: first.eventId });
      expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'skip' })).toEqual({ ok: true });
      await until(() => [first, second].every((r) => last('gm', r.eventId!)?.stage === 'applied'), 'both rays');
      expect(await dogHp()).toBe(180);
    });

    it('all fail with the first, and none can be added after', async () => {
      await setSheet(aliceId, counterMage());
      const first = await ray();
      const second = await ray(first.groupId!);
      await until(() => offersTo('alice').length === 1, 'the card');
      expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toEqual({ ok: true });
      await until(() => [first, second].every((r) => last('gm', r.eventId!)?.stage === 'applied'), 'both rays');
      for (const r of [first, second]) expect(last('gm', r.eventId!)?.reactions).toEqual([expect.objectContaining({ cancels: true })]);
      expect(await ray(first.groupId!)).toEqual({ ok: false, error: 'That cast is over' });
      expect(await dogHp()).toBe(200);
    });
  });
});

describe('Protection', () => {
  it('rolls the attack with disadvantage; advantage is cancelled', async () => {
    for (const [expression, mode] of [['1d20+40', 'disadvantage'], ['2d20kh1+40', undefined]] as const) {
      fight();
      await setSheet(aliceId, guard());
      for (const who of WHO) heard[who] = [];
      const { eventId } = await orcAttack('dog', {}, expression);
      await until(() => offersTo('alice').length === 1, 'the card');
      expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toEqual({ ok: true });
      await until(() => last('gm', eventId!)?.stage === 'applied', 'the attack');
      expect(last('gm', eventId!)?.roll?.mode).toBe(mode);
    }
  });

  it('is for another creature within 5 feet, a shield in use, and an attacker of the other side', async () => {
    const nobody = async (target: string, by = 'orc') => {
      for (const who of WHO) heard[who] = [];
      const { eventId } = await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: by, targetTokenId: target, roll: { expression: '1d1+1' } });
      await until(() => ['applied', 'resolved'].includes(last('gm', eventId!)?.stage ?? ''), 'the attack');
      await quiet();
      expect(offersTo('gm')).toEqual([]);
    };
    await setSheet(aliceId, guard());
    await nobody('pc');
    await nobody('bob');
    await nobody('dog', 'bob');
    await setSheet(aliceId, { ...guard(), inventory: [{ ...guard().inventory[0], equipped: false }] });
    await nobody('dog');
  });

  it('is not offered for a creature its player is not sent: nothing says that it stands there', async () => {
    await setSheet(aliceId, guard());
    await setTokens((t) => (t.id === 'dog' ? { ...t, visible: false } : t));
    const { eventId } = await orcAttack('dog');
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the attack');
    await quiet();
    expect(offersTo('alice')).toEqual([]);
  });

  it('keeps the attacker\'s player\'s attack to the DM until it is rolled, and refuses their End turn meanwhile', async () => {
    // The knight's side has a guard of its own: an NPC sheet the DM plays.
    const npcId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: 'Captain', gameSystem: 'FIFTH_EDITION', npc: true, data: toJson(guard()) } })).id;
    await setTokens((t) => (t.id === 'knight' ? { ...t, characterId: npcId, statBlock: null } : t));
    fight('bob');
    const asked = await ask('bob', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'bob', targetTokenId: 'orc', roll: { expression: '1d20+40' }, damage: { expression: '1d1+4' }, weapon: { name: 'Longsword' } });
    expect(asked).toEqual({ ok: true, eventId: expect.any(String), groupId: null });
    await until(() => offersTo('gm').length === 1, 'the DM\'s card');
    expect(offersTo('gm')[0]).toMatchObject({ reactorTokenId: 'knight', text: 'Brannoc attacks Orc near you.' });
    await quiet();
    // Nothing reaches the attacker: no event, no card, not over a reload either.
    expect([...copies('bob'), ...offersTo('bob'), ...offersTo('alice')]).toEqual([]);
    expect((await openCombatEvents(campaignId, 'PLAYER', ids.bob)).filter((e) => e.id === asked.eventId)).toEqual([]);
    expect(await ask('bob', 'initiative.endTurn', { tokenId: 'bob', turnId: getState(campaignId).turnId })).toEqual({ ok: false, error: TURN_ATTACK_OPEN });
    expect(getState(campaignId).currentTokenId).toBe('bob');
    expect(await ask('gm', 'reaction.resolve', { id: offersTo('gm')[0].id, choice: 'use' })).toEqual({ ok: true });
    await until(() => last('bob', asked.eventId!)?.stage === 'resolved', 'the attack told');
    expect(last('bob', asked.eventId!)?.roll?.mode).toBe('disadvantage');
  });
});

describe('Hellish Rebuke', () => {
  it('deals 2d10 with a 1st-level slot and 4d10 with one of 3rd, half on a success, from an event of its own', async () => {
    for (const [slotLevel, dice] of [[1, '2d10'], [3, '4d10']] as const) {
      fight();
      await setSheet(aliceId, rebuker());
      for (const who of WHO) heard[who] = [];
      const { eventId } = await orcAttack('pc');
      await until(() => offersTo('gm').length === 1, 'the card');
      // The DM answers for the player: the DM's own event, applied at once.
      expect(await ask('gm', 'reaction.resolve', { id: offersTo('gm')[0].id, choice: 'use', slotLevel })).toEqual({ ok: true });
      await until(() => copies('gm').some((e) => e.id !== eventId && e.stage === 'applied'), 'the rebuke');
      const rebuke = copies('gm').filter((e) => e.id !== eventId).at(-1)!;
      expect(rebuke).toMatchObject({ kind: 'cast', spell: { name: 'Hellish Rebuke', slotLevel }, onSuccess: { damage: 'half' }, against: { dc: 14 } });
      const roll = await prisma.diceRoll.findUniqueOrThrow({ where: { id: rebuke.damage!.rollId! } });
      expect(roll.expression).toBe(dice);
      const { outcome, damage } = rebuke.targets[0];
      expect(damage!.amount).toBe(outcome === 'success' ? Math.floor(rebuke.damage!.total / 2) : rebuke.damage!.total);
      expect((await slotsOf(aliceId))[slotLevel]!.expended).toBe(1);
      // The reaction pays for it: nothing of a turn is counted.
      expect(economy('pc')).toMatchObject({ reaction: true, action: false });
    }
  });

  it('is not offered before the damage is applied, on a miss, at 0 hit points, beyond 60 feet or on its own damage', async () => {
    await setSheet(aliceId, rebuker());
    const settled = async (id: string, stage: string) => { await until(() => last('gm', id)?.stage === stage, stage); await quiet(); };
    await automation({ effects: 'suggest' });
    const waiting = await orcAttack('pc');
    await settled(waiting.eventId!, 'resolved');
    expect(offersTo('gm')).toEqual([]);
    expect(await ask('gm', 'combat.apply', { eventId: waiting.eventId })).toEqual({ ok: true });
    await until(() => offersTo('gm').length === 1, 'the card once it is applied');
    clearOffers();
    await automation({ effects: 'auto' });
    for (const who of WHO) heard[who] = [];
    await settled((await orcAttack('pc', {}, '1d1+1')).eventId!, 'applied');
    await setSheet(aliceId, { ...rebuker(), hp: { maximum: 300, current: 5, temporary: 0 } });
    await settled((await orcAttack('pc')).eventId!, 'applied');
    await setSheet(aliceId, rebuker());
    await setTokens((t) => (t.id === 'orc' ? { ...t, position: { x: 14, y: 1 } } : t));
    await settled((await orcAttack('pc')).eventId!, 'applied');
    expect(offersTo('gm')).toEqual([]);
  });
});

describe('Deflect Missiles', () => {
  const shot = (extra: Record<string, unknown> = {}) => orcAttack('pc', { weapon: { name: 'Shortbow' }, weaponAttack: { range: 80 }, ...extra });

  it('takes 1d10 + 3 + 5 off the damage of a ranged weapon attack', async () => {
    await setSheet(aliceId, monk());
    const { eventId } = await shot();
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0].options).toEqual([{ key: 'feature:deflect missiles', name: 'Deflect Missiles' }]);
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the attack');
    const [reaction] = last('gm', eventId!)!.targets[0].reactions!;
    const roll = await prisma.diceRoll.findUniqueOrThrow({ where: { id: reaction.rollId } });
    expect(roll).toMatchObject({ expression: '1d10+8', purpose: 'Deflect Missiles', secret: false });
    expect((roll.breakdown as { terms?: unknown }).terms).toEqual([{ label: 'Dexterity', amount: 3, kind: 'ability', key: 'dexterity' }, { label: 'Deflect Missiles', amount: 5, kind: 'feature', key: 'class:monk' }]);
    expect(reaction).toMatchObject({ name: 'Deflect Missiles', damage: 'less', reduced: roll.result });
    const left = Math.max(0, 20 - roll.result);
    expect(last('gm', eventId!)?.targets[0].damage).toMatchObject({ amount: left, applied: true });
    expect(await hpOf(aliceId)).toBe(300 - left);
    // The players are sent the reaction, not the number: it stands on the roll.
    expect(last('bob', eventId!)?.targets[0].reactions?.[0]).not.toHaveProperty('reduced');
  });

  it('is not offered against a melee attack, a spell or one that nothing says is ranged; the SRD\'s table tells a bow', async () => {
    await setSheet(aliceId, monk());
    for (const attack of [{ weaponAttack: { range: 5 }, weapon: { name: 'Longsword' } }, { spell: { name: 'Fire Bolt' }, weapon: undefined, weaponAttack: undefined }, { weapon: { name: 'Claw' }, weaponAttack: undefined }]) {
      const { eventId } = await shot(attack);
      await until(() => last('gm', eventId!)?.stage === 'applied', 'the attack');
    }
    await quiet();
    expect(offersTo('gm')).toEqual([]);
    await shot({ weaponAttack: undefined });
    await until(() => offersTo('alice').length === 1, 'the card');
  });
});

describe('Uncanny Dodge', () => {
  it('needs an attacker the rogue sees', async () => {
    await setSheet(aliceId, { ...plain(), classes: [{ name: 'Rogue', level: 5 }] });
    await setTokens((t) => (t.id === 'orc' ? { ...t, conditions: ['invisible'] } : t));
    const { eventId } = await orcAttack('pc');
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the attack');
    expect(offersTo('gm')).toEqual([]);
    await setTokens((t) => t);
    await orcAttack('pc');
    await until(() => offersTo('alice').length === 1, 'the card');
  });
});

describe('a stat block\'s Parry', () => {
  const strike = (total: number, extra: Record<string, unknown> = {}) => ask('bob', 'combat.request', {
    kind: 'attack', mapId, actorTokenId: 'bob', targetTokenId: 'knight', roll: { expression: `1d1+${total - 1}` }, damage: { expression: '1d1+4' }, weapon: { name: 'Longsword' }, weaponAttack: { range: 5 }, ...extra,
  });

  it('adds 2 to AC 18 against a melee attack of 19, asked of the DM alone; the attacker reads a miss and no name', async () => {
    fight('bob');
    const { eventId } = await strike(19);
    await until(() => offersTo('gm').length === 1, 'the DM\'s card');
    expect(offersTo('gm')[0]).toMatchObject({ reactorTokenId: 'knight', options: [{ key: 'statblock:parry', name: 'Parry' }] });
    await quiet();
    expect(offersTo('bob')).toEqual([]);
    expect(copies('bob', eventId).map((e) => e.stage)).toEqual(['rolled']);
    expect(await ask('gm', 'reaction.resolve', { id: offersTo('gm')[0].id, choice: 'use' })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.targets[0].outcome === 'miss', 'the miss');
    expect(last('gm', eventId!)?.targets[0]).toMatchObject({ ac: 20, reactions: [{ name: 'Parry', hidden: true, ac: 20 }] });
    expect(economy('knight')).toMatchObject({ reaction: true });
    await until(() => last('bob', eventId!)?.targets[0].outcome === 'miss', 'Brannoc\'s miss');
    expect(JSON.stringify(heard.bob.filter(([e]) => e === 'combat.event'))).not.toMatch(/Parry|"reactions"|dmWindow/);
    // Against that one attack: no effect stays on the knight.
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
  });

  it('is the DM\'s to take also where a player controls the creature, who is not told of an open card', async () => {
    fight('orc');
    await setTokens((t) => (t.id === 'knight' ? { ...t, controlledBy: ids.alice, disposition: 'friendly' } : t));
    const { eventId } = await orcAttack('knight', { weapon: { name: 'Greataxe' } }, '1d1+17');
    await until(() => offersTo('gm').length === 1, 'the DM\'s card');
    await quiet();
    expect(offersTo('alice')).toEqual([]);
    expect(last('alice', eventId!)?.stage).toBe('rolled');
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('gm')[0].id, choice: 'use' })).toMatchObject({ ok: false });
    expect(await ask('gm', 'reaction.resolve', { id: offersTo('gm')[0].id, choice: 'skip' })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the hit');
    expect(last('gm', eventId!)).not.toHaveProperty('dmWindow');
  });

  it('is not offered against a ranged attack, an attacker it does not see, or without a melee weapon', async () => {
    fight('bob');
    const nobody = async (extra: Record<string, unknown> = {}) => {
      const { eventId } = await strike(19, extra);
      await until(() => last('gm', eventId!)?.stage === 'resolved', 'the hit');
      expect(offersTo('gm')).toEqual([]);
    };
    await nobody({ weapon: { name: 'Longbow' }, weaponAttack: { range: 150 } });
    await setTokens((t) => (t.id === 'bob' ? { ...t, conditions: ['invisible'] } : t));
    await nobody();
    await setTokens((t) => (t.id === 'knight' ? { ...t, statBlock: { ...KNIGHT, actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target.' }] } } : t));
    await nobody();
  });
});

describe('several windows of one event', () => {
  it('opens them one after the other: the cast, the creature next to the guard, then the hit itself', async () => {
    await setSheet(aliceId, counterMage());
    await setSheet(bobId, guard());
    const { eventId } = await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'dog', roll: { expression: '1d20+40' }, damage: { expression: '1d1+4' }, spell: { name: 'Fire Bolt' } });
    await until(() => offersTo('alice').length === 1, 'the cast\'s card');
    await quiet();
    expect(offersTo('gm')).toHaveLength(1);
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'skip' })).toEqual({ ok: true });
    await until(() => offersTo('bob').length === 1, 'the guard\'s card');
    expect((await stored(eventId!))?.announced?.at).toBe('allyAttacked');
    expect(await prisma.diceRoll.count({ where: { combatEventId: eventId } })).toBe(0);
    expect(await ask('bob', 'reaction.resolve', { id: offersTo('bob')[0].id, choice: 'use' })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the attack');
    expect(last('gm', eventId!)?.roll?.mode).toBe('disadvantage');
  });

  it('skips every window where the DM resolves the event at once, also after a restart dropped the cards', async () => {
    await setSheet(aliceId, counterMage());
    await setSheet(bobId, guard());
    const { eventId } = await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'dog', roll: { expression: '1d1+29' }, damage: { expression: '1d1+4' }, spell: { name: 'Fire Bolt' }, stopAfterHit: true });
    await until(() => offersTo('alice').length === 1, 'the card');
    clearOffers();
    expect(await ask('gm', 'combat.resolve', { eventId })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the attack');
    expect(await dogHp()).toBe(195);
    expect(offersTo('bob')).toEqual([]);
  });

  it('goes on as if all had skipped once it is read again with its cards lost in a restart, once however many read it; one with a card waits on', async () => {
    await setSheet(aliceId, counterMage());
    const ray = (groupId?: string) => ask('gm', 'combat.request', {
      kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'dog', roll: { expression: '1d1+29' }, damage: { expression: '1d1+9' }, spell: { name: 'Scorching Ray', slotLevel: 2 }, ...(groupId && { groupId }),
    });
    const first = await ray();
    const second = await ray(first.groupId!);
    await until(() => offersTo('alice').length === 1, 'the card');
    for (const who of WHO) sockets[who].emit('reactions.request_state');
    await quiet();
    for (const r of [first, second]) expect((await stored(r.eventId!))?.announced).toBeDefined();
    clearOffers();
    for (const who of WHO) sockets[who].emit('reactions.request_state');
    await until(() => [first, second].every((r) => last('gm', r.eventId!)?.stage === 'applied'), 'both rays');
    await quiet();
    expect(await dogHp()).toBe(180);
    expect((await slotsOf(aliceId))[3]!.expended).toBe(0);
  });

  it('rolls the damage of the bonus attack a feature opened once its window is over', async () => {
    const npcId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: 'Captain', gameSystem: 'FIFTH_EDITION', npc: true, data: toJson(guard()) } })).id;
    await setTokens((t) => (t.id === 'knight' ? { ...t, characterId: npcId, statBlock: null } : t));
    await automation({ effects: 'auto', standardActions: 'auto' });
    const hook = { on: 'attackAction', with: [{ names: ['glaive'] }], unlock: { do: 'attack', with: [{ names: ['glaive'] }], dice: { count: 1, sides: 4 } } };
    await setSheet(bobId, { ...plain(), featuresAndTraits: [{ name: 'Test Feat', effects: [{ name: 'Test Feat', source: { kind: 'feature', name: 'Test Feat' }, modifiers: [{ kind: 'bonusAttack', hook }] }] }] });
    fight('bob');
    const swing = async (extra: object) => {
      const asked = await ask('bob', 'combat.request', {
        kind: 'attack', mapId, actorTokenId: 'bob', targetTokenId: 'orc', roll: { expression: '1d1+29' }, damage: { expression: '1d10+4', parts: [{ expression: '1d10+4', type: 'slashing' }], weapon: true },
        weapon: { name: 'Glaive' }, weaponAttack: { range: 10, properties: ['heavy', 'reach', 'two-handed'], twoHanded: true }, ...extra,
      });
      expect(asked).toMatchObject({ ok: true });
      await until(() => offersTo('gm').some((o) => o.eventId === asked.eventId), 'the card');
      expect(await ask('gm', 'reaction.resolve', { id: offersTo('gm').find((o) => o.eventId === asked.eventId)!.id, choice: 'skip' })).toEqual({ ok: true });
      await until(() => !!last('gm', asked.eventId!)?.damage, 'the damage');
      return (await prisma.diceRoll.findUniqueOrThrow({ where: { id: last('gm', asked.eventId!)!.damage!.rollId! } })).expression;
    };
    expect(await swing({})).toBe('1d10+4');
    expect(await swing({ bonus: 'unlocked' })).toBe('1d4+4');
  });

  it('lets the turn pass for the DM who skips the cards, the event resolved first', async () => {
    await setSheet(aliceId, counterMage());
    await setSheet(bobId, guard());
    const { eventId } = await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'dog', roll: { expression: '1d1+29' }, damage: { expression: '1d1+4' }, spell: { name: 'Fire Bolt' } });
    await until(() => offersTo('alice').length === 1, 'the card');
    sockets.gm.emit('initiative.next', { skipCards: true });
    await until(() => getState(campaignId).currentTokenId !== 'orc', 'the turn passed');
    expect((await stored(eventId!))?.stage).toBe('applied');
  });

  it('closes an event whose target is gone meanwhile, with nothing rolled', async () => {
    await setSheet(aliceId, guard());
    const { eventId } = await orcAttack('dog');
    await until(() => offersTo('alice').length === 1, 'the card');
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().filter((t) => t.id !== 'dog')) } });
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'skip' })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the event closed');
    expect(last('gm', eventId!)?.roll).toBeUndefined();
  });
});
