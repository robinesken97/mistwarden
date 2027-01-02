// This file holds material under the ORC License, beside CozyVTT's own code under the AGPL-3.0.
// See GAME_CONTENT_NOTICES.md for the notice and credits.

// ============================================
// Character handlers: character.hp.update, character.hp.temporary,
// character.hitdice.spend, the death saves (deathSave.*), the
// concentration saves owed (concentration.*) and the DM's lasting
// changes (character.lasting.give, character.lasting.end).
// Players act on their own characters; the GM may act on any of them.
// ============================================

import { noteHitPoints } from '../../services/appliedChanges';
import { isDeepStrictEqual } from 'util';
import { randomUUID } from 'crypto';
import { Server } from 'socket.io';
import type { Character, Prisma } from '@prisma/client';
import { undoableEvent, type About } from '../../services/tableUndo';
import { AuthenticatedSocket } from '../auth';
import { prisma } from '../../config/database';
import logger from '../../utils/logger';
import { toJson } from '../../utils/prisma-json';
import { currentHpInPlay, extractCharacterHp, hpInPlay } from '../../utils/characterHp';
import { sheetAsRead } from '../../legacy/sheetConversion';
import type { FifthEditionCharacterData } from '../../validators/game-systems/fifthEdition.schema';
import { withinCeiling } from '../shared';
import { campaignSockets, emitCharacterUpdated, notifyCharacterChanged, stillInCampaign, bestEffort } from '../utils';
import type { AuthenticatedFields } from '../auth';
import { characterInCampaign } from '../../utils/characterCampaign';
import { revivedSheet } from '../../utils/rules/effects/revival';
import {
  applyHitPointChange,
  effectiveMaxHitPoints,
  grantTemporaryHitPoints,
  deathSavesAfterHitPoints,
  deathSavesMode,
  deathSaveRoll,
  deathSaveStatus,
  DEAD_NOT_HEALED,
  sheetIsDead,
  diedOfExhaustion,
  type AutomationMode,
  type DeathSaveChange,
  type DeathSaves,
} from '../../utils/rules/hitPoints';
import { LastingEndSchema, LastingGiveSchema } from '../../validators/effects';
import { endLastingChange, giveLastingChange } from '../../services/lastingChanges';
import { CharacterTemporaryHpSchema, TEMPORARY_HP_PAYLOAD_REFUSAL } from '../../validators/characters';
import { resendInitiativeState } from '../../services/initiative';
import { actingTurn, getState, markDeathSaveRolled, unmarkDeathSaveRolled } from '../initiativeState';
import { rollForMember } from '../../services/dice';
import { dropProposal, holdRoll, keepRoll, propose, sendProposals, openProposals, takeProposal, type DeathSaveStep } from '../../services/deathSaveProposals';
import { openSave, saveTaken, type PendingConcentrationSave } from '../../utils/concentrationSaves';
import { ABILITY_LABELS, abilityTermOf, conditionsOnRollsMode, fifthEditionSaveBreakdown, formatModifier, isInspirationDie, rollModeFor, ruledTerms, wearsAdamantine, type RollModeReason } from '../../utils/rules/fifthEdition';
import { keptD20 } from '../../utils/rules/combatResolve';
import { grantDie, grantRefusal, grantSpellDie } from '../../utils/featureSpend';
import { ackFrom, refuseRequest, type SocketAck } from '../ack';
import { noteDeathSave, turnDeathSave } from '../../services/fortuneSave';
import { campaignEffectsMode, inForce, termsReadBy } from '../../services/effects';
import { endConcentrationOf, keepByFeature } from '../../services/concentration';
import { forHit, hitStands, saveBack, saveHeld, saveTakenOff, type SaveHit } from '../../services/concentrationHits';
import { concentrationMode } from '../../services/creatureConcentration';
import { secretSources, type EndedRow } from '../../services/effectConditions';
import { afterWards, readWards, writeWards } from '../../services/pointWards';
import { fellUnconscious, settleHitPoints } from '../../services/bindingConditions';
import { tellDeath } from '../../services/deathNotice';
import { deathSaveRoller, rollRowSave, saveRoller } from '../../services/effectClock';
import { throwsRealDice } from '../../services/realDice';
import { typedExpression, typedWords } from '../../services/typedRolls';
import type { TypedRoll } from '../../validators/typedRoll';
import { promptCharacterHit } from '../../services/eventPrompts';
import { controlSavesOnDamage } from '../../services/effectControl';
import { wakeOnDamage } from '../../services/nightWatch';
import { hitPointsFell, stirred } from '../../services/idleTurn';
import { slotClaim, takeClaim } from '../../services/combatCosts';
import { featureUser } from '../../services/featureHeal';
import { droppedToZero, mayNameAttacker, onReducedToZero, type KilledCreature } from '../../services/featureKill';
import { bluntingOf, characterModifiers, hindersConcentration, tellBluntKept } from '../../services/hitFollowUps';
import { say } from '../../services/featureTurn';
import { afterGrant, afterUse } from '../../services/moments';
import { tableRulesOf } from '../../utils/rules/tableRules';
import { enduresFall, killsOutright, useSpentText, zeroHpSaveCounted, zeroHpSaveOf, type Endures, type ZeroHpSave } from '../../utils/rules/effects/relentless';
import { heldEffectsOn } from '../../utils/sheetConditions';
import { damageThroughBuffers } from '../../utils/rules/effects/buffers';
import { DAMAGE_TYPES, readEffects, type DamageType } from '../../utils/rules/effects/model';
import { collectModifiers, defendedDamage, type SourcedModifier } from '../../utils/rules/effects/evaluate';
import { abilityKeyModifier } from '../../utils/rules/effects/formula';
import { hitDieHealing, partyRestHealDie } from '../../utils/rules/effects/rest';
import { fightHitDie, hitDiceTotal, treatForHitDie } from '../../utils/rules/hitDiceRules';
import { campaignSettings } from '../../services/turnEconomy';
import { defenseLines, type HitPart, type HitTraits } from '../../utils/rules/effects/res';
import { HitPartsSchema } from '../../validators/effects';
import { hitByItem, withTraits } from './damage';
import { dieGiverName, emitHitPoints, emitToSheetHpReaders, hpMaxBonuses, knownCurrentHp, sheetReadByAll, withConcentrationSaveAsShown, withCurrentHp, withinMaximum, type HpMaxBonus } from '../../services/sheetHp';
import { formDamage, formHealing } from '../../utils/rules/transform';
import { formEnded, formOf, sheetHitAfterDefenses, type StoredForm } from '../../services/transform';
import { SHARE_DEALT, claimShare } from '../../services/areaZones';
import { immersedAgainst } from '../../services/immersion';
import { playsSheet } from '../../utils/standIns';

/** A form's hit points as `character.hp.updated` carries them beside the character's own; nothing without one. */
const formHp = (form: StoredForm | null): { form?: { current: number; max: number } } => (form ? { form: { current: form.current, max: form.maximum } } : {});

/** The largest change of hit points one event may make, either way. */
const MAX_HP_DELTA = 100_000;

/** The parts of a character blob this handler touches — see `charData` below. */
interface HpBlock {
  current?: unknown;
  maximum?: unknown;
  temporary?: unknown;
}
/** One hit dice pool as it sits in the blob, read loosely: only `remaining` is touched. */
type HitDiceEntry = Partial<Record<keyof NonNullable<FifthEditionCharacterData['hitDice']>[number], unknown>>;
interface CharacterHitDiceData {
  hitDice?: unknown;
  [key: string]: unknown;
}
interface CharacterHpData {
  /** 5E and Fantasy d20 keep HP here. */
  hp?: HpBlock;
  /** 5E only. */
  deathSaves?: DeathSaves;
  /** Horror d100 keeps it here. */
  hitPoints?: HpBlock;
  [key: string]: unknown;
}

type Refusal = { error: string };

/** A hit point change as applied, with what it did to a 5E sheet's death saves. */
type HpApplied = {
  data: CharacterHpData;
  /** `form`: the hit points of a form the character is in, on top of its own (services/transform.ts). */
  hp: { current: number; max: number; temp: number; form?: { current: number; max: number } };
  deathSave?: DeathSaveChange;
  /** The damage that reached the character's own hit points, past its temporary ones and a form's; what went below 0 included. */
  through?: number;
  /** The damage a buffer pool took: the sheet changed beyond its hit points. */
  buffered?: number;
  /** Relentless Endurance, Relentless Rage: the character stands at 1 hit point by the feature `by` (`used`), or its player may see to it (`offered`). `damage` is what got through; `told` the line of each feature, `gmOnly` for a source the player is not told. */
  endured?: { as: 'used' | 'offered'; damage: number; by: string; told: Array<{ name: string; text: string; gmOnly: boolean }> };
  /** A save decides whether it stands at 1 hit point (Relentless Rage) and is not rolled yet: nothing of this change may be written before it is (withZeroHpSave). */
  owedZeroSave?: ZeroHpSave & { hidden: boolean };
  /** This change killed it outright by the table's rule (Instant Death), and the sheet says so. */
  killed?: true;
  /** Instant Death by the table's rule, not written: for the GMs to mark. */
  outright?: true;
  /** The form whose hit points the change took to 0: off the sheet, for formEnded to carry through. */
  formEnded?: StoredForm;
};

/** What `withDeathSaves` needs of what keeps a creature from 0 hit points: its modifiers, the damage it took with the types known of it, and a save once it was rolled (`byHand`: it could not be). `hidden`: the sources the player is not told (secretSources). */
interface ZeroSave { mods: readonly SourcedModifier[]; hidden?: ReadonlySet<string>; taken?: number; types?: readonly DamageType[]; rolled?: { total: number | null; passed: boolean } | 'byHand' }
const NO_ZERO_SAVE: ZeroSave = { mods: [] };

/**
 * Run a change of a character's hit points that a save may keep from 0 (Relentless Rage). `attempt` works it out in its transaction
 * and, where that save is owed, hands it back with nothing written; it is then rolled as every save is (services/effectClock.ts
 * rollRowSave), outside the transaction, and the change worked out anew with it, on the sheet as it is then.
 */
async function withZeroHpSave<T extends object>(io: Server, campaignId: string, characterId: string, attempt: (rolled?: ZeroSave['rolled']) => Promise<T>): Promise<Exclude<T, { owedZeroSave: ZeroHpSave }>> {
  type Done = Exclude<T, { owedZeroSave: ZeroHpSave }>;
  const first = await attempt();
  const owed = (first as Pick<HpApplied, 'owedZeroSave'>).owedZeroSave;
  if (!owed) return first as Done;
  const { name, ability, dc, hidden } = owed;
  if (!hidden && (await throwsRealDice(campaignId, { targetCharacterId: characterId }))) {
    // What dealt the damage does not wait for the number: it falls to 0, and stands again once the save is made.
    void bestEffort('character.zeroSave', () => askZeroSave(io, campaignId, characterId, owed));
    return await attempt('byHand') as Done;
  }
  const saved = await rollRowSave(io, campaignId, { targetCharacterId: characterId, targetTokenId: null, hidden }, ability, name, dc);
  return await attempt(saved && saved.passed !== null ? { total: saved.total, passed: saved.passed } : 'byHand') as Done;
}

/** The save that keeps a character from 0 hit points asked of its player: made, it is counted, and one that passes brings it to 1 where it still lies at 0. */
async function askZeroSave(io: Server, campaignId: string, characterId: string, { name, ability, dc, counted, features }: ZeroHpSave): Promise<void> {
  const saved = await rollRowSave(io, campaignId, { targetCharacterId: characterId, targetTokenId: null, hidden: false }, ability, name, dc, undefined, { mayAsk: true });
  if (!saved || saved.passed === null) return;
  const lies = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const row = await tx.character.findUnique({ where: { id: characterId }, select: { data: true, gameSystem: true } });
    const sheet = row && sheetAsRead(row.gameSystem, row.data) as CharacterHpData | null;
    if (!sheet) return false;
    if (counted) await tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...sheet, zeroHpSaves: zeroHpSaveCounted(sheet, name) }) } });
    return !sheetIsDead(sheet) && (hpCurrentOf(sheet) ?? 1) <= 0;
  });
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { id: true, userId: true } });
  if (!saved.passed || !lies || !character) return;
  await changeCharacterHitPoints(io, campaignId, characterId, 1);
  await say(io, campaignId, character, name, `1 hit point instead of 0. What ended as it fell goes on: put it back by hand${features ? ', and mark the use' : ''}`);
}

/** The modifiers that keep a creature from 0 hit points, by a save or without: the sheet's with the table's effects on it (a rage). None are read where nothing is lost. `noDamage`: it drops to 0 without taking damage, so no save against damage helps. */
async function zeroSaveMods(tx: Prisma.TransactionClient, campaignId: string, characterId: string, gameSystem: string | null, read: unknown, change: number, noDamage = false): Promise<Pick<ZeroSave, 'mods' | 'hidden'>> {
  if (gameSystem !== 'FIFTH_EDITION' || change >= 0) return NO_ZERO_SAVE;
  const held = await heldEffectsOn(tx, campaignId, { characterId });
  const mods = collectModifiers({ sheet: read, applied: held.map((h) => h.effect), mind: formOf(read)?.mind })
    .filter(({ modifier: m }) => m.kind === 'zeroHpStay' || (m.kind === 'zeroHpSave' && !(noDamage && (m.dcDamage || m.notFrom || m.notCritical))));
  return { mods, hidden: secretSources(held) };
}

/** The damage types a hit names, each part's of several. */
const typesOf = (hit: TypedHit | PartedHit | null | undefined): DamageType[] => (!hit ? [] : 'parts' in hit ? hit.parts.flatMap((p) => (p.type && p.amount > 0 ? [p.type] : [])) : [hit.type]);

/**
 * `data` with the death save rules applied to a 5E sheet whose current hit
 * points went from `before` to `after` (utils/rules/hitPoints.ts), as the
 * campaign's `deathSaves` mode says: stored in `auto`, only proposed in
 * `suggest`, untouched but reported in `manual` (the player marks the pips).
 * `critical` is a critical hit at 0 hit points: two failures. Other systems
 * come back as they were.
 */
