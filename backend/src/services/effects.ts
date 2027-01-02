// Added for Mistwarden on 2026-12-12.
/**
 * Effects on a creature that tick, link to a concentration or come from
 * someone else: one `ActiveEffect` row each (schema.prisma), never on the
 * sheet blob, so a whole-sheet save cannot drop one or bring one back. The
 * hand effects an owner keeps on their own sheet (`activeEffects`) are a
 * separate store, and work without a campaign.
 *
 * - Apply: the GM puts any effect on anyone. A player puts one only from a
 *   character they own, on a target the server sends them (the map they are
 *   shown, through the role, spirit plane and lighting filters, and not an
 *   obscured token they do not control), never hidden. On a creature they do
 *   not control, the campaign's `effects` automation decides: `auto` applies
 *   it, `suggest` (the default) holds it as a pending row for the GM to
 *   accept, `manual` refuses it.
 * - Same spell again: it does not stack (SRD 5.1, Combining Magical Effects).
 *   From the same source the new row takes the place of the one in force
 *   (sameSpellRows); from another source both stay and the rules count the
 *   stronger (utils/rules/effects/evaluate.ts). A proposal replaces nothing
 *   until it is accepted. An effect with neither a duration nor a
 *   concentration is a lasting change and adds up.
 * - End: the GM, whoever applied it, the owner of its source, or the
 *   controller or owner of its target. A pending row is declined the same way.
 *   A grapple in force is let go by the GM and who grapples alone (the one held
 *   escapes), but for a campaign that keeps standard actions by hand, or once
 *   the grappler is on no map.
 *   The last one a concentration held ends that concentration where it is
 *   the whole spell (areaConcentration.ts endConcentrationOfEffects).
 * - Mark: an effect whose rider holds only against one creature (Hunter's
 *   Mark) carries it as `effect.markTargetId`, set from `markTarget` at the
 *   apply and moved by `effect.mark`, by those who may end it, onto a
 *   creature they may name.
 * - Read: `effects.state { effects }` is built per recipient from an
 *   allowlist (projectEffects), so a player never gets a hidden row, an
 *   effect on a token they are not sent, or who applied what.
 *
 * Every read of what is in force goes through `inForce`, which leaves out
 * pending rows: they are neither evaluated nor ticked. A pending row the GM
 * has not accepted within PENDING_TTL_MS expires: it is deleted the next time
 * the state is sent, a proposal is made or one is accepted (no timer).
 */

// A cycle (transform.ts reaches this file), used at call time only.
import { isSpellForm } from './transform';
import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'util';
import type { Server } from 'socket.io';
import { Prisma, type ActiveEffect, type Character } from '@prisma/client';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { readTokens, toJson } from '../utils/prisma-json';
import { filterTokensByRole, getSpiritVisibilityBatch, NO_SHEET_IDS, TIME_OF_DAY_SELECT, tokensSentUnder, type FogCover, type MapTokenSight, type SheetIdSent } from '../utils/spirit-layer';
import { tokenSentTo } from '../utils/tokenMask';
import type { Token } from '../websocket/shared';
import { effectiveGlobalIllumination } from '../utils/lightsDecide';
import { ownerStillIn } from '../utils/characterCampaign';
import { aurasAfterEffects, withMagicalDarkness } from './areaZones';
// A cycle (unconsciousStates.ts imports this file), used at call time only.
import { endStates } from './unconsciousStates';
import { isSilence, namesFoe } from '../utils/rules/effects/states';
import { readConditionSource } from './areaConditions';
import type { EffectApply } from '../validators/effects';
import type { CombatAnnounced } from '../utils/rules/effects/combatEvent';
import { formulaValue } from '../utils/rules/effects/formula';
import { pointWard, readEffects, type Effect } from '../utils/rules/effects/model';
import { sheetAsRead } from '../legacy/sheetConversion';
import { counting, isRunningSpell } from '../utils/rules/effects/evaluate';
import { isPoisonOrDisease, playerSource } from '../utils/afflictions';
// Cycles (each imports this file), used at call time only.
import { diseaseImmunity } from './afflictions';
import { startPlanes } from './planes';
import { auraHolderOf } from '../utils/rules/effects/aura';
import type { RollTerm } from '../utils/rules/effects/rollTerms';
import { tempHpAfterEffectEnds, tempHpGrantOf } from '../utils/rules/effects/tempHp';
import { getState as getCombatState } from '../websocket/initiativeState';
import { bestEffort, campaignSockets, emitCharacterUpdated, getSocketInstance, stillInCampaign } from '../websocket/utils';
import { ChangedOnly } from '../websocket/changedOnly';
import { followEffects } from './effectFollow';
import { resendInitiativeState } from './initiative';
import type { AuthenticatedFields } from '../websocket/auth';
import { clearEffectConditions, ENDED_ROW_SELECT, endsWithWork, hideEffectConditions, setEffectConditions, type EndedRow } from './effectConditions';
// A cycle (summons.ts imports this file), used at call time only.
import { isSummonClock } from './summons';
// As above.
import { isSuffocating } from './suffocating';
// As above (featureStates.ts imports this file).
import { canUndoSwitch } from './featureStates';
// As above.
import { cameWith } from './moments';
import { readControl, takeControl } from './effectControl';
import { canHoldTokens } from './permissions';
import { holdOwnerCreates } from '../utils/ownerLimit';
import { emitHitPoints, sheetIdsSentTo, sheetReadRule, type HpReader } from './sheetHp';
import { playersSeeNumbers } from './mapAreas';
// A cycle (websocket/shared.ts), used at call time only.
import { fogCoverOf, FOG_SELECT, partyKnown } from './fogCover';
import { playedBy, playsSheet, playsToken, tokenPlayers } from '../utils/standIns';

export { clearEffectConditions, type EndedRow };

/** The most effects one creature carries, pending ones included. */
export const EFFECTS_PER_TARGET_MAX = 30;
/**
 * An effect of the same name, from the same source, by the same person, on the same target, this recent is the same request again (a double tap, a
 * second tab). A spell cast at another level is none: it is a new cast (sameCast).
 */
export const APPLY_REPEAT_MS = 5_000;
/** The most proposals of one player waiting for the GM. */
export const PENDING_PER_USER_MAX = 10;
/** How long a proposal waits for the GM before it expires. */
export const PENDING_TTL_MS = 10 * 60 * 1000;

/** What a send or a rule needs of the person acting: the campaign, who they are and their role. */
export interface EffectMember {
  campaignId: string;
  userId: string;
  role: string | undefined;
}

export type EffectOutcome<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** The rows in force in a campaign: not waiting for the GM. */
export const inForce = (campaignId: string): Prisma.ActiveEffectWhereInput => ({ campaignId, pending: false });

/** The campaign's proposals older than PENDING_TTL_MS. */
const expired = (campaignId: string): Prisma.ActiveEffectWhereInput => ({ campaignId, pending: true, createdAt: { lt: new Date(Date.now() - PENDING_TTL_MS) } });

/** Delete the campaign's expired proposals; the count deleted. */
export async function dropExpired(campaignId: string, tx: Prisma.TransactionClient | typeof prisma = prisma): Promise<number> {
  return (await tx.activeEffect.deleteMany({ where: expired(campaignId) })).count;
}

// ── What a recipient is sent ──

/** One effect as a recipient is sent it. The GM's copy also names where it came from and what holds it. */
export interface EffectView {
  id: string;
  targetCharacterId?: string;
  targetTokenId?: string;
  /** Rounds left on the clock; null for one with none. */
  remainingRounds: number | null;
  /** A player's proposal waiting for the GM to accept it. */
  pending: boolean;
  /** Held by a concentration. */
  concentration: boolean;
  /** Whether this recipient may end it (decline it, when pending). */
  canEnd: boolean;
  /** The GM may accept a pending row. */
  canAccept: boolean;
  effect: Effect;
  /** GM only. */
  hidden?: true;
  sourceCharacterId?: string;
  sourceTokenId?: string;
  concentrationOf?: string;
  clockTokenId?: string;
  /**
   * The control it hands over (services/effectControl.ts): who controls the
   * creature (null: the DM), the rounds the control has left (null: as long as
   * the effect), and whether damage owes the save. `returnsTo` GM only.
   */
  control?: { controlledBy: string | null; remainingRounds: number | null; endsOnDamage: boolean; returnsTo?: string | null };
  /** A feature's state that whoever may end it can still take back (`effect.end` with `undo`, services/featureStates.ts). */
  canUndo?: true;
  /** This recipient may hand the creature back (effect.giveBack): its controller, or the GM. */
  canGiveBack?: true;
  /** May try to get free, of a DC they are not sent (a spell's save DC). */
  canEscape?: true;
  /** To the player whose character the effect comes from alone: it carries a mark, on a creature they are not sent. Never whose. */
  marked?: true;
  /** To the GM and to the player whose character it comes from: a state that names a creature names none now, so it may be put on another. */
  markFree?: true;
}

/** Who is asked about: a member and their role. */
type Player = { userId: string; role: string };

/** What one player is sent of the table, as the map sends it (seenBy). */
export interface Seen {
  /** Tokens sent whole to this player: not masked as obscured, unless theirs. */
  tokenIds: Set<string>;
  /** The characters those tokens are bound to. */
  characterIds: Set<string>;
  /** Tokens this player controls. */
  controlled: Set<string>;
  /** The map's raw tokens by id, for who a token is (server side only). */
  raw: Map<string, Token>;
  /** Of the sheets behind a hidden name (`nameHidden`), those this player owns: their own character, so the token may name it to them. */
  owned?: ReadonlySet<string>;
  /** Every token sent to this player at all, masked as obscured included (a creature they may attack unseen). */
  sent: Set<string>;
  /** Every token the turn order lists for this player: those of the map shown that the role filter keeps, in their sight or not. */
  listed?: ReadonlySet<string>;
}

/** Stands in for a bound token's hit points while sentTokenHp asks the rule: such a token keeps `hp` null, its sheet holds them. */
const HP_PROBE = { current: 1, max: 1, temp: 0 };

