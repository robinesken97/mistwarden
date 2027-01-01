// Added for Mistwarden on 2027-01-01.
/**
 * The campaign invitation link this tab was opened with.
 *
 * The link carries its token behind the `#` of /join, which a browser sends to
 * no server and in no referrer. The page takes it out of the address bar at
 * once and keeps it for this tab alone, so a reload, the two-factor step or a
 * password change on the way still ends in the campaign.
 */

export const JOIN_PATH = '/join';

const KEY = 'mistwarden.invite-link';

export interface HeldInvite {
  token: string;
  /** Sign in or Create account was pressed here: join without asking again. */
  joining: boolean;
}

/** Kept here too, for a browser that refuses the tab's storage. */
let held: HeldInvite | null = null;

/** The token in an address's `#` part, or null for anything else there. */
export function inviteTokenIn(hash: string): string | null {
  return /^#([\w-]{20,200})$/.exec(hash)?.[1] ?? null;
}

export function holdInvite(invite: HeldInvite): void {
  held = invite;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(invite));
  } catch {
    // Kept in memory.
  }
}

export function heldInvite(): HeldInvite | null {
  try {
    const stored = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<HeldInvite> | null;
    if (typeof stored?.token === 'string') return { token: stored.token, joining: stored.joining === true };
  } catch {
    // Kept in memory.
  }
  return held;
}

export function forgetInvite(): void {
  held = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was kept there.
  }
}

const WAITING_KEY = 'mistwarden.invite-waiting';

/**
 * That an account was made here through a link and waits for approval, for a
 * reload of the page that says so: the campaign's name, no token, no address.
 */
export function rememberWaiting(campaignName: string): void {
  try {
    sessionStorage.setItem(WAITING_KEY, campaignName);
  } catch {
    // The page says it until it is reloaded.
  }
}

/** The campaign an account made in this tab waits for, or null. */
export function waitingFor(): string | null {
  try {
    return sessionStorage.getItem(WAITING_KEY);
  } catch {
    return null;
  }
}

export function forgetWaiting(): void {
  try {
    sessionStorage.removeItem(WAITING_KEY);
  } catch {
    // Nothing was kept there.
  }
}
