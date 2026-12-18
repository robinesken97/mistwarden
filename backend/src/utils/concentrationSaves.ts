// Added for Mistwarden on 2026-12-12.
/**
 * Concentration saves owed (SRD 5.1, "Concentration"): a creature that takes
 * damage while concentrating makes a Constitution save, DC 10 or half the
 * damage, whichever is higher; one save for each source of damage.
 *
 * The server notes each one on the 5E sheet (`concentration.pendingSaves`),
 * whoever dealt the damage and wherever (the roster, the sheet's own panel, a
 * GM's edit, the MCP), so the prompt is worked out from the sheet and shows
 * on the table, the play page and the sheet until it is rolled
 * (`concentration.roll`) or dismissed. Every path that lowers a sheet's hit
 * points calls `withConcentrationSave`.
 */

/** A save owed: its DC and the damage it came from. */
export interface PendingConcentrationSave {
  dc: number;
  damage: number;
}

/** The most saves a sheet keeps owed; past it the oldest go. */
export const MAX_PENDING_CONCENTRATION_SAVES = 10;

export const concentrationSaveDc = (damage: number): number => Math.max(10, Math.floor(damage / 2));

interface SheetHp {
  hp?: { current?: unknown; maximum?: unknown; temporary?: unknown };
  concentration?: { spell?: unknown; pendingSaves?: PendingConcentrationSave[] } | null;
}

const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Hit points and temporary hit points together, or null without a maximum. */
function standing(sheet: SheetHp | null | undefined): { total: number; maximum: number } | null {
  const maximum = num(sheet?.hp?.maximum);
  if (maximum === null) return null;
  // A form's hit points (services/transform.ts) are on top of the character's own: damage to them is damage too.
  const form = Math.max(0, num((sheet?.hp as { form?: { current?: unknown } } | undefined)?.form?.current) ?? 0);
  return { total: (num(sheet?.hp?.current) ?? maximum) + Math.max(0, num(sheet?.hp?.temporary) ?? 0) + form, maximum };
}

/**
 * `next` with a save owed added when it concentrates and its hit points
 * (temporary ones included) fell from `stored`'s. A lowered maximum is no
 * damage, and a sheet that only now starts concentrating owes nothing for
 * the change. Anything else comes back as it was.
 */
export function withConcentrationSave<T>(stored: unknown, next: T): T {
  const before = standing(stored as SheetHp);
  const sheet = next as unknown as SheetHp;
  const after = standing(sheet);
  const held = sheet?.concentration;
  if (!before || !after || before.maximum !== after.maximum || !held || typeof held.spell !== 'string') return next;
  if (!(stored as SheetHp)?.concentration) return next;
  const damage = before.total - after.total;
  if (damage <= 0) return next;
  const pendingSaves = [...(held.pendingSaves ?? []), { dc: concentrationSaveDc(damage), damage }].slice(-MAX_PENDING_CONCENTRATION_SAVES);
  return { ...sheet, concentration: { ...held, pendingSaves } } as unknown as T;
}

/** `sheet` with its concentration ended, and the effects that hang on it gone (as the sheet's own End does). */
export function withoutConcentration<T>(sheet: T): T {
  const s = sheet as unknown as { concentration?: unknown; activeEffects?: Array<{ until?: unknown }> };
  const out: Record<string, unknown> = { ...s, concentration: null };
  if (Array.isArray(s.activeEffects)) out.activeEffects = s.activeEffects.filter((e) => e?.until !== 'concentration');
  return out as T;
}
