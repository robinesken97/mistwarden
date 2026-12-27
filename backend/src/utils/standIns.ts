/**
 * Who plays a character: its owner, and the stand-in the DM has named while the owner is away. The one answer for the
 * character and for its token, asked wherever the server asks whose they are.
 *
 * Held in this process beside the sockets it is asked for (one process serves an instance), so every check stays a plain
 * comparison. The characters' rows are the source: services/standIn.ts fills it at start and after everything that
 * begins or ends a stand-in.
 */

export interface StandIn {
  characterId: string;
  campaignId: string;
  ownerId: string;
  userId: string;
  /** The session it was named for; null: until the DM takes it back. */
  sessionId: string | null;
}

type SheetOf = { id: string; userId: string };
type TokenOf = { controlledBy?: string | null; characterId?: string | null; summon?: { casterCharacterId?: string | null } | null };

const active = new Map<string, StandIn>();

/** The stand-in in force for a character. */
export const standInOf = (characterId: string | null | undefined): StandIn | undefined => (characterId ? active.get(characterId) : undefined);

/** Every stand-in in force in a campaign. */
export const standInsIn = (campaignId: string): StandIn[] => [...active.values()].filter((s) => s.campaignId === campaignId);

/** Forget them all, before every campaign's are read anew (services/standIn.ts loadStandIns). */
export const forgetStandIns = (): void => active.clear();

/** Replace what is held for a campaign (services/standIn.ts alone calls this). */
export function holdStandIns(campaignId: string, now: readonly StandIn[]): void {
  for (const s of standInsIn(campaignId)) active.delete(s.characterId);
  for (const s of now) active.set(s.characterId, s);
}

/** Whether this user plays the character: its owner or its stand-in. The GM is not asked here. */
export const playsSheet = (userId: string | null | undefined, sheet: SheetOf | null | undefined): boolean =>
  !!userId && !!sheet && (sheet.userId === userId || standInOf(sheet.id)?.userId === userId);

/** The characters this user plays, as a query's condition: their own and those they stand in for. */
export function playedBy(userId: string): { userId: string } | { OR: [{ userId: string }, { id: { in: string[] } }] } {
  const ids = [...active.values()].flatMap((s) => (s.userId === userId ? [s.characterId] : []));
  return ids.length ? { OR: [{ userId }, { id: { in: ids } }] } : { userId };
}

/** The users who play the character. */
export function sheetPlayers(sheet: SheetOf): string[] {
  const standIn = standInOf(sheet.id);
  return standIn ? [sheet.userId, standIn.userId] : [sheet.userId];
}

/**
 * Who stands in at this token: at the character's own and at what it has summoned, as long as the owner holds it. A
 * token handed to someone else (Dominate Person, the DM) is no more the stand-in's than the owner's.
 */
function standInAt(token: TokenOf): string | undefined {
  const standIn = standInOf(token.characterId ?? token.summon?.casterCharacterId);
  return standIn && token.controlledBy === standIn.ownerId ? standIn.userId : undefined;
}

/** Whether this user plays the token: it names them, or they stand in for the one it names. */
export const playsToken = (userId: string | null | undefined, token: TokenOf | null | undefined): boolean =>
  !!userId && !!token && (token.controlledBy === userId || standInAt(token) === userId);

/** The users who play the token; nobody where it is the DM's. */
export function tokenPlayers(token: TokenOf | null | undefined): string[] {
  if (!token?.controlledBy) return [];
  const standIn = standInAt(token);
  return standIn ? [token.controlledBy, standIn] : [token.controlledBy];
}