/**
 * Whether a player is sent this token's hit points: they are sent the token
 * (seenBy) and the token rule keeps its hit points for them (tokenSentTo: its
 * controller, or everyone once the GM turns the bar on). Every token in
 * `tokenIds` reaches them unmasked (theirs, not obscured, or revealed to
 * them), so it is asked as revealed. The one rule for `token.damaged`
 * (websocket/handlers/damage.ts) and for a sheet's hit points
 * (services/sheetHp.ts).
 */
export function sentTokenHp(seen: Seen | undefined, tokenId: string): boolean {
  const raw = seen?.raw.get(tokenId);
  if (!seen || !raw || !seen.tokenIds.has(tokenId)) return false;
  return tokenSentTo({ ...raw, hp: raw.hp ?? HP_PROBE }, seen.controlled.has(tokenId), false, true).hp != null;
}

/** Whether this token's name is hidden from the player `seen` is of (tokenSentTo `nameHidden`): then no payload names its sheet beside it either. Not from its controller, nor from the sheet's own owner. */
export const nameKept = (seen: Seen | null | undefined, tokenId: string): boolean => {
  const token = seen?.raw.get(tokenId);
  return !!seen && token?.nameHidden === true && !seen.controlled.has(tokenId) && !(token.characterId && seen.owned?.has(token.characterId));
};

/** Whether every token bound to this sheet that they are sent keeps its name from them, so the sheet goes as such a token. */
const sheetNameKept = (seen: Seen | null, characterId: string): boolean => {
  const bound = seen ? [...seen.tokenIds].filter((id) => seen.raw.get(id)?.characterId === characterId) : [];
  return bound.length > 0 && bound.every((id) => nameKept(seen, id));
};

export interface Viewer {
  isGm: boolean;
  userId: string | undefined;
  role: string;
}

/** The rows a stronger casting of the same spell on the same creature outweighs, among those a player may be sent and that are in force. */
function outweighedRows(rows: readonly ActiveEffect[]): Set<string> {
  const onTarget = new Map<string, Array<{ id: string; effect: Effect }>>();
  for (const row of rows) {
    const effect = row.hidden || row.pending ? undefined : readEffects([row.effect])?.[0];
    const target = row.targetCharacterId ?? row.targetTokenId ?? '';
    if (effect && !effect.off) onTarget.set(target, [...(onTarget.get(target) ?? []), { id: row.id, effect }]);
  }
  return new Set([...onTarget.values()].flatMap((held) => {
    const counted = new Set(counting(held.map((h) => h.effect)));
    return held.filter((h) => !counted.has(h.effect)).map((h) => h.id);
  }));
}

/** What tells a reader the levels spells were cast at: the campaign's `playersSeeTargetNumbers`, and the sheets they read whole. */
interface LevelRule { numbers: boolean; readsWhole: SheetIdSent }
type SourceIds = Pick<ActiveEffect, 'sourceTokenId' | 'sourceCharacterId'>;

/** Whether the character is `viewer`'s own; `owners` maps characterId to userId. */
const ownedBy = (viewer: Viewer, owners: ReadonlyMap<string, string>) => (characterId: string | null): boolean =>
  viewer.role === 'PLAYER' && viewer.userId !== undefined && characterId !== null && playsSheet(viewer.userId, { id: characterId, userId: owners.get(characterId)! });

/** Whether the creature an effect came from is one `viewer` is sent; an effect with no source keeps none back. */
function sourceKnownTo(row: SourceIds, viewer: Viewer, seen: Seen, owners: ReadonlyMap<string, string>): boolean {
  return (!row.sourceTokenId && !row.sourceCharacterId)
    || (!!row.sourceTokenId && seen.tokenIds.has(row.sourceTokenId))
    || (!!row.sourceCharacterId && (ownedBy(viewer, owners)(row.sourceCharacterId) || seen.characterIds.has(row.sourceCharacterId)));
}

/** A grapple some creature has hold of: that creature lets go, the one held escapes (services/escape.ts). */
const isHold = (row: SourceIds & Pick<ActiveEffect, 'pending'>, effect: Effect | undefined): boolean =>
  !row.pending && (!!row.sourceTokenId || !!row.sourceCharacterId)
  && effect?.source.kind === 'condition' && effect.source.name.trim().toLowerCase() === 'grapple'
  && effect.modifiers.some((m) => m.kind === 'condition' && m.condition === 'grappled');

/** Whether the creature that has hold is on none of `tokens`, those of every map. */
const grapplerGone = (row: SourceIds, tokens: ReadonlyArray<{ id: string; characterId?: string | null }>): boolean =>
  !tokens.some((t) => (row.sourceTokenId ? t.id === row.sourceTokenId : t.characterId === row.sourceCharacterId));

/** Which holds the side held may end itself: all where the campaign keeps standard actions by hand, else those whose grappler is on no map. */
async function heldSideEnds(campaignId: string): Promise<(row: SourceIds) => boolean> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true } });
  if ((campaign?.automation as { standardActions?: unknown } | null | undefined)?.standardActions === 'manual') return () => true;
  const tokens = [...(await campaignTokens(campaignId)).values()];
  return (row) => grapplerGone(row, tokens);
}

/** Whether `viewer` is told the level a row's spell was cast at, and what follows from it (Dispel Magic's DC); see projectEffects. */
export function levelTold(row: SourceIds, viewer: Viewer, seen: Seen | null, owners: ReadonlyMap<string, string>, levels: LevelRule): boolean {
  if (viewer.isGm) return true;
  return !!seen && sourceKnownTo(row, viewer, seen, owners)
    && (levels.numbers || (!!row.sourceCharacterId && levels.readsWhole(row.sourceCharacterId)) || (!!row.sourceTokenId && seen.controlled.has(row.sourceTokenId)));
}

/** What of an aura works against the creature in it by a roll's advantage or disadvantage. */
const againstRolls = (m: Effect['modifiers'][number]): boolean => m.kind === 'roll' && (m.on.kind === 'attackAgainst' || m.mode === 'dis');
/** An aura of a holder the reader is not sent, without what a roll would give as its reason; any other effect as it is. */
const unnamedAura = (effect: Effect): Effect => (auraHolderOf(effect) ? { ...effect, modifiers: effect.modifiers.filter((m) => !againstRolls(m)) } : effect);
/** Whether an aura does nothing a reader could count beside those rolls and what it does as a turn starts or ends. */
const tellsOnly = (effect: Effect): boolean => effect.tone === 'harmful' && (effect.modifiers.some(againstRolls) || !!effect.hooks?.length);

/** An effect as it is sent to who neither plays its creature nor gave it: a ward without how much it takes, as hit points are kept. */
const withoutPoints = <E extends Pick<Effect, 'modifiers' | 'absorbed'>>({ absorbed: _taken, ...effect }: E) =>
  ({ ...effect, modifiers: effect.modifiers.map((m) => (m.kind === 'absorb' && m.points !== undefined ? { kind: m.kind } : m)) });

/**
 * The rows as `viewer` is sent them. `owners` names each character's owner
 * (characterId to userId). The GM gets everything; anyone else an allowlist:
 *
 * - no hidden row, and a pending one only for whoever proposed it;
 * - a row on a character where they own it or are sent a token bound to it,
 *   on a token only where they are sent that token;
 * - the effect without its turn hooks and trigger, and with the source's
 *   name replaced by "Unknown" (and its id dropped) when the creature it
 *   came from is not one they are sent;
 * - none of who applied it, what holds it, or whose clock it runs on;
 * - its mark (`markTargetId`) only where the marked creature is one they are sent;
 *   the owner of its source learns of any other only that one is set (`marked`);
 * - an aura whose holder they are not sent without what it does to rolls against them (`unnamedAura`), and not at all where
 *   nothing else of it is theirs to count: a reason on a roll would tell of the holder;
 * - the source's token or character id only where the source is one they
 *   are sent (Mistwarden, 2026-12-13: the map links a caster to its target
 *   and marks the caster concentrating).
 * - a sheet's id (target, source, mark) only where a token may name it to
 *   them (`namesSheet`, services/sheetHp.ts sheetIdsSentTo); anyone else gets
 *   the bound token they are sent in its place, as their map has the
 *   creature, so the badge, the link and the mark still find it (Mistwarden,
 *   2026-12-18). Left out, no sheet is named. The same where every such
 *   token they are sent has its name hidden, but for the sheet's owner
 *   (2026-12-25).
 * - the level it was cast at (`spellLevel`) as a combat event's slot goes
 *   (combatEventView.ts): only where the source is one they are sent and its
 *   sheet is theirs to read whole (a PC's is everyone's), or they control its
 *   token, or with `playersSeeTargetNumbers` (`levels`; left out, none). An
 *   effect with no source shows it with that switch alone.
 * - a spell that a stronger casting outweighs marked so (`outweighed`), as the
 *   levels above may be missing: their client then counts the one the server
 *   does. Weighed among the rows they may be sent, so it tells of no hidden one.
 *   shortcut: a sheet with several bound tokens they are sent is named by the first; send them all only if that ever matters.
 */
