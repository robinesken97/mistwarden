// Added for Mistwarden on 2026-12-25.
/**
 * `check.roll` over the socket, and the light on each pair of hiding creature and watcher in `stealth.compare` and
 * `surprise.suggest` (services/stealth.ts). What players are never sent stands in roleLeakSweep.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import * as raycasting from '../../utils/raycasting';
import { clearStealth, NOT_YOURS, type HiddenAgainst } from '../../services/stealth';
import { clearState, setState } from '../initiativeState';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, specId: string, campaignId: string, mapId: string, charId: string;
let gm: ClientSocket, player: ClientSocket, spec: ClientSocket;

type Answer = { ok: boolean; error?: string; total?: number; rollId?: string; mode?: string; reasons?: Array<{ label: string }>; hidden?: HiddenAgainst[] };
const call = (socket: ClientSocket, event: string, payload: unknown = {}) => socket.timeout(5000).emitWithAck(event, payload) as Promise<Answer>;
const tok = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 5 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const brann = (extra: object = {}) => tok('brann', 1, { controlledBy: playerId, characterId: charId, type: 'player', disposition: null, ...extra });
const brannWith = (extra: object) => () => brann(extra);
/** Passive 9, no darkvision. */
const goblin = (x: number, extra: object = {}) => tok('goblin', x, { statBlock: { senses: 'passive Perception 9', skills: { stealth: 6 }, abilities: { wis: 8 } }, ...extra });
const place = (...tokens: object[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
/** A lamp whose dim light covers the squares from `x` - 1 to `x` + 1; `bright` makes all of it bright. */
const lamp = (x: number, bright = false) => ({ id: `lamp-${x}`, x: x * 50 + 25, y: 200, brightRadius: bright ? 2 : 0, dimRadius: 2, color: '#ffffff', enabled: true });
const light = (...lights: object[]) => prisma.map.update({ where: { id: mapId }, data: { lights: toJson(lights) } });
const sheet = (extra: object = {}) => ({
  characterName: 'Brann', proficiencyBonus: 2, hp: { current: 10, maximum: 10, temporary: 0 },
  stats: { dexterity: { score: 14 }, wisdom: { score: 14 } }, skills: { stealth: { bonus: 5 }, perception: { proficient: true } }, ...extra,
});
const look = async (socket: ClientSocket, extra: object = {}) => {
  const answer = await call(socket, 'check.roll', { tokenId: 'brann', skill: 'perception', targetTokenId: 'goblin', ...extra });
  if (!answer.ok) throw new Error(answer.error);
  const { expression } = await prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.rollId } });
  return { expression, mode: answer.mode, reasons: answer.reasons!.map((r) => r.label) };
};

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 's'].map((name) =>
    prisma.user.create({ data: { email: `checks-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Checks ${name}` } })));
  [gmId, playerId, specId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Checks ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: specId, campaignId, role: 'SPECTATOR', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]) } })).id;
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  spec = await server.connectAndAuth(await server.loginAs(specId), campaignId);
});

beforeEach(async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, automation: {}, vibeSettings: {}, currentVibe: null } });
  await prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet()) } });
  await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: false, wallSegments: toJson([]), lights: toJson([]) } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await place(brann(), goblin(6));
  clearStealth(campaignId);
  clearState(campaignId);
});

afterAll(async () => {
  for (const s of [gm, player, spec]) s?.disconnect();
  await server?.close();
  clearStealth(campaignId);
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, specId] } } });
});

const plain = { expression: '1d20+4', mode: 'normal', reasons: [] };
const dimmed = { expression: '2d20kl1+4', mode: 'disadvantage', reasons: ['Dim light'] };

