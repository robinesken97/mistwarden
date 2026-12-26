/**
 * stores/combatEventsStore (Mistwarden, 2026-12-19): the combat events, save prompts and reaction cards this member is
 * sent, kept as sent, and the selectors the screens read.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_EVENTS, allEvents, eventsAwaitingApply, eventsInProgress, eventsOfRound, openReactionCards, pendingSaves, reactionCardsOf, targetTokenId, useCombatEvents,
} from '@/stores/combatEventsStore';
import type { CombatEventSent, CombatSavePrompt, CombatTargetSent } from '@/utils/rules/effects/combatEvent';
import type { ReactionOffer } from '@/types/economy';

const target = (tokenId: string, more: Partial<CombatTargetSent> = {}): CombatTargetSent => ({ creature: { tokenId, mapId: 'map-1', name: tokenId }, ...more });
const event = (id: string, more: Partial<CombatEventSent> = {}): CombatEventSent => ({
  id, kind: 'save', stage: 'rolled', groupId: null, actor: { tokenId: 'pc', mapId: 'map-1', name: 'Aldra' },
  targets: [target('pc', { pending: true })], against: { kind: 'dc', ability: 'dex' }, round: 2, turn: null, secret: false,
  createdAt: '2026-12-19T10:00:00.000Z', ...more,
});
const prompt = (eventId: string, tokenId = 'pc'): CombatSavePrompt => ({ eventId, tokenId, mapId: 'map-1', name: 'Aldra', ability: 'dex', dc: 15, by: 'Orc', spell: 'Fireball' });
const offer = (id: string, eventId?: string): ReactionOffer => ({
  id, kind: eventId ? 'event' : 'opportunityAttack', reactorTokenId: 'pc', mapId: 'map-1', reactorName: 'Aldra', triggerTokenId: null, triggerName: null,
  text: 'An attack hits Aldra', mode: 'auto', expiresAt: null, ...(eventId && { eventId }),
});
const state = () => useCombatEvents.getState();

beforeEach(() => state().reset());

describe('an event', () => {
  it('is kept as it arrived, and replaced whole when it comes again', () => {
    state().eventArrived(event('e1', { stage: 'rolled' }));
    state().eventArrived(event('e1', { stage: 'resolved', targets: [target('pc', { outcome: 'fail' })] }));
    expect(allEvents(state())).toEqual([event('e1', { stage: 'resolved', targets: [target('pc', { outcome: 'fail' })] })]);
  });

  it('with an area keeps when it first came here, whatever the server\'s clock says, until it comes without one', () => {
    const area = { mapId: 'map-1', shape: 'sphere' as const, anchorX: 1, anchorY: 1, sizeFt: 20 };
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      state().eventArrived(event('e1', { area }));
      now.mockReturnValue(2000);
      state().eventArrived(event('e1', { stage: 'resolved', area }));
      expect(state().events.e1.at).toBe(1000);
      state().eventArrived(event('e1', { stage: 'resolved' }));
      expect(state().events.e1).toEqual(event('e1', { stage: 'resolved' }));
    } finally {
      now.mockRestore();
    }
  });

  it('never goes back a stage: an older copy (a reload\'s re-send read before the live change) is dropped', () => {
    const applied = event('e1', { stage: 'applied', targets: [target('pc', { outcome: 'fail', damage: { applied: true, amount: 21 } })] });
    state().eventArrived(applied);
    state().eventArrived(event('e1', { stage: 'resolved', targets: [target('pc', { outcome: 'fail', damage: { applied: false } })] }));
    expect(allEvents(state())).toEqual([applied]);
    // Its prompt stays closed too.
    state().promptArrived(prompt('e1'));
    expect(pendingSaves(state())).toEqual([]);
  });

  it('keeps a masked target as sent: no token id, outcome only', () => {
    const masked: CombatTargetSent = { creature: { masked: true, name: 'Unknown creature' }, outcome: 'hit' };
    state().eventArrived(event('e1', { kind: 'attack', against: { kind: 'ac' }, targets: [masked], stage: 'resolved' }));
    const kept = allEvents(state())[0];
    expect(kept.targets[0]).toEqual(masked);
    expect(targetTokenId(kept.targets[0])).toBeNull();
    expect(kept.targets[0].ac).toBeUndefined();
  });

  it('goes from its first reaction window back to waiting for its damage, and never from a later one', () => {
    const hit = (more: Partial<CombatEventSent>) => event('e1', { kind: 'attack', against: { kind: 'ac' }, targets: [target('orc', { outcome: 'hit' })], ...more });
    const waiting = hit({ awaitsDamage: true });
    state().eventArrived(hit({ stage: 'awaitingReaction' }));
    state().eventArrived(hit({}));
    expect(allEvents(state())[0].stage).toBe('awaitingReaction');
    state().eventArrived(waiting);
    expect(allEvents(state())).toEqual([waiting]);
    const rolled = hit({ stage: 'awaitingReaction', damage: { rollId: 'r2', total: 7, parts: [] } });
    state().eventArrived(rolled);
    state().eventArrived(waiting);
    expect(allEvents(state())).toEqual([rolled]);
  });

  it('is listed by round, by stage, oldest first', () => {
    state().eventArrived(event('late', { round: 2, stage: 'resolved', createdAt: '2026-12-19T10:00:02.000Z' }));
    state().eventArrived(event('early', { round: 2, stage: 'applied', createdAt: '2026-12-19T10:00:01.000Z' }));
    state().eventArrived(event('before', { round: 1, stage: 'awaitingReaction', createdAt: '2026-12-19T09:00:00.000Z' }));
    state().eventArrived(event('outside', { round: null, stage: 'rolled', createdAt: '2026-12-19T08:00:00.000Z' }));
    expect(eventsOfRound(state(), 2).map((e) => e.id)).toEqual(['early', 'late']);
    expect(eventsOfRound(state(), null).map((e) => e.id)).toEqual(['outside']);
    expect(eventsAwaitingApply(state()).map((e) => e.id)).toEqual(['late']);
    expect(eventsInProgress(state()).map((e) => e.id)).toEqual(['outside', 'before']);
  });

  it('lets one nobody answered go: it waits for no Apply, is not in progress, and its save closes', () => {
    state().promptArrived(prompt('save'));
    state().eventArrived(event('save', { unanswered: true, targets: [target('pc', { pending: true })] }));
    state().eventArrived(event('late', { stage: 'resolved', unanswered: true }));
    expect(pendingSaves(state())).toEqual([]);
    expect(eventsAwaitingApply(state())).toEqual([]);
    expect(eventsInProgress(state())).toEqual([]);
  });

  it('drops the oldest past the cap', () => {
    for (let i = 0; i <= MAX_EVENTS; i++) state().eventArrived(event(`e${i}`, { createdAt: new Date(Date.UTC(2026, 11, 19, 0, 0, i)).toISOString() }));
    const ids = allEvents(state()).map((e) => e.id);
    expect(ids).toHaveLength(MAX_EVENTS);
    expect(ids[0]).toBe('e1');
  });
});

describe('a save prompt', () => {
  it('stays open while its target is pending, and closes when the event says it is answered', () => {
    state().eventArrived(event('e1'));
    state().promptArrived(prompt('e1'));
    expect(pendingSaves(state())).toEqual([prompt('e1')]);
    state().eventArrived(event('e1', { targets: [target('pc', { pending: true }), target('orc', { outcome: 'fail' })] }));
    expect(pendingSaves(state())).toHaveLength(1);
    state().eventArrived(event('e1', { stage: 'resolved', targets: [target('pc', { outcome: 'success' })] }));
    expect(pendingSaves(state())).toEqual([]);
  });

  it('closes on the member\'s own answer, and a late resend of an answered one stays closed', () => {
    state().promptArrived(prompt('e1'));
    state().promptAnswered('e1', 'pc');
    expect(pendingSaves(state())).toEqual([]);
    state().eventArrived(event('e1', { targets: [target('pc', { outcome: null })] }));
    state().promptArrived(prompt('e1'));
    expect(pendingSaves(state())).toEqual([]);
  });

  it('keeps one prompt per event and creature', () => {
    state().promptArrived(prompt('e1'));
    state().promptArrived(prompt('e1'));
    state().promptArrived(prompt('e1', 'bob'));
    expect(pendingSaves(state()).map((p) => p.tokenId).sort()).toEqual(['bob', 'pc']);
  });
});

describe('reaction cards', () => {
  it('are kept until resolved, and found by their event', () => {
    state().offerArrived(offer('c1'));
    state().offerArrived(offer('c2', 'e1'));
    expect(openReactionCards(state()).map((o) => o.id)).toEqual(['c1', 'c2']);
    expect(reactionCardsOf(state(), 'e1').map((o) => o.id)).toEqual(['c2']);
    state().offerResolved('c2');
    expect(openReactionCards(state()).map((o) => o.id)).toEqual(['c1']);
  });
});

describe('a fight\'s end', () => {
  it('drops the applied events of its rounds, keeps those still open and those made outside a fight', () => {
    state().eventArrived(event('applied', { stage: 'applied', round: 2 }));
    state().eventArrived(event('open', { stage: 'resolved', round: 2 }));
    state().eventArrived(event('outside', { stage: 'applied', round: null }));
    state().fightEnded();
    expect(allEvents(state()).map((e) => e.id).sort()).toEqual(['open', 'outside']);
  });
});

describe('a rejoin', () => {
  it('empties events, prompts and cards: the server sends what is open again', () => {
    state().eventArrived(event('e1'));
    state().promptArrived(prompt('e1'));
    state().offerArrived(offer('c1'));
    state().reset();
    expect([allEvents(state()), pendingSaves(state()), openReactionCards(state())]).toEqual([[], [], []]);
  });

  it('keeps what the DM put aside: the card comes again, and stays folded', () => {
    state().setLater(new Set(['e1']));
    state().reset();
    expect([...state().later]).toEqual(['e1']);
    state().setLater(new Set());
  });
});
