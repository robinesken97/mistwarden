// Added for Mistwarden on 2026-12-12.
/**
 * The round clock of the table's effects (services/effects.ts).
 *
 * - `onTurnChange` runs where the turn passes (services/initiative.ts): the
 *   rows whose clock token is the one that now acts lose a round, a row
 *   whose clock token is not in the order loses one when the round wraps,
 *   and a row at 0 ends. The turn hooks of the effects run around it: those
 *   at `turnEnd` for the combatant whose turn ended, those at `turnStart`
 *   for the one that begins, as the rows then stand. The count and the
 *   expiry are one transaction, and the state is sent once.
 * - `passTime` moves the clock outside a fight: minutes at ten rounds each,
 *   or a rest, which also ends what lasts until it (as the sheet's own rest
 *   ends its hand effects).
 *
 * The turn hooks of a character's own features (Survivor) run after them, services/featureTurn.ts,
 * then a stat block creature's recharges, legendary actions and turn-start heals (Regeneration),
 * services/creatureCombat.ts, whose heal is a hook run here (runHook, on a row of its own),
 * then what is left to a creature out of breath (services/suffocating.ts),
 * and then the clocks and turn-start damage of the map's areas, services/areaZones.ts.
 *
 * Hooks: a heal or damage on a character goes through its hit point change
 * (handlers/characters.ts), so death saves and concentration saves follow; a
 * heal on a token without a sheet goes to the token's hit points
 * (handlers/damage.ts healToken), unless the campaign's `effectClock` is
 * `manual`; everything else, and any other hook on a token, is said to the GM and the target's
 * owner as `effect.hook { effectId, effect, text }` to act on at the table.
 *
 * A saving throw hook (Hold Person: "at the end of each of its turns, the
 * target can make another Wisdom saving throw") follows the campaign's
 * `effects` automation: `manual` only says it is owed; `auto` rolls it on the
 * server from the target's sheet or stat block (its conditions and effects
 * counted, as a roll from the sheet counts them), posts it as any roll is
 * (secret for a hidden effect or token), and a success with `onSuccess: 'end'`
 * ends the row in its own transaction, its conditions with it; `suggest` rolls
 * and posts it the same, and leaves ending it to the GM, as a proposal is left
 * to them.
 *
 * Every row that ends here takes off the conditions it set (services/effectConditions.ts).
 */

import { passPotions } from './potions';
import { withoutMuted } from './antimagic';
import { blinkHook } from './planes';
import { countSave, passGeas } from './spellResults';
import { dueSaves, passBurning, passWaking } from './timePassing';
import { strainNight } from './nightWatch';
import { clearPace } from './travelPace';
import { sheetPlayers, standInOf, tokenPlayers } from '../utils/standIns';
import type { Server } from 'socket.io';
import type { ActiveEffect, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { rollDice } from '../utils/dice-parser';
import { againstFoe, INCAPACITATED } from '../utils/rules/effects/states';
import { ABILITY_LABELS, conditionsOnRollsMode, exhaustionRuleOf, sheetAbilityScore, fifthEditionSaveBreakdown, fifthEditionShieldBonus, fifthEditionSpellSaveDC, formatModifier, rollModeFor, rollModeInSituation, ruledTerms, type FifthEditionAbilityName, type RollModeReason, type RollModeResult } from '../utils/rules/fifthEdition';
import { sheetAsRead } from '../legacy/sheetConversion';
import { npcStatValue } from '../utils/rules/effects/npcStat';
import { traitNotes, traitNoteText, traitReasons } from '../utils/rules/creatureTraits';
import { COVER_BONUS, coverLabel } from '../utils/rules/optionalRules';
import { objectFailsSave, objectOf } from '../utils/rules/worldRules';
import { formDefenses, formSaveReasons } from '../utils/creatureForms';
import { formOfToken } from '../utils/creatureState';
import { spellDcOf } from '../utils/creatureSpells';
import { collectModifiers, deathSaveBonus, sheetCreatureType, featureAuras, genericAuraKey, rollDiceExpression, rollReasons, sheetRollReasons, statTerms, type SourcedModifier } from '../utils/rules/effects/evaluate';
import { SRD_FEATURES } from '../utils/rules/effects/srdFeatures';
import { characterSheets } from './sides';
import { effectDiceTerms, type RollTerm } from '../utils/rules/effects/rollTerms';
import { gmRoller, rollForMember, type CombatRoll, type D20Floor, type DiceRoller, type NamedTo } from './dice';
import { firstDieIs } from '../utils/foretold';
import type { TypedRoll } from '../validators/typedRoll';
import { typedExpression, typedWords } from './typedRolls';
import { spendRefusal } from '../utils/featureSpend';
import { keptD20 } from '../utils/rules/combatResolve';
import { endAheadDice } from './aheadRest';
// A cycle (itemLore.ts imports this file), used at call time only.
import { restMinds } from './itemLore';
import { goOnWhileAsked, throwsRealDice } from './realDice';
import { askRoll } from './rollRequests';
import { restWards } from './pointWards';
import { forgetTakenRests } from './restOffers';
import { clearEffectConditions, ENDED_ROW_SELECT, type EndedRow } from './effectConditions';
import { formulaValue } from '../utils/rules/effects/formula';
import { tempHpStays, tempHpValue } from '../utils/rules/effects/tempHp';
import { DAMAGE_TYPES, AURA_SAVE_CONDITIONS, readEffects, type AbilityKey, type Apart, type AuraGrants, type ContextTag, type DamageType, type DiceFormula, type Effect, type FeatureSaveAttack, type Formula, type HookAction, type StatTarget, type TurnHook } from '../utils/rules/effects/model';
import { defendedNpcHit } from '../utils/rules/effects/evaluate';
import { defenseLines, type HitTraits } from '../utils/rules/effects/res';
import { readTokens } from '../utils/prisma-json';
import type { Token } from '../websocket/shared';
import { currentHpInPlay } from '../utils/characterHp';
import type { TimePass } from '../validators/effects';
import { heavyLoad, restMinutes, tableRulesOf } from '../utils/rules/tableRules';
import { getState as getCombatState, type CombatantEntry } from '../websocket/initiativeState';
import { changeCharacterHitPoints, grantCharacterTemporaryHp } from '../websocket/handlers/characters';
import { damageToken, healToken } from '../websocket/handlers/damage';
import { bestEffort, campaignSockets, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';
import type { RollAudience } from '../utils/logVisibility';
import logger from '../utils/logger';
import { fearInSight } from './bindingSources';
import { applyEffect, campaignEffectsMode, endRows, inForce, seenBy, sendEffectsState, sentToItsPlayers, termsReadBy } from './effects';
// As above, used at call time only.
import { cameWith } from './moments';
import { playersSeeing } from './forcedMove';
import { heldSpellTurn } from './heldSpells';
// A cycle (it rolls its saves here), used at call time only.
import { saveReaders } from './hitFollowUps';
import { immersedNow } from './immersion';
import { auraHolderOf } from '../utils/rules/effects/aura';
import { asHiddenOn, placedTokens } from './fogCover';
import { sinkAtTurn } from './landing';
import { offerAtTurn, reflectsOf, strikeBackAtSource, type BlowTaken, type Reflecting } from './combatEvents';
import { saveAttackImmunity } from '../utils/rules/effects/saveAttack';
import { immuneConditions, sheetWithoutHiddenConditions } from '../utils/sheetConditions';
import { markSafe } from './oncePerTarget';
import { inLineOfSight } from './stealth';
import { mapTokens } from './turnEconomy';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { DEAD_HEALS_NOTHING } from '../utils/rules/hitPoints';
import { clockWritesSheets, onFeatureTurn } from './featureTurn';
import type { PassedBy } from './idleTurn';
import { onAreaTurn, passAreaTime } from './areaZones';
import { creatureTypeOf, knownTypeOf, dropStaleCrossings } from './areaTriggers';
import { passDoorRounds } from './doorLocks';
import { revealVanished } from './teleport';
import { tickControl } from './effectControl';
import { passLasting } from './lastingChanges';
import { promptTurnEnd } from './eventPrompts';
// A cycle (afflictions.ts rolls its saves here), used at call time only.
import { suspendedRows } from './afflictions';
import { companionsReturn } from './companionTurn';
import { onCreatureTurn, restCreatures } from './creatureCombat';
// A cycle (featureTurn.ts imports this file), used at call time only.
import { dropFlurryMarks } from './featureTurn';
// A cycle as well (it saves through areaZones.ts), used at call time only.
import { onTraitTurn } from './monsterTraits';
// A cycle (suffocating.ts says its rounds through tell), used at call time only.
import { suffocated, suffocatingTurns } from './suffocating';
import { sheetNamedTo, sheetReadByAll } from './sheetHp';
import { castingSheet } from './spellAbility';
import { playersSeeNumbers } from './mapAreas';
import { askerHinders } from './spellHinder';
import { tellGms } from './falls';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { formCreatureOf, formOf, formViewOf } from './transform';

/** The turn that just changed: who acted, who acts now, and whether a new round began. */
export interface TurnChange {
  prev: string | null;
  next: string | null;
  roundWrapped: boolean;
  /** Who passed the turn, where one was passed by itself (services/idleTurn.ts). */
  by?: PassedBy;
}

/** What a hook reads of the row it is on. A stat block's own trait has no row: services/creatureCombat.ts gives one of these. */
export type HookRow = Pick<ActiveEffect, 'id' | 'targetCharacterId' | 'targetTokenId' | 'sourceCharacterId' | 'sourceTokenId' | 'hidden'> & Partial<Pick<ActiveEffect, 'remainingRounds'>>;

export interface Hooked { row: HookRow; effect: Effect; hook: TurnHook }

/** Whether `of` of this row (its target or its source) is the combatant `tokenId`. */
function isCreature(row: ActiveEffect, of: TurnHook['of'], tokenId: string, combatants: readonly CombatantEntry[]): boolean {
  const combatant = combatants.find((c) => c.tokenId === tokenId);
  if (!combatant) return false;
  const [byToken, byCharacter] = of === 'target' ? [row.targetTokenId, row.targetCharacterId] : [row.sourceTokenId, row.sourceCharacterId];
  return byToken === tokenId || (!!byCharacter && combatant.characterId === byCharacter);
}

function hooksAt(rows: readonly ActiveEffect[], at: TurnHook['at'], tokenId: string | null, combatants: readonly CombatantEntry[]): Hooked[] {
  if (!tokenId) return [];
  return rows.flatMap((row) => {
    const effect = readEffects([row.effect])?.[0];
    return (effect?.hooks ?? []).filter((h) => h.at === at && isCreature(row, h.of, tokenId, combatants)).map((hook) => ({ row, effect: effect!, hook }));
  });
}

const isDice = (value: Formula | DiceFormula): value is DiceFormula => typeof value === 'object' && value !== null && 'sides' in value && 'count' in value;

/** What a heal or damage hook comes to: dice rolled, or a formula read off the target's sheet. */
function amountOf(value: Formula | DiceFormula, sheet: unknown): number {
  if (!isDice(value)) return Math.max(0, formulaValue(value, sheet));
  const count = Math.max(1, Math.min(100, formulaValue(value.count, sheet)));
  return rollDice(`${count}d${value.sides}`).total;
}

/** One die of `sides`, rolled as the table's other dice are. */
export const rollOneDie = (sides: number): number => rollDice(`1d${sides}`).total;

/** Whether this row is an aura's whose holder the member is not drawn. */
async function auraKeptFrom(campaignId: string, row: HookRow, effect: Effect, userId: string): Promise<boolean> {
  const holder = auraHolderOf(effect);
  if (!holder) return false;
  const member = await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId, campaignId } }, select: { role: true } });
  return member?.role !== 'GM' && !(await seenBy(campaignId, [{ userId, role: member?.role ?? 'PLAYER' }])).get(userId)?.tokenIds.has(row.sourceTokenId ?? holder);
}

/**
 * Tell the GM, and who plays the target unless the row is hidden. For a hidden
 * row the owner is told `hiddenText` instead where one is given, with no
 * effect name or id, so a notice never names what the GM hid. `ownerText`:
 * the owner's words where they differ from the GM's. An owner who is not sent the holder of an aura is told nothing of it.
 * `ends`: the effect one press ends.
 */
