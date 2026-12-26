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
/** In a fight, round 1, the caster's turn: the event's own. */
const CLOCK = { active: true, round: 1, currentTokenId: 'ilse', combatants: ['orc', 'ilse', 'goblin'].map((tokenId) => ({ tokenId })), now: Date.now() };
const OVER = 'That push has passed: it holds until its caster\'s next turn begins.';
const turnOf = (tokenId: string) => ({ tokenId, mapId: 'm1', name: tokenId });

describe('grantIn', () => {
  it('grants Thunderwave\'s 10 ft away from its caster to a creature that failed its save', () => {
    expect(grantIn(event(), 'goblin', 'm1', none, CLOCK)).toEqual({
      source: 'Thunderwave', feet: 10, direction: 'away', on: 'fail', eventId: 'ev1', tokenId: 'goblin', fromTokenId: 'ilse',
    });
  });

  it('grants Gust of Wind 15 ft, whatever case the spell is written in', () => {
    expect(grantIn(event({ spell: { id: null, name: ' gust of WIND ', slotLevel: 2 } }), 'goblin', 'm1', none, CLOCK)).toMatchObject({ source: 'Gust of Wind', feet: 15 });
  });

  it('grants the move of a feature\'s save either way, and none for a feature that moves nobody', () => {
    const shoved = event({ spell: undefined, feature: { name: 'Test Shove', move: 5 } });
    expect(grantIn(shoved, 'goblin', 'm1', none, CLOCK)).toMatchObject({ source: 'Test Shove', feet: 5, direction: 'either' });
    expect(grantIn(shoved, 'orc', 'm1', none, CLOCK)).toBe('Test Shove pushes only a creature that fails its save.');
    expect(grantIn(event({ spell: undefined, feature: { name: 'Test Shout' } }), 'goblin', 'm1', none, CLOCK)).toBe('That event pushes no creature.');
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

  it('refuses an event of another fight, or outside a fight one over a minute old or with a later event resolved', () => {
    expect(grantIn(event(), 'goblin', 'm1', none, { ...CLOCK, active: false })).toBe('That push was for a fight that is over.');
    expect(grantIn(event({ round: null }), 'goblin', 'm1', none, CLOCK)).toBe('That push came before the fight: it can no longer be made.');
    const outside = event({ round: null, createdAt: new Date(Date.now() - 61_000).toISOString() });
    expect(grantIn(outside, 'goblin', 'm1', none, { ...CLOCK, active: false })).toBe('That push has passed: outside a fight, push within a minute of the spell.');
    expect(grantIn(event({ round: null }), 'goblin', 'm1', none, { ...CLOCK, active: false, laterResolved: true })).toBe('That push has passed: another roll was resolved since.');
    expect(grantIn(event({ round: null }), 'goblin', 'm1', none, { ...CLOCK, active: false })).toMatchObject({ feet: 10 });
  });

  // The order: orc, ilse (the caster), goblin. Round and whose turn it is, and whether the push still holds.
  it.each([
    ['ilse', 1, 'ilse', true], ['ilse', 1, 'goblin', true], ['ilse', 2, 'orc', true], ['ilse', 2, 'ilse', false], ['ilse', 2, 'goblin', false], ['ilse', 3, 'orc', false],
    // Made on a later creature's turn: until the caster's turn in the next round.
    ['goblin', 1, 'goblin', true], ['goblin', 2, 'orc', true], ['goblin', 2, 'ilse', false],
    // Made before the caster's turn in the round: until that turn.
    ['orc', 1, 'orc', true], ['orc', 1, 'ilse', false], ['orc', 1, 'goblin', false], ['orc', 2, 'orc', false],
    // The creature whose turn it was is gone from the order: the event's own round.
    ['gone', 1, 'goblin', true], ['gone', 2, 'orc', false],
  ])('made on %s\'s turn of round 1: in round %i on %s\'s turn it holds: %s', (turn, round, currentTokenId, holds) => {
    const grant = grantIn(event({ turn: turnOf(turn) }), 'goblin', 'm1', none, { ...CLOCK, round, currentTokenId });
    if (holds) expect(grant).toMatchObject({ feet: 10 });
    else expect(grant).toBe(OVER);
  });

  it('holds for the event\'s own round where the caster has left the order, and never in an earlier round', () => {
    const without = { ...CLOCK, combatants: [{ tokenId: 'orc' }, { tokenId: 'goblin' }] };
    expect(grantIn(event({ turn: turnOf('goblin') }), 'goblin', 'm1', none, { ...without, currentTokenId: 'goblin' })).toMatchObject({ feet: 10 });
    expect(grantIn(event({ turn: turnOf('goblin') }), 'goblin', 'm1', none, { ...without, round: 2, currentTokenId: 'orc' })).toBe(OVER);
    expect(grantIn(event({ round: 3, turn: turnOf('ilse') }), 'goblin', 'm1', none, CLOCK)).toBe(OVER);
  });

  it('holds by the turns its caster has begun where the event kept the count: a caster sorted ahead of the current creature keeps it', () => {
    // Made on the orc's turn of round 1, Ilse (after the goblin) not yet begun; the GM sorts her ahead of the goblin.
    const counted = event({ turn: turnOf('orc'), actorTurnsBegun: 0 });
    const sorted = { ...CLOCK, currentTokenId: 'goblin', combatants: ['orc', 'ilse', 'goblin'].map((tokenId) => ({ tokenId })), turnsBegun: { orc: 1, goblin: 1 } };
    expect(grantIn(counted, 'goblin', 'm1', none, sorted)).toMatchObject({ feet: 10 });
    expect(grantIn(counted, 'goblin', 'm1', none, { ...sorted, currentTokenId: 'ilse', turnsBegun: { orc: 1, goblin: 1, ilse: 1 } })).toBe(OVER);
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
