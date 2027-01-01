// Added for Mistwarden on 2027-01-01.
/** What the encounter cards show and send, worked out from `encounter.spotted` (types/encounters.ts). */

import type { EncounterSpottedEvent, EncounterStartEvent, SpottedPair } from '@/types/encounters';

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

/** Who sees whom, in words. Of a creature kept from the players only its own side is said: that they do not see it, its mark says. */
export function sightWords({ met, hidden, underFog }: Pick<MetCreature, 'met' | 'hidden' | 'underFog'>): string[] {
  const all = met.length;
  const sees = met.filter((p) => p.creatureSees).length;
  const seenBy = met.filter((p) => p.characterSees).length;
  const kept = hidden || underFog;
  if (sees === all && seenBy === all && !kept) return ['See each other'];
  return [
    ...(sees === 0 ? ['Sees nobody'] : sees < all ? [`Sees ${sees} of ${all}`] : kept ? ['Sees them'] : []),
    ...(kept || seenBy === all ? [] : [seenBy === 0 ? 'Unseen' : `Seen by ${seenBy} of ${all}`]),
  ];
}

/** Why the server holds somebody surprised, or cannot say; undefined where it says nothing. */
export function surpriseReason(surprise: EncounterSpottedEvent['surprise'], tokenId: string): string | undefined {
  if (surprise.surprised.includes(tokenId)) return 'Notices no opponent.';
  if (surprise.unknown.includes(tokenId)) return 'No passive Perception to judge by.';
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