export async function tell(io: Server, campaignId: string, row: HookRow, effect: Effect, text: string, ownerId: string | null, hiddenText?: string, ownerText = text, more?: { ends: string }): Promise<void> {
  const where = row.targetCharacterId ? { characterId: row.targetCharacterId } : { tokenId: row.targetTokenId };
  const payload = { effectId: row.id, effect: effect.name, text, ...where, ...more };
  const plain = hiddenText === undefined ? null : { text: hiddenText, ...where };
  const told = new Set<string | undefined>();
  for (const player of ownerId === null ? [] : row.targetCharacterId ? sheetPlayers({ id: row.targetCharacterId, userId: ownerId }) : [ownerId]) {
    if (!(await auraKeptFrom(campaignId, row, effect, player))) told.add(player);
  }
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    const { role, userId } = s as unknown as AuthenticatedFields;
    if (role === 'GM') s.emit('effect.hook', payload);
    else if (told.has(userId) && role !== 'SPECTATOR' && (!row.hidden || plain)) s.emit('effect.hook', row.hidden ? plain : { ...payload, text: ownerText });
  }
}

/** With the round clock by hand nothing ends by itself: an effect whose time is over stays, and the DM alone is told, with the button that ends it. */
async function sayTimeOver(io: Server, campaignId: string, rows: ReadonlyArray<HookRow & { effect: unknown }>): Promise<void> {
  for (const row of rows) {
    const effect = readEffects([row.effect])?.[0];
    if (effect) await tell(io, campaignId, row, effect, `${effect.name}: its time is over.`, null, undefined, undefined, { ends: row.id });
  }
}

/**
 * The row's target takes `amount` temporary hit points: written to a
 * character's sheet (the higher of what it has and these, as the rules let it
 * choose), unless the campaign's `effects` setting is `manual` or the target
 * is a token with no sheet, which is only said, for the GM to apply by hand.
 * Said to the GM and the owner either way. `from`: the row whose end takes them, the effect's own unless it says they stay.
 */
export async function giveTempHp(io: Server, campaignId: string, row: HookRow, effect: Effect, amount: number, from: string | null = tempHpStays(effect) ? null : row.id): Promise<void> {
  const character = row.targetCharacterId
    ? await prisma.character.findFirst({ where: { id: row.targetCharacterId, campaignId }, select: { userId: true } })
    : null;
  const got = row.targetCharacterId && (await campaignEffectsMode(campaignId)) !== 'manual'
    ? await grantCharacterTemporaryHp(io, campaignId, row.targetCharacterId, amount, from ?? undefined)
    : null;
  const text = got
    ? `gains ${amount} temporary hit points${got.kept ? `, and keeps the ${got.temp} it has, which is more` : ''}`
    : `gains ${amount} temporary hit points (apply by hand)`;
  // A hidden effect is never named to the owner: the sheet shows the points, the notice says only that.
  await tell(io, campaignId, row, effect, `${effect.name}: ${text}`, character?.userId ?? null, `Temporary hit points: ${text}`);
}

export async function runHook(io: Server, campaignId: string, { row, effect, hook }: Hooked): Promise<void> {
  const character = row.targetCharacterId
    ? await prisma.character.findFirst({ where: { id: row.targetCharacterId, campaignId }, select: { userId: true, data: true, gameSystem: true } })
    : null;
  // The library's spell prompts start with the spell's name themselves.
  const named = (text: string) => (text.startsWith(`${effect.name}: `) ? text : `${effect.name}: ${text}`);
  const tellIt = (text: string, ownerText = text) => tell(io, campaignId, row, effect, named(text), character?.userId ?? null, undefined, named(ownerText));
  // Only for a creature at 0 hit points (a generic aura's `zeroHpRegain`, effects/aura.ts): nothing above it.
  if (hook.atZeroHp && !(await atZeroHp(campaignId, hook.of === 'target' ? { characterId: row.targetCharacterId, tokenId: row.targetTokenId } : { characterId: row.sourceCharacterId, tokenId: row.sourceTokenId }))) return;
  if (hook.last && (row.remainingRounds ?? 0) > 1) return;
  const a = hook.action;
  if (hook.notOn) {
    const spared = await isOfType(campaignId, row, hook.notOn);
    if (spared) return;
    // Not known: nothing is rolled, and the DM alone is told what it would be.
    if (spared === null && 'damage' in a) {
      const what = isDice(a.damage) ? `${formulaValue(a.damage.count, character?.data)}d${a.damage.sides}` : String(formulaValue(a.damage, character?.data));
      return tell(io, campaignId, row, effect, `${effect.name}: its creature type is not known. Unless it is a ${hook.notOn.join(' or ')}, it takes ${what} ${a.type} damage: roll and apply it by hand.`, null);
    }
  }
  if ('prompt' in a) return tellIt(a.prompt);
  if ('end' in a) return endHook(io, campaignId, row, effect);
  if ('blink' in a) {
    // A row alone takes its creature away: nothing a stat block has by itself does.
    const stored = await prisma.activeEffect.findFirst({ where: { id: row.id, campaignId } });
    const text = stored && await blinkHook(io, stored, a.blink, () => rollOneDie(20));
    return text ? tellIt(text) : undefined;
  }
  if ('endApart' in a) return apartHook(io, campaignId, row, a.endApart, tellIt);
  if ('tempHp' in a) {
    // "Your spellcasting ability modifier": the source's sheet where there is one.
    const source = row.sourceCharacterId ? await prisma.character.findFirst({ where: { id: row.sourceCharacterId, campaignId }, select: { data: true } }) : null;
    const amount = tempHpValue(a.tempHp, source?.data ?? character?.data, rollOneDie);
    return amount > 0 ? giveTempHp(io, campaignId, row, effect, amount) : undefined;
  }
  // One asked only of who enters is not asked as a turn starts (auraSaveOnEntry).
  if ('auraSave' in a) return a.auraSave.on === 'enter' ? undefined : goOnWhileAsked(campaignId, row, 'aura.save', () => auraSaveHook(io, campaignId, row, effect, a.auraSave, character?.userId ?? null));
  if ('speed' in a) return speedHook(io, campaignId, row, effect, a.speed, tellIt);
  if ('save' in a) return goOnWhileAsked(campaignId, row, 'effects.save', () => saveHook(io, campaignId, row, effect, a, character?.data, tellIt));
  const healing = 'heal' in a;
  const amount = amountOf(healing ? a.heal : a.damage, character?.data);
  // A spell's or a magic item's damage is magical: a "nonmagical attacks" defense does not hold against it. A magic item's own effect is no weapon's hit (Fiendish Resilience).
  const magical = await sourceIsMagical(campaignId, effect.source);
  const traits = { magical, ...(effect.source.kind === 'spell' && { spell: true }), ...((effect.source.kind === 'area' || (effect.source.kind === 'item' && magical)) && { attack: false }) };
  // An aura's damage is its holder's: a kill is theirs, as a zone's is (services/areaZones.ts).
  const by = row.sourceCharacterId ?? await auraHolderCharacter(campaignId, effect);
  // With the campaign's `effectClock` on manual (the Table preset) the change is only said.
  const byHand = !healing && (await auraOnlySaid(campaignId, row, effect));
  // Read before it lands, dealt after it is told.
  const back = !healing && !byHand ? await sourceReflects(campaignId, row, effect) : null;
  let blow: BlowTaken | null = null;
  const strike = async () => { if (back && blow) await strikeBackAtSource(io, campaignId, back, blow, row.hidden); };
  const changed = !byHand && character?.gameSystem === 'FIFTH_EDITION' && row.targetCharacterId && (await clockWritesSheets(campaignId))
    // A damage hook's kill is its source's, where a character put the effect on (services/featureKill.ts).
    ? await changeCharacterHitPoints(io, campaignId, row.targetCharacterId, healing ? amount : -amount, healing ? undefined : { type: a.type, ...traits }, by, false,
      async (_tx, { taken, told, warded }) => { if (!healing) blow = { parts: [{ amount: taken, type: a.type }], taken: taken - warded, toldLess: told !== taken }; })
    : false;
  // A token without a sheet keeps its hit points on the token: healed there, by the same setting (handlers/damage.ts healToken).
  const tokenHealed = healing && !changed && !row.targetCharacterId && row.targetTokenId && (await clockWritesSheets(campaignId))
    ? await healToken(io, campaignId, row.targetTokenId, amount)
    : null;
  if (healing) return tellIt(changed && changed.dead ? DEAD_HEALS_NOTHING : changed || tokenHealed ? `heals ${amount}` : `heals ${amount} (apply it by hand)`);
  // A token without a sheet takes an aura's by the same setting, as it does a zone's; any other effect's is the DM's to apply.
  if (!byHand && !changed && !row.targetCharacterId && row.targetTokenId && auraHolderOf(effect) && (await clockWritesSheets(campaignId))) {
    const at = await mapOfToken(campaignId, row.targetTokenId);
    const hit = at && await damageToken(io, campaignId, { mapId: at.mapId, tokenId: row.targetTokenId, parts: [{ amount, type: a.type }], traits, attackerCharacterId: by });
    if (hit && !('error' in hit)) {
      blow = { parts: hit.defense.parts, taken: hit.amount };
      await tellIt(`takes ${hit.amount} ${a.type} damage${hit.applied && hit.defense.lines.length ? ` (${hit.defense.lines.join(', ')})` : ''}`);
      return strike();
    }
  }
  if (!changed && row.targetTokenId) return tellIt(`${await npcDamageText(campaignId, row.targetTokenId, amount, a.type, traits)} (apply it by hand)`);
  // A creature's defenses against the type change what it takes (utils/rules/effects/res.ts); the notice says so: "Resisted: fire ×½ (10 → 5)".
  const defense = changed && changed.defense?.applied && !changed.secret ? defenseLines([{ type: a.type, level: changed.defense.level, from: amount, amount: changed.taken }]) : [];
  const taken = changed && changed.defense?.applied ? changed.taken : amount;
  const verb = `takes ${taken} ${a.type} damage${defense.length ? ` (${defense.join(', ')})` : ''}`;
  // A creature without a sheet to change is the GM's to change by hand.
  await tellIt(changed ? verb : `${verb} (apply it by hand)`);
  await strike();
}

/** What the row's creature deals back to who put the effect on it, or holds its aura, both on one map, the one shown first; null for nothing. */
async function sourceReflects(campaignId: string, row: HookRow, effect: Effect): Promise<Reflecting | null> {
  const source = row.sourceTokenId ?? auraHolderOf(effect);
  if (!source && !row.sourceCharacterId) return null;
  const placed = await placedTokens(campaignId);
  for (const { token: holder, mapId } of placed.filter(({ token: t }) => (row.targetCharacterId ? t.characterId === row.targetCharacterId : t.id === row.targetTokenId))) {
    const attacker = placed.find((p) => p.mapId === mapId && (source ? p.token.id === source : p.token.characterId === row.sourceCharacterId))?.token;
    if (attacker) return reflectsOf(campaignId, { holder, attacker, mapId });
  }
  return null;
}

/** Whether the creature an effect is on is of one of these types; null where that is not known, as an NPC sheet names no type (services/areaTriggers.ts knownTypeOf). */
async function isOfType(campaignId: string, row: HookRow, types: readonly string[]): Promise<boolean | null> {
  if (row.targetCharacterId) {
    const sheet = await prisma.character.findFirst({ where: { id: row.targetCharacterId, campaignId }, select: { id: true, userId: true, npc: true, data: true } });
    const own = sheetCreatureType(sheet?.data) ?? (sheet && (await sheetReadByAll(campaignId, sheet)) ? 'humanoid' : null);
    return own === null ? null : types.includes(own);
  }
  const token = row.targetTokenId ? (await mapOfToken(campaignId, row.targetTokenId))?.token : null;
  const type = token ? creatureTypeOf(token) : null;
  return type === null ? null : types.includes(type);
}

/** The map of the campaign a token stands on, and the token. */
export async function mapOfToken(campaignId: string, tokenId: string): Promise<{ mapId: string; token: Token } | null> {
  for (const map of await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } })) {
    const token = readTokens(map.tokens).find((t) => t.id === tokenId);
    if (token) return { mapId: map.id, token };
  }
  return null;
}

