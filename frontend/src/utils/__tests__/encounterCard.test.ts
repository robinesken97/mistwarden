import { describe, expect, it } from 'vitest';
import type { EncounterSpottedEvent, SpottedPair, SurpriseWhy } from '@/types/encounters';
import { areSurprised, besidesFighters, encounterStart, failedWords, inQuestion, metCharacters, metCreatures, nobodySurprised, oneSided, pressDoes, initiativeAdds, rollLabel, sightOf, spottedNote, stripNotes, surpriseReason, typedInitiative } from '../encounterCard';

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
    expect(spottedNote({ open: ['wolf'], fresh: 1, surprised: ['ogre'], nobody: '' })).toBe('wolf: you decide on surprise. 1\u00a0creature\u00a0just\u00a0joined. ogre notices no opponent and would be surprised.');
    expect(spottedNote({ open: [], fresh: 0, surprised: ['wolf', 'ogre'], nobody: '' })).toBe('wolf and ogre notice no opponent and would be surprised.');
    const changed = (surprised: string[], added: string[], removed: string[]) => spottedNote({ open: [], fresh: 0, surprised, nobody: 'Why.', added, removed });
    expect([changed([], ['ogre'], []), changed([], [], ['wolf']), changed([], [], []), changed(['wolf'], [], ['ogre']), changed(['wolf'], ['ogre'], ['rat'])]).toEqual([
      'With your changes, ogre would be surprised.', 'With your changes, nobody would be surprised.', 'Why.',
      'wolf notices no opponent and would be surprised. With your changes, ogre would not be surprised.', 'wolf notices no opponent and would be surprised. With your changes, ogre would be surprised and rat would not.',
    ]);
  });

  it('shortens names from four on, and says "All 3" of every creature that met the party', () => {
    const of = (surprised: string[], all: boolean) => spottedNote({ open: [], fresh: 0, surprised, all, nobody: '' });
    expect([of(['a', 'b', 'c'], true), of(['a', 'b', 'c'], false), of(['a', 'b'], true), of(['a', 'b', 'c', 'd'], false)].map((s) => s.split(' no opponent')[0]))
      .toEqual(['All 3 notice', 'a, b and c notice', 'a and b notice', 'a, b and 2 more notice']);
    expect([areSurprised([]), areSurprised(['Goblin 3']), areSurprised(['a', 'b', 'c'], ['d'])]).toEqual(['', 'Goblin\u00a03 noticed no opponent and is surprised.', 'a, b and c noticed no opponent and are surprised. d is surprised.']);
  });

  it('says why nobody is surprised, by the reasons of the server, else by the Stealth totals', () => {
    const met = spotted([pair('wolf', 'aria', 5)]);
    const sneaks = 'Everyone notices an opponent, so nobody is surprised.', none = 'Nobody rolled Stealth, so nobody is surprised.';
    expect([[], ['spy'], ['wolf'], ['aria']].map((ids) => nobodySurprised(met, ids.map((tokenId) => ({ tokenId }))))).toEqual([none, none, sneaks, sneaks]);
    expect([[why('wolf', 'nobodySneaks', null)], [why('wolf', 'noticed')], [why('wolf', 'noticed'), why('aria', 'alert')]].map((surpriseWhy) => nobodySurprised({ ...met, surpriseWhy }))).toEqual([none, sneaks, 'Everyone notices an opponent or is never surprised.']);
    expect([nobodySurprised(met), nobodySurprised(met, [], true)]).toEqual(['', 'By this campaign’s rule nobody is surprised.']);
  });

  it('has shorter words for a strip with less room, the decision or the surprise with its reason last to go', () => {
    const shown = [{ name: 'Archer', hidden: true, underFog: false, met: [] }], none = { open: [], surprised: [], nobody: 'Nobody rolled Stealth, so nobody is surprised.' };
    expect(stripNotes({ ...none, surprised: ['Wolf'] }, shown)).toEqual([
      'Wolf notices no opponent and would be surprised. Roll initiative shows Archer to the players.', 'Wolf notices no opponent and would be surprised. Roll initiative shows Archer.', 'Wolf notices no opponent and would be surprised.', 'Wolf would be surprised.',
    ]);
    expect(stripNotes({ ...none, surprised: ['Wolf', 'Spy', 'Archer'], all: true }, [...shown, { name: 'Spy', hidden: true, underFog: false, met: [] }]).slice(1)).toEqual([
      'All 3 notice no opponent and would be surprised. Roll initiative shows Archer and Spy.', 'All 3 notice no opponent and would be surprised. Roll initiative shows 2 creatures.', 'All 3 notice no opponent and would be surprised.', 'All 3 would be surprised.',
    ]);
    expect(stripNotes({ ...none, surprised: ['Wolf', 'Ogre', 'Aria', 'Rat'] }, []).pop()).toBe('4 of them would be surprised.');
    // A decision still open never hides who would be surprised.
    expect(stripNotes({ ...none, open: ['Wolf'], surprised: ['Ogre'] }, shown).slice(-2)).toEqual(['Wolf: you decide on surprise. Ogre would be surprised. Roll initiative shows Archer.', 'Wolf: you decide on surprise. Ogre would be surprised.']);
    expect(stripNotes({ ...none, open: ['Wolf', 'Aria'], surprised: ['Ogre', 'Rat', 'Spy'] }, []).pop()).toBe('You decide who is surprised. 3 of them would be surprised.');
    expect(stripNotes({ ...none, open: ['Wolf'] }, []).slice(-2)).toEqual(['Wolf: you decide on surprise. Anyone still undecided is not surprised.', 'Wolf: you decide on surprise.']);
    expect(stripNotes(none, shown).slice(-2)).toEqual(['Nobody rolled Stealth, so nobody is surprised.', 'Nobody rolled Stealth.']);
    expect(stripNotes(none, [])).toEqual(['Nobody rolled Stealth, so nobody is surprised.', 'Nobody rolled Stealth.']);
  });

  it('reads what a creature adds to its d20', () => {
    expect([3, -1, 0, undefined].map(initiativeAdds)).toEqual(['Bonus +3', 'Bonus -1', 'No bonus', 'Fixed score']);
  });

  it('names whom the press shows to the players and who stays under the fog', () => {
    const c = (name: string, hidden = true, underFog = false, characterSees = true) => ({ name, hidden, underFog, met: [pair(name, 'aria', 5, { characterSees })] });
    expect([[c('Wolf', false)], [c('Archer')], ['Archer', 'Spy', 'Ogre', 'Wolf'].map((n) => c(n))].map((all) => pressDoes(all).split(' to the players')[0])).toEqual([
      'Roll initiative asks the players to roll.', 'Roll initiative shows Archer', 'Roll initiative shows Archer, Spy and 2 more',
    ]);
    // One in the dark or behind a wall is no secret of the DM's, but no player knows of it: the order would name it.
    expect(pressDoes([c('Wolf', false, false, false), c('Ogre', false, true, false)])).toBe('Roll initiative shows Wolf to the players. Ogre stays under the fog.');
    expect(pressDoes([c('Ogre', false, true), c('Spy', true, true)])).toBe('Roll initiative asks the players to roll. Ogre and Spy stay under the fog.');
    // One sentence where another follows: more than one is counted, and the fog stands in the row.
    expect([[c('Archer'), c('Ogre', false, true)], [c('Archer'), c('Spy')], [c('Ogre', false, true)]].map((all) => pressDoes(all, true))).toEqual(['Roll initiative shows Archer to the players.', 'Roll initiative shows 2 creatures to the players.', 'Roll initiative asks the players to roll.']);
    // More names than two lines hold: both are counted, the rows name them.
    expect(pressDoes([c('Archer'), c('Spy'), c('Ogre', false, true)])).toBe('Roll initiative shows 2 creatures to the players. 1 stays under the fog.');
  });

  it('says on the button what is used and what is rolled', () => {
    expect([rollLabel([], 1, true), rollLabel([], 3, false), rollLabel([12], 2, false), rollLabel([12, 9], 1, false), rollLabel([12], 0, true), rollLabel([12, 9], 0, false)])
      .toEqual(['Roll', 'Roll for 3', 'Use 12, roll for 2', 'Use 2 totals, roll for 1', 'Use 12', 'Use 2 totals']);
  });

  it('says of what did not work whether the creature fights and whether trying again can help', () => {
    expect(failedWords({ step: 'show', error: 'Still under the fog: reveal the fog there to show it' })).toEqual({ parts: ['In combat, but the players do not see it.', 'Still under the fog: reveal the fog there to show it.'], again: true });
    expect(failedWords({ step: 'show', error: 'That did not work. Try again.' }).parts[1]).toBe('Try again, or show it yourself on the map.');
    expect(failedWords({ step: 'add', error: 'No longer on the map' })).toEqual({ parts: ['Not in combat.', 'No longer on the map.'], again: false });
    expect(failedWords({ step: 'surprise', error: 'No mark was set' }).again).toBe(false);
  });

  it('sends the creatures left in, every character, the hidden ones to show and the marks of those that join', () => {
    const event = spotted([pair('wolf', 'aria', 5), pair('ogre', 'aria', 5, {}, { hidden: true }), pair('spy', 'aria', 5, {}, { hidden: true })], { surprised: ['aria', 'spy'] });
    expect(encounterStart(event, new Set(['spy']), (id) => event.surprise.surprised.includes(id))).toEqual({ mapId: 'm', tokenIds: ['wolf', 'ogre', 'aria'], show: ['ogre'], surprised: ['aria'] });
  });

  it('leaves those who fight out of what is sent, and is over once all of them do', () => {
    const event = spotted([pair('wolf', 'aria', 5), pair('spy', 'aria', 5, {}, { hidden: true })], { surprised: ['aria', 'spy', 'wolf'] });
    const on = new Set(['aria', 'wolf']);
    const left = besidesFighters(event, on)!;
    expect(left.pairs.map((p) => p.creature.tokenId)).toEqual(['spy']);
    expect(encounterStart(left, new Set(), () => true, on)).toEqual({ mapId: 'm', tokenIds: ['spy'], show: ['spy'], surprised: ['spy'] });
    expect(besidesFighters(event, new Set([...on, 'spy']))).toBeNull();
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
