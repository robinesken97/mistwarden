import type { DiceRolledEvent } from '@/types';

/** The two looks of the dice log's timeline: rounds only, or rounds with the turns inside them. */
export type TimelineMode = 'rounds' | 'turns';

/** A run of entries under one head: a round (with `turns` in the turn look), the end of a fight, or the rolls before any fight (no head). */
export interface TimelineGroup {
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
export type TurnRun = { turn: TurnHead | null; rolls: DiceRolledEvent[] };

/** Oldest-first rolls cut into groups by round: a round changes, or a roll with no round follows one that had. Heads come from the entries a viewer is shown, never from state, so a round or turn nobody here sees has none. */
export function timelineGroups(rolls: readonly DiceRolledEvent[]): TimelineGroup[] {
  const groups: TimelineGroup[] = [];
  let seenFight = false;
  for (const roll of rolls) {
    const round = typeof roll.round === 'number' ? roll.round : null;
    const last = groups[groups.length - 1];
    if (last && last.round === round) { last.rolls.push(roll); continue; }
    groups.push({ key: `g${groups.length}`, round, afterFight: round === null && seenFight, rolls: [roll] });
    if (round !== null) seenFight = true;
  }
  return groups;
}

/** A group's rolls as runs of one turn, in order. */
export function turnRuns(group: TimelineGroup): TurnRun[] {
  const runs: TurnRun[] = [];
  for (const roll of group.rolls) {
    const id = group.round !== null ? roll.turnId ?? null : null;
    const last = runs[runs.length - 1];
    if (last && (last.turn?.id ?? null) === id) { last.rolls.push(roll); continue; }
    runs.push({ turn: id ? { id, name: roll.turnName ?? 'Unknown creature', realName: roll.turnRealName ?? null } : null, rolls: [roll] });
  }
  return runs;
}

/** Whether an entry is the acting creature's own: in the turns look its name is the turn line's, so the entry's line 1 holds the time alone. */
export function isOwnTurn(roll: DiceRolledEvent): boolean {
  return !!roll.tokenId && roll.tokenId === roll.turnId;
}
