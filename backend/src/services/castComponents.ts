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
 *
 * Verbal components (SRD 5.1, Components: "a character who is gagged or in an area of silence ... can't cast a spell with a
 * verbal component"), of every creature: voiceOf reads whether it can speak, spokenProblem what that does to the cast.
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
import { heldEffectsOn } from '../utils/sheetConditions';
import { areaHitFor, areaHitsToken, areaPath, type AreaFrame } from '../utils/areaGeometry';
import type { Token } from '../websocket/shared';
import { entriesOf } from '../utils/creatureActions';
import { areaSentTo, followSentTo, followSight } from './mapAreas';
import { areaSpellName } from './areaConditions';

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

// ── Verbal components ──

/** What marks a creature that cannot speak: a condition typed on its token, or an effect on it, of one of these names. */
const VOICELESS = new Set(['silence', 'silenced', 'gagged', 'mute', 'muted', 'unable to speak', 'cannot speak', "can't speak"]);
const isVoiceless = (name: unknown): boolean => typeof name === 'string' && VOICELESS.has(name.trim().toLowerCase().replace(/[‘’ʼ]/g, "'"));

/** Whether a component line ("V, S, M (a feather)") names a verbal one: the letters stand before the parentheses. */
export const isVerbal = (components: unknown): boolean => typeof components === 'string' && /\bV\b/.test(components.split('(')[0]);

/** Whether a stat block's Spellcasting trait gives it this spell "requiring no components": it needs no voice then. */
export function castsWithoutComponents(statBlock: unknown, spell: string): boolean {
  const name = new RegExp(`(?<![a-z])${spell.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`, 'i');
  return entriesOf(statBlock, 'traits').some((t) => /^(?:innate\s+)?spellcasting\b/i.test(t.name.trim()) && /\brequir(?:ing|es) no components\b/i.test(t.description) && name.test(t.description));
}

/** Whether a creature is kept from speaking: `shown` by something its players are sent, `kept` by something only the DM knows of. */
export interface Voice { shown: boolean; kept: boolean }

/** Read from the token's conditions, the effects on the creature, those its sheet keeps, and the areas of Silence it stands in. `reader`: the player whose answer it is; an area that follows a token they are not sent is one they do not know of. */
export async function voiceOf(campaignId: string, mapId: string, token: Token, sheet: unknown, frame: AreaFrame, reader: string | null): Promise<Voice> {
  const [held, areas] = await Promise.all([
    heldEffectsOn(prisma, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id }),
    prisma.mapArea.findMany({ where: { mapId, kind: 'area' } }),
  ]);
  const hidden = new Set((token.hiddenConditions ?? []).map((c) => c.trim().toLowerCase()));
  const by: boolean[] = [
    ...(token.conditions ?? []).filter(isVoiceless).map((c) => !hidden.has(c.trim().toLowerCase())),
    ...held.filter(({ effect }) => !effect.off && isVoiceless(effect.name)).map((h) => !h.hidden),
  ];
  const own = (sheet as { activeEffects?: unknown } | null)?.activeEffects;
  if (Array.isArray(own) && own.some((e) => isVoiceless((e as { name?: unknown } | null)?.name))) by.push(true);
  for (const area of areas) {
    if (!areaHitsToken(areaPath(area, frame).outline, frame, token, areaHitFor(area, frame)) || !isVoiceless(await areaSpellName(prisma, area))) continue;
    const sight = reader ? await followSight(campaignId, [area], { userId: reader, role: 'PLAYER' }) : null;
    by.push(areaSentTo('PLAYER', area) && (!reader || followSentTo('PLAYER', reader, area, sight)));
  }
  return { shown: by.includes(true), kept: by.includes(false) };
}

/**
 * What a verbal component does to the cast of a creature that cannot speak, by the `effects` automation: a player is refused
 * in `auto` and warned in `suggest`, the DM is warned. The words never say what keeps it from speaking. What only the DM
 * knows of changes nothing for a player, whose answer would tell of it: the DM is told instead (`forDm`).
 */
export function spokenProblem(spell: string, { shown, kept }: Voice, { effects, gm }: Pick<CastComponentsAsk, 'effects' | 'gm'>, /** What it says in place of the voice's words (spellResults.ts mindOf). */ said?: string): { refusal?: string; warning?: string; forDm?: true } {
  if (effects === 'manual' || !(shown || kept)) return {};
  if (!gm && !shown) return { forDm: true };
  const words = said ?? `${spell} has a verbal component, and the caster cannot speak now`;
  return gm || effects === 'suggest' ? { warning: words } : { refusal: words };
}
