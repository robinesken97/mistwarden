/**
 * The combat event, form, creature and area methods of the socket client (Mistwarden, 2026-12-19): each sends its payload as the server's
 * validator reads it (fixtures/clientPayloads.json, which backend/src/validators/__tests__/clientPayloads.test.ts runs
 * through the validators), waits for the acknowledgement, and says a refusal once through the `error` listeners.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import payloads from './fixtures/clientPayloads.json';
import type { CombatDamageAnswer, CombatRequest, CombatSaveAnswer } from '@/utils/rules/effects/combatEvent';
import type { EconomySetRequest } from '@/types/economy';
import type { TokenFallRequest, TokenUnseatRequest } from '@/types/effects';
import type { AfflictionAdvanceRequest, AfflictionApplyRequest, ConditionSourceRequest, WeaknessRequest, FactShareRequest } from '@/types/creatureActions';
import type { CheckRequest } from '@/types/tableCards';
import type { RestWakeEvent } from '@/types/beforeFight';
import type { TimePassRequest } from '@/types/effects';
import type { EncounterStartEvent } from '@/types/encounters';
import type { CreatureUpdateRequest, FormStartRequest } from '@/services/socket';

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

  it('tells the listeners of the ammunition an attack offers, once', async () => {
    const offered = vi.fn();
    client.on('ammo.offer', offered);
    const ammo = { characterId: 'c1', attack: 'Shortbow', ammoName: 'Arrows', left: 2 };
    current().answer = { ok: true, eventId: 'event-1', groupId: null, ammo };
    await client.requestCombat(payloads['combat.request'][0] as CombatRequest);
    await client.rollDice({ expression: '1d20' });
    // Answered from memory: offered already.
    current().answer = { ok: true, eventId: 'event-1', groupId: null, ammo, repeated: true };
    await client.requestCombat(payloads['combat.request'][0] as CombatRequest);
    expect(offered.mock.calls).toEqual([[ammo], [ammo]]);
  });

  it('sends each combat.request as the fixture has it, and answers with the event and its group', async () => {
    current().answer = { ok: true, eventId: 'event-1', groupId: 'group-1' };
    for (const request of payloads['combat.request']) {
      expect(await client.requestCombat(request as CombatRequest)).toEqual({ ok: true, eventId: 'event-1', groupId: 'group-1' });
    }
    expect(current().asked).toEqual(payloads['combat.request'].map((data) => ({ event: 'combat.request', data })));
  });

  it('sends combat.save, combat.damage, combat.resolve and combat.apply as the fixture has them', async () => {
    for (const answer of payloads['combat.save']) await client.answerSave(answer as CombatSaveAnswer);
    for (const answer of payloads['combat.damage']) await client.answerDamage(answer as CombatDamageAnswer);
    await client.resolveCombatEvent('event-1');
    await client.applyCombatEvent('event-1');
    expect(current().asked).toEqual([
      ...payloads['combat.save'].map((data) => ({ event: 'combat.save', data })),
      ...payloads['combat.damage'].map((data) => ({ event: 'combat.damage', data })),
      { event: 'combat.resolve', data: payloads['combat.resolve'][0] },
      { event: 'combat.apply', data: payloads['combat.apply'][0] },
    ]);
  });


  it('sends combat.spare as the fixture has it', async () => {
    await client.spareCombatTarget('event-1', 'orc', true);
    expect(current().asked).toEqual(payloads['combat.spare'].map((data) => ({ event: 'combat.spare', data })));
  });
  it('sends combat.undo as the fixture has it', async () => {
    await client.undoCombatEvent('event-1');
    await client.undoCombatEvent('event-1', { targetTokenId: 'orc', changedToo: true });
    await client.undoCombatEvent('event-1', { again: true });
    expect(current().asked).toEqual(payloads['combat.undo'].map((data) => ({ event: 'combat.undo', data })));
  });
  it('sends an event card\'s pick with reaction.resolve, and nothing more for a plain answer', async () => {
    await client.resolveReaction('card-1', 'use', { option: 'shield', slotLevel: 1 });
    await client.resolveReaction('card-1', 'skip');
    expect(current().asked.map((a) => a.data)).toEqual(payloads['reaction.resolve']);
  });

  it('says with End turn and the standard actions where the character\'s player rolls, and nothing of a creature without a sheet', async () => {
    const { useGameStore } = await import('@/stores/gameStore');
    useGameStore.setState((s) => ({ combat: { ...s.combat, combatants: [{ tokenId: 'pc', characterId: 'char-1' }, { tokenId: 'orc', characterId: null }] as never } }));
    for (const [tokenId, realDice] of [['pc', false], ['pc', true], ['orc', true]] as const) {
      localStorage.setItem('sheet-view:char-1', JSON.stringify({ realDice }));
      await client.takeStandardAction({ tokenId, action: 'dash' });
      await client.emitInitiativeEndTurn({ tokenId, turnId: 'turn-1' });
    }
    localStorage.clear();
    const sent = (event: string) => current().asked.filter((a) => a.event === event).map((a) => a.data);
    expect(sent('economy.use')).toEqual(payloads['economy.use']);
    expect(sent('initiative.endTurn')).toEqual(payloads['initiative.endTurn']);
  });

  it('ends an effect by its id, takes one back, and ends the rage a sheet keeps by hand', async () => {
    await client.emitEffectEnd('effect-1');
    await client.emitEffectEnd('effect-1', true);
    await client.endSheetRage('char-1');
    expect(current().asked).toEqual(payloads['effect.end'].map((data) => ({ event: 'effect.end', data })));
  });

  it('says a refusal once through the error listeners and hands it back', async () => {
    current().answer = { ok: false, error: 'The caster cannot cast in this form' };
    expect(await client.requestCombat(payloads['combat.request'][0] as CombatRequest)).toEqual({ ok: false, error: 'The caster cannot cast in this form' });
    expect(said).toEqual(['The caster cannot cast in this form']);
  });

  it('asked quietly, a refusal comes back whole and is said to nobody', async () => {
    current().answer = { ok: false, error: 'No bat guano', anyway: true };
    expect(await client.requestCombat(payloads['combat.request'][0] as CombatRequest, true)).toEqual({ ok: false, error: 'No bat guano', anyway: true });
    expect(said).toEqual([]);
  });

  it('counts a request without a connection as not made, and sends nothing', async () => {
    current().connected = false;
    expect(await client.applyCombatEvent('event-1')).toEqual({ ok: false, error: 'Not connected to server', local: true, unsent: true });
    expect(current().asked).toEqual([]);
  });

  it("sends the initiative panel's questions as the fixture has them, and says no refusal of its own", async () => {
    current().answer = { ok: false, error: 'Token not found' };
    for (const request of payloads['check.request']) await client.requestCheck(request as CheckRequest);
    await client.compareStealth();
    for (const { tokenId, party } of payloads['stealth.clear'] as Array<{ tokenId?: string; party?: true }>) await (party ? client.stopPartyStealth() : client.clearStealth(tokenId));
    await client.suggestSurprise();
    const events = ['check.request', 'stealth.compare', 'stealth.clear', 'surprise.suggest'] as const;
    expect(current().asked).toEqual(events.flatMap((event) => (payloads[event] as unknown[]).map((data) => ({ event, data }))));
    // The caller says it, once.
    expect(said).toEqual([]);
  });

  it('sends what the DM does before a fight as the fixture has it', async () => {
    current().answer = { ok: true };
    await client.askPartyStealth();
    await client.rollStealthGroup((payloads['stealth.roll.group'][0] as { tokenIds: string[] }).tokenIds);
    await client.clearTravelPace();
    for (const wake of payloads['rest.wake']) await client.wake(wake as RestWakeEvent);
    for (const join of payloads['encounter.join']) await client.joinEncounter(join as EncounterStartEvent);
    for (const pass of payloads['time.pass']) await client.emitTimePass(pass as TimePassRequest);
    const events = ['stealth.ask.party', 'stealth.roll.group', 'travel.pace.clear', 'rest.wake', 'encounter.join', 'time.pass'] as const;
    expect(current().asked).toEqual(events.flatMap((event) => (payloads[event] as unknown[]).map((data) => ({ event, data }))));
  });

  it("sends the DM's actions on a creature as the fixture has them, and says no refusal of its own", async () => {
    current().answer = { ok: false, error: 'Token not found' };
    for (const data of payloads['initiative.rollGroup']) await client.rollInitiativeGroup(data);
    for (const data of payloads['initiative.lair.set']) await client.setInLair(data);
    for (const { mapId } of payloads['lair.regional.get']) await client.getRegionalLairs(mapId);
    for (const data of payloads['lair.regional.roll']) await client.rollRegionalEffect(data);
    for (const { mapId, tokenId } of payloads['token.facts.get']) await client.getFacts(mapId, tokenId);
    for (const data of payloads['token.fact.share']) await client.shareFact(data as FactShareRequest);
    for (const { tokenId } of payloads['breath.out']) await client.markOutOfBreath(tokenId);
    for (const data of payloads['token.fall']) await client.fall(data as TokenFallRequest);
    for (const data of payloads['token.unseat']) await client.unseat(data as TokenUnseatRequest);
    for (const data of payloads['undead.weakness']) await client.setOffWeakness(data as WeaknessRequest);
    for (const data of payloads['affliction.apply']) await client.applyAffliction(data as AfflictionApplyRequest);
    for (const data of payloads['affliction.advance']) await client.advanceAffliction(data as AfflictionAdvanceRequest);
    for (const data of payloads['condition.source']) await client.setConditionSource(data as ConditionSourceRequest);
    for (const data of payloads['economy.set']) await client.setEconomy(data as EconomySetRequest);
    for (const { mapId, wallId } of payloads['door.notice']) await client.noticeDoor(mapId, wallId);
    const events = ['initiative.rollGroup', 'initiative.lair.set', 'lair.regional.get', 'lair.regional.roll', 'token.facts.get', 'token.fact.share', 'breath.out', 'token.fall', 'token.unseat', 'undead.weakness', 'affliction.apply', 'affliction.advance', 'condition.source', 'economy.set', 'door.notice'] as const;
    expect(current().asked).toEqual(events.flatMap((event) => (payloads[event] as unknown[]).map((data) => ({ event, data }))));
    // The caller says it, once.
    expect(said).toEqual([]);
  });

  it('sends the form, creature and area requests as the fixture has them', async () => {
    for (const request of payloads['character.form.start']) await ('cast' in request ? client.startCastForm(request.cast!, request.creatureId) : client.startForm(request as FormStartRequest));
    await client.formOptions('char-1');
    await client.castFormOptions(payloads['character.form.options'][1].cast!);
    await client.revertForm('char-1');
    await client.viewForm('char-1');
    await client.getCreature('map-1', 'dragon');
    for (const request of payloads['token.creature.update']) await client.updateCreature(request as CreatureUpdateRequest);
    await client.moveArea(payloads['area.move'][0]);
    expect(current().asked).toEqual([
      ...payloads['character.form.start'].map((data) => ({ event: 'character.form.start', data })),
      ...payloads['character.form.options'].map((data) => ({ event: 'character.form.options', data })),
      { event: 'character.form.revert', data: payloads['character.form.revert'][0] },
      { event: 'character.form.view', data: payloads['character.form.view'][0] },
      { event: 'token.creature.get', data: payloads['token.creature.get'][0] },
      ...payloads['token.creature.update'].map((data) => ({ event: 'token.creature.update', data })),
      { event: 'area.move', data: payloads['area.move'][0] },
    ]);
  });

  it('says a refused change of a creature once; a refused read and a refused form are answered alone', async () => {
    current().answer = { ok: false, error: 'Only the DM can see a creature\'s legendary actions and recharges' };
    await client.getCreature('map-1', 'dragon');
    await client.viewForm('char-1');
    expect(said).toEqual([]);
    current().answer = { ok: false, error: 'It has no use of Wild Shape left' };
    expect(await client.startForm(payloads['character.form.start'][0] as FormStartRequest)).toEqual({ ok: false, error: 'It has no use of Wild Shape left' });
    expect(said).toEqual([]);
    await client.updateCreature(payloads['token.creature.update'][0] as CreatureUpdateRequest);
    expect(said).toEqual(['It has no use of Wild Shape left']);
  });

  it('brings the form\'s page as the server answers it, and nothing to say once the form is gone', async () => {
    const page = { ok: true, form: null, view: null, remainingRounds: null, picture: null, canRevert: true } as const;
    current().answer = page;
    const ack = await client.viewForm('char-1');
    expect(ack).toEqual(page);
    expect(ack.ok && ack.canRevert && ack.picture === null && ack.view?.attacks === undefined).toBe(true);
    current().answer = { ok: true };
    expect(await client.revertForm('char-1')).toEqual({ ok: true });
  });

  it('hands combat.event, combat.area and combat.save.prompt to their listeners', () => {
    const events: unknown[] = [];
    client.onCombatEvent((e) => events.push(e));
    client.onCombatArea((m) => events.push(m));
    client.onCombatSavePrompt((p) => events.push(p));
    client.onCreatureState((c) => events.push(c));
    current().fire('combat.event', { id: 'event-1' });
    current().fire('combat.area', { eventId: 'event-1', secret: false });
    current().fire('combat.save.prompt', { eventId: 'event-1', tokenId: 'pc' });
    current().fire('token.creature.state', { mapId: 'map-1', tokenId: 'dragon', creature: {} });
    expect(events).toEqual([{ id: 'event-1' }, { eventId: 'event-1', secret: false }, { eventId: 'event-1', tokenId: 'pc' }, { mapId: 'map-1', tokenId: 'dragon', creature: {} }]);
  });
});