/** The damage auras the SRD gives (Holy Nimbus), by their key and what they deal. */
const dealt = (key: string, grants: AuraGrants): string => JSON.stringify([key, grants.turns]);
const SRD_AURAS = new Set(Object.values(SRD_FEATURES).flatMap((f) => f.effects ?? []).flatMap((e) => e.modifiers.flatMap((m) => (m.kind === 'aura' && 'grants' in m ? [dealt(genericAuraKey(e.name), m.grants)] : []))));

/** Whether a creature is a player's: a token a player controls, or their character. */
async function playersOwn(campaignId: string, characterId: string | null | undefined, token: Token | null | undefined): Promise<boolean> {
  if (token?.controlledBy && (await prisma.campaignMembership.count({ where: { campaignId, userId: token.controlledBy, role: 'PLAYER' } })) > 0) return true;
  const id = characterId ?? token?.characterId;
  const sheet = id ? await prisma.character.findFirst({ where: { id, campaignId }, select: { id: true, userId: true, npc: true } }) : null;
  return !!sheet && (await characterSheets(campaignId, [sheet])).has(sheet.id);
}

/**
 * Whether an aura's damage is only to be said: with `effects` not on auto, a self-made aura of a player's creature on one that is
 * no player's. An SRD feature's aura and one the DM put on act by the clock's setting alone. The row's source id names holder and aura.
 */
async function auraOnlySaid(campaignId: string, row: HookRow, effect: Effect): Promise<boolean> {
  const holderId = auraHolderOf(effect);
  if (!holderId || (await campaignEffectsMode(campaignId)) === 'auto') return false;
  const holder = (await mapOfToken(campaignId, holderId))?.token;
  const target = row.targetTokenId ? (await mapOfToken(campaignId, row.targetTokenId))?.token : null;
  if (!holder || !(await playersOwn(campaignId, holder.characterId, holder)) || (await playersOwn(campaignId, row.targetCharacterId, target))) return false;
  const key = effect.source.id!.split(':').slice(3).join(':');
  const on = holder.characterId ? { targetCharacterId: holder.characterId } : { targetTokenId: holder.id };
  const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), ...on }, select: { effect: true, appliedById: true } });
  const dms = new Set((await prisma.campaignMembership.findMany({ where: { campaignId, role: 'GM' }, select: { userId: true } })).map((m) => m.userId));
  const character = holder.characterId ? await prisma.character.findFirst({ where: { id: holder.characterId, campaignId }, select: { gameSystem: true, data: true } }) : null;
  const data = character ? sheetAsRead(character.gameSystem, character.data) : undefined;
  const auras = (sheet: unknown, applied: typeof rows) => featureAuras(collectModifiers({ sheet, applied: applied.flatMap((r) => readEffects([r.effect]) ?? []) }), data).filter((a) => a.key === key);
  if (auras(undefined, rows.filter((r) => !!r.appliedById && dms.has(r.appliedById))).length > 0) return false;
  return !auras(data, rows).some((a) => a.grants && SRD_AURAS.has(dealt(key, a.grants)));
}

/** The character whose token holds the aura this effect comes from; null for a creature's, and for any other effect. */
async function auraHolderCharacter(campaignId: string, effect: Effect): Promise<string | null> {
  const holder = auraHolderOf(effect);
  return holder ? (await mapOfToken(campaignId, holder))?.token.characterId ?? null : null;
}

/**
 * A creature starts its turn in an aura that asks a save (Draconic Presence): on a failure it has the condition until the aura
 * ends, held by the same concentration; on a success it is safe from the feature for a day, a mark for the DM alone. Nothing for a
 * creature that has either already, or is immune. By `automation.effects`, as any hook's save; of a holder the players are not shown the
 * DM alone is told, and what goes on the creature is hidden.
 */
async function auraSaveHook(io: Server, campaignId: string, row: HookRow, effect: Effect, save: AuraSave, ownerId: string | null): Promise<void> {
  const holderId = auraHolderOf(effect);
  const at = holderId ? await mapOfToken(campaignId, holderId) : null;
  if (!at) return;
  const holder = await asHiddenOn(campaignId, at.mapId, at.token);
  const sheet = holder.characterId ? await prisma.character.findFirst({ where: { id: holder.characterId, campaignId }, select: { id: true, userId: true, npc: true, data: true } }) : null;
  const name = effect.name.replace(/\s*\([^)]*\)\s*$/, '').trim() || effect.name;
  const source = sheet ? { sourceCharacterId: sheet.id } : { sourceTokenId: holder.id };
  const target = row.targetCharacterId ? { targetCharacterId: row.targetCharacterId } : { targetTokenId: row.targetTokenId };
  const mark = saveAttackImmunity(name, { immuneRounds: save.immuneRounds } as FeatureSaveAttack);
  const held = (await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), ...target }, select: { effect: true, hidden: true, sourceCharacterId: true, sourceTokenId: true } })).flatMap((r) => (readEffects([r.effect]) ?? []).map((e) => ({ ...r, effect: e })));
  const ours = held.filter((h) => ('sourceCharacterId' in source ? h.sourceCharacterId === source.sourceCharacterId : h.sourceTokenId === source.sourceTokenId));
  if (ours.some((h) => h.effect.name === mark?.name || (h.effect.name === name && h.effect.modifiers.some((m) => m.kind === 'condition' && m.condition === save.gives)))) return;
  const token = row.targetTokenId ? (await mapOfToken(campaignId, row.targetTokenId))?.token : null;
  const own = row.targetCharacterId ? await prisma.character.findFirst({ where: { id: row.targetCharacterId, campaignId }, select: { data: true } }) : null;
  const from = knownTypeOf(holder, !!sheet && (await sheetReadByAll(campaignId, sheet)), sheet?.data);
  if (immuneConditions([save.gives], { sheet: own?.data, statBlock: token?.statBlock, applied: held, from }).length > 0) return;
  const hidden = row.hidden || holder.visible === false || holder.obscured === true;
  const numbers = await playersSeeNumbers(prisma, campaignId);
  const say = (text: string) => tell(io, campaignId, { ...row, hidden }, effect, `${name}: ${text}`, hidden ? null : ownerId, undefined, `${name}: ${numbers ? text : text.replace(`, DC ${save.dc}`, '')}`);
  const owed = `make a ${ABILITY_LABELS[save.ability]} saving throw, DC ${save.dc}, or be ${save.gives} until the aura ends`;
  const mode = await campaignEffectsMode(campaignId);
  if (mode === 'manual') return say(owed);
  const saved = await rollRowSave(io, campaignId, { ...row, hidden }, save.ability, name, save.dc, undefined, { askers: [holder.id], namedBy: holder.id, tags: saveTags({ effect: { modifiers: [{ kind: 'condition', condition: save.gives }] } }), ...(await hookReaders(campaignId, { ...row, hidden })), mayAsk: true });
  if (!saved || saved.passed === null) return say(`${owed} (roll it by hand)`);
  if (saved.passed) {
    if (mark) await markSafe(io, campaignId, target, source, mark);
    return say(`${ABILITY_LABELS[save.ability]} saving throw, DC ${save.dc}: a success`);
  }
  const gm = mode === 'auto' ? await gmRoller(campaignId) : null;
  const holds = (sheet?.data as { concentration?: { spell?: unknown } | null } | null)?.concentration?.spell === name;
  const put = gm && (await applyEffect(io, { campaignId, userId: gm.userId, role: 'GM' }, {
    targets: [row.targetCharacterId ? { characterId: row.targetCharacterId } : { tokenId: row.targetTokenId! }], ...source, ...(hidden && { hidden: true }),
    effect: { name, source: { kind: 'feature', name }, modifiers: [{ kind: 'condition', condition: save.gives }], tone: 'harmful', ...(holds ? { concentration: true } : { duration: { until: 'manual' } }) },
  })).ok;
  return say(`${ABILITY_LABELS[save.ability]} saving throw, DC ${save.dc}: a failure. It is ${save.gives} until the aura ends${put ? '' : ' (put it on by hand)'}`);
}

/** The save an aura asks of who enters it (AuraGrants `save.on`), if it asks one; `on`: undefined for one asked only as a turn starts. */
export const entrySave = (effect: Pick<Effect, 'hooks'>): AuraSave | undefined =>
  effect.hooks?.flatMap((h) => ('auraSave' in h.action && h.action.auraSave.on ? [h.action.auraSave] : []))[0];

/** A creature entered such an aura (services/areaZones.ts enterAuras): the same save as one asked at a turn's start. */
export async function auraSaveOnEntry(io: Server, campaignId: string, row: HookRow, effect: Effect, save: AuraSave): Promise<void> {
  const owner = row.targetCharacterId ? await prisma.character.findFirst({ where: { id: row.targetCharacterId, campaignId }, select: { userId: true } }) : null;
  await goOnWhileAsked(campaignId, row, 'aura.save', () => auraSaveHook(io, campaignId, row, effect, save, owner?.userId ?? null));
}

/** An aura's bonus to the speed of who starts its turn in it: an effect of its own to the end of that turn, wherever the creature goes; only said in `effects` manual. */
async function speedHook(io: Server, campaignId: string, row: HookRow, effect: Effect, feet: number, tellIt: (text: string) => Promise<void>): Promise<void> {
  const gm = (await campaignEffectsMode(campaignId)) === 'manual' ? null : await gmRoller(campaignId);
  const clock = row.targetTokenId ?? getCombatState(campaignId).combatants.find((c) => c.characterId === row.targetCharacterId)?.tokenId;
  const done = gm && await applyEffect(io, { campaignId, userId: gm.userId, role: 'GM' }, {
    targets: [row.targetCharacterId ? { characterId: row.targetCharacterId } : { tokenId: row.targetTokenId! }],
    // Named for what it is: whoever is not sent the aura's holder reads its source as unknown (services/effects.ts projectEffects).
    effect: {
      name: 'Speed bonus', source: { kind: 'feature', name: effect.source.name }, tone: 'beneficial', duration: { rounds: 1 },
      modifiers: [{ kind: 'bonus', target: 'speed.walk', amount: feet }], hooks: [{ at: 'turnEnd', of: 'target', action: { end: true } }],
    },
    ...(row.sourceTokenId && { sourceTokenId: row.sourceTokenId }), ...(clock && { clockTokenId: clock }),
  });
  if (!done?.ok) await tellIt(`${feet} feet more speed until the end of this turn (apply it by hand)`);
}

/**
 * An effect that ends with a creature's turn ("until the end of its next turn"; model.ts HookAction `end`): over once its
 * clock is in its last round. The clock counts as that creature's turn starts, so the turn the effect was put on in passes by.
 */
async function endHook(io: Server, campaignId: string, row: HookRow, effect: Effect): Promise<void> {
  if ((row.remainingRounds ?? 0) > 1) return;
  if (!(await clockWritesSheets(campaignId))) {
    if ((await prisma.activeEffect.updateMany({ where: { id: row.id, campaignId, remainingRounds: { gt: 0 } }, data: { remainingRounds: 0 } })).count === 0) return;
    await sendEffectsState(io, campaignId);
    return sayTimeOver(io, campaignId, [{ ...row, effect }]);
  }
  const ended: EndedRow[] = [];
  if ((await prisma.$transaction((tx) => endRows(tx, { id: row.id, campaignId, pending: false }, ended))) === 0) return;
  await sendEffectsState(io, campaignId);
  await clearEffectConditions(ended);
}

/**
 * An effect that ends once its creature and its source are too far apart, or out of each other's sight (model.ts HookAction
 * `endApart`): ended in `automation.effects` auto, else said, for the DM to end. Nothing where either has no token.
 */
