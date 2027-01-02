// Added for Mistwarden on 2027-01-02.
/** What the strips and cards before a fight say, worked out from the server's events (types/beforeFight.ts, types/encounters.ts). */

import type { NightView, TravelPaceEvent } from '@/types/beforeFight';
import type { EncounterNearEvent } from '@/types/encounters';
import { listed } from '@/utils/listed';
import { durationWords } from '@/utils/rules/tableRules';

/** "2 hours and 10 minutes". */
export const clock = (minutes: number): string => {
  const [hours, rest] = [Math.floor(minutes / 60) * 60, Math.round(minutes % 60)];
  return [hours > 0 && durationWords(hours), (rest > 0 || hours === 0) && durationWords(rest)].filter(Boolean).join(' and ');
};

const more = (word: string) => (/lf$/.test(word) ? word.replace(/f$/, 'ves') : /[^aeiou]y$/.test(word) ? word.replace(/y$/, 'ies') : /man$/.test(word) ? word.replace(/man$/, 'men') : /(s|x|ch|sh)$/.test(word) ? `${word}es` : `${word}s`);

/** Several creatures in a few words: "3 goblins" where all are called "Goblin" with a number behind it, else "3 creatures". */
export function counted(names: readonly string[]): string {
  if (names.length === 1) return names[0];
  const kinds = new Set(names.map((name) => name.replace(/ #?\d+$/, '').toLowerCase()));
  return `${names.length} ${kinds.size === 1 ? more([...kinds][0]) : 'creatures'}`;
}

/** Who is near and how far: of several groups the nearest counts. */
export function nearWords({ groups }: Pick<EncounterNearEvent, 'groups'>): { who: string; rest: string } {
  const names = groups.flatMap((g) => g.creatures.map((c) => c.name));
  const ft = Math.min(...groups.map((g) => g.nearestFt));
  return { who: counted(names), rest: `${names.length === 1 ? 'is' : 'are'} near, ${groups.length > 1 ? 'the nearest ' : ''}about ${ft} ft away.` };
}

type Pace = NonNullable<TravelPaceEvent['pace']>;
/** SRD 5.1, Travel Pace: "Fast pace, passive Perception -5", "Slow pace, the party can sneak". */
export const paceWords = ({ pace, passivePerceptionModifier: mod, canUseStealth }: Pace): string =>
  `${pace[0].toUpperCase()}${pace.slice(1)} pace, ${mod ? `passive Perception ${mod < 0 ? '-' : '+'}${Math.abs(mod)}` : canUseStealth ? 'the party can sneak' : 'too fast to sneak'}`;
/** Why nobody of the party can sneak now; undefined where they can. */
export const tooFast = (pace: Pace | null): string | undefined => (pace && !pace.canUseStealth ? `At a ${pace.pace} pace nobody can sneak. Clear the pace at the top of the map first.` : undefined);

const names = (those: NightView['awake']) => listed(those.map((c) => c.name));
/** Who is awake and who sleeps, the fullest first. */
export function nightNotes({ awake, asleep, restMinutes, restedMinutes }: NightView): string[] {
  const left = `${clock(restMinutes - restedMinutes)} of rest are left.`;
  if (asleep.length === 0) return [`Everyone is awake. ${left}`];
  const who = awake.length === 0 ? 'Everyone is asleep.' : `${names(awake)} ${awake.length === 1 ? 'is' : 'are'} awake, ${names(asleep)} ${asleep.length === 1 ? 'is' : 'are'} asleep.`;
  return [`${who} ${left}`, who, `${awake.length} awake, ${asleep.length} asleep.`];
}

/** What came of a rest that passed or went on, as a toast says it. */
export const restWords = ({ night, offered }: { night?: NightView; offered?: number }, said = 'The long rest is over.'): string =>
  night ? `An encounter breaks the night after ${clock(night.restedMinutes)}. The chat says which.` : `${said}${offered ? ` ${offered} ${offered === 1 ? 'character has' : 'characters have'} a rest card.` : ''}`;
