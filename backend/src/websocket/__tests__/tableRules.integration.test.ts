// Added for Mistwarden on 2026-12-25.
/**
 * Rules of the table at an attack or a cast (services/combatEvents.ts): hiding that an attack or a spoken spell ends
 * (services/stealth.ts endHiding), verbal components where the caster cannot speak (services/castComponents.ts), the lance.
 * What players are never told of it stands in roleLeakSweep.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, emitPatiently, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearStealth, type HiddenAgainst } from '../../services/stealth';
import * as dice from '../../services/dice';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, campaignId: string, mapId: string, charId: string;
let gm: ClientSocket, player: ClientSocket;
const hooks: Array<{ to: string; effect: string; text: string }> = [];

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; eventId?: string; warning?: string; hidden?: HiddenAgainst[]; contest?: object };
const call = (socket: ClientSocket, event: string, payload: object = {}) => emitPatiently<Answer>(socket, event, payload);
const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const sheet = (extra: Extra = {}) => ({
  characterName: 'Mirel', race: 'Human', level: 5, classes: [{ name: 'Sorcerer', level: 5 }], proficiencyBonus: 3, hp: { current: 40, maximum: 40, temporary: 0 }, spellcasting: { ability: 'charisma' },
  stats: { strength: score(16), dexterity: score(14), constitution: score(14), intelligence: score(10), wisdom: score(12), charisma: score(16) },
  choices: [{ feature: 'class:sorcerer:metamagic', option: 'subtle spell', level: 3 }], featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 0, recharge: 'long' } }], ...extra,
});
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', hp: { current: 900, max: 900, temp: 0 }, ...extra,
});
const place = (changes: Record<string, Extra> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('mirel', 2, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId, hp: null, ...changes.mirel }),
  tok('goblin', 3, { statBlock: { ac: 10, skills: { stealth: 6 } }, ...changes.goblin }),
  tok('ogre', 4, { statBlock: { ac: 10 }, ...changes.ogre }),
]) } });
const automation = (value: Extra) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(value) } });
const swing = (socket = player, extra: Extra = {}) => call(socket, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'mirel', targetTokenId: 'goblin', roll: { expression: '1d20+5' }, weapon: { name: 'Longsword' }, ...extra });
const cast = (name = 'Shout', socket = player, extra: Extra = {}) => call(socket, 'combat.request', { kind: 'cast', mapId, actorTokenId: 'mirel', targetTokenIds: [], spell: { name: `${name} ${runId}`, slotLevel: 1 }, ...extra });
const hide = (socket = player, tokenId = 'mirel') => call(socket, 'stealth.roll', { tokenId });
const hiding = async () => (await call(gm, 'stealth.compare')).hidden!.map((h) => h.tokenId);
const told = (to: string) => hooks.filter((h) => h.to === to).map((h) => h.text);
const settle = () => new Promise((r) => setTimeout(r, 80));

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p'].map((name) => prisma.user.create({ data: { email: `trules-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Rules ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Rules ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Mirel', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
  ] });
  const spell = (name: string, components: string) => ({ campaignId, name: `${name} ${runId}`, level: 1, castingTime: '1 action', classes: ['Sorcerer'], components });
  await prisma.spellTemplate.createMany({ data: [spell('Shout', 'V, S'), spell('Gesture', 'S, M (a vial of voices)')] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Vault', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson([]) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  const connect = async (to: string, id: string) => {
    const socket = await server.connectAndAuth(await server.loginAs(id), campaignId);
    socket.on('effect.hook', (h: { effect: string; text: string }) => { hooks.push({ to, ...h }); });
    return socket;
  };
  gm = await connect('gm', gmId);
  player = await connect('player', playerId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await automation({ standardActions: 'auto', effects: 'auto' });
  await prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet()) } });
  await place();
  clearStealth(campaignId);
  hooks.length = 0;
});

afterAll(async () => {
  for (const s of [gm, player]) s?.disconnect();
  await server?.close();
  clearStealth(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.spellTemplate.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('an attack gives the position away', () => {
  it.each([['a hit', 99], ['a miss', -99]])('ends hiding after %s, tells the DM alone, and leaves the others hidden', async (_what, bonus) => {
    await hide();
    await hide(gm, 'goblin');
    expect(await swing(player, { roll: { expression: `1d20${bonus > 0 ? '+' : ''}${bonus}` } })).toEqual({ ok: true, eventId: expect.any(String), groupId: null });
    expect(await hiding()).toEqual(['goblin']);
    await settle();
    expect(told('gm')).toEqual([expect.stringMatching(/^mirel attacked and is no longer hiding \(Stealth -?\d+ cleared\)\.$/)]);
    expect(told('player')).toEqual([]);
  });

  it('in suggest too, by hand not', async () => {
    await automation({ standardActions: 'suggest' });
    await hide();
    await swing();
    expect(await hiding()).toEqual([]);
    await automation({ standardActions: 'manual' });
    await hide();
    await swing();
    expect(await hiding()).toEqual(['mirel']);
  });

  it('a grapple or a shove is an attack', async () => {
    await hide();
    expect(await call(player, 'contest.start', { tokenId: 'mirel', targetTokenId: 'goblin', mapId, kind: 'shove' })).toMatchObject({ ok: true });
    expect(await hiding()).toEqual([]);
  });

  it('an attack that could not be rolled ends nothing', async () => {
    await hide();
    const roll = jest.spyOn(dice, 'rollForMember').mockResolvedValueOnce({ ok: false, status: 400, error: 'no dice' });
    try { expect((await swing()).ok).toBe(false); } finally { roll.mockRestore(); }
    expect(await hiding()).toEqual(['mirel']);
  });

  it('a hidden token of the DM\'s stays hidden on the map, and the DM is told so', async () => {
    await place({ goblin: { visible: false } });
    await hide(gm, 'goblin');
    await swing(gm, { actorTokenId: 'goblin', targetTokenId: 'mirel' });
    expect(await hiding()).toEqual([]);
    await settle();
    expect(told('gm').join()).toContain('Its token is still hidden from the players.');
    expect(told('player')).toEqual([]);
  });
});

describe('a spell with a verbal component', () => {
  it('ends hiding in auto; one without, or cast with Subtle Spell, does not', async () => {
    await hide();
    expect(await cast('Gesture')).toMatchObject({ ok: true });
    expect(await cast('Shout', player, { casting: { metamagic: ['Subtle Spell'] } })).toMatchObject({ ok: true });
    expect(await hiding()).toEqual(['mirel']);
    expect(await cast()).toMatchObject({ ok: true });
    expect(await hiding()).toEqual([]);
  });

  it('is a hint to the DM in suggest', async () => {
    await automation({ standardActions: 'suggest' });
    await hide();
    await cast();
    expect(await hiding()).toEqual(['mirel']);
    await settle();
    expect(told('gm')).toEqual([expect.stringMatching(/^mirel cast a spell aloud: clear its Stealth of -?\d+ if it was heard\.$/)]);
    expect(told('player')).toEqual([]);
  });
});

const NO_VOICE = `Shout ${runId} has a verbal component, and the caster cannot speak now`;
const silence = (extra: Extra = {}) => prisma.mapArea.create({ data: { mapId, authorId: gmId, audience: 'ALL', shape: 'sphere', anchorX: 125, anchorY: 425, sizeFt: 20, exact: true, element: 'none', effect: 'none', label: 'Silence', ...extra } as never });

describe('a caster that cannot speak', () => {
  it('is refused in auto in an area of silence, with nothing stored; not outside it, nor without a verbal component', async () => {
    await silence();
    const events = await prisma.combatEvent.count({ where: { campaignId } });
    expect(await cast()).toEqual({ ok: false, error: NO_VOICE });
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(events);
    expect(await cast('Gesture')).toMatchObject({ ok: true });
    expect(await cast('Shout', player, { casting: { metamagic: ['Subtle Spell'] } })).toMatchObject({ ok: true });
    expect(await cast('Shout', player, { castFrom: 'item' })).toMatchObject({ ok: true });
    expect(await cast('Shout', player, { castFrom: 'scroll' })).toEqual({ ok: false, error: NO_VOICE });
    await place({ mirel: { position: { x: 15, y: 1 } } });
    expect(await cast()).toMatchObject({ ok: true });
  });

  it.each(['Gagged', 'silenced', 'Unable to speak', 'Mute'])('is refused with the mark "%s" on its token', async (mark) => {
    await place({ mirel: { conditions: [mark] } });
    expect(await cast()).toEqual({ ok: false, error: NO_VOICE });
  });

  it('is refused under an effect of that name', async () => {
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: charId, effect: toJson({ name: 'Gagged', source: { kind: 'condition', name: 'Gagged' }, modifiers: [] }) } });
    expect(await cast()).toEqual({ ok: false, error: NO_VOICE });
  });

  it('is warned in suggest, as the DM is in auto; by hand nothing is said', async () => {
    await silence();
    expect(await cast('Shout', gm)).toMatchObject({ ok: true, warning: NO_VOICE });
    await automation({ effects: 'suggest' });
    expect(await cast()).toMatchObject({ ok: true, warning: NO_VOICE });
    await automation({ effects: 'manual' });
    expect((await cast()).warning).toBeUndefined();
  });

  it('a creature without a sheet is warned of too, and a spell nobody heard does not end hiding', async () => {
    await silence();
    await hide(gm, 'goblin');
    expect(await cast('Shout', gm, { actorTokenId: 'goblin' })).toMatchObject({ ok: true, warning: NO_VOICE });
    expect(await hiding()).toEqual(['goblin']);
  });

  it.each([['an area kept from the players', async () => { await silence({ audience: 'GM' }); }], ['a mark kept from the players', () => place({ mirel: { conditions: ['Gagged'], hiddenConditions: ['Gagged'] } })]])(
    '%s changes nothing of the player\'s answer; the DM is told', async (_what, set) => {
      await set();
      expect(await cast()).toEqual({ ok: true, eventId: expect.any(String), groupId: null });
      await settle();
      expect(told('player')).toEqual([]);
      expect(told('gm')).toEqual([expect.stringMatching(/^mirel cast Shout .* aloud where it cannot speak/)]);
    });
});

describe('a lance', () => {
  const lance = async (socket: ClientSocket, targetTokenId: string, extra: Extra = {}) => {
    const answer = await swing(socket, { targetTokenId, weapon: { name: '+1 Lance' }, weaponAttack: { range: 10, properties: ['Reach', 'Special'] }, ...extra });
    return (await prisma.diceRoll.findFirstOrThrow({ where: { combatEventId: answer.eventId, kind: 'attack' } })).expression;
  };
  it('has disadvantage against a target within 5 feet, where conditions count on rolls', async () => {
    await automation({ conditionsOnRolls: 'auto' });
    expect(await lance(player, 'goblin')).toBe('2d20kl1+5');
    expect(await lance(player, 'ogre')).toBe('1d20+5');
    expect(await lance(player, 'goblin', { roll: { expression: '2d20kh1+5' } })).toBe('1d20+5');
    expect(await lance(player, 'goblin', { weapon: { name: 'Halberd' } })).toBe('1d20+5');
    await automation({ conditionsOnRolls: 'suggest' });
    expect(await lance(player, 'goblin')).toBe('1d20+5');
  });
});