export function projectEffects(rows: readonly ActiveEffect[], viewer: Viewer, seen: Seen | null, owners: ReadonlyMap<string, string>, namesSheet: SheetIdSent = NO_SHEET_IDS, levels: LevelRule = { numbers: false, readsWhole: NO_SHEET_IDS }, heldEnds: (row: SourceIds) => boolean = () => false): EffectView[] {
  const out: EffectView[] = [];
  const player = viewer.role === 'PLAYER' && viewer.userId !== undefined;
  const owns = ownedBy(viewer, owners);
  const named = (characterId: string) => owns(characterId) || (namesSheet(characterId) && !sheetNameKept(seen, characterId));
  // The token bound to the sheet that they are sent, standing in for a sheet they are not named.
  const boundTokenOf = (characterId: string) => (seen ? [...seen.tokenIds].find((id) => seen.raw.get(id)?.characterId === characterId) : undefined);
  const outweighed = viewer.isGm ? null : outweighedRows(rows);
  for (const row of rows) {
    const read = readEffects([row.effect])?.[0];
    if (!read) continue;
    // What a state took of the sheet, and what its giver gains, is the server's to keep.
    const { switched: _switched, userTempHp: _userTempHp, sized: _sized, placed: _placed, lights: _lights, suspended, ...own } = read;
    const effect: Effect = viewer.isGm && suspended ? { ...own, suspended } : own;
    const undo = canUndoSwitch(row) && { canUndo: true as const };
    const control = readControl(row.control);
    const controlView = control && { controlledBy: control.controlledBy, remainingRounds: row.controlRounds, endsOnDamage: control.endsOnDamage };
    const base = {
      id: row.id,
      remainingRounds: row.remainingRounds,
      pending: row.pending,
      concentration: row.concentrationOf !== null,
    };
    const stored = row.targetCharacterId ? { targetCharacterId: row.targetCharacterId } : { targetTokenId: row.targetTokenId ?? '' };
    // A zone's or an aura's row ends when its creature leaves the area, never by hand (services/areaZones.ts).
    const byArea = effect.source.kind === 'area';
    if (viewer.isGm) {
      out.push({
        // A condition an area's save gave is the DM's to end: a creature breaks free (services/areaConditions.ts).
        ...base, ...stored, canEnd: !byArea || !!readConditionSource(effect.source.id), canAccept: row.pending, effect, ...undo, ...(markFree(effect) && { markFree: true as const }),
        ...(controlView && { control: { ...controlView, returnsTo: control.returnsTo ?? null } }),
        ...(control?.held && { canGiveBack: true as const }),
        ...(row.hidden && { hidden: true as const }),
        ...(row.sourceCharacterId && { sourceCharacterId: row.sourceCharacterId }),
        ...(row.sourceTokenId && { sourceTokenId: row.sourceTokenId }),
        ...(row.concentrationOf && { concentrationOf: row.concentrationOf }),
        ...(row.clockTokenId && { clockTokenId: row.clockTokenId }),
      });
      continue;
    }
    if (row.hidden || !seen) continue;
    const mine = player && row.appliedById === viewer.userId;
    if (row.pending && !mine) continue;
    const sees = row.targetCharacterId
      ? owns(row.targetCharacterId) || seen.characterIds.has(row.targetCharacterId)
      : seen.tokenIds.has(row.targetTokenId ?? '');
    if (!sees && !(row.pending && mine)) continue;
    const sourceKnown = sourceKnownTo(row, viewer, seen, owners);
    // Help's `source.id` is the ally's token (services/turnEconomy.ts): named only to who is sent it.
    const allyHidden = effect.source.name === 'Help' && !!effect.source.id && !seen.tokenIds.has(effect.source.id);
    const grappler = owns(row.sourceCharacterId) || (!!row.sourceTokenId && seen.controlled.has(row.sourceTokenId));
    const theirCreature = owns(row.targetCharacterId) || (!!row.targetTokenId && seen.controlled.has(row.targetTokenId));
    const heldSide = mine || theirCreature;
    const canEnd = player && !byArea && !isSuffocating(row) && (isSpellForm(row) ? grappler : isHold(row, effect) ? grappler || (heldSide && heldEnds(row)) : owns(row.sourceCharacterId) || heldSide);
    const { hooks: _hooks, trigger: _trigger, once: _once, tallied: _tallied, markTargetId, spellLevel, escape, ...shown } = sourceKnown ? effect : unnamedAura(effect);
    if (!sourceKnown && auraHolderOf(effect) && shown.modifiers.length === 0 && tellsOnly(effect)) continue;
    // The DC of an escape: their own creature's, else as any target number; a spell's save DC only as one.
    const escapeTold = !!escape && (levels.numbers || (!escape.ofSave && theirCreature));
    // The mark only where its creature is one they are sent.
    const markKnown = !!markTargetId && (owns(markTargetId) || seen.characterIds.has(markTargetId) || seen.tokenIds.has(markTargetId));
    // A marked sheet they are not named goes as its token they are sent.
    const markShown = markKnown && (seen.tokenIds.has(markTargetId) || named(markTargetId) ? markTargetId : boundTokenOf(markTargetId));
    // A source sheet they are not named goes as its token they are sent, unless the row names its token already.
    const sourceSheet = sourceKnown && row.sourceCharacterId ? row.sourceCharacterId : null;
    const besideName = !!sourceSheet && !!row.sourceTokenId && named(sourceSheet) && nameKept(seen, row.sourceTokenId);
    // The very token where they are sent it, else the one of the same sheet that they are.
    const ownToken = row.sourceTokenId && seen.tokenIds.has(row.sourceTokenId) ? row.sourceTokenId : undefined;
    const sourceToken = sourceKnown && !besideName ? ownToken ?? (sourceSheet && (row.sourceTokenId || !named(sourceSheet)) ? boundTokenOf(sourceSheet) : undefined) : undefined;
    // What a spell made of a creature whose name is hidden is as hidden.
    const boundToken = row.targetTokenId ?? (row.targetCharacterId ? boundTokenOf(row.targetCharacterId) : undefined);
    const formNameKept = isSpellForm(row) && !theirCreature && !!boundToken && nameKept(seen, boundToken);
    // A target sheet they are not named goes as its token they are sent.
    const target = row.targetCharacterId && !named(row.targetCharacterId) ? { targetTokenId: boundTokenOf(row.targetCharacterId) ?? '' } : stored;
    out.push({
      ...base, ...target, canEnd, canAccept: false, ...(owns(row.targetCharacterId) && undo),
      // A feature aura is never drawn: its row names it only where its holder is one they are sent, else "Aura" from "Unknown" (services/areaZones.ts).
      effect: { ...(theirCreature || grappler || !pointWard(shown) ? shown : withoutPoints(shown)), ...(escapeTold && { escape }), ...(spellLevel !== undefined && levelTold(row, viewer, seen, owners, levels) && { spellLevel }), ...(outweighed?.has(row.id) && { outweighed: true as const }), ...(byArea && !sourceKnown && shown.source.id?.startsWith('aura:') && { name: 'Aura' }), ...(formNameKept && { name: effect.source.name }), source: !sourceKnown ? { kind: shown.source.kind, name: 'Unknown' } : allyHidden ? { kind: shown.source.kind, name: shown.source.name } : playerSource(shown.source), ...(markShown && { markTargetId: markShown }) },
      ...(sourceToken && { sourceTokenId: sourceToken }),
      ...(sourceSheet && named(sourceSheet) && { sourceCharacterId: sourceSheet }),
      ...(controlView && { control: controlView }),
      ...(control?.held && player && control.controlledBy === viewer.userId && { canGiveBack: true as const }),
      ...(escape && !escapeTold && theirCreature && { canEscape: true as const }),
      ...(markTargetId && !markShown && owns(row.sourceCharacterId) && { marked: true as const }),
      ...(markFree(effect) && owns(row.sourceCharacterId) && { markFree: true as const }),
    });
  }
  return oneRowPerArea(rows, out);
}

/**
 * One area on a creature is one effect: the row that only marks who stands in it goes where the viewer is sent the condition
 * the same area gave. A proposed condition, and one they are not sent, leave the mark. Read off the stored rows, as a viewer
 * is not sent every source's id.
 */
function oneRowPerArea(rows: readonly ActiveEffect[], views: EffectView[]): EffectView[] {
  const sent = new Set(views.map((v) => v.id));
  const stored = rows.flatMap((row) => {
    const effect = sent.has(row.id) ? readEffects([row.effect])?.[0] : undefined;
    return effect?.source.kind === 'area' ? [{ row, effect, on: row.targetCharacterId ?? row.targetTokenId }] : [];
  });
  const given = new Set(stored.flatMap(({ row, effect, on }) => {
    const from = row.pending ? null : readConditionSource(effect.source.id);
    return from ? [`${from.areaId}|${on}`] : [];
  }));
  const marks = new Set(stored.flatMap(({ row, effect, on }) => (!effect.modifiers?.length && !effect.hooks?.length && given.has(`${effect.source.id}|${on}`) ? [row.id] : [])));
  return views.filter((v) => !marks.has(v.id));
}

/**
 * What each of these players is sent of the table: the tokens of the map the
 * campaign is showing that the role, spirit plane and lighting filters keep
 * for them (tokensSentTo, as the initiative order and the map itself ask),
 * less an obscured token they do not control. Another map's tokens are sent
 * to no player. It is what their page holds: for what a message may tell them of a creature ask seenBy.
 */
export async function seenBy(campaignId: string, players: ReadonlyArray<Player>, /** Another fog than the map's: NO_COVER for what they would be sent without it. */ other?: FogCover,
  /** Another map than the one shown: what they would be sent of it (the GM's player view). */ onMapId?: string): Promise<Map<string, Seen>> {
  return (await seenUnder(campaignId, players, [other], onMapId))[0];
}

/** seenBy under several states of the fog at once, the map read once and each member's sight worked out once; undefined: the map's fog as it is. */
export async function seenUnder(campaignId: string, players: ReadonlyArray<Player>, covers: ReadonlyArray<FogCover | undefined>, onMapId?: string): Promise<Array<Map<string, Seen>>> {
  const results = covers.map(() => new Map<string, Seen>());
  if (players.length === 0) return results;
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true, ...TIME_OF_DAY_SELECT } });
  const mapId = onMapId ?? campaign?.currentMapId;
  const map = mapId
    ? await prisma.map.findFirst({
      where: { id: mapId, campaignId },
      select: { id: true, tokens: true, lightingEnabled: true, globalIllumination: true, wallSegments: true, lights: true, feetPerSquare: true, ...FOG_SELECT },
    })
    : null;
  // Magical darkness counts for what a player is sent (services/areaZones.ts).
  const shown: MapTokenSight | null = map && await withMagicalDarkness({ ...map, globalIllumination: effectiveGlobalIllumination(map.globalIllumination, campaign) });
  const raw = new Map((map ? readTokens(map.tokens) : []).map((t) => [t.id, t]));
  const [spirit, cover] = await Promise.all([getSpiritVisibilityBatch(campaignId, players.map((p) => p.userId)), fogCoverOf(campaignId, map)]);
  const fogs = covers.map((other) => other ?? cover);
  // Whose the sheets behind a hidden name are; asked only where there is one.
  const behind = [...raw.values()].flatMap((t) => (t.nameHidden === true && t.characterId ? [t.characterId] : []));
  const owners = await campaignCharacters(campaignId, behind);
  for (const { userId, role } of players) {
    const owned = new Set([...owners].flatMap(([id, owner]) => (playsSheet(userId, { id, userId: owner }) ? [id] : [])));
    const spiritual = spirit.get(userId) ?? false;
    const sent = shown ? tokensSentUnder(fogs, shown, role, spiritual, userId) : fogs.map(() => []);
    for (const [i, fog] of fogs.entries()) {
      const seen: Seen = { tokenIds: new Set(), characterIds: new Set(), controlled: new Set(), raw, sent: new Set(), listed: new Set(filterTokensByRole(partyKnown(fog), [...raw.values()], role, spiritual, userId).map((t) => t.id)), ...(owned.size > 0 && { owned }) };
      for (const t of sent[i]) {
        seen.sent.add(t.id);
        const own = role === 'PLAYER' && playsToken(userId, t);
        if (t.obscured === true && !own) continue;
        seen.tokenIds.add(t.id);
        // The stored link: the copy sent names an NPC sheet only to who may know it (tokenForRecipient), and this is what decides that.
        const characterId = raw.get(t.id)?.characterId;
        if (characterId) seen.characterIds.add(characterId);
        if (own) seen.controlled.add(t.id);
      }
      results[i].set(userId, seen);
    }
  }
  return results;
}

