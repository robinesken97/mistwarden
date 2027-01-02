// Added for Mistwarden on 2026-12-18.
/**
 * The one way a concentration ends, a 5E character's and a stat block creature's (SRD 5.1, Spellcasting: "If you lose
 * concentration, such a spell ends"): the effects it held, on every character and token, end in the same transaction as
 * the change to who held it, then the effects are sent and their conditions cleared.
 *
 * - A character's is on its sheet. The caller sends the sheet (emitCharacterUpdated), which also ends the map areas the
 *   concentration held (services/areaConcentration.ts).
 * - A creature's is on its token (`creatureState.concentration`, utils/creatureState.ts), the GM's alone. The areas it
 *   held end here, and the GM is sent the state. A player is sent the effects only where their own copy changed, so that
 *   the end of what they are not sent tells them nothing.
 */

import type { Character, MapArea } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { withMapsLocked } from '../utils/mapTokens';
import { readCreatureState, storedCreatureState, type CreatureConcentration } from '../utils/creatureState';
import { withoutConcentration } from '../utils/concentrationSaves';
import { ChangedOnly } from '../websocket/changedOnly';
import type { Token } from '../websocket/shared';
import { getSocketInstance } from '../websocket/utils';
import { isRecording } from './appliedChanges';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { rowsInPlay, mappingsOnSheet } from './featureMappings';
import { collectSheetFeatures, readFeatureUses } from '../utils/featureEntries';
import { mappingName } from '../utils/rules/effects/resync';
import { formOf } from './storedForm';
import { endConcentration, endRows, resendEffects, sendEffectsState } from './effects';
// Cycles (both reach this file), used at call time only.
import { endAreasLetGo } from './areaConcentration';
import { endAreas } from './areaZones';
import { mapOfToken, sendCreatureState } from './creatureCombat';
import { dropHeldSpell } from './heldSpells';
import { summonsAfterCharacter } from './summons';

/** A cast that takes the place of what a creature concentrated on: the new spell, and what the old one held. */
export interface NewConcentration { next: CreatureConcentration; held: { effects: string[]; areas: string[] } }

/** What a creature's `holds` is asked about: its concentration as a sheet has it, and the token, null once it is gone. */
export interface CreatureHolding { concentration: CreatureConcentration | null; token: Token | null }

/**
 * Ends the concentration of `holder` while `holds` says that what holds it, read under its lock, still concentrates on
 * what the caller means: a character's `holds` is given its sheet, a creature's a CreatureHolding. `instead`, a creature's
 * alone: it goes on with another spell, and only what the old one held ends.
 */
export async function endConcentrationOf<T extends { characterId: string } | { tokenId: string }>(
  campaignId: string, holder: T, holds: (kept: T extends { characterId: string } ? unknown : CreatureHolding) => boolean, instead?: NewConcentration,
): Promise<{ character: T extends { characterId: string } ? Character : null; ended: boolean }> {
  const rows: EndedRow[] = [];
  let effectsEnded = 0;
  let ended = false;
  const judge = holds as (kept: unknown) => boolean;
  type Answer = { character: T extends { characterId: string } ? Character : null; ended: boolean };

  if ('characterId' in holder) {
    const { characterId } = holder;
    const character = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
      const fresh = await tx.character.findUniqueOrThrow({ where: { id: characterId } });
      if (!judge(fresh.data)) return fresh;
      effectsEnded = await endConcentration(campaignId, characterId, tx, rows);
      ended = true;
      return tx.character.update({ where: { id: characterId }, data: { data: toJson(withoutConcentration(fresh.data)) } });
    });
    if (effectsEnded > 0) await resendEffects(campaignId, getSocketInstance());
    await clearEffectConditions(rows, { concentration: false });
    if (ended) await keptWithIt(campaignId, characterId);
    return { character, ended } as Answer;
  }

  const { tokenId } = holder;
  const found = await mapOfToken(campaignId, tokenId);
  const io = getSocketInstance();
  const changed = new ChangedOnly();
  if ((await prisma.activeEffect.count({ where: { campaignId, concentrationOf: tokenId } })) > 0) {
    await changed.prime(() => sendEffectsState(io, campaignId, undefined, changed));
  }
  let areas: MapArea[] = [];
  let written: Token | null = null;
  let heldNoMore = false;
  await withMapsLocked(found ? [found.mapId] : [], async (tx) => {
    const map = found && (await tx.map.findUnique({ where: { id: found.mapId }, select: { tokens: true } }));
    const tokens = readTokens(map?.tokens ?? null);
    const index = tokens.findIndex((t) => t.id === tokenId);
    const token = index === -1 ? null : tokens[index];
    const { concentration, ...state } = readCreatureState(token?.creatureState);
    if (!judge({ concentration: concentration ?? null, token })) return;
    heldNoMore = !!concentration?.holding && !instead?.next.holding;
    if (found && token && (concentration || instead)) {
      const creatureState = storedCreatureState({ ...state, ...(instead && { concentration: instead.next }) });
      const { creatureState: _was, ...plain } = token;
      written = { ...plain, ...(creatureState && { creatureState }) };
      tokens[index] = written;
      await tx.map.update({ where: { id: found.mapId }, data: { tokens: toJson(tokens) } });
    }
    effectsEnded = instead
      ? await endRows(tx, { campaignId, concentrationOf: tokenId, id: { in: instead.held.effects } }, rows)
      : await endConcentration(campaignId, tokenId, tx, rows);
    areas = await tx.mapArea.findMany({ where: { concentrationOf: tokenId, map: { campaignId }, ...(instead && { id: { in: instead.held.areas } }) } });
    ended = !!concentration || effectsEnded > 0 || areas.length > 0;
  });
  if (effectsEnded > 0) await resendEffects(campaignId, io, changed);
  await clearEffectConditions(rows, { concentration: false });
  if (areas.length > 0) await endAreas(io, campaignId, areas);
  if (found && written) await sendCreatureState(io, campaignId, found.mapId, written);
  // A spell it only held is lost with it, unless it was let go or cast.
  if (heldNoMore) await dropHeldSpell(campaignId, tokenId, { concentration: instead?.next ?? null });
  return { character: null, ended } as Answer;
}

