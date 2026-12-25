/**
 * What an attack or a cast takes of the turn, over real sockets (services/combatCosts.ts, turnCosts.ts, frenzy.ts): the
 * action, Extra Attack and Multiattack counted, bonus attacks, Haste, Action Surge, rays, prepared spells, the three modes
 * of `automation.standardActions`, giving back, Help and Frenzy.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { emitCharacterUpdated } from '../utils';
import { clearState, getState, setState, type CombatantEntry, type TurnEconomy } from '../initiativeState';
import { HELPED_AGAINST } from '../../services/turnEconomy';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, otherId: string, campaignId: string, mapId: string, charId: string;
let gm: ClientSocket, player: ClientSocket, other: ClientSocket;
const orders: Record<'gm' | 'player' | 'other', Array<{ combatants: Array<{ tokenId: string; economy: TurnEconomy }> }>> = { gm: [], player: [], other: [] };
const hooks: Array<{ to: string; text: string }> = [];

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; eventId?: string; groupId?: string | null; warning?: string; economy?: TurnEconomy };
const call = async (socket: ClientSocket, event: string, payload: unknown): Promise<Answer> => {
  const answer = await socket.timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return call(socket, event, payload);
};
async function until<T>(read: () => Promise<T> | T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; ; i++) {
    const value = await read();
    if (ok(value) || i > 60) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
}

const classes = (name: string, level: number, extra: Extra = {}) => ({ level, classes: [{ name, level, ...extra }] });
const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const sheet = (extra: Extra = {}) => ({
  characterName: 'Brann', race: 'Human', proficiencyBonus: 3, hp: { current: 40, maximum: 40, temporary: 0 },
  stats: { strength: score(16), dexterity: score(14), constitution: score(14), intelligence: score(16), wisdom: score(12), charisma: score(14) },
  ...classes('Fighter', 5), ...extra,
});
const setSheet = (extra: Extra) => prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet(extra)) } });
const automation = (standardActions: string, more: Extra = {}) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson({ standardActions, ...more }) } });

const TROLL = {
  creatureType: 'Large giant', ac: 10,
  actions: [
    { name: 'Multiattack', description: 'The troll makes three attacks: one with its bite and two with its claws.' },
    { name: 'Bite', description: 'Melee Weapon Attack: +7 to hit' }, { name: 'Claw', description: 'Melee Weapon Attack: +7 to hit' },
  ],
  legendaryActions: [{ name: 'Tail Attack', description: 'The creature makes a tail attack.' }],
};
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', hp: { current: 900, max: 900, temp: 0 }, ...extra,
});
const place = (changes: Record<string, Extra> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId, hp: null, ...changes.brann }),
  tok('troll', 2, { statBlock: TROLL, ...changes.troll }),
  tok('mira', 3, { disposition: 'friendly', controlledBy: otherId, statBlock: { ac: 10 }, ...changes.mira }),
]) } });
const combatant = (tokenId: string): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null });
/** A new fight, or none, with `current` acting. */
function fight(current = 'brann', active = true): void {
  setState(campaignId, { active, round: 1, currentTokenId: active ? current : null, combatants: ['brann', 'troll', 'mira'].map(combatant), turnId: randomUUID() });
}
const economy = (id = 'brann') => getState(campaignId).combatants.find((c) => c.tokenId === id)?.economy;

const LIGHT = { range: 5, properties: ['Light', 'Finesse'] };
const swing = (extra: Extra = {}, socket = player) =>
  call(socket, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'brann', targetTokenId: 'troll', roll: { expression: '1d20+5' }, weapon: { name: 'Longsword' }, weaponAttack: { range: 5, properties: ['Versatile'] }, ...extra });
const claw = (extra: Extra = {}, socket = gm) => swing({ actorTokenId: 'troll', targetTokenId: 'brann', weapon: { name: 'Claw' }, ...extra }, socket);
const castSpell = (name: string, extra: Extra = {}, socket = player) =>
  call(socket, 'combat.request', { kind: 'cast', mapId, actorTokenId: 'brann', targetTokenIds: [], spell: { name: `${name} ${runId}`, slotLevel: 1 }, ...extra });
