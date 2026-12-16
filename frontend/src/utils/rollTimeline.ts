import type { DiceRolledEvent } from '@/types';

/** The looks of the dice log's timeline: rounds only, or rounds with the turns inside them ('turns2': the turn header without its lower hairline, more air above it). */
export type TimelineMode = 'rounds' | 'turns' | 'turns2';

/** A run of entries under one head: a round (with `turns` in the turn look), the end of a fight, or the rolls before any fight (no head). */
export interface TimelineGroup {
  /** What the section is called to React: the round's number, or where the rolls outside a fight stand (before the first round, after round N). Not the position, so the oldest rolls dropping off the list leaves the others mounted. */
  key: string;
  /** The round's number; null for the rolls outside a fight. */
  round: number | null;
  /** The rolls after a fight: their head says the fight ended. */
  afterFight: boolean;
  /** Oldest first, in order. */
  rolls: DiceRolledEvent[];
}

/** One turn's name, as the turn line shows it. */
export interface TurnHead { id: string; name: string; realName: string | null }

/** The entries of one group with the turn line that opens each run of one turn (turns look; a roll with no turn opens none). */
export type TurnRun = { key: string; turn: TurnHead | null; rolls: DiceRolledEvent[] };

/** `key`, or `key` with the roll's id behind it where an earlier one in the list has it already (a second fight starts at round 1 again). */
function unique(seen: Set<string>, key: string, roll: DiceRolledEvent, index: number): string {
  const free = seen.has(key) ? `${key}-${roll.id ?? index}` : key;
  seen.add(free);
  return free;
}

/** Oldest-first rolls cut into groups by round: a round changes, or a roll with no round follows one that had. Heads come from the entries a viewer is shown, never from state, so a round or turn nobody here sees has none. */
export function timelineGroups(rolls: readonly DiceRolledEvent[]): TimelineGroup[] {
  const groups: TimelineGroup[] = [];
  const seen = new Set<string>();
  let seenFight = false;
  let lastRound = 0;
  for (const roll of rolls) {
    const round = typeof roll.round === 'number' ? roll.round : null;
    const last = groups[groups.length - 1];
    if (last && last.round === round) { last.rolls.push(roll); continue; }
    groups.push({ key: unique(seen, round !== null ? `r${round}` : seenFight ? `after-r${lastRound}` : 'before', roll, groups.length), round, afterFight: round === null && seenFight, rolls: [roll] });
    if (round !== null) { seenFight = true; lastRound = round; }
  }
  return groups;
}

/** A group's rolls as runs of one turn, in order. */
export function turnRuns(group: TimelineGroup): TurnRun[] {
  const runs: TurnRun[] = [];
  const seen = new Set<string>();
  for (const roll of group.rolls) {
    const id = group.round !== null ? roll.turnId ?? null : null;
    const last = runs[runs.length - 1];
    if (last && (last.turn?.id ?? null) === id) { last.rolls.push(roll); continue; }
    runs.push({ key: unique(seen, id ?? 'free', roll, runs.length), turn: id ? { id, name: roll.turnName ?? 'Unknown creature', realName: roll.turnRealName ?? null } : null, rolls: [roll] });
  }
  return runs;
}

/** Whether an entry is the acting creature's own: in the turns look its name and time are the turn line's, so the entry starts with its kind and label. */
export function isOwnTurn(roll: DiceRolledEvent): boolean {
  return !!roll.tokenId && roll.tokenId === roll.turnId;
}