async function apartHook(io: Server, campaignId: string, row: HookRow, { feet, outOfSight }: Apart, tellIt: (text: string) => Promise<void>): Promise<void> {
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true } });
  let [target, source, together] = [false, false, false];
  for (const { id } of maps) {
    const map = await mapTokens(campaignId, id);
    const of = (tokenId: string | null, characterId: string | null) => (map?.tokens ?? []).filter((t) => t.id === tokenId || (!!characterId && t.characterId === characterId));
    const [ours, theirs] = [of(row.targetTokenId, row.targetCharacterId), of(row.sourceTokenId, row.sourceCharacterId)];
    target ||= ours.length > 0;
    source ||= theirs.length > 0;
    for (const a of ours) for (const b of theirs) {
      together ||= (feet === undefined || tokenDistanceFt(a, b, map!) <= feet) && (!outOfSight || await inLineOfSight(campaignId, id, a.id, b.id));
    }
  }
  if (together || !target || !source) return;
  const why = [...(feet === undefined ? [] : [`more than ${feet} feet away`]), ...(outOfSight ? ['out of sight'] : [])].join(' or ');
  if ((await campaignEffectsMode(campaignId)) !== 'auto') return tellIt(`the turn ended ${why}: the DM may end it.`);
  const ended: EndedRow[] = [];
  if ((await prisma.$transaction((tx) => endRows(tx, { id: row.id, campaignId, pending: false }, ended))) === 0) return;
  await tellIt(`the turn ended ${why}. It ends.`);
  await sendEffectsState(io, campaignId);
  await clearEffectConditions(ended);
}

/** Whether a creature has 0 hit points: a character's sheet, else a token's own (one that keeps none is never at 0). */
async function atZeroHp(campaignId: string, who: { characterId: string | null; tokenId: string | null }): Promise<boolean> {
  if (who.characterId) {
    const c = await prisma.character.findFirst({ where: { id: who.characterId, campaignId }, select: { data: true, gameSystem: true } });
    // In a form its hit points are the ones in play (utils/characterHp.ts).
    const current = c ? currentHpInPlay((sheetAsRead(c.gameSystem, c.data) as { hp?: unknown } | null)?.hp) : null;
    return current !== null && current <= 0;
  }
  if (!who.tokenId) return false;
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } });
  const token = maps.flatMap((m) => readTokens(m.tokens)).find((t) => t.id === who.tokenId);
  return !!token?.hp && typeof token.hp.current === 'number' && token.hp.current <= 0;
}

type SaveAction = Extract<HookAction, { save: unknown }>;
type AuraSave = Extract<HookAction, { auraSave: unknown }>['auraSave'];

/** The DC of a save hook: a formula read off the target's sheet, as before, or the source's save DC for the effect's spell where its sheet, or a creature's stat block, gives one; null where nothing does. */
export async function saveDc(campaignId: string, row: Pick<HookRow, 'sourceCharacterId' | 'sourceTokenId'>, effect: Effect, dc: SaveAction['save']['dc'], targetSheet: unknown): Promise<number | null> {
  if (dc !== 'sourceSpellDC') return formulaValue(dc, targetSheet);
  const source = row.sourceCharacterId ? await prisma.character.findFirst({ where: { id: row.sourceCharacterId, campaignId }, select: { data: true, gameSystem: true } }) : null;
  if (!source && row.sourceTokenId && effect.source.kind === 'spell') return spellDcOf((await mapOfToken(campaignId, row.sourceTokenId))?.token.statBlock, effect.source.name);
  if (source?.gameSystem !== 'FIFTH_EDITION') return null;
  return fifthEditionSpellSaveDC(await castingSheet(campaignId, sheetAsRead(source.gameSystem, source.data), effect.source.kind === 'spell' ? effect.source : undefined));
}

/** What a save is rolled with: the bonus, the mode the conditions and effects give, and whose roll it is. */
interface SaveRoller {
  bonus: number; /** What the bonus and the dice are made of, as the server knows it: told through effects.ts termsReadBy alone. */ terms: RollTerm[]; /** Dice effects add or take off (Bless, Bane): "+1d4-1d4" or "". */ dice: string; mode: RollModeResult; characterName: string; tokenId?: string; mapId?: string;
  /** Of the bonus, what only the server can tell counts here: a shield on a save that is this creature's alone. */ plus?: D20Ruling['plus'];
  /** A character's: its reroll rules (Lucky) are its own, and the roll reads them by it. */ characterId?: string;
  /** The stat block traits among the mode's reasons (creatureTraits.ts), the token's own or its form's: names for the GMs alone. */ traits: string[];
  /** What the GMs are told where a trait hangs on a condition of its text's own (creatureTraits.ts traitNotes). */ asks?: Array<{ name: string; text: string }>;
  /** Of the dice, those against the creature a state names (tags `vsMarked`), for a d20 rolled at the table. */ foeDice?: string;
  /** An NPC sheet's: the roll names it and its save bonus, so it is the GM's alone. */ secret?: true;
  /**
   * A plain creature's (a stat block, no sheet): its roll tells its save bonus, so it is the GM's and its controller's
   * alone, as a combat event sends it (combatEventView.ts readsSave). `controlledBy` is the token's controller, if any.
   */
  statBlock?: { controlledBy: string | null; standIn?: string };
}

const abilityName = (ability: AbilityKey): FifthEditionAbilityName => ABILITY_LABELS[ability].toLowerCase() as FifthEditionAbilityName;

/** The table's effects in force on the row's target. `hiddenToo` false leaves out those only the GM knows of: their dice would stand in a roll the player reads. */
export async function effectsOn(campaignId: string, row: Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId'>, hiddenToo: boolean): Promise<Effect[]> {
  const target = row.targetCharacterId ? { targetCharacterId: row.targetCharacterId } : { targetTokenId: row.targetTokenId };
  return (await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), ...target, ...(!hiddenToo && { hidden: false }) }, select: { effect: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }))
    .flatMap((r) => readEffects([r.effect]) ?? []);
}

/** What a save is against, as the tags features wait on (Gnome Cunning, Dwarven Resilience, Fey Ancestry, Brave); a tag nothing speaks for stays open. */
export type SaveTags = Partial<Record<ContextTag, true>> & { /** With `vsMarked`: the ids of who asks (its token's, its character's), as only dice of a state that names that one count. */ foe?: readonly string[] };
/** The SRD's spells whose plants ask for a save (Land's Stride). */
const PLANT_SPELLS: ReadonlySet<string> = new Set(['entangle', 'wall of thorns']);
export function saveTags(from: { spell?: boolean; /** The spell's name, or that of its area. */ named?: string | null; magic?: boolean; trap?: boolean; damage?: ReadonlyArray<string | null | undefined>; effect?: Pick<Effect, 'modifiers'> }): SaveTags {
  const given = (from.effect?.modifiers ?? []).flatMap((m) => (m.kind === 'condition' ? [m.condition as string] : []));
  return {
    ...((from.spell || from.magic) && { vsMagic: true }), ...(from.spell && { vsSpell: true }), ...(from.trap && { vsTrap: true }),
    ...(PLANT_SPELLS.has((from.named ?? '').trim().toLowerCase()) && { vsPlants: true }),
    ...Object.fromEntries(DAMAGE_TYPES.flatMap((t) => (from.damage?.includes(t) ? [[`vsDamage:${t}`, true]] : []))),
    ...(given.includes('prone') && { vsProne: true }),
    ...((from.damage?.includes('poison') || given.includes('poisoned')) && { vsPoison: true }),
    ...Object.fromEntries(Object.entries(AURA_SAVE_CONDITIONS).flatMap(([condition, tag]) => (given.includes(condition) ? [[tag, true]] : []))),
  };
}

/** The auras on the row's creature that wait for a save against their holder's own spells and features (aura.ts `saveDisadvantage`): each holder's token id. */
export const holdersSavedAgainst = (effects: readonly Effect[]): string[] =>
  effects.flatMap((e) => (e.modifiers.some((m) => m.kind === 'roll' && m.on.kind === 'save' && m.when?.includes('vsAuraHolder')) ? auraHolderOf(e) ?? [] : []));

/** Who reads a roll, the GMs aside. */
export type RollReads = (userId: string, role: string) => boolean;

/** Whether anybody but the GMs reads a roll. */
export const anyReads = async (campaignId: string, reads: RollReads): Promise<boolean> =>
  (await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } })).some((m) => reads(m.userId, m.role));

/** Whether every member who reads a roll is sent the creature `tokenId`. One the GMs alone read names nobody to anyone. */
export async function readersSent(campaignId: string, tokenId: string, reads: RollReads): Promise<boolean> {
  const readers = (await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } })).filter((m) => reads(m.userId, m.role));
  const seen = await seenBy(campaignId, readers);
  return readers.every(({ userId }) => seen.get(userId)?.tokenIds.has(tokenId) === true);
}

const foeIds = (foe: Token): string[] => [foe.id, ...(foe.characterId ? [foe.characterId] : [])];

/**
 * A creature's `mods` as they count in a roll of its own against `foe`: what a state gives against that creature alone stays out where a
 * player who reads it is not sent that one, as the roll would tell which one it is. `kept` is what stays out.
 * shortcut: a second token of a named character counts as that one, also where its name is kept from the players; keep the two apart once a table hides one so.
 */
export async function againstSent(campaignId: string, foe: Token, mods: readonly SourcedModifier[], reads: RollReads): Promise<{ mods: SourcedModifier[]; kept: SourcedModifier[] }> {
  const all = againstFoe(mods, foeIds(foe));
  const open = againstFoe(mods, []);
  return all.length === open.length || (await readersSent(campaignId, foe.id, reads)) ? { mods: all, kept: [] } : { mods: open, kept: all.filter((m) => !open.includes(m)) };
}

/** The GMs are told of the dice against the creature a state names that stay out of a roll (`kept`): one line for attacks, saves and checks. */
export async function tellDiceKept(campaignId: string, kept: readonly SourcedModifier[], counts: (target: StatTarget) => boolean, roll: 'attack' | 'save' | 'check', token: Token, foe: Token): Promise<void> {
  for (const name of new Set(kept.flatMap(({ modifier: m, source }) => (m.kind === 'bonus' && m.dice && counts(m.target) && m.when?.includes('vsMarked') ? [source.name] : [])))) {
    await tellGms(campaignId, name, `${name}: ${tokenDisplayName(token)} adds dice to this ${roll}, which are left out: ${tokenDisplayName(foe)} is hidden from players who read it. Add them by hand.`, token.id);
  }
}

/** The GMs are told of the advantage or disadvantage against who asks a save, or whom a check is made against (`name` gives it), that stays out of it. */
export const tellModeKept = (campaignId: string, name: string, mode: 'advantage' | 'disadvantage', token: Token, roll: 'save' | 'check' = 'save'): Promise<void> =>
  tellGms(campaignId, name, `${name}: ${tokenDisplayName(token)} has ${mode} on this ${roll}, which is left out: ${roll === 'save' ? 'who asks it' : 'who it is made against'} is hidden from players who read it.`, token.id);

/** What counts against `foe` of all that `token` has, its sheet's and the table's: that players may know of, with `hiddenToo` all. */
async function modsAgainst(campaignId: string, token: Token, foe: Token, hiddenToo = false): Promise<SourcedModifier[]> {
  const row = { targetCharacterId: token.characterId ?? null, targetTokenId: token.id };
  const character = token.characterId ? await prisma.character.findFirst({ where: { id: token.characterId, campaignId }, select: { data: true, gameSystem: true } }) : null;
  const sheet = character ? sheetAsRead(character.gameSystem, character.data) : undefined;
  return againstFoe(collectModifiers({ sheet, applied: await effectsOn(campaignId, row, hiddenToo), mind: formOf(sheet)?.mind }), foeIds(foe));
}

/**
 * The tags of a save that one of `by` (token or character ids) asks through a spell or a feature of its own (a cast's:
 * services/combatEvents.ts casterTags): of a creature in its aura, and of one whose state names it. None where a player who
 * `reads` the save is not sent who asks: the roll would tell of it, and the GMs are told of what is left out.
 */
export async function askerTags(campaignId: string, row: Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId'>, by: ReadonlyArray<string | null | undefined>, reads: RollReads): Promise<SaveTags> {
  const held = await effectsOn(campaignId, row, true);
  const holders = holdersSavedAgainst(held);
  const named = new Set(held.flatMap((e) => e.markTargetId ?? []));
  if (holders.length === 0 && named.size === 0) return {};
  const tokens = (await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } })).flatMap((m) => readTokens(m.tokens));
  const asks = tokens.filter((t) => by.includes(t.id) || (!!t.characterId && by.includes(t.characterId)));
  const holder = asks.find((t) => holders.includes(t.id));
  const target = tokens.find((t) => (row.targetCharacterId ? t.characterId === row.targetCharacterId : t.id === row.targetTokenId));
  if (!target) return {};
  const foe = asks.find((t) => named.has(t.id) || (!!t.characterId && named.has(t.characterId)));
  const told = !!foe && (await readersSent(campaignId, foe.id, reads));
  if (foe && !told) await tellDiceKept(campaignId, await modsAgainst(campaignId, target, foe), (t) => t.startsWith('save.'), 'save', target, foe);
  const holderTold = !!holder && (await readersSent(campaignId, holder.id, reads));
  if (holder && !holderTold) await tellModeKept(campaignId, held.find((e) => holdersSavedAgainst([e]).includes(holder.id))!.name, 'disadvantage', target);
  return {
    ...(holderTold && { vsAuraHolder: true }),
    ...(told && { vsMarked: true, foe: foeIds(foe) }),
  };
}

