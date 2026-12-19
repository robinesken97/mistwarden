/**
 * The combat event methods of the socket client (Mistwarden, 2026-12-19): each sends its payload as the server's
 * validator reads it (fixtures/clientPayloads.json, which backend/src/validators/__tests__/clientPayloads.test.ts runs
 * through the validators), waits for the acknowledgement, and says a refusal once through the `error` listeners.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import payloads from './fixtures/clientPayloads.json';
import type { CombatRequest, CombatSaveAnswer } from '@/utils/rules/effects/combatEvent';

/** A stand-in socket.io Socket: records each acknowledged emit and answers it with `answer`. */
class FakeSocket {
  handlers = new Map<string, Set<(data: unknown) => void>>();
  connected = false;
  asked: Array<{ event: string; data: unknown }> = [];
  answer: unknown = { ok: true };
  volatile = { emit: () => this };
  on(event: string, cb: (data: unknown) => void) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(cb);
  }
  off(event: string, cb?: (data: unknown) => void) {
    if (cb) this.handlers.get(event)?.delete(cb);
    else this.handlers.delete(event);
  }
  removeAllListeners() { this.handlers.clear(); }
  disconnect() { this.connected = false; }
  emit() { return this; }
  timeout() {
    return {
      emit: (event: string, data: unknown, ack: (err: Error | null, answer?: unknown) => void) => {
        this.asked.push({ event, data: JSON.parse(JSON.stringify(data)) });
        ack(null, this.answer);
      },
    };
  }
  fire(event: string, data?: unknown) {
    for (const cb of this.handlers.get(event) ?? []) cb(data);
  }
}

const sockets: FakeSocket[] = [];
vi.mock('socket.io-client', () => ({ io: () => { const s = new FakeSocket(); sockets.push(s); return s; } }));
vi.mock('@/services/api', () => ({ api: { listCampaigns: () => Promise.resolve([]) }, default: { listCampaigns: () => Promise.resolve([]) } }));

const current = () => sockets[sockets.length - 1];
type SocketClient = (typeof import('@/services/socket'))['default'];

describe('the combat event methods', () => {
  let client: SocketClient;
  const said: string[] = [];

  beforeEach(async () => {
    sockets.length = 0;
    said.length = 0;
    vi.resetModules();
    client = (await import('@/services/socket')).default;
    const pending = client.connect('campaign-1');
    await Promise.resolve();
    current().connected = true;
    current().fire('connect');
    current().fire('connected');
    current().fire('authenticated');
    await pending;
    client.onServerRefusal(({ message }) => { if (message) said.push(message); });
  });

  it('sends each combat.request as the fixture has it, and answers with the event and its group', async () => {
    current().answer = { ok: true, eventId: 'event-1', groupId: 'group-1' };
    for (const request of payloads['combat.request']) {
      expect(await client.requestCombat(request as CombatRequest)).toEqual({ ok: true, eventId: 'event-1', groupId: 'group-1' });
    }
    expect(current().asked).toEqual(payloads['combat.request'].map((data) => ({ event: 'combat.request', data })));
  });

  it('sends combat.save, combat.resolve and combat.apply as the fixture has them', async () => {
    for (const answer of payloads['combat.save']) await client.answerSave(answer as CombatSaveAnswer);
    await client.resolveCombatEvent('event-1');
    await client.applyCombatEvent('event-1');
    expect(current().asked).toEqual([
      ...payloads['combat.save'].map((data) => ({ event: 'combat.save', data })),
      { event: 'combat.resolve', data: payloads['combat.resolve'][0] },
      { event: 'combat.apply', data: payloads['combat.apply'][0] },
    ]);
  });

  it('sends an event card\'s pick with reaction.resolve, and nothing more for a plain answer', async () => {
    await client.resolveReaction('card-1', 'use', { option: 'shield', slotLevel: 1 });
    await client.resolveReaction('card-1', 'skip');
    expect(current().asked.map((a) => a.data)).toEqual(payloads['reaction.resolve']);
  });

  it('says a refusal once through the error listeners and hands it back', async () => {
    current().answer = { ok: false, error: 'The caster cannot cast in this form' };
    expect(await client.requestCombat(payloads['combat.request'][0] as CombatRequest)).toEqual({ ok: false, error: 'The caster cannot cast in this form' });
    expect(said).toEqual(['The caster cannot cast in this form']);
  });

  it('counts a request without a connection as not made, and sends nothing', async () => {
    current().connected = false;
    expect(await client.applyCombatEvent('event-1')).toEqual({ ok: false, error: 'Not connected to server' });
    expect(current().asked).toEqual([]);
  });

  it('hands combat.event and combat.save.prompt to their listeners', () => {
    const events: unknown[] = [];
    client.onCombatEvent((e) => events.push(e));
    client.onCombatSavePrompt((p) => events.push(p));
    current().fire('combat.event', { id: 'event-1' });
    current().fire('combat.save.prompt', { eventId: 'event-1', tokenId: 'pc' });
    expect(events).toEqual([{ id: 'event-1' }, { eventId: 'event-1', tokenId: 'pc' }]);
  });
});