function withDeathSaves(
  gameSystem: string | null,
  change: HpApplied,
  hp: { before: number; damageThrough: number },
  mode: AutomationMode,
  critical = false,
  instantDeath = false,
  knockOut = false,
  zero: ZeroSave = NO_ZERO_SAVE,
): HpApplied {
  let applied: HpApplied = { ...change, through: hp.damageThrough };
  if (gameSystem !== 'FIFTH_EDITION') return applied;
  // What a buffer pool took is no damage to the creature.
  const taken = zero.taken === undefined ? undefined : zero.taken - (applied.buffered ?? 0);
  const fall = { before: hp.before, after: applied.hp.current, damage: hp.damageThrough, max: applied.hp.max, taken, types: zero.types, critical };
  const endures = enduresFall(applied.data, fall, zero.mods);
  const save = zeroHpSaveOf(zero.mods, applied.data, fall);
  // SRD 5.1, Knocking a Creature Out: the blow that brings it to 0 leaves it unconscious and stable, however hard.
  const knockedOut = knockOut && fall.before > 0 && fall.after <= 0;
  const outright = instantDeath && !knockedOut && killsOutright(fall) && !sheetIsDead(applied.data);
  const secret = (name: string): boolean => zero.hidden?.has(name) === true;
  /** At 1 hit point by the feature `by`, with the sheet's list after what it cost. */
  const stands = (by: string, features?: Endures['features'], cost?: string): HpApplied => {
    const { features: _templates, ...rest } = applied.data;
    return {
      ...applied, data: { ...(features ? { ...rest, featuresAndTraits: features } : applied.data), hp: { ...applied.data.hp, current: 1 } }, hp: { ...applied.hp, current: 1 },
      endured: { as: 'used', damage: hp.damageThrough, by, told: [{ name: by, text: `1 hit point instead of 0${cost ? `, ${cost}` : ''}`, gmOnly: secret(by) }] },
    };
  };
  const offered = [
    ...(save ? [{ name: save.name, text: `a ${ABILITY_LABELS[save.ability]} saving throw, DC ${save.dc}, may keep it at 1 hit point instead of 0`, gmOnly: secret(save.name) }] : []),
    ...(endures ? [{ name: endures.name, text: `may stand at 1 hit point instead of 0, ${endures.cost ? `for ${endures.cost.amount} ${endures.cost.from}` : useSpentText(endures.features, endures.name).offered}`, gmOnly: secret(endures.name) }] : []),
  ];
  if (offered.length > 0 && (mode !== 'auto' || (save && zero.rolled === 'byHand'))) return { ...applied, ...(outright && { outright: true as const }), endured: { as: 'offered', damage: hp.damageThrough, by: offered[0].name, told: offered } };
  if (save && !zero.rolled) return { ...applied, owedZeroSave: { ...save, hidden: secret(save.name) } };
  if (save && zero.rolled && zero.rolled !== 'byHand') {
    // Made is counted, whatever came of it. Against the DC as it is under the lock: a hit at the same moment may have raised it.
    // shortcut: a hidden effect's saves are not counted, for the sheet its player reads would name it: its DC does not rise. Count them on its row once a table hides one with `dcStep`.
    if (save.counted && !secret(save.name)) applied = { ...applied, data: { ...applied.data, zeroHpSaves: zeroHpSaveCounted(applied.data, save.name) } };
    if (zero.rolled.total === null ? zero.rolled.passed : zero.rolled.total >= save.dc) return stands(save.name, save.features, save.features && useSpentText(save.features, save.name).spent);
  }
  if (endures) return stands(endures.name, endures.features, endures.cost ? `for ${endures.cost.amount} ${endures.cost.from}` : useSpentText(endures.features, endures.name).spent);
  if (outright && mode === 'auto') {
    const proposed: DeathSaves = { successes: 0, failures: 3 };
    return { ...applied, killed: true, data: { ...applied.data, deathSaves: proposed }, deathSave: { proposed, reason: critical ? 'critical' : 'damage', applied: true, ...deathSaveStatus(proposed) } };
  }
  if (instantDeath && knockedOut && mode === 'auto') {
    const proposed: DeathSaves = { successes: 3, failures: 0 };
    return { ...applied, data: { ...applied.data, deathSaves: proposed }, deathSave: { proposed, reason: 'stabilized', applied: true, ...deathSaveStatus(proposed) } };
  }
  // Manual works the outcome out as suggest does, never stores it, and only says it.
  const deathSave = deathSavesAfterHitPoints({ ...hp, after: applied.hp.current }, applied.data.deathSaves, mode === 'manual' ? 'suggest' : mode, critical);
  if (outright) applied = { ...applied, outright: true };
  if (!deathSave) return applied;
  const data = deathSave.applied ? { ...applied.data, deathSaves: deathSave.proposed } : applied.data;
  return { ...applied, data, deathSave };
}

/**
 * `withConcentrationSaveAsShown` for a change as applied. The save counts the damage taken: a character that stands at 1 by
 * Relentless Endurance lost fewer hit points than it took, so the sheet is read as if it had stood that much higher.
 */
function withSaveOwed(read: unknown, applied: HpApplied, stoodAt: number | null, shown: number | null, byTable: boolean, hindered: boolean): CharacterHpData {
  const more = applied.endured?.as === 'used' && stoodAt !== null ? applied.endured.damage + 1 - stoodAt : 0;
  return withConcentrationSaveAsShown(more ? withCurrentHp(read, stoodAt! + more) : read, applied.data, shown === null ? null : shown + more, byTable, hindered);
}

/** What the GMs are told of an instant death the campaign leaves to them. */
const DIES_OUTRIGHT = 'the damage left over at 0 hit points reaches the hit point maximum: the rules say the character dies';

/** Says what kept it at 1 hit point, or may, to the GM and the character's owner, as a turn line of a feature is; a hidden source to the GM alone. */
const sayEndured = async (io: Server, campaignId: string, character: Pick<Character, 'id' | 'userId'>, endured: HpApplied['endured']): Promise<void> => {
  for (const { name, text, gmOnly } of endured?.told ?? []) await say(io, campaignId, character, name, text, gmOnly);
};

/**
 * The sheet with `delta` applied to its current hit points, clamped to 0 and
 * the maximum, or why it cannot be. In 5E and Fantasy d20 damage takes
 * temporary hit points first and only the rest comes off current hit points;
 * healing does not restore them (both rulebooks say so). A Horror d100
 * character's hit points stop at the maximum alone: damage takes them below 0.
 *
 * With `buffers` (the campaign lets effects act), damage meets the sheet's
 * buffer pools (effects/buffers.ts, Arcane Ward) before temporary hit
 * points; damage a pool took is no damage to the creature, so it owes no
 * death save and no concentration save.
 *
 * Only the HP-bearing corners of the sheet are described: the blob is a full
 * character in one of several systems, and nothing else is read or written.
 * The values stay `unknown` until the checks below establish they are numbers.
 */
function applyHpDelta(
  gameSystem: string | null,
  stored: unknown,
  delta: number,
  mode: AutomationMode = 'manual',
  critical = false,
  buffers = false,
  maxBonus = 0,
  instantDeath = false,
  knockOut = false,
  zero: ZeroSave = NO_ZERO_SAVE,
): HpApplied | Refusal {
  const charData = stored as CharacterHpData;
  switch (gameSystem) {
    case 'FIFTH_EDITION':
    case 'FANTASY_D20': {
      if (!charData?.hp || typeof charData.hp.maximum !== 'number') {
        return { error: 'Character does not have HP tracking' };
      }
      // Buffer pools are a 5E sheet's (featuresAndTraits).
      const warded = buffers && gameSystem === 'FIFTH_EDITION' && delta < 0 ? damageThroughBuffers(charData, -delta) : null;
      const sheet = warded?.data ?? charData;
      const change = warded ? -warded.damage : delta;
      // The maximum as the effects in force read it (Aid); the stored one is written back as it was.
      const max = effectiveMaxHitPoints(charData.hp.maximum, maxBonus);
      const heldTemp = typeof charData.hp.temporary === 'number' ? Math.max(0, charData.hp.temporary) : 0;
      const before = typeof charData.hp.current === 'number' ? charData.hp.current : max;
      // A form (services/transform.ts): damage past temporary hit points meets its hit points, healing heals it, and only
      // what goes past its 0 reaches the character's own, the form ending (rules/transform.ts formDamage).
      const form = gameSystem === 'FIFTH_EDITION' ? formOf(charData) : null;
      if (form && change !== 0) {
        const temp = change < 0 ? Math.max(0, heldTemp + change) : heldTemp;
        const past = change < 0 ? -change - (heldTemp - temp) : 0;
        const met = change < 0 ? formDamage(form, past) : { form: formHealing(form, change), through: 0, ended: false };
        const { current } = applyHitPointChange({ current: before, max, temp: 0 }, -met.through);
        const own = { ...charData.hp, current, ...(temp !== heldTemp && { temporary: temp }) };
        const { form: _old, ...bare } = own as typeof own & { form?: unknown };
        const hp = met.ended ? bare : { ...bare, form: met.form };
        return withDeathSaves(gameSystem, {
          data: { ...sheet, hp },
          hp: { current, max, temp, ...(!met.ended && { form: { current: met.form.current, max: met.form.maximum } }) },
          ...(warded && warded.absorbed > 0 && { buffered: warded.absorbed }),
          ...(met.ended && { formEnded: form }),
        }, { before, damageThrough: met.through }, mode, critical, instantDeath, knockOut, zero);
      }
      const { current, temp } = applyHitPointChange({ current: before, max, temp: heldTemp }, change);
      const hp = temp !== heldTemp ? { ...charData.hp, current, temporary: temp } : { ...charData.hp, current };
      // The damage neither a buffer pool nor temporary hit points took.
      const damageThrough = change < 0 ? -change - (heldTemp - temp) : 0;
      return withDeathSaves(gameSystem, { data: { ...sheet, hp }, hp: { current, max, temp, ...formHp(form) }, ...(warded && warded.absorbed > 0 && { buffered: warded.absorbed }) }, { before, damageThrough }, mode, critical, instantDeath, knockOut, zero);
    }
    case 'HORROR_D100': {
      if (!charData?.hitPoints || typeof charData.hitPoints.maximum !== 'number') {
        return { error: 'Character does not have HP tracking' };
      }
      const max = charData.hitPoints.maximum;
      // No lowest: a character can lose more hit points than they have, and
      // the number below 0 is kept track of (open d100 rules, p. 14, Hit
      // Points). Healing stops at the maximum.
      const current = Math.min(max, (typeof charData.hitPoints.current === 'number' ? charData.hitPoints.current : max) + delta);
      return {
        data: { ...charData, hitPoints: { ...charData.hitPoints, current } },
        hp: { current, max, temp: 0 },
        through: Math.max(0, 0 - delta),
      };
    }
    default:
      return { error: 'HP tracking not supported for this game system' };
  }
}

/**
 * The sheet with its current hit points set to `target`, as a number typed
 * into the roster: temporary hit points stay as they are (a typed number is
 * what the hit points are, not damage). Clamped as `applyHpDelta` clamps.
 */
function applyHpSet(
  gameSystem: string | null,
  stored: unknown,
  target: number,
  mode: AutomationMode = 'manual',
  maxBonus = 0,
): HpApplied | Refusal {
  const charData = stored as CharacterHpData;
  switch (gameSystem) {
    case 'FIFTH_EDITION':
    case 'FANTASY_D20': {
      if (!charData?.hp || typeof charData.hp.maximum !== 'number') {
        return { error: 'Character does not have HP tracking' };
      }
      const max = effectiveMaxHitPoints(charData.hp.maximum, maxBonus);
      const before = typeof charData.hp.current === 'number' ? charData.hp.current : max;
      const temp = typeof charData.hp.temporary === 'number' ? Math.max(0, charData.hp.temporary) : 0;
      // In a form, a typed number is the form's hit points, the top layer; at 0 the form ends with nothing carried over.
      const form = gameSystem === 'FIFTH_EDITION' ? formOf(charData) : null;
      if (form) {
        const set = Math.min(form.maximum, Math.max(0, target));
        const { form: _old, ...bare } = charData.hp as HpBlock & { form?: unknown };
        const hp = set > 0 ? { ...bare, form: { ...form, current: set } } : bare;
        const own = typeof charData.hp.current === 'number' ? charData.hp.current : max;
        return { data: { ...charData, hp }, hp: { current: own, max, temp, ...(set > 0 && { form: { current: set, max: form.maximum } }) }, ...(set <= 0 && { formEnded: form }) };
      }
      const current = Math.min(max, Math.max(0, target));
      // A typed number is not damage: only healing from 0 touches the death saves.
      return withDeathSaves(gameSystem, { data: { ...charData, hp: { ...charData.hp, current } }, hp: { current, max, temp } }, { before, damageThrough: 0 }, mode);
    }
    case 'HORROR_D100': {
      if (!charData?.hitPoints || typeof charData.hitPoints.maximum !== 'number') {
        return { error: 'Character does not have HP tracking' };
      }
      const max = charData.hitPoints.maximum;
      const current = Math.min(max, target);
      return { data: { ...charData, hitPoints: { ...charData.hitPoints, current } }, hp: { current, max, temp: 0 } };
    }
    default:
      return { error: 'HP tracking not supported for this game system' };
  }
}

/** The sheet with one die spent from the pool at `index`, or why it cannot be. */
function spendHitDie(stored: unknown, index: number): { data: CharacterHitDiceData } | Refusal {
  const charData = stored as CharacterHitDiceData;
  const pools = Array.isArray(charData?.hitDice) ? (charData.hitDice as HitDiceEntry[]) : null;
  if (!pools || !pools[index]) return { error: 'No hit dice pool at that position' };
  const remaining = typeof pools[index].remaining === 'number' ? (pools[index].remaining as number) : 0;
  if (remaining <= 0) return { error: 'No hit dice remaining to spend' };
  const hitDice = pools.map((entry, at) => (at === index ? { ...entry, remaining: remaining - 1 } : entry));
  return { data: { ...charData, hitDice } };
}

/**
 * What one Hit Die of the pool at `index` rolls, written as the sheet's spend button writes it
 * (frontend utils/hitDice.ts hitDieExpression and spendRoll), so the roll line reads the same:
 * the pool's `die` as written ("d10", "2d6", one trailing + dropped), else one die of the older
 * pool string ("5d10" → "1d10"), then the Constitution modifier with its sign ("d10+2", "d10+0").
 * Null where the pool names no die; the dice parser judges the rest when it is rolled.
 */
function hitDieRoll(stored: unknown, index: number, con: number): { expression: string; className: string } | null {
  const pools = (stored as CharacterHitDiceData | null)?.hitDice;
  const pool = Array.isArray(pools) ? (pools[index] as HitDiceEntry | undefined) : undefined;
  if (!pool) return null;
  const written = typeof pool.die === 'string' ? pool.die.trim().replace(/\+$/, '').trimEnd() : '';
  const size = !written && typeof pool.total === 'string' ? /d\s*(\d+)/i.exec(pool.total)?.[1] : undefined;
  const die = written || (size ? `1d${Number(size)}` : '');
  if (!die) return null;
  return { expression: `${die}${con >= 0 ? '+' : ''}${con}`, className: typeof pool.class === 'string' ? pool.class.trim() : '' };
}

