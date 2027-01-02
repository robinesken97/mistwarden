// Added for Mistwarden on 2026-12-25.
/**
 * Hiding and surprise (SRD 5.1, Using Ability Scores: Hiding; Combat: Surprise), and a skill check the server works out.
 *
 * - `stealth.roll`: the server rolls a token's Dexterity (Stealth) check (or takes the total thrown by hand) and keeps the total. The roll is always secret:
 *   its roller and the GMs read it, nobody else.
 * - `stealth.compare`: each hidden token's total against the passive Perception of every creature of the other side
 *   (sidesOf) on the map shown. A tie is not noticed, and an unconscious or petrified creature notices nothing.
 *   Whether it could hide at all stands beside that (hidingPlaces): SRD 5.1, "You can't hide from a creature that can see you clearly", with
 *   what a feature allows. It changes no outcome, as the DM judges when hiding is possible: it is said as the check is rolled too.
 * - `surprise.suggest`: which combatants notice no opponent, for the DM to pass to `initiative.start` as `surprised`.
 *
 * - `check.roll`: any skill's check for a token, its bonus and its advantage or disadvantage worked out by the server.
 *
 * Both comparisons are the DM's alone and only answer: nothing here hides, reveals or marks a token, and no event is sent
 * besides the roll's own, endHiding's line to the DMs and what the sheets are told.
 *
 * Light (SRD 5.1, Vision and Light), on a map with dynamic lighting and where the campaign counts conditions on rolls: Perception has
 * disadvantage against what stands in dim light as the one looking sees it (utils/spirit-layer.ts tokenSightOnLitMap). In darkness it
 * sees nothing: a check fails for what can only be seen, and a passive Perception stands as it is, by hearing only. A wall in
 * between gives no reason. Passive Perception is worked out for each pair of hiding creature and watcher.
 *
 * Totals are kept in memory, as open contests are (services/turnEconomy.ts): one a token, the latest roll's. A total goes
 * by an attack or a spell spoken aloud (endHiding), by `stealth.clear`, with the end of a fight that ran (services/initiative.ts endCombat), with the campaign or a restore, and when read once its map is no
 * longer the one the table is on or its token is gone. A Stealth check the DM asked for (services/rollRequests.ts) is kept here too. Every
 * page of who rolled a total is told as it is kept and as it ends: `stealth.kept`, `stealth.ended` (tellSheets).
 *
 * After a travel (services/travelPace.ts), while no fight runs: a fast pace takes 5 off the passive Perception of whoever travelled, and at a
 * normal or fast one their totals are kept and do not count (`standing`, `sneaking`). A character asleep in a broken long rest
 * (services/nightWatch.ts) is unaware.
 *
 * A passive Perception that cannot be read is null, never 10: a sheet with neither a Wisdom score nor a Perception bonus, a
 * stat block that neither names it in its senses nor lists the Perception skill, a creature of another game system.
 */

import type { Server } from 'socket.io';
import type { Prisma } from '@prisma/client';
import { allied, opposed, type Side } from '../utils/rules/effects/aura';
import { sidesOf } from './sides';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { effectiveGlobalIllumination } from '../utils/lightsDecide';
import { filterTokensByRole, getSpiritVisibility, playerSightOnLitMap, TIME_OF_DAY_SELECT, tokenSightOnLitMap, type PlaceSeen } from '../utils/spirit-layer';
import { shortOf } from '../utils/raycasting';
import { cellAt, cellCentre, tokenCentre, type GridType } from '../utils/tokenCentre';
import { SIZES, sizeWith, tokenDistanceFt, type ContextToken } from '../utils/rules/targetContext';
import { GRID_FRAME_SELECT } from '../validators/maps';
import { firstAid, type FirstAid } from './unconsciousStates';
import { sceneWith } from '../utils/sceneConditions';
import { formSensed, perceivesInvisible, sensesOf, sightSquares, type Viewer } from '../utils/visibilityRule';
import { normaliseGameSystem } from '../legacy/gameSystemAliases';
import {
  ABILITY_LABELS, abilityModifier, breakdown, FIFTH_EDITION_SKILLS, conditionsOnRollsMode, exhaustionRuleOf, fifthEditionSkillBreakdown,
  findSkill, formatModifier, skillLabel, passiveScore, rollModeFor, type Breakdown, type FifthEditionAbilityName, type RollModeReason, type SkillDefinition,
} from '../utils/rules/fifthEdition';
import type { TravelPace } from '../utils/rules/worldRules';
import { collectModifiers, formSenses, hasKnack, liveSenses, printedSenses, sensingSheet, rollReasons, sheetRollReasons, statTerms, type SourcedModifier } from '../utils/rules/effects/evaluate';
import { readEffects, type AbilityKey, type Effect, type Knack, type StatTarget } from '../utils/rules/effects/model';
import type { CheckRoll } from '../validators/checks';
import type { TypedRoll } from '../validators/typedRoll';
import { type SceneEffect } from '../validators/maps';
import type { PerceptionAsk, StealthClear, StealthRoll } from '../validators/stealth';
import { sheetIsDead } from '../utils/rules/hitPoints';
import { currentHpInPlay } from '../utils/characterHp';
import { getState } from '../websocket/initiativeState';
import type { AuthenticatedFields } from '../websocket/auth';
import type { Token } from '../websocket/shared';
import { bestEffort, campaignSockets, getSocketInstance, stillInCampaign } from '../websocket/utils';
import { asHidden, asHiddenOn, fogCoverOf, FOG_SELECT } from './fogCover';
import { auraHolderConscious, tokenHolderConscious, withAreaWalls } from './areaZones';
import { charmReason } from './bindingSources';
import { tellGms, toGms } from './falls';
import { rolledToken, rollForMember } from './dice';
import { skillCheck } from './effectClock';
import { sizeEffectsOn } from './effectSize';
import { inForce, mayName, termsReadBy } from './effects';
import { canControlToken } from './permissions';
import { typedExpression, typedWords, type Asked } from './typedRolls';
import { formCreatureOf, formOf, formViewOf } from './transform';
import { campaignSettings, incapacitatedRefusal, mapTokens, modeOf, surpriseSkipsTurn, type CampaignSettings, type EconomyActor, type Outcome } from './turnEconomy';
import { playsToken } from '../utils/standIns';
import { groupsOf } from '../utils/tokenGroups';
import { beforeFight } from './beforeFight';
import { paceName, slowedEyes, tooFastToSneak } from './travelPace';
import logger from '../utils/logger';

const refuse = (error: string) => ({ ok: false as const, error });

export type PerceptionMode = 'normal' | 'advantage' | 'disadvantage';
/** A passive Perception with its advantage or disadvantage counted; null where it cannot be read. `unaware`: it notices nothing, whatever the score. */
export interface Passive { score: number | null; mode: PerceptionMode; unaware?: true; /** What else counted in the score, by its label: the travel pace, and against a place or a hiding creature the scene's conditions. */ reasons?: string[] }
/** The same against one hiding creature: `byHearingOnly` where that one stands in darkness to the watcher, which the score does not count. */
export type PassiveAgainst = Passive & { byHearingOnly?: true };

// ── The comparison ──

/** Whether a creature notices a hidden one: only a passive Perception above the total, and never while unaware. Null where it is not known. */
export const notices = ({ score, unaware }: Pick<Passive, 'score' | 'unaware'>, stealth: number): boolean | null => (unaware ? false : score === null ? null : score > stealth);

type Noticing = Pick<PassiveAgainst, 'score' | 'unaware' | 'byHearingOnly'>;
/** One creature as the surprise rule reads it: its side, its Stealth total (null: it is not hiding) and its passive Perception; `against` one hiding opponent, by its token id, where the light on that one changes it. */
export interface Watcher { /** Never surprised while it is aware, by a feature. */ alert?: boolean; tokenId: string; mapId: string; side: Side; stealth: number | null; passive: Noticing; against?: (hidingId: string) => Noticing; /** What it was to those who did not notice it as it attacked before the fight; to anyone else it hides no more. */ ambush?: Ambush }
/** An attack out of hiding while no fight ran: the total, and by token id each opponent there that did not notice the attacker, as it stood then. */
export interface Ambush { total: number; missed: ReadonlyMap<string, Noticing> }

/** `unaware`: unconscious, petrified or asleep; `alert`: never surprised, by a feature; `notAllSneak`: some on the other side sneak, and one that does not is noticed. */
export type SurpriseReason = 'nobodySneaks' | 'notAllSneak' | 'noticed' | 'noneNoticed' | 'unaware' | 'alert' | 'unknown';
/** Why a creature is surprised or not; `surprised` null where that is unknown. Each opponent as `stealth.compare` names one: `total` null where it does not sneak, `notices` whether this creature notices it. */
export interface SurpriseWhy {
  tokenId: string;
  surprised: boolean | null;
  reason: SurpriseReason;
  opponents: Array<{ tokenId: string; total: number | null; passive: number | null; unaware?: true; byHearingOnly?: true; notices: boolean | null }>;
}

/** The surprise rule for each creature that has an opponent, and what it came to (surprisedOf). */
export function surpriseWhy(creatures: readonly Watcher[]): SurpriseWhy[] {
  return creatures.flatMap((c): SurpriseWhy[] => {
    const opponents = creatures.filter((o) => o.mapId === c.mapId && opposed(o.side, c.side)).map((o) => {
      const then = o.stealth === null ? o.ambush?.missed.get(c.tokenId) : undefined;
      const total = then ? o.ambush!.total : o.stealth;
      const { score, unaware, byHearingOnly } = then ?? (total === null ? { ...c.passive, byHearingOnly: undefined } : c.against?.(o.tokenId) ?? c.passive);
      return { tokenId: o.tokenId, total, passive: score, ...(unaware && { unaware }), ...(byHearingOnly && { byHearingOnly }), notices: total === null ? !unaware : notices({ score, unaware }, total) };
    });
    if (!opponents.length) return [];
    const because = (surprised: boolean | null, reason: SurpriseReason) => [{ tokenId: c.tokenId, surprised, reason, opponents }];
    if (opponents.some((o) => o.notices)) return because(false, opponents.every((o) => o.total === null) ? 'nobodySneaks' : opponents.some((o) => o.total === null) ? 'notAllSneak' : 'noticed');
    if (c.passive.unaware) return because(true, 'unaware');
    if (c.alert) return because(false, 'alert');
    return opponents.some((o) => o.notices === null) ? because(null, 'unknown') : because(true, 'noneNoticed');
  });
}

/**
 * Who is surprised: a creature with opponents that notices none of them. One that is not hiding is noticed by all but the unaware. A
 * creature whose opponents all hide and whose passive Perception is unknown is `unknown`. With no opponent there is no
 * threat to miss. `byHearingOnly`, left out for none: those not surprised only because they hear what they cannot see.
 */
