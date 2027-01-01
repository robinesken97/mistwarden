import { describe, expect, it } from 'vitest';
import type { EncounterSpottedEvent, SpottedPair } from '@/types/encounters';
import { encounterStart, metCharacters, metCreatures, sightWords, surpriseReason, typedInitiative } from '../encounterCard';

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

  it('says who sees whom', () => {
    const blind = { creatureSees: false }, unseen = { characterSees: false };
    const words = (pairs: SpottedPair[]) => sightWords(metCreatures(pairs)[0]);
    expect(words([pair('wolf', 'aria', 5)])).toEqual(['See each other']);
    expect(words([pair('wolf', 'aria', 5, unseen), pair('wolf', 'borin', 5, unseen)])).toEqual(['Unseen']);
    expect(words([pair('wolf', 'aria', 5, blind)])).toEqual(['Sees nobody']);
    expect(words([pair('wolf', 'aria', 5, blind), pair('wolf', 'borin', 5, unseen)])).toEqual(['Sees 1 of 2', 'Seen by 1 of 2']);
    expect(words([pair('wolf', 'aria', 5, {}, { hidden: true })])).toEqual(['Sees them']);
  });

  it('sends the creatures left in, every character, the hidden ones to show and the marks of those that join', () => {
    const event = spotted([pair('wolf', 'aria', 5), pair('ogre', 'aria', 5, {}, { hidden: true }), pair('spy', 'aria', 5, {}, { hidden: true })], { surprised: ['aria', 'spy'] });
    expect(encounterStart(event, new Set(['spy']), (id) => event.surprise.surprised.includes(id))).toEqual({ mapId: 'm', tokenIds: ['wolf', 'ogre', 'aria'], show: ['ogre'], surprised: ['aria'] });
  });

  it('gives the reason of a suggestion and of what it cannot judge', () => {
    const { surprise } = spotted([], { surprised: ['a'], unknown: ['b'], byHearingOnly: ['c'] });
    expect(['a', 'b', 'c', 'd'].map((id) => surpriseReason(surprise, id))).toEqual(['Notices no opponent.', 'No passive Perception to judge by.', 'Hears an opponent but sees none.', undefined]);
  });

  it('takes a typed total from -20 to 99', () => {
    expect(['14', '-3', '-20', '-21', '100', '1.5', 'x', ''].map(typedInitiative)).toEqual([14, -3, -20, null, null, null, null, null]);
  });
});
