// Added for Mistwarden on 2027-01-01.
/**
 * No answer carries a secret of the instance or of an account.
 *
 * Every GET route, read from the app itself so a new one is swept without
 * being listed, is asked by an administrator, a DM and a player. One of them
 * has to be answered: a route that needs something this file does not make is
 * named in ELSEWHERE, with the file that reads it. The password
 * hashes, two-factor secrets and backup codes of the accounts, the hashes of
 * their reset and invitation links, and the keys in the environment (the mail
 * password, the AI key, the session secret, the setup token, the database's
 * address) are in none of the answers, nor in the campaign archive unpacked,
 * nor in what the log wrote meanwhile. Keys in the environment are shown only
 * as set or not set.
 *
 * An instance backup is the one exception, and is not swept: it is the whole
 * database, password hashes included, or nobody could sign in after a restore.
 * It holds none of the keys in the environment. Only an administrator
 * downloads one.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-secrets-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');
process.env.BACKUP_DIR = path.join(SCRATCH, 'backups');
const KEYS = {
  SMTP_PASS: 'sweep-mail-password-7f3a',
  AI_API_KEY: 'sweep-ai-key-7f3a',
  SESSION_SECRET: 'sweep-session-secret-7f3a-0123456789abcdef',
  SETUP_TOKEN: 'sweep-setup-token-7f3a',
};
const before = Object.fromEntries([...Object.keys(KEYS), 'SMTP_HOST', 'SMTP_USER', 'AI_PROVIDER'].map((k) => [k, process.env[k]]));
Object.assign(process.env, KEYS, { SMTP_HOST: 'mail.test.invalid', SMTP_USER: 'mailer', AI_PROVIDER: 'anthropic' });

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { mountedRoutes, routeKey } from '../../__tests__/helpers/routeInventory';
import { captureLogs } from '../../__tests__/helpers/logCapture';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { openArchiveFile, readArchiveEntry, UnpackedTotal } from '../../utils/archive';
import { hashResetToken } from '../../services/passwordResetTokens';
import { createInviteLink } from '../../services/inviteLinks';
import { getBlankTemplate } from '../../utils/character-templates';
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(60000);

const app = createTestApp();
const ROLES = ['admin', 'dm', 'player'] as const;
type Role = (typeof ROLES)[number];
const agents = {} as Record<Role, request.Agent>;
const userIds = {} as Record<Role, string>;
const secrets: Record<string, string> = { ...KEYS, 'the database address': process.env.DATABASE_URL! };
let campaignId: string;
let mapId: string;
let characterId: string;
/** One of each thing a route below is asked for by its id, by the part of the address before it. */
const made: Record<string, string> = {};
/** A picture of one pixel. */
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex');

/** GET routes nobody is answered 200 here, and the test file that reads each. */
const ELSEWHERE: Record<string, string> = {
  'GET /api/sheet-form': 'routes/__tests__/sheetForm.e2e.test.ts',
  // The one exception named at the top.
  'GET /api/admin/backups/:filename/download': 'routes/__tests__/adminRoutes.e2e.test.ts',
  'GET /api/campaigns/left/:campaignId': 'routes/__tests__/leftCampaignNotes.e2e.test.ts',
  'GET /api/campaigns/left/:campaignId/notes': 'routes/__tests__/leftCampaignNotes.e2e.test.ts',
  'GET /api/campaigns/left/:campaignId/notes/:noteId': 'routes/__tests__/leftCampaignNotes.e2e.test.ts',
  'GET /api/campaigns/:campaignId/macros/:macroId': 'routes/__tests__/diceMacros.e2e.test.ts',
  'GET /api/campaigns/:campaignId/library-tables/:source/:key': 'routes/__tests__/libraryTables.e2e.test.ts',
  'GET /api/campaigns/:campaignId/maps/:id/export-uvtt': 'routes/__tests__/exportReferenceChecks.e2e.test.ts',
  'GET /api/campaigns/:campaignId/spells/:spellId': 'routes/__tests__/spells.e2e.test.ts',
  'GET /api/campaigns/:campaignId/classes/:classId': 'routes/__tests__/classes.e2e.test.ts',
  'GET /api/campaigns/:campaignId/items/:itemId': 'routes/__tests__/items.e2e.test.ts',
  'GET /api/spells/:spellId': 'routes/__tests__/instanceLibrary.e2e.test.ts',
  'GET /api/classes/:classId': 'routes/__tests__/instanceLibrary.e2e.test.ts',
  'GET /api/items/:itemId': 'routes/__tests__/instanceLibrary.e2e.test.ts',
  'GET /api/assets/import-zip/:jobId': 'routes/__tests__/assetZipImport.e2e.test.ts',
  'GET /api/assets/audio/:id': 'routes/__tests__/atmosphereAudioAccess.e2e.test.ts',
};

