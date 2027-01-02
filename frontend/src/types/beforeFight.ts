// Added for Mistwarden on 2027-01-02.
/**
 * What happened before a fight and counts in it, as the server sends and answers it (backend services/nightWatch.ts and services/travelPace.ts; the
 * rules in backend/docs/WEBSOCKET_DOCUMENTATION.md, "The night watch" and "The travel pace"). `rest.night` and `travel.pace` are the DM's alone.
 */

import type { TravelPace } from '../utils/rules/worldRules';
import type { EncounterStartEvent } from './encounters';

type Refused = { ok: false; error: string };
interface Named { characterId: string; name: string }

/** A long rest an encounter broke off. */
export interface NightView {
  restMinutes: number;
  restedMinutes: number;
  /** Minutes of fights and of time let pass since. At 60 the rest is over. */
  brokenMinutes: number;
  awake: Named[];
  asleep: Named[];
  /** What broke it: the row the table rolled, and the creatures it brings where it names any. Missing in a night kept by an older server. */
  by?: { text: string; creatures?: Array<{ count: number; name: string }> };
  /** A fight has come since. */
  fought?: true;
}
/** `POST …/travel/night`: what broke the rest stands beside the party now, hidden; `start` is what `encounter.start` takes for that fight. */
export interface NightFight { start: EncounterStartEvent; met: Array<{ tokenId: string; name: string }> }
/** `rest.night`: `night` null where no rest waits. `canWatch`: whom a `watch` may name now; `hidden`: the players are not sent its token. */
export interface RestNightEvent { night: NightView | null; canWatch: Array<Named & { hidden?: true }> }

/** `time.pass` for a night with a watch: character ids in turns of equal length, `[]` where everybody sleeps. `anyway` as for any long rest. */
export interface WatchedRestEvent { rest: 'long'; watch: string[][]; anyway?: true }
/** `time.pass` for the rest that waits; `watch` changes its turns. */
export interface ResumedRestEvent { rest: 'long'; resume: true; watch?: string[][] }
/** `night`: broken off, and no card was offered. `offered`: the rest was finished. `anyway`: ask once more. */
export type WatchedRestAck = { ok: true; ended: number; night?: NightView; offered?: number } | (Refused & { anyway?: true });

/** `rest.wake`: one sleeper, or for the DM without a name all. `tokenId`: the creature beside it that does it with its action; a player always names one. `end`: the DM ends the night, whoever has not rested enough has no long rest. */
export type RestWakeEvent = { characterId?: string; tokenId?: string } | { end: true }
export type RestWakeAck = { ok: true; woken: string[]; warning?: string } | Refused;

/** `travel.pace`: null once none counts. */
export interface TravelPaceEvent { pace: { pace: TravelPace; passivePerceptionModifier: number; canUseStealth: boolean } | null }
/** `travel.pace.clear`, sent with `{}`; `cleared` false: none was kept. */
export type TravelPaceClearAck = { ok: true; cleared: boolean } | Refused;

/** `stealth.hiding`: every Stealth total kept on the map the table is on, whoever rolled it. The DM's alone. */
export interface StealthHidingEvent { mapId: string | null; hidden: Array<{ tokenId: string; total: number }> }
/** `stealth.roll.group`: a roll for each, and who could not be rolled for. */
export type StealthRollGroupAck = { ok: true; rolls: Array<{ tokenId: string; total: number; rollId: string }>; failed: Array<{ tokenId: string; error: string }> } | Refused;