/** Who reads a character's save that a hook, an aura or a ward asks, as a zone's (hitFollowUps.ts saveReaders): who is sent its token on the map shown; everybody where it has none there. */
export async function hookReaders(campaignId: string, row: Pick<HookRow, 'targetCharacterId' | 'targetTokenId' | 'hidden'>) {
  if (!row.targetCharacterId || row.hidden) return {};
  const shown = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMap: { select: { id: true, tokens: true } } } }))?.currentMap;
  const own = readTokens(shown?.tokens ?? []).filter((t) => t.characterId === row.targetCharacterId);
  const token = own.find((t) => t.id === row.targetTokenId) ?? own.find((t) => t.visible !== false) ?? own[0];
  return token ? saveReaders(campaignId, { secret: false }, await asHiddenOn(campaignId, shown!.id, token)) : {};
}

/** Who reads a check of `token` that goes to those who are sent it, a shape too, and to who rolls it (escape.ts rollCheck, turnEconomy.ts rollContest). */
export async function checkReads(campaignId: string, token: Token, roller: { userId: string }, dmOnly = false): Promise<RollReads> {
  const sight = dmOnly || token.visible === false ? null : await playersSeeing(campaignId, token.id);
  const sentTo = new Set([roller.userId, ...(sight?.full ?? []), ...(sight?.shape ?? [])]);
  return (userId) => sentTo.has(userId);
}

/**
 * The ids of `foe` for a check `token` makes against it (skillCheck), where a state of `token` names that creature and every player who
 * `reads` the check is sent it; else none, and with `tell` the GMs are told what stays out.
 */
export async function checkFoe(campaignId: string, token: Token, foe: Token, { ability, skill }: { ability: AbilityKey; skill?: string }, reads: () => Promise<RollReads>, hiddenToo: boolean, tell: boolean): Promise<string[]> {
  const marked = (await modsAgainst(campaignId, token, foe, hiddenToo)).filter(({ modifier: m }) => 'when' in m && (m.when as readonly string[] | undefined)?.includes('vsMarked'));
  if (marked.length === 0) return [];
  if (await readersSent(campaignId, foe.id, await reads())) return foeIds(foe);
  if (tell) {
    await tellDiceKept(campaignId, marked, (t) => t === 'check.all' || t === `check.${ability}` || t === `skill.${skill}`, 'check', token, foe);
    for (const r of rollReasons({ kind: 'check', ability, ...(skill && { skill }) }, marked, { vsMarked: true })) {
      if (!r.conditional && (r.effect === 'adv' || r.effect === 'dis')) await tellModeKept(campaignId, r.label, r.effect === 'adv' ? 'advantage' : 'disadvantage', token, 'check');
    }
  }
  return [];
}

/** Whether an effect on the row's creature gives it half cover (`cover`), as players may read it: not one the DM alone knows of, nor an aura whose holder they are not sent. `reads`: who reads the save it goes into; without, an Armor Class, which every player reads where the campaign shows target numbers, else its own players work it out. The GMs are told of cover that stays out. */
export async function coverGiven(campaignId: string, row: Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId'>, token: Token, reads?: RollReads): Promise<boolean> {
  const sent = async (holder: string) => (reads || (await playersSeeNumbers(prisma, campaignId)) ? readersSent(campaignId, holder, reads ?? (() => true)) : sentToItsPlayers(campaignId, token, holder));
  const kept = new Set<string>();
  for (const effect of await effectsOn(campaignId, row, false)) {
    if (!effect.modifiers.some((m) => m.kind === 'cover')) continue;
    const holder = auraHolderOf(effect);
    if (!holder || holder === token.id || (await sent(holder))) return true;
    kept.add(effect.name);
  }
  for (const name of kept) {
    await tellGms(campaignId, name, `${name}: ${tokenDisplayName(token)} has half cover from it, which is left out of ${reads ? 'this save' : 'its Armor Class against this attack'}: who gives it is hidden from players who would read it. Add ${formatModifier(COVER_BONUS.half)} by hand.`, token.id);
  }
  return false;
}

/**
 * The row's target as it rolls a save: a 5E character from its sheet, a token
 * from its stat block, each with the table's effects on it counted. Null where
 * neither gives a bonus (the GM rolls it by hand).
 *
 * A character in a form (services/transform.ts) saves with the form's bonus
 * (rules/transform.ts formView: the form's scores, the character's own save
 * proficiencies kept where the rule keeps its mind, the higher bonus counting)
 * plus the table's effects on it and what of the sheet still counts
 * (evaluate.ts collectModifiers `mind`: its own active effects; in a Wild Shape its
 * features, never its items), for the bonus, the advantage and the rolled
 * bonuses alike. Its conditions stay the sheet's. A form whose creature is gone
 * from the library is the GM's to roll.
 */
export async function saveRoller(campaignId: string, row: Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId'>, ability: AbilityKey, more: RollModeReason[] = [], hiddenToo = true, tags: SaveTags = {}): Promise<SaveRoller | null> {
  const live = await effectsOn(campaignId, row, hiddenToo);
  const sel = { kind: 'save' as const, ability };
  if (row.targetCharacterId) {
    const character = await prisma.character.findFirst({ where: { id: row.targetCharacterId, campaignId }, select: { id: true, userId: true, name: true, data: true, gameSystem: true } });
    if (character?.gameSystem !== 'FIFTH_EDITION') return null;
    // As for a token below: what only the GM knows of stays out of a save a player reads.
    const read = sheetAsRead(character.gameSystem, character.data);
    const sheet = (hiddenToo ? read : sheetWithoutHiddenConditions(read)) as { conditions?: unknown; exhaustionLevel?: unknown; inventory?: unknown; currency?: unknown; stats?: { strength?: { score?: unknown } } } | null;
    const inForm = formOf(sheet);
    const all = collectModifiers({ sheet, applied: live, mind: inForm?.mind });
    const mods = tags.vsMarked ? againstFoe(all, tags.foe ?? []) : all;
    // A heavy load under the campaign's encumbrance variant (utils/rules/tableRules.ts): disadvantage on Strength, Dexterity and Constitution saves.
    const table = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rules: true, trackEncumbrance: true } });
    const strength = sheet?.stats?.strength?.score;
    const given = [...sheetRollReasons(sheet, sel, mods, tags), ...more];
    // The form's own traits count, as its Evasion does (services/combatEvents.ts evadesSave).
    const worn = inForm ? await formCreatureOf(sheet) : null;
    const byTrait = worn ? traitReasons(worn.statBlock, worn.name, sel, tags, given) : [];
    const mode = rollModeFor({
      kind: 'save', ability: abilityName(ability), conditions: Array.isArray(sheet?.conditions) ? sheet.conditions : [], exhaustion: sheet?.exhaustionLevel, exhaustionRule: exhaustionRuleOf(table?.rules),
      // In a form (Wild Shape, Polymorph) the gear merges or falls: no load.
      heavyLoad: !inForm && heavyLoad(tableRulesOf(table?.rules), table?.trackEncumbrance !== false, sheet?.inventory, typeof strength === 'number' ? sheetAbilityScore(sheet, 'strength', strength) : 0, sheet?.currency),
      extra: [...given, ...byTrait],
    });
    const diceTerms = effectDiceTerms([`save.${ability}`, 'save.all'], mods, sheet, tags.vsMarked);
    const form = inForm ? await formViewOf(sheet) : null;
    if (inForm && !form) return null;
    const worked = form ? npcStatValue({ savingThrows: { [ability]: form.saves[ability].bonus } }, `save.${ability}`, mods)! : fifthEditionSaveBreakdown(sheet, abilityName(ability), mods);
    const helpless = (Array.isArray(sheet?.conditions) ? sheet.conditions : []).some((c) => typeof c === 'string' && INCAPACITATED.includes(c.trim().toLowerCase()))
      || mods.some(({ modifier: m }) => m.kind === 'condition' && INCAPACITATED.includes(m.condition));
    const shielding = ability === 'dex' && tags.onlyTarget && !inForm && !helpless ? mods.find(({ modifier: m }) => m.kind === 'shieldSave') : undefined;
    const shield = shielding ? fifthEditionShieldBonus(sheet) : 0;
    const plus = shield ? { label: shielding!.source.name, amount: shield } : undefined;
    return {
      bonus: ('value' in worked ? worked.value : worked.total) + shield, terms: [...worked.terms, ...(plus ? [{ ...plus, kind: 'ac' as const }] : []), ...diceTerms], dice: rollDiceExpression(diceTerms), mode, traits: byTrait.map((r) => r.label), characterName: character.name, characterId: character.id, ...(plus && { plus }),
      ...(tags.vsMarked && { foeDice: rollDiceExpression(effectDiceTerms([`save.${ability}`, 'save.all'], mods.filter(({ modifier: m }) => m.kind === 'bonus' && m.when?.includes('vsMarked')), sheet, true)) }),
      ...(!(await sheetReadByAll(campaignId, character)) && { secret: true as const }),
    };
  }
  if (!row.targetTokenId) return null;
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
  for (const map of maps) {
    const token = readTokens(map.tokens).find((t) => t.id === row.targetTokenId);
    if (!token) continue;
    // An object with a substance: no roll either way (utils/rules/worldRules.ts). A success here means unaffected.
    if (objectOf(token)) {
      const fails = objectFailsSave(ability);
      return {
        traits: [], bonus: 0, terms: [], dice: '', characterName: token.name ?? 'Object', tokenId: token.id, mapId: map.id, statBlock: { controlledBy: null },
        mode: { mode: 'normal', modifier: 0, autoFail: fails, autoSuccess: !fails, reasons: [{ label: 'Object', effect: fails ? 'fail' : 'success' }] },
      };
    }
    // Conditions only the GM knows of stay out of a save a player reads, as skillCheck keeps them out of a check.
    const kept = new Set(hiddenToo ? [] : (token.hiddenConditions ?? []).map((c) => c.trim().toLowerCase()));
    const conditions = (Array.isArray(token.conditions) ? token.conditions : []).filter((c) => typeof c !== 'string' || !kept.has(c.trim().toLowerCase()));
    // The states an effect puts it in end with some of its conditions (Dodge: grappled, stunned).
    const all = collectModifiers({ sheet: { conditions }, applied: live });
    const mods = tags.vsMarked ? againstFoe(all, tags.foe ?? []) : all;
    const value = npcStatValue(token.statBlock, `save.${ability}`, mods);
    if (!value) return null;
    const given = [...rollReasons(sel, mods, tags), ...more];
    const byTrait = [...traitReasons(token.statBlock, token.name ?? '', sel, tags, given), ...formSaveReasons(formOfToken(token), ability)];
    const mode = rollModeFor({ kind: 'save', ability: abilityName(ability), conditions, extra: [...given, ...byTrait] });
    const diceTerms = effectDiceTerms([`save.${ability}`, 'save.all'], mods, undefined, tags.vsMarked);
    const asks = traitNotes(token.statBlock, token.name ?? '', sel, tags).map(({ name, text }) => ({ name, text: traitNoteText(name, tokenDisplayName(token), 'save', text) }));
    return {
      ...(asks.length > 0 && { asks }),
      traits: byTrait.map((r) => r.label), bonus: value.value, terms: [...value.terms, ...diceTerms], dice: rollDiceExpression(diceTerms), mode, characterName: token.name ?? 'Creature', tokenId: token.id, mapId: map.id,
      statBlock: { controlledBy: typeof token.controlledBy === 'string' ? token.controlledBy : null, standIn: tokenPlayers(token)[1] },
    };
  }
  return null;
}