describe('check.roll and the light', () => {
  it('dim light is disadvantage, bright light and no target nothing', async () => {
    await light(lamp(6));
    expect(await look(player)).toEqual(dimmed);
    expect(await look(player, { targetTokenId: undefined })).toEqual(plain);
    await light(lamp(6, true));
    expect(await look(player)).toEqual(plain);
  });

  it('is weighed with the mode picked and with conditions', async () => {
    await light(lamp(6));
    expect(await look(player, { mode: 'advantage' })).toMatchObject({ expression: '1d20+4', mode: 'normal' });
    expect(await look(player, { mode: 'disadvantage' })).toMatchObject({ expression: '2d20kl1+4' });
    await prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet({ conditions: ['poisoned'] })) } });
    expect(await look(gm)).toEqual({ expression: '2d20kl1+4', mode: 'disadvantage', reasons: ['Poisoned', 'Dim light'] });
    // A player is told of the light alone.
    expect(await look(player)).toEqual(dimmed);
  });

  it('counts for Perception alone', async () => {
    await light(lamp(6));
    expect(await look(player, { skill: 'insight' })).toEqual({ expression: '1d20+2', mode: 'normal', reasons: [] });
  });

  it('counts the looking token\'s darkvision, blindsight and truesight', async () => {
    await place(brann({ sightRadius: 12 }), goblin(6));
    expect(await look(player)).toEqual(dimmed);
    await light(lamp(6));
    expect(await look(player)).toEqual(plain);
    await light();
    await place(brann({ blindsightRadius: 12 }), goblin(6));
    expect(await look(player)).toEqual(plain);
    await place(brann({ truesightRadius: 12 }), goblin(6));
    expect(await look(player)).toEqual(plain);
  });

  it('judges nothing with the map\'s lighting off or conditions on rolls not automatic; the mode picked still counts', async () => {
    await light(lamp(6));
    for (const conditionsOnRolls of ['suggest', 'manual']) {
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { conditionsOnRolls } } });
      expect(await look(gm)).toEqual(plain);
      expect(await look(player, { mode: 'advantage' })).toEqual({ expression: '2d20kh1+4', mode: 'advantage', reasons: [] });
    }
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false } });
    expect(await look(gm)).toEqual(plain);
  });

  it('says that a target in darkness cannot be seen, and leaves the roll as it is', async () => {
    const answer = await call(gm, 'check.roll', { tokenId: 'brann', skill: 'perception', targetTokenId: 'goblin' });
    expect(answer).toMatchObject({ mode: 'normal', reasons: [{ label: 'Darkness', effect: 'fail', conditional: 'for what can only be seen' }] });
  });

  it('a wall in between is no darkness', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'w', x1: 200, y1: 0, x2: 200, y2: 500, type: 'wall' }]) } });
    expect(await look(gm)).toEqual(plain);
  });

  it('follows Global light, off while the time of day has lights decide', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { globalIllumination: true } });
    expect(await look(gm)).toEqual(plain);
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentVibe: 'night', vibeSettings: toJson({ periods: [{ name: 'night', lightsDecide: true }] }) } });
    expect((await look(gm)).reasons).toEqual(['Darkness']);
  });

  it('reads the map\'s areas: a wall that blocks sight and magical darkness', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { globalIllumination: true } });
    const area = (data: object) => prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'circle', effect: 'none', element: 'none', anchorX: 325, anchorY: 225, sizeFt: 10, widthFt: 5, angle: 0, ...data } });
    await area({ effect: 'magicalDarkness' });
    expect((await look(gm)).reasons).toEqual(['Darkness']);
    await area({ shape: 'line', blocksSight: true, anchorX: 200, anchorY: 0, sizeFt: 50, angle: 90 });
    expect((await look(gm)).reasons).toEqual([]);
  });

  it('finds a target in fog, or past it, not to be seen in bright light', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { globalIllumination: true } });
    expect(await look(gm)).toEqual(plain);
    await prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'sphere', effect: 'heavilyObscured', element: 'none', anchorX: 325, anchorY: 225, sizeFt: 10, exact: true, angle: 0 } });
    expect((await look(gm)).reasons).toEqual(['Darkness']);
  });

  it('gives a DM\'s creature the darkvision of its stat block, though its token carries none', async () => {
    await place(brann(), goblin(6, { statBlock: { senses: 'darkvision 60 ft., passive Perception 9', abilities: { wis: 8 } } }));
    expect(await look(gm, { tokenId: 'goblin', targetTokenId: 'brann' })).toMatchObject({ expression: '2d20kl1-1', reasons: ['Dim light'] });
  });
});

