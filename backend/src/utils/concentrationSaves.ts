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
 * points calls `withConcentrationSave`. One that leaves 0 hit points owes none,
 * and takes off those still open.
 */

import { currentHpInPlay } from './characterHp';

/**
 * A save owed: its DC and the damage it came from. `hidden`: those two count hit points the players are not shown
 * (services/sheetHp.ts), so they are the GM's and the server's; everyone else is sent the entry without them.
 */
export interface PendingConcentrationSave {
  dc: number;
  damage: number;
  hidden?: true;
  /** Whoever dealt the damage gives this save disadvantage (model.ts `concentrationHinder`). */
  disadvantage?: true;
  /**
   * Rolled and failed where the campaign's rule leaves the end to somebody: what the save came to, null where it was rolled
   * in secret. No longer owed, but offered until the concentration ends or is kept. One the GM rolled in secret is in the
   * GM's copy of the sheet alone: that, and how, it was rolled is nobody else's to know.
   */
  total?: number | null;
  /** Rolled in secret by the sheet's own player, whose copy has the offer beside the GM's. */
  own?: true;
}

/** An offer of a save rolled in secret, in the GM's copy alone, or where its player rolled it (`own`) in theirs too. */
const unseenOffer = (save: Partial<PendingConcentrationSave> | null, plays: boolean): boolean => save?.total === null && !(plays && save.own === true);
/** Whether anybody but the GM may know of a save owed or offered. */
export const openSave = (save: unknown): boolean => !unseenOffer(save as Partial<PendingConcentrationSave> | null, true);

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
 * the change. Anything else comes back as it was. `hidden` marks the save,
 * `hindered` gives it disadvantage.
 */
export function withConcentrationSave<T>(stored: unknown, next: T, hidden = false, hindered = false): T {
  const before = standing(stored as SheetHp);
  const sheet = next as unknown as SheetHp;
  const after = standing(sheet);
  const held = sheet?.concentration;
  if (!before || !after || before.maximum !== after.maximum || !held || typeof held.spell !== 'string') return next;
  if (!(stored as SheetHp)?.concentration) return next;
  // At 0 hit points it is incapacitated and the concentration over (services/bindingConditions.ts): no save can hold it.
  if ((currentHpInPlay(sheet.hp) ?? 1) <= 0) return held.pendingSaves?.length ? { ...sheet, concentration: { ...held, pendingSaves: [] } } as unknown as T : next;
  const damage = before.total - after.total;
  if (damage <= 0) return next;
  const pendingSaves = [...(held.pendingSaves ?? []), { dc: concentrationSaveDc(damage), damage, ...(hidden && { hidden: true as const }), ...(hindered && { disadvantage: true as const }) }].slice(-MAX_PENDING_CONCENTRATION_SAVES);
  return { ...sheet, concentration: { ...held, pendingSaves } } as unknown as T;
}

/** `sheet` with its owed saves as `change` gives them back; as it was where it owes none. */
function withSaves<T>(sheet: T, change: (saves: Array<Partial<PendingConcentrationSave>>) => unknown[]): T {
  const held = (sheet as { concentration?: { pendingSaves?: unknown } | null } | null | undefined)?.concentration;
  return Array.isArray(held?.pendingSaves) ? { ...sheet, concentration: { ...held, pendingSaves: change(held.pendingSaves) } } : sheet;
}

/** A save as a player holds it: marked hidden, without its numbers. */
export const isNumberless = (save: Partial<PendingConcentrationSave> | null): boolean => save?.hidden === true && save.dc === undefined;

/** The sheet as anyone but the GM is sent it: a hidden save is owed, without its numbers, and one offered after a secret roll is not there. `plays`: the reader plays the character. */
export const sheetHidingSaves = <T>(sheet: T, plays = false): T => withSaves(sheet, (saves) => saves.filter((s) => !unseenOffer(s, plays)).map((s) => (s?.hidden ? { hidden: true, ...(s.total !== undefined && { total: s.total }), ...(s.own && { own: true }) } : s)));

/** The sheet at no table any more (a copy, a character leaving): the hidden saves were that table's GM's, and so was what came of a secret roll. */
export const sheetWithoutHiddenSaves = <T>(sheet: T): T => withSaves(sheet, (saves) => saves.filter((s) => !s?.hidden && openSave(s)));

type HeldSpell = { spell?: unknown; startedAt?: unknown; pendingSaves?: unknown };
const heldOn = (sheet: unknown): HeldSpell | null => (sheet as { concentration?: HeldSpell | null } | null | undefined)?.concentration ?? null;

/**
 * A sheet saved by who was sent it from sheetHidingSaves (`plays`: as the character's player): its hidden saves with the
 * stored numbers, and the offers it was not sent, while it concentrates on the same. The oldest are taken off first, so the
 * hidden ones are matched from the newest.
 */
export function sheetKeepingHiddenSaves<T>(incoming: T, stored: unknown, plays = true): T {
  const kept: unknown[] = [];
  const unseen: unknown[] = [];
  withSaves(stored, (saves) => { for (const s of saves) if (unseenOffer(s, plays)) unseen.push(s); else if (s?.hidden) kept.push(s); return saves; });
  const filled = withSaves(incoming, (saves) => {
    let at = kept.length - saves.filter(isNumberless).length;
    return saves.flatMap((s) => (isNumberless(s) ? kept[at++] ?? [] : s));
  });
  const [now, was] = [heldOn(filled), heldOn(stored)];
  if (unseen.length === 0 || !now || now.spell !== was?.spell || now.startedAt !== was?.startedAt) return filled;
  return { ...filled, concentration: { ...now, pendingSaves: [...unseen, ...(Array.isArray(now.pendingSaves) ? now.pendingSaves : [])] } };
}

/** Whether two concentrations are of one cast, or both none. */
export function sameConcentration(a: unknown, b: unknown): boolean {
  const [x, y] = [a, b] as Array<HeldSpell | null | undefined>;
  return !x || !y ? !x && !y : x.spell === y.spell && x.startedAt === y.startedAt;
}

/** `sheet` with its concentration ended, and the effects that hang on it gone (as the sheet's own End does). */
export function withoutConcentration<T>(sheet: T): T {
  const s = sheet as unknown as { concentration?: unknown; activeEffects?: Array<{ until?: unknown }> };
  const out: Record<string, unknown> = { ...s, concentration: null };
  if (Array.isArray(s.activeEffects)) out.activeEffects = s.activeEffects.filter((e) => e?.until !== 'concentration');
  return out as T;
}

/**
 * A concentration with its oldest save owed taken off, or `back` put in front again; null where there is none. A failed
 * one offered (`total`) is never rolled again; `keep` (the dismiss) answers it before any owed one. `'offer'`: the answer
 * was to an offer, so it takes no owed save (a second answer at once finds nothing). `knows`: the offers whoever answers was
 * sent; another is no answer's to take.
 */
export function saveTaken<C extends { pendingSaves?: PendingConcentrationSave[] }>(held: C, back?: PendingConcentrationSave, keep: boolean | 'offer' = false, knows: (save: PendingConcentrationSave) => boolean = () => true): { save: PendingConcentrationSave; held: C } | null {
  const saves = held.pendingSaves ?? [];
  if (back) return { save: back, held: { ...held, pendingSaves: [back, ...saves] } };
  const offered = keep ? saves.findIndex((s) => s.total !== undefined && knows(s)) : -1;
  const at = offered >= 0 || keep === 'offer' ? offered : saves.findIndex((s) => s.total === undefined);
  return at < 0 ? null : { save: saves[at], held: { ...held, pendingSaves: saves.filter((_, i) => i !== at) } };
}
