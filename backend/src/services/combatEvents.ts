// Added for Mistwarden on 2026-12-18.
/**
 * Combat events resolved on the server (utils/rules/effects/combatEvent.ts; the design is PR #392's).
 *
 * - `combat.request` (websocket/handlers/combat.ts) asks for an attack on one target, saves of several, or a cast with neither (below). The server
 *   checks who may act with the actor and name the targets, rolls the attack (or the saves) through the dice service,
 *   reads each target's Armor Class (sheet or stat block, the table's effects counted, the client's cover added), the
 *   DC (the GM's, else the actor's spell save DC), and works out hit or miss, save outcomes and the damage each target
 *   takes after a save for half and its defenses (utils/rules/combatResolve.ts). A save request may carry the spell's
 *   area: every token whose centre is inside it is added, hidden ones too.
 * - A save asked of a player's creature waits (`pending`): its controller gets `combat.save.prompt` and answers with
 *   `combat.save` (roll it in the app, a d20 rolled at the table, or let it fail); a creature with no player is rolled
 *   by the server at once. The GM may resolve the event at once (`combat.resolve`), rolling what still waits.
 * - Once every outcome is in, the event is `resolved`. `automation.attackDamage` `manual` rolls no damage; the
 *   campaign's `automation.effects` decides applying it (#392): `auto` at once (`applied`), otherwise the GM's
 *   `combat.apply`. A player's event waits for `combat.apply` (`byPlayer`), unless the campaign's `playerResults` puts it on at once (heldOfPlayer). A target whose outcome the server could not decide (null) is never applied: the GM's call.
 *   Damage goes through the existing hit point paths (handlers/damage.ts damageToken, handlers/characters.ts
 *   changeCharacterHitPoints), so defenses, temporary hit points, death saves and concentration saves act as always.
 * - Every event is stored (the CombatEvent table, its rolls by DiceRoll.combatEventId) and sent as `combat.event`,
 *   each socket its own copy (services/combatEventView.ts projectCombatEvent). Its rolls go only to who is sent the
 *   event, a target's save only to who is sent that target.
 *
 * - A target in a form (#394, services/transform.ts): the 0 hit points a hit is checked against are its own, after
 *   temporary hit points and the form took theirs (rules/transform.ts formDamage), as the hit point path applies it.
 * - A passed save does what the spell's row says (SpellTemplate.saveEffect, #396), the GM's word first, else half.
 * - A critical weapon hit rolls the attacker's extra weapon dice (Brutal Critical, Savage Attacks: attacks.ts
 *   critDiceOf) where the request marks a melee weapon's damage (`damage.weapon`) and names the weapon's range
 *   (`weaponAttack.range`; up to 10 ft is melee); extra dice for `any` attack need neither. Great Weapon Fighting (a feature's `weaponOnly` damage reroll) only where
 *   the request also says two hands (`weaponAttack.twoHanded`), and only on the weapon's own dice (the first damage part),
 *   never a rider's (Divine Smite): gripReroll.
 * - The weapon an attack is made with (`weapon.name`) is stored on the event and names its rolls, as a spell's name does;
 *   so a secret event's weapon goes where its spell would (combatEventView.ts: the GMs and the actor's controller).
 * - An opportunity attack taken by hand (`reaction: true`, the campaign's `automation.opportunityAttacks` manual: no card
 *   is offered) spends the actor's reaction as the card's `reaction.resolve` would, in one synchronous step, so the two
 *   never both spend it; refused outside a fight and once it is spent, given back where the attack cannot be rolled.
 * - A cast's options (`casting`, rules/effects/castingOptions.ts), checked against the actor's sheet and the spell's
 *   row: Careful Spell and Sculpt Spells let the creatures named pass their save without a roll (Sculpt: nothing on a
 *   success), Heightened Spell gives one target disadvantage on its save, Empowered Spell rolls low damage dice again,
 *   Overchannel rolls the damage at its most. Twinned Spell is a second target (a save of two, or a second attack of
 *   the group). The sorcery points and Overchannel's cost are the sheet's cast path's, as the slot is.
 * - A target in a form is attacked against the form's Armor Class and saves with the form's bonus (formViewOf; see
 *   armorClassOf and effectClock.ts saveRoller for what of the character counts).
 * - A save with a choice of ability (`abilities`): its controller's pick, checked against the list; a save the server
 *   rolls takes the best pick: the highest bonus, advantage and disadvantage
 *   (Heightened Spell's too) weighed in (effectClock.ts bestSaveAbility). The target keeps the ability it was made with.
 *
 * - The reaction window: an attack that hits a creature able to react (in the fight, its reaction not used this round,
 *   not surprised, not incapacitated, not at 0 hit points) with a reaction its sheet can take now (rules/effects/reactions.ts:
 *   a feature's, or a spell's with a slot left) waits in `awaitingReaction` before anything is applied. Its controller and
 *   the GMs get a card (services/reactions.ts, `kind: 'event'`), unless the campaign's `automation.reactions` is `manual`
 *   or a player would learn of a secret attack. `use` marks the reaction, spends the spell's slot where
 *   `automation.slotsOnCast` is `auto` (utils/featureSpend.ts takeSpellSlot) and acts it: more Armor Class (its effect put on
 *   the reactor, and a hit the new AC turns into a miss deals nothing) or the damage halved, written into the target's
 *   `reactions`; the creature's other open cards go on as Skip. Halving is offered only where the server rolled the damage. `skip`, the card's timeout, or the GM's `combat.resolve` (every card skipped) close it; once none is
 *   open the event goes on as below.
 * - An attack asked for with `stopAfterHit` stops between the hit and the damage (`awaitsDamage`; not on a miss, nor with
 *   `automation.attackDamage` manual). The order: the hit; the window for what changes the Armor Class (Shield), before any
 *   damage is rolled; `combat.damage` from the actor's controller or a GM, with what is added to the damage (Divine Smite);
 *   the damage roll; the window for what halves it (Uncanny Dodge); the event goes on as below. What the roll needs is kept
 *   with the event (CombatHit), so it waits through a turn's end, a reload and a restart. The GM's `combat.resolve` ends the
 *   wait with the attack's own damage and opens no further window. The player's word on the target's type stands: the GMs'
 *   copy alone says what the server knows of it. The server spends no slot or use for what is added: the sheet does, on an
 *   ok answer.
 *
 * - A spell's effect on who fails its save or is hit (`automation.effects` not `manual`): `settle` proposes it to each such
 *   target (a `condition` consequence per condition the creature can have, or one `effect` where the spell gives none),
 *   and `applyEvent` puts it on in ONE `applyEffect` call as the GM, never pending, for targets without damage too. Only
 *   what harms its target (`harmsItsTarget`); what belongs to the caster, what the GM judges (`GM_JUDGES`) and the spells
 *   of variants stay with the Apply effect dialog. A target whose damage did not go on, a refused target, a caster that
 *   stopped concentrating while a player's event waited, and a spell cast again since (a newer event of the same caster
 *   holds the concentration) put nothing on: the consequence stays `proposed` on the applied event.
 * - What else a hit or a failed save causes (a stat block entry's text, a feature's trigger on a hit) is worked out in
 *   `settle` and put on in `applyEvent`, by the same setting: services/hitFollowUps.ts.
 * - A cast with neither an attack nor a save, `against` null. `heal`: the server rolls the healing once for every target;
 *   applying it gives the hit points through the same paths (`amount` is then what the target gained), and none to an
 *   undead or a construct (`withheld`, the GMs' to read and to give by hand). `effect`: the spells table's effect is
 *   proposed to every target and put on as above; the caster chose them, so `harmsItsTarget` is not asked. A `heal` whose
 *   spell leaves an effect too (Aid) does both, the effect first: it may raise the maximum. `cast`: only told, `applied` at once.
 * - A reaction card still open when the reactor's own turn has begun is late (services/reactions.ts cardLate): it pays
 *   with the reaction of before that turn, so no reaction is marked and no effect row goes on.
 *
 * - What an attack or a cast takes of its actor's turn (services/combatCosts.ts, by `automation.standardActions`): counted in one
 *   synchronous step after every other check and before anything is stored or rolled, given back where nothing was rolled.
 *   A request sent again with its `requestId` gets the first one's answer and counts once.
 *
 * - The other moments (rules/effects/model.ts REACTION_MOMENTS), in this order, one window at a time per event, the cards of
 *   one in the order of initiative:
 *   - `castSpell`, then `allyAttacked`: an attack or a cast that somebody in the fight can answer is stored with what it was
 *     asked with (`announced`) and waits before anything of it is rolled; its asker is answered as always. Offered where the
 *     reactor sees who acts (reactions.ts whoNotices), is near enough and is not on its side; to protect a creature, not one of
 *     the other side, and one its player is sent. Not a spell gone on with, nor one cast with Subtle Spell. No player is sent such an
 *     event, and End turn is refused to its own asker as "not resolved yet". A later attack of the same cast waits for the
 *     cast's window (`behind`). A countered event is `applied` with nothing done, and ends the concentration on its spell.
 *   - `hit`: the window above. `reduce` is offered as `halve` is, and rolls its dice. A stat block's Parry is asked of the GMs alone.
 *   - `damaged`: once the event is applied, to who took damage of it. Nothing waits: the event is over, and what the reaction
 *     does is an event of its own.
 *   A creature acts on it as on a hit; of a spell nobody but the GMs is told the name or level on a card, unless the campaign
 *   shows its players the target numbers.
 *
 * - A stat block creature's new cast of a concentration spell begins its concentration once the request is accepted, and ends the
 *   one it held (services/creatureConcentration.ts, by `automation.concentration`); a countered one ends it again.
 *
 * Not wired yet (seams): the "makes death saves" mark on a creature (`makesDeathSaves`), slot spending on a cast.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { Prisma, type Character } from '@prisma/client';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { inBackground } from '../utils/backgroundWork';
import { readJsonObject, readTokens, toJson } from '../utils/prisma-json';
import { DiceParserError, parseDiceExpression } from '../utils/dice-parser';
import { areaHitFor, areaHitsToken, areaPath, goesRoundCorners, tokensInArea } from '../utils/areaGeometry';
import { tokenCentre, type GridType } from '../utils/tokenCentre';
import { tokenDisplayName, tokenPublicName, UNKNOWN_CREATURE } from '../utils/tokenDisplayName';
import { collectSheetFeatures } from '../utils/featureEntries';
import { extractCharacterHp } from '../utils/characterHp';
import { rollsVisibleTo, unnamedTo, type StoredRollFacts } from '../utils/logVisibility';
import { sheetAsRead } from '../legacy/sheetConversion';
import { effectImmunities, heldEffectsOn, immuneConditions, immunityRefusal, type HeldEffect } from '../utils/sheetConditions';
import { abilityTermOf, creatureTypeWord, fifthEditionArmorClass, fifthEditionSpellSaveDC, grantedDieText, sheetClassLevel, wearsAdamantine, type BreakdownTerm } from '../utils/rules/fifthEdition';
import { formulaTerms } from '../utils/rules/effects/formula';
import { tableRulesOf } from '../utils/rules/tableRules';
import { checkTerms, collectModifiers, defendedNpcHit, hasKnack, replacedFeatures, rollDiceTerms, rollReasons, sheetRollReasons, sourceTerm, type SourcedModifier } from '../utils/rules/effects/evaluate';
import { allied, opposed } from '../utils/rules/effects/aura';
import { commandFor, releaseCommand, takeCommand } from './companionTurn';
import { characterSheets, sidesKnownTo, sidesOf } from './sides';
import { spellTraits, type HitPart, type HitTraits, type PartDefense } from '../utils/rules/effects/res';
import { cantripSaveHalf, castsFreely, withoutConcentration } from '../utils/rules/effects/spellMods';
import { rageCastingHint } from '../utils/rules/effects/turn';
import { attackIgnores, spellIgnores, critDiceOf, critExpression, critRangeOf, isHeavy, longerReach, magicWeaponsTrait, RECKLESS, srdWeaponByName } from '../utils/rules/effects/attacks';
import { formulaValue } from '../utils/rules/effects/formula';
import { tempHpGrantOf } from '../utils/rules/effects/tempHp';
import { npcStatValue } from '../utils/rules/effects/npcStat';
import { damageByType, MAX_PARTS, signedTerms, type DamageRollPart } from '../utils/rules/effects/damageParts';
import { termLabel, type RollTerm } from '../utils/rules/effects/rollTerms';
import { COVER_BONUS, coverFrom, coverLabel, optionalRulesOf } from '../utils/rules/optionalRules';
import { attackDamageMode, HEAVY_FOR_SMALL } from '../utils/rules/attackAutomation';
import { ABOUT_TARGET, attackSituation, autoCritReason, isAwkwardLance, LANCE_TOO_CLOSE, targetContext, targetReasons, tokenDistanceFt, traitFacts, traitWaitsFor } from '../utils/rules/targetContext';
import { creatureTraits, halvedDice, recklessTrait, traitModifiers, traitNotes, traitNoteText, traitReasons } from '../utils/rules/creatureTraits';
import { GRID_FRAME_SELECT } from '../validators/maps';
import { insideWeapon, siegeCover } from '../utils/siegeCover';
import { objectArmorClass, objectFailsSave, objectHit, objectOf } from '../utils/rules/worldRules';
import { formDefenses } from '../utils/creatureForms';
import { spellcastingOf } from '../utils/creatureSpells';
import { formOfToken } from '../utils/creatureState';
import { attackResult, d20Mode, damageForOutcome, defenseLevels, halveParts, keptD20, partsAfterReactions, saveResult, withDisadvantage, withModes, withRerolledD20, withEffectDice, withExtraD20, zeroConsequence, type ZeroRule } from '../utils/rules/combatResolve';
import { DEAD_HEALS_NOTHING, effectiveMaxHitPoints, type HitPoints } from '../utils/rules/hitPoints';
import { formDamage, type FormHitPoints } from '../utils/rules/transform';
import { reflectedDamage, reflectsOn, type Blow, type Reflect } from '../utils/rules/effects/reflect';
import { parryOption, reactionDice, reactionEffect, reactionOptions, reboundDice, SHIELD_KEY, shieldStops, type ReactionOption } from '../utils/rules/effects/reactions';
import { featuresOf, slotsOnCastMode, spellcastingAfterSlot, spendRefusal, takeGrantedDie, takeNamedCost, takeSpellSlot } from '../utils/featureSpend';
import { conditionsOnRollsMode, formatModifier, rollModeFor, spellCostKind, rerollReason, rerollsFor, spellcastingAbilityModifier } from '../utils/rules/fifthEdition';
import type {
  CombatAnnounced, CombatAreaMoment, CombatAttackRequest, CombatAutomatic, CombatConsequence, CombatCreature, CombatDamageAddition, CombatDamageAnswer, CombatDamageAsked, CombatDartsRequest, CombatEvent, CombatEventSent, CombatHit,
  CombatOnSuccess, CombatReaction, CombatRequest, CombatRollDice, CombatSaveAnswer, CombatSavePrompt, CombatSaveRequest, CombatSpare, CombatTarget,
} from '../utils/rules/effects/combatEvent';
import { ANNOUNCED_MOMENTS, NOT_CONFIRMED, shapeStands, TURN_CARDS_OPEN } from '../utils/rules/effects/combatEvent';
import { CombatEventSchema, CombatRequestSchema, EFFECT_DICE_MAX, type TurnFields } from '../validators/combatEvent';
import {
  charismaCount, empoweredReroll, hasFeature, knownMetamagic, metamagicSetProblem, overchannelProblem, sculptCount, sculptProblem, OVERCHANNEL, SCULPT_SPELLS,
} from '../utils/rules/effects/castingOptions';
import { saveAttackEffect } from '../utils/rules/effects/saveAttack';
import { AURA_SAVE_CONDITIONS, REACTION_MOMENTS, readEffects, type AbilityKey, type Effect, type Formula, type ReactionHook, type ReactionMoment, type StatTarget, type TurnMoment } from '../utils/rules/effects/model';
import { againstFoe, namesFoe } from '../utils/rules/effects/states';
import { FOLLOW_UPS_MAX } from '../utils/hitFollowUps';
import { baseEntryName, entriesOf } from '../utils/creatureActions';
import { SRD_SPELL_NAMES } from '../utils/rules/effects/srdSpellNames';
import { spellEffectFor, spellKey, spellTakes } from '../utils/rules/effects/srdSpells';
import { MAX_ROLL_CHARACTER_NAME_LENGTH } from '../validators/diceLimits';
import { PLAIN_PLAYER, tokenForRecipient } from '../utils/spirit-layer';
import { EFFECT_TARGETS_MAX, type EffectApply } from '../validators/effects';
import { castHeld, SAVE_FIRST, saveOwed, settleHeldSpell } from './heldSpells';
import { immersedNow } from './immersion';
import { coveredFrame, frameOf } from './areaZones';
import { creatureTypeOf, knownTypeOf } from './areaTriggers';
import { answeredOnce, type Repeated } from './answeredOnce';
import { damageThrows, typedD20Words, typedDamage, typedExpression, typedRefusal, typedWords } from './typedRolls';
import type { TypedRoll } from '../validators/typedRoll';
import { asHidden, FOG_SELECT, placedTokens } from './fogCover';
import { NO_COVER } from '../utils/spirit-layer';
import { landsOn, markUndoable, noteReaction, recordApplied, recordSpent } from './appliedChanges';
import { applyEffect, campaignEffectsMode, endRows, nameKept, seenBy, sendEffectsState, sentToItsPlayers, sentTokenHp, shownToItsPlayers, takeBackCastEffect, termsReadBy, type EffectMember, type Seen, type WithinApply } from './effects';
import { hpMaxBonuses, sheetIdsSentTo, sheetReadByAll, sheetReadRule, withinMaximum } from './sheetHp';
import { gmRoller, rollForMember, type CombatRoll } from './dice';
import { playersSeeNumbers } from './mapAreas';
import { say } from './featureTurn';
import { memberSent, ownDiceReaders } from './forcedMove';
import { againstSent, anyReads, askerTags, bestSaveAbility, coverGiven, d20Ruling, effectsOn, holdersSavedAgainst, playerController, readersSent, rollRowSave, saveRoller, saveTags, skillCheck, tellDiceKept, tellModeKept, type SaveTags } from './effectClock';
import { promptBluntedCritical } from './eventPrompts';
import { markUsedOn, tellMarks, usedOnBefore } from './oncePerTarget';
import { attackerModifiers, bluntingOf, hitBefore, isDead, isMeleeAttack, noteHit, offerFollowUps, onNaturalOne, proposeFollowUps, putFollowUpsOn, reachSeconds, savesToAsk, saveReaders, tellBluntKept, withPlainDamage } from './hitFollowUps';
import { canControlToken, canReadMap } from './permissions';
import { transformable, transformLeftOut } from './castForms';
import { hinderedBy } from './spellHinder';
import { oilStands, spared, throwOf, wasSpared, withOil } from './thrownFlasks';
import { giveBack, ranStraight, type ExtraAttack } from './turnCosts';
import { attackMade } from './idleTurn';
import { fireShot, giveThrownBack, offerShot, takeThrown } from './itemUse';
import { againstCharmer, attackInFear } from './bindingSources';
import { dropToZero } from './suffocating';
import { againstWard, endWardOf, wardsAnswered } from './wards';
import { tellGms } from './falls';
import { doubledByMark, marksStand, wardedByMark } from './markedFoes';
import { endBySpell, giveLasting } from './lastingChanges';
import { MINDLESS, mindOf, unreached } from './spellResults';
import { planesApart } from './planes';
import { lastingResultOf, lastingSpellOf } from '../utils/rules/effects/lasting';
import { endHelp, endOnce, entryList, helpStands, objectSlot, onceStands, raysOf, slotClaim, spellRuns, takeClaim, startFrenzy, turnClaim } from './combatCosts';
import { askOfFeature, NotPaid, type FeatureAsk, immunityNamed } from './featureSave';
import { isArchdruid, transformSpell } from '../utils/rules/transform';
import { castsInBeastShape, ignoresComponents } from '../utils/rules/effects/castMaterials';
import type { TokenMovedEvent } from './tokenMoved';
import { castComponents, castsWithoutComponents, isVerbal, spokenProblem, voiceOf } from './castComponents';
import { attackSight, endHiding } from './stealth';
import { campaignSettings, changeEconomy, emitToTokenPeople, incapacitatedRefusal, mapTokens, modeOf, SIZE_ORDER, sizeOf, surpriseRefusal, type EconomyActor } from './turnEconomy';
import { asksCritical, canReact, cardsOfTurn, giveFreeMove, isDown, skipPastTurnCards, endOffer, eventOffers, offerLate, offerOpen, offerReaction, endOpportunity, giveOpportunityBack, offersAttack, opportunityOf, opportunityRules, type Stood, reactionsBarred, reactionTimeoutMs, skipEventCardsOf, whoNotices, withinReach, type CardMoment, type EventCardClose, type OfferWords, type ReactionAnswer, type ReactionOffer, type ReactionResolved } from './reactions';
import { sheetConditions } from '../utils/sheetConditions';
import { clearEffectConditions, secretSources, type EndedRow } from './effectConditions';
import { resendInitiativeState } from './initiative';
import { ledRefusal } from './riding';
import { saddleAdvantage, unseatAfterSave } from './unseating';
import { mappingRows, rowsInPlay, spellRowsInPlay } from './featureMappings';
import { askedByToken } from './heldEntries';
import { closedUnanswered, eventSheetIds, maskedFor, projectCombatEvent, restTold, toldAtOnce, type CombatViewer } from './combatEventView';
import { formCreatureOf, formOf, formSheetModifiers, formViewOf, sheetHitAfterDefenses } from './transform';
import { visibleFrom } from './spellLibrary';
import { campaignLibrary, SERVER } from './librarySources';
import { castingSheet } from './spellAbility';
import { endStates } from './unconsciousStates';
import { sheetSpellAbility, sheetSpellsNamed } from '../utils/rules/spellAbility';
import { endConcentrationOf } from './concentration';
import { castConcentration, concentrationModeOf } from './creatureConcentration';
import { isStatBlockCreature, mapOfToken } from './creatureCombat';
import { preferBookRows } from '../utils/preferBookRows';
import { damageToken, healToken } from '../websocket/handlers/damage';
import { changeCharacterHitPoints } from '../websocket/handlers/characters';
import { unlockedDamage } from '../utils/rules/effects/bonusAttacks';
import { noteOutcome } from './turnEvents';
import { afterTheBlow, afterUse, atMoment, fromTakenBack, momentsTakenBack } from './moments';
import type { SpellFacts } from '../utils/rules/effects/moments';
import { economyOf, getState as getCombatState, toldTurnId } from '../websocket/initiativeState';
import { bestEffort, campaignSockets, emitCharacterUpdated, getSocketInstance, onCharacterUpdated, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';
import { tellAttackOutsideFight } from './encounters';
import type { Token } from '../websocket/shared';
import { playedBy, playsSheet, playsToken, tokenPlayers } from '../utils/standIns';

/** Who asks: a member's socket. */
export interface CombatMember { campaignId: string; userId: string; role: string | undefined }
/** `anyway`: the same request sent again with `anyway: true` goes on (services/castComponents.ts). */
export type CombatOutcomeOf<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string; anyway?: true };

const refuse = (error: string) => ({ ok: false as const, error });
const NOT_FOUND = 'Token not found';

// ── What a form and a spell's row give ──

/** The hit points of the form a target is in (#394's `hp.form`), which damage meets first; null outside a form. */
export function formHpOf(sheet: unknown): FormHitPoints | null {
  const form = formOf(sheet);
  return form && { current: form.current, maximum: form.maximum };
}

/**
 * What a passed save does to a spell's damage: its row's `saveEffect` (#396). The row is one the campaign's library
 * lists (services/spellLibrary.ts listSpells: its own, the instance's and the SRD's, without the sources it does not
 * list), the row of its id, else by name the way the library picks one (preferBookRows with the campaign's edition,
 * then its own, then the instance's, then the SRD's). Half where the spell has no row or the row no value, and for a
 * cantrip whose `caster` has Potent Cantrip (its form's mind kept in mind): the damage alone, as a passed save has no other effect.
 */
export async function spellSaveEffect(campaignId: string, spell: CombatSaveRequest['spell'], caster?: Token | null): Promise<CombatOnSuccess> {
  const row = spell ? await spellRowOf(campaignId, spell) : null;
  if (row?.saveEffect === 'none' && row.level === 0 && caster && cantripSaveHalf(await attackerModifiers(campaignId, caster), 0)) return { damage: 'half', from: 'spell' };
  if (row?.saveEffect === 'half' || row?.saveEffect === 'none') return { damage: row.saveEffect, from: 'spell' };
  return { damage: 'half', from: 'default' };
}

/** The library row of a spell a request names, as spellSaveEffect picks it; null where the library has none. A DM only row (services/librarySources.ts) by its id alone, which services/heldEntries.ts askedSpell leaves to who may cast it. */
export async function spellRowOf(campaignId: string, spell: NonNullable<CombatSaveRequest['spell']>) {
  const library = await campaignLibrary(campaignId, SERVER);
  const named = { name: { equals: spell.name, mode: 'insensitive' as const } };
  const rows = await prisma.spellTemplate.findMany({
    // By name too where an id is sent: an id no longer there (deleted, imported again) still finds the spell.
    where: { AND: [visibleFrom(campaignId), library.hidden, { OR: [...(spell.id ? [{ id: spell.id }] : []), named] }] },
    select: {
      id: true, name: true, campaignId: true, source: true, dmOnly: true, saveEffect: true, saveAbility: true,
      level: true, school: true, classes: true, concentration: true, area: true, range: true, duration: true, castingTime: true, components: true,
      ritual: true, projectiles: true, projectilesPerSlot: true, description: true, attackType: true, healing: true, damage: true, noCastDamage: true,
    },
    orderBy: [{ source: 'asc' }, { id: 'asc' }],
  });
  const rank = (r: { campaignId: string | null; source: string }) => (r.campaignId ? 0 : r.source === 'srd' ? 2 : 1);
  const byName = preferBookRows(rows.filter((r) => r.name.toLowerCase() === spell.name.toLowerCase() && !library.dmOnly.kept(r)), library.prefers);
  return rows.find((r) => r.id === spell.id) ?? byName.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/**
 * Whether the library says a player's event is all there is to decide: the row of its spell makes the attack, asks for the save or
 * gives the healing the request named, and nothing besides. False for a spell with no row, for one whose words name a creature
 * type a target is not known to be (spellTakes; of a book's spell its own text, which nobody has read for it), and for a save or
 * healing that names neither a spell nor a feature. Healing goes by `withheld`. What a feature does is read off the stored sheet (featureSaveOf), what a weapon's hit asks for by the server.
 */
async function wholeByLibrary(campaignId: string, event: CombatEvent, tokens: readonly Token[]): Promise<boolean> {
  if (event.feature || event.siege) return true;
  if (!event.spell) return event.kind === 'attack';
  const { id, name } = event.spell;
  const row = await spellRowOf(campaignId, { name, ...(id && { id }) });
  // Its effect goes by the name, so an id of another spell decides nothing.
  if (!row || row.name.toLowerCase() !== name.toLowerCase()) return false;
  const { against } = event;
  if (event.kind !== 'heal') {
    if (!SRD_SPELL_NAMES.has(spellKey(name)) && creatureTypeWord(row.description ?? undefined)) return false;
    for (const { creature } of event.targets) {
      const token = tokens.find((t) => t.id === creature.tokenId);
      const sheet = token && (await sheetOf(campaignId, token));
      if (!spellTakes(name, token ? knownTypeOf(token, !!sheet && (await sheetReadByAll(campaignId, sheet)), sheet?.data) : null)) return false;
    }
  }
  if (against?.kind === 'ac') return !!row.attackType && !row.saveAbility;
  if (against?.kind === 'dc') return !row.attackType && !against.abilities && row.saveAbility?.toLowerCase().slice(0, 3) === against.ability;
  if (row.attackType || row.saveAbility) return false;
  if (ofDarts(event)) return !!row.projectiles;
  return event.kind === 'heal' ? !!row.healing : !row.damage || row.noCastDamage === true;
}

/** What a cast's options act on, once checked: the targets that pass by themselves, the one with disadvantage, the dice. */
interface Casting {
  passes: Map<string, string>;
  heightened: string | null;
  empowered: number;
  overchannel: boolean;
  names: string[];
}

/** The damage a request names; healing, an effect and a cast only told have none. */
const damageOf = (request: CombatRequest) => (request.kind === 'attack' || request.kind === 'save' || request.kind === 'darts' ? request.damage : undefined);

/**
 * A request's casting options checked against the actor's 5E sheet and the spell's row (castingOptions.ts): known
 * Metamagic that fits the spell, one per cast (Empowered aside); Careful and Heightened on a save only, Careful up to the
 * Charisma modifier; Sculpt Spells with the feature on an evocation, up to 1 + the cast's level; Overchannel with the
 * feature on a damaging wizard spell of 1st to 5th level; Twinned with no area and at most two named. Ids that name no
 * target of the event are left alone. Null where the request has none.
 */
const creatures = (n: number) => `${n} creature${n === 1 ? '' : 's'}`;
const SPARES_OTHERS = `${SCULPT_SPELLS} is for other creatures than the caster`;

async function castingOf(campaignId: string, request: CombatRequest, actor: Token | null, sheet: unknown, rayOfThisTurn = false): Promise<Casting | string | null> {
  const form = request.spell && sheet !== null ? formOf(sheet) : null;
  // SRD 5.1, Wild Shape: a form does not stop what a spell already cast lets its caster do (Spiritual Weapon's attack).
  const goingOn = form?.mind === 'own' && !!actor && 'goesOn' in request && !!request.goesOn
    && await spellRuns(campaignId, actor, sheet, (await spellRowOf(campaignId, request.spell!)) ?? request.spell!);
  if (form && !goingOn) {
    const refused = await castInFormRefusal(campaignId, request.spell!, sheet, form.mind, rayOfThisTurn);
    if (refused) return refused;
  }
  const c = request.casting;
  if (!c) return null;
  if (!request.spell) return 'Casting options go with a spell';
  if (sheet === null) return 'Casting options need the caster\'s 5E sheet';
  const row = await spellRowOf(campaignId, request.spell);
  // Closed where the library has no row: what Twinned and Overchannel check (an area, the classes) is the row's.
  if (!row && (c.metamagic?.includes('Twinned Spell') || c.overchannel)) return `${c.overchannel ? OVERCHANNEL : 'Twinned Spell'} needs the spell in the library`;
  // The level it is cast at: the slot's, never below the spell's own (a 6th-level spell is no 3rd-level one for Overchannel).
  const level = Math.max(request.spell.slotLevel ?? 0, row?.level ?? 0);
  const save = request.kind === 'save';
  const damage = !!damageOf(request);
  const metamagic = c.metamagic ?? [];
  const area = save ? request.area !== undefined || !!row?.area : !!row?.area;
  const problem = metamagicSetProblem(metamagic, knownMetamagic(sheet), {
    level, range: row?.range, duration: row?.duration, castingTime: row?.castingTime, save, damage, area,
  });
  if (problem) return problem;
  // SRD 5.1: "a spell that targets only one creature", and darts may go to several at any level.
  if (metamagic.includes('Twinned Spell') && request.kind === 'darts') return 'Twinned Spell needs a spell on one creature';
  if (metamagic.includes('Twinned Spell') && request.kind !== 'attack' && request.targetTokenIds.length > 2) return 'Twinned Spell names at most two creatures';
  if ((c.careful?.length ?? 0) > 0 && !metamagic.includes('Careful Spell')) return 'Name the creatures of Careful Spell with Careful Spell';
  if (c.heightened && !metamagic.includes('Heightened Spell')) return 'Name the creature of Heightened Spell with Heightened Spell';
  if ((c.careful?.length ?? 0) > charismaCount(sheet)) return `Careful Spell protects at most ${creatures(charismaCount(sheet))}`;
  if (c.sculpt?.length) {
    if (!save) return `${SCULPT_SPELLS} is for a spell that asks for a save`;
    const sculpt = sculptProblem(sheet, row?.school);
    if (sculpt) return sculpt;
    // "Other creatures that you can see" (SRD 5.1).
    if (actor && c.sculpt.includes(actor.id)) return SPARES_OTHERS;
    if (c.sculpt.length > sculptCount(level)) return `${SCULPT_SPELLS} protects at most ${creatures(sculptCount(level))}`;
  }
  if (c.overchannel) {
    const over = overchannelProblem(sheet, { name: request.spell.name, level, damage, classes: row?.classes });
    if (over) return over;
  }
  const passes = new Map<string, string>([...(c.careful ?? []).map((id) => [id, 'Careful Spell'] as const), ...(c.sculpt ?? []).map((id) => [id, SCULPT_SPELLS] as const)]);
  return {
    passes, heightened: c.heightened ?? null,
    empowered: metamagic.includes('Empowered Spell') ? charismaCount(sheet) : 0,
    overchannel: c.overchannel === true,
    names: [...metamagic, ...(c.sculpt?.length ? [SCULPT_SPELLS] : []), ...(c.overchannel ? [OVERCHANNEL] : [])],
  };
}

const NO_CAST_IN_FORM = 'A creature in a form cannot cast spells';

/**
 * Why a creature in a form (Wild Shape, Polymorph) may not cast `spell`, or null where it may. Where the table's rule
 * `castInForm` is on (utils/rules/tableRules.ts), every cast goes on. Off (SRD 5.1), no new cast: the sheet's spells and
 * Metamagic are not its own then. Wild Shape (the mind kept, `own`) does not stop "actions that are part of a spell ...
 * already cast" (SRD 5.1, Wild Shape): a later ray of a cast begun this turn (`rayOfThisTurn`, its group checked by
 * requestCombat), or the action of a spell the character concentrates on (Call Lightning's bolt). With Beast Spells
 * (druid, 18th level: "You can perform the somatic and verbal components of a druid spell while in a beast shape, but
 * you aren't able to provide material components") a spell whose library row names verbal or somatic components and no
 * material one (with Archdruid also one whose material has no price and is not used up); a spell the library has no components for is refused. Polymorph says no such thing: refused.
 * shortcut: Beast Spells allows any spell of the sheet, not only a druid spell; the sheet's spell list does not say which class each is from.
 */
export async function castInFormRefusal(campaignId: string, spell: NonNullable<CombatRequest['spell']>, sheet: unknown, mind: 'own' | 'form', rayOfThisTurn: boolean): Promise<string | null> {
  const { rules } = await campaignSettings(campaignId);
  if (tableRulesOf(rules).castInForm) return null;
  if (mind !== 'own') return NO_CAST_IN_FORM;
  if (rayOfThisTurn || concentratesOn(sheet, spell)) return null;
  if (!hasBeastSpells(sheet)) return NO_CAST_IN_FORM;
  const row = await spellRowOf(campaignId, spell);
  const components = componentsOf(row?.components);
  if (!components) return NO_CAST_IN_FORM;
  return components.has('M') && !castsInBeastShape(sheet, sheetSpellsNamed(sheet, spell)[0] ?? { name: spell.name }, row) ? `${NO_CAST_IN_FORM}: Beast Spells provides no material components` : null;
}

/**
 * castInFormRefusal for `effect.apply`: why a player may not put on the effect of a spell their own character casts in a form,
 * or null. A spell held since before the form (readied, its casting under way) goes on, and so does the effect of a cast
 * the server accepted in Wild Shape (`castEventId`, the caster's latest of that spell): a held spell is held no more once let go.
 */
export async function effectInFormRefusal(member: EffectMember, data: EffectApply): Promise<string | null> {
  const { sourceCharacterId: id, effect: { source } } = data;
  if (member.role === 'GM' || source.kind !== 'spell' || !id) return null;
  const caster = await prisma.character.findFirst({ where: { id, campaignId: member.campaignId, ...playedBy(member.userId), gameSystem: 'FIFTH_EDITION' }, select: { data: true } });
  const sheet = caster && sheetAsRead('FIFTH_EDITION', caster.data) as { concentration?: { holding?: unknown } | null };
  const form = formOf(sheet);
  if (!form) return null;
  const held = sheet?.concentration;
  if (held?.holding && concentratesOn({ concentration: { ...held, holding: undefined } }, source)) return null;
  const cast = form.mind === 'own' && data.castEventId ? await readEvent(member.campaignId, data.castEventId) : null;
  if (cast?.actor?.characterId === id && cast.spell && concentratesOn({ concentration: { spell: cast.spell.name, librarySpellId: cast.spell.id } }, source)) {
    // Only the caster's latest cast of it: an older one, from before the form, is not named again.
    const latest = await prisma.combatEvent.findFirst({
      where: { campaignId: member.campaignId, AND: [{ data: { path: ['actor', 'characterId'], equals: id } }, { data: { path: ['spell', 'name'], equals: cast.spell.name } }] },
      orderBy: { createdAt: 'desc' }, select: { id: true },
    });
    if (latest?.id === data.castEventId) return null;
  }
  return castInFormRefusal(member.campaignId, { name: source.name }, sheet, form.mind, false);
}

/** The druid's Beast Spells: 18th level in the class, or the feature on the sheet's list. */
function hasBeastSpells(sheet: unknown): boolean {
  if (sheetClassLevel(sheet, 'druid') >= 18 && !replacedFeatures(sheet).has('druid:beast spells')) return true;
  const list = (sheet as { featuresAndTraits?: unknown } | null)?.featuresAndTraits;
  return Array.isArray(list) && list.some((e) => {
    const name = typeof e === 'string' ? e : e && typeof e === 'object' ? (e as { name?: unknown }).name : null;
    return typeof name === 'string' && name.trim().toLowerCase() === 'beast spells';
  });
}

/** A spell's components as letters ("V, S, M (a seed)" gives V, S, M), or null where the text names none. */
function componentsOf(text: string | null | undefined): Set<string> | null {
  if (!text) return null;
  const letters = text.replace(/\([^)]*\)/g, '').split(/[\s,]+/).map((t) => t.trim().toUpperCase()).filter(Boolean);
  return letters.length > 0 && letters.every((l) => l === 'V' || l === 'S' || l === 'M') ? new Set(letters) : null;
}

/** Every die at its highest (Overchannel): the dice parser's random at its top. */
const AT_MOST = () => 1 - Number.EPSILON;

// ── Seams for work not in dev yet ──

/**
 * Seam: the GM's mark that a creature makes death saves at 0 hit points (a named foe kept alive). No such mark exists
 * on tokens or creatures yet, so every creature is a monster (killed at 0).
 */
export function makesDeathSaves(_token: Token): boolean {
  return false;
}

// ── Reading the table ──

const MAP_SELECT = {
  id: true, campaignId: true, tokens: true, ...FOG_SELECT, feetPerSquare: true, wallSegments: true,
  campaign: { select: { gameSystem: true, currentMapId: true, playersSeeDefenses: true, playersSeeTargetNumbers: true, automation: true, rules: true } },
} as const satisfies Prisma.MapSelect;
type TableMap = Prisma.MapGetPayload<{ select: typeof MAP_SELECT }>;

/** The map and its tokens; one the painted fog keeps from every player reads as hidden (services/fogCover.ts asHidden). `stood`: a creature that has just left, taken where it stood then. */
export async function tableMap(campaignId: string, mapId: string, stood?: { tokenId: string } & Stood): Promise<{ map: TableMap; tokens: Token[] } | null> {
  const map = await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: MAP_SELECT });
  if (!map) return null;
  const tokens = readTokens(map.tokens).map((t) => (t.id === stood?.tokenId ? { ...t, position: { x: stood.x, y: stood.y }, ...(stood.elevation !== undefined && { elevation: stood.elevation }) } : t));
  return { map, tokens: await asHidden(campaignId, map, tokens) };
}

/** A token as the event names it: its public name, and its own for GMs where that differs. */
export function creatureOf(token: Token, mapId: string): CombatCreature {
  const name = tokenPublicName(token);
  return {
    tokenId: token.id, mapId, ...(token.characterId && { characterId: token.characterId }), name,
    ...(name !== token.name && token.name.trim() !== '' && { realName: token.name }),
  };
}

/** A token's sheet (5E, this campaign) and the table's effects on it; null for a creature without one. */
export async function sheetOf(campaignId: string, token: Pick<Token, 'characterId'>, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<{ id: string; userId: string; npc: boolean | null; data: unknown } | null> {
  if (!token.characterId) return null;
  const c = await db.character.findFirst({ where: { id: token.characterId, campaignId }, select: { id: true, userId: true, npc: true, gameSystem: true, data: true } });
  return c && c.gameSystem === 'FIFTH_EDITION' ? { id: c.id, userId: c.userId, npc: c.npc, data: sheetAsRead(c.gameSystem, c.data) } : null;
}

const heldOn = (campaignId: string, token: Token) => heldEffectsOn(prisma, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id });

/**
 * Whether Evasion counts on a creature's save (SRD 5.1): a Dexterity save of a rogue or monk of level 7, or of a creature
 * with a feature or trait of that name. A form that replaces the mind (Polymorph) has its own creature's traits only.
 */
export async function evadesSave(campaignId: string, token: Token, ability: AbilityKey | null): Promise<boolean> {
  if (ability !== 'dex') return false;
  if (await evadesItself(campaignId, token)) return true;
  // A rider's feature spares its mount (model.ts KNACKS `mountEvades`).
  for (const { token: rider } of (await placedTokens(campaignId)).filter((p) => p.token.mountedOn === token.id)) {
    if (hasKnack(await attackerModifiers(campaignId, rider), 'mountEvades')) return true;
  }
  return false;
}
async function evadesItself(campaignId: string, token: Token): Promise<boolean> {
  const named = (list: unknown) => Array.isArray(list) && list.some((f) => typeof f?.name === 'string' && f.name.trim().toLowerCase() === 'evasion');
  const sheet = await sheetOf(campaignId, token);
  if (!sheet) return named((token.statBlock as { traits?: unknown } | null | undefined)?.traits);
  const form = formOf(sheet.data);
  if (form && named(((await formCreatureOf(sheet.data))?.statBlock as { traits?: unknown } | null | undefined)?.traits)) return true;
  if (form && form.mind !== 'own') return false;
  const replaced = replacedFeatures(sheet.data);
  return ['rogue', 'monk'].some((name) => sheetClassLevel(sheet.data, name) >= 7 && !replaced.has(`${name}:evasion`)) || named(collectSheetFeatures(sheet.data));
}

/**
 * A target's Armor Class: its sheet's, else its stat block's, each with the table's effects on it; null where neither
 * gives one. A sheet in a form has the form's, with the table's effects and what of the sheet still counts
 * (formSheetModifiers) as bonuses on a stat block: the sheet's armor, shield and items do not (null where the form's
 * creature is gone from the library: the GM's call). An object with a substance has its own, else the substance's.
 */
export async function armorClassOf(campaignId: string, token: Token): Promise<number | null> {
  const object = objectOf(token);
  if (object) return object.ac ?? objectArmorClass(object.substance);
  const held = (await heldOn(campaignId, token)).map((h) => h.effect);
  const sheet = await sheetOf(campaignId, token);
  if (sheet && formOf(sheet.data)) return (await formViewOf(sheet.data, held))?.ac ?? null;
  if (sheet) return fifthEditionArmorClass(sheet.data, collectModifiers({ sheet: sheet.data, applied: held })).value ?? null;
  return npcStatValue(token.statBlock, 'ac', collectModifiers({ applied: held }))?.value ?? null;
}

/**
 * A target's hit points now: its sheet's, by the maximum in force and no higher than it, as the change itself counts them
 * (sheetHp.ts withinMaximum), with the form it is in (formHpOf); else its token's.
 */
export async function hitPointsOf(campaignId: string, token: Pick<Token, 'characterId' | 'hp' | 'turned'>, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<{ hp: HitPoints; form: FormHitPoints | null } | null> {
  const sheet = await sheetOf(campaignId, token, db);
  if (sheet) {
    const bonus = (await hpMaxBonuses(db, campaignId, [{ id: sheet.id, gameSystem: 'FIFTH_EDITION', data: sheet.data }])).get(sheet.id)?.all ?? 0;
    const hp = extractCharacterHp('FIFTH_EDITION', readJsonObject(withinMaximum(sheet.data, bonus) as Prisma.JsonValue));
    return hp ? { hp: { current: hp.current, max: effectiveMaxHitPoints(hp.max, bonus), temp: hp.temp }, form: formHpOf(sheet.data) } : null;
  }
  const { hp, turned } = token;
  // A creature a spell turned into another: its own hit points under the form's, as a sheet's.
  if (hp && turned?.was.hp) return { hp: { ...turned.was.hp, temp: hp.temp }, form: { current: hp.current, maximum: hp.max } };
  return hp ? { hp, form: null } : null;
}

/** Whose rules hold at 0 hit points: a PC sheet (Character.npc false; unmarked, null: its owner a PLAYER member), or a creature the GM marked; any other is a monster. */
export async function zeroRuleOf(campaignId: string, token: Token, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<ZeroRule> {
  if (makesDeathSaves(token)) return 'character';
  const sheet = await sheetOf(campaignId, token, db);
  if (!sheet) return 'monster';
  return (await characterSheets(campaignId, [sheet], db)).has(sheet.id) ? 'character' : 'monster';
}

/**
 * What a hit comes to on a target: its defenses and the table's effects on it, unless the campaign keeps effects by hand.
 * `attacker`: the attacker's modifiers, one of which may ignore a resistance (res.ts defensesAgainst).
 * A sheet's, in a form or not, are transform.ts sheetHitAfterDefenses. `ofHit`: what it has against this hit alone (markedFoes.ts).
 */
export async function defend(campaignId: string, token: Token, parts: HitPart[], traits: HitTraits, acts: boolean, attacker: readonly SourcedModifier[], ofHit: readonly HeldEffect[] = []): Promise<{ amount: number; parts: PartDefense[]; unread: string[]; secret: boolean }> {
  const held = [...await heldOn(campaignId, token), ...ofHit];
  const water = await immersedNow(campaignId, { tokenId: token.id }, parts.map((p) => p.type));
  const sheet = await sheetOf(campaignId, token);
  const defended = sheet
    ? await sheetHitAfterDefenses(sheet.data, [...held.map((h) => h.effect), ...water], parts, traits, attacker)
    : defendedNpcHit(token.statBlock, [...held.map((h) => h.effect), ...water, ...formDefenses(formOfToken(token))], parts, traits, { attacker, conditions: token.conditions });
  // An object with a substance: its immunities and damage threshold after the rest, for the GM to read alone (as handlers/damage.ts).
  const object = objectOf(token);
  const hit = object ? { ...defended, ...objectHit(defended.parts, object.damageThreshold) } : defended;
  // A GM-only effect among the sources is never told to the table (handlers/damage.ts does the same).
  const hidden = secretSources(held, token.hiddenConditions);
  const secret = hit.amount !== defended.amount || hit.parts.some((p) => [...p.sources, ...(p.bypassed?.sources ?? [])].some((n) => hidden.has(n)));
  const raw = parts.reduce((sum, p) => sum + p.amount, 0);
  return { amount: acts ? hit.amount : raw, parts: hit.parts, unread: hit.unread, secret };
}

// ── Storing and sending ──

/** An event still to be answered or read on; null too where it was closed unanswered: nothing of it lands any more. */
export async function readEvent(campaignId: string, id: string): Promise<CombatEvent | null> {
  const row = await prisma.combatEvent.findFirst({ where: { id, campaignId, unansweredAt: null }, select: { data: true } });
  const parsed = row ? CombatEventSchema.safeParse(row.data) : null;
  return parsed?.success ? parsed.data : null;
}

export async function storeEvent(campaignId: string, event: CombatEvent, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<void> {
  const data = toJson(event);
  await db.combatEvent.upsert({
    where: { id: event.id },
    create: { id: event.id, campaignId, groupId: event.groupId, secret: event.secret, data },
    update: { data },
  });
}

/**
 * What landed, written into the stored event last in the transaction that changes the hit points or creates the rows
 * (the `within` of handlers/characters.ts, handlers/damage.ts and services/effects.ts): both stand or neither does, so
 * nothing lands twice however often the event is applied. Throws, and so takes the change back, where the event is no
 * longer `resolved`; `change` throws where its part has landed already.
 */
export async function landed(tx: Prisma.TransactionClient, eventId: string, change: (stored: CombatEvent) => void | Promise<void>): Promise<void> {
  const [row] = await tx.$queryRaw<Array<{ data: unknown }>>`SELECT data FROM "CombatEvent" WHERE id = ${eventId} FOR UPDATE`;
  const stored = row?.data as CombatEvent | undefined;
  if (stored?.stage !== 'resolved') throw new Error('the event is no longer waiting to be applied');
  await change(stored);
  await tx.combatEvent.update({ where: { id: eventId }, data: { data: toJson(stored) } });
}

/** One step of applying an event; `event` is then as the row says, whether or not the step threw: a send that fails after the write takes nothing back. True where it threw. */
export async function step(campaignId: string, event: CombatEvent, what: string, run: () => Promise<unknown>): Promise<boolean> {
  let threw = false;
  try {
    await run();
  } catch (err) {
    threw = true;
    logger.warn(`combat event ${what} failed`, { err, campaignId, eventId: event.id });
  }
  const { data } = await prisma.combatEvent.findUniqueOrThrow({ where: { id: event.id }, select: { data: true } });
  Object.assign(event, data as unknown as CombatEvent);
  return threw;
}

type Member = { userId?: string; role?: string };

/** Who looks, for each member socket of the campaign: what the map sends them and whose hit points they may read. */
export async function viewersFor(campaignId: string, event: CombatEvent, members: ReadonlyArray<Member>): Promise<(m: Member) => CombatViewer> {
  return (await viewersForEvents(campaignId, [event], members))(event);
}

/**
 * viewersFor for several events at once (a reload's re-send): each map, what the map sends each member, and the sheets'
 * rules are read once for all of them, not once per event. Each rule answers per sheet, so reading them for the union
 * of the events' sheets judges each event as viewersFor alone would.
 */
async function viewersForEvents(campaignId: string, events: readonly CombatEvent[], members: ReadonlyArray<Member>): Promise<(event: CombatEvent) => (m: Member) => CombatViewer> {
  const mapOf = (event: CombatEvent) => (event.actor ?? event.targets[0]?.creature)?.mapId;
  const mapIds = [...new Set(events.flatMap((e) => mapOf(e) ?? []))];
  const maps = mapIds.length === 0 ? [] : await prisma.map.findMany({ where: { id: { in: mapIds }, campaignId }, select: MAP_SELECT });
  const tables = new Map(maps.map((map) => [map.id, { map, tokens: readTokens(map.tokens) }]));
  const players = new Map(members.flatMap((m) => (m.userId && m.role !== 'GM' ? [[m.userId, m.role ?? 'SPECTATOR'] as const] : [])));
  const seen: Map<string, Seen> = await seenBy(campaignId, [...players].map(([userId, role]) => ({ userId, role })));
  const sheets = (await prisma.character.findMany({
    where: { campaignId, id: { in: [...new Set(events.flatMap(eventSheetIds))] } },
    select: { id: true, userId: true, data: true },
  }));
  // One rule for a sheet (services/sheetHp.ts, L2/L3): its hit points, and whether it is read whole (an NPC sheet's save roll names its bonus).
  const sheetRule = await sheetReadRule(campaignId, sheets, [...players].map(([userId, role]) => ({ userId, role })));
  const namesSheetOf = await sheetIdsSentTo(campaignId, members, events.flatMap(eventSheetIds));
  return (event) => {
    const mapId = mapOf(event);
    const table = mapId ? tables.get(mapId) ?? null : null;
    const raw = new Map((table?.tokens ?? []).map((t) => [t.id, t]));
    const flags = table?.map.campaign;
    const actorToken = event.actor ? raw.get(event.actor.tokenId) : undefined;
    const typeOf = (tokenId: string) => {
      const token = raw.get(tokenId);
      const sheet = token?.characterId ? sheets.find((s) => s.id === token.characterId) : undefined;
      return token ? knownTypeOf(token, !!sheet && sheetRule.whole({}, sheet), sheet?.data) : null;
    };
    return (m) => {
      if (m.role === 'GM') return { isGm: true, seen: null, controlsActor: true, readsHp: () => true, seesDown: () => true, readsSave: () => true, readByAll: () => true, seeTargetNumbers: true, seeDefenses: true, namesSheet: () => true, knowsType: typeOf };
      const mine = m.userId ? seen.get(m.userId) ?? null : null;
      const reader = { userId: m.userId, role: m.role };
      const sheetOfTarget = (tokenId: string) => {
        // Any creature of the event (actor, turn, target, reactor): a player character keeps its name masked (combatEventView.ts maskedFor).
        const reactors = [...(event.reactions ?? []), ...event.targets.flatMap((t) => t.reactions ?? [])].map((r) => r.by);
        const target = [event.actor, event.turn, ...event.targets.map((t) => t.creature), ...reactors].find((c) => c?.tokenId === tokenId) ?? undefined;
        return target?.characterId ? sheets.find((s) => s.id === target.characterId) : undefined;
      };
      return {
        isGm: false,
        userId: m.userId,
        seen: mine,
        controlsActor: m.role === 'PLAYER' && playsToken(m.userId, actorToken),
        readsHp: (tokenId) => {
          const sheet = sheetOfTarget(tokenId);
          return sheet ? sheetRule.hp(reader, sheet) : sentTokenHp(mine ?? undefined, tokenId);
        },
        // As the map sends `down` (utils/tokenMask.ts): read off the token, so one bound to a sheet, which keeps no hit points itself, says nothing.
        seesDown: (tokenId) => {
          const current = (raw.get(tokenId)?.hp as { current?: unknown } | null | undefined)?.current;
          return mine?.tokenIds.has(tokenId) === true && typeof current === 'number' && current <= 0;
        },
        // A sheet's save roll to who reads that sheet whole (rollRowSave makes an NPC sheet's secret); a plain creature's
        // (stat block) to its controller alone, as an NPC sheet's: the others learn the outcome only.
        readsSave: (tokenId) => {
          const sheet = sheetOfTarget(tokenId);
          return sheet ? sheetRule.whole(reader, sheet) : mine?.controlled.has(tokenId) === true;
        },
        readByAll: (tokenId) => {
          const sheet = sheetOfTarget(tokenId);
          return !!sheet && sheetRule.whole({}, sheet);
        },
        seeTargetNumbers: flags?.playersSeeTargetNumbers === true,
        seeDefenses: flags?.playersSeeDefenses === true,
        namesSheet: namesSheetOf(reader),
        turnTold: (turnId) => toldTurnId(getCombatState(campaignId), turnId, (tokenId) => mine?.listed?.has(tokenId) === true),
        knowsType: (tokenId) => {
          const sheet = sheetOfTarget(tokenId);
          return sheet && mine?.tokenIds.has(tokenId) && namesSheetOf(reader)(sheet.id) && sheetRule.whole(reader, sheet) ? typeOf(tokenId) : null;
        },
      };
    };
  };
}

/** Whether a member is sent a target's save roll, live and in the history: they are sent the target, and its roll (`readsSave`). */
const readsSaveOf = (viewer: CombatViewer, tokenId: string) => viewer.seen?.tokenIds.has(tokenId) === true && viewer.readsSave(tokenId);

/**
 * Send `event` to each socket of the campaign as its member may see it, nothing to one it projects to nothing, and keep
 * what each member who is no GM was sent, connected or not (keepTold): the past reads that copy (pastCombatEvents).
 * `restDecided`: it goes on from what was left to the DM (`open`), and who reads it as applied already hears nothing.
 * `was`: the event before a change that some may not know of (services/takeBack.ts): who would read both alike is sent nothing, and keeps the copy they have.
 */
export async function sendCombatEvent(io: Server, campaignId: string, event: CombatEvent, toldAlready = false, restDecided = false, was?: CombatEvent): Promise<void> {
  const members = [...(await prisma.campaignMembership.findMany({ where: { campaignId }, select: { userId: true, role: true } })), PLAIN_PLAYER];
  const viewerOf = await viewersFor(campaignId, event, members);
  const gms = new Set(members.flatMap((m) => (m.role === 'GM' ? [m.userId] : [])));
  // Both by what they see now, so that nothing but the change itself counts.
  const alike = (m: Member) => !!was && m.role !== 'GM' && JSON.stringify(projectCombatEvent(was, viewerOf(m))) === JSON.stringify(projectCombatEvent(event, viewerOf(m)));
  const copies = new Map(members.filter((m) => !alike(m)).map((m) => [m.userId, projectCombatEvent(event, viewerOf(m))]));
  const ended = await outlinesEnded(event.id, [...copies].flatMap(([userId, copy]) => (copy || gms.has(userId) ? [] : [userId])))
    .catch((err) => { logger.warn('combat event: whose outline ended not read', { err, campaignId, eventId: event.id }); return new Map<string, CombatEventSent>(); });
  // A copy that could not be kept is no reason to tell the table nothing.
  await keepTold(event.id, [...copies, ...ended].filter(([userId]) => !gms.has(userId)))
    .catch((err) => logger.warn('combat event: what was told not kept', { err, campaignId, eventId: event.id }));
  if (!was) await noteOutcome(io, campaignId, event, copies);
  const again = new Set(restDecided ? members.flatMap((m) => (restTold(event, viewerOf(m)) ? [m.userId] : [])) : []);
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    const { userId = '', role } = s as unknown as AuthenticatedFields;
    const sent = copies.get(userId) ?? ended.get(userId);
    // A GM made a player since the memberships were read is not sent the GM's copy. Sent again to a player, an event told already
    // (`toldAtOnce`) would say that somebody could have answered it: only a reaction they are told of is news.
    if (again.has(userId)) continue;
    if (sent && (role === 'GM' || (!gms.has(userId) && (!toldAlready || sent.reactions)))) s.emit('combat.event', sent);
  }
}

/**
 * Of these members, who are sent nothing of the event now, those whose last copy still shows its area: that same copy without
 * it, by user id. It ends the outline on their map and tells nothing but that; who was never shown one hears nothing.
 */
async function outlinesEnded(eventId: string, userIds: readonly string[]): Promise<Map<string, CombatEventSent>> {
  const rows = await prisma.$queryRaw<Array<{ userId: string; copy: CombatEventSent }>>`
    SELECT key AS "userId", value - 'area' AS copy FROM "CombatEvent", jsonb_each("told") WHERE id = ${eventId} AND key = ANY(${userIds}) AND value -> 'area' IS NOT NULL`;
  return new Map(rows.map(({ userId, copy }) => [userId, copy]));
}

/**
 * The moment a save's area goes off (`combat.area`, CombatAreaMoment), before it asks anybody. Judged as an event over nobody, so that one over
 * only creatures a member is not sent looks to them as an empty one; who is not sent the caster has it with the event alone, if at all.
 */
async function sendShape(io: Server, campaignId: string, event: CombatEvent): Promise<void> {
  if (!event.area) return;
  await bestEffort('combat.area', async () => {
    const members = await prisma.campaignMembership.findMany({ where: { campaignId }, select: { userId: true, role: true } });
    const viewerOf = await viewersFor(campaignId, event, members);
    const copies = new Map(members.map((m) => [m.userId, projectCombatEvent({ ...event, targets: [] }, viewerOf(m)) ?? projectCombatEvent(event, viewerOf(m))]));
    const gms = new Set(members.flatMap((m) => (m.role === 'GM' ? [m.userId] : [])));
    for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
      const { userId = '', role } = s as unknown as AuthenticatedFields;
      const { area, spell, feature, secret } = copies.get(userId) ?? {};
      if (!area || (role !== 'GM' && gms.has(userId))) continue;
      const moment: CombatAreaMoment = {
        eventId: event.id, area, ...(spell && { spell }), ...(feature && { feature: { name: feature.name } }), secret: secret === true,
        ...(role === 'GM' && event.actor && { actorTokenId: event.actor.tokenId }),
      };
      s.emit('combat.area', moment);
    }
  });
}

/** The cast of this event was taken back (turnEconomy.ts giveBack): its area leaves the maps, what it did stands. */
export async function dropShape(io: Server, campaignId: string, tokenId: string, eventId: string): Promise<void> {
  await oneAtATime(eventId, async () => {
    const event = await readEvent(campaignId, eventId);
    if (!event?.area || event.actor?.tokenId !== tokenId) return;
    delete event.area;
    await storeEvent(campaignId, event);
    if (event.stage !== 'applied') await sendCombatEvent(io, campaignId, event, false, true);
  });
}

/**
 * Write what these members were just sent into the event's row (CombatEvent.told). The last copy counts; "nothing" is
 * kept for who was never sent any, and never takes an earlier copy back. Raw, so `updatedAt`, which decides what outlives
 * "Clear history", stays the time of the event's own last change.
 */
async function keepTold(eventId: string, sent: ReadonlyArray<readonly [userId: string, copy: CombatEventSent | null]>): Promise<void> {
  const json = (list: typeof sent) => JSON.stringify(Object.fromEntries(list));
  const nothing = json(sent.filter(([, copy]) => !copy));
  const copies = json(sent.filter(([, copy]) => copy));
  await prisma.$executeRaw`UPDATE "CombatEvent" SET "told" = ${nothing}::jsonb || COALESCE("told", '{}'::jsonb) || ${copies}::jsonb WHERE id = ${eventId}`;
}

/**
 * What this member (no GM) was last sent of these events, by event id: null for nothing. An event from before that was
 * kept has no entry. Only their own copy is read. One that waited for an answer when they were last sent it, and waits no
 * more (`events`, as stored), says so no longer.
 */
async function toldOf(campaignId: string, userId: string, events: ReadonlyMap<string, CombatEvent>): Promise<Map<string, CombatEventSent | null>> {
  if (events.size === 0) return new Map();
  const rows = await prisma.$queryRaw<Array<{ id: string; copy: CombatEventSent | null }>>`
    SELECT id, COALESCE("told" -> ${userId}, "told" -> ${PLAIN_PLAYER.userId}) AS copy FROM "CombatEvent"
    WHERE "campaignId" = ${campaignId} AND id = ANY(${[...events.keys()]}) AND "told" IS NOT NULL`;
  return new Map(rows.map(({ id, copy }) => {
    const event = events.get(id)!;
    if (copy && !event.awaitsDamage) { delete copy.awaitsDamage; delete copy.damageQuestion; }
    if (copy && !(event.area && shapeStands(event))) delete copy.area;
    if (copy && !event.awaitsForm) delete copy.awaitsForm;
    if (copy && !event.targets.some((t) => t.pending)) for (const target of copy.targets) delete target.pending;
    return [id, copy];
  }));
}

/** Who reads a target's save roll, and whether all of them are sent the event's actor: its label names the spell only then. */
type SaveAudience = CombatRoll['audience'] & { actorTold: boolean };

/**
 * The audience of the event's own rolls (the attack, the damage): who is sent the event. Of a target's save: who is
 * sent the event (a secret one: the actor's controller) and that target's roll (readsSaveOf), its controller included. Worked out from the event before it is resolved, so a roll never reaches
 * someone the finished event would not.
 */
async function audiences(campaignId: string, event: CombatEvent): Promise<{ event: CombatRoll['audience']; target: (tokenId: string) => SaveAudience }> {
  const members = (await prisma.campaignMembership.findMany({ where: { campaignId }, select: { userId: true, role: true } }));
  const viewerOf = await viewersFor(campaignId, event, members);
  const gets = new Set(members.filter((m) => projectCombatEvent(event, viewerOf(m)) !== null).map((m) => m.userId));
  // Who is sent a creature by name, read off the same sight, so a roll does not read it again (services/dice.ts namedToOf).
  const players = members.filter((m) => m.role !== 'GM');
  // A token whose name is hidden is named to its controller alone, though the others are sent it: the event ties the roll to it.
  const namedTo = (tokenId: string) => {
    const list = players.filter((m) => { const { seen } = viewerOf(m); return seen?.tokenIds.has(tokenId) === true && !nameKept(seen, tokenId); }).map((m) => m.userId);
    return { list, all: list.length === players.length };
  };
  return {
    event: Object.assign((userId: string | undefined, role: string | undefined) => role === 'GM' || (!!userId && gets.has(userId)), { namedTo }),
    target: (tokenId) => {
      const reads = (userId: string | undefined, role: string | undefined) => role === 'GM' || (!!userId && gets.has(userId) && readsSaveOf(viewerOf({ userId, role }), tokenId));
      const actorTold = !event.actor || players.every((m) => !reads(m.userId, m.role) || viewerOf(m).controlsActor || viewerOf(m).seen?.tokenIds.has(event.actor!.tokenId) === true);
      return Object.assign(reads, { namedTo, actorTold });
    },
  };
}

// One change at a time per event: two saves answered together must not overwrite each other.
const busy = new Map<string, Promise<unknown>>();
export async function oneAtATime<T>(id: string, work: () => Promise<T>): Promise<T> {
  const before = busy.get(id) ?? Promise.resolve();
  const run = before.then(work, work);
  const settled = run.catch(() => undefined);
  busy.set(id, settled);
  try {
    return await run;
  } finally {
    if (busy.get(id) === settled) busy.delete(id);
  }
}

// ── A request ──

interface Asked {
  member: CombatMember;
  table: { map: TableMap; tokens: Token[] };
  actor: Token | null;
  /** What the asker is sent of the map and drawn (effects.ts seenBy); null for a GM. */
  seen: Seen | null;
  /** Words that tell who the actor is (its weapon, its spell and the options it is cast with): its rolls take them out where they take out the actor's name (dice.ts alsoNames). */
  alsoNames?: string[];
}

/** What an event's own roll needs of who asks: a waiting hit's damage is rolled long after its request was checked. */
type EventRoller = Omit<Asked, 'seen'>;
/** What of a cast's options touches its dice. */
type CastDice = Partial<Pick<Casting, 'empowered' | 'overchannel'>>;

/**
 * Check who asks: the map they may read, an actor they control (the GM any), targets drawn for them: sent, and not under the
 * manual fog (the GM any, and anyone their own). A target the server named to them on a reaction's card stays one, though it
 * walked into the fog: `offered` for the card's own attack, and the mover of an opportunity attack still to make.
 */
async function checkAsker(member: CombatMember, request: CombatRequest, offered = false): Promise<CombatOutcomeOf<Asked & { named: Token[] }>> {
  // The attack a reaction's card gave against one that left: it comes "right before the creature leaves your reach" (SRD 5.1), so everything is judged where it stood then.
  const chance = request.actorTokenId === null ? null : opportunityOf(member.campaignId, request.actorTokenId);
  const table = await tableMap(member.campaignId, request.mapId, chance?.from && { tokenId: chance.moverId, ...chance.from });
  if (!table || !canReadMap(member.role, table.map.id, table.map.campaign.currentMapId)) return refuse('Map not found');
  const gm = member.role === 'GM';
  if (!gm && member.role !== 'PLAYER') return refuse('Only a player or the DM can act in a fight');
  const me = [{ userId: member.userId, role: member.role ?? 'PLAYER' }];
  const [mine, without] = gm ? [null, null] : (await Promise.all([seenBy(member.campaignId, me), seenBy(member.campaignId, me, NO_COVER)])).map((all) => all.get(member.userId) ?? null);
  // An id the asker is not sent reads as no token at all, so the answer cannot tell them something is there.
  // What a card named to them stays named, though the painted fog has it since: its own attack, and the one that left.
  // So does one that left into the dark or behind a wall with that step: the card was given where the reactor saw it. One the DM hid since does not.
  const stepped = !!chance?.from && table.tokens.some((t) => t.id === chance.moverId && t.visible !== false && (t.layer ?? 'token') !== 'spirit');
  const named = (id: string) => gm || mine?.sent.has(id) === true || (offered && without?.sent.has(id) === true) || (id === chance?.moverId && (stepped || without?.sent.has(id) === true));
  const find = (id: string) => table.tokens.find((t) => t.id === id && named(id));
  const actorId = request.actorTokenId;
  if (actorId === null && !gm) return refuse('Only the DM rolls a save with no creature behind it');
  const actor = actorId === null ? null : find(actorId) ?? null;
  if (actorId !== null && !actor) return refuse(NOT_FOUND);
  if (actor && !canControlToken(member.role, actor, member.userId)) return refuse('Only the creature\'s player or the DM can act with it');
  if (!gm && request.kind === 'save' && (request.dc !== undefined || request.onSuccess !== undefined)) return refuse('Only the DM sets a DC or what a passed save does');
  if (!gm && request.kind === 'effect') {
    const row = await spellRowOf(member.campaignId, request.spell);
    if (row?.saveAbility || row?.attackType) return refuse(`${request.spell.name} asks for ${row.saveAbility ? 'a saving throw' : 'an attack'} first`);
  }
  const ids = request.kind === 'attack' ? [request.targetTokenId] : request.targetTokenIds;
  const found = ids.map(find);
  if (found.some((t) => !t)) return refuse(NOT_FOUND);
  const left = chance && ids.includes(chance.moverId) && (stepped || without?.tokenIds.has(chance.moverId)) ? [chance.moverId] : [];
  const seen = mine && { ...mine, tokenIds: new Set([...mine.tokenIds, ...left]), sent: new Set([...mine.sent, ...left]) };
  return { ok: true, member, table, actor, named: found as Token[], seen };
}

/** The fight's round and whose turn it is, where the event's map has the fight's current token. */
function turnOf(campaignId: string, tokens: readonly Token[], mapId: string): { round: number | null; turn: CombatCreature | null } {
  const state = getCombatState(campaignId);
  if (!state.active) return { round: null, turn: null };
  const entry = state.combatants.find((c) => c.tokenId === state.currentTokenId);
  const token = entry && entry.mapId === mapId ? tokens.find((t) => t.id === entry.tokenId) : undefined;
  return { round: state.round, turn: token ? creatureOf(token, mapId) : null };
}

/** Roll an event's own dice (its attack, its damage) as the asker, stored with it and sent to its audience; `reroll` before the cast's own (Empowered Spell). */
async function rollFor(io: Server, asked: EventRoller, eventId: string, audience: CombatRoll['audience'], data: Record<string, unknown>, cast?: CastDice | null, reroll?: CombatRoll['reroll'], more?: Pick<CombatRoll, 'spellOf' | 'twice' | 'given'>) {
  // Named as a roll from the sheet or token is (dice.roll): services/dice.ts sends a sheet's name only to who reads it whole, the token's to the rest.
  const sheetName = asked.actor?.characterId
    ? (await prisma.character.findFirst({ where: { id: asked.actor.characterId, campaignId: asked.member.campaignId }, select: { name: true } }))?.name
    : undefined;
  const empowered = cast?.empowered ? empoweredReroll(cast.empowered) : undefined;
  const rerolls = eitherReroll(reroll, empowered);
  const rolled = await rollForMember(io, { campaignId: asked.member.campaignId, userId: asked.member.userId, role: asked.member.role }, {
    ...data,
    ...(asked.actor && { tokenId: asked.actor.id, mapId: asked.table.map.id, characterName: sheetName ?? tokenDisplayName(asked.actor) }),
    ...(asked.actor?.characterId && asked.member.role !== 'GM' && { characterId: asked.actor.characterId }),
  }, undefined, cast?.overchannel ? AT_MOST : undefined, { combatEventId: eventId, audience, ...(rerolls && { reroll: rerolls }), ...more, ...(asked.alsoNames && { alsoNames: asked.alsoNames }) });
  return rolled.ok ? rolled.roll : null;
}

/**
 * The damage the request names, rolled once for every target (doubled dice on a critical hit, `extra` more of the
 * first die: critDiceOf), by type.
 */
async function rollDamage(io: Server, asked: EventRoller, eventId: string, audience: CombatRoll['audience'], damage: NonNullable<ReturnType<typeof damageOf>> & { typed?: true }, name: string, critical: boolean, secret: boolean, traits: HitTraits, extra = 0, cast?: CastDice | null, reroll?: CombatRoll['reroll'], again?: string) {
  const twice = (e: string, more = 0) => (critical ? critExpression(e, more) : e);
  const roll = await rollFor(io, asked, eventId, audience, {
    expression: twice(damage.expression, extra), kind: 'damage', purpose: `${name} damage${critical ? ' (Critical)' : ''}${cast?.overchannel ? ` (${OVERCHANNEL}: most damage)` : ''}${damage.typed ? ' (typed)' : ''}`, label: name,
    // The extra dice are the weapon's, so on its part (the first) only, as attacks.ts attackDamage puts them.
    ...(damage.parts && { damageParts: damage.parts.map((p, i) => ({ ...p, expression: twice(p.expression, i === 0 ? extra : 0) })) }),
    ...(damage.terms && { terms: damage.terms.map((t) => (t.dice ? { ...t, dice: twice(t.dice) } : t)) }),
    // No `weapon` for the dice service: it would reroll every die of the roll, a rider's too (gripReroll keeps to the weapon's).
    ...(secret && { secret: true }),
  }, cast, reroll, { ...(traits.spell && asked.actor && { spellOf: await attackerModifiers(asked.member.campaignId, asked.actor) }), ...(again && { twice: again }) });
  if (!roll) return null;
  const parts = damageByType({ result: roll.result, kind: 'damage', breakdown: roll.breakdown }) ?? [{ amount: roll.result, type: null }];
  // Damage is never below 0 ("1d4-5"), as a stored event reads it back.
  return { rollId: roll.id, parts: parts.map((p) => ({ amount: Math.max(0, p.amount), type: p.type ?? null })), total: Math.max(0, roll.result), traits };
}

/** The modifiers of the event's actor, for what they do to its target's defenses. */
const attackerOf = async (campaignId: string, event: CombatEvent, tokens?: readonly Token[]): Promise<SourcedModifier[]> =>
  (event.actor ? attackerModifiers(campaignId, (tokens ?? await eventTokens(campaignId, event)).find((t) => t.id === event.actor!.tokenId)) : []);

/** Fill a target's damage and what 0 hit points does to it, from its outcome. */
async function damageTarget(campaignId: string, event: CombatEvent, token: Token, target: CombatTarget, rolled: HitPart[], onSuccess: 'half' | 'none' | 'full', traits: HitTraits, acts: boolean, knockOut: boolean, evasion = false): Promise<void> {
  const taken = damageForOutcome(rolled, target.outcome ?? null, onSuccess, evasion);
  if (!taken) return;
  const attacker = await attackerOf(campaignId, event);
  const ofHit = event.against?.kind === 'ac' && event.actor ? await wardedByMark(campaignId, await eventTokens(campaignId, event), event.actor.tokenId, token) : [];
  const marks = acts && event.against?.kind === 'ac' ? await doubledByMark(campaignId, token) : [];
  if (marks.length > 0) target.marks = marks.map((m) => m.id);
  else delete target.marks;
  ofHit.push(...marks.map((m) => m.held));
  let hit = await defend(campaignId, token, taken.parts, traits, acts, attacker, ofHit);
  const oiled = acts && await withOil(campaignId, target, token, taken.parts, hit);
  if (oiled) hit = await defend(campaignId, token, oiled, traits, acts, attacker, ofHit);
  if (acts) hit = spared(event, token, hit, event.flask ? (await sheetOf(campaignId, token))?.data : undefined);
  // Each dart met the defenses on its own.
  const { darts = 1 } = target;
  if (darts > 1) hit = { ...hit, amount: hit.amount * darts, parts: hit.parts.map((p) => ({ ...p, amount: p.amount * darts, from: p.from * darts })) };
  target.damage = {
    amount: hit.amount, applied: false, ...(taken.half && { half: true }),
    defenses: acts ? defenseLevels(hit.parts) : [], parts: hit.parts,
    ...(hit.unread.length > 0 && { unread: hit.unread }), ...(hit.secret && { secret: true }),
  };
  // An object is neither down nor killed.
  const zero = objectOf(token) ? null : zeroOf(await hitPointsOf(campaignId, token), hit.amount, await zeroRuleOf(campaignId, token), knockOut);
  if (zero) target.consequences = [...(target.consequences ?? []), { kind: zero, status: 'proposed' }];
}

/** What `amount` of damage does at 0 hit points, from the hit points `now`. */
function zeroOf(now: Awaited<ReturnType<typeof hitPointsOf>>, amount: number, rule: ZeroRule, knockOut: boolean): 'down' | 'killed' | null {
  // In a form, only what passes temporary hit points and the form's 0 meets the own hit points (handlers/characters.ts applyHpDelta).
  const own = now?.form ? formDamage(now.form, Math.max(0, amount - now.hp.temp)).through : amount;
  return zeroConsequence(now && (now.form ? { ...now.hp, temp: 0 } : now.hp), own, rule, knockOut);
}

const isZero = (c: CombatConsequence) => c.kind === 'down' || c.kind === 'killed';
/** What goes on a target as an effect row: the event's spell's, or a follow-up's (services/hitFollowUps.ts). */
const putsOn = (c: CombatConsequence) => c.kind === 'condition' || c.kind === 'effect';
const ofSpell = (c: CombatConsequence) => putsOn(c) && c.followUp === undefined;

/** `ki`: a Flurry of Blows strike in a fight: it begins a flurry (1 ki) or is the second strike of one (none). */
type RequestAnswer = CombatOutcomeOf<{ eventId: string; groupId: string | null; warning?: string; ki?: boolean; /** An area save that holds no creature the asker is sent: no result comes. */ nobody?: true }>;

const once = answeredOnce<RequestAnswer>();

/** A request with the spell it names as its asker may cast it (services/heldEntries.ts askedSpell). */
export async function requestAsked<T extends CombatRequest>(member: CombatMember, request: T): Promise<T> {
  if (!request.spell) return request;
  const gm = member.role === 'GM';
  const actor = gm || !request.actorTokenId ? undefined : (await tableMap(member.campaignId, request.mapId))?.tokens.find((t) => t.id === request.actorTokenId);
  return { ...request, spell: await askedByToken(member.campaignId, request.spell, gm, actor?.characterId) };
}

/** A request that carries an id is acted on once: again with the same id it is answered as the first was. One refused is asked anew. */
export const requestCombat = (io: Server, member: CombatMember, request: CombatRequest & TurnFields): Promise<RequestAnswer & Repeated> =>
  once(member, request.requestId, async () => resolveRequest(io, member, await requestAsked(member, request)));

/** A request that is itself a reaction already chosen on a card: `pay` spends it, in place of anything of the turn, once nothing else refuses it. */
interface AsReaction { pay: () => Promise<CombatOutcomeOf>; onSuccess: 'half' | 'none'; /** The feature's own DC, in place of the spell save DC. */ dc?: number; /** An attack its target turned on another creature: it is not turned again. */ redirected?: { note?: string }; /** The feature that asks for the save, with what a failure leaves. */ feature?: { name: string; effect?: Effect; move?: number }; /** Who may read its damage (CombatEvent.damageFor). */ damageFor?: string[]; /** A siege weapon's shot (CombatEvent.siege). */ siege?: true }

/**
 * A save that a rule of the table asks for with its own DC (a spray of fire, services/firearms.ts): the asker's own request
 * in every other way, so their role, their event's waiting and their warnings hold. Only the server passes `dc`. Its cost
 * is the caller's: nothing of the turn is claimed here.
 */
export const requestRuleSave = (io: Server, member: CombatMember, request: CombatSaveRequest, dc: number): Promise<RequestAnswer> =>
  resolveRequest(io, member, request, { pay: async () => ({ ok: true }), onSuccess: 'none', dc });

/** A siege weapon's shot, made by who fires it (services/siege.ts, which has checked and counted the step): an attack roll, or a save against the weapon's `dc`. */
export const requestSiegeShot = (io: Server, member: CombatMember, request: CombatAttackRequest | CombatSaveRequest, save?: { dc: number; half: boolean }): Promise<RequestAnswer> =>
  resolveRequest(io, member, request, { pay: async () => ({ ok: true }), onSuccess: save?.half ? 'half' : 'none', ...(save && { dc: save.dc }), siege: true });

/** Whether a request spends a use of a feature: Flurry of Blows, a frenzy, an option of a cast (Metamagic, Overchannel, Sculpt Spells), also one only told. */
function usesFeature(request: CombatRequest & TurnFields): boolean {
  if (request.kind === 'attack' && (request.bonus === 'frenzy' || request.bonus === 'flurry')) return true;
  if (request.kind === 'cast' && request.said?.options?.length) return true;
  return Object.values(request.casting ?? {}).some((option) => (Array.isArray(option) ? option.length > 0 : !!option));
}

/** Resolve an attack or a save request: refused, or the event as stored (the asker's ack carries only its id and group). */
async function resolveRequest(io: Server, member: CombatMember, sent: CombatRequest & TurnFields, asReaction?: AsReaction): Promise<RequestAnswer> {
  let request = sent;
  const checked = await checkAsker(member, request, !!asReaction);
  if (!checked.ok) return checked;
  const { table, actor } = checked;
  // Who only controls the character attacks and casts with it; its feature uses are its owner's and the DM's.
  if (member.role !== 'GM' && actor?.characterId && usesFeature(request)) {
    const barred = await spendRefusal(member, actor.characterId, 'feature uses');
    if (barred) return refuse(barred.error);
  }
  const campaignId = member.campaignId;
  const mapId = table.map.id;
  const mode = attackDamageMode(table.map.campaign.automation);
  // SRD 5.1, Surprise: no action on its first turn, refused as economy.use and contest.start refuse it (services/turnEconomy.ts).
  const fight = getCombatState(campaignId);
  const settings = await campaignSettings(campaignId);
  // A transforming spell is asked for as its text says (rules/transform.ts): one an unwilling creature saves against with that save, "you assume the form" on its caster.
  const turns = request.kind === 'cast' ? null : transformSpell(request.spell?.name);
  if (turns && (request.kind === 'save') !== turns.noEffectAtZero) return refuse(turns.noEffectAtZero ? 'That spell asks its target for a saving throw' : 'That spell asks for no saving throw');
  if (turns?.self && checked.named.some((t) => t.id !== actor?.id)) return refuse('That spell turns its caster alone');
  const surprised = actor && fight.active && !asReaction ? surpriseRefusal(fight.combatants.find((c) => c.tokenId === actor.id), settings.rules, 'act') : null;
  if (surprised) return refuse(surprised);
  // SRD 5.1, Incapacitated: no action; the DM is told in the answer (`warning`), not refused.
  const { refusal, warning } = actor ? await incapacitatedRefusal(campaignId, member.role, actor) : {};
  if (refusal) return refuse(refusal);
  // Nothing reaches from one plane to the other (services/planes.ts). The DM may say it does.
  const apart = checked.named.find((t) => planesApart(actor, t));
  if (apart && settings.automation.effects !== 'manual' && !(member.role === 'GM' && request.anyway === true)) {
    return { ...refuse(`${member.role === 'GM' ? tokenDisplayName(apart) : tokenPublicName(apart)} is on another plane`), ...(member.role === 'GM' && { anyway: true as const }) };
  }
  // SRD 5.1, Controlling a Mount: on its rider's turn no attack and no cast; an opportunity attack or another reaction is none of its turn.
  const led = actor && fight.active && !asReaction && !(request.kind === 'attack' && request.reaction) && !opportunityOf(campaignId, actor.id) ? await ledRefusal(campaignId, mapId, actor.id, request.kind) : null;
  if (led && member.role !== 'GM') return refuse(led);
  // SRD 5.1, Charmed: nothing harmful against the charmer (services/bindingSources.ts). Before the claim, so a refused attack costs nothing.
  const charm = actor ? await againstCharmer(member, actor, mapId, checked.named.map((t) => t.id), request) : {};
  if (charm.refusal) return refuse(charm.refusal);

  // A feature's save: completed from the actor's sheet, and resolved from here on as a spell's is (services/featureSave.ts).
  let ask: FeatureAsk | null = null;
  if (request.kind === 'save' && request.feature && actor) {
    const asked = await askOfFeature(member, request, actor, checked.named, frameOf(table.map, table.map.campaign.gameSystem, table.map.campaign.rules));
    if (!asked.ok) return asked;
    ask = asked.ask;
    request = { ...ask.request };
  }

  if (request.kind === 'darts') {
    const wrong = await dartsProblem(campaignId, request);
    if (wrong) return refuse(wrong);
  }

  let groupId: string | null = null;
  // Whether the group began in this turn of the fight (its round and acting creature): what Wild Shape lets go on.
  let groupThisTurn = false;
  // The cast's first attack, where it may still be countered: this one waits behind it.
  let first: CombatEvent | null = null;
  if (request.kind === 'attack' && request.groupId) {
    // A later ray of one cast: the same actor and spell, and no slot spent again (slots are the cast path's, not wired here).
    const row = await prisma.combatEvent.findFirst({ where: { campaignId, groupId: request.groupId }, orderBy: { createdAt: 'asc' }, select: { data: true } });
    const was = row ? CombatEventSchema.safeParse(row.data) : null;
    if (!was?.success || was.data.actor?.tokenId !== actor?.id || was.data.spell?.name !== request.spell?.name || (isCountered(was.data) && !was.data.announced)) return refuse('That cast is over');
    if (was.data.announced?.at === 'castSpell') first = was.data;
    groupId = request.groupId;
    groupThisTurn = fight.active && was.data.round === fight.round && !!was.data.turn && was.data.turn.tokenId === fight.currentTokenId;
  } else if (request.kind === 'attack' && request.spell) {
    groupId = randomUUID();
  }

  // The targets: those named, then for a save every creature the area hits (the campaign's rule, utils/areaGeometry.ts areaHitFor).
  let targets: Array<{ token: Token; added: boolean }> = (ask?.named ?? checked.named).map((token) => ({ token, added: false }));
  let walled: string | null = null;
  if (request.kind === 'save' && request.area) {
    const a = request.area;
    // Walls stop it as they stop a placed one, a breath's too; not a spell that spreads around corners.
    const spell = request.spell ? await spellRowOf(campaignId, request.spell) : null;
    const { cover, ...plain } = await coveredFrame(prisma, table.map);
    const frame = { ...plain, ...(cover && !goesRoundCorners(request.spell?.name, spell?.description) && { cover }) };
    const { outline } = areaPath({ shape: a.shape, anchorX: a.anchorX, anchorY: a.anchorY, angle: a.angle ?? 0, sizeFt: a.sizeFt, widthFt: a.widthFt ?? null, exact: a.exact ?? false, spellId: request.spell?.id ?? 'asked', ...(actor && { from: tokenCentre(actor, frame) }) }, frame);
    // A creature a player named behind a wall is left out, and the answer says so: it names what they named, and they are sent every wall. The DM's word stands.
    if (outline.cover && member.role !== 'GM') {
      const { cover: _cover, ...open } = outline;
      const behind = targets.filter(({ token }) => areaHitsToken(open, frame, token, 'touch') && !areaHitsToken(outline, frame, token, 'touch'));
      targets = targets.filter((t) => !behind.includes(t));
      if (behind.length > 0) walled = `A wall keeps the area from ${behind.map(({ token }) => tokenPublicName(token)).join(', ')}`;
    }
    const creatures = table.tokens.filter((t) => t.type !== 'object' && (t.layer ?? 'token') === 'token' && t.id !== ask?.notOn);
    for (const token of tokensInArea(creatures, outline, frame, areaHitFor(a, frame))) {
      if (!targets.some((t) => t.token.id === token.id)) targets.push({ token, added: true });
    }
    // A dead creature in the area makes no save and takes no damage; a character at 0 hit points that lives still does.
    const dead = await Promise.all(targets.map(({ token }) => isDead(campaignId, token)));
    targets = targets.filter((_, i) => !dead[i]);
  }
  const actorSheet = actor ? await sheetOf(campaignId, actor) : null;
  // A flask thrown goes by its own numbers from here on (services/thrownFlasks.ts).
  const thrown = request.kind === 'attack' && actor && actorSheet
    ? throwOf(request, actorSheet.data, { actor, target: targets[0].token, map: { ...frameOf(table.map), gridType: table.map.gridType as GridType, tokens: [] }, seen: checked.seen }) : null;
  if (typeof thrown === 'string') return refuse(thrown);
  if (thrown) request = thrown.request;
  // Whoever does not read the sheet (another who controls the token) learns neither rage nor ammunition from the answer.
  const readsSheet = member.role === 'GM' || playsSheet(member.userId, actorSheet);
  // A raging caster is told, never refused. Before the empty area's answer, which must read as any other.
  const raging = request.spell && actorSheet && readsSheet ? rageCastingHint(actorSheet.data, await effectsOn(campaignId, { targetCharacterId: actorSheet.id, targetTokenId: null }, member.role === 'GM')) : null;
  // The answer must not change with creatures the asker is not sent: an empty area is answered as any other, with nothing to resolve.
  const empty = targets.length === 0 && request.kind === 'save';
  // shortcut: an area over more than EFFECT_TARGETS_MAX creatures resolves the first ones only (named first); split the cast if a table ever needs more.
  targets.splice(EFFECT_TARGETS_MAX);

  const secret = request.secret ?? actor?.visible === false;
  // The moment of the hit, in one step with the event's round and turn: a turn that passes while the dice are rolled changes neither.
  const now = getCombatState(campaignId);
  const at: CardMoment = { turnId: now.turnId, turnsBegun: (targets.length > 0 && now.turnsBegun?.[targets[0].token.id]) || 0, ...(now.turnsBegun && { begun: { ...now.turnsBegun } }) };
  const rolled = request.kind === 'attack' || request.kind === 'save';
  const attackKind = request.kind === 'attack' && now.active ? await attackKindOf(campaignId, table, request, actor, targets[0].token, actorSheet?.data) : null;
  const event: CombatEvent = {
    id: randomUUID(),
    // A spell is a cast whether it makes an attack or asks for a save; `against` says which (#392). One with neither keeps its request's word.
    kind: (rolled && request.spell) || request.kind === 'darts' ? 'cast' : request.kind,
    stage: 'rolled',
    groupId,
    actor: actor ? creatureOf(actor, mapId) : null,
    targets: targets.map(({ token, added }, i) => ({ creature: creatureOf(token, mapId), ...(request.kind === 'darts' && { darts: request.darts[i] }), ...(added && { added: true }), ...(asReaction?.redirected?.note && { byTraits: [asReaction.redirected.note] }) })),
    against: rolled ? { kind: 'ac' } : null,
    ...(request.spell && { spell: { id: request.spell.id ?? null, name: request.spell.name, slotLevel: request.spell.slotLevel ?? null, ...(request.kind === 'cast' && request.said?.from && { from: request.said.from }), ...(request.kind === 'cast' && request.castFrom === 'ritual' && { ritual: true as const }) } }),
    ...(request.kind === 'attack' && request.weapon && { weapon: { name: request.weapon.name } }),
    ...(request.kind === 'save' && request.action && { action: { name: request.action.name } }),
    ...(request.kind === 'save' && request.area && { area: { ...request.area, mapId, ...(request.damage?.parts?.[0]?.type && { damageType: request.damage.parts[0].type }) } }),
    ...(ask && { feature: { name: ask.name, ...(ask.effect && { effect: ask.effect }), ...(ask.immunity && { immunity: ask.immunity }), ...(ask.toZero && { toZero: true as const }), ...(ask.move && { move: ask.move }), ...(ask.passed && { passed: ask.passed }), ...(ask.hinders && { hinders: ask.hinders }) } }),
    ...(asReaction?.feature && { feature: asReaction.feature }),
    ...(thrown && { flask: thrown.flask }),
    ...(asReaction?.siege && { siege: true as const }),
    ...(request.kind === 'attack' && isMeleeAttack(request) && { melee: true as const }),
    ...(attackKind && { attackKind }),
    ...(request.kind === 'attack' && actor && now.active && now.currentTokenId === actor.id && ranUp(campaignId, actor, targets[0].token)),
    ...(request.kind === 'attack' && request.bonus && { bonusAttack: request.bonus }),
    ...turnOf(campaignId, table.tokens, mapId),
    ...(actor && now.active && { actorTurnsBegun: now.turnsBegun?.[actor.id] ?? 0 }),
    ...(request.kind === 'attack' && request.breakdown && { breakdown: request.breakdown }),
    secret, ...(asReaction?.redirected && { redirected: true as const }), ...(asReaction?.damageFor && { damageFor: asReaction.damageFor }),
    // The server compares the outcome, but never the dice and what is added with the player's sheet: their event waits for the GM's
    // `combat.apply`, as a zone a player placed does (areaZones.ts, owner 14.12.), unless the campaign trusts them (heldOfPlayer).
    ...(member.role !== 'GM' && { byPlayer: true as const }),
    createdAt: new Date().toISOString(),
  };

  const rayOfThisTurn = groupThisTurn && request.kind === 'attack' && !!request.groupId;
  // An opportunity attack whose card was used: this attack on who set it off is that one, or the spell chosen in its place. A
  // flask thrown is no melee attack, so never that one.
  const chance = actor && fight.active && !asReaction && !thrown ? opportunityOf(campaignId, actor.id) : null;
  const instead = chance?.spell === true && !!request.spell && !(request.kind === 'attack' && request.groupId);
  const misfit = instead ? await insteadProblem(campaignId, chance!.moverId, request) : null;
  if (misfit && member.role !== 'GM') return refuse(misfit);
  // SRD 5.1: Greater Restoration and Remove Curse touch one creature, Twinned Spell two.
  const touched = request.spell && lastingSpellOf(request.spell.name) ? (request.casting?.metamagic?.includes('Twinned Spell') ? 2 : 1) : null;
  if (touched && 'targetTokenIds' in request && request.targetTokenIds.length > touched) return refuse(`${request.spell!.name} names at most ${creatures(touched)}`);
  // Which of two entries it is decides its damage and reach: never guessed.
  if (request.kind === 'attack' && !request.spell && !event.siege && request.weapon && actor && entryUnclear(actorSheet ? (await formCreatureOf(actorSheet.data))?.statBlock : actor.statBlock, request.weapon.name)) {
    return refuse(`The stat block has several different entries "${baseEntryName(request.weapon.name)}". Attack with one by its full name`);
  }
  // A legendary action's attack is its own, whomever it is on.
  const legendary = !!chance && request.kind === 'attack' && !request.spell && entryList(actorSheet ? (await formCreatureOf(actorSheet.data))?.statBlock : actor!.statBlock, request.weapon?.name) === 'legendaryActions';
  const onMover = request.kind === 'attack' && !legendary && chance?.moverId === request.targetTokenId;
  if (request.kind === 'attack' && !request.spell && (request.reaction || onMover)) event.opportunity = true;
  const thrownBy = thrown ? await objectSlot(campaignId, actor!, request.kind === 'attack' && request.bonus ? 'bonus' : undefined) : 'action';
  if (typeof thrownBy === 'object') return refuse(thrownBy.error);
  const claim = asReaction ? null : ask ? slotClaim(member.role, table.map.campaign.gameSystem, settings, ask.slot, request.spend) : thrown ? slotClaim(member.role, table.map.campaign.gameSystem, settings, thrownBy, request.spend) : actor && await turnClaim({ campaignId, role: member.role, gameSystem: table.map.campaign.gameSystem }, request, actor, {
    sheet: actorSheet?.data ?? null, spellRow: () => spellRowOf(campaignId, request.spell!), groupId, rayOfThisTurn, settings, sent: checked.seen?.tokenIds ?? null,
  });
  // The slot goes to every player who is sent the creature: a DM's secret attack or cast marks nothing.
  const unseen = member.role === 'GM' && request.secret === true;
  if (claim && unseen) { claim.cost = null; claim.hooks = []; claim.endsWalk = false; claim.frenzy = false; }
  const cast = await castingOf(campaignId, request, actor, actorSheet?.data ?? null, groupThisTurn || !!claim?.uses);
  if (typeof cast === 'string') return refuse(cast);
  if (cast) {
    event.options = cast.names;
    for (const target of event.targets) {
      const named = cast.passes.get(target.creature.tokenId);
      // Sculpt Spells is for creatures the caster sees; one it does not is left as any other, and nothing says so.
      const by = named === SCULPT_SPELLS && checked.seen && !checked.seen.tokenIds.has(target.creature.tokenId) ? undefined : named;
      if (by && request.kind === 'save') target.passedBy = by;
      else if (cast.heightened === target.creature.tokenId && request.kind === 'save') target.disadvantage = 'Heightened Spell';
    }
  }
  if (request.kind === 'save' && request.spell && actorSheet) {
    const row = await spellRowOf(campaignId, request.spell);
    if (!sculptProblem(actorSheet.data, row?.school)) event.spares = sculptCount(Math.max(request.spell.slotLevel ?? 0, row?.level ?? 0));
  }
  if (request.kind === 'cast' && request.said?.options?.length) event.options = [...new Set([...event.options ?? [], ...request.said.options])];
  // A new cast: not one gone on with, nor a later attack of it, nor a readied spell let go, which was cast as it was readied.
  const newCast = !!request.spell && !request.goesOn && claim?.uses !== 'readied' && !(request.kind === 'attack' && request.groupId);
  // SRD 5.1, Verbal: spoken aloud, but not with Subtle Spell nor from an item ("requires no components"); a scroll is read out.
  const verbal = newCast && !!actor && request.castFrom !== 'item' && !request.casting?.metamagic?.includes('Subtle Spell') && !(!actorSheet && castsWithoutComponents(actor.statBlock, request.spell!.name)) && await isSpoken(campaignId, request.spell!, actorSheet?.data);
  const voice = verbal ? await voiceOf(campaignId, mapId, actor, actorSheet?.data, await coveredFrame(prisma, table.map), member.role === 'GM' ? null : member.userId) : null;
  const unspoken = voice ? spokenProblem(request.spell!.name, voice, { effects: await campaignEffectsMode(campaignId), gm: member.role === 'GM' }) : {};
  if (unspoken.refusal) return refuse(unspoken.refusal);
  // A mind that casts nothing (Feeblemind), from an item or a scroll neither.
  const mindless = newCast && !!actor ? spokenProblem(request.spell!.name, await mindOf(campaignId, actor, actorSheet?.data), { effects: await campaignEffectsMode(campaignId), gm: member.role === 'GM' }, MINDLESS) : {};
  if (mindless.refusal) return refuse(mindless.refusal);
  // Nor does a spell reach into a place where no magic works (services/antimagic.ts).
  const beyond: Array<ReturnType<typeof spokenProblem>> = [];
  for (const t of request.spell && !mindless.warning ? checked.named : []) {
    beyond.push(spokenProblem(request.spell!.name, await unreached(campaignId, t), { effects: await campaignEffectsMode(campaignId), gm: member.role === 'GM' }, `No magic works where ${member.role === 'GM' ? tokenDisplayName(t) : tokenPublicName(t)} is`));
  }
  const stopped = beyond.find((b) => b.refusal)?.refusal;
  if (stopped) return refuse(stopped);
  // The materials of a new cast; one made as a reaction has its card's answer (Shield, Hellish Rebuke: none in SRD 5.1).
  const materials = newCast && !asReaction && actorSheet && request.spell ? castComponents({
    sheet: actorSheet, spell: request.spell, row: await spellRowOf(campaignId, request.spell), rules: settings.rules,
    effects: await campaignEffectsMode(campaignId), gm: member.role === 'GM', anyway: request.anyway === true, castFrom: request.castFrom,
  }) : null;
  if (materials && !materials.ok) return materials;
  // A held spell waits for the save its holding owes, or for the DM's word. A creature's concentration is the DM's alone, so its player is not stopped by it.
  if (claim?.uses && !(member.role === 'GM' && request.anyway === true) && saveOwed(actorSheet ? actorSheet.data : member.role === 'GM' ? actor?.creatureState : null)) {
    return { ...refuse(SAVE_FIRST), ...(member.role === 'GM' && { anyway: true as const }) };
  }
  // A creature's cast of a concentration spell: asked for before anything is spent, begun once the cast is accepted. A readied one begins as it is let go.
  const concentration = (newCast || claim?.uses === 'readied') && !asReaction && actor && !actorSheet && request.spell && (table.map.campaign.gameSystem ?? 'FIFTH_EDITION') === 'FIFTH_EDITION' ? await castConcentration(io, {
    campaignId, gm: member.role === 'GM', actor, spell: request.spell, row: await spellRowOf(campaignId, request.spell), automation: settings.automation, anyway: request.anyway === true,
  }) : null;
  if (concentration && 'refusal' in concentration) return { ...refuse(concentration.refusal), anyway: true };
  /** The GM's answer waits for it, so the next request finds it. A player's never does: it would come later where there is an old one to end. */
  const concentrate = async () => {
    const begun = concentration?.begin().finally(() => notBegun.delete(event.id));
    if (member.role === 'GM') await begun;
  };
  if (ask) for (const [i, { token }] of targets.entries()) {
    const why = await ask.leftOutBy(token);
    if (why) event.targets[i].leftOut = why;
  }
  else if (request.kind === 'save' && transformSpell(request.spell?.name)?.noEffectAtZero) for (const [i, { token }] of targets.entries()) {
    const why = await transformLeftOut(campaignId, token);
    if (why) event.targets[i].leftOut = why;
  }
  if (ask?.extends) {
    // No save: the condition goes on every target as an effect nobody resists does.
    event.kind = 'effect';
    event.against = null;
  } else if (request.kind === 'save') {
    // A player's DC is their sheet's for the spell; the GM's is theirs to set, else the actor's sheet.
    const dc = asReaction?.dc ?? request.dc ?? (actorSheet ? fifthEditionSpellSaveDC(await castingSheet(campaignId, actorSheet.data, request.spell, request.spell?.castAbility)) : null);
    // Without a DC nothing could resolve the saves (nor `combat.resolve`): refused rather than left waiting.
    if (dc === null) return refuse(member.role === 'GM' ? 'A save needs a DC: set one, or act with a creature that has a spell save DC' : 'Your creature has no spell save DC');
    event.against = { kind: 'dc', dc, ability: request.ability ?? 'dex', ...(request.abilities && { abilities: request.abilities }) };
    event.onSuccess = asReaction ? { damage: asReaction.onSuccess, from: 'spell' } : request.onSuccess ? { damage: request.onSuccess, from: ask ? 'feature' : 'gm' } : await spellSaveEffect(campaignId, request.spell, actor);
  }
  const damage = damageOf(request);
  const bad = badDice([...(request.kind === 'attack' ? [request.roll.expression] : []), ...(request.kind === 'heal' ? [request.heal.expression] : []), ...(damage ? [damage.expression, ...(damage.parts ?? []).map((p) => p.expression)] : [])]);
  if (bad) return refuse(bad);
  // The last checks: a refusal above spends no reaction and nothing of the turn.
  const counted: ReturnType<typeof takeClaim> = claim ? takeClaim(campaignId, actor!.id, event.id, claim) : { ok: true, warnings: [], undo: null };
  if (!counted.ok) return counted;
  // A companion acts for its owner's bonus action (services/companionTurn.ts); a later ray of a cast is part of it, and a reaction is its own.
  const command = actor && !unseen && !asReaction && !(request.kind === 'attack' && (request.reaction || request.groupId)) ? await commandFor(campaignId, member.role, actor, settings, request.spend) : null;
  const order = command && takeCommand(campaignId, actor!.id, event.id, command);
  if (order && !order.ok) {
    counted.undo?.();
    return refuse(order.error);
  }
  if (order) {
    const { undo } = counted;
    counted.undo = () => { order.undo(); return undo?.() ?? true; };
    if (order.warning) counted.warnings.push(order.warning);
  }
  // A weapon's attack fires its ammunition (SRD 5.1); a thrown weapon keeps its own piece.
  const shot = request.kind === 'attack' && !request.spell && !asReaction?.siege && !request.weaponAttack?.thrown && request.weapon ? { attack: request.weapon.name, properties: request.weaponAttack?.properties } : null;
  const piece = thrown ? await takeThrown(member, actorSheet!.id, thrown.name, request.spend)
    : shot && actorSheet ? await fireShot(member, actorSheet.id, shot.attack, shot.properties) : null;
  if (piece && !piece.ok) {
    counted.undo?.();
    return piece;
  }
  const reacting = request.kind === 'attack' && request.reaction === true && actor ? actor : null;
  if (reacting) {
    const taken = await takeReaction(campaignId, reacting, !unseen);
    if (!taken.ok) {
      // What was counted goes back too: a readied spell is held on, the slot of one gone on with is free.
      counted.undo?.();
      if (piece?.piece) await bestEffort('combat.flask', () => giveThrownBack(member, piece.piece!));
      return taken;
    }
  }
  // SRD 5.1, Sanctuary: a save before the attack or the harmful spell (services/wards.ts), once nothing else can refuse it. What was taken
  // goes back where the save fails: a new target costs nothing. A later attack of a cast goes on at a creature the cast has got through to.
  const named = request.kind === 'attack' && request.groupId ? await notYetIn(campaignId, request.groupId, checked.named) : checked.named;
  const spellArea = (request.kind === 'save' && !!request.area) || (request.kind !== 'attack' && !!request.spell && !!(await spellRowOf(campaignId, request.spell))?.area);
  const ward = actor ? await againstWard(io, member, actor, named, { request, area: spellArea, secret: request.secret === true }) : {};
  if (ward.refusal) {
    counted.undo?.();
    if (reacting) await giveReactionBack(io, campaignId, reacting.id);
    if (piece?.piece) await bestEffort('combat.flask', () => giveThrownBack(member, piece.piece!));
    return refuse(ward.refusal);
  }
  const forDm = claim?.forDm;
  if (forDm) void bestEffort('combat.goesOn', async () => { const text = await forDm(); if (text) await tellGms(campaignId, request.spell!.name, text, actor!.id); });
  if (counted.undo || reacting) await resendInitiativeState(io, campaignId);
  // Whoever is attacked: a player knows whom they mean (services/idleTurn.ts).
  if (request.kind === 'attack' && actor) attackMade(campaignId, { tokenId: actor.id }, request.roll.expression);
  /** The concentration of holding it is over once the cast stands (one given back is still held), and the spell's own begins; a creature's does with `concentrate`. */
  const letGo = async () => {
    if (!claim?.uses) return;
    if (actor!.characterId) await castHeld(campaignId, actor!.characterId, actor!.id, claim.uses, request.spell!);
    else if (!concentration) await settleHeldSpell(campaignId, null, actor!.id);
  };
  const warnings = [...[warning, led, charm.warning, ward.warning, raging, misfit, walled, unspoken.warning, mindless.warning, beyond.find((b) => b.warning)?.warning, materials?.warning, thrown?.warning, readsSheet ? piece?.warning : undefined, ...(ask?.warnings ?? [])].flatMap((w) => w?.replace(/\.$/, '') ?? []), ...counted.warnings,
    ...(counted.extra?.dice && !(request.kind === 'attack' && request.damage) ? [`${counted.extra.feature}: on a hit, roll ${counted.extra.dice.count}d${counted.extra.dice.sides} more damage`] : [])];
  const told = { ...(warnings.length > 0 && { warning: warnings.join('. ') }), ...(counted.ki !== undefined && { ki: counted.ki }), ...(readsSheet && piece?.offer && { ammo: piece.offer }) };
  // The use, or the material, is taken in the step that makes the card; over an empty area alone, as nothing says that it was empty.
  let spent = false;
  const pay = ask?.pay ?? materials?.pay;
  if (pay) {
    try {
      const written = await prisma.$transaction(async (tx) => {
        const sheet = await pay(tx);
        if (!empty) await storeEvent(campaignId, event, tx);
        return sheet;
      });
      spent = true;
      if (ask?.after) await bestEffort('combat.mark', ask.after);
      if (ask?.marks) await bestEffort('combat.once', () => tellMarks(io, campaignId));
      if (ask?.tellGm) {
        await tellGms(campaignId, ask.name, `${ask.name}: ${ask.tellGm}. It was used on this creature before, named another way`);
      }
      if (written) await bestEffort('combat.feature', () => emitCharacterUpdated(campaignId, written, { characterId: written.id, userId: member.userId, tokensChanged: false }));
    } catch (error) {
      if (counted.undo?.()) await resendInitiativeState(io, campaignId);
      if (reacting) await giveReactionBack(io, campaignId, reacting.id);
      if (error instanceof NotPaid) return refuse(error.message);
      throw error;
    }
  }
  // The damage of a bonus attack that something this turn opened is worked out here, once: rolled now, or once nobody answers it any more.
  const carried = request.kind === 'attack' && request.damage && counted.open ? { ...request, damage: unlockedDamage(request.damage, counted.open) }
    : request.kind === 'attack' && request.damage && counted.extra?.dice ? { ...request, damage: withMoreDice(request.damage, counted.extra) } : request;
  // What it waits with, should somebody be able to answer it before its roll.
  const waiting: Omit<CombatAnnounced, 'at'> = {
    request: carried, by: { userId: member.userId, role: member.role === 'GM' ? 'GM' : 'PLAYER' }, ...at,
    ...(cast?.empowered && { empowered: cast.empowered }), ...(cast?.overchannel && { overchannel: true as const }), ...(claim?.frenzy && { frenzy: true as const }), ...(piece?.piece && { piece: piece.piece }),
    ...(onMover && chance?.from && { stood: { tokenId: chance.moverId, ...chance.from } }), ...(newCast && { newCast: true as const }),
  };
  const isCast = newCast && !request.casting?.metamagic?.includes('Subtle Spell');
  /** The cast is made: a voice that was there to be heard gives the position away, countered or not. */
  const spoken = async (attacked = false) => {
    if (actor && mindless.forDm) void tellGms(campaignId, request.spell!.name, `${actor.name} cast ${request.spell!.name}, which something its player does not know of keeps it from.`, actor.id);
    if (beyond.some((b) => b.forDm)) void tellGms(campaignId, request.spell!.name, `${request.spell!.name} was cast at a creature in an area the players do not know of, where no magic works.`, actor?.id);
    if (!actor || !verbal) return;
    if (unspoken.forDm) void tellGms(campaignId, request.spell!.name, `${actor.name} cast ${request.spell!.name} aloud where it cannot speak, by something its player does not know of.`, actor.id);
    // `attacked`: an attack made at once ends it by itself (afterAttack).
    if (!voice!.shown && !voice!.kept && !attacked) await bestEffort('stealth.spell', () => endHiding(campaignId, actor, 'spell'));
  };
  if (empty) {
    // What it took of the turn and the sheet is not given back from here on.
    once.acted({ ok: true, eventId: event.id, groupId: null, ...told, nobody: true });
    // Told to nobody, and offered as any other cast is: that no window opens would say that nobody was there.
    if (isCast) {
      event.kind = 'cast';
      event.against = null;
      delete event.onSuccess;
    }
    const waits = isCast && await oneAtATime(event.id, () => openAnnounced(io, campaignId, event, { ...waiting, empty: true }));
    await concentrate();
    if (!waits) await sendShape(io, campaignId, event);
    if (newCast && actor && !waits) afterCast(io, campaignId, event, actor);
    await spoken();
    await letGo();
    return { ok: true, eventId: event.id, groupId: null, ...told, nobody: true };
  }
  if (asReaction) {
    const spent = await asReaction.pay();
    if (!spent.ok) return spent;
  }
  // Taken in the step that makes the event, and given back where nothing could be rolled.
  const made = !!actor && (instead || onMover) && endOpportunity(campaignId, actor.id);
  const asked: Asked = { member, table, actor, seen: checked.seen, ...alsoNamesOf(event) };
  let stands = false;
  let waits = false;
  const thrownAny = () => !!event.roll || !!event.heal || !!event.damage || event.targets.some((t) => t.roll);
  if (concentration) notBegun.add(event.id);
  try {
    const groupOf = event.groupId;
    // Behind the cast's first attack: read again in that event's own step, so that its window cannot close between the two.
    if (first) {
      const firstId = first.id;
      waits = await oneAtATime(firstId, async () => {
        const before = await readEvent(campaignId, firstId);
        if (before?.announced?.at !== 'castSpell') return false;
        event.stage = 'awaitingReaction';
        event.announced = { ...waiting, at: 'castSpell', behind: firstId };
        await storeEvent(campaignId, event);
        await sendCombatEvent(io, campaignId, event);
        return true;
      });
      if (!waits && isCountered(await readEvent(campaignId, firstId))) return refuse('That cast is over');
    }
    if (!waits && !spent) await storeEvent(campaignId, event);
    // A save answered at once must not be overwritten by this request's later, older copy.
    const answer = waits ? { ok: true as const } : await oneAtATime(event.id, async () => {
      waits = await openAnnounced(io, campaignId, event, waiting, isCast ? 'castSpell' : 'allyAttacked');
      return waits ? { ok: true as const } : carryOut(io, asked, event, carried, actorSheet, mode, cast, at, { extendsEffect: ask?.extends === true });
    }).catch(async (err) => {
      // Its use or material is taken, or its dice lie: it stands, and is the DM's to finish.
      if (!spent && !thrownAny()) throw err;
      await leaveToDm(io, campaignId, event, err);
      return { ok: true as const };
    });
    stands = answer.ok;
    if (!answer.ok) return answer;
    once.acted({ ok: true, eventId: event.id, groupId: groupOf, ...told });
    if (actor) {
      wardsAnswered(campaignId, actor.id);
      // The caster's own Sanctuary is over (services/wards.ts).
      if (request.kind === 'attack' || request.spell) await bestEffort('combat.ward', () => endWardOf(io, campaignId, actor, request.kind === 'attack' ? 'attack' : targets.map((t) => t.token), checked.seen?.tokenIds ?? null));
    }

    await concentrate();
    if (newCast && actor && !waits) afterCast(io, campaignId, event, actor);
    // The same answer for an area over only creatures the asker is not sent as for one over none (above).
    // Judged as not waiting: a player is sent nothing of an announced event, and "nobody" would say that somebody can counter it.
    const seesNobody = request.kind === 'save' && !!request.area && !(await viewersFor(campaignId, event, [member])
      .then((viewerOf) => projectCombatEvent({ ...event, announced: undefined }, viewerOf(member))?.targets.length)
      .catch((err) => { logger.warn('combat event: who the asker sees in the area not read', { err, campaignId, eventId: event.id }); return 1; }));
    const done = { ok: true as const, eventId: event.id, groupId: groupOf, ...(seesNobody && { nobody: true as const }) };
    if (!readsSheet && piece?.offer) void bestEffort('ammo.offer', () => offerShot(io, campaignId, piece.offer!));
    await spoken(!waits && request.kind === 'attack');
    if (!waits && request.kind === 'attack' && actor) {
      const helps = await afterAttack(io, asked, request, event, targets[0].token, member.role === 'GM' && event.secret, claim?.frenzy === true);
      if (helps) return { ...done, ...told, warning: [...warnings, helps].join('. ') };
    }
    return { ...done, ...told };
  } finally {
    if (!stands) notBegun.delete(event.id);
    // So do the turn and the material: an attack or cast that failed with no die rolled took nothing.
    if (!stands && !thrownAny()) {
      if (counted.undo?.()) await resendInitiativeState(io, campaignId);
      if (spent) await bestEffort('combat.material', async () => {
        const back = await materials?.giveBack?.();
        if (back) await emitCharacterUpdated(campaignId, back, { characterId: back.id, userId: member.userId, tokensChanged: false });
      });
    } else await letGo();
    if (!stands && !waits && !event.roll && piece?.piece) await bestEffort('combat.flask', () => giveThrownBack(member, piece.piece!));
    // Every exit where nothing was rolled (the store failed, the roll was refused or threw) gives the reaction back.
    if (reacting && !waits && !event.roll) await giveReactionBack(io, campaignId, reacting.id);
    if (made && !stands) giveOpportunityBack(campaignId, actor!.id, chance!);
  }
}

/** Of these creatures, those no earlier attack of the cast was made at. */
async function notYetIn(campaignId: string, groupId: string, named: Token[]): Promise<Token[]> {
  const before = await prisma.combatEvent.findMany({ where: { campaignId, groupId }, select: { data: true } });
  const at = new Set(before.flatMap(({ data }) => (data as unknown as CombatEvent).targets.map((t) => t.creature.tokenId)));
  return named.filter((t) => !at.has(t.id));
}

/** Whether a spell has a verbal component: by the sheet's own line for it, else its library row's (as castMaterials.ts reads materials). None for an Archdruid's druid spells. */
export async function isSpoken(campaignId: string, spell: NonNullable<CombatRequest['spell']>, sheet: unknown): Promise<boolean> {
  const line = sheet ? sheetSpellsNamed(sheet, spell)[0] : undefined;
  if (sheet && isArchdruid(sheet) && ignoresComponents(sheet, line ?? { name: spell.name }, await spellRowOf(campaignId, spell))) return false;
  const own = (line as { components?: unknown } | undefined)?.components;
  return isVerbal(typeof own === 'string' && own.trim() ? own : (await spellRowOf(campaignId, spell))?.components);
}

/** A melee attack on the creature's own turn, kept where a feature of its asks for it (OpportunityRule `notFromAttacked`). */
async function noteStruck(campaignId: string, actor: Token, target: Token): Promise<void> {
  if (!(await opportunityRules(campaignId, actor)).some((r) => r.do === 'notFromAttacked')) return;
  if (getCombatState(campaignId).currentTokenId !== actor.id) return;
  changeEconomy(campaignId, actor.id, (e) => (e.struck?.includes(target.id) ? null : { ...e, struck: [...(e.struck ?? []), target.id] }));
}

/** The words of an event that tell who its actor is, as its rolls leave them out (Asked `alsoNames`). */
function alsoNamesOf(event: CombatEvent): Pick<Asked, 'alsoNames'> {
  const words = [event.weapon?.name, event.spell?.name, event.feature?.name, ...(event.options ?? [])].filter((w): w is string => !!w);
  return words.length > 0 ? { alsoNames: words } : {};
}

async function giveReactionBack(io: Server, campaignId: string, tokenId: string): Promise<void> {
  if (changeEconomy(campaignId, tokenId, (e) => (e.reaction ? { ...e, reaction: false } : null)).ok) await resendInitiativeState(io, campaignId);
}

/** What an attack or a cast does once nobody answers it any more: its rolls, up to where the event waits again or is closed. `atOnce`: the GM resolves it, no window opens. `extendsEffect`: a feature that only prolongs what is on its targets, so no save is asked. */
async function carryOut(
  io: Server, asked: Asked, event: CombatEvent, request: CombatRequest, actorSheet: { data: unknown } | null, mode: ReturnType<typeof attackDamageMode>, cast: CastDice | null, at: CardMoment, { atOnce = false, extendsEffect = false, told = false }: { atOnce?: boolean; extendsEffect?: boolean; told?: boolean } = {},
): Promise<CombatOutcomeOf> {
  const { campaignId } = asked.member;
  if (request.kind === 'cast') {
    // Nothing to roll, apply or wait for: told as it is, a player's too.
    event.stage = 'applied';
    await storeEvent(campaignId, event);
    await sendCombatEvent(io, campaignId, event, told);
    // Not awaited: the caster's answer is the same whatever the target bears.
    void bestEffort('lasting.cast', () => endBySpell(io, campaignId, request.spell.name, event.targets.flatMap((t) => t.creature.characterId ?? []), { eventId: event.id, byDm: asked.member.role === 'GM' }, event.targets.flatMap((t) => (t.creature.characterId ? [] : t.creature.tokenId))));
    return { ok: true };
  }
  if (request.kind === 'effect') {
    await settle(io, campaignId, event);
    return { ok: true };
  }
  if (request.kind === 'darts') {
    await strikeDarts(io, asked, event, request, mode, cast, at, atOnce);
    return { ok: true };
  }
  const audience = await audiences(campaignId, event);
  if (request.kind === 'heal' && !(await rollHealing(io, asked, event, request.heal, audience.event, cast))) {
    await prisma.combatEvent.delete({ where: { id: event.id } });
    return refuse('The healing could not be rolled');
  }
  // Heal ends what a spell left, besides its hit points.
  if (request.kind === 'heal' && request.spell) void bestEffort('lasting.cast', () => endBySpell(io, campaignId, request.spell!.name, event.targets.flatMap((t) => t.creature.characterId ?? []), { eventId: event.id, byDm: asked.member.role === 'GM' }, event.targets.flatMap((t) => (t.creature.characterId ? [] : t.creature.tokenId))));
  if (request.kind === 'attack' && !(await resolveAttack(io, asked, event, request, actorSheet, mode, audience, cast, at, atOnce))) {
    await prisma.combatEvent.delete({ where: { id: event.id } });
    return refuse('The attack could not be rolled');
  }
  await sendShape(io, campaignId, event);
  if (request.kind === 'attack') await onNaturalOne(io, campaignId, event, asked.actor);
  if (extendsEffect) await settle(io, campaignId, event);
  else if (request.kind === 'save') await askSaves(io, asked, event, request, mode, audience, cast, atOnce);
  return { ok: true };
}

/** Why a spell cannot take the place of an opportunity attack against `moverId`; null where it can: a casting time of 1 action, and no target but that creature. */
async function insteadProblem(campaignId: string, moverId: string, request: CombatRequest): Promise<string | null> {
  const row = await spellRowOf(campaignId, request.spell!);
  if (spellCostKind(row?.castingTime) !== 'action') return 'In place of an opportunity attack a spell needs a casting time of 1 action';
  const ids = request.kind === 'attack' ? [request.targetTokenId] : request.targetTokenIds;
  const area = !!row?.area || (request.kind === 'save' && !!request.area);
  return !area && ids.length === 1 && ids[0] === moverId ? null : 'In place of an opportunity attack a spell targets that creature alone';
}

/** SRD 5.1, Multiattack Defense: "a +4 bonus to AC against all subsequent attacks made by that creature for the rest of the turn". */
const GUARD_AFTER_HIT = 4;

/** What an attack ends and starts once it is made: its actor's hiding, Help for it, a frenzy. A DM's secret one (asked for so, or a hidden token's) ends no Help: the answer says so. */
async function afterAttack(io: Server, { member, actor, table }: Pick<Asked, 'member' | 'actor' | 'table'>, request: CombatAttackRequest, event: CombatEvent, target: Token, unseen: boolean, frenzy: boolean): Promise<string | null> {
  if (!actor) return null;
  const { campaignId } = member;
  await bestEffort('stealth.attack', async () => {
    const missed = !event.spell && event.targets[0]?.outcome === 'miss' && (event.attackKind ?? await attackKindOf(campaignId, table, request, actor, target, null)) === 'ranged';
    if (!missed || !hasKnack(await attackerModifiers(campaignId, actor), 'missKeepsHidden')) await endHiding(campaignId, actor, 'attack', target);
  });
  await tellAttackOutsideFight(io, campaignId, table.map.id, actor, target);
  if (event.attackKind === 'melee') await bestEffort('combat.struck', () => noteStruck(campaignId, actor, target));
  const once = async () => ({ kind: 'attack' as const, melee: (event.attackKind ?? await attackKindOf(campaignId, table, request, actor, target, null)) === 'melee' });
  const roller = { characterId: actor.characterId, tokenId: actor.id };
  if (!unseen) {
    await bestEffort('combat.help', () => endHelp(io, campaignId, actor, target));
    await bestEffort('combat.once', async () => endOnce(io, campaignId, roller, await once()));
  }
  if (frenzy) await bestEffort('combat.frenzy', () => startFrenzy(io, member, actor, event.id));
  // The attack is made: a failed read here must not answer it as failed.
  let stands: string | null = null;
  if (unseen) await bestEffort('combat.help', async () => {
    stands = [await helpStands(campaignId, actor, target), await onceStands(campaignId, roller, await once())].filter(Boolean).join('. ') || null;
  });
  return stands;
}

/** The texts of the entries an attack of this name may be made with, each once: those of exactly that name, else those of it without the notes in brackets ("Bites" for "Bites (Rats)"). */
function entryTexts(block: unknown, name: string): { exact: boolean; texts: string[] } {
  const all = (['actions', 'bonusActions', 'reactions', 'legendaryActions'] as const).flatMap((list) => entriesOf(block, list));
  const exact = all.filter((e) => e.name.trim().toLowerCase() === name.trim().toLowerCase());
  const named = exact.length > 0 ? exact : all.filter((e) => baseEntryName(e.name).toLowerCase() === baseEntryName(name).toLowerCase());
  return { exact: exact.length > 0, texts: [...new Set(named.map((e) => e.description))] };
}
/** Whether only the notes in brackets, which the name leaves out, tell the entries it may mean apart. */
const entryUnclear = (block: unknown, name: string): boolean => { const { exact, texts } = entryTexts(block, name); return !exact && texts.length > 1; };

/** The text of the stat block entry an attack is made with, its form's in a form: the first of several of one full name; empty for none of that name, or for an unclear one (refused where the attack is asked for). */
async function entryTextOf(name: string, actor: Token | null, sheet: unknown): Promise<string> {
  const block = sheet ? (await formCreatureOf(sheet))?.statBlock : actor?.statBlock;
  return entryUnclear(block, name) ? '' : entryTexts(block, name).texts[0] ?? '';
}

/** How far a melee attack reaches, in feet: as its request says, else its stat block entry's text ("reach 10 ft."), else the SRD's weapon of that name; 5 where nothing says. */
async function meleeReachOf(campaignId: string, request: CombatAttackRequest, actor: Token, sheet: unknown): Promise<number> {
  const { range, thrown } = request.weaponAttack ?? {};
  const fight = getCombatState(campaignId);
  const longer = longerReach(await attackerModifiers(campaignId, actor), !fight.active || fight.currentTokenId === actor.id);
  if (typeof range === 'number' && !thrown) return range + longer;
  const name = request.weapon?.name;
  if (!name) return 5 + longer;
  const told = /\breach\s+(\d+)\s*(?:ft|feet)/i.exec(await entryTextOf(name, actor, sheet))?.[1];
  return (told ? Number(told) : srdWeaponByName(name)?.properties.includes('reach') ? 10 : 5) + longer;
}

/**
 * Whether an attack is a melee or a ranged one, for the reactions that ask: a weapon's by the range its request names (up to 10
 * ft is melee), else by the text of the stat block entry it is made with, else by the SRD's table; a spell's is melee where its
 * range is touch. Null where nothing says: no reaction that asks is offered then.
 */
async function attackKindOf(campaignId: string, table: Asked['table'], request: CombatAttackRequest, actor: Token | null, target: Token, sheet: unknown): Promise<'melee' | 'ranged' | null> {
  if (request.spell) {
    const range = (await spellRowOf(campaignId, request.spell))?.range;
    return range ? (/^\s*(?:touch|self)\b/i.test(range) ? 'melee' : 'ranged') : null;
  }
  if (request.weaponAttack?.thrown) return 'ranged';
  const range = request.weaponAttack?.range;
  if (typeof range === 'number') return range <= 10 ? 'melee' : 'ranged';
  const name = request.weapon?.name;
  if (!name) return null;
  const [, both, one] = /\b(?:(melee or ranged)|(melee|ranged)) weapon attack/i.exec(await entryTextOf(name, actor, sheet)) ?? [];
  if (one) return one.toLowerCase() as 'melee' | 'ranged';
  // A weapon for both is thrown at whoever is not next to its bearer.
  if (both && actor) return tokenDistanceFt(actor, target, { ...frameOf(table.map), gridType: table.map.gridType as GridType, tokens: [] }) <= 5 ? 'melee' : 'ranged';
  const known = srdWeaponByName(name);
  return known ? (known.ranged ? 'ranged' : 'melee') : null;
}

/** A feature or a cast whose use or material is taken could not be resolved to the end: the request stands all the same, or sent again it would cost another, and what is open waits for the DM (`combat.resolve`, `combat.apply`). */
async function leaveToDm(io: Server, campaignId: string, event: CombatEvent, err: unknown): Promise<void> {
  logger.error('combat event: a feature was left to the DM', { err, campaignId, eventId: event.id });
  if (event.stage !== 'rolled') return;
  await bestEffort('combat.feature', async () => {
    for (const target of event.targets) {
      if (!event.against || target.outcome !== undefined) continue;
      if (target.leftOut) target.outcome = 'success';
      else target.pending = true;
    }
    await storeEvent(campaignId, event);
    await sendCombatEvent(io, campaignId, event);
  });
}

/**
 * An opportunity attack taken by hand spends the actor's reaction: only where the campaign offers no card for it
 * (`automation.opportunityAttacks` manual; elsewhere the card's `reaction.resolve` spends it), not while an effect takes
 * its reactions, and in one synchronous step with the check (changeEconomy), so the card and this never both spend it.
 * Outside a fight there is none to spend. `mark` false (a DM's secret attack) asks the same and marks nothing the table would see.
 */
async function takeReaction(campaignId: string, actor: Token, mark: boolean): Promise<CombatOutcomeOf> {
  const { automation } = await campaignSettings(campaignId);
  if (modeOf(automation, 'opportunityAttacks') !== 'manual') return refuse('The opportunity attack card spends the reaction: answer it there');
  const barred = (await reactionsBarred(campaignId, [actor])).get(actor.id);
  if (barred) return refuse(barred);
  const marked = changeEconomy(campaignId, actor.id, (e) => (e.reaction ? 'The reaction is used this round' : mark ? { ...e, reaction: true } : null));
  return marked.ok ? { ok: true } : marked;
}

/** Whether the sheet concentrates on this spell: its library row where both name one, else its name. */
export function concentratesOn(sheet: unknown, spell: { id?: string | null; name: string }): boolean {
  const held = (sheet as { concentration?: { spell?: unknown; librarySpellId?: unknown; holding?: unknown } | null } | null)?.concentration;
  // One still held (services/heldSpells.ts) does not run yet.
  if (!held || held.holding) return false;
  if (typeof held.librarySpellId === 'string' && held.librarySpellId && spell.id) return held.librarySpellId === spell.id;
  return typeof held.spell === 'string' && held.spell.trim().toLowerCase() === spell.name.trim().toLowerCase();
}

/** The first dice expression the parser refuses, as the refusal; null where all are sound. */
function badDice(expressions: readonly string[]): string | null {
  for (const expression of expressions) {
    try {
      parseDiceExpression(expression);
    } catch (error) {
      if (error instanceof DiceParserError) return `Invalid dice expression: ${error.message}`;
      throw error;
    }
  }
  return null;
}

/** Roll a heal request once for every target and settle it. An undead or a construct is given none by the server: most healing has no effect on one (SRD 5.1, Cure Wounds), a potion does, so it is the GM's to give by hand. */
async function rollHealing(io: Server, asked: Asked, event: CombatEvent, { expression, terms }: { expression: string; terms?: RollTerm[] }, audience: CombatRoll['audience'], cast: CastDice | null): Promise<boolean> {
  const named = labelOf(event.spell?.name);
  const roll = await rollFor(io, asked, event.id, audience, {
    expression, terms, kind: 'heal', purpose: named ? `${named} healing` : 'Healing', label: named ?? 'Healing', ...(event.secret && { secret: true }),
  }, cast);
  if (!roll) return false;
  // Never below 0 ("1d4-5"), as damage.
  event.heal = { rollId: roll.id, total: Math.max(0, roll.result) };
  for (const target of event.targets) {
    const token = asked.table.tokens.find((t) => t.id === target.creature.tokenId);
    const type = token ? creatureTypeOf(token, (await sheetOf(asked.member.campaignId, token))?.data) : null;
    target.heal = { amount: event.heal.total, applied: false, ...((type === 'undead' || type === 'construct') && { withheld: type }) };
  }
  await settle(io, asked.member.campaignId, event);
  return true;
}

// ── Darts that hit by themselves ──

/** Whether darts strike this event's targets: no roll against a number, and so nothing that answers an attack or a save. */
const ofDarts = (event: CombatEvent): boolean => event.targets.some((t) => t.darts !== undefined);

/** Why these darts are not the spell's, or null: it has some that need no attack and ask for no save, and every one of them strikes somebody (SRD 5.1, Magic Missile: three, one more for each slot level above 1st). */
async function dartsProblem(campaignId: string, { spell, darts, damage, typed }: CombatDartsRequest): Promise<string | null> {
  const row = await spellRowOf(campaignId, spell);
  if (!row) return `${spell.name} needs its entry in the library: it says how many darts there are`;
  if (!row.projectiles || row.attackType || row.saveAbility) return `${spell.name} has no darts that hit by themselves`;
  const count = raysOf(row, spell, null, false);
  if (darts.reduce((sum, n) => sum + n, 0) !== count) return `${spell.name} has ${count} darts at this level: give each a target`;
  const thrown = typed && badDice([damage.expression]) === null ? typedDamage(damageThrows(damage, false), typed) : null;
  return typeof thrown === 'string' ? thrown : null;
}

/** Whether a Shield already up keeps this spell's darts from the creature (SRD 5.1, Shield: "until the start of your next turn ... you take no damage from magic missile"). */
const shieldUp = async (campaignId: string, event: CombatEvent, token: Token): Promise<boolean> =>
  shieldStops(event.spell?.name) && (await heldOn(campaignId, token)).some(({ effect }) => !effect.off && effect.source.kind === 'spell' && effect.source.name.trim().toLowerCase() === 'shield');

/** The darts strike: each creature is hit but one behind a Shield. Who can cast it is asked before the damage is rolled, as before the damage of a hit. */
async function strikeDarts(io: Server, asked: Asked, event: CombatEvent, request: CombatDartsRequest, mode: ReturnType<typeof attackDamageMode>, cast: CastDice | null, at: CardMoment, atOnce: boolean): Promise<void> {
  const { campaignId } = asked.member;
  for (const target of event.targets) {
    const token = asked.table.tokens.find((t) => t.id === target.creature.tokenId)!;
    const stopped = await shieldUp(campaignId, event, token);
    target.outcome = stopped ? 'miss' : 'hit';
    if (stopped) target.byTraits = [...(target.byTraits ?? []), 'Shield: no damage from it'];
  }
  if (mode !== 'manual' && event.targets.some((t) => t.outcome === 'hit')) {
    event.hit = {
      by: asked.member.userId, damage: request.damage, traits: spellTraits(true), ...(cast?.empowered && { empowered: cast.empowered }), ...(cast?.overchannel && { overchannel: true as const }),
      ...(request.typed && { thrown: request.typed }), goesOn: true, ...at,
    };
  }
  if (!atOnce && (await openReactionWindow(io, campaignId, event, at, 'ac'))) return;
  const problem = event.hit ? await damageWaitingHit(io, asked.member, event) : null;
  if (problem) logger.warn('the damage of darts was not rolled', { campaignId, eventId: event.id, problem });
  await settle(io, campaignId, event);
}

/** Roll the damage of one dart, once for all of them: "if a spell deals damage to more than one target at the same time, roll the damage once for all of them" (SRD 5.1). As damageWaitingHit answers. */
async function dartsDamage(io: Server, member: CombatMember, event: CombatEvent): Promise<string | null> {
  const { campaignId } = member;
  const { hit } = event;
  const table = await tableMap(campaignId, event.targets[0].creature.mapId);
  const struck = event.targets.flatMap((target) => {
    const token = target.outcome === 'hit' && table?.tokens.find((t) => t.id === target.creature.tokenId);
    return token ? [{ target, token }] : [];
  });
  if (!hit || !table || struck.length === 0) return TARGET_GONE;
  const { terms: made, ...plain } = hit.damage;
  // Overchannel deals the most there is: nothing was thrown for it.
  const thrown = hit.thrown && !hit.overchannel ? typedDamage(damageThrows(hit.damage, false), hit.thrown) : null;
  if (typeof thrown === 'string') return thrown;
  const asked: EventRoller = { member, table, actor: table.tokens.find((t) => t.id === event.actor?.tokenId) ?? null, ...alsoNamesOf(event) };
  const rolled = await rollDamage(io, asked, event.id, (await audiences(campaignId, event)).event, thrown ?? { ...plain, ...(made && (member.role === 'GM' || hit.by === member.userId) && { terms: made }) },
    labelOf(event.spell?.name) ?? 'Dart', false, event.secret, hit.traits, 0, hit);
  if (!rolled) return 'The damage could not be rolled';
  event.damage = rolled;
  const acts = (await campaignEffectsMode(campaignId)) !== 'manual';
  for (const { target, token } of struck) await damageTarget(campaignId, event, token, target, rolled.parts, 'full', hit.traits, acts, false);
  delete event.hit;
  event.stage = 'resolved';
  await storeEvent(campaignId, event);
  return null;
}

/** An attack's damage with the dice an extra attack adds, of the weapon's type, and their name in the log. */
function withMoreDice(damage: NonNullable<CombatAttackRequest['damage']>, { feature, dice }: ExtraAttack): NonNullable<CombatAttackRequest['damage']> {
  const more = `${dice!.count}d${dice!.sides}`;
  return {
    ...damage, expression: `${damage.expression}+${more}`, ...(damage.parts?.[0] && { parts: [...damage.parts, { expression: more, type: damage.parts[0].type }] }),
    ...(damage.terms && { terms: [...damage.terms, { label: feature, amount: 0, kind: 'effect' as const, dice: more }] }),
  };
}

/** The feature this attack gives up its advantage for (model.ts attackOption `forgo`), or null; without advantage there is nothing to give up, and it gains no attack. */
function givenUpFor(campaignId: string, actor: Token | null, eventId: string, expression: string): string | null {
  const feature = actor && getCombatState(campaignId).combatants.find((c) => c.tokenId === actor.id)?.economy?.counted?.find((p) => p.id === eventId)?.forgo;
  if (!feature) return null;
  if (/^\s*2d20kh1(?!\w)/i.test(expression)) return feature;
  changeEconomy(campaignId, actor.id, (e) => ({ ...e, counted: e.counted?.map(({ forgo, ...p }) => (p.id === eventId || !forgo ? p : { ...p, forgo })) }));
  return null;
}

async function resolveAttack(
  io: Server, asked: Asked, event: CombatEvent, sent: CombatAttackRequest, actorSheet: { data: unknown } | null,
  mode: ReturnType<typeof attackDamageMode>, audience: Awaited<ReturnType<typeof audiences>>, cast: CastDice | null, at: CardMoment, atOnce: boolean,
): Promise<boolean> {
  const campaignId = asked.member.campaignId;
  // Named by its spell, else its weapon, as the sheet's own roll path names the roll. A reader not sent the actor by name
  // reads the name as "Unknown creature" too (asked.alsoNames), as the event's copy leaves it out.
  const named = labelOf(sent.spell?.name ?? sent.weapon?.name);
  const name = named ?? 'Attack';
  const token = asked.table.tokens.find((t) => t.id === event.targets[0].creature.tokenId)!;
  const target = event.targets[0];
  const { request, unseen } = await bySight(asked, event, sent, token);
  const byTrait = await traitAttack(asked, token, request, actorSheet, audience.event);
  const ruled = await attackInFear(asked.member, asked.actor, event.secret, request.roll, byTrait?.expression);
  // A d20 that came out plain though something gave it advantage or disadvantage has both already.
  const cancelled = !!request.roll.settled || !!byTrait || /k[hl]1/i.test(request.roll.expression);
  const hindered = withDisadvantage(ruled, cancelled);
  const heavy = hindered !== ruled && (await heavyForSmall(asked, token, request));
  const escapes = hindered !== ruled && event.opportunity === true && !request.roll.settled && conditionsOnRollsMode(asked.table.map.campaign.automation) === 'auto'
    && (await opportunityRules(campaignId, token)).some((r) => r.do === 'hindered');
  const warded = hindered !== ruled && !request.roll.settled && conditionsOnRollsMode(asked.table.map.campaign.automation) === 'auto' && (await wardedAgainst(asked, token));
  const close = hindered !== ruled && lanceTooClose(asked, token, request);
  const dice = await effectDice(asked, event, request, token, actorSheet, audience.event);
  const inMode = heavy || escapes || close || warded || target.reactions?.some((r) => r.disadvantage) ? hindered : ruled;
  const givenUp = givenUpFor(campaignId, asked.actor, event.id, inMode);
  const withMode = givenUp ? withDisadvantage(inMode, false) : inMode;
  const d20s = (await rollsThird(asked, request, withMode)) ? withMode.replace(/2d20/i, '3d20') : withMode;
  // The dice the server adds join the request's terms, in place of the one the asker's page put in for the same die (withEffectDice); one only the DM knows of is not named to a player.
  const own = [...(request.roll.terms ?? [])];
  for (const { dice: die } of dice) {
    const at = own.findIndex((t) => t.dice === die);
    if (at >= 0) own.splice(at, 1);
  }
  const terms = request.roll.terms && [...own, ...dice.filter((d) => d.from !== 'dm' || asked.member.role === 'GM').map((d) => ({ label: d.name, amount: 0, kind: 'effect' as const, dice: d.dice }))];
  const roll = await rollFor(io, asked, event.id, audience.event, {
    expression: withEffectDice(d20s, dice.map((d) => d.dice)), terms, kind: 'attack', purpose: `${named ? `${named} ` : ''}Attack${request.typed ? typedD20Words(request.typed, d20s) : ''}`, label: name, ...(event.secret && { secret: true }),
  }, null, undefined, request.typed && { given: request.typed });
  if (!roll) return false;
  const counted = [...unseen, ...(byTrait?.traits ?? []), ...(heavy ? [HEAVY_FOR_SMALL] : []), ...(escapes ? ["The target's feature: disadvantage on opportunity attacks"] : []), ...(close ? [LANCE_TOO_CLOSE] : []), ...(warded ? ['Protected against creatures of its type'] : []), ...(givenUp ? [`${givenUp}: advantage given up for one more attack`] : [])];
  if (counted.length > 0) target.byTraits = [...(target.byTraits ?? []), ...counted];
  const rolledMode = d20Mode(roll.breakdown);
  event.roll = { rollId: roll.id, total: roll.result, face: keptD20(roll.breakdown), ...(rolledMode && { mode: rolledMode }), ...(roll.secret && { secret: true as const }) };
  // They stand last in the expression, in their order.
  const added = dice.length > 0 ? roll.breakdown.rolls.filter((r) => r.type === 'dice').slice(-dice.length) : [];
  if (added.length > 0) event.roll.dice = dice.map((d, i) => ({ ...d, total: (added[i].total ?? 0) * (d.dice.startsWith('-') ? -1 : 1) }));
  await rollExtraD20(io, asked, event, token);
  const base = await armorClassOf(campaignId, token);
  const mods = actorSheet ? collectModifiers({ sheet: actorSheet.data, applied: (await heldOn(campaignId, asked.actor!)).map((h) => h.effect) }) : [];
  const ignores = request.spell ? spellIgnores(mods) : attackIgnores(request.weaponAttack ?? {}, mods).map((i) => i.ignore);
  // A siege tower covers who is inside, where that is more than the cover the request names and the attack does not ignore it.
  const inside = ignores.includes('cover') ? null : siegeCover(asked.table.tokens, token, asked.actor && ((t) => insideWeapon(asked.actor!, t)));
  const level = inside && COVER_BONUS[inside] > COVER_BONUS[request.cover ?? 'none'] ? inside : request.cover;
  const cover = level ? { label: coverLabel(level), amount: COVER_BONUS[level] } : undefined;
  // Half cover an effect on the target gives (`cover`), where the attack's own is less: a part of its Armor Class, so the attacker is not told of it.
  const given = !cover && !ignores.includes('cover') && (await coverGiven(campaignId, { targetCharacterId: token.characterId ?? null, targetTokenId: token.id }, token)) ? COVER_BONUS.half : 0;
  const guard = base !== null && !!asked.actor && hitBefore(campaignId, asked.actor.id, token.id) && hasKnack(await attackerModifiers(campaignId, token), 'guardAfterHit') ? GUARD_AFTER_HIT : 0;
  if (guard) target.byTraits = [...(target.byTraits ?? []), `+${guard} Armor Class: this attacker hit it earlier this turn`];
  const ac = base === null ? null : base + (cover?.amount ?? given) + guard;
  target.ac = ac;
  if (cover) target.cover = cover;
  // A feature's lower critical range is for weapon attacks only (SRD 5.1), but for one against a named creature: a spell attack crits on a 20.
  const critMin = (asked.actor && await critMinAgainst(campaignId, event, asked.actor, token, mods, event.roll.face, audience.event)) ?? 20;
  const ownCrit = !actorSheet && asked.actor && conditionsOnRollsMode(asked.table.map.campaign.automation) === 'auto' && hasKnack(traitModifiers(asked.actor.statBlock, asked.actor.name ?? ''), 'critSurprised');
  const surprised = (hasKnack(mods, 'critSurprised') || ownCrit) && (asked.member.role === 'GM' || asked.seen?.tokenIds.has(token.id) === true)
    && getCombatState(campaignId).combatants.some((c) => c.tokenId === token.id && c.surprised);
  const byState: CombatAutomatic[] = [...(request.autoCrit ? await autoCritOf(asked, token) : []), ...(surprised ? [{ result: 'critical' as const, reason: 'Surprised' }] : [])];
  const result = attackResult(event.roll, ac, critMin, byState.length > 0);
  target.outcome = result.outcome;
  const blunted = result.critical && await bluntedBy(campaignId, event, token, audience.event);
  if (blunted) {
    result.critical = false;
    target.byTraits = [...(target.byTraits ?? []), `${blunted}: the critical hit is a normal one`];
  }
  if (result.critical) target.critical = true;
  // Named only where it decided: a natural 20 (or the attacker's crit range) is critical on its own.
  if (result.critical && !attackResult(event.roll, ac, critMin).critical) target.automatic = byState;
  // Asked for and not found, on a hit that is no critical: the GMs are told, for theirs to grant by hand.
  else if (request.autoCrit && result.outcome === 'hit' && !result.critical && !blunted) target.automatic = [{ result: 'critical', reason: NOT_CONFIRMED, hidden: true }];
  // A miss its attacker may still turn into a hit keeps what it would deal (missToHit; dieOnAttack, whose die may be given after this).
  const mayHit = target.outcome === 'miss' && !!actorSheet;
  if (request.damage && mode !== 'manual' && (target.outcome !== 'miss' || mayHit)) {
    // What the hit deals besides, where the request left it out (services/hitFollowUps.ts).
    const fewer = actorSheet || event.siege ? null : await halfSwarm(campaignId, asked.actor, request);
    if (fewer) target.byTraits = [...(target.byTraits ?? []), `Half its hit points or fewer: ${fewer.expression} damage`];
    const damage = event.siege ? request.damage : await withPlainDamage(campaignId, asked.actor, fewer ? { ...request, damage: fewer } : request, await campaignEffectsMode(campaignId), event.opportunity === true, event.ranFt);
    const traits: HitTraits = {
      ...spellTraits(!!request.spell), ...(!request.spell && { attack: true }),
      // A creature's own trait is read here: its player's page is not sent the stat block. A sheet's attacks, a form's too, say it themselves.
      ...((request.traits?.magical || (!request.spell && !asked.actor?.characterId && magicWeaponsTrait(asked.actor?.statBlock))) && { magical: true }),
      ...(request.traits?.silvered && { silvered: true }), ...(request.traits?.adamantine && { adamantine: true }),
    };
    const hit: CombatHit = {
      by: asked.member.userId, damage, traits, ...(request.weaponAttack && { weaponAttack: request.weaponAttack }), ...(request.knockOut && { knockOut: true as const }),
      ...(cast?.empowered && { empowered: cast.empowered }), ...(cast?.overchannel && { overchannel: true as const }),
      ...(request.typed && { typed: true as const }), ...at,
    };
    // Real dice throw the damage too, where there is a die to throw.
    const stops = request.stopAfterHit || asksDamage(hit);
    if (target.critical && actorSheet) setCritDice(hit, mods, actorSheet.data);
    if (mayHit) event.missed = hit;
    // One whose d20, critical hit or target a reaction can change stops too: its damage follows what stands.
    else if (!atOnce && (stops || (await canChangeHit(campaignId, event, token)))) {
      event.hit = { ...hit, ...(!stops && { goesOn: true as const }) };
      if (await openReactionWindow(io, campaignId, event, at, 'ac')) return true;
      if (stops) {
        await waitForDamage(io, campaignId, event);
        return true;
      }
      delete event.hit;
      await rollHit(io, asked, event, hit, token, audience.event);
    } else await rollHit(io, asked, event, hit, token, audience.event);
  }
  if (atOnce) await settle(io, campaignId, event);
  else if (!(await openReactionWindow(io, campaignId, event, at)) && !(await openMissedWindow(io, asked, event, request, token, at))) await settleHit(io, campaignId, event);
  return true;
}

/** The attack's damage where the entry's text lowers it for an attacker with half its hit points or fewer, a swarm (creatureTraits.ts halvedDice); null for any other. */
async function halfSwarm(campaignId: string, actor: Token | null, { damage, weapon }: CombatAttackRequest): Promise<NonNullable<CombatAttackRequest['damage']> | null> {
  if (!actor || !damage || !weapon?.name) return null;
  const full = damage.parts ?? [{ expression: damage.expression, type: null }];
  const { exact, texts } = entryTexts(actor.statBlock, weapon.name);
  if (!exact && texts.length > 1) return null;
  const [dice = null, ...others] = texts.map((text) => halvedDice(text, full.map((p) => p.expression), actor.hp));
  // Two entries of one full name, an action and a legendary one: lowered only where both say the same.
  if (others.some((o) => JSON.stringify(o) !== JSON.stringify(dice))) {
    await tellGms(campaignId, weapon.name, `${weapon.name}: ${tokenDisplayName(actor)} has several entries of this name, which differ at half its hit points or fewer. The full damage is rolled: lower it by hand if it should be.`, actor.id);
    return null;
  }
  if (!dice) return null;
  const parts = full.map((p, i) => ({ ...p, expression: dice[i] }));
  return { ...damage, expression: parts.map((p) => p.expression).join('+'), ...(damage.parts && { parts }) };
}

/**
 * A critical hit's own extra dice (Brutal Critical, Savage Attacks). One for a weapon counts only where the request marks the damage
 * as a melee weapon's and names its range (up to 10 ft is melee: attacks.ts attackFits); one for `any` attack, a spell's or a ranged one's too.
 */
export function setCritDice(hit: CombatHit, mods: readonly SourcedModifier[], sheet: unknown): void {
  const weapon = hit.weaponAttack && typeof hit.weaponAttack.range === 'number' && hit.damage.weapon && !hit.traits.spell ? hit.weaponAttack : null;
  const counted = weapon ? mods : mods.filter(({ modifier: m }) => m.kind === 'critDice' && m.on === 'any');
  const { count } = critDiceOf({ ...weapon, damageType: hit.damage.parts?.[0]?.type }, counted, sheet);
  if (count > 0) hit.critDice = count;
  else delete hit.critDice;
}

/** Whether a third d20 is rolled with this attack's advantage (model.ts KNACKS `bestOfThree`): a spell's, or a weapon's with another ability than Strength. */
async function rollsThird({ actor, member: { campaignId }, table }: Asked, request: CombatAttackRequest, expression: string): Promise<boolean> {
  if (!actor || !/^\s*2d20kh1(?!\w)/i.test(expression) || conditionsOnRollsMode(table.map.campaign.automation) !== 'auto') return false;
  const ability = request.weaponAttack?.ability;
  return (!!request.spell || (!!ability && ability !== 'str')) && hasKnack(await attackerModifiers(campaignId, actor), 'bestOfThree');
}

/** What makes a critical hit against `token` a normal one: its feature (`noCriticals`) or the adamantine armor it wears; null for nothing. An effect hidden from the players counts in a roll the GMs alone read; of any other they are told. */
async function bluntedBy(campaignId: string, event: CombatEvent, token: Token, audience?: CombatRoll['audience']): Promise<string | null> {
  const { open, hidden } = await bluntingOf(campaignId, token);
  if (open) return open;
  const sheet = (await sheetOf(campaignId, token))?.data;
  if (sheet && !formOf(sheet) && wearsAdamantine(sheet)) return 'Adamantine armor';
  if (!hidden || !(await anyReads(campaignId, audience ?? (await audiences(campaignId, event)).event))) return hidden ?? null;
  await tellBluntKept(campaignId, hidden, token, tokenDisplayName(token));
  return null;
}

/** Whether a reaction can still change this hit before its damage is rolled: a new d20, a critical hit made a normal one, another creature hit. */
const beforeDamage = (event: CombatEvent, { hook }: ReactionOption): boolean =>
  (hook.do === 'reroll' ? typeof event.roll?.face === 'number' : !event.damage && (hook.do === 'elsewhere' || (hook.do === 'normal' && event.targets[0].critical === true)));

/** Whether the creature hit, or one that acts for it, has such a reaction left. */
async function canChangeHit(campaignId: string, event: CombatEvent, token: Token): Promise<boolean> {
  const [{ rules }, rows] = [await campaignSettings(campaignId), await mappingRows()];
  const fits = (o: ReactionOption) => beforeDamage(event, o);
  return (await reactionsOf(campaignId, token, 'hit', rules, rows)).some(fits) || (await protectorsOf(campaignId, event, 'allyHit', event.targets, rules, rows, fits)).length > 0;
}

/** The lowest d20 of this attack that is a critical hit on `target` (critRangeOf). A range against that creature alone counts as its dice do (againstSent); the GMs are told where it would have made `face` one. */
export async function critMinAgainst(campaignId: string, event: CombatEvent, actor: Token, target: Token, mods: readonly SourcedModifier[], face: number | null | undefined, audience?: CombatRoll['audience']): Promise<number | undefined> {
  const by = { against: [target.id, target.characterId], spell: !!event.spell };
  const min = critRangeOf((await againstSent(campaignId, target, mods, audience ?? (await audiences(campaignId, event)).event)).mods, by)?.min;
  const full = critRangeOf(mods, by);
  if (full && face && face >= full.min && face < (min ?? 20)) await tellGms(campaignId, full.from, `${full.from}: the ${face} on the d20 of ${tokenDisplayName(actor)} would be a critical hit, which is left out: ${tokenDisplayName(target)} is hidden from players who read it. Count it by hand.`, actor.id);
  return min;
}

/**
 * The dice effects on the attacker add to its attack roll or take off it (Bless, Bane), from its sheet and the table's effects
 * on it. As a save counts them (effectClock.ts rollRowSave): a roll any player reads leaves a GM-only effect out whole, one the
 * GMs alone read counts it.
 * shortcut: the name of an aura's die is the GMs' alone, as its row names it only to who is sent its holder (effects.ts
 * projectEffects); read the row's source here if a player ever has to read it.
 */
async function effectDice(asked: Asked, event: CombatEvent, request: CombatAttackRequest, target: Token, actorSheet: { data: unknown } | null, audience: CombatRoll['audience']): Promise<Array<Omit<CombatRollDice, 'total'>>> {
  const { actor, member, table } = asked;
  if (!actor) return [];
  const held = await heldOn(member.campaignId, actor);
  const read = held.some((h) => h.hidden) && (await prisma.campaignMembership.findMany({ where: { campaignId: member.campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } })).some((m) => audience(m.userId, m.role));
  const counted = held.filter((h) => !h.hidden || !read);
  const sheet = actorSheet?.data;
  const all = collectModifiers({ sheet, applied: counted.map((h) => h.effect), mind: formOf(sheet)?.mind });
  const { mods, kept } = await againstSent(member.campaignId, target, all, audience);
  const kind = request.spell ? 'spell' : event.attackKind ?? await attackKindOf(member.campaignId, table, request, actor, target, sheet);
  const targets: StatTarget[] = [...(kind ? [`attack.${kind}` as const] : []), 'attack.all'];
  await tellDiceKept(member.campaignId, kept, (t) => targets.includes(t), 'attack', actor, target);
  return mods.flatMap((m) => rollDiceTerms(targets, [m], sheet, true).map(({ dice }) => {
    const row = counted.find((h) => h.effect.modifiers?.includes(m.modifier));
    const from = !row ? 'sheet' as const : row.hidden || row.effect.source.kind === 'area' ? 'dm' as const : 'table' as const;
    return { name: m.effectName, dice, from };
    // The unnamed ones first: the log takes the last free die for each named one (rollEntry.ts sourced).
  })).slice(0, EFFECT_DICE_MAX).sort((a, b) => Number(b.from === 'dm') - Number(a.from === 'dm'));
}

/** What sight gave an attack's d20, as the GMs read it beside the attacker's traits. */
const TARGET_UNSEEN = 'The attacker does not see the target: disadvantage';
const ATTACKER_UNSEEN = 'The target does not see the attacker: advantage';

/** Whether attacks on this creature have no advantage (Elusive), by what the asker may know of; `unseen`: or none for an attacker it does not see. */
async function allowsNoAdvantage({ member: { campaignId }, seen }: Asked, token: Token, unseen = false): Promise<boolean> {
  const against = collectModifiers({ sheet: (await sheetOf(campaignId, token))?.data, applied: (await heldOn(campaignId, token)).filter((h) => !seen || !h.hidden).map((h) => h.effect) });
  return (unseen && hasKnack(against, 'noUnseenAdvantage')) || rollReasons({ kind: 'attackAgainst' }, against, {}).some((r) => r.effect === 'noAdv' && !r.conditional);
}

/**
 * The attack with what sight gives its d20 (SRD 5.1, Unseen Attackers and Targets; services/stealth.ts attackSight): disadvantage
 * against a target the attacker does not see, advantage where the target does not see the attacker, both cancelling, each once with
 * what the asker's page counted. Where `conditionsOnRolls` is auto and the asker did not settle the d20; `unseen`: why, for the GMs alone.
 * Not for an opportunity attack: its mover was in sight where it left the reach, and may stand behind a wall by now.
 */
async function bySight(asked: Asked, event: CombatEvent, request: CombatAttackRequest, token: Token): Promise<{ request: CombatAttackRequest; unseen: string[] }> {
  const { actor, member, table } = asked;
  const plain = { request, unseen: [] };
  if (!actor || event.opportunity || request.roll.settled || conditionsOnRollsMode(table.map.campaign.automation) !== 'auto' || (table.map.campaign.gameSystem ?? 'FIFTH_EDITION') !== 'FIFTH_EDITION') return plain;
  const sight = await attackSight(member, table.map.id, actor.id, token.id, event.secret);
  if (!sight) return plain;
  const adv = sight.attackerUnseen && !(await allowsNoAdvantage(asked, token, true));
  const roll = withModes(request.roll, { adv, dis: sight.targetUnseen });
  return { request: { ...request, roll }, unseen: [...(sight.targetUnseen ? [TARGET_UNSEEN] : []), ...(adv ? [ATTACKER_UNSEEN] : [])] };
}

/**
 * An attack's d20 with the advantage of the actor's stat block traits (Pack Tactics; its form's in a form, as evadesSave
 * reads them), or null where they change nothing: with `conditionsOnRolls` not auto, a d20 the asker `settled` or that has
 * advantage already, a target attacks have no advantage on (Elusive). The allies are those every player who reads the
 * roll is drawn (seenBy: not one obscured, under the manual fog or out of their sight), as the d20 would tell of a hidden one: the GMs
 * are told where that leaves it out. An ally's sheet says whether it is down or incapacitated where it has one.
 */
async function traitAttack(asked: Asked, token: Token, request: CombatAttackRequest, actorSheet: { data: unknown } | null, audience: CombatRoll['audience']): Promise<{ expression: string; traits: string[] } | null> {
  const { actor, table, seen } = asked;
  const { campaignId } = asked.member;
  const [, d20, rest] = /^\s*(1d20|2d20kl1)(?!\w)(.*)$/i.exec(request.roll.expression) ?? [];
  if (!actor || !d20 || request.roll.settled || conditionsOnRollsMode(table.map.campaign.automation) !== 'auto' || (seen && !seen.tokenIds.has(token.id))) return null;
  const form = actorSheet ? await formCreatureOf(actorSheet.data) : null;
  const [block, called] = actorSheet ? [form?.statBlock, form?.name ?? ''] : [actor.statBlock, actor.name ?? ''];
  const noted = creatureTraits(block, called).some((t) => t.asks?.some((a) => a.on.kind === 'attack'));
  if (!noted && !traitModifiers(block, called).some(({ modifier: m }) => m.kind === 'roll' && m.on.kind === 'attack') && !recklessTrait(block)) return null;
  const map = { ...frameOf(table.map), gridType: table.map.gridType as GridType, tokens: [] };
  const readers = (await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } })).filter((m) => audience(m.userId, m.role));
  const drawn = await seenBy(campaignId, readers);
  const [own, held] = await Promise.all([heldOn(campaignId, actor), heldOn(campaignId, token)]);
  const kind = request.spell ? null : await attackKindOf(campaignId, table, request, actor, token, actorSheet?.data);
  const hp = (await hitPointsOf(campaignId, token))?.hp;
  // `open`: what the players who read the roll may know of; else all that holds.
  const factsAmong = async (creatures: readonly Token[], open: boolean) => {
    const tokens = await Promise.all(creatures.map(async (t) => {
      // The GM's own attack counts DM-only conditions too, as autoCritOf does.
      const told = seen ? t : { ...t, hiddenConditions: [] };
      const sheet = t.characterId && tokenDistanceFt(t, token, map) <= 5 ? await sheetOf(campaignId, t) : null;
      return sheet && !(await ableToReact(campaignId, t, sheet)) ? { ...told, down: true } : told;
    }));
    const all = !open || readers.length === 0;
    const effects = held.filter((h) => all || !h.hidden).map((h) => ({ effect: h.effect, targetTokenId: token.id, sourceTokenId: h.sourceTokenId ?? undefined, sourceCharacterId: h.sourceCharacterId ?? undefined }));
    return traitFacts(actor, { ...token, hp, ...(all && { showHpBar: true }) }, { ...map, tokens, sides: await sidesOf(campaignId, tokens), fight: getCombatState(campaignId) }, effects, kind === null ? undefined : kind === 'melee');
  };
  const reasonsAmong = async (creatures: readonly Token[], open: boolean) => traitReasons(block, called, { kind: 'attack' }, await factsAmong(creatures, open));
  const reasons = await reasonsAmong(table.tokens.filter((t) => t.id === token.id || readers.every((m) => drawn.get(m.userId)?.tokenIds.has(t.id))), true);
  // The DM's switch for its Reckless, for its melee attacks on its own turn (effects/attacks.ts recklessEffect, put on from the token's menu).
  const fight = getCombatState(campaignId);
  const wild = !actorSheet && kind === 'melee' && (!fight.active || fight.currentTokenId === actor.id) && recklessTrait(block);
  if (wild && own.some((h) => h.effect.name === RECKLESS && h.effect.source.name === wild)) reasons.push({ label: wild, effect: 'adv' });
  // What hangs on a condition of the text's own is the DM's to judge.
  if (noted) for (const { name, text } of traitNotes(block, called, { kind: 'attack' }, await factsAmong(table.tokens, false))) await tellGms(campaignId, name, traitNoteText(name, tokenDisplayName(actor), 'attack', text), actor.id);
  if (await allowsNoAdvantage(asked, token)) return null;
  if (reasons.length === 0) {
    for (const { label } of await reasonsAmong(table.tokens, false)) await tellGms(campaignId, label, `${label}: ${tokenDisplayName(actor)} would have advantage on this attack, which is left out: ${traitWaitsFor(block, called, label) === 'allyNearTarget' ? 'the creature it has it from' : 'what gives it'} is hidden from players who read the roll.`, actor.id);
    return null;
  }
  // Advantage and disadvantage cancel (SRD 5.1).
  return { expression: `${d20.toLowerCase() === '1d20' ? '2d20kh1' : '1d20'}${rest}`, traits: reasons.map((r) => r.label) };
}

/**
 * Whether the attack is a Small creature's with a heavy weapon (SRD 5.1, Heavy), by the request's properties or the SRD's
 * weapon of that name, where the campaign counts conditions on rolls and the asker did not settle the d20. Its reason is
 * the DMs' (`byTraits`); the attacker reads it in their roll menu (rules/attackAutomation.ts heavyReason).
 */
async function heavyForSmall({ actor, table, member }: Asked, target: Token, request: CombatAttackRequest): Promise<boolean> {
  if (!actor || request.spell || request.roll.settled || conditionsOnRollsMode(table.map.campaign.automation) !== 'auto') return false;
  if (!isHeavy(request.weaponAttack?.properties ?? srdWeaponByName(request.weapon?.name ?? '')?.properties)) return false;
  return (await sizeOf(member.campaignId, actor, target, { ...frameOf(table.map), gridType: table.map.gridType as GridType, tokens: [] })) === 'Small';
}

/** The creature types Protection from Evil and Good and Purity of Spirit name (the tag `byOtherworldly`). */
const OTHERWORLDLY: ReadonlySet<string> = new Set(['aberration', 'celestial', 'elemental', 'fey', 'fiend', 'undead']);
/**
 * Whether something on the target gives this attacker disadvantage for its creature type. Its reason is the DMs' (`byTraits`): the
 * type is theirs to know. A player's own attack counts no effect they are not sent, so that its d20s tell them of none.
 */
async function wardedAgainst({ actor, member: { campaignId }, seen }: Asked, target: Token): Promise<boolean> {
  if (!actor) return false;
  const by = await sheetOf(campaignId, actor);
  const type = knownTypeOf(actor, !!by && (await sheetReadByAll(campaignId, by)), by?.data);
  // An NPC sheet names no type: whether it counts is the DM's to say, and only the DM is told.
  if (type === null ? !by : !OTHERWORLDLY.has(type)) return false;
  const sheet = (await sheetOf(campaignId, target))?.data;
  const ward = collectModifiers({ sheet, applied: (await heldOn(campaignId, target)).filter((h) => !seen || !h.hidden).map((h) => h.effect), mind: formOf(sheet)?.mind })
    .find(({ modifier: m }) => m.kind === 'roll' && m.on.kind === 'attackAgainst' && m.mode === 'dis' && m.when?.includes('byOtherworldly') === true);
  if (!ward) return false;
  if (type !== null) return true;
  await tellGms(campaignId, ward.source.name, `${ward.source.name}: ${tokenDisplayName(actor)} attacks ${tokenDisplayName(target)}. Its creature type is not known: if it is an aberration, celestial, elemental, fey, fiend or undead, the attack has disadvantage.`, target.id);
  return false;
}

/** Whether the attack is made with a lance at a target within 5 feet (SRD 5.1, Special Weapons), where heavyForSmall would count too. */
function lanceTooClose({ actor, table }: Asked, target: Token, request: CombatAttackRequest): boolean {
  if (!actor || request.spell || request.roll.settled || conditionsOnRollsMode(table.map.campaign.automation) !== 'auto') return false;
  return isAwkwardLance(request.weapon?.name, tokenDistanceFt(actor, target, { ...frameOf(table.map), gridType: table.map.gridType as GridType, tokens: [] }));
}

/** Roll a hit's damage, with `riders` after the attack's own in its name, and fill what the target takes of it; false where it could not be rolled. */
async function rollHit(io: Server, asked: EventRoller, event: CombatEvent, hit: CombatHit, token: Token, audience: CombatRoll['audience'], damage: CombatHit['damage'] & { typed?: true } = hit.damage, riders: readonly string[] = []): Promise<boolean> {
  const { campaignId } = asked.member;
  const [target] = event.targets;
  const own = labelOf(event.spell?.name ?? event.weapon?.name) ?? 'Attack';
  const all = [own, ...riders].join(' + ');
  // A roll's purpose has a limit (validators/diceLimits.ts): too many riders for it go unnamed.
  const name = all.length <= MAX_ROLL_CHARACTER_NAME_LENGTH ? all : own;
  const rolled = await rollDamage(io, asked, event.id, audience, damage, name, target.critical === true, event.secret, hit.traits, hit.critDice, hit, eitherReroll(await gripReroll(asked.actor, event, hit), await lowDieAgain(campaignId, asked.actor, hit)), damage.typed ? undefined : await diceTwice(campaignId, asked.actor, event, hit));
  if (!rolled) return false;
  event.damage = rolled;
  if (hit.knockOut) target.knockOut = true;
  const acts = (await campaignEffectsMode(campaignId)) !== 'manual';
  // A reaction taken before the damage was rolled may have settled a share of it.
  await damageTarget(campaignId, event, token, target, partsAfterReactions(rolled.parts, target.reactions), 'half', hit.traits, acts, hit.knockOut === true);
  return true;
}

/** The turn each creature last rolled a weapon's dice twice in, by campaign and token (diceTwice). */
const rolledTwice = new Map<string, string>();

/**
 * The feature that rolls this melee weapon hit's own dice twice (model.ts `weaponDiceTwice`), once a turn; outside a fight, each time.
 * shortcut: it goes to the first such hit of a turn, and a restart of the server forgets it; ask on the hit once players want to save it.
 */
async function diceTwice(campaignId: string, actor: Token | null, event: CombatEvent, { damage, weaponAttack, turnId }: CombatHit): Promise<string | undefined> {
  if (!actor || event.spell || !damage.weapon || weaponAttack?.thrown || !/^\d*d\d/i.test(damage.parts?.[0]?.expression ?? damage.expression)) return undefined;
  const key = `${campaignId}:${actor.id}`;
  if (turnId && rolledTwice.get(key) === turnId) return undefined;
  const by = (await attackerModifiers(campaignId, actor)).find((m) => m.modifier.kind === 'weaponDiceTwice' && !m.modifier.oneOf)?.source.name;
  if (by && turnId) rolledTwice.set(key, turnId);
  return by;
}

/** The turn each creature last rolled a low die again in (lowDieAgain), as `rolledTwice`. */
const rolledLowAgain = new Map<string, string>();

/** An attack's one low die rolled again, a weapon's or a spell's (model.ts `weaponDiceTwice` with `oneOf`): the first of its own at its middle or below, once a turn. shortcut: the server picks the die, as for Empowered Spell. */
async function lowDieAgain(campaignId: string, actor: Token | null, { damage, turnId }: CombatHit): Promise<CombatRoll['reroll'] | undefined> {
  const own = damage.parts?.[0];
  if (!actor || !own?.type || !/^\d*d\d/i.test(own.expression)) return undefined;
  const key = `${campaignId}:${actor.id}`;
  if (turnId && rolledLowAgain.get(key) === turnId) return undefined;
  const by = (await attackerModifiers(campaignId, actor)).find((m) => m.modifier.kind === 'weaponDiceTwice' && m.modifier.oneOf === own.type)?.source.name;
  if (!by) return undefined;
  const again = empoweredReroll(1, by);
  return (sides, value, at) => {
    const reason = at.term === 0 ? again(sides, value) : null;
    if (reason && turnId) rolledLowAgain.set(key, turnId);
    return reason;
  };
}

/** The first of two rerolls that has a reason; undefined for none. */
const eitherReroll = (a: CombatRoll['reroll'], b: CombatRoll['reroll']): CombatRoll['reroll'] => (a && b ? (sides, value, at) => a(sides, value, at) ?? b(sides, value, at) : a ?? b);

/** Whether a hit made with a typed d20 has damage dice its player throws too. Overchannel's most damage is thrown by nobody. */
const asksDamage = ({ typed, overchannel, damage }: CombatHit): boolean => typed === true && !overchannel && /d\d/i.test(damage.expression);

/** The hit stands and its damage is asked for: the event waits for `combat.damage` or the GM's `combat.resolve`. */
async function waitForDamage(io: Server, campaignId: string, event: CombatEvent): Promise<void> {
  noteHit(campaignId, event);
  event.stage = 'rolled';
  event.awaitsDamage = true;
  await storeEvent(campaignId, event);
  await sendCombatEvent(io, campaignId, event);
}

/** A spell's or weapon's name as a roll's label may carry it: one under three characters is not taken out of a roll's text (logVisibility.ts withoutNames), so the event alone does. */
const labelOf = (name: string | undefined) => (name && [...name].length >= 3 ? name : undefined);

/** The target's conditions as players are sent them (its DM-only ones and a GM-only effect's left out), and how far `from` is; `all` counts those too. */
async function stateOf(campaignId: string, table: Asked['table'], from: Token, token: Token, all = false) {
  const held = (await heldOn(campaignId, token)).map((h) => ({ effect: h.effect, targetTokenId: token.id, ...(h.hidden && !all && { hidden: true as const }) }));
  const map = { ...frameOf(table.map), gridType: table.map.gridType as GridType, tokens: [] };
  return targetContext(from, all ? { ...token, hiddenConditions: [] } : token, map, held);
}

/**
 * The conditions that make a hit on this target a critical one, as the server finds them (rules/targetContext.ts
 * autoCritReason), empty where the client's finding does not hold. A player's attack counts only what they are sent of
 * the target, so its answer tells them no DM-only condition; a GM's counts those too, each marked `hidden`.
 */
async function autoCritOf(asked: Asked, token: Token): Promise<CombatAutomatic[]> {
  const { actor, member, table } = asked;
  if (!actor || (member.role !== 'GM' && asked.seen?.tokenIds.has(token.id) !== true)) return [];
  const told = await stateOf(member.campaignId, table, actor, token);
  const state = member.role === 'GM' ? await stateOf(member.campaignId, table, actor, token, true) : told;
  return state.conditions.filter((c) => autoCritReason({ conditions: [c], distanceFt: state.distanceFt })).map((c) => ({
    result: 'critical', reason: c.charAt(0).toUpperCase() + c.slice(1), ...(!told.conditions.includes(c) && { hidden: true as const }),
  }));
}

/**
 * Great Weapon Fighting's rerolls (a feature's `weaponOnly` damage reroll, rules/fifthEdition.ts rerollsFor) on a melee
 * weapon held in two hands (`damage.weapon`, a range up to 10 ft, `weaponAttack.twoHanded`), on the weapon's own dice
 * only: the dice terms of the first damage part, which begins the roll as the client builds it; a rider's dice after it
 * (Divine Smite) are never rerolled. A critical hit doubles those terms and adds its extra dice to the first, so they
 * stay the first ones. Read where the dice service reads a character's rerolls (a player's attack with their sheet,
 * rollFor), whoever ends the wait for its damage. Undefined where none applies, or where the roll does not begin with the weapon's part.
 */
async function gripReroll(actor: Token | null, event: CombatEvent, { damage, weaponAttack }: CombatHit): Promise<CombatRoll['reroll'] | undefined> {
  const range = weaponAttack?.range;
  if (!damage.weapon || !weaponAttack?.twoHanded || weaponAttack.thrown || typeof range !== 'number' || range > 10 || event.spell) return undefined;
  if (!actor?.characterId || !event.byPlayer) return undefined;
  // Without parts nothing says which dice are the weapon's own: a rider's may stand in the expression too.
  const own = damage.parts?.[0]?.expression;
  if (!own) return undefined;
  if (!damage.expression.startsWith(own) || !/^(?:$|[+-])/.test(damage.expression.slice(own.length))) return undefined;
  const rules = rerollsFor((await featuresOf(actor.characterId)).filter((f) => f.reroll?.weaponOnly), 'damage', true);
  const terms = (own.match(/\d*d\d+/gi) ?? []).length;
  if (rules.length === 0 || terms === 0) return undefined;
  return (sides, value, at) => (at.term < terms ? rerollReason(rules, sides, value, damage.parts?.[0]?.type) : null);
}

/**
 * The saves of a save request: a creature with no player is rolled now; a player's creature waits for its player. In a
 * secret event the server rolls them all: its player is sent no event to answer (services/combatEventView.ts), so a
 * prompt would stay open; answerSave refuses a player's answer to one.
 */
async function askSaves(io: Server, asked: Asked, event: CombatEvent, request: CombatSaveRequest, mode: ReturnType<typeof attackDamageMode>, audience: Awaited<ReturnType<typeof audiences>>, cast: CastDice | null, atOnce: boolean): Promise<void> {
  const campaignId = asked.member.campaignId;
  if (request.damage && mode !== 'manual') {
    const { damageFor } = event;
    const reads = damageFor ? Object.assign((userId: string | undefined, role: string | undefined) => role === 'GM' || (!!userId && damageFor.includes(userId) && audience.event(userId, role)), { namedTo: audience.event.namedTo }) : audience.event;
    const rolled = await rollDamage(io, asked, event.id, reads, request.damage, labelOf(request.spell?.name ?? event.feature?.name) ?? 'Save', false, event.secret, spellTraits(!!request.spell), 0, cast);
    if (rolled) event.damage = rolled;
  }
  const players = await playersOf(campaignId);
  for (const target of event.targets) {
    const token = asked.table.tokens.find((t) => t.id === target.creature.tokenId)!;
    // One the feature leaves out: a success to everyone but the DM.
    if (target.leftOut) target.outcome = 'success';
    // Careful Spell, Sculpt Spells: a success with no roll, never asked of its player.
    else if (target.passedBy) {
      target.outcome = 'success';
      await saveDamage(campaignId, event, target, token);
    } else if (asksPlayer(event, token, players)) target.pending = true;
    else await rollSave(io, campaignId, event, target, token, undefined, audience.target(token.id), asked.table.tokens);
  }
  await storeEvent(campaignId, event);
  for (const target of event.targets.filter((t) => t.pending)) await promptSave(io, campaignId, event, target, asked.table.tokens);
  if (event.targets.some((t) => t.pending)) {
    await sendCombatEvent(io, campaignId, event);
    return offerBeforeSaves(io, campaignId, event);
  }
  if (atOnce || !(await openSavedWindow(io, campaignId, event))) await settle(io, campaignId, event);
}

const playersOf = async (campaignId: string): Promise<ReadonlySet<string>> =>
  new Set((await prisma.campaignMembership.findMany({ where: { campaignId, role: 'PLAYER' }, select: { userId: true } })).map((m) => m.userId));
/** Whether this creature's save waits for its player. */
const asksPlayer = (event: CombatEvent, token: Token, players: ReadonlySet<string>): boolean => !!token.controlledBy && players.has(token.controlledBy) && !event.secret && !objectOf(token);

/** Whether an event is aimed at one creature alone: one target, no area, and no ray or beam of several (each is an event of its own, of one `groupId`). */
async function aimedAtOne(campaignId: string, { targets, area, spell, groupId }: CombatEvent): Promise<boolean> {
  if (targets.length !== 1 || area) return false;
  const row = spell && await spellRowOf(campaignId, { name: spell.name, ...(spell.id && { id: spell.id }) });
  // An attack whose count nobody knows (no row, beams by a level) may have others beside it.
  return !row?.area && (!groupId || (!!row && raysOf(row, { slotLevel: spell?.slotLevel ?? undefined }, null, false) === 1));
}

/** What the event's save is against, for this creature; `told`: whether every player who reads it is sent who casts, `tell`: the GMs are told what stays out of it (casterTags). */
const saveTagsFor = async (campaignId: string, event: CombatEvent, token: Token, told: boolean, tell: boolean): Promise<SaveTags> => ({
  ...(await eventSaveTags(campaignId, event)),
  ...((await aimedAtOne(campaignId, event)) && { onlyTarget: true }),
  ...(await casterTags(campaignId, event, token, told, tell)),
});
const eventSaveTags = async (campaignId: string, event: CombatEvent) => saveTags({ spell: !!event.spell, named: event.spell?.name, damage: event.damage?.parts.map((p) => p.type), effect: event.spell ? spellEffectFor(event.spell.name, await spellRowsInPlay(campaignId, event.spell)) : readEffects([event.feature?.effect])?.[0] });

/**
 * What a siege tower the creature is in adds to its Dexterity save (SRD 5.1, Cover), of the map's `tokens` the caller holds;
 * undefined for none. Against an area it counts from its centre, else from the actor. Not where the spell's text says that
 * cover does not help (Sacred Flame).
 */
async function siegeSaveCover(campaignId: string, event: CombatEvent, token: Token, ability: AbilityKey, tokens: readonly Token[]): Promise<{ label: string; amount: number } | undefined> {
  if (ability !== 'dex' || objectOf(token) || !siegeCover(tokens, token, null)) return undefined;
  const { area } = event;
  const actor = tokens.find((t) => t.id === event.actor?.tokenId);
  const frame = area && await prisma.map.findUnique({ where: { id: area.mapId }, select: GRID_FRAME_SELECT });
  const level = siegeCover(tokens, token, area && frame ? (t) => {
    const middle = tokenCentre(t, frame);
    return Math.abs(area.anchorX - middle.x) < (t.size.width * frame.gridSize) / 2 && Math.abs(area.anchorY - middle.y) < (t.size.height * frame.gridSize) / 2;
  } : actor ? (t) => insideWeapon(actor, t) : null);
  if (!level) return undefined;
  const row = event.spell && await spellRowOf(campaignId, { name: event.spell.name, ...(event.spell.id && { id: event.spell.id }) });
  if (/\bno benefit from cover\b/i.test(row?.description ?? '')) return undefined;
  return { label: coverLabel(level, 'Dex save'), amount: COVER_BONUS[level] };
}

/** Roll one target's save (the server, or its player as `asked` says) and fill its outcome and damage. */
async function rollSave(io: Server, campaignId: string, event: CombatEvent, target: CombatTarget, token: Token, answer: { roller?: CombatMember; face?: number; typed?: TypedRoll; ability?: AbilityKey } | undefined, audience: SaveAudience, /** The map's. */ tokens: readonly Token[]): Promise<void> {
  if (event.against?.kind !== 'dc') return;
  const { dc, abilities } = event.against;
  const row = { targetCharacterId: token.characterId ?? null, targetTokenId: token.id, hidden: event.secret };
  const tags = await saveTagsFor(campaignId, event, token, audience.actorTold, true);
  const disadvantage = target.disadvantage ?? await spellHinder(campaignId, event, token, audience.actorTold, true, await anyReads(campaignId, audience));
  const saddle = event.feature?.unseat ? await saddleAdvantage(campaignId, token) : undefined;
  // A choice of ability: the pick (checked by answerSave), else the best bonus.
  const ability = abilities ? answer?.ability ?? await bestSaveAbility(campaignId, row, abilities, disadvantage, tags, answer?.roller?.role !== 'PLAYER' && !(await anyReads(campaignId, audience))) : event.against.ability;
  if (abilities) target.ability = ability;
  // The DC stays out of the roll's label: the log is sent to people the DC is kept from (rollRowSave is given none). So
  // does the spell where someone who reads the roll is not sent who cast it.
  const saved = await rollRowSave(io, campaignId, row, ability, (audience.actorTold && (event.spell?.name ?? event.feature?.name)) || 'Save', null, await siegeSaveCover(campaignId, event, token, ability, tokens), {
    ...(answer?.roller && { roller: answer.roller }), ...(answer?.face !== undefined && { face: answer.face }), ...(answer?.typed && { typed: answer.typed }),
    ...(disadvantage && { disadvantage }), ...(saddle && { advantage: saddle }),
    combat: { combatEventId: event.id, audience, ...(token.nameHidden && { tokenId: token.id }) }, tags,
  });
  delete target.pending;
  if (saved?.traits?.length) target.byTraits = saved.traits;
  if (saved?.traitsNotRolled?.length) target.traitsNotRolled = saved.traitsNotRolled;
  if (!saved) {
    target.outcome = null;
  } else {
    if (saved.rollId && saved.total !== null) target.roll = { rollId: saved.rollId, total: saved.total, face: saved.face ?? null, ...(saved.secret && { secret: true as const }) };
    // No total: a condition decided it (rollRowSave's autoFail / autoSuccess).
    target.outcome = saveResult(saved.total, dc, saved.total === null && saved.passed !== null ? (saved.passed ? 'success' : 'fail') : null);
    if (saved.total === null && saved.passed === false && saved.named.length > 0) target.automatic = await autoFailOf(campaignId, event, token, saved.named);
  }
  await saveDamage(campaignId, event, target, token);
}

/** The caster's feature that gives this creature disadvantage on its save against the spell (services/spellHinder.ts). `told` and `tell` as casterTags has them. */
async function spellHinder(campaignId: string, event: CombatEvent, token: Token, told: boolean, tell: boolean, reads = true): Promise<string | undefined> {
  if (event.feature?.hinders) return typeHinder(campaignId, event, token, tell, reads);
  const caster = event.spell && event.actor ? (await eventTokens(campaignId, event)).find((t) => t.id === event.actor!.tokenId) : undefined;
  return caster && hinderedBy(campaignId, caster, token, { told, open: !event.secret, tell });
}

/**
 * The feature whose save creatures of this one's type make with disadvantage, by name. A type is the DM's to know: where a player reads the save (`reads`) and the
 * sheet of the creature is not one every member reads, it stays out of the roll and the DM is told.
 */
async function typeHinder(campaignId: string, event: CombatEvent, token: Token, tell: boolean, reads: boolean): Promise<string | undefined> {
  const { name, hinders } = event.feature!;
  const own = await sheetOf(campaignId, token);
  const type = creatureTypeOf(token, own?.data);
  if (!type || !hinders!.some((t) => t.trim().toLowerCase() === type)) return undefined;
  if (event.secret || !reads || (own && (await sheetReadByAll(campaignId, own)))) return name;
  if (tell) await tellModeKept(campaignId, name, 'disadvantage', token);
  return undefined;
}

/** What a save's features can wait on about who cast the spell. */
const CASTER_TAGS = ['vsFiendUndeadSpell', 'vsSpellWithin5ft', 'vsAuraHolder', 'vsMarked'] as const;
/** Dice on a save against the creature a state names. */
const marksSave = ({ modifier: m }: SourcedModifier): boolean => m.kind === 'bonus' && !!m.dice && m.target.startsWith('save.') && m.when?.includes('vsMarked') === true;

/**
 * What about the caster gives this save advantage: a fiend or an undead (Holy Nimbus), or within 5 feet; or disadvantage: the
 * creature stands in an aura of the caster's own that says so, for a feature's save too; or dice: the caster is the one
 * the creature's own state names, whatever asks. Asked only where something
 * on the creature waits for it. A type is the DM's to know: where it is not known, or a player who reads the save is not sent
 * the caster (not `told`), the DM alone is told.
 */
async function casterTags(campaignId: string, event: CombatEvent, token: Token, told: boolean, tell: boolean): Promise<SaveTags> {
  const sheet = (await sheetOf(campaignId, token))?.data;
  const held = (await heldOn(campaignId, token)).map((h) => h.effect);
  const mods = collectModifiers({ sheet, applied: held, mind: formOf(sheet)?.mind });
  const waiting = CASTER_TAGS.filter((tag) => !!event.spell || tag === 'vsMarked' || (tag === 'vsAuraHolder' && !!event.feature)).flatMap((tag) => {
    const by = tag === 'vsMarked' ? mods.find(marksSave) : mods.find(({ modifier: m }) => m.kind === 'roll' && m.on.kind === 'save' && m.when?.includes(tag) === true);
    return by ? [{ tag, name: by.source.name }] : [];
  });
  const table = waiting.length > 0 && event.actor ? await tableMap(campaignId, event.targets[0].creature.mapId, event.announced?.stood) : null;
  const caster = table?.tokens.find((t) => t.id === event.actor!.tokenId);
  if (!table || !caster) return {};
  const own = await sheetOf(campaignId, caster);
  const type = knownTypeOf(caster, !!own && (await sheetReadByAll(campaignId, own)), own?.data);
  // A secret event's save is the GMs' to read, its prompt the player's.
  const counts = event.secret ? tell : told;
  const tags: SaveTags = {};
  for (const { tag, name } of waiting) {
    const unsure = tag === 'vsFiendUndeadSpell' && type === null;
    if (tag === 'vsAuraHolder' ? !holdersSavedAgainst(held).some((id) => id === caster.id || (!!caster.characterId && table.tokens.some((t) => t.id === id && t.characterId === caster.characterId)))
      : tag === 'vsMarked' ? !againstFoe(mods.filter(marksSave), [caster.id, caster.characterId]).length
      : tag === 'vsFiendUndeadSpell' ? type !== null && type !== 'fiend' && type !== 'undead'
      : tokenDistanceFt(caster, token, { ...frameOf(table.map), gridType: table.map.gridType as GridType, tokens: [] }) > 5) continue;
    if (!unsure && counts) Object.assign(tags, { [tag]: true }, tag === 'vsMarked' && { foe: [caster.id, ...(caster.characterId ? [caster.characterId] : [])] });
    else if (tell && tag === 'vsMarked') await tellDiceKept(campaignId, againstFoe(mods.filter(marksSave), [caster.id, caster.characterId]), () => true, 'save', token, caster);
    else if (tell && unsure) await tellGms(campaignId, name, `${name}: ${tokenDisplayName(token)} has advantage on this save if ${tokenDisplayName(caster)} is a fiend or an undead, which is not known.`, token.id);
    else if (tell) await tellModeKept(campaignId, name, tag === 'vsAuraHolder' ? 'disadvantage' : 'advantage', token);
  }
  return tags;
}

/** What failed a save without a roll, each marked `hidden` unless it is a condition players are sent on that creature (its own feature or an effect that says so is the GM's to tell). */
async function autoFailOf(campaignId: string, event: CombatEvent, token: Token, named: readonly string[]): Promise<CombatAutomatic[]> {
  const table = await tableMap(campaignId, event.targets[0].creature.mapId);
  const told = table ? (await stateOf(campaignId, table, token, token)).conditions : [];
  return named.slice(0, 20).map((reason) => ({ result: 'fail', reason: reason.slice(0, 100), ...(!told.includes(reason.trim().toLowerCase()) && { hidden: true as const }) }));
}

/** What a passed save leaves this target of the damage. Sculpt Spells: the creatures it names take nothing on their success, whatever the spell does on one. */
const onSuccessOf = (event: CombatEvent, target: CombatTarget): 'half' | 'none' | 'full' => (target.passedBy === SCULPT_SPELLS ? 'none' : event.onSuccess?.damage ?? 'half');

async function saveDamage(campaignId: string, event: CombatEvent, target: CombatTarget, token: Token): Promise<void> {
  // Quivering Palm: a failure is no damage, the creature is at 0 hit points whatever it had (dropTarget), also where damage is rolled by hand.
  if (event.feature?.toZero && target.outcome === 'fail') {
    const now = await hitPointsOf(campaignId, token);
    if (!objectOf(token) && (!now || now.hp.current > 0)) target.consequences = [...(target.consequences ?? []).filter((c) => !isZero(c)), { kind: (await zeroRuleOf(campaignId, token)) === 'character' ? 'down' : 'killed', status: 'proposed' }];
    return;
  }
  if (!event.damage) return;
  // An object is unaffected where the save is another than Strength or Dexterity (its success: effectClock.ts saveRoller).
  const ability = target.ability ?? (event.against?.kind === 'dc' ? event.against.ability : null);
  if (objectOf(token) && ability && !objectFailsSave(ability)) return;
  const acts = (await campaignEffectsMode(campaignId)) !== 'manual';
  await damageTarget(campaignId, event, token, target, event.damage.parts, onSuccessOf(event, target), event.damage.traits ?? spellTraits(!!event.spell), acts, false, await evadesSave(campaignId, token, ability));
}

/** The prompt card of a pending save, to the creature's player and the GMs, each as they may read it. */
async function promptSave(io: Server, campaignId: string, event: CombatEvent, target: CombatTarget, tokens: readonly Token[]): Promise<void> {
  const token = tokens.find((t) => t.id === target.creature.tokenId);
  if (!token || !(event.against?.kind === 'dc' || event.askedSaves?.some((s) => !s.answer))) return;
  const prompt = await promptOf(campaignId, event, target, token);
  await emitToTokenPeople(io, campaignId, [token], 'combat.save.prompt', prompt);
}

/** The prompt as the creature's player and as a GM is sent it. */
async function promptOf(campaignId: string, event: CombatEvent, target: CombatTarget, token: Token): Promise<(role: string | undefined) => CombatSavePrompt> {
  const at = event.askedSaves?.findIndex((s) => !s.answer) ?? -1;
  const ofHit = event.askedSaves?.[at];
  const numbers = await playersSeeNumbers(prisma, campaignId);
  const against: { ability: AbilityKey; dc: number; abilities?: AbilityKey[] } | null = event.against?.kind === 'dc' ? event.against : ofHit ?? null;
  // Who asks, by a name the creature's player may know: a creature they are not sent is unknown, and what it casts with it.
  const known = !event.actor || (!!token.controlledBy && await sentToItsPlayers(campaignId, token, event.actor.tokenId));
  const byFor = (role: string | undefined) => event.actor && (role === 'GM' ? event.actor.realName ?? event.actor.name : known ? event.actor.name : UNKNOWN_CREATURE);
  // Real dice: the d20 as rollSave would make it for its player, nothing only the GMs know of. Only a sheet has that switch.
  const d20: NonNullable<CombatSavePrompt['d20']> = {};
  const dice: NonNullable<CombatSavePrompt['dice']> = {};
  const told = known && (!!event.spell || !!token.characterId) && (await audiences(campaignId, event)).target(token.id).actorTold;
  // A secret event's prompt is the player's all the same: nothing of the caster's feature there, as of its tags.
  const disadvantage = target.disadvantage ?? (event.secret ? undefined : await spellHinder(campaignId, event, token, told, false));
  if (token.characterId) {
    const tags: SaveTags = !ofHit ? await saveTagsFor(campaignId, event, token, told, false)
      : { ...Object.fromEntries((ofHit.tags ?? []).map((t) => [t, true])), ...(known && event.actor && await askerTags(campaignId, { targetCharacterId: token.characterId, targetTokenId: token.id }, [event.actor.tokenId], () => true)) };
    const saddle = event.feature?.unseat ? await saddleAdvantage(campaignId, token) : undefined;
    const more = [...(disadvantage ? [{ label: disadvantage, effect: 'dis' as const }] : []), ...(saddle ? [{ label: saddle, effect: 'adv' as const }] : [])];
    for (const ability of against?.abilities ?? [against?.ability ?? 'dex']) {
      const roller = await saveRoller(campaignId, { targetCharacterId: token.characterId, targetTokenId: token.id }, ability, more, false, tags);
      if (roller?.foeDice) dice[ability] = roller.foeDice;
      const ruled = d20Ruling(roller?.mode);
      if (ruled || roller?.plus) d20[ability] = { ...ruled, ...(roller?.plus && { plus: roller.plus }) };
    }
  }
  return (role) => ({
    eventId: event.id, tokenId: target.creature.tokenId, mapId: target.creature.mapId, name: target.creature.name,
    ability: against?.ability ?? 'dex', ...(against?.abilities && { abilities: against.abilities }), dc: role === 'GM' || numbers ? against?.dc ?? null : null, by: byFor(role), spell: (role === 'GM' || known) && event.spell ? event.spell.name : null, ...((role === 'GM' || known) && event.feature && { feature: event.feature.name }), ...((role === 'GM' || (known && event.actor?.name !== UNKNOWN_CREATURE)) && (event.action ?? (ofHit && event.weapon)) && { action: (event.action ?? event.weapon!).name }), ...(ofHit && { at }),
    // That the save has disadvantage is the player's to know: they may roll it at the table.
    ...(disadvantage && { disadvantage: role === 'GM' || known ? disadvantage : UNKNOWN_CREATURE }),
    ...(Object.keys(dice).length > 0 && { dice }),
    ...(Object.keys(d20).length > 0 && { d20 }),
  });
}

/** An attack goes on after its reaction window: what the attacker may pay for on the hit is offered first (services/hitFollowUps.ts), else the event is closed. */
async function settleHit(io: Server, campaignId: string, event: CombatEvent): Promise<void> {
  noteHit(campaignId, event);
  const waits = async () => {
    await storeEvent(campaignId, event);
    await sendCombatEvent(io, campaignId, event);
  };
  if (!(await offerFollowUps(io, campaignId, event, waits))) await settle(io, campaignId, event);
}

/** The attacker answered such an offer: `answer` acts it and closes the card, then the event goes on. One change at a time, as every other of the event. */
export async function goOnAfterOffer(io: Server, card: ReactionOffer, answer: (campaignId: string, event: CombatEvent) => Promise<CombatOutcomeOf>, open: () => boolean): Promise<CombatOutcomeOf> {
  const eventId = card.eventId!;
  return oneAtATime(eventId, async () => {
    const row = await prisma.combatEvent.findUnique({ where: { id: eventId }, select: { campaignId: true } });
    const event = row && await readEvent(row.campaignId, eventId);
    if (!open() || !event || event.stage !== 'awaitingReaction') {
      await endOffer(io, card.id, 'skip', 'dm');
      return refuse('That offer is over');
    }
    const done = await answer(row.campaignId, event);
    if (done.ok) await settleHit(io, row.campaignId, event);
    return done;
  });
}

/** A hit's follow-ups ask a save of a creature whose player throws the dice by hand: the event waits for it with all that follows, as an event of saves does. False where none is asked. */
async function askFollowUpSaves(io: Server, campaignId: string, event: CombatEvent, mode: Awaited<ReturnType<typeof campaignEffectsMode>>): Promise<boolean> {
  const asked = await savesToAsk(campaignId, event, mode).catch((err) => { logger.warn('combat event: no save asked', { err, campaignId, eventId: event.id }); return []; });
  if (asked.length === 0) return false;
  event.askedSaves = asked;
  event.targets[0].pending = true;
  event.stage = 'rolled';
  await storeEvent(campaignId, event);
  await promptSave(io, campaignId, event, event.targets[0], await eventTokens(campaignId, event));
  await sendCombatEvent(io, campaignId, event);
  return true;
}

/** One such save answered: the next one is asked, or the hit goes on with what follows it. */
async function answerFollowUpSave(io: Server, member: CombatMember, event: CombatEvent, answer: CombatSaveAnswer): Promise<CombatOutcomeOf> {
  const { campaignId } = member;
  const at = event.askedSaves?.findIndex((s) => !s.answer) ?? -1;
  const save = event.askedSaves?.[at];
  if (!save || (answer.at !== undefined && answer.at !== at)) return refuse('That save is answered already');
  if (answer.choice === 'pass' && member.role !== 'GM') return refuse('Only the DM can skip the save');
  if ('ability' in answer && answer.ability && answer.ability !== save.ability) return refuse('That save is not made with that ability');
  save.answer = {
    choice: answer.choice, by: { userId: member.userId, role: member.role === 'GM' ? 'GM' : 'PLAYER' },
    ...(answer.choice === 'face' && { face: answer.face }), ...(answer.choice === 'typed' && { total: answer.total, ...(answer.natural && { natural: answer.natural }) }),
  };
  const [target] = event.targets;
  if (event.askedSaves!.every((s) => s.answer)) {
    delete target.pending;
    await settle(io, campaignId, event);
    return { ok: true };
  }
  await storeEvent(campaignId, event);
  await promptSave(io, campaignId, event, target, await eventTokens(campaignId, event));
  await sendCombatEvent(io, campaignId, event);
  return { ok: true };
}

/** Close an event: `resolved`, then applied at once where the campaign's `effects` automation is `auto` (#392) and the GM acts, or where its `playerResults` says so for a player's. */
async function settle(io: Server, campaignId: string, event: CombatEvent, /** The DM resolves it: the app rolls what would be asked. */ atOnce = false): Promise<void> {
  delete event.awaitsDamage;
  delete event.hit;
  const mode = await campaignEffectsMode(campaignId);
  if (!atOnce && !event.askedSaves && (await askFollowUpSaves(io, campaignId, event, mode))) return;
  event.stage = 'resolved';
  // After the reaction window (every path passes here once), so a hit a Shield turned into a miss gets no effect.
  // The new form of a transforming spell is chosen by hand in any mode, so its targets are always kept.
  if (mode !== 'manual' || transformSpell(event.spell?.name)) await proposeSpellEffect(campaignId, event).catch((err) => logger.warn('combat event effect not proposed', { err, campaignId, eventId: event.id }));
  await proposeFollowUps(io, campaignId, event, mode).catch((err) => logger.warn('combat event follow-ups not worked out', { err, campaignId, eventId: event.id }));
  delete event.askedSaves;
  // A miss made a hit later settles again: who was attacked is not asked twice.
  const asked = event.targetAsked === true;
  if (event.against?.kind === 'ac') event.targetAsked = true;
  // Stored before anything lands: a failure from here on leaves an event the GM applies the rest of, never one resolved again.
  await storeEvent(campaignId, event);
  const held = event.byPlayer ? await heldOfPlayer(campaignId, event, mode) : mode === 'auto' ? tokensWhere(event, (t) => onGuess(event, t)) : null;
  if (held) await applyEvent(io, campaignId, event, held);
  await sendCombatEvent(io, campaignId, event);
  await offerToDamaged(io, campaignId, event);
  // Nor is anybody asked twice about saves the DM has corrected (spareTarget).
  if (!asked || event.against?.kind !== 'dc') await offerAfterRoll(io, campaignId, event, asked);
  if (!asked) await bestEffort('combat.counter', () => savesCountered(io, campaignId, event));
}

/**
 * Whether what a target takes is a guess: nothing says what a passed save leaves of the damage (spellSaveEffect `default`), and it passed,
 * or failed with Evasion, which is there only for a half. The half stays the proposal, putting it on is the DM's.
 */
const onGuess = (event: CombatEvent, target: CombatTarget): boolean =>
  !!event.damage && event.onSuccess?.from === 'default' && target.passedBy !== SCULPT_SPELLS && (target.outcome === 'success' || (target.outcome === 'fail' && target.damage?.half === true));

const tokensWhere = (event: CombatEvent, is: (target: CombatTarget) => boolean): Set<string> => new Set(event.targets.filter(is).map((t) => t.creature.tokenId));

/**
 * Whether a target of a player's event is the DM's to decide: no outcome, a guess, defenses or a trait the server could not count, a
 * critical hit it did not find, or a follow-up with a part left by hand.
 */
const undecided = (event: CombatEvent, t: CombatTarget): boolean =>
  !!t.pending || (!!event.against && !t.outcome) || onGuess(event, t) || !!t.damage?.unread?.length || !!t.traitsNotRolled?.length
  || t.automatic?.some((a) => a.reason === NOT_CONFIRMED) === true
  // What it cost is a note too, and spent by now.
  || t.followUps?.some((f) => f.result === 'byHand' || (f.result === 'takes' && f.notes?.some((note) => !note.startsWith('Costs ')))) === true;

/**
 * The targets of a player's event (token ids) that stay with the DM where the campaign puts a player's results on at once
 * (`automation.playerResults`): what the server did not decide itself (undecided), who the actor's player is not sent, and who is caught by
 * what the app has nothing for. Every one of them where the player's own word (`versus`), the DM's judgement (GM_JUDGES) or a new form is
 * asked for, where the request is not all the spell asks for (wholeByLibrary), or where it harms with nothing decided. The dice are the
 * player's word, as those typed at the table are: nothing compares them with the sheet. Null where nothing goes on now: the campaign waits
 * for the DM or keeps effects or damage by hand, or the caster's sheet does not hold the spell's concentration yet, which its page starts
 * once the cast is answered (registerPlayerResultHooks goes on from there).
 */
async function heldOfPlayer(campaignId: string, event: CombatEvent, mode: Awaited<ReturnType<typeof campaignEffectsMode>>): Promise<Set<string> | null> {
  const { automation } = await campaignSettings(campaignId);
  if (automation.playerResults !== 'apply' || mode === 'manual' || attackDamageMode(automation) === 'manual') return null;
  const tokens = await eventTokens(campaignId, event);
  const actor = tokens.find((t) => t.id === event.actor?.tokenId);
  const spell = event.spell?.name;
  const effect = await spellEffectOf(campaignId, event);
  // Harm with neither a save nor an attack has a limit only the DM can check: Sleep's pool of hit points, Power Word Stun's 150.
  const limited = event.kind === 'effect' && !!effect && harmsItsTarget(effect);
  // Whatever the player answered: only some answers waiting would tell what the creature is.
  const judged = !actor || limited || !(await wholeByLibrary(campaignId, event, tokens)) || event.additions?.some((a) => a.versus) || (spell && (GM_JUDGES.has(spell.trim().toLowerCase()) || transformSpell(spell)));
  // Of the event, never of a target, as `puts` below: what waits for one that is immune alone would tell that it is.
  const nothing = !event.damage && !event.heal && !event.feature?.toZero && !effect && !event.targets.some((t) => t.followUps?.length);
  const missed = event.against?.kind === 'dc' ? 'success' : 'miss';
  const shown = actor && (await shownToItsPlayers(campaignId, actor, event.targets.map((t) => t.creature.tokenId)));
  const held = tokensWhere(event, (t) => !!judged || !shown!.has(t.creature.tokenId) || undecided(event, t) || (nothing && t.outcome !== missed));
  const puts = event.targets.some((t) => !held.has(t.creature.tokenId) && t.outcome !== missed);
  if (!puts || !actor?.characterId || !event.spell || concentrationModeOf(automation) === 'manual' || !effect?.concentration) return held;
  // Noted before the sheet is read, so a concentration that begins between the two is not missed.
  toConcentrate.set(actor.characterId, { eventId: event.id, spell: event.spell });
  const sheet = await sheetOf(campaignId, actor);
  if (sheet && !concentratesOn(sheet.data, event.spell)) return null;
  toConcentrate.delete(actor.characterId);
  // Cast again since: the newer cast has the concentration, this one is the DM's to close.
  return (await castAgainSince(campaignId, event)) ? null : held;
}

/**
 * By character id: the cast whose result goes on once their sheet concentrates on it.
 * shortcut: the last cast alone, in memory. An older one, one whose concentration never begins, or one a restart forgets waits for the DM.
 */
const toConcentrate = new Map<string, { eventId: string; spell: NonNullable<CombatEvent['spell']> }>();

let unhookResults: (() => void) | null = null;
/** Go on with a player's cast as its caster's sheet begins to concentrate on it (heldOfPlayer). Once per process. */
export function registerPlayerResultHooks(): void {
  if (unhookResults) return;
  unhookResults = onCharacterUpdated(({ campaignId, characterId, data }) => {
    const cast = toConcentrate.get(characterId);
    if (!cast || !concentratesOn(data, cast.spell)) return;
    toConcentrate.delete(characterId);
    inBackground('combat.playerResults', () => bestEffort('combat.playerResults', () => oneAtATime(cast.eventId, async () => {
      const event = await readEvent(campaignId, cast.eventId);
      // Applied by the DM meanwhile, whole or in part.
      if (event?.stage !== 'resolved' || event.open) return;
      const held = await heldOfPlayer(campaignId, event, await campaignEffectsMode(campaignId));
      if (!held) return;
      const io = getSocketInstance();
      await applyEvent(io, campaignId, event, held);
      await sendCombatEvent(io, campaignId, event);
      await offerToDamaged(io, campaignId, event);
    })));
  });
}

/**
 * Put the damage on: each target's hit point change through the existing paths, which act the defenses, temporary hit
 * points, death saves and concentration saves themselves. A target's kill is credited to the actor's character whatever
 * its player is sent: its kill hooks are its own feature (SRD 5.1, Dark One's Blessing: "when you reduce a hostile
 * creature to 0 hit points"), and services/featureKill.ts decides who is told the kill (`creature.reducedToZero` only to
 * a player sent that token or allowed that sheet's hit points). What the attacker's owner still learns: the hook's line
 * and the temporary hit points, which name no creature; featureKill.ts holds those back under the table rule
 * `unseenKillFeatures` off. Healing goes on the same way, after the spell's effect.
 *
 * Each part is written into the event with the change it makes (`landed`). False where a part failed: the event stays
 * `resolved`, and applying it again puts on only what has not landed. A refusal (a token that keeps no hit points, a
 * creature at its limit of effects) is no failure: the event is applied without it. `leave`: the targets (token ids) whose
 * part is the DM's to decide. The rest lands, the event stays `resolved` for them and names them (`open`).
 * shortcut: what follows a change outside its transaction (a form that ends, a kill's hooks, damage back) is lost where the server
 * stops between the two; write it down with the change once that matters.
 */
async function applyEvent(io: Server, campaignId: string, event: CombatEvent, leave: ReadonlySet<string> = new Set()): Promise<boolean> {
  const struck: Struck[] = [];
  const spell = event.spell ? await castFacts(campaignId, event.spell).catch(() => null) : null;
  try {
    return await recordApplied(campaignId, event, async () => {
      try {
        return await afterTheBlow({ event: event.id, spell, secret: event.secret }, () => landEvent(io, campaignId, event, leave, struck));
      } finally {
        // After the event's own effects: damage back may end the concentration they hang on.
        for (const s of struck) await bestEffort('combat.reflect', () => landsOn(s.back.holder.id, () => strikeBack(io, campaignId, s.back, s.blow, { secret: event.secret, quiet: s.quiet })));
      }
    });
  } finally {
    await bestEffort('combat.undoable', () => markUndoable(event));
  }
}

/** The straight run-up behind an attack asked for now, before the attack is counted (turnCosts.ts). */
function ranUp(campaignId: string, actor: Token, target: Token): { ranFt: number } | null {
  const middle = (t: Token) => ({ x: t.position.x + t.size.width / 2, y: t.position.y + t.size.height / 2 });
  const ranFt = ranStraight(getCombatState(campaignId).combatants.find((c) => c.tokenId === actor.id)?.economy, { corner: actor.position, at: middle(actor), target: middle(target) });
  return ranFt > 0 ? { ranFt: Math.min(10_000, Math.round(ranFt)) } : null;
}

/** A cast as a feature's trigger asks for it (rules/effects/moments.ts); null for a spell the library does not know and no slot tells the level of. */
async function castFacts(campaignId: string, spell: NonNullable<CombatEvent['spell']>): Promise<SpellFacts | null> {
  const row = await spellRowOf(campaignId, { ...spell, id: spell.id ?? undefined, slotLevel: spell.slotLevel ?? undefined });
  const level = spell.slotLevel ?? row?.level;
  return level === undefined ? null : { level: Math.max(level, row?.level ?? 0), school: row?.school ?? null, lists: row?.classes ?? [] };
}

/** A new cast has been made and was not countered: what its caster's features do then (services/moments.ts). Not waited for, as the caster's answer does not hang on it. */
function afterCast(io: Server, campaignId: string, event: CombatEvent, caster: Token): void {
  inBackground('what a cast sets off', () => bestEffort('moments.cast', async () => {
    const spell = await castFacts(campaignId, event.spell!);
    if (spell) await atMoment(io, campaignId, { token: caster, mapId: event.actor!.mapId }, { on: 'castSpell', spell }, { secret: event.secret });
  }));
}

/** A save that a feature asks of these creatures at a moment (services/moments.ts), as an event of its own; false where it could not be asked. */
export async function requestMomentSave(io: Server, campaignId: string, { mapId, actor, targets, name, save, damage, effect, move, unseat }: { mapId: string; actor: Token; targets: readonly Token[]; name: string; save: { ability: AbilityKey; dc: number; half: boolean }; damage: readonly DamageRollPart[]; effect?: Effect; move?: number; unseat?: true }): Promise<boolean> {
  const gm = await gmRoller(campaignId);
  if (!gm) return false;
  const expression = damage.map((p) => p.expression).join('+');
  const asked = await resolveRequest(io, { campaignId, userId: gm.userId, role: 'GM' }, {
    kind: 'save', mapId, actorTokenId: actor.id, targetTokenIds: targets.map((t) => t.id), ability: save.ability, ...(expression && { damage: { expression, parts: [...damage] } }),
  }, { pay: async () => ({ ok: true }), onSuccess: save.half ? 'half' : 'none', dc: save.dc, feature: { name, ...(effect && { effect }), ...(move && { move }), ...(unseat && { unseat }) } });
  if (!asked.ok) logger.warn('the save of a moment was not asked', { campaignId, name, error: asked.error });
  return asked.ok;
}

/** What reached a target's hit points, its damage applied: a buffer pool's share is none of it. */
const landedOn = ({ damage }: CombatTarget): BlowTaken => ({ parts: damage!.parts ?? [], taken: damage!.amount - (damage!.warded ?? 0), toldLess: damage!.told !== undefined });

/** applyEvent, but for the damage dealt back: `struck` gets each target that deals some. */
async function landEvent(io: Server, campaignId: string, event: CombatEvent, leave: ReadonlySet<string>, struck: Struck[]): Promise<boolean> {
  const tokens = await eventTokens(campaignId, event);
  // Targets left to the DM or whose damage failed: they take no effect either, until it lands.
  const failed = new Set(leave);
  const effectFailed = async () =>
    (await step(campaignId, event, 'effect', () => putSpellEffectOn(io, campaignId, event, tokens, failed)))
    && event.targets.some((t) => !failed.has(t.creature.tokenId) && t.consequences?.some((c) => ofSpell(c) && c.status === 'proposed'));
  if (event.heal) {
    // The effect first: Aid raises the maximum it heals up to.
    if (await effectFailed()) return false;
    for (let i = 0; i < event.targets.length; i++) {
      if (failed.has(event.targets[i].creature.tokenId)) continue;
      if ((await step(campaignId, event, 'healing', () => landsOn(event.targets[i].creature.tokenId, () => giveHealing(io, campaignId, event, i)))) && !event.targets[i].heal?.applied) failed.add(event.targets[i].creature.tokenId);
    }
  } else {
    // Off the mount before it lies prone: a rider knocked prone is asked for the same save.
    if (event.feature?.unseat) for (const t of event.targets) if (t.outcome === 'fail' && !failed.has(t.creature.tokenId)) await unseatAfterSave(io, campaignId, t.creature.mapId, t.creature.tokenId);
    for (let i = 0; i < event.targets.length; i++) {
      const { damage, creature } = event.targets[i];
      if (failed.has(creature.tokenId)) continue;
      if (event.feature?.toZero && event.targets[i].consequences?.some((c) => isZero(c) && c.status === 'proposed') && !damage) {
        if (await step(campaignId, event, 'damage', () => landsOn(creature.tokenId, () => dropTarget(io, campaignId, event, i)))) failed.add(creature.tokenId);
        continue;
      }
      if (damage?.applied !== false) continue;
      const attacker = tokens.find((t) => t.id === event.actor?.tokenId);
      const holder = tokens.find((t) => t.id === creature.tokenId);
      const hit = event.against?.kind === 'ac' && event.targets[i].outcome === 'hit';
      const back = holder && attacker ? await reflectsOf(campaignId, { holder, attacker, mapId: creature.mapId, hit, melee: event.melee === true || event.attackKind === 'melee' }) : null;
      const threw = await step(campaignId, event, 'damage', () => landsOn(creature.tokenId, () => dealDamage(io, campaignId, event, i, tokens)));
      const target = event.targets[i];
      if (back && target.damage?.applied) struck.push({ back, blow: landedOn(target) });
      if (attacker && holder && hit && target.damage?.applied) struck.push(...await backForReduced(campaignId, event, target, { holder, attacker, tokens }));
      if (target.damage?.applied) for (const taken of target.reactions ?? []) if (taken.instead) await landsOn(creature.tokenId, () => takeInstead(io, campaignId, event, taken, tokens));
      if (!target.damage?.applied) {
        if (threw) failed.add(creature.tokenId);
      } else if (target.damage.amount > 0) {
        await skipCardsOfDowned(campaignId, event, target).catch((err) => logger.warn('combat event cards not closed', { err, campaignId, eventId: event.id }));
      }
    }
    // For a target with no damage too (Hold Person deals none).
    if (await effectFailed()) return false;
    if (await putFollowUpsOn(io, campaignId, event, failed)) return false;
    await reachSeconds(io, campaignId, event);
  }
  if (leave.size > 0 && failed.size === leave.size) await step(campaignId, event, 'open', () => prisma.$transaction((tx) => landed(tx, event.id, (stored) => { stored.open = [...leave]; })));
  if (failed.size > 0) return false;
  await step(campaignId, event, 'close', () => prisma.$transaction((tx) => landed(tx, event.id, (stored) => {
    stored.stage = 'applied';
    const turned = transformSpell(stored.spell?.name) ? stored.targets.filter((t) => t.consequences?.some((c) => ofSpell(c) && c.status === 'proposed')).map((t) => t.creature.tokenId) : [];
    if (turned.length > 0) stored.awaitsForm = turned;
  })));
  return event.stage === 'applied';
}

/** Take one target to 0 hit points. Applied again it changes nothing: a creature there already is left as it is. */
async function dropTarget(io: Server, campaignId: string, event: CombatEvent, index: number): Promise<void> {
  const { creature } = event.targets[index];
  const came = await dropToZero(io, campaignId, { targetCharacterId: creature.characterId ?? null, targetTokenId: creature.characterId ? null : creature.tokenId }, event.actor?.characterId ?? null);
  await prisma.$transaction((tx) => landed(tx, event.id, (stored) => {
    const target = stored.targets[index];
    const rest = (target.consequences ?? []).flatMap((c): CombatConsequence[] => (!isZero(c) ? [c] : came === 'dropped' ? [{ ...c, status: 'applied' as const }] : came === 'byHand' ? [c] : []));
    if (rest.length > 0) target.consequences = rest;
    else delete target.consequences;
  }));
  if (came !== 'dropped') await tellGms(campaignId, event.feature!.name, `${event.feature!.name}: ${creature.realName ?? creature.name}: ${came === 'endured' ? 'a trait leaves it at 1 hit point' : came === 'formEnded' ? 'its form drops to 0 hit points and ends' : 'set it to 0 hit points by hand'}.`, creature.tokenId);
}

/** Deal one target its damage, once; `amount` becomes what it took. */
async function dealDamage(io: Server, campaignId: string, event: CombatEvent, index: number, tokens: readonly Token[]): Promise<void> {
  const target = event.targets[index];
  // Another event's fire burnt the oil this one counted on, or its hit used the mark: worked out again without.
  if (target.damage?.applied === false && !((await oilStands(campaignId, target)) && (await marksStand(campaignId, target)))) {
    const covered = tokens.find((t) => t.id === target.creature.tokenId);
    if (covered && event.damage) {
      await redamageAfterReactions(campaignId, event, target, covered);
      await storeEvent(campaignId, event);
    }
  }
  const { damage, creature } = target;
  // An outcome the server could not decide is the GM's to apply by hand.
  if (!damage || target.outcome === null || target.outcome === undefined || target.pending) return;
  const token = tokens.find((t) => t.id === creature.tokenId);
  // Its hit points now, not at the roll: a target hurt or healed while the event waited drops, or does not.
  const before = token ? await hitPointsOf(campaignId, token) : null;
  // Read before the change: its transaction holds one connection and must not wait for another.
  const rule = token && !objectOf(token) && (await zeroRuleOf(campaignId, token));
  const ended: EndedRow[] = [];
  // Darts strike at the same moment, and each is a hit of its own: a save each for who concentrates, a failed death save each at 0 hit points.
  // Together they bring a character down in one blow, so none of them meets it at 0 already.
  // shortcut: where a ward (Arcane Ward) takes so much that they do not bring it down after all, they stay one blow; ask the wards once a table meets it.
  const { darts = 1 } = target;
  let struck = damage.struck ?? { darts: 0, amount: 0, told: 0, warded: 0 };
  let blow = null as typeof struck | null;
  const apart = darts > 1 && damage.amount > 0 && !!before && (!creature.characterId || struck.darts > 0 || !zeroOf(before, damage.amount, rule || 'monster', false));
  const dealt = (tx: Prisma.TransactionClient, amount: number, told = amount, keptBy: string | null = null, outright = false, warded = 0) => landed(tx, event.id, async (stored) => {
    const t = stored.targets[index];
    if (t.damage?.applied !== false) throw new Error('that damage is dealt already');
    if (target.oil && (await endRows(tx, { campaignId, id: target.oil })) === 0) throw new Error('the oil burnt meanwhile');
    if (target.marks && (await endRows(tx, { campaignId, id: { in: target.marks } }, ended)) < target.marks.length) throw new Error('the mark was used meanwhile');
    const { struck: _struck, ...sent } = t.damage;
    t.damage = { ...sent, applied: true, amount, ...(told !== amount && { told }), ...(warded > 0 && { warded }) };
    if (keptBy) t.byTraits = [...(t.byTraits ?? []), keptBy];
    if (!rule) return;
    // shortcut: a knock-out is known only from a `down` already proposed; a blow that becomes a drop only while it waits reads `killed`.
    const zero = keptBy ? null : outright ? 'killed' : zeroOf(before, amount - warded - (damage.struck ? damage.struck.amount - damage.struck.warded : 0), rule, t.consequences?.some((c) => c.kind === 'down') === true);
    // A creature just killed takes no condition: what was proposed while it was well is dropped.
    const rest: CombatConsequence[] = (t.consequences ?? []).filter((c) => !isZero(c) && !(zero === 'killed' && putsOn(c)));
    if (zero) rest.unshift({ kind: zero, status: 'applied' });
    if (rest.length > 0) t.consequences = rest;
    else delete t.consequences;
  });
  /** One blow landed: the last of them closes the target's damage, those before are counted, so that a failure between two deals none twice. */
  const landsBlow = (tx: Prisma.TransactionClient, amount: number, told = amount, keptBy: string | null = null, outright = false, warded = 0) => {
    const sum = { darts: struck.darts + 1, amount: struck.amount + amount, told: struck.told + told, warded: struck.warded + warded };
    blow = sum;
    return !apart || sum.darts === darts ? dealt(tx, sum.amount, sum.told, keptBy, outright, sum.warded) : landed(tx, event.id, (stored) => {
      const t = stored.targets[index];
      if (t.damage?.applied !== false || (t.damage.struck?.darts ?? 0) !== struck.darts) throw new Error('that damage is dealt already');
      t.damage = { ...t.damage, struck: sum };
      if (keptBy) t.byTraits = [...(t.byTraits ?? []), keptBy];
    });
  };
  /** Every blow through `land`, one after the other, until one does not land: the creature is gone, or keeps no hit points. */
  const inBlows = async (land: () => Promise<unknown>) => {
    for (let left = apart ? darts - struck.darts : 1; left > 0; left--) {
      blow = null;
      await land();
      if (!blow) return;
      struck = blow;
    }
  };
  /** What one blow has of a number that is the whole's. */
  const ofBlow = (n: number) => (apart ? n / darts : n);
  const credited = event.actor?.characterId ?? undefined;
  if (damage.amount === 0) {
    await prisma.$transaction((tx) => dealt(tx, 0));
    // No hit points change, so nothing below tells the DM's own rules of it (services/eventPrompts.ts).
    if (target.critical && token && before) await promptBluntedCritical(io, campaignId, creature.mapId, token);
  } else if (creature.characterId) {
    const { characterId } = creature;
    await inBlows(() => changeCharacterHitPoints(io, campaignId, characterId, -ofBlow(damage.amount), undefined, credited, target.critical === true, (tx, { taken, told, keptBy, killed, warded }) => landsBlow(tx, taken, told, keptBy, killed, warded), target.knockOut === true, (damage.parts ?? []).flatMap((p) => (p.type && p.amount > 0 ? [p.type] : []))));
  } else {
    // The parts before the defenses: damageToken acts them itself.
    const parts = (damage.parts ?? []).filter((p) => !wasSpared(event, p)).map((p) => ({ amount: ofBlow(p.from), type: p.type ?? null }));
    const ofHit = event.against?.kind === 'ac' && event.actor && token ? await wardedByMark(campaignId, tokens, event.actor.tokenId, token) : [];
    if (target.marks && token) ofHit.push(...(await doubledByMark(campaignId, token, target.marks)).map((m) => m.held));
    const attacker = await attackerOf(campaignId, event, tokens);
    await inBlows(() => damageToken(io, campaignId, { ofHit, mapId: creature.mapId, tokenId: creature.tokenId, parts, traits: event.damage?.traits ?? spellTraits(!!event.spell), attacker, attackerCharacterId: credited, critical: target.critical === true, knockOut: target.consequences?.some((c) => c.kind === 'down') === true }, undefined, (tx, amount, keptBy, warded) => landsBlow(tx, amount, amount, keptBy, false, warded)));
  }
  if (target.oil || target.marks) await sendEffectsState(io, campaignId);
  if (ended.length > 0) await clearEffectConditions(ended);
}

/**
 * The damage a creature takes in another's place (model.ts ReactionHook `instead`), as that one's own lands, once: `whole` as it is, else by
 * its own defenses. Never throws: the other creature is spared already, so what fails is the DM's to take by hand.
 */
async function takeInstead(io: Server, campaignId: string, event: CombatEvent, { name, by, instead }: CombatReaction, tokens: readonly Token[]): Promise<void> {
  const { parts, whole } = instead!;
  const total = parts.reduce((sum, p) => sum + p.amount, 0);
  if (total <= 0) return;
  const token = tokens.find((t) => t.id === by.tokenId);
  /** What its owner is told it took. */
  let told = 0;
  try {
    if (!token) throw new Error('its token is gone');
    const traits = event.damage?.traits ?? spellTraits(!!event.spell);
    const attacker = await attackerOf(campaignId, event, tokens);
    const credited = event.actor?.characterId ?? undefined;
    if (token.characterId) {
      const amount = whole ? total : (await defend(campaignId, token, parts, traits, (await campaignEffectsMode(campaignId)) !== 'manual', attacker)).amount;
      const types = parts.flatMap((p) => (p.type && p.amount > 0 ? [p.type] : []));
      if (!(await changeCharacterHitPoints(io, campaignId, token.characterId, -amount, undefined, credited, false, async (_tx, change) => { told = change.told; }, false, types))) throw new Error('its sheet took none');
    } else {
      const done = await damageToken(io, campaignId, { mapId: by.mapId, tokenId: token.id, parts, traits, attacker, attackerCharacterId: credited });
      if ('error' in done) throw new Error(done.error);
    }
  } catch (err) {
    logger.warn('damage in the place of another did not land', { err, campaignId, eventId: event.id });
    return tellGms(campaignId, name, `${name}: ${by.realName ?? by.name} takes ${total} damage in another creature's place. Apply it by hand.`, by.tokenId);
  }
  await bestEffort('combat.instead', async () => {
    const sheet = await sheetOf(campaignId, token);
    // Taken whole, its number would be what the other's defenses left of the blow.
    if (sheet) await say(io, campaignId, sheet, name, `${whole ? '' : `${told} `}damage taken in another creature's place`, event.secret);
    await skipCardsOfDowned(campaignId, event, { creature: by });
  });
}

/** Damage on its way from one token to another of a map: by an attack's hit (`hit`, `melee`) or not. */
export interface BlowFrom { holder: Token; attacker: Token; mapId: string; hit?: boolean; melee?: boolean }
/** What a blow came to (reflect.ts). `toldLess`: the holder's owner was told less of it, for hit points the DM keeps hidden. */
export interface BlowTaken extends Blow { toldLess?: boolean }
/** What a creature deals back for one blow (model.ts `reflect`), as it stood before the blow landed: one that fells it was struck while it could act. */
export interface Reflecting extends BlowFrom { sheet: Awaited<ReturnType<typeof sheetOf>>; backs: Array<{ name: string; back: Reflect; hidden: boolean }> }
interface Struck { back: Reflecting; blow: BlowTaken; quiet?: boolean }

/**
 * Those that this blow sets off, of an event, an area or a running effect; null for none and for a creature's own. Read before it lands. Never throws.
 * shortcut: `feet` is measured as the damage lands; store the distance with the event once attackers often step away before the DM's Apply.
 */
export async function reflectsOf(campaignId: string, blow: BlowFrom): Promise<Reflecting | null> {
  const { holder, attacker, mapId, hit = false, melee = false } = blow;
  if (holder.id === attacker.id || (!!holder.characterId && holder.characterId === attacker.characterId)) return null;
  try {
    const waiting = reflectsOn(await attackerModifiers(campaignId, holder), { hit, melee });
    if (waiting.length === 0) return null;
    const sheet = await sheetOf(campaignId, holder);
    const able = !waiting.some((w) => w.back.able) || (sheet ? canReact(holder) && (await ableToReact(campaignId, holder, sheet)) : canReact(holder));
    const map = waiting.some((w) => w.back.feet !== undefined) ? await mapTokens(campaignId, mapId) : null;
    const hidden = secretSources(await heldOn(campaignId, holder), holder.hiddenConditions);
    const backs = waiting.filter(({ back }) => (!back.able || able) && (back.feet === undefined || (!!map && withinReach(holder, attacker, back.feet, map)))).map((w) => ({ ...w, hidden: hidden.has(w.name) }));
    return backs.length > 0 ? { ...blow, sheet, backs } : null;
  } catch (err) {
    logger.warn('damage dealt back not read', { err, campaignId, tokenId: holder.id });
    return null;
  }
}

/**
 * Deal back what a blow that landed sets off. With `automation.effects` on `auto` it happens, through the attacker's own defenses;
 * else it is said, to be applied by hand. The holder's owner is told as of a turn hook, the attacker not named and nothing said of
 * what it took. A `secret` blow's is said to the DMs alone and changes nothing, as at a natural 1 (hitFollowUps.ts). `quiet`: the
 * owner does not know of the attacker (an unseen aura), so the DMs alone are told of what is dealt.
 */
export async function strikeBack(io: Server, campaignId: string, { holder, attacker, mapId, sheet, backs }: Reflecting, blow: BlowTaken, { secret = false, quiet = false }: { secret?: boolean; quiet?: boolean }): Promise<void> {
  const auto = !secret && (await campaignEffectsMode(campaignId)) === 'auto';
  for (const { name, back, hidden } of backs) {
    const amount = reflectedDamage(back, blow, sheet?.data);
    if (amount <= 0) continue;
    const toGms = (text: string) => tellGms(campaignId, name, `${name}: ${tokenDisplayName(attacker)} takes ${amount} ${back.type} damage back from ${tokenDisplayName(holder)}${text}.`, attacker.id);
    // No attack deals it: a resistance to nonmagical attacks does not hold.
    const traits = { magical: false, attack: false };
    const dealt = auto && (attacker.characterId
      ? await changeCharacterHitPoints(io, campaignId, attacker.characterId, -amount, { type: back.type, ...traits }, holder.characterId)
      : !('error' in (await damageToken(io, campaignId, { mapId, tokenId: attacker.id, parts: [{ amount, type: back.type }], traits, attackerCharacterId: holder.characterId }))));
    // A share of what hit points the DM keeps hidden took would tell of them (combatEvent.ts `told`).
    const kept = hidden || quiet || (blow.toldLess === true && typeof back.amount === 'string');
    if (sheet && !kept) await say(io, campaignId, sheet, name, `the attacker takes ${amount} ${back.type} damage${auto ? '' : ' (apply it by hand)'}`, secret);
    if (!sheet || kept || (auto && !dealt)) await toGms(dealt ? '' : '. Apply it by hand');
  }
}

/**
 * strikeBack for damage no attack deals, an area's or a running effect's, which name nobody: who the holder's owner is not sent stays unnamed. Never throws.
 */
export const strikeBackAtSource = (io: Server, campaignId: string, back: Reflecting, blow: BlowTaken, secret: boolean): Promise<void> =>
  bestEffort('damage.reflect', async () => {
    const owner = back.sheet && (await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId: back.sheet.userId, campaignId } }, select: { userId: true, role: true } }));
    await strikeBack(io, campaignId, back, blow, { secret, quiet: !!back.sheet && !(owner && (await memberSent(campaignId, owner, back.attacker.id))) });
  });

/** Give one target the healing rolled, once, through the paths that keep its maximum, its form, its death saves; `amount` becomes what it gained. */
async function giveHealing(io: Server, campaignId: string, event: CombatEvent, index: number): Promise<void> {
  const { heal, creature } = event.targets[index];
  if (!heal || heal.applied || heal.withheld) return;
  const given = (tx: Prisma.TransactionClient, amount: number, told = amount) => landed(tx, event.id, (stored) => {
    if (stored.targets[index].heal?.applied !== false) throw new Error('that healing is given already');
    stored.targets[index].heal = { amount, applied: true, ...(told !== amount && { told }) };
  });
  // Another token of a character healed by this event: the same hit points, given once.
  const twin = !!creature.characterId && event.targets.some((t, i) => i !== index && t.heal?.applied && t.creature.characterId === creature.characterId);
  if (twin || heal.amount === 0) await prisma.$transaction((tx) => given(tx, 0));
  else if (creature.characterId) {
    const healed = await changeCharacterHitPoints(io, campaignId, creature.characterId, heal.amount, undefined, undefined, false, (tx, { gained, told }) => given(tx, gained, told));
    // Why it gained nothing, to the GM and its owner. Never the spell's name; a secret event's to the GM alone.
    const dead = healed && healed.dead ? await prisma.character.findUnique({ where: { id: creature.characterId }, select: { id: true, userId: true } }) : null;
    if (dead) await say(io, campaignId, dead, 'Healing', DEAD_HEALS_NOTHING, event.secret);
  }
  else await healToken(io, campaignId, creature.tokenId, heal.amount, (tx, gained) => given(tx, gained));
}

// ── A spell's effect on who failed its save or was hit ──

/**
 * Spells whose effect the GM judges, though the table has a row: Heat Metal puts it on who keeps the object, not on who is
 * hit by the spell's save; a Dominate row must hand over `control` and the request names nobody to hand it to (the
 * Apply effect dialog asks). A spell with variants (Blindness/Deafness, Bestow Curse) gives `spellEffectFor` nothing: the
 * request names no variant. Same: no consequence, the Apply effect dialog as before.
 */
export const GM_JUDGES: ReadonlySet<string> = new Set(['heat metal', 'dominate beast', 'dominate person', 'dominate monster']);

/** Effects of no tone and no condition that still belong on an unwilling target: a marker the GM needs to see (Levitate: its Constitution save is the target's). */
const ON_TARGET: ReadonlySet<string> = new Set(['levitate']);

/** Whether an effect of the spells table harms who it lands on: the table also holds what belongs to the CASTER (a bead, a weapon). Charm Person has no tone, hence its condition. */
export const harmsItsTarget = (effect: Effect): boolean =>
  ON_TARGET.has(effect.name.toLowerCase()) || (effect.tone ? effect.tone === 'harmful' : effect.modifiers.some((m) => m.kind === 'condition' && m.condition !== 'invisible'));

/** The effect the event's spell, or its feature, leaves on a target that fails (or is hit, or was chosen for it), as `applyEffect` takes it; null where it leaves none, or the GM judges. */
async function spellEffectOf(campaignId: string, event: CombatEvent): Promise<Effect | null> {
  if (event.feature) return readEffects([event.feature.effect])?.[0] ?? null;
  if (!event.spell || GM_JUDGES.has(event.spell.name.trim().toLowerCase()) || transformSpell(event.spell.name)) return null;
  const effect = spellEffectFor(event.spell.name, await spellRowsInPlay(campaignId, event.spell), event.spell.slotLevel ?? undefined);
  // Who an attack or a save caught takes what harms only; the targets of the rest were chosen for it.
  if (!effect || (event.against && !harmsItsTarget(effect))) return null;
  // An attack spell that also asks a save (its row says so): the save decides, not the hit.
  if (event.against?.kind === 'ac' && (await spellRowOf(campaignId, { name: event.spell.name, ...(event.spell.id && { id: event.spell.id }) }))?.saveAbility) return null;
  if (event.against?.kind === 'dc') {
    // The repeat saves use this event's DC: a stat-block caster has no sheet, so `sourceSpellDC` would fall to the GM (effectClock.ts saveDc).
    const { dc } = event.against;
    effect.hooks = effect.hooks?.map((h) => ('save' in h.action && h.action.save.dc === 'sourceSpellDC' ? { ...h, action: { ...h.action, save: { ...h.action.save, dc } } } : h));
  }
  // `applyEffect` refuses a concentration effect for want of a source: a trap has none.
  if (!event.actor) delete effect.concentration;
  // A feature that casts this spell without concentration (rules/effects/spellMods.ts castsFreely).
  return effect.concentration && castsFreely(await attackerOf(campaignId, event), event.spell.name) ? withoutConcentration(effect) : effect;
}

/**
 * Propose the spell's effect to each target that failed its save (against a DC) or was hit (against an AC), not killed
 * by the same event: one `condition` consequence per condition the creature can have, or one `effect` where the spell
 * gives none (Slow, Ray of Frost). Nothing for an outcome the server could not decide. With neither an attack nor a
 * save (Bless), to every target.
 */
async function proposeSpellEffect(campaignId: string, event: CombatEvent): Promise<void> {
  // What a success against a feature leaves (safe from it for 24 hours): a line for the DM, told to nobody else. One left out gets it
  // too, as it reads as a success: a second use that is not refused would tell the player that it was left out.
  const safe = readEffects([event.feature?.immunity])?.[0];
  if (safe && event.against) {
    for (const t of event.targets) if (t.outcome === 'success') t.consequences = [...(t.consequences ?? []), { kind: 'effect', name: safe.name, status: 'proposed', hidden: true }];
  }
  // What one that makes the save has all the same; not one left out, which made none.
  const passed = readEffects([event.feature?.passed])?.[0];
  if (passed && event.against) {
    for (const t of event.targets) if (t.outcome === 'success' && !t.leftOut && !t.consequences?.some((c) => c.kind === 'killed')) t.consequences = [...(t.consequences ?? []), { kind: 'effect', name: passed.name, status: 'proposed' }];
  }
  const caught = event.targets.filter((t) => (!event.against ? t.outcome !== 'miss' : t.outcome === (event.against.kind === 'dc' ? 'fail' : 'hit')) && !t.consequences?.some((c) => c.kind === 'killed'));
  if (event.spell && transformSpell(event.spell.name)) {
    for (const target of await transformable(campaignId, event, caught)) target.consequences = [...(target.consequences ?? []), { kind: 'effect', name: event.spell.name, status: 'proposed' }];
    return;
  }
  const effect = caught.length > 0 ? await spellEffectOf(campaignId, event) : null;
  if (!effect) return;
  const conditions = [...new Set(effect.modifiers.flatMap((m) => (m.kind === 'condition' ? [m.condition] : [])))];
  const tokens = await eventTokens(campaignId, event);
  const caster = tokens.find((t) => t.id === event.actor?.tokenId);
  const by = caster && (await sheetOf(campaignId, caster));
  const from = caster ? knownTypeOf(caster, !!by && (await sheetReadByAll(campaignId, by)), by?.data) : null;
  for (const target of caught) {
    const token = tokens.find((t) => t.id === target.creature.tokenId);
    if (!token) continue;
    const refused = effectImmunities(effect, conditions, { sheet: (await sheetOf(campaignId, token))?.data, statBlock: token.statBlock, applied: await heldOn(campaignId, token), from });
    const immune = new Set(refused.map((i) => i.condition));
    const awake = immunityRefusal(refused.filter((i) => i.as), true);
    if (awake) await tellGms(campaignId, effect.name, `${effect.name}: ${tokenDisplayName(token)}: ${awake}`, token.id);
    const left = conditions.filter((c) => !immune.has(c));
    // Immune to every condition the effect gives: nothing lands (`setEffectConditions` would refuse them anyway).
    // Nor on an object with a substance, which takes no condition, as from an area (areaZones.ts zoneDamage).
    if (conditions.length > 0 && (left.length === 0 || objectOf(token))) continue;
    const added: CombatConsequence[] = conditions.length > 0 ? left.map((condition) => ({ kind: 'condition', condition, status: 'proposed' })) : [{ kind: 'effect', name: effect.name, status: 'proposed' }];
    target.consequences = [...(target.consequences ?? []), ...added];
  }
}

/**
 * Put the proposed effect on every target it waits on, in one call as the GM (a GM-role call is never `pending`:
 * services/effects.ts), once: the consequence reads `applied` in the event with the row it names, so no later apply puts
 * it on again. A refusal leaves the consequences `proposed` on an event that is applied all the same: that tells the GM
 * it was not put on. A failure throws, and leaves the event to be applied again.
 */
async function putSpellEffectOn(io: Server, campaignId: string, event: CombatEvent, tokens: readonly Token[], failed: ReadonlySet<string>): Promise<void> {
  // One token gone would make `applyEffect` refuse them all.
  // A target whose damage failed waits with it.
  const waiting = event.targets.filter((t) => t.consequences?.some((c) => ofSpell(c) && c.status === 'proposed') && !failed.has(t.creature.tokenId) && tokens.some((k) => k.id === t.creature.tokenId));
  const safe = waiting.filter((t) => event.feature && t.outcome === 'success');
  const immunity = safe.length > 0 ? readEffects([event.feature!.immunity])?.[0] : undefined;
  if (immunity) {
    // One with a sheet may be named by several tokens: its immunity says by which (services/featureSave.ts isSafe).
    const plain = safe.filter((t) => !t.creature.characterId);
    if (plain.length > 0) await putOn(io, campaignId, event, immunity, plain, true);
    for (const t of safe.filter((t) => !!t.creature.characterId)) await putOn(io, campaignId, event, await immunityNamed(campaignId, event.actor?.characterId, t.creature, immunity), [t], true);
  }
  // Each by its own name: of the two one creature may get, neither stands for the other.
  const passed = readEffects([event.feature?.passed])?.[0];
  const made = passed ? safe.filter((t) => t.consequences?.some((c) => isNamed(c, passed.name) && c.status === 'proposed')) : [];
  if (passed && made.length > 0) await putOn(io, campaignId, event, passed, made, event.secret);
  const on = waiting.filter((t) => !safe.includes(t));
  const effect = on.length > 0 ? await spellEffectOf(campaignId, event) : null;
  if (!effect) return;
  // A moment's save answered after the hit that set it off was taken back (services/moments.ts): nothing is put on.
  if (await fromTakenBack(prisma, campaignId, effect)) return;
  if (effect.concentration && !(await creatureStillHolds(campaignId, event))) return;
  // A row held by a concentration that is already over would never end: a player's caster that lost it while the event waited puts nothing on.
  if (event.byPlayer && effect.concentration && (await campaignSettings(campaignId)).automation.concentration !== 'manual') {
    const caster = tokens.find((t) => t.id === event.actor?.tokenId);
    const held = caster && (await sheetOf(campaignId, caster));
    if (held && !concentratesOn(held.data, event.spell!)) return;
    // The spell cast again since: its newer event holds the concentration, so an older one applied after it puts nothing on (one concentration, never two).
    if (await castAgainSince(campaignId, event)) return;
  }
  const sheets = lastingResultOf(event.spell?.name) && effect.modifiers.some((m) => m.kind === 'set' && m.target.startsWith('score.')) ? await putResultOn(io, campaignId, event, on) : [];
  const rest = on.filter((t) => !sheets.includes(t));
  if (rest.length > 0) await putOn(io, campaignId, event, effect, rest, event.secret);
  // Taken back while it was put on.
  const over = await fromTakenBack(prisma, campaignId, effect);
  if (over) await momentsTakenBack(io, campaignId, over);
}

/** What the spell leaves on a character's own sheet (Feeblemind), each once; the targets it was for. One in another form, whose scores are the form's, is not among them. */
async function putResultOn(io: Server, campaignId: string, event: CombatEvent, on: CombatTarget[]): Promise<CombatTarget[]> {
  const key = lastingResultOf(event.spell!.name)!;
  const done: CombatTarget[] = [];
  for (const target of on) {
    const { characterId, tokenId } = target.creature;
    const sheet = characterId ? await sheetOf(campaignId, { characterId }) : null;
    if (!characterId || !sheet || formOf(sheet.data)) continue;
    done.push(target);
    const given = await giveLasting(io, campaignId, characterId, { kind: 'spell', spell: key, dc: event.against?.kind === 'dc' ? event.against.dc : null }, { source: event.spell!.name, ends: 'greaterRestoration' }, (tx, id) => landed(tx, event.id, (stored) => {
      const mine = stored.targets.find((t) => t.creature.tokenId === tokenId)!;
      if (!mine.consequences?.some((c) => ofSpell(c) && c.status === 'proposed')) throw new Error('that effect is on already');
      mine.consequences = mine.consequences.map((c) => (ofSpell(c) ? { ...c, status: 'applied' as const, effectId: id } : c));
    }));
    if ('error' in given) await tellGms(campaignId, event.spell!.name, `${event.spell!.name} was not put on the sheet of ${target.creature.realName ?? target.creature.name}. ${given.error}`, tokenId);
  }
  return done;
}

const isNamed = (c: CombatConsequence, name: string): boolean => c.kind === 'effect' && c.followUp === undefined && c.name === name;

/** putSpellEffectOn's one call for `on`, each target on its own where it is refused; `hidden`: a row for the DM alone. */
async function putOn(io: Server, campaignId: string, event: CombatEvent, effect: Effect, on: CombatTarget[], hidden: boolean): Promise<void> {
  const gm = await gmRoller(campaignId);
  if (!gm) return;
  const ended: EndedRow[] = [];
  // What a success leaves is proposed by its name, beside another such; what a failure leaves is all there is.
  const mine = (c: CombatConsequence) => (event.feature && on.every((t) => t.outcome === 'success') ? isNamed(c, effect.name) : ofSpell(c));
  const put = (list: CombatTarget[]) => applyEffect(io, gm, {
    targets: list.map((t) => ({ tokenId: t.creature.tokenId })), effect,
    // The caster's own token as the clock, also where two tokens share a sheet (as `useReaction` passes it).
    ...(event.actor && { sourceTokenId: event.actor.tokenId, clockTokenId: event.actor.tokenId }),
    ...(hidden && { hidden: true }),
  }, (tx, applied) => landed(tx, event.id, async (stored) => {
    if (event.feature) await endOlder(tx, campaignId, applied, effect, ended);
    const found = await tx.activeEffect.findMany({ where: { id: { in: [...applied] } }, select: { id: true, targetCharacterId: true, targetTokenId: true, hidden: true } });
    for (const { creature } of list) {
      const target = stored.targets.find((t) => t.creature.tokenId === creature.tokenId)!;
      if (!target.consequences?.some((c) => mine(c) && c.status === 'proposed')) throw new Error('that effect is on already');
      // A token bound to a sheet shares its row with the sheet's other tokens: by the token, or by the sheet.
      const row = found.find((r) => r.targetTokenId === creature.tokenId || (!!r.targetCharacterId && r.targetCharacterId === creature.characterId));
      // It took the place of a row the GM hides, so it is hidden too (a secret event's reaches nobody its row is kept from but the caster).
      if (row) target.consequences = target.consequences.map((c) => (mine(c) ? { ...c, status: 'applied' as const, effectId: row.id, ...(row.hidden && !event.secret && { hidden: true as const }) } : c));
    }
  }));
  const done = await put(on);
  // What the older rows held is the new ones' now (effectConditions.ts).
  if (ended.length > 0) await clearEffectConditions(ended, { endHooks: false, concentration: false });
  if (done.ok) return;
  logger.warn('combat event effect not put on', { campaignId, eventId: event.id, error: done.error });
  // One refusal (a creature at its limit) refuses every target of the call, nothing having been written: each target on its own.
  if (on.length === 1) return;
  for (const target of on) {
    const one = await put([target]);
    if (!one.ok) logger.warn('combat event effect not put on', { campaignId, eventId: event.id, tokenId: target.creature.tokenId, error: one.error });
  }
}

/** The same feature of the same user on the same creature again takes the older one's place, as a spell cast again does (services/effects.ts sameSpellRows). */
async function endOlder(tx: Prisma.TransactionClient, campaignId: string, applied: readonly string[], effect: Effect, ended: EndedRow[]): Promise<void> {
  for (const row of await tx.activeEffect.findMany({ where: { id: { in: [...applied] } } })) {
    await endRows(tx, {
      campaignId, pending: false, id: { not: row.id }, targetCharacterId: row.targetCharacterId, targetTokenId: row.targetTokenId, sourceCharacterId: row.sourceCharacterId, sourceTokenId: row.sourceTokenId,
      AND: [{ effect: { path: ['name'], equals: effect.name } }, { effect: { path: ['source', 'kind'], equals: 'feature' } }],
    }, ended);
  }
}

/** The casts of creatures accepted whose concentration has not begun yet (requestCombat): what they put on at once is their own. */
const notBegun = new Set<string>();

/**
 * Whether a stat block creature still concentrates on this event's spell, by that cast, whoever made it: a target's save may
 * have waited while the concentration ended or went to another cast. True for any other caster, and where the campaign keeps
 * concentration by hand.
 */
export async function creatureStillHolds(campaignId: string, event: CombatEvent): Promise<boolean> {
  if (!event.actor || !event.spell || notBegun.has(event.id)) return true;
  // Read now: the damage of this event may have ended it.
  const caster = (await mapOfToken(campaignId, event.actor.tokenId))?.token;
  if (!isStatBlockCreature(caster) || concentrationModeOf((await campaignSettings(campaignId)).automation) === 'manual') return true;
  // Only the 5E rules keep a creature's concentration (the cast begins it there alone).
  const { gameSystem } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { gameSystem: true } });
  if (gameSystem && gameSystem !== 'FIFTH_EDITION') return true;
  return concentratesOn(caster.creatureState, event.spell) && !(await castAgainSince(campaignId, event));
}

/**
 * Whether the same caster made the same spell again after this event (a newer event of its creature, whatever it caught;
 * one of the same cast, `groupId`, is no recast). Compared by the events' own `createdAt`, never the row's.
 * shortcut: only the newest 50 events from a minute before this one are read; a longer-lived event applied after more casts than that puts its effect on.
 */
export async function castAgainSince(campaignId: string, event: CombatEvent): Promise<boolean> {
  if (!event.actor || !event.spell) return false;
  const name = event.spell.name.trim().toLowerCase();
  const made = Date.parse(event.createdAt);
  const newer = await prisma.combatEvent.findMany({ where: { campaignId, createdAt: { gte: new Date(made - 60_000) } }, select: { id: true, data: true }, orderBy: { createdAt: 'desc' }, take: 50 });
  return newer.some((row) => {
    const data = row.data as unknown as CombatEvent;
    return row.id !== event.id && Date.parse(data.createdAt) > made && !(event.groupId && data.groupId === event.groupId)
      && data.actor?.tokenId === event.actor!.tokenId && data.spell?.name.trim().toLowerCase() === name;
  });
}

// ── The reaction window ──

/** A target that cannot react now (0 hit points, incapacitated) has no use for its open cards from other events: they close as Skip. */
async function skipCardsOfDowned(campaignId: string, event: CombatEvent, target: Pick<CombatTarget, 'creature'>): Promise<void> {
  const token = (await eventTokens(campaignId, event)).find((t) => t.id === target.creature.tokenId);
  const sheet = token && (await sheetOf(campaignId, token));
  if (token && sheet && !(canReact(token) && (await ableToReact(campaignId, token, sheet)))) void skipEventCardsOf(campaignId, token.id);
}

/** Whether a creature with a sheet can react: its token's and its sheet's conditions (effects set theirs on the sheet) and its sheet's hit points, as canReact reads a token's. */
async function ableToReact(campaignId: string, token: Token, sheet: { data: unknown }): Promise<boolean> {
  const now = await hitPointsOf(campaignId, token);
  const conditions = [...(Array.isArray(token.conditions) ? token.conditions : []), ...sheetConditions('FIFTH_EDITION', sheet.data)];
  // In a form its hit points are the ones in play (utils/characterHp.ts): it reacts while the form stands, its own at 0 or not.
  const inPlay = now?.form ? { ...now.hp, current: now.form.current, max: now.form.maximum } : now?.hp;
  return canReact({ conditions, hp: inPlay ?? token.hp });
}

/** The reactions a creature's sheet can take at this moment: none in Polymorph (the form's statistics replace the sheet's), no spell's in Wild Shape (no casting; class features stay). */
async function sheetReactions(campaignId: string, token: Token, sheet: unknown, on: ReactionMoment, rows: Awaited<ReturnType<typeof mappingRows>>): Promise<ReactionOption[]> {
  const form = formOf(sheet);
  if (form?.mind === 'form') return [];
  // The table's effects on it tell the states it is in, and give no reaction of their own.
  const applied = (await heldOn(campaignId, token)).map(({ effect }) => ({ ...effect, modifiers: effect.modifiers.filter((m) => m.kind !== 'reaction') }));
  // Wild Shape keeps its features, not its items (formSheetModifiers: gear merges into the form).
  const options = reactionOptions(sheet, on, await rowsInPlay(campaignId, sheet, rows), form ? formSheetModifiers(sheet, form.mind, applied) : collectModifiers({ sheet, applied }));
  return form ? options.filter((o) => o.source !== 'spell' && !o.hook.shield && !o.hook.wields) : options;
}

/** The reactions of a creature without a sheet: its stat block's Parry, to a hit. */
function blockReactions(token: Token, on: ReactionMoment): ReactionOption[] {
  const parry = on === 'hit' && !token.characterId ? parryOption(token.statBlock) : null;
  return parry ? [parry] : [];
}

/** Whether it costs no reaction: a use alone, or it is part of one already taken. */
const isFree = ({ hook }: ReactionOption): boolean => ('free' in hook && hook.free === true) || ('afterMiss' in hook && !!hook.afterMiss);

/** What a card with one that costs no reaction carries (CardMoment `free`): it stays open once the reaction is spent. What is left on it that costs one is refused then. */
const freeOf = (options: readonly ReactionOption[]): { free?: true } => (options.some(isFree) ? { free: true } : {});

/** The reactions a creature can take at this moment: none where it is out of the fight, its reaction is used, it is surprised, incapacitated, at 0 hit points or under an effect that takes its reactions. */
export async function reactionsOf(campaignId: string, token: Token, on: ReactionMoment, rules: Record<string, unknown>, rows: Awaited<ReturnType<typeof mappingRows>>): Promise<ReactionOption[]> {
  const fight = getCombatState(campaignId);
  const entry = fight.active ? fight.combatants.find((c) => c.tokenId === token.id) : undefined;
  if (!entry || !canReact(token)) return [];
  // What costs no reaction (`free`) stays when that is used, or not there yet.
  const without = economyOf(entry).reaction || !!surpriseRefusal(entry, rules, 'react');
  const sheet = await sheetOf(campaignId, token);
  const options = (sheet ? await sheetReactions(campaignId, token, sheet.data, on, rows) : blockReactions(token, on)).filter((o) => !without || isFree(o));
  if (options.length === 0 || (await reactionsBarred(campaignId, [token])).has(token.id)) return [];
  return !sheet || (await ableToReact(campaignId, token, sheet)) ? sayable(campaignId, entry.mapId, token, sheet, options) : [];
}

/** `options` without the spells a player's creature cannot speak now, where the campaign's `effects` refuse such a cast (castComponents.ts spokenProblem). */
async function sayable(campaignId: string, mapId: string, token: Token, sheet: Awaited<ReturnType<typeof sheetOf>>, options: ReactionOption[]): Promise<ReactionOption[]> {
  if (!options.some((o) => o.source === 'spell') || !(await playerController(campaignId, token.controlledBy ?? null))) return options;
  const [effects, table] = [await campaignEffectsMode(campaignId), await tableMap(campaignId, mapId)];
  if (effects !== 'auto' || !table) return options;
  if ((await mindOf(campaignId, token, sheet?.data)).shown) return options.filter((o) => o.source !== 'spell');
  const voice = await voiceOf(campaignId, mapId, token, sheet?.data, await coveredFrame(prisma, table.map), token.controlledBy ?? null);
  if (!voice.shown) return options;
  const silent = await Promise.all(options.map(async (o) => o.source !== 'spell' || !(await isSpoken(campaignId, { name: o.name }, sheet?.data))));
  return options.filter((_, i) => silent[i]);
}

/** The creature a state of this one names as its foe (model.ts FeatureState `foeWithin`), by its character or token id. */
const foeNamedBy = async (campaignId: string, token: Token): Promise<string | undefined> =>
  (await heldOn(campaignId, token)).find((h) => !h.effect.off && namesFoe(h.effect))?.effect.markTargetId;

/** What the needs of a reaction ask of its event; the moment of a turn (offerAtMoment) has who set it off alone. */
type NeedsOf = Pick<CombatEvent, 'actor' | 'targets'> & Partial<Pick<CombatEvent, 'against' | 'damage' | 'spell' | 'attackKind'>>;

/**
 * Those of `options` whose needs (model.ts ReactionNeeds) hold; the shield is the sheet's (reactions.ts reactionOptions). `near`:
 * whose distance `feet` counts for one that protects it. Sight of who set it off is asked for at every moment but a hit and a
 * save made, whether or not the reaction says so (a mapping may leave it out): the card names that creature. A hit's and a
 * save's card names it only where its reader may know it. At `allyHit` `by` is the creature protected; one's own hit asks
 * nothing of a reaction to another's (`self`).
 */
async function neededHold(campaignId: string, event: NeedsOf, on: ReactionMoment, reactor: Token, options: ReactionOption[], by: Token | undefined, near = by): Promise<ReactionOption[]> {
  const { mapId } = event.actor ?? event.targets[0].creature;
  const ownHit = ({ hook }: ReactionOption) => (on === 'hit' || on === 'saved') && hook.on === 'allyHit';
  const needsSight = (o: ReactionOption) => (on !== 'hit' && on !== 'saved') || (o.hook.sees === true && !ownHit(o));
  const asksFeet = (o: ReactionOption) => o.hook.feet !== undefined && !ownHit(o);
  const saved = event.against?.kind === 'dc';
  const dealt = event.damage?.parts.flatMap((p) => (p.type && p.amount > 0 ? [p.type] : [])) ?? [];
  const foe = options.some((o) => o.hook.marked && !o.foe) ? await foeNamedBy(campaignId, reactor) : undefined;
  const actorId = event.actor?.characterId ?? event.actor?.tokenId;
  const kindFits = options.filter(({ hook, foe: named }) => (!hook.attack || hook.attack === event.attackKind) && (!hook.weapon || !event.spell)
    && (!saved || (on !== 'allyHit' && on !== 'allyDamaged') || hook.saves === true)
    && (!('types' in hook) || !hook.types || hook.types.some((t) => dealt.includes(t)))
    && (!hook.marked || (!!actorId && [actorId, event.actor?.tokenId].includes(named ?? foe))));
  if (!kindFits.some((o) => asksFeet(o) || needsSight(o))) return kindFits;
  const map = await mapTokens(campaignId, mapId);
  if (!by || !near || !map) return kindFits.filter((o) => !asksFeet(o) && !needsSight(o));
  const close = kindFits.filter((o) => !asksFeet(o) || withinReach(reactor, o.hook.do === 'disadvantage' && on === 'allyAttacked' && !o.hook.toAttacker ? near : by, o.hook.feet!, map));
  const sees = close.some(needsSight) && (await whoNotices(campaignId, mapId, [reactor], by)).has(reactor.id);
  return close.filter((o) => !needsSight(o) || sees);
}

/** The creatures an attack that missed can be turned on (Stand Against the Tide): within its reach of the attacker, and shown to everyone who may choose. */
async function redirectTargets(campaignId: string, map: TableMap, tokens: readonly Token[], attacker: Token, reactor: Token, feet: number): Promise<Token[]> {
  const shown = await shownToItsPlayers(campaignId, reactor, tokens.map((t) => t.id));
  const frame = { ...frameOf(map), gridType: map.gridType as GridType, tokens: [] };
  return tokens.filter((t) => t.id !== attacker.id && t.id !== reactor.id && t.type !== 'object' && (t.layer ?? 'token') === (attacker.layer ?? 'token')
    && shown.has(t.id) && tokenDistanceFt(attacker, t, frame) <= feet).slice(0, 20);
}

/**
 * An attack that missed: a card for the creature it was made on, where it can turn it on another (model.ts ReactionHook `redirect`), one
 * choice for each creature. False where it cannot, or stands beside nobody its player is shown: the event goes on.
 */
async function openMissedWindow(io: Server, asked: Asked, event: CombatEvent, request: CombatAttackRequest, token: Token, at: CardMoment): Promise<boolean> {
  const { member: { campaignId }, table, actor } = asked;
  const [target] = event.targets;
  if (target.outcome !== 'miss' || !actor || event.attackKind !== 'melee' || event.redirected || !getCombatState(campaignId).active) return false;
  if (event.secret && token.controlledBy) return false;
  const { automation, rules } = await campaignSettings(campaignId);
  const mode = modeOf(automation, 'reactions');
  if (mode === 'manual') return false;
  const open = (await reactionsOf(campaignId, token, 'missed', rules, await mappingRows())).filter((o) => o.hook.do === 'redirect');
  const [option] = open.length > 0 ? await neededHold(campaignId, event, 'missed', token, open, actor) : [];
  if (!option) return false;
  const sides = await sidesOf(campaignId, [actor, token]);
  if (!opposed(sides.get(actor.id), sides.get(token.id))) return false;
  const others = await redirectTargets(campaignId, table.map, table.tokens, actor, token, await meleeReachOf(campaignId, request, actor, (await sheetOf(campaignId, actor))?.data));
  if (others.length === 0) return false;
  event.stage = 'awaitingReaction';
  event.redirect = { request, by: { userId: asked.member.userId, role: asked.member.role === 'GM' ? 'GM' : 'PLAYER' } };
  await storeEvent(campaignId, event);
  await sendCombatEvent(io, campaignId, event);
  const words = (dm: boolean): OfferWords => ({ triggerTokenId: actor.id, triggerName: dm ? tokenDisplayName(actor) : tokenPublicName(actor), text: `${dm ? tokenDisplayName(actor) : tokenPublicName(actor)} missed ${dm ? tokenDisplayName(token) : 'you'}: ${option.name}?` });
  const offered = await offerReaction(io, campaignId, token, {
    kind: 'event', eventId: event.id, reactorTokenId: token.id, mapId: table.map.id, reactorName: tokenPublicName(token), ...words(false), mode,
    options: others.map((t) => ({ key: namedKey(option, t), name: `${option.name}: ${tokenPublicName(t)}` })),
  }, reactionTimeoutMs(automation), closerOf(campaignId, event.id), at, words(true));
  if (offered) return true;
  event.stage = 'rolled';
  delete event.redirect;
  return false;
}

/**
 * The d20 of a repeated attack for its new target, and whether a hit on that one is a critical hit by itself. The d20: the attacker's
 * own part of the mode (`roll.own`) with what the new target gives (its conditions, the effects on it, flanking, sight), as the attacker's client judges a target (sheet/target/reach.ts judgeTarget). A stat
 * block's traits, fear and a heavy weapon are the server's to add as for any attack (resolveAttack). Where the campaign does not count
 * conditions on rolls, or the mode was picked by hand or comes from an older client, the d20 stands as it was sent, and the DM reads so.
 */
async function rollAgainst(campaignId: string, request: CombatAttackRequest, userId: string | null): Promise<{ roll: CombatAttackRequest['roll']; autoCrit?: true; note?: string }> {
  const { roll } = request;
  const [, d20, rest] = /^\s*(1d20|2d20k[hl]1)(?!\w)(.*)$/i.exec(roll.expression) ?? [];
  const plain = d20?.toLowerCase() === '1d20' && !roll.settled;
  const table = await tableMap(campaignId, request.mapId);
  const [actor, target] = [request.actorTokenId, request.targetTokenId].map((id) => table?.tokens.find((t) => t.id === id));
  const own = roll.own ?? (plain ? {} : null);
  const sent = { roll, ...(!plain && { note: SENT_FOR_FIRST }) };
  if (!table || !actor || !target) return sent;
  const seen = userId ? (await seenBy(campaignId, [{ userId, role: 'PLAYER' }])).get(userId) : null;
  // An obscured creature's state is told to nobody but its controller: a die or a critical hit that followed it would tell of it.
  const masked = (t: Token) => t.obscured === true && t.id !== actor.id && (seen ? !seen.tokenIds.has(t.id) : true);
  // Nor hit points that the one who rolls is not sent: what waits for a hurt creature is then the DM's to count.
  const copyOf = (t: Token): Token => (masked(t) ? tokenForRecipient(t, userId ?? undefined) : seen && !sentTokenHp(seen, t.id) ? { ...t, hp: undefined, ...(typeof t.hp?.current === 'number' && t.hp.current <= 0 && { down: true }) } : t);
  const token = copyOf(target);
  const tokens = table.tokens.filter((t) => t.visible !== false && (!seen || seen.sent.has(t.id) || t.id === actor.id)).map((t) => (t.id === token.id ? token : copyOf(t)));
  const effects = (await Promise.all([actor, token].map(async (t) => (masked(t === token ? target : t) ? [] : (await heldOn(campaignId, t)).map((h) => ({ effect: h.effect, targetTokenId: t.id, sourceTokenId: h.sourceTokenId ?? undefined, sourceCharacterId: h.sourceCharacterId ?? undefined, ...(h.hidden && { hidden: true as const }) })))))).flat();
  const sides = await sidesOf(campaignId, table.tokens);
  const map = { ...frameOf(table.map), gridType: table.map.gridType as GridType, tokens, sides: userId ? sidesKnownTo(userId, table.tokens, sides) : sides };
  const attacker = { ...actor, statBlock: undefined };
  const sheet = (await sheetOf(campaignId, actor))?.data;
  // By the kind the request names: the distance to this target decides nothing about a melee weapon that is thrown too.
  const kind = await attackKindOf(campaignId, table, request, actor, target, sheet);
  const ctx = targetContext(attacker, token, map, effects, kind && (kind === 'melee' ? { reach: Infinity } : { range: { normal: 0, long: 0 } }));
  // A hit on a paralyzed or unconscious creature within 5 feet, as the client of one who is sent it finds it; autoCritOf looks again.
  const autoCrit = tokens.includes(token) && autoCritReason(ctx) ? { autoCrit: true as const } : {};
  if (!d20 || !own || conditionsOnRollsMode(table.map.campaign.automation) !== 'auto') return { ...sent, ...autoCrit };
  const areas = await prisma.mapArea.findMany({ where: { mapId: request.mapId, kind: 'area' } });
  const placed = attackSituation(attacker, token, map, { reach: 5 }, optionalRulesOf(table.map.campaign.rules), { areas, effects, weapon: null, rules: tableRulesOf(table.map.campaign.rules) });
  // A feature of the attacker's that asks for something of the target ("an ally beside it"): only what holds here and not everywhere.
  const mods = sheet ? againstFoe(collectModifiers({ sheet, applied: effects.filter((e) => e.targetTokenId === actor.id && !e.hidden).map((e) => e.effect), mind: formOf(sheet)?.mind }), [token.id, token.characterId]) : [];
  const counts = (tags: Record<string, boolean>) => (sheet ? sheetRollReasons(sheet, { kind: 'attack' }, mods, tags).filter((r) => !r.conditional) : []);
  const everywhere = new Set(counts({}).map((r) => r.label));
  const { mode, reasons } = rollModeFor({ kind: 'attack', extra: [
    ...(own.adv ? [{ label: 'Its own', effect: 'adv' as const }] : []), ...(own.dis ? [{ label: 'Its own', effect: 'dis' as const }] : []),
    ...targetReasons({ conditions: ctx.conditions, distanceFt: ctx.distanceFt, against: ctx.against, situation: placed.reasons.filter((r) => ABOUT_TARGET.has(r.label) && r.label !== LANCE_TOO_CLOSE) }),
    ...counts(Object.fromEntries(ctx.tags.map((t) => [t, true]))).filter((r) => !everywhere.has(r.label)),
  ] });
  const both = mode === 'normal' && (['adv', 'dis'] as const).every((e) => reasons.some((r) => !r.conditional && r.effect === e));
  return { roll: { expression: `${{ advantage: '2d20kh1', disadvantage: '2d20kl1', normal: '1d20' }[mode]}${rest}`, ...(both && { settled: true as const }), own }, ...autoCrit };
}
/** Said to the DM of a repeated attack whose mode could not be worked out for its new target. */
const SENT_FOR_FIRST = 'The d20 is as it was rolled against the first target';

/** The attack turned on another creature: the same one, made anew by who made it, at no cost. What was said of the first creature (its cover, its state) is not said of this one. */
async function redirectAttack(io: Server, campaignId: string, { redirect, id }: CombatEvent, name: string, targetTokenId: string): Promise<void> {
  const parsed = CombatRequestSchema.safeParse(redirect!.request);
  if (!parsed.success || parsed.data.kind !== 'attack') return;
  const { cover: _cover, autoCrit: _crit, requestId: _id, groupId: _group, reaction: _reaction, bonus: _bonus, feature: _feature, haste: _haste, typed: _typed, ...request } = parsed.data as CombatAttackRequest & TurnFields;
  const { userId, role } = redirect!.by;
  const again = await rollAgainst(campaignId, { ...request, targetTokenId }, role === 'GM' ? null : userId);
  const done = await resolveRequest(io, { campaignId, userId, role }, { ...request, targetTokenId, roll: again.roll, ...(again.autoCrit && { autoCrit: true }) }, { pay: async () => ({ ok: true }), onSuccess: 'none', redirected: { ...(again.note && { note: again.note }) } });
  if (!done.ok) await tellGms(campaignId, name, `${name}: the attack could not be repeated: ${done.error}. Make it by hand.`, targetTokenId);
  logger.debug('an attack was turned on another creature', { campaignId, eventId: id });
}

/** The creatures a hit can be turned on (`elsewhere`): near enough to who turns it, standing, on its layer, shown to everyone who may pick and to the attacker's players (the log names the new target), and neither of the attack's two. */
async function hitPicks(campaignId: string, event: CombatEvent, token: Token, feet: number): Promise<Token[]> {
  const map = await mapTokens(campaignId, event.targets[0].creature.mapId);
  const attacker = map?.tokens.find((t) => t.id === event.actor?.tokenId);
  if (!map || !attacker) return [];
  const ids = map.tokens.map((t) => t.id);
  const [shown, sent] = await Promise.all([token, attacker].map((t) => shownToItsPlayers(campaignId, t, ids)));
  const near = map.tokens.filter((t) => ![token.id, attacker.id, event.targets[0].creature.tokenId].includes(t.id) && t.type !== 'object' && (t.layer ?? 'token') === (token.layer ?? 'token') && shown.has(t.id) && sent.has(t.id) && withinReach(token, t, feet, map));
  const dead = await Promise.all(near.map((t) => isDead(campaignId, t)));
  return near.filter((_, i) => !dead[i]).slice(0, 20);
}

/**
 * The creatures an attack not rolled yet can be made on in place of `token` (`divert`): those that give it cover, or the one nearest to the attacker.
 * None its players are not shown, or the attacker's: that it cannot be taken, or the new target, would tell of it.
 * shortcut: of two as near the first on the map is taken, and a ranged attack's range is not asked; the DM turns it by hand where a table minds.
 */
async function divertPicks(campaignId: string, event: CombatEvent, token: Token, { to }: Extract<ReactionHook, { do: 'divert' }>): Promise<Token[]> {
  const { mapId, tokenId } = event.targets[0].creature;
  const table = await tableMap(campaignId, mapId, event.announced?.stood);
  const attacker = table?.tokens.find((t) => t.id === event.actor?.tokenId);
  if (!table || !attacker || event.redirected) return [];
  const map = { ...frameOf(table.map), gridType: table.map.gridType as GridType, tokens: [] };
  const ids = table.tokens.map((t) => t.id);
  const [shown, sent] = await Promise.all([token, attacker].map((t) => shownToItsPlayers(campaignId, t, ids)));
  const others = table.tokens.filter((t) => ![attacker.id, tokenId].includes(t.id) && t.type !== 'object' && (t.layer ?? 'token') === (token.layer ?? 'token') && shown.has(t.id) && sent.has(t.id));
  const dead = await Promise.all(others.map((t) => isDead(campaignId, t)));
  const standing = others.filter((_, i) => !dead[i]);
  if (to === 'holder') return token.mountedOn === tokenId ? [token] : [];
  if (to === 'cover') return standing.filter((t) => withinReach(token, t, 5, map) && (coverFrom({ token: attacker }, token, map, [], [t]) ?? 'none') !== 'none').slice(0, 20);
  const reach = event.attackKind === 'melee' ? await meleeReachOf(campaignId, event.announced!.request as CombatAttackRequest, attacker, (await sheetOf(campaignId, attacker))?.data) : Infinity;
  const [nearest] = standing.map((t) => ({ t, feet: tokenDistanceFt(attacker, t, map) })).sort((a, b) => a.feet - b.feet);
  return nearest && nearest.feet <= reach ? [nearest.t] : [];
}

/** `options` with each that turns the attack or the hit on another creature once for every one it can name, and without one that finds none or that this attacker is safe from. */
async function withPicks(campaignId: string, event: CombatEvent, token: Token, options: ReactionOption[]): Promise<ReactionOption[]> {
  return (await Promise.all(options.map(async (o) => {
    const { hook } = o;
    if (hook.do !== 'elsewhere' && hook.do !== 'divert') return [o];
    // An attack on the holder's mount, onto the holder itself.
    if (hook.do === 'divert' && hook.to === 'holder') return token.mountedOn && token.mountedOn === event.targets[0].creature.tokenId && !event.redirected ? [o] : [];
    const picks = hook.do === 'divert' ? await divertPicks(campaignId, event, token, hook) : await hitPicks(campaignId, event, token, hook.feet ?? 5);
    if (hook.do === 'divert' && hook.to === 'nearest') {
      const { tokenId, characterId = null } = event.actor!;
      const safe = hook.oncePerTarget && token.characterId && await usedOnBefore(campaignId, token.characterId, o.feature ?? o.name, { tokenId, characterId });
      return picks.length > 0 && safe !== 'known' ? [o] : [];
    }
    return picks.map((t) => ({ ...o, key: namedKey(o, t), name: `${o.name} onto ${tokenPublicName(t)}` }));
  }))).flat();
}

/** The reactions as a card lists them. */
const choicesOf = (options: readonly ReactionOption[]) => options.map((o) => ({ key: o.key, name: o.name, ...(o.slotLevels && { slotLevels: o.slotLevels }), ...(o.typed && { typed: true as const }), ...(o.granted && { dice: `1${grantedDieText(o.granted)}` }) }));

/** What changes the hit itself (beforeDamage). */
const CHANGES_HIT: ReadonlySet<ReactionOption['hook']['do']> = new Set(['reroll', 'normal', 'elsewhere']);

/** An option that changes the damage: it needs damage the server rolled, so with attack damage by hand there is no card for it. */
const onDamage = ({ hook }: ReactionOption) => hook.do === 'halve' || hook.do === 'reduce' || hook.do === 'instead' || hook.do === 'none';

/** Whether a creature took a reaction to this target's hit or damage already: one each. One more d20 may cost no reaction; where it did, `reactionsOf` finds it used. */
const reactedTo = (target: CombatTarget, tokenId: string): boolean => target.reactions?.some((r) => r.by.tokenId === tokenId && !r.d20) === true;

/** The key of a reaction that names the creature it is taken for: the reaction's, then the creature's. */
const namedKey = (option: ReactionOption, token: Token) => `${option.key}>${token.id}`;

/** What an answer names besides its reaction: the creature picked, a token's id. */
const pickedOn = (card: ReactionOffer, answer: ReactionAnswer, { key }: ReactionOption): string => (answer.option ?? card.options![0].key).slice(key.length + 1).split('>')[0];

/** A creature that may act for others an event harms: what it can do for each. */
interface Protector { token: Token; near: Array<{ ally: Token; options: ReactionOption[] }> }

/**
 * Who can act for a creature this event harms (`allyHit`, before its damage lands; `allyDamaged`, after it), in the order of initiative.
 * Nobody opposed to that creature, nor a friend of who harms it unless that creature's as well; as at `allyAttacked`, no player's
 * creature of a secret event, and none for one its player is not sent. `fits`: what the window now open can still change.
 */
async function protectorsOf(campaignId: string, event: CombatEvent, on: 'allyHit' | 'allyDamaged' | 'allySaveFailed', harmed: readonly CombatTarget[], rules: Record<string, unknown>, rows: Awaited<ReturnType<typeof mappingRows>>, fits: (o: ReactionOption, target: CombatTarget) => boolean = () => true): Promise<Protector[]> {
  const mapId = harmed[0]?.creature.mapId;
  const here = getCombatState(campaignId).combatants.filter((c) => c.mapId === mapId && c.tokenId !== event.actor?.tokenId && !harmed.some((t) => reactedTo(t, c.tokenId)));
  if (here.length === 0) return [];
  const tokens = await eventTokens(campaignId, event);
  const actor = tokens.find((t) => t.id === event.actor?.tokenId);
  const sides = await sidesOf(campaignId, tokens);
  const together = (a: Token, b: Token) => allied(sides.get(a.id), sides.get(b.id));
  const found: Protector[] = [];
  for (const { tokenId } of here) {
    const token = tokens.find((t) => t.id === tokenId);
    if (!token || (event.secret && token.controlledBy)) continue;
    const all = await reactionsOf(campaignId, token, on, rules, rows);
    if (all.length === 0) continue;
    const near: Protector['near'] = [];
    for (const target of harmed) {
      const ally = target.creature.tokenId === tokenId ? undefined : tokens.find((t) => t.id === target.creature.tokenId);
      if (!ally || ally.type === 'object' || opposed(sides.get(token.id), sides.get(ally.id)) || (actor && together(token, actor) && !together(token, ally))) continue;
      const open = all.filter((o) => fits(o, target));
      const options = open.length > 0 ? await neededHold(campaignId, event, on, token, open, on === 'allyDamaged' ? actor : ally) : [];
      if (options.length > 0 && (await sentToItsPlayers(campaignId, token, ally.id))) near.push({ ally, options });
    }
    if (near.length > 0) found.push({ token, near });
  }
  return found;
}

/** A card of an event: what its reactor can do for itself, and for others. */
interface EventCard { token: Token; options: ReactionOption[]; near: Protector['near'] }
/** `cards` with what each protector can do for others: on its own card, as one creature takes one reaction to one event. */
function withProtectors(cards: EventCard[], protectors: readonly Protector[]): void {
  for (const { token, near } of protectors) {
    const own = cards.find((c) => c.token.id === token.id);
    if (own) own.near = [...own.near, ...near];
    else cards.push({ token, options: [], near });
  }
}

/** The target of the event a card's answer names, with whose reaction it is: another creature's (namedKey), else the reactor's own. */
function answeredFor(event: CombatEvent, card: ReactionOffer, answer: ReactionAnswer): { target: CombatTarget | undefined; ally: boolean } {
  const key = answer.option ?? card.options?.[0]?.key ?? '';
  const ally = event.targets.find((t) => t.creature.tokenId !== card.reactorTokenId && key.endsWith(`>${t.creature.tokenId}`));
  return { target: ally ?? event.targets.find((t) => t.creature.tokenId === card.reactorTokenId), ally: !!ally };
}

/** A card's choices: the reactor's own (`own`), and for each creature it can act for, named where the card holds more than that one creature. */
function choicesFor(token: Token, own: readonly ReactionOption[], near: Protector['near']): ReturnType<typeof choicesOf> {
  if (near.length === 0) return choicesOf(own);
  const alone = own.length === 0 && near.length === 1;
  const named = (o: ReactionOption, of: Token) => (alone ? o.name : `${o.name}: ${tokenPublicName(of)}`);
  return [
    ...choicesOf(own.map((o) => ({ ...o, name: named(o, token) }))),
    ...near.flatMap(({ ally, options }) => choicesOf(options.map((o) => ({ ...o, key: namedKey(o, ally), name: named(o, ally) })))),
  ];
}

/** The moment of a stored hit or a waiting attack, as its request read it. */
const momentOf = ({ turnId, turnsBegun, begun }: CardMoment): CardMoment => ({ turnId, turnsBegun, ...(begun && { begun }) });

/** Whom a card says is harmed: "you", the one creature near the reactor, or creatures near it; `dm`: by its real name. */
const harmedWords = (own: boolean, near: Protector['near'], dm: boolean): string =>
  (near.length === 0 ? 'you' : !own && near.length === 1 ? `${dm ? tokenDisplayName(near[0].ally) : tokenPublicName(near[0].ally)} near you` : 'creatures near you');

/**
 * Open the reaction window of an event whose outcomes are in: a card to each hit target that can react and to each creature
 * that can act for it, to its controller and the GMs. False where none can: the event goes on. `only`: one kind of reaction, for a hit that stops
 * before its damage: `ac` before it is rolled, `damage` (halved, less) after it.
 */
async function openReactionWindow(io: Server, campaignId: string, event: CombatEvent, at: CardMoment, only?: 'ac' | 'damage'): Promise<boolean> {
  const darts = ofDarts(event);
  const hits = event.against?.kind === 'ac' || darts ? event.targets.filter((t) => t.outcome === 'hit') : [];
  if (hits.length === 0 || !getCombatState(campaignId).active) return false;
  const { automation, rules } = await campaignSettings(campaignId);
  const mode = modeOf(automation, 'reactions');
  if (mode === 'manual') return false;
  const tokens = await eventTokens(campaignId, event);
  const rows = await mappingRows();
  const cards: Array<EventCard & { target: CombatTarget }> = [];
  // Darts are no attack: of what answers a hit, Shield alone names them.
  const fits = (o: ReactionOption, target: CombatTarget) => (!darts || (o.key === SHIELD_KEY && shieldStops(event.spell?.name))) && (!only || onDamage(o) === (only === 'damage')) && (!onDamage(o) || (!!event.damage && !!target.damage)) && (!CHANGES_HIT.has(o.hook.do) || beforeDamage(event, o));
  for (const target of hits) {
    const token = tokens.find((t) => t.id === target.creature.tokenId);
    // A secret attack is the GM's and its actor's alone: a player's creature is not asked (it would tell them).
    if (!token || token.id === event.actor?.tokenId || (event.secret && token.controlledBy && token.characterId)) continue;
    // One reaction to one hit: it may have its next one already where its turn began while the damage waited.
    // shortcut: any other reaction counts by the turn now, so one spent before that turn began is not known and one spent since bars it; keep the round's uses if a table meets it.
    if (reactedTo(target, token.id)) continue;
    const open = (await reactionsOf(campaignId, token, 'hit', rules, rows)).filter((o) => fits(o, target));
    const options = open.length > 0 ? await withPicks(campaignId, event, token, await neededHold(campaignId, event, 'hit', token, open, tokens.find((t) => t.id === event.actor?.tokenId))) : [];
    if (options.length > 0) cards.push({ target, token, options, near: [] });
  }
  for (const { token, near: all } of darts ? [] : await protectorsOf(campaignId, event, 'allyHit', hits, rules, rows, fits)) {
    const near = (await Promise.all(all.map(async ({ ally, options }) => ({ ally, options: await withPicks(campaignId, event, token, options) })))).filter((n) => n.options.length > 0);
    if (near.length > 0) cards.push({ target: hits[0], token, options: [], near });
  }
  if (cards.length === 0) return false;
  event.stage = 'awaitingReaction';
  // A stat block's reaction is the GMs' to take, also where a player controls its creature.
  const dmOnly = (options: readonly ReactionOption[]) => options.length > 0 && options.every((o) => o.source === 'statBlock');
  // That somebody else can act for the creature hit is told to nobody but who can.
  if (cards.some((c) => dmOnly(c.options) || c.near.length > 0)) event.dmWindow = true;
  await storeEvent(campaignId, event);
  await sendCombatEvent(io, campaignId, event);
  let offered = 0;
  const begunNow = getCombatState(campaignId).turnsBegun;
  for (const { target, token, options, near } of cards) {
    const reactor = creatureOf(token, target.creature.mapId);
    // `at` counts the turns of the creature hit: one that acts for it goes by its own.
    const own = near.length > 0 ? { ...at, turnsBegun: (at.begun ?? begunNow)?.[token.id] ?? 0 } : at;
    const critical = [...options, ...near.flatMap((n) => n.options)].every((o) => o.hook.do === 'normal') && { critical: true as const };
    // The attacker by a name the creature's player may know (as a save's prompt names it).
    const known = !token.controlledBy || (!!event.actor && await sentToItsPlayers(campaignId, token, event.actor.tokenId));
    // What hit: as the creature's player may know it, and for the GMs by its own name. No name: it is not told.
    const wordsOf = (name: string | undefined, dm = false): OfferWords => ({
      triggerTokenId: name ? event.actor!.tokenId : null, triggerName: name ?? UNKNOWN_CREATURE,
      text: `${name ?? UNKNOWN_CREATURE}'s ${(name && event.spell?.name) || 'attack'} hits ${harmedWords(false, near, dm)}.`,
    });
    const offer = await offerReaction(io, campaignId, dmOnly(options) ? null : token, {
      kind: 'event', eventId: event.id, reactorTokenId: token.id, mapId: target.creature.mapId, reactorName: reactor.name,
      ...wordsOf(known ? event.actor?.name : undefined), mode, options: choicesFor(token, options, near),
    }, reactionTimeoutMs(automation), closerOf(campaignId, event.id), { ...own, ...critical }, wordsOf(event.actor?.realName ?? event.actor?.name, true));
    if (offer) offered += 1;
  }
  return offered > 0;
}

/** Closes a card of this event, one change of the event at a time. */
const closerOf = (campaignId: string, eventId: string): EventCardClose => (io, card, choice, by, answer, actor) => oneAtATime(eventId, () => closeCard(io, campaignId, card, choice, by, answer, actor));

// ── Before the roll: a spell cast, a creature near the reactor attacked ──

const isCountered = (event: CombatEvent | null): boolean => event?.reactions?.some((r) => r.cancels) === true;

/** Those of `options` that the creature attacked does not have itself, where they ask for that. */
async function unshared(campaignId: string, attacked: Token, options: ReactionOption[]): Promise<ReactionOption[]> {
  const own = new Set((await attackerModifiers(campaignId, attacked)).flatMap(({ source, modifier }) => (modifier.kind === 'reaction' ? [source.name.toLowerCase()] : [])));
  return options.filter((o) => !o.hook.unlessShared || !own.has((o.feature ?? o.name).toLowerCase()));
}

/** Who can answer an attack or a cast before its roll, in the order of initiative, each with what it can take. */
async function answerersOf(campaignId: string, event: CombatEvent, on: (typeof ANNOUNCED_MOMENTS)[number], rules: Record<string, unknown>): Promise<Array<{ token: Token; options: ReactionOption[] }>> {
  const { actor: by } = event;
  const target = on === 'castSpell' ? undefined : event.targets[0]?.creature.tokenId;
  if (!by || (on !== 'castSpell' && event.against?.kind !== 'ac')) return [];
  // Who is asked: of an attack on it, the creature attacked alone; else every other one in the fight but the two.
  const own = on === 'attacked';
  const here = getCombatState(campaignId).combatants.filter((c) => c.mapId === by.mapId && c.tokenId !== by.tokenId && (c.tokenId === target) === own && (own || on === 'allyAttacked' || !economyOf(c).reaction));
  if (here.length === 0) return [];
  const tokens = await eventTokens(campaignId, event);
  const actor = tokens.find((t) => t.id === by.tokenId);
  const attacked = target && tokens.find((t) => t.id === target);
  // An object attacked is no ally to protect.
  if (!actor || (on !== 'castSpell' && (!attacked || attacked.type === 'object'))) return [];
  const sides = await sidesOf(campaignId, tokens);
  const apart = (a: Token, b: Token) => opposed(sides.get(a.id), sides.get(b.id));
  const together = (a: Token, b: Token) => allied(sides.get(a.id), sides.get(b.id));
  const rows = await mappingRows();
  const found: Array<{ token: Token; options: ReactionOption[] }> = [];
  for (const { tokenId } of here) {
    const token = tokens.find((t) => t.id === tokenId);
    // A secret attack or cast is the GM's and its actor's alone, as in the window of a hit.
    if (!token || (event.secret && token.controlledBy) || (!own && (together(token, actor) || (attacked && apart(token, attacked))))) continue;
    const all = await reactionsOf(campaignId, token, on, rules, rows);
    const alone = all.some(({ hook }) => 'alone' in hook) && event.targets[0]?.creature.tokenId === token.id && (await aimedAtOne(campaignId, event));
    const among = event.targets.some((t) => t.creature.tokenId === token.id);
    const mine = all.filter(({ hook }) => (alone || !('alone' in hook)) && (among || !('spares' in hook)));
    const open = attacked && mine.some((o) => o.hook.unlessShared) ? await unshared(campaignId, attacked, mine) : mine;
    // A disadvantage already given to the attack is none to give again.
    const left = open.filter((o) => o.hook.do !== 'disadvantage' || !event.targets[0]?.reactions?.some((r) => r.disadvantage));
    const options = left.length > 0 ? await withPicks(campaignId, event, token, await neededHold(campaignId, event, on, token, left, actor, attacked || actor)) : [];
    if (options.length === 0) continue;
    // A creature its player is not sent is not told of by a card, however near it stands.
    if (attacked && !(await sentToItsPlayers(campaignId, token, attacked.id))) continue;
    found.push({ token, options });
  }
  return found;
}

/** The level a spell is cast at: the slot's, never below its own; 0 for a cantrip. */
const castLevelOf = async (campaignId: string, spell: NonNullable<CombatEvent['spell']>): Promise<number> =>
  Math.max(spell.slotLevel ?? 0, (await spellRowOf(campaignId, { name: spell.name, ...(spell.id && { id: spell.id }) }))?.level ?? 0);

/**
 * Open the first window from `from` on that somebody can answer, before anything of the event is rolled: it is stored with
 * what it was asked with, and waits. False where nobody can: nothing is changed, and the event goes on.
 */
async function openAnnounced(io: Server, campaignId: string, event: CombatEvent, ask: Omit<CombatAnnounced, 'at'>, from: (typeof ANNOUNCED_MOMENTS)[number] = 'castSpell'): Promise<boolean> {
  const fight = getCombatState(campaignId);
  if (!fight.active || !event.actor) return false;
  const { automation, rules } = await campaignSettings(campaignId);
  const mode = modeOf(automation, 'reactions');
  if (mode === 'manual') return false;
  const { turnsBegun } = fight;
  for (const on of ANNOUNCED_MOMENTS.slice(ANNOUNCED_MOMENTS.indexOf(from))) {
    // Read as the event waits: one that set off an opportunity attack where it stood then.
    const answerers = await answerersOf(campaignId, { ...event, announced: { ...ask, at: on } }, on, rules);
    if (answerers.length === 0) continue;
    const stage = event.stage;
    event.stage = 'awaitingReaction';
    event.announced = { ...ask, at: on };
    await storeEvent(campaignId, event);
    await sendCombatEvent(io, campaignId, event);
    const { actor, targets: [target], spell } = event;
    const spellTold = spell && `${spell.name} (${await castLevelOf(campaignId, spell).then((level) => (level > 0 ? `level ${level}` : 'cantrip'))})`;
    const shown = !!spell && (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { playersSeeTargetNumbers: true } }))?.playersSeeTargetNumbers === true;
    let offered = 0;
    for (const { token, options } of answerers) {
      const reactor = creatureOf(token, actor.mapId);
      const wordsOf = (name: string, attacked: string | undefined, dm: boolean): OfferWords => ({
        triggerTokenId: actor.tokenId, triggerName: name,
        text: on === 'attacked' ? `${name} attacks you.` : on === 'allyAttacked' ? `${name} attacks ${attacked} near you.` : `${name} casts ${dm || shown ? spellTold : 'a spell'}${dm ? ` near ${reactor.realName ?? reactor.name}` : ''}.`,
      });
      const offer = await offerReaction(io, campaignId, token, {
        kind: 'event', eventId: event.id, reactorTokenId: token.id, mapId: actor.mapId, reactorName: reactor.name,
        ...wordsOf(actor.name, target?.creature.name, false), mode, options: choicesOf(options),
      }, reactionTimeoutMs(automation), closerOf(campaignId, event.id), { turnId: ask.turnId, turnsBegun: turnsBegun?.[token.id] ?? 0, ...freeOf(options), ...(options.some((o) => o.hook.do === 'attack') && { attack: true as const }) },
      wordsOf(actor.realName ?? actor.name, target && (target.creature.realName ?? target.creature.name), true));
      if (offer) offered += 1;
    }
    if (offered > 0) return true;
    event.stage = stage;
    delete event.announced;
  }
  return false;
}

/** Whether a reaction has settled what the window now open can change: the spell countered, the disadvantage given. */
const isDecided = (event: CombatEvent): boolean => isCountered(event) || (event.announced?.at === 'allyAttacked' && event.targets[0]?.reactions?.some((r) => r.disadvantage) === true);

/**
 * `effect.apply` naming a cast (`castEventId`, the caster's own effect: Blur, Spiritual Weapon) puts it on at once, `put`, as
 * where nobody can counter it: a wait would say that somebody can. While the cast can still be countered the event keeps what
 * that changed, written with the rows, for failCast to take back. Null where the cast was countered already: nothing is put on.
 */
export async function putOnWithCast<T>(member: EffectMember, data: EffectApply, put: (within?: WithinApply) => Promise<T>): Promise<T | null> {
  const { castEventId } = data;
  if (!castEventId) return put();
  return oneAtATime(castEventId, async () => {
    const event = await readEvent(member.campaignId, castEventId);
    const characterId = event?.actor?.characterId;
    // A creature's cast is named by its token, which only the GM may name.
    const own = characterId ? characterId === data.sourceCharacterId : member.role === 'GM' && !!event?.actor && event.actor.tokenId === data.sourceTokenId;
    if (!event || !own) return put();
    // Only its caster's player, or the GM, speaks for a cast.
    if (characterId && member.role !== 'GM' && !(await prisma.character.findFirst({ where: { id: characterId, ...playedBy(member.userId) }, select: { id: true } }))) return put();
    if (isCountered(event)) return null;
    const { announced } = event;
    if (announced?.at !== 'castSpell') return put();
    return put(async (tx, _applied, created, replaced) => {
      if (created.length === 0) return;
      const had = announced.castEffect;
      const hp = !characterId ? undefined : ((await tx.character.findUnique({ where: { id: characterId }, select: { data: true } }))?.data as { hp?: { temporary?: unknown } } | null)?.hp;
      const grant = tempHpGrantOf(hp);
      // The mark of a replaced row's grant names the new row already (keepTempHp).
      const older = grant && created.includes(grant.effectId) ? replaced.find((r) => r.targetCharacterId === characterId)?.id : undefined;
      announced.castEffect = {
        ...(had ?? { temporary: Number(hp?.temporary) || 0, ...(grant && { grant: { ...grant, ...(older && { effectId: older }) } }) }),
        rows: [...(had?.rows ?? []), ...created], replaced: [...(had?.replaced ?? []), ...replaced],
      };
      await storeEvent(member.campaignId, event, tx);
    });
  });
}

/** A card of an announced event closed: the window stays open while another waits that can still do something; then the next window, or the event goes on. `diverted`: it is made on another creature now, whose windows are asked. */
async function afterAnnounced(io: Server, campaignId: string, event: CombatEvent, atOnce = false, diverted = false): Promise<void> {
  const { at, castEffect: _castEffect, ...ask } = event.announced!;
  // Decided, nothing is left to answer but by an attack: a second disadvantage adds nothing, a spell fails once. Those reactions are kept.
  const decided = isDecided(event);
  for (const card of eventOffers(campaignId, event.id)) if (atOnce || (decided && !offersAttack(card.id))) await endOffer(io, card.id, 'skip', 'dm');
  if (eventOffers(campaignId, event.id).length > 0) {
    await storeEvent(campaignId, event);
    return;
  }
  const next = diverted ? 'allyAttacked' : ANNOUNCED_MOMENTS[ANNOUNCED_MOMENTS.indexOf(at) + 1];
  if (isCountered(event)) await failCast(io, campaignId, event);
  else if (atOnce || !next || !(await openAnnounced(io, campaignId, event, ask, next))) await goOn(io, campaignId, event, ask, atOnce);
  // The cast's later attacks waited for this window alone.
  if (at === 'castSpell' && !ask.behind && event.groupId) await releaseGroup(io, campaignId, event);
}

/**
 * The events among `events` that wait before their roll with no card open for them (a restart dropped the cards, which are held
 * in memory) go on as if everybody had skipped: what they cost is spent, and nothing else would call for them. A later attack
 * of a cast is left alone while the cast's first one still waits: it goes on with that one.
 */
async function resumeLost(campaignId: string, events: readonly CombatEvent[]): Promise<void> {
  for (const { id, announced } of events) {
    if (!announced || eventOffers(campaignId, id).length > 0) continue;
    // Read again in the event's own step: one that is only just being offered has its cards by then.
    await oneAtATime(id, async () => {
      const event = await readEvent(campaignId, id);
      if (!event?.announced || eventOffers(campaignId, id).length > 0) return;
      const { behind } = event.announced;
      const first = behind ? await readEvent(campaignId, behind) : null;
      if (first?.announced?.at === 'castSpell') return;
      // The first one was countered: this one fails with it, as in `releaseGroup`.
      const by = first?.reactions?.filter((r) => r.cancels);
      if (by?.length) {
        event.reactions = by;
        await failCast(getSocketInstance(), campaignId, event);
        return;
      }
      await afterAnnounced(getSocketInstance(), campaignId, event);
    }).catch((err) => logger.warn('an attack or cast that lost its cards did not go on', { err, campaignId, eventId: id }));
  }
}

/** The later attacks of a cast whose first one is answered: each fails with it, or goes on to its own windows. */
async function releaseGroup(io: Server, campaignId: string, first: CombatEvent): Promise<void> {
  const rows = await prisma.combatEvent.findMany({ where: { campaignId, groupId: first.groupId, id: { not: first.id } }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  for (const { id } of rows) {
    await oneAtATime(id, async () => {
      const event = await readEvent(campaignId, id);
      if (event?.announced?.behind !== first.id) return;
      const { at: _at, behind: _behind, ...ask } = event.announced;
      const by = first.reactions?.filter((r) => r.cancels);
      if (by?.length) {
        event.reactions = by;
        await failCast(io, campaignId, event);
      } else if (!(await openAnnounced(io, campaignId, event, ask, 'allyAttacked'))) await goOn(io, campaignId, event, ask, false);
    }).catch((err) => logger.warn('a waiting attack of a cast did not go on', { err, campaignId, eventId: id }));
  }
}

/**
 * A countered cast: it is over with nothing rolled and nobody harmed; what it cost stays spent. The creatures its area caught are
 * left out of it: that they were there would tell the table, and an area that caught nobody looks the same.
 */
async function failCast(io: Server, campaignId: string, event: CombatEvent): Promise<void> {
  const castEffect = event.announced?.castEffect;
  delete event.announced;
  delete event.area;
  event.stage = 'applied';
  event.targets = event.targets.filter((t) => !t.added);
  for (const target of event.targets) delete target.pending;
  if (event.targets.length === 0) {
    event.kind = 'cast';
    event.against = null;
    delete event.onSuccess;
  }
  await storeEvent(campaignId, event);
  await sendCombatEvent(io, campaignId, event);
  if (!event.actor || !event.spell) return;
  const { actor: { characterId, tokenId }, spell } = event;
  if (castEffect) {
    await bestEffort('combat.castEffect', async () => {
      const sheet = characterId ? await prisma.character.findUnique({ where: { id: characterId }, select: { data: true } }) : null;
      await takeBackCastEffect(io, campaignId, characterId ?? null, castEffect, concentratesOn(sheet?.data, spell));
    });
  }
  await bestEffort('combat.countered', () => endCasterConcentration(campaignId, { characterId, tokenId }, spell));
}

/** The caster stops concentrating on `spell`, where it still does: its sheet's, or its token's for a creature without one. */
export async function endCasterConcentration(campaignId: string, { characterId, tokenId }: { characterId?: string | null; tokenId: string }, spell: { id?: string | null; name: string }): Promise<void> {
  if (!characterId) return void (await endConcentrationOf(campaignId, { tokenId }, (creature) => concentratesOn(creature, spell)));
  const { character, ended } = await endConcentrationOf(campaignId, { characterId }, (sheet) => concentratesOn(sheet, spell));
  if (ended) await emitCharacterUpdated(campaignId, character, { characterId, userId: character.userId, tokensChanged: false });
}

/** An event that waited before its roll goes on as it was asked, by who asked it, on the map as it is now (one that set off an opportunity attack where it stood then). A creature that is gone takes no part; without one it needs, the event is closed with nothing rolled. */
async function goOn(io: Server, campaignId: string, event: CombatEvent, ask: Omit<CombatAnnounced, 'at'>, atOnce: boolean): Promise<void> {
  const told = toldAtOnce(event);
  delete event.announced;
  if (ask.empty) {
    await sendShape(io, campaignId, event);
    const caster = ask.newCast && event.actor ? (await mapTokens(campaignId, event.actor.mapId))?.tokens.find((t) => t.id === event.actor!.tokenId) : undefined;
    if (caster) afterCast(io, campaignId, event, caster);
    await prisma.combatEvent.deleteMany({ where: { id: event.id } });
    return;
  }
  event.stage = 'rolled';
  const parsed = CombatRequestSchema.safeParse(ask.request);
  const mapId = (event.actor ?? event.targets[0]?.creature)?.mapId;
  const { stood } = ask;
  const table = mapId ? await tableMap(campaignId, mapId, stood) : null;
  const actor = table?.tokens.find((t) => t.id === event.actor?.tokenId);
  const named = event.targets.length;
  event.targets = event.targets.filter((t) => table?.tokens.some((k) => k.id === t.creature.tokenId));
  const member: CombatMember = { campaignId, userId: ask.by.userId, role: ask.by.role };
  const request = parsed.success ? parsed.data : null;
  if (table && actor && request && (named === 0 || event.targets.length > 0)) {
    const me = [{ userId: member.userId, role: 'PLAYER' }];
    const sight = member.role === 'GM' ? null : (await seenBy(campaignId, me)).get(member.userId) ?? null;
    const left = sight && stood && (await seenBy(campaignId, me, NO_COVER)).get(member.userId)?.tokenIds.has(stood.tokenId) ? [stood.tokenId] : [];
    const seen = sight && { ...sight, tokenIds: new Set([...sight.tokenIds, ...left]), sent: new Set([...sight.sent, ...left]) };
    const asked: Asked = { member, table, actor, seen, ...alsoNamesOf(event) };
    const at = momentOf(ask);
    await storeEvent(campaignId, event);
    const done = await carryOut(io, asked, event, request, await sheetOf(campaignId, actor), attackDamageMode(table.map.campaign.automation), ask, at, { atOnce, told });
    const target = table.tokens.find((t) => t.id === event.targets[0]?.creature.tokenId);
    if (done.ok) {
      if (request.kind === 'attack' && target) await afterAttack(io, asked, request, event, target, member.role === 'GM' && event.secret, ask.frenzy === true);
      if (ask.newCast && event.spell) afterCast(io, campaignId, event, actor);
      return;
    }
    logger.warn('a waiting attack or cast could not be rolled', { campaignId, eventId: event.id, error: done.error });
    if (event.opportunity && request.kind === 'attack' && !request.reaction) giveOpportunityBack(campaignId, actor.id, { moverId: request.targetTokenId, turnId: ask.turnId, spell: false, ...(stood && { from: { x: stood.x, y: stood.y, ...(stood.elevation !== undefined && { elevation: stood.elevation }) } }) });
  }
  if (event.targets.length === 0) {
    event.kind = 'cast';
    event.against = null;
    delete event.onSuccess;
  }
  event.stage = 'applied';
  await storeEvent(campaignId, event);
  await sendCombatEvent(io, campaignId, event, told);
  // As an attack that did not wait: with no die rolled it took nothing of the turn, and no flask.
  if (request?.kind === 'attack' && !request.spell && event.actor && !event.roll) {
    const commanded = releaseCommand(campaignId, event.actor.tokenId, event.id);
    if (changeEconomy(campaignId, event.actor.tokenId, (e) => giveBack(e, event.id)).ok || commanded) await resendInitiativeState(io, campaignId);
    if (ask.piece) await bestEffort('combat.flask', () => giveThrownBack(member, ask.piece!));
  }
  if (request?.kind === 'attack' && request.reaction && event.actor) await giveReactionBack(io, campaignId, event.actor.tokenId);
}

// ── Damage taken ──

/** Who took damage from an event already, as the rest of it was left to the GM: asked then (offerToDamaged), never again. */
const damagedBefore = (event: CombatEvent): Set<string> => (event.open ? tokensWhere(event, (t) => !!t.damage?.applied) : new Set());

/**
 * Offer each creature an event damaged, and each that can answer for it, what it can do about that (Hellish Rebuke), once its damage is on: also where the rest of the
 * event is the GM's to decide (`open`). The event waits for no answer. `asked`: damagedBefore, as it stood before this part was put on.
 */
async function offerToDamaged(io: Server, campaignId: string, event: CombatEvent, asked: ReadonlySet<string> = new Set()): Promise<void> {
  if ((event.stage !== 'applied' && !event.open) || !event.actor || !getCombatState(campaignId).active) return;
  const hurt = event.targets.filter((t) => t.damage?.applied && t.damage.amount > 0 && t.creature.tokenId !== event.actor!.tokenId && !asked.has(t.creature.tokenId));
  if (hurt.length === 0) return;
  await bestEffort('combat.damaged', async () => {
    const { automation, rules } = await campaignSettings(campaignId);
    const mode = modeOf(automation, 'reactions');
    if (mode === 'manual') return;
    const tokens = await eventTokens(campaignId, event);
    const actor = tokens.find((t) => t.id === event.actor!.tokenId);
    const rows = await mappingRows();
    const fight = getCombatState(campaignId);
    const cards: EventCard[] = [];
    for (const target of hurt) {
      const token = tokens.find((t) => t.id === target.creature.tokenId);
      // One reaction to one event, as in the window of the hit.
      if (!actor || !token || (event.secret && token.controlledBy) || reactedTo(target, token.id)) continue;
      const open = (await reactionsOf(campaignId, token, 'damaged', rules, rows))
        .filter(({ hook }) => !('keptBy' in hook) || target.byTraits?.some((name) => name.toLowerCase() === hook.keptBy!.toLowerCase()));
      const options = open.length > 0 ? await neededHold(campaignId, event, 'damaged', token, open, actor) : [];
      if (options.length > 0) cards.push({ token, options, near: [] });
    }
    if (actor) withProtectors(cards, await protectorsOf(campaignId, event, 'allyDamaged', hurt, rules, rows));
    for (const { token, options, near } of cards) {
      const reactor = creatureOf(token, hurt[0].creature.mapId);
      const wordsOf = (name: string, dm = false): OfferWords => ({ triggerTokenId: actor!.id, triggerName: name, text: `${name} damages ${harmedWords(options.length > 0, near, dm)}.` });
      await offerReaction(io, campaignId, token, {
        kind: 'event', eventId: event.id, reactorTokenId: token.id, mapId: reactor.mapId, reactorName: reactor.name,
        ...wordsOf(event.actor!.name), mode, options: choicesFor(token, options, near),
      }, reactionTimeoutMs(automation), closeDamaged(campaignId), { on: 'damaged', turnId: fight.turnId, turnsBegun: fight.turnsBegun?.[token.id] ?? 0 }, wordsOf(event.actor!.realName ?? event.actor!.name, true));
    }
  });
}

/** The members, no GM among them, whose copy of the event tells them that this creature took `amount`. */
async function readersOfDamage(campaignId: string, event: CombatEvent, tokenId: string, amount: number): Promise<string[]> {
  const members = await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } });
  const viewerOf = await viewersFor(campaignId, event, members);
  const reads = (m: Member) => projectCombatEvent(event, viewerOf(m))?.targets.some((t) => 'tokenId' in t.creature && t.creature.tokenId === tokenId && t.damage?.amount === amount) === true;
  return members.filter(reads).map((m) => m.userId);
}

/** A card for damage taken is answered: a yes makes the save it asks for an event of its own, cast by the reactor, and pays once that event stands. */
const closeDamaged = (campaignId: string): EventCardClose => (io, card, choice, by, answer, actor) => oneAtATime(card.eventId!, async () => {
  if (!offerOpen(card.id)) return refuse('That reaction is over');
  if (choice === 'use' && actor) {
    const event = await readEvent(campaignId, card.eventId!);
    const { target, ally } = event ? answeredFor(event, card, answer) : { target: undefined, ally: false };
    if (!event || !target?.damage?.applied) return refuse('That reaction is over');
    const ready = await readyToReact(campaignId, card, ally ? 'allyDamaged' : 'damaged', answer);
    if (!ready.ok) return ready;
    const { option, sheet, token, slotLevel } = ready;
    if (option.hook.do === 'attack') {
      // The attack is the holder's own to ask for, as in answer to an attack on another (useReaction).
      const spent = await payReaction(io, campaignId, card, ready, actor);
      if (!spent.ok) return spent;
      await endOffer(io, card.id, choice, by);
      return { ok: true };
    }
    // As much as the damage it answers: what its hit points are told of it, not what a hidden maximum took.
    const told = target.damage.told ?? target.damage.amount;
    const damageFor = 'amount' in option.hook && option.hook.amount === 'same' ? await readersOfDamage(campaignId, event, target.creature.tokenId, told) : undefined;
    if (option.hook.do === 'damage' && option.hook.on !== 'savePassed') {
      const { amount, type } = option.hook;
      const attacker = (await eventTokens(campaignId, event)).find((t) => t.id === card.triggerTokenId);
      if (!attacker) return refuse('That reaction is over');
      const spent = await payReaction(io, campaignId, card, ready, actor);
      if (!spent.ok) return spent;
      await endOffer(io, card.id, choice, by);
      await bestEffort('combat.reflect', () => strikeBack(io, campaignId, { holder: token, attacker, mapId: card.mapId, sheet, backs: [{ name: option.feature ?? option.name, back: { kind: 'reflect', on: 'damage', amount, type }, hidden: false }] }, { ...landedOn(target), ...(damageFor && sheet && !damageFor.includes(sheet.userId) && { toldLess: true }) }, { secret: event.secret }));
      return { ok: true };
    }
    const dice = 'type' in option.hook ? reboundDice(option, sheet?.data, slotLevel, told) : null;
    if (option.hook.do !== 'save' || (option.hook.on !== 'damaged' && option.hook.on !== 'allyDamaged') || !dice || !card.triggerTokenId) return refuse('That reaction cannot be taken now');
    const asked = await resolveRequest(io, { campaignId, userId: actor.userId, role: actor.role }, {
      kind: 'save', mapId: card.mapId, actorTokenId: token.id, targetTokenIds: [card.triggerTokenId], ability: option.hook.ability,
      damage: { expression: dice, parts: [{ expression: dice, type: option.hook.type }] },
      ...(option.source === 'spell' && { spell: { name: option.name, ...(slotLevel !== undefined && { slotLevel }) } }),
    }, { pay: () => payReaction(io, campaignId, card, ready, actor), onSuccess: option.hook.half ? 'half' : 'none', ...(damageFor && { damageFor }), ...(option.hook.dc && { dc: formulaValue({ sum: [8, { proficiency: true }, { ability: option.hook.dc }] }, sheet?.data) }) });
    if (!asked.ok) return asked;
  }
  await endOffer(io, card.id, choice, by);
  return { ok: true };
});

// ── After an attack, after a save ──

/** What a card says of an attack or a save that is over, or of a save not rolled yet: who may answer it, with what, and in answer to which creature. */
interface AfterCard { on: 'attackOver' | 'foeHit' | 'savePassed' | 'saveAsked'; token: Token; trigger: Token; options: ReturnType<typeof choicesOf>; words: (name: string) => string }

/** Whether every player who gets this creature's cards reads that outcome of that target in their copy of the event. */
async function outcomeTold(campaignId: string, event: CombatEvent, token: Token, tokenId: string, outcome: CombatTarget['outcome']): Promise<boolean> {
  const members = await prisma.campaignMembership.findMany({ where: { campaignId, role: 'PLAYER', userId: { in: tokenPlayers(token) } }, select: { userId: true, role: true } });
  if (members.length === 0) return true;
  const viewerOf = await viewersFor(campaignId, event, members);
  return members.every((m) => projectCombatEvent(event, viewerOf(m))?.targets.some((t) => 'tokenId' in t.creature && t.creature.tokenId === tokenId && t.outcome === outcome) === true);
}

/** Whether every player who gets this creature's cards is sent that target's save roll (readsSaveOf): a card that comes of its d20 tells the die. */
async function saveRollTold(campaignId: string, event: CombatEvent, token: Token, tokenId: string): Promise<boolean> {
  const members = await prisma.campaignMembership.findMany({ where: { campaignId, role: 'PLAYER', userId: { in: tokenPlayers(token) } }, select: { userId: true, role: true } });
  if (members.length === 0) return true;
  const viewerOf = await viewersFor(campaignId, event, members);
  return members.every((m) => readsSaveOf(viewerOf(m), tokenId));
}
const byNatural1 = ({ hook }: ReactionOption): boolean => 'natural1' in hook && hook.natural1 === true;
/** A failed save rolled again whose d20 is not known, for its total was typed: the whole new total is typed too. */
const typedAgain = ({ hook }: ReactionOption, target: CombatTarget | undefined): boolean => hook.do === 'reroll' && (hook.on === 'saveFailed' || hook.on === 'allySaveFailed') && typeof target?.roll?.face !== 'number';

/** Who can answer an attack that is over (`attackOver` its target, and who made it miss; `foeHit` each foe of a creature hit but the attacker). */
async function answersToAttack(campaignId: string, event: CombatEvent, tokens: readonly Token[], rules: Record<string, unknown>, rows: Awaited<ReturnType<typeof mappingRows>>): Promise<AfterCard[]> {
  const [target] = event.targets;
  const [actor, struck] = [event.actor?.tokenId, target?.creature.tokenId].map((id) => tokens.find((t) => t.id === id));
  if (!actor || !struck || struck.type === 'object' || actor.id === struck.id) return [];
  const sides = await sidesOf(campaignId, tokens);
  const foes = (a: Token, b: Token) => opposed(sides.get(a.id), sides.get(b.id));
  const { mapId } = target.creature;
  const cards: AfterCard[] = [];
  for (const { tokenId } of getCombatState(campaignId).combatants.filter((c) => c.mapId === mapId && c.tokenId !== actor.id)) {
    const token = tokens.find((t) => t.id === tokenId);
    // A secret attack is the DM's and its actor's alone, and one reaction answers one event.
    if (!token || (event.secret && token.controlledBy)) continue;
    const reacted = reactedTo(target, token.id);
    if (reacted && target.outcome !== 'miss') continue;
    const follows = ({ hook }: ReactionOption) => 'afterMiss' in hook && target.reactions!.some((r) => r.by.tokenId === token.id && !r.failed && r.name.toLowerCase() === hook.afterMiss?.toLowerCase());
    const on = reacted || token.id === struck.id ? 'attackOver' as const : 'foeHit' as const;
    const trigger = on === 'attackOver' ? actor : struck;
    if (!foes(token, trigger) || (on === 'foeHit' && target.outcome !== 'hit')) continue;
    const all = (await reactionsOf(campaignId, token, on, rules, rows)).filter((o) => (reacted ? follows(o) : !('afterMiss' in o.hook && o.hook.afterMiss)));
    const open = await neededHold(campaignId, event, on, token, all, trigger);
    if (open.length === 0 || !(await sentToItsPlayers(campaignId, token, trigger.id)) || (await isDead(campaignId, trigger))) continue;
    if ((reacted || on === 'foeHit') && !(await outcomeTold(campaignId, event, token, struck.id, reacted ? 'miss' : 'hit'))) continue;
    const map = open.some((o) => 'minSize' in o.hook && o.hook.minSize) ? await mapTokens(campaignId, mapId) : null;
    const size = map && await sizeOf(campaignId, trigger, token, map);
    const options = open.filter(({ hook }) => !('minSize' in hook) || !hook.minSize || (!!size && SIZE_ORDER.indexOf(size) >= SIZE_ORDER.indexOf(hook.minSize)));
    if (options.length > 0) cards.push({ on, token, trigger, options: choicesOf(options), words: (name) => (reacted ? `${name}'s attack missed. You may attack it now.` : on === 'attackOver' ? `${name} attacked you.` : `${name} was hit near you.`) });
  }
  return cards;
}

/** The creatures a `savePassed` reaction may ask for a save: near enough, seen, shown to everyone who picks, and no friend of the holder's. */
async function creaturesToTurn(campaignId: string, mapId: string, tokens: readonly Token[], token: Token, passed: Token, feet: number | undefined): Promise<Token[]> {
  const [map, sides, shown] = [await mapTokens(campaignId, mapId), await sidesOf(campaignId, tokens), await shownToItsPlayers(campaignId, token, tokens.map((t) => t.id))];
  if (!map) return [];
  const near = tokens.filter((t) => t.id !== token.id && t.id !== passed.id && t.type !== 'object' && shown.has(t.id) && !allied(sides.get(token.id), sides.get(t.id)) && (feet === undefined || withinReach(token, t, feet, map)));
  const seen = await Promise.all(near.map(async (t) => (await whoNotices(campaignId, mapId, [token], t)).has(token.id) && !(await isDead(campaignId, t))));
  return near.filter((_, i) => seen[i]).slice(0, 20);
}

/** Who asked for the save, where a `savePassed` reaction may turn on it: alive, no friend of the holder's, and sent to everyone who reads the card. */
async function saveAsker(campaignId: string, event: CombatEvent, tokens: readonly Token[], token: Token): Promise<Token[]> {
  const asker = tokens.find((t) => t.id === event.actor?.tokenId);
  if (!asker || asker.id === token.id) return [];
  const sides = await sidesOf(campaignId, tokens);
  return !allied(sides.get(token.id), sides.get(asker.id)) && (await sentToItsPlayers(campaignId, token, asker.id)) && !(await isDead(campaignId, asker)) ? [asker] : [];
}

type SavePassedHook = Extract<ReactionOption['hook'], { on: 'savePassed' }>;
const turnsOn = (campaignId: string, event: CombatEvent, tokens: readonly Token[], token: Token, passed: Token, hook: SavePassedHook): Promise<Token[]> =>
  (hook.do === 'damage' || hook.atAsker ? saveAsker(campaignId, event, tokens, token) : creaturesToTurn(campaignId, event.targets[0].creature.mapId, tokens, token, passed, hook.feet));

/** Who can answer a save made: the creature that made it and those near it. One that turns a charm back (`atAsker`) answers its own save however it came out. */
async function answersToSave(campaignId: string, event: CombatEvent, tokens: readonly Token[], rules: Record<string, unknown>, rows: Awaited<ReturnType<typeof mappingRows>>): Promise<AfterCard[]> {
  if (event.against?.kind !== 'dc') return [];
  const { ability } = event.against;
  const tags = await eventSaveTags(campaignId, event);
  const passed = (t: CombatTarget) => t.outcome === 'success' && !t.leftOut && !t.passedBy;
  const fits = (hook: ReactionOption['hook'], target: CombatTarget, own: boolean): hook is SavePassedHook => {
    if (hook.on !== 'savePassed') return false;
    if (hook.do === 'damage') return passed(target) && hook.abilities.includes(target.ability ?? ability);
    if (hook.atAsker) return own && hook.gives.some((g) => tags[AURA_SAVE_CONDITIONS[g]]);
    return passed(target) && (tags.vsCharmed === true || tags.vsFrightened === true);
  };
  const { mapId } = event.targets[0].creature;
  const cards: AfterCard[] = [];
  for (const { tokenId } of getCombatState(campaignId).combatants.filter((c) => c.mapId === mapId)) {
    const token = tokens.find((t) => t.id === tokenId);
    if (!token || (event.secret && token.controlledBy)) continue;
    const all = await reactionsOf(campaignId, token, 'savePassed', rules, rows);
    if (all.length === 0) continue;
    // Its own save first: that one it knows of whatever it sees.
    for (const target of [...event.targets].sort((a, b) => Number(b.creature.tokenId === tokenId) - Number(a.creature.tokenId === tokenId))) {
      const trigger = tokens.find((t) => t.id === target.creature.tokenId);
      const fitting = trigger ? all.filter((o) => fits(o.hook, target, trigger.id === tokenId)) : [];
      if (!trigger || fitting.length === 0) continue;
      const open = trigger.id === tokenId ? fitting : await neededHold(campaignId, event, 'savePassed', token, fitting, trigger);
      if (open.length === 0 || !(await sentToItsPlayers(campaignId, token, trigger.id)) || !(await outcomeTold(campaignId, event, token, trigger.id, target.outcome))) continue;
      const options: AfterCard['options'] = [];
      for (const o of open) {
        const { hook } = o;
        if (hook.on !== 'savePassed') continue;
        const does = hook.do === 'damage' ? ['damage'] : hook.gives;
        for (const t of await turnsOn(campaignId, event, tokens, token, trigger, hook)) {
          for (const gives of does) options.push({ key: `${o.key}>${gives}>${t.id}`, name: `${o.name}: ${tokenPublicName(t)}${does.length > 1 ? `, ${gives}` : ''}` });
        }
      }
      if (options.length === 0) continue;
      cards.push({ on: 'savePassed', token, trigger, options, words: (name) => (trigger.id === tokenId ? (target.outcome === 'success' ? 'You made the save.' : 'You failed the save.') : `${name} made the save near you.`) });
      break;
    }
  }
  return cards;
}

/**
 * Offer what an attack that is over, hit or miss, or a save made lets others do (model.ts `attackOver`, `foeHit`, `savePassed`). Asked
 * once, as the event settles (`targetAsked`: the target of the attack was before), and the event waits for no answer. A creature with a card for the damage of that attack open keeps that one alone.
 */
async function offerAfterRoll(io: Server, campaignId: string, event: CombatEvent, targetAsked: boolean): Promise<void> {
  if (!event.actor || !event.against || !getCombatState(campaignId).active) return;
  await bestEffort('combat.after', async () => {
    const { automation, rules } = await campaignSettings(campaignId);
    const mode = modeOf(automation, 'reactions');
    if (mode === 'manual') return;
    const [tokens, rows] = [await eventTokens(campaignId, event), await mappingRows()];
    const cards = await (event.against!.kind === 'ac' ? answersToAttack : answersToSave)(campaignId, event, tokens, rules, rows);
    await offerCards(io, campaignId, event, cards.filter(({ on }) => on !== 'attackOver' || !targetAsked), automation);
  });
}

/** Send these cards, each to its creature's player and the GMs. */
async function offerCards(io: Server, campaignId: string, event: CombatEvent, cards: readonly AfterCard[], automation: Awaited<ReturnType<typeof campaignSettings>>['automation']): Promise<void> {
  const fight = getCombatState(campaignId);
  const { mapId } = event.targets[0].creature;
  for (const { on, token, trigger, options, words } of cards) {
    const wordsOf = (name: string): OfferWords => ({ triggerTokenId: trigger.id, triggerName: name, text: words(name) });
    await offerReaction(io, campaignId, token, { kind: 'event', eventId: event.id, reactorTokenId: token.id, mapId, reactorName: creatureOf(token, mapId).name, ...wordsOf(tokenPublicName(trigger)), mode: modeOf(automation, 'reactions'), options },
      reactionTimeoutMs(automation), closeAfter(campaignId, on), { on, turnId: fight.turnId, turnsBegun: fight.turnsBegun?.[token.id] ?? 0 }, wordsOf(tokenDisplayName(trigger)));
  }
}

/**
 * Offer each creature whose player is asked for a save the attack it can make first (model.ts `saveAsked`).
 * shortcut: a creature the server rolls for has its save at once, so a GM's makes that attack by hand.
 */
async function offerBeforeSaves(io: Server, campaignId: string, event: CombatEvent): Promise<void> {
  if (!event.actor || !getCombatState(campaignId).active) return;
  await bestEffort('combat.beforeSave', async () => {
    const { automation, rules } = await campaignSettings(campaignId);
    if (modeOf(automation, 'reactions') === 'manual') return;
    const [tokens, rows] = [await eventTokens(campaignId, event), await mappingRows()];
    const [foe, sides] = [tokens.find((t) => t.id === event.actor!.tokenId), await sidesOf(campaignId, tokens)];
    const cards: AfterCard[] = [];
    for (const { creature } of event.targets.filter((t) => t.pending)) {
      const token = tokens.find((t) => t.id === creature.tokenId);
      if (!foe || !token || !opposed(sides.get(foe.id), sides.get(token.id))) continue;
      const all = await reactionsOf(campaignId, token, 'saveAsked', rules, rows);
      const open = all.length > 0 ? await neededHold(campaignId, event, 'saveAsked', token, all, foe) : [];
      if (open.length > 0 && (await sentToItsPlayers(campaignId, token, foe.id))) cards.push({ on: 'saveAsked', token, trigger: foe, options: choicesOf(open), words: (name) => `${name} makes you save. Attack it first: on a hit you succeed.` });
    }
    await offerCards(io, campaignId, event, cards, automation);
  });
}

/**
 * An attack is over: a save its target waits for of the attacker, answered with that attack (`counter`), is made where it hit, and is rolled as any other where it missed.
 * shortcut: a miss its attacker turns into a hit afterwards (missToHit) no longer makes that save; judge it again there once a table meets it.
 */
async function savesCountered(io: Server, campaignId: string, attack: CombatEvent): Promise<void> {
  const [target] = attack.targets;
  if (attack.against?.kind !== 'ac' || !attack.actor || attack.spell) return;
  const rows = await prisma.combatEvent.findMany({ where: { campaignId, unansweredAt: null, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) }, data: { path: ['stage'], equals: 'rolled' } }, select: { id: true } });
  for (const { id } of rows) {
    await oneAtATime(id, async () => {
      const event = await readEvent(campaignId, id);
      const saver = event?.actor?.tokenId === target.creature.tokenId ? event.targets.find((t) => t.pending && t.counter && t.creature.tokenId === attack.actor!.tokenId) : undefined;
      const token = saver && (await eventTokens(campaignId, event!)).find((t) => t.id === saver.creature.tokenId);
      if (!event || !saver || !token) return;
      const name = saver.counter!;
      delete saver.counter;
      if (target.outcome !== 'hit') return storeEvent(campaignId, event);
      delete saver.pending;
      saver.outcome = 'success';
      saver.reactions = [...(saver.reactions ?? []), { name, by: creatureOf(token, saver.creature.mapId) }];
      await saveDamage(campaignId, event, saver, token);
      await afterAnswer(io, campaignId, event);
    });
  }
}

/** What a feature of the holder's asks its saves against: 8 + proficiency + the ability it names, else the spell save DC; null for a sheet with neither. */
const reactionDc = (sheet: unknown, dc: AbilityKey | undefined): number | null =>
  (dc ? formulaValue({ sum: [8, { proficiency: true }, { ability: dc }] }, sheet) : fifthEditionSpellSaveDC(sheet));

/** A card of offerAfterRoll is answered: an attack is then the holder's own to ask for; the save it asks of another is an event of its own, which pays once it stands. */
const closeAfter = (campaignId: string, on: AfterCard['on']): EventCardClose => (io, card, choice, by, answer, actor) => oneAtATime(card.eventId!, async () => {
  if (!offerOpen(card.id)) return refuse('That reaction is over');
  if (choice === 'use' && actor) {
    const tokens = (await mapTokens(campaignId, card.mapId))?.tokens ?? [];
    const trigger = tokens.find((t) => t.id === card.triggerTokenId);
    if (!trigger) return refuse('That reaction is over');
    const ready = await readyToReact(campaignId, card, on, answer);
    if (!ready.ok) return ready;
    const { option: { hook, name, feature }, sheet, token } = ready;
    if (hook.on === 'savePassed') {
      const [gives, picked] = (answer.option ?? card.options![0].key).slice(ready.option.key.length + 1).split('>');
      const event = await readEvent(campaignId, card.eventId!);
      const onto = event && (await turnsOn(campaignId, event, tokens, token, trigger, hook)).find((t) => t.id === picked);
      if (!event || !onto) return refuse('That creature is out of reach now');
      if (hook.do === 'damage') {
        const spent = await payReaction(io, campaignId, card, ready, actor);
        if (!spent.ok) return spent;
        await endOffer(io, card.id, choice, by);
        const expression = reactionDice(hook, sheet?.data);
        const roll = expression && await rollReaction(io, campaignId, event, { token, name }, actor, { expression, kind: 'custom', purpose: name });
        if (roll) await bestEffort('combat.reflect', () => strikeBack(io, campaignId, { holder: token, attacker: onto, mapId: card.mapId, sheet, backs: [{ name: feature ?? name, back: { kind: 'reflect', on: 'hit', amount: roll.result, type: hook.type }, hidden: false }] }, { parts: [], taken: 0 }, { secret: event.secret }));
        return { ok: true };
      }
      const condition = hook.gives.find((g) => g === gives);
      const dc = sheet && reactionDc(sheet.data, hook.dc);
      if (!condition || !dc) return refuse('That reaction cannot be taken now');
      const effect = saveAttackEffect(name, { attack: { condition: { gives: condition, rounds: 10, ...(!hook.atAsker && { repeat: true as const }) } }, ability: hook.ability, dc })!;
      const asked = await resolveRequest(io, { campaignId, userId: actor.userId, role: actor.role }, { kind: 'save', mapId: card.mapId, actorTokenId: token.id, targetTokenIds: [picked], ability: hook.ability },
        { pay: () => payReaction(io, campaignId, card, ready, actor), onSuccess: 'none', dc, feature: { name, effect } });
      if (!asked.ok) return asked;
    } else {
      const event = on === 'saveAsked' ? await readEvent(campaignId, card.eventId!) : null;
      const saver = event?.targets.find((t) => t.pending && t.creature.tokenId === token.id);
      if (on === 'saveAsked' && !saver) return refuse('That save is answered already');
      const spent = await payReaction(io, campaignId, card, ready, actor);
      if (!spent.ok) return spent;
      if (event && saver) {
        saver.counter = feature ?? name;
        await storeEvent(campaignId, event);
      }
    }
  }
  await endOffer(io, card.id, choice, by);
  return { ok: true };
});

// ── A turn's start and end, a creature that comes near ──

const MOMENT_WORDS: Record<TurnMoment, string> = { turnStart: 'starts its turn near you', turnEnd: 'ends its turn near you', comesNear: 'comes near you' };

/**
 * A creature's turn starts or ends, or it has moved (`from` where it stood): a card to each foe of its that can answer that (model.ts
 * ReactionHook `turnStart`, `turnEnd`, `comesNear`) and sees it. No event waits for it: unanswered it goes as the turn passes.
 * shortcut: a move is judged by its two ends, so one through the reach and out again is offered by hand.
 */
export async function offerAtMoment(io: Server, campaignId: string, on: TurnMoment, tokenId: string | null, from?: Stood): Promise<void> {
  const fight = getCombatState(campaignId);
  const entry = fight.active && tokenId ? fight.combatants.find((c) => c.tokenId === tokenId) : undefined;
  if (!entry) return;
  await bestEffort('combat.moment', async () => {
    const { automation, rules } = await campaignSettings(campaignId);
    const mode = modeOf(automation, 'reactions');
    const map = mode === 'manual' ? null : await mapTokens(campaignId, entry.mapId);
    const foe = map?.tokens.find((t) => t.id === tokenId);
    if (!map || !foe || foe.type === 'object' || (await isDown(campaignId, foe))) return;
    const near = map.tokens.filter((t) => t.id !== foe.id && fight.combatants.some((c) => c.tokenId === t.id && c.mapId === entry.mapId));
    const sides = await sidesOf(campaignId, [foe, ...near]);
    const rows = await mappingRows();
    const was = from && { ...foe, position: { x: from.x, y: from.y }, elevation: from.elevation ?? foe.elevation };
    for (const token of near.filter((t) => opposed(sides.get(foe.id), sides.get(t.id)))) {
      const all = (await reactionsOf(campaignId, token, on, rules, rows)).filter(({ hook }) => !was || !withinReach(token, was, hook.feet ?? 0, map));
      const open = all.length > 0 ? await neededHold(campaignId, { actor: creatureOf(foe, entry.mapId), targets: [] }, on, token, all, foe) : [];
      const size = open.some((o) => 'maxSize' in o.hook && o.hook.maxSize) ? await sizeOf(campaignId, foe, token, map) : null;
      const options = open.filter(({ hook }) => !('maxSize' in hook) || !hook.maxSize || (!!size && SIZE_ORDER.indexOf(size) <= SIZE_ORDER.indexOf(hook.maxSize)))
        .map((o) => (o.hook.do === 'move' ? { ...o, name: `${o.name}: move up to half your speed` } : o));
      if (options.length === 0 || !(await sentToItsPlayers(campaignId, token, foe.id))) continue;
      const wordsOf = (name: string): OfferWords => ({ triggerTokenId: foe.id, triggerName: name, text: `${name} ${MOMENT_WORDS[on]}.` });
      await offerReaction(io, campaignId, token, { kind: 'event', reactorTokenId: token.id, mapId: entry.mapId, reactorName: creatureOf(token, entry.mapId).name, ...wordsOf(tokenPublicName(foe)), mode, options: choicesOf(options) },
        reactionTimeoutMs(automation), closeMoment(campaignId, on), { on, turnId: fight.turnId, turnsBegun: fight.turnsBegun?.[token.id] ?? 0 }, wordsOf(tokenDisplayName(foe)));
    }
  });
}

/** The listener of a move (reactions.ts registerReactionHooks): none for what someone else moves, nor for the GM's "Place anyway". */
export const offerAsItComes = async (io: Server, { campaignId, tokenId, kind, from, fromElevation }: TokenMovedEvent): Promise<void> => {
  if (kind !== 'push' && kind !== 'drop') await offerAtMoment(io, campaignId, 'comesNear', tokenId, { ...from, ...(fromElevation !== undefined && { elevation: fromElevation }) });
};

/** The turn has passed (services/effectClock.ts onTurnChange): the cards of the one before go, and those of its end and of the new one's start are offered. */
export async function offerAtTurn(io: Server, campaignId: string, { prev, next }: { prev: string | null; next: string | null }): Promise<void> {
  await bestEffort('combat.turnCards', () => skipPastTurnCards(io, campaignId));
  await offerAtMoment(io, campaignId, 'turnEnd', prev);
  await offerAtMoment(io, campaignId, 'turnStart', next);
}

/** What a turn's reaction asks of the creature it answers: a save as an event of its own, which pays once it stands. */
const closeMoment = (campaignId: string, on: TurnMoment): EventCardClose => (io, card, choice, by, answer, actor) => oneAtATime(card.id, async () => {
  if (!offerOpen(card.id)) return refuse('That reaction is over');
  if (choice === 'use' && actor) {
    const ready = await readyToReact(campaignId, card, on, answer);
    if (!ready.ok) return ready;
    const { option: { hook, name }, sheet, token } = ready;
    const pay = () => payReaction(io, campaignId, card, ready, actor);
    if (hook.do === 'move') {
      const spent = await pay();
      if (!spent.ok) return spent;
      giveFreeMove(campaignId, token.id);
    } else {
      const asks = hook.do === 'save' && (hook.on === 'turnStart' || hook.on === 'turnEnd' || hook.on === 'comesNear');
      const dc = asks && sheet ? reactionDc(sheet.data, hook.dc) : null;
      if (!asks || !sheet || !dc || !card.triggerTokenId) return refuse('That reaction cannot be taken now');
      const expression = hook.dice && reactionDice(hook, sheet.data);
      const [first, ...others] = hook.gives ?? [];
      const held = first && saveAttackEffect(name, { attack: { condition: { gives: first, rounds: 10, repeat: true } }, ability: hook.ability, dc });
      const effect: Effect | undefined = held && { ...held, modifiers: [...held.modifiers, ...others.map((condition) => ({ kind: 'condition' as const, condition })), ...(hook.stops ? [{ kind: 'speedScale' as const, factor: 0 as const }] : [])] };
      const asked = await resolveRequest(io, { campaignId, userId: actor.userId, role: actor.role }, {
        kind: 'save', mapId: card.mapId, actorTokenId: token.id, targetTokenIds: [card.triggerTokenId], ability: hook.ability,
        ...(expression && hook.type && { damage: { expression, parts: [{ expression, type: hook.type }] } }),
      }, { pay, onSuccess: 'none', dc, feature: { name, ...(effect && { effect }), ...(hook.move && { move: hook.move }) } });
      if (!asked.ok) return asked;
    }
  }
  await endOffer(io, card.id, choice, by);
  return { ok: true };
});

// ── Turns and answers ──

/**
 * The window of a save's event once every save is in: a card to each creature whose Dexterity save halved its damage and who can
 * take none instead, and to each that can cut what a save let through (`saves`), its own or another's. False where none can: the event goes on. Nobody but the GMs is told that it waits (combatEventView.ts).
 */
async function openSavedWindow(io: Server, campaignId: string, event: CombatEvent): Promise<boolean> {
  const { against } = event;
  const fight = getCombatState(campaignId);
  if (against?.kind !== 'dc' || !fight.active) return false;
  const halved = (t: CombatTarget) => t.outcome === 'success' && !t.passedBy && t.damage?.half === true && (t.ability ?? against.ability) === 'dex';
  // By the save alone, not by what it took: that nothing came through is a defense told to nobody.
  const harmed = !event.damage ? [] : event.targets.filter((t) => !t.leftOut && (t.outcome === 'fail' || (t.outcome === 'success' && onSuccessOf(event, t) !== 'none')));
  // By a roll: nothing changes a save a condition failed.
  const failed = event.targets.filter((t) => !t.leftOut && t.outcome === 'fail' && !!t.roll);
  if (harmed.length === 0 && failed.length === 0) return false;
  const { automation, rules } = await campaignSettings(campaignId);
  const mode = modeOf(automation, 'reactions');
  if (mode === 'manual') return false;
  const [tokens, rows] = [await eventTokens(campaignId, event), await mappingRows()];
  const actor = tokens.find((t) => t.id === event.actor?.tokenId);
  const changes = (o: ReactionOption, target: CombatTarget) => failed.includes(target) && (!byNatural1(o) || target.roll?.face === 1);
  const asTyped = (target: CombatTarget | undefined) => (o: ReactionOption): ReactionOption => (typedAgain(o, target) ? { ...o, typed: true } : o);
  const cards: EventCard[] = [];
  for (const target of new Set([...harmed, ...failed])) {
    const token = tokens.find((t) => t.id === target.creature.tokenId);
    if (!token || token.id === event.actor?.tokenId || (event.secret && token.controlledBy)) continue;
    const ready = await reactionsOf(campaignId, token, 'saved', rules, rows);
    const dieTold = !ready.some(byNatural1) || (await saveRollTold(campaignId, event, token, token.id));
    const open = ready.filter((o) => (dieTold || !byNatural1(o)) && (o.hook.on === 'saveFailed' ? changes(o, target) && !(target.roll?.secret && token.controlledBy) : !!target.damage?.amount && (o.hook.do !== 'evade' || halved(target))));
    const options = open.length > 0 ? await neededHold(campaignId, event, 'saved', token, open, actor) : [];
    if (options.length > 0) cards.push({ token, options: options.map(asTyped(target)), near: [] });
  }
  if (harmed.length > 0) withProtectors(cards, await protectorsOf(campaignId, event, 'allyHit', harmed, rules, rows));
  // A failure its player is not told, or a roll they are not sent, is not theirs to answer.
  for (const protector of failed.length > 0 ? await protectorsOf(campaignId, event, 'allySaveFailed', failed, rules, rows, changes) : []) {
    const near: Protector['near'] = [];
    for (const one of protector.near) {
      const target = failed.find((t) => t.creature.tokenId === one.ally.id);
      if (protector.token.controlledBy && (target?.roll?.secret || !(await outcomeTold(campaignId, event, protector.token, one.ally.id, 'fail')))) continue;
      // That it is typed again tells of the roll as well.
      const ofDie = (o: ReactionOption) => byNatural1(o) || typedAgain(o, target);
      const dieTold = !one.options.some(ofDie) || (await saveRollTold(campaignId, event, protector.token, one.ally.id));
      const options = one.options.filter((o) => dieTold || !ofDie(o));
      if (options.length > 0) near.push({ ...one, options: options.map(asTyped(target)) });
    }
    if (near.length > 0) withProtectors(cards, [{ ...protector, near }]);
  }
  if (cards.length === 0) return false;
  event.stage = 'awaitingReaction';
  await storeEvent(campaignId, event);
  await sendCombatEvent(io, campaignId, event);
  let offered = 0;
  for (const { token, options, near } of cards) {
    const reactor = creatureOf(token, event.targets[0].creature.mapId);
    const evades = near.length === 0 && options.every((o) => o.hook.do === 'evade');
    // Who asked for the save, as the creature's player may know it (as a hit's card names the attacker).
    const known = !!event.actor && await sentToItsPlayers(campaignId, token, event.actor.tokenId);
    const wordsOf = (who: string, name: string | undefined, dm = false): OfferWords => {
      const what = event.actor ? `${name ?? UNKNOWN_CREATURE}'s ${(name && (event.spell?.name ?? event.feature?.name)) || 'effect'}` : '';
      return {
        triggerTokenId: name ? event.actor!.tokenId : null, triggerName: name ?? (event.actor ? UNKNOWN_CREATURE : null),
        text: options.some((o) => o.hook.on === 'saveFailed') ? `${who} failed the save${what && ` against ${what}`}.`
          : options.length === 0 && near.every((n) => n.options.every((o) => o.hook.on === 'allySaveFailed')) ? `The save of ${harmedWords(false, near, dm)} failed.` : evades ? `${who} made the save${what && ` against ${what}`}: half the damage.` : `${what || 'An effect'} damages ${harmedWords(options.length > 0, near, dm)}.`,
      };
    };
    const offer = await offerReaction(io, campaignId, token, {
      kind: 'event', eventId: event.id, reactorTokenId: token.id, mapId: reactor.mapId, reactorName: reactor.name,
      ...wordsOf('You', known ? event.actor?.name : undefined), mode, options: choicesFor(token, options, near),
    }, reactionTimeoutMs(automation), closerOf(campaignId, event.id), { turnId: fight.turnId, turnsBegun: fight.turnsBegun?.[token.id] ?? 0, ...freeOf([...options, ...near.flatMap((n) => n.options)]) }, wordsOf(reactor.realName ?? reactor.name, event.actor?.realName ?? event.actor?.name, true));
    if (offer) offered += 1;
  }
  return offered > 0;
}

/** A player's End turn while an attack of that turn waits for a reaction: no more than the stage their copy of the event says (not resolved yet), whoever's card it is. */
export const TURN_ATTACK_OPEN = 'An attack of this turn is not resolved yet';
// One string with the client's (utils/rules/effects/combatEvent.ts), which asks the GM to skip on it.
export { TURN_CARDS_OPEN };

/**
 * Close the event cards `open` names as Skip and wait for their events to go on: at a turn's end and at the end of a fight.
 * An event that waited before its roll may open its next window once this one is closed: skipped too. An event opens each
 * moment's window once at most, and one for each follow-up its attacker may pay for.
 */
export async function skipCardsOpen(campaignId: string, open: () => ReactionOffer[]): Promise<void> {
  for (let cards = open(), left = REACTION_MOMENTS.length + FOLLOW_UPS_MAX; cards.length > 0 && left > 0; cards = open(), left--) {
    await Promise.all([...new Set(cards.map((c) => c.reactorTokenId))].map((reactor) => skipEventCardsOf(campaignId, reactor)));
  }
}

/**
 * Why the turn now may not pass yet: a reaction card of an event of this turn is open (its reaction would land in the next
 * turn, or the next round: Shield set on the wizard's own turn lasts a round too long). A player is refused only where
 * their own copy of the event still says `awaitingReaction`: services/combatEventView.ts masks it as `rolled` where it
 * would tell them a hit creature has a reaction, and there the turn passes (a refusal would tell them the same). Never
 * the card nor its creature; an event they are not sent holds nothing. A GM is refused unless `skipCards`, which closes
 * those cards as Skip (skipEventCardsOf: every open event card of each such creature) and waits for their events to go
 * on, so their damage lands in this turn, before the next one starts. Null: the turn may pass. Area trigger cards
 * (services/areaTriggers.ts) are no reaction cards and hold nothing.
 */
export async function turnPassRefusal(member: CombatMember, skipCards: boolean): Promise<string | null> {
  const state = getCombatState(member.campaignId);
  if (!state.active || !state.turnId) return null;
  const cards = cardsOfTurn(member.campaignId, state.turnId);
  if (cards.length === 0) return null;
  if (member.role === 'GM') {
    if (!skipCards) return TURN_CARDS_OPEN;
    await skipCardsOpen(member.campaignId, () => cardsOfTurn(member.campaignId, state.turnId));
    return null;
  }
  for (const eventId of new Set(cards.flatMap((c) => (c.eventId ? [c.eventId] : [])))) {
    const event = await readEvent(member.campaignId, eventId);
    // Before its roll the event is sent to nobody. Who asked for it knows that it is not resolved, and is told no more than that; an area that holds nobody is answered as any other. A cast they were told of at once would give the counterer away.
    if (event?.announced && !toldAtOnce(event) && event.announced.by.userId === member.userId) return TURN_ATTACK_OPEN;
    if (event && projectCombatEvent(event, (await viewersFor(member.campaignId, event, [member]))(member))?.stage === 'awaitingReaction') return TURN_ATTACK_OPEN;
  }
  return null;
}

/** One card closed (used, skipped, timed out): the reaction acted where it was used; the event goes on once no card is open. */
async function closeCard(io: Server, campaignId: string, card: ReactionOffer, choice: 'use' | 'skip', by: ReactionResolved['by'], answer: ReactionAnswer, actor?: EconomyActor): Promise<CombatOutcomeOf> {
  if (!offerOpen(card.id) || !card.eventId) return refuse('That reaction is over');
  const event = await readEvent(campaignId, card.eventId);
  if (!event || event.stage !== 'awaitingReaction') {
    await endOffer(io, card.id, 'skip', by);
    return refuse('That reaction is over');
  }
  let turned: { name: string; to: string } | null = null;
  const struck = event.targets[0]?.creature.tokenId;
  if (choice === 'use') {
    // A refusal leaves the card open: the player may pick another reaction or skip.
    const used = await useReaction(io, campaignId, event, card, answer, actor);
    if (!used.ok) return used;
    if (event.redirect) turned = { name: event.targets[0].reactions!.at(-1)!.name, to: (answer.option ?? card.options![0].key).split('>')[1] };
  }
  if (event.redirect) {
    const missed = { ...event };
    delete event.redirect;
    await endOffer(io, card.id, choice, by);
    await settleHit(io, campaignId, event);
    if (turned) await redirectAttack(io, campaignId, missed, turned.name, turned.to);
    return { ok: true };
  }
  await endOffer(io, card.id, choice, by);
  // Nothing of the hit is left to react to.
  const [hit] = event.targets;
  if (choice === 'use' && event.against?.kind === 'ac' && !event.announced && (hit.outcome === 'miss' || hit.reactions?.some((r) => r.damage === 'none'))) {
    for (const other of eventOffers(campaignId, event.id)) await endOffer(io, other.id, 'skip', 'dm');
  }
  // Nor of a critical hit made a normal one, on the cards that do no more than that.
  if (choice === 'use' && hit?.critical !== true) {
    for (const other of eventOffers(campaignId, event.id)) if (asksCritical(other.id)) await endOffer(io, other.id, 'skip', 'dm');
  }
  if (event.announced) {
    await afterAnnounced(io, campaignId, event, false, event.targets[0]?.creature.tokenId !== struck);
    return { ok: true };
  }
  // The hit came to another creature: what the first one could do is over, and the new one is asked.
  const now = event.targets[0]?.creature.tokenId;
  if (now !== struck) {
    for (const other of eventOffers(campaignId, event.id)) await endOffer(io, other.id, 'skip', 'dm');
    const { turnId, turnsBegun } = getCombatState(campaignId);
    if (await openReactionWindow(io, campaignId, event, event.hit ? momentOf(event.hit) : { turnId, turnsBegun: turnsBegun?.[now] ?? 0 }, event.hit && 'ac')) return { ok: true };
  }
  if (eventOffers(campaignId, event.id).length === 0) delete event.dmWindow;
  if (eventOffers(campaignId, event.id).length > 0) {
    await storeEvent(campaignId, event);
    await sendCombatEvent(io, campaignId, event);
  } else if (event.hit && event.targets.some((t) => t.outcome !== 'miss')) {
    await goOnToDamage(io, campaignId, event);
  } else {
    await settleHit(io, campaignId, event);
  }
  return { ok: true };
}

/** A hit whose reaction window closed: its damage is rolled as its attacker asked for it, or waits where they stopped after the hit. */
async function goOnToDamage(io: Server, campaignId: string, event: CombatEvent): Promise<void> {
  const { goesOn, by } = event.hit!;
  const at = momentOf(event.hit!);
  if (!goesOn || !by) return waitForDamage(io, campaignId, event);
  const problem = await damageWaitingHit(io, { campaignId, userId: by, role: event.byPlayer ? 'PLAYER' : 'GM' }, event);
  if (problem === TARGET_GONE) await settle(io, campaignId, event);
  else if (problem) await waitForDamage(io, campaignId, event);
  else if (!(await openReactionWindow(io, campaignId, event, at, 'damage'))) await settleHit(io, campaignId, event);
}

/** A reaction chosen on a card, checked and not spent yet. */
interface Reacting { option: ReactionOption; token: Token; sheet: Awaited<ReturnType<typeof sheetOf>>; slotLevel?: number }

/** Whether the creature a `redirect` names is still where the attack reaches it. */
async function eventStandsBeside(campaignId: string, card: ReactionOffer, key: string): Promise<boolean> {
  const event = await readEvent(campaignId, card.eventId!);
  const table = await tableMap(campaignId, card.mapId);
  const [attacker, reactor] = [event?.actor?.tokenId, card.reactorTokenId].map((id) => table?.tokens.find((t) => t.id === id));
  if (!event?.redirect || !table || !attacker || !reactor) return false;
  const { request } = event.redirect as { request: CombatAttackRequest };
  return (await redirectTargets(campaignId, table.map, table.tokens, attacker, reactor, await meleeReachOf(campaignId, request, attacker, (await sheetOf(campaignId, attacker))?.data))).some((t) => key.endsWith(`>${t.id}`));
}

/** The reaction a card's answer names, checked against the creature as it is now: a slot spent or a spell unprepared since the card was offered counts. */
export async function readyToReact(campaignId: string, card: ReactionOffer, on: ReactionMoment, answer: ReactionAnswer): Promise<CombatOutcomeOf<Reacting>> {
  const token = (await mapTokens(campaignId, card.mapId))?.tokens.find((t) => t.id === card.reactorTokenId);
  if (!token) return refuse('That reaction is over');
  const key = answer.option ?? (card.options?.length === 1 ? card.options[0].key : undefined);
  if (!key || !card.options?.some((o) => o.key === key)) return refuse('Pick one of the reactions offered');
  const { rules } = await campaignSettings(campaignId);
  const sheet = await sheetOf(campaignId, token);
  const option = (sheet ? await sheetReactions(campaignId, token, sheet.data, on, await mappingRows()) : blockReactions(token, on)).find((o) => o.key === key || ((o.hook.do === 'redirect' || o.hook.do === 'elsewhere' || o.hook.do === 'divert' || on === 'allyHit' || on === 'allyDamaged' || on === 'allySaveFailed' || on === 'savePassed') && key.startsWith(`${o.key}>`)));
  if (option?.hook.do === 'redirect' && !(await eventStandsBeside(campaignId, card, key))) return refuse('That creature is out of reach now');
  if (!option || (await sayable(campaignId, card.mapId, token, sheet, [option])).length === 0) return refuse('That reaction cannot be taken now');
  const slotLevel = option.slotLevels ? answer.slotLevel ?? option.slotLevels[0] : undefined;
  if (slotLevel !== undefined && !option.slotLevels!.includes(slotLevel)) return refuse(`No level ${slotLevel} slot left for ${option.name}`);
  const surprised = surpriseRefusal(getCombatState(campaignId).combatants.find((c) => c.tokenId === token.id), rules, 'react');
  if (surprised && !isFree(option)) return refuse(surprised);
  if (!canReact(token) || (sheet && !(await ableToReact(campaignId, token, sheet)))) return refuse('It cannot react now: incapacitated or at 0 hit points');
  const barred = (await reactionsBarred(campaignId, [token])).get(token.id);
  if (barred) return refuse(barred);
  return { ok: true, option, token, sheet, slotLevel };
}

/**
 * Pay a reaction: the reaction first (in memory, at once, so two cards cannot both spend it), then the spell's slot or the feature's use; one
 * refused gives it back. A card from before the reactor's own turn spends the reaction it had then (reactions.ts cardLate):
 * nothing is marked now.
 */
export async function payReaction(io: Server, campaignId: string, card: ReactionOffer, { token, sheet, slotLevel, option }: Reacting, actor?: EconomyActor): Promise<CombatOutcomeOf> {
  const { automation } = await campaignSettings(campaignId);
  // Nothing to mark of a card from before its turn, nor of what costs no reaction.
  const late = offerLate(card.id) || isFree(option);
  const marked = late ? { ok: true as const } : changeEconomy(campaignId, token.id, (e) => (e.reaction ? 'The reaction is used this round' : { ...e, reaction: true }));
  if (!marked.ok) return marked;
  const payer = option.hook.onMiss ? undefined : option.payer;
  const { granted } = option;
  // What a target pays against the event comes back with the event's Undo.
  const against = card.eventId ? await readEvent(campaignId, card.eventId) : null;
  const spend = <T>(pay: () => Promise<T>) => recordSpent(campaignId, against, token.id, pay);
  if (sheet && (granted || payer || (slotLevel !== undefined && slotsOnCastMode(automation) === 'auto'))) {
    const taken = await spend(() => prisma.$transaction((tx) => (granted ? takeGrantedDie(tx, sheet.id, granted.index, granted) : payer ? takeNamedCost(tx, sheet.id, { from: payer }) : takeSpellSlot(tx, sheet.id, slotLevel!))));
    if (!taken.ok) {
      if (!late) changeEconomy(campaignId, token.id, (e) => ({ ...e, reaction: false }));
      return refuse(taken.error);
    }
    await emitCharacterUpdated(campaignId, taken.character, { characterId: taken.character.id, userId: actor?.userId ?? taken.character.userId, tokensChanged: false });
  }
  if (!late && against) await bestEffort('combat.reactionSpent', () => noteReaction(campaignId, against, token.id));
  if (!isFree(option)) void skipEventCardsOf(campaignId, token.id, { late, exceptId: card.id });
  await resendInitiativeState(io, campaignId);
  if (option.source !== 'spell') afterUse(io, campaignId, { token, mapId: card.mapId }, [option.feature ?? option.name]);
  return { ok: true };
}

/** A reduction's parts for the log, each with a symbol: the ability's own, else the reacting feature's. */
function reductionTerms(amount: Formula, data: unknown, name: string): BreakdownTerm[] {
  return formulaTerms(amount, data, name).map((term) => {
    if (term.label === 'Base') return term;
    return term.label.startsWith(`${name} (`) ? abilityTermOf(term.label.slice(name.length + 2, -1), term.amount) : sourceTerm({ kind: 'feature', name }, term.amount);
  });
}

/**
 * Roll a reaction's own dice as who answered its card: a roll of the reactor's for who is sent it (ownDiceReaders), secret for a creature no player
 * controls and in a secret event. With `combat`, a d20 of the event rolled again, it is as open as the first was (rolledAgain). Null where it could not be rolled.
 */
async function rollReaction(io: Server, campaignId: string, event: CombatEvent, { token, name: label }: { token: Token; name: string }, actor: EconomyActor | undefined, data: { expression: string; kind: 'check' | 'custom'; purpose: string; terms?: RollTerm[] }, floor?: Parameters<typeof rollForMember>[7], hidden = false, combat?: CombatRoll) {
  const roller = actor ?? await gmRoller(campaignId);
  if (!roller) return null;
  const name = token.characterId ? (await prisma.character.findFirst({ where: { id: token.characterId, campaignId }, select: { name: true } }))?.name : undefined;
  const secretEvent = hidden || event.secret;
  const { secret, audience, named } = secretEvent || (!combat && !(await playerController(campaignId, token.controlledBy ?? null))) ? { secret: true, audience: undefined, named: true }
    : combat ? { secret: false, audience: undefined, named: true } : await ownDiceReaders(campaignId, token);
  const rolled = await rollForMember(io, { campaignId, userId: roller.userId, role: roller.role }, {
    ...data, ...(!named && { purpose: data.kind === 'check' ? 'Ability check' : 'Reaction' }), terms: await termsReadBy(campaignId, roller, { targetCharacterId: token.characterId ?? null, targetTokenId: token.id }, data.terms),
    label: named ? label : 'Reaction', characterName: name ?? tokenDisplayName(token), tokenId: token.id, mapId: (event.actor ?? event.targets[0].creature).mapId,
    ...(token.characterId && roller.role !== 'GM' && { characterId: token.characterId }), ...(secret && { secret: true }),
  }, undefined, undefined, combat, audience, floor);
  if (!rolled.ok) logger.warn('a reaction could not be rolled', { campaignId, eventId: event.id, error: rolled.error });
  return rolled.ok ? rolled.roll : null;
}

/**
 * One more d20 for the attack, where its target chose so before it was rolled: rolled now, and the higher or the lower of the two
 * counts in the event's roll. Where the attack's own roll is the GMs' alone, so is this one: their player learns of neither.
 */
async function rollExtraD20(io: Server, asked: Asked, event: CombatEvent, token: Token): Promise<void> {
  const taken = event.targets[0].reactions?.find((r) => r.d20);
  if (!taken?.d20 || !event.roll) return;
  const extra = await oneMoreD20(io, asked.member.campaignId, event, token, await rolledAgain(asked.member.campaignId, event, token, taken));
  if (!extra) return;
  taken.rollId = extra.id;
  Object.assign(event.roll, withExtraD20(event.roll, extra.face, taken.d20));
}

/** Who rolls for a creature: its player, else a DM, and a DM what is hidden. */
const rollerOf = async (campaignId: string, token: Token, hidden: boolean) => (hidden ? null : await playerController(campaignId, token.controlledBy ?? null)) ?? await gmRoller(campaignId);

/** What a d20 rolled or typed again goes by: to who reads the first one, the attack's or `saver`'s save, and named for the reaction only where all of them read who reacted with it. */
async function rolledAgain(campaignId: string, event: CombatEvent, reactor: Token, { name, hidden }: Pick<CombatReaction, 'name' | 'hidden'>, saver?: Token): Promise<{ name: string; combat: CombatRoll }> {
  const of = await audiences(campaignId, event);
  const audience = saver ? of.target(saver.id) : of.event;
  const told = hidden ? !(await anyReads(campaignId, audience)) : await readersSent(campaignId, reactor.id, audience);
  return { name: told ? name : saver ? 'Save' : 'Attack', combat: { combatEventId: event.id, audience } };
}

/** One d20 for the attack, rolled for the creature attacked; secret as the attack's own roll. Null where it could not be rolled. */
async function oneMoreD20(io: Server, campaignId: string, event: CombatEvent, token: Token, { name, combat }: Awaited<ReturnType<typeof rolledAgain>>, hidden = event.roll?.secret === true): Promise<{ id: string; face: number } | null> {
  const roller = await rollerOf(campaignId, token, hidden);
  const roll = roller && await rollReaction(io, campaignId, event, { token, name }, { ...roller }, { expression: '1d20', kind: 'custom', purpose: name }, undefined, hidden, combat);
  const face = roll ? keptD20(roll.breakdown) : null;
  return roll && face !== null ? { id: roll.id, face } : null;
}

/** A save's new total as it was typed, in the log as its first was. */
async function logTypedAgain(io: Server, campaignId: string, event: CombatEvent, token: Token, { name, combat }: Awaited<ReturnType<typeof rolledAgain>>, typed: TypedRoll, hidden: boolean) {
  const roller = await rollerOf(campaignId, token, hidden);
  return roller && rollReaction(io, campaignId, event, { token, name }, { ...roller }, { expression: typedExpression(typed), kind: 'custom', purpose: `${name}${typedWords(typed)}` }, undefined, hidden, combat);
}

/** A hit's d20 rolled again, and what the attack comes to with it; the roll's id. */
async function rerollHit(io: Server, campaignId: string, event: CombatEvent, target: CombatTarget, token: Token, reaction: Pick<CombatReaction, 'name' | 'hidden'>): Promise<string | undefined> {
  const extra = await oneMoreD20(io, campaignId, event, token, await rolledAgain(campaignId, event, token, reaction));
  if (!extra || !event.roll) return undefined;
  const first = event.roll.rollId ? await prisma.diceRoll.findUnique({ where: { id: event.roll.rollId }, select: { breakdown: true } }) : null;
  Object.assign(event.roll, withRerolledD20(event.roll, extra.face, first?.breakdown as Parameters<typeof withRerolledD20>[2]));
  // shortcut: a natural critical hit on a creature whose state makes every hit one is an ordinary hit after this; keep the state on the event once a table meets it.
  await judgeAgain(campaignId, event, target, token, target.critical === true && target.automatic?.some((a) => a.result === 'critical') === true);
  return extra.id;
}

/** A failed save by its roll as a reaction made it: a success takes of the event's damage what a passed save does, less what other reactions took off. */
async function judgeSaveAgain(campaignId: string, event: CombatEvent, target: CombatTarget, token: Token): Promise<void> {
  target.outcome = saveResult(target.roll!.total, event.against?.kind === 'dc' ? event.against.dc : null);
  if (target.outcome !== 'success') return;
  delete target.damage;
  delete target.consequences;
  await saveDamage(campaignId, event, target, token);
  if (target.damage && target.reactions?.some((r) => r.damage)) await redamageAfterReactions(campaignId, event, target, token);
}

/** What the attack comes to against `token` by its roll as it now is. `byState`: every hit on that one is critical. */
async function judgeAgain(campaignId: string, event: CombatEvent, target: CombatTarget, token: Token, byState = false): Promise<void> {
  const attacker = (await eventTokens(campaignId, event)).find((t) => t.id === event.actor?.tokenId);
  const critMin = attacker ? await critMinAgainst(campaignId, event, attacker, token, await attackerModifiers(campaignId, attacker), event.roll!.face) : undefined;
  const judged = attackResult(event.roll!, typeof target.ac === 'number' ? target.ac : null, critMin, byState);
  const { outcome } = judged;
  // A hit a reaction made a normal one stays that, whatever is rolled again and whoever is hit then.
  const critical = judged.critical && !target.reactions?.some((r) => r.normal) && !(await bluntedBy(campaignId, event, token));
  if (critical) target.critical = true;
  else delete target.critical;
  if (event.hit) delete event.hit.critDice;
  const sheet = critical && event.hit && attacker ? await sheetOf(campaignId, attacker) : null;
  if (event.hit && sheet) setCritDice(event.hit, await attackerModifiers(campaignId, attacker!), sheet.data);
  if (outcome === 'miss') hitToMiss(event, target);
  else target.outcome = outcome;
}

/**
 * The same roll against another creature in the place of the one hit: by its own Armor Class, no cover counted. What was taken to cut the first one's damage goes with that one.
 * shortcut: dice that count against the first creature alone (a mark on it) stay in the d20 roll and the damage; drop them here once a table meets it.
 */
async function turnHitOn(campaignId: string, event: CombatEvent, token: Token): Promise<CombatTarget> {
  const { creature, reactions } = event.targets[0];
  const kept = reactions?.filter((r) => !r.damage);
  const target: CombatTarget = { creature: creatureOf(token, creature.mapId), ac: await armorClassOf(campaignId, token), outcome: 'hit', ...(kept?.length && { reactions: kept }) };
  event.targets = [target];
  if (event.hit) event.hit.turnsBegun = (event.hit.begun ?? getCombatState(campaignId).turnsBegun)?.[token.id] ?? 0;
  if (event.roll) await judgeAgain(campaignId, event, target, token);
  return target;
}

/** An attack not rolled yet made on another creature: its d20 and what makes its hit critical are judged anew, and no cover is counted, as for a repeated one (redirectAttack). */
async function divertAttack(campaignId: string, event: CombatEvent, token: Token): Promise<void> {
  const { by, request: sent, begun } = event.announced!;
  const { cover: _cover, autoCrit: _crit, ...rest } = sent as CombatAttackRequest;
  const request = { ...rest, targetTokenId: token.id };
  const { note, ...again } = await rollAgainst(campaignId, request, by.role === 'GM' ? null : by.userId);
  Object.assign(event.announced!, { request: { ...request, ...again }, turnsBegun: (begun ?? getCombatState(campaignId).turnsBegun)?.[token.id] ?? 0 });
  const [{ creature, reactions }] = event.targets;
  event.targets = [{ creature: creatureOf(token, creature.mapId), ...(reactions && { reactions }), ...(note && { byTraits: [note] }) }];
  event.redirected = true;
}

/** A hit a reaction turned into a miss. The attacker may still turn it back (missToHit): with the damage waiting here, or with what is rolled already. */
function hitToMiss(event: CombatEvent, target: CombatTarget): void {
  target.outcome = 'miss';
  if (event.hit) event.missed = event.hit;
  if (target.consequences?.some((c) => c.kind === 'down')) event.missedDown = true;
  delete target.damage;
  delete target.consequences;
}

/** The check of a spell that counters another: the bonus of its caster's spellcasting ability; null for a sheet without one. */
async function counterBonus(campaignId: string, sheet: unknown, option: ReactionOption): Promise<{ ability: AbilityKey; bonus: number; terms: RollTerm[] } | null> {
  const casts = option.source === 'spell' ? await castingSheet(campaignId, sheet, { name: option.name }) : sheet;
  const ability = sheetSpellAbility(casts);
  if (!ability) return null;
  const terms = [abilityTermOf(ability, spellcastingAbilityModifier(casts)), ...checkTerms(casts, ability, collectModifiers({ sheet: casts }))];
  return { ability, bonus: terms.reduce((sum, term) => sum + term.amount, 0), terms };
}

/** The spellcasting ability a creature casts this spell with: its sheet's for it, or its stat block's; null where neither names one. */
async function castingAbilityOf(campaignId: string, caster: Token, spell: CombatEvent['spell']): Promise<AbilityKey | null> {
  const sheet = await sheetOf(campaignId, caster);
  if (!sheet) return spellcastingOf(caster.statBlock).casting[0]?.ability ?? null;
  return sheetSpellAbility(await castingSheet(campaignId, sheet.data, spell && { name: spell.name, ...(spell.id && { id: spell.id }) })) ?? null;
}

/** The save of who attacks against its attack made on the nearest creature: null where it failed. Rolled by the app with real dice too: the event is locked meanwhile. One immune, or safe from it already in a way its player is not told, is as one that saved. */
async function savesFromDivert(io: Server, campaignId: string, event: CombatEvent, { hook, name, attacker, holder, dc, userId }: { hook: Extract<ReactionHook, { to: 'nearest' }>; name: string; attacker: Token; holder: Token; dc: number; userId: string }): Promise<{ rollId?: string } | null> {
  const who = { characterId: attacker.characterId ?? null, tokenId: attacker.id };
  const user = holder.characterId;
  if (hook.oncePerTarget && user && await usedOnBefore(campaignId, user, name, who)) return {};
  const immune = hook.immuneTo && immuneConditions([hook.immuneTo], { sheet: (await sheetOf(campaignId, attacker))?.data, statBlock: attacker.statBlock, applied: await heldOn(campaignId, attacker) }).length > 0;
  const row = { targetCharacterId: who.characterId, targetTokenId: who.tokenId, hidden: event.secret };
  const against = saveTags(hook.immuneTo ? { effect: { modifiers: [{ kind: 'condition', condition: hook.immuneTo }] } } : {});
  const saved = immune ? null : await rollRowSave(io, campaignId, row, hook.ability, 'Save', dc, undefined, { tags: against, askers: [holder.id], ...(await saveReaders(campaignId, event, attacker)) });
  if (saved?.passed === false) return null;
  if (hook.oncePerTarget && user) {
    await prisma.$transaction((tx) => markUsedOn(tx, campaignId, { characterId: user, userId }, name, hook.oncePerTarget!, [who]));
    await tellMarks(io, campaignId);
  }
  return saved?.rollId && !saved.secret ? { rollId: saved.rollId } : {};
}

/** Take the reaction a card names: checked, spent, and what it does written into the event. */
async function useReaction(io: Server, campaignId: string, event: CombatEvent, card: ReactionOffer, answer: ReactionAnswer, actor?: EconomyActor): Promise<CombatOutcomeOf> {
  const answered = event.announced || event.redirect ? null : answeredFor(event, card, answer);
  const on = event.announced?.at ?? (event.redirect ? 'missed' : answered!.ally ? 'allyHit' : event.against?.kind === 'dc' ? 'saved' : 'hit');
  const target = on === 'castSpell' ? undefined : on === 'allyAttacked' ? event.targets[0] : answered ? answered.target : event.targets.find((t) => t.creature.tokenId === card.reactorTokenId);
  if (on !== 'castSpell' && !target) return refuse('That reaction is over');
  // Another card settled it meanwhile: nothing is spent on it.
  if (answered && (target!.outcome === 'miss' || target!.reactions?.some((r) => r.damage === 'none'))) return refuse('That reaction is over');
  const harmed = target && target.creature.tokenId !== card.reactorTokenId ? (await eventTokens(campaignId, event)).find((t) => t.id === target.creature.tokenId) : undefined;
  if (on === 'allyHit' && !harmed) return refuse('That reaction is over');
  const asHarmed = await readyToReact(campaignId, card, on, answer);
  const ready = !asHarmed.ok && on === 'allyHit' && event.against?.kind === 'dc' ? await readyToReact(campaignId, card, 'allySaveFailed', answer) : asHarmed;
  if (!ready.ok) return ready;
  const { option, token, sheet, slotLevel } = ready;
  const { hook } = option;
  const ofSave = hook.on === 'saveFailed' || hook.on === 'allySaveFailed';
  if (ofSave && (target?.outcome !== 'fail' || !target.roll)) return refuse('That save is made already');
  if (byNatural1(option) && target?.roll?.face !== 1) return refuse('That die shows no 1 any more');
  const typed = typedAgain(option, target) ? answer.typed : undefined;
  if (typedAgain(option, target) && !typed) return refuse('Type the new total of that save');
  if (hook.do === 'normal' && target?.critical !== true) return refuse('That hit is no critical hit any more');
  const onto = hook.do === 'elsewhere' || hook.do === 'divert' ? (hook.do === 'divert' ? await divertPicks(campaignId, event, token, hook) : await hitPicks(campaignId, event, token, hook.feet ?? 5))
    .find((t) => (hook.do === 'divert' && hook.to !== 'cover') || t.id === pickedOn(card, answer, option)) : undefined;
  if ((hook.do === 'elsewhere' || hook.do === 'divert') && !onto) return refuse('That creature is out of reach now');
  if (event.announced && hook.do !== 'attack' && isDecided(event)) return refuse('That is settled already: only the attack is left');
  // Asked before the level is looked at, so that the refusal tells nothing of it.
  const check = hook.do === 'counter' ? await counterBonus(campaignId, sheet?.data, option) : null;
  if (hook.do === 'counter' && !check) return refuse('It has no spellcasting ability');
  const wanted = (hook.on === 'castSpell' && hook.do === 'save') || (hook.do === 'divert' && hook.to === 'nearest') ? hook : null;
  const dc = wanted && sheet && reactionDc(sheet.data, wanted.dc);
  const caster = wanted ? (await eventTokens(campaignId, event)).find((t) => t.id === event.actor!.tokenId) : undefined;
  const casterRow = { targetCharacterId: caster?.characterId ?? null, targetTokenId: caster?.id ?? null, hidden: event.secret };
  // A caster the server rolls no save for (its block names none, another system's sheet): asked before anything is spent, and not said why.
  const asked = !wanted ? null : wanted.ability !== 'casting' ? wanted.ability : caster ? await castingAbilityOf(campaignId, caster, event.spell) : null;
  if (wanted && (!dc || !caster || !asked || !(await saveRoller(campaignId, casterRow, asked)))) return refuse('That reaction cannot be taken now');
  // What the die showed on the table, of one that says its dice on the card.
  const thrown = option.granted && answer.typed ? { total: answer.typed.total, least: 1 + (option.granted.plus ?? 0), most: option.granted.die + (option.granted.plus ?? 0) } : null;
  if (answer.typed && !thrown && !typed) return refuse('That reaction takes no typed die');
  if (thrown && (thrown.total < thrown.least || thrown.total > thrown.most)) return refuse(`${grantedDieText(option.granted!)} gives ${thrown.least} to ${thrown.most}`);
  const spent = await payReaction(io, campaignId, card, ready, actor);
  if (!spent.ok) return spent;

  const by = creatureOf(token, card.mapId);
  const shown = { name: option.name, ...(option.source === 'statBlock' && { hidden: true as const }) };
  const add = (to: { reactions?: CombatReaction[] }, more: Omit<CombatReaction, 'name' | 'by'>) => {
    to.reactions = [...(to.reactions ?? []), { ...shown, name: option.feature ?? option.name, by, ...more }];
  };
  if (hook.do === 'counter') {
    const level = await castLevelOf(campaignId, event.spell!);
    // "3rd level or lower", or no higher than the slot used; else an ability check against 10 + its level (SRD 5.1, Counterspell).
    if (level <= Math.max(hook.level, slotLevel ?? 0)) add(event, { cancels: true });
    else {
      const { expression, floor, terms = [] } = await skillCheck(campaignId, token, '', check!.ability, `1d20${formatModifier(check!.bonus)}`, !token.controlledBy);
      const roll = await rollReaction(io, campaignId, event, { token, name: option.name }, actor, { expression, kind: 'check', purpose: `${option.name} check`, terms: [...check!.terms, ...terms] }, floor);
      add(event, { ...(roll && roll.result >= 10 + level ? { cancels: true } : { failed: true }), ...(roll && { rollId: roll.id }) });
    }
  } else if (hook.on === 'castSpell' && hook.do === 'save') {
    // The caster saves, or the spell fails. Rolled by the app with real dice too: the event is locked meanwhile. The roll's label names neither the reaction nor who took it: all who read it are not sent both.
    const saved = await rollRowSave(io, campaignId, casterRow, asked!, 'Save', dc, undefined, { askers: [token.id], ...(await saveReaders(campaignId, event, caster!)) });
    const failed = saved?.passed === false;
    // shortcut: of a spell of several attacks the later ones at the same creature still count; read the group here if a table misses it.
    const spared = failed && hook.spares && event.targets.length > 1;
    if (spared) event.targets = event.targets.filter((t) => t.creature.tokenId !== token.id);
    add(event, { ...(!failed ? { failed: true as const } : !spared && { cancels: true as const }), ...(saved?.rollId && !saved.secret && { rollId: saved.rollId }) });
  } else if (hook.do === 'attack') {
    // The holder's attack is its own, asked for as any attack is, as an opportunity attack's; what set it off goes on.
  } else if (hook.do === 'd20') {
    // Rolled with the attack (resolveAttack): nobody knows a number of either die yet.
    add(target!, { d20: option.pick });
  } else if (hook.do === 'divert') {
    const saved = hook.to === 'nearest' && await savesFromDivert(io, campaignId, event, { hook, name: option.feature ?? option.name, attacker: caster!, holder: token, dc: dc!, userId: actor?.userId ?? sheet!.userId });
    add(target!, saved ? { failed: true as const, ...saved } : {});
    if (!saved) await divertAttack(campaignId, event, onto!);
  } else if (hook.do === 'redirect') {
    // The attack is repeated once this one is over (redirectAttack).
    add(target!, {});
  } else if (hook.do === 'evade' || hook.do === 'none') {
    add(target!, { damage: 'none' });
    if (event.damage && target!.damage) await redamageAfterReactions(campaignId, event, target!, token);
    if (hook.do === 'none' && hook.ends) await endStates(io, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id }, { spent: hook.ends });
  } else if (hook.do === 'disadvantage') {
    add(target!, { disadvantage: true });
  } else if (ofSave && target?.roll) {
    // The one that failed rolls its new d20, the reactor its bonus.
    const saver = harmed ?? token;
    const { roll } = target;
    const { amount, dice } = hook.do === 'plus' ? hook : {};
    const hidden = roll.secret === true;
    const again = hook.do === 'reroll' ? await rolledAgain(campaignId, event, token, shown, saver) : null;
    const extra = again && !typed ? await oneMoreD20(io, campaignId, event, saver, again, hidden) : null;
    const expression = dice && reactionDice({ dice }, sheet?.data);
    const rolled = again && typed ? await logTypedAgain(io, campaignId, event, saver, again, typed, hidden)
      : expression ? await rollReaction(io, campaignId, event, { token, name: option.name }, actor, { expression, kind: 'custom', purpose: option.name }, undefined, hidden) : null;
    if (typed) Object.assign(roll, { total: typed.total, face: typed.natural ?? null });
    else if (extra) {
      const first = roll.rollId ? await prisma.diceRoll.findUnique({ where: { id: roll.rollId }, select: { breakdown: true } }) : null;
      Object.assign(roll, withRerolledD20(roll, extra.face, first?.breakdown as Parameters<typeof withRerolledD20>[2]));
    } else roll.total += amount === undefined ? rolled?.result ?? 0 : formulaValue(amount, sheet?.data);
    await judgeSaveAgain(campaignId, event, target, saver);
    const rollId = extra?.id ?? rolled?.id;
    add(target, { ...(target.outcome === 'fail' && { failed: true as const }), ...(rollId && { rollId }) });
  } else if (hook.do === 'reroll' && target) {
    const rollId = await rerollHit(io, campaignId, event, target, token, shown);
    add(target, { ...(rollId && { rollId }) });
  } else if (hook.do === 'normal' && target) {
    add(target, { normal: true });
    delete target.critical;
    delete target.automatic;
    if (event.hit) delete event.hit.critDice;
  } else if (onto) {
    add(target!, {});
    await turnHitOn(campaignId, event, onto);
  } else if (hook.do === 'miss' && target) {
    const roll = hook.die ? await rollReaction(io, campaignId, event, { token, name: option.name }, actor, { expression: `1d${hook.die.sides}`, kind: 'custom', purpose: option.name }) : null;
    const missed = !hook.die || (!!roll && roll.result >= hook.die.min);
    add(target, { ...(!missed && { failed: true as const }), ...(roll && { rollId: roll.id }) });
    if (missed) {
      delete target.critical;
      event.denied = true;
      hitToMiss(event, target);
    }
  } else if (hook.do === 'ac' && target) {
    const darts = target.darts !== undefined;
    const dice = thrown ? String(thrown.total) : hook.dice && reactionDice({ dice: hook.dice, ...(option.granted && { amount: hook.amount }) }, sheet?.data);
    const roll = dice ? await rollReaction(io, campaignId, event, { token, name: option.name }, actor, { expression: dice, kind: 'custom', purpose: `${option.name}${thrown ? ' (typed)' : ''}` }) : null;
    const ac = typeof target.ac === 'number' ? target.ac + (hook.amount === undefined || option.granted ? roll?.result ?? 0 : formulaValue(hook.amount, sheet?.data)) : null;
    if (ac !== null) target.ac = ac;
    // A hit all the same does half its damage (`orHalve`), where the server rolls it or has.
    // A natural 20 hits whatever the AC, also where it is no critical hit any more.
    const sure = target.critical === true || event.roll?.face === 20;
    const stands = sure || ac === null || !event.roll || event.roll.total >= ac;
    const halves = hook.orHalve === true && stands && (!!event.damage || !!event.hit);
    add(target, { ...(darts && { damage: 'none' as const }), ...(ac !== null && { ac }), ...(roll && { rollId: roll.id }), ...(halves && { damage: 'half' as const }) });
    if (halves && target.damage) await redamageAfterReactions(campaignId, event, target, harmed ?? token);
    if (darts) target.outcome = 'miss';
    // A critical hit (the attacker's crit range too) hits whatever the AC; any other hit below the new AC misses.
    if (ac !== null && !sure && event.roll && event.roll.total < ac) {
      hitToMiss(event, target);
      if (hook.onMiss && option.payer && sheet) {
        const taken = await prisma.$transaction((tx) => takeNamedCost(tx, sheet.id, { from: option.payer! }));
        if (taken.ok) await emitCharacterUpdated(campaignId, taken.character, { characterId: taken.character.id, userId: actor?.userId ?? taken.character.userId, tokensChanged: false });
      }
    }
    // The turn may begin during the reads above: asked again, and no row once late.
    const effect = offerLate(card.id) ? undefined : reactionEffect(option, sheet?.data);
    // The bonus for the rest of the round, on the reactor's clock, as Dodge puts its effect on (services/turnEconomy.ts).
    const applied = effect && sheet && await applyEffect(io, { campaignId, userId: actor?.userId ?? sheet.userId, role: 'GM' }, {
      targets: [{ tokenId: token.id }], effect, sourceTokenId: token.id, clockTokenId: token.id,
    });
    if (applied && !applied.ok) logger.warn('reaction effect not set', { campaignId, eventId: event.id, error: applied.error });
  } else if (target) {
    const hurt = harmed ?? token;
    const before = await damageLeft(campaignId, event, target, hurt);
    const types = 'types' in hook && hook.types ? { types: hook.types } : {};
    if (hook.do === 'halve') add(target, { damage: 'half', ...types });
    else if (hook.do === 'instead') {
      const parts = hook.whole ? target.damage?.parts ?? [] : hook.half ? halveParts(before?.parts ?? []) : before?.parts ?? [];
      add(target, { damage: 'none', instead: { parts: parts.map((p) => ({ amount: p.amount, type: p.type ?? null })), ...(hook.whole && { whole: true as const }) } });
    } else {
      const expression = hook.do === 'reduce' ? reactionDice(hook, sheet?.data, 0, slotLevel) : null;
      const terms = hook.do === 'reduce' && hook.amount !== undefined ? reductionTerms(hook.amount, sheet?.data, option.name) : undefined;
      const roll = expression ? await rollReaction(io, campaignId, event, { token, name: option.name }, actor, { expression, kind: 'custom', purpose: option.name, terms }) : null;
      add(target, { damage: 'less', reduced: Math.max(0, roll?.result ?? 0), ...types, ...(hook.do === 'reduce' && hook.back && hasFeature(sheet?.data, hook.back.with) && { back: hook.back }), ...(roll && { rollId: roll.id }) });
    }
    if (event.damage && target.damage) await redamageAfterReactions(campaignId, event, target, hurt);
  }
  return { ok: true };
}

const amountOf = (parts: readonly HitPart[] = []): number => parts.reduce((sum, p) => sum + p.amount, 0);

/**
 * What its attacker takes for each reduction of the damage a target took (CombatReaction `back`): what that one took off, before the defenses of who was hit.
 * Never throws: the hit has landed, so what cannot be read, or whose reactor has left the map, is the DM's to give by hand.
 */
async function backForReduced(campaignId: string, event: CombatEvent, target: CombatTarget, { holder, attacker, tokens }: { holder: Token; attacker: Token; tokens: readonly Token[] }): Promise<Struck[]> {
  const struck: Struck[] = [];
  const list = target.reactions ?? [];
  const leftAfter = async (count: number) => amountOf((await damageLeft(campaignId, event, { ...target, reactions: list.slice(0, count) }, holder))?.parts);
  for (const [i, { by, back }] of list.entries()) {
    if (!back) continue;
    let taken: number | null = null;
    try {
      const reactor = tokens.find((t) => t.id === by.tokenId);
      const off = (await leftAfter(i)) - (await leftAfter(i + 1));
      if (reactor) {
        struck.push({
          back: { holder: reactor, attacker, mapId: by.mapId, sheet: await sheetOf(campaignId, reactor), backs: [{ name: back.with, back: { kind: 'reflect', on: 'damage', amount: 'same', type: back.type }, hidden: false }] },
          blow: { parts: [], taken: off },
          quiet: !(await sentToItsPlayers(campaignId, reactor, attacker.id)),
        });
        continue;
      }
      taken = off;
    } catch (err) {
      logger.warn('damage back for a reduction not read', { err, campaignId, eventId: event.id });
    }
    if (taken !== 0) await tellGms(campaignId, back.with, `${back.with}: ${tokenDisplayName(attacker)} takes ${taken === null ? '' : `${taken} `}${back.type} damage back. Apply it by hand.`, attacker.id);
  }
  return struck;
}

/** A target's damage worked out again from new parts before its defenses (a reaction changed them); a drop to 0 keeps the kind it had. */
export async function redamage(campaignId: string, event: CombatEvent, target: CombatTarget, token: Token, parts: HitPart[], knockOut = target.consequences?.some((c) => c.kind === 'down') === true): Promise<void> {
  const rest = target.consequences?.filter((c) => c.kind !== 'down' && c.kind !== 'killed') ?? [];
  if (rest.length > 0) target.consequences = rest;
  else delete target.consequences;
  delete target.damage;
  const acts = (await campaignEffectsMode(campaignId)) !== 'manual';
  // What the outcome leaves of it is counted already.
  await damageTarget(campaignId, event, token, target, parts, 'full', event.damage?.traits ?? spellTraits(!!event.spell), acts, knockOut);
}

/** What the outcome and the reactions taken so far leave a target of the event's damage, before its defenses; null for none by its outcome. */
export async function damageLeft(campaignId: string, event: CombatEvent, target: CombatTarget, token: Token): Promise<{ parts: HitPart[]; half: boolean } | null> {
  const ability = target.ability ?? (event.against?.kind === 'dc' ? event.against.ability : null);
  const taken = damageForOutcome(event.damage?.parts ?? [], target.outcome ?? null, onSuccessOf(event, target), event.against?.kind === 'dc' && await evadesSave(campaignId, token, ability));
  return taken && { ...taken, parts: partsAfterReactions(taken.parts, target.reactions) };
}

/** redamage by what the reactions to it leave of the event's damage. */
async function redamageAfterReactions(campaignId: string, event: CombatEvent, target: CombatTarget, token: Token, knockOut?: boolean): Promise<void> {
  const left = await damageLeft(campaignId, event, target, token);
  if (!left) return;
  await redamage(campaignId, event, target, token, left.parts, knockOut);
  if (left.half && target.damage) target.damage.half = true;
}

// ── Pending saves answered, resolved, accepted ──

export async function eventTokens(campaignId: string, event: CombatEvent): Promise<Token[]> {
  const mapId = event.targets[0]?.creature.mapId ?? event.actor?.mapId;
  return mapId ? (await tableMap(campaignId, mapId, event.announced?.stood))?.tokens ?? [] : [];
}

/** A pending save answered by its creature's player or the GM. */
export async function answerSave(io: Server, member: CombatMember, answer: CombatSaveAnswer): Promise<CombatOutcomeOf> {
  return oneAtATime(answer.eventId, async () => {
    const event = await readEvent(member.campaignId, answer.eventId);
    const target = event?.targets.find((t) => t.creature.tokenId === answer.tokenId);
    const tokens = event ? await eventTokens(member.campaignId, event) : [];
    const token = tokens.find((t) => t.id === answer.tokenId);
    // A secret event's saves are the GM's (askSaves): a player's answer to one stored waiting from before is refused as any other not theirs.
    if (!event || !target || !token || !canControlToken(member.role, token, member.userId) || (event.secret && member.role !== 'GM')) return refuse('That save is not yours to answer');
    if (!target.pending) return refuse('That save is answered already');
    const inApp = answer.choice === 'face' ? await typedRefusal(member.campaignId) : null;
    if (inApp) return refuse(inApp);
    if (event.against?.kind === 'ac') return answerFollowUpSave(io, member, event, answer);
    if (answer.choice === 'pass') return refuse('That save is rolled, or it fails');
    const against = event.against?.kind === 'dc' ? event.against : null;
    if (answer.choice !== 'fail' && answer.ability && !(against?.abilities ?? [against?.ability]).includes(answer.ability)) return refuse('That save is not made with that ability');
    if (answer.choice === 'fail') {
      delete target.pending;
      target.outcome = 'fail';
      await saveDamage(member.campaignId, event, target, token);
    } else {
      const audience = (await audiences(member.campaignId, event)).target(token.id);
      await rollSave(io, member.campaignId, event, target, token, { roller: member, ...(answer.choice === 'face' && { face: answer.face }), ...(answer.choice === 'typed' && { typed: { total: answer.total, natural: answer.natural } }), ...(answer.ability && { ability: answer.ability }) }, audience, tokens);
    }
    await afterAnswer(io, member.campaignId, event);
    return { ok: true };
  });
}

async function afterAnswer(io: Server, campaignId: string, event: CombatEvent, atOnce = false): Promise<void> {
  // What could be done before a save that is answered now (`saveAsked`).
  for (const { id, reactorTokenId } of eventOffers(campaignId, event.id)) if (!event.targets.some((t) => t.pending && t.creature.tokenId === reactorTokenId)) await endOffer(io, id, 'skip', 'dm');
  if (event.targets.some((t) => t.pending)) {
    await storeEvent(campaignId, event);
    return sendCombatEvent(io, campaignId, event);
  }
  if (atOnce || !(await openSavedWindow(io, campaignId, event))) await settle(io, campaignId, event);
}

/**
 * The GM corrects whom Sculpt Spells spares (`combat.spare`), as long as nothing of the event is applied. One spared passes without a roll and
 * takes nothing; one no longer spared makes its save as the others did: its player is asked, the server rolls for any other.
 */
export async function spareTarget(io: Server, member: CombatMember, { eventId, tokenId, on }: CombatSpare): Promise<CombatOutcomeOf> {
  if (member.role !== 'GM') return refuse('Only the DM can change whom a spell spares');
  const { campaignId } = member;
  return oneAtATime(eventId, async () => {
    const event = await readEvent(campaignId, eventId);
    const target = event?.targets.find((t) => t.creature.tokenId === tokenId);
    const tokens = event ? await eventTokens(campaignId, event) : [];
    const token = tokens.find((t) => t.id === tokenId);
    if (!event?.spares || !target || !token) return refuse(`${SCULPT_SPELLS} does nothing for that creature`);
    if (event.stage === 'applied' || event.targets.some((t) => t.damage?.applied || t.consequences?.some((c) => c.status === 'applied'))) return refuse('That event is applied already');
    if (event.stage === 'awaitingReaction') return refuse('That event still waits for reactions');
    if ((target.passedBy === SCULPT_SPELLS) === on) return { ok: true };
    const spared = event.targets.filter((t) => t.passedBy === SCULPT_SPELLS).length;
    if (on && tokenId === event.actor?.tokenId) return refuse(SPARES_OTHERS);
    if (on && spared >= event.spares) return refuse(`${SCULPT_SPELLS} protects at most ${creatures(event.spares)}`);
    const settled = event.stage === 'resolved';
    if (settled) {
      // What a failed save leaves is worked out again as it is closed; who reacts to its rolls was asked already.
      for (const t of event.targets) {
        const rest = t.consequences?.filter((c) => !putsOn(c));
        if (rest?.length) t.consequences = rest;
        else delete t.consequences;
      }
      event.stage = 'rolled';
      event.targetAsked = true;
    }
    for (const key of ['pending', 'counter', 'roll', 'ability', 'outcome', 'damage', 'consequences', 'automatic', 'byTraits', 'traitsNotRolled', 'reactions', 'passedBy'] as const) delete target[key];
    const others = (event.options ?? []).filter((o) => o !== SCULPT_SPELLS);
    event.options = on || spared > 1 ? [...others, SCULPT_SPELLS] : others;
    if (on) Object.assign(target, { passedBy: SCULPT_SPELLS, outcome: 'success' });
    else if (asksPlayer(event, token, await playersOf(campaignId))) {
      target.pending = true;
      await storeEvent(campaignId, event);
      await promptSave(io, campaignId, event, target, tokens);
    } else await rollSave(io, campaignId, event, target, token, undefined, (await audiences(campaignId, event)).target(tokenId), tokens);
    if (on && settled) await settle(io, campaignId, event);
    else await afterAnswer(io, campaignId, event);
    return { ok: true };
  });
}

/** A waiting hit's damage with what is added to it, an addition without a type of the attack's own. */
function hitWith({ damage }: CombatHit, additions: readonly CombatDamageAddition[]): { expression: string; parts?: DamageRollPart[] } {
  const own = damage.parts ?? [{ expression: damage.expression, type: null }];
  return additions.length === 0 ? { expression: damage.expression, ...(damage.parts && { parts: damage.parts }) } : {
    expression: [damage.expression, ...additions.map((a) => a.expression)].join('+'),
    parts: [...own, ...additions.map(({ expression, type }) => ({ expression, type: type ?? own[0].type }))],
  };
}

const TARGET_GONE = 'The target is gone: no damage was rolled';

/**
 * Roll the damage of a hit that stopped before it: the stored damage, then `additions`. Null once rolled and stored, else why not
 * (nothing of the event changed). The target's defenses, form and hit points are read now, its Armor Class was the hit's.
 */
async function damageWaitingHit(io: Server, member: CombatMember, event: CombatEvent, additions: readonly CombatDamageAddition[] = [], slots?: { characterId: string | null; levels: number[] }, totals?: readonly number[]): Promise<string | null> {
  if (ofDarts(event)) return dartsDamage(io, member, event);
  const { campaignId } = member;
  const hit = event.hit;
  const target = event.targets[0];
  const table = await tableMap(campaignId, target.creature.mapId);
  const token = table?.tokens.find((t) => t.id === target.creature.tokenId);
  if (!hit || !table || !token) return TARGET_GONE;
  // The asker's page made the terms: a player who rolls the damage of another's attack (a GM's from the player's sheet) is told none.
  const { terms: made, ...plain } = hit.damage;
  const terms = member.role === 'GM' || hit.by === member.userId ? made : undefined;
  // What a rider adds under its name: its flat number, and each of its dice.
  const riderTerms = (name: string, expression: string): RollTerm[] => {
    const signed = signedTerms(expression) ?? [];
    const flat = signed.reduce((sum, { sign, term }) => (term.includes('d') ? sum : sum + sign * Number(term)), 0);
    const source = sourceTerm({ kind: 'feature', name: termLabel(name) }, flat);
    return [...(flat ? [source] : []), ...signed.flatMap(({ sign, term }) => (term.includes('d') ? [{ ...source, amount: 0, dice: `${sign < 0 ? '-' : ''}${term}` }] : []))];
  };
  const damage = {
    ...plain,
    ...(terms && { terms: [...terms, ...additions.flatMap((a) => riderTerms(a.name, a.expression))] }),
    ...hitWith(hit, additions),
  };
  if (additions.length > 0 && damage.parts!.length > MAX_PARTS) return `A damage roll has at most ${MAX_PARTS} parts`;
  const bad = badDice([damage.expression, ...(target.critical ? [critExpression(damage.expression, hit.critDice)] : [])]);
  if (bad) return bad;
  const thrown = totals ? typedDamage(damageThrows(damage, target.critical === true, hit.critDice), totals) : null;
  if (typeof thrown === 'string') return thrown;
  // Asked before the dice, so that a slot that is gone rolls nothing; taken with the damage below.
  if (slots) {
    const sheet = slots.characterId ? await prisma.character.findFirst({ where: { id: slots.characterId, campaignId }, select: { data: true } }) : null;
    let after: unknown = sheet?.data;
    for (const level of slots.levels) {
      const spellcasting = spellcastingAfterSlot(after, level);
      if (!spellcasting) return `No level ${level} slot left`;
      after = { spellcasting };
    }
  }
  // A bracket in a feature's name may say what is asked of the target ("vs undead or fiend"): the roll goes without it.
  const riders = additions.flatMap((a) => labelOf(a.name.replace(/\s*\([^()]*\)/g, '').trim()) ?? []);
  const alsoNames = [event.weapon?.name, event.spell?.name, ...(event.options ?? []), ...riders].filter((w): w is string => !!w);
  const asked: EventRoller = { member, table, actor: table.tokens.find((t) => t.id === event.actor?.tokenId) ?? null, ...(alsoNames.length > 0 && { alsoNames }) };
  const audience = (await audiences(campaignId, event)).event;
  if (!(await rollHit(io, asked, event, hit, token, audience, thrown ?? damage, riders))) return 'The damage could not be rolled';
  delete event.awaitsDamage;
  delete event.hit;
  if (additions.length > 0) {
    const sheet = token.characterId ? await prisma.character.findFirst({ where: { id: token.characterId, campaignId }, select: { id: true, userId: true, npc: true, data: true } }) : null;
    const known = knownTypeOf(token, !!sheet && (await sheetReadByAll(campaignId, sheet)), sheet?.data);
    event.additions = additions.map(({ name, versus }) => ({
      name, ...(versus && { versus, ...(known && { known, ...(versus.types.some((t) => t.toLowerCase() === known) !== versus.answer && { differs: true as const }) }) }),
    }));
  }
  // Kept before its hit points change: a failure after this leaves an event that is neither answered nor resolved again.
  event.stage = 'resolved';
  let spentOn: Character | undefined;
  try {
    await prisma.$transaction(async (tx) => {
      for (const level of slots?.levels ?? []) {
        const taken = await takeSpellSlot(tx, slots!.characterId!, level);
        if (!taken.ok) throw new NotPaid(taken.error);
        spentOn = taken.character;
      }
      await storeEvent(campaignId, event, tx);
    });
  } catch (error) {
    if (error instanceof NotPaid) return error.message;
    throw error;
  }
  const written = spentOn;
  if (written) await bestEffort('combat.feature', () => emitCharacterUpdated(campaignId, written, { characterId: written.id, userId: member.userId, tokensChanged: false }));
  return null;
}

/**
 * A waiting hit's damage asked for by the actor's controller or a GM, once. What a player says of the target is never
 * answered: a wrong word is no refusal, the GMs' copy says so. A hit still in its reaction window is refused as any event
 * that does not wait: "a reaction is open" would tell what the event's copy keeps (combatEventView.ts `maskStage`).
 */
export async function answerDamage(io: Server, member: CombatMember, answer: CombatDamageAnswer): Promise<CombatOutcomeOf<Partial<CombatDamageAsked>>> {
  const { campaignId } = member;
  return oneAtATime(answer.eventId, async () => {
    const event = await readEvent(campaignId, answer.eventId);
    const actor = event ? (await eventTokens(campaignId, event)).find((t) => t.id === event.actor?.tokenId) : undefined;
    if (!event || !canControlToken(member.role, actor, member.userId)) return refuse('That damage is not yours to roll');
    if (!event.awaitsDamage || !event.hit) return refuse('That attack is not waiting for its damage');
    if (answer.ask) {
      const critical = event.targets[0].critical === true;
      const parts = event.hit.overchannel ? null : damageThrows(hitWith(event.hit, answer.additions), critical, event.hit.critDice);
      return { ok: true, ...(critical && { critical: true as const }), parts: parts?.some((p) => p.dice) ? parts : [] };
    }
    const at = momentOf(event.hit);
    // A player's word on the damage waits for the GM's `combat.apply`, whoever asked for the attack.
    if (member.role !== 'GM') event.byPlayer = true;
    // The slot an addition takes (Divine Smite) is the attacker's, by slotsOnCast; on `manual` it is counted by hand.
    const levels = answer.additions.flatMap((a) => a.spend ?? []);
    const spends = levels.length > 0 && slotsOnCastMode((await campaignSettings(campaignId)).automation) !== 'manual';
    const problem = await damageWaitingHit(io, member, event, answer.additions, spends ? { characterId: actor?.characterId ?? null, levels } : undefined, answer.typed);
    // Closed without damage, and refused: nothing is spent for it.
    if (problem === TARGET_GONE) await settle(io, campaignId, event);
    if (problem) return refuse(problem);
    if (!(await openReactionWindow(io, campaignId, event, at, 'damage'))) await settleHit(io, campaignId, event);
    return { ok: true };
  });
}

/**
 * A missed attack becomes a hit, never a critical one (SRD 5.1, Stroke of Luck), with the damage it was asked with. Asked for
 * by `dice.roll` with the feature's `hit` (services/dice.ts): `spend` takes the use and logs it, and runs only where the event is
 * a miss of this character; an answer other than ok changes nothing. The hit goes on as any does: its reaction window that
 * halves damage, the GM's `combat.apply` for a player's. Damage rolled before a reaction (Shield) made it a miss is worked out
 * again, not rolled again. The Armor Class stays as it was told.
 */
export async function missToHit<T extends { ok: boolean }>(io: Server, member: CombatMember, eventId: string, characterId: string, spend: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  const { campaignId } = member;
  return oneAtATime(eventId, async () => {
    const event = await readEvent(campaignId, eventId);
    const actor = event ? (await eventTokens(campaignId, event)).find((t) => t.id === event.actor?.tokenId) : undefined;
    if (!event || actor?.characterId !== characterId || event.kind !== 'attack') return refuse('That attack is not this character\'s');
    if (event.targets[0]?.outcome !== 'miss' || (event.stage !== 'resolved' && event.stage !== 'applied')) return refuse(NOT_MISSED);
    const spent = await spend();
    if (!spent.ok) return spent;
    await turnToHit(io, member, event);
    return spent;
  });
}

/** A missed attack made a hit, under oneAtATime(event.id): what waited on it goes on as after any hit. */
export async function turnToHit(io: Server, member: CombatMember, event: CombatEvent): Promise<void> {
  const { campaignId } = member;
  const { missed, missedDown } = event;
  const [target] = event.targets;
  target.outcome = 'hit';
  delete event.missed;
  delete event.missedDown;
  delete event.denied;
  if (member.role !== 'GM') event.byPlayer = true;
  if (missed) {
    event.hit = missed;
    if (asksDamage(missed)) return waitForDamage(io, campaignId, event);
    const problem = await damageWaitingHit(io, member, event);
    if (problem) logger.warn('a miss turned into a hit without damage', { campaignId, eventId: event.id, problem });
    if (!problem && (await openReactionWindow(io, campaignId, event, momentOf(missed), 'damage'))) return;
  } else if (event.damage) {
    const token = (await eventTokens(campaignId, event)).find((t) => t.id === target.creature.tokenId);
    if (token) await redamageAfterReactions(campaignId, event, target, token, missedDown === true);
  }
  await settleHit(io, campaignId, event);
}

/**
 * A die a sheet was given, rolled alone for this attack (Bardic Inspiration; services/dice.ts): it counts on the attack's card,
 * and turns a miss it lifts to the Armor Class into a hit. A natural 1 stays a miss. A secret die adds nothing to a public card,
 * whose total would show it. In a running fight only an attack of the current turn counts.
 */
export async function dieOnAttack(io: Server, member: CombatMember, eventId: string, characterId: string, die: Omit<CombatRollDice, 'from'>, secret: boolean): Promise<void> {
  const { campaignId } = member;
  await oneAtATime(eventId, async () => {
    const event = await readEvent(campaignId, eventId);
    const actor = event ? (await eventTokens(campaignId, event)).find((t) => t.id === event.actor?.tokenId) : undefined;
    if (!event?.roll || actor?.characterId !== characterId || event.kind !== 'attack' || (secret && !event.secret) || !ofThisTurn(campaignId, event)) return;
    // shortcut: a miss that still waits on a reaction keeps its total; hold the die on the event once that happens at a table.
    if (event.targets[0]?.outcome === 'miss' && event.stage !== 'resolved' && event.stage !== 'applied') return;
    await countOnAttack(io, member, event, { ...die, from: 'sheet' });
  });
}

/** Whether an attack belongs to the fight's current turn; any does outside a fight. */
export function ofThisTurn(campaignId: string, event: CombatEvent): boolean {
  const now = getCombatState(campaignId);
  // A miss kept its turn's id; else the round and whose turn it was tell (no turn creature: it was on another map).
  return !now.active || (event.missed ? event.missed.turnId === now.turnId : event.round === now.round && (!event.turn || event.turn.tokenId === now.currentTokenId));
}

/** What is added to an attack after its roll, under oneAtATime(event.id): on its card, and a miss it lifts to the Armor Class hits, but never a natural 1 or one a reaction made a miss whatever the Armor Class. */
export async function countOnAttack(io: Server, member: CombatMember, event: CombatEvent, die: CombatRollDice): Promise<void> {
  if (!event.roll) return;
  const { campaignId } = member;
  const [target] = event.targets;
  event.roll.total += die.total;
  // Past the validator's limit the event would no longer read: the die counts, unlisted.
  event.roll.dice = [...(event.roll.dice ?? []), die].slice(0, EFFECT_DICE_MAX);
  if (target?.outcome === 'miss' && !event.denied && event.roll.face !== 1 && typeof target.ac === 'number' && event.roll.total >= target.ac) return turnToHit(io, member, event);
  await storeEvent(campaignId, event);
  await sendCombatEvent(io, campaignId, event);
}
export const NOT_MISSED = 'That attack did not miss';

/**
 * The GM resolves an event at once: every save still waiting is rolled on the server, as a creature's is; in the
 * reaction window every card still open is skipped (also the way on after a restart dropped the cards); a hit whose
 * damage is not rolled yet takes the attack's own, with no further window. Where that cannot be rolled the event closes
 * without it and the answer says so.
 */
export async function resolveNow(io: Server, member: CombatMember, eventId: string): Promise<CombatOutcomeOf> {
  if (member.role !== 'GM') return refuse('Only the DM can resolve an event at once');
  return oneAtATime(eventId, async () => {
    const event = await readEvent(member.campaignId, eventId);
    if (!event) return refuse('That event is over');
    if (event.announced) {
      await afterAnnounced(io, member.campaignId, event, true);
      const now = await readEvent(member.campaignId, eventId);
      if (now?.stage !== 'rolled') return { ok: true };
      Object.assign(event, now);
    } else if (event.stage === 'awaitingReaction' || event.awaitsDamage) {
      for (const card of eventOffers(member.campaignId, eventId)) await endOffer(io, card.id, 'skip', 'dm');
      const problem = event.hit ? await damageWaitingHit(io, member, event) : null;
      if (problem) logger.warn('combat event resolved without damage', { campaignId: member.campaignId, eventId, problem });
      await settle(io, member.campaignId, event, true);
      return problem ? refuse(problem) : { ok: true };
    }
    if (event.stage !== 'rolled') return refuse('That event is resolved already');
    if (event.askedSaves) {
      // Those answered stand; the app rolls the rest.
      delete event.targets[0].pending;
      await settle(io, member.campaignId, event, true);
      return { ok: true };
    }
    const tokens = await eventTokens(member.campaignId, event);
    const audience = await audiences(member.campaignId, event);
    for (const target of event.targets.filter((t) => t.pending)) {
      const token = tokens.find((t) => t.id === target.creature.tokenId);
      if (token) await rollSave(io, member.campaignId, event, target, token, undefined, audience.target(token.id), tokens);
      else { delete target.pending; target.outcome = null; }
    }
    await afterAnswer(io, member.campaignId, event, true);
    return { ok: true };
  });
}

/** The GM accepts a resolved event (the `suggest` automation, or one a failure left waiting): what has not landed yet goes on. */
export async function acceptEvent(io: Server, member: CombatMember, eventId: string): Promise<CombatOutcomeOf> {
  if (member.role !== 'GM') return refuse('Only the DM can apply an event');
  return oneAtATime(eventId, async () => {
    const event = await readEvent(member.campaignId, eventId);
    if (!event) return refuse('That event is over');
    if (event.stage !== 'resolved') return refuse(event.stage === 'applied' ? 'That event is applied already' : event.stage === 'awaitingReaction' ? 'That event still waits for reactions' : event.awaitsDamage ? 'That event still waits for its damage' : 'That event still waits for saves');
    const asked = damagedBefore(event);
    const done = await applyEvent(io, member.campaignId, event);
    await sendCombatEvent(io, member.campaignId, event, false, true);
    await offerToDamaged(io, member.campaignId, event, asked);
    return done ? { ok: true } : refuse('Not all of it could be applied. Apply it again for the rest.');
  });
}

/** The save prompts still open for this member (a reload): their own creatures' saves, every one for a GM. */
export async function openSavePrompts(campaignId: string, role: string | undefined, userId: string | undefined): Promise<CombatSavePrompt[]> {
  const rows = await prisma.combatEvent.findMany({
    where: { campaignId, unansweredAt: null, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) }, data: { path: ['stage'], equals: 'rolled' } },
    orderBy: { createdAt: 'desc' }, take: 50, select: { data: true },
  });
  const prompts: CombatSavePrompt[] = [];
  for (const row of rows) {
    const parsed = CombatEventSchema.safeParse(row.data);
    if (!parsed.success) continue;
    const event = parsed.data;
    const tokens = await eventTokens(campaignId, event);
    for (const target of event.targets.filter((t) => t.pending)) {
      const token = tokens.find((t) => t.id === target.creature.tokenId);
      // A secret event's saves are the GM's (askSaves): one stored waiting from before that is not a player's to answer.
      if (token && (role === 'GM' || (role === 'PLAYER' && playsToken(userId, token) && !event.secret))) prompts.push((await promptOf(campaignId, event, target, token))(role));
    }
  }
  return prompts;
}

/** So many of the newest applied events keep their card with Undo (as frontend utils/undoCards.ts has it). */
const UNDO_CARDS = 5;

/**
 * The events still open for this member (a reload), oldest first, each as they may see it: those not applied yet (saves
 * waiting, reactions open, the GM's apply), those whose new form is still to be chosen (`awaitsForm`), to a GM the newest
 * that can be taken back and, in a fight, those of its current round.
 * One that waits before its roll and lost its cards goes on from here (resumeLost).
 * shortcut: a fight has no start time to bound by, so open events count from the last day and the round's applied ones
 * from the last hour, the newest 50 of each; bound them by the fight once initiativeState records when it started.
 */
export async function openCombatEvents(campaignId: string, role: string | undefined, userId: string | undefined): Promise<CombatEventSent[]> {
  const now = Date.now();
  const select = { id: true, createdAt: true, updatedAt: true, data: true } as const;
  const open = prisma.combatEvent.findMany({
    where: { campaignId, unansweredAt: null, createdAt: { gte: new Date(now - 24 * 3600_000) }, OR: (['rolled', 'awaitingReaction', 'resolved'] as const).map((stage) => ({ data: { path: ['stage'], equals: stage } })) },
    orderBy: { createdAt: 'desc' }, take: 50, select,
  });
  const fight = getCombatState(campaignId);
  // "Clear history" holds across a reload: an applied event made and applied before it is not sent again (an open one
  // always is). By the later of the two times (the row's last write, its apply): one made before and applied after stays.
  const cleared = fight.active || role === 'GM' ? (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rollHistoryClearedAt: true } }))?.rollHistoryClearedAt : null;
  const ofRound = fight.active
    ? prisma.combatEvent.findMany({
      where: { campaignId, createdAt: { gte: new Date(now - 3600_000) }, ...(cleared && { updatedAt: { gt: cleared } }), AND: [{ data: { path: ['stage'], equals: 'applied' } }, { data: { path: ['round'], equals: fight.round } }] },
      orderBy: { createdAt: 'desc' }, take: 50, select,
    })
    : Promise.resolve([]);
  const unchosen = prisma.combatEvent.findMany({
    where: { campaignId, unansweredAt: null, createdAt: { gte: new Date(now - 3600_000) }, data: { path: ['awaitsForm'], array_contains: [] } },
    orderBy: { createdAt: 'desc' }, take: 50, select,
  });
  // The DM's cards of what was applied, whose Undo lasts as long as they do (services/takeBack.ts).
  const undoable = role !== 'GM' ? Promise.resolve([]) : prisma.combatEvent.findMany({
    where: { campaignId, createdAt: { gte: new Date(now - 3600_000) }, ...(cleared && { updatedAt: { gt: cleared } }), AND: [{ data: { path: ['stage'], equals: 'applied' } }, { data: { path: ['undoable'], equals: true } }] },
    orderBy: { createdAt: 'desc' }, take: UNDO_CARDS, select,
  });
  const rows = new Map([...(await open), ...(await unchosen), ...(await undoable), ...(await ofRound)].map((r) => [r.id, r]));
  const events = [...rows.values()].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .flatMap((row) => { const parsed = CombatEventSchema.safeParse(row.data); return parsed.success ? [parsed.data] : []; });
  if (events.length === 0) return [];
  // Not waited for: what comes of them is sent as it happens.
  void resumeLost(campaignId, events);
  // An open one judged as the member stands now (what they see and control, the campaign's switches), so that a creature's
  // new player can answer; an applied one as they were sent it (toldOf).
  const told = role === 'GM' || !userId ? null : await toldOf(campaignId, userId, new Map(events.flatMap((e) => (e.stage === 'applied' ? [[e.id, e] as const] : []))));
  const viewerOf = await viewersForEvents(campaignId, events.filter((e) => !told?.has(e.id)), [{ userId, role }]);
  // One applied to them but for what they are not told of comes back only where an applied one would.
  const ofThisRound = (event: CombatEvent) => {
    const row = rows.get(event.id)!;
    return fight.active && event.round === fight.round && row.createdAt.getTime() >= now - 3600_000 && !(cleared && row.updatedAt <= cleared);
  };
  const sent = events.flatMap((event) => {
    if (told?.has(event.id)) return told.get(event.id) ?? [];
    const viewer = viewerOf(event)({ userId, role });
    return (event.stage === 'resolved' && restTold(event, viewer) && !ofThisRound(event) ? null : projectCombatEvent(event, viewer)) ?? [];
  });
  if (told && userId) {
    await Promise.all(sent.filter((copy) => copy.area).map((copy) => keepOutline(userId, copy)))
      .catch((err) => logger.warn('combat event: what a reload was sent not kept', { err, campaignId }));
  }
  return sent;
}

/**
 * Keep the copy a reload sent this member where it shows an area and the one kept for them does not (they joined, or saw the
 * caster, after the cast), so that the outline's end reaches them as everyone else (outlinesEnded). Not once the event has
 * gone on: what was sent of it since stands.
 */
async function keepOutline(userId: string, copy: CombatEventSent): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "CombatEvent" SET "told" = COALESCE("told", '{}'::jsonb) || ${JSON.stringify({ [userId]: copy })}::jsonb
    WHERE id = ${copy.id} AND data -> 'area' IS NOT NULL AND data ->> 'stage' <> 'applied' AND "told" -> ${userId} -> 'area' IS NULL`;
}

/** The event's own rolls, a target's saves aside. */
const actorRolls = (event: CombatEvent | CombatEventSent): string[] => [event.roll, event.damage, event.heal].flatMap((r) => r?.rollId ?? []);

/** Every roll an event names, its targets' saves with it. */
const rollsNamed = (event: CombatEvent | CombatEventSent): string[] => [...actorRolls(event), ...event.targets.flatMap((t) => t.roll?.rollId ?? [])];

/** What is read of an event's rolls to judge its past: who was told of its creatures as each was made. */
const ROLL_THEN = { id: true, combatEventId: true, userId: true, secret: true, breakdown: true } as const satisfies Prisma.DiceRollSelect;
type RollThen = Prisma.DiceRollGetPayload<{ select: typeof ROLL_THEN }>;

/**
 * Whether what is stored with a creature's own roll says this member (no GM) was not sent the creature by name as it was
 * made. `toldToken` says so for a secret roll too, but lists nobody else for a creature whose name was kept from the
 * table (`realName`), so that one is not judged by it.
 */
function unnamedThen(creature: CombatCreature, roll: RollThen | undefined, userId: string): boolean {
  if (!roll) return false;
  const { fight } = (roll.breakdown ?? {}) as StoredRollFacts;
  return unnamedTo(roll, userId, false) || (!creature.realName && fight?.tokenId === creature.tokenId && !!fight.toldToken && !fight.toldToken.includes(userId));
}

/**
 * A member (no GM) as they stand now, less what the rolls of a stored event say they were not sent when it was made
 * (projectCombatEvent masks by itself):
 * - a creature one of its own rolls kept from them stays masked, also where it was shown or handed to them since;
 * - they act for the actor only where they rolled for it, so a creature's new owner reads its past as any other member;
 * - a save's total, and the DC with it, only where that roll is theirs to read (`readable`, rollsVisibleTo) and they made
 *   it, or it is of a sheet every member reads: a plain creature's is stored open, though only the GMs and its controller
 *   were sent it (rollRowSave), and who controlled it is not stored.
 * What no roll tells is judged by the present alone.
 */
function viewerThen(event: CombatEvent, viewer: CombatViewer, rolls: ReadonlyMap<string, RollThen>, readable: ReadonlySet<string>, userId: string): CombatViewer {
  const { actor } = event;
  const own = actorRolls(event).flatMap((id) => rolls.get(id) ?? []);
  const targetsWhose = (test: (creature: CombatCreature, save: RollThen) => boolean) =>
    new Set(event.targets.flatMap((t) => { const save = rolls.get(t.roll?.rollId ?? ''); return save && test(t.creature, save) ? [t.creature.tokenId] : []; }));
  const gone = targetsWhose((creature, save) => unnamedThen(creature, save, userId));
  const unread = targetsWhose((creature, save) => !readable.has(save.id) || (save.userId !== userId && !viewer.readByAll(creature.tokenId)));
  // A secret roll of an event that is not: its creature was hidden then (services/dice.ts).
  if (actor && own.some((r) => unnamedThen(actor, r, userId) || (r.secret && !event.secret && r.userId !== userId))) gone.add(actor.tokenId);
  return {
    ...viewer,
    controlsActor: viewer.controlsActor && own.some((r) => r.userId === userId),
    readsSave: (tokenId) => viewer.readsSave(tokenId) && !unread.has(tokenId),
    seen: viewer.seen && {
      ...viewer.seen,
      tokenIds: new Set([...viewer.seen.tokenIds].filter((id) => !gone.has(id))),
      controlled: new Set([...viewer.seen.controlled].filter((id) => !gone.has(id) && !unread.has(id))),
    },
  };
}

/** Whether the event's rolls say this member (no GM) was not told by name whose turn it was. That creature as actor or target is judged by its own rolls. */
function turnUntold(event: CombatEvent, rolls: ReadonlyMap<string, RollThen>, userId: string): boolean {
  const told = [...rolls.values()].map((r) => ((r.breakdown ?? {}) as StoredRollFacts).fight).find((f) => f?.turn && f.turn.tokenId === event.turn?.tokenId)?.toldTurn;
  return !!told && (!Object.hasOwn(told, userId) || told[userId] === UNKNOWN_CREATURE);
}

/**
 * Whether a member whose last copy of the event is `copy` read the d20 of this target's save, or of the attack, as it stands now. One who lost sight of it before the d20
 * was rolled again keeps the copy with the first: another number, or, where a d20 from before shows what the last one does, a stage from before the event went on.
 */
function readAgain(copy: CombatEventSent, event: CombatEvent, { roll: save, reactions }: CombatTarget, rolls: ReadonlyMap<string, RollThen>): boolean {
  const now = save ?? event.roll;
  const mine = save ? copy.targets.find((t) => !!save.rollId && t.roll?.rollId === save.rollId)?.roll : copy.roll;
  const over = (stage: CombatEvent['stage']) => stage === 'resolved' || stage === 'applied';
  if (!now || !mine || mine.total !== now.total || mine.face !== now.face) return false;
  // A total without a face may be the first one with a bonus on it, so it tells nothing. Else the d20s that stood before the last one do; of a typed one only a 1 or a 20 was said, and is not in its roll.
  const before = [now.rollId, ...(reactions ?? []).map((r) => r.rollId)].flatMap((id) => (id ? rolls.get(id) ?? [] : [])).slice(0, -1);
  const same = now.face === null || before.some((r) => { const face = keptD20(r.breakdown as Parameters<typeof keptD20>[0]); return face === null ? now.face === 1 || now.face === 20 : face === now.face; });
  return !same || over(copy.stage) || !over(event.stage);
}

/**
 * Stored events as this member is sent them from the past, and which of their rolls are kept from them (`kept`, by roll
 * id; `free`: a player's own roll linked to a cast they have no copy of, theirs to read without it): the one rule of the log and the dice history. What they were last sent of it, whatever changed since, less each
 * roll that copy does not name (toldOf). An event from before that was kept is judged as the member stands now, and never
 * more than what its rolls say they were sent then (viewerThen, turnUntold); a secret one only where they rolled for its
 * actor themselves. An event that cannot be read is left out with all its rolls. A fixed number of queries, however many events.
 */
export async function pastCombatEvents(campaignId: string, member: { userId: string; role: string | undefined }, rows: ReadonlyArray<{ id: string; data: unknown; unansweredAt: Date | null }>): Promise<{ sent: Map<string, CombatEventSent>; kept: Set<string>; free: Set<string> }> {
  const free = new Set<string>();
  const sent = new Map<string, CombatEventSent>();
  const kept = new Set<string>();
  if (rows.length === 0) return { sent, kept, free };
  const isGm = member.role === 'GM';
  const events = new Map(rows.flatMap((row) => { const parsed = CombatEventSchema.safeParse(row.data); return parsed.success ? [[row.id, parsed.data] as const] : []; }));
  const where = { campaignId, combatEventId: { in: rows.map((r) => r.id) } };
  const told = isGm ? new Map<string, CombatEventSent | null>() : await toldOf(campaignId, member.userId, events);
  const [viewerOf, rolls, readable] = await Promise.all([
    viewersForEvents(campaignId, [...events].flatMap(([id, event]) => (told.has(id) ? [] : [event])), [member]),
    prisma.diceRoll.findMany({ where, select: ROLL_THEN }),
    isGm ? [] : prisma.diceRoll.findMany({ where: { ...where, ...rollsVisibleTo(member.userId, false) }, select: { id: true } }),
  ]);
  const readableIds = new Set(readable.map((r) => r.id));
  const rollsOf = new Map(rows.map((r) => [r.id, new Map<string, RollThen>()]));
  for (const roll of rolls) rollsOf.get(roll.combatEventId!)!.set(roll.id, roll);
  for (const { id, unansweredAt } of rows) {
    const event = events.get(id);
    const own = rollsOf.get(id)!;
    const copy = told.get(id);
    // A save rolled again (rolledAgain) is read where the save is; a reaction's other dice are no rolls of the event.
    const keepAgain = (t: CombatTarget) => { for (const { rollId } of t.reactions ?? []) if (rollId && own.has(rollId)) kept.add(rollId); };
    if (event && copy) {
      sent.set(id, unansweredAt ? closedUnanswered(copy) : copy);
      const named = new Set(rollsNamed(copy));
      for (const rollId of rollsNamed(event)) if (!named.has(rollId)) kept.add(rollId);
      for (const t of event.targets) if (!readAgain(copy, event, t, own)) keepAgain(t);
      continue;
    }
    if (copy === null) { for (const [rollId, roll] of own) (isOfCast(roll.breakdown) ? free : kept).add(rollId); continue; }
    const now = event && viewerOf(event)(member);
    const viewer = event && now && !isGm ? viewerThen(event, now, own, readableIds, member.userId) : now;
    const open = event && viewer ? projectCombatEvent(event, viewer) : null;
    if (!event || !viewer || !open) { for (const rollId of own.keys()) kept.add(rollId); continue; }
    const shown = unansweredAt ? closedUnanswered(open, isGm) : open;
    sent.set(id, !isGm && event.turn && turnUntold(event, own, member.userId) ? { ...shown, turn: maskedFor(viewer, event.turn) } : shown);
    if (isGm) continue;
    for (const t of event.targets) if (t.roll && !readsSaveOf(viewer, t.creature.tokenId)) { if (t.roll.rollId) kept.add(t.roll.rollId); keepAgain(t); }
  }
  return { sent, kept, free };
}

/** Whether a stored roll is a player's own damage or healing linked to a told cast (services/dice.ts castOf), not one the event made. */
const isOfCast = (breakdown: unknown): boolean => (breakdown as { ofCast?: unknown } | null)?.ofCast === true;

/**
 * The newest of a campaign's rolls linked to a told cast this member (no GM) has no copy of, by id: free rolls to them, at their own
 * time (the log, which finds a roll by its event otherwise). `visible` as rollsVisibleTo; `before` and `after` as the log's page.
 */
export async function freeCastRolls(campaignId: string, userId: string, take: number, before: { createdAt: Date; id: string } | null, after: Date | null | undefined): Promise<string[]> {
  const utc = (date: Date) => Prisma.sql`(${date.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT r.id FROM "DiceRoll" r JOIN "CombatEvent" e ON e.id = r."combatEventId"
    WHERE r."campaignId" = ${campaignId} AND r.breakdown -> 'ofCast' = 'true'::jsonb AND e.told IS NOT NULL
      AND COALESCE(e.told -> ${userId}, e.told -> ${PLAIN_PLAYER.userId}, 'null'::jsonb) = 'null'::jsonb
      AND (NOT r.secret OR r."userId" = ${userId} OR r.breakdown -> 'sentTo' @> to_jsonb(${userId}::text))
      ${after ? Prisma.sql`AND r."rolledAt" > ${utc(after)}` : Prisma.empty}
      ${before ? Prisma.sql`AND (r."rolledAt" < ${utc(before.createdAt)} OR (r."rolledAt" = ${utc(before.createdAt)} AND r.id < ${before.id}))` : Prisma.empty}
    ORDER BY r."rolledAt" DESC, r.id DESC LIMIT ${take}`;
  return rows.map((r) => r.id);
}

/** The stored rolls of combat events a member may not be sent (the dice history), by roll id: pastCombatEvents' `kept`; `free`, those they read as rolls of their own, without the event. A GM is kept from none. */
export async function combatRollsKeptFrom(campaignId: string, userId: string, role: string | undefined, eventIds: readonly string[]): Promise<{ kept: Set<string>; free: Set<string> }> {
  if (role === 'GM' || eventIds.length === 0) return { kept: new Set(), free: new Set() };
  const rows = await prisma.combatEvent.findMany({ where: { campaignId, id: { in: [...new Set(eventIds)] } }, select: { id: true, data: true, unansweredAt: true } });
  return pastCombatEvents(campaignId, { userId, role }, rows);
}