/**
 * The areas and summoned creatures a character's concentration held end as its sheet is sent, each in its own time. Where the end is kept for the DM's
 * Undo (services/appliedChanges.ts) they end here, so that they are kept with it.
 */
export async function keptWithIt(campaignId: string, characterId: string): Promise<void> {
  if (!isRecording()) return;
  await endAreasLetGo(campaignId, characterId);
  await summonsAfterCharacter(campaignId, characterId);
}

// ── A feature that keeps it ──

/**
 * A failed concentration save of a character that a feature of its own keeps (srdFeatures.ts `keepsConcentration`): the
 * feature's name, or null where none does. One whose mapping counts no uses costs nothing and is taken first; one that
 * counts them spends one, under the sheet's lock, and with none left keeps nothing. The caller sends the sheet. `secret`: a
 * use spent would tell the sheet's readers of the DM's secret roll, so it is left to the DM (`could`), and nothing is kept.
 */
export async function keepByFeature(characterId: string, spell: string, secret = false): Promise<{ name: string; could?: true } | null> {
  const before = await prisma.character.findUnique({ where: { id: characterId }, select: { campaignId: true, data: true } });
  const rows = await rowsInPlay(before?.campaignId ?? null, before?.data);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const { data } = await tx.character.findUniqueOrThrow({ where: { id: characterId }, select: { data: true } });
    // A form that replaces the mind takes the character's features with it.
    if (formOf(data)?.mind === 'form') return null;
    const held = spell.trim().toLowerCase();
    const keeping = mappingsOnSheet(data, rows, (m) => !!m.keepsConcentration)
      .filter(({ mapping }) => mapping.keepsConcentration!.spells?.some((s) => s.toLowerCase() === held) ?? true)
      .sort((a, b) => Number(!!a.mapping.uses) - Number(!!b.mapping.uses));
    const features = collectSheetFeatures(data);
    for (const { name, mapping } of keeping) {
      const index = features.findIndex((f) => mappingName(f.name) === name);
      if (!mapping.uses) return { name: index < 0 ? titled(name) : features[index].name };
      const entry = features[index];
      const uses = entry && readFeatureUses(entry.uses);
      if (!uses || uses.used >= uses.max) continue;
      if (secret) return { name: entry.name, could: true };
      const next = features.map((f, i) => (i === index ? { ...f, uses: { ...uses, used: uses.used + 1 } } : f));
      const { features: _templates, ...sheet } = data as Record<string, unknown>;
      await tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...sheet, featuresAndTraits: next }) } });
      return { name: entry.name };
    }
    return null;
  });
}

const titled = (name: string): string => name.replace(/\b[a-z]/g, (c) => c.toUpperCase());

