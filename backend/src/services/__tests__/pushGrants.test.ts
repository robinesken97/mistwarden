// Added for Mistwarden on 2026-12-19 (P8).
/** The push a resolved combat event grants (services/pushGrants.ts grantIn): pure, no database. */

import { grantIn, markPushMade, pushMade, unmarkPush, clearPushesMade } from '../pushGrants';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';

const event = (over: Partial<CombatEvent> = {}): CombatEvent => ({
  id: 'ev1', kind: 'save', stage: 'resolved', groupId: null,
  actor: { tokenId: 'ilse', mapId: 'm1', name: 'Ilse' },
  targets: [
    { creature: { tokenId: 'goblin', mapId: 'm1', name: 'Goblin' }, outcome: 'fail' },
    { creature: { tokenId: 'orc', mapId: 'm1', name: 'Orc' }, outcome: 'success' },
  ],
  against: { kind: 'dc', dc: 13, ability: 'con' },
  spell: { id: null, name: 'Thunderwave', slotLevel: 1 },
  round: 1, turn: null, secret: false, createdAt: new Date().toISOString(),
  ...over,
});
const none = () => false;
/** In a fight, round 1: the event's own round. */
const CLOCK = { active: true, round: 1, now: Date.now() };

describe('grantIn', () => {
  it('grants Thunderwave\'s 10 ft away from its caster to a creature that failed its save', () => {
    expect(grantIn(event(), 'goblin', 'm1', none, CLOCK)).toEqual({
      source: 'Thunderwave', feet: 10, direction: 'away', on: 'fail', eventId: 'ev1', tokenId: 'goblin', fromTokenId: 'ilse',
    });
  });

  it('grants Gust of Wind 15 ft, whatever case the spell is written in', () => {
    expect(grantIn(event({ spell: { id: null, name: ' gust of WIND ', slotLevel: 2 } }), 'goblin', 'm1', none, CLOCK)).toMatchObject({ source: 'Gust of Wind', feet: 15 });
  });

  it('refuses a creature that made its save, one that is no target, and another map', () => {
    expect(grantIn(event(), 'orc', 'm1', none, CLOCK)).toBe('Thunderwave pushes only a creature that fails its save.');
    expect(grantIn(event(), 'troll', 'm1', none, CLOCK)).toBe('That creature is not one of its targets.');
    expect(grantIn(event(), 'goblin', 'm2', none, CLOCK)).toBe('Its caster is not on this map.');
  });

  it('refuses an event still rolling, one a reaction cancelled, and a spell that pushes nothing', () => {
    expect(grantIn(event({ stage: 'rolled' }), 'goblin', 'm1', none, CLOCK)).toBe('Its rolls are not all in yet.');
    expect(grantIn(event({ reactions: [{ name: 'Counterspell', by: { tokenId: 'mage', mapId: 'm1', name: 'Mage' }, cancels: true }] }), 'goblin', 'm1', none, CLOCK)).toBe('A reaction stopped it: nothing is pushed.');
    expect(grantIn(event({ spell: { id: null, name: 'Fireball', slotLevel: 3 } }), 'goblin', 'm1', none, CLOCK)).toBe('That event pushes no creature.');
  });

  it('grants Repelling Blast on an eldritch blast hit only where the caster has the invocation', () => {
    const blast = event({
      kind: 'attack', against: { kind: 'ac' }, spell: { id: null, name: 'Eldritch Blast', slotLevel: null },
      targets: [{ creature: { tokenId: 'goblin', mapId: 'm1', name: 'Goblin' }, outcome: 'hit' }],
    });
    expect(grantIn(blast, 'goblin', 'm1', none, CLOCK)).toBe('Ilse has no Repelling Blast.');
    expect(grantIn(blast, 'goblin', 'm1', (f) => f === 'repelling blast', CLOCK)).toMatchObject({ source: 'Repelling Blast', feet: 10, direction: 'away' });
    const missed = { ...blast, targets: [{ ...blast.targets[0], outcome: 'miss' as const }] };
    expect(grantIn(missed, 'goblin', 'm1', () => true, CLOCK)).toBe('Repelling Blast pushes only a creature it hits.');
  });

  it('refuses an event of another round, of another fight, or outside a fight one over a minute old or with a later event resolved', () => {
    expect(grantIn(event(), 'goblin', 'm1', none, { ...CLOCK, round: 2 })).toBe('That push was for round 1: it is round 2 now.');
    expect(grantIn(event(), 'goblin', 'm1', none, { ...CLOCK, active: false })).toBe('That push was for a fight that is over.');
    expect(grantIn(event({ round: null }), 'goblin', 'm1', none, CLOCK)).toBe('That push came before the fight: it can no longer be made.');
    const outside = event({ round: null, createdAt: new Date(Date.now() - 61_000).toISOString() });
    expect(grantIn(outside, 'goblin', 'm1', none, { ...CLOCK, active: false })).toBe('That push has passed: outside a fight, push within a minute of the spell.');
    expect(grantIn(event({ round: null }), 'goblin', 'm1', none, { ...CLOCK, active: false, laterResolved: true })).toBe('That push has passed: another roll was resolved since.');
    expect(grantIn(event({ round: null }), 'goblin', 'm1', none, { ...CLOCK, active: false })).toMatchObject({ feet: 10 });
  });

  it('every refusal is a sentence ending with a period', () => {
    for (const refusal of [grantIn(event(), 'orc', 'm1', none, CLOCK), grantIn(event({ stage: 'rolled' }), 'goblin', 'm1', none, CLOCK)]) {
      expect(refusal).toMatch(/\.$/);
    }
  });
});

describe('pushes made', () => {
  beforeEach(clearPushesMade);

  it('marks a push once, and gives it back', () => {
    const g = { eventId: 'ev1', tokenId: 'goblin' };
    expect(pushMade(g)).toBe(false);
    expect(markPushMade(g)).toBe(true);
    expect(markPushMade(g)).toBe(false);
    expect(pushMade(g)).toBe(true);
    unmarkPush(g);
    expect(pushMade(g)).toBe(false);
  });
});
