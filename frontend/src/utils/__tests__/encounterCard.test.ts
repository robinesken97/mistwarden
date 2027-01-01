import { describe, expect, it } from 'vitest';
import type { EncounterSpottedEvent, SpottedPair } from '@/types/encounters';
import { areSurprised, encounterStart, failedWords, metCharacters, metCreatures, oneSided, pressDoes, initiativeBonus, rollLabel, sightOf, someoneSneaks, spottedNote, surpriseReason, typedInitiative } from '../encounterCard';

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

  it('says both ways of sight in one pattern, those who see each other first', () => {
    const blind = { creatureSees: false }, unseen = { characterSees: false };
    const words = (pairs: SpottedPair[]) => sightOf(metCreatures(pairs)[0].met).map((p) => (typeof p === 'string' ? p : `${p.verb ?? '-'} ${p.character.name}`));
    expect(words([pair('wolf', 'aria', 5)])).toEqual(['- aria', 'See each other']);
    expect(words([pair('wolf', 'aria', 5, blind), pair('wolf', 'borin', 10), pair('wolf', 'cael', 15, unseen)])).toEqual(['- borin', 'See each other', 'Sees cael', 'Unseen by them', 'Seen by aria', 'Does not see them']);
    expect(oneSided([pair('wolf', 'aria', 5)])).toBe(false);
    expect(oneSided([pair('wolf', 'aria', 5), pair('wolf', 'borin', 5, blind)])).toBe(true);
  });

  it('names an open decision before who is new and who would be surprised', () => {
    expect(spottedNote({ open: ['wolf'], fresh: 1, surprised: ['ogre'] })).toBe('wolf: you decide on surprise. 1\u00a0creature just joined. ogre notices no opponent and would be surprised.');
    expect(spottedNote({ open: [], fresh: 0, surprised: ['wolf', 'ogre'] })).toBe('wolf and ogre notice no opponent and would be surprised.');
    expect(spottedNote({ open: [], fresh: 0, surprised: ['ogre'], byHand: true })).toBe('ogre would be surprised.');
    expect([areSurprised([]), areSurprised(['Goblin 3']), areSurprised(['a', 'b', 'c'])]).toEqual([false, 'Goblin\u00a03 is surprised.', 'a, b and 1 more are surprised.']);
  });

  it('says why nobody is surprised: nobody who met is sneaking, or all are noticed', () => {
    const met = { pairs: [pair('wolf', 'aria', 5)] };
    expect([someoneSneaks(met, []), someoneSneaks(met, [{ tokenId: 'spy' }]), someoneSneaks(met, [{ tokenId: 'wolf' }]), someoneSneaks(met, [{ tokenId: 'aria' }])]).toEqual([false, false, true, true]);
    const none = { open: [], fresh: 0, surprised: [] };
    expect(spottedNote({ ...none, sneaks: false })).toBe('Nobody is sneaking, so nobody is surprised.');
    expect(spottedNote({ ...none, sneaks: true })).toBe('Everyone notices an opponent, so nobody is surprised.');
    expect([spottedNote(none), spottedNote({ ...none, sneaks: false, byHand: true })]).toEqual(['Nobody would be surprised.', 'Nobody would be surprised.']);
  });

  it('reads what a creature adds to its d20', () => {
    const roll = (expression: string) => ({ kind: 'roll' as const, expression, label: expression });
    expect([initiativeBonus(roll('1d20+3')), initiativeBonus(roll('2d20kh1-1')), initiativeBonus(roll('1d20')), initiativeBonus({ kind: 'fixed', value: 13, label: 'Score 13' }), initiativeBonus(null)]).toEqual(['+3', '-1', '+0', undefined, undefined]);
  });

  it('names whom the press shows to the players, up to two, and who stays under the fog', () => {
    const c = (name: string, hidden = true, underFog = false) => ({ name, hidden, underFog });
    expect([[c('Wolf', false)], [c('Archer')], ['Archer', 'Spy', 'Ogre', 'Wolf'].map((n) => c(n))].map((all) => pressDoes(all).split(' to the players')[0])).toEqual([
      'Roll initiative asks the players to roll.', 'Roll initiative shows Archer', 'Roll initiative shows Archer, Spy and 2 more',
    ]);
    expect(pressDoes([c('Ogre', false, true), c('Spy', true, true)])).toBe('Roll initiative asks the players to roll. Ogre and Spy stay under the fog.');
    expect(pressDoes([c('Wolf', false)], true)).toBe('Roll initiative asks the players to roll. Who is undecided then is not surprised.');
  });

  it('says on the button what is used and what is rolled', () => {
    expect([rollLabel([], 1, true), rollLabel([], 3, false), rollLabel([12], 2, false), rollLabel([12, 9], 1, false), rollLabel([12], 0, true), rollLabel([12, 9], 0, false)])
      .toEqual(['Roll', 'Roll for 3', 'Use 12, roll for 2', 'Use 2 totals, roll for 1', 'Use 12', 'Use 2 totals']);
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
    expect(['a', 'b', 'c', 'd'].map((id) => surpriseReason(surprise, id))).toEqual(['Notices no opponent.', 'Passive Perception is missing.', 'Hears an opponent but sees none.', undefined]);
  });

  it('takes a typed total from -20 to 99', () => {
    expect(['14', '-3', '-20', '-21', '100', '1.5', 'x', ''].map(typedInitiative)).toEqual([14, -3, -20, null, null, null, null, null]);
  });
});
