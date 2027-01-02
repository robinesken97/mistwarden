// Added for Mistwarden on 2027-01-02.
/** What counts in the next fight, as the server tells the DM's pages (types/beforeFight.ts): the long rest that waits, who can stand watch, the travel pace, and every Stealth total kept. Filled by useCombatEventsSync; a player's stays empty. */

import { create } from 'zustand';
import type { RestNightEvent, StealthHidingEvent, TravelPaceEvent } from '@/types/beforeFight';

export interface BeforeFight extends RestNightEvent, TravelPaceEvent { hiding: StealthHidingEvent }
export const NOTHING_BEFORE: BeforeFight = { night: null, canWatch: [], pace: null, hiding: { mapId: null, hidden: [] } };
export const useBeforeFight = create<BeforeFight>(() => NOTHING_BEFORE);