export function surprisedOf(creatures: readonly Watcher[]): { surprised: string[]; unknown: string[]; byHearingOnly?: string[] } {
  const why = surpriseWhy(creatures);
  const ids = (of: readonly SurpriseWhy[]) => of.map((w) => w.tokenId);
  const alert = new Set(creatures.filter((c) => c.alert).map((c) => c.tokenId));
  const byHearingOnly = ids(why.filter((w) => {
    const noticed = w.opponents.filter((o) => o.notices);
    return noticed.length > 0 && noticed.every((o) => o.byHearingOnly) && !alert.has(w.tokenId);
  }));
  return { surprised: ids(why.filter((w) => w.surprised)), unknown: ids(why.filter((w) => w.surprised === null)), ...(byHearingOnly.length && { byHearingOnly }) };
}

// ── What a creature's numbers are ──

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The passive Perception a stat block's senses name ("darkvision 60 ft., passive Perception 13"), or null. */
export function sensesPassive(senses: unknown): number | null {
  const found = typeof senses === 'string' ? /\bpassive\s+(?:perception|wisdom\s*\(\s*perception\s*\))\s*:?\s*(\d{1,2})\b/i.exec(senses) : null;
  return found ? Number(found[1]) : null;
}

/** The bonus a stat block lists for a skill, under any spelling of its name and as a number or as text ("+6"), or null. */
export function listedSkill(block: Record<string, unknown>, skill: string): number | null {
  if (typeof block.skills === 'string') {
    const found = new RegExp(`\\b${skillLabel(skill)}\\s*([+-]?\\d{1,2})\\b`, 'i').exec(block.skills);
    return found ? Number(found[1]) : null;
  }
  const value = Object.entries(rec(block.skills)).find(([name]) => findSkill(name)?.key === skill)?.[1];
  return num(value) ?? (typeof value === 'string' && /^\s*[+-]?\d{1,2}\s*$/.test(value) ? Number(value) : null);
}

/** The stat block, or null where there is none or its numbers are another system's. */
export function fifthBlock(statBlock: unknown): Record<string, unknown> | null {
  if (!statBlock) return null;
  const block = rec(statBlock);
  return block.gameSystem === undefined || normaliseGameSystem(block.gameSystem) === 'FIFTH_EDITION' ? block : null;
}

/** A stat block's passive Perception as printed: its senses, else 10 and the Perception it lists; null for neither. */
export function blockPassive(statBlock: unknown): number | null {
  const block = fifthBlock(statBlock);
  if (!block) return null;
  const printed = sensesPassive(block.senses);
  if (printed !== null) return printed;
  const listed = listedSkill(block, 'perception');
  return listed === null ? null : passiveScore(listed);
}

/** A stat block's bonus with a skill: listed, else its ability's modifier; null for neither. */
export function blockSkill(statBlock: unknown, { key, ability }: Pick<SkillDefinition, 'key' | 'ability'>): number | null {
  const block = fifthBlock(statBlock);
  if (!block) return null;
  const score = num(rec(block.abilities)[ability]);
  return listedSkill(block, key) ?? (score === null ? null : abilityModifier(score));
}

/** How far a stat block says its creature senses, in feet; 0 for none. */
export const blockSenses = (statBlock: unknown): Record<'darkvision' | 'blindsight' | 'truesight', number> => printedSenses(fifthBlock(statBlock)?.senses);

/** Whether a 5E sheet says anything of a skill: its ability's score or the skill's own bonus. */
export function sheetHas(sheet: unknown, ability: FifthEditionAbilityName, skill: string): boolean {
  const s = rec(sheet);
  const entry = rec(rec(s.skills)[skill]);
  return num(rec(rec(s.stats)[ability]).score) !== null || num(entry.bonus) !== null;
}

const total = (targets: readonly StatTarget[], mods: readonly SourcedModifier[], sheet: unknown): number => statTerms(targets, mods, sheet).reduce((sum, t) => sum + t.amount, 0);
const PERCEPTION_TARGETS: StatTarget[] = ['skill.perception', 'check.wis', 'check.all'];

/** What the numbers are read from: the token, its character's sheet where it has one, and the table's effects on it. */
interface Creature { token: Token; character: { gameSystem: string | null; data: unknown } | null; applied: Effect[]; /** Asleep in a broken long rest. */ asleep?: true; /** What the travel pace takes from its passive Perception. */ pace?: { amount: number; label: string } }

/** Its features' and the table's effects' modifiers, as its passive Perception reads them. */
const modsOf = ({ character, applied }: Creature) => collectModifiers({ sheet: character?.data, applied, mind: character ? formOf(character.data)?.mind : undefined });
/** Dim light's disadvantage on its Perception by sight, or none for one who sees well in it. */
const dimFor = (creature: Creature): RollModeReason[] => (hasKnack(modsOf(creature), 'dimSight') ? [] : [DIM_LIGHT]);

/** The creatures of these tokens. `hiddenToo` false leaves out the effects only the GM knows of. */
async function creaturesOf(campaignId: string, tokens: readonly Token[], hiddenToo: boolean): Promise<Creature[]> {
  const ids = [...new Set(tokens.flatMap((t) => (t.characterId ? [t.characterId] : [])))];
  const before = beforeFight(campaignId);
  const [{ night }, slowed, characters, rows] = await Promise.all([
    before, slowedEyes(campaignId, tokens, before),
    prisma.character.findMany({ where: { id: { in: ids }, campaignId }, select: { id: true, gameSystem: true, data: true } }),
    prisma.activeEffect.findMany({
      where: { ...inForce(campaignId), ...(!hiddenToo && { hidden: false }), OR: [{ targetCharacterId: { in: ids } }, { targetTokenId: { in: tokens.map((t) => t.id) } }] },
      select: { effect: true, targetCharacterId: true, targetTokenId: true },
    }),
  ]);
  const byId = new Map(characters.map((c) => [c.id, c]));
  return tokens.map((token) => ({
    token,
    character: (token.characterId && byId.get(token.characterId)) || null,
    applied: rows.filter((r) => (token.characterId ? r.targetCharacterId === token.characterId : r.targetTokenId === token.id)).flatMap((r) => readEffects([r.effect]) ?? []),
    ...(!!token.characterId && night?.asleep.includes(token.characterId) && { asleep: true as const }),
    ...(slowed?.ids.has(token.id) && { pace: slowed }),
  }));
}

/** Whether a creature is unaware of its surroundings (SRD 5.1, Conditions: unconscious, petrified), 0 hit points and sleep among them. */
function isUnaware({ token, character, asleep }: Creature): boolean {
  if (asleep) return true;
  const sheet = character?.gameSystem === 'FIFTH_EDITION' ? character.data : null;
  const conditions = sheet ? rec(sheet).conditions : token.conditions;
  return !(sheet ? auraHolderConscious(sheet) : tokenHolderConscious(token))
    || (Array.isArray(conditions) && conditions.some((c) => typeof c === 'string' && c.trim().toLowerCase() === 'petrified'));
}

/** The passive Perception of a creature now. The ±5 of its conditions and effects, and of `extra` (the light on what it looks at), counts where the campaign counts conditions on rolls; `chosen`, the DM's word, always. */
export async function passivePerception(creature: Creature, table: CampaignSettings, chosen?: 'advantage' | 'disadvantage', extra: readonly RollModeReason[] = []): Promise<Passive> {
  const { token, character, applied } = creature;
  const sheet = character?.data;
  const form = character ? formOf(sheet) : null;
  const mods = collectModifiers({ sheet, applied, mind: form?.mind });
  const bonus = () => total([...PERCEPTION_TARGETS, 'passive.perception'], mods, sheet ?? {});
  let score: number | null;
  if (character && character.gameSystem !== 'FIFTH_EDITION') score = null;
  else if (form?.mind === 'own') {
    // Its own Wisdom and proficiencies in the creature's body (rules/transform.ts formView).
    const view = await formViewOf(sheet);
    score = view?.abilities.wis.from === 'own' ? passiveScore(view.skills.perception.bonus) + bonus() : null;
  } else if (character && !form) {
    // As fifthEditionPassiveBreakdown, without the ±5 it counts itself: that is worked out below, with the DM's word in it.
    score = sheetHas(sheet, 'wisdom', 'perception') ? passiveScore(fifthEditionSkillBreakdown(sheet, 'perception', mods).total) + (num(rec(sheet).passivePerceptionBonus) ?? 0) + total(['passive.perception'], mods, sheet) : null;
  } else {
    const printed = blockPassive(form ? (await formCreatureOf(sheet))?.statBlock : token.statBlock);
    score = printed === null ? null : printed + bonus();
  }

  const counts = conditionsOnRollsMode(table.automation) === 'auto';
  const sel = { kind: 'check' as const, ability: 'wis' as AbilityKey, skill: 'perception' };
  const conditions = character ? rec(sheet).conditions : token.conditions;
  const { mode, modifier } = rollModeFor({
    kind: 'check',
    ability: ABILITY_LABELS.wis.toLowerCase() as FifthEditionAbilityName,
    chosenMode: chosen,
    ...(counts && {
      conditions: Array.isArray(conditions) ? conditions : [],
      exhaustion: rec(sheet).exhaustionLevel,
      exhaustionRule: exhaustionRuleOf(table.rules),
      extra: [...(character ? sheetRollReasons(sheet, sel, mods) : rollReasons(sel, mods, {})), ...extra],
    }),
  });
  // SRD 5.1, Passive Checks: advantage adds 5, disadvantage subtracts 5.
  const pace = counts ? creature.pace : undefined;
  return { score: score === null ? null : score + modifier + (pace?.amount ?? 0) + (mode === 'advantage' ? 5 : mode === 'disadvantage' ? -5 : 0), mode, ...(isUnaware(creature) ? { unaware: true as const } : pace && { reasons: [pace.label] }) };
}

/** The passive Perception of each of these tokens by id, whatever it looks at. A sheet without a token goes as one (services/chase.ts). */
export async function passiveScores(campaignId: string, tokens: readonly Token[]): Promise<Map<string, Passive>> {
  const table = await campaignSettings(campaignId);
  return new Map(await Promise.all((await creaturesOf(campaignId, tokens, true)).map(async (c) => [c.token.id, await passivePerception(c, table)] as const)));
}

/** A creature's bonus with a skill, its effects' numbers in it, or null where neither its sheet nor its stat block gives one. */
async function skillBonus({ token, character, applied }: Creature, skill: SkillDefinition): Promise<Breakdown | null> {
  if (character && character.gameSystem !== 'FIFTH_EDITION') return null;
  const sheet = character?.data;
  const form = character ? formOf(sheet) : null;
  const mods = collectModifiers({ sheet, applied, mind: form?.mind });
  if (character && !form) return sheetHas(sheet, ABILITY_LABELS[skill.ability].toLowerCase() as FifthEditionAbilityName, skill.key) ? fifthEditionSkillBreakdown(sheet, skill.key, mods) : null;
  const base = form?.mind === 'own' ? (await formViewOf(sheet))?.skills[skill.key]?.bonus ?? null
    : blockSkill(form ? (await formCreatureOf(sheet))?.statBlock : token.statBlock, skill);
  return base === null ? null : breakdown([{ label: 'Stat block', amount: base }, ...statTerms([`skill.${skill.key}` as StatTarget, `check.${skill.ability}`, 'check.all'], mods, sheet ?? {})]);
}

// ── The totals ──

