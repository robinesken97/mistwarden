// Added for Mistwarden on 2026-12-26.
/**
 * Saves a condition of the scene asks for every so many minutes (Map.sceneConditions `save`; the arithmetic is
 * utils/sceneConditions.ts). Time that passes outside a fight (`time.pass`, a day of travel) counts on the map the table is on,
 * for hidden conditions too. Of a save the DM set they alone are told how many are due: nothing is rolled, and what a failure
 * does is theirs. Extreme heat and cold are rolled by themselves (weatherSaves).
 */

import { prisma } from '../config/database';
import { withMapsLocked } from '../utils/mapTokens';
import { readTokens, toJson } from '../utils/prisma-json';
import { ABILITY_LABELS } from '../utils/rules/fifthEdition';
import { endedHazards, hazardDc, hazardOf, passHazardHours, passSceneMinutes, readSceneConditions, type HoursDue } from '../utils/sceneConditions';
import { sheetAsRead } from '../legacy/sheetConversion';
import { holdCharacter } from '../utils/memberCharacters';
import { heldEffectsOn, immuneConditions, tokensFollowSheetConditions } from '../utils/sheetConditions';
import { sheetIsDead } from '../utils/rules/hitPoints';
import { exhaustionLevel, fifthEditionWornArmor } from '../utils/rules/fifthEdition';
import { defendedDamage } from '../utils/rules/effects/evaluate';
import { effectsOn, playerController, rollRowSave } from './effectClock';
import { goOnWhileAsked } from './realDice';
import { afterMaps } from './effectConditions';
import { campaignEffectsMode } from './effects';
import { emitHitPoints, hpMaxBonuses, withinMaximum } from './sheetHp';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { bestEffort, emitCharacterUpdated, getSocketInstance } from '../websocket/utils';
import { tellGms } from './falls';

/** Minutes pass for the conditions of the current map. The time has passed by now: a failure here is logged and undoes nothing. */
export async function passSceneTime(campaignId: string, minutes: number): Promise<void> {
  await bestEffort('the saves of the scene', async () => {
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMap: { select: { id: true, sceneConditions: true } } } });
    const map = campaign?.currentMap;
    if (map) await endHazardsElsewhere(campaignId, map);
    if (!map || !readSceneConditions(map.sceneConditions).some((c) => c.save || hazardOf(c))) return;
    const { due, hours, tokens } = await withMapsLocked([map.id], async (tx) => {
      const row = await tx.map.findUniqueOrThrow({ where: { id: map.id }, select: { sceneConditions: true, tokens: true } });
      const passed = passSceneMinutes(readSceneConditions(row.sceneConditions), minutes);
      const hazards = passHazardHours(passed.list, minutes);
      await tx.map.update({ where: { id: map.id }, data: { sceneConditions: toJson(hazards.list) } });
      return { due: passed.due, hours: hazards.hours, tokens: row.tokens };
    });
    const names = readTokens(tokens).filter((t) => t.type !== 'object' && (t.type === 'player' || !!t.controlledBy)).map(tokenDisplayName).join(', ');
    for (const { label, save, saves } of due) {
      await tellGms(campaignId, label, `${label}: ${saves} ${saves === 1 ? 'save' : 'saves'} due, DC ${save.dc} ${ABILITY_LABELS[save.ability]}${names && ` (${names})`}. Rounds of combat are not counted.`);
    }
    const exposed = [...new Set(readTokens(tokens).filter((t) => t.type !== 'object' && (t.type === 'player' || !!t.controlledBy)).flatMap((t) => t.characterId ?? []))];
    for (const hazard of hours) await weatherSaves(campaignId, exposed, hazard);
  });
}

// ── Extreme heat and extreme cold (optional scene rules) ──

/** Time that passes where a hazard is not ends it: the hours it had on the campaign's other scenes start again. */
async function endHazardsElsewhere(campaignId: string, current: { id: string; sceneConditions: unknown }): Promise<void> {
  const running = new Set(readSceneConditions(current.sceneConditions).flatMap((c) => hazardOf(c) ?? []));
  const others = await prisma.map.findMany({ where: { campaignId, id: { not: current.id } }, select: { id: true, sceneConditions: true } });
  for (const { id } of others.filter((m) => endedHazards(readSceneConditions(m.sceneConditions), running))) {
    await withMapsLocked([id], async (tx) => {
      const row = await tx.map.findUnique({ where: { id }, select: { sceneConditions: true } });
      const list = endedHazards(readSceneConditions(row?.sceneConditions), running);
      if (list) await tx.map.update({ where: { id }, data: { sceneConditions: toJson(list) } });
    });
  }
}

/** Most saves one step of time rolls for a character: a week of hours. */
const HOURS_ROLLED_MAX = 24 * 7;

const HAZARD_DAMAGE = { extremeHeat: 'fire', extremeCold: 'cold' } as const;
const COLD_GEAR = /cold[- ]weather/i;

/**
 * Each hour's Constitution save of every character at the table, rolled as any the server rolls: on a failure a level of
 * exhaustion, written where the campaign's effects are `auto` and the players know of the condition, else told to the DM.
 * The dead and who cannot be exhausted make none. Resistance or immunity to fire or cold passes by itself, as does cold weather gear; medium or heavy armor gives
 * disadvantage in the heat. Whether a creature has water to drink, or is adapted, is the DM's: they set the condition.
 */