describe('senses in magical darkness', () => {
  /** A Darkness of 10 feet about square 6 (325 px) or square 1 (75 px). */
  const darknessAt = (anchorX: number) => prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'circle', effect: 'magicalDarkness', element: 'none', anchorX, anchorY: 225, sizeFt: 10, widthFt: 5, angle: 0 } });
  const lit = () => prisma.map.update({ where: { id: mapId }, data: { globalIllumination: true } });
  const sense = (name: 'truesight' | 'blindsight') => prisma.activeEffect.create({ data: {
    campaignId, targetCharacterId: charId, effect: toJson({ name, source: { kind: 'spell', name }, modifiers: [{ kind: 'sense', sense: name, feet: 60 }] }),
  } });

  it('gives a DM\'s public roll no reason from the darkness its creature stands in, a secret one does', async () => {
    await lit();
    await darknessAt(325);
    const looks = { tokenId: 'goblin', targetTokenId: 'brann' };
    expect((await look(gm, looks)).reasons).toEqual([]);
    expect((await look(gm, { ...looks, secret: true })).reasons).toEqual(['Darkness']);
  });

  it.each(['truesight', 'blindsight'] as const)('counts %s an effect gives in a Perception check', async (name) => {
    await lit();
    await darknessAt(325);
    expect((await look(gm)).reasons).toEqual(['Darkness']);
    await sense(name);
    expect((await look(gm)).reasons).toEqual([]);
  });

  it('counts a form\'s blindsight for who is in it and stands in the dark', async () => {
    await lit();
    await darknessAt(75);
    expect((await look(gm)).reasons).toEqual(['Darkness']);
    const hp = { current: 9, maximum: 9, temporary: 0, form: { name: 'Giant Bat', current: 22, maximum: 22, mind: 'own', creature: { statBlock: { senses: 'blindsight 60 ft., passive Perception 11' } } } };
    await prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet({ hp })) } });
    expect((await look(gm)).reasons).toEqual([]);
  });
});

describe('Devil\'s Sight', () => {
  const warlock = { class: 'Warlock', level: 3, classes: [{ name: 'Warlock', level: 3 }], features: [{ name: "Devil's Sight" }] };
  const asWarlock = (extra: object = {}) => prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet({ ...warlock, ...extra })) } });
  const darkness = () => prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'circle', effect: 'magicalDarkness', element: 'none', anchorX: 325, anchorY: 225, sizeFt: 10, widthFt: 5, angle: 0 } });
  // The map holds it as darkvision 120 feet, as the sheet gives it.
  const eyes = brannWith({ sightRadius: 24 });

  it('the warlock\'s sees normally in darkness, magical too; dim light is no darkness', async () => {
    await place(eyes(), goblin(6));
    expect(await look(player)).toEqual(dimmed);
    await asWarlock();
    expect(await look(player)).toEqual(plain);
    await darkness();
    expect(await look(gm)).toEqual(plain);
    await prisma.mapArea.deleteMany({ where: { mapId } });
    await light(lamp(6));
    expect(await look(player)).toEqual(dimmed);
    // Darkvision of its own sees dim light as bright.
    await asWarlock({ darkvisionFeet: 60 });
    expect(await look(player)).toEqual(plain);
  });

  it('a warlock of passive 14 notices Stealth 10 to 13 thirty feet away in darkness', async () => {
    await place(eyes(), goblin(7));
    expect((await call(gm, 'stealth.roll', { tokenId: 'goblin' })).ok).toBe(true);
    const passive = async () => (await call(gm, 'stealth.compare')).hidden![0].opponents[0];
    expect(await passive()).toMatchObject({ passive: 9, mode: 'disadvantage' });
    await asWarlock();
    expect(await passive()).toMatchObject({ passive: 14, mode: 'normal' });
  });

  it('a devil\'s lets its darkvision through magical darkness, as darkvision: still dim', async () => {
    const devil = (traits: object[]) => goblin(6, { statBlock: { senses: 'darkvision 120 ft., passive Perception 9', abilities: { wis: 8 }, traits } });
    const at = brann({ position: { x: 6, y: 7 } });
    await darkness();
    const seen = async (traits: object[]) => { await place(at, devil(traits)); return (await look(gm, { tokenId: 'goblin', targetTokenId: 'brann' })).reasons; };
    expect(await seen([])).toEqual(['Darkness']);
    expect(await seen([{ name: "Devil's Sight", description: '' }])).toEqual(['Dim light']);
  });
});

