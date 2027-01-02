// Added for Mistwarden on 2027-01-01.
/** What the encounter cards show and send, worked out from `encounter.spotted` (types/encounters.ts). */

import type { EncounterSpottedEvent, EncounterStartAck, EncounterStartEvent, SpottedPair, SurpriseWhy } from '@/types/encounters';
import type { HiddenCreature } from '@/types/initiativeTools';
import { listed } from '@/utils/listed';
import { formatModifier } from '@/utils/rules/fifthEdition';

/** The Initiative tab's command that brings a dismissed encounter back. */
export const LOOK_AGAIN = 'Look for encounters';

/** A hostile creature with every character it met, the nearest first. */
export interface MetCreature {
  tokenId: string;
  name: string;
  hidden: boolean;
  underFog: boolean;
  isNew: boolean;
  met: SpottedPair[];
}

/** The pairs by creature, in the order the creatures came. */
export function metCreatures(pairs: readonly SpottedPair[]): MetCreature[] {
  const by = new Map<string, MetCreature>();
  for (const pair of pairs) {
    const { tokenId, name, hidden, underFog } = pair.creature;
    const one = by.get(tokenId);
    // New is a creature that was not told before, not one that met another character since.
    if (one) { one.met.push(pair); one.isNew &&= pair.isNew; } else by.set(tokenId, { tokenId, name, hidden, underFog: !!underFog, isNew: pair.isNew, met: [pair] });
  }
  const creatures = [...by.values()];
  for (const c of creatures) c.met.sort((a, b) => a.distanceFt - b.distanceFt);
  // An encounter that just opened is new as a whole: nothing to mark.
  return creatures.every((c) => c.isNew) ? creatures.map((c) => ({ ...c, isNew: false })) : creatures;
}

/** The characters in the pairs, each once. */
export const metCharacters = (pairs: readonly SpottedPair[]) => [...new Map(pairs.map((p) => [p.character.tokenId, p.character])).values()];

const sees = (p: SpottedPair) => (p.creatureSees ? (p.characterSees ? 'both' : 'creature') : 'character');
/** Whether somebody here does not see whom it met: an encounter all the same, one side is enough. */
export const oneSided = (pairs: readonly SpottedPair[]) => pairs.some((p) => sees(p) !== 'both');

/** Sight both ways, in one pattern for every row: whom the creature met, each kind closed by its words, those who see each other first. */
export function sightOf(met: readonly SpottedPair[]): Array<(SpottedPair & { verb?: string }) | string> {
  return ([['both', undefined, 'See each other'], ['creature', 'Sees', 'Unseen by them'], ['character', 'Seen by', 'Does not see them']] as const).flatMap(([kind, verb, words]) => {
    const pairs = met.filter((p) => sees(p) === kind);
    return pairs.length > 0 ? [...pairs.map((p, i) => (i === 0 && verb ? { ...p, verb } : p)), words] : [];
  });
}

/** "Goblin 3" stays on one line. */
export const unbroken = (name: string): string => name.replace(/ (?=\d+$)/, '\u00a0');

/** Names in a sentence, up to three, else two and the count of the others. */
const few = (all: readonly string[]) => {
  const names = all.map(unbroken);
  return names.length > 3 ? `${names[0]}, ${names[1]} and ${names.length - 2} more` : listed(names);
};

/** Whether anybody who met has a Stealth total: without one nobody can be surprised. */
export const someoneSneaks = ({ pairs }: Pick<EncounterSpottedEvent, 'pairs'>, hidden: ReadonlyArray<Pick<HiddenCreature, 'tokenId'>>): boolean =>
  hidden.some(({ tokenId }) => pairs.some((p) => p.creature.tokenId === tokenId || p.character.tokenId === tokenId));

/**
 * Why nobody is surprised where the server marks nobody. `hidden`: the Stealth totals, where an older server sends no `surpriseWhy`;
 * `ruleMarksNobody`: the campaign plays by the 2024 rule. '' while the totals are not known.
 */