/** A die given back: what the optional rules took for it (`before` to `after`) goes back where nothing changed it since. */
function withoutRuled(read: CharacterHitDiceData, before: CharacterHitDiceData, after: CharacterHitDiceData): CharacterHitDiceData {
  const out = { ...read };
  for (const key of ['inventory', 'hitDiceTreated', 'hitDiceAction']) {
    if (isDeepStrictEqual(before[key], after[key]) || !isDeepStrictEqual(out[key], after[key])) continue;
    if (before[key] === undefined) delete out[key];
    else out[key] = before[key];
  }
  return out;
}

/** How the roll a spent Hit Die makes is filed, as the client would file its own roll: the name shown, the token, secret. */
type HitDieRollContext = { characterName?: string; tokenId?: string; mapId?: string; secret?: boolean };

/** The roll context of a `character.hitdice.spend` payload, read loosely: rollForMember's schema checks each field again. */
function hitDieRollContext(value: unknown): HitDieRollContext {
  if (!value || typeof value !== 'object') return {};
  const v = value as Record<string, unknown>;
  return {
    ...(typeof v.characterName === 'string' && { characterName: v.characterName }),
    ...(typeof v.tokenId === 'string' && typeof v.mapId === 'string' && { tokenId: v.tokenId, mapId: v.mapId }),
    ...(v.secret === true && { secret: true }),
  };
}

/** What the optional Hit Die rules answer for one sheet: refused, or the sheet with what they take; `undo` gives the action back. */
type HitDieRuled = { ok: true; sheet: Record<string, unknown>; undo?: () => unknown } | { ok: false; error: string };

/**
 * The campaign's optional Hit Die rules (rules/hitDiceRules.ts) for one spend, read first; what it answers runs on the
 * sheet under its row's lock, before the die is taken. In a fight where the table lets Hit Dice be spent there, every die
 * is the creature's own turn's and the first takes the action as `standardActions` says, and the DM is never refused; else
 * a healer's kit is used where the table asks for one.
 */
async function hitDieRules(socket: AuthenticatedSocket, character: Character): Promise<{ ok: true; apply: (sheet: object) => HitDieRuled } | { ok: false; error: string }> {
  const campaignId = socket.campaignId!;
  const settings = await campaignSettings(campaignId);
  const rules = tableRulesOf(settings.rules);
  const gm = socket.role === 'GM';
  const kit = (sheet: object) => treatForHitDie(sheet as Record<string, unknown>, rules.healersKitForHitDice, gm);
  const state = getState(campaignId);
  if (!rules.hitDiceInFight || !state.active) return { ok: true, apply: kit };
  const user = await featureUser({ campaignId, role: socket.role!, userId: socket.userId! }, character.id);
  if (!user.ok) return user;
  const tokenId = user.own?.token.id;
  if (!tokenId || !state.combatants.some((c) => c.tokenId === tokenId)) return { ok: true, apply: kit };
  return {
    ok: true,
    apply: (sheet) => {
      const now = getState(campaignId);
      // An action is taken on the creature's own turn, and so is every die of it.
      if (now.currentTokenId !== tokenId && !gm) return { ok: false, error: 'Not your turn' };
      const die = fightHitDie(sheet, hitDiceTotal(sheet), now.turnId ?? '');
      if (die.problem && !gm) return { ok: false, error: die.problem };
      const claim = die.first ? slotClaim(socket.role, character.gameSystem, settings, 'action', undefined) : null;
      const turn = claim ? takeClaim(campaignId, tokenId, `hitdice:${character.id}`, claim) : null;
      if (turn && !turn.ok) return turn;
      return { ok: true, sheet: { ...sheet, hitDiceAction: die.spent }, ...(turn?.ok && turn.undo && { undo: turn.undo }) };
    },
  };
}

/** The 5E sheets of the campaign's party: every character a member plays, and `self`. One not everybody reads has no name here, so a roll cannot name it. */
async function partySheets(campaignId: string, self: Character): Promise<Array<{ name: string; data: unknown }>> {
  const memberships = await prisma.campaignMembership.findMany({ where: { campaignId }, select: { characterIds: true } });
  const ids = [...new Set(memberships.flatMap((m) => m.characterIds))].filter((id) => id !== self.id);
  const others = ids.length
    ? await prisma.character.findMany({ where: { id: { in: ids }, campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, userId: true, npc: true, name: true, data: true } })
    : [];
  const sheets = [self, ...others.map((c) => ({ ...c, data: sheetAsRead('FIFTH_EDITION', c.data) }))];
  return Promise.all(sheets.map(async (c) => ({ name: (await sheetReadByAll(campaignId, c)) ? c.name : '', data: c.data })));
}

/**
 * The sheet with `temporary` temporary hit points in place of any it had, or
 * why it cannot be. They never add together (grantTemporaryHitPoints): the
 * character keeps the ones it has, which changes nothing, or takes these.
 */
function takeTemporaryHp(
  gameSystem: string | null,
  stored: unknown,
  temporary: number,
): { data: CharacterHpData; hp: { current: number; max: number; temp: number; form?: { current: number; max: number } } } | Refusal {
  if (gameSystem === 'HORROR_D100') return { error: 'Horror d100 sheets keep no temporary hit points' };
  const charData = stored as CharacterHpData;
  const heldTemp = typeof charData?.hp?.temporary === 'number' ? charData.hp.temporary : 0;
  const grant = grantTemporaryHitPoints(heldTemp, temporary, gameSystem);
  if (!grant) return { error: 'Temporary hit points are not tracked for this game system' };
  if (!charData?.hp || typeof charData.hp.maximum !== 'number') {
    return { error: 'Character does not have HP tracking' };
  }
  const max = charData.hp.maximum;
  const current = typeof charData.hp.current === 'number' ? charData.hp.current : max;
  // Others in place of the ones an effect granted: no longer its own, so they stay when it ends (rules/effects/tempHp.ts).
  const { temporaryFrom: _mark, ...unmarked } = charData.hp as HpBlock & { temporaryFrom?: unknown };
  const hpBlock = grant.take === heldTemp ? { ...charData.hp, temporary: grant.take } : { ...unmarked, temporary: grant.take };
  // A form stays as it is: temporary hit points sit over its hit points (applyHpDelta).
  return { data: { ...charData, hp: hpBlock }, hp: { current, max, temp: grant.take, ...formHp(gameSystem === 'FIFTH_EDITION' ? formOf(charData) : null) } };
}

/** Why a 5E sheet makes no death save now, or null when it does: at 0 hit points, neither dead nor stable. */
function noDeathSaveNeeded(stored: unknown): string | null {
  const sheet = stored as CharacterHpData;
  if (typeof sheet?.hp?.maximum !== 'number') return 'Character does not have HP tracking';
  // In a form its hit points are the ones in play (utils/characterHp.ts): none is made while it stands.
  if ((currentHpInPlay(sheet.hp) ?? sheet.hp.maximum) > 0) return 'No death save: the character has hit points';
  const { dead, stable } = deathSaveStatus(sheet.deathSaves, (sheet as { exhaustionLevel?: unknown }).exhaustionLevel);
  if (dead) return 'No death save: the character is dead';
  if (stable) return 'No death save: the character is stable';
  return null;
}

/**
 * Apply `step` to the 5E character's death saves under the row's lock, from
 * the counters as they are now: a roll (a natural 20 brings back 1 hit
 * point), or the failure or reset a hit point change gives.
 */
async function applyDeathSave(
  campaignId: string,
  characterId: string,
  stepOrTake: DeathSaveStep | ((tx: Prisma.TransactionClient) => Promise<DeathSaveStep | null>),
): Promise<Refusal | { hp: { current: number; max: number; temp: number; form?: { current: number; max: number } }; deathSave: DeathSaveChange; step: DeathSaveStep; sheets: { before: unknown; after: unknown } }> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    // A proposal is taken in the transaction that applies it: taken and applied together, or neither.
    const step = typeof stepOrTake === 'function' ? await stepOrTake(tx) : stepOrTake;
    if (!step) return { error: 'That proposal is no longer open' };
    const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
    if (!fresh) return { error: 'Character not found' };
    const sheet = fresh.data as CharacterHpData;
    if (typeof sheet?.hp?.maximum !== 'number') return { error: 'Character does not have HP tracking' };
    const max = sheet.hp.maximum;
    const before = typeof sheet.hp.current === 'number' ? sheet.hp.current : max;
    const temp = typeof sheet.hp.temporary === 'number' ? Math.max(0, sheet.hp.temporary) : 0;
    let deathSave: DeathSaveChange | null;
    if (step.kind === 'roll') {
      const notNow = noDeathSaveNeeded(sheet);
      if (notNow) return { error: notNow };
      deathSave = deathSaveRoll(sheet.deathSaves, step.d20, step.bonus);
    } else if (step.reason === 'healed') {
      deathSave = deathSavesAfterHitPoints({ before: 0, after: before, damageThrough: 0 }, sheet.deathSaves, 'auto');
    } else {
      deathSave = deathSavesAfterHitPoints({ before, after: before, damageThrough: 1 }, sheet.deathSaves, 'auto', step.reason === 'critical');
    }
    if (!deathSave) return { error: 'Nothing to apply: the character has moved on since' };
    // At a maximum of 0 no natural 20 brings a hit point back.
    const current = deathSave.regainsHitPoint ? Math.min(1, effectiveMaxHitPoints(max, (await maxBonusOf(tx, campaignId, characterId, 'FIFTH_EDITION', sheet)).all)) : before;
    const after = { ...sheet, hp: { ...sheet.hp, current }, deathSaves: deathSave.proposed };
    await tx.character.update({ where: { id: characterId }, data: { data: toJson(after) } });
    // A form keeps its hit points: sent beside the own ones (a save applied in it, from a proposal made before).
    return { hp: { current, max, temp, ...formHp(formOf(sheet)) }, deathSave, step, sheets: { before: sheet, after } };
  });
}

/** A hit of one damage type, as the sender names it: `magical` says it is not a nonmagical attack (Stoneskin does not hold against it); `silvered` and `adamantine` get through a stat block's "nonmagical attacks that aren't silvered/adamantine". */
interface TypedHit { type: DamageType; magical: boolean; silvered?: boolean; adamantine?: boolean; /** False: no attack deals it (a fall, a save). */ attack?: boolean; /** A spell deals it. */ spell?: boolean; /** A trap deals it. */ trap?: boolean }

/** A hit of several typed parts: each meets the defenses on its own, and the hit points change once, by their sum. */
interface PartedHit { parts: HitPart[]; traits: HitTraits }

/** What a typed hit met on its way in: the sheet's and the table's defenses against its type. */
export interface HitDefense {
  /** The first of the types changed, where a hit has several; `from` and `to` are then the whole hit, and `line` names each. */
  type: DamageType;
  /** What the defenses were: resistance, immunity, vulnerability, or both (a resistance and a vulnerability). */
  level: 'resistance' | 'immunity' | 'vulnerability' | 'both';
  /** False where the campaign's `effects` setting is manual: the damage went in as sent and this only says what the rules give. */
  applied: boolean;
  /** The damage as sent, and as the defenses make it. */
  from: number;
  to: number;
  /** Who gives it. */
  sources: string[];
  /** The result line: "Resisted: piercing ×½ (10 → 5)" (res.ts defenseLines). */
  line: string;
  /** The defense held only against nonmagical damage (and not a silvered or adamantine weapon, `except`). */
  nonmagical?: { except?: 'silvered' | 'adamantine' };
}

/**
 * The damage a typed hit does to a 5E character after its defenses
 * (utils/rules/effects/res.ts): the sheet's own features, items and active
 * effects, and the table's effects on it that are in force. Read under the
 * row's lock, with the sheet. Where `acts` is false (the campaign's `effects`
 * setting is manual) the damage stays as sent and `defense` only says what the
 * rules would give. Null `defense` where nothing applies to the type; `secret`
 * where a hidden effect is among its sources, so `defense` is not for the room.
 * `attacker`: the modifiers of who deals it, one may ignore a resistance.
 * A hit of several parts is counted as the automatic mode counts it (services/transform.ts sheetHitAfterDefenses).
 */
async function defendHit(
  tx: Prisma.TransactionClient,
  campaignId: string,
  characterId: string,
  sheet: unknown,
  amount: number,
  hit: TypedHit | PartedHit,
  acts: boolean,
  attacker: readonly SourcedModifier[],
): Promise<{ amount: number; defense: HitDefense | null; secret: boolean }> {
  const rows = await tx.activeEffect.findMany({ where: { ...inForce(campaignId), targetCharacterId: characterId }, select: { effect: true, hidden: true } });
  const types = 'parts' in hit ? hit.parts.map((p) => p.type) : [hit.type];
  const live = [...rows.flatMap((row) => readEffects([row.effect]) ?? []), ...await immersedAgainst(tx, campaignId, { characterId }, types)];
  const secretAmong = (sources: readonly string[]) => {
    // A hidden effect of the GM is never told to the room: where one is a source, the damage still changes but nothing says why.
    const hidden = secretSources(rows.flatMap((row) => (readEffects([row.effect]) ?? []).map((effect) => ({ effect, hidden: row.hidden }))));
    return sources.some((name) => hidden.has(name));
  };
  if ('parts' in hit) {
    const whole = await sheetHitAfterDefenses(sheet, live, hit.parts, hit.traits, attacker, tx);
    const met = whole.parts.filter((p) => p.level && p.type);
    if (met.length === 0) return { amount, defense: null, secret: false };
    const sources = [...new Set(met.flatMap((p) => p.sources))];
    const defense: HitDefense = {
      type: met[0].type!, level: met[0].level!, applied: acts, from: amount, to: whole.amount, sources, line: defenseLines(met).join(', '),
      ...(met[0].nonmagical && { nonmagical: met[0].nonmagical }),
    };
    return { amount: acts ? whole.amount : amount, defense, secret: secretAmong(sources) };
  }
  const result = defendedDamage(sheet, live, amount, hit.type, hit, attacker);
  if (!result.level) return { amount, defense: null, secret: false };
  const secret = secretAmong(result.sources);
  const defense: HitDefense = {
    type: hit.type, level: result.level, applied: acts, from: amount, to: result.amount, sources: result.sources,
    line: defenseLines([{ type: hit.type, level: result.level, amount: result.amount, from: amount }])[0],
    ...(result.nonmagical && { nonmagical: result.nonmagical }),
  };
  return { amount: acts ? result.amount : amount, defense, secret };
}

/**
 * `character.hp.updated`, to those who may read the sheet's hit points
 * (services/sheetHp.ts) and to no one else. What a typed hit met (`defense`:
 * resistance, immunity, vulnerability, "11 becomes 5") goes with it to every
 * one of them when it is a PC (services/sheetHp.ts sheetReadByAll: players
 * see each other's), else to the GM alone, and to everyone only where the campaign's
 * `playersSeeDefenses` is on (off by default); the others are sent the hit
 * points alone.
 */