async function weatherSaves(campaignId: string, characterIds: readonly string[], { label, shown, hazard, from, to }: HoursDue): Promise<void> {
  const mode = await campaignEffectsMode(campaignId);
  const io = getSocketInstance();
  // One that is asked for the numbers keeps nobody else, nor the time that passes.
  const ofOne = async (id: string): Promise<void> => {
    // Failures that are written on no sheet: told once, after the step.
    let unwritten = 0;
    let name = '';
    let level = 0;
    for (let hour = from; hour <= Math.min(to, from + HOURS_ROLLED_MAX - 1); hour++) {
      const character = await prisma.character.findFirst({ where: { id, campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, userId: true, name: true, data: true, gameSystem: true } });
      if (!character) break;
      name = character.name;
      const sheet = (sheetAsRead(character.gameSystem, character.data) ?? {}) as { inventory?: Array<{ name?: unknown }>; exhaustionLevel?: unknown };
      if (hazard === 'extremeCold' && sheet.inventory?.some((r) => typeof r?.name === 'string' && COLD_GEAR.test(r.name))) break;
      // As a day of travel has it (services/travelDay.ts): none for the dead or the immune.
      if (sheetIsDead(sheet) || immuneConditions(['exhausted'], { sheet, applied: await heldEffectsOn(prisma, campaignId, { characterId: id }) }).length) break;
      const applied = await effectsOn(campaignId, { targetCharacterId: id, targetTokenId: null }, true);
      if (defendedDamage(sheet, applied, 10, HAZARD_DAMAGE[hazard]).amount < 10) break;
      const armored = hazard === 'extremeHeat' && ['medium', 'heavy'].includes(fifthEditionWornArmor(sheet).body ?? '');
      const rolled = await rollRowSave(io, campaignId, { targetCharacterId: id, targetTokenId: null, hidden: !shown }, 'con', label, hazardDc(hazard, hour), undefined, {
        keptTo: shown ? await playerController(campaignId, character.userId) : null, ...(armored && { disadvantage: 'Medium or heavy armor' }), mayAsk: true,
      });
      if (!rolled || rolled.passed !== false) continue;
      level = exhaustionLevel(sheet.exhaustionLevel) + unwritten + 1;
      // A hidden condition writes on no sheet a player reads, and a sixth level kills: both are the DM's to write.
      if (mode === 'auto' && shown && level < 6) await tire(campaignId, id);
      else unwritten++;
      if (level >= 6) break;
    }
    if (unwritten) {
      await tellGms(campaignId, label, `${label}: ${name} fails ${unwritten === 1 ? 'the save' : `${unwritten} saves`} and gains ${unwritten === 1 ? 'a level' : `${unwritten} levels`} of exhaustion (level ${Math.min(level, 6)}). It is not written on the sheet.`);
    }
  };
  for (const id of characterIds) await goOnWhileAsked(campaignId, { targetCharacterId: id, hidden: !shown }, 'weather.saves', () => ofOne(id));
  if (to - from >= HOURS_ROLLED_MAX) await tellGms(campaignId, label, `${label}: a week of hours is rolled, the ${to - from + 1 - HOURS_ROLLED_MAX} after it are yours to judge.`);
}

/**
 * One more level of exhaustion on the sheet, never past 5, the hit points kept within the maximum it leaves. `chase` counts it as one a chase
 * brought (services/chase.ts), which a rest ends; `by` -1 takes one of those back. The level now, or null where there is no sheet, and false where nothing was changed.
 */
export async function tire(campaignId: string, characterId: string, { chase = false, by = 1 }: { chase?: boolean; by?: 1 | -1 } = {}): Promise<number | false | null> {
  const written = await prisma.$transaction(async (tx) => {
    const held = await holdCharacter(tx, characterId);
    const row = held?.campaignId === campaignId ? await tx.character.findUnique({ where: { id: characterId }, select: { gameSystem: true, data: true } }) : null;
    if (!row) return null;
    const sheet = (sheetAsRead(row.gameSystem, row.data) ?? {}) as Record<string, unknown>;
    const level = exhaustionLevel(sheet.exhaustionLevel);
    const ofChase = exhaustionLevel(sheet.chaseExhaustion);
    if (by > 0 ? level >= 5 : ofChase === 0) return false;
    const tired = { ...sheet, exhaustionLevel: Math.max(0, level + by), ...(chase && { chaseExhaustion: Math.max(0, ofChase + by) }) };
    const bonus = (await hpMaxBonuses(tx, campaignId, [{ id: characterId, gameSystem: row.gameSystem, data: tired }])).get(characterId)?.all ?? 0;
    return tx.character.update({ where: { id: characterId }, data: { data: toJson(withinMaximum(tired, bonus)) } });
  });
  if (!written) return written;
  const changed = await tokensFollowSheetConditions(characterId);
  await emitCharacterUpdated(campaignId, written, { characterId, userId: written.userId, tokensChanged: changed.length > 0 });
  await emitHitPoints(getSocketInstance(), campaignId, characterId);
  await afterMaps(campaignId, changed);
  return exhaustionLevel((written.data as { exhaustionLevel?: unknown }).exhaustionLevel);
}
