// Added for Mistwarden on 2027-01-01.
/**
 * Disadvantage for others on their saves against a creature's spells (the spell modifier `saveHinder`, rules/effects/spellMods.ts).
 *
 * What gives it is the caster's: it counts in a save a player reads only where that player is sent the caster, and where no effect
 * hidden from the players is what gives it. Else the roll would tell of either, and the DM alone is told (the rule of
 * effectClock.ts readersSent for what a save counts against who asks it).
 */
import { prisma } from '../config/database';
import { collectModifiers } from '../utils/rules/effects/evaluate';
import { spellSaveHinder } from '../utils/rules/effects/spellMods';
import { readTokens } from '../utils/prisma-json';
import { heldEffectsOn } from '../utils/sheetConditions';
import type { Token } from '../websocket/shared';
// Cycles (both reach this file), used at call time only.
import { sheetOf } from './combatEvents';
import { readersSent, tellModeKept, type RollReads } from './effectClock';
import { formOf } from './transform';

/**
 * The feature of `caster` that gives `saver` disadvantage on a save against one of its spells, by name; undefined for none. `told`: whether
 * who reads the save is sent the caster; `open`: a player reads it, where the DMs alone count everything. `tell`: say what is left out.
 */
export async function hinderedBy(campaignId: string, caster: Token, saver: Pick<Token, 'id' | 'characterId'>, { told, open, tell }: { told: boolean; open: boolean; tell: boolean }): Promise<string | undefined> {
  if (caster.id === saver.id || (!!caster.characterId && caster.characterId === saver.characterId)) return undefined;
  const sheet = (await sheetOf(campaignId, caster))?.data;
  const held = await heldEffectsOn(prisma, campaignId, caster.characterId ? { characterId: caster.characterId } : { tokenId: caster.id });
  const of = (effects: typeof held) => spellSaveHinder(collectModifiers({ sheet, applied: effects.map((h) => h.effect), mind: formOf(sheet)?.mind }));
  const all = of(held);
  if (!all || !open) return all;
  const shown = told ? of(held.filter((h) => !h.hidden)) : undefined;
  if (!shown && tell) await tellModeKept(campaignId, all, 'disadvantage', saver as Token);
  return shown;
}

/** The same of a save asked by one of `askers` (token or character ids) outside a cast: a turn's repeated save, a spell's area. */
export async function askerHinders(campaignId: string, saver: { targetCharacterId: string | null; targetTokenId: string | null }, askers: ReadonlyArray<string | null | undefined>, reads: RollReads, open: boolean): Promise<string | undefined> {
  const tokens = (await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } })).flatMap((m) => readTokens(m.tokens));
  const caster = tokens.find((t) => askers.includes(t.id)) ?? tokens.find((t) => !!t.characterId && askers.includes(t.characterId));
  const own = tokens.find((t) => (saver.targetCharacterId ? t.characterId === saver.targetCharacterId : t.id === saver.targetTokenId));
  if (!caster || !own) return undefined;
  return hinderedBy(campaignId, caster, own, { told: !open || (await readersSent(campaignId, caster.id, reads)), open, tell: true });
}