/** What a send needs of a socket; a connected one and a fetched one both have it. */
export type EffectsRecipient = Pick<AuthenticatedFields, 'userId' | 'role'> & {
  emit(event: 'effects.state', state: { effects: EffectView[] }): unknown;
};

/** Sends to a whole campaign, numbered as they start; a send overtaken by a later one is dropped (as the initiative order's are). */
const sends = new Map<string, number>();
/** Campaigns with a send to everyone started and not yet made: one that is overtaken leaves its state to the send that overtook it, a `changed` one too. */
const owedToAll = new Set<string>();

/** Those of `tokenIds` that every player who gets `token`'s cards is sent, so a card may name them; all of them where only the DM does. */
export async function shownToItsPlayers(campaignId: string, token: Parameters<typeof tokenPlayers>[0], tokenIds: readonly string[]): Promise<ReadonlySet<string>> {
  // As turnEconomy.ts emitToTokenPeople sends a card: to players alone, a stand-in also where the owner is no player now.
  const players = await prisma.campaignMembership.findMany({ where: { campaignId, role: 'PLAYER', userId: { in: tokenPlayers(token) } }, select: { userId: true, role: true } });
  const seen = await seenBy(campaignId, players);
  return new Set(tokenIds.filter((id) => players.every(({ userId }) => seen.get(userId)?.tokenIds.has(id) === true)));
}

/** Whether a card for `token` may name the creature `tokenId` (shownToItsPlayers). */
export const sentToItsPlayers = async (campaignId: string, token: Parameters<typeof tokenPlayers>[0], tokenId: string): Promise<boolean> =>
  (await shownToItsPlayers(campaignId, token, [tokenId])).has(tokenId);

/** Which characters own the rows' characters, as the table has them. */
async function ownersOf(campaignId: string, rows: readonly ActiveEffect[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.flatMap((r) => [r.targetCharacterId, r.sourceCharacterId]).filter((id): id is string => !!id))];
  if (ids.length === 0) return new Map();
  const characters = await prisma.character.findMany({ where: { id: { in: ids }, campaignId }, select: { id: true, userId: true } });
  return new Map(characters.map((c) => [c.id, c.userId]));
}

/**
 * The terms of a roll the server worked out (rules/effects/rollTerms.ts) as its roller may read them. A GM reads them all. A player
 * reads those of their own character's sheet, and none at all where one is named after an effect on it that they are not told of
 * (projectEffects): the roll then shows its total alone, as a stat block's does.
 */
export async function termsReadBy(campaignId: string, by: { userId: string; role?: string | null }, target: Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId'>, terms: RollTerm[] | undefined): Promise<RollTerm[] | undefined> {
  if (!terms || by.role === 'GM') return terms;
  if (!target.targetCharacterId || !(await prisma.character.findFirst({ where: { id: target.targetCharacterId, campaignId, ...playedBy(by.userId) }, select: { id: true } }))) return undefined;
  const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), targetCharacterId: target.targetCharacterId } });
  if (rows.length === 0) return terms;
  const [seen, owners] = await Promise.all([seenBy(campaignId, [{ userId: by.userId, role: 'PLAYER' }]), ownersOf(campaignId, rows)]);
  const told = new Map(projectEffects(rows, { isGm: false, role: 'PLAYER', userId: by.userId }, seen.get(by.userId) ?? null, owners).map((v) => [v.id, v.effect.source.name]));
  const unnamed = new Set(rows.flatMap((row) => (readEffects([row.effect]) ?? []).map((e) => e.source.name).filter((name) => told.get(row.id) !== name)));
  return terms.some((t) => unnamed.has(t.label)) ? undefined : terms;
}

/** The LevelRule of each of these readers for these rows, read once. */
async function levelRules(campaignId: string, rows: readonly SourceIds[], owners: ReadonlyMap<string, string>, readers: readonly HpReader[], seen: Map<string, Seen>): Promise<(viewer: Viewer) => LevelRule> {
  // Whose casts tell their level: the sheets each reader may read whole.
  const sources = new Map(rows.flatMap((r) => {
    const userId = owners.get(r.sourceCharacterId ?? '');
    return userId ? [[r.sourceCharacterId!, { id: r.sourceCharacterId!, userId }] as const] : [];
  }));
  const [{ whole }, numbers] = await Promise.all([sheetReadRule(campaignId, [...sources.values()], readers, seen), playersSeeNumbers(prisma, campaignId)]);
  return (viewer) => ({ numbers, readsWhole: (id) => sources.has(id) && whole(viewer, sources.get(id)!) });
}

/** `levelTold` for one row and one member, as `effects.state` tells it to them. */
export async function memberToldLevel(member: EffectMember, row: ActiveEffect): Promise<boolean> {
  if (member.role === 'GM') return true;
  const viewer = { isGm: false, userId: member.userId, role: member.role ?? 'PLAYER' };
  const [seen, owners] = await Promise.all([seenBy(member.campaignId, [viewer]), ownersOf(member.campaignId, [row])]);
  return levelTold(row, viewer, seen.get(member.userId) ?? null, owners, (await levelRules(member.campaignId, [row], owners, [viewer], seen))(viewer));
}

/**
 * Send the campaign's effects to the given sockets, or to every socket in
 * it, each as they may see them. Read afresh each time; a change that lands
 * while this reads starts its own send, and this one is dropped. `changed`:
 * a member is sent it only where their copy changed (websocket/changedOnly.ts).
 */
export async function sendEffectsState(io: Server, campaignId: string, only?: EffectsRecipient[], changed: ChangedOnly | undefined = only ? undefined : ChangedOnly.now()): Promise<void> {
  const sendNumber = only ? (sends.get(campaignId) ?? 0) : (sends.get(campaignId) ?? 0) + 1;
  if (!only) sends.set(campaignId, sendNumber);
  if (!only && !changed) owedToAll.add(campaignId);
  // Every change to the effects ends in a full send: hit points and sight follow them first (effectFollow.ts).
  if (!only) await followEffects(io, campaignId);
  const overtaken = () => (sends.get(campaignId) ?? 0) !== sendNumber;
  // Every change to what is in force ends in a send of the whole state: the place an ended effect's temporary hit points go.
  if (!only) await dropEndedEffectTempHp(io, campaignId);
  // An effect may change a speed (Haste, Slow), so a fight's order goes out again with the movement budgets (services/movement.ts). Before the
  // fight one may change the initiative bonus on the cards of the players who are asked (services/initiativeAsks.ts).
  const order = getCombatState(campaignId);
  if (!only && (order.active || order.asked?.length)) await resendInitiativeState(io, campaignId, changed);
  const recipients: EffectsRecipient[] = only ?? (await campaignSockets(io, campaignId)).map((s) => s as unknown as EffectsRecipient);
  if (recipients.length === 0) {
    if (!only) owedToAll.delete(campaignId);
    return;
  }
  // Dropping expired proposals changes what everyone sees, not only the one asking.
  if (!changed?.priming && (await dropExpired(campaignId)) > 0 && only) return sendEffectsState(io, campaignId);
  const rows = await prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
  if (overtaken()) return;
  const live = stillInCampaign(recipients, campaignId);
  const send = (r: EffectsRecipient, effects: EffectView[]) => {
    const passes = !changed || changed.passes(r, 'effects.state', { effects });
    if (passes || (!changed?.priming && owedToAll.has(campaignId))) r.emit('effects.state', { effects });
  };
  if (rows.length === 0) {
    for (const r of live) send(r, []);
    if (!only) owedToAll.delete(campaignId);
    return;
  }
  const players = live.filter((r) => r.role !== 'GM' && r.userId).map((r) => ({ userId: r.userId as string, role: r.role ?? 'PLAYER' }));
  const sheets = rows.flatMap((r) => [r.targetCharacterId, r.sourceCharacterId, readEffects([r.effect])?.[0]?.markTargetId]);
  const [seen, owners, namesOf] = await Promise.all([seenBy(campaignId, players), ownersOf(campaignId, rows), sheetIdsSentTo(campaignId, players, sheets)]);
  const levelsOf = await levelRules(campaignId, rows, owners, players, seen);
  const heldEnds = players.length > 0 && rows.some((r) => isHold(r, readEffects([r.effect])?.[0])) ? await heldSideEnds(campaignId) : undefined;
  if (overtaken()) return;
  for (const r of live) {
    if (r.role === 'GM') send(r, projectEffects(rows, { isGm: true, userId: r.userId, role: 'GM' }, null, owners));
    else if (r.userId) {
      const viewer = { isGm: false, userId: r.userId, role: r.role ?? 'PLAYER' };
      send(r, projectEffects(rows, viewer, seen.get(r.userId) ?? null, owners, namesOf(viewer), levelsOf(viewer), heldEnds));
    }
  }
  if (!only) owedToAll.delete(campaignId);
}

/**
 * Temporary hit points an effect granted (Heroism, False Life) go when it ends, however it ended:
 * by hand, its rounds, a rest, a dropped concentration, its creature gone. A character's sheet
 * marks the grant it holds (`hp.temporaryFrom`, written by grantCharacterTemporaryHp); a mark whose
 * row is no longer there is an ended effect's, and tempHpAfterEffectEnds says what stays: nothing
 * of the grant, or the larger points another source has given since. Under each row's lock, read
 * afresh; sent as `character.hp.updated`. Never fails the change it follows.
 */
