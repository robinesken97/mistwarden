// Added for Mistwarden on 2027-01-01.
/**
 * What the time the DM lets pass does beside the effects' clocks, by SRD 5.1:
 *
 * - `passWaking`: a stable creature at 0 hit points regains 1 after 1d4 hours (Damage and Healing, "Stabilizing a
 *   Creature"). The 1d4 is rolled as time first passes for it.
 * - `passBurning`: a candle, torch, lamp or lantern a token of the current scene carries burns down and goes out
 *   (utils/rules/gearRules.ts). Only where the campaign's clock writes by itself. One lit from its character's inventory
 *   (services/itemUse.ts setLight) is counted for the character and not its token, is used up, and its holder is told too.
 * - `dueSaves`: the saves a disease or poison asks for after a long rest or each day are said to the DM. Nothing is rolled.
 * - `checkEncounters`: a campaign with a random table named "Random encounters" has it rolled as time passes.
 *
 * What is counted is kept in TimeClock and sent to nobody; what is said of it goes to the DM alone (tellGms), but for a player's own light. Never throws.
 */

import type { Server } from 'socket.io';
import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { ownerStillIn } from '../utils/characterCampaign';
import { readStateId, saveOwed } from '../utils/afflictions';
import { withMapsLocked } from '../utils/mapTokens';
import { readTokens, toJson } from '../utils/prisma-json';
import { readEffects } from '../utils/rules/effects/model';
import { ABILITY_LABELS, type AbilityKey } from '../utils/rules/fifthEdition';
import { carriedGearLight, gearLightNamed } from '../utils/rules/gearRules';
import { BURNING_GEAR } from '../utils/rules/itemUse';
import { deathSaveStatus, deathSavesMode, sheetIsDead, type DeathSaves } from '../utils/rules/hitPoints';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { withGearLight } from '../utils/tokenSenses';
import { walksOn } from '../utils/travelMap';
import { bestEffort } from '../websocket/utils';
// Cycles (these import effectClock.ts, which imports this file), used at call time only.
import { changeCharacterHitPoints } from '../websocket/handlers/characters';
import { suspendedRows } from './afflictions';
import { sheetAtZero } from './bindingConditions';
import { afterMaps } from './effectConditions';
import type { NightCause, Waiting } from './beforeFight';
import { inForce } from './effects';
import { tellGms } from './falls';
import { clockWritesSheets } from './featureTurn';
import { gearLightOn, putOutGear, takeBurned } from './itemUse';
import { rollForGm } from './libraryTables';
import { emitToTokenPeople } from './turnEconomy';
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

/** The minutes left at which the holder of a light lit from the inventory is told that it goes out soon. */
export const BURNS_SOON_MINUTES = 10;

const lightKeyOf = (characterId: string, label: string) => `light:${characterId}:${label}`;
/** The minutes a light has burned by its clock: another light, or one lit again after it burned out, is a fresh one. */
const burnedOf = (held: { minutes: number; source: string | null } | null | undefined, label: string, total: number) => (held && held.source === label && held.minutes < total ? held.minutes : 0);

/** The minutes each light of a character's gear still burns, by the word its "Burn time" line has (`item.burning`). Empty where the campaign counts no time. */
export type MinutesLeft = Record<string, number>;
export async function burningLeft(campaignId: string, characterId: string): Promise<MinutesLeft> {
  if (!(await clockWritesSheets(campaignId))) return {};
  const labels = [...Object.values(BURNING_GEAR), 'Lantern'];
  const held = await prisma.timeClock.findMany({ where: { campaignId, key: { in: labels.map((l) => lightKeyOf(characterId, l)) } } });
  return Object.fromEntries(labels.map((label) => {
    const total = gearLightNamed(label)!.hours * 60;
    return [label.toLowerCase(), total - burnedOf(held.find((h) => h.key === lightKeyOf(characterId, label)), label, total)];
  }));
}

/** A light to speak of: `characterId` where its character's own gear set it. */
interface Burned { tokenId: string | undefined; tokenName: string; characterId: string | null; label: string; left: number }

/** The gear whose light a token carries: its character's `own`, by the character and the gear, so half a torch is still half a torch on the next scene, and after a candle; else the token's. */
function burningOn(token: ReturnType<typeof readTokens>[number], feetPerSquare = 5) {
  const own = token.characterId && token.light?.enabled ? gearLightOn(token, feetPerSquare) : null;
  const gear = own ?? (token.light?.enabled ? carriedGearLight(token.light, feetPerSquare) : null);
  return gear && { own, gear, key: own ? lightKeyOf(token.characterId!, gear.label) : `light:${token.id}` };
}

