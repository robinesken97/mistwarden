// Added for Mistwarden on 2027-01-01.
/** What the encounter cards show and send, worked out from `encounter.spotted` (types/encounters.ts). */

import type { EncounterSpottedEvent, EncounterStartAck, EncounterStartEvent, SpottedPair } from '@/types/encounters';
import type { HiddenCreature } from '@/types/initiativeTools';
import type { InitiativeResolution } from '@/utils/rules/initiative';
import { listed } from '@/utils/listed';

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

/** Names in a sentence, never more than two and the count of the others; "Goblin 3" stays on one line. */
const few = (all: readonly string[]) => {
  const names = all.map((name) => name.replace(/ (?=\d+$)/, '\u00a0'));
  return names.length > 2 ? `${names[0]}, ${names[1]} and ${names.length - 2} more` : listed(names);
};

/** Whether anybody who met has a Stealth total: without one nobody can be surprised. */
export const someoneSneaks = ({ pairs }: Pick<EncounterSpottedEvent, 'pairs'>, hidden: ReadonlyArray<Pick<HiddenCreature, 'tokenId'>>): boolean =>
  hidden.some(({ tokenId }) => pairs.some((p) => p.creature.tokenId === tokenId || p.character.tokenId === tokenId));

/**
 * Under the card's lead: what waits for the DM first, then who is new and who would be surprised, and why. `sneaks`: someoneSneaks, left out
 * where it is not known; `byHand`: the DM changed a mark, so the reason is not the server's any more.
 */
export function spottedNote({ open, fresh, surprised, sneaks, byHand = false }: { open: readonly string[]; fresh: number; surprised: readonly string[]; sneaks?: boolean; byHand?: boolean }): string {
  const nobody = byHand || sneaks === undefined ? 'Nobody would be surprised.' : sneaks ? 'Everyone notices an opponent, so nobody is surprised.' : 'Nobody is sneaking, so nobody is surprised.';
  return [
    open.length > 0 && `${few(open)}: you decide on surprise.`,
    fresh > 0 && `${fresh}\u00a0creature${fresh === 1 ? '' : 's'} just joined.`,
    surprised.length > 0 ? `${few(surprised)} ${byHand ? '' : `${surprised.length === 1 ? 'notices' : 'notice'} no opponent and `}would be surprised.` : open.length === 0 && nobody,
  ].filter(Boolean).join(' ');
}

/** What one press does: whom it shows to the players, who stays under the painted fog all the same, and what becomes of a surprise nobody decided (`open`). */
export function pressDoes(joining: ReadonlyArray<Pick<MetCreature, 'name' | 'hidden' | 'underFog'>>, open = false): string {
  const shown = few(joining.filter((c) => c.hidden && !c.underFog).map((c) => c.name));
  const fogged = joining.filter((c) => c.underFog).map((c) => c.name);
  return [
    shown ? `Roll initiative shows ${shown} to the players.` : 'Roll initiative asks the players to roll.',
    fogged.length > 0 && `${few(fogged)} ${fogged.length === 1 ? 'stays' : 'stay'} under the fog.`,
    open && 'Who is undecided then is not surprised.',
  ].filter(Boolean).join(' ');
}

/** Those surprised once the fight is made ready. */
export const areSurprised = (names: readonly string[]) => names.length > 0 && `${few(names)} ${names.length === 1 ? 'is' : 'are'} surprised.`;

type Failed = Extract<EncounterStartAck, { ok: true }>['failed'][number];
/** A part of the start that did not work: whether the creature fights, what to do, and whether trying again can help. */
export function failedWords({ step, error }: Pick<Failed, 'step' | 'error'>): { parts: string[]; again: boolean } {
  const why = `${error.replace(/\.$/, '')}.`;
  const gone = /no longer on the map/i.test(error);
  switch (step) {
    // The server names the fog as the cause; anything else the DM can still do by hand.
    case 'show': return { parts: ['In the fight, but the players do not see it.', /fog/i.test(error) ? why : 'Try again, or show it yourself on the map.'], again: !gone };
    case 'add': return { parts: ['Not in the fight.', why], again: !gone };
    case 'surprise': return { parts: ['In the fight, but not marked as surprised.', why], again: false };
    case 'ask': return { parts: ['In the fight, but its player was not asked.', why], again: !gone };
    case 'roll': return { parts: ['In the fight, but without a roll.', why], again: !gone };
  }
}

/** Why the server holds somebody surprised, or cannot say; undefined where it says nothing. */
export function surpriseReason(surprise: EncounterSpottedEvent['surprise'], tokenId: string): string | undefined {
  if (surprise.surprised.includes(tokenId)) return 'Notices no opponent.';
  if (surprise.unknown.includes(tokenId)) return 'Passive Perception is missing.';
  if (surprise.byHearingOnly?.includes(tokenId)) return 'Hears an opponent but sees none.';
  return undefined;
}

/** What one press sends: the creatures left in and every character, the hidden ones shown, the marks of those that join. */
export function encounterStart(event: EncounterSpottedEvent, leftOut: ReadonlySet<string>, isSurprised: (tokenId: string) => boolean): EncounterStartEvent {
  const creatures = metCreatures(event.pairs).filter((c) => !leftOut.has(c.tokenId));
  const tokenIds = [...creatures, ...metCharacters(event.pairs)].map((c) => c.tokenId);
  return { mapId: event.mapId, tokenIds, show: creatures.filter((c) => c.hidden).map((c) => c.tokenId), surprised: tokenIds.filter(isSurprised) };
}

/** An initiative rolled with real dice, as the server takes it: a whole total from -20 to 99; null for anything else. */
export function typedInitiative(text: string): number | null {
  const total = /^-?\d{1,2}$/.test(text) ? Number(text) : NaN;
  return total >= -20 ? total : null;
}

/** What a creature adds to its d20, as the player's card says it; undefined where that is not known or nothing is rolled. */
export const initiativeBonus = (known: InitiativeResolution | null): string | undefined => (known?.kind === 'roll' ? /[+-]\d+$/.exec(known.expression)?.[0] ?? '+0' : undefined);

/** The button under the totals: what is typed is used, the server rolls the rest. */
export function rollLabel(typed: readonly number[], left: number, alone: boolean): string {
  const rest = alone ? 'Roll' : `Roll for ${left}`;
  if (typed.length === 0) return rest;
  const use = typed.length === 1 ? `Use ${typed[0]}` : `Use ${typed.length} totals`;
  return left > 0 ? `${use}, roll for ${left}` : use;
}