export async function dropEndedEffectTempHp(io: Server, campaignId: string): Promise<void> {
  await bestEffort('effects.tempHp.end', async () => {
    const sheets = await prisma.character.findMany({ where: { campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, data: true } });
    const marked = sheets.flatMap((c) => {
      const grant = tempHpGrantOf((c.data as { hp?: unknown } | null)?.hp);
      return grant ? [{ id: c.id, effectId: grant.effectId }] : [];
    });
    if (marked.length === 0) return;
    const live = new Set((await prisma.activeEffect.findMany({ where: { campaignId, id: { in: marked.map((m) => m.effectId) } }, select: { id: true } })).map((r) => r.id));
    for (const { id, effectId } of marked.filter((m) => !live.has(m.effectId))) {
      const ended = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${id} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id }, select: { data: true } });
        const data = fresh?.data as { hp?: { maximum?: unknown; current?: unknown; temporary?: unknown } } | null;
        const after = data?.hp ? tempHpAfterEffectEnds(data.hp, effectId) : null;
        if (!after) return false;
        await tx.character.update({ where: { id }, data: { data: toJson({ ...data, hp: after }) } });
        return true;
      });
      if (ended) await emitHitPoints(io, campaignId, id);
    }
  });
}

/** The same from a place with no socket server in hand, and never failing the change that called it: the next change or a client's request catches everyone up. */
export async function resendEffects(campaignId: string, io?: Server, changed?: ChangedOnly): Promise<void> {
  await bestEffort('effects.state', async () => {
    await sendEffectsState(io ?? getSocketInstance(), campaignId, undefined, changed);
  });
}

// ── Apply ──

type Target = { characterId: string; controlled: boolean } | { tokenId: string; controlled: boolean };

/** Every token on the campaign's maps, as stored (GM only: a player is sent the current map's alone). */
async function campaignTokens(campaignId: string, tx: Prisma.TransactionClient | typeof prisma = prisma): Promise<Map<string, { id: string; characterId?: string | null; controlledBy?: string | null }>> {
  const maps = await tx.map.findMany({ where: { campaignId }, select: { tokens: true } });
  return new Map(maps.flatMap((m) => readTokens(m.tokens)).map((t) => [t.id, t]));
}

/** Which of these characters belong to the campaign. */
async function campaignCharacters(campaignId: string, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const found = await prisma.character.findMany({ where: { id: { in: ids }, campaignId }, select: { id: true, userId: true } });
  return new Map(found.map((c) => [c.id, c.userId]));
}

/** Whether a member may name this token of the map shown: the GM any, anyone else one they are sent, as a shape too. The same work whatever the id is. */
export async function mayName(member: EffectMember, tokenId: string): Promise<boolean> {
  if (member.role === 'GM') return true;
  return (await seenBy(member.campaignId, [{ userId: member.userId, role: member.role ?? 'SPECTATOR' }])).get(member.userId)?.sent.has(tokenId) === true;
}

/**
 * The targets as rows will name them: a character where the token is bound
 * to one of this campaign's (an effect on a character shows on every token of
 * it), else the token. For a player, only what they are sent: each target
 * must be a token they see whole or a character they own or see a token of.
 * `controlled` is whether the person acting controls it. `by` 'sent': every token they are sent, an obscured one too.
 */
export async function resolveTargets(member: EffectMember, targets: EffectApply['targets'], by: 'tokenIds' | 'sent' = 'tokenIds'): Promise<EffectOutcome<{ targets: Target[] }>> {
  const gm = member.role === 'GM';
  const characterIds = [...new Set(targets.flatMap((t) => ('characterId' in t ? [t.characterId] : [])))];
  const tokenIds = targets.flatMap((t) => ('tokenId' in t ? [t.tokenId] : []));
  const seen = gm ? null : (await seenBy(member.campaignId, [{ userId: member.userId, role: member.role ?? 'PLAYER' }])).get(member.userId) ?? null;
  const rawTokens = gm ? (tokenIds.length ? await campaignTokens(member.campaignId) : new Map()) : seen?.raw ?? new Map();
  const bound = tokenIds.flatMap((id) => (rawTokens.get(id)?.characterId ? [rawTokens.get(id)!.characterId as string] : []));
  const owners = await campaignCharacters(member.campaignId, [...new Set([...characterIds, ...bound])]);

  const out = new Map<string, Target>();
  for (const t of targets) {
    if ('characterId' in t) {
      const owner = owners.get(t.characterId);
      // A player is told the same of a character that is not there and one they are not sent.
      if (!gm && (owner === undefined || (!playsSheet(member.userId, { id: t.characterId, userId: owner }) && !seen?.characterIds.has(t.characterId)))) return refuse('You cannot see that character');
      if (owner === undefined) return refuse('Character not found');
      out.set(`c:${t.characterId}`, { characterId: t.characterId, controlled: gm || playsSheet(member.userId, { id: t.characterId, userId: owner }) });
      continue;
    }
    const token = rawTokens.get(t.tokenId);
    // The same answer for a token that is not there, one on another map and one they are not sent.
    if (!gm && (!token || !seen?.[by].has(t.tokenId))) return refuse('You cannot see that token');
    if (!token) return refuse('Token not found');
    const characterId = token.characterId && owners.has(token.characterId) ? token.characterId : null;
    if (characterId) {
      out.set(`c:${characterId}`, { characterId, controlled: gm || playsSheet(member.userId, { id: characterId, userId: owners.get(characterId)! }) || playsToken(member.userId, token) });
    } else {
      out.set(`t:${t.tokenId}`, { tokenId: t.tokenId, controlled: gm || playsToken(member.userId, token) });
    }
  }
  return { ok: true, targets: [...out.values()] };
}

/** The campaign's `effects` automation mode; `suggest` where it never set one. `db`: the caller's transaction, which must not wait for another connection. */
export async function campaignEffectsMode(campaignId: string, db: Pick<Prisma.TransactionClient, 'campaign'> = prisma): Promise<'auto' | 'suggest' | 'manual'> {
  const campaign = await db.campaign.findUnique({ where: { id: campaignId }, select: { automation: true } });
  const mode = (campaign?.automation as { effects?: unknown } | null | undefined)?.effects;
  return mode === 'auto' || mode === 'manual' ? mode : 'suggest';
}

const onTargetOf = (t: Target) => ('characterId' in t ? { targetCharacterId: t.characterId } : { targetTokenId: t.tokenId });

/** The start of a `source.id` that says how a creature was named (services/featureSave.ts immunityNamed). */
export const NAMED = 'named:';
/** The same of an effect a feature's use gives (services/featureHeal.ts giveEffect), new with every use; `ONLY`: one that only the last use of holds. */
export const GIVEN = `${NAMED}given:`;
/** One that ends with the rage of who gave it (services/frenzy.ts). */
export const GIVEN_IN_RAGE = `${GIVEN}rage:`;
export const GIVEN_ONLY = `${NAMED}only:`;
export const GIVEN_ONLY_IN_RAGE = `${GIVEN_ONLY}rage:`;
const givenOnly = ({ source }: Effect): boolean => source.kind === 'feature' && !!source.id?.startsWith(GIVEN_ONLY);
const isGiven = (effect: Effect): boolean => givenOnly(effect) || (effect.source.kind === 'feature' && !!effect.source.id?.startsWith(GIVEN));

/**
 * The rows in force that a spell from this source takes the place of on these targets: the same effect name, from a spell
 * that runs too. None for an effect with no source named: nobody can say it is the same caster. An effect a feature gives takes
 * the place of that feature's from an earlier use, on every creature where only the last use holds.
 */
export async function sameSpellRows(
  tx: Prisma.TransactionClient,
  campaignId: string,
  { sourceCharacterId, sourceTokenId }: Pick<ActiveEffect, 'sourceCharacterId' | 'sourceTokenId'>,
  effect: Effect,
  targets: Prisma.ActiveEffectWhereInput[],
): Promise<ActiveEffect[]> {
  const given = isGiven(effect);
  if (targets.length === 0 || !(given || isRunningSpell(effect)) || !(sourceCharacterId || sourceTokenId)) return [];
  const rows = await tx.activeEffect.findMany({
    where: { ...inForce(campaignId), sourceCharacterId, sourceTokenId, effect: { path: ['name'], equals: effect.name }, ...(!givenOnly(effect) && { OR: targets }) },
    orderBy: { createdAt: 'asc' },
  });
  return rows.filter((row) => readEffects([row.effect])?.some(given ? ({ source }) => source.kind === 'feature' && source.id !== effect.source.id : isRunningSpell));
}

/** Whether an immunity knows of another name of the creature than the one there, or an effect came with another hit, cast or state (moments.ts cameWith): that is news, never the same request again. */
const namedOtherwise = (stored: unknown, { source }: Effect): boolean => (!!source.id?.startsWith(NAMED) || !!source.id?.startsWith(cameWith(''))) && (stored as Effect).source.id !== source.id;

/** Whether a stored effect is the one being applied, whatever its mark: a spell cast at another level is another. */
function sameCast(stored: unknown, effect: Effect): boolean {
  const unmarked = (e: unknown) => ({ ...(JSON.parse(JSON.stringify(e)) as object), markTargetId: undefined });
  return isDeepStrictEqual(unmarked(stored), unmarked(effect));
}

/** The mark a spell keeps from the rows it replaces, where it needs one and was given none (Hunter's Mark cast again). */
function keptMark(effect: Effect, replaced: readonly ActiveEffect[]): { markTargetId?: string } {
  if (effect.markTargetId || !marks(effect)) return {};
  const markTargetId = replaced.map((row) => readEffects([row.effect])?.[0]?.markTargetId).filter(Boolean).pop();
  return markTargetId ? { markTargetId } : {};
}

const CONTROLLED = 'An effect already controls that creature. End it or give it back first.';

/**
 * Temporary hit points a replaced row granted stay: their mark (`hp.temporaryFrom`) names the row that takes its place, so
 * the end of the old one drops nothing and the new grant counts only where it is more. Called before the rows are written:
 * a sheet is locked before the effects everywhere else too (a failed concentration save). The sheets written, to be sent.
 */