const ray = (extra: Extra = {}) => swing({ weapon: undefined, weaponAttack: undefined, spell: { name: `Rays ${runId}`, slotLevel: 2 }, ...extra });
const TOO_MANY = 'The attacks of this turn are used';

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 'o'].map((name) =>
    prisma.user.create({ data: { email: `costs-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Costs ${name}` } })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Costs ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  const spell = (name: string, level: number, castingTime: string, extra: Extra = {}) => ({ campaignId, name: `${name} ${runId}`, level, castingTime, classes: ['Wizard'], ...extra });
  await prisma.spellTemplate.createMany({ data: [
    spell('Bolt', 0, '1 action'), spell('Blast', 1, '1 action'), spell('Step', 1, '1 bonus action'), spell('Ward', 1, '1 reaction, which you take when you are hit'),
    spell('Rays', 2, '1 action', { projectiles: 3, projectilesPerSlot: 1 }), spell('Omen', 1, '1 minute', { ritual: true }),
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Pit', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  const connect = async (who: 'gm' | 'player' | 'other', id: string) => {
    const socket = await server.connectAndAuth(await server.loginAs(id), campaignId);
    socket.on('initiative.state', (state) => { orders[who].push(state); });
    socket.on('effect.hook', ({ text }: { text: string }) => { hooks.push({ to: who, text }); });
    return socket;
  };
  gm = await connect('gm', gmId);
  player = await connect('player', playerId);
  other = await connect('other', otherId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await automation('auto');
  await setSheet({});
  await place();
  clearState(campaignId);
  fight();
  for (const list of Object.values(orders)) list.length = 0;
  hooks.length = 0;
});

afterAll(async () => {
  for (const s of [gm, player, other]) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.spellTemplate.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.creatureTemplate.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId] } } });
});

