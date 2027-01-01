// Added for Mistwarden on 2027-01-01.
/**
 * What the time the DM lets pass does beside the effects' clocks, by SRD 5.1:
 *
 * - `passWaking`: a stable creature at 0 hit points regains 1 after 1d4 hours (Damage and Healing, "Stabilizing a
 *   Creature"). The 1d4 is rolled as time first passes for it.
 * - `passBurning`: a candle, torch, lamp or lantern a token of the current scene carries burns down and goes out
 *   (utils/rules/gearRules.ts). Only where the campaign's clock writes by itself.
 * - `checkEncounters`: a campaign with a random table named "Random encounters" has it rolled as time passes.
 *
 * What is counted is kept in TimeClock and sent to nobody; what is said of it goes to the DM alone (tellGms). Never throws.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { ownerStillIn } from '../utils/characterCampaign';
import { withMapsLocked } from '../utils/mapTokens';
import { readTokens, toJson } from '../utils/prisma-json';
import { carriedGearLight } from '../utils/rules/gearRules';
import { deathSaveStatus, deathSavesMode, sheetIsDead, type DeathSaves } from '../utils/rules/hitPoints';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { bestEffort } from '../websocket/utils';
// Cycles (these import effectClock.ts, which imports this file), used at call time only.
import { changeCharacterHitPoints } from '../websocket/handlers/characters';
import { sheetAtZero } from './bindingConditions';
import { afterMaps } from './effectConditions';
import { tellGms } from './falls';
import { clockWritesSheets } from './featureTurn';
import { rollForGm } from './libraryTables';
import { rollDice } from '../utils/dice-parser';
import type { StoredTable, TableRow } from './randomTables';

const stableKey = (characterId: string) => `stable:${characterId}`;
const at = (campaignId: string, key: string) => ({ campaignId_key: { campaignId, key } });

/** Whether a 5E sheet is a stable creature's: at 0 hit points, three successes, alive. */
export function isStableSheet(sheet: unknown): boolean {
  const saves = (sheet as { deathSaves?: DeathSaves } | null)?.deathSaves;
  return sheetAtZero(sheet) && !sheetIsDead(sheet) && deathSaveStatus(saves).stable;
}

/** Forget the hours of a creature that is no longer stable, so that the next time rolls anew. */
export async function dropStableClock(campaignId: string, characterId: string): Promise<void> {
  await prisma.timeClock.deleteMany({ where: { campaignId, key: stableKey(characterId) } });
}

export async function passWaking(io: Server, campaignId: string, minutes: number): Promise<void> {
  await bestEffort('time.waking', async () => {
    const rows = await prisma.character.findMany({ where: { campaignId, gameSystem: 'FIFTH_EDITION', data: { path: ['deathSaves', 'successes'], gte: 3 } }, select: { id: true, name: true, userId: true, data: true } });
    if (rows.length === 0) return;
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true } });
    const auto = deathSavesMode(campaign?.automation) === 'auto';
    for (const row of rows) {
      await bestEffort('time.waking.one', async () => {
        if (!isStableSheet(sheetAsRead('FIFTH_EDITION', row.data)) || !(await ownerStillIn(row.userId, campaignId))) return;
        const key = stableKey(row.id);
        const held = await prisma.timeClock.findUnique({ where: at(campaignId, key) });
        // Said already, at a table that wakes it by hand. One that has turned automatic since wakes it now.
        if (held && held.minutes <= 0 && !auto) return;
        const left = (held?.minutes ?? rollDice('1d4').total * 60) - minutes;
        if (left > 0 || !auto) {
          await prisma.timeClock.upsert({ where: at(campaignId, key), create: { campaignId, key, minutes: Math.max(0, left) }, update: { minutes: Math.max(0, left) } });
          if (left <= 0) await tellGms(campaignId, 'Stable', `${row.name} has been stable long enough: it regains 1 hit point. Set it by hand.`);
          return;
        }
        await dropStableClock(campaignId, row.id);
        if (await changeCharacterHitPoints(io, campaignId, row.id, 1)) await tellGms(campaignId, 'Stable', `${row.name} was stable long enough and regains 1 hit point.`);
      });
    }
  });
}

