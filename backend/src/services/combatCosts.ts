// Added for Mistwarden on 2026-12-25.
/**
 * What a combat request (services/combatEvents.ts) takes of its actor's turn, and what of it is against the rules: read
 * here from the sheet, the stat block, the spell's library row and the effects on the actor; services/turnCosts.ts counts.
 *
 * - In a fight only, and only on the actor's own turn, a reaction spell aside. An attack asked for as a reaction, a stat
 *   block's reaction or legendary action, a save with nothing named behind it, and healing with no spell take nothing.
 * - `automation.standardActions` rules it: `auto` marks and refuses what is over, `suggest` marks and warns in the answer,
 *   `manual` does neither. The DM is warned, never refused.
 * - How many attacks the Attack action gives: the sheet's `attackCount` modifiers (Extra Attack), a stat block's
 *   Multiattack, in a form the form's (Wild Shape keeps the class's Extra Attack, the higher of the two counts).
 * - A weapon with the loading property shoots once an action, Haste's and Action Surge's each their own; a bonus action and a
 *   reaction give one attack anyway. An `attackIgnore` `crossbowLoading` sets it aside for a crossbow, `firearmLoading` for a firearm.
 *   shortcut: whether its holder is proficient with that weapon is not looked at; check it once the server reads weapon proficiencies.
 * - A spell that is not prepared is told the same way, outside a fight too: only a levelled spell the sheet lists, for a
 *   class that prepares; not one cast as a ritual, from an item or a scroll, or that a feature gives.
 *   shortcut: a spell the sheet does not list at all is let through: nothing there says whether an item gives it.
 * - `goesOn`: the attack or damage of a spell cast earlier is no cast. While the spell runs on the caster it takes the slot
 *   its text names (runningSpells.ts) and asks for nothing else; where it does not run, that is told and it counts as a cast.
 * - A DM's secret request marks nothing (services/combatEvents.ts), nor does a save that is part of a stat block's hit.
 * - `castFrom` 'item', 'scroll' and 'feature' are the client's word, as `cover` is: a scroll is off the sheet once read.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { baseEntryName, entriesOf, multiattackOf } from '../utils/creatureActions';
import { collectSheetFeatures } from '../utils/featureEntries';
import { heldEffectsOn } from '../utils/sheetConditions';
import { isNet } from '../utils/rules/worldRules';
import { baseFeatureName } from '../utils/rules/effects/srdFeatures';
import { collectModifiers, type SourcedModifier } from '../utils/rules/effects/evaluate';
import { bonusActionMoves, bonusHooks, opensBonus, type AttackFacts, type BonusActionMove, type BonusAttackHook } from '../utils/rules/effects/bonusAttacks';
import { attackIgnores, attackOptions, attacksPerActionOf, markedWeapons, modsForWeapon, OFF_HAND, srdWeaponByName, UNARMED_STRIKE, type AttackOptionOffer } from '../utils/rules/effects/attacks';
import { bonusCastFeature, hasFeature, ritualCastable } from '../utils/rules/effects/castingOptions';
import type { CombatAttackRequest, CombatEvent, CombatRequest } from '../utils/rules/effects/combatEvent';
import { readEffects, type Effect, type OnceRoll } from '../utils/rules/effects/model';
import { RAGE_STATE, statesOn } from '../utils/rules/effects/states';
import { namedLeft } from '../utils/rules/effects/dice';
import { fifthEditionPreparedMax, isPrepared, sheetClassLevel, spellCostKind, spellIsToPrepare } from '../utils/rules/fifthEdition';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { sheetTotalLevel } from '../utils/rules/effects/formula';
import { unpreparedOfList } from '../utils/rules/classSpells';
import { alwaysFromFeatures, sheetSpellsNamed, spellClass } from '../utils/rules/spellAbility';
import { getState, type CombatState, type CountedAct, type OpenBonus, type TurnEconomy, type TurnEvent } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import type { CastFrom, TurnFields } from '../validators/combatEvent';
import { clearEffectConditions, type EndedRow } from './effectConditions';
// A cycle (heldSpells.ts reads this file), used at call time only.
import { heldCast, longCastProblem, withoutHeld } from './heldSpells';
import { applyEffect, endRows, inForce, sendEffectsState } from './effects';
import { playerController } from './effectClock';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { RUNNING_SPELLS } from './runningSpells';
import { rowsInPlay } from './featureMappings';
import { formCreatureOf, formOf, formSheetModifiers } from './transform';
import { castAnyway, flurryGoesOn, giveBack, giveRayBack, NET_ALONE, NOT_OPEN, sweepTargets, takeTurn, type BonusAttack, type ExtraAttack, type TurnCost } from './turnCosts';
import { campaignSettings, changeEconomy, HELP_WAITS_ROUNDS, HELPED, HELPED_AGAINST, mapTokens, modeOf, spendsSlot, tokenSheet, type AutomationMode, type CampaignSettings } from './turnEconomy';

/** What of a spell's library row a cost is read from. */
export interface CostRow { id: string; name: string; level: number; school?: string | null; castingTime: string | null; classes: string[]; ritual: boolean; projectiles: number | null; projectilesPerSlot: number | null }

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const lower = (value: unknown): string => (typeof value === 'string' ? value.trim().toLowerCase() : '');

/** The effects in force on a creature that its player may know of, whoever acts with it: one the DM keeps hidden would show by the attack it gives. All of them on the DM's own. */
export async function effectsKnownOn(campaignId: string, token: Pick<Token, 'id' | 'characterId' | 'controlledBy'>): Promise<Effect[]> {
  const player = await playerController(campaignId, token.controlledBy ?? null);
  return (await heldEffectsOn(prisma, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id }))
    .filter((h) => !h.effect.off && !(player && h.hidden)).map((h) => h.effect);
}

// ── How many attacks ──

/** The attacks a stat block's Multiattack gives (utils/creatureActions.ts multiattackOf); one without it, null where its text does not say how many. */
export function multiattackCount(statBlock: unknown): number | null {
  const multi = multiattackOf(statBlock);
  if (!multi) return 1;
  // Read only in part ("If it has a shortsword drawn, it can also ..."): there may be more, so nothing is over.
  if (!multi.complete) return null;
  return multi.steps.reduce((sum, s) => sum + (s.kind === 'attack' ? s.count : 0), 0) || null;
}

