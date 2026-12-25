// Added for Mistwarden on 2026-12-25.
/**
 * Material components at a cast the server resolves (`combat.request` with a spell): the campaign's `materialComponents`
 * rule says which are asked for (utils/rules/effects/castMaterials.ts), its `effects` automation what a missing one does:
 *
 * - `auto`: the cast is refused, with the reason.
 * - `suggest`: it is refused with `anyway: true`, and goes on when the request says `anyway`.
 * - `manual`: it goes on, and the answer's `warning` says what is missing or what the spell uses up.
 *
 * The GM may pass it in every mode (`anyway`). A consumed material is taken from the sheet in the step that stores the
 * event, under the sheet's lock, and given back where the attack or the healing could then not be rolled, as the turn is;
 * in `manual` nothing is taken. The answer goes to the asker alone and names the spell's
 * text, never an item. A creature without a 5E sheet is not asked, nor a cast from an item or a scroll (SRD 5.1, Magic Items).
 */

import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { sheetAsRead } from '../legacy/sheetConversion';
import { castMaterials, withoutMaterials, type MaterialRow } from '../utils/rules/effects/castMaterials';
import { sheetSpellsNamed } from '../utils/rules/spellAbility';
import { tableRulesOf } from '../utils/rules/tableRules';
import type { CastFrom } from '../validators/combatEvent';
import { NotPaid } from './featureSave';

export interface CastComponentsAsk {
  sheet: { id: string; data: unknown };
  spell: { id?: string; name: string };
  row: MaterialRow | null;
  rules: unknown;
  effects: 'auto' | 'suggest' | 'manual';
  gm: boolean;
  anyway: boolean;
  castFrom?: CastFrom;
}

export type CastComponents =
  | { ok: false; error: string; anyway?: true }
  /** `pay` takes the consumed material, `giveBack` puts back what it took; absent where nothing is to be taken. */
  | { ok: true; warning?: string; pay?: (tx: Prisma.TransactionClient) => Promise<Character | null>; giveBack?: () => Promise<Character | null> };

interface Row { name?: string; value?: number; quantity?: number }
const rowsOf = (sheet: { inventory?: unknown }): Row[] => (Array.isArray(sheet.inventory) ? (sheet.inventory as Row[]) : []);

export function castComponents({ sheet, spell, row, rules, effects, gm, anyway, castFrom }: CastComponentsAsk): CastComponents {
  const mode = tableRulesOf(rules).materialComponents;
  if (mode === 'off' || castFrom === 'item' || castFrom === 'scroll') return { ok: true };
  const read = (data: unknown) => castMaterials(data, sheetSpellsNamed(data, spell)[0] ?? { name: spell.name }, row, mode);
  const { missing, takes } = read(sheet.data);
  if (effects === 'manual') return { ok: true, ...(missing ? { warning: missing } : takes.length > 0 && { warning: `${spell.name} uses up its material component: take it off the sheet` }) };
  if (missing) {
    if (anyway && (gm || effects === 'suggest')) return { ok: true, warning: missing };
    return { ok: false, error: missing, ...((gm || effects === 'suggest') && { anyway: true as const }) };
  }
  if (takes.length === 0) return { ok: true };
  const locked = async (tx: Prisma.TransactionClient): Promise<{ inventory?: unknown }> => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${sheet.id} FOR UPDATE`;
    const fresh = await tx.character.findUniqueOrThrow({ where: { id: sheet.id } });
    return sheetAsRead(fresh.gameSystem, fresh.data) as object;
  };
  const save = (tx: Prisma.TransactionClient, data: object) => tx.character.update({ where: { id: sheet.id }, data: { data: toJson(data) } });
  let taken: Array<{ row: Row; count: number }> = [];
  return { ok: true, pay: async (tx) => {
    const now = await locked(tx);
    // Read again under the lock: another cast may have used it up meanwhile.
    const still = read(now);
    if (still.missing) throw new NotPaid(still.missing);
    if (still.takes.length === 0) return null;
    taken = still.takes.map(({ index, count }) => ({ row: rowsOf(now)[index], count }));
    return save(tx, withoutMaterials(now, still.takes));
  }, giveBack: () => prisma.$transaction(async (tx) => {
    if (taken.length === 0) return null;
    const now = await locked(tx);
    // Onto the same item where the sheet still has it, else as a row at the end, where no attack's place moves.
    const inventory = taken.reduce<Row[]>((rows, { row, count }) => {
      const at = rows.findIndex((r) => r.name === row.name && r.value === row.value);
      return at === -1 ? [...rows, { ...row, quantity: count }] : rows.map((r, i) => (i === at ? { ...r, quantity: (r.quantity ?? 1) + count } : r));
    }, rowsOf(now));
    return save(tx, { ...now, inventory });
  }) };
}