describe('a player\'s target they are not sent', () => {
  it('is no target: hidden, in darkness, behind a wall, or not there', async () => {
    const none = await look(player, { targetTokenId: undefined });
    expect(await look(player)).toEqual(none);
    expect(await look(player, { targetTokenId: 'nothing-here' })).toEqual(none);
    await light(lamp(6));
    await place(brann(), goblin(6, { visible: false }));
    expect(await look(player)).toEqual(none);
    await place(brann(), goblin(6));
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'w', x1: 200, y1: 0, x2: 200, y2: 500, type: 'wall' }]) } });
    expect(await look(player)).toEqual(none);
  });

  it('takes the same work to answer for one hidden, one behind a wall and one not there', async () => {
    await place(brann(), goblin(6), goblin(7, { id: 'lurker', visible: false }));
    const rays = jest.spyOn(raycasting, 'computeVisibility');
    // Another wall each time: what was seen past the last one is kept (utils/spirit-layer.ts reachFrom), and would be no work at all.
    let x = 200;
    const work = async (targetTokenId: string) => {
      x += 1;
      await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'w', x1: x, y1: 0, x2: x, y2: 500, type: 'wall' }]) } });
      rays.mockClear();
      await call(player, 'check.roll', { tokenId: 'brann', skill: 'perception', targetTokenId });
      return rays.mock.calls.length;
    };
    try {
      const behindWall = await work('goblin');
      expect(behindWall).toBeGreaterThan(0);
      expect([await work('lurker'), await work('nothing-here')]).toEqual([behindWall, behindWall]);
    } finally { rays.mockRestore(); }
  });

  it('nor is one of their own on a square none of their tokens makes out', async () => {
    await place(brann(), tok('owl', 6, { controlledBy: playerId, visionEnabled: false }));
    expect(await look(player, { targetTokenId: 'owl' })).toEqual(plain);
    expect((await look(gm, { targetTokenId: 'owl' })).reasons).toEqual(['Darkness']);
  });
});

describe('who may ask for a check, and for what', () => {
  it('a player for their own token, in public; the DM for any, in secret where they say so or the token is hidden', async () => {
    const own = await call(player, 'check.roll', { tokenId: 'brann', skill: 'stealth' });
    expect(own).toEqual({ ok: true, tokenId: 'brann', skill: 'stealth', total: expect.any(Number), rollId: expect.any(String), mode: 'normal', reasons: [] });
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: own.rollId } })).toMatchObject({ expression: '1d20+5', purpose: 'Stealth', kind: 'check', secret: false, userId: playerId });
    await place(brann(), goblin(6), goblin(7, { id: 'lurker', visible: false }));
    const secret = async (payload: object) => (await prisma.diceRoll.findUniqueOrThrow({ where: { id: (await call(gm, 'check.roll', { skill: 'perception', ...payload })).rollId } })).secret;
    expect(await secret({ tokenId: 'goblin' })).toBe(false);
    expect(await secret({ tokenId: 'goblin', secret: true })).toBe(true);
    expect(await secret({ tokenId: 'lurker' })).toBe(true);
  });

  it('counts an effect only the DM knows of in a secret roll alone', async () => {
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'goblin', hidden: true, effect: toJson({ name: 'Boon', source: { kind: 'manual', name: 'Boon' }, modifiers: [{ kind: 'bonus', target: 'skill.perception', amount: 3 }] }) } });
    const rolled = (extra: object) => look(gm, { tokenId: 'goblin', targetTokenId: undefined, ...extra });
    expect((await rolled({})).expression).toBe('1d20-1');
    expect((await rolled({ secret: true })).expression).toBe('1d20+2');
  });

  it('refuses the rest', async () => {
    const roll = (socket: ClientSocket, extra: object = {}) => call(socket, 'check.roll', { tokenId: 'brann', skill: 'perception', ...extra });
    for (const tokenId of ['goblin', 'nothing-here']) expect(await roll(player, { tokenId })).toEqual({ ok: false, error: NOT_YOURS });
    expect((await roll(player, { secret: true })).error).toMatch(/^Only the DM/);
    expect((await roll(player, { bonus: 20 })).error).toMatch(/^Only the DM/);
    expect((await roll(spec)).ok).toBe(false);
    expect((await roll(gm, { targetTokenId: 'nothing-here' })).ok).toBe(false);
    expect((await roll(gm, { skill: 'cooking' })).error).toMatch(/^skill must be/);
    expect((await roll(player, { total: 30 })).ok).toBe(false);
  });
});

