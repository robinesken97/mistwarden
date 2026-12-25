// Added for Mistwarden on 2026-12-26.

/**
 * Traps found, disarmed and sensed (SRD 5.1, "Traps", "Detecting and Disabling a Trap"; the Find Traps spell). Pure: the
 * numbers come from the caller.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — it exists in
 *   backend/src/utils/rules/traps.ts
 *   frontend/src/utils/rules/traps.ts
 * byte for byte. backend/src/__tests__/keepInStep.test.ts compares the two.
 * ---------------------------------------------------------------------------
 */

/** How a creature sees the trap's square: in good light, in dim light, or not at all (darkness, fog). */
export type TrapLight = 'clear' | 'dim' | 'dark';

/** What decides whether a creature notices a trap in passing. */
export interface TrapWatcher {
  /** Its passive Wisdom (Perception), dim light counted; null where nothing gives one. */
  passive: number | null;
  light: TrapLight;
  /** Unconscious or petrified: it notices nothing. */
  unaware?: boolean;
}

/** Whether a total meets a DC: a tie does (SRD 5.1, Ability Checks). */
export const meetsDc = (total: number, dc: number): boolean => total >= dc;

/**
 * Whether a creature notices a trap in passing: its passive Perception against the DC to detect it, a tie noticing (hiding
 * is a contest, where a tie leaves things as they were). Null where that cannot be told: no passive, no DC, or a square it
 * does not see, which is the DM's to judge.
 */
export function noticesTrap({ passive, light, unaware }: TrapWatcher, detectDc: number | null): boolean | null {
  if (unaware) return false;
  if (passive === null || detectDc === null || light === 'dark') return null;
  return meetsDc(passive, detectDc);
}

/** The checks that work a trap out and disarm it, as short labels: Arcana for a magic trap only, against the same DC. */
export function trapChecks(magical: boolean | null | undefined): string[] {
  return ['Intelligence (Investigation) to work it out', "Dexterity with thieves' tools to disarm it", ...(magical ? ['Intelligence (Arcana) to work it out or disarm it'] : [])];
}

/** The fields of a trap its general nature is read from. */
export interface TrapNature {
  damage?: string | null;
  damageType?: string | null;
  extraDamage?: string | null;
  extraDamageType?: string | null;
  condition?: string | null;
  conditionAlways?: string | null;
  /** Its attack rolls, where it makes any. */
  attack?: unknown;
  magical?: boolean | null;
  storedSpellName?: string | null;
  spellId?: string | null;
}

/** The general nature of the danger a trap poses, as Find Traps tells it: its damage type, else its condition, else magic, else that it deals damage or attacks; "danger" where the trap says none. */
export function trapNature(trap: TrapNature): string {
  if (trap.damage && trap.damageType) return `${trap.damageType} damage`;
  if (trap.extraDamage && trap.extraDamageType) return `${trap.extraDamageType} damage`;
  const condition = trap.conditionAlways ?? trap.condition;
  if (condition) return condition;
  if (trap.magical || trap.storedSpellName || trap.spellId) return 'magic';
  if (trap.damage || trap.extraDamage) return 'damage';
  return trap.attack ? 'attack' : 'danger';
}

/** What Find Traps says, for the DM to read out: that a trap is there and each general nature once, with no count, distance or place. */
export function sensedLine(natures: readonly string[]): string {
  const each = [...new Set(natures)].sort();
  return each.length ? `You sense the presence of a trap: ${each.join(', ')}.` : 'You sense no trap.';
}