export function nobodySurprised(event: Pick<EncounterSpottedEvent, 'pairs'> & Partial<Pick<EncounterSpottedEvent, 'surpriseWhy'>>, hidden?: ReadonlyArray<Pick<HiddenCreature, 'tokenId'>>, ruleMarksNobody = false): string {
  if (ruleMarksNobody) return 'By this campaign’s rule nobody is surprised.';
  const why = event.surpriseWhy ?? [];
  if (why.length === 0 && !hidden) return '';
  const sneaks = why.length > 0 ? why.some((w) => w.opponents.some((o) => o.total !== null)) : someoneSneaks(event, hidden!);
  if (!sneaks) return 'Nobody rolled Stealth, so nobody is surprised.';
  return why.some((w) => w.reason === 'alert') ? 'Everyone notices an opponent or is never surprised.' : 'Everyone notices an opponent, so nobody is surprised.';
}

/** `all`: those surprised are every creature that met the party, and no character; `nobody`: nobodySurprised. */
interface Surprise { open: readonly string[]; surprised: readonly string[]; all?: boolean; nobody: string }
const whoOf = ({ surprised, all }: Surprise) => (all && surprised.length > 2 ? `All ${surprised.length}` : few(surprised));
const wouldBe = (s: Surprise, who = whoOf(s)) => `${who} ${s.surprised.length === 1 ? 'notices' : 'notice'} no opponent and would be surprised.`;
const youDecide = (open: readonly string[]) => `${few(open)}: you decide on surprise.`;

/** What the DM's own marks come to: `added` and `removed` against what the server judged, which keeps `kept`. */
function withChanges(added: readonly string[], removed: readonly string[], kept: number) {
  if (added.length > 0) return `With your changes, ${few(added)} would be surprised${removed.length > 0 ? ` and ${few(removed)} would not` : ''}.`;
  return removed.length > 0 && `With your changes, ${kept > 0 ? `${few(removed)} would not` : 'nobody would'} be surprised.`;
}

/** Under the card's lead: what waits for the DM first, then who is new and who would be surprised, and why. `surprised`: those the server judged and the DM left so; `added`, `removed`: the DM's own marks. */
export function spottedNote(s: Surprise & { fresh: number; added?: readonly string[]; removed?: readonly string[] }): string {
  const { open, fresh, surprised, nobody, added = [], removed = [] } = s;
  return [
    open.length > 0 && youDecide(open),
    fresh > 0 && `${fresh} creature${fresh === 1 ? '' : 's'} just joined.`.replace(/ /g, '\u00a0'),
    surprised.length > 0 && wouldBe(s),
    added.length + removed.length > 0 ? withChanges(added, removed, surprised.length) : surprised.length === 0 && open.length === 0 && nobody,
  ].filter(Boolean).join(' ');
}

type Joining = ReadonlyArray<Pick<MetCreature, 'name' | 'hidden' | 'underFog' | 'met'>>;
/** Whom the press shows to the players: the order names it and has its picture, so one that stands in the dark or behind a wall too. */
const shownTo = (joining: Joining) => joining.filter((c) => !c.underFog && (c.hidden || !c.met.some((p) => p.characterSees)));
/** Their names; '' where nobody. */
const reveals = (joining: Joining) => few(shownTo(joining).map((c) => c.name));
/** The press that starts it all: before a fight, or while one runs. */
export type EncounterPress = 'Roll initiative' | 'Add to combat';
export const pressOf = ({ duringFight }: Pick<EncounterSpottedEvent, 'duringFight'>): EncounterPress => (duringFight ? 'Add to combat' : 'Roll initiative');
const ASKS: Record<EncounterPress, string> = { 'Roll initiative': 'Roll initiative asks the players to roll.', 'Add to combat': 'Add to combat rolls their initiative.' };
const pressReveals = (press: EncounterPress, who: string) => who && `${press} shows ${who} to the players.`;
/** What becomes of a surprise nobody decided. */
export const UNDECIDED = 'Anyone still undecided is not surprised.';