async function keepTempHp(tx: Prisma.TransactionClient, replaced: readonly ActiveEffect[], newIdOf: (row: ActiveEffect) => string): Promise<Character[]> {
  const granted = (data: unknown) => {
    const grant = tempHpGrantOf((data as { hp?: unknown } | null)?.hp);
    const row = grant && replaced.find((r) => r.id === grant.effectId);
    return row ? { ...grant, effectId: newIdOf(row) } : null;
  };
  const sheets = await tx.character.findMany({ where: { id: { in: replaced.flatMap((r) => r.targetCharacterId ?? []) } }, select: { id: true, data: true }, orderBy: { id: 'asc' } });
  const written: Character[] = [];
  for (const { id } of sheets.filter((c) => granted(c.data))) {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${id} FOR UPDATE`;
    const data = (await tx.character.findUnique({ where: { id }, select: { data: true } }))?.data as { hp?: object } | undefined;
    const temporaryFrom = granted(data);
    if (temporaryFrom) written.push(await tx.character.update({ where: { id }, data: { data: toJson({ ...data, hp: { ...data?.hp, temporaryFrom } }) } }));
  }
  return written;
}

/** Send the sheets keepTempHp wrote: an open one saved with the old mark would lose the points. */
const sendKept = (campaignId: string, sheets: readonly Character[]): Promise<void> =>
  bestEffort('effects.tempHp.kept', async () => {
    for (const sheet of sheets) await emitCharacterUpdated(campaignId, sheet, { characterId: sheet.id, tokensChanged: false });
  });

/** What runs in the transaction that puts an effect on: with the ids in force, those this call made (none for the same request again) and the rows they took the place of. */
export type WithinApply = (tx: Prisma.TransactionClient, applied: readonly string[], created: readonly string[], replaced: readonly ActiveEffect[]) => Promise<void>;

/** The effect with a ward's points as a number, worked out on the sheet of who puts it on (model.ts `absorb`). */
async function withPointsSet<E extends Pick<Effect, 'modifiers'>>(campaignId: string, effect: E, sourceCharacterId: string | null): Promise<E> {
  const ward = pointWard(effect);
  if (!ward || typeof ward.points === 'number') return effect;
  const source = sourceCharacterId ? await prisma.character.findFirst({ where: { id: sourceCharacterId, campaignId }, select: { data: true, gameSystem: true } }) : null;
  const points = Math.max(0, formulaValue(ward.points, source && sheetAsRead(source.gameSystem, source.data)));
  return { ...effect, modifiers: effect.modifiers.map((m) => (m === ward ? { ...ward, points } : m)) };
}

/**
 * Put an effect on its targets. Answers the ids of the rows in force and of
 * those held for the GM. Who may is in the file's head; a refusal changes
 * nothing, and the rows of one call are created together.
 */
export async function applyEffect(io: Server, member: EffectMember, data: EffectApply, /** Run last in the transaction that creates the rows, with the ids in force: a throw takes them back (services/combatEvents.ts landed). */ within?: WithinApply, /** As sendEffectsState's. */ changed?: ChangedOnly): Promise<EffectOutcome<{ applied: string[]; pending: string[]; created: string[] }>> {
  const gm = member.role === 'GM';
  if (member.role === 'SPECTATOR') return refuse('Spectators cannot apply effects');
  if (!gm && data.hidden) return refuse('Only the DM can apply a hidden effect');
  if (!gm && (data.sourceTokenId || data.clockTokenId)) return refuse('Only the DM can name a source token or a clock');
  // Control goes only from the DM, to a player of the campaign or the DM (services/effectControl.ts).
  if (data.control && !gm) return refuse('Only the DM can hand over control of a creature');
  for (const user of [data.control?.controlledBy, data.control?.returnsTo]) {
    if (user && !(await canHoldTokens(member.campaignId, user))) return refuse('Control goes only to a player of this campaign, or the DM');
  }

  // The source, where the GM may name any creature of the campaign and a player only a character of their own.
  let sourceCharacterId = data.sourceCharacterId ?? null;
  let sourceTokenId = data.sourceTokenId ?? null;
  if (!gm && !sourceCharacterId) return refuse('Name the character the effect comes from (sourceCharacterId)');
  if (sourceCharacterId) {
    const source = await prisma.character.findFirst({ where: { id: sourceCharacterId, campaignId: member.campaignId }, select: { userId: true } });
    if (!source) return refuse('Character not found');
    if (!gm && (!playsSheet(member.userId, { id: sourceCharacterId, userId: source.userId }) || !(await ownerStillIn(source.userId, member.campaignId)))) return refuse('You can only apply effects from your own character');
  }
  if (sourceTokenId) {
    const token = (await campaignTokens(member.campaignId)).get(sourceTokenId);
    if (!token) return refuse('Token not found');
    // A token bound to a character of the campaign is that character.
    if (!sourceCharacterId && token.characterId && (await campaignCharacters(member.campaignId, [token.characterId])).has(token.characterId)) {
      sourceCharacterId = token.characterId;
      sourceTokenId = null;
    }
  }

  const resolved = await resolveTargets(member, data.targets);
  if (!resolved.ok) return resolved;
  // A disease a spell puts on (Contagion) finds no hold on who is immune to one.
  if (isPoisonOrDisease(data.effect) && data.effect.source.kind === 'spell') {
    for (const t of resolved.targets) {
      const by = await diseaseImmunity(member.campaignId, 'characterId' in t ? { characterId: t.characterId } : { tokenId: t.tokenId });
      if (by) return refuse(member.role === 'GM' ? `Immune to disease (${by})` : 'That creature cannot have this disease');
    }
  }
  // One controlling effect at a time on a creature, so its tokens go back to the one they came from.
  if (data.control && (await prisma.activeEffect.count({
    where: { ...inForce(member.campaignId), control: { not: Prisma.DbNull }, OR: resolved.targets.map((t) => ('characterId' in t ? { targetCharacterId: t.characterId } : { targetTokenId: t.tokenId })) },
  })) > 0) return refuse(CONTROLLED);
  // The mark is the server's to set, from a creature this member may name.
  const { markTargetId: _sent, ...sent } = data.effect;
  // A concentration named beside the effect is the effect's own: the rules read it there (isRunningSpell).
  const effect = { ...(await withPointsSet(member.campaignId, sent, sourceCharacterId)), ...(data.concentration && { concentration: true }) };
  if (data.markTarget) {
    if (!marks(effect)) return refuse('That effect marks no target');
    const mark = await resolveTargets(member, [data.markTarget]);
    if (!mark.ok) return mark;
    (effect as Effect).markTargetId = targetId(mark.targets[0]);
  }

  const holder = data.concentration || data.effect.concentration || (data.effect.duration && 'until' in data.effect.duration && data.effect.duration.until === 'concentration')
    ? sourceCharacterId ?? sourceTokenId
    : null;
  if ((data.concentration || data.effect.concentration) && !holder) return refuse('A concentration effect needs a source: sourceCharacterId or sourceTokenId');

  // Whose turn start counts the rounds down: the caster's, else the one named.
  const combatants = getCombatState(member.campaignId).combatants;
  const casting = combatants.find((c) => (sourceTokenId && c.tokenId === sourceTokenId) || (sourceCharacterId && c.characterId === sourceCharacterId));
  const clockTokenId = data.clockTokenId ?? casting?.tokenId ?? sourceTokenId ?? null;
  const rounds = data.effect.duration && 'rounds' in data.effect.duration ? data.effect.duration.rounds : null;

  const mode = gm ? 'auto' : await campaignEffectsMode(member.campaignId);
  const foreign = resolved.targets.filter((t) => !t.controlled);
  if (!gm && foreign.length > 0 && mode === 'manual') return refuse('This campaign keeps effects on other creatures by hand. Ask the DM.');
  const pendingFor = (t: Target) => !gm && !t.controlled && mode === 'suggest';

  const applied: string[] = [];
  const pending: string[] = [];
  // The rows this call put on; `applied` and `pending` also name a repeat's rows already there.
  const created: string[] = [];
  let dropped = 0;
  const ended: EndedRow[] = [];
  let kept: Character[] = [];
  const outcome = await prisma.$transaction(async (tx) => {
    // One apply at a time per campaign, so the repeat check and the per-target count see the rows the one before wrote.
    await holdOwnerCreates(tx, 'activeEffect', member.campaignId);
    // Expired proposals count toward neither limit.
    dropped = await dropExpired(member.campaignId, tx);
    // The same request again: its rows stand, nothing is added (5E: the same effect from the same source does not stack).
    // A running spell with a source at another level is a new cast, and takes the old one's place below (sameSpellRows).
    const recast = isRunningSpell(effect) && !!(sourceCharacterId || sourceTokenId);
    const repeats = (await tx.activeEffect.findMany({
      where: {
        campaignId: member.campaignId, sourceCharacterId, sourceTokenId, appliedById: member.userId,
        createdAt: { gte: new Date(Date.now() - APPLY_REPEAT_MS) }, effect: { path: ['name'], equals: effect.name },
        OR: resolved.targets.map((t) => ('characterId' in t ? { targetCharacterId: t.characterId } : { targetTokenId: t.tokenId })),
      },
      select: { id: true, pending: true, targetCharacterId: true, targetTokenId: true, effect: true },
    })).filter((r) => (!recast || sameCast(r.effect, effect)) && !namedOtherwise(r.effect, effect));
    const repeatOf = (t: Target) => repeats.find((r) => ('characterId' in t ? r.targetCharacterId === t.characterId : r.targetTokenId === t.tokenId));
    for (const r of repeats) (r.pending ? pending : applied).push(r.id);
    const targets = resolved.targets.filter((t) => !repeatOf(t));
    if (targets.length === 0) {
      await within?.(tx, applied, created, []);
      return { ok: true } as const;
    }
    const replaced = await sameSpellRows(tx, member.campaignId, { sourceCharacterId, sourceTokenId }, effect, targets.filter((t) => !pendingFor(t)).map(onTargetOf));
    if (replaced.some((r) => r.control)) return refuse(CONTROLLED);
    for (const t of targets) {
      if ((await tx.activeEffect.count({ where: { campaignId: member.campaignId, id: { notIn: replaced.map((r) => r.id) }, ...onTargetOf(t) } })) >= EFFECTS_PER_TARGET_MAX) return refuse(`A creature carries at most ${EFFECTS_PER_TARGET_MAX} effects`);
    }
    const wantsPending = targets.filter(pendingFor).length;
    if (wantsPending > 0) {
      const waiting = await tx.activeEffect.count({ where: { campaignId: member.campaignId, appliedById: member.userId, pending: true } });
      if (waiting + wantsPending > PENDING_PER_USER_MAX) return refuse('You have too many effects waiting for the DM. Wait for an answer first.');
    }
    const rows = targets.map((t): Prisma.ActiveEffectCreateManyInput => {
      const isPending = pendingFor(t);
      const id = randomUUID();
      (isPending ? pending : applied).push(id);
      if (!isPending) created.push(id);
      const replacedHere = replaced.filter((r) => ('characterId' in t ? r.targetCharacterId === t.characterId : r.targetTokenId === t.tokenId));
      return {
        id,
        campaignId: member.campaignId,
        ...onTargetOf(t),
        sourceCharacterId,
        sourceTokenId,
        appliedById: member.userId,
        concentrationOf: holder,
        clockTokenId,
        remainingRounds: rounds,
        // The DM's cast over a hidden row stays hidden: casting it again from the sheet's spell list does not reveal it.
        hidden: gm && (data.hidden === true || replacedHere.some((r) => r.hidden)),
        pending: isPending,
        effect: { ...effect, ...keptMark(effect, replacedHere) } as unknown as Prisma.InputJsonValue,
        ...(data.control && {
          control: { controlledBy: data.control.controlledBy, ...(data.control.returnsTo !== undefined && { returnsTo: data.control.returnsTo }), endsOnDamage: data.control.endsOnDamage === true },
          controlRounds: data.control.rounds ?? null,
        }),
      };
    });
    const newRow = (old: ActiveEffect) => rows.find((r) => r.targetCharacterId === old.targetCharacterId);
    kept = await keepTempHp(tx, replaced.filter(newRow), (old) => newRow(old)!.id as string);
    await tx.activeEffect.createMany({ data: rows });
    const endReplaced = () => endRows(tx, { id: { in: replaced.map((r) => r.id) } }, ended);
    // What a feature's use writes on its user's sheet comes before the older rows, as everywhere (keepTempHp).
    if (replaced.length > 0 && !isGiven(effect)) await endReplaced();
    await within?.(tx, applied, created, replaced);
    if (replaced.length > 0 && isGiven(effect)) await endReplaced();
    return { ok: true } as const;
  });
  // A refusal commits the drop too: tell the campaign.
  if (!outcome.ok && dropped === 0) return outcome;
  // The tokens change hands before the state goes out: who controls them decides what each is sent.
  if (outcome.ok) await takeControl(member.campaignId, created);
  await sendKept(member.campaignId, kept);
  await resendEffects(member.campaignId, io, changed);
  await clearReplaced(ended);
  // The conditions the effect gives, on the targets it is in force on (services/effectConditions.ts).
  if (outcome.ok) await setEffectConditions(io, member.campaignId, created);
  if (outcome.ok) await startAuras(io, member.campaignId, created);
  return outcome.ok ? { ok: true, applied, pending, created } : outcome;
}

/** An effect in force that gives an aura (a generic aura from a spell), or a state an aura waits for, starts it at once (services/areaZones.ts); a Silence ends the states it silences. */
export const startAuras = (io: Server, campaignId: string, ids: readonly string[]): Promise<void> => bestEffort('areas.auras', async () => {
  if (ids.length === 0) return;
  await startPlanes(io, campaignId, ids);
  const rows = await prisma.activeEffect.findMany({ where: { campaignId, id: { in: [...ids] } }, select: { targetCharacterId: true, targetTokenId: true, effect: true, hidden: true } });
  for (const { targetCharacterId, targetTokenId, effect, hidden } of rows) {
    if (!isSilence((effect ?? {}) as { name?: unknown })) continue;
    await endStates(io, campaignId, targetCharacterId ? { characterId: targetCharacterId } : { tokenId: targetTokenId! }, 'silenced', hidden);
  }
  await aurasAfterEffects(io, campaignId, rows);
});

/** What only the replaced rows had put on their targets comes off; no end hook runs (Haste's lethargy), as the spell goes on. */
const clearReplaced = (ended: readonly EndedRow[]): Promise<void> => (ended.length > 0 ? clearEffectConditions(ended, { endHooks: false, concentration: false }) : Promise.resolve());

/**
 * The caster's own effect of a countered cast goes, as if it had never been put on: the rows it took the place of come back,
 * fewer the rounds gone by, and the caster keeps the lower of the temporary hit points it has now and had before. Nothing
 * comes back for a row that ended meanwhile (its concentration lost, taken off, cast again). `concentrates`: the caster still
 * concentrates on the spell, which this cast began anew, so what the older concentration held stays gone. `characterId` null:
 * a stat block creature's, whose rows alone go and come back.
 */
export async function takeBackCastEffect(io: Server, campaignId: string, characterId: string | null, cast: NonNullable<CombatAnnounced['castEffect']>, concentrates: boolean): Promise<void> {
  const ended: EndedRow[] = [];
  const back: string[] = [];
  const sheet = await prisma.$transaction(async (tx) => {
    await holdOwnerCreates(tx, 'activeEffect', campaignId);
    if (characterId) await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const data = (characterId ? await tx.character.findUnique({ where: { id: characterId }, select: { data: true } }) : null)?.data as { hp?: { temporary?: unknown; temporaryFrom?: unknown } } | undefined;
    const own = characterId !== null && cast.rows.includes(tempHpGrantOf(data?.hp)?.effectId ?? '');
    const { temporaryFrom: _mark, ...hp } = data?.hp ?? {};
    const written = own && (await tx.character.update({
      where: { id: characterId },
      data: { data: toJson({ ...data, hp: { ...hp, temporary: Math.min(Number(hp.temporary) || 0, cast.temporary), ...(cast.grant && { temporaryFrom: cast.grant }) } }) },
    }));
    const standing = await tx.activeEffect.findMany({ where: { campaignId, id: { in: cast.rows } } });
    for (const { control: _control, ...old } of cast.replaced as unknown as ActiveEffect[]) {
      const now = standing.find((r) => r.targetCharacterId === old.targetCharacterId && r.targetTokenId === old.targetTokenId);
      if (!now || (concentrates && old.concentrationOf)) continue;
      const { duration } = now.effect as unknown as Effect;
      const gone = duration && 'rounds' in duration ? duration.rounds - (now.remainingRounds ?? duration.rounds) : 0;
      if (old.remainingRounds !== null && old.remainingRounds <= gone) continue;
      await tx.activeEffect.create({ data: { ...old, effect: old.effect as Prisma.InputJsonValue, setConditions: [], remainingRounds: old.remainingRounds === null ? null : old.remainingRounds - gone } });
      back.push(old.id);
    }
    await endRows(tx, { campaignId, id: { in: cast.rows } }, ended);
    return written || null;
  });
  if (sheet && characterId) {
    await sendKept(campaignId, [sheet]);
    await emitHitPoints(io, campaignId, characterId);
  }
  await resendEffects(campaignId, io);
  await clearReplaced(ended);
  await setEffectConditions(io, campaignId, back);
  await startAuras(io, campaignId, back);
}

// ── Mark ──

/** Whether an effect carries a rider that holds only against its mark (Hunter's Mark), which can be moved. */
const movesMark = (effect: Pick<Effect, 'modifiers'>): boolean => effect.modifiers.some((m) => m.kind === 'rider' && m.rider.onlyMarked === true);
/** Whether an effect names a creature it holds against: such a rider, or a state's (states.ts namesFoe). */
const marks = (effect: Pick<Effect, 'modifiers' | 'inState'>): boolean => movesMark(effect) || namesFoe(effect);
/** A state that names a creature, and none now: it may name another. */
const markFree = (effect: Effect): boolean => namesFoe(effect) && !effect.markTargetId;
const targetId = (t: Target): string => ('characterId' in t ? t.characterId : t.tokenId);

/**
 * Move an effect's mark to another creature (Hunter's Mark: a bonus action
 * once the marked one drops to 0 hit points; when is the player's to judge).
 * Whoever may end the effect may move it, onto a creature they may name.
 */
export async function markEffect(io: Server, member: EffectMember, id: string, target: EffectApply['targets'][number]): Promise<EffectOutcome<{ markTargetId: string }>> {
  const row = await prisma.activeEffect.findFirst({ where: { id, campaignId: member.campaignId } });
  if (!row || (row.hidden && member.role !== 'GM')) return refuse('Effect not found');
  if (!(await mayEnd(member, row))) return refuse('You cannot move that mark');
  const effect = readEffects([row.effect])?.[0];
  // A state that names a creature only once that one fell (unconsciousStates.ts endStatesAgainst).
  if (!effect || !(movesMark(effect) || markFree(effect))) return refuse('That effect marks no target');
  const resolved = await resolveTargets(member, [target]);
  if (!resolved.ok) return resolved;
  const markTargetId = targetId(resolved.targets[0]);
  // That key alone: the row read above may be older than what stands there now.
  const count = await prisma.$executeRaw`UPDATE "ActiveEffect" SET "effect" = jsonb_set("effect", '{markTargetId}', to_jsonb(${markTargetId}::text)) WHERE "id" = ${id} AND "campaignId" = ${member.campaignId}`;
  if (count === 0) return refuse('Effect not found');
  await resendEffects(member.campaignId, io);
  // Answered as the row is sent to them (projectEffects): a sheet a token does not name to them goes as the token they picked.
  if (member.role === 'GM' || !('tokenId' in target)) return { ok: true, markTargetId };
  const seen = (await seenBy(member.campaignId, [{ userId: member.userId, role: member.role ?? 'PLAYER' }])).get(member.userId);
  const named = !nameKept(seen, target.tokenId) && (await sheetIdsSentTo(member.campaignId, [member], [markTargetId]))(member)(markTargetId);
  return { ok: true, markTargetId: markTargetId === target.tokenId || named ? markTargetId : target.tokenId };
}

// ── End ──

/** Whether the row is this player's own doing: their character's, or a creature's whose token they control. */
export async function isSource(member: EffectMember, row: Pick<ActiveEffect, 'sourceCharacterId' | 'sourceTokenId'>, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<boolean> {
  if (member.role !== 'PLAYER') return false;
  return (!!row.sourceCharacterId && !!(await db.character.findFirst({ where: { id: row.sourceCharacterId, campaignId: member.campaignId, ...playedBy(member.userId) }, select: { id: true } })))
    || (!!row.sourceTokenId && playsToken(member.userId, (await campaignTokens(member.campaignId, db)).get(row.sourceTokenId)));
}

/** Whether `member` may end (decline, for a pending one) this row. */
export async function mayEnd(member: EffectMember, row: ActiveEffect, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<boolean> {
  if (member.role === 'SPECTATOR') return false;
  if (member.role === 'GM') return true;
  if (isSpellForm(row)) return isSource(member, row, db);
  // Of a character's effect its players speak, below: a stand-in who applied it does no more once their turn is over.
  if (row.appliedById === member.userId && !row.sourceCharacterId) return true;
  const characterIds = [row.sourceCharacterId, row.targetCharacterId].filter((id): id is string => !!id);
  if (characterIds.length && (await db.character.findFirst({ where: { id: { in: characterIds }, campaignId: row.campaignId, ...playedBy(member.userId) }, select: { id: true } }))) return true;
  if (row.targetTokenId) return playsToken(member.userId, (await campaignTokens(row.campaignId, db)).get(row.targetTokenId));
  return false;
}

/** End one effect: the person must be one who may. */
export async function endEffect(io: Server, member: EffectMember, id: string): Promise<EffectOutcome> {
  const row = await prisma.activeEffect.findFirst({ where: { id, campaignId: member.campaignId } });
  if (!row) return refuse('Effect not found');
  const effect = readEffects([row.effect])?.[0];
  if (effect?.source.kind === 'area' && !(member.role === 'GM' && readConditionSource(effect.source.id))) return refuse('It ends when the creature leaves the area, or the area ends');
  // The clock of a summoned creature takes its token with it (services/summons.ts): the DM's alone, whoever controls the creature. So is who can breathe (services/suffocating.ts).
  const hold = member.role === 'PLAYER' && isHold(row, effect);
  const grappler = hold && (await isSource(member, row));
  if (!grappler) {
    if (!(await mayEnd(member, row)) || (member.role !== 'GM' && (isSummonClock(row) || isSuffocating(row)))) return refuse('You cannot end that effect');
    if (hold && !(await heldSideEnds(member.campaignId))(row)) return refuse('Only the one who grapples can let go.');
  }
  const { count } = await prisma.activeEffect.deleteMany({ where: { id, campaignId: member.campaignId } });
  await resendEffects(member.campaignId, io);
  if (count > 0) await clearEffectConditions([row]);
  return { ok: true };
}

/** The GM accepts a player's proposal: it is in force from now. */
export async function acceptEffect(io: Server, member: EffectMember, id: string): Promise<EffectOutcome> {
  if (member.role !== 'GM') return refuse('Only the DM can accept an effect');
  if ((await prisma.activeEffect.deleteMany({ where: { id, ...expired(member.campaignId) } })).count > 0) {
    await resendEffects(member.campaignId, io);
    return refuse('That proposal has expired.');
  }
  const ended: EndedRow[] = [];
  let kept: Character[] = [];
  const gone = new Error('the proposal went while it was accepted');
  const outcome = await prisma.$transaction(async (tx): Promise<EffectOutcome> => {
    // The lock of applyEffect: an apply at the same moment sees this row in force, or this sees the apply's.
    await holdOwnerCreates(tx, 'activeEffect', member.campaignId);
    const row = await tx.activeEffect.findFirst({ where: { id, campaignId: member.campaignId, pending: true } });
    if (!row) return refuse('That effect is not waiting for you');
    const effect = readEffects([row.effect])?.[0];
    const target = row.targetCharacterId ? { targetCharacterId: row.targetCharacterId } : { targetTokenId: row.targetTokenId };
    const replaced = effect ? await sameSpellRows(tx, member.campaignId, row, effect, [target]) : [];
    if (replaced.some((r) => r.control)) return refuse(CONTROLLED);
    if (effect && replaced.length > 0) {
      kept = await keepTempHp(tx, replaced.filter((r) => r.targetCharacterId === row.targetCharacterId), () => id);
      // Both rows in one statement, as endConcentration takes them (it holds no campaign lock): neither waits for the other with one in hand.
      const held = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "ActiveEffect" WHERE id IN (${Prisma.join([...replaced.map((r) => r.id), id])}) FOR UPDATE`;
      // Declined meanwhile: thrown, so the mark moved above goes back.
      if (!held.some((r) => r.id === id)) throw gone;
      await endRows(tx, { id: { in: replaced.map((r) => r.id) } }, ended);
    }
    const { count } = await tx.activeEffect.updateMany({
      where: { id, pending: true },
      data: { pending: false, ...(effect && replaced.length > 0 && { effect: { ...(row.effect as object), ...keptMark(effect, replaced) } as Prisma.InputJsonValue }) },
    });
    return count > 0 ? { ok: true } : refuse('That effect is not waiting for you');
  }).catch((error: unknown) => {
    if (error === gone) return refuse('That effect is not waiting for you');
    throw error;
  });
  if (!outcome.ok) return outcome;
  await sendKept(member.campaignId, kept);
  await resendEffects(member.campaignId, io);
  await clearReplaced(ended);
  await setEffectConditions(io, member.campaignId, [id]);
  await startAuras(io, member.campaignId, [id]);
  return { ok: true };
}

