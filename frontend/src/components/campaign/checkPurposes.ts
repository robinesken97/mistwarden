// Added for Mistwarden on 2027-01-02.
/**
 * What a check the DM asks for is for (`purpose` of `check.request`, backend services/checkPurposes.ts), on the DM's page: what the
 * map in view offers for the roll that is chosen, and what each creature's total came to. Nothing of it reaches a player.
 */

import type { CheckAsk, CheckOutcome, CheckPurpose, CheckState } from '@/types/tableCards';
import type { CampaignMap } from '@/types';
import type { MapArea } from '@/types/areas';
import type { WallSegment } from '@/types/walls';
import { isUnfoundDoor } from '@/utils/doorLocks';
import { THIEVES_TOOLS } from '@/utils/toolChecks';
import { trapDoors } from './map/trapRules';
import { playersHave, trapName } from './map/areaWords';

/** A purpose the DM can pick; a contest's other side is the window's to fill in. */
export interface PurposeOption {
  key: string;
  label: string;
  group: 'Traps' | 'Secret doors' | 'Hiding' | 'Disarm';
  purpose: Exclude<CheckPurpose, { kind: 'contest' }>;
  /** The DC the app knows; null where the trap or the door has none, absent where no DC is asked. */
  dc?: number | null;
}

/** The roll as the DM picks it: thieves' tools stand among the skills. */
export const askOf = (kind: 'ability' | 'skill', name: string): CheckAsk =>
  kind === 'ability' ? { kind, ability: name as Extract<CheckAsk, { kind: 'ability' }>['ability'] } : name === THIEVES_TOOLS ? { kind: 'tool', tool: name } : { kind, skill: name };

const LOOKS = ['perception', 'investigation'];

/** What this map offers for the roll: what is hidden on it for a search, its traps for whoever disarms. */
export function purposesFor(check: CheckAsk, { areas, walls, map, hiders }: {
  areas: readonly MapArea[]; walls: readonly WallSegment[]; map: CampaignMap | null;
  /** The creatures known here to keep a Stealth total. */ hiders: ReadonlyArray<{ tokenId: string; name: string }>;
}): PurposeOption[] {
  const traps = areas.filter((a) => a.detectDc !== undefined && !a.disabled);
  const out: PurposeOption[] = [];
  if (check.kind === 'skill' && LOOKS.includes(check.skill)) {
    for (const a of traps) if (!playersHave(a)) out.push({ key: `trap:${a.id}`, label: trapName(a), group: 'Traps', purpose: { kind: 'trap', areaId: a.id }, dc: a.detectDc ?? null });
    if (map) {
      for (const { id, name } of trapDoors(walls, map)) {
        const door = walls.find((w) => w.id === id)!;
        if (isUnfoundDoor(door)) out.push({ key: `door:${id}`, label: name, group: 'Secret doors', purpose: { kind: 'secretDoor', mapId: map.id, wallId: id }, dc: door.findDc ?? null });
      }
    }
    if (check.skill === 'perception') {
      out.push({ key: 'hidden', label: 'Whoever hides', group: 'Hiding', purpose: { kind: 'hidden' } });
      for (const h of hiders) out.push({ key: `hidden:${h.tokenId}`, label: h.name, group: 'Hiding', purpose: { kind: 'hidden', tokenId: h.tokenId } });
    }
  }
  const arcana = check.kind === 'skill' && check.skill === 'arcana';
  if (arcana || (check.kind === 'tool' && check.tool === THIEVES_TOOLS)) {
    for (const a of traps) if (typeof a.disableDc === 'number' && (!arcana || a.magical)) out.push({ key: `disarm:${a.id}`, label: trapName(a), group: 'Disarm', purpose: { kind: 'disarm', areaId: a.id }, dc: a.disableDc });
  }
  return out;
}

/** What the other side of a contest most often rolls against this (SRD 5.1, Contests). */
const ANSWERED_BY: Record<string, string> = { stealth: 'perception', perception: 'stealth', sleightOfHand: 'perception', deception: 'insight', insight: 'deception', persuasion: 'insight', performance: 'insight', athletics: 'athletics', acrobatics: 'athletics' };
/** `skill:perception`, or `ability:str`: an ability check is answered by its own kind. */
export const answeredBy = (check: CheckAsk): string => (check.kind === 'ability' ? `ability:${check.ability}` : `skill:${(check.kind === 'skill' && ANSWERED_BY[check.skill]) || 'perception'}`);