/**
 * A 5E character's death save: the bonuses to every saving throw, its sheet's and the table's effects' (Aura of Protection),
 * no ability's; where `conditionsOnRolls` is auto, with the advantage (Beacon of Hope) or disadvantage (exhaustion 3) that applies.
 */
export async function deathSaveRoller(campaignId: string, character: { id: string; data: unknown }, hiddenToo: boolean): Promise<{ bonus: number; expression: string; terms: RollTerm[] }> {
  const [applied, table] = await Promise.all([
    effectsOn(campaignId, { targetCharacterId: character.id, targetTokenId: null }, hiddenToo),
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true, rules: true } }),
  ]);
  const sheet = (hiddenToo ? character.data : sheetWithoutHiddenConditions(character.data)) as { conditions?: string[]; exhaustionLevel?: unknown };
  const mods = collectModifiers({ sheet, applied });
  const ruled = conditionsOnRollsMode(table?.automation) !== 'auto' ? null : rollModeFor({
    kind: 'save', conditions: Array.isArray(sheet.conditions) ? sheet.conditions : [], exhaustion: sheet.exhaustionLevel, exhaustionRule: exhaustionRuleOf(table?.rules),
    // A death save is a saving throw tied to no ability.
    extra: [...sheetRollReasons(sheet, { kind: 'death' }, mods), ...sheetRollReasons(sheet, { kind: 'save' }, mods)],
  });
  const bonus = deathSaveBonus(sheet, mods) + (ruled?.modifier ?? 0);
  const d20 = ruled?.mode === 'advantage' ? '2d20kh1' : ruled?.mode === 'disadvantage' ? '2d20kl1' : '1d20';
  const dice = effectDiceTerms(['save.all'], mods, sheet);
  return { bonus, expression: `${d20}${rollDiceExpression(dice)}${bonus ? formatModifier(bonus) : ''}`, terms: [...statTerms(['save.all'], mods, sheet), ...ruledTerms(ruled), ...dice] };
}

/**
 * A skill check a player sends as a d20 with its bonus (a contest, services/turnEconomy.ts), as the table's rules roll it: the
 * dice effects add, and where `conditionsOnRolls` is auto the advantage or disadvantage of conditions, effects, exhaustion
 * and load, together with the mode the player picked. Everybody at the table reads the roll, so effects and conditions only the GM knows of do not count,
 * unless `hiddenToo`: a roll the GMs alone read. `floor` is the least its d20 counts as (Reliable Talent), for rollForMember.
 * `more`: reasons only the caller knows of (the light on what is looked at), weighed with the others; `ruled` is what came of them all, absent where nothing counts.
 * `rolling` false: only asked what would count (d20Ruling), nothing is told to anyone.
 * `foe`: the ids of the creature the check is made against, where the roller may know it: what a state gives against that one counts.
 */
export async function skillCheck(campaignId: string, token: Pick<Token, 'id' | 'characterId' | 'conditions' | 'hiddenConditions'>, skill: string, ability: AbilityKey, expression: string, hiddenToo = false, more: readonly RollModeReason[] = [], rolling = true, foe: readonly string[] = []): Promise<{ expression: string; floor?: D20Floor; ruled?: RollModeResult; /** What this adds to `expression` (see SaveRoller.terms). */ terms?: RollTerm[] }> {
  const [, picked, bonus] = /^\s*(1d20|2d20k[hl]1)(.*)$/i.exec(expression) ?? [];
  if (!picked) return { expression };
  const character = token.characterId ? await prisma.character.findFirst({ where: { id: token.characterId, campaignId, gameSystem: 'FIFTH_EDITION' }, select: { data: true } }) : null;
  const sheet = (hiddenToo ? character?.data : sheetWithoutHiddenConditions(character?.data)) as { conditions?: unknown; exhaustionLevel?: unknown; inventory?: unknown; currency?: unknown; stats?: { strength?: { score?: unknown } } } | undefined;
  const [applied, table] = await Promise.all([
    effectsOn(campaignId, { targetCharacterId: token.characterId ?? null, targetTokenId: token.id }, hiddenToo),
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true, rules: true, trackEncumbrance: true } }),
  ]);
  const inForm = sheet && formOf(sheet);
  const all = collectModifiers({ sheet, applied, mind: inForm?.mind });
  const mods = foe.length ? againstFoe(all, foe) : all;
  const diceTerms = effectDiceTerms([`skill.${skill}` as StatTarget, `check.${ability}`, 'check.all'], mods, sheet, foe.length > 0);
  const dice = rollDiceExpression(diceTerms);
  const reasons = sheetRollReasons(sheet, { kind: 'check', ability, skill }, mods, foe.length ? { vsMarked: true } : {});
  const floor = reasons.filter((r) => r.effect === 'min' && !r.conditional).map((r) => ({ value: r.amount!, reason: r.label })).sort((a, b) => b.value - a.value)[0];
  if (conditionsOnRollsMode(table?.automation) !== 'auto') return { expression: `${picked}${dice}${bonus}`, floor, terms: diceTerms };
  const kept = new Set(hiddenToo ? [] : (token.hiddenConditions ?? []).map((c) => c.trim().toLowerCase()));
  const conditions = sheet ? sheet.conditions : (token.conditions ?? []).filter((c) => typeof c !== 'string' || !kept.has(c.trim().toLowerCase()));
  const strength = sheet?.stats?.strength?.score;
  const held = (Array.isArray(conditions) ? conditions : []).filter((c): c is string => typeof c === 'string');
  const afraid = (c: string) => c.trim().toLowerCase() === 'frightened';
  // Frightened counts while its source is in sight; one out of sight gives no reason, one not known the conditional one.
  const fear = held.some(afraid) ? await fearInSight(campaignId, token, hiddenToo, rolling) : null;
  const ruled = rollModeInSituation({
    kind: 'check', ability: abilityName(ability), conditions: fear === false ? held.filter((c) => !afraid(c)) : held, exhaustion: sheet?.exhaustionLevel, exhaustionRule: exhaustionRuleOf(table?.rules),
    chosenMode: /kh/i.test(picked) ? 'advantage' : /kl/i.test(picked) ? 'disadvantage' : 'normal',
    heavyLoad: !!sheet && !inForm && heavyLoad(tableRulesOf(table?.rules), table?.trackEncumbrance !== false, sheet.inventory, typeof strength === 'number' ? sheetAbilityScore(sheet, 'strength', strength) : 0, sheet?.currency),
    extra: [...reasons, ...more],
  }, { fearSourceInSight: fear === true });
  const { mode, modifier } = ruled;
  return { expression: `${mode === 'advantage' ? '2d20kh1' : mode === 'disadvantage' ? '2d20kl1' : '1d20'}${dice}${bonus}${modifier ? formatModifier(modifier) : ''}`, floor, ruled, terms: [...ruledTerms(ruled), ...diceTerms] };
}

/** What changes a d20 its roller throws by hand: kept high or low, and a flat number. No reason: one could tell of something hidden. `plus`: a bonus of the roller's own feature, which the sheet alone cannot tell counts, with its name. */
export interface D20Ruling { mode?: 'advantage' | 'disadvantage'; modifier?: number; plus?: { label: string; amount: number } }
/** Absent for a plain d20. */
export const d20Ruling = (ruled?: Pick<RollModeResult, 'mode' | 'modifier'>): D20Ruling | undefined =>
  (ruled && (ruled.mode !== 'normal' || ruled.modifier)
    ? { ...(ruled.mode !== 'normal' && { mode: ruled.mode }), ...(ruled.modifier && { modifier: ruled.modifier }) }
    : undefined);

/**
 * Of `abilities`, the one the row's target saves best with, for a save the server rolls where the target may choose
 * (services/combatEvents.ts): one it passes on its own first, then the highest bonus weighed with its roll mode (advantage
 * or disadvantage, `disadvantage` named by Heightened Spell included, about 3.3 either way), then one with no bonus (the GM's
 * call), one it fails on its own last; the first listed where they tie. `hiddenToo` false, for a save a player reads: effects only
 * the GM knows of do not count, as the pick would tell of them.
 */
export async function bestSaveAbility(campaignId: string, row: Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId'>, abilities: readonly AbilityKey[], disadvantage?: string, tags?: SaveTags, hiddenToo = true): Promise<AbilityKey> {
  let best = abilities[0];
  let score = -Infinity;
  for (const ability of abilities) {
    const r = await saveRoller(campaignId, row, ability, disadvantage ? [{ label: disadvantage, effect: 'dis' }] : [], hiddenToo, tags);
    // Advantage or disadvantage is worth about 3.3 on a d20 (the mean of the better of two rolls over one).
    const s = !r ? Number.MIN_SAFE_INTEGER : r.mode.autoSuccess ? Infinity : r.mode.autoFail ? -Infinity : r.bonus + r.mode.modifier + (r.mode.mode === 'advantage' ? 3.3 : r.mode.mode === 'disadvantage' ? -3.3 : 0);
    if (s > score) [best, score] = [ability, s];
  }
  return best;
}

/** The player member who controls a token, as the roller of its save; null for none, the GM, or a spectator. */
export async function playerController(campaignId: string, userId: string | null): Promise<DiceRoller | null> {
  if (!userId) return null;
  const member = await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId, campaignId } }, select: { role: true } });
  return member?.role === 'PLAYER' ? { campaignId, userId, role: 'PLAYER' } : null;
}

/**
 * Roll a save for the row's target as a turn hook's save is rolled: from its
 * sheet or stat block, its conditions and effects counted, posted as the
 * current GM's roll (secret for a hidden row, an NPC sheet, and a plain creature: see below). `passed` is null where no
 * DC is known; the whole is null where it is the GM's to roll by hand.
 */