describe('passive Perception, for each pair', () => {
  const hide = async (...ids: string[]) => { for (const tokenId of ids) expect((await call(gm, 'stealth.roll', { tokenId, bonus: 0 })).ok).toBe(true); };
  const pair = async (modes?: object) => (await call(gm, 'stealth.compare', { modes })).hidden!.map((h) => {
    const o = h.opponents.find((t) => t.tokenId === 'goblin')!;
    return [h.tokenId, o.passive, o.byHearingOnly ?? false];
  });
  const elf = (x: number, extra: object = {}) => tok('elf', x, { disposition: 'friendly', ...extra });

  it('one goblin needs 4 against the one in dim light and 9 against the one in bright light at once', async () => {
    await place(brann(), elf(12), goblin(6));
    await light(lamp(1), lamp(12, true));
    await hide('brann', 'elf');
    expect(await pair()).toEqual([['brann', 4, false], ['elf', 9, false]]);
    expect(await pair({ goblin: 'advantage' })).toEqual([['brann', 9, false], ['elf', 14, false]]);
    expect(await pair({ goblin: 'disadvantage' })).toEqual([['brann', 4, false], ['elf', 4, false]]);
  });

  it('keeps the score in darkness and marks it, and does neither behind a wall', async () => {
    await place(brann(), elf(12), goblin(6));
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'w', x1: 500, y1: 0, x2: 500, y2: 500, type: 'wall' }]) } });
    await hide('brann', 'elf');
    expect(await pair()).toEqual([['brann', 9, true], ['elf', 9, false]]);
  });

  it('a blinded watcher only hears, in bright light and without the map\'s lighting, but for what its blindsight reaches', async () => {
    for (const lightingEnabled of [true, false]) {
      await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled, globalIllumination: true } });
      await place(brann(), goblin(6, { conditions: ['Blinded'] }));
      await hide('brann');
      expect(await pair()).toEqual([['brann', 9, true]]);
      await place(brann(), goblin(6, { conditions: ['Blinded'], blindsightRadius: 6 }));
      expect(await pair()).toEqual([['brann', 9, false]]);
    }
  });

  it('counts the hiding one\'s own torch, though its token is hidden from the players', async () => {
    await place(elf(12, { visible: false, light: { enabled: true, brightRadius: 1, dimRadius: 2 } }), goblin(6));
    await hide('elf');
    expect(await pair()).toEqual([['elf', 9, false]]);
  });

  it('an invisible watcher sees by the torch it carries', async () => {
    await place(brann({ position: { x: 7, y: 5 } }), goblin(6, { conditions: ['invisible'], light: { enabled: true, brightRadius: 4, dimRadius: 8 } }));
    await hide('brann');
    expect(await pair()).toEqual([['brann', 9, false]]);
  });

  it('counts no light while conditions on rolls are not automatic or the map has no lighting', async () => {
    await light(lamp(1));
    await hide('brann');
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { conditionsOnRolls: 'manual' } } });
    expect(await pair()).toEqual([['brann', 9, false]]);
    expect(await pair({ goblin: 'disadvantage' })).toEqual([['brann', 4, false]]);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false } });
    expect(await pair()).toEqual([['brann', 9, false]]);
  });

  it('decides who would be surprised, and says who only hears', async () => {
    const at = (tokenId: string) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: null });
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: ['brann', 'goblin'].map(at) });
    // Every d20 shows 1, so the Stealth total is 6: between 4 and 9.
    const random = jest.spyOn(Math, 'random').mockReturnValue(0);
    try { expect((await call(player, 'stealth.roll', { tokenId: 'brann' })).total).toBe(6); } finally { random.mockRestore(); }
    await light(lamp(1));
    expect(await call(gm, 'surprise.suggest')).toEqual({ ok: true, surprised: ['goblin'], unknown: [] });
    await light(lamp(1, true));
    expect(await call(gm, 'surprise.suggest')).toEqual({ ok: true, surprised: [], unknown: [] });
    await light();
    expect(await call(gm, 'surprise.suggest')).toEqual({ ok: true, surprised: [], unknown: [], byHearingOnly: ['goblin'] });
  });
});