/** The lights that burn on the group's map now: each clock (TimeClock.key) with the gear that burns. */
export async function lightsBurning(campaignId: string): Promise<Record<string, string>> {
  const map = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMap: { select: { tokens: true, feetPerSquare: true } } } }))?.currentMap;
  return Object.fromEntries(readTokens(map?.tokens ?? []).flatMap((t) => {
    const burning = burningOn(t, map?.feetPerSquare ?? 5);
    return burning ? [[burning.key, burning.gear.label]] : [];
  }));
}

/**
 * The lights that burned while minutes waited, and that burn on the group's map no more: each pays for what it burned.
 * shortcut: one that stands lit on another map, set by hand and not from the inventory, is not put out there as its time is over.
 */
async function burnedMeanwhile(tx: Prisma.TransactionClient, campaignId: string, waiting: readonly Waiting[], counted: ReadonlyMap<string, number>): Promise<{ lines: Burned[]; holders: string[] }> {
  const out: { lines: Burned[]; holders: string[] } = { lines: [], holders: [] };
  const lights = Object.entries(Object.assign({}, ...waiting.map((w) => w.lights)) as Record<string, string>).filter(([key]) => !counted.has(key));
  if (lights.length === 0) return out;
  const tokens = (await tx.map.findMany({ where: { campaignId }, select: { tokens: true } })).flatMap((m) => readTokens(m.tokens));
  for (const [key, label] of lights) {
    const id = key.split(':')[1]!;
    const own = key === lightKeyOf(id, label);
    const token = tokens.find((t) => (own ? t.characterId : t.id) === id);
    const gear = gearLightNamed(label);
    // Gone meanwhile: nobody holds it.
    if (!gear || (own ? (await tx.character.count({ where: { id, campaignId } })) === 0 : !token)) continue;
    const total = gear.hours * 60;
    const before = burnedOf(await tx.timeClock.findUnique({ where: at(campaignId, key) }), label, total);
    const burned = Math.min(total, before + minutesLit(waiting, key, label));
    await tx.timeClock.upsert({ where: at(campaignId, key), create: { campaignId, key, minutes: burned, source: label }, update: { minutes: burned, source: label } });
    if (own) out.holders.push(id);
    if (burned === total) out.lines.push({ tokenId: token?.id, tokenName: token ? tokenDisplayName(token) : '', characterId: own ? id : null, label, left: 0 });
  }
  return out;
}

/** The minutes of those that waited in which this light burned. */
const minutesLit = (waiting: readonly Waiting[], key: string, label: string) => waiting.reduce((sum, w) => sum + (w.lights[key] === label ? w.minutes : 0), 0);

/** `waiting`: those of the minutes that waited (services/calendar.ts), which the lights burning then have burned, and no others. */
export async function passBurning(io: Server, campaignId: string, minutes: number, waiting: readonly Waiting[] = []): Promise<void> {
  await bestEffort('time.burning', async () => {
    if (minutes < 1 || !(await clockWritesSheets(campaignId))) return;
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
    const mapId = campaign?.currentMapId;
    if (!mapId) return;
    /** Whose gear burned on: their sheets say what is left. */
    const holders = new Set<string>();
    const now = minutes - waiting.reduce((sum, w) => sum + w.minutes, 0);
    const said = await withMapsLocked([mapId], async (tx) => {
      holders.clear();
      const map = await tx.map.findUnique({ where: { id: mapId }, select: { tokens: true, feetPerSquare: true } });
      const lines: Burned[] = [];
      const tokens = [];
      // A character's light is counted once, on however many of its tokens it burns.
      const counted = new Map<string, number>();
      for (const token of readTokens(map?.tokens ?? [])) {
        const burning = burningOn(token, map?.feetPerSquare ?? 5);
        if (!burning) { tokens.push(token); continue; }
        const { own, gear, key } = burning;
        const characterId = own ? token.characterId! : null;
        const total = gear.hours * 60;
        let burned = counted.get(key);
        if (burned === undefined) {
          const held = await tx.timeClock.findUnique({ where: at(campaignId, key) });
          const before = burnedOf(held, gear.label, total);
          if (characterId) holders.add(characterId);
          burned = Math.min(total, before + now + minutesLit(waiting, key, gear.label));
          counted.set(key, burned);
          await tx.timeClock.upsert({ where: at(campaignId, key), create: { campaignId, key, minutes: burned, source: gear.label }, update: { minutes: burned, source: gear.label } });
          const soon = total - BURNS_SOON_MINUTES;
          if (burned === total || (characterId && before < soon && burned >= soon)) lines.push({ tokenId: token.id, tokenName: tokenDisplayName(token), characterId, label: gear.label, left: total - burned });
        }
        const out = { ...token.light!, enabled: false };
        tokens.push(burned < total ? token : own ? withGearLight(token, out, own.label) : { ...token, light: out });
      }
      if (lines.some((l) => l.left === 0)) await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
      const put = await burnedMeanwhile(tx, campaignId, waiting, counted);
      put.holders.forEach((id) => holders.add(id));
      return [...lines, ...put.lines];
    });
    if (said.some((l) => l.left === 0)) await afterMaps(campaignId, [mapId]);
    for (const line of said) await bestEffort('time.burning.one', () => sayBurned(io, campaignId, line));
    for (const { id, userId } of await prisma.character.findMany({ where: { id: { in: [...holders] }, campaignId }, select: { id: true, userId: true } })) {
      const holder = { controlledBy: userId, characterId: id };
      await emitToTokenPeople(io, campaignId, [holder], 'item.burning', { characterId: id, left: await burningLeft(campaignId, id) });
    }
  });
}