interface Kept { mapId: string; total: number; /** Who rolled it. */ by: string; /** By who rolled those it took the place of, their own total: their sheets show theirs until told of an end. */ before: ReadonlyMap<string, number> }
/** Campaign id → token id → its Stealth total and the map it was rolled on. */
const totals = new Map<string, Map<string, Kept>>();
/** Campaign id → token id → a creature's attack out of hiding while no fight ran: for who is surprised as one starts, and nothing else. `missed` is worked out after the attack is answered. */
const ambushes = new Map<string, Map<string, { mapId: string; total: number; missed: Promise<Ambush['missed']> }>>();
type Hiding = Pick<Token, 'id' | 'visible' | 'controlledBy' | 'characterId' | 'summon'>;

/** Whether a member's sheet shows a total these users rolled: their own alone. A player whose token was hidden from them since, or given to another, is told nothing of it. */
const readsTotal = ({ role, userId }: { role?: string; userId?: string }, token: Hiding, by: readonly string[]): boolean =>
  !!userId && by.includes(userId) && (role === 'GM' || (playsToken(userId, token) && token.visible !== false));

/** Tell every page of who rolled it of a total: kept, or ended where `kept` is null. */
function tellSheets(campaignId: string, token: Hiding, by: readonly string[], kept: StealthKept | null): void {
  void bestEffort('stealth.sheets', async () => {
    for (const s of stillInCampaign(await campaignSockets(getSocketInstance(), campaignId), campaignId)) {
      if (!readsTotal(s as unknown as AuthenticatedFields, token, by)) continue;
      if (kept) s.emit('stealth.kept', kept);
      else s.emit('stealth.ended', { tokenId: token.id });
    }
  });
}

/** `stealth.hiding`: every total kept on the map shown, for the GMs' pages: whoever rolled it. */
export interface StealthHiding { mapId: string | null; hidden: Array<{ tokenId: string; total: number }> }

const telling = new Set<string>();
/** Tell the GMs of every total kept as they stand now; many changes at once are told once. */
function tellHiding(campaignId: string): void {
  if (telling.has(campaignId)) return;
  telling.add(campaignId);
  setImmediate(() => {
    telling.delete(campaignId);
    void bestEffort('stealth.hiding', async () => {
      const view = await hidingNow(campaignId);
      await toGms(campaignId, 'stealth.hiding', (s) => s.emit('stealth.hiding', view));
    });
  });
}
export async function hidingNow(campaignId: string): Promise<StealthHiding> {
  const map = await shownMap(campaignId);
  return { mapId: map?.mapId ?? null, hidden: [...standing(campaignId, map)].map(([tokenId, total]) => ({ tokenId, total })) };
}

/** `stealth.kept`: a token's total as it stands now, to its roller. */
export interface StealthKept { tokenId: string; mapId: string; total: number }

const keptListeners = new Set<(campaignId: string, token: Token) => void>();
/** Hear of every total kept; the roller waits for the call, so a listener works later. The returned function stops it. */
export function onStealthKept(listener: (campaignId: string, token: Token) => void): () => void {
  keptListeners.add(listener);
  return () => { keptListeners.delete(listener); };
}

/** Whether one of these tokens of the map shown hides, its pace allowing it. */
export const anyHiding = async (campaignId: string, map: { mapId: string; tokens: readonly Token[] }, among: readonly Token[]): Promise<boolean> => {
  const { stands } = await sneaking(campaignId, map);
  return among.some((t) => stands.has(t.id));
};

/** The fight has started: who attacked before it counts no more. */
export function forgetAmbushes(campaignId: string): void {
  ambushes.delete(campaignId);
}

/** Keep a token's total in place of the one before. */
export function keepStealth(campaignId: string, { token, mapId }: { token: Token; mapId: string }, total: number, by: string): void {
  const kept = totals.get(campaignId) ?? new Map<string, Kept>();
  const old = kept.get(token.id);
  ambushes.get(campaignId)?.delete(token.id);
  const before = new Map(old?.mapId === mapId ? [...old.before, [old.by, old.total] as const] : []);
  before.delete(by);
  totals.set(campaignId, kept.set(token.id, { mapId, total, by, before }));
  tellSheets(campaignId, token, [by], { tokenId: token.id, mapId, total });
  tellHiding(campaignId);
  for (const listener of keptListeners) listener(campaignId, token);
  // After the answer, so that its time tells a player nothing of who watches.
  void bestEffort('stealth.view', () => sayInView(campaignId, mapId, token));
  void bestEffort('stealth.pace', () => sayTooFast(campaignId, token));
}

/** Forget a token's total, if it has one, and tell the sheets that show it. */
function endStealth(campaignId: string, token: Hiding): void {
  const old = totals.get(campaignId)?.get(token.id);
  if (!old) return;
  totals.get(campaignId)!.delete(token.id);
  tellSheets(campaignId, token, [...old.before.keys(), old.by], null);
  tellHiding(campaignId);
}

/** The totals a member rolled, of each token that still hides: their own, also where another's roll took its place, which they are not told. For a page that opens (`reactions.request_state`). */
export async function openStealth(campaignId: string, role: string | undefined, userId: string | undefined): Promise<StealthKept[]> {
  const map = await shownMap(campaignId);
  const stands = standing(campaignId, map);
  return (map?.tokens ?? []).flatMap((t) => {
    const kept = stands.has(t.id) ? totals.get(campaignId)!.get(t.id)! : null;
    const total = kept?.by === userId ? kept?.total : kept?.before.get(userId ?? '');
    return total !== undefined && readsTotal({ role, userId }, t, [userId!]) ? [{ tokenId: t.id, mapId: map!.mapId, total }] : [];
  });
}

/** Forget every total of a campaign, or with `party` those of the party's side on the map shown, and tell the sheets. */
export async function endAllStealth(campaignId: string, party = false): Promise<void> {
  const map = await shownMap(campaignId);
  const sides = party && map ? await sidesOf(campaignId, map.tokens) : null;
  for (const token of map?.tokens ?? []) {
    if (sides && sides.get(token.id) !== 'party') continue;
    endStealth(campaignId, token);
    ambushes.get(campaignId)?.delete(token.id);
  }
  if (!party) clearStealth(campaignId);
}

/** The table went to another map: the totals of the one before are gone, and the sheets that show them told so. */
export async function endStealthElsewhere(campaignId: string): Promise<void> {
  await bestEffort('stealth.map', async () => {
    const shown = await shownMap(campaignId);
    for (const [tokenId, a] of ambushes.get(campaignId) ?? []) if (a.mapId !== shown?.mapId) ambushes.get(campaignId)!.delete(tokenId);
    const left = [...new Set([...(totals.get(campaignId)?.values() ?? [])].map((t) => t.mapId))].filter((id) => id !== shown?.mapId);
    const maps = left.length ? await prisma.map.findMany({ where: { id: { in: left }, campaignId }, select: { id: true, tokens: true } }) : [];
    for (const map of maps) for (const token of readTokens(map.tokens)) if (totals.get(campaignId)?.get(token.id)?.mapId === map.id) endStealth(campaignId, token);
  });
}

/** Forget a campaign's Stealth totals (the end of the fight). */
export function clearStealth(campaignId: string): void {
  if (totals.delete(campaignId)) tellHiding(campaignId);
  ambushes.delete(campaignId);
}

/** Forget every campaign's (a restore replaces them all). */
export function clearAllStealth(): void {
  totals.clear();
  ambushes.clear();
}

/**
 * SRD 5.1, Hiding and Unseen Attackers: an attack, hit or miss, gives the position away, and so does a spell spoken aloud. By
 * `automation.standardActions`, which Hide goes by: not in `manual`; in `suggest` an attack ends it, and of a spell the DM is
 * told alone, for whether it was heard is theirs to say. Only the DMs read of it, and whoever rolled that total themselves has
 * `stealth.ended`, for the sheet that keeps it. The creature's player has not where the DM rolled it, in secret. No feature of SRD 5.1 lets a creature attack and stay hidden.
 */
export async function endHiding(campaignId: string, token: Pick<Token, 'id' | 'name' | 'visible' | 'controlledBy' | 'characterId' | 'summon'>, by: 'attack' | 'spell', target?: Token): Promise<void> {
  // Read before it is known whether the creature hides, so that the time the answer takes does not tell.
  const [settings, fast] = await Promise.all([campaignSettings(campaignId), tooFastToSneak(campaignId, [token as Token])]);
  const mode = modeOf(settings.automation, 'standardActions');
  const { total, mapId } = totals.get(campaignId)?.get(token.id) ?? {};
  if (total === undefined || mode === 'manual') return;
  if (by === 'spell' && mode === 'suggest') {
    void tellGms(campaignId, 'Hiding', `${token.name} cast a spell aloud: clear its Stealth of ${total} if it was heard.`, token.id);
    return;
  }
  endStealth(campaignId, token);
  // An ambush: the fight it opens has not started, and who did not notice it coming is still surprised. None by who travelled too fast to sneak.
  const ambush = by === 'attack' && !getState(campaignId).active && !fast?.ids.has(token.id);
  if (ambush) {
    const missed = missedBy(campaignId, mapId!, token.id, target?.id, total).catch((err: unknown) => {
      logger.error('Who did not notice an ambush could not be worked out', { err, campaignId });
      return new Map<string, Noticing>();
    });
    ambushes.set(campaignId, (ambushes.get(campaignId) ?? new Map()).set(token.id, { mapId: mapId!, total, missed }));
  }
  void tellGms(campaignId, 'Hiding', `${token.name} ${by === 'attack' ? 'attacked' : 'cast a spell aloud'} and is no longer hiding (Stealth ${total} cleared${ambush ? ', but it still counts for who is surprised as the fight starts' : ''}).${token.visible === false ? ' Its token is still hidden from the players.' : ''}`, token.id);
}

/**
 * The opponents that did not notice a hiding creature as it attacked, or of which nothing says: of those it concerned, which are the target's
 * group and whoever no wall keeps from seeing the attacker. A room further on learns of the attack or not as the fight goes.
 */
async function missedBy(campaignId: string, mapId: string, attackerId: string, targetId: string | undefined, total: number): Promise<Ambush['missed']> {
  const [map, frame] = await Promise.all([litMap(campaignId, mapId, { evenUnlit: true }), mapTokens(campaignId, mapId, true)]);
  const creatures = (frame?.tokens ?? []).filter((t) => t.type !== 'object');
  const attacker = creatures.find((t) => t.id === attackerId);
  if (!map || !attacker) return new Map();
  const sides = await sidesOf(campaignId, creatures);
  const opponents = creatures.filter((t) => opposed(sides.get(t.id)!, sides.get(attackerId)!));
  const struck = new Set(groupsOf(opponents, frame!).find((g) => g.some((t) => t.id === targetId)));
  const judged = new Set([attackerId]);
  const at = tokenCentre(attacker, map);
  const concerned = (await creaturesOf(campaignId, opponents, true)).filter((c) => struck.has(c.token) || placesForDm({ ...map, lines: true }, c, judged)(at) !== 'blocked').map((c) => c.token);
  const { against } = await passivesOf(campaignId, concerned, await campaignSettings(campaignId), undefined, { mapId, hiding: [attackerId] });
  return new Map(concerned.map((t) => [t.id, against(t.id, attackerId)] as const).filter(([, passive]) => notices(passive, total) !== true));
}