/** The names of the secrets a text holds. */
const held = (text: string) => Object.keys(secrets).filter((name) => text.includes(secrets[name]));

const fetchAll = (agent: request.Agent, url: string) => agent.get(url).buffer(true).parse((res, done) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => done(null, Buffer.concat(chunks)));
});

beforeAll(async () => {
  for (const role of ROLES) {
    const user = await createTestUser({ displayName: `Secrets ${role}`, role: role === 'admin' ? 'ADMIN' : 'USER' });
    userIds[role] = user.id;
    agents[role] = request.agent(app);
    expect((await agents[role].post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
    const mfaSecret = `SWEEPMFA${role.toUpperCase()}ABCDEFGH`;
    const backupCode = `sweep-backup-code-hash-${role}`;
    await prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: true, mfaSecret, mfaBackupCodes: [backupCode] } });
    const token = hashResetToken(randomUUID());
    await prisma.passwordResetToken.create({ data: { userId: user.id, token, expiresAt: new Date(Date.now() + 60_000) } });
    Object.assign(secrets, {
      [`password hash of the ${role}`]: user.passwordHash,
      [`two-factor secret of the ${role}`]: mfaSecret,
      [`backup code of the ${role}`]: backupCode,
      [`reset link of the ${role}`]: token,
    });
  }
  campaignId = (await createTestCampaign(userIds.dm, { name: 'Secrets', gameSystem: 'FIFTH_EDITION' })).id;
  characterId = (await prisma.character.create({
    data: { userId: userIds.player, campaignId, name: 'Mora', gameSystem: 'FIFTH_EDITION', data: toJson(getBlankTemplate('FIFTH_EDITION').data) },
  })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: userIds.dm, campaignId, role: 'GM' as const, characterIds: [] },
    { userId: userIds.admin, campaignId, role: 'PLAYER' as const, characterIds: [] },
    { userId: userIds.player, campaignId, role: 'PLAYER' as const, characterIds: [characterId] },
  ] });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [] },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  fs.mkdirSync(path.join(SCRATCH, 'uploads'), { recursive: true });
  const asset = async (type: 'MAP' | 'TOKEN' | 'DOCUMENT' | 'AVATAR', name: string, bytes: Buffer, mimeType: string) => {
    const filePath = path.join(SCRATCH, 'uploads', name);
    fs.writeFileSync(filePath, bytes);
    return (await prisma.asset.create({ data: {
      type, scope: type === 'AVATAR' ? 'USER' : 'CAMPAIGN', campaignId: type === 'AVATAR' ? null : campaignId, uploadedById: type === 'AVATAR' ? userIds.player : userIds.dm,
      filename: name, originalName: name, mimeType, fileSize: bytes.length, filePath, name,
    } })).id;
  };
  made['/assets/maps/'] = await asset('MAP', 'hall.png', PNG, 'image/png');
  made['/assets/tokens/'] = made['/assets/'] = await asset('TOKEN', 'fox.png', PNG, 'image/png');
  made['/assets/documents/'] = await asset('DOCUMENT', 'notes.md', Buffer.from('A note'), 'text/markdown');
  await asset('AVATAR', 'face.png', PNG, 'image/png');
  await prisma.user.update({ where: { id: userIds.player }, data: { avatarUrl: `/api/assets/avatars/${userIds.player}` } });
  made['/character-templates/'] = (await prisma.characterTemplate.create({ data: { createdById: userIds.dm, name: 'Template', gameSystem: 'FIFTH_EDITION', data: {} } })).id;
  made['/notes/'] = (await prisma.personalNote.create({ data: { campaignId, userId: userIds.dm, title: 'Note', content: 'Text' } })).id;
  made['/creatures/'] = (await prisma.creatureTemplate.create({ data: { campaignId, name: 'Wolf', gameSystem: 'FIFTH_EDITION', source: 'custom', statBlock: {} } })).id;
  made['/token-templates/'] = (await prisma.tokenTemplate.create({ data: { campaignId, name: 'Guard' } })).id;
  const { url } = await createInviteLink(campaignId, { expiresInDays: 7, maxUses: 5 });
  secrets['the invitation link'] = url.split('#')[1];
  secrets['the invitation link\'s hash'] = hashResetToken(url.split('#')[1]);
});