/** What one press does, in two lines of a phone: whom it shows to the players, and who stays under the painted fog all the same. Their rows name them where they are only counted here. `brief`: one sentence, where another follows; who stays under the fog stands in its row. */
export function pressDoes(joining: Joining, brief = false, press: EncounterPress = 'Roll initiative'): string {
  const fogged = joining.filter((c) => c.underFog).map((c) => c.name), shown = shownTo(joining).length;
  if (brief) return pressReveals(press, shown > 1 ? `${shown} creatures` : reveals(joining)) || ASKS[press];
  const counted = shown > 0 && fogged.length > 0 && shown + fogged.length > 2;
  return [
    pressReveals(press, counted ? `${shown} creature${shown === 1 ? '' : 's'}` : reveals(joining)) || ASKS[press],
    fogged.length > 0 && `${counted ? fogged.length : few(fogged)} ${fogged.length === 1 ? 'stays' : 'stay'} under the fog.`,
  ].filter(Boolean).join(' ');
}

/** The strip's words, the fullest first: it takes the first that has the room. What a shorter one leaves out stands on the card. */
export function stripNotes(s: Surprise, joining: Joining, press: EncounterPress = 'Roll initiative'): string[] {
  const { open, surprised, nobody } = s;
  // "Roll initiative" says by itself what it does. The others say it here, where they show nobody.
  const shown = reveals(joining) ? `${press} shows ${reveals(joining)}.` : press !== 'Roll initiative' && ASKS[press];
  const many = shownTo(joining).length, count = many > 1 ? `${press} shows ${many} creatures.` : shown;
  const who = whoOf(s), counted = s.all || surprised.length < 3 ? who : `${surprised.length} of them`;
  const would = (whom: string) => surprised.length > 0 && `${whom} would be surprised.`;
  const [full, short, least] = open.length > 0 ? [`${youDecide(open)} ${would(who) || UNDECIDED}`, [open.length > 1 ? 'You decide who is surprised.' : youDecide(open), would(counted)].filter(Boolean).join(' ')]
    : surprised.length > 0 ? [wouldBe(s), wouldBe(s, counted), would(counted)]
    : [nobody, nobody.replace(/, so nobody is surprised\.$/, '.')];
  // With room for one it is the surprise: whom the press shows stands on the card.
  return [...new Set([[full, pressReveals(press, reveals(joining)) || shown], [full, shown], [full, count], [short, shown], [short, count], [full], [short], [least]].map((parts) => parts.filter(Boolean).join(' ')))].filter(Boolean);
}

/** Who met whom, in its three parts. */
export const meetWords = (creatures: ReadonlyArray<{ name: string }>, characters: ReadonlyArray<{ name: string }>): [who: string, verb: string, whom: string] =>
  (creatures.length === 1 ? [creatures[0].name, 'meets', listed(characters.map((c) => c.name))] : [`${creatures.length} creatures`, 'meet', listed(characters.map((c) => c.name))]);

/** Those surprised once the order is rolled. The reason is the server's, so it is not said of the `others` the DM marked. */
export const areSurprised = (names: readonly string[], others: readonly string[] = []) => [
  names.length > 0 && `${few(names)} noticed no opponent and ${names.length === 1 ? 'is' : 'are'} surprised.`,
  others.length > 0 && `${few(others)} ${others.length === 1 ? 'is' : 'are'} surprised.`,
].filter(Boolean).join(' ');

type Failed = Extract<EncounterStartAck, { ok: true }>['failed'][number];
/** A part of the start that did not work: whether the creature is in combat, what to do, and whether trying again can help. */
export function failedWords({ step, error }: Pick<Failed, 'step' | 'error'>): { parts: string[]; again: boolean } {
  const why = `${error.replace(/\.$/, '')}.`;
  const gone = /no longer on the map/i.test(error);
  switch (step) {
    // The server names the fog as the cause; anything else the DM can still do by hand.
    case 'show': return { parts: ['In combat, but the players do not see it.', /fog/i.test(error) ? why : 'Try again, or show it yourself on the map.'], again: !gone };
    case 'add': return { parts: ['Not in combat.', why], again: !gone };
    case 'surprise': return { parts: ['In combat, but not marked as surprised.', why], again: false };
    case 'ask': return { parts: ['In combat, but its player was not asked.', why], again: !gone };
    case 'roll': return { parts: ['In combat, but without a roll.', why], again: !gone };
  }
}