export async function rollRowSave(
  io: Server, campaignId: string, row: Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId' | 'hidden'>, ability: AbilityKey, effectName: string, dc: number | null, cover?: { label: string; amount: number },
  /**
   * A combat event's save (services/combatEvents.ts): `roller` rolls it in place of the current GM (the
   * creature's player), `face` is a d20 they rolled at the table (the bonus is added here), `typed` the whole total they rolled there, `combat` stores it
   * with its event and sends it as that says, and `disadvantage` names what gives this save disadvantage (Heightened
   * Spell), weighed with the creature's own advantage and disadvantage. `keptTo`: a zone's save of a creature some player
   * is not sent (areaZones.ts zoneDamage): secret, made as this player's, or the GM's alone where null. `audience`: the
   * players sent that creature, who read a save that would be public without `keptTo` (a character's own sheet, as its
   * player rolls it) as they read the zone's damage; a plain creature's or an NPC sheet's save stays the GM's.
   * `tags`: what the save is against (saveTags). `askers`: who asks it (askerTags), `namedBy`: the creature its effect's name tells of, `coverOn`: the
   * creature where an effect may give it half cover (coverGiven); each counted or named only where every player who reads the save is sent the one it tells of.
   */
  asked?: { roller?: DiceRoller; face?: number; typed?: TypedRoll; combat?: CombatRoll; disadvantage?: string; /** What gives this save advantage (Turn Resistance); never named in the roll. */ advantage?: string; keptTo?: DiceRoller | null; audience?: RollAudience; /** Who reads the creature's name on a save everybody is sent (forcedMove.ts sightNamed). */ namedTo?: NamedTo; tags?: SaveTags; askers?: ReadonlyArray<string | null | undefined>; namedBy?: string; coverOn?: Token; /** Its player is asked for it where they throw the dice by hand (services/realDice.ts), and this waits for their answer, which may take minutes: only for a caller nobody waits for (goOnWhileAsked). `eventId`: the combat event that waits, whose DM may go on without the answer. */ mayAsk?: true | { eventId: string } },
): Promise<{ total: number | null; passed: boolean | null; named: string[]; /** It was asked, and the DM ended that without an answer: theirs to judge. */ leftToDm?: true; rollId?: string; face?: number | null; /** Whether the roll was posted secret; absent where none was rolled (a condition decided). */ secret?: boolean; /** The stat block traits its mode counted (SaveRoller): for the GMs alone. */ traits?: string[]; /** Those whose advantage was not rolled: the d20 was made at the table (`face`). For the GMs alone. */ traitsNotRolled?: string[] } | null> {
  const given = { effectName, cover };
  let tags = asked?.tags;
  let hinder = asked?.disadvantage;
  const rollerWith = (hiddenToo: boolean) => saveRoller(campaignId, row, ability, [...(hinder ? [{ label: hinder, effect: 'dis' as const }] : []), ...(asked?.advantage ? [{ label: asked.advantage, effect: 'adv' as const }] : [])], hiddenToo, tags);
  let roller = await rollerWith(true);
  if (!roller) return null;
  // A plain creature's save outside a combat event (a trigger's, a zone's, a turn hook's) is a secret roll, made as its
  // controlling player's where a player controls it: the GMs get it (dice.rolled.secret), that player too, live and in
  // the dice history (logVisibility.ts rollsVisibleTo), and no one else. A hidden row (a hidden trigger's, a hidden
  // effect's) stays the GMs' alone: never made as a player's. A combat event sends its rolls itself.
  const keptToController = (!!roller.statBlock || asked?.keptTo !== undefined) && !asked?.combat;
  const controller = keptToController && !asked?.roller && !row.hidden && !roller.secret
    ? asked?.keptTo !== undefined ? asked.keptTo : await playerController(campaignId, roller.statBlock!.controlledBy)
    : null;
  const secret = row.hidden || roller.secret === true || keptToController;
  const by = asked?.roller ?? controller ?? await gmRoller(campaignId);
  if (!by) return null;
  // Kept to the player it is made as, it reaches the one who stands in for them too.
  const standIn = controller && (roller.statBlock ? roller.statBlock.standIn : standInOf(row.targetCharacterId)?.userId);
  const kept = !roller.statBlock && !roller.secret && !row.hidden ? asked?.audience : undefined;
  const audience = standIn ? { sentTo: [...new Set([...kept?.sentTo ?? [], standIn])], shapeOnly: (kept?.shapeOnly ?? []).filter((id) => id !== standIn) } : kept;
  // A save a player reads leaves GM-only effects out whole; one the GMs alone read (a creature's, a GM's secret event's) counts them.
  const read = by.role !== 'GM' || !!audience?.sentTo.length
    || (asked?.combat ? await anyReads(campaignId, asked.combat.audience) : !secret);
  const sentTo = new Set([by.userId, ...(audience?.sentTo ?? [])]);
  const reads: RollReads = asked?.combat ? asked.combat.audience : secret ? (userId) => sentTo.has(userId) : () => true;
  const against = asked?.askers ? await askerTags(campaignId, row, asked.askers, reads) : {};
  tags = { ...tags, ...against };
  if (asked?.askers && tags.vsSpell) hinder ??= await askerHinders(campaignId, row, asked.askers, reads, read);
  // The roller stands as it is where the GMs alone read the save and nothing counts against who asks it: each one reads the map again.
  if (read || hinder || Object.keys(against).length > 0) roller = await rollerWith(!read) ?? roller;
  if (asked?.namedBy && !(await readersSent(campaignId, asked.namedBy, reads))) effectName = 'Save';
  if (!cover && asked?.coverOn && (await coverGiven(campaignId, row, asked.coverOn, reads))) cover = { label: coverLabel('half', 'Dex save'), amount: COVER_BONUS.half };
  const named = roller.mode.reasons.filter((r) => !r.conditional && (r.effect === 'fail' || r.effect === 'success')).map((r) => r.label);
  if (roller.mode.autoFail) return { total: null, passed: false, named: roller.mode.reasons.filter((r) => !r.conditional && r.effect === 'fail').map((r) => r.label) };
  if (roller.mode.autoSuccess) return { total: null, passed: true, named };
  for (const { name, text } of roller.asks ?? []) await tellGms(campaignId, name, text, roller.tokenId);
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { playersSeeTargetNumbers: true } });
  if (!campaign) return null;
  if (asked?.mayAsk && !asked.combat && !asked.roller && !asked.typed && asked.face === undefined && asked.keptTo !== null && !row.hidden && !roller.secret && (await throwsRealDice(campaignId, row))) {
    const { mayAsk: _asked, ...plain } = asked;
    const ruled = d20Ruling({ mode: roller.mode.mode, modifier: roller.mode.modifier + (cover?.amount ?? 0) });
    // Rolled anew with the answer: what counts on the save may have changed since.
    return await askRoll(io, campaignId, {
      characterId: row.targetCharacterId, tokenId: row.targetTokenId, name: roller.characterName, check: { kind: 'save', ability }, label: `${ABILITY_LABELS[ability]} Save (${effectName})`, dc, showDc: campaign.playersSeeTargetNumbers, ...(asked.mayAsk !== true && { eventId: asked.mayAsk.eventId }),
      ...((ruled || roller.plus) && { d20: { ...ruled, ...(roller.plus && { plus: roller.plus }) } }),
    }, (by, answer) => rollRowSave(io, campaignId, row, ability, given.effectName, dc, given.cover, { ...plain, ...(by.role === 'PLAYER' && { roller: { campaignId, userId: by.userId, role: 'PLAYER' } }), ...answer })) ?? { total: null, passed: null, named: [], leftToDm: true };
  }
  const { typed } = asked ?? {};
  const atTable = asked?.face !== undefined || typed !== undefined;
  // A d20 rolled at the table is the kept one already: advantage and disadvantage were the player's to roll.
  const d20 = atTable ? '1d20' : roller.mode.mode === 'advantage' ? '2d20kh1' : roller.mode.mode === 'disadvantage' ? '2d20kl1' : '1d20';
  // A trait is named only where the roll reaches the GMs alone: a stat block is never sent to a player, nor its controller.
  const byTrait = secret && by.role === 'GM' && !audience && !asked?.combat && roller.traits.length > 0 ? `: ${roller.traits.join(', ')}` : '';
  // The DC is named in the label only where the roll reaches the GMs alone, or the campaign shows players the target
  // numbers (playersSeeTargetNumbers): the label goes to every member the roll goes to.
  const dcText = dc === null ? 'the spell save DC' : (secret && by.role === 'GM' && !audience) || campaign.playersSeeTargetNumbers ? `DC ${dc}` : 'the save DC';
  // Its reroll rules, where `by` may use them: a roll for another player's character is made plainly, never refused. A d20 rolled at the table stands.
  const ownRules = roller.characterId !== undefined && !atTable && !(await spendRefusal(by, roller.characterId, 'reroll rules'));
  // A character's public save (a running effect's, an affliction's) names it to nobody its token keeps its name from; a combat event says so itself.
  const namedTo = asked?.namedTo ?? (row.targetCharacterId && !secret && !asked?.combat ? await sheetNamedTo(campaignId, row.targetCharacterId) : undefined);
  const rolled = await rollForMember(io, by, {
    // Cover from an area's origin adds to the save (areaZones.ts coverFromArea), named in the purpose.
    expression: typed ? typedExpression(typed) : `${d20}${roller.dice}${formatModifier(roller.bonus + roller.mode.modifier + (cover?.amount ?? 0))}`,
    terms: await termsReadBy(campaignId, by, row, [...roller.terms, ...ruledTerms(roller.mode), ...(cover ? [{ ...cover, kind: 'ac' as const }] : [])]),
    characterName: roller.characterName,
    purpose: `${ABILITY_LABELS[ability]} Save (${effectName})${cover ? ` (${cover.label})` : ''}${roller.mode.mode === 'advantage' ? ` (Advantage${byTrait})` : roller.mode.mode === 'disadvantage' ? ' (Disadvantage)' : ''}${typed ? typedWords(typed) : ''}`,
    kind: 'save',
    label: `${effectName} · ${dcText}`,
    ...(roller.tokenId && { tokenId: roller.tokenId, mapId: roller.mapId }),
    ...(ownRules && { characterId: roller.characterId }),
    // A hidden effect is never named to the table; a hidden token's roll is secret on its own (services/dice.ts).
    ...(secret && { secret: true }),
  }, undefined, asked?.face !== undefined ? firstDieIs(asked.face) : undefined, asked?.combat, audience, undefined, namedTo);
  if (!rolled.ok) return null;
  return { total: rolled.roll.result, passed: dc === null ? null : rolled.roll.result >= dc, named, rollId: rolled.roll.id, face: typed ? typed.natural ?? null : keptD20(rolled.roll.breakdown), secret: rolled.roll.secret, ...(!atTable ? { traits: roller.traits } : { traitsNotRolled: roller.traits }) };
}

/**
 * A saving throw hook, as the head of this file says: said in `manual`,
 * rolled in `auto` and `suggest`, and a success that ends the effect ends it
 * in `auto` alone. The owner is told the DC only where players are shown the
 * target numbers.
 */
async function saveHook(io: Server, campaignId: string, row: HookRow, effect: Effect, a: SaveAction, targetSheet: unknown, tellBoth: (text: string, ownerText?: string) => Promise<void>): Promise<void> {
  const label = ABILITY_LABELS[a.save.ability];
  const dc = await saveDc(campaignId, row, effect, a.save.dc, targetSheet);
  const dcText = dc === null ? 'the spell save DC' : `DC ${dc}`;
  const numbers = dc === null || await playersSeeNumbers(prisma, campaignId);
  // Every text below names the DC first of all, so the first match is it.
  const tellIt = (text: string) => tellBoth(text, numbers ? text : text.replace(`, ${dcText}`, ''));
  const owed = `make a ${label} saving throw, ${dcText}.${a.tally ? ` ${a.tally} successes end it, ${a.tally} failures end the saves.` : a.onSuccess === 'end' ? ' A success ends it.' : ''}`;
  const mode = await campaignEffectsMode(campaignId);
  if (mode === 'manual') return tellIt(owed);
  const saved = await rollRowSave(io, campaignId, row, a.save.ability, effect.name, dc, undefined, {
    askers: [row.sourceTokenId, row.sourceCharacterId],
    tags: saveTags({ spell: effect.source.kind === 'spell', named: effect.source.name, magic: await sourceIsMagical(campaignId, effect.source), effect }),
    ...(await hookReaders(campaignId, row)), mayAsk: true,
  });
  if (!saved || saved.leftToDm) return tellIt(`${owed} (roll it by hand)`);
  const { total, passed, named } = saved;
  const said = `${label} saving throw, ${dcText}: ${total ?? (passed ? 'succeeds' : 'fails')}${named.length ? ` (${named.join(', ')})` : ''}`;
  if (passed === null) return tellIt(`${said}. Compare it with the spell save DC by hand.`);
  if (a.tally) {
    const count = await countSave(campaignId, row.id, a.tally, passed);
    if (!count) return tellIt(`${said}, a ${passed ? 'success' : 'failure'}.`);
    const so = `${said}, a ${passed ? 'success' : 'failure'} (${passed ? count.tallied.passed : count.tallied.failed} of ${a.tally})`;
    if (count.held) await tellIt(`${so}. It stays for the rest of its time, without more saves.`);
    else if (!count.over) await tellIt(`${so}.`);
    else if (mode === 'suggest') await tellIt(`${so}: the DM may end it.`);
    if (!count.over || mode === 'suggest') return sendEffectsState(io, campaignId);
  }
  if (!passed) return tellIt(`${said}, a failure.`);
  if (a.onSuccess !== 'end') return tellIt(`${said}, a success.`);
  if (mode === 'suggest') return tellIt(`${said}, a success: the DM may end it.`);
  // Ended where it still stands: one transaction, as the clock's own expiry.
  const ended: EndedRow[] = [];
  const count = await prisma.$transaction((tx) => endRows(tx, { id: row.id, campaignId, pending: false }, ended));
  await tellIt(count ? `${said}, a success. It ends.` : `${said}, a success.`);
  if (count) {
    await sendEffectsState(io, campaignId);
    await clearEffectConditions(ended);
  }
}

/**
 * Whether damage from this source is magical. A spell's is. An item's is
 * when its library row (by id, else by name in this campaign or the
 * instance) has a rarity or a magic bonus, and not when the row is mundane;
 * an item the library does not hold counts as magical (an effect is mostly a
 * magic item's). Features, conditions and hand-made effects are not.
 */