describe('a Medicine check on a fallen character', () => {
  let friend: string;
  const fallen = (extra: object = {}) => ({ characterName: 'Ada', hp: { current: 0, maximum: 10, temporary: 0 }, deathSaves: { successes: 1, failures: 1 }, ...extra });
  const saves = async () => (await prisma.character.findUniqueOrThrow({ where: { id: friend } })).data as { deathSaves?: { successes: number; failures: number } };
  const set = (extra: object = {}) => prisma.character.update({ where: { id: friend }, data: { data: toJson(fallen(extra)) } });
  const ada = (x: number) => tok('ada', x, { characterId: friend, type: 'player', disposition: null });
  const aid = (socket: ClientSocket, extra: object = {}) => call(socket, 'check.roll', { tokenId: 'brann', skill: 'medicine', targetTokenId: 'ada', ...extra }) as Promise<Answer & { firstAid?: string }>;

  beforeAll(async () => {
    friend = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Ada', gameSystem: 'FIFTH_EDITION', data: toJson(fallen()) } })).id;
  });
  /** The helper's Medicine, far enough up or down that the die does not matter. */
  const medic = (bonus: number) => prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet({ skills: { medicine: { bonus } } })) } });
  beforeEach(async () => {
    await medic(30);
    await set();
    // In the light: a player names nobody they cannot see.
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false } });
    await place(brann(), ada(2));
  });

  it('makes a dying one stable on 10 or more', async () => {
    expect(await aid(player)).toMatchObject({ ok: true, firstAid: 'stable' });
    expect((await saves()).deathSaves).toEqual({ successes: 3, failures: 0 });
    // Stable now: the next check says nothing of it.
    const again = await aid(player);
    expect(again.ok).toBe(true);
    expect(again.firstAid).toBeUndefined();
  });

  it('changes nothing on a check below 10, nor from farther than 5 feet', async () => {
    await medic(-30);
    expect(await aid(gm)).toMatchObject({ ok: true, firstAid: 'failed' });
    await medic(30);
    await place(brann(), ada(3));
    expect(await aid(gm)).toMatchObject({ ok: true, firstAid: 'outOfReach' });
    expect((await saves()).deathSaves).toEqual({ successes: 1, failures: 1 });
  });

  it('does nothing for the dead, for another skill, or for who has hit points', async () => {
    await set({ deathSaves: { successes: 0, failures: 3 } });
    expect((await aid(gm)).firstAid).toBeUndefined();
    await set({ hp: { current: 4, maximum: 10, temporary: 0 } });
    expect((await aid(gm)).firstAid).toBeUndefined();
    await set();
    expect((await aid(gm, { skill: 'insight' })).firstAid).toBeUndefined();
    expect((await saves()).deathSaves).toEqual({ successes: 1, failures: 1 });
  });
});