const WHY: Record<SurpriseWhy['reason'], string> = {
  noneNoticed: 'Notices no opponent.', unaware: 'Unconscious or petrified.', unknown: 'Passive Perception is missing.', nobodySneaks: 'No opponent rolled Stealth.',
  notAllSneak: 'Notices an opponent that does not sneak.', noticed: 'Notices an opponent.', alert: 'Is never surprised.',
};
/** Whether the server holds somebody surprised, cannot say, or has a doubt: the card names those by itself. */
export const inQuestion = ({ surprised, unknown, byHearingOnly }: EncounterSpottedEvent['surprise'], tokenId: string): boolean => [surprised, unknown, byHearingOnly].some((ids) => ids?.includes(tokenId));

/** Why somebody is surprised, or not, or cannot be judged; undefined where the server says nothing. */
export function surpriseReason({ surprise, surpriseWhy }: Pick<EncounterSpottedEvent, 'surprise'> & Partial<Pick<EncounterSpottedEvent, 'surpriseWhy'>>, tokenId: string): string | undefined {
  if (surprise.byHearingOnly?.includes(tokenId)) return 'Hears an opponent but sees none.';
  const reason = surpriseWhy?.find((w) => w.tokenId === tokenId)?.reason ?? (surprise.surprised.includes(tokenId) ? 'noneNoticed' : surprise.unknown.includes(tokenId) ? 'unknown' : undefined);
  return reason && WHY[reason];
}

/**
 * What is left of an encounter for the DM to add to the fight that runs: no pair whose two both fight already, and no surprise of one that does.
 * A fighter that met a newcomer stays in its pair. Null where nobody is left.
 */
export function besidesFighters(event: EncounterSpottedEvent, fighting: ReadonlySet<string>): EncounterSpottedEvent | null {
  if (fighting.size === 0) return event;
  const pairs = event.pairs.filter((p) => !fighting.has(p.creature.tokenId) || !fighting.has(p.character.tokenId));
  const left = (ids: string[]) => ids.filter((id) => !fighting.has(id));
  const { surprised, unknown, byHearingOnly } = event.surprise;
  return pairs.length === 0 ? null : { ...event, pairs, surprise: { ...event.surprise, surprised: left(surprised), unknown: left(unknown), ...(byHearingOnly && { byHearingOnly: left(byHearingOnly) }) } };
}

/** What the DM changed on an encounter's card before the press: who stays out, and the surprise marks. */
export interface EncounterChanges { leftOut: ReadonlySet<string>; byHand: Readonly<Record<string, boolean>> }
export const NO_CHANGES: EncounterChanges = { leftOut: new Set(), byHand: {} };

/** What one press sends, without those in the fight that runs (`fighting`; the server refuses a mark on a token it is not given to add): the creatures left in and every character, the hidden ones shown, the marks of those that join. */
export function encounterStart(event: EncounterSpottedEvent, leftOut: ReadonlySet<string>, isSurprised: (tokenId: string) => boolean, fighting: ReadonlySet<string> = new Set()): EncounterStartEvent {
  const creatures = metCreatures(event.pairs).filter((c) => !leftOut.has(c.tokenId) && !fighting.has(c.tokenId));
  const tokenIds = [...creatures, ...metCharacters(event.pairs).filter((c) => !fighting.has(c.tokenId))].map((c) => c.tokenId);
  return { mapId: event.mapId, tokenIds, show: creatures.filter((c) => c.hidden).map((c) => c.tokenId), surprised: tokenIds.filter(isSurprised) };
}

/** An initiative rolled with real dice, as the server takes it: a whole total from -20 to 99; null for anything else. */
export { typedTotal as typedInitiative } from './typedTotal';

/** What a creature adds to its d20, as the player's card says it. Without a number it has a fixed score and rolls nothing. */
export const initiativeAdds = (bonus: number | undefined): string => (bonus === undefined ? 'Fixed score' : bonus === 0 ? 'No bonus' : `Bonus ${formatModifier(bonus)}`);

/** The button under the totals: what is typed is used, the server rolls the rest. */
export function rollLabel(typed: readonly number[], left: number, alone: boolean): string {
  const rest = alone ? 'Roll' : `Roll for ${left}`;
  if (typed.length === 0) return rest;
  const use = typed.length === 1 ? `Use ${typed[0]}` : `Use ${typed.length} totals`;
  return left > 0 ? `${use}, roll for ${left}` : use;
}
