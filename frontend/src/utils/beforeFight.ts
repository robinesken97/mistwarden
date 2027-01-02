// Added for Mistwarden on 2027-01-02.
/** What the strips and cards before a fight say, worked out from the server's events (types/beforeFight.ts, types/encounters.ts). */

import type { NightView, TravelPaceEvent } from '@/types/beforeFight';
import type { EncounterNearEvent } from '@/types/encounters';
import { aOrAn } from '@/utils/format';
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

/** What broke the rest, as the end of a sentence: "by 3 Wolves", "by a Wolf and 2 Goblins", or the table's row where it is a number of something ("by 2 wolves"); any other row may be a whole sentence. */
function brokenBy(by: NonNullable<NightView['by']>): string {
  if (by.creatures?.length) return listed(by.creatures.map(({ count, name }) => (count === 1 ? `${aOrAn(name)} ${name}` : `${count} ${more(name)}`)));
  const text = by.text.trim().replace(/\.$/, '');
  return /^\d+ [\p{L}-]+$/u.test(text) ? text : 'an encounter';
}
/** "The long rest is broken by 3 Wolves after 2 hours." `short`: without the time. */
export const brokenWords = ({ by, restedMinutes }: Pick<NightView, 'by' | 'restedMinutes'>, short = false): string =>
  `The long rest is broken${by ? ` by ${brokenBy(by)}` : ''}${short ? '' : restedMinutes > 0 ? ` after ${clock(restedMinutes)}` : ' in its first minute'}.`;
/** What becomes of it. */
export const NIGHT_GOES_ON = 'Less than an hour of combat or travel: go on resting. An hour or more: the rest starts over.';

const names = (those: NightView['awake']) => listed(those.map((c) => c.name));
/** Who is awake and who sleeps, the fullest first; how much of the rest is to go stands in each. */
export function nightNotes({ awake, asleep, restMinutes, restedMinutes }: NightView): string[] {
  const left = `${clock(restMinutes - restedMinutes)} of rest to go.`;
  if (asleep.length === 0) return [`Everyone is awake. ${left}`];
  const who = awake.length === 0 ? 'Everyone is asleep.' : `${names(awake)} ${awake.length === 1 ? 'is' : 'are'} awake, ${names(asleep)} ${asleep.length === 1 ? 'is' : 'are'} asleep.`;
  return [`${who} ${left}`, `${awake.length} awake, ${asleep.length} asleep. ${left}`, left];
}

/** What came of a rest that passed or went on, as a toast says it. Nothing for a broken night: the strip and the chat say that. */
export const restWords = ({ night, offered }: { night?: NightView; offered?: number }, said = 'The long rest is over.'): string | undefined =>
  (night ? undefined : `${said}${offered ? ` ${offered} ${offered === 1 ? 'character has' : 'characters have'} a rest card.` : ''}`);