async function sendHpUpdated(io: Server, campaignId: string, ownerId: string | null, characterId: string, more: Record<string, unknown>, defense: HitDefense | null | undefined, /** The change brought it to 0 hit points in play. */ fell: boolean): Promise<void> {
  // Out of its rage there and then, whoever heals it next (services/bindingConditions.ts).
  if (fell) await fellUnconscious(campaignId, characterId);
  // What follows the hit points (a paladin's aura is gone at 0, services/areaZones.ts) runs beside the send.
  void notifyCharacterChanged(campaignId, characterId);
  if (!defense) {
    await emitHitPoints(io, campaignId, characterId, () => more);
    return;
  }
  const isPc = ownerId !== null && (await sheetReadByAll(campaignId, { id: characterId, userId: ownerId }));
  const open = isPc || (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { playersSeeDefenses: true } }))?.playersSeeDefenses === true;
  await emitHitPoints(io, campaignId, characterId, ({ role }) => (open || role === 'GM' ? { ...more, defense } : more));
}

/** What the effects in force add to this sheet's maximum (services/sheetHp.ts hpMaxBonuses), read inside the caller's transaction. */
const maxBonusOf = async (tx: Prisma.TransactionClient, campaignId: string, id: string, gameSystem: Character['gameSystem'], data: unknown): Promise<HpMaxBonus> =>
  (await hpMaxBonuses(tx, campaignId, [{ id, gameSystem, data }])).get(id) ?? { all: 0, known: 0 };

/**
 * The stored sheet with what is added to its maximum, its current hit points no higher than that: one stored above it
 * (exhaustion 4 reached before the maximum followed it) counts from there, and the points above it are no damage.
 */
const sheetWithinMaximum = async (tx: Prisma.TransactionClient, campaignId: string, id: string, gameSystem: Character['gameSystem'], stored: Prisma.JsonValue): Promise<{ read: Prisma.JsonValue; bonus: HpMaxBonus }> => {
  const read = sheetAsRead(gameSystem, stored) as Prisma.JsonValue;
  const bonus = await maxBonusOf(tx, campaignId, id, gameSystem, read);
  return { read: gameSystem === 'FIFTH_EDITION' ? withinMaximum(read, bonus.all) : read, bonus };
};

/** `current` hit points of this sheet as a player is told them. */
const toldHp = (sheet: unknown, current: number, bonus: HpMaxBonus): number => {
  const max = (sheet as CharacterHpData | null)?.hp?.maximum;
  return typeof max === 'number' ? knownCurrentHp(current, max, bonus) : current;
};

/** A sheet's current hit points as read before a change, or null where it keeps none. */
const hpCurrentOf = (sheet: unknown): number | null => {
  const current = (sheet as { hp?: { current?: unknown } } | null | undefined)?.hp?.current;
  return typeof current === 'number' ? current : null;
};

/** The character's own current hit points before a change, in any game system: a Horror d100 sheet keeps them elsewhere than hpCurrentOf reads. */
const stoodBefore = (gameSystem: Character['gameSystem'], sheet: unknown): number | null =>
  extractCharacterHp(gameSystem, sheet as Record<string, unknown> | null)?.current ?? null;

/**
 * A character brought to 0, as a kill is told. Never hostile: a character's damage names no token, so its disposition is unknown.
 * shortcut: a player character is never a hostile creature here; read its token's disposition once a hit on a character names its token.
 */
const killedCharacter = (character: Pick<Character, 'id' | 'name'>): KilledCreature => ({ characterId: character.id, name: character.name, hostile: false });

/**
 * A character's hit points changed by `delta` with no one acting at the table
 * (a turn hook of an effect, services/effectClock.ts): the same change as
 * `character.hp.update` makes, under the row's lock, with the death save rules
 * the campaign's `deathSaves` mode gives, a concentration save owed for damage,
 * and the same sends. False when the character has no hit points to change.
 */
export async function changeCharacterHitPoints(io: Server, campaignId: string, characterId: string, delta: number, hit?: TypedHit, attackerCharacterId?: string | null, /** A critical hit: two death save failures at 0 hit points (services/combatEvents.ts). */ critical = false, /** Run last in the transaction that writes the change: a throw takes it back (services/combatEvents.ts landed). */ within?: (tx: Prisma.TransactionClient, change: { taken: number; gained: number; /** `taken` or `gained`, whichever it was, as who is sent the hit points is told it (services/sheetHp.ts hitPointsSent). */ told: number; /** The feature that kept it at 1 hit point, for the DMs (combatEvent.ts `byTraits`). */ keptBy: string | null; /** It died outright (Instant Death). */ killed: boolean; /** What a buffer pool took of `taken`. */ warded: number }) => Promise<void>, /** The blow knocks out instead of killing (a combat event's `knockOut`). */ knockOut = false, /** The damage types, where the damage comes past its defenses already and `hit` says none. */ types?: readonly DamageType[], /** It drops to 0 hit points without taking damage (services/suffocating.ts). */ noDamage = false, /** Healing that brings a dead character back (srdFeatures.ts `revives`); not one dead of exhaustion. */ revive?: { source: string; penalty?: number }): Promise<{ taken: number; /** The hit points healing gave, its own and its form's: a maximum caps it. */ gained: number; defense: HitDefense | null; secret: boolean; /** It is dead, so the healing gave nothing. */ dead?: true } | false> {
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId } });
  if (!character) return false;
  const { mode, instantDeath } = await zeroRules(campaignId, character.gameSystem);
  const buffers = delta < 0 && (await campaignBuffersMode(campaignId, character.gameSystem));
  const attacker = delta < 0 ? await characterModifiers(campaignId, attackerCharacterId) : [];
  const hindered = hindersConcentration(attacker);
  const wardsEnded: EndedRow[] = [];
  const outcome = await withZeroHpSave(io, campaignId, characterId, (rolled) => prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
    if (!fresh) return { gone: true as const };
    const { read: stored, bonus } = await sheetWithinMaximum(tx, campaignId, characterId, character.gameSystem, fresh.data);
    const revived = !!revive && delta > 0 && character.gameSystem === 'FIFTH_EDITION' && sheetIsDead(stored) && !diedOfExhaustion((stored as { exhaustionLevel?: unknown }).exhaustionLevel);
    const read = revived ? revivedSheet(stored, revive.source, randomUUID(), revive.penalty) : stored;
    const hitBy = hit && delta < 0 && character.gameSystem === 'FIFTH_EDITION' ? await defendHit(tx, campaignId, characterId, read, -delta, hit, buffers, attacker) : null;
    // Healing gives a dead character nothing (sheetIsDead); reviving it is the GM's, by the hit points themselves.
    const dead = delta > 0 && character.gameSystem === 'FIFTH_EDITION' && sheetIsDead(read);
    const change = hitBy ? 0 - hitBy.amount : dead ? 0 : delta;
    const wards = buffers ? await readWards(tx, campaignId, { characterId }, -change) : null;
    const met = change + (wards?.absorbed ?? 0);
    const applied = applyHpDelta(character.gameSystem, read, met, mode, critical, buffers, bonus.all, instantDeath, knockOut, { ...(await zeroSaveMods(tx, campaignId, characterId, character.gameSystem, read, met, noDamage)), taken: -met, types: types ?? typesOf(hit), rolled });
    if ('error' in applied) return { gone: true as const };
    if (applied.owedZeroSave) return { owedZeroSave: applied.owedZeroSave };
    const before = hpCurrentOf(read);
    const data = character.gameSystem === 'FIFTH_EDITION' ? withSaveOwed(read, applied, before, before === null ? null : toldHp(read, before, bonus), true, hindered) : applied.data;
    noteHitPoints(characterId, { amount: change, max: applied.hp.max, ...(applied.endured?.as === 'used' && { floor: 1 }), ...(critical && { critical }), ...(instantDeath && { instantDeath }), ...(knockOut && { knockOut }) },
      { wards: buffers ? wards?.were ?? [] : null, saves: character.gameSystem === 'FIFTH_EDITION' && mode === 'auto' });
    const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(data) } });
    if (wards) await writeWards(tx, wards, wardsEnded);
    const form = character.gameSystem === 'FIFTH_EDITION' ? formOf(read) : null;
    const stood = before ?? applied.hp.max;
    const inForm = Math.max(0, (applied.hp.form?.current ?? 0) - (form?.current ?? 0));
    const gained = Math.max(0, applied.hp.current - stood) + inForm;
    const toldChange = toldHp(read, applied.hp.current, bonus) - toldHp(read, stood, bonus);
    // Damage without the hit points lost above the maximum they know. At 0 whole: they see everything gone, as after any blow larger than what was left.
    const unseen = applied.hp.current > 0 ? stood - applied.hp.current + toldChange : 0;
    await within?.(tx, { taken: -change, gained, told: change < 0 ? Math.max(0, -change - unseen) : Math.max(0, toldChange) + inForm, keptBy: applied.endured?.as === 'used' ? applied.endured.by : null, killed: applied.killed === true, warded: (applied.buffered ?? 0) + (wards?.absorbed ?? 0) });
    return { ...applied, wards, updated, gained, owesSave: revived || data !== applied.data || applied.buffered !== undefined || applied.endured?.as === 'used', taken: 0 - change, defense: hitBy?.defense ?? null, secret: hitBy?.secret ?? false, before, stoodSheet: read, dead, revived };
  }));
  if ('gone' in outcome) return false;
  if (outcome.taken > 0) stirred(campaignId, { characterId });
  if (outcome.wards) await afterWards(io, campaignId, outcome.wards, wardsEnded);
  await sendHpUpdated(io, campaignId, character.userId, characterId, {
    ...(outcome.deathSave && { deathSaves: outcome.data.deathSaves, deathSave: { ...outcome.deathSave, mode } }),
  }, outcome.secret ? null : outcome.defense, droppedToZero(outcome.before, outcome.hp.current) && !outcome.hp.form);
  if (outcome.deathSave && mode === 'suggest' && !outcome.deathSave.applied) {
    await propose(campaignId, characterId, { kind: 'hp', reason: outcome.deathSave.reason as 'damage' | 'critical' | 'healed' }, outcome.deathSave);
    await sendProposals(io, campaignId, characterId);
  }
  if (outcome.owesSave) await emitCharacterUpdated(campaignId, outcome.updated, { characterId, tokensChanged: false });
  // A form brought to 0 ends: its tokens look as before, its row ends (services/transform.ts).
  if (outcome.formEnded) await formEnded(io, campaignId, characterId, outcome.formEnded, 'zero', outcome.updated);
  await settleHitPoints(campaignId, characterId, outcome.before);
  if (character.gameSystem === 'FIFTH_EDITION') await tellDeath(campaignId, characterId, outcome.stoodSheet, outcome.data);
  await sayEndured(io, campaignId, character, outcome.endured);
  if (outcome.outright) await say(io, campaignId, character, 'Instant death', DIES_OUTRIGHT, true);
  if (outcome.taken > 0) await controlSavesOnDamage(campaignId, { characterId }, io);
  if (attackerCharacterId && delta < 0 && character.gameSystem === 'FIFTH_EDITION' && droppedToZero(outcome.before, outcome.hp.current)) {
    await onReducedToZero(io, campaignId, attackerCharacterId, killedCharacter(character));
  }
  await promptCharacterHit(io, campaignId, character, { before: stoodBefore(character.gameSystem, outcome.stoodSheet) ?? outcome.hp.max, after: outcome.hp.current, max: outcome.hp.max, damage: outcome.through ?? 0, critical: critical && delta < 0 });
  return { taken: outcome.taken, gained: outcome.gained, defense: outcome.defense, secret: outcome.secret, ...(outcome.dead && { dead: true as const }) };
}

/**
 * A character takes `amount` temporary hit points with no one acting at the
 * table (an effect put on it, services/effectTempHp.ts). They never add
 * together: it keeps the ones it has or takes these, whichever is more, as the
 * rules let it choose and no one is here to. Under the row's lock, sent as
 * `character.hp.updated`. Null when the sheet keeps no hit points to hold them. `amount` may ask for what it has now.
 */
