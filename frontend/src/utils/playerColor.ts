// Added for Mistwarden on 2026-09-22.
/**
 * Player colours.
 *
 * Every member of a campaign holds a colour of their own (the membership's
 * `color`, given on joining, changed under Members in Campaign settings). The
 * campaign context hands the members' colours here, so pings, new drawings
 * and the pointer read them by user id. A user with none, not a member any
 * more, gets one from a hash of their id, the same on every screen.
 */
import { PLAYER_COLORS } from './memberColors';

export { PLAYER_COLORS };

let memberColors = new Map<string, string>();

/** The colours of the campaign on screen; called by the campaign context as its members load or change. */
export function setMemberColors(memberships: ReadonlyArray<{ userId: string; color?: string | null }> = []): void {
  memberColors = new Map(memberships.flatMap((m) => (m.color ? [[m.userId, m.color] as const] : [])));
}

/**
 * FNV-1a over the id. Chosen because it is a few lines, has no dependency, and
 * spreads short similar strings (UUIDs sharing a prefix) well enough that two
 * ids rarely collide on the same hue.
 */
export function hash(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // >>> 0 keeps it unsigned; Math.imul can leave it negative.
  return h >>> 0;
}

/** The user's colour. */
export function playerColor(userId: string): string {
  return memberColors.get(userId) ?? PLAYER_COLORS[hash(userId || '?') % PLAYER_COLORS.length];
}