describe('the Attack action', () => {
  it.each([[5, 2], [11, 3], [20, 4]])('of a fighter of level %i gives %i attacks, and auto refuses one more', async (level, count) => {
    await setSheet(classes('Fighter', level));
    for (let left = count - 1; left >= 0; left--) {
      expect(await swing()).toMatchObject({ ok: true });
      expect(economy()).toMatchObject({ action: true, bonus: false, attacks: { left, of: count } });
    }
    const events = await prisma.combatEvent.count({ where: { campaignId } });
    expect(await swing()).toEqual({ ok: false, error: TOO_MANY });
    // Refused: nothing taken, nothing stored.
    expect(economy()!.counted).toHaveLength(count);
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(events);
  });

  it('is sent to the token\'s player and the DM, and to nobody else', async () => {
    expect((await swing()).ok).toBe(true);
    const of = async (who: keyof typeof orders) => (await until(() => orders[who].at(-1)?.combatants.find((c) => c.tokenId === 'brann')?.economy, (e) => e?.action === true))!;
    expect((await of('gm')).attacks).toEqual({ left: 1, of: 2 });
    expect((await of('player')).attacks).toEqual({ left: 1, of: 2 });
    expect(Object.keys(await of('other')).filter((k) => ['attacks', 'bonusAttacks', 'hasteUsed', 'surged', 'counted'].includes(k))).toEqual([]);
  });

  it('is only warned about in suggest, not touched by hand, and never refused to the DM', async () => {
    await setSheet(classes('Fighter', 1));
    await automation('suggest');
    expect((await swing()).warning).toBeUndefined();
    expect(await swing()).toMatchObject({ ok: true, warning: TOO_MANY });
    await automation('auto');
    expect(await swing({}, gm)).toMatchObject({ ok: true, warning: TOO_MANY });
    fight();
    await automation('manual');
    for (let i = 0; i < 2; i++) expect((await swing()).warning).toBeUndefined();
    expect(economy()).toBeUndefined();
  });

  it('keeps the slot in suggest where the player says so', async () => {
    await automation('suggest');
    expect((await swing({ spend: false })).ok).toBe(true);
    expect(economy()).toMatchObject({ action: false });
  });

  it('counts nothing outside a fight, nor off the creature\'s own turn', async () => {
    fight('brann', false);
    for (let i = 0; i < 3; i++) expect((await swing()).ok).toBe(true);
    expect(economy()).toBeUndefined();
    fight('troll');
    for (let i = 0; i < 3; i++) expect((await swing()).ok).toBe(true);
    expect(economy()).toBeUndefined();
  });

  it('is not touched by an opportunity attack, which takes the reaction', async () => {
    await automation('auto', { opportunityAttacks: 'manual' });
    expect((await swing({ reaction: true })).ok).toBe(true);
    expect(economy()).toMatchObject({ action: false, reaction: true });
    expect(economy()!.attacks).toBeUndefined();
  });

  it('counts a request sent twice with one id once, also at the same moment', async () => {
    const requestId = randomUUID();
    const [a, b] = await Promise.all([swing({ requestId }), swing({ requestId })]);
    expect(a.ok).toBe(true);
    expect(b).toEqual(a);
    expect(await swing({ requestId })).toEqual(a);
    expect(economy()).toMatchObject({ attacks: { left: 1, of: 2 } });
  });

  it('takes nothing for a request refused for another reason, and gives back what is undone once', async () => {
    expect((await swing({ roll: { expression: '1d20+' } })).ok).toBe(false);
    expect(economy()).toBeUndefined();
    const { eventId } = await swing();
    const undo = () => call(player, 'economy.set', { tokenId: 'brann', patch: { undo: { event: eventId } } });
    expect(await undo()).toMatchObject({ ok: true, economy: { action: false } });
    expect(economy()!.attacks).toBeUndefined();
    expect((await undo()).ok).toBe(false);
  });

  it('comes again with Action Surge, for a fighter, once a turn', async () => {
    const surge = (socket = player) => call(socket, 'economy.use', { tokenId: 'brann', action: 'actionSurge' });
    for (let i = 0; i < 2; i++) await swing();
    expect(await surge()).toMatchObject({ ok: true, economy: { action: false, surged: true } });
    for (let i = 0; i < 2; i++) expect((await swing()).ok).toBe(true);
    expect((await swing()).ok).toBe(false);
    expect((await surge()).ok).toBe(false);
    fight();
    await setSheet(classes('Wizard', 5));
    await swing();
    expect((await surge()).error).toBe('This character does not have Action Surge');
  });

  it('gets one attack more, and only one, while Haste is on the creature', async () => {
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: charId, effect: { name: 'Haste', source: { kind: 'spell', name: 'Haste' }, modifiers: [], duration: { rounds: 10 } } } });
    for (let i = 0; i < 3; i++) expect((await swing()).ok).toBe(true);
    expect(economy()).toMatchObject({ hasteUsed: true, attacks: { left: 0, of: 2 } });
    expect((await swing()).ok).toBe(false);
    // One the DM keeps hidden gives a player nothing to see.
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { hidden: true } });
    fight();
    for (let i = 0; i < 2; i++) expect((await swing()).ok).toBe(true);
    expect((await swing()).ok).toBe(false);
  });

  it('gives a grapple one of its attacks', async () => {
    await automation('auto');
    await place({ troll: { statBlock: { creatureType: 'Medium giant', ac: 10 } } });
    expect((await swing()).ok).toBe(true);
    const grapple = () => call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'troll', mapId, kind: 'grapple' });
    expect((await grapple()).ok).toBe(true);
    expect(economy()).toMatchObject({ attacks: { left: 0, of: 2 } });
    expect((await grapple()).error).toBe('The action is used this turn.');
  });
});

describe('a creature', () => {
  it('has the attacks of its Multiattack; the DM is told, not refused, past them', async () => {
    fight('troll');
    for (let left = 2; left >= 0; left--) {
      expect((await claw()).warning).toBeUndefined();
      expect(economy('troll')).toMatchObject({ action: true, attacks: { left, of: 3 } });
    }
    expect(await claw()).toMatchObject({ ok: true, warning: TOO_MANY });
  });

  it('spends no action on a legendary action, on its own turn or another\'s', async () => {
    for (const turn of ['troll', 'brann']) {
      fight(turn);
      expect((await claw({ weapon: { name: 'Tail Attack' } })).ok).toBe(true);
      expect(economy('troll')).toBeUndefined();
    }
  });
});