/**
 * The attacks of the Attack action itself: Extra Attack's, in a form only where it keeps its mind; one for a creature without a sheet.
 * A net is thrown once, whatever the number (SRD 5.1, "Special Weapons"). With the name of the `weapon`, what a feature gives a marked one alone (Thirsting Blade) counts for that one.
 */
export async function attackActionCount(sheet: unknown, held: readonly Effect[], weapon?: string): Promise<number> {
  if (!sheet || (weapon !== undefined && isNet(weapon))) return 1;
  const form = formOf(sheet);
  const mods = form ? formSheetModifiers(sheet, form.mind, held) : collectModifiers({ sheet, applied: held });
  if (weapon === undefined) return attacksPerActionOf(mods, sheet)?.count ?? 1;
  const name = lower(weapon.replace(OFF_HAND_NAME, ''));
  const rows = list(rec(sheet).inventory).flatMap((row, index) => (lower(rec(row).name) === name ? [index] : []));
  // Two rows of one name: the marked one, as the attack does not say which.
  const marked = markedWeapons(sheet).pactWeapon;
  return attacksPerActionOf(modsForWeapon(mods, sheet, rows.find((i) => i === marked) ?? rows[0]), sheet)?.count ?? 1;
}

/** The weapon attacks a creature makes with its action, and whether a Multiattack gives them (`multi`); null where its stat block does not say how many. */
export async function attackCountOf(block: unknown, sheet: unknown, held: readonly Effect[], weapon?: string): Promise<{ count: number | null; multi?: true }> {
  const own = await attackActionCount(sheet, held, weapon);
  const count = block ? multiattackCount(block) : 1;
  return count === null || count > own ? { count, multi: true } : { count: own };
}

// ── A weapon attack ──

const OFF_HAND_NAME = new RegExp(`\\s*\\(${OFF_HAND}\\)\\s*$`, 'i');

/** What the attack is made with, as the bonus attacks' rules ask: the request's properties, else the SRD's by its name. An improvised weapon is known by the word in its name. */
function weaponFacts(request: CombatAttackRequest): AttackFacts & { light: boolean; monk: boolean } {
  const name = (request.weapon?.name ?? '').replace(OFF_HAND_NAME, '');
  const srd = srdWeaponByName(name);
  const properties = (request.weaponAttack?.properties ?? srd?.properties ?? []).map(lower);
  const has = (word: string) => properties.some((p) => p.startsWith(word));
  const ranged = has('ammunition') || srd?.ranged === true;
  const unarmed = lower(name) === lower(UNARMED_STRIKE);
  return {
    name, properties, unarmed, light: has('light') && !ranged,
    improvised: !srd && !unarmed && (has('improvised') || /\bimprovised\b/i.test(name)), twoHanded: has('two-handed') || request.weaponAttack?.twoHanded === true,
    // SRD 5.1, Monk: "shortswords and any simple melee weapons that don't have the two-handed or heavy property".
    // What a feature adds to them says so among its properties (rules/effects/attacks.ts deriveAttacks).
    monk: unarmed || has('monk') || (!!srd && !ranged && (/\bshortsword\b/i.test(name) || (srd.category === 'simple' && !has('two-handed') && !has('heavy')))),
    melee: !ranged && !request.weaponAttack?.thrown && (unarmed || typeof request.weaponAttack?.range !== 'number' || request.weaponAttack.range <= 10),
  };
}

/** How many weapons of this name the sheet carries, at least one. */
const carriedCount = (sheet: unknown, name: string): number =>
  Math.max(1, list(rec(sheet).inventory).map(rec).filter((row) => lower(row.name) === lower(name)).reduce((sum, row) => sum + (typeof row.quantity === 'number' ? row.quantity : 1), 0));

/** The modifiers a creature acts by: its sheet's and the effects on it, in a form the form's. */
const modifiersOf = (sheet: unknown, held: readonly Effect[]): SourcedModifier[] => {
  const form = sheet ? formOf(sheet) : null;
  return form ? formSheetModifiers(sheet, form.mind, held) : collectModifiers({ sheet, applied: held });
};

/** What something other than a weapon attack opens for this creature: the hooks `opens` names. */
const hooksOf = async (campaignId: string, token: Token, sheet: unknown, opens: (hook: BonusAttackHook) => boolean): Promise<TurnEvent['hooks']> =>
  bonusHooks(modifiersOf(sheet, await effectsKnownOn(campaignId, token))).flatMap(({ feature, hook }) => (opens(hook) ? [{ feature, on: hook.on, unlock: hook.unlock }] : []));

/** What a Dash taken with the action opens for this creature, or points of a feature of these names spent with it, as the event of its turn; null for nothing. */
export async function actionEvent(campaignId: string, token: Token, sheet: unknown, on: 'dash' | 'spend', payers: readonly string[] = []): Promise<TurnEvent | null> {
  const hooks = await hooksOf(campaignId, token, sheet, (hook) => hook.on === on && (on === 'dash' || payers.some((name) => lower(name) === lower(hook.from))));
  return hooks.length > 0 ? { id: on, on: [on], hooks } : null;
}

const berserker = (sheet: unknown): boolean =>
  hasFeature(sheet, 'Frenzy') || (sheetClassLevel(sheet, 'barbarian') >= 3 && list(rec(sheet).classes).some((c) => /\bberserker\b/.test(lower(rec(c).subclass))));

const raging = (sheet: unknown, held: readonly Effect[]): boolean => statesOn({ sheet, applied: held }).has(RAGE_STATE);

/** What a bonus attack asks of the character itself (what it asks of the turn is turnCosts.ts bonusNeeds). A creature without a sheet has the DM's word. */
function bonusProblem(by: BonusAttack, facts: ReturnType<typeof weaponFacts>, sheet: unknown, held: readonly Effect[]): string | null {
  if (!sheet) return null;
  const monk = sheetClassLevel(sheet, 'monk');
  if (by === 'martialArts' || by === 'flurry') {
    if (by === 'martialArts' && monk < 1 && !hasFeature(sheet, 'Martial Arts')) return 'This character does not have Martial Arts';
    if (by === 'flurry' && monk < 2 && !hasFeature(sheet, 'Flurry of Blows')) return 'This character does not have Flurry of Blows';
    return facts.unarmed ? null : 'That bonus attack is an unarmed strike';
  }
  if (by !== 'frenzy') return null;
  if (!berserker(sheet)) return 'This character does not have Frenzy';
  if (!raging(sheet, held)) return 'Frenzy needs a rage';
  return facts.melee ? null : 'Frenzy\'s bonus attack is made with a melee weapon';
}