afterAll(async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.asset.deleteMany({ where: { uploadedById: { in: Object.values(userIds) } } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(Object.values(userIds));
  await prisma.$disconnect();
  for (const [key, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

/** The route's address with what this file made, and made-up ids for the rest. */
function addressOf(route: string, role: Role): string {
  return route
    .replace(':campaignId', campaignId)
    .replace(`${campaignId}/maps/:id`, `${campaignId}/maps/${mapId}`)
    .replace('/characters/:id', `/characters/${characterId}`)
    .replace(':characterId', characterId)
    .replace('/users/:id', `/users/${role === 'admin' ? userIds.player : userIds[role]}`)
    .replace(':userId', userIds.player)
    .replace('/templates/:gameSystem/:templateName', '/templates/FIFTH_EDITION/blank')
    .replace(/(\/[^:]*\/)?:\w+/g, (found) => {
      const before = found.slice(0, found.indexOf(':'));
      const of = Object.keys(made).filter((part) => before.endsWith(part)).sort((a, b) => b.length - a.length)[0];
      return before + (of ? made[of] : randomUUID());
    });
}

const routes = mountedRoutes(app).filter((r) => r.method === 'GET');
/** The routes somebody was answered 200. */
const read = new Set<string>();

it.each(ROLES)('no GET route tells the %s one, nor does the log', async (role) => {
  const logs = captureLogs();
  const told: string[] = [];
  let answered = 0;
  for (const route of routes) {
    const res = await fetchAll(agents[role], addressOf(route.path, role));
    if (res.status === 200) {
      answered += 1;
      read.add(routeKey(route));
    }
    for (const name of held(`${(res.body as Buffer).toString('utf8')}\n${JSON.stringify(res.headers)}`)) told.push(`${routeKey(route)}: ${name}`);
  }
  await logs.stop();
  expect(told).toEqual([]);
  expect(held(logs.lines.join('\n'))).toEqual([]);
  // Enough of them had something to say for that to mean something.
  expect(answered).toBeGreaterThan(role === 'player' ? 40 : 60);
});

it('has read every GET route, or names the file that does', () => {
  // A route here is new, or needs something made above before it answers: make it, or name the file that reads it.
  expect(routes.map(routeKey).filter((key) => !read.has(key)).sort()).toEqual(Object.keys(ELSEWHERE).sort());
  for (const file of Object.values(ELSEWHERE)) expect([file, fs.existsSync(path.resolve(__dirname, '../..', file))]).toEqual([file, true]);
});

it('a campaign archive holds none, unpacked', async () => {
  const file = path.join(SCRATCH, 'secrets.mistwarden');
  const res = await fetchAll(agents.dm, `/api/campaigns/${campaignId}/export`);
  expect(res.status).toBe(200);
  fs.writeFileSync(file, res.body as Buffer);
  const { files } = await openArchiveFile(file, 100);
  const limits = { maxEntryBytes: 10_000_000, total: new UnpackedTotal(50_000_000) };
  const texts = await Promise.all(files.map(async (entry) => `${entry.path}\n${(await readArchiveEntry(file, entry, limits)).toString('utf8')}`));
  expect(texts.join('\n')).toContain('"campaignName": "Secrets"');
  expect(held(texts.join('\n'))).toEqual([]);
});

it('a key in the environment is shown as set, and no more', async () => {
  const config = await agents.admin.get('/api/admin/config');
  expect(config.body.smtp).toEqual({ configured: true, host: 'mail.test.invalid', port: 587, user: 'mailer', secure: false });
  const help = await agents.player.get(`/api/campaigns/${campaignId}/ai/player-help`);
  expect(help.body).toMatchObject({ serverEnabled: true });
});

it('no address reaches a file of the server that is not an asset', async () => {
  fs.mkdirSync(path.join(SCRATCH, 'uploads'), { recursive: true });
  fs.writeFileSync(path.join(SCRATCH, 'uploads', '.env'), KEYS.AI_API_KEY);
  for (const address of [
    '/.env', '/.git/config', '/package.json', '/uploads/.env', '/backups/', '/logs/combined.log',
    '/api/.env', '/api/assets/.env', '/api/assets/%2e%2e%2f.env/download', '/api/assets/tokens/..%2f.env', '/api/assets/avatars/..%2f..%2f.env',
    '/api/assets/documents/%2e%2e%2f%2e%2e%2f.git%2fconfig', '/api/admin/backups/..%2f..%2f.env/download',
  ]) {
    const res = await fetchAll(agents.admin, address);
    expect([address, res.status]).toEqual([address, address.includes('/backups/..') ? 400 : 404]);
    expect(held((res.body as Buffer).toString('utf8'))).toEqual([]);
  }
});