describe('bonus attacks', () => {
  it('an off-hand attack takes the bonus action, only after one with a light melee weapon', async () => {
    const off = { weapon: { name: 'Shortsword (Off-hand)' }, weaponAttack: LIGHT };
    expect((await swing(off)).ok).toBe(false);
    expect((await swing()).ok).toBe(true);
    expect((await swing(off)).ok).toBe(false);
    expect((await swing({ weapon: { name: 'Shortsword' }, weaponAttack: LIGHT })).ok).toBe(true);
    expect((await swing({ bonus: 'offHand' })).ok).toBe(false); // a longsword is not light
    expect(economy()).toMatchObject({ bonus: false });
    expect((await swing(off)).ok).toBe(true);
    expect(economy()).toMatchObject({ action: true, bonus: true, attacks: { left: 0, of: 2 } });
    expect((await swing(off)).error).toBe('The bonus action is used this turn');
  });

  it('a monk has one unarmed strike with Martial Arts, two with Flurry of Blows', async () => {
    const fist = { weapon: { name: 'Unarmed Strike' }, weaponAttack: { range: 5 } };
    expect((await swing({ ...fist, bonus: 'martialArts' })).error).toBe('This character does not have Martial Arts');
    await setSheet(classes('Monk', 2));
    expect((await swing({ weapon: { name: 'Quarterstaff' } })).ok).toBe(true);
    expect((await swing({ ...fist, bonus: 'martialArts' })).ok).toBe(true);
    expect((await swing({ ...fist, bonus: 'martialArts' })).ok).toBe(false);
    fight();
    await swing(fist);
    for (let i = 0; i < 2; i++) expect((await swing({ ...fist, bonus: 'flurry' })).ok).toBe(true);
    expect((await swing({ ...fist, bonus: 'flurry' })).ok).toBe(false);
  });
});

describe('a cast', () => {
  it('takes what its casting time says', async () => {
    expect((await castSpell('Blast')).ok).toBe(true);
    expect(economy()).toMatchObject({ action: true, bonus: false });
    expect(await castSpell('Blast')).toEqual({ ok: false, error: 'The action is used this turn' });
    fight();
    expect((await castSpell('Step')).ok).toBe(true);
    expect(economy()).toMatchObject({ action: false, bonus: true });
    fight('troll');
    expect((await castSpell('Ward')).ok).toBe(true);
    expect(economy()).toMatchObject({ action: false, bonus: false, reaction: true });
  });

  it('beside a bonus action spell is a cantrip or refused; suggest warns', async () => {
    expect((await castSpell('Step')).ok).toBe(true);
    expect((await castSpell('Blast')).ok).toBe(false);
    expect((await castSpell('Bolt')).ok).toBe(true);
    fight();
    await automation('suggest');
    await castSpell('Step');
    expect((await castSpell('Blast')).warning).toMatch(/only a cantrip/);
  });

  it('of several rays costs once and counts them, one more for each slot level above', async () => {
    const first = await ray();
    expect(first.ok).toBe(true);
    for (let i = 0; i < 2; i++) expect((await ray({ groupId: first.groupId })).ok).toBe(true);
    expect(economy()).toMatchObject({ action: true, bonus: false });
    expect(economy()!.counted).toHaveLength(1);
    expect((await ray({ groupId: first.groupId })).error).toBe('Every ray of this cast is made');
    // The next turn a ray of it is a cast anew.
    fight();
    expect((await ray({ groupId: first.groupId })).ok).toBe(true);
    fight();
    const higher = { spell: { name: `Rays ${runId}`, slotLevel: 3 } };
    const again = await ray(higher);
    for (let i = 0; i < 3; i++) expect((await ray({ ...higher, groupId: again.groupId })).ok).toBe(true);
    expect((await ray({ ...higher, groupId: again.groupId })).ok).toBe(false);
  });

  it('of a spell that is not prepared is refused in auto, warned about in suggest and to the DM, left alone by hand', async () => {
    const wizard = (spells: Extra[], more = classes('Wizard', 5)) => setSheet({ ...more, spellcasting: { ability: 'intelligence', spells } });
    const row = (name: string, extra: Extra = {}) => ({ name: `${name} ${runId}`, level: 1, ritual: false, ...extra });
    const told = `Blast ${runId} is not prepared`;
    await wizard([row('Blast'), row('Omen', { ritual: true })]);
    fight('brann', false);
    expect(await castSpell('Blast')).toEqual({ ok: false, error: told });
    expect(await castSpell('Blast', {}, gm)).toMatchObject({ ok: true, warning: told });
    for (const castFrom of ['scroll', 'item', 'feature']) expect((await castSpell('Blast', { castFrom })).ok).toBe(true);
    expect((await castSpell('Omen')).ok).toBe(false);
    expect((await castSpell('Omen', { castFrom: 'ritual' })).ok).toBe(true);
    expect((await castSpell('Blast', { castFrom: 'ritual' })).ok).toBe(false);
    await automation('suggest');
    expect(await castSpell('Blast')).toMatchObject({ ok: true, warning: told });
    await automation('manual');
    expect((await castSpell('Blast')).warning).toBeUndefined();
    await automation('auto');
    await wizard([row('Blast', { prepared: true })]);
    expect((await castSpell('Blast')).ok).toBe(true);
    // A second class that knows its spells.
    await wizard([row('Blast', { class: 'Sorcerer' })], { level: 6, classes: [{ name: 'Wizard', level: 3 }, { name: 'Sorcerer', level: 3 }] } as never);
    expect((await castSpell('Blast')).ok).toBe(true);
  });
});