/** Haste itself, not the lethargy after it: on the table, or on the sheet's own list. */
const isHasted = (sheet: unknown, held: readonly Effect[]): boolean =>
  held.some((e) => lower(e.name) === 'haste') || list(rec(sheet).activeEffects).some((e) => lower(rec(e).name) === 'haste');

/** Which list of the stat block the entry a request names stands in; undefined for none. */
export function entryList(statBlock: unknown, name: string | undefined): 'actions' | 'bonusActions' | 'reactions' | 'legendaryActions' | 'traits' | undefined {
  const key = name && lower(baseEntryName(name));
  if (!key) return undefined;
  return (['actions', 'bonusActions', 'reactions', 'legendaryActions', 'traits'] as const).find((l) => entriesOf(statBlock, l).some((e) => lower(baseEntryName(e.name)) === key));
}

// ── A cast ──

/** Why this spell may not be cast because it is not prepared, or null. `bySlot`: what a feature gives for free alone does not answer for the slot. */
export function preparedProblem(sheet: unknown, spell: { id?: string; name: string }, row: Pick<CostRow, 'level' | 'classes' | 'ritual'> | null, castFrom: CastFrom | undefined, edition?: string, bySlot = false): string | null {
  if (castFrom && castFrom !== 'ritual') return null;
  if (row?.level === 0 || !fifthEditionPreparedMax(sheet, edition).prepares) return null;
  // A cantrip kept by name, a spell a feature gives and one the sheet does not list have no level here: none of them is prepared.
  const rows = sheetSpellsNamed(sheet, spell).map((s) => s as typeof s & { level?: unknown; prepared?: boolean; alwaysPrepared?: boolean; ritual?: boolean })
    .filter((r) => !bySlot || !('ability' in r) || r.byName === undefined || r.slotsToo);
  if (rows.some((r) => typeof r.level !== 'number' || r.level < 1 || isPrepared(r) || !spellIsToPrepare(sheet, spellClass(sheet, r, row?.classes) ?? r.class, row?.classes, edition))) return null;
  if (castFrom === 'ritual' && rows.some((r) => ritualCastable(sheet, { ...r, ritual: r.ritual === true || row?.ritual === true }))) return null;
  return `${spell.name} is not prepared`;
}

/** Whether a feature of the sheet keeps a spell of this name always prepared, by the instance's mappings or the SRD's. */
export async function keptPrepared(campaignId: string, sheet: unknown, name: string): Promise<boolean> {
  return alwaysFromFeatures(sheet, await rowsInPlay(campaignId, sheet)).some((s) => s.classes.length > 0 && lower(s.name) === lower(name));
}

/**
 * What is said, and never refused, of a cast of a spell the sheet has no row for: that it is not prepared, where it is on the list of a
 * class that prepares from it, or a ritual no wizard's book of the sheet holds (rules/classSpells.ts unpreparedOfList). An old sheet
 * may lack the rows of what it has always cast. Not of one a feature keeps always prepared, by the campaign's own mappings too, nor in a 2024 campaign.
 */
export async function unpreparedNote(campaignId: string, sheet: unknown, spell: { id?: string; name: string }, row: Pick<CostRow, 'level' | 'classes'> | null, castFrom: CastFrom | undefined): Promise<string | null> {
  if (!row || (castFrom && castFrom !== 'ritual')) return null;
  const asked = { ...spell, level: row.level, classes: row.classes };
  const ritual = castFrom === 'ritual';
  if (!unpreparedOfList(sheet, asked, { ritual })) return null;
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { edition: true } });
  return unpreparedOfList(sheet, asked, { ritual, edition: campaign?.edition, mappings: await rowsInPlay(campaignId, sheet) }) ? `${spell.name} is not prepared` : null;
}

/** The slot a casting time names; a minute or longer takes the action each turn (SRD 5.1, Longer Casting Times); null where none is known. */
function castSlot(castingTime: string | null | undefined, quickened: boolean): 'action' | 'bonus' | 'reaction' | null {
  if (quickened) return 'bonus';
  const kind = spellCostKind(castingTime);
  if (kind !== 'other') return kind;
  return /\b(?:minutes?|hours?)\b/i.test(castingTime ?? '') ? 'action' : null;
}

/**
 * The attacks one cast makes: the library's count with its step per slot level, else one, and a second for Twinned Spell where it is one.
 * Eldritch Blast's text counts its beams by the character's level (SRD 5.1: two at 5th, three at 11th, four at 17th), which no
 * row holds; undefined for a caster without a sheet, whose level is not known.
 */
export function raysOf(row: Pick<CostRow, 'name' | 'level' | 'projectiles' | 'projectilesPerSlot'>, spell: { slotLevel?: number }, sheet: unknown, twinned: boolean): number | undefined {
  const blast = lower(row.name) === 'eldritch blast' && !row.projectiles;
  if (blast && !sheet) return undefined;
  const level = sheetTotalLevel(sheet);
  const rays = blast ? 1 + [5, 11, 17].filter((from) => level >= from).length
    : row.projectiles ? row.projectiles + (row.projectilesPerSlot ?? 0) * Math.max(0, (spell.slotLevel ?? row.level) - row.level) : 1;
  return twinned && rays === 1 ? 2 : rays;
}

/** The casting time: the library's, else the one typed on the sheet's row. */
const castingTimeOf = (row: CostRow | null, sheet: unknown, spell: { id?: string; name: string }): string | null | undefined =>
  row?.castingTime ?? (sheet ? sheetSpellsNamed(sheet, spell).map(rec) : []).map((s) => s.castingTime).find((t): t is string => typeof t === 'string');

function castCost(request: CombatRequest, spell: NonNullable<CombatRequest['spell']>, sheet: unknown, row: CostRow | null, group: string | null): TurnCost {
  const castingTime = castingTimeOf(row, sheet, spell);
  const cantrip = row ? row.level === 0 : list(rec(rec(sheet).spellcasting).cantrips).some((name) => lower(name) === lower(spell.name));
  const rays = request.kind === 'attack' && row ? raysOf(row, spell, sheet, request.casting?.metamagic?.includes('Twinned Spell') === true) : undefined;
  return {
    kind: 'cast', slot: castSlot(castingTime, request.casting?.metamagic?.includes('Quickened Spell') === true), cantrip,
    ...(group && { group }), ...(rays !== undefined && { rays }),
  };
}