/** The line of one light, to the DM and, of its own gear's, to who plays the character; what has burned down is used up first. */
async function sayBurned(io: Server, campaignId: string, { tokenId, tokenName, characterId, label, left }: Burned): Promise<void> {
  const what = label.toLowerCase();
  const character: Character | null = characterId ? await prisma.character.findFirst({ where: { id: characterId, campaignId } }) : null;
  const text = `${character?.name ?? tokenName}: the ${what} ${left > 0 ? `goes out in ${left} ${left === 1 ? 'minute' : 'minutes'}` : 'has burned out'}.`;
  if (!character) return tellGms(campaignId, 'Burn time', text, tokenId);
  // Its tokens on other maps burn the same one.
  if (left === 0) await putOutGear(campaignId, character.id, (lit) => lit === label);
  const byHand = left === 0 ? await takeBurned(campaignId, character, label) : null;
  const line = { effect: 'Burn time', text: byHand ? `${text} ${byHand}` : text, characterId: character.id, burning: { characterId: character.id, gear: what, minutesLeft: left } };
  // The player may not be sent the token: its id is the DM's.
  const holder = { controlledBy: character.userId, characterId: character.id };
  await emitToTokenPeople(io, campaignId, [holder], 'effect.hook', (role: string) => (role === 'GM' && tokenId ? { ...line, tokenId } : line));
}

// ── Saves that come due ──

const DAY = 1440;
const SAVE_CLOCK = 'save:';
const saveKey = (creatureId: string, affliction: string) => `${SAVE_CLOCK}${creatureId}:${affliction}`;

/** Forget the hours of a poison's day on this creature, as it is put on. */
export async function dropSaveClock(campaignId: string, target: { characterId: string } | { tokenId: string }, affliction: string): Promise<void> {
  await prisma.timeClock.deleteMany({ where: { campaignId, key: saveKey('characterId' in target ? target.characterId : target.tokenId, affliction) } });
}

/** A save a creature owes: `effectId` is what `affliction.advance` takes, `count` how many came due, `hidden` that the players do not know of it. */
export interface DueSave { effectId: string; affliction: string; name: string; ability: AbilityKey; dc: number; count: number; hidden: boolean }

const against = (s: DueSave) => `${s.name} (DC ${s.dc} ${ABILITY_LABELS[s.ability]})`;
function dueText(saves: readonly DueSave[]): string {
  if (saves.every((s) => s.count === 1)) return `save due against ${saves.map(against).join(' and ')}`;
  return saves.map((s) => `${s.count === 1 ? 'save' : `${s.count} saves`} due against ${against(s)}`).join(', ');
}

/**
 * The saves that come due: a disease's as a long rest ends, a poison's for every 24 hours since it was put on or last came
 * due (SRD 5.1, Diseases and Poisons). One line a creature, the DM's alone. Nothing is rolled and no affliction steps on. One
 * that incubates or is suspended owes none, and a suspended poison's day stands still.
 */