/** The map the table is on and its tokens, or null for none. */
export async function shownMap(campaignId: string): Promise<{ mapId: string; tokens: Token[] } | null> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const map = campaign?.currentMapId ? await prisma.map.findFirst({ where: { id: campaign.currentMapId, campaignId }, select: { id: true, tokens: true } }) : null;
  return map && { mapId: map.id, tokens: readTokens(map.tokens) };
}

/** The totals that still stand on the map shown, token id → total; the stale ones are dropped here. */
function standing(campaignId: string, map: { mapId: string; tokens: readonly Token[] } | null): Map<string, number> {
  const kept = totals.get(campaignId);
  const here = new Set(map?.tokens.map((t) => t.id));
  for (const [tokenId, t] of kept ?? []) if (t.mapId !== map?.mapId || !here.has(tokenId)) kept!.delete(tokenId);
  return new Map([...(kept ?? [])].map(([tokenId, t]) => [tokenId, t.total]));
}

/**
 * The totals that count on the map shown: those that stand, without those of who travels at a pace nobody sneaks at (`held` has them, and `pace`
 * names it). By `automation.standardActions`, which Hide goes by: in `manual` every total counts.
 */
async function sneaking(campaignId: string, map: { mapId: string; tokens: readonly Token[] } | null): Promise<{ stands: Map<string, number>; held: ReadonlyMap<string, number>; pace?: TravelPace }> {
  const hiding = map?.tokens.filter((t) => totals.get(campaignId)?.has(t.id)) ?? [];
  const fast = hiding.length > 0 ? await paceHolds(campaignId, hiding) : null;
  const stands = standing(campaignId, map);
  const held = new Map([...stands].filter(([id]) => fast?.ids.has(id)));
  for (const id of held.keys()) stands.delete(id);
  return { stands, held, ...(held.size > 0 && { pace: fast!.pace }) };
}

/** Who of these travels at a pace nobody sneaks at, where the campaign applies it. */
const paceHolds = async (campaignId: string, tokens: readonly Token[]) =>
  (modeOf((await campaignSettings(campaignId)).automation, 'standardActions') === 'manual' ? null : tooFastToSneak(campaignId, tokens));

/** Whether this creature's total counts for nothing now, its travel pace being too fast to sneak. */
export const sneaksTooFast = async (campaignId: string, token: Token): Promise<boolean> => (await paceHolds(campaignId, [token]))?.ids.has(token.id) ?? false;

/** Tells the DMs of a total kept that does not count, its creature travelling too fast to sneak; nobody else. */
async function sayTooFast(campaignId: string, token: Token): Promise<void> {
  const fast = await paceHolds(campaignId, [token]);
  if (fast?.ids.has(token.id)) await tellGms(campaignId, 'Hiding', `${token.name} hides, but the group travels at a ${fast.pace} pace and does not sneak: its Stealth counts once you clear the pace.`, token.id);
}

/** One answer whether a token is another's, hidden or not there: it tells nobody which. */
export const NOT_YOURS = 'You can only do that for your own token on the map shown';

/** The token on the map shown, if the actor may act for it and, a player, is sent it. */
async function ownToken(actor: EconomyActor, tokenId: string): Promise<Outcome<{ token: Token; mapId: string }>> {
  const map = await shownMap(actor.campaignId);
  const token = map?.tokens.find((t) => t.id === tokenId);
  if (actor.role === 'GM') return token ? { ok: true, token: await asHiddenOn(actor.campaignId, map!.mapId, token), mapId: map!.mapId } : refuse('That token is not on the map the table is on');
  if (!token || !canControlToken(actor.role, token, actor.userId) || !(await rolledToken(actor, tokenId, map!.mapId))) return refuse(NOT_YOURS);
  return { ok: true, token, mapId: map!.mapId };
}

// ── The light ──

const DIM_LIGHT: RollModeReason = { label: 'Dim light', effect: 'dis' };
/** It does not change the roll: whether the thing can only be seen is the DM's to say. */
const DARKNESS: RollModeReason = { label: 'Darkness', effect: 'fail', conditional: 'for what can only be seen' };

/** The map as light and sight are judged on it, the time of day and its areas counted; null where its lighting is off, or with `evenUnlit` all of it lit, so its walls, fog and magical darkness alone count. `tokens`: as they stood at another moment. */
async function litMap(campaignId: string, mapId: string, { tokens, evenUnlit = false }: { tokens?: readonly Token[]; evenUnlit?: boolean } = {}) {
  const map = await prisma.map.findFirst({
    where: { id: mapId, campaignId },
    select: { id: true, tokens: true, lightingEnabled: true, globalIllumination: true, wallSegments: true, lights: true, feetPerSquare: true, ...FOG_SELECT, campaign: { select: TIME_OF_DAY_SELECT } },
  });
  if (!map || !(map.lightingEnabled || evenUnlit)) return null;
  const standing = await asHidden(campaignId, map, tokens ? [...tokens] : readTokens(map.tokens));
  return { ...(await withAreaWalls({ ...map, tokens: toJson(standing) as Prisma.JsonValue })), globalIllumination: !map.lightingEnabled || effectiveGlobalIllumination(map.globalIllumination, map.campaign) };
}
/** `ownDarkness: false`: the magical darkness a creature stands in is not counted against what it sees (sightReasons). `lines`: few places are asked of each of many (tokenSightOnLitMap). */
type LitMap = NonNullable<Awaited<ReturnType<typeof litMap>>> & { bearers?: ReadonlySet<string>; ownDarkness?: false; lines?: true };