/**
 * Whether a spell of its own runs on its caster: concentrated on (the sheet's, or a row it holds), or an effect of it on the
 * caster (Spiritual Weapon) that no other creature put there. An effect the player keeps on the sheet names no caster: it counts for a
 * spell the sheet lists.
 */
export async function spellRuns(campaignId: string, caster: Token, sheet: unknown, spell: { id?: string; name: string }): Promise<boolean> {
  const name = lower(spell.name);
  // A creature's token keeps it in the shape a sheet does.
  const held = rec(rec(sheet ?? caster.creatureState).concentration);
  // A spell still held (readied, its casting under way) does not run yet.
  if (held.holding === undefined && (lower(held.spell) === name || (!!spell.id && held.librarySpellId === spell.id))) return true;
  const casting = rec(rec(sheet).spellcasting);
  const known = [...list(casting.spells).map((s) => rec(s).name), ...list(casting.cantrips)].some((n) => lower(n) === name);
  if (known && list(rec(sheet).activeEffects).some((e) => lower(rec(e).name) === name)) return true;
  const rows = await prisma.activeEffect.findMany({
    where: { ...inForce(campaignId), OR: [{ concentrationOf: caster.characterId ?? caster.id }, caster.characterId ? { targetCharacterId: caster.characterId } : { targetTokenId: caster.id }] },
    select: { effect: true, concentrationOf: true, sourceCharacterId: true, sourceTokenId: true },
  });
  const own = (row: (typeof rows)[number]) => {
    if (row.concentrationOf) return row.concentrationOf === (caster.characterId ?? caster.id);
    if (row.sourceCharacterId) return row.sourceCharacterId === caster.characterId;
    return !row.sourceTokenId || row.sourceTokenId === caster.id;
  };
  return rows.some((row) => own(row) && readEffects([row.effect])?.some((e) => !e.off && e.source.kind === 'spell' && lower(e.source.name) === name));
}

// ── The claim ──

/** What a request asks of the turn, worked out before anything is rolled. */
export interface TurnClaim {
  cost: TurnCost | null;
  /** What is against the rules whatever is left of the turn. */
  problems: string[];
  /** Said to who asks, whatever the mode, and never a reason to refuse (unpreparedNote). */
  note?: string;
  mode: AutomationMode;
  spend: boolean;
  /** A player in auto is refused; else the asker is told. */
  strict: boolean;
  /** The request says `anyway`: what may be asked back (NET_ALONE) goes on. */
  anyway?: boolean;
  /** What this attack can open (rules/effects/bonusAttacks.ts): recorded with it, in every mode. */
  hooks: TurnEvent['hooks'];
  /** What it is to them: an attack of the Attack action where nothing else is said. */
  opens?: TurnEvent['on'];
  /** By hand: an attack or a cast that nothing counts, which ends the straight walk before it all the same. */
  endsWalk?: boolean;
  /** The cast is of a spell its caster held (services/heldSpells.ts heldCast): it takes nothing of the turn, and is held no more. */
  uses?: 'readied' | 'casting';
  /** A Frenzy attack in a rage: the character is in a frenzy from here on (startFrenzy). */
  frenzy: boolean;
  /** A strike of Flurry of Blows: paired on the turn in every mode (takeClaim), the DM's secret one too. `gm`: asked by the DM. */
  flurry?: { gm: boolean };
  /** What the DM alone is told once the request is accepted, or null. Not to be waited for: the asker's answer must not come later for it. */
  forDm?: () => Promise<string | null>;
}

const inFight = (state: CombatState, tokenId: string) => state.active && state.combatants.some((c) => c.tokenId === tokenId);

/**
 * Why a target does not stand where a sweep reaches (model.ts SweepReach), or null: near its holder, or near one point with the
 * targets before it. shortcut: that every two of them lie within twice the distance stands for the point; it is not looked for.
 */
async function sweepProblem(campaignId: string, request: CombatAttackRequest, actor: Token, { name, sweep }: AttackOptionOffer): Promise<string | null> {
  const map = await mapTokens(campaignId, request.mapId);
  const target = map?.tokens.find((t) => t.id === request.targetTokenId);
  if (!map || !target || !sweep) return null;
  if ('ofSelf' in sweep) return tokenDistanceFt(actor, target, map) > sweep.ofSelf ? `${name} reaches creatures within ${sweep.ofSelf} feet` : null;
  const before = sweepTargets(getState(campaignId).combatants.find((c) => c.tokenId === actor.id)?.economy, name) ?? [];
  return map.tokens.some((t) => before.includes(t.id) && tokenDistanceFt(t, target, map) > 2 * sweep.ofPoint) ? `The targets of ${name} stand within ${sweep.ofPoint} feet of one point` : null;
}

/**
 * The extra attacks (model.ts `extraAttack`, and one an advantage was given up for) this weapon attack may be, by what the turn holds:
 * whether one is left, and is needed, is turnCosts.ts's. `sent`: the tokens the asker is sent, null for the DM; an earlier target
 * that has gone from their sight stands near nobody. shortcut: it is measured from where that one stands now; keep the place once something moves a creature that was hit.
 */
async function extrasFor(campaignId: string, mods: readonly SourcedModifier[], aim: NonNullable<CountedAct['aim']>, actor: Token, map: { id: string; sent: ReadonlySet<string> | null }): Promise<ExtraAttack[]> {
  const { round, combatants } = getState(campaignId);
  const acts = (combatants.find((c) => c.tokenId === actor.id)?.economy?.counted ?? []).filter((p) => p.attack);
  const givenUp = acts.filter((p) => p.forgo && p.aim?.target === aim.target);
  const rows = givenUp.length > 0 || mods.some(({ modifier: m }) => m.kind === 'extraAttack' && m.after === 'miss')
    ? (await prisma.combatEvent.findMany({ where: { campaignId, id: { in: acts.map((p) => p.id) } }, select: { data: true } })).map(({ data }) => data as unknown as CombatEvent) : [];
  // Whether there was an advantage to give up is known with the roll (combatEvents.ts givenUpFor): one that still waits for a reaction gives nothing yet.
  const out: ExtraAttack[] = givenUp.filter((p) => !rows.some((e) => e.id === p.id && e.stage === 'awaitingReaction' && !e.roll)).map((p) => ({ feature: p.forgo! }));
  for (const { source, modifier: m } of mods) {
    if (m.kind !== 'extraAttack' || m.after === 'flurry' || acts.length === 0) continue;
    let holds = m.after === 'firstTurn' && round === 1;
    if (m.after === 'miss') {
      holds = rows.some((e) => e.targets[0]?.outcome === 'miss');
    } else if (m.after === 'nearTarget') {
      const before = acts.flatMap((p) => (p.aim && p.aim.weapon === aim.weapon && p.aim.target !== aim.target && (!map.sent || map.sent.has(p.aim.target)) ? [p.aim.target] : []));
      const table = before.length > 0 ? await mapTokens(campaignId, map.id) : null;
      const target = table?.tokens.find((t) => t.id === aim.target);
      holds = !!table && !!target && table.tokens.some((t) => before.includes(t.id) && tokenDistanceFt(t, target, table) <= 5);
    }
    if (holds) out.push({ feature: source.name, ...(m.dice && { dice: m.dice }) });
  }
  return out;
}