describe('Help and Frenzy', () => {
  const effects = () => prisma.activeEffect.findMany({ where: { campaignId } });

  it('Help ends after the first attack of the ally it names against its target, no other\'s', async () => {
    const help = { tokenId: 'mira', action: 'help', help: 'attack', targetTokenId: 'troll', allyTokenId: 'brann' };
    expect((await call(other, 'economy.use', help)).ok).toBe(true);
    expect((await effects())[0].effect).toMatchObject({ name: HELPED_AGAINST });
    // The DM's Mira attacks it herself, and Brann somebody else: it stands.
    await swing({ actorTokenId: 'mira', weapon: { name: 'Club' } }, gm);
    await swing({ targetTokenId: 'mira' });
    expect(await effects()).toHaveLength(1);
    await swing();
    expect(await effects()).toHaveLength(0);
  });

  const rage = { id: 'r', name: 'Rage' };
  const barbarian = (extra: Extra = {}) => setSheet({ ...classes('Barbarian', 5, { subclass: 'Path of the Berserker' }), activeEffects: [rage], ...extra });
  const exhaustion = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as { exhaustionLevel?: number }).exhaustionLevel ?? 0;
  /** The rage taken off the sheet and the sheet sent, as every path that writes one does. */
  const endRage = async () => emitCharacterUpdated(campaignId, await barbarian({ activeEffects: [] }), { characterId: charId });

  it('a rage with Frenzy ends with one level of exhaustion, once, told to the DM and the owner', async () => {
    await barbarian({ activeEffects: [] });
    expect((await swing({ bonus: 'frenzy' })).error).toBe('Frenzy needs a rage');
    await barbarian();
    expect((await swing({ bonus: 'frenzy' })).ok).toBe(true);
    expect(economy()).toMatchObject({ action: false, bonus: true });
    expect((await effects()).map((r) => [(r.effect as { name: string }).name, r.targetCharacterId])).toEqual([['Frenzy', charId]]);
    await emitCharacterUpdated(campaignId, await barbarian(), { characterId: charId });
    await new Promise((r) => setTimeout(r, 300));
    expect(await exhaustion()).toBe(0);
    await Promise.all([endRage(), endRage()]);
    expect(await until(exhaustion, (n) => n > 0)).toBe(1);
    await new Promise((r) => setTimeout(r, 300));
    expect(await exhaustion()).toBe(1);
    expect(await effects()).toHaveLength(0);
    expect(hooks.filter((h) => h.text.startsWith('Frenzy')).map((h) => h.to).sort()).toEqual(['gm', 'player']);
  });

  it('a rage without Frenzy leaves none, and by hand it is only said', async () => {
    await barbarian();
    await swing();
    await endRage();
    await automation('auto', { effectClock: 'manual' });
    await barbarian();
    fight();
    await swing({ bonus: 'frenzy' });
    await endRage();
    await until(() => hooks.length, (n) => n >= 2);
    expect(hooks.map((h) => h.text)).toEqual(Array(2).fill('Frenzy: the rage is over: one level of exhaustion (apply it by hand)'));
    expect(await exhaustion()).toBe(0);
  });
});
