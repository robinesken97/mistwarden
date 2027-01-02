// Added for Mistwarden on 2027-01-02.
import { describe, expect, it } from 'vitest';
import { clock, counted, nearWords, nightNotes, paceWords, restWords } from '../beforeFight';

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
  it('says who is awake, and what came of the rest', () => {
    const night = { restMinutes: 480, restedMinutes: 180, brokenMinutes: 0, awake: [], asleep: [c('Aria')] };
    expect(nightNotes(night)[0]).toBe('Everyone is asleep. 5 hours of rest to go.');
    expect(nightNotes({ ...night, awake: [c('Aria')], asleep: [] })).toEqual(['Everyone is awake. 5 hours of rest to go.']);
    expect([restWords({ offered: 2 }), restWords({ night })]).toEqual(['The long rest is over. 2 characters have a rest card.', 'An encounter breaks the night after 3 hours. The chat says which.']);
  });
});