/** What `request` by `actor` asks of its turn. `rayOfThisTurn`: a later attack of a cast begun this turn. Null where the campaign counts nothing (manual, or no 5E). */
export async function turnClaim(
  { campaignId, role, gameSystem }: { campaignId: string; role: string | undefined; gameSystem: string | null },
  request: CombatRequest & TurnFields,
  actor: Token,
  { sheet, spellRow, groupId, rayOfThisTurn, settings, sent }: { /** The tokens the asker is sent; null for the DM. */ sent: ReadonlySet<string> | null; sheet: unknown; spellRow: () => Promise<CostRow | null>; groupId: string | null; rayOfThisTurn: boolean; settings: CampaignSettings },
): Promise<TurnClaim | null> {
  const mode = modeOf(settings.automation, 'standardActions');
  if (gameSystem && gameSystem !== 'FIFTH_EDITION') return null;
  // By hand nothing is counted or asked for, but what an attack opens is told all the same.
  const manual = mode === 'manual';
  const claim: TurnClaim = { cost: null, problems: [], mode, spend: spendsSlot(mode, request.spend), strict: mode === 'auto' && role !== 'GM', ...(request.anyway && { anyway: true }), hooks: [], frenzy: false };
  if (manual) claim.endsWalk = !(request.kind === 'attack' && request.reaction);
  if (request.kind === 'attack' && !request.spell && !request.reaction && request.bonus === 'flurry') claim.flurry = { gm: role === 'GM' };
  // A spell let go or a long casting that is done: whatever the mode, it is cast now and held no more.
  if (request.spell && !rayOfThisTurn && !request.goesOn && inFight(getState(campaignId), actor.id)) {
    const row = await spellRow();
    const uses = heldCast(campaignId, actor.id, { ...request.spell, ...(row && { id: row.id, name: row.name }) }, request.castFrom === 'ritual');
    if (uses) return { ...claim, uses };
  }
  if (manual && (request.kind !== 'attack' || request.spell || (request.bonus && request.bonus !== 'unlocked'))) return claim;
  const problem = (text: string | null) => { if (text) claim.problems.push(text); };

  if (request.spell) {
    if (rayOfThisTurn) return { ...claim, cost: { kind: 'ray', group: groupId! } };
    const row = await spellRow();
    if (request.goesOn) {
      // The library's row decides which spell is meant: the request's name is only its label.
      const runs = () => spellRuns(campaignId, actor, sheet, row ?? request.spell!);
      // What a creature concentrates on, and a hidden effect, are the DM's alone (services/creatureConcentration.ts): its player is taken at their word, and the DM told where the spell does not run.
      const secret = !sheet && role !== 'GM';
      if (secret) claim.forDm = async () => ((await runs()) ? null : `${tokenDisplayName(actor)} goes on with ${request.spell!.name}, which does not run on it.`);
      if (secret || (await runs())) {
        const slot = RUNNING_SPELLS[lower(row?.name ?? request.spell.name)] ?? request.goesOn.slot;
        // Damage that comes by itself is asked for as a save and takes nothing; anything done with the spell takes something.
        if (!slot && request.kind !== 'save' && request.kind !== 'cast') problem(`Name what going on with ${request.spell.name} takes: an action or a bonus action`);
        return { ...claim, cost: slot ? { kind: 'slot', slot, ...(groupId && { group: groupId }) } : null };
      }
      problem(`${request.spell.name} does not run on this creature`);
    }
    if (sheet) {
      problem(preparedProblem(sheet, request.spell, row, request.castFrom));
      const note = await unpreparedNote(campaignId, sheet, request.spell, row, request.castFrom);
      if (note) {
        claim.note = note;
        // The DM who casts reads it in the answer.
        if (role !== 'GM') claim.forDm = async () => `${tokenDisplayName(actor)}: ${note}.`;
      }
    }
    // What an item casts has the item's own time.
    if (inFight(getState(campaignId), actor.id) && request.castFrom !== 'item' && request.castFrom !== 'feature') problem(longCastProblem(campaignId, settings.rules, request.spell.name, castingTimeOf(row, sheet, request.spell), request.castFrom === 'ritual'));
    if (inFight(getState(campaignId), actor.id) && !(request.kind === 'attack' && request.reaction)) {
      let cost = castCost(request, request.spell, sheet, row, groupId);
      // A spell a feature lets be cast as a bonus action takes that where the action is used, as an object does (objectSlot).
      // Not where the slot is kept (`spend: false`): nothing takes the bonus action, and it is no bonus action spell.
      if (cost.kind === 'cast' && cost.slot === 'action' && claim.spend && sheet && row && request.castFrom !== 'item' && request.castFrom !== 'ritual') {
        const economy = getState(campaignId).combatants.find((c) => c.tokenId === actor.id)?.economy;
        const fits = { level: row.level, school: row.school, castingTime: castingTimeOf(row, sheet, request.spell) };
        if (economy?.action && !economy.bonus && bonusCastFeature(modifiersOf(sheet, await effectsKnownOn(campaignId, actor)), fits)) cost = { ...cost, slot: 'bonus' };
      }
      claim.cost = cost;
      if (cost.kind === 'cast' && cost.slot === 'action' && request.castFrom !== 'item') {
        claim.opens = cost.cantrip ? ['cast', 'cantrip'] : ['cast'];
        claim.hooks = await hooksOf(campaignId, actor, sheet, (hook) => claim.opens!.includes(hook.on) && (!hook.list || !!row?.classes.some((c) => lower(c) === lower(hook.list))));
      }
    }
    return claim;
  }
  if (!inFight(getState(campaignId), actor.id)) return claim;

  const block = sheet ? (await formCreatureOf(sheet))?.statBlock : actor.statBlock;
  if (request.kind === 'save') {
    const from = entryList(block, request.action?.name);
    if (from === 'bonusActions') claim.cost = { kind: 'slot', slot: 'bonus' };
    else if (from === 'actions') {
      const named = lower(baseEntryName(request.action!.name));
      // The save a hit asks for (a poisonous bite) is part of the attack, which took its own.
      if (entriesOf(block, 'actions').some((e) => lower(baseEntryName(e.name)) === named && /\bto hit\b/i.test(e.description))) return claim;
      const part = multiattackOf(block)?.steps.some((s) => s.kind === 'use' && !!s.action && lower(baseEntryName(s.action)) === named);
      claim.cost = part ? { kind: 'multiattackUse', count: multiattackCount(block), multi: true } : { kind: 'slot', slot: 'action' };
    }
    return claim;
  }
  if (request.kind !== 'attack' || request.reaction) return claim;

  const from = entryList(block, request.weapon?.name);
  if (from === 'legendaryActions' || from === 'reactions') return claim;
  const held = await effectsKnownOn(campaignId, actor);
  const facts = weaponFacts(request);
  if (facts.melee && !facts.twoHanded && !facts.unarmed && !facts.improvised) facts.light ||= modifiersOf(sheet, held).some(({ modifier: m }) => m.kind === 'offhandAnyMelee');
  // Of the weapons with the property only crossbows and the blowgun are no firearms.
  const loadsFreely = () => {
    const ignored = /\bcrossbow\b/i.test(facts.name) ? 'crossbowLoading' : /\bblowgun\b/i.test(facts.name) ? null : 'firearmLoading';
    return attackIgnores(request.weaponAttack ?? {}, modifiersOf(sheet, held)).some((i) => i.ignore === ignored);
  };
  const loading = !!sheet && !block && facts.properties.some((p) => p.startsWith('loading')) && !loadsFreely() ? { loading: { weapon: lower(facts.name), shots: carriedCount(sheet, facts.name) } } : {};
  if (request.sweep) {
    if (manual) return claim;
    const mods = modifiersOf(sheet, held);
    const weapon = { range: request.weaponAttack?.range, properties: request.weaponAttack?.properties, ability: request.weaponAttack?.ability };
    const reach = attackOptions(weapon, mods).find((o) => o.sweep && lower(o.name) === lower(request.sweep));
    if (!reach) problem(`${request.sweep} is no feature of this creature for that attack`);
    if (request.bonus || request.haste) problem(`${request.sweep} takes the action`);
    if (reach) problem(await sweepProblem(campaignId, request, actor, reach));
    claim.hooks = bonusHooks(mods).flatMap(({ feature, hook }) => (hook.on === 'meleeCritOrZero' && opensBonus(hook, facts) ? [{ feature, on: hook.on, unlock: hook.unlock }] : []));
    claim.cost = { kind: 'attack', count: 1, ...loading, sweep: { feature: reach?.name ?? request.sweep, target: request.targetTokenId } };
    return claim;
  }
  const by = request.bonus ?? (OFF_HAND_NAME.test(request.weapon?.name ?? '') ? 'offHand' as const : from === 'bonusActions' ? 'feature' as const : undefined);
  if (by === 'unlocked') {
    claim.cost = { kind: 'bonusAttack', by, wants: { do: 'attack', feature: typeof request.feature === 'string' ? request.feature : undefined, attack: facts, all: role === 'GM', at: actor.position } };
    return claim;
  }
  if (manual && by) return claim;
  if (by) {
    const missing = bonusProblem(by, facts, sheet, held);
    problem(missing);
    const more = by === 'flurry' ? modifiersOf(sheet, held).flatMap(({ source, modifier: m }) => (m.kind === 'extraAttack' && m.after === 'flurry' ? [{ feature: source.name, attacks: m.attacks ?? 1 }] : []))[0] : undefined;
    claim.cost = { kind: 'bonusAttack', by, light: facts.light, ...(more && { more, aim: { target: request.targetTokenId, weapon: lower(facts.name) } }) };
    claim.frenzy = by === 'frenzy' && !missing && !!sheet;
    return claim;
  }
  const mods = modifiersOf(sheet, held);
  const own = mods.find(({ modifier: m }) => m.kind === 'attack' && m.attack.bonusAction && lower(m.attack.name) === lower(facts.name));
  if (own) {
    if (manual) return claim;
    if (namedLeft(collectSheetFeatures(sheet), [own.source.name], sheet) === 0) problem(`${own.source.name} has no use left`);
    claim.cost = { kind: 'bonusAttack', by: 'feature' };
    return claim;
  }
  if (mods.some(({ modifier: m }) => m.kind === 'attack' && m.attack.wholeAction && lower(m.attack.name) === lower(facts.name))) {
    if (!manual) claim.cost = { kind: 'slot', slot: 'action' };
    return claim;
  }
  claim.hooks = bonusHooks(mods).flatMap(({ feature, hook }) => (opensBonus(hook, facts) ? [{ feature, on: hook.on, unlock: hook.unlock }] : []));
  if (manual) return claim;
  const aim = { target: request.targetTokenId, weapon: lower(facts.name) };
  // One net is all of its action, and one made with Haste is asked for as that.
  const extras = isNet(facts.name) || request.haste ? [] : await extrasFor(campaignId, mods, aim, actor, { id: request.mapId, sent });
  const forgo = request.forgo && attackOptions({ ...request.weaponAttack }, mods).find((o) => o.forgo && lower(o.name) === lower(request.forgo))?.name;
  if (request.forgo && !forgo) problem(`${request.forgo} is no feature of this creature for that attack`);
  claim.cost = {
    kind: 'attack', ...await attackCountOf(block, sheet, held, request.weapon?.name), light: facts.light, monk: facts.monk, ...(isNet(facts.name) && { net: true }),
    hasted: isHasted(sheet, held), ...(request.haste && { haste: true }),
    // A stat block's Multiattack says itself how often its weapon shoots.
    ...loading,
    ...((forgo || mods.some(({ modifier: m }) => m.kind === 'extraAttack' || (m.kind === 'attackOption' && m.forgo))) && { aim }), ...(extras.length > 0 && { extras }), ...(forgo && { forgo }),
  };
  return claim;
}