/** In words, what each skill is rolled for: the same for every check of it, so that it gives nothing away. */
const USED: Record<string, string> = {
  acrobatics: 'to keep your balance or slip free', animalHandling: 'to calm or steer an animal', arcana: 'to recall or read magic', athletics: 'to climb, jump, swim or hold on',
  deception: 'to hide the truth', history: 'to recall the past', insight: 'to read what somebody means', intimidation: 'to put pressure on somebody', investigation: 'to search and draw conclusions',
  medicine: 'to treat or judge a wound', nature: 'to recall lands, plants and beasts', perception: 'to find what is hidden', performance: 'to hold an audience', persuasion: 'to win somebody over',
  religion: 'to recall gods, rites and the undead', sleightOfHand: 'to palm or take something unseen', stealth: 'to stay unseen and unheard', survival: 'to track, forage and find the way',
};
export const usedWords = ({ kind, skill, tool }: { kind: string; skill?: string; tool?: string }, label: (skill: string) => string): string | null =>
  kind === 'tool' && tool === THIEVES_TOOLS ? `${tool} to open a lock or disarm a trap.` : skill && USED[skill] ? `${label(skill)} ${USED[skill]}.` : null;

type Creature = CheckState['creatures'][number];

/**
 * What a creature's check came to. The server says it where it was asked with the purpose; where the DM took another DC than the trap's
 * or the door's (`held`, asked without one), it is read off the result here, as the server reads it. No DC: the DM judges, and what a
 * success offers stands ready.
 */
export function outcomeOf(c: Creature, held: CheckPurpose | undefined, { requestId, check }: Pick<CheckState, 'requestId' | 'check'>, areas: readonly MapArea[]): CheckOutcome | undefined {
  if (c.outcome || !held || !c.result || c.against) return c.outcome;
  const made = c.result.success !== false;
  switch (held.kind) {
    case 'trap': {
      const area = areas.find((a) => a.id === held.areaId);
      return made ? { kind: 'trap', found: true, areaId: held.areaId, mapId: '', name: area?.label ?? null } : { kind: 'trap', found: false };
    }
    case 'secretDoor': return made ? { kind: 'secretDoor', found: true, mapId: held.mapId, wallId: held.wallId } : { kind: 'secretDoor', found: false };
    case 'disarm': {
      const area = areas.find((a) => a.id === held.areaId);
      const dc = area?.disableDc;
      if (!area || typeof dc !== 'number' || !c.tokenId) return undefined;
      const total = made ? Math.max(c.result.total ?? dc, dc) : Math.min(c.result.total ?? dc - 1, dc - 1);
      return { kind: 'disarm', success: made, applied: area.disabled === true, areaId: area.id, disarm: { areaId: area.id, tokenId: c.tokenId, total, how: check.kind === 'tool' ? 'tools' : 'arcana', setsOff: held.setsOff === true, requestId } };
    }
    default: return undefined;
  }
}

/** What a result offers, each thing once, whoever found it. */
export type Finding =
  | { key: string; kind: 'trap'; areaId: string; name: string | null }
  | { key: string; kind: 'door'; mapId: string; wallId: string }
  | { key: string; kind: 'creature'; tokenId: string; name: string; stealth: number; light?: 'dim' | 'dark' | 'blocked' }
  | { key: string; kind: 'disarm'; outcome: Extract<CheckOutcome, { kind: 'disarm' }> };

export function findingsOf(outcomes: ReadonlyArray<CheckOutcome | undefined>): Finding[] {
  const found = new Map<string, Finding>();
  for (const o of outcomes) {
    if (o?.kind === 'trap' && o.found) found.set(o.areaId, { key: o.areaId, kind: 'trap', areaId: o.areaId, name: o.name });
    else if (o?.kind === 'secretDoor' && o.found) found.set(o.wallId, { key: o.wallId, kind: 'door', mapId: o.mapId, wallId: o.wallId });
    else if (o?.kind === 'disarm') found.set(o.areaId, { key: o.areaId, kind: 'disarm', outcome: o });
    else if (o?.kind === 'hidden') for (const { tokenId, name, stealth, light, found: seen } of o.creatures) if (seen) found.set(tokenId, { key: tokenId, kind: 'creature', tokenId, name, stealth, ...(light && { light }) });
  }
  return [...found.values()];
}
