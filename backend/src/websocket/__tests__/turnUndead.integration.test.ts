// Added for Mistwarden on 2026-12-25.
/**
 * Turn Undead, Destroy Undead and the weaknesses of undead (services/turnUndead.ts), end to end over real sockets, on the
 * SRD's own stat blocks. Where a test needs a save to pass or fail, the Wisdom save bonus is put out of any die's reach.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { SRD_UNDEAD } from '../../__tests__/helpers/srdUndead';
import { readTokens, toJson } from '../../utils/prisma-json';
import { EffectApplySchema } from '../../validators/effects';
import { clearState, setState } from '../initiativeState';
import { ChangedOnly } from '../changedOnly';
import { sendEffectsState, type EffectsRecipient } from '../../services/effects';
import { onTurnChange } from '../../services/effectClock';
import { reactionsBarred } from '../../services/reactions';
import { clearTurnings, destroysUpTo, TURNED_TEXT, type UndeadResult, type UndeadTurnCard } from '../../services/turnUndead';
import { campaignSockets, getSocketInstance } from '../utils';

jest.setTimeout(60000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob' | 'spec';
const WHO: Who[] = ['gm', 'alice', 'bob', 'spec'];
let server: WsTestServer;
let campaignId: string, mapId: string, clericId: string;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [], spec: [] };

const FAILS = -50;
const PASSES = 50;
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false, type: 'npc', disposition: 'hostile', controlledBy: null as string | null };
type Kind = keyof typeof SRD_UNDEAD;
/** An SRD undead on the map; `wis` its save bonus, its own where left out. */
const undead = (id: string, kind: Kind, x: number, wis?: number, extra: object = {}) => {
  const block = SRD_UNDEAD[kind] as { hpMax: number; savingThrows?: object };
  return { ...base, id, name: kind, position: { x, y: 1 }, hp: { current: block.hpMax, max: block.hpMax, temp: 0 }, statBlock: { ...block, ...(wis !== undefined && { savingThrows: { ...block.savingThrows, wis } }) }, ...extra };
};
/** The cleric stands at x 1: x 7 is 30 feet away, x 8 is 35. */
const cleric = () => ({ ...base, id: 'cleric', name: 'Cleric', position: { x: 1, y: 1 }, type: 'player', disposition: 'friendly', controlledBy: ids.alice, characterId: clericId, hp: null });
const place = (...tokens: object[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([cleric(), ...tokens]) } });
/** Spell save DC 8 + 2 + 3 = 13. */
const sheet = (level: number, extra: object = {}) => ({
  characterName: 'Cleric', class: 'Cleric', classes: [{ name: 'Cleric', level }], level, proficiencyBonus: 2, spellcasting: { ability: 'wisdom' },
  stats: { wisdom: { score: 16, modifier: 3 } }, hp: { maximum: 30, current: 30, temporary: 0 }, ...extra,
});
const setSheet = (level: number, extra: object = {}) => prisma.character.update({ where: { id: clericId }, data: { data: toJson(sheet(level, extra)) } });
const automation = (effects: string) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects } } });

type Answer = { ok: boolean; error?: string } & Record<string, unknown>;
const ask = async (event: string, payload: unknown, who: Who = 'gm'): Promise<Answer> => {
  const answer = await sockets[who].timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return ask(event, payload, who);
};
const of = <T>(who: Who, event: string) => heard[who].flatMap(([e, p]) => (e === event ? [p as T] : []));
const until = async <T>(read: () => T | undefined | false, what: string): Promise<T> => {
  for (let i = 0; i < 200; i++) {
    const got = read();
    if (got) return got;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`timed out waiting for ${what}`);
};
type Told = { mapId: string; clericTokenId: string; dc: number; results: UndeadResult[] };
const told = () => until(() => of<Told>('gm', 'undead.turned').at(-1), 'undead.turned');
const card = () => until(() => of<UndeadTurnCard>('gm', 'undead.turn.card').at(-1), 'undead.turn.card');
const turn = (who: Who = 'alice') => ask('undead.turn', { mapId, tokenId: 'cleric' }, who);
/** A public roll reaches every socket after what was sent before it. */
const barrier = async () => {
  const label = randomUUID();
  await ask('dice.roll', { expression: '1d1', label });
  await until(() => WHO.every((who) => of<{ label?: string }>(who, 'dice.rolled').some((r) => r.label === label)), 'the barrier');
};
const outcomes = (results: UndeadResult[]) => Object.fromEntries(results.map((r) => [r.tokenId, r.outcome]));
const tokenNow = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const effectsNow = () => prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
const saves = () => prisma.diceRoll.findMany({ where: { campaignId, kind: 'save' } });

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `turning-${who}-${runId}@test.mistwarden.local`, displayName: `Turning ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Turning ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  clericId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Cleric', gameSystem: 'FIFTH_EDITION', data: toJson(sheet(2)) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [clericId] },
    { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [] }, { userId: ids.spec, campaignId, role: 'SPECTATOR', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.creatureTemplate.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  clearTurnings();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await setSheet(2);
  await automation('auto');
  for (const who of WHO) heard[who] = [];
});

describe('Destroy Undead by cleric level', () => {
  // Challenge ratings 1/4, 1/2, 1, 2, 3 and 4.
  const RANKS: Array<[string, Kind]> = [['skeleton', 'Skeleton'], ['shadow', 'Shadow'], ['specter', 'Specter'], ['ghast', 'Ghast'], ['wight', 'Wight'], ['ghost', 'Ghost']];

  it.each([[2, 0], [5, 2], [8, 3], [11, 4], [14, 5], [17, 6]])('level %i destroys the %i weakest and turns the rest', async (level, destroyed) => {
    await setSheet(level);
    await place(...RANKS.map(([id, kind], i) => undead(id, kind, 2 + i, FAILS)));
    expect(await turn()).toEqual({ ok: true });
    const { results, dc } = await told();
    expect(dc).toBe(13);
    expect(outcomes(results)).toEqual(Object.fromEntries(RANKS.map(([id], i) => [id, i < destroyed ? 'destroyed' : 'turned'])));
    for (const [i, [id]] of RANKS.entries()) expect((await tokenNow(id)).hp!.current === 0).toBe(i < destroyed);
    expect((await effectsNow()).map((r) => r.targetTokenId).sort()).toEqual(RANKS.slice(destroyed).map(([id]) => id).sort());
  });

  it('uses the cleric\'s DC for a wizard and cleric whose sheet names the wizard', async () => {
    await setSheet(2, {
      classes: [{ name: 'Wizard', level: 1 }, { name: 'Cleric', level: 2 }], level: 3, spellcasting: { class: 'Wizard', ability: 'intelligence' },
      stats: { wisdom: { score: 16, modifier: 3 }, intelligence: { score: 10, modifier: 0 } },
    });
    await place(undead('skeleton', 'Skeleton', 2, FAILS));
    expect(await turn()).toEqual({ ok: true });
    expect((await told()).dc).toBe(13);
  });

  it('changes only at those levels', () => {
    expect([1, 4, 5, 7, 8, 10, 11, 13, 14, 16, 17, 20].map(destroysUpTo)).toEqual([null, null, 0.5, 0.5, 1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it('takes a zombie to 0 past its Undead Fortitude and its temporary hit points, and asks no save for it', async () => {
    await setSheet(5);
    await place(undead('zombie', 'Zombie', 2, FAILS, { hp: { current: 22, max: 22, temp: 7 }, statBlock: { ...SRD_UNDEAD.Zombie, savingThrows: { wis: FAILS, con: PASSES } } }));
    await turn();
    expect(outcomes((await told()).results)).toEqual({ zombie: 'destroyed' });
    expect((await tokenNow('zombie')).hp).toMatchObject({ current: 0, temp: 0 });
    expect((await saves()).map((r) => r.purpose)).toEqual(['Wisdom Save (Turn Undead)']);
  });

  it('destroys none where an optional feature took the place of Destroy Undead, and still turns', async () => {
    await setSheet(5, { featuresAndTraits: [{ name: 'Test Other', replaces: 'Destroy Undead', origin: { kind: 'class', owner: 'Cleric' } }] });
    await place(undead('zombie', 'Zombie', 2, FAILS));
    await turn();
    expect(outcomes((await told()).results)).toEqual({ zombie: 'turned' });
  });

  it('leaves a creature without hit points or a readable challenge rating to the DM', async () => {
    await setSheet(5);
    await place(undead('bones', 'Skeleton', 2, FAILS, { hp: null }), undead('thing', 'Skeleton', 3, FAILS, { statBlock: { creatureType: 'Medium undead', savingThrows: { wis: FAILS } } }), undead('blank', 'Skeleton', 4, undefined, { statBlock: { creatureType: 'Medium undead' } }));
    await turn();
    const { results } = await told();
    expect(outcomes(results)).toEqual({ bones: 'byHand', thing: 'turned', blank: 'byHand' });
    expect(results.find((r) => r.tokenId === 'bones')!.note).toMatch(/by hand/);
    expect(results.find((r) => r.tokenId === 'thing')!.challengeRating).toBeNull();
  });
});

describe('who is asked', () => {
  it('every undead within 30 feet that may see or hear the cleric, and nothing else', async () => {
    await place(
      undead('near', 'Skeleton', 7, FAILS), undead('far', 'Skeleton', 8, FAILS), undead('above', 'Skeleton', 2, FAILS, { elevation: 40 }),
      undead('blind', 'Skeleton', 2, FAILS, { conditions: ['Blinded'] }), undead('deaf', 'Skeleton', 3, FAILS, { conditions: ['Deafened'] }),
      undead('senseless', 'Skeleton', 4, FAILS, { conditions: ['Blinded', 'Deafened'] }), undead('asleep', 'Skeleton', 4, FAILS, { conditions: ['Unconscious'] }),
      undead('fallen', 'Skeleton', 5, FAILS, { hp: { current: 0, max: 13, temp: 0 } }), undead('spirit', 'Skeleton', 5, FAILS, { layer: 'spirit' }),
      undead('statue', 'Skeleton', 5, FAILS, { type: 'object' }), undead('living', 'Skeleton', 6, FAILS, { statBlock: { ...SRD_UNDEAD.Skeleton, creatureType: 'Medium humanoid' } }),
    );
    await turn();
    expect((await told()).results.map((r) => r.tokenId).sort()).toEqual(['blind', 'deaf', 'near']);
  });

  it('a player\'s own undead too, whose player rolls the save', async () => {
    await place(undead('minion', 'Skeleton', 2, FAILS, { controlledBy: ids.bob }));
    await turn();
    expect(outcomes((await told()).results)).toEqual({ minion: 'turned' });
    expect((await saves()).map((r) => [r.userId, r.secret])).toEqual([[ids.bob, true]]);
  });

  it('answers a passed save with no effect', async () => {
    await setSheet(5);
    await place(undead('skeleton', 'Skeleton', 2, PASSES));
    await turn();
    expect(outcomes((await told()).results)).toEqual({ skeleton: 'stands' });
    expect(await effectsNow()).toEqual([]);
    expect((await tokenNow('skeleton')).hp!.current).toBe(13);
  });
});

describe('advantage on the save', () => {
  const d20s = async () => Object.fromEntries((await saves()).map((r) => [r.characterName, r.expression.replace(/\s/g, '').slice(0, 4)]));

  it('a lich\'s Turn Resistance, a ghast\'s Turn Defiance and the ghouls within 30 feet of it', async () => {
    const template = await prisma.creatureTemplate.create({ data: { campaignId, name: 'Ghoul', creatureType: 'Medium undead', challengeRating: '1', statBlock: toJson(SRD_UNDEAD.Ghoul) } });
    await place(
      undead('lich', 'Lich', 2, undefined, { name: 'Lich' }), undead('ghast', 'Ghast', 7, undefined, { name: 'Ghast' }), undead('ghoul', 'Ghoul', 3, undefined, { name: 'Ghoul 2' }),
      undead('renamed', 'Ghoul', 4, undefined, { name: 'Old Tom', creatureTemplateId: template.id }), undead('skeleton', 'Skeleton', 5, undefined, { name: 'Skeleton' }),
    );
    await turn();
    const { results } = await told();
    expect(Object.fromEntries(results.map((r) => [r.tokenId, r.advantage]))).toEqual({ lich: 'Turn Resistance', ghast: 'Turn Defiance', ghoul: 'Turn Defiance', renamed: 'Turn Defiance', skeleton: undefined });
    expect(await d20s()).toEqual({ Lich: '2d20', Ghast: '2d20', 'Ghoul 2': '2d20', 'Old Tom': '2d20', Skeleton: '1d20' });
  });

  it('none for a ghoul farther than 30 feet from the ghast, or beside one at 0 hit points', async () => {
    await place(undead('ghoul', 'Ghoul', 2), undead('ghast', 'Ghast', 9), undead('down', 'Ghast', 3, undefined, { hp: { current: 0, max: 36, temp: 0 } }));
    await turn();
    expect((await told()).results.map((r) => [r.tokenId, r.advantage])).toEqual([['ghoul', undefined]]);
  });

  it('Magic Resistance counts: turning is a magical effect', async () => {
    await place(undead('mage', 'Skeleton', 2, undefined, { statBlock: { ...SRD_UNDEAD.Skeleton, traits: [{ name: 'Magic Resistance', description: 'SRD 5.1' }] } }));
    await turn();
    await told();
    expect(await d20s()).toEqual({ Skeleton: '2d20' });
  });
});

describe('a turned creature', () => {
  it('takes no reactions, for 10 rounds on the cleric\'s clock, and the DM reads the rest as its turn starts', async () => {
    await place(undead('wight', 'Wight', 2, FAILS));
    await turn();
    await told();
    const [row] = await effectsNow();
    expect(row).toMatchObject({ targetTokenId: 'wight', sourceCharacterId: clericId, clockTokenId: 'cleric', remainingRounds: 10, hidden: false, pending: false });
    // What a page or an archive reads back is an effect like any other.
    expect(EffectApplySchema.safeParse({ targets: [{ tokenId: 'wight' }], effect: row.effect }).success).toBe(true);
    expect((await reactionsBarred(campaignId, [{ id: 'wight' }])).get('wight')).toMatch(/cannot take reactions/);
    sockets.gm.emit('initiative.add', { tokenId: 'wight', mapId });
    await until(() => of<{ combatants?: unknown[] }>('gm', 'initiative.state').some((s) => s.combatants?.length === 1), 'the order');
    await onTurnChange(getSocketInstance(), campaignId, { prev: null, next: 'wight', roundWrapped: false });
    await until(() => of<{ text: string }>('gm', 'effect.hook').some((n) => n.text === `Turned: ${TURNED_TEXT}`), 'the DM\'s text');
    expect(TURNED_TEXT).toContain('away from the Cleric');
    await barrier();
    for (const who of ['alice', 'bob', 'spec'] as const) expect(of(who, 'effect.hook')).toEqual([]);
    sockets.gm.emit('initiative.remove', { tokenId: 'wight', mapId });
    await until(() => of<{ combatants?: unknown[] }>('gm', 'initiative.state').at(-1)?.combatants?.length === 0, 'the empty order');
  });

  it('is so no longer once it takes damage, but not for damage it is immune to', async () => {
    await place(undead('wight', 'Wight', 2, FAILS), undead('other', 'Wight', 3, FAILS));
    await turn();
    await told();
    await ask('token.damage', { mapId, tokenId: 'wight', parts: [{ amount: 5, type: 'necrotic' }] });
    await barrier();
    expect(await effectsNow()).toHaveLength(2);
    await ask('token.damage', { mapId, tokenId: 'wight', parts: [{ amount: 1, type: 'fire' }] });
    await until(() => of<{ effects: unknown[] }>('gm', 'effects.state').at(-1)?.effects.length === 1, 'the ended effect');
    expect((await effectsNow()).map((r) => r.targetTokenId)).toEqual(['other']);
  });

  it('is so no longer once damage the DM types in on the token took temporary hit points alone', async () => {
    await place(undead('wight', 'Wight', 2, FAILS, { hp: { current: 45, max: 45, temp: 10 } }));
    await turn();
    await told();
    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: `turning-gm-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
    const hp = (current: number, temp: number) => agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/wight`).send({ hp: { current, max: 45, temp } });
    expect((await hp(45, 12)).status).toBe(200);
    expect(await effectsNow()).toHaveLength(1);
    expect((await hp(45, 7)).status).toBe(200);
    expect(await effectsNow()).toEqual([]);
  });

  it('turned again by the same cleric carries one effect, renewed', async () => {
    await place(undead('wight', 'Wight', 2, FAILS));
    await turn();
    await told();
    const [first] = await effectsNow();
    clearTurnings();
    heard.gm = [];
    await turn();
    await told();
    const rows = await effectsNow();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).not.toBe(first.id);
  });
});

describe('the automation of saves', () => {
  it('suggest: one card, nothing rolled until the DM resolves it, less the creatures left out', async () => {
    await automation('suggest');
    await setSheet(5);
    await place(undead('skeleton', 'Skeleton', 2, FAILS), undead('wight', 'Wight', 3, FAILS), undead('deafWall', 'Wight', 4, FAILS));
    expect(await turn()).toEqual({ ok: true });
    const open = await card();
    expect(open).toMatchObject({ mode: 'suggest', clericTokenId: 'cleric', dc: 13 });
    expect(open.targets.map((t) => [t.tokenId, t.challengeRating, t.destroyedOnFail])).toEqual([['skeleton', '1/4', true], ['wight', '3', false], ['deafWall', '3', false]]);
    expect(await saves()).toEqual([]);
    // A DM's page that loads is sent it again; a player's is not.
    heard.gm = [];
    sockets.gm.emit('reactions.request_state');
    sockets.alice.emit('reactions.request_state');
    expect((await card()).id).toBe(open.id);
    for (const who of ['alice', 'bob', 'spec'] as const) expect(await ask('undead.turn.resolve', { id: open.id, choice: 'resolve' }, who)).toMatchObject({ ok: false });
    expect(await ask('undead.turn.resolve', { id: open.id, choice: 'resolve', leaveOut: ['deafWall'] })).toEqual({ ok: true });
    expect(outcomes((await told()).results)).toEqual({ skeleton: 'destroyed', wight: 'turned' });
    expect(await ask('undead.turn.resolve', { id: open.id, choice: 'resolve' })).toMatchObject({ ok: false });
    await barrier();
    for (const who of ['alice', 'bob', 'spec'] as const) expect(of(who, 'undead.turn.card')).toEqual([]);
  });

  it('suggest: skipped, or asked for again, a card is closed and nothing happens', async () => {
    await automation('suggest');
    await place(undead('wight', 'Wight', 3, FAILS));
    await turn();
    const first = await card();
    clearTurnings(true);
    heard.gm = [];
    await turn();
    const second = await card();
    expect(of('gm', 'undead.turn.closed')).toEqual([{ id: first.id, choice: 'skip' }]);
    expect(await ask('undead.turn.resolve', { id: second.id, choice: 'skip' })).toEqual({ ok: true });
    expect([await saves(), await effectsNow()]).toEqual([[], []]);
  });

  it('manual: the creatures are named to the DM alone, and nothing is rolled', async () => {
    await automation('manual');
    await place(undead('wight', 'Wight', 3, FAILS));
    await turn();
    expect(await card()).toMatchObject({ id: null, mode: 'manual', targets: [{ tokenId: 'wight', name: 'Wight' }] });
    await barrier();
    expect([await saves(), await effectsNow(), of('alice', 'undead.turn.card')]).toEqual([[], [], []]);
  });

  it.each(['auto', 'suggest', 'manual'])('%s: the DM is told where no undead is near', async (mode) => {
    await automation(mode);
    await place(undead('far', 'Skeleton', 15, FAILS));
    expect(await turn()).toEqual({ ok: true });
    expect(await card()).toMatchObject({ id: null, mode, targets: [] });
  });
});

describe('what a member\'s socket hears', () => {
  const MEMBERS = ['alice', 'bob', 'spec'] as const;
  const unseen = (id: string, x: number, kind: Kind) => undead(id, kind, x, FAILS, { visible: false });
  const entry = (tokenId: string, initiative: number) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type: 'npc' as const, disposition: null, characterId: null });
  const fight = (...tokenIds: string[]) => setState(campaignId, { active: true, round: 1, currentTokenId: 'cleric', combatants: ['cleric', ...tokenIds].map((id, i) => entry(id, 20 - i)) });
  /** Every event at each member's socket, from the request to well after everything it caused. */
  const run = async (mode: string, tokens: object[]) => {
    clearTurnings();
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await setSheet(5);
    await automation(mode);
    await place(...tokens);
    fight(...tokens.slice(0, 1).map((t) => (t as { id: string }).id));
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await turn()).toEqual({ ok: true });
    if (mode === 'suggest') {
      const { id } = await card();
      if (id) expect(await ask('undead.turn.resolve', { id, choice: 'resolve' })).toEqual({ ok: true });
    }
    if (tokens.length > 0) await told();
    await barrier();
    return Object.fromEntries(MEMBERS.map((who) => [who, heard[who].map(([event]) => event)]));
  };

  afterEach(() => clearState(campaignId));

  it.each(['auto', 'suggest'])('%s: the same for no undead, a hidden one turned and three hidden ones destroyed', async (mode) => {
    const none = await run(mode, []);
    const one = await run(mode, [unseen('wight', 2, 'Wight')]);
    expect((await effectsNow()).map((r) => r.targetTokenId)).toEqual(['wight']);
    const three = await run(mode, [unseen('a', 2, 'Skeleton'), unseen('b', 3, 'Skeleton'), unseen('c', 4, 'Zombie')]);
    expect((await Promise.all(['a', 'b', 'c'].map(tokenNow))).map((t) => t.hp!.current)).toEqual([0, 0, 0]);
    // The barrier's own roll, and nothing else.
    expect(none).toEqual({ alice: ['dice.rolled'], bob: ['dice.rolled'], spec: ['dice.rolled'] });
    expect(one).toEqual(none);
    expect(three).toEqual(none);
    // The DM is sent each of them.
    expect(of('gm', 'map.changed').length).toBeGreaterThan(0);
    expect(of('gm', 'initiative.state').length).toBeGreaterThan(0);
  });

  it('one under the map\'s manual fog is told to the DM alone; with the fog lifted, to everyone', async () => {
    const at = undead('wight', 'Wight', 2, FAILS).position;
    const fogOver = (cells: Array<{ x: number; y: number }>) => {
      const revealed = new Array(400).fill(true);
      for (const { x, y } of cells) revealed[(19 - y) * 20 + x] = false;
      return prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: toJson({ fogCols: 20, fogRows: 20, cellPx: 50, revealed }) } });
    };
    try {
      for (const [cells, times] of [[[at], 0], [[], 1]] as const) {
        await fogOver([...cells]);
        await run('auto', [undead('wight', 'Wight', 2, FAILS)]);
        expect(of('gm', 'undead.turned')).toHaveLength(1);
        for (const who of MEMBERS) expect(of(who, 'undead.turned')).toHaveLength(times);
      }
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
  });

  it('one in plain sight is sent, and once: hidden ones beside it add nothing', async () => {
    const seen = [undead('wight', 'Wight', 2, FAILS), undead('bones', 'Skeleton', 3, FAILS)];
    const alone = await run('auto', seen);
    for (const who of MEMBERS) expect(alone[who]).toEqual(expect.arrayContaining(['map.changed', 'effects.state', 'undead.turned']));
    expect(await run('auto', [...seen, unseen('a', 2, 'Skeleton'), unseen('b', 3, 'Wight')])).toEqual(alone);
  });

  it('a send to everyone that one of these overtakes still reaches everyone', async () => {
    await place();
    await barrier();
    const io = getSocketInstance();
    const changed = new ChangedOnly();
    await changed.prime(async () => sendEffectsState(io, campaignId, await campaignSockets(io, campaignId) as unknown as EffectsRecipient[], changed));
    for (const who of WHO) heard[who] = [];
    await sendEffectsState(io, campaignId, undefined, changed);
    await barrier();
    expect(MEMBERS.map((who) => of(who, 'effects.state').length)).toEqual([0, 0, 0]);
    await Promise.all([sendEffectsState(io, campaignId), sendEffectsState(io, campaignId, undefined, changed)]);
    await barrier();
    for (const who of MEMBERS) expect(of(who, 'effects.state').length).toBeGreaterThan(0);
  });
});

describe('who may ask', () => {
  it('the cleric\'s player and the DM; no other player, no spectator', async () => {
    await place(undead('wight', 'Wight', 2, FAILS));
    expect(await turn('bob')).toEqual({ ok: false, error: 'Token not found' });
    expect(await ask('undead.turn', { mapId, tokenId: 'nobody' }, 'bob')).toEqual({ ok: false, error: 'Token not found' });
    expect(await turn('spec')).toMatchObject({ ok: false });
    expect(await saves()).toEqual([]);
    expect(await turn('gm')).toEqual({ ok: true });
    expect(outcomes((await told()).results)).toEqual({ wight: 'turned' });
  });

  it('not below 2nd level, not at 0 hit points, not on another map, not a player without a use left', async () => {
    await place(undead('wight', 'Wight', 2, FAILS));
    await setSheet(1);
    expect(await turn()).toMatchObject({ ok: false, error: expect.stringMatching(/2nd level/) });
    await setSheet(5, { hp: { maximum: 30, current: 0, temporary: 0 } });
    expect(await turn()).toMatchObject({ ok: false, error: 'The Cleric cannot act now' });
    const features = { featuresAndTraits: [{ name: 'Channel Divinity (1/rest)', uses: { max: 1, used: 1, recharge: 'short' } }] };
    await setSheet(5, features);
    expect(await turn()).toMatchObject({ ok: false, error: 'No use of Channel Divinity left' });
    expect(await ask('undead.turn', { mapId: randomUUID(), tokenId: 'cleric' }, 'alice')).toEqual({ ok: false, error: 'Map not found' });
    expect(await turn('gm')).toEqual({ ok: true });
    await told();
  });

  it('the same request twice at once is one', async () => {
    await place(undead('wight', 'Wight', 2, FAILS));
    // Either may come first: each reads the map and the sheet before the server looks for a repeat.
    const answers = await Promise.all([turn(), turn()]);
    expect(answers.sort((a, b) => Object.keys(a).length - Object.keys(b).length)).toEqual([{ ok: true }, { ok: true, repeated: true }]);
    await told();
    await barrier();
    expect(await saves()).toHaveLength(1);
  });
});

describe('undead.weakness', () => {
  const befall = (tokenId: string, weakness: string, who: Who = 'gm') => ask('undead.weakness', { mapId, tokenId, weakness }, who);
  const hpOf = async (id: string) => (await tokenNow(id)).hp!.current;

  it.each([['Vampire', 144], ['Vampire Spawn', 82]] as const)('%s: 20 radiant damage and disadvantage in sunlight, 20 acid damage in running water', async (kind, max) => {
    await place(undead('v', kind, 2));
    expect(await befall('v', 'sunlight')).toMatchObject({ ok: true, damage: { amount: 20, type: 'radiant' }, effectId: expect.any(String) });
    expect(await hpOf('v')).toBe(max - 20);
    const [row] = await effectsNow();
    expect(row).toMatchObject({ targetTokenId: 'v', hidden: true, remainingRounds: 1, clockTokenId: 'v' });
    expect((row.effect as { modifiers: unknown }).modifiers).toEqual([{ kind: 'roll', on: { kind: 'attack' }, mode: 'dis' }, { kind: 'roll', on: { kind: 'check' }, mode: 'dis' }]);
    // The next turn in sunlight: the damage again, the effect once.
    await befall('v', 'sunlight');
    expect(await effectsNow()).toHaveLength(1);
    expect(await befall('v', 'runningWater')).toEqual({ ok: true, damage: { amount: 20, type: 'acid' } });
    expect(await hpOf('v')).toBe(max - 60);
  });

  it('a stake paralyzes a vampire until it is removed, and destroys a vampire spawn', async () => {
    await place(undead('v', 'Vampire', 2), undead('spawn', 'Vampire Spawn', 3));
    const { effectId } = await befall('v', 'stake');
    expect((await tokenNow('v')).conditions).toEqual(['Paralyzed']);
    expect(await hpOf('v')).toBe(144);
    await ask('effect.end', { id: effectId });
    expect((await tokenNow('v')).conditions).toEqual([]);
    expect(await befall('spawn', 'stake')).toEqual({ ok: true, destroyed: true });
    expect(await hpOf('spawn')).toBe(0);
  });

  it('sunlight weighs on a shadow and a specter without damage; stake and water are for vampires only', async () => {
    await place(undead('shadow', 'Shadow', 2), undead('specter', 'Specter', 3), undead('skeleton', 'Skeleton', 4));
    for (const id of ['shadow', 'specter']) {
      const answer = await befall(id, 'sunlight');
      expect(answer).toEqual({ ok: true, effectId: expect.any(String) });
      for (const weakness of ['runningWater', 'stake']) expect(await befall(id, weakness)).toMatchObject({ ok: false });
    }
    expect(await befall('skeleton', 'sunlight')).toMatchObject({ ok: false });
    expect(await hpOf('shadow')).toBe(16);
  });

  it('is the DM\'s alone', async () => {
    await place(undead('v', 'Vampire', 2, undefined, { controlledBy: ids.alice }));
    for (const who of ['alice', 'bob', 'spec'] as const) expect(await befall('v', 'sunlight', who)).toMatchObject({ ok: false });
    expect(await hpOf('v')).toBe(144);
  });
});

describe('a turning a feature names', () => {
  const named = (name: string, turning: Record<string, unknown>) =>
    ({ name, description: '', effects: [{ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'turning', class: 'Cleric', cost: { from: 'Channel Divinity' }, ...turning }] }] });
  const give = (used = 0) => setSheet(3, { featuresAndTraits: [
    { name: 'Channel Divinity', uses: { max: 1, used, recharge: 'short' } },
    named('Grove Rebuke', { types: ['fey', 'fiend'], hear: true }),
    named('Single Rebuke', { types: ['celestial', 'fey'], one: true }),
    named('Watcher Rebuke', { types: ['aberration'], keepsReactions: true }),
  ] });
  const creature = (id: string, type: string, x: number, extra: object = {}) =>
    undead(id, 'Skeleton', x, FAILS, { statBlock: { ...SRD_UNDEAD.Skeleton, creatureType: `Medium ${type}`, savingThrows: { wis: FAILS } }, ...extra });
  const by = (feature: string, more: object = {}, who: Who = 'alice') => ask('undead.turn', { mapId, tokenId: 'cleric', feature, ...more }, who);
  const used = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: clericId } })).data as { featuresAndTraits: Array<{ uses?: { used: number } }> }).featuresAndTraits[0].uses!.used;

  beforeEach(async () => { await give(); });

  it('turns its types among those who hear it, takes the use itself, and damage ends it', async () => {
    await place(creature('sprite', 'fey', 2), creature('devil', 'fiend', 3), creature('bones', 'undead', 4), creature('deaf', 'fey', 5, { conditions: ['Deafened'] }));
    expect(await by('Grove Rebuke')).toEqual({ ok: true });
    expect(outcomes((await told()).results)).toEqual({ sprite: 'turned', devil: 'turned' });
    expect(await used()).toBe(1);
    const rows = await effectsNow();
    expect(rows.map((r) => [r.targetTokenId, (r.effect as { source: { name: string } }).source.name]).sort()).toEqual([['devil', 'Grove Rebuke'], ['sprite', 'Grove Rebuke']]);
    await ask('token.damage', { mapId, tokenId: 'sprite', parts: [{ amount: 1, type: 'fire' }] });
    await until(() => of<{ effects: Array<{ targetTokenId?: string }> }>('gm', 'effects.state').at(-1)?.effects.every((e) => e.targetTokenId !== 'sprite'), 'the effect to end');
    expect((await effectsNow()).filter((r) => r.targetTokenId === 'sprite')).toEqual([]);
    expect(await by('Grove Rebuke')).toEqual({ ok: true, repeated: true });
  });

  it('of one creature, asks only the chosen one, and answers the same whatever it is', async () => {
    expect(await by('Single Rebuke')).toEqual({ ok: false, error: 'Choose the creature it turns' });
    expect(await used()).toBe(0);
    await place(creature('sprite', 'fey', 2), creature('other', 'fey', 3), creature('devil', 'fiend', 4), creature('unseen', 'fey', 5, { visible: false }));
    expect(await by('Single Rebuke', { target: 'sprite' })).toEqual({ ok: true });
    expect(outcomes((await told()).results)).toEqual({ sprite: 'turned' });
    for (const target of ['devil', 'unseen', 'nobody']) {
      clearTurnings();
      await give();
      expect(await by('Single Rebuke', { target })).toEqual({ ok: true });
    }
    // The hidden one is asked and may be turned: the DM's alone to know.
    await until(() => of<Told>('gm', 'undead.turned').some((t) => t.results.some((r) => r.tokenId === 'unseen')), 'the hidden one turned');
    await barrier();
    expect(JSON.stringify([heard.alice, heard.bob, heard.spec])).not.toContain('unseen');
  });

  it('leaves the reactions where the feature says so', async () => {
    await place(creature('thing', 'aberration', 2));
    expect(await by('Watcher Rebuke')).toEqual({ ok: true });
    await told();
    const [row] = await effectsNow();
    const effect = row.effect as { modifiers: unknown[]; hooks: Array<{ action: { prompt: string } }> };
    expect(effect.modifiers).toEqual([]);
    expect(effect.hooks[0].action.prompt).not.toContain('reactions');
  });

  it('says why it refuses a creature in a form', async () => {
    await setSheet(3, { featuresAndTraits: [named('Grove Rebuke', { types: ['fey'] })], hp: { maximum: 30, current: 30, temporary: 0, form: { current: 10, maximum: 10, mind: 'form' } } });
    await place(creature('sprite', 'fey', 2));
    expect(await by('Grove Rebuke')).toEqual({ ok: false, error: 'A creature in that form does not have its own features' });
  });

  it('is refused for a name the sheet gives none, and to a player with no use left, never to the DM', async () => {
    await place(creature('sprite', 'fey', 2));
    expect(await by('Nothing Rebuke')).toEqual({ ok: false, error: 'Nothing Rebuke turns nobody' });
    await give(1);
    expect(await by('Grove Rebuke')).toMatchObject({ ok: false });
    expect(await by('Grove Rebuke', {}, 'gm')).toEqual({ ok: true, warning: expect.stringContaining('no use of Channel Divinity was taken') });
  });
});

describe('a feature that turns further creature types', () => {
  const ward = { kind: 'feat', owner: '*', name: 'test ward' };
  beforeAll(() => prisma.featureMapping.create({ data: { ...ward, mapping: { turnsAlso: ['fiend'] } } }));
  afterAll(() => prisma.featureMapping.deleteMany({ where: ward }));
  const imp = () => ({ ...undead('imp', 'Skeleton', 3, FAILS), statBlock: { ...undead('imp', 'Skeleton', 3, FAILS).statBlock, creatureType: 'Medium fiend' } });

  it('turns them too, destroys none of them, and leaves them to a cleric without it', async () => {
    // What an earlier test still has on its way is let arrive first.
    await new Promise((r) => setTimeout(r, 500));
    await barrier();
    heard.gm = [];
    await setSheet(5);
    await place(imp(), undead('skeleton', 'Skeleton', 2, FAILS));
    expect(await turn()).toEqual({ ok: true });
    expect(outcomes((await told()).results)).toEqual({ skeleton: 'destroyed' });
    await setSheet(5, { featuresAndTraits: [{ name: 'Test Ward', description: '' }] });
    await place(imp(), undead('skeleton', 'Skeleton', 2, FAILS));
    heard.gm = [];
    clearTurnings();
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    expect(await turn()).toEqual({ ok: true });
    expect(outcomes((await told()).results)).toEqual({ imp: 'turned', skeleton: 'destroyed' });
  });

  it('turns no player character, whatever kind it adds', async () => {
    await prisma.featureMapping.update({ where: { kind_owner_name: ward }, data: { mapping: { turnsAlso: ['humanoid'] } } });
    const friend = await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Friend', gameSystem: 'FIFTH_EDITION', data: toJson(sheet(1)) } });
    try {
      await new Promise((r) => setTimeout(r, 500));
      await barrier();
      clearTurnings();
      heard.gm = [];
      await setSheet(5, { featuresAndTraits: [{ name: 'Test Ward', description: '' }] });
      await place(undead('skeleton', 'Skeleton', 2, FAILS), { ...base, id: 'friend', name: 'Friend', position: { x: 3, y: 1 }, type: 'player', characterId: friend.id, controlledBy: ids.bob, hp: null });
      expect(await turn()).toEqual({ ok: true });
      expect(outcomes((await told()).results)).toEqual({ skeleton: 'destroyed' });
    } finally {
      await prisma.character.delete({ where: { id: friend.id } });
    }
  });
});

describe('what an undead has against the cleric', () => {
  const ward = { name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 6 }, when: ['vsMarked'] }], inState: { key: 'test-ward', foe: true }, markTargetId: 'cleric' };
  const dread = { name: 'Test Dread', source: { kind: 'area', name: 'Test Dread', id: 'aura:cleric:cleric:x' }, modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'dis', when: ['vsAuraHolder'] }] };
  const notices = () => of<{ text: string }>('gm', 'effect.hook').map((e) => e.text).join('\n');

  it('counts in its save, and stays out where the player who reads it is not sent the cleric: the DM is told', async () => {
    const save = async (shown: boolean) => {
      clearTurnings();
      for (const who of WHO) heard[who] = [];
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      // Bob's own undead: he reads its save.
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([{ ...cleric(), obscured: !shown }, undead('zombie', 'Zombie', 2, 0, { controlledBy: ids.bob })]) } });
      await prisma.activeEffect.createMany({ data: [ward, dread].map((effect) => ({ campaignId, targetTokenId: 'zombie', appliedById: ids.gm, effect: toJson(effect) })) });
      expect(await turn()).toMatchObject({ ok: true });
      await told();
      return (await saves())[0].expression;
    };
    expect(await save(true)).toMatch(/^2d20kl1.*1d6/);
    expect(notices()).not.toContain('left out');
    expect(await save(false)).toMatch(/^1d20(?!.*1d6)/);
    await until(() => notices().includes('adds dice to this save') && notices().includes('disadvantage on this save'), 'the notices');
  });
});