/** Why this creature's sheet does not let it do `what` as a bonus action (Fast Hands), or null; a creature without a sheet has the DM's word. */
export async function lacksBonusAction(campaignId: string, token: Token, what: BonusActionMove): Promise<string | null> {
  const sheet = await tokenSheet(campaignId, token);
  if (!sheet || bonusActionMoves(modifiersOf(sheet, await effectsKnownOn(campaignId, token))).some((m) => m.does.includes(what))) return null;
  return 'This character has no feature that makes that a bonus action';
}

/**
 * What using an object takes of the turn (SRD 5.1, Use an Object): the action, or the bonus action for whom a feature lets (Fast
 * Hands), where it is asked for or the action is used already. A refusal where it is asked for and no feature gives it.
 */
export async function objectSlot(campaignId: string, token: Token, asked?: 'action' | 'bonus'): Promise<'action' | 'bonus' | { error: string }> {
  if (asked === 'action') return 'action';
  const economy = getState(campaignId).combatants.find((c) => c.tokenId === token.id)?.economy;
  if (!asked && (!economy?.action || economy.bonus)) return 'action';
  const lacks = await lacksBonusAction(campaignId, token, 'useObject');
  return !lacks && token.characterId ? 'bonus' : asked ? { error: lacks ?? 'This creature has no feature that makes that a bonus action' } : 'action';
}