async function sourceIsMagical(campaignId: string, source: Effect['source']): Promise<boolean> {
  if (source.kind === 'spell') return true;
  if (source.kind !== 'item') return false;
  const rows = await prisma.itemTemplate.findMany({
    // An id that says what the effect came with (moments.ts) is no item's.
    where: source.id && !source.id.startsWith(cameWith('')) ? { id: source.id, OR: [{ campaignId }, { campaignId: null }] } : { name: { equals: source.name, mode: 'insensitive' }, OR: [{ campaignId }, { campaignId: null }] },
    select: { campaignId: true, rarity: true, bonus: true },
  });
  // The campaign's row stands in for the instance's.
  const item = rows.find((r) => r.campaignId === campaignId) ?? rows[0];
  return item ? item.rarity !== null || (item.bonus ?? 0) !== 0 : true;
}

/**
 * "takes 5 fire damage (Resisted: fire ×½ (10 → 5))" for a token without a
 * sheet: its stat block's defenses and the table's effects on it, worked out
 * for the GM, who applies it. Stat block text the rules cannot read is named.
 */
async function npcDamageText(campaignId: string, tokenId: string, amount: number, type: DamageType, traits: HitTraits): Promise<string> {
  const [maps, rows] = await Promise.all([
    prisma.map.findMany({ where: { campaignId }, select: { tokens: true } }),
    prisma.activeEffect.findMany({ where: { ...inForce(campaignId), targetTokenId: tokenId }, select: { effect: true } }),
  ]);
  const token = maps.flatMap((m) => readTokens(m.tokens)).find((t) => t.id === tokenId);
  const water = await immersedNow(campaignId, { tokenId }, [type]);
  const hit = defendedNpcHit(token?.statBlock, [...rows.flatMap((r) => readEffects([r.effect]) ?? []), ...formDefenses(formOfToken(token)), ...water], [{ amount, type }], traits, { conditions: token?.conditions });
  const notes = [...defenseLines(hit.parts), ...(hit.unread.length ? [`check by hand: ${hit.unread.join('; ')}`] : [])];
  return `takes ${hit.amount} ${type} damage${notes.length ? ` (${notes.join(', ')})` : ''}`;
}

async function runHooks(io: Server, campaignId: string, hooked: readonly Hooked[]): Promise<void> {
  for (const h of hooked) {
    try {
      await runHook(io, campaignId, h);
    } catch (err) {
      logger.warn('effect hook failed', { err, campaignId, effectId: h.row.id });
    }
  }
}

/**
 * The turn has passed: count the rounds, end what ran out, run the hooks,
 * send the new state. After the change is made and sent; a failure here is
 * logged and the turn stands.
 */
export async function onTurnChange(io: Server, campaignId: string, change: TurnChange): Promise<void> {
  await bestEffort('effects.clock', async () => {
    const combatants = getCombatState(campaignId).combatants;
    const inOrder = new Set(combatants.map((c) => c.tokenId));
    const byHand = !(await clockWritesSheets(campaignId));
    const { rows, ticked, counted, expired, ended } = await prisma.$transaction(async (tx) => {
      const all = await tx.activeEffect.findMany({ where: inForce(campaignId) });
      // A poison or disease in a petrified creature stands still: no clock, no hook (services/afflictions.ts).
      const suspended = new Set(await suspendedRows(tx, campaignId, all));
      // A row at 0 that is still there (the round clock by hand) is over: not counted, and no turn hook.
      const rows = all.filter((r) => !suspended.has(r.id) && (r.remainingRounds === null || r.remainingRounds > 0));
      const ticking = rows.filter((r) => r.remainingRounds !== null
        && ((change.next !== null && r.clockTokenId === change.next) || (change.roundWrapped && !(r.clockTokenId && inOrder.has(r.clockTokenId)))));
      // A row at 0 was counted by hand: back on auto it ends now, though nothing ticks.
      if (ticking.length === 0 && (byHand || !all.some((r) => r.remainingRounds !== null && r.remainingRounds <= 0))) return { rows, ticked: [] as ActiveEffect[], counted: [] as ActiveEffect[], expired: [] as string[], ended: [] as EndedRow[] };
      // Counted down in the database, not from what was read, so two turn changes at once cannot count one round twice.
      await tx.activeEffect.updateMany({ where: { id: { in: ticking.map((r) => r.id) }, remainingRounds: { gt: 0 } }, data: { remainingRounds: { decrement: 1 } } });
      if (byHand) return { rows, ticked: ticking, counted: [] as ActiveEffect[], expired: ticking.filter((r) => r.remainingRounds === 1).map((r) => r.id), ended: [] as EndedRow[] };
      const over = await tx.activeEffect.findMany({ where: { ...inForce(campaignId), remainingRounds: { lte: 0 } }, select: ENDED_ROW_SELECT });
      if (over.length) await tx.activeEffect.deleteMany({ where: { id: { in: over.map((r) => r.id) } } });
      // Counted to 0 by hand and ending only now: not ticked, and its creature may have recovered since.
      const counted = all.filter((r) => r.remainingRounds !== null && r.remainingRounds <= 0 && !suspended.has(r.id));
      return { rows, ticked: ticking, counted, expired: over.map((r) => r.id), ended: over };
    });
    const gone = new Set(expired);
    // What magic does to a creature at its turns is suppressed where no magic works (services/antimagic.ts).
    const live = withoutMuted(rows);
    await clearEffectConditions(ended);
    await runHooks(io, campaignId, hooksAt(live, 'turnEnd', change.prev, combatants));
    await runHooks(io, campaignId, hooksAt(live.filter((r) => !gone.has(r.id)), 'turnStart', change.next, combatants));
    if (ticked.length > 0 || ended.length > 0) await sendEffectsState(io, campaignId);
    if (byHand) await sayTimeOver(io, campaignId, rows.filter((r) => gone.has(r.id)));
    await tickControl(campaignId, change);
    await onFeatureTurn(io, campaignId, change);
    // A spell readied and not let go, a long casting its turn did not go on with (services/heldSpells.ts).
    await heldSpellTurn(io, campaignId, change);
    // A stat block creature's recharges, legendary actions and turn-start heals (services/creatureCombat.ts).
    await onCreatureTurn(io, campaignId, change);
    // What stands near the new combatant asks of it as its turn starts (Stench, a gaze: services/monsterTraits.ts).
    await onTraitTurn(io, campaignId, change);
    // Its foes near it that may react to the turn just over or to the one that starts.
    await offerAtTurn(io, campaignId, change);
    // A creature out of breath: its rounds left, or 0 hit points (services/suffocating.ts). After what heals at a turn's start.
    await suffocatingTurns(io, campaignId, ticked, gone);
    // One under Feather Fall sinks on (services/landing.ts).
    await sinkAtTurn(io, campaignId, change.next);
    await suffocated(io, campaignId, counted, false);
    // The map's areas: their clocks, and the damage of a zone the new combatant starts its turn in (services/areaZones.ts).
    await onAreaTurn(io, campaignId, change);
    // Knock's 10 minutes on an Arcane Lock, a round as it wraps (services/doorLocks.ts).
    if (change.roundWrapped) await passDoorRounds(io, campaignId, 1);
  });
  // The DM's own rules for a turn that ended (services/eventPrompts.ts).
  await promptTurnEnd(io, campaignId, change.prev);
  // The last turn's crossing cards drop (services/areaTriggers.ts), whatever an earlier step of the clock did.
  await bestEffort('areas.crossings', () => dropStaleCrossings(io, campaignId));
  // A token a teleport hid comes back as its turn starts (services/teleport.ts).
  await revealVanished(io, campaignId, change.next);
}

/**
 * Time passes outside a fight: `minutes` (ten rounds each), or a rest (the
 * campaign's rest variant sets how long: an hour or eight by the SRD, utils/rules/tableRules.ts) that also ends what lasts until it: a short rest the
 * effects `until: short`, a long rest those too of `long` and `dawn`, the
 * characters' lasting changes that end with either (lastingChanges.ts), and
 * every one a concentration holds (a long rest ends concentration, as the
 * sheet's own rest does). Answers how many ended; the state is sent. `part`: of a rest broken off in the night
 * (services/nightWatch.ts) these minutes alone pass, and only its last part (`over`) ends what a rest ends. Any other time that passes wears such a night down.
 */
export async function passTime(io: Server, campaignId: string, input: TimePass, part?: { minutes: number; over: boolean }): Promise<number> {
  const rest = 'rest' in input && part?.over !== false ? input.rest : null;
  const minutes = part ? part.minutes : rest
    ? restMinutes(tableRulesOf((await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rules: true } }))?.rules).restVariant, rest)
    : (input as { minutes: number }).minutes;
  // A rest a sheet took before these minutes is no longer the one the DM passes next (services/restOffers.ts).
  if (!rest) forgetTakenRests(campaignId);
  const withConditions: EndedRow[] = [];
  let breathless: ActiveEffect[] = [];
  let over: ActiveEffect[] = [];
  const byHand = !(await clockWritesSheets(campaignId));
  let ended = await prisma.$transaction(async (tx) => {
    const clocked = await tx.activeEffect.findMany({ where: { ...inForce(campaignId), remainingRounds: { not: null } } });
    const suspended = await suspendedRows(tx, campaignId, clocked);
    await tx.activeEffect.updateMany({ where: { ...inForce(campaignId), remainingRounds: { not: null }, id: { notIn: suspended } }, data: { remainingRounds: { decrement: minutes * 10 } } });
    const untils = rest === 'short' ? ['short'] : rest ? ['short', 'long', 'dawn'] : [];
    const byRest: Prisma.ActiveEffectWhereInput[] = untils.map((until) => ({ effect: { path: ['duration', 'until'], equals: until } }));
    if (rest === 'long') byRest.push({ concentrationOf: { not: null } });
    if (byHand) {
      await tx.activeEffect.updateMany({ where: { ...inForce(campaignId), remainingRounds: { lt: 0 } }, data: { remainingRounds: 0 } });
      // What ran out now, and what this rest would end: left for the DM, who is told.
      const ran = clocked.filter((r) => r.remainingRounds! > 0 && r.remainingRounds! <= minutes * 10 && !suspended.includes(r.id)).map((r) => r.id);
      over = await tx.activeEffect.findMany({ where: { ...inForce(campaignId), OR: [{ id: { in: ran } }, ...byRest] } });
      breathless = over;
      return 0;
    }
    // Whose rounds without air are over is said (services/suffocating.ts).
    breathless = await tx.activeEffect.findMany({ where: { ...inForce(campaignId), remainingRounds: { lte: 0 }, effect: { path: ['suffocating'], equals: true } } });
    let count = await endRows(tx, { ...inForce(campaignId), remainingRounds: { lte: 0 } }, withConditions);
    if (byRest.length) count += await endRows(tx, { ...inForce(campaignId), OR: byRest }, withConditions);
    if (rest) await restWards(tx, campaignId, rest);
    return count;
  });
  ended += await passLasting(io, campaignId, { minutes, rest, byHand });
  if (rest === 'long') await endAheadDice(campaignId, byHand);
  // "Until the next dawn": a sentient item may try to take control again (services/itemLore.ts).
  if (rest === 'long') await restMinds(campaignId);
  await sendEffectsState(io, campaignId);
  // No end hook: what it would put on (Haste's lethargy, until after the next turn) is over by the time passed.
  await clearEffectConditions(withConditions, { endHooks: false, spellOver: rest === 'long' });
  await suffocated(io, campaignId, breathless, false);
  await sayTimeOver(io, campaignId, over);
  await passAreaTime(io, campaignId, minutes);
  await passDoorRounds(io, campaignId, minutes * 10);
  // What a stat block creature gets back after the rest (services/creatureCombat.ts).
  if (rest) await restCreatures(io, campaignId, rest);
  if (rest === 'long') await companionsReturn(io, campaignId, byHand);
  if (rest) await dropFlurryMarks(campaignId);
  // Torches burn down, and who is stable long enough wakes (services/timePassing.ts).
  await passBurning(io, campaignId, minutes);
  await passPotions(campaignId, minutes);
  await passGeas(campaignId, minutes);
  // A day at once has a dawn in it, whether or not a calendar is kept (services/calendar.ts has those of shorter times).
  if (!rest && minutes >= 1440) await restMinds(campaignId);
  await passWaking(io, campaignId, minutes);
  // The saves diseases and poisons ask for by the day or the long rest: said to the DM.
  await dueSaves(campaignId, { minutes, longRest: rest === 'long' });
  // Another rest ends the night that waits, and the travel before it.
  if (!part) await strainNight(campaignId, rest ? null : minutes);
  if (rest) await clearPace(campaignId);
  return ended;
}
