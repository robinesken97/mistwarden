import { describe, expect, it } from 'vitest';
import type { EncounterSpottedEvent, SpottedPair, SurpriseWhy } from '@/types/encounters';
import { areSurprised, encounterStart, failedWords, inQuestion, metCharacters, metCreatures, nobodySurprised, oneSided, pressDoes, initiativeBonus, rollLabel, sightOf, spottedNote, stripNotes, surpriseReason, typedInitiative } from '../encounterCard';

const pair = (creature: string, character: string, distanceFt: number, over: Partial<SpottedPair> = {}, kept: Partial<SpottedPair['creature']> = {}): SpottedPair => ({
  creature: { tokenId: creature, name: creature, hidden: false, ...kept }, character: { tokenId: character, name: character }, creatureSees: true, characterSees: true, distanceFt, isNew: false, ...over,
});
const spotted = (pairs: SpottedPair[], surprise: Partial<EncounterSpottedEvent['surprise']> = {}): EncounterSpottedEvent => ({ encounterId: 'e', mapId: 'm', pairs, surprise: { surprised: [], unknown: [], ...surprise }, surpriseWhy: [] });
const why = (tokenId: string, reason: SurpriseWhy['reason'], total: number | null = 12): SurpriseWhy => ({ tokenId, surprised: false, reason, opponents: [{ tokenId: 'x', total, passive: 13, notices: true }] });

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
    expect(spottedNote({ open: ['wolf'], fresh: 1, surprised: ['ogre'], nobody: '' })).toBe('wolf: you decide on surprise. 1\u00a0creature just joined. ogre notices no opponent and would be surprised.');
    expect(spottedNote({ open: [], fresh: 0, surprised: ['wolf', 'ogre'], nobody: '' })).toBe('wolf and ogre notice no opponent and would be surprised.');
    expect(['ogre', ''].map((name) => spottedNote({ open: [], fresh: 0, surprised: name ? [name] : [], nobody: 'Why.', byHand: true }))).toEqual(['With your changes, ogre would be surprised.', 'With your changes, nobody would be surprised.']);
  });

  it('shortens names from four on, and says "All 3" of every creature that met the party', () => {
    const of = (surprised: string[], all: boolean) => spottedNote({ open: [], fresh: 0, surprised, all, nobody: '' });
    expect([of(['a', 'b', 'c'], true), of(['a', 'b', 'c'], false), of(['a', 'b'], true), of(['a', 'b', 'c', 'd'], false)].map((s) => s.split(' no opponent')[0]))
      .toEqual(['All 3 notice', 'a, b and c notice', 'a and b notice', 'a, b and 2 more notice']);
    expect([areSurprised([]), areSurprised(['Goblin 3']), areSurprised(['a', 'b', 'c'])]).toEqual([false, 'Goblin\u00a03 is surprised.', 'a, b and c are surprised.']);
  });

  it('says why nobody is surprised, by the reasons of the server, else by the Stealth totals', () => {
    const met = spotted([pair('wolf', 'aria', 5)]);
    const sneaks = 'Everyone notices an opponent, so nobody is surprised.', none = 'Nobody rolled Stealth, so nobody is surprised.';
    expect([[], ['spy'], ['wolf'], ['aria']].map((ids) => nobodySurprised(met, ids.map((tokenId) => ({ tokenId }))))).toEqual([none, none, sneaks, sneaks]);
    expect([[why('wolf', 'nobodySneaks', null)], [why('wolf', 'noticed')], [why('wolf', 'noticed'), why('aria', 'alert')]].map((surpriseWhy) => nobodySurprised({ ...met, surpriseWhy }))).toEqual([none, sneaks, 'Everyone notices an opponent or is never surprised.']);
    expect([nobodySurprised(met), nobodySurprised(met, [], true)]).toEqual(['', 'By this campaign’s rule nobody is surprised.']);
  });

  it('has shorter words for a strip with less room, the decision and whom the press shows last to go', () => {
    const shown = [{ name: 'Archer', hidden: true, underFog: false, met: [] }], none = { open: [], surprised: [], nobody: 'Nobody rolled Stealth, so nobody is surprised.' };
    expect(stripNotes({ ...none, surprised: ['Wolf'] }, shown)).toEqual([
      'Wolf notices no opponent and would be surprised. Rolling initiative reveals Archer to the players.', 'Wolf notices no opponent and would be surprised. Rolling reveals Archer.', 'Wolf is unaware, so surprised. Rolling reveals Archer.', 'Rolling reveals Archer.',
    ]);
    expect(stripNotes({ ...none, surprised: ['Wolf', 'Spy', 'Archer'], all: true }, [...shown, { name: 'Spy', hidden: true, underFog: false, met: [] }]).slice(2)).toEqual([
      'All 3 are unaware, so surprised. Rolling reveals Archer and Spy.', 'All 3 are unaware, so surprised. Rolling reveals 2 creatures.', 'Rolling reveals Archer and Spy.', 'Rolling reveals 2 creatures.',
    ]);
    expect(stripNotes({ ...none, open: ['Wolf'], surprised: ['Ogre'] }, shown).slice(-2)).toEqual(['Wolf: you decide on surprise. Rolling reveals Archer.', 'Wolf: you decide on surprise.']);
    expect(stripNotes(none, shown).slice(-2)).toEqual(['Nobody rolled Stealth. Rolling reveals Archer.', 'Rolling reveals Archer.']);
    expect(stripNotes(none, [])).toEqual(['Nobody rolled Stealth, so nobody is surprised.', 'Nobody rolled Stealth.']);
  });

  it('reads what a creature adds to its d20', () => {
    const roll = (expression: string) => ({ kind: 'roll' as const, expression, label: expression });
    expect([initiativeBonus(roll('1d20+3')), initiativeBonus(roll('2d20kh1-1')), initiativeBonus(roll('1d20')), initiativeBonus({ kind: 'fixed', value: 13, label: 'Score 13' }), initiativeBonus(null)]).toEqual(['+3', '-1', '+0', undefined, undefined]);
  });

  it('names whom the press shows to the players and who stays under the fog', () => {
    const c = (name: string, hidden = true, underFog = false, characterSees = true) => ({ name, hidden, underFog, met: [pair(name, 'aria', 5, { characterSees })] });
    expect([[c('Wolf', false)], [c('Archer')], ['Archer', 'Spy', 'Ogre', 'Wolf'].map((n) => c(n))].map((all) => pressDoes(all).split(' to the players')[0])).toEqual([
      'Roll initiative asks the players to roll.', 'Rolling initiative reveals Archer', 'Rolling initiative reveals Archer, Spy and 2 more',
    ]);
    // One in the dark or behind a wall is no secret of the DM's, but no player knows of it: the order would name it.
    expect(pressDoes([c('Wolf', false, false, false), c('Ogre', false, true, false)])).toBe('Rolling initiative reveals Wolf to the players. Ogre stays under the fog.');
    expect(pressDoes([c('Ogre', false, true), c('Spy', true, true)])).toBe('Roll initiative asks the players to roll. Ogre and Spy stay under the fog.');
    expect(pressDoes([c('Wolf', false)], true)).toBe('Roll initiative asks the players to roll. Anyone still undecided is not surprised.');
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
    const event = { ...spotted([], { surprised: ['a'], unknown: ['b'], byHearingOnly: ['c'] }), surpriseWhy: [why('c', 'noticed'), why('e', 'alert')] };
    expect(['a', 'b', 'c', 'e', 'd'].map((id) => inQuestion(event.surprise, id))).toEqual([true, true, true, false, false]);
    expect(['a', 'b', 'c', 'e', 'd'].map((id) => surpriseReason(event, id))).toEqual(['Notices no opponent.', 'Passive Perception is missing.', 'Hears an opponent but sees none.', 'Is never surprised.', undefined]);
  });

  it('takes a typed total from -20 to 99', () => {
    expect(['14', '-3', '-20', '-21', '100', '1.5', 'x', ''].map(typedInitiative)).toEqual([14, -3, -20, null, null, null, null, null]);
  });
});