export async function dueSaves(campaignId: string, { minutes, longRest }: { minutes: number; longRest: boolean }): Promise<void> {
  await bestEffort('time.saves', async () => {
    const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), effect: { path: ['source', 'id'], string_starts_with: 'aff:' } }, orderBy: { createdAt: 'asc' } });
    const suspended = new Set(await suspendedRows(prisma, campaignId, rows));
    const due = new Map<string, { row: (typeof rows)[number]; saves: DueSave[] }>();
    const running: string[] = [];
    for (const row of rows) {
      const read = readStateId(readEffects([row.effect])?.[0]?.source.id);
      const creature = row.targetCharacterId ?? row.targetTokenId;
      const save = read && saveOwed(read.affliction, read.state);
      if (!read || !creature || !save) continue;
      const { affliction } = read;
      let count = 0;
      if (affliction.kind === 'disease') count = longRest && !suspended.has(row.id) ? 1 : 0;
      else if (affliction.kind === 'poison' && affliction.repeat?.at === 'day') {
        const key = saveKey(creature, affliction.id);
        running.push(key);
        if (suspended.has(row.id)) continue;
        const passed = ((await prisma.timeClock.findUnique({ where: at(campaignId, key) }))?.minutes ?? 0) + minutes;
        count = Math.floor(passed / DAY);
        await prisma.timeClock.upsert({ where: at(campaignId, key), create: { campaignId, key, minutes: passed % DAY }, update: { minutes: passed % DAY } });
      }
      if (count === 0) continue;
      const entry = due.get(creature) ?? { row, saves: [] };
      entry.saves.push({ effectId: row.id, affliction: affliction.id, name: affliction.name, ability: save.ability, dc: save.dc, count, hidden: row.hidden });
      due.set(creature, entry);
    }
    // The clocks of poisons that are over.
    await prisma.timeClock.deleteMany({ where: { campaignId, key: { startsWith: SAVE_CLOCK, notIn: running } } });
    if (due.size === 0) return;
    const characters = await prisma.character.findMany({ where: { campaignId, id: { in: [...due.keys()] } }, select: { id: true, name: true, userId: true } });
    const maps = await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } });
    const tokens = maps.flatMap((m) => readTokens(m.tokens));
    for (const [id, { row, saves }] of due) {
      const character = row.targetCharacterId ? characters.find((c) => c.id === id) : undefined;
      const token = row.targetCharacterId ? undefined : tokens.find((t) => t.id === id);
      if (character ? !(await ownerStillIn(character.userId, campaignId)) : !token) continue;
      await tellGms(campaignId, 'Save due', `${character?.name ?? tokenDisplayName(token!)}: ${dueText(saves)}.`, token?.id, { ...(character && { characterId: character.id }), saves });
    }
  });
}

/** The campaign's own table of this name is the one rolled. */
export const ENCOUNTER_TABLE_NAME = 'Random encounters';
/** How long one check stands for, in minutes. */
export const CHECK_MINUTES = 240;
/** One check for every 4 hours begun. None under an hour, and none over a day: that much passes between adventures. */
export const encounterChecks = (minutes: number): number => (minutes < 60 || minutes > 1440 ? 0 : Math.ceil(minutes / CHECK_MINUTES));

/** The campaign's own encounter table, with the tables its rows can go on to; null where it has none. */
export async function encounterTable(campaignId: string): Promise<{ table: StoredTable; tables: Map<string, StoredTable> } | null> {
  const tables = new Map((await prisma.campaignTable.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } }))
    .map((t): [string, StoredTable] => [t.id, { id: t.id, name: t.name, die: t.die, rows: t.rows as unknown as TableRow[] }]));
  const table = [...tables.values()].find((t) => t.name.trim().toLowerCase() === ENCOUNTER_TABLE_NAME.toLowerCase());
  return table ? { table, tables } : null;
}

/** One check on that table: its line, and whether anything comes up (utils/travelMap.ts walksOn). */
export async function rollCheck(campaignId: string, userId: string, { table, tables }: NonNullable<Awaited<ReturnType<typeof encounterTable>>>): Promise<{ text: string; comesUp: boolean; by: NightCause }> {
  const { steps, creatures } = await rollForGm(campaignId, userId, table, tables, false);
  const text = steps.map((s) => s.result).join(', ');
  const with_ = creatures?.length ? ` (${creatures.map((c) => `${c.count} ${c.name}`).join(', ')})` : '';
  const came = creatures?.filter((c) => c.count > 0).map(({ count, name }) => ({ count, name })) ?? [];
  return { by: { text, ...(came.length > 0 && { creatures: came }) }, text: `${steps[0] ? `${steps[0].roll}: ` : ''}${text || 'no row'}${with_}`, comesUp: !walksOn(text, came) };
}

export async function checkEncounters(campaignId: string, userId: string, minutes: number): Promise<void> {
  await bestEffort('time.encounters', async () => {
    const checks = encounterChecks(minutes);
    const own = checks > 0 ? await encounterTable(campaignId) : null;
    if (!own) return;
    const lines: string[] = [];
    for (let n = 1; n <= checks; n++) lines.push(`${checks > 1 ? `${n}. ` : ''}${(await rollCheck(campaignId, userId, own)).text}`);
    await tellGms(campaignId, ENCOUNTER_TABLE_NAME, `${ENCOUNTER_TABLE_NAME}: ${lines.join(', ')}`);
  });
}
