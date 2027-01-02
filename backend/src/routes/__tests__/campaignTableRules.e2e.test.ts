/**
 * The table rules in Campaign.rules (Mistwarden, 2026-12-18): saved by PUT /api/campaigns/:id merged into what is
 * stored (no migration: a campaign that never set one reads the SRD 5.1 value), refused when no choice, read with
 * the character's campaign, and applied on the server to a player's saved level-up and to a creature's speed.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-table-rules-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { speedsOfTokens } from '../../services/creatureSpeeds';
import * as areaZones from '../../services/areaZones';
import { TABLE_RULE_DEFAULTS, tableRulesOf } from '../../utils/rules/tableRules';

const app = createTestApp();
const users: string[] = [];
const campaigns: string[] = [];

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (more: Record<string, unknown> = {}) => ({
  characterName: 'Bram', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2, armorClass: 15, inspiration: false,
  hp: { current: 24, maximum: 28, temporary: 0 },
  stats: { strength: stat(16), dexterity: stat(12), constitution: stat(14), intelligence: stat(14), wisdom: stat(12), charisma: stat(10) },
  classes: [{ name: 'Fighter', level: 3 }], levelUps: [], baseSpeed: 30, speedMode: 'computed', inventory: [{ name: 'Anvil', weight: 100, quantity: 1 }],
  conditions: [], exhaustionLevel: 0, ...more,
});
const entry = (className: string, hp: 'average' | 'roll', level = 4) => ({
  at: '2026-12-18T10:00:00.000Z', className, classLevel: level, level, hpGain: 7, ...(hp === 'roll' ? { hpRoll: 5 } : {}), choices: { hp }, changes: [],
});

describe('the table rules of a campaign', () => {
  let campaignId: string;
  let characterId: string;
  let gmAgent: request.Agent;
  let playerAgent: request.Agent;

  const login = async (email: string) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
    return agent;
  };
  const setRules = (rules: Record<string, unknown>) => gmAgent.put(`/api/campaigns/${campaignId}`).send({ rules });
  /** The player saves the character as it is stored now with `change` applied. */
  const save = async (change: (data: Record<string, unknown>) => Record<string, unknown>) => {
    const loaded = (await playerAgent.get(`/api/characters/${characterId}`)).body.character;
    return playerAgent.put(`/api/characters/${characterId}`).send({ data: change(loaded.data), updatedAt: loaded.updatedAt });
  };
  const levelUp = (data: Record<string, unknown>, e: ReturnType<typeof entry>) => ({ ...data, level: 4, levelUps: [...(data.levelUps as unknown[]), e] });
  const walkSpeed = async () => {
    const speeds = await speedsOfTokens(prisma, campaignId, [{ id: 't1', characterId, conditions: [], statBlock: null }], (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).rules);
    return speeds.get('t1')!.walk;
  };

  beforeAll(async () => {
    const gm = await createTestUser({ displayName: 'Table Rules DM' });
    const player = await createTestUser({ displayName: 'Table Rules Player' });
    users.push(gm.id, player.id);
    const campaign = await createTestCampaign(gm.id, { gameSystem: 'FIFTH_EDITION' });
    campaigns.push(campaign.id);
    campaignId = campaign.id;
    const character = await prisma.character.create({ data: { userId: player.id, campaignId, gameSystem: 'FIFTH_EDITION', name: 'Bram', data: sheet() } });
    characterId = character.id;
    await prisma.campaignMembership.createMany({
      data: [{ userId: gm.id, campaignId, role: 'GM', characterIds: [] }, { userId: player.id, campaignId, role: 'PLAYER', characterIds: [characterId] }],
    });
    gmAgent = await login(gm.email);
    playerAgent = await login(player.email);
  });

  afterAll(async () => {
    await cleanupCampaigns(campaigns);
    await cleanupUsers(users);
    await prisma.$disconnect();
    fs.rmSync(SCRATCH, { recursive: true, force: true });
  });

  it('read as the SRD 5.1 rule for a campaign that never set one, with no stored row to change', async () => {
    const stored = (await gmAgent.get(`/api/campaigns/${campaignId}`)).body.campaign.rules;
    expect(stored).not.toHaveProperty('restVariant');
    expect(tableRulesOf(stored)).toEqual(TABLE_RULE_DEFAULTS);
  });

  it('start inspiration as the edition has it: advantage in 2014, the default edition, a reroll in 2024', async () => {
    for (const [edition, effect] of [[undefined, 'advantage'], ['2014', 'advantage'], ['2024', 'reroll']] as const) {
      const made = await gmAgent.post('/api/campaigns').send({ name: `Inspired ${edition}`, gameSystem: 'FIFTH_EDITION', ...(edition && { edition }) });
      expect(made.status).toBe(201);
      const { id } = made.body.campaign as { id: string };
      campaigns.push(id);
      expect((await prisma.campaign.findUniqueOrThrow({ where: { id } })).inspirationEffect).toBe(effect);
    }
  });

  it('are merged into the stored rules one at a time, and the sheet reads them with the character\'s campaign', async () => {
    expect((await setRules({ equipCostShield: 'bonus' })).status).toBe(200);
    expect((await setRules({ restVariant: 'gritty' })).status).toBe(200);
    const merged = await setRules({ levelUpHp: 'average', encumbrance: 'variant', freeFeatAtLevel1: true, multiclassMinimums: false, longRestHealing: 'slow' });
    expect(merged.status).toBe(200);
    expect(merged.body.campaign.rules).toMatchObject({ equipCostShield: 'bonus', restVariant: 'gritty', levelUpHp: 'average', encumbrance: 'variant', freeFeatAtLevel1: true, multiclassMinimums: false, longRestHealing: 'slow' });
    expect((await gmAgent.get(`/api/characters/${characterId}`)).body.character.campaign.rules).toMatchObject({ restVariant: 'gritty', levelUpHp: 'average' });
  });

  it('bring the starting table of a rule that offers one as it is switched on', async () => {
    const names = async () => (await prisma.campaignTable.findMany({ where: { campaignId } })).map((t) => t.name);
    expect((await setRules({ scrollMishaps: false })).status).toBe(200);
    expect(await names()).toEqual([]);
    expect((await setRules({ scrollMishaps: true })).status).toBe(200);
    expect(await names()).toEqual(['Failed scrolls']);
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
    await setRules({ scrollMishaps: false });
  });

  it('work out the zones again when who is in an area or in a line changes, and not for another rule', async () => {
    const sync = jest.spyOn(areaZones, 'zonesAfterAreaRule');
    try {
      expect((await setRules({ restVariant: 'epic' })).status).toBe(200);
      expect(sync).not.toHaveBeenCalled();
      expect((await setRules({ areaHit: 'centre' })).status).toBe(200);
      expect((await setRules({ lineHit: 'quarter' })).status).toBe(200);
      expect(sync.mock.calls).toEqual([[campaignId], [campaignId]]);
      expect(tableRulesOf((await gmAgent.get(`/api/campaigns/${campaignId}`)).body.campaign.rules)).toMatchObject({ areaHit: 'centre', lineHit: 'quarter' });
    } finally {
      sync.mockRestore();
      await setRules({ restVariant: 'normal', areaHit: 'touch', lineHit: 'centre' });
    }
  });

  it('refuse a value that is no choice, and refuse a player', async () => {
    const bad = await setRules({ restVariant: 'long' });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toBe('restVariant must be normal, gritty or epic');
    expect((await playerAgent.put(`/api/campaigns/${campaignId}`).send({ rules: { restVariant: 'epic' } })).status).toBeGreaterThanOrEqual(403);
  });

  describe('hit points on a level-up, judged on the server', () => {
    beforeAll(async () => { await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {}, optionalRules: {} } }); });

    it('let a player take the roll or the average by default', async () => {
      const first = await save((d) => levelUp(d, entry('Fighter', 'roll')));
      expect(first.status).toBe(200);
      const second = await save((d) => ({ ...d, level: 5, levelUps: [...(d.levelUps as unknown[]), entry('Fighter', 'average', 5)] }));
      expect(second.status).toBe(200);
    });

    it('refuse a roll under the fixed average, and the average under a roll', async () => {
      await setRules({ levelUpHp: 'average' });
      const rolled = await save((d) => ({ ...d, level: 6, levelUps: [...(d.levelUps as unknown[]), entry('Fighter', 'roll', 6)] }));
      expect(rolled.status).toBe(403);
      expect(rolled.body.code).toBe('LEVEL_UP_HP_RULE');
      expect((await save((d) => ({ ...d, level: 6, levelUps: [...(d.levelUps as unknown[]), entry('Fighter', 'average', 6)] }))).status).toBe(200);
      await setRules({ levelUpHp: 'rerollOnes' });
      const fixed = await save((d) => ({ ...d, level: 7, levelUps: [...(d.levelUps as unknown[]), entry('Fighter', 'average', 7)] }));
      expect(fixed.status).toBe(403);
      expect(fixed.body.code).toBe('LEVEL_UP_HP_RULE');
      expect((await save((d) => ({ ...d, level: 7, levelUps: [...(d.levelUps as unknown[]), entry('Fighter', 'roll', 7)] }))).status).toBe(200);
    });

    it('never bind the DM, who can always level up', async () => {
      await setRules({ levelUpHp: 'roll' });
      const loaded = (await gmAgent.get(`/api/characters/${characterId}`)).body.character;
      const res = await gmAgent.put(`/api/characters/${characterId}`).send({ data: { ...loaded.data, level: 8, levelUps: [...loaded.data.levelUps, entry('Fighter', 'average', 8)] }, updatedAt: loaded.updatedAt });
      expect(res.status).toBe(200);
    });
  });

  describe('multiclass minimums, judged on the server', () => {
    beforeAll(async () => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {}, optionalRules: {} } });
      await prisma.character.update({ where: { id: characterId }, data: { data: sheet({ stats: { strength: stat(16), dexterity: stat(12), constitution: stat(14), intelligence: stat(12), wisdom: stat(12), charisma: stat(10) } }) } });
    });

    it('refuse a new class whose ability score is under 13, under the SRD rule', async () => {
      const res = await save((d) => ({ ...levelUp(d, entry('Wizard', 'average')), classes: [{ name: 'Fighter', level: 3 }, { name: 'Wizard', level: 1 }] }));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('MULTICLASS_MINIMUMS');
    });

    it('refuse it with no level-up entry at all, by a sheet that only adds the class', async () => {
      const res = await save((d) => ({ ...d, classes: [{ name: 'Fighter', level: 3 }, { name: 'Wizard', level: 1 }] }));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('MULTICLASS_MINIMUMS');
    });

    it('come from the class row where it states them, and the sheet keeps how that class casts', async () => {
      const progression = {
        hitDie: 8, savingThrows: [], casterKind: 'half-up', spellcastingAbility: 'intelligence', preparedSpells: { level: 'half' }, subclassLevel: 3,
        multiclass: { minimums: { all: ['intelligence'] } }, levels: Array.from({ length: 20 }, () => ({ features: [] })),
      };
      await prisma.classTemplate.create({ data: { name: 'Test Tinker', source: 'custom', campaignId, progression } });
      const casting = { casterKind: 'half-up', spellcastingAbility: 'intelligence', preparedSpells: { ability: 'intelligence', level: 'half' } };
      const into = (name: string) => save((d) => ({ ...levelUp(d, entry(name, 'average')), classes: [{ name: 'Fighter', level: 3 }, { name, level: 1, casting }] }));
      const before = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
      // Intelligence 12: under the row's 13.
      const refused = await into('Test Tinker');
      expect(refused.status).toBe(403);
      expect(refused.body.code).toBe('MULTICLASS_MINIMUMS');
      expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data).toEqual(before.data);
      const smart = { ...(before.data as Record<string, unknown>), stats: { ...((before.data as { stats: object }).stats), intelligence: stat(13) } };
      await prisma.character.update({ where: { id: characterId }, data: { data: smart as never } });
      expect((await into('Test Tinker')).status).toBe(200);
      expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data).toMatchObject({ classes: [{ name: 'Fighter' }, { name: 'Test Tinker', level: 1, casting }] });
      await prisma.character.update({ where: { id: characterId }, data: { data: before.data as never } });
    });

    it('let it through once the table ignores the minimums', async () => {
      await setRules({ multiclassMinimums: false });
      const res = await save((d) => ({ ...levelUp(d, entry('Wizard', 'average')), classes: [{ name: 'Fighter', level: 3 }, { name: 'Wizard', level: 1 }] }));
      expect(res.status).toBe(200);
    });
  });

  describe('the optional features of a class, judged on the server', () => {
    const tools = { name: 'Test Tools', description: '', replaces: 'Test Trick', origin: { kind: 'class', owner: 'Fighter', level: 4 } };
    const trick = { name: 'Test Trick', description: 'My words.', origin: { kind: 'class', owner: 'Fighter', level: 1 } };
    const taken = { ...entry('Fighter', 'average'), choices: { hp: 'average', optionalFeatures: ['Test Tools'] }, changes: [{ path: 'featuresAndTraits', removed: [{ index: 0, item: trick }] }, { path: 'featuresAndTraits', added: [tools] }] };
    const take = () => save((d) => ({ ...levelUp(d, taken as never), featuresAndTraits: [tools] }));

    beforeAll(async () => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {}, optionalRules: {} } });
      await prisma.character.update({ where: { id: characterId }, data: { data: sheet({ featuresAndTraits: [trick] }) as never } });
    });

    it('are refused to a player while the rule is off, as it is by default', async () => {
      const res = await take();
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('OPTIONAL_FEATURES_OFF');
    });

    it('are taken once it is on, and switching it off removes nothing', async () => {
      expect((await gmAgent.put(`/api/campaigns/${campaignId}`).send({ optionalRules: { optionalFeatures: true } })).status).toBe(200);
      expect((await take()).status).toBe(200);
      expect((await gmAgent.put(`/api/campaigns/${campaignId}`).send({ optionalRules: { optionalFeatures: false } })).status).toBe(200);
      const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data as { featuresAndTraits: unknown[]; levelUps: Array<{ changes: unknown[] }> };
      expect((await stored()).featuresAndTraits).toEqual([tools]);
      // The removed feature is in the record, whole; an ordinary save goes through.
      expect((await stored()).levelUps[0].changes[0]).toEqual({ path: 'featuresAndTraits', removed: [{ index: 0, item: trick }] });
      expect((await save((d) => ({ ...d, inspiration: true }))).status).toBe(200);
      expect((await stored()).featuresAndTraits).toEqual([tools]);
    });
  });

  describe('speed under the encumbrance variant', () => {
    beforeAll(async () => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {}, trackEncumbrance: true } });
      await prisma.character.update({ where: { id: characterId }, data: { data: sheet() } });
    });

    it('is the SRD speed under the simple rule, 10 feet less over 5 times Strength and 20 over 10 times (Strength 16, 100 lb)', async () => {
      expect(await walkSpeed()).toBe(30);
      await setRules({ encumbrance: 'simple' });
      expect(await walkSpeed()).toBe(30);
      await setRules({ encumbrance: 'variant' });
      expect(await walkSpeed()).toBe(20);
      await prisma.character.update({ where: { id: characterId }, data: { data: sheet({ inventory: [{ name: 'Anvil', weight: 170, quantity: 1 }] }) } });
      expect(await walkSpeed()).toBe(10);
    });

    it('counts the coins where the table does: 500 weigh 10 pounds', async () => {
      await prisma.character.update({ where: { id: characterId }, data: { data: sheet({ inventory: [{ name: 'Crate', weight: 75, quantity: 1 }], currency: { cp: 0, sp: 0, ep: 0, gp: 500, pp: 0 } }) } });
      expect(await walkSpeed()).toBe(30);
      expect((await setRules({ coinWeight: true })).status).toBe(200);
      expect(await walkSpeed()).toBe(20);
      expect((await playerAgent.put(`/api/campaigns/${campaignId}`).send({ rules: { coinWeight: false, instantDeath: true, materialComponents: 'all' } })).status).toBe(403);
      expect(tableRulesOf((await gmAgent.get(`/api/campaigns/${campaignId}`)).body.campaign.rules)).toMatchObject({ coinWeight: true, instantDeath: false, materialComponents: 'off' });
    });

    it('is the SRD speed again where the campaign tracks no weight', async () => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { trackEncumbrance: false } });
      expect(await walkSpeed()).toBe(30);
    });
  });

  it('go with a stored campaign that has none of them, with no migration', async () => {
    expect(tableRulesOf({ exhaustion: '2014-levels', surprise: '2014-skip-turn', grapple: '2014-contest', oneSlotPerTurn: false, heroicInspiration: false, bloodied: false })).toEqual(TABLE_RULE_DEFAULTS);
  });
});
