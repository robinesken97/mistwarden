/**
 * The instance's sheet form PDF (/api/sheet-form): an administrator uploads a
 * fillable form, anyone signed in reads it, and a file that is not a PDF form
 * is refused. The forms here are made by pdf-lib in the test.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { PlatformRole } from '@prisma/client';
import { PDFDocument } from 'pdf-lib';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { checkSheetForm } from '../../services/sheetForm';

const app = createTestApp();
let adminId: string;
let playerId: string;
let adminCookie: string;
let playerCookie: string;

async function login(email: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password: TEST_PASSWORD });
  expect(res.status).toBe(200);
  return res.headers['set-cookie'][0].split(';')[0];
}

async function pdf(fields: string[]): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 300]);
  const form = doc.getForm();
  fields.forEach((name, i) => form.createTextField(name).addToPage(page, { x: 10, y: 250 - i * 30, width: 200, height: 20 }));
  return Buffer.from(await doc.save());
}

const upload = (cookie: string, body: Buffer, filename = 'form.pdf') =>
  request(app).put('/api/sheet-form').set('Cookie', cookie).attach('file', body, { filename, contentType: 'application/pdf' });

beforeAll(async () => {
  const admin = await createTestUser({ role: PlatformRole.ADMIN, displayName: 'Form Admin' });
  const player = await createTestUser({ displayName: 'Form Player' });
  adminId = admin.id;
  playerId = player.id;
  adminCookie = await login(admin.email);
  playerCookie = await login(player.email);
});

afterAll(async () => {
  await request(app).delete('/api/sheet-form').set('Cookie', adminCookie);
  await cleanupUsers([adminId, playerId]);
  await prisma.$disconnect();
});

describe('checkSheetForm', () => {
  it('takes a PDF with form fields and counts them', async () => {
    expect(await checkSheetForm(await pdf(['CharacterName', 'ClassLevel']))).toEqual({ ok: true, fieldCount: 2 });
  });

  it('refuses a PDF without a form, a file that is no PDF, and an empty one', async () => {
    expect(await checkSheetForm(await pdf([]))).toMatchObject({ ok: false, message: expect.stringMatching(/no form fields/) });
    expect(await checkSheetForm(Buffer.from('not a pdf at all'))).toMatchObject({ ok: false, message: expect.stringMatching(/not a PDF/) });
    expect(await checkSheetForm(Buffer.from('%PDF-1.7 broken'))).toMatchObject({ ok: false });
    expect(await checkSheetForm(Buffer.alloc(0))).toMatchObject({ ok: false });
  });
});

describe('/api/sheet-form', () => {
  it('has no form until one is uploaded', async () => {
    await request(app).delete('/api/sheet-form').set('Cookie', adminCookie).expect(204);
    await request(app).get('/api/sheet-form').set('Cookie', playerCookie).expect(404);
    expect((await request(app).get('/api/config')).body.sheetForm).toEqual({ available: false });
  });

  it('lets an administrator upload a form that everyone signed in reads', async () => {
    const form = await pdf(['CharacterName', 'ClassLevel', 'STR']);
    const res = await upload(adminCookie, form);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ fieldCount: 3 });
    expect((await request(app).get('/api/config')).body.sheetForm).toEqual({ available: true });
    const read = await request(app).get('/api/sheet-form').set('Cookie', playerCookie).buffer(true).parse((r, done) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(read.status).toBe(200);
    expect(read.headers['content-type']).toMatch(/application\/pdf/);
    expect(Buffer.compare(read.body as Buffer, form)).toBe(0);
  });

  it('refuses a PDF without a form and keeps the one there', async () => {
    await upload(adminCookie, await pdf(['CharacterName'])).expect(200);
    const res = await upload(adminCookie, await pdf([]));
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/no form fields/);
    await request(app).get('/api/sheet-form').set('Cookie', playerCookie).expect(200);
  });

  it('is the administrator’s to change, and only for those signed in to read', async () => {
    await upload(playerCookie, await pdf(['CharacterName'])).expect(403);
    await request(app).delete('/api/sheet-form').set('Cookie', playerCookie).expect(403);
    await request(app).get('/api/sheet-form').expect(401);
  });
});
