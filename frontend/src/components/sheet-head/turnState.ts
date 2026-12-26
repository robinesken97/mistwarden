// Added for Mistwarden on 2026-12-22.
/** What the turn line and the shrunk head say about a turn. It only words what the owner counted. */

export type TurnSlotId = 'action' | 'bonus' | 'reaction' | 'movement';

export interface TurnCount {
  /** Actions, bonus actions or reactions left. */
  left: number;
  /** Takes the word's place: "1 attack" in the middle of an Attack action. */
  label?: string;
  /** Whole ones left beside what the label says: "+1". */
  extra?: number;
}

export interface Turn {
  action: TurnCount;
  bonus: TurnCount;
  reaction: TurnCount;
  /** Left out while the campaign counts no movement. `left` in feet, null for an unknown speed (`label`: "Moved 15 ft"). */
  movement?: { left: number; label?: string } | { left: null; label: string };
}

export interface TurnField {
  slot: TurnSlotId;
  word: string;
  /** " ft" of an unknown speed, left out in a narrow row (a bare "15 ft" would read as what is left); `said` keeps it. */
  tail?: string;
  /** None left: dimmed and struck. */
  used: boolean;
  badge?: string;
  /** For a screen reader. */
  said: string;
}

const NAME: Record<TurnSlotId, string> = { action: 'Action', bonus: 'Bonus action', reaction: 'Reaction', movement: 'Movement' };
const WORD = { action: 'Action', bonus: 'Bonus', reaction: 'Reaction' } as const;

export function turnFields({ action, bonus, reaction, movement }: Turn): TurnField[] {
  const fields: TurnField[] = (['action', 'bonus', 'reaction'] as const).map((slot) => {
    const { left, label, extra } = { action, bonus, reaction }[slot];
    const used = label === undefined && left === 0;
    const badge = extra ? `+${extra}` : label === undefined && left > 1 ? `${left}` : undefined;
    const state = used ? 'used' : label !== undefined ? `${label} left${extra ? `, and ${extra} more` : ''}` : `${left} left`;
    return { slot, word: label ?? WORD[slot], used, badge, said: `${NAME[slot]}: ${state}` };
  });
  if (movement) {
    const { left, label } = movement;
    const used = label === undefined && left === 0;
    const tail = left === null && label.endsWith(' ft') ? ' ft' : undefined;
    fields.push({
      slot: 'movement',
      word: label?.slice(0, label.length - (tail?.length ?? 0)) ?? `${left} ft`,
      tail,
      used,
      said: `${NAME.movement}: ${used ? 'used' : label ?? `${left} ft left`}`,
    });
  }
  return fields;
}

export const turnSlotName = (slot: TurnSlotId) => NAME[slot];

/** The movement field: the feet left of the turn's budget; without one (an unknown speed) the feet moved. */
export const turnMovement = (budget: number | null | undefined, moved: number): NonNullable<Turn['movement']> =>
  typeof budget === 'number' ? { left: Math.max(0, budget - moved) } : { left: null, label: `Moved ${moved} ft` };