/** What a feature used on the turn asks of it (services/featureHeal.ts): its action or bonus action. Null as turnClaim's. */
export function slotClaim(role: string | undefined, gameSystem: string | null, settings: CampaignSettings, slot: 'action' | 'bonus' | 'reaction', spend: boolean | undefined): TurnClaim | null {
  const mode = modeOf(settings.automation, 'standardActions');
  if (mode === 'manual' || (gameSystem && gameSystem !== 'FIFTH_EDITION')) return null;
  return { cost: { kind: 'slot', slot }, problems: [], mode, spend: spendsSlot(mode, spend), strict: mode === 'auto' && role !== 'GM', hooks: [], frenzy: false };
}

/**
 * Pay a claim, in one synchronous step with the check: a refusal takes nothing, `warnings` are what the asker is told, and
 * `undo` gives the payment back (null where nothing was counted). `open`: the opened bonus attack it is, `extra`: the one beyond the action's.
 */
export function takeClaim(campaignId: string, tokenId: string, eventId: string, claim: TurnClaim): { ok: true; warnings: string[]; undo: (() => boolean) | null; open?: OpenBonus; extra?: ExtraAttack; ki?: boolean } | { ok: false; error: string; anyway?: true } {
  if (claim.strict && claim.problems.length > 0) return { ok: false, error: claim.problems[0] };
  const said = [...claim.problems, ...(claim.note ? [claim.note] : [])];
  const { cost } = claim;
  const state = getState(campaignId);
  const ownTurn = state.currentTokenId === tokenId;
  // Nothing is open off its own turn (contest.start says the same).
  if (cost?.kind === 'bonusAttack' && cost.by === 'unlocked' && !ownTurn && inFight(state, tokenId)) {
    return claim.strict ? { ok: false, error: NOT_OPEN } : { ok: true, warnings: [...said, NOT_OPEN], undo: null };
  }
  if (claim.uses) {
    const { uses } = claim;
    let held: TurnEconomy[typeof uses];
    const cast = changeEconomy(campaignId, tokenId, (e) => { held = e[uses]; return held ? withoutHeld(e, uses) : null; });
    return { ok: true, warnings: said, undo: cast.ok && held ? () => changeEconomy(campaignId, tokenId, (e) => ({ ...e, [uses]: held })).ok : null };
  }
  const flurry = !!claim.flurry && inFight(state, tokenId);
  // Refused as the other ki moves are off the monk's turn (the DM may).
  if (flurry && !claim.flurry!.gm && !ownTurn) return { ok: false, error: 'Not your turn' };
  const walk = !cost && claim.endsWalk ? state.combatants.find((c) => c.tokenId === tokenId)?.economy?.straight : undefined;
  const counts = flurry || inFight(state, tokenId) && (ownTurn ? !!cost || claim.hooks.length > 0 || !!walk : (cost?.kind === 'cast' || cost?.kind === 'slot') && cost.slot === 'reaction');
  if (!counts) return { ok: true, warnings: said, undo: null };
  const warnings = [...said];
  let open: OpenBonus | undefined;
  let extra: ExtraAttack | undefined;
  let ki: boolean | undefined;
  const counted = changeEconomy(campaignId, tokenId, (before) => {
    const e: TurnEconomy = claim.hooks.length > 0 ? { ...before, events: [...(before.events ?? []), { id: eventId, on: claim.opens ?? ['attackAction'], hooks: claim.hooks }] } : before;
    if (walk) delete e.straight;
    // A strike beyond the two costs no ki, and is no part of a pair.
    const goesOn = flurry && ownTurn && claim.spend && flurryGoesOn(e, cost);
    const struck = flurry && !goesOn ? { ...e, flurry: [...(e.flurry ?? []), eventId] } : e;
    if (flurry) ki = !goesOn && (e.flurry?.length ?? 0) % 2 === 0;
    // Off its turn (the DM) nothing of a turn is taken.
    if (!cost || (flurry && !ownTurn)) return struck;
    const { economy, problems, open: taken, extra: more } = takeTurn(struck, eventId, cost.kind === 'cast' && !ownTurn ? { ...cost, offTurn: true } : cost, claim.spend);
    if (claim.strict && problems.some((p) => p !== NET_ALONE || !claim.anyway)) return problems[0];
    warnings.push(...problems.map(castAnyway));
    open = taken;
    extra = more;
    return economy;
  });
  if (!counted.ok) return counted.error === NET_ALONE ? { ok: false, error: NET_ALONE, anyway: true } : counted;
  // A ray refused nothing and counted nothing where the cast is over its rays: nothing to give back then.
  const back = cost?.kind === 'ray' ? (warnings.length > 0 ? null : (e: typeof counted.economy) => giveRayBack(e, cost.group)) : (e: typeof counted.economy) => {
    const given = giveBack(e, eventId);
    return walk && !e.straight ? { ...(given ?? e), straight: walk } : given;
  };
  return { ok: true, warnings, undo: back && (() => changeEconomy(campaignId, tokenId, back).ok), ...(open && { open }), ...(extra && { extra }), ...(flurry && { ki }) };
}

// ── Help and Frenzy ──

