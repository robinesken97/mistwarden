// Added for Mistwarden on 2027-01-01.
/** What the encounter cards show and send, worked out from `encounter.spotted` (types/encounters.ts). */

import type { EncounterSpottedEvent, EncounterStartAck, EncounterStartEvent, SpottedPair } from '@/types/encounters';
import { listed } from '@/utils/listed';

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

/** Whom a creature met, those it sees first, `verb` on the first of each kind; and who does not see it, unless it is kept from the players: its mark says that. */
export function sightOf({ met, hidden, underFog }: Pick<MetCreature, 'met' | 'hidden' | 'underFog'>): { met: Array<SpottedPair & { verb?: string }>; unseenBy?: string } {
  const kinds = [{ verb: 'Sees', pairs: met.filter((p) => p.creatureSees) }, { verb: 'Does not see', pairs: met.filter((p) => !p.creatureSees) }];
  const blind = hidden || underFog ? [] : met.filter((p) => !p.characterSees).map((p) => p.character.name);
  return {
    met: kinds.flatMap(({ verb, pairs }) => pairs.map((p, i) => (i === 0 ? { ...p, verb } : p))),
    ...(blind.length > 0 && { unseenBy: blind.length > 1 && blind.length === met.length ? 'Nobody sees it' : `${listed(blind)} ${blind.length === 1 ? 'does' : 'do'} not see it` }),
  };
}

/** What one press does: whom it shows to the players by name, up to two and the count of the others, and who rolls. */
export function pressDoes(shown: readonly string[]): string {
  const names = shown.length > 2 ? `${shown[0]}, ${shown[1]} and ${shown.length - 2} more` : listed(shown);
  return `${names && `Shows ${names} to the players. `}Rolls for your creatures and asks the players.`;
}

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
  if (surprise.unknown.includes(tokenId)) return 'Passive Perception is missing. You decide.';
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