/** The GM marks an effect DM only, or shows it to the table again: a DM-only one is sent to no player (projectEffects). */
export async function setEffectHidden(io: Server, member: EffectMember, id: string, hidden: boolean): Promise<EffectOutcome> {
  if (member.role !== 'GM') return refuse('Only the DM can hide an effect');
  const { count } = await prisma.activeEffect.updateMany({ where: { id, campaignId: member.campaignId }, data: { hidden } });
  if (count === 0) return refuse('Effect not found');
  await resendEffects(member.campaignId, io);
  // The hit points a player is told leave out what a hidden effect gives (services/sheetHp.ts hitPointsSent).
  const row = await prisma.activeEffect.findUnique({ where: { id }, select: ENDED_ROW_SELECT });
  if (row && !row.pending) {
    await hideEffectConditions(row);
    // What another's aura goes by (whom it spares, whom its holder frightens) may be known to the DM alone now, or to all.
    await bestEffort('areas.auras', () => aurasAfterEffects(io, member.campaignId, [row]));
  }
  if (row?.targetCharacterId) await emitHitPoints(io, member.campaignId, row.targetCharacterId);
  return { ok: true };
}

/**
 * Delete the rows `where` names; the count. Those with more to do
 * (endsWithWork) are added to `ended`, for the caller to clear once its
 * transaction commits (clearEffectConditions).
 */