/** The effects of Help on `target` that name this ally. */
async function helpRows(campaignId: string, ally: Pick<Token, 'id'>, target: Pick<Token, 'id' | 'characterId'>): Promise<string[]> {
  if (modeOf((await campaignSettings(campaignId)).automation, 'standardActions') === 'manual') return [];
  const rows = await prisma.activeEffect.findMany({
    where: { ...inForce(campaignId), ...(target.characterId ? { targetCharacterId: target.characterId } : { targetTokenId: target.id }) }, select: { id: true, effect: true },
  });
  return rows.filter((row) => readEffects([row.effect])?.some((e) => e.name === HELPED_AGAINST && e.source.name === 'Help' && e.source.id === ally.id)).map((r) => r.id);
}

/**
 * SRD 5.1, Help: the advantage is for the next ability check, so "Helped" is over once its creature has rolled one, on
 * screen or with real dice (services/dice.ts). Where the campaign keeps standard actions by hand only Help given outside a fight
 * ends here: no turn of the helper's ends that one.
 */
export async function endHelped(io: Server, campaignId: string, creature: { characterId?: string | null; tokenId?: string | null }): Promise<void> {
  const targets = [...(creature.characterId ? [{ targetCharacterId: creature.characterId }] : []), ...(creature.tokenId ? [{ targetTokenId: creature.tokenId }] : [])];
  if (targets.length === 0) return;
  const byHand = modeOf((await campaignSettings(campaignId)).automation, 'standardActions') === 'manual';
  const outside = (e: Effect) => !!e.duration && 'rounds' in e.duration && e.duration.rounds === HELP_WAITS_ROUNDS;
  const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), OR: targets }, select: { id: true, effect: true } });
  const over = rows.filter((row) => readEffects([row.effect])?.some((e) => e.name === HELPED && e.source.name === 'Help' && (!byHand || outside(e)))).map((r) => r.id);
  if (over.length === 0) return;
  const ended: EndedRow[] = [];
  await endRows(prisma, { campaignId, id: { in: over } }, ended);
  await sendEffectsState(io, campaignId);
  await clearEffectConditions(ended);
}

/** After a DM's secret attack, whose end of Help the table would see: what the DM is told to do, or null where there is none. */
export const helpStands = async (campaignId: string, ally: Pick<Token, 'id'>, target: Pick<Token, 'id' | 'characterId'>): Promise<string | null> =>
  ((await helpRows(campaignId, ally, target)).length > 0 ? 'The Help for this attack still stands, as the attack is secret: end it by hand' : null);

/**
 * SRD 5.1, Help: "the first attack roll is made with advantage", so the effect is over once the ally it names has attacked
 * its target, whoever the attack hits or misses. Not where the campaign keeps standard actions by hand.
 */
export async function endHelp(io: Server, campaignId: string, ally: Pick<Token, 'id'>, target: Pick<Token, 'id' | 'characterId'>): Promise<void> {
  const over = await helpRows(campaignId, ally, target);
  if (over.length === 0) return;
  const ended: EndedRow[] = [];
  await endRows(prisma, { campaignId, id: { in: over } }, ended);
  await sendEffectsState(io, campaignId);
  await clearEffectConditions(ended);
}

/** A roll just made, for the effects one roll uses up (model.ts OnceRoll). `says`: what a check's roll calls itself. */
export type MadeRoll = { kind: 'attack'; melee: boolean } | { kind: 'check'; says: string };
type Roller = { characterId?: string | null; tokenId?: string | null };
const letters = (text: string) => text.toLowerCase().replace(/[^a-z]/g, '');

/** The effects on a creature that `roll` uses up. */
async function onceRows(campaignId: string, creature: Roller, roll: MadeRoll) {
  const targets = [...(creature.characterId ? [{ targetCharacterId: creature.characterId }] : []), ...(creature.tokenId ? [{ targetTokenId: creature.tokenId }] : [])];
  if (targets.length === 0) return [];
  const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), OR: targets }, select: { id: true, effect: true } });
  const uses = (once: OnceRoll) => once.kind === roll.kind && (roll.kind === 'attack' ? !once.melee || roll.melee : !once.skill || letters(roll.says).includes(letters(once.skill)));
  return rows.flatMap((row) => (readEffects([row.effect]) ?? []).filter((e) => e.once?.some(uses)).map((e) => ({ id: row.id, name: e.name })));
}

/**
 * Ends what a creature had for its next such roll alone. Never told of a DM's secret roll: the end would show the table that one was made.
 * shortcut: an attack rolled with no target named ends nothing, until such a roll says whether it is a melee one.
 */
export async function endOnce(io: Server, campaignId: string, creature: Roller, roll: MadeRoll): Promise<void> {
  const over = await onceRows(campaignId, creature, roll);
  if (over.length === 0) return;
  const ended: EndedRow[] = [];
  await endRows(prisma, { campaignId, id: { in: over.map((r) => r.id) } }, ended);
  await sendEffectsState(io, campaignId);
  await clearEffectConditions(ended);
}

/** After a DM's secret attack: what `endOnce` would have ended, for the DM to end by hand, or null for nothing. */
export async function onceStands(campaignId: string, creature: Roller, roll: MadeRoll): Promise<string | null> {
  const over = await onceRows(campaignId, creature, roll);
  return over.length > 0 ? `${over.map((r) => r.name).join(' and ')} still stands, as the attack is secret: end it by hand` : null;
}

/** The effect a character in a frenzy carries until its rage ends (services/frenzy.ts gives it its exhaustion then). */
export const FRENZY = 'Frenzy';

/** The first Frenzy attack of a rage: the character is in a frenzy, on the table for its owner and the DM to see. The attack (`eventId`) keeps the effect's id, so taking it back takes both. */
export async function startFrenzy(io: Server, member: { campaignId: string; userId: string }, actor: Token, eventId: string): Promise<void> {
  if ((await effectsKnownOn(member.campaignId, actor)).some((e) => baseFeatureName(e.name) === baseFeatureName(FRENZY))) return;
  const put = await applyEffect(io, { ...member, role: 'GM' }, {
    targets: [{ tokenId: actor.id }], sourceTokenId: actor.id,
    effect: { name: FRENZY, source: { kind: 'feature', name: FRENZY }, modifiers: [], duration: { until: 'manual' } },
  });
  const frenzy = put.ok ? put.created[0] : undefined;
  if (frenzy) changeEconomy(member.campaignId, actor.id, (e) => ({ ...e, ...(e.counted && { counted: e.counted.map((act) => (act.id === eventId ? { ...act, frenzy } : act)) }) }));
}