export async function passBurning(campaignId: string, minutes: number): Promise<void> {
  await bestEffort('time.burning', async () => {
    if (minutes < 1 || !(await clockWritesSheets(campaignId))) return;
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
    const mapId = campaign?.currentMapId;
    if (!mapId) return;
    const out = await withMapsLocked([mapId], async (tx) => {
      const map = await tx.map.findUnique({ where: { id: mapId }, select: { tokens: true, feetPerSquare: true } });
      const gone: Array<{ id: string; text: string }> = [];
      const tokens = [];
      for (const token of readTokens(map?.tokens ?? [])) {
        const gear = token.light?.enabled ? carriedGearLight(token.light, map?.feetPerSquare ?? 5) : null;
        if (!gear) { tokens.push(token); continue; }
        const key = `light:${token.id}`;
        const held = await tx.timeClock.findUnique({ where: at(campaignId, key) });
        const total = gear.hours * 60;
        // Another light, or one lit again after it burned out, is a fresh one.
        const before = held && held.source === gear.label && held.minutes < total ? held.minutes : 0;
        const burned = Math.min(total, before + minutes);
        await tx.timeClock.upsert({ where: at(campaignId, key), create: { campaignId, key, minutes: burned, source: gear.label }, update: { minutes: burned, source: gear.label } });
        if (burned < total) { tokens.push(token); continue; }
        tokens.push({ ...token, light: { ...token.light!, enabled: false } });
        gone.push({ id: token.id, text: `${tokenDisplayName(token)}: the ${gear.label.toLowerCase()} has burned out.` });
      }
      if (gone.length > 0) await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
      return gone;
    });
    if (out.length === 0) return;
    await afterMaps(campaignId, [mapId]);
    for (const { id, text } of out) await tellGms(campaignId, 'Burn time', text, id);
  });
}

/** The campaign's own table of this name is the one rolled. */
export const ENCOUNTER_TABLE_NAME = 'Random encounters';
/** One check for every 4 hours begun. None under an hour, and none over a day: that much passes between adventures. */
export const encounterChecks = (minutes: number): number => (minutes < 60 || minutes > 1440 ? 0 : Math.ceil(minutes / 240));

/** The campaign's own encounter table, with the tables its rows can go on to; null where it has none. */
export async function encounterTable(campaignId: string): Promise<{ table: StoredTable; tables: Map<string, StoredTable> } | null> {
  const tables = new Map((await prisma.campaignTable.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } }))
    .map((t): [string, StoredTable] => [t.id, { id: t.id, name: t.name, die: t.die, rows: t.rows as unknown as TableRow[] }]));
  const table = [...tables.values()].find((t) => t.name.trim().toLowerCase() === ENCOUNTER_TABLE_NAME.toLowerCase());
  return table ? { table, tables } : null;
}

export async function checkEncounters(campaignId: string, userId: string, minutes: number): Promise<void> {
  await bestEffort('time.encounters', async () => {
    const checks = encounterChecks(minutes);
    if (checks === 0) return;
    const own = await encounterTable(campaignId);
    if (!own) return;
    const { table, tables } = own;
    const lines: string[] = [];
    for (let n = 1; n <= checks; n++) {
      const { steps, creatures } = await rollForGm(campaignId, userId, table, tables, false);
      const text = steps.map((s) => s.result).join(', ') || 'no row';
      const with_ = creatures?.length ? ` (${creatures.map((c) => `${c.count} ${c.name}`).join(', ')})` : '';
      lines.push(`${checks > 1 ? `${n}. ` : ''}${steps[0] ? `${steps[0].roll}: ` : ''}${text}${with_}`);
    }
    await tellGms(campaignId, ENCOUNTER_TABLE_NAME, `${ENCOUNTER_TABLE_NAME}: ${lines.join(' · ')}`);
  });
}
