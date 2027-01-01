// Added for Mistwarden on 2027-01-01.
/**
 * A whole table for the tests that play an evening (websocket/__tests__/wholeEvening*.integration.test.ts): accounts,
 * their pages (REST agent and socket, used as the front end uses them) and what every page was sent.
 *
 * - `Seat.ask` sends a socket event with an answer, as services/socket.ts askFor does; `Seat.say` one without.
 * - `Seat.sitDown` opens the campaign page: the reads and the `*.request_state` events a page makes on load.
 * - `Table.hide` names something the players may not learn yet; `Table.check` fails where a player's socket or page was
 *   sent it, and where the DM was not (a sentinel that never left the server proves nothing).
 * - `Table.dice` sets the next dice the server throws, so a number can be worked out by hand from SRD 5.1.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { clearState } from '../../websocket/initiativeState';
import { backgroundWork } from '../../utils/backgroundWork';
import { createTestApp } from './test-app';
import { createWsTestServer, type WsTestServer } from './websocket-test-server';
import { createTestUser, TEST_PASSWORD } from './db';

export type Answer = { ok: boolean; error?: string; warning?: string; eventId?: string } & Record<string, unknown>;
type Heard = [event: string, payload: unknown];
type Agent = ReturnType<typeof request.agent>;

export async function until<T>(read: () => T | Promise<T>, what: string, timeoutMs = 8000): Promise<NonNullable<T>> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const got = await read();
    if (got) return got as NonNullable<T>;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

export class Seat {
  agent: Agent;
  socket!: ClientSocket;
  /** Every event this page was sent, oldest first. */
  heard: Heard[] = [];
  /** What a player was sent before the last Table.check, already looked through. */
  past: Heard[] = [];
  /** What the page's own reads answered, kept for Table.check. */
  read: Heard[] = [];
  userId = '';
  characterId = '';
  tokenId = '';

  constructor(readonly table: Table, readonly name: string, public role: 'GM' | 'PLAYER') {
    this.agent = request.agent(table.app);
  }

  async signIn(email: string): Promise<void> {
    const res = await this.agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD });
    if (res.status !== 200) throw new Error(`${this.name} cannot sign in: ${res.status} ${res.text}`);
  }

  /** One REST call; anything but `status` is an error that says what came instead. */
  async http<T = Record<string, never>>(method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, body?: object, status?: number): Promise<T> {
    const res = await this.agent[method](url).send(body);
    const wanted = status ?? (method === 'post' ? [200, 201] : [200]);
    if (!(Array.isArray(wanted) ? wanted : [wanted]).includes(res.status)) throw new Error(`${this.name}: ${method.toUpperCase()} ${url} answered ${res.status}: ${res.text.slice(0, 600)}`);
    return res.body as T;
  }
  /** As `http`, under the campaign. */
  campaign<T = Record<string, never>>(method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, body?: object, status?: number): Promise<T> {
    return this.http<T>(method, `/api/campaigns/${this.table.campaignId}${url}`, body, status);
  }

  /** Opens the live connection and joins the campaign. */
  async connect(): Promise<void> {
    this.socket = await this.table.server.connectClient(await this.table.server.loginAs(this.userId));
    this.socket.onAny((event: string, payload: unknown) => { this.heard.push([event, payload]); });
    const from = this.heard.length;
    this.socket.emit('authenticate', { campaignId: this.table.campaignId });
    await until(() => this.heard.slice(from).some(([e]) => e === 'authenticated'), `${this.name} to join`);
  }

  /** What the campaign page asks for on load, over REST and over the socket. */
  async loadPage(): Promise<Record<'campaign' | 'roster' | 'map' | 'log' | 'dice', Record<string, unknown>>> {
    const { mapId } = this.table;
    const reads = { campaign: '', roster: '/characters', log: '/log?limit=100', dice: '/dice-rolls?limit=100', ...(mapId && { map: `/maps/${mapId}` }) };
    const got = Object.fromEntries(await Promise.all(Object.entries(reads).map(async ([name, url]) => [name, await this.campaign('get', url)])));
    for (const [name, body] of Object.entries(got)) this.read.push([`GET ${name}`, body]);
    for (const event of ['initiative.request_state', 'effects.request_state', 'reactions.request_state', 'atmosphere.state.request', 'presence.request']) this.say(event);
    if (mapId) for (const event of ['walls:request', 'lights:request', 'areas:request', 'drawings:request', 'fog:request_state', 'exploration:request']) this.say(event, { mapId });
    return got;
  }
  async sitDown(): Promise<void> { await this.connect(); await this.loadPage(); }

  say(event: string, payload?: object): void { if (payload === undefined) this.socket.emit(event); else this.socket.emit(event, payload); }
  /** One request with an answer; past a per-second ceiling it waits, as a person does, and asks again. */
  async ask(event: string, payload: object): Promise<Answer> {
    for (let tries = 0; ; tries += 1) {
      const answer = (await this.socket.timeout(10_000).emitWithAck(event, payload)) as Answer;
      if (tries > 25 || !answer.error?.startsWith('Too many')) return answer;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  /** As `ask`, for a request that must go through. */
  async must(event: string, payload: object): Promise<Answer> {
    const answer = await this.ask(event, payload);
    if (!answer.ok) throw new Error(`${this.name}: ${event} was refused: ${JSON.stringify(answer)}`);
    return answer;
  }

  of<T = Record<string, unknown>>(event: string): T[] { return this.heard.filter(([e]) => e === event).map(([, p]) => p as T); }
  last<T = Record<string, unknown>>(event: string, where: (payload: T) => boolean = () => true): T | undefined { return this.of<T>(event).filter(where).at(-1); }
  /** Waits for an event already sent or still to come. */
  hears<T = Record<string, unknown>>(event: string, where: (payload: T) => boolean = () => true, what = ''): Promise<T> {
    return until(() => this.last<T>(event, where), `${this.name} to be sent ${event} ${what}`);
  }
}

export class Table {
  readonly app = createTestApp();
  readonly run = randomUUID().slice(0, 8);
  server!: WsTestServer;
  campaignId = '';
  mapId = '';
  readonly seats: Seat[] = [];
  readonly madeCampaigns: string[] = [];
  private readonly secrets = new Map<string, { form: RegExp; knownTo: Set<Seat> }>();
  private atBarrier = false;
  private readonly spies: jest.SpyInstance[] = [];

  async open(): Promise<void> { this.server = await createWsTestServer(); }

  /** The DM's page: the one that is open, where there are two. */
  get gm(): Seat { return this.seats.find((s) => s.role === 'GM' && s.socket?.connected) ?? this.seats.find((s) => s.role === 'GM')!; }
  get players(): Seat[] { return this.seats.filter((s) => s.role === 'PLAYER'); }

  /** Somebody with an account, signed in. */
  async account(name: string, role: Seat['role'], platformRole: 'ADMIN' | 'USER' = 'USER'): Promise<Seat> {
    const seat = new Seat(this, name, role);
    const email = this.email(name);
    seat.userId = (await createTestUser({ email, displayName: name, role: platformRole })).id;
    await seat.signIn(email);
    this.seats.push(seat);
    return seat;
  }
  /** Another page of somebody who sits here already: the DM's tablet beside the laptop. */
  async secondPage(of: Seat): Promise<Seat> {
    const seat = new Seat(this, `${of.name} (second page)`, of.role);
    Object.assign(seat, { userId: of.userId, characterId: of.characterId, tokenId: of.tokenId });
    await seat.signIn(this.email(of.name));
    this.seats.push(seat);
    return seat;
  }
  /** The seat went to another member: who was the DM is a player now, on every page. */
  handSeat(to: Seat, ...from: Seat[]): void {
    to.role = 'GM';
    for (const seat of from) seat.role = 'PLAYER';
  }
  email(name: string): string { return `evening-${name.toLowerCase().replace(/\W/g, '')}-${this.run}@test.invalid`; }

  /** The next dice the server throws, each [face, sides]; after them dice fall as they will. Answers how many are left. */
  dice(...faces: Array<[face: number, sides: number]>): () => number {
    this.noDice();
    const real = Math.random.bind(Math);
    const queue = [...faces];
    this.spies.push(jest.spyOn(Math, 'random').mockImplementation(() => {
      // Only a die thrown by the server's parser takes one: ids and delays are drawn elsewhere, the barrier's roll is nobody's.
      const next = !this.atBarrier && new Error().stack?.includes('dice-parser') ? queue.shift() : undefined;
      return next ? (next[0] - 0.5) / next[1] : real();
    }));
    return () => queue.length;
  }
  noDice(): void { for (const spy of this.spies.splice(0)) spy.mockRestore(); }

  /** Something no player may be sent until it is `reveal`ed to them. */
  hide(what: string, form: RegExp): void { this.secrets.set(what, { form, knownTo: new Set() }); }
  reveal(what: string, ...to: Seat[]): void {
    const secret = this.secrets.get(what);
    if (!secret) throw new Error(`Nothing hidden is called ${what}`);
    for (const seat of to.length ? to : this.players) secret.knownTo.add(seat);
  }

  /** Waits until everything sent so far has reached every page: a public roll made last is heard by all. */
  async barrier(): Promise<void> {
    await backgroundWork.finished();
    const purpose = `barrier ${randomUUID()}`;
    this.atBarrier = true;
    try { await this.gm.must('dice.roll', { expression: '1d1', purpose }); } finally { this.atBarrier = false; }
    await Promise.all(this.seats.filter((s) => s.socket?.connected).map((s) => s.hears<{ purpose?: string }>('dice.rolled', (r) => r.purpose === purpose)));
  }

  /**
   * After a step: every page loads again, and nothing hidden stands in what a player was sent since the last check, live
   * or read. The DM's page must hold each secret, or its absence elsewhere would prove nothing.
   */
  async check(step: string): Promise<void> {
    const here = this.seats.filter((s) => s.socket?.connected);
    await Promise.all(here.map((s) => s.loadPage()));
    await this.barrier();
    const told: string[] = [];
    for (const seat of here) {
      for (const [what, { form, knownTo }] of this.secrets) {
        const where = [...seat.heard, ...seat.read].filter(([, payload]) => form.test(JSON.stringify(payload) ?? ''));
        if (seat.role === 'GM' && where.length === 0) told.push(`${seat.name} (DM) was never sent "${what}"`);
        if (seat.role === 'PLAYER' && !knownTo.has(seat) && where.length > 0) {
          const text = JSON.stringify(where[0][1]);
          const at = text.search(form);
          told.push(`${seat.name} was sent "${what}" in ${[...new Set(where.map(([e]) => e))].join(', ')}: …${text.slice(Math.max(0, at - 120), at + 80)}…`);
        }
      }
      if (seat.role === 'PLAYER') { seat.past.push(...seat.heard); seat.heard = []; seat.read = []; }
    }
    expect({ step, told }).toEqual({ step, told: [] });
  }

  async close(): Promise<void> {
    this.noDice();
    for (const s of this.seats) s.socket?.disconnect();
    await this.server?.close();
    await backgroundWork.finished();
    for (const campaignId of this.madeCampaigns) {
      clearState(campaignId);
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.triggerCard.deleteMany({ where: { campaignId } });
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      await prisma.combatEvent.deleteMany({ where: { campaignId } });
      await prisma.campaign.updateMany({ where: { id: campaignId }, data: { currentMapId: null } });
      await prisma.mapArea.deleteMany({ where: { map: { campaignId } } });
      await prisma.map.deleteMany({ where: { campaignId } });
      await prisma.character.deleteMany({ where: { campaignId } });
      await prisma.campaign.deleteMany({ where: { id: campaignId } });
    }
    await prisma.user.deleteMany({ where: { id: { in: this.seats.map((s) => s.userId).filter(Boolean) } } });
  }
}