export async function endRows(tx: Prisma.TransactionClient | typeof prisma, where: Prisma.ActiveEffectWhereInput, ended?: EndedRow[]): Promise<number> {
  const rows = await tx.activeEffect.findMany({ where, select: ENDED_ROW_SELECT });
  if (rows.length === 0) return 0;
  const { count } = await tx.activeEffect.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  ended?.push(...rows.filter(endsWithWork));
  return count;
}

/**
 * End every effect a concentration holds, on every character and token, in
 * the caller's transaction where it has one (a failed save ends it in the
 * same transaction as the sheet's own change). `holderId` is a characterId or
 * a tokenId. The count ended; the caller sends the state once it commits,
 * and clears the conditions of the rows put in `ended`.
 */
export async function endConcentration(campaignId: string, holderId: string, tx: Prisma.TransactionClient | typeof prisma = prisma, ended?: EndedRow[]): Promise<number> {
  return endRows(tx, { campaignId, concentrationOf: holderId }, ended);
}

/**
 * Tokens that are deleted take with them the effects on them, those their concentration held and the grapples they had
 * (a player's stands under their character: once that is on no map). Called with the tokens already off their maps.
 */
export async function endEffectsOfTokens(campaignId: string, gone: ReadonlyArray<{ id: string; characterId?: string | null }>, tx: Prisma.TransactionClient | typeof prisma = prisma, ended?: EndedRow[]): Promise<number> {
  if (gone.length === 0) return 0;
  const ids = gone.map((t) => t.id);
  const characterIds = gone.flatMap((t) => t.characterId ?? []);
  const sourced = await tx.activeEffect.findMany({ where: { campaignId, OR: [{ sourceTokenId: { in: ids } }, { sourceCharacterId: { in: characterIds } }] } });
  const left = sourced.length ? [...(await campaignTokens(campaignId, tx)).values()] : [];
  const holds = sourced.filter((r) => isHold(r, readEffects([r.effect])?.[0]) && grapplerGone(r, left)).map((r) => r.id);
  // A state against one of them (states.ts namesFoe) is over; against a character, once no token of it is left.
  const named = await tx.activeEffect.findMany({ where: { campaignId, OR: [...ids, ...characterIds].map((id) => ({ effect: { path: ['markTargetId'], equals: id } })) } });
  const standing = named.length && characterIds.length ? [...(await campaignTokens(campaignId, tx)).values()].filter((t) => !ids.includes(t.id)) : [];
  const against = named.filter((r) => {
    const effect = readEffects([r.effect])?.[0];
    return effect && namesFoe(effect) && !standing.some((t) => t.characterId === effect.markTargetId);
  }).map((r) => r.id);
  return endRows(tx, { campaignId, OR: [{ targetTokenId: { in: ids } }, { concentrationOf: { in: ids } }, { id: { in: [...holds, ...against] } }] }, ended);
}

/** A character that leaves its campaign takes every effect with it: on it, and those its concentration held or it cast. */
export async function endEffectsOfCharacter(characterId: string, campaignId: string, tx: Prisma.TransactionClient, ended?: EndedRow[]): Promise<number> {
  return endRows(tx, { campaignId, OR: [{ targetCharacterId: characterId }, { sourceCharacterId: characterId }, { concentrationOf: characterId }] }, ended);
}

/** After a clean-up that ended rows: send the new state, never failing the change it follows. */
export async function afterLifecycle(campaignId: string, what: string, ended: number): Promise<void> {
  if (ended === 0) return;
  logger.debug('effects ended with their creature', { campaignId, what, ended });
  await resendEffects(campaignId);
}