/** Magical darkness doesn't impede a devil's darkvision (SRD 5.1, Monsters: Devils); the warlock's invocation of that name does more (`normalInDark`). */
const seesThroughDarkness = (statBlock: unknown): boolean => {
  const traits = fifthBlock(statBlock)?.traits;
  return Array.isArray(traits) && traits.some((t) => /^\s*devil['’]s sight\b/i.test(String(rec(t).name ?? '')));
};

/** A token with the senses of its stat block where it carries less: one placed from the library has none of its own. For what the DM alone reads. */
function withBlockSenses(token: Token, feetPerSquare: number | null): Token {
  if (token.characterId) return token;
  const { darkvision, blindsight, truesight } = blockSenses(token.statBlock);
  const farther = (own: number | undefined, feet: number) => Math.max(own ?? 0, feet / (feetPerSquare || 5));
  return { ...token, sightRadius: farther(token.sightRadius, darkvision), blindsightRadius: farther(token.blindsightRadius, blindsight), truesightRadius: farther(token.truesightRadius, truesight), ...(seesThroughDarkness(token.statBlock) && { ignoresMagicalDarkness: true }) };
}

/**
 * How a creature sees places on the map, from these tokens (its own among them). One that sees normally in darkness (`normalInDark`,
 * Devil's Sight) has that reach as darkvision on its token, for the map: here its darkvision is what else gives it, unless the DM set farther.
 */
function sightOf(map: LitMap, token: Token, creature: Pick<Creature, 'character' | 'applied'>, tokens: Token[]): (place: { x: number; y: number }) => PlaceSeen {
  const { all, normal } = sensingToken(map, token, creature);
  return tokenSightOnLitMap(all, [...tokens.filter((t) => t.id !== token.id), all], map.wallSegments, map, map.lights, map.globalIllumination, normal, map.ownDarkness !== false, map.lines);
}

/** The token with every sense the creature has now (`all`), and how far, in squares, it sees normally in darkness (`normal`), as sightOf has them. */
function sensingToken(map: LitMap, token: Token, { character, applied }: Pick<Creature, 'character' | 'applied'>): { all: Token; normal: number } {
  const sheet = character?.gameSystem === 'FIFTH_EDITION' ? character.data : undefined;
  const sensing = sensingSheet(sheet);
  // In a form, the form's special senses stand in place of the token's and the sheet's own (utils/visibilityRule.ts formSensed).
  const own = formSensed(token);
  const given = collectModifiers({ sheet: sensing, applied }).flatMap(({ modifier: m }) => (m.kind === 'sense' ? [m] : []));
  const senses = given.filter((m) => m.sense === 'darkvision');
  const squares = (feet: Array<number | null>) => Math.max(0, ...feet.map((f) => f ?? 0)) / (map.feetPerSquare || 5);
  const normal = squares(senses.filter((m) => m.normalInDark).map((m) => m.feet));
  const eyes = normal > 0 && sightSquares(own) <= normal
    ? { ...own, effectSightRadius: 0, sightRadius: squares([num(rec(sensing).darkvisionFeet), ...senses.filter((m) => !m.normalInDark).map((m) => m.feet)]) }
    : own;
  // A form's senses, True Seeing and the like (effects/evaluate.ts liveSenses): beside what the token carries, the farthest counting.
  const live = liveSenses(sheet, applied);
  const farther = (own: number | undefined, feet: number) => Math.max(own ?? 0, squares([feet]));
  const all = {
    ...eyes, truesightRadius: farther(eyes.truesightRadius, live.truesight), blindsightRadius: farther(eyes.blindsightRadius, live.blindsight),
    sightRadius: farther(eyes.sightRadius, formSenses(sheet).darkvision),
  };
  return { all, normal };
}

/** How a creature sees places on the map, for the DM. Lights are carried by the tokens shown on its plane, as the map draws them, and by those of `judged`, hidden or not. */
function placesForDm(map: LitMap, creature: Creature, judged: ReadonlySet<string>, shownBearers = false): (place: { x: number; y: number }) => PlaceSeen {
  const tokens = readTokens(map.tokens);
  const viewer = tokens.find((t) => t.id === creature.token.id);
  if (!viewer) return () => 'clear';
  const bearers = new Set(tokens.filter((t) => t.layer === viewer.layer && (!shownBearers || t.visible !== false)).map((t) => t.id));
  return sightOf({ ...map, bearers }, withBlockSenses(viewer, map.feetPerSquare), creature, tokens.filter((t) => t.layer === viewer.layer && (t.visible || judged.has(t.id))));
}

/** placesForDm for the squares the tokens of `judged` stand on. */
function sightForDm(map: LitMap, creature: Creature, judged: ReadonlySet<string>, shownBearers = false): (tokenId: string) => PlaceSeen {
  const sees = placesForDm(map, creature, judged, shownBearers);
  const tokens = readTokens(map.tokens);
  return (tokenId) => {
    const at = tokens.find((t) => t.id === tokenId);
    return at ? sees(tokenCentre(at, map)) : 'clear';
  };
}

/** Whether a creature is blinded, or invisible: its sheet's conditions, or its token's without one, and those its effects give. */
const isBlinded = (creature: Creature): boolean => hasCondition(creature, 'blinded');
const isInvisible = (creature: Creature): boolean => hasCondition(creature, 'invisible');
function hasCondition({ token, character, applied }: Creature, condition: string): boolean {
  const own = character ? rec(character.data).conditions : token.conditions;
  const names = [...(Array.isArray(own) ? own : []), ...applied.flatMap((e) => e.modifiers.flatMap((m) => (m.kind === 'condition' ? [m.condition] : [])))];
  return names.some((c) => typeof c === 'string' && c.trim().toLowerCase() === condition);
}

/** Whether a place is within a creature's blindsight, which is not sight: neither light nor what hinders the eyes counts there. For what the DM alone reads. */
function feltBy(map: LitMap, creature: Creature): (place: { x: number; y: number }) => boolean {
  const viewer = readTokens(map.tokens).find((t) => t.id === creature.token.id);
  const reach = viewer ? (formSensed(withBlockSenses(viewer, map.feetPerSquare)).blindsightRadius ?? 0) * map.gridSize : 0;
  if (!viewer || reach <= 0) return () => false;
  const eye = tokenCentre(viewer, map);
  return (place) => Math.hypot(place.x - eye.x, place.y - eye.y) <= reach;
}

/**
 * How a creature's passive Perception finds places (hiding creatures, traps): placesForDm, but to a blinded one every place is dark that
 * its blindsight does not reach (SRD 5.1, Blinded). With the map's lighting off, that is all that counts.
 */
function noticingOf(map: LitMap, creature: Creature, judged: ReadonlySet<string>): (place: { x: number; y: number }) => PlaceSeen {
  if (!isBlinded(creature)) return map.lightingEnabled ? placesForDm(map, creature, judged) : () => 'clear';
  const felt = feltBy(map, creature);
  return (place) => (felt(place) ? 'clear' : 'dark');
}

/** Whether a creature has another in its line of sight, as the DM knows it: no wall between them, and not in a darkness it cannot see into. Without dynamic lighting the walls count all the same. */
export async function inLineOfSight(campaignId: string, mapId: string, viewerId: string, targetId: string): Promise<boolean> {
  const map = await litMap(campaignId, mapId, { evenUnlit: true });
  const viewer = map && readTokens(map.tokens).find((t) => t.id === viewerId);
  if (!viewer) return false;
  const [creature] = await creaturesOf(campaignId, [viewer], true);
  const seen = sightForDm(map, creature, new Set([targetId]))(targetId);
  return seen === 'clear' || seen === 'dim';
}

/**
 * Which of `viewers` can see `target` on the map with its tokens as given (before a move, services/reactions.ts): light, walls, darkness
 * and fog, each with its own senses. Null where the map's lighting is off and nothing says. For the server's own decisions: what is hidden counts,
 * but not the darkness or fog on a hidden token for a creature a player controls, who would miss a card and not be told why.
 */
export async function whoSees(campaignId: string, mapId: string, tokens: readonly Token[], viewers: readonly Token[], target: Token): Promise<ReadonlySet<string> | null> {
  const map = await litMap(campaignId, mapId, { tokens });
  if (!map) return null;
  const creatures = await creaturesOf(campaignId, viewers, true);
  return new Set(creatures.filter((c) => ['clear', 'dim'].includes(sightForDm(map, c, new Set([target.id]), !!c.token.controlledBy)(target.id))).map((c) => c.token.id));
}

/** One that looks, and those it may see. */
export interface Looking { viewer: Token; targets: readonly Token[] }

/** Whether a creature is dead, as far as it is a threat: at 0 hit points, or for one a player plays by its sheet alone (rules/hitPoints.ts sheetIsDead). */
function isOut({ token, character }: Creature, played: boolean): boolean {
  if (character?.gameSystem !== 'FIFTH_EDITION') return typeof token.hp?.current === 'number' && token.hp.current <= 0;
  return sheetIsDead(character.data) || (!played && (currentHpInPlay(rec(character.data).hp) ?? 1) <= 0);
}

/** Of these tokens, the creatures that are a threat still (isOut). */
export async function livingOf(campaignId: string, tokens: readonly Token[], played: ReadonlySet<string>): Promise<Token[]> {
  return (await creaturesOf(campaignId, tokens, true)).filter((c) => !isOut(c, played.has(c.token.id))).map((c) => c.token);
}

/**
 * Of each viewer, the targets it sees on the map the table is on, for what the DM alone is told (services/encounters.ts): the light, the
 * walls, darkness and fog with its own senses, as inLineOfSight, any part of the target's space enough, as attackSight. An
 * unconscious, petrified or blinded viewer sees nobody, an invisible target is seen by who perceives it, and one that hides only by who notices it
 * (notices). The dead neither see nor are seen: a creature at 0 hit points, a character of `played` by its sheet. What the DM hides counts on
 * both sides. Null where the map's lighting is off and nothing says.
 *
 * Gives way to the server's other work between two viewers: each has a line of sight of its own to work out.
 */
export async function whoSeesWhom(campaignId: string, mapId: string, looking: readonly Looking[], played: ReadonlySet<string>): Promise<Map<string, Set<string>> | null> {
  const map = await litMap(campaignId, mapId);
  if (!map) return null;
  const tokens = readTokens(map.tokens);
  const all = [...new Map(looking.flatMap((l) => [l.viewer, ...l.targets]).map((t) => [t.id, t])).values()];
  const creatures = new Map((await creaturesOf(campaignId, all, true)).map((c) => [c.token.id, c]));
  const out = new Set([...creatures.values()].filter((c) => isOut(c, played.has(c.token.id))).map((c) => c.token.id));
  const { stands } = await sneaking(campaignId, { mapId, tokens });
  const hiding = all.filter((t) => stands.has(t.id)).map((t) => t.id);
  const passives = hiding.length > 0
    ? await passivesOf(campaignId, looking.filter((l) => l.targets.some((t) => stands.has(t.id))).map((l) => l.viewer), await campaignSettings(campaignId), undefined, { mapId, hiding })
    : null;
  const judged = new Set(all.map((t) => t.id));
  const places = new Map(tokens.map((t) => [t.id, t]));
  const seen = new Map<string, Set<string>>();
  for (const { viewer, targets } of looking) {
    const creature = creatures.get(viewer.id)!;
    const standsThere = places.get(viewer.id);
    const sees = new Set<string>();
    seen.set(viewer.id, sees);
    if (!standsThere || out.has(viewer.id) || isUnaware(creature) || isBlinded(creature)) continue;
    const place = placesForDm({ ...map, lines: true }, creature, judged);
    const eye = tokenCentre(standsThere, map);
    const senses: Viewer = { cx: eye.x, cy: eye.y, sight: { points: [] }, selfPx: 0, ...sensesOf(sensingToken(map, withBlockSenses(standsThere, map.feetPerSquare), creature).all, map.gridSize) };
    for (const { id } of targets) {
      const target = places.get(id);
      if (!target || out.has(id) || target.layer !== standsThere.layer) continue;
      if (isInvisible(creatures.get(id)!) && !perceivesInvisible(senses, tokenCentre(target, map))) continue;
      if (!spaceOf(target, map).some((at) => ['clear', 'dim'].includes(place(at)))) continue;
      if (stands.has(id) && notices(passives!.against(viewer.id, id), stands.get(id)!) !== true) continue;
      sees.add(id);
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  return seen;
}

/** The middle of a creature's space and a point near each of its corners: one that looks round a corner with a part of it is no unseen one. */
const spaceOf = (token: Token, map: LitMap): Array<{ x: number; y: number }> => {
  const middle = tokenCentre(token, map);
  const [dx, dy] = [token.size?.width ?? 1, token.size?.height ?? 1].map((side) => side * map.gridSize * 0.4);
  return [middle, ...[[-dx, -dy], [dx, -dy], [-dx, dy], [dx, dy]].map(([x, y]) => ({ x: middle.x + x, y: middle.y + y }))];
};

/** Who does not see whom in an attack. */
export interface AttackSight { targetUnseen: boolean; attackerUnseen: boolean }

/**
 * Whether the attacker and its target see each other (SRD 5.1, Unseen Attackers and Targets): walls, light, magical darkness and
 * fog, each by its own senses, with the map's lighting off the walls and areas alone. What a condition says (Blinded, Invisible) is the asker's to count.
 *
 * Whoever reads the roll reads its mode, so nothing the DM hides counts but in an attack the GMs alone read (`secret`): not an area
 * for the DM alone, nor the light of a hidden creature or an effect a player is not sent, nor, as in sightReasons, whether a DM's creature sees out of
 * the magical darkness it stands in. Null where one of the two is itself hidden or shown as a mere shape in an open attack.
 */
export async function attackSight(actor: EconomyActor, mapId: string, attackerId: string, targetId: string, secret: boolean): Promise<AttackSight | null> {
  const map = await litMap(actor.campaignId, mapId, { evenUnlit: true });
  if (!map) return null;
  // One under the painted fog stands hidden there already (litMap).
  const all = readTokens(map.tokens);
  const [attacker, target] = [attackerId, targetId].map((id) => all.find((t) => t.id === id));
  if (!attacker || !target || attacker.id === target.id) return null;
  // A secret attack's roll goes to the attacker's player too.
  const gmsAlone = secret && actor.role === 'GM' && !attacker.controlledBy;
  if (!gmsAlone && [attacker, target].some((t) => t.visible === false || t.obscured === true)) return null;
  const sent: Token[] = actor.role === 'GM' ? all.filter((t) => gmsAlone || t.visible !== false)
    : filterTokensByRole(await fogCoverOf(actor.campaignId, map), map.tokens, actor.role ?? 'PLAYER', await getSpiritVisibility(actor.campaignId, actor.userId), actor.userId, undefined, map.sides);
  const creatures = await creaturesOf(actor.campaignId, [attacker, target], gmsAlone);
  const sees = ([creature, other]: [Creature, Token]): boolean => {
    const viewer = creature.token;
    const bearers = new Set(sent.filter((t) => t.layer === viewer.layer).map((t) => t.id));
    const read: LitMap = { ...map, bearers, ...(!gmsAlone && !viewer.controlledBy && { ownDarkness: false as const }) };
    const place = sightOf(read, withBlockSenses(viewer, map.feetPerSquare), creature, sent.filter((t) => t.layer === viewer.layer));
    return spaceOf(other, map).some((at) => ['clear', 'dim'].includes(place(at)));
  };
  return { targetUnseen: !sees([creatures[0], target]), attackerUnseen: !sees([creatures[1], attacker]) };
}

/**
 * The same for a player's token, from what that player is sent alone. Null for a target they are not sent or whose square none of
 * their tokens makes out (their own in the dark): nothing about it, not even that it is there. The same is worked out before either
 * answer, for the viewer's own place where there is no target to judge, so the time it takes does not tell either.
 */
async function sightForPlayer(actor: EconomyActor, map: LitMap, creature: Creature, targetId: string): Promise<PlaceSeen | null> {
  const role = actor.role ?? 'PLAYER';
  const [cover, spirit] = await Promise.all([fogCoverOf(actor.campaignId, map), getSpiritVisibility(actor.campaignId, actor.userId)]);
  const tokens = filterTokensByRole(cover, map.tokens, role, spirit, actor.userId, undefined, map.sides);
  const [viewer, target] = [creature.token.id, targetId].map((id) => tokens.find((t) => t.id === id));
  if (!viewer) return null;
  const judged = target ?? { ...viewer, controlledBy: null };
  const at = tokenCentre(judged, map);
  const own = playerSightOnLitMap(tokens, actor.userId, map.wallSegments, map, map.lights, map.globalIllumination);
  const [sent, madeOut, seen] = [own.seesToken(judged), own.seesPoint(at.x, at.y), sightOf(map, viewer, creature, tokens)(at)];
  return target && sent && madeOut ? seen : null;
}

// ── The scene ──

const NOT_COUNTED = 'only you know of it: a public roll does not count it';

/** The scene's conditions with an effect, on this map. */
const sceneOf = async (campaignId: string, mapId: string, effect: SceneEffect) =>
  sceneWith((await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: { sceneConditions: true } }))?.sceneConditions, effect);

/**
 * What the light on the target's square and the scene's conditions give a Perception check that looks at it. In darkness it is no
 * check by sight, and the scene says nothing; nor, in the DM's checks, of a target within the creature's blindsight. A condition the players do not know of counts in a check the GMs alone read
 * (`secret`); in the DM's public one it is a reason that waits, which only the DM's own answer holds, and a player's never has it.
 */
async function sightReasons(actor: EconomyActor, mapId: string, viewer: Token, targetId: string, secret: boolean): Promise<RollModeReason[]> {
  if (viewer.id === targetId || conditionsOnRollsMode((await campaignSettings(actor.campaignId)).automation) !== 'auto') return [];
  // Read whatever the target is, so that it tells a player nothing of one they are not sent.
  const scene = (await sceneOf(actor.campaignId, mapId, 'sightPerceptionDisadvantage')).flatMap((c): RollModeReason[] =>
    c.shown || (actor.role === 'GM' && secret) ? [{ label: c.label, effect: 'dis' }]
      : actor.role === 'GM' ? [{ label: c.label, effect: 'dis', conditional: NOT_COUNTED }] : []);
  const isGm = actor.role === 'GM';
  // Blindsight counts on an unlit map too.
  const map = await litMap(actor.campaignId, mapId, { evenUnlit: isGm && scene.length > 0 });
  if (!map) return scene;
  const [creature] = await creaturesOf(actor.campaignId, [viewer], isGm);
  if (isGm) {
    const target = readTokens(map.tokens).find((t) => t.id === targetId);
    if (target && feltBy(map, creature)(tokenCentre(target, map))) return [];
    if (!map.lightingEnabled) return scene;
  }
  // The DM's creature in a public roll: whether it sees out of the darkness it stands in would tell of its senses, so that is not judged there.
  const read: LitMap = isGm && !secret && !viewer.controlledBy ? { ...map, ownDarkness: false } : map;
  const seen = isGm ? sightForDm(read, creature, new Set([targetId]))(targetId) : await sightForPlayer(actor, map, creature, targetId);
  return seen === 'dim' ? [...dimFor(creature), ...scene] : seen === 'dark' ? [DARKNESS] : scene;
}

// ── The events ──

/** Roll a token's check with a skill, its bonus read by the server. `hiddenToo`: the GMs alone read the roll, so what only they know of counts; anyone else's would tell them of it. */
/** The expression of that check, as it is rolled; `rolling` false: only asked, for dice thrown by hand. */
async function skillThrow(
  campaignId: string, token: Token, skill: SkillDefinition, asked: Pick<StealthRoll, 'mode' | 'bonus'>, hiddenToo: boolean, more?: readonly RollModeReason[], rolling = true,
): Promise<Outcome<Awaited<ReturnType<typeof skillCheck>>>> {
  const [creature] = await creaturesOf(campaignId, [token], hiddenToo);
  const worked = await skillBonus(creature, skill);
  const bonus = worked?.total ?? asked.bonus ?? null;
  if (bonus === null) return refuse(`This creature has no ${skill.label} bonus to read: the DM can give one`);
  const d20 = asked.mode === 'advantage' ? '2d20kh1' : asked.mode === 'disadvantage' ? '2d20kl1' : '1d20';
  const made = await skillCheck(campaignId, token, skill.key, skill.ability, `${d20}${formatModifier(bonus)}`, hiddenToo, more, rolling);
  return { ok: true, ...made, terms: worked ? [...worked.terms, ...(made.terms ?? [])] : undefined };
}

async function rollSkill(
  io: Server, actor: EconomyActor, { token, mapId }: { token: Token; mapId: string }, skill: SkillDefinition, asked: Pick<StealthRoll, 'mode' | 'bonus' | 'typed'>,
  { secret, hiddenToo, more }: { secret?: boolean; hiddenToo: boolean; more?: readonly RollModeReason[] },
): Promise<Outcome<{ total: number; rollId: string; mode: PerceptionMode; reasons: RollModeReason[] }>> {
  // A typed total holds its bonus and whatever else counted: the player rolled it.
  const { typed } = asked;
  const thrown = typed ? { ok: true as const, expression: typedExpression(typed), floor: undefined, ruled: undefined, terms: undefined }
    : await skillThrow(actor.campaignId, token, skill, asked, hiddenToo, more);
  if (!thrown.ok) return thrown;
  const { expression, floor, ruled, terms } = thrown;
  const rolled = await rollForMember(io, actor, {
    expression,
    terms: await termsReadBy(actor.campaignId, actor, { targetCharacterId: token.characterId ?? null, targetTokenId: token.id }, terms),
    characterName: token.name,
    purpose: `${skill.label}${typed ? typedWords(typed) : ''}`,
    kind: 'check',
    tokenId: token.id,
    mapId,
    ...(secret !== undefined && { secret }),
  }, undefined, undefined, undefined, undefined, floor);
  if (!rolled.ok) return refuse(rolled.error);
  return { ok: true, total: rolled.roll.result, rollId: rolled.roll.id, mode: ruled?.mode ?? asked.mode ?? 'normal', reasons: ruled?.reasons ?? [] };
}

const skillOf = (key: string): SkillDefinition => FIFTH_EDITION_SKILLS.find((s) => s.key === key)!;

/** A Medicine check on another character's token (unconsciousStates.ts firstAid): within 5 feet, by a creature that can act. */
async function aidOf(io: Server, actor: EconomyActor, { token, mapId }: { token: Token; mapId: string }, targetId: string, total: number): Promise<FirstAid | null> {
  const map = await prisma.map.findFirst({ where: { id: mapId, campaignId: actor.campaignId }, select: { ...GRID_FRAME_SELECT, tokens: true, feetPerSquare: true, diagonalRule: true } });
  const target = map && readTokens(map.tokens).find((t) => t.id === targetId);
  if (!map || !target?.characterId || target.id === token.id || target.characterId === token.characterId) return null;
  if ((await incapacitatedRefusal(actor.campaignId, actor.role, token)).refusal) return null;
  const frame = { ...map, feetPerSquare: map.feetPerSquare ?? 5, diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' as const : 'flat' as const, gridType: map.gridType as GridType, tokens: [] };
  return firstAid(io, actor.campaignId, actor.userId, target.characterId, total, tokenDistanceFt(token, target, frame) <= 5);
}

/**
 * Roll a token's check with any skill. A `targetTokenId` is what a Perception check looks at: the light on its square, as this token
 * sees it, and the scene's conditions count (the head of this file); a social check names the advantage of a charmer on the creature it charmed (bindingSources.ts). A target a player is not sent is no target, with the same answer. The roll goes to the
 * table as any other and names neither target nor reason; a player is told only what the light and the shown conditions give, for an effect's name may be
 * one they are not told (services/effects.ts projectEffects).
 */
export async function rollCheck(io: Server, actor: EconomyActor, data: CheckRoll, /** The total thrown by hand. */ typed?: TypedRoll): Promise<Outcome<{ tokenId: string; skill: string; total: number; rollId: string; mode: PerceptionMode; reasons: RollModeReason[]; firstAid?: FirstAid }>> {
  const gm = actor.role === 'GM';
  if (data.bonus !== undefined && !gm) return refuse('Only the DM can give the bonus');
  if (data.secret !== undefined && !gm) return refuse('Only the DM can roll a check in secret');
  const found = await ownToken(actor, data.tokenId);
  if (!found.ok) return found;
  if (found.token.type === 'object') return refuse('An object makes no check');
  if (gm && data.targetTokenId !== undefined && !(await ownToken(actor, data.targetTokenId)).ok) return refuse('That target is not on the map the table is on');
  // As services/dice.ts: a hidden token's roll is secret unless the DM says otherwise.
  const secret = data.secret ?? (found.token.visible === false ? true : undefined);
  // One a player cannot name, under the manual fog too, counts as one that is not there: the light on its square would tell of it.
  const target = data.targetTokenId === undefined || (await mayName(actor, data.targetTokenId)) ? data.targetTokenId : '';
  const more = data.skill === 'perception' && target !== undefined ? await sightReasons(actor, found.mapId, found.token, target, secret === true)
    : target !== undefined ? await charmReason(actor, found.mapId, found.token, target, data.skill) : [];
  const rolled = await rollSkill(io, actor, found, skillOf(data.skill), { ...data, typed }, { secret, hiddenToo: gm && secret === true, more });
  if (!rolled.ok) return rolled;
  const aid = data.skill === 'medicine' && target ? await aidOf(io, actor, found, target, rolled.total) : null;
  return { ok: true, tokenId: data.tokenId, skill: data.skill, total: rolled.total, rollId: rolled.rollId, mode: rolled.mode, reasons: gm ? rolled.reasons : more, ...(aid && { firstAid: aid }) };
}

/** Roll a token's Stealth and keep the total; answered with the total and the roll's id. */
export async function rollStealth(io: Server, actor: EconomyActor, data: StealthRoll): Promise<Outcome<{ tokenId: string; total: number; rollId: string } | Asked>> {
  if (data.bonus !== undefined && actor.role !== 'GM') return refuse('Only the DM can give the Stealth bonus');
  const found = await ownToken(actor, data.tokenId);
  if (!found.ok) return found;
  const { token, mapId } = found;
  if (token.type === 'object') return refuse('An object does not hide');
  if (data.ask) {
    const thrown = await skillThrow(actor.campaignId, token, skillOf('stealth'), data, actor.role === 'GM', undefined, false);
    return thrown.ok ? { ok: true, expression: thrown.expression, floor: thrown.floor?.value } : thrown;
  }
  const rolled = await rollSkill(io, actor, found, skillOf('stealth'), data, { secret: true, hiddenToo: actor.role === 'GM' });
  if (!rolled.ok) return rolled;
  keepStealth(actor.campaignId, { token, mapId }, rolled.total, actor.userId);
  return { ok: true, tokenId: token.id, total: rolled.total, rollId: rolled.rollId };
}

/** The token on the map shown that a creature asked for Stealth sneaks with: the one the DM named, else its character's, first one `userId` plays; null for none there. */
export async function sneakingToken(campaignId: string, { characterId, tokenId }: { characterId: string | null; tokenId: string | null }, userId: string): Promise<{ token: Token; mapId: string } | null> {
  const map = await shownMap(campaignId);
  const own = (map?.tokens ?? []).filter((t) => t.type !== 'object' && (t.id === tokenId || (!!characterId && t.characterId === characterId)));
  const token = own.find((t) => t.id === tokenId) ?? own.find((t) => playsToken(userId, t)) ?? own[0];
  return token ? { token, mapId: map!.mapId } : null;
}

/** Forget a token's total, or for the DM the party's or every one. The answer is the same whether there was one. */
export async function clearStealthOf(actor: EconomyActor, data: StealthClear): Promise<Outcome> {
  if (data.tokenId === undefined) {
    if (actor.role !== 'GM') return refuse('Name the token to clear');
    await endAllStealth(actor.campaignId, data.party);
    return { ok: true };
  }
  const found = await ownToken(actor, data.tokenId);
  if (!found.ok) return found;
  endStealth(actor.campaignId, found.token);
  if (actor.role === 'GM') ambushes.get(actor.campaignId)?.delete(data.tokenId);
  return { ok: true };
}

/** One hidden token against its opponents, as `stealth.compare` answers. */
export interface HiddenAgainst {
  tokenId: string;
  name: string;
  total: number;
  /** It travels at this pace and does not sneak: the total counts for nothing, and who is aware notices it. */
  pace?: TravelPace;
  /** `reasons`: the scene's conditions and the travel pace counted, by their labels. `passive` is null where it is unknown, and `notices` then too; `mode` is counted in `passive` already. `unaware`: unconscious or petrified, so it notices nothing. `byHearingOnly`: the hidden one stands in darkness to it. `inView`, `hiddenBy`: whether it can hide from it at all (HidingFrom). */
  opponents: Array<{ tokenId: string; name: string; passive: number | null; mode: PerceptionMode; unaware?: true; byHearingOnly?: true; reasons?: string[]; inView?: true; hiddenBy?: string; notices: boolean | null }>;
}

const DM_ONLY = 'Only the DM can compare Stealth and Perception';

/** Every hidden token on the map shown against the passive Perception of each opponent there. The DM's alone. `hints`: the scene's conditions on hearing, which change no number: nothing says that a creature listens rather than looks. */
export async function compareStealth(actor: EconomyActor, data: PerceptionAsk): Promise<Outcome<{ hidden: HiddenAgainst[]; hints?: string[] }>> {
  if (actor.role !== 'GM') return refuse(DM_ONLY);
  const map = await shownMap(actor.campaignId);
  const { stands: counting, held, pace } = await sneaking(actor.campaignId, map);
  const stands = new Map([...counting, ...held]);
  const creatures = (map?.tokens ?? []).filter((t) => t.type !== 'object');
  const hiding = creatures.filter((t) => stands.has(t.id));
  const sides = await sidesOf(actor.campaignId, creatures);
  const against = (a: Token, b: Token) => opposed(sides.get(a.id)!, sides.get(b.id)!);
  const watching = creatures.filter((t) => hiding.some((h) => against(h, t)));
  const { against: passiveAgainst } = await passivesOf(actor.campaignId, watching, await campaignSettings(actor.campaignId), data.modes, map && { mapId: map.mapId, hiding: hiding.map((h) => h.id) });
  const places = map && (await hidingPlaces(actor.campaignId, map.mapId, watching, hiding));
  const hearing = map && hiding.length ? await sceneOf(actor.campaignId, map.mapId, 'hearingPerceptionDisadvantage') : [];
  return {
    ok: true,
    ...(hearing.length && { hints: hearing.map((c) => `${c.label}: disadvantage on Perception by hearing, not counted here`) }),
    hidden: hiding.map((h) => ({
      tokenId: h.id,
      name: h.name,
      total: stands.get(h.id)!,
      ...(held.has(h.id) && { pace }),
      opponents: watching.filter((t) => against(h, t)).map((t) => {
        const passive = passiveAgainst(t.id, h.id);
        const { score, mode, unaware, byHearingOnly, reasons } = passive;
        const { inView, by } = (!unaware && places?.(t.id, h.id)) || {};
        return { tokenId: t.id, name: t.name, passive: score, mode, ...(inView && { inView }), ...(by && { hiddenBy: by }), ...(unaware && { unaware }), ...(byHearingOnly && { byHearingOnly }), ...(reasons && { reasons }), notices: held.has(h.id) ? !unaware : notices(passive, stands.get(h.id)!) };
      }),
    })),
  };
}

// ── Where a creature can hide ──

/** From one watcher: in clear view of it (`inView`), or out of it only because a feature allows to hide there (`by`, in words). Neither: out of its sight. */
export interface HidingFrom { inView?: true; by?: string }

/** Whether the line between two places runs through a token's space. */
function runsThrough(a: { x: number; y: number }, b: { x: number; y: number }, token: Token, map: LitMap): boolean {
  const middle = tokenCentre(token, map);
  let [from, to] = [0, 1];
  for (const [start, end, centre, half] of [[a.x, b.x, middle.x, (token.size?.width ?? 1) * map.gridSize / 2], [a.y, b.y, middle.y, (token.size?.height ?? 1) * map.gridSize / 2]]) {
    const run = end - start;
    if (run === 0) { if (Math.abs(start - centre) >= half) return false; continue; }
    const [near, far] = [(centre - half - start) / run, (centre + half - start) / run].sort((x, y) => x - y);
    from = Math.max(from, near);
    to = Math.min(to, far);
  }
  return from < to;
}

/** The feature, or for a creature without a sheet the trait, that lets it hide there; null for none. */
function allowedBy(creature: Creature, does: 'hidesInDim' | 'hidesBehind'): string | null {
  const given = modsOf(creature).find(({ modifier: m }) => m.kind === 'knack' && m.does === does);
  if (given) return given.source.name;
  const traits = creature.character || does !== 'hidesBehind' ? null : fifthBlock(creature.token.statBlock)?.traits;
  return Array.isArray(traits) && traits.some((t) => /^\s*naturally stealthy\b/i.test(String(rec(t).name ?? ''))) ? 'Naturally Stealthy' : null;
}

/**
 * From which watchers each of `hiding` is out of clear sight on the map shown, for the DM alone: what each makes of the place with its own
 * senses (noticingOf), dim light and the scene's rain, snow or fog being lightly obscured. Null where the map's lighting is off and nothing says.
 */
async function hidingPlaces(campaignId: string, mapId: string, watchers: readonly Token[], hiding: readonly Token[]): Promise<((watcherId: string, hidingId: string) => HidingFrom) | null> {
  const read = watchers.length > 0 && hiding.length > 0 ? await litMap(campaignId, mapId) : null;
  if (!read) return null;
  const map: LitMap = { ...read, lines: true };
  const creatures = new Map((await creaturesOf(campaignId, [...watchers, ...hiding], true)).map((c) => [c.token.id, c]));
  const obscuredScene = (await sceneOf(campaignId, mapId, 'sightPerceptionDisadvantage')).length > 0;
  const tokens = readTokens(map.tokens);
  const judged = new Set(hiding.map((t) => t.id));
  // With what an effect makes of it (Enlarge/Reduce). Read only where somebody may hide behind a creature.
  const sizes = new Map<string, number>();
  if (hiding.some((t) => allowedBy(creatures.get(t.id)!, 'hidesBehind'))) for (const token of tokens.filter((t) => t.type !== 'object')) {
    const species = rec(creatures.get(token.id)?.character?.data).race;
    const size = sizeWith({ ...token, species } as unknown as ContextToken, { feetPerSquare: map.feetPerSquare ?? 5 }, await sizeEffectsOn(campaignId, token));
    sizes.set(token.id, SIZES.indexOf(size ?? 'Medium'));
  }
  const sights = new Map<string, { sees: ReturnType<typeof noticingOf>; felt: ReturnType<typeof feltBy> }>();
  return (watcherId, hidingId) => {
    const [watcher, hider] = [watcherId, hidingId].map((id) => creatures.get(id)!);
    const [eye, at] = [watcher.token, hider.token].map((t) => tokenCentre(t, map));
    const { sees, felt } = sights.get(watcherId) ?? { sees: noticingOf(map, watcher, judged), felt: feltBy(map, watcher) };
    sights.set(watcherId, { sees, felt });
    const near = felt(at);
    const seen = sees(at);
    if (!near) {
      if (seen === 'dark' || seen === 'blocked') return {};
      const senses: Viewer = { cx: eye.x, cy: eye.y, sight: { points: [] }, selfPx: 0, ...sensesOf(sensingToken(map, withBlockSenses(watcher.token, map.feetPerSquare), watcher).all, map.gridSize) };
      if (isInvisible(hider) && !perceivesInvisible(senses, at)) return {};
      const dim = (seen === 'dim' || obscuredScene) && allowedBy(hider, 'hidesInDim');
      if (dim) return { by: `${dim}: lightly obscured` };
    }
    const behind = allowedBy(hider, 'hidesBehind');
    const cover = behind && tokens.find((t) => t.id !== watcherId && t.id !== hidingId && t.type !== 'object' && t.layer === hider.token.layer
      && sizes.get(t.id)! > sizes.get(hidingId)! && runsThrough(eye, at, t, map));
    return cover ? { by: `${behind}: behind ${cover.name}` } : { inView: true };
  };
}

/** Tells the DMs who sees a creature clearly as it hides; nobody else. Not where the table runs Hide by hand. */
async function sayInView(campaignId: string, mapId: string, token: Token): Promise<void> {
  if (modeOf((await campaignSettings(campaignId)).automation, 'standardActions') === 'manual') return;
  const map = await shownMap(campaignId);
  const creatures = (map?.tokens ?? []).filter((t) => t.type !== 'object');
  const sides = await sidesOf(campaignId, creatures);
  const watchers = creatures.filter((t) => t.id !== token.id && opposed(sides.get(t.id)!, sides.get(token.id)!));
  const from = await hidingPlaces(campaignId, mapId, watchers, [token]);
  if (!from) return;
  const unaware = new Set((await creaturesOf(campaignId, watchers, true)).filter(isUnaware).map((c) => c.token.id));
  const names = watchers.filter((w) => !unaware.has(w.id) && from(w.id, token.id).inView).map((w) => w.name);
  if (names.length === 0) return;
  const shown = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
  await tellGms(campaignId, 'Hiding', `${token.name} hides in clear view of ${shown}. Nobody can hide from a creature that sees it clearly: whether the check counts is yours to say.`, token.id);
}

/** The passive Perception of each of these tokens: `plain`, and `against` one of the creatures hiding on the map shown, the light on that one's square and the scene's conditions counted (not within the watcher's blindsight), those only the DM knows of too: the DM alone reads it. `counted`: the labels of what any answer of `against` counted. */
async function passivesOf(
  campaignId: string, tokens: readonly Token[], table: CampaignSettings, modes: PerceptionAsk['modes'], shown: { mapId: string; hiding: readonly string[] } | null,
): Promise<{ plain: (watcherId: string) => Passive; against: (watcherId: string, hidingId: string) => PassiveAgainst; counted: () => string[]; knack: (watcherId: string, does: Knack) => boolean }> {
  const chosen = new Map(Object.entries(modes ?? {}));
  const looks = tokens.length > 0 && !!shown?.hiding.length && conditionsOnRollsMode(table.automation) === 'auto';
  const read = looks ? await litMap(campaignId, shown!.mapId, { evenUnlit: true }) : null;
  const lit: LitMap | null = read && { ...read, lines: true };
  const scene = looks ? (await sceneOf(campaignId, shown!.mapId, 'sightPerceptionDisadvantage')).map((c) => c.label) : [];
  const inScene = scene.map((label): RollModeReason => ({ label, effect: 'dis' }));
  const places = new Map((lit ? readTokens(lit.tokens) : []).map((t) => [t.id, t]));
  const judged = new Set(shown?.hiding);
  const scores = new Map<string, { creature: Creature; plain: Passive; bright: PassiveAgainst; dim: PassiveAgainst }>();
  for (const c of tokens.length ? await creaturesOf(campaignId, tokens, true) : []) {
    const mode = chosen.get(c.token.id);
    const plain = await passivePerception(c, table, mode);
    const named = scene.length > 0 && !plain.unaware && { reasons: [...(plain.reasons ?? []), ...scene] };
    scores.set(c.token.id, {
      creature: c, plain,
      bright: scene.length ? { ...(await passivePerception(c, table, mode, inScene)), ...named } : plain,
      dim: lit ? { ...(await passivePerception(c, table, mode, [...dimFor(c), ...inScene])), ...named } : plain,
    });
  }
  // One line of sight a watcher, however many hide from it.
  const sights = new Map<string, { sees: ReturnType<typeof noticingOf>; felt: ReturnType<typeof feltBy> }>();
  const plain = (watcherId: string) => scores.get(watcherId)!.plain;
  const counted = new Set<string>();
  const looking = (passive: PassiveAgainst): PassiveAgainst => { passive.reasons?.forEach((reason) => counted.add(reason)); return passive; };
  return {
    plain,
    counted: () => [...counted],
    knack: (watcherId, does) => hasKnack(modsOf(scores.get(watcherId)!.creature), does),
    against: (watcherId, hidingId) => {
      const own = plain(watcherId);
      if (own.unaware) return own;
      if (!lit) return looking(scores.get(watcherId)!.bright);
      const { creature } = scores.get(watcherId)!;
      const { sees, felt } = sights.get(watcherId) ?? { sees: noticingOf(lit, creature, judged), felt: feltBy(lit, creature) };
      sights.set(watcherId, { sees, felt });
      const at = places.get(hidingId);
      if (at && felt(tokenCentre(at, lit))) return looking(own);
      const seen = at ? sees(tokenCentre(at, lit)) : 'clear';
      return seen === 'dark' ? looking({ ...own, byHearingOnly: true }) : looking(scores.get(watcherId)![seen === 'dim' ? 'dim' : 'bright']);
    },
  };
}

/** How a creature finds a place on the map: `dark` where it cannot see it. `reasons`: the scene's conditions counted, by their labels. */
export type PassiveAtPlace = PassiveAgainst & { light: 'clear' | 'dim' | 'dark' };

/**
 * The passive Perception of these creatures against places on a map (traps, services/trapDetection.ts), as passivesOf has it against a
 * hiding creature: dim light on the place, as each sees it, and the scene's conditions count where the campaign counts conditions on rolls. `light` is told either
 * way; a wall between says nothing of the light, so it reads `clear`. A place is judged on its square, one that lies on a line between two
 * squares (a door) on the watcher's side. Everything is read once, however many places. Answers by watcher and place.
 */
export async function passivesAgainstPlaces(campaignId: string, mapId: string, watchers: readonly Token[], places: ReadonlyArray<{ id: string; x: number; y: number; /** A secret door, not a trap. */ door?: boolean }>): Promise<(watcherId: string, placeId: string) => PassiveAtPlace> {
  const map = watchers.length && places.length ? await litMap(campaignId, mapId, { evenUnlit: true }) : null;
  const table = await campaignSettings(campaignId);
  const scene = map && conditionsOnRollsMode(table.automation) === 'auto' ? (await sceneOf(campaignId, mapId, 'sightPerceptionDisadvantage')).map((c) => c.label) : [];
  const inScene = scene.map((label): RollModeReason => ({ label, effect: 'dis' }));
  const out = new Map<string, PassiveAtPlace>();
  for (const c of map ? await creaturesOf(campaignId, watchers, true) : []) {
    const scoresWith = async (keen: readonly RollModeReason[]) => {
      const plain = await passivePerception(c, table, undefined, keen);
      const named = scene.length > 0 && !plain.unaware && { reasons: [...(plain.reasons ?? []), ...scene] };
      const bright: PassiveAgainst = { ...(await passivePerception(c, table, undefined, [...keen, ...inScene])), ...named };
      const dim: PassiveAgainst = { ...(await passivePerception(c, table, undefined, [...keen, ...dimFor(c), ...inScene])), ...named };
      return { plain, bright, dim };
    };
    const usual = await scoresWith([]);
    const atDoors = places.some((p) => p.door) && hasKnack(modsOf(c), 'doorSense') ? await scoresWith([{ label: 'Secret doors', effect: 'adv' }]) : usual;
    const [sees, felt] = [noticingOf(map!, c, new Set()), feltBy(map!, c)];
    const eye = tokenCentre(c.token, map!);
    for (const place of places) {
      const at = cellCentre(cellAt(shortOf(eye, place), map!), map!);
      const seen = sees(at);
      const { plain, bright, dim } = place.door ? atDoors : usual;
      out.set(`${c.token.id}|${place.id}`, { ...(seen === 'dark' || felt(at) ? plain : seen === 'dim' ? dim : bright), light: seen === 'blocked' ? 'clear' : seen });
    }
  }
  return (watcherId, placeId) => out.get(`${watcherId}|${placeId}`) ?? { score: null, mode: 'normal', light: 'clear' };
}

/** Who a start of combat would mark surprised, as surprisedOf has it. `reasons`: the scene's conditions and the travel pace counted, by their labels. */
export type SurpriseSuggestion = ReturnType<typeof surprisedOf> & { reasons?: string[] };

/** The combatants a start of combat would mark surprised, and those it cannot tell (`unknown`). The DM's alone. */
export async function suggestSurprise(actor: EconomyActor, data: PerceptionAsk): Promise<Outcome<SurpriseSuggestion>> {
  if (actor.role !== 'GM') return refuse(DM_ONLY);
  const { combatants } = getState(actor.campaignId);
  if (!combatants.length) return refuse('Add combatants before asking who is surprised');
  return { ok: true, ...(await surpriseAmong(actor.campaignId, combatants, data.modes)).suggestion };
}

/**
 * The same for these creatures, whether or not they are in the order (services/encounters.ts). None under the campaign's 2024 surprise
 * rule, where a start marks nobody (services/initiative.ts startCombat). `why`: the same, creature by creature.
 */
export async function surpriseAmong(campaignId: string, creatures: ReadonlyArray<{ tokenId: string; mapId: string }>, modes?: PerceptionAsk['modes']): Promise<{ suggestion: SurpriseSuggestion; why: SurpriseWhy[] }> {
  const table = await campaignSettings(campaignId);
  if (!surpriseSkipsTurn(table.rules)) return { suggestion: { surprised: [], unknown: [] }, why: [] };
  const map = await shownMap(campaignId);
  const ambushers = new Map(await Promise.all([...(ambushes.get(campaignId) ?? [])].filter(([, a]) => a.mapId === map?.mapId)
    .map(async ([tokenId, a]): Promise<[string, Ambush]> => [tokenId, { total: a.total, missed: await a.missed }])));
  const { stands, held, pace } = await sneaking(campaignId, map);
  const maps = await prisma.map.findMany({ where: { id: { in: [...new Set(creatures.map((c) => c.mapId))] }, campaignId }, select: { id: true, tokens: true } });
  const byMap = new Map(maps.map((m) => [m.id, new Map(readTokens(m.tokens).map((t) => [t.id, t]))]));
  const fighting = creatures.flatMap(({ tokenId, mapId }) => {
    const token = byMap.get(mapId)?.get(tokenId);
    return token && token.type !== 'object' ? [{ token, mapId }] : [];
  });
  const all = fighting.map((f) => f.token);
  const [passives, sides] = await Promise.all([passivesOf(campaignId, all, table, modes, map && { mapId: map.mapId, hiding: [...stands.keys()] }), sidesOf(campaignId, all)]);
  const watchers = fighting.map(({ token, mapId }): Watcher => ({
    tokenId: token.id, mapId, side: sides.get(token.id)!, stealth: stands.get(token.id) ?? null, passive: passives.plain(token.id), alert: passives.knack(token.id, 'neverSurprised'), ambush: mapId === map?.mapId ? ambushers.get(token.id) : undefined,
    ...(mapId === map?.mapId && { against: (hidingId: string) => passives.against(token.id, hidingId) }),
  }));
  const [found, why] = [surprisedOf(watchers), surpriseWhy(watchers)];
  // A total left out for its pace is a reason too, where it is one of these creatures'.
  const reasons = [...passives.counted(), ...(pace && all.some((t) => held.has(t.id)) ? [`${paceName(pace)}: no sneaking`] : [])];
  return { suggestion: { ...found, ...(reasons.length && { reasons }) }, why };
}

// ── Searching ──

/** One that hides, against the total of a check to find it. `light`: how its place is to the searcher, left out in good light; in the dark it is found by hearing alone. */
export interface HiddenSought { tokenId: string; name: string; stealth: number; found: boolean; light?: Exclude<PlaceSeen, 'clear'> }

/** The Stealth totals kept now, and their map: what a search asked for now is compared with, whatever changes until it is rolled. */
export interface StealthTotals { mapId: string; totals: ReadonlyMap<string, number> }
export async function stealthKept(campaignId: string): Promise<StealthTotals | null> {
  const map = await shownMap(campaignId);
  return map && { mapId: map.mapId, totals: (await sneaking(campaignId, map)).stands };
}

/** A check's total against these totals of who hides and is not of this creature's own side, a neutral creature too, or of the one named: a contest, so a tie finds nothing. For the DM alone. */
export async function soughtBy(campaignId: string, searcher: { tokenId: string | null; characterId: string | null }, total: number | null, kept: StealthTotals | null, only?: string): Promise<HiddenSought[]> {
  const map = kept && await prisma.map.findFirst({ where: { id: kept.mapId, campaignId }, select: { tokens: true } });
  if (!kept || !map) return [];
  const { mapId, totals: stands } = kept;
  const tokens = readTokens(map.tokens).filter((t) => t.type !== 'object');
  const viewer = tokens.find((t) => t.id === searcher.tokenId) ?? tokens.find((t) => !!searcher.characterId && t.characterId === searcher.characterId);
  const sides = await sidesOf(campaignId, tokens);
  const hiding = tokens.filter((t) => stands.has(t.id) && t.id !== viewer?.id && (only ? t.id === only : !viewer || !allied(sides.get(viewer.id), sides.get(t.id))));
  const lit = viewer && hiding.length > 0 ? await litMap(campaignId, mapId) : null;
  const sees = lit && sightForDm(lit, (await creaturesOf(campaignId, [viewer!], true))[0], new Set(hiding.map((t) => t.id)));
  return hiding.map((t) => {
    const stealth = stands.get(t.id)!;
    const light = sees?.(t.id) ?? 'clear';
    return { tokenId: t.id, name: t.name, stealth, found: total !== null && total > stealth, ...(light !== 'clear' && { light }) };
  });
}
