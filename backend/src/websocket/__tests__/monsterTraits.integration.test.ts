// Added for Mistwarden on 2026-12-25.
/**
 * Traits that act at a turn's start and at death (services/monsterTraits.ts), over real sockets with the SRD's texts: who saves
 * and who does not, the day's immunity, one burst for one death, the automation settings, and what stays the DM's. A save bonus
 * out of any die's reach decides a save.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { onTurnChange } from '../../services/effectClock';
import { clearState, getState, setState } from '../initiativeState';
import { getSocketInstance } from '../utils';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
type Extra = Record<string, unknown>;
type Who = 'gm' | 'player' | 'other';
let server: WsTestServer;
let campaignId: string, mapId: string, heroId: string;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], player: [], other: [] };

const FAILS = -50;
const PASSES = 50;
const TRAITS = {
  stench: { name: 'Stench', description: "Any creature that starts its turn within 5 ft. of the ghast must succeed on a DC 10 Constitution saving throw or be poisoned until the start of its next turn. On a successful saving throw, the creature is immune to the ghast's Stench for 24 hours." },
  /** As Stench, past any die's reach. */
  reek: { name: 'Stench', description: 'Any creature that starts its turn within 5 ft. of the ghast must succeed on a DC 30 Constitution saving throw or be poisoned until the start of its next turn.' },
  gaze: { name: 'Petrifying Gaze', description: "If a creature starts its turn within 30 ft. of the basilisk and the two of them can see each other, the basilisk can force the creature to make a DC 12 Constitution saving throw if the basilisk isn't incapacitated. On a failed save, the creature magically begins to turn to stone and is restrained. It must repeat the saving throw at the end of its next turn. On a success, the effect ends. On a failure, the creature is petrified until freed by the greater restoration spell or other magic." },
  magma: { name: 'Death Burst', description: 'When the mephit dies, it explodes in a burst of lava. Each creature within 5 ft. of it must make a DC 11 Dexterity saving throw, taking 7 (2d6) fire damage on a failed save, or half as much damage on a successful one.' },
  steam: { name: 'Death Burst', description: 'When the mephit dies, it explodes in a cloud of steam. Each creature within 5 ft. of the mephit must succeed on a DC 10 Dexterity saving throw or take 4 (1d8) fire damage.' },
  dust: { name: 'Death Burst', description: 'When the mephit dies, it explodes in a burst of dust. Each creature within 5 ft. of it must then succeed on a DC 10 Constitution saving throw or be blinded for 1 minute. A blinded creature can repeat the saving throw on each of its turns, ending the effect on itself on a success.' },
};
const tok = (id: string, x: number, save = FAILS, extra: Extra = {}, traits: object[] = []) => ({
  id, name: id, imageUrl: '', position: { x, y: 5 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true,
  controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 },
  statBlock: { creatureType: 'Medium beast', savingThrows: { dex: save, con: save }, traits }, ...extra,
});
const monster = (id: string, trait: keyof typeof TRAITS, x: number, extra: Extra = {}) => tok(id, x, PASSES, { hp: { current: 5, max: 5, temp: 0 }, ...extra }, [TRAITS[trait]]);
const hero = (x: number) => ({ ...tok('hero', x), type: 'player', disposition: 'friendly', controlledBy: ids.player, characterId: heroId, hp: null, statBlock: null });
const place = (...tokens: Extra[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
/** The second player's creature. */
const scout = (x: number, y = 5) => tok('scout', x, FAILS, { position: { x, y }, type: 'player', disposition: 'friendly', controlledBy: ids.other });
/** The map lit, with this wall on it: what stands behind it is not sent. */
const wall = (x1: number, y1: number, x2: number, y2: number) => prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'w', x1, y1, x2, y2, type: 'wall' }]) } });
const setHero = () => prisma.character.update({ where: { id: heroId }, data: { data: toJson({
  characterName: 'Hero', level: 1, classes: [{ name: 'Fighter', level: 1 }], hp: { current: 40, maximum: 40, temporary: 0 }, stats: { constitution: { score: 10, modifier: 0 }, dexterity: { score: 10, modifier: 0 } },
}) } });
const mode = (effects: string) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects } } });
const token = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const rows = async () => (await prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } })).map((r) => ({ name: (r.effect as { name: string }).name, on: r.targetTokenId ?? r.targetCharacterId, hidden: r.hidden, pending: r.pending, rounds: r.remainingRounds }));
const rolls = () => prisma.diceRoll.findMany({ where: { campaignId }, orderBy: { rolledAt: 'asc' } });
const lines = () => heard.gm.flatMap(([e, p]) => (e === 'effect.hook' ? [(p as { text: string }).text] : []));
const call = (event: string, payload: unknown) => sockets.gm.timeout(10000).emitWithAck(event, payload) as Promise<{ ok: boolean }>;
const barrier = async () => {
  const label = randomUUID();
  await call('dice.roll', { expression: '1d1', label });
  for (let i = 0; i < 200; i++) {
    if ((['gm', 'player', 'other'] as const).every((w) => heard[w].some(([e, p]) => e === 'dice.rolled' && (p as { label?: string }).label === label))) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('the barrier did not come');
};
/** The next creature's turn begins. */
const turn = async (next: string) => {
  const was = getState(campaignId).currentTokenId;
  const order = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
  setState(campaignId, { active: true, round: 1, currentTokenId: next, turnId: randomUUID(), combatants: order.map((t) => ({ tokenId: t.id, mapId, name: t.name, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: t.characterId ?? null })) } as never);
  await onTurnChange(getSocketInstance(), campaignId, { prev: was, next, roundWrapped: false });
  await barrier();
};
const hit = async (tokenId: string, amount = 5) => { expect((await call('token.damage', { mapId, tokenId, parts: [{ amount }] })).ok).toBe(true); await barrier(); await new Promise((r) => setTimeout(r, 300)); await barrier(); };
/** What a hit sets off goes on after its answer, one creature after the other: wait for it to have come this far. */
const until = async (come: () => Promise<boolean>) => {
  for (let i = 0; i < 400 && !(await come()); i++) await new Promise((r) => setTimeout(r, 25));
};
const hurt = async (...names: string[]) => { for (const id of names) await until(async () => (await token(id)).hp!.current < 60); };

beforeAll(async () => {
  for (const who of ['gm', 'player', 'other'] as const) ids[who] = (await prisma.user.create({ data: { email: `traits-${who}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: who } })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Traits ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  heroId = (await prisma.character.create({ data: { userId: ids.player, campaignId, name: 'Hero', gameSystem: 'FIFTH_EDITION', data: {} } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.player, campaignId, role: 'PLAYER', characterIds: [heroId] }, { userId: ids.other, campaignId, role: 'PLAYER', characterIds: [] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Den', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 30, height: 12, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of ['gm', 'player', 'other'] as const) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]) } });
  await mode('auto');
  await setHero();
  for (const who of ['gm', 'player', 'other'] as const) heard[who] = [];
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

const saves = async () => (await rolls()).filter((r) => r.kind === 'save').length;

describe('Stench', () => {
  it('poisons a creature that fails as its turn starts within 5 feet, until its next turn starts', async () => {
    await place(monster('ghast', 'stench', 5), tok('wolf', 6), tok('far', 7));
    await turn('wolf');
    expect(await rows()).toEqual([{ name: 'Poisoned', on: 'wolf', hidden: false, pending: false, rounds: 1 }]);
    expect((await token('wolf')).conditions).toEqual(['Poisoned']);
    await turn('far');
    expect(await saves()).toBe(1);
    await place(monster('ghast', 'stench', 5), tok('wolf', 9, FAILS, { conditions: ['Poisoned'] }));
    await turn('wolf');
    expect(await rows()).toEqual([]);
    expect((await token('wolf')).conditions).toEqual([]);
  });

  it('asks a creature that succeeded no more for 24 hours, of that ghast alone', async () => {
    await place(monster('ghast', 'stench', 5), tok('wolf', 6, PASSES));
    await turn('wolf');
    expect(await rows()).toEqual([{ name: 'Immune to Stench', on: 'wolf', hidden: true, pending: false, rounds: 14400 }]);
    await turn('ghast');
    await turn('wolf');
    expect(await saves()).toBe(1);
    await place(monster('ghast', 'stench', 5), tok('wolf', 6, PASSES), monster('second', 'stench', 7));
    await turn('wolf');
    expect(await saves()).toBe(2);
  });

  it('does nothing from a dead ghast, on itself, or to a creature that cannot be poisoned', async () => {
    await place(monster('ghast', 'stench', 5, { hp: { current: 0, max: 5, temp: 0 } }), tok('wolf', 6));
    await turn('wolf');
    await place(monster('ghast', 'stench', 5), tok('bones', 6, FAILS, { statBlock: { creatureType: 'Medium undead', conditionImmunities: 'poisoned', savingThrows: { con: FAILS } } }));
    await turn('ghast');
    await turn('bones');
    expect([await saves(), await rows()]).toEqual([0, []]);
  });

  it('only says it by hand, and proposes the condition in suggest', async () => {
    await place(monster('ghast', 'stench', 5), tok('wolf', 6));
    await mode('manual');
    await turn('wolf');
    expect([await saves(), await rows()]).toEqual([0, []]);
    expect(lines().join('\n')).toMatch(/Stench: wolf starts its turn within 5 feet of ghast[\s\S]*Constitution saving throw, DC 10/);
    await mode('suggest');
    await turn('ghast');
    await turn('wolf');
    expect(await rows()).toMatchObject([{ name: 'Poisoned', pending: true }]);
  });

  it('a player\'s character saves in the open against a ghast it sees, by the condition\'s name; a hidden one is the DM\'s alone', async () => {
    await place(monster('ghast', 'reek', 5), hero(6));
    await turn('hero');
    expect(await saves()).toBe(1);
    expect(await rows()).toMatchObject([{ name: 'Poisoned', on: heroId, hidden: false }]);
    expect(heard.player.some(([e, p]) => e === 'effects.state' && JSON.stringify(p).includes('Poisoned'))).toBe(true);
    expect(JSON.stringify(heard.player)).not.toMatch(/Stench|DC 30|cond:[a-z]+:[^"]*ghast/);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await place(monster('ghast', 'reek', 5, { visible: false }), hero(6));
    heard.player = [];
    heard.gm = [];
    await turn('ghast');
    await turn('hero');
    expect(await saves()).toBe(1);
    expect(await rows()).toEqual([]);
    expect(lines().join('\n')).toMatch(/Stench: hero starts its turn[\s\S]*Roll it by hand/);
    expect(heard.player.filter(([e]) => e === 'effect.hook')).toEqual([]);
  });
});

describe('a source that is not hidden, but that a player who is sent the target is not sent', () => {
  /** What the players were sent on their own of it: nothing. */
  const quiet = () => (['player', 'other'] as const).flatMap((who) => heard[who].filter(([e, p]) => e === 'effect.hook' || (e.startsWith('dice.rolled') && (p as { expression: string }).expression !== '1d1')));

  it('leaves a creature nobody controls to the DM: the ghast is behind a wall for the players', async () => {
    await place(monster('ghast', 'reek', 5), tok('wolf', 6), hero(8), scout(9));
    await wall(300, 0, 300, 600);
    await turn('wolf');
    expect([await saves(), await rows(), quiet()]).toEqual([0, [], []]);
    expect(lines().join('\n')).toMatch(/Stench: wolf starts its turn[\s\S]*Roll it by hand/);
  });

  it('leaves a character to the DM whose own player sees the ghast and another player does not', async () => {
    await place(monster('ghast', 'reek', 5), hero(6), scout(8, 9));
    // Between the scout and the ghast, and past the line from the scout to the hero.
    await wall(200, 297, 331, 297);
    await turn('hero');
    expect(JSON.stringify(heard.player)).not.toBe('[]');
    expect([await saves(), await rows(), quiet()]).toEqual([0, [], []]);
    expect(lines().join('\n')).toMatch(/Stench: hero starts its turn[\s\S]*Roll it by hand/);
    // Without the wall both see it, and it acts.
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([]) } });
    await turn('scout');
    await turn('hero');
    expect(await rows()).toMatchObject([{ name: 'Poisoned', on: heroId }]);
  });

  it('rolls a burst for those met in the open alone, and names the others to the DM', async () => {
    await place(monster('mephit', 'magma', 5), tok('wolf', 4), tok('bear', 6), hero(8), scout(9));
    await wall(300, 0, 300, 600);
    await hit('mephit');
    await hurt('wolf');
    // Nobody is sent the wolf, on the mephit's side of the wall: its save is the DM's roll, and acts. The bear is seen without the mephit.
    expect((await token('wolf')).hp!.current).toBeLessThan(60);
    expect((await token('bear')).hp!.current).toBe(60);
    expect(lines().join('\n')).toMatch(/Rolled for wolf\. Roll by hand for bear\./);
    expect(quiet()).toEqual([]);
  });
});

describe('a petrifying gaze', () => {
  it('is only said to the DM, with what they judge, and not while the basilisk is incapacitated', async () => {
    await place(monster('basilisk', 'gaze', 5), hero(9));
    await turn('hero');
    expect(lines().join('\n')).toMatch(/Petrifying Gaze: hero starts its turn within 30 feet of basilisk\. Constitution saving throw, DC 12: restrained on a failure.*You judge: basilisk may force it; the two of them can see each other;.*avert its eyes/);
    expect([await saves(), await rows()]).toEqual([0, []]);
    expect(heard.player.filter(([e]) => e === 'effect.hook')).toEqual([]);
    heard.gm = [];
    await place(monster('basilisk', 'gaze', 5, { conditions: ['stunned'] }), hero(9));
    await turn('basilisk');
    await turn('hero');
    expect(lines()).toEqual([]);
  });
});

describe('Death Burst', () => {
  it('burns those within 5 feet, half on a success, once', async () => {
    await place(monster('mephit', 'magma', 5), tok('wolf', 6), tok('bear', 4, PASSES), tok('far', 7));
    await hit('mephit');
    await hurt('wolf', 'bear');
    const damage = (await rolls()).filter((r) => r.kind === 'damage').map((r) => r.result);
    expect(damage).toHaveLength(2);
    const taken = [60 - (await token('wolf')).hp!.current, 60 - (await token('bear')).hp!.current];
    expect(taken[0]).toBe(damage[0]);
    expect(taken[1]).toBe(Math.floor(damage[1] / 2));
    expect((await token('far')).hp!.current).toBe(60);
    await hit('mephit');
    expect((await rolls()).filter((r) => r.kind === 'damage')).toHaveLength(2);
  });

  it('spares one that succeeds where the text halves nothing, and blinds with a save each turn where it blinds', async () => {
    await place(monster('mephit', 'steam', 5), tok('wolf', 6, PASSES));
    await hit('mephit');
    expect((await token('wolf')).hp!.current).toBe(60);
    await place(monster('mephit', 'dust', 5), tok('wolf', 6));
    await hit('mephit');
    await until(async () => (await rows()).length > 0);
    expect(await rows()).toEqual([{ name: 'Blinded', on: 'wolf', hidden: false, pending: false, rounds: 10 }]);
  });

  it('sets off the next one it kills', async () => {
    await place(monster('one', 'magma', 5), { ...monster('two', 'magma', 6), hp: { current: 1, max: 5, temp: 0 } }, tok('wolf', 7));
    await hit('one');
    await hurt('wolf');
    expect((await token('two')).hp!.current).toBe(0);
    expect((await token('wolf')).hp!.current).toBeLessThan(60);
  });

  it.each(['suggest', 'manual'])('is only said to the DM in %s', async (effects) => {
    await mode(effects);
    await place(monster('mephit', 'magma', 5), tok('wolf', 6));
    await hit('mephit');
    expect(lines().join('\n')).toMatch(/Death Burst: mephit dies\. Dexterity saving throw, DC 11: 2d6 fire damage, half on a success\. Roll by hand for wolf\./);
    expect([(await token('wolf')).hp!.current, (await rolls()).filter((r) => r.kind !== 'custom' && r.expression !== '1d1').length]).toEqual([60, 0]);
  });

  it.each([[true, 60], [undefined, 0]])('knocked out (%s), a creature does not die of a melee hit', async (knockOut, least) => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto' } } });
    const mephit = monster('mephit', 'magma', 5);
    await place({ ...mephit, statBlock: { ...mephit.statBlock, ac: 5 } }, tok('wolf', 6), tok('ogre', 4));
    const answer = await call('combat.request', {
      kind: 'attack', mapId, actorTokenId: 'ogre', targetTokenId: 'mephit', roll: { expression: '1d1+30' }, damage: { expression: '1d1+8', weapon: true }, weaponAttack: { range: 5 }, ...(knockOut && { knockOut }),
    });
    expect(answer.ok).toBe(true);
    for (let i = 0; i < 40 && (await token('mephit')).hp!.current > 0; i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 400));
    expect((await token('mephit')).hp!.current).toBe(0);
    expect((await token('wolf')).hp!.current === 60).toBe(least === 60);
    expect(lines().some((l) => l.startsWith('Death Burst'))).toBe(!knockOut);
  });

  it('does nothing at hit points the DM types', async () => {
    await place(monster('mephit', 'magma', 5), tok('wolf', 6));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([monster('mephit', 'magma', 5, { hp: { current: 0, max: 5, temp: 0 } }), tok('wolf', 6)]) } });
    await barrier();
    expect([lines(), (await token('wolf')).hp!.current]).toEqual([[], 60]);
  });
});
