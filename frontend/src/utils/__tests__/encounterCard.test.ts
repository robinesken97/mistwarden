import { describe, expect, it } from 'vitest';
import type { EncounterSpottedEvent, SpottedPair } from '@/types/encounters';
import { encounterStart, failedWords, metCharacters, metCreatures, pressDoes, sightOf, surpriseReason, typedInitiative } from '../encounterCard';

const pair = (creature: string, character: string, distanceFt: number, over: Partial<SpottedPair> = {}, kept: Partial<SpottedPair['creature']> = {}): SpottedPair => ({
  creature: { tokenId: creature, name: creature, hidden: false, ...kept }, character: { tokenId: character, name: character }, creatureSees: true, characterSees: true, distanceFt, isNew: false, ...over,
});
const spotted = (pairs: SpottedPair[], surprise: Partial<EncounterSpottedEvent['surprise']> = {}): EncounterSpottedEvent => ({ encounterId: 'e', mapId: 'm', pairs, surprise: { surprised: [], unknown: [], ...surprise } });

describe('encounterCard', () => {
  it('lists each creature once with whom it met, the nearest first', () => {
    const pairs = [pair('wolf', 'aria', 40), pair('ogre', 'aria', 20), pair('wolf', 'borin', 15)];
    expect(metCreatures(pairs).map((c) => [c.name, c.met.map((p) => p.character.name)])).toEqual([['wolf', ['borin', 'aria']], ['ogre', ['aria']]]);
    expect(metCharacters(pairs).map((c) => c.name)).toEqual(['aria', 'borin']);
  });

  it('marks a creature that joined, not one that met another character, and nothing of an encounter that just opened', () => {
    const fresh = { isNew: true };
    expect(metCreatures([pair('wolf', 'aria', 40), pair('wolf', 'borin', 15, fresh), pair('ogre', 'aria', 20, fresh)]).map((c) => c.isNew)).toEqual([false, true]);
    expect(metCreatures([pair('wolf', 'aria', 40, fresh)]).map((c) => c.isNew)).toEqual([false]);
  });

  it('says who sees whom by name, those it sees first', () => {
    const blind = { creatureSees: false }, unseen = { characterSees: false };
    const words = (pairs: SpottedPair[]) => { const { met, unseenBy } = sightOf(metCreatures(pairs)[0]); return [...met.map((p) => `${p.verb ?? '-'} ${p.character.name}`), unseenBy]; };
    expect(words([pair('wolf', 'aria', 5)])).toEqual(['Sees aria', undefined]);
    expect(words([pair('wolf', 'aria', 5, blind), pair('wolf', 'borin', 10), pair('wolf', 'cael', 15, unseen)])).toEqual(['Sees borin', '- cael', 'Does not see aria', 'cael does not see it']);
    expect(words([pair('wolf', 'aria', 5, unseen), pair('wolf', 'borin', 5, unseen), pair('wolf', 'cael', 5)]).pop()).toBe('aria and borin do not see it');
    expect(words([pair('wolf', 'aria', 5, unseen), pair('wolf', 'borin', 5, unseen)]).pop()).toBe('Nobody sees it');
    expect(words([pair('wolf', 'aria', 5, unseen)]).pop()).toBe('aria does not see it');
    expect(words([pair('wolf', 'aria', 5, unseen, { hidden: true })]).pop()).toBeUndefined();
  });

  it('names whom the press shows to the players, up to two', () => {
    expect([[], ['Archer'], ['Archer', 'Spy'], ['Archer', 'Spy', 'Ogre', 'Wolf']].map((names) => pressDoes(names).split(' to the players')[0])).toEqual([
      'Rolls for your creatures and asks the players.', 'Shows Archer', 'Shows Archer and Spy', 'Shows Archer, Spy and 2 more',
    ]);
  });

  it('says of what did not work whether the creature fights and whether trying again can help', () => {
    expect(failedWords({ step: 'show', error: 'Still under the fog: reveal the fog there to show it' })).toEqual({ parts: ['In the fight, but the players do not see it.', 'Still under the fog: reveal the fog there to show it.'], again: true });
    expect(failedWords({ step: 'show', error: 'That did not work. Try again.' }).parts[1]).toBe('Try again, or show it yourself on the map.');
    expect(failedWords({ step: 'add', error: 'No longer on the map' })).toEqual({ parts: ['Not in the fight.', 'No longer on the map.'], again: false });
    expect(failedWords({ step: 'surprise', error: 'No mark was set' }).again).toBe(false);
  });

  it('sends the creatures left in, every character, the hidden ones to show and the marks of those that join', () => {
    const event = spotted([pair('wolf', 'aria', 5), pair('ogre', 'aria', 5, {}, { hidden: true }), pair('spy', 'aria', 5, {}, { hidden: true })], { surprised: ['aria', 'spy'] });
    expect(encounterStart(event, new Set(['spy']), (id) => event.surprise.surprised.includes(id))).toEqual({ mapId: 'm', tokenIds: ['wolf', 'ogre', 'aria'], show: ['ogre'], surprised: ['aria'] });
  });

  it('gives the reason of a suggestion and of what it cannot judge', () => {
    const { surprise } = spotted([], { surprised: ['a'], unknown: ['b'], byHearingOnly: ['c'] });
    expect(['a', 'b', 'c', 'd'].map((id) => surpriseReason(surprise, id))).toEqual(['Notices no opponent.', 'Passive Perception is missing. You decide.', 'Hears an opponent but sees none.', undefined]);
  });

  it('takes a typed total from -20 to 99', () => {
    expect(['14', '-3', '-20', '-21', '100', '1.5', 'x', ''].map(typedInitiative)).toEqual([14, -3, -20, null, null, null, null, null]);
  });
});
