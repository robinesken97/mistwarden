/**
 * Who plays a character: its owner, and the stand-in the DM has named while the owner is away. The one answer for the
 * character and for its token, asked wherever a page asks whose they are; the twin of the server's (backend
 * utils/standIns.ts), which has the last word on what it accepts.
 *
 * Filled by every campaign that is read (services/campaign.service.ts) and by the table's `roster.updated`
 * (useCombatEventsSync), so the checks stay plain comparisons. A component that must follow a change by itself reads the
 * store with `useStandIns`.
 */

import { create } from 'zustand';
import type { Campaign, CampaignMembership, Character, StandInView, Token } from '@/types';

interface StandIn extends StandInView { ownerId: string }

/** `roster.updated` with the action `character.standIn` (backend services/standIn.ts). */
export interface StandInChanged { action?: string; characterId?: string; userId?: string; standIn?: StandInView | null }

interface StandIns {
  /** Those in force, by character. */
  held: Readonly<Record<string, StandIn>>;
  /** Counts what began, changed or ended for the viewer: the open cards are asked for again on each. */
  changes: number;
  /** The same by character, for a page that shows one of them. */
  changesOf: Readonly<Record<string, number>>;
}

export const useStandIns = create<StandIns>(() => ({ held: {}, changes: 0, changesOf: {} }));

function hold(changes: Iterable<[characterId: string, standIn: StandIn | null]>): void {
  useStandIns.setState((s) => {
    const held = { ...s.held };
    for (const [id, standIn] of changes) {
      if (standIn) held[id] = standIn;
      else delete held[id];
    }
    return { held };
  });
}

/** What a campaign that was just read says of its characters. */
export const holdStandIns = (campaign: Pick<Campaign, 'characters'>): void =>
  hold((campaign.characters ?? []).map((c) => [c.id, c.standIn ? { ...c.standIn, ownerId: c.userId } : null]));

/** The table's word that a stand-in began, changed or ended; anything else it says of the roster is passed over. */
export function heardStandIn(data: StandInChanged | undefined, viewerId: string | undefined): void {
  const { action, characterId, userId: ownerId, standIn } = data ?? {};
  if (action !== 'character.standIn' || !characterId || !ownerId) return;
  const before = standInOf(characterId);
  hold([[characterId, standIn ? { ...standIn, ownerId } : null]]);
  if (viewerId && (before?.userId === viewerId || standIn?.userId === viewerId)) {
    useStandIns.setState((s) => ({ changes: s.changes + 1, changesOf: { ...s.changesOf, [characterId]: (s.changesOf[characterId] ?? 0) + 1 } }));
  }
}

/** The stand-in in force for a character. */
export const standInOf = (characterId: string | null | undefined): StandIn | undefined => (characterId ? useStandIns.getState().held[characterId] : undefined);

/** Whether this user stands in for the character's owner: they play it, and what is its owner's alone is not theirs. */
export const standsInFor = (userId: string | null | undefined, characterId: string | null | undefined): boolean => !!userId && standInOf(characterId)?.userId === userId;

/** The sheet head's line: to the stand-in whose character it is, to the owner and the GM who plays it. Undefined where nobody stands in, or the member is not known here. */
export function standInNote(sheet: Pick<Character, 'id' | 'userId' | 'name'>, viewerId: string | undefined, members: ReadonlyArray<CampaignMembership> | undefined): string | undefined {
  const standIn = standInOf(sheet.id);
  const mine = standIn?.userId === viewerId;
  const name = standIn && members?.find((m) => m.userId === (mine ? sheet.userId : standIn.userId))?.user?.displayName;
  if (!name) return undefined;
  const session = standIn.until === 'session';
  return mine ? `You stand in for ${name}${session ? ', for this session' : ''}.` : `${name} plays ${sheet.name}${session ? ' for this session' : ''}.`;
}

/** Whether this user plays the character: its owner or its stand-in. The GM is not asked here. */
export const playsSheet = (userId: string | null | undefined, sheet: Pick<Character, 'id' | 'userId'> | null | undefined): boolean =>
  !!userId && !!sheet && (sheet.userId === userId || standsInFor(userId, sheet.id));

/**
 * Whether this user plays the token: it names them, or they stand in for the one it names, at the character's own token
 * and at what it has summoned. A token handed to someone else (Dominate Person, the DM) is no more the stand-in's than
 * the owner's. A summoned creature comes to its players alone with `summon`, and without the caster (utils/tokenMask.ts).
 */
export function playsToken(userId: string | null | undefined, token: (Partial<Pick<Token, 'controlledBy' | 'characterId'>> & { summon?: { casterCharacterId?: string | null } | null }) | null | undefined): boolean {
  if (!userId || !token?.controlledBy) return false;
  if (token.controlledBy === userId) return true;
  const theirs = (standIn: StandIn | undefined) => standIn?.userId === userId && standIn.ownerId === token.controlledBy;
  const characterId = token.characterId ?? token.summon?.casterCharacterId;
  if (characterId) return theirs(standInOf(characterId));
  return !!token.summon && Object.values(useStandIns.getState().held).some(theirs);
}