export async function grantCharacterTemporaryHp(io: Server, campaignId: string, characterId: string, amount: number | ((held: number) => number), fromEffect?: string): Promise<{ temp: number; kept: boolean } | null> {
  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} AND "campaignId" = ${campaignId} FOR UPDATE`;
    const fresh = await tx.character.findFirst({ where: { id: characterId, campaignId }, select: { data: true, gameSystem: true } });
    if (!fresh) return null;
    const stored = (fresh.data as CharacterHpData | null)?.hp?.temporary;
    const held = typeof stored === 'number' ? stored : 0;
    const grant = grantTemporaryHitPoints(held, typeof amount === 'number' ? amount : amount(held), fresh.gameSystem);
    if (!grant) return null;
    const taken = takeTemporaryHp(fresh.gameSystem, fresh.data, Math.max(grant.keep ?? 0, grant.take));
    if ('error' in taken) return null;
    const kept = grant.keep !== null && grant.keep > grant.take;
    // An effect's grant that is taken is marked as its own, so it goes when the effect ends (services/effectTempHp.ts dropEndedEffectTempHp).
    const data = fromEffect && !kept && taken.data.hp ? { ...taken.data, hp: { ...taken.data.hp, temporaryFrom: { effectId: fromEffect, amount: grant.take } } } : taken.data;
    await tx.character.update({ where: { id: characterId }, data: { data: toJson(data) } });
    return { hp: taken.hp, kept };
  });
  if (!outcome) return null;
  await emitHitPoints(io, campaignId, characterId);
  return { temp: outcome.hp.temp, kept: outcome.kept };
}

/** What the campaign does to a character at 0 hit points: its `deathSaves` mode and the table's instant death (rules/tableRules.ts). Both a 5E sheet's alone. */
async function zeroRules(campaignId: string, gameSystem: string | null): Promise<{ mode: AutomationMode; instantDeath: boolean }> {
  if (gameSystem !== 'FIFTH_EDITION') return { mode: 'manual', instantDeath: false };
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true, rules: true } });
  return { mode: deathSavesMode(campaign?.automation), instantDeath: tableRulesOf(campaign?.rules).instantDeath };
}

/** The campaign's `deathSaves` automation mode. */
export async function campaignDeathSavesMode(campaignId: string): Promise<AutomationMode> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true } });
  return deathSavesMode(campaign?.automation);
}

/**
 * Whether damage to a sheet of this system meets its buffer pools: a 5E sheet,
 * in a campaign whose `effects` setting is not `manual` (the Table preset
 * leaves the pool to the player's own hand, as every effect). `suggest`, the
 * default, acts: a proposal is already the GM's say on another creature's effect.
 */
async function campaignBuffersMode(campaignId: string, gameSystem: string | null): Promise<boolean> {
  return gameSystem === 'FIFTH_EDITION' && (await campaignEffectsMode(campaignId)) !== 'manual';
}

/** The campaign's `concentration` automation mode; `suggest` where it never set one (sheetMechanics concentrationMode). */
export async function campaignConcentrationMode(campaignId: string | null): Promise<AutomationMode> {
  return campaignId ? concentrationMode(campaignId) : 'suggest';
}

type ConcentrationSheet = { concentration?: { spell?: string; startedAt?: string; holding?: string; pendingSaves?: PendingConcentrationSave[] } | null; [key: string]: unknown };

/**
 * Take the oldest concentration save owed off the 5E sheet under the row's
 * lock (`keep`: the failed one offered first), or put `back` in front again,
 * with `of` only while that concentration is still held, of the hit `hit`. The save taken with the hit it came with, or
 * null when there is none (a second tab, or the sheet and the table, asked
 * first).
 */
async function takeConcentrationSave(campaignId: string, characterId: string, { back, hit = null, of, keep, knows }: { back?: PendingConcentrationSave; hit?: SaveHit | null; of?: ConcentrationSheet['concentration']; keep?: boolean | 'offer'; knows?: (save: PendingConcentrationSave) => boolean } = {}): Promise<{ save: PendingConcentrationSave; spell: string; sheet: ConcentrationSheet; hit: SaveHit | null } | null> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
    const sheet = fresh?.data as ConcentrationSheet | undefined;
    const held = sheet?.concentration;
    if (!sheet || !held?.spell || (of && (held.spell !== of.spell || held.startedAt !== of.startedAt))) return null;
    const taken = saveTaken(held, back, keep, knows);
    if (!taken) return null;
    const next = { ...sheet, concentration: taken.held };
    const its = back ? hit : await saveTakenOff(tx, campaignId, characterId, held, taken.save);
    if (back) await saveBack(tx, hit, back);
    // A failed one offered comes and goes with its hit.
    const write = () => tx.character.update({ where: { id: characterId }, data: { data: toJson(next) } }).then(() => undefined);
    await (taken.save.total === undefined ? write() : forHit(campaignId, its, write));
    return { save: taken.save, spell: held.spell, sheet: next, hit: its };
  });
}

/**
 * The character `characterId` names, when this socket may change it: one of
 * its campaign's, as the REST routes judge it, and the socket's own unless
 * it is the GM's; a spectator changes none. Otherwise the refusal is sent,
 * `notYours` to a player on someone else's character, and the answer is null.
 */
async function characterToChange(socket: AuthenticatedSocket, campaignId: string, characterId: string, notYours: string, ack: SocketAck | null = null): Promise<Character | null> {
  const character = await prisma.character.findUnique({ where: { id: characterId } });
  if (!character) {
    refuseRequest(socket, ack, 'Character not found');
    return null;
  }
  if (!(await characterInCampaign(character, campaignId))) {
    refuseRequest(socket, ack, 'Character is not in this campaign');
    return null;
  }
  // A spectator is watching, not playing: not even a character they own,
  // since a token bound to it follows the sheet on every screen. The GM
  // can still cover for them.
  if (socket.role === 'SPECTATOR') {
    refuseRequest(socket, ack, 'Spectators cannot change a character');
    return null;
  }
  if (!playsSheet(socket.userId, character) && socket.role !== 'GM') {
    refuseRequest(socket, ack, notYours);
    return null;
  }
  return character;
}

export function registerCharacterHandlers(io: Server, socket: AuthenticatedSocket): void {
  // `delta` changes the hit points by that much, damage taking temporary hit
  // points first; `current` in its place sets them to that number. `critical`
  // marks damage as a critical hit: at 0 hit points two death save failures
  // instead of one (5E, `delta` only).
  // `damageType` with `magical`, `silvered` and `adamantine` lets a 5E
  // character's defenses act on damage; `itemId` names the weapon from the
  // Item Library (as the sender may see it), which gives the type where none
  // is sent, and its magic, silvering and adamantine (websocket/handlers/damage.ts).
  // `parts` in place of `delta` is one hit of up to four typed parts, as `token.damage` takes them: a part without a type
  // takes the item's, each type meets the defenses on its own, and the hit points change once, by the sum.
  // `attackerCharacterId` names the character whose hit it is (its sheet's attack, or the GM's damage on its turn):
  // the GM may name any of the campaign's, a player their own. A 5E character brought to 0 is its kill (services/featureKill.ts).
  // A callback, where one is sent, is told whether the change was stored, and for a `delta` of healing what was `regained` of it
  // (told a player up to the maximum they are shown, services/sheetHp.ts hitPointsSent); the reason of a refusal is the `error` event's.
  socket.on('character.hp.update', undoableEvent(socket, (d) => (d?.shareId ? null : { characterId: d?.characterId }), async (data: { characterId: string; delta?: number; current?: number; parts?: unknown; critical?: unknown; damageType?: unknown; magical?: unknown; silvered?: unknown; adamantine?: unknown; attack?: unknown; spell?: unknown; trap?: unknown; shareId?: unknown; itemId?: unknown; attackerCharacterId?: unknown }, ack?: (answer: { ok: true; regained?: number } | { ok: false; error: string }) => void) => {
    let taken = false;
    let regained: number | undefined;
    let release: (() => void) | null = null;
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }

      // Each change holds the character's row for a transaction, so a burst
      // of them would hold every database connection the instance has.
      if (!withinCeiling(socket, 'character.hp.update')) return;

      const { characterId } = data;
      const setting = data.delta === undefined && data.current !== undefined;
      let delta = setting ? data.current : data.delta;
      let sent: Array<{ amount: number; type?: DamageType }> | null = null;
      if (data.parts !== undefined) {
        if (data.delta !== undefined || data.current !== undefined || data.damageType !== undefined) {
          socket.emit('error', { message: 'parts takes the place of delta, current and damageType' });
          return;
        }
        const parsed = HitPartsSchema.safeParse(data.parts);
        if (!parsed.success || parsed.data.every((p) => p.amount === 0)) {
          socket.emit('error', { message: 'parts must be 1 to 4 amounts of damage, each with a damage type or none' });
          return;
        }
        sent = parsed.data;
        delta = 0 - sent.reduce((sum, p) => sum + p.amount, 0);
      }

      if (!characterId || typeof delta !== 'number' || !Number.isFinite(delta)) {
        socket.emit('error', { message: 'characterId (string) and delta (number) are required' });
        return;
      }
      // Sheets store whole hit points: half a point was stored as 7.5, which
      // the sheet's schema then refused on every save.
      if (!Number.isInteger(delta) || Math.abs(delta) > MAX_HP_DELTA) {
        socket.emit('error', { message: `delta must be a whole number of hit points from -${MAX_HP_DELTA} to ${MAX_HP_DELTA}` });
        return;
      }
      if (data.critical !== undefined && typeof data.critical !== 'boolean') {
        socket.emit('error', { message: 'critical must be true or false' });
        return;
      }
      // Only damage can be a critical hit; a typed number is no hit.
      const critical = !setting && delta < 0 && data.critical === true;
      // The damage type is what lets the character's resistances act (5E, `delta` only); without one the damage is as sent.
      if (data.damageType !== undefined && (typeof data.damageType !== 'string' || !(DAMAGE_TYPES as readonly string[]).includes(data.damageType))) {
        socket.emit('error', { message: `damageType must be one of ${DAMAGE_TYPES.join(', ')}` });
        return;
      }
      for (const key of ['magical', 'silvered', 'adamantine', 'attack', 'spell', 'trap'] as const) {
        if (data[key] !== undefined && typeof data[key] !== 'boolean') {
          socket.emit('error', { message: `${key} must be true or false` });
          return;
        }
      }
      if (data.itemId !== undefined && (typeof data.itemId !== 'string' || !data.itemId || data.itemId.length > 100)) {
        socket.emit('error', { message: 'itemId must be an item id' });
        return;
      }
      if (data.attackerCharacterId !== undefined && (typeof data.attackerCharacterId !== 'string' || !data.attackerCharacterId || data.attackerCharacterId.length > 100)) {
        socket.emit('error', { message: 'attackerCharacterId must be a character id' });
        return;
      }
      const attackerCharacterId = typeof data.attackerCharacterId === 'string' && !setting && delta < 0 ? data.attackerCharacterId : null;
      if (attackerCharacterId && !(await mayNameAttacker(socket.campaignId, socket, attackerCharacterId))) {
        socket.emit('error', { message: 'Attacker not found' });
        return;
      }
      const item = typeof data.itemId === 'string' && !setting && delta < 0
        ? await hitByItem(socket.campaignId, { userId: socket.userId!, isGm: socket.role === 'GM' }, data.itemId)
        : null;
      if (typeof data.itemId === 'string' && !setting && delta < 0 && !item) {
        socket.emit('error', { message: 'Item not found' });
        return;
      }
      const type = typeof data.damageType === 'string' ? data.damageType as DamageType : item?.type ?? null;
      const traits = withTraits(item?.traits, { magical: data.magical === true, silvered: data.silvered === true, adamantine: data.adamantine === true, attack: data.attack !== false, spell: data.spell === true, trap: data.trap === true });
      const hit: TypedHit | PartedHit | null = sent
        ? { parts: sent.map((p) => ({ amount: p.amount, type: p.type ?? type })), traits }
        : !setting && delta < 0 && type ? { type, ...traits } as TypedHit : null;

      // The character's owner, or the GM.
      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to update this character\'s HP');
      if (!character) return;
      // A trap's proposed hit, applied by the DM: of two DM windows one deals it.
      if (typeof data.shareId === 'string' && socket.role === 'GM') {
        release = claimShare(socket.campaignId, data.shareId.slice(0, 100));
        if (!release) {
          socket.emit('error', { message: SHARE_DEALT });
          return;
        }
      }
      const { mode, instantDeath } = await zeroRules(socket.campaignId, character.gameSystem);
      const buffers = !setting && delta < 0 && (await campaignBuffersMode(socket.campaignId, character.gameSystem));
      const attacker = await characterModifiers(socket.campaignId, attackerCharacterId);
      const hindered = hindersConcentration(attacker);
      const blunting = critical ? await bluntingOf(socket.campaignId, { id: '', characterId }) : {};

      // Read and written under the row's lock, afresh. Reading before the
      // lock and writing the whole sheet back undid any save that landed in
      // between; a save arriving now waits for this one instead.
      const wardsEnded: EndedRow[] = [];
      const outcome = await withZeroHpSave(io, socket.campaignId, characterId, (rolled) => prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
        if (!fresh) return { error: 'Character not found' } as const;
        // A Horror d100 sheet still in the shape before 1.7.0 is converted,
        // and stored converted with its hit points changed.
        const { read, bonus } = await sheetWithinMaximum(tx, socket.campaignId!, characterId, character.gameSystem, fresh.data);
        const hitBy = hit && character.gameSystem === 'FIFTH_EDITION' ? await defendHit(tx, socket.campaignId!, characterId, read, -delta, hit, buffers, attacker) : null;
        const change = hitBy ? 0 - hitBy.amount : delta;
        // Adamantine armor, or a feature that says so, turns a critical hit into a normal one: at 0 hit points one death save failure, not two.
        // shortcut: the attacker's roll has doubled the dice already (it does not know the target's armor); the doubled amount stands. Read the target's armor in the roll popup's target context to undo it.
        const crit = critical && !blunting.open && !(character.gameSystem === 'FIFTH_EDITION' && wearsAdamantine(read));
        const stoodAt = hpCurrentOf(read);
        const isGm = socket.role === 'GM';
        // Healing does not bring a dead character back, by an amount or a typed number above where it stands; the GM may.
        if (!isGm && character.gameSystem === 'FIFTH_EDITION' && delta > (setting ? currentHpInPlay((read as CharacterHpData).hp) ?? Infinity : 0) && sheetIsDead(read)) return { error: DEAD_NOT_HEALED } as const;
        // A player who types the number they were sent changes nothing: the stored one stays, as for a saved sheet.
        const target = !isGm && stoodAt !== null && !formOf(read) && delta === toldHp(read, stoodAt, bonus) ? stoodAt : delta;
        const wards = buffers && !setting ? await readWards(tx, socket.campaignId!, { characterId }, -change) : null;
        const met = change + (wards?.absorbed ?? 0);
        const applied = setting ? applyHpSet(character.gameSystem, read, target, mode, bonus.all) : applyHpDelta(character.gameSystem, read, met, mode, crit, buffers, bonus.all, instantDeath, false, { ...(await zeroSaveMods(tx, socket.campaignId!, characterId, character.gameSystem, read, met)), taken: -met, types: typesOf(hit), rolled });
        if ('error' in applied) return applied;
        if (applied.owedZeroSave) return { owedZeroSave: applied.owedZeroSave };
        // Damage while concentrating owes a Constitution save, noted on the sheet for its prompt.
        // A player's typed number, and an amount that takes all there is, count from the current hit points they were sent; any other amount of theirs is their own.
        const shown = stoodAt !== null && (isGm || setting || applied.hp.current <= 0) ? toldHp(read, stoodAt, bonus) : null;
        const data = character.gameSystem === 'FIFTH_EDITION' ? withSaveOwed(read, applied, stoodAt, shown, isGm, hindered) : applied.data;
        const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(data) } });
        if (wards) await writeWards(tx, wards, wardsEnded);
        // The current hit points as who healed is told them: the GM the stored ones, a player no more than they know of.
        const known = (current: number) => (isGm ? current : toldHp(read, current, bonus));
        const stood = extractCharacterHp(character.gameSystem, read as Record<string, unknown>);
        const room = stood && hpInPlay({ ...applied.hp, current: known(applied.hp.current) }).current - hpInPlay({ ...stood, current: known(stood.current) }).current;
        return { ...applied, wards, data, updated, owesSave: data !== applied.data || applied.buffered !== undefined || applied.endured?.as === 'used', defense: hitBy?.defense ?? null, secret: hitBy?.secret ?? false, taken: setting ? 0 : -change, before: stoodAt, stoodSheet: read, room, crit };
      }));
      if ('error' in outcome) {
        socket.emit('error', { message: outcome.error });
        return;
      }
      taken = true;
      // Before anybody is told, so a turn ended on the answer finds it (services/idleTurn.ts).
      const fell = setting && (!!outcome.formEnded || hitPointsFell(outcome.stoodSheet, outcome.data));
      if (outcome.taken > 0 || fell) stirred(socket.campaignId, { characterId });
      if (attackerCharacterId) stirred(socket.campaignId, { characterId: attackerCharacterId });
      // Not where the sheet stores no current hit points: it stood at a full nobody counted.
      if (!setting && delta > 0 && outcome.room !== null && outcome.before !== null) regained = Math.max(0, outcome.room);

      // Broadcast updated HP to all campaign members, with what the change
      // did to a 5E character's death saves (stored, proposed or only said).
      // A proposal itself goes to the owner and the GM alone (sendProposals).
      const campaignId = socket.campaignId;
      if (outcome.wards) await afterWards(io, campaignId, outcome.wards, wardsEnded);
      await sendHpUpdated(io, campaignId, character.userId, characterId, {
        ...(outcome.deathSave && { deathSaves: outcome.data.deathSaves, deathSave: { ...outcome.deathSave, mode } }),
      }, outcome.secret ? null : outcome.defense, droppedToZero(outcome.before, outcome.hp.current) && !outcome.hp.form);
      if (outcome.deathSave && mode === 'suggest' && !outcome.deathSave.applied) {
        await propose(campaignId, characterId, { kind: 'hp', reason: outcome.deathSave.reason as 'damage' | 'critical' | 'healed' }, outcome.deathSave);
        await sendProposals(io, campaignId, characterId);
      }
      // A critical hit counts at 0 hit points alone, as two failures: an effect hidden from the players that would make it a normal one is the DM's to count.
      if (outcome.crit && blunting.hidden && outcome.deathSave) await tellBluntKept(campaignId, blunting.hidden, { id: '' }, character.name);
      // The save owed is on the sheet: sent as a sheet change, which every open sheet and prompt reads.
      if (outcome.owesSave) await emitCharacterUpdated(campaignId, outcome.updated, { characterId, userId: socket.userId, tokensChanged: false });
      // A form brought to 0 ends: its tokens look as before, its row ends (services/transform.ts).
      if (outcome.formEnded) await formEnded(io, campaignId, characterId, outcome.formEnded, 'zero', outcome.updated);
      await settleHitPoints(campaignId, characterId, outcome.before);
      if (character.gameSystem === 'FIFTH_EDITION') await tellDeath(campaignId, characterId, outcome.stoodSheet, outcome.data);
      await sayEndured(io, campaignId, character, outcome.endured);
      if (outcome.outright) await say(io, campaignId, character, 'Instant death', DIES_OUTRIGHT, true);
      // Damage owes the save of an effect whose control ends on it (services/effectControl.ts).
      if (outcome.taken > 0) await controlSavesOnDamage(campaignId, { characterId }, io);
      else if (fell) await wakeOnDamage(campaignId, characterId);
      if (attackerCharacterId && character.gameSystem === 'FIFTH_EDITION' && droppedToZero(outcome.before, outcome.hp.current)) {
        await onReducedToZero(io, campaignId, attackerCharacterId, killedCharacter(character));
      }
      await promptCharacterHit(io, campaignId, character, { before: stoodBefore(character.gameSystem, outcome.stoodSheet) ?? outcome.hp.max, after: outcome.hp.current, max: outcome.hp.max, damage: outcome.through ?? 0, critical: outcome.crit });
    } catch (error) {
      logger.error('character.hp.update failed', { err: error });
      socket.emit('error', { message: 'Failed to update character HP.' });
    } finally {
      if (!taken) release?.();
      if (typeof ack === 'function') ack(taken ? { ok: true, ...(regained !== undefined && { regained }) } : { ok: false, error: 'The server refused the change of hit points.' });
    }
  }));

  /**
   * CHARACTER.HP.TEMPORARY: the character takes `temporary` temporary hit
   * points in place of any it has. Temporary hit points never add together,
   * and a character that has some chooses between keeping those, which
   * changes nothing, and taking the new ones, which is this. Same permission
   * rule as HP.
   */
  socket.on('character.hp.temporary', undoableEvent(socket, (d) => ({ characterId: (d as About | null)?.characterId }), async (data: unknown) => {
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }

      if (!withinCeiling(socket, 'character.hp.temporary')) return;

      const parsed = CharacterTemporaryHpSchema.safeParse(data);
      if (!parsed.success) {
        socket.emit('error', { message: parsed.error.issues[0]?.message ?? TEMPORARY_HP_PAYLOAD_REFUSAL });
        return;
      }
      const { characterId, temporary } = parsed.data;

      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to update this character\'s HP');
      if (!character) return;

      // Under the row's lock and read afresh, for the reason given for hit
      // points above.
      const outcome = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
        if (!fresh) return { error: 'Character not found' } as const;
        const taken = takeTemporaryHp(character.gameSystem, fresh.data, temporary);
        if ('error' in taken) return taken;
        await tx.character.update({ where: { id: characterId }, data: { data: toJson(taken.data) } });
        return taken;
      });
      if ('error' in outcome) {
        socket.emit('error', { message: outcome.error });
        return;
      }

      await emitHitPoints(io, socket.campaignId, characterId);
    } catch (error) {
      logger.error('character.hp.temporary failed', { err: error });
      socket.emit('error', { message: 'Failed to update character HP.' });
    }
  }));

  /**
   * CHARACTER.LASTING.GIVE — the GM gives a 5E character a lasting change: a drain, a curse, a boon (services/lastingChanges.ts).
   * Takes `{ characterId, change, source, ends }`; `change` is `{ kind: 'hpMax', reduceBy }`, `{ kind: 'score', ability, reduceBy }` or `{ …, setTo }`,
   * `{ kind: 'damage', level, damage }`, `{ kind: 'condition', immuneTo }` or `{ kind: 'curse', name, daily? }`. Answered `{ ok: true, id, hp, dies }` or `{ ok: false, error }`; the sheet
   * goes out as `character.updated` and `character.hp.updated`. `dies`: the hit point maximum is 0, which the GM is also told as an `effect.hook`.
   */
  socket.on('character.lasting.give', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'character.lasting.give', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can give a lasting change'); return; }
      const parsed = LastingGiveSchema.safeParse(data);
      if (!parsed.success) return refuse('characterId, change, source (text) and ends (shortRest, longRest, greaterRestoration, removeCurse or manual) are required');
      const outcome = await giveLastingChange(io, { campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error('character.lasting.give failed', { err: error });
      refuse('Failed to give the lasting change');
    }
  });

  /**
   * CHARACTER.LASTING.END — the GM ends lasting changes on a character.
   * Takes `{ characterId, id }` for one by hand, or `{ characterId, by, ids }` for those a spell ends (`greaterRestoration`, `removeCurse`);
   * with `eventId` it answers that cast's offer (services/lastingChanges.ts). Answered `{ ok: true, ended, hp }`, `ended` the ids, or `{ ok: false, error }`.
   */
  socket.on('character.lasting.end', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'character.lasting.end', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can end a lasting change'); return; }
      const parsed = LastingEndSchema.safeParse(data);
      if (!parsed.success) return refuse('characterId and id, ids or by (greaterRestoration or removeCurse) are required');
      const outcome = await endLastingChange(io, { campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error('character.lasting.end failed', { err: error });
      refuse('Failed to end the lasting change');
    }
  });

  /**
   * CHARACTER.HITDICE.SPEND — spend one 5E hit die.
   *
   * The roll itself goes through `dice.roll` like every other roll; this only
   * decrements the pool, so the count cannot be inflated by a client that
   * simply declines to send it. Same permission rule as HP: the character's
   * owner, or the GM covering for an absent player.
   */
  socket.on('character.hitdice.spend', async (data: { characterId: string; index: number; heal?: boolean; roll?: unknown }, ackArg?: unknown) => {
    // Answered through the acknowledgement where one is passed (`{ ok: true }` once the sheet went out), so a button can wait for it.
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) {
        refuse('Not authenticated to a campaign');
        return;
      }

      if (!withinCeiling(socket, 'character.hitdice.spend', ack)) return;

      const { characterId, index } = data ?? {};

      if (!characterId || typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
        refuse('characterId (string) and index (integer) are required');
        return;
      }

      // As for hit points: the character's owner, or the GM.
      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to spend this character\'s hit dice', ack);
      if (!character) return;

      if (character.gameSystem !== 'FIFTH_EDITION') {
        refuse('Hit dice are not tracked for this game system');
        return;
      }

      if (data.heal === true) {
        if (await spendHitDieAndHeal(io, socket, character, index, hitDieRollContext(data.roll), refuse)) ack?.({ ok: true });
        return;
      }

      const optional = await hitDieRules(socket, character);
      if (!optional.ok) {
        refuse(optional.error);
        return;
      }

      // Under the row's lock and read afresh, for the reason given for hit
      // points above.
      const outcome = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
        if (!fresh) return { error: 'Character not found' } as const;
        const left = spendHitDie(fresh.data, index);
        if ('error' in left) return left;
        const ruled = optional.apply(fresh.data as object);
        if (!ruled.ok) return { error: ruled.error };
        const spent = spendHitDie(ruled.sheet, index);
        if ('error' in spent) return spent;
        return { updated: await tx.character.update({ where: { id: characterId }, data: { data: toJson(spent.data) } }), claimed: !!ruled.undo };
      });
      if ('error' in outcome) {
        refuse(outcome.error ?? 'Failed to spend hit die');
        return;
      }
      const updated = outcome.updated;
      if (outcome.claimed) await resendInitiativeState(io, socket.campaignId);

      // The sheet blob changed, so this goes out as `character.updated` — the
      // event an open character sheet already refreshes on — rather than a
      // narrow one of its own that nothing would listen to. No token art or
      // name changed, so nothing needs to repaint the map.
      // The sheet as each member may read it: the GM's Notes to the GM alone.
      await emitCharacterUpdated(socket.campaignId, updated, {
        characterId,
        userId: socket.userId,
        tokensChanged: false,
      });
      ack?.({ ok: true });
    } catch (error) {
      logger.error('character.hitdice.spend failed', { err: error });
      refuse('Failed to spend hit die');
    }
  });

  /**
   * `character.hitdice.spend` with `heal: true`: the server rolls the Hit Die
   * (its die plus the Constitution modifier, logged as any roll), and the
   * character regains that many hit points (at least 0, raised by the sheet's
   * `hitDie` rest hooks: rest.ts hitDieHealing). The first Hit Die spent since
   * the sheet's last rest also gets the party's Song of Rest die, rolled once
   * (rest.ts partyRestHealDie: the largest among the characters the members
   * play, this one's own included); `songOfRestHeard` marks it had until the
   * next rest (featureUses.ts takeRest) clears it. Without `heal` the event
   * only counts the die down, for a client that rolls it itself.
   */
  async function spendHitDieAndHeal(io: Server, socket: AuthenticatedSocket, character: Character, index: number, context: HitDieRollContext, refuse: (message: string) => void): Promise<boolean> {
    const campaignId = socket.campaignId!;
    const sheet = sheetAsRead(character.gameSystem, character.data) as CharacterHpData & { songOfRestHeard?: unknown };
    // Refused before anything is spent or rolled; checked again under the lock.
    const check = spendHitDie(sheet, index);
    if ('error' in check) {
      refuse(check.error);
      return false;
    }
    // The GM may revive with it, as with any healing.
    const refusesDead = (read: unknown) => socket.role !== 'GM' && sheetIsDead(read);
    if (refusesDead(sheet)) {
      refuse(DEAD_NOT_HEALED);
      return false;
    }
    const con = abilityKeyModifier(sheet, 'con');
    const die = hitDieRoll(sheet, index, con);
    if (!die) {
      refuse('That hit dice pool names no die to roll');
      return false;
    }
    if (!sheet.hp || typeof sheet.hp.maximum !== 'number') {
      refuse('Character does not have HP tracking');
      return false;
    }
    const optional = await hitDieRules(socket, character);
    if (!optional.ok) {
      refuse(optional.error);
      return false;
    }
    const extra = sheet.songOfRestHeard !== true ? partyRestHealDie(await partySheets(campaignId, { ...character, data: sheet as Character['data'] })) : null;
    // The die (and the Song of Rest die) is taken under the row's lock before anything is rolled, so of two
    // spends of the last die only one rolls and logs; the other is refused here.
    const taken = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${character.id} FOR UPDATE`;
      const fresh = await tx.character.findUnique({ where: { id: character.id }, select: { data: true } });
      if (!fresh) return { error: 'Character not found' } as const;
      const read = sheetAsRead(character.gameSystem, fresh.data) as CharacterHpData & CharacterHitDiceData;
      const left = spendHitDie(read, index);
      if ('error' in left) return left;
      const ruled = optional.apply(read);
      if (!ruled.ok) return { error: ruled.error };
      const spent = spendHitDie(ruled.sheet, index);
      if ('error' in spent) return spent;
      const sings = !!extra && read.songOfRestHeard !== true;
      await tx.character.update({ where: { id: character.id }, data: { data: toJson(sings ? { ...spent.data, songOfRestHeard: true } : spent.data) } });
      return { sings, before: read as CharacterHitDiceData, after: ruled.sheet as CharacterHitDiceData, undo: ruled.undo };
    });
    if ('error' in taken) {
      refuse(taken.error ?? 'Failed to spend hit die');
      return false;
    }
    if (taken.undo) await resendInitiativeState(io, campaignId);
    // A roll or a heal that fails gives the die (and the song, and what the optional rules took) back, once.
    let givenBack = false;
    const giveBack = async () => {
      if (givenBack) return;
      givenBack = true;
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${character.id} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id: character.id }, select: { data: true } });
        const read = fresh?.data as (CharacterHitDiceData & { songOfRestHeard?: unknown }) | undefined;
        const pool = Array.isArray(read?.hitDice) ? (read!.hitDice as HitDiceEntry[])[index] : undefined;
        if (!read || !pool) return;
        const hitDice = (read.hitDice as HitDiceEntry[]).map((entry, at) => (at === index ? { ...entry, remaining: (typeof entry.remaining === 'number' ? entry.remaining : 0) + 1 } : entry));
        const { songOfRestHeard: _heard, ...rest } = read;
        await tx.character.update({ where: { id: character.id }, data: { data: toJson(withoutRuled(taken.sings ? { ...rest, hitDice } : { ...read, hitDice }, taken.before, taken.after)) } });
      });
      if (taken.undo?.()) await resendInitiativeState(io, campaignId);
    };
    // Anything that throws from here on gives the die back too (the handler only logs it).
    const mode = await campaignDeathSavesMode(campaignId);
    let outcome;
    try {
      const roller = { campaignId, userId: socket.userId!, role: socket.role };
      // Filed as the sheet filed its own roll (useTableRoll): the name, token and secrecy it sends, kind and label read off the purpose.
      // The GM's from a sheet not everybody reads (an NPC's) is secret whether the page asked for it or not; a player's from
      // their companion names it to who may know it (`sheetId`, services/dice.ts).
      const gmsAlone = socket.role === 'GM' && !(await sheetReadByAll(campaignId, character));
      const filed = { characterName: character.name, ...context, sheetId: character.id, ...(gmsAlone && { secret: true }) };
      const rolled = await rollForMember(io, roller, {
        ...filed, expression: die.expression, terms: [abilityTermOf('constitution', con)],
        purpose: `Spend a Hit Die${die.className ? ` (${die.className})` : ''}`, kind: 'hitdie', ...(die.className && { label: die.className }),
      }, socket);
      if (!rolled.ok) {
        await giveBack();
        refuse(rolled.error);
        return false;
      }
      const healing = hitDieHealing(sheet, Math.max(0, rolled.roll.result));
      let song = 0;
      if (taken.sings && extra) {
        // From a sheet not everybody reads, the die tells neither whose it is nor what that sheet calls it.
        const songName = extra.from ? extra.name : 'Song of Rest';
        const sung = await rollForMember(io, roller, {
          ...filed, expression: `${extra.count}d${extra.sides}`, purpose: extra.from ? `${songName} (${extra.from})` : songName, kind: 'custom', label: songName,
        }, socket);
        if (sung.ok) song = Math.max(0, sung.roll.result);
      }
      outcome = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${character.id} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id: character.id }, select: { data: true } });
        if (!fresh) return { error: 'Character not found' } as const;
        // Healing stops at the maximum as the effects in force read it (Aid).
        const { read, bonus } = await sheetWithinMaximum(tx, campaignId, character.id, character.gameSystem, fresh.data);
        // It died while the die rolled: the die comes back.
        if (refusesDead(read)) return { error: DEAD_NOT_HEALED } as const;
        const applied = applyHpDelta(character.gameSystem, read, healing + song, mode, false, false, bonus.all);
        if ('error' in applied) return applied;
        const updated = await tx.character.update({ where: { id: character.id }, data: { data: toJson(applied.data) } });
        return { updated, applied };
      });
      if ('error' in outcome) {
        await giveBack();
        refuse(outcome.error ?? 'Failed to spend hit die');
        return false;
      }
    } catch (error) {
      await giveBack();
      throw error;
    }
    const { applied } = outcome;
    void notifyCharacterChanged(campaignId, character.id);
    await emitHitPoints(io, campaignId, character.id, () => ({ ...(applied.deathSave && { deathSaves: applied.data.deathSaves, deathSave: { ...applied.deathSave, mode } }) }));
    if (applied.deathSave && mode === 'suggest' && !applied.deathSave.applied) {
      await propose(campaignId, character.id, { kind: 'hp', reason: applied.deathSave.reason as 'damage' | 'critical' | 'healed' }, applied.deathSave);
      await sendProposals(io, campaignId, character.id);
    }
    await emitCharacterUpdated(campaignId, outcome.updated, { characterId: character.id, userId: socket.userId, tokensChanged: false });
    await settleHitPoints(campaignId, character.id);
    return true;
  }

  /**
   * CHARACTER.DIE.GRANT: a 5E character's feature grants its die (Bardic
   * Inspiration) to a character of the same campaign. Takes `{ fromCharacterId,
   * featureIndex, featureName, toCharacterId }`, the feature as
   * collectSheetFeatures lists it with its `grant` (rules/fifthEdition.ts). One use of
   * the feature is spent (where it counts uses) and `{ die, from, featureName }`
   * is added to the recipient's `grantedDice`, with the `plus` the giver's own features add (effects/dice.ts grantExtras), both rows under their locks
   * in one transaction (utils/featureSpend.ts). The giver's owner or the GM,
   * never a spectator; the recipient may be anyone's character in the
   * campaign, the giver's own included. A Bardic Inspiration takes the giver's bonus action in a fight, as
   * `automation.standardActions` says. Answered through the acknowledgement
   * when one is passed: `{ ok: true, die, warning? }` (a second die by the
   * same feature and giver is added, with a warning; a second Bardic Inspiration
   * die is refused, whoever gave the first) or `{ ok: false, error }`. `from` is
   * the giver's name where every member may read its sheet, else "Unknown creature".
   * Both sheets go out as `character.updated`.
   */
  socket.on('character.die.grant', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) {
        refuse('Not authenticated to a campaign');
        return;
      }
      if (!withinCeiling(socket, 'character.die.grant', ack)) return;
      const { fromCharacterId, featureIndex, featureName, toCharacterId, spell } = (data ?? {}) as Record<string, unknown>;
      // A cantrip that gives a die (Guidance, Resistance) in place of a feature: `{ fromCharacterId, spell, toCharacterId }`.
      const bySpell = typeof spell === 'string' && spell.length > 0;
      if (
        typeof fromCharacterId !== 'string' || !fromCharacterId || typeof toCharacterId !== 'string' || !toCharacterId
        || (!bySpell && (typeof featureName !== 'string' || !featureName || typeof featureIndex !== 'number' || !Number.isInteger(featureIndex) || featureIndex < 0))
      ) {
        refuse('fromCharacterId, toCharacterId and either spell, or featureName (strings) and featureIndex (a whole number), are required');
        return;
      }
      const member = { campaignId: socket.campaignId, userId: socket.userId!, role: socket.role };
      const refused = await grantRefusal(member, fromCharacterId, toCharacterId);
      if (refused) {
        refuse(refused.error);
        return;
      }
      const from = await dieGiverName(socket.campaignId, fromCharacterId);
      // Bardic Inspiration takes a bonus action (SRD 5.1), by the campaign's rule for the turn's costs. Checked before the die is given, and given back where it is refused.
      const user = !bySpell && isInspirationDie({ featureName: featureName as string }) ? await featureUser(member, fromCharacterId) : null;
      if (user && !user.ok) { refuse(user.error); return; }
      const claim = user?.own ? slotClaim(member.role, 'FIFTH_EDITION', user.settings, 'bonus', undefined) : null;
      const turn = claim && user?.own ? takeClaim(member.campaignId, user.own.token.id, randomUUID(), claim) : null;
      if (turn && !turn.ok) { refuse(turn.error); return; }
      const granted = bySpell ? await grantSpellDie(fromCharacterId, spell, toCharacterId, from) : await grantDie(fromCharacterId, featureIndex as number, featureName as string, toCharacterId, from);
      if (!granted.ok) {
        turn?.undo?.();
        refuse(granted.error);
        return;
      }
      const fields = { userId: socket.userId, tokensChanged: false };
      await emitCharacterUpdated(socket.campaignId, granted.giver, { ...fields, characterId: granted.giver.id });
      if (granted.recipient.id !== granted.giver.id) await emitCharacterUpdated(socket.campaignId, granted.recipient, { ...fields, characterId: granted.recipient.id });
      if (turn?.undo) await resendInitiativeState(io, member.campaignId);
      if (!bySpell) {
        afterUse(io, member.campaignId, { characterId: fromCharacterId }, [featureName as string]);
        afterGrant(io, member.campaignId, fromCharacterId, toCharacterId, featureName as string);
      }
      const warnings = [...(user?.warnings ?? []), ...(turn?.warnings ?? []), ...(granted.warning ? [granted.warning] : [])];
      ack?.({ ok: true, die: granted.die, ...(warnings.length > 0 && { warning: warnings.map((w) => w.replace(/\.$/, '')).join('. ') }) });
    } catch (error) {
      logger.error('character.die.grant failed', { err: error });
      refuse('Failed to grant the die');
    }
  });

  /**
   * DEATHSAVE.ROLL: a 5E character at 0 hit points makes a death saving
   * throw. Without `result` the server rolls the d20, logged as a public
   * roll (services/dice.ts), as the counters it changes are sent to the
   * whole campaign anyway. With `result` it is the d20 the player rolled by hand, and
   * nothing is logged. Either way the outcome is the same function's
   * (utils/rules/hitPoints.ts deathSaveRoll), applied under the row's lock
   * as hit points are, as the campaign's `deathSaves` mode says: `auto`
   * applies it, `suggest` stores it as a proposal for deathSave.accept (sent
   * as `deathSave.proposals` to the owner and the GM alone; while one waits
   * the next roll is refused), `manual` only
   * reports it (the player marks the pips).
   * `deathSave.result` tells the campaign either way. The character's
   * owner, or the GM; the d20 counts against the dice budget.
   */
  socket.on('deathSave.roll', async (data: { characterId?: unknown; result?: unknown }) => {
    // Gives back what a roll claimed, until its d20 is there.
    let release: (() => Promise<void>) | null = null;
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }
      if (!withinCeiling(socket, 'dice.roll')) return;

      const characterId = data?.characterId;
      const byHand = data?.result;
      if (typeof characterId !== 'string' || !characterId) {
        socket.emit('error', { message: 'characterId (string) is required' });
        return;
      }
      if (byHand !== undefined && (typeof byHand !== 'number' || !Number.isInteger(byHand) || byHand < 1 || byHand > 20)) {
        socket.emit('error', { message: 'result must be the d20 rolled: a whole number from 1 to 20' });
        return;
      }

      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to roll this character\'s death save');
      if (!character) return;
      if (character.gameSystem !== 'FIFTH_EDITION') {
        socket.emit('error', { message: 'Death saves are tracked for 5E characters only' });
        return;
      }
      // Checked before the roll, so a roll that could change nothing is not logged.
      const refusal = noDeathSaveNeeded(character.data);
      if (refusal) {
        socket.emit('error', { message: refusal });
        return;
      }

      // One save a turn: the turn is claimed before the roll, with no wait between the check and the claim, so a second
      // request (the sheet's prompt and the table's, two tabs) is refused and logs no roll.
      const campaignId = socket.campaignId;
      const marked = actingTurn(campaignId);
      const turn = markDeathSaveRolled(campaignId, characterId);
      if (turn === 'already') {
        socket.emit('error', { message: 'The death save for this turn is already made' });
        return;
      }
      let held: string | null = null;
      const giveBack = async () => {
        release = null;
        const claimed = turn === 'marked' || turn === 'owed';
        if (claimed) unmarkDeathSaveRolled(campaignId, turn === 'owed' ? characterId : undefined, marked);
        if (held) await dropProposal(campaignId, characterId, held);
        // An order sent meanwhile said the save was made, or was dropped for the mark's change.
        if (claimed) await resendInitiativeState(io, campaignId);
      };
      release = giveBack;
      // Off its turn in a fight a player's save is refused, unless one is owed from a turn Next Round passed over ('owed'); the GM may roll it any time, and `manual` only reports
      // the roll, so it refuses nothing. Outside a fight there is no turn, and every roll counts.
      const mode = await campaignDeathSavesMode(socket.campaignId);
      if (turn === 'notTurn' && socket.role !== 'GM' && mode !== 'manual' && getState(socket.campaignId).active) {
        socket.emit('error', { message: 'A death save is rolled on that character\'s turn' });
        return;
      }
      // A saving throw like any: what features and the table's effects add to saves (Stone of Good Luck, Aura of Protection)
      // counts, a hand-rolled d20 included. Bonus dice, advantage and disadvantage are the server's roll only.
      // From a sheet not everybody reads, that it is dying at all is for its roller and the GM alone (services/sheetHp.ts).
      const secret = !(await sheetReadByAll(socket.campaignId, character));
      const save = await deathSaveRoller(socket.campaignId, character, secret && socket.role === 'GM');
      if (mode === 'suggest') {
        const hold = await holdRoll(campaignId, characterId);
        if ('error' in hold) {
          await giveBack();
          socket.emit('error', { message: hold.error });
          return;
        }
        held = hold.id;
      }
      let bonus = save.bonus;
      let d20: number;
      // A d20 thrown at the table stands in the log as a rolled one does, marked typed (services/typedRolls.ts).
      const typed: TypedRoll | null = typeof byHand === 'number' ? { total: byHand + bonus, ...((byHand === 1 || byHand === 20) && { natural: byHand }) } : null;
      const rolled = await rollForMember(io, { campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, {
        expression: typed ? typedExpression(typed) : save.expression, characterId, characterName: character.name,
        terms: await termsReadBy(campaignId, { userId: socket.userId!, role: socket.role }, { targetCharacterId: characterId, targetTokenId: null }, save.terms),
        purpose: `Death Saving Throw${typed ? typedWords(typed) : ''}`, kind: 'save', label: 'Death Save',
        ...(secret && { secret: true }),
      }, socket);
      if (!rolled.ok) {
        await giveBack();
        socket.emit('error', { message: rolled.error });
        return;
      }
      if (typeof byHand === 'number') {
        d20 = byHand;
      } else {
        // The natural d20 decides a 1 and a 20; everything else in the total is the bonus.
        d20 = keptD20(rolled.roll.breakdown) ?? rolled.roll.result - bonus;
        bonus = rolled.roll.result - d20;
      }

      release = null;
      const byHandRoll = typeof byHand === 'number';
      // Made this turn (or the one owed from a passed turn), in every mode: the prompt is not offered again until the turn moves.
      if (turn === 'marked' || turn === 'owed') await resendInitiativeState(io, socket.campaignId);
      if (mode !== 'auto') {
        // Manual: the roll is logged and the counters stay the player's to
        // mark. Suggest: the outcome is proposed, and deathSave.accept applies
        // it; the proposal goes to the owner and the GM alone.
        const deathSave = { ...deathSaveRoll((character.data as CharacterHpData).deathSaves, d20, bonus), applied: false };
        const saved = turn === 'owed' ? turn : turn === 'marked' ? marked : undefined;
        if (held && !(await keepRoll(held, { kind: 'roll', d20, ...(bonus && { bonus }), ...(saved && { turn: saved }) }, deathSave))) {
          await giveBack();
          socket.emit('error', { message: 'This death save changes nothing: the character or the rule changed while it was rolled.' });
          return;
        }
        await emitToSheetHpReaders(io, socket.campaignId, characterId, 'deathSave.result', () => ({ characterId, d20, byHand: byHandRoll, mode, ...deathSave }));
        if (held) await sendProposals(io, socket.campaignId, characterId);
        return;
      }
      const outcome = await applyDeathSave(socket.campaignId, characterId, { kind: 'roll', d20, ...(bonus && { bonus }) });
      if ('error' in outcome) {
        socket.emit('error', { message: outcome.error });
        return;
      }
      await emitToSheetHpReaders(io, socket.campaignId, characterId, 'deathSave.result', () => ({ characterId, d20, byHand: byHandRoll, mode, ...outcome.deathSave }));
      void notifyCharacterChanged(socket.campaignId, characterId);
      await emitHitPoints(io, socket.campaignId, characterId, () => ({
        deathSaves: outcome.deathSave.proposed,
        deathSave: { ...outcome.deathSave, d20, byHand: byHandRoll },
      }));
      await settleHitPoints(socket.campaignId, characterId);
      await tellDeath(socket.campaignId, characterId, outcome.sheets.before, outcome.sheets.after);
      await noteDeathSave(characterId, outcome.deathSave.reason);
    } catch (error) {
      await release?.().catch(() => undefined);
      logger.error('deathSave.roll failed', { err: error });
      socket.emit('error', { message: 'Failed to roll the death save.' });
    }
  });

  /**
   * DEATHSAVE.ACCEPT: apply a death save outcome the server proposed in
   * `suggest` mode (`proposalId`, an id from `deathSave.proposals`). Worked
   * out again from the counters as they are now, under the row's lock. The
   * owner or the GM; a proposal is stored, so a restart keeps it, is used
   * once, and lapses after PROPOSAL_TTL_MS.
   */
  socket.on('deathSave.accept', async (data: { characterId?: unknown; proposalId?: unknown }) => {
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }
      if (!withinCeiling(socket, 'character.hp.update')) return;
      const { characterId, proposalId } = data ?? {};
      if (typeof characterId !== 'string' || typeof proposalId !== 'string') {
        socket.emit('error', { message: 'characterId and proposalId (strings) are required' });
        return;
      }
      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to change this character\'s death saves');
      if (!character) return;
      const campaignId = socket.campaignId;
      const outcome = await applyDeathSave(campaignId, characterId, (tx) => takeProposal(tx, campaignId, characterId, proposalId));
      await sendProposals(io, socket.campaignId, characterId);
      if ('error' in outcome) {
        socket.emit('error', { message: outcome.error });
        return;
      }
      const proposal = outcome.step;
      await emitHitPoints(io, socket.campaignId, characterId, () => ({
        deathSaves: outcome.deathSave.proposed,
        deathSave: { ...outcome.deathSave, ...(proposal.kind === 'roll' && { d20: proposal.d20 }) },
      }));
      await settleHitPoints(socket.campaignId, characterId);
      await tellDeath(socket.campaignId, characterId, outcome.sheets.before, outcome.sheets.after);
      if (proposal.kind === 'roll') await noteDeathSave(characterId, outcome.deathSave.reason);
    } catch (error) {
      logger.error('deathSave.accept failed', { err: error });
      socket.emit('error', { message: 'Failed to apply the death save.' });
    }
  });
  /**
   * DEATHSAVE.TURN: a fortune die (the table rule `fortuneDice`) turns the failed death save just rolled into a success
   * (services/fortuneSave.ts). The owner or the GM; answered with the dice left, or why not.
   */
  socket.on('deathSave.turn', async (data: { characterId?: unknown }, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'character.hp.update', ack)) return;
      const characterId = data?.characterId;
      if (typeof characterId !== 'string' || !characterId) return refuse('characterId (string) is required');
      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to change this character\'s death saves');
      if (!character) { ack?.({ ok: false, error: 'You do not have permission to change this character\'s death saves' }); return; }
      const done = await turnDeathSave(socket.campaignId, characterId, socket.userId!);
      if (!done.ok) return refuse(done.error);
      ack?.(done);
    } catch (error) {
      logger.error('deathSave.turn failed', { err: error });
      refuse('Failed to turn the death save.');
    }
  });

  /**
   * DEATHSAVE.PROPOSALS.REQUEST: the open proposals of a character, sent back
   * as `deathSave.proposals` to this socket alone, for its owner or the GM.
   * A prompt asks on every join, so it shows again after a reload or a restart.
   */
  socket.on('deathSave.proposals.request', async (data: { characterId?: unknown }) => {
    try {
      if (!socket.campaignId) return;
      if (!withinCeiling(socket, 'character.hp.update')) return;
      const characterId = data?.characterId;
      if (typeof characterId !== 'string' || !characterId) {
        socket.emit('error', { message: 'characterId (string) is required' });
        return;
      }
      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to see this character\'s death saves');
      if (!character) return;
      socket.emit('deathSave.proposals', { characterId, proposals: await openProposals(socket.campaignId, characterId) });
    } catch (error) {
      logger.error('deathSave.proposals.request failed', { err: error });
      socket.emit('error', { message: 'Failed to read the death save proposals.' });
    }
  });

  /**
   * DEATHSAVE.DISMISS: an open proposal (`proposalId`) declined: dropped
   * unapplied, for the owner and the GM alike. The owner or the GM.
   */
  socket.on('deathSave.dismiss', async (data: { characterId?: unknown; proposalId?: unknown }) => {
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }
      if (!withinCeiling(socket, 'character.hp.update')) return;
      const { characterId, proposalId } = data ?? {};
      if (typeof characterId !== 'string' || typeof proposalId !== 'string') {
        socket.emit('error', { message: 'characterId and proposalId (strings) are required' });
        return;
      }
      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to change this character\'s death saves');
      if (!character) return;
      if (await dropProposal(socket.campaignId, characterId, proposalId)) await sendProposals(io, socket.campaignId, characterId);
    } catch (error) {
      logger.error('deathSave.dismiss failed', { err: error });
      socket.emit('error', { message: 'Failed to dismiss the death save proposal.' });
    }
  });

  /**
   * DEATHSAVE.PROPOSE: the sheet changed the hit points itself (a save, not
   * character.hp.update) in `suggest` mode, and this keeps what that change
   * proposes, as character.hp.update keeps its own: `reason` damage or
   * critical at 0 hit points, healed from 0. Worked out again from the stored
   * counters; the owner or the GM.
   */
  socket.on('deathSave.propose', async (data: { characterId?: unknown; reason?: unknown }) => {
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }
      if (!withinCeiling(socket, 'character.hp.update')) return;
      const { characterId, reason } = data ?? {};
      if (typeof characterId !== 'string' || (reason !== 'damage' && reason !== 'critical' && reason !== 'healed')) {
        socket.emit('error', { message: 'characterId (string) and reason (damage, critical or healed) are required' });
        return;
      }
      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to change this character\'s death saves');
      if (!character || character.gameSystem !== 'FIFTH_EDITION') return;
      if (await campaignDeathSavesMode(socket.campaignId) !== 'suggest') return;
      const sheet = character.data as CharacterHpData;
      const current = typeof sheet?.hp?.current === 'number' ? sheet.hp.current : null;
      const change = reason === 'healed'
        ? (current !== null && current > 0 ? deathSavesAfterHitPoints({ before: 0, after: current, damageThrough: 0 }, sheet.deathSaves, 'suggest') : null)
        : (current === 0 ? deathSavesAfterHitPoints({ before: 0, after: 0, damageThrough: 1 }, sheet.deathSaves, 'suggest', reason === 'critical') : null);
      if (!change) return;
      await propose(socket.campaignId, characterId, { kind: 'hp', reason }, change);
      await sendProposals(io, socket.campaignId, characterId);
    } catch (error) {
      logger.error('deathSave.propose failed', { err: error });
      socket.emit('error', { message: 'Failed to propose the death save.' });
    }
  });

  /**
   * CONCENTRATION.ROLL: the oldest Constitution save the 5E character owes
   * for damage taken while concentrating (utils/concentrationSaves.ts),
   * rolled on the server and logged as any roll: 1d20 plus the sheet's
   * Constitution save, in `mode` (the roller's pick), for the token
   * `tokenId` on `mapId` where given (masked or secret as that token's own
   * rolls are, services/dice.ts) and secret with `secret`. It is taken off the
   * sheet first, under the row's lock, so a second request (another tab, the
   * sheet and the table, the owner's auto roll) finds none and does nothing.
   * A failure ends the concentration in the campaign's `auto` mode; in
   * `suggest` and `manual` the owner decides. `concentration.result` goes to
   * the owner and the GM, one the GM rolled in secret to the GM alone, and its failure waits for the GM in `auto` too.
   * The owner or the GM; counts against the dice budget.
   */
  socket.on('concentration.roll', async (data: { characterId?: unknown; mode?: unknown; tokenId?: unknown; mapId?: unknown; secret?: unknown }) => {
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }
      if (!withinCeiling(socket, 'dice.roll')) return;
      const { campaignId } = socket;
      const { characterId, mode } = data ?? {};
      if (typeof characterId !== 'string' || !characterId || (mode !== undefined && mode !== 'normal' && mode !== 'advantage' && mode !== 'disadvantage')) {
        socket.emit('error', { message: 'characterId (string) is required; mode is normal, advantage or disadvantage' });
        return;
      }
      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to roll this character\'s concentration save');
      if (!character || character.gameSystem !== 'FIFTH_EDITION') return;
      const taken = await takeConcentrationSave(socket.campaignId, characterId);
      if (!taken) return;
      const shared = await sheetReadByAll(socket.campaignId, character);
      const secret = shared ? data.secret : true;
      const given: RollModeReason[] = [
        ...(mode === 'advantage' || mode === 'disadvantage' ? [{ label: 'Chosen', effect: mode === 'advantage' ? 'adv' as const : 'dis' as const }] : []),
        ...(taken.save.disadvantage ? [{ label: 'The damage', effect: 'dis' as const }] : []),
      ];
      // The table's effects count (Bless, Aura of Protection), a form's save too; the sheet alone for a form gone from the library.
      const save = await saveRoller(socket.campaignId, { targetCharacterId: characterId, targetTokenId: null }, 'con', given, secret === true && socket.role === 'GM', { toConcentrate: true });
      // The picked mode and what the damage gave count always; conditions and features where the campaign counts them on rolls.
      const table = await prisma.campaign.findUnique({ where: { id: socket.campaignId }, select: { automation: true } });
      const ruled = save && conditionsOnRollsMode(table?.automation) === 'auto' ? save.mode : rollModeFor({ kind: 'save', extra: given });
      const d20 = ruled.mode === 'advantage' ? '2d20kh1' : ruled.mode === 'disadvantage' ? '2d20kl1' : '1d20';
      const rolled = await rollForMember(io, { campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, {
        expression: `${d20}${save?.dice ?? ''}${formatModifier((save?.bonus ?? fifthEditionSaveBreakdown(taken.sheet, 'constitution').total) + ruled.modifier)}`,
        characterId, characterName: character.name,
        terms: await termsReadBy(socket.campaignId, { userId: socket.userId!, role: socket.role }, { targetCharacterId: characterId, targetTokenId: null }, [...(save?.terms ?? fifthEditionSaveBreakdown(taken.sheet, 'constitution').terms), ...ruledTerms(ruled)]),
        purpose: `Constitution Save (Concentration)${ruled.mode === 'advantage' ? ' (Advantage)' : ruled.mode === 'disadvantage' ? ' (Disadvantage)' : ''}`,
        kind: 'save',
        // One roll for every reader: a hidden save's DC is said to the GM in the result alone.
        label: taken.save.hidden ? 'Concentration' : `Concentration · DC ${taken.save.dc}`,
        // Checked by the roll's own schema (validators/dice.ts), as any roll's are. A save from a sheet not
        // everybody reads, its name and the DC its damage set, is for its roller and the GM alone (services/sheetHp.ts).
        tokenId: data.tokenId, mapId: data.mapId, secret,
      }, socket);
      if (!rolled.ok) {
        await takeConcentrationSave(socket.campaignId, characterId, { back: taken.save, hit: taken.hit });
        socket.emit('error', { message: rolled.error });
        return;
      }
      const total = rolled.roll.result;
      const forDm = socket.role === 'GM' && (shared ? rolled.roll.secret === true : data.secret === true && !playsSheet(socket.userId, character));
      const inSecret = forDm || (shared && rolled.roll.secret === true);
      // A feature of the holder's may keep it after all (services/concentration.ts keepByFeature).
      const keptBy = total >= taken.save.dc ? null : await forHit(socket.campaignId, taken.hit, () => keepByFeature(characterId, taken.spell, forDm));
      const passed = total >= taken.save.dc || (keptBy !== null && !keptBy.could);
      // Rolled by the DM in secret from somebody who reads the sheet: to them it is as if the DM had put the save aside. So the
      // DM alone hears of it, and a failure waits for the DM in every mode, as an end at that moment would tell of it.
      // A held spell is lost by a failed save in every mode that keeps one: there is nothing to go on holding.
      const holding = !!(taken.sheet as ConcentrationSheet)?.concentration?.holding;
      // Its hit taken back while it was rolled, it ends nothing.
      const stands = passed || await hitStands(taken.hit);
      if (passed) await saveHeld(taken.hit, taken.save);
      const ends = !passed && stands && !forDm && (holding || await campaignConcentrationMode(socket.campaignId) === 'auto');
      // Left to somebody to end: kept on the sheet as the offer, so a reload does not lose it (utils/concentrationSaves.ts says who is sent it).
      if (!passed && !ends && stands) {
        await takeConcentrationSave(socket.campaignId, characterId, { hit: taken.hit, back: { ...taken.save, total: inSecret ? null : total, ...(inSecret && !forDm && { own: true as const }) }, of: (taken.sheet as ConcentrationSheet).concentration });
      }
      // Ended only while it still holds the spell the save was for.
      const { character: updated } = await forHit(socket.campaignId, taken.hit, () => endConcentrationOf(campaignId, { characterId }, (sheet) => ends && (sheet as ConcentrationSheet)?.concentration?.spell === taken.spell));
      await emitCharacterUpdated(socket.campaignId, updated, { characterId, userId: socket.userId, tokensChanged: false });
      if (keptBy) await say(io, socket.campaignId, character, keptBy.name, keptBy.could ? `it could keep the concentration on ${taken.spell}. Take a use of it by hand, as the roll was secret` : `concentration on ${taken.spell} is kept`, !shared || forDm);
      const { hidden, ...numbers } = taken.save;
      const result = { characterId, spell: taken.spell, total, passed, ended: ends };
      for (const s of stillInCampaign(await campaignSockets(io, socket.campaignId), socket.campaignId)) {
        const { role, userId } = s as unknown as AuthenticatedFields;
        if (role === 'GM' || (!forDm && role !== 'SPECTATOR' && playsSheet(userId, character))) s.emit('concentration.result', { ...result, ...((role === 'GM' || !hidden) && numbers) });
      }
    } catch (error) {
      logger.error('concentration.roll failed', { err: error });
      socket.emit('error', { message: 'Failed to roll the concentration save.' });
    }
  });

  /**
   * CONCENTRATION.DISMISS: the oldest concentration save owed taken off
   * unrolled (rolled at the table by hand, or not wanted). The owner or the GM.
   * `offer`: it answers a failed save offered, and takes no other.
   */
  socket.on('concentration.dismiss', async (data: { characterId?: unknown; offer?: unknown }) => {
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }
      if (!withinCeiling(socket, 'character.hp.update')) return;
      const characterId = data?.characterId;
      if (typeof characterId !== 'string' || !characterId) {
        socket.emit('error', { message: 'characterId (string) is required' });
        return;
      }
      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to change this character\'s concentration');
      if (!character || character.gameSystem !== 'FIFTH_EDITION') return;
      if (!(await takeConcentrationSave(socket.campaignId, characterId, { keep: data.offer === true ? 'offer' : true, ...(socket.role !== 'GM' && { knows: openSave }) }))) return;
      const updated = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
      await emitCharacterUpdated(socket.campaignId, updated, { characterId, userId: socket.userId, tokensChanged: false });
    } catch (error) {
      logger.error('concentration.dismiss failed', { err: error });
      socket.emit('error', { message: 'Failed to dismiss the concentration save.' });
    }
  });
}
