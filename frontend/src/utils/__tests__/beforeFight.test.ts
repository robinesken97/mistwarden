// Added for Mistwarden on 2027-01-02.
import { describe, expect, it } from 'vitest';
import { brokenWords, clock, counted, nearWords, nightNotes, paceWords, restWords } from '../beforeFight';

const c = (name: string) => ({ characterId: name, name });

describe('the words before a fight', () => {
  it('counts creatures of one kind by their name', () => {
    expect([['Goblin 1'], ['Goblin 1', 'Goblin 2'], ['Wolf', 'Wolf 2'], ['Harpy 1', 'Harpy 2'], ['Ogre', 'Wolf']].map(counted)).toEqual(['Goblin 1', '2 goblins', '2 wolves', '2 harpies', '2 creatures']);
  });
  it('says how far the nearest of several groups is', () => {
    const group = (name: string, nearestFt: number) => ({ creatures: [{ tokenId: name, name, hidden: false }], nearestFt, isNew: true });
    expect(nearWords({ groups: [group('Ogre', 60)] })).toEqual({ who: 'Ogre', rest: 'is near, about 60 ft away.' });
    expect(nearWords({ groups: [group('Ogre', 90), group('Wolf', 45)] })).toEqual({ who: '2 creatures', rest: 'are near, the nearest about 45 ft away.' });
  });
  it('says a time and a pace', () => {
    expect([180, 190, 45, 60].map(clock)).toEqual(['3 hours', '3 hours and 10 minutes', '45 minutes', '1 hour']);
    expect([paceWords({ pace: 'fast', passivePerceptionModifier: -5, canUseStealth: false }), paceWords({ pace: 'slow', passivePerceptionModifier: 0, canUseStealth: true })]).toEqual(['Fast pace, passive Perception -5', 'Slow pace, the party can sneak']);
  });
  it('says what broke the rest', () => {
    const said = (by?: Parameters<typeof brokenWords>[0]['by'], restedMinutes = 120) => brokenWords({ by, restedMinutes });
    expect(said({ text: 'Wolves', creatures: [{ count: 3, name: 'Wolf' }] })).toBe('The long rest is broken by 3 Wolves after 2 hours.');
    expect(said({ text: 'x', creatures: [{ count: 1, name: 'Ogre' }, { count: 2, name: 'Goblin' }] }, 0)).toBe('The long rest is broken by an Ogre and 2 Goblins in its first minute.');
    expect(brokenWords({ by: { text: 'Wolves', creatures: [{ count: 3, name: 'Wolf' }] }, restedMinutes: 120 }, true)).toBe('The long rest is broken by 3 Wolves.');
    expect(said({ text: 'A tree falls.' })).toBe('The long rest is broken by an encounter after 2 hours.');
    expect([said({ text: '2 wolves' }), said({ text: 'Howling, far away' }), said()]).toEqual(['The long rest is broken by 2 wolves after 2 hours.', 'The long rest is broken by an encounter after 2 hours.', 'The long rest is broken after 2 hours.']);
  });
  it('says who is awake, and what came of the rest', () => {
    const night = { restMinutes: 480, restedMinutes: 180, brokenMinutes: 0, awake: [], asleep: [c('Aria')] };
    expect(nightNotes(night)[0]).toBe('Everyone is asleep. 5 hours of rest to go.');
    // Whatever the strip has room for, how much of the rest is to go stands in it.
    expect(nightNotes({ ...night, awake: [c('Borin')] })).toEqual(['Borin is awake, Aria is asleep. 5 hours of rest to go.', '1 awake, 1 asleep. 5 hours of rest to go.', '5 hours of rest to go.']);
    expect(nightNotes({ ...night, awake: [c('Aria')], asleep: [] })).toEqual(['Everyone is awake. 5 hours of rest to go.']);
    expect([restWords({ offered: 2 }), restWords({ night })]).toEqual(['The long rest is over. 2 characters have a rest card.', undefined]);
  });
});
