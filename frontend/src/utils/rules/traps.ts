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
  /** Feet it drops a creature. */
  fallFt?: number | null;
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
  if (trap.fallFt) return 'bludgeoning damage';
  const condition = trap.conditionAlways ?? trap.condition;
  if (condition) return condition;
  if (trap.magical || trap.storedSpellName || trap.spellId) return 'magic';
  if (trap.damage || trap.extraDamage) return 'damage';
  return trap.attack ? 'attack' : 'danger';
}

// ── How dangerous a trap is ──

export const TRAP_SEVERITIES = ['setback', 'dangerous', 'deadly'] as const;
export type TrapSeverity = (typeof TRAP_SEVERITIES)[number];

/** What the SRD suggests for a trap of one severity: its save DC and attack bonus, lowest and highest, and its damage. */
export interface TrapSuggestion { saveDc: readonly [number, number]; attackBonus: readonly [number, number]; damage: string }

/** "Trap Save DCs and Attack Bonuses" (SRD 5.1, Traps). */
const NUMBERS: Record<TrapSeverity, Omit<TrapSuggestion, 'damage'>> = {
  setback: { saveDc: [10, 11], attackBonus: [3, 5] },
  dangerous: { saveDc: [12, 15], attackBonus: [6, 8] },
  deadly: { saveDc: [16, 20], attackBonus: [9, 12] },
};

/** "Damage Severity by Level": from each character level on, for a setback, a dangerous and a deadly trap. */
const DAMAGE: ReadonlyArray<readonly [number, readonly [string, string, string]]> = [
  [17, ['10d10', '18d10', '24d10']], [11, ['4d10', '10d10', '18d10']], [5, ['2d10', '4d10', '10d10']], [1, ['1d10', '2d10', '4d10']],
];

/** What the SRD suggests for traps that characters of this level meet, by severity. Suggestions only: nothing holds a trap to them. */
export function trapSeverity(level: number): Record<TrapSeverity, TrapSuggestion> {
  const damage = (DAMAGE.find(([from]) => level >= from) ?? DAMAGE[DAMAGE.length - 1])[1];
  return { setback: { ...NUMBERS.setback, damage: damage[0] }, dangerous: { ...NUMBERS.dangerous, damage: damage[1] }, deadly: { ...NUMBERS.deadly, damage: damage[2] } };
}

/** How severe a trap's save DC or attack bonus is: below the table a setback, above it deadly. */
export function severityOf(what: 'saveDc' | 'attackBonus', value: number): TrapSeverity {
  return value >= NUMBERS.deadly[what][0] ? 'deadly' : value >= NUMBERS.dangerous[what][0] ? 'dangerous' : 'setback';
}

/** What Find Traps says, for the DM to read out: that a trap is there and each general nature once, with no count, distance or place. */
export function sensedLine(natures: readonly string[]): string {
  const each = [...new Set(natures)].sort();
  return each.length ? `You sense the presence of a trap: ${each.join(', ')}.` : 'You sense no trap.';
}
