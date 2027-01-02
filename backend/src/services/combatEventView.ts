// Added for Mistwarden on 2026-12-18.
/**
 * projectCombatEvent: the one place a combat event (utils/rules/effects/combatEvent.ts) is shaped for one viewer.
 * Pure: services/combatEvents.ts reads what the viewer is sent of the map and shown (services/effects.ts seenBy: a creature
 * under the manual fog is to them as one they are not sent, here and below) and whose hit
 * points they may read (sentTokenHp and services/sheetHp.ts, the L2 rule), and passes them in.
 *
 * - A GM gets the event whole, but for what an attack or a cast that waits before its roll was asked with (`announced`): it
 *   reads `rolled`, without a roll. Nobody else is sent one that waits so, the actor's controller included: nothing says that
 *   somebody may answer it. A player's cast that is only told goes to them at once as one that stands (`toldAtOnce`). An area that holds nobody is told to no GM either: it is gone once nobody counters it.
 * - Damage that is as much as a creature took (`damageFor`) goes to who may read that creature's numbers alone.
 * - Damage that a GM-only effect added to (CombatFollowUp `hidden`) goes to players as its total alone, without types.
 * - A reaction (`reactions`): how many points it took off, or takes in another's place or deals back, is the GMs', its roll goes where the reactor's rolls are the viewer's
 *   to read, and a stat block's own (`hidden`) to GMs only; one by a creature the viewer is told no name of only where it stopped the
 *   event, without its name; while its card is open no player is told so (`dmWindow`).
 * - A `record` is no event of the table's and goes to nobody, a GM included.
 * - A secret event goes to the GMs and the actor's controller only.
 * - What the actor acts with goes where the actor's name goes, not where the actor is masked: `weapon`, `spell`, `feature` (its name alone), `options`,
 *   the damage's `traits`, and a target's `passedBy` and `disadvantage` (the names of the caster's options). Nor does the
 *   rest tell a spell from a weapon there: a `cast` goes as what it rolls (`attack`, `save`; `effect` with neither), without
 *   its `groupId` and without where its half on a success was read (`onSuccess.from`).
 * - The slot a spell was cast with (`spell.slotLevel`): a player character's (`readByAll`) and the viewer's own always, any
 *   other creature's only with `playersSeeTargetNumbers`. Left out for a cantrip too, or its absence would tell the rest.
 * - A target whose token the viewer is not sent is left out; for the actor's controller (who made the roll) it is masked
 *   (no token id; "Unknown creature", or its name where it is a player character every member reads and its token may
 *   be named in front of the table: maskedFor) with its outcome and nothing else, unless the server added it from the area: then
 *   it stays the GM's alone, since even a masked row would say something is there. Without an attack or a save there is no
 *   outcome to tell: such a target is left out for the actor's controller too.
 * - An event with targets none of which reach the viewer (masked rows count) is not sent to them at all, the actor's
 *   controller included: an area that holds only creatures they are not sent must look like an empty one. An event with no
 *   targets (a `cast`) goes to the actor's controller and to who is sent the actor's token, nobody else.
 * - Armor Class and DC are withheld unless the campaign's `playersSeeTargetNumbers` is on, the DC of the viewer's own
 *   save too; it is always shown on their own cast.
 * - Defenses only where `playersSeeDefenses` is on, or on a sheet every member reads whole (a PC: `readByAll`, as
 *   handlers/characters.ts sendHpUpdated tells a PC's defenses to all), and never where a GM-only effect is among their sources.
 *   Evasion goes with them: without them a failed save shows no half, and a passed one that took nothing reads as halved.
 * - A target's save roll (total, face, and the ability picked where it had a choice: a best-bonus pick tells which of
 *   its saves is higher) as that roll itself is sent (`readsSave`): a sheet's only to who reads the sheet
 *   whole (services/sheetHp.ts sheetReadRule, as effectClock.ts rollRowSave makes an NPC sheet's roll secret), a plain
 *   creature's (stat block) only to its controller; the outcome to all.
 * - The healing rolled (`heal`, as the damage rolled) goes to whoever is sent the event; that a creature was given none for
 *   what it is (`withheld`) to GMs only.
 * - Damage and healing amounts, and `down` / `killed` (both tell the hit points), only once the event is `applied`, then
 *   amounts where the defenses are shown or the viewer may read that target's hit points, `down` / `killed` where they
 *   may read them. Where the map sends them the token as down (`seesDown`: tokenMask.ts `down`) they get `down`, for a
 *   kill too: which of the two it was stays the GM's. Hidden consequences never. A spell's effect on a target (`condition` / `effect` consequences) only once
 *   `applied`, without its `effectId`, and only on a target they are sent (a masked or left-out one carries none); a target
 *   with nothing to send has no `consequences` field at all (an empty list would say something waits).
 * - What decided a result without the dice (`automatic`) goes with a target they are sent, without the entries only a GM
 *   may read (a DM-only condition): their row then says "Fail" as any other. Never on a masked row.
 * - A hit whose damage is still to come says so (`awaitsDamage`) to everyone sent the event, but not while a reaction is
 *   open. What is still to be answered (`damageQuestion`) goes to the actor's controller and the GMs, with the target's
 *   creature type only where they may know it (`knowsType`). What the roll needs (`hit`) and what was added to it with
 *   the player's word on the target (`additions`) go to the GMs only: what the server knows of it is never told.
 * - What a hit or a failed save causes besides (`followUps`: names, text, saves) and the entry that asked for a save
 *   (`action`; its name also to a viewer told the actor's name, not under the manual fog), and what was offered to the attacker for a cost (`offered`), go to GMs only; of a follow-up that took hold the others read the condition, as of a spell's.
 * - Targets whose new form is still to be chosen (`awaitsForm`) are named to the GMs, and to the actor's controller where they are sent them.
 * - That a hit's target still makes a save its follow-up asks (`pending` of an attack) goes where that save's roll goes (`readsSave`).
 * - A creature a feature leaves out (`leftOut`) reads as any that passed its save; that it was, and why, to GMs only.
 * - What effects on the attacker added to its roll (`roll.dice`): each die to everyone sent the event, as it stands in the roll
 *   itself; the effect's name only to who may know of it (CombatRollDice `from`), never where the actor is masked.
 * - Where its area lies (`area`), as what the actor acts with: to none who are sent the actor masked. To nobody, a GM included, while the
 *   event waits before its roll, nor once the area is over (combatEvent.ts shapeStands).
 * - An event whose rest the server put on (`open`) stands `applied` to who is sent none of the targets left to the DM, or
 *   its waiting would tell of a creature they do not see, or of a trait they are not told (`waitsFor`).
 * - That the DM took it back (`takenBack`) goes with a target that shows something put on; what was left as it is or ran on, and that there is an Undo (`undoable`), to GMs only.
 * - A roll's `secret` mark goes to GMs only (the event is whole to them; `plainRoll` drops it for everyone else).
 * - `realName`, the defenses' parts and unread text, `added`, and the actor's `breakdown` (their sheet's to-hit parts) go
 *   to GMs; the breakdown also to the actor's controller, who reads their own creature by its own name (an obscured one
 *   too, as on their own roll: services/dice.ts) where their map sends them its token.
 * - The actor, the turn and a reactor the viewer is not sent are masked as a target is (maskedFor).
 * - A creature's `characterId` only where its token may name that sheet to the viewer (`namesSheet`: services/sheetHp.ts
 *   sheetIdsSentTo, as the map sends the token); left out otherwise, as for a creature with no sheet (Mistwarden,
 *   2026-12-18).
 */

import { nameKept, type Seen } from './effects';
import { UNKNOWN_CREATURE } from '../utils/tokenDisplayName';
import { SCULPT_SPELLS } from '../utils/rules/effects/castingOptions';
import type { HitPart, HitTraits } from '../utils/rules/effects/res';
import { damageForOutcome } from '../utils/rules/combatResolve';
import { shapeStands } from '../utils/rules/effects/combatEvent';
import type {
  CombatConsequence,
  CombatCreature,
  CombatEvent,
  CombatEventSent,
  CombatMaskedCreature,
  CombatRoll,
  CombatRollDice,
  CombatReaction,
  CombatTarget,
  CombatTargetSent,
} from '../utils/rules/effects/combatEvent';

/** Who looks, and what the campaign lets them know. */
export interface CombatViewer {
  isGm: boolean;
  /** Who they are; absent for a GM. */
  userId?: string;
  /** What the map sends them and draws (seenBy); null for a GM, or a member sent nothing. */
  seen: Seen | null;
  /** They control the actor's token: their own roll. */
  controlsActor: boolean;
  /** The L2 rule: whether they may read this target's hit points. */
  readsHp: (tokenId: string) => boolean;
  /** Whether this creature's token says it is down now, as the map tells everyone it is sent to (tokenMask.ts tokenSentTo `down`). */
  seesDown: (tokenId: string) => boolean;
  /** The L3 rule: whether they are sent this target's save roll (a sheet's to who reads it whole, a plain creature's to its controller). */
  readsSave: (tokenId: string) => boolean;
  /** Whether this target is a sheet every member reads whole (a PC, services/sheetHp.ts sheetReadByAll): its defenses are the table's. */
  readByAll: (tokenId: string) => boolean;
  seeTargetNumbers: boolean;
  seeDefenses: boolean;
  /** Whether a token may name this sheet to them (services/sheetHp.ts sheetIdsSentTo): a creature's `characterId` goes only where it does. */
  namesSheet: (characterId: string) => boolean;
  /** This target's creature type where they may know it: a GM the server's, a player only a character's whose sheet they read whole and its token names to them; null otherwise. */
  knowsType: (tokenId: string) => string | null;
  /** A turn's id as their copy of the order names it (websocket/initiativeState.ts toldTurnId); absent for a GM. */
  turnTold?: (turnId: string) => string;
}

/** Every sheet the event's creatures are bound to: what viewersFor asks namesSheet about. */
export function eventSheetIds(event: CombatEvent): string[] {
  const reactions = [...(event.reactions ?? []), ...event.targets.flatMap((t) => t.reactions ?? [])];
  const creatures = [event.actor, event.turn, ...event.targets.map((t) => t.creature), ...reactions.map((r) => r.by)];
  return [...new Set(creatures.flatMap((c) => (c?.characterId ? [c.characterId] : [])))];
}

const sees = (viewer: CombatViewer, tokenId: string) => viewer.seen?.tokenIds.has(tokenId) === true;
const masked = (name = UNKNOWN_CREATURE): CombatMaskedCreature => ({ masked: true, name });
/** A creature the viewer is not sent: a player character every member reads keeps its name, unless its token may not be named in public (`realName`). */
export const maskedFor = (viewer: CombatViewer, creature: CombatCreature): CombatMaskedCreature =>
  masked(!creature.realName && viewer.readByAll(creature.tokenId) ? creature.name : undefined);

/** `own`: the viewer controls it. Anyone else is not told the sheet of a creature whose token's name is hidden (tokenMask.ts tokenSentTo). */
function stripReal(viewer: CombatViewer, creature: CombatCreature, own = false): CombatCreature {
  const { realName: _realName, characterId, ...rest } = creature;
  return characterId && viewer.namesSheet(characterId) && (own || !nameKept(viewer.seen, creature.tokenId)) ? { ...rest, characterId } : rest;
}

const creatureFor = (viewer: CombatViewer, creature: CombatCreature): CombatCreature | CombatMaskedCreature =>
  sees(viewer, creature.tokenId) ? stripReal(viewer, creature) : maskedFor(viewer, creature);

function reactionFor(viewer: CombatViewer, reaction: CombatReaction): CombatReaction | Omit<CombatReaction, 'by'> & { by: CombatCreature | CombatMaskedCreature } {
  const { ac, rollId, reduced: _reduced, instead: _instead, back: _back, hidden: _hidden, normal: _normal, ...rest } = reaction;
  const { tokenId } = reaction.by;
  const readsRoll = viewer.readByAll(tokenId) || viewer.seen?.controlled.has(tokenId) === true;
  return { ...rest, by: creatureFor(viewer, reaction.by), ...(viewer.seeTargetNumbers && ac !== undefined && { ac }), ...(rollId && readsRoll && { rollId }) };
}
/** What a reaction by a creature the viewer is told no name of goes under: its name would tell what that creature can do. */
const UNSEEN_REACTION = 'Reaction';
/** The reactions a player is sent; undefined for none, as nothing says that one is kept from them. */
const reactionsFor = (viewer: CombatViewer, list: readonly CombatReaction[] | undefined): CombatReaction[] | undefined => {
  const named = ({ by }: CombatReaction) => sees(viewer, by.tokenId) || maskedFor(viewer, by).name !== UNKNOWN_CREATURE;
  const told = (list ?? []).filter((r) => !r.hidden && (named(r) || r.cancels)).map((r) => (named(r) ? r : { ...r, name: UNSEEN_REACTION }));
  return told.length > 0 ? told.map((r) => reactionFor(viewer, r)) as CombatReaction[] : undefined;
};

/** What followed, as a player is sent it: only what the server put on (`applied`), never what still waits for the GM. */
function consequencesFor(hp: boolean, down: boolean, list: readonly CombatConsequence[]): CombatConsequence[] {
  return list
    .filter((c) => c.status === 'applied' && !c.hidden && ((c.kind !== 'down' && c.kind !== 'killed') || hp || down))
    .map(({ effectId: _effectId, followUp: _followUp, ...c }) => (c.kind === 'killed' && !hp ? { ...c, kind: 'down' } : c) as CombatConsequence);
}

/** The target fields a player may be sent as they are (the others are shaped above or withheld): a new field of CombatTarget reaches no player until it is listed here. */
const PLAYER_TARGET_FIELDS: ReadonlySet<string> = new Set(['cover', 'outcome', 'critical', 'pending']);

/** A roll as a player is sent it: whether it was secret is the GM's to know. */
const plainRoll = ({ secret: _secret, ...roll }: CombatRoll): CombatRoll => roll;

/** The event's own roll: each effect's die with the effect's name only where the viewer may know it (CombatRollDice `from`); `actorId` absent where the actor is masked. */
function attackRollFor(viewer: CombatViewer, roll: CombatRoll, actorId: string | undefined): CombatRoll {
  const { dice, ...plain } = plainRoll(roll);
  const told = (from: CombatRollDice['from']) => !!actorId && (from === 'table' ? sees(viewer, actorId) : from === 'sheet' && viewer.readsSave(actorId));
  return { ...plain, ...(dice && { dice: dice.map(({ name, from, ...die }) => ({ ...die, ...(name && told(from) && { name }) })) }) };
}

function targetFor(viewer: CombatViewer, target: CombatTarget, event: CombatEvent, actorMasked: boolean): CombatTargetSent | null {
  const applied = event.stage === 'applied';
  const id = target.creature.tokenId;
  if (!sees(viewer, id)) {
    if (!viewer.controlsActor || target.added || (!event.against && target.darts === undefined)) return null;
    return {
      creature: maskedFor(viewer, target.creature),
      ...(target.outcome !== undefined && { outcome: target.outcome }),
      ...(target.critical && { critical: true }),
      ...(target.pending && event.against?.kind === 'dc' && { pending: true }),
    };
  }
  const { creature, ac, damage, heal, consequences, reactions, added: _added, roll, ability, automatic, passedBy, disadvantage, darts, ...rest } = target;
  const showDefenses = (viewer.seeDefenses || viewer.readByAll(id)) && damage?.secret !== true;
  // Until the GM applies it a player learns no amount (nor down / killed, which tell one): it may still change.
  const hp = applied && viewer.readsHp(id);
  const plain = Object.fromEntries(Object.entries(rest).filter(([key]) => PLAYER_TARGET_FIELDS.has(key) && (key !== 'pending' || event.against?.kind !== 'ac' || viewer.readsSave(id))));
  const sent: CombatTargetSent = { ...plain, creature: creatureFor(viewer, creature), ...(roll && viewer.readsSave(id) && { roll: plainRoll(roll) }), ...(ability && viewer.readsSave(id) && { ability }) };
  if (viewer.seeTargetNumbers && ac !== undefined) sent.ac = ac;
  if (darts !== undefined && !actorMasked) sent.darts = darts;
  if (passedBy && !actorMasked) sent.passedBy = passedBy;
  if (disadvantage && !actorMasked) sent.disadvantage = disadvantage;
  // Left out, not empty, where only the GM may read it: nothing says that something is kept from them.
  const decided = (automatic ?? []).filter((a) => !a.hidden);
  if (decided.length > 0) sent.automatic = decided;
  // Told neither defenses nor hit points, they read whether damage was put on from the stage: a token that keeps no hit points takes none, a pass with Evasion has none.
  const told = showDefenses || viewer.readsHp(id);
  if (damage) {
    sent.damage = {
      applied: told ? damage.applied : applied,
      // Half on a failed save is the creature's own doing (Evasion): told where its defenses are.
      ...(damage.half && (target.outcome === 'success' || showDefenses) && { half: true }),
      // The GMs (a co-DM is one) read the whole event. Anyone else who may read the target's hit points, its owner and the caster
      // alike, reads the damage without what it took of hit points they are not shown; who reads the defenses alone reads it whole.
      ...(applied && (showDefenses || hp) && { amount: hp ? damage.told ?? damage.amount : damage.amount }),
      ...(showDefenses && { defenses: damage.defenses }),
    };
  } else if (target.leftOut && event.damage) {
    // Left out by a feature: an ordinary pass, or its missing damage would say so. Who reads its hit points reads that nothing went on.
    const half = event.onSuccess?.damage === 'half';
    const passed = half ? damageForOutcome(event.damage.parts, 'success', 'half')?.parts.reduce((sum, p) => sum + p.amount, 0) ?? 0 : 0;
    if (half && !viewer.readsHp(id)) sent.damage = { applied, half: true, ...(showDefenses && { defenses: [], ...(applied && { amount: passed }) }) };
  } else if (target.outcome === 'success' && event.damage && event.onSuccess?.damage !== 'none' && target.passedBy !== SCULPT_SPELLS && !told) {
    // A pass that would halve but took nothing is Evasion as well: they are sent an ordinary pass.
    sent.damage = { applied, half: true };
  }
  // As the damage: whether it went on is told where the hit points are, else read from the stage. `amount` is what it gained, so none where it gained nothing.
  // A creature the server withholds it from reads as one that gained nothing: why is the GMs' to know.
  const given = heal?.withheld ? { applied, amount: 0 } : heal;
  if (given) sent.heal = { applied: viewer.readsHp(id) ? given.applied : applied, ...(hp && given.applied && { amount: given.told ?? given.amount }) };
  // Never an empty list: it would say that something waits for the GM (a drop to 0) or is kept from them.
  const followed = consequences ? consequencesFor(hp, applied && viewer.seesDown(id), consequences) : [];
  if (followed.length > 0) sent.consequences = followed;
  const reacted = reactionsFor(viewer, reactions);
  if (reacted) sent.reactions = reacted;
  // Taken back is told where something of it was: that alone would say that a hidden effect, or a withheld one, had been there.
  if (target.takenBack && (sent.damage?.applied || sent.heal?.applied || sent.consequences)) sent.takenBack = true;
  return sent;
}

/**
 * What becomes of each field of the event on its way to a player: `plain` goes as it is, `shaped` as projectCombatEvent
 * makes it, `kept` never. A new field of CombatEvent does not compile until it is listed here, and goes to no player before.
 */
export const PLAYER_EVENT_FIELDS: Readonly<Record<keyof CombatEvent, 'plain' | 'shaped' | 'kept'>> = {
  id: 'plain', stage: 'plain', round: 'plain', secret: 'plain', createdAt: 'plain',
  kind: 'shaped', groupId: 'shaped', actor: 'shaped', targets: 'shaped', against: 'shaped', roll: 'shaped', damage: 'shaped', awaitsDamage: 'shaped', awaitsForm: 'shaped',
  heal: 'shaped', spell: 'shaped', weapon: 'shaped', feature: 'shaped', options: 'shaped', onSuccess: 'shaped', reactions: 'shaped', turn: 'shaped', breakdown: 'shaped', action: 'shaped', area: 'shaped',
  missed: 'kept', missedDown: 'kept', denied: 'kept', targetAsked: 'kept', hit: 'kept', additions: 'kept', redirect: 'kept', redirected: 'kept', flask: 'kept', siege: 'kept', melee: 'kept', attackKind: 'kept', ranFt: 'kept',
  opportunity: 'kept', bonusAttack: 'kept', announced: 'kept', dmWindow: 'kept', offered: 'kept', askedSaves: 'kept', actorTurnsBegun: 'kept', damageFor: 'kept', byPlayer: 'kept', open: 'kept',
  undoable: 'kept', spares: 'kept', record: 'kept',
};
const PLAIN_EVENT_FIELDS: ReadonlySet<string> = new Set(Object.entries(PLAYER_EVENT_FIELDS).flatMap(([key, how]) => (how === 'plain' ? [key] : [])));

/** What a masked actor's `cast` goes as: what is rolled against. */
const KIND_OF_ROLL = { ac: 'attack', dc: 'save', none: 'effect' } as const;

/** What a waiting hit still asks, for who may answer it. */
function questionOf(event: CombatEvent, viewer: CombatViewer): NonNullable<CombatEventSent['damageQuestion']> {
  const targetType = viewer.knowsType(event.targets[0].creature.tokenId);
  return { ...(event.hit?.turnId && { turnId: viewer.turnTold?.(event.hit.turnId) ?? event.hit.turnId }), ...(targetType && { targetType }) };
}

/** The traits as they always went out: that a spell or an attack deals the damage only the server reads (rules/effects/res.ts). */
const withoutSource = ({ spell: _spell, attack: _attack, trap: _trap, ...traits }: HitTraits): HitTraits => traits;

/** A player's cast that is only told (`cast`): nothing of it is rolled later, so a line that came late would say that somebody can counter it. */
export const toldAtOnce = ({ byPlayer, announced }: CombatEvent): boolean => byPlayer === true && !announced?.empty && (announced?.request as { kind?: unknown } | undefined)?.kind === 'cast';

/**
 * A member's copy of an event that closed unanswered (CombatEvent.unansweredAt): nothing of it is asked or drawn any more, and it says so,
 * but not to a player whose copy shows nothing that waits: that would tell of an open reaction, or of a save they are not sent. Decided
 * by the copy alone, so that the two look the same. A GM is always told.
 */
export function closedUnanswered({ area: _area, awaitsDamage, damageQuestion: _question, ...copy }: CombatEventSent, isGm = false): CombatEventSent {
  const nothingWaits = copy.stage === 'applied' || (copy.stage === 'rolled' && !awaitsDamage && !copy.targets.some((t) => t.pending));
  return { ...copy, ...((isGm || !nothingWaits) && { unanswered: true as const }) };
}

/** Whether a player may know that the DM still decides on one of the targets the server left open: one they are sent, and not for a half only Evasion explains (targetFor). */
const waitsFor = (event: CombatEvent, viewer: CombatViewer): boolean => event.targets.some((t) => {
  const id = t.creature.tokenId;
  if (!event.open?.includes(id)) return false;
  if (!sees(viewer, id)) return viewer.controlsActor && !t.added && (!!event.against || t.darts !== undefined);
  const kept = (t.outcome === 'fail' && t.damage?.half) || t.damage?.unread?.length || t.traitsNotRolled?.length;
  return !kept || viewer.seeDefenses || viewer.readByAll(id);
});

/** Whether a member (no GM) reads this event as applied since the server put on all but what is `open`. */
export const restTold = (event: CombatEvent, viewer: CombatViewer): boolean => !viewer.isGm && !!event.open && !waitsFor(event, viewer);

/** The damage by type as players read it: one number without a type where an effect only the GMs may know of added to it. */
const damageParts = (event: CombatEvent, { parts, total }: NonNullable<CombatEvent['damage']>): HitPart[] =>
  (event.targets.some((t) => t.followUps?.some((f) => f.hidden && f.damage)) ? [{ amount: total, type: null }] : parts);

/** The event as `viewer` is sent it, or null where they are sent nothing of it. */
export function projectCombatEvent(stored: CombatEvent, viewer: CombatViewer): CombatEventSent | null {
  if (stored.record) return null;
  if (stored.stage === 'resolved' && restTold(stored, viewer)) return projectCombatEvent({ ...stored, stage: 'applied' }, viewer);
  const { area, ...plain } = stored;
  const event: CombatEvent = area && !stored.announced && shapeStands(stored) ? stored : plain;
  if (event.announced) {
    const { announced, ...rest } = event;
    if (announced.empty) return null;
    if (viewer.isGm) return { ...rest, stage: 'rolled' };
    return toldAtOnce(event) ? projectCombatEvent({ ...rest, stage: 'applied' }, viewer) : null;
  }
  if (viewer.isGm) {
    const { redirect: _redirect, redirected: _redirected, ...whole } = event;
    return whole.awaitsDamage ? { ...whole, damageQuestion: questionOf(event, viewer) } : whole;
  }
  if (event.secret && !viewer.controlsActor) return null;
  const actor = event.actor && (viewer.controlsActor
    ? { ...stripReal(viewer, event.actor, true), ...(viewer.seen?.sent.has(event.actor.tokenId) && { name: event.actor.realName ?? event.actor.name }) }
    : creatureFor(viewer, event.actor));
  // What it acts with would tell who a masked actor is.
  const actorMasked = !!actor && 'masked' in actor;
  const targets = event.targets.flatMap((t) => targetFor(viewer, t, event, actorMasked) ?? []);
  // Nothing of it reaches them: the actor's player included, or an area holding only creatures they are not sent would
  // answer differently from an empty one. A masked row counts as reaching them.
  if (event.targets.length > 0 && targets.length === 0) return null;
  if (event.targets.length === 0 && !viewer.controlsActor && !(event.actor && sees(viewer, event.actor.tokenId))) return null;
  const { action, breakdown, reactions, roll, feature, redirect, dmWindow, awaitsDamage, awaitsForm, area: shape, weapon, spell, options, damage, heal, kind, groupId, onSuccess } = event;
  const formsLeft = viewer.controlsActor ? (awaitsForm ?? []).filter((id) => sees(viewer, id)) : [];
  const slotTold = viewer.seeTargetNumbers || viewer.controlsActor || (!!event.actor && viewer.readByAll(event.actor.tokenId));
  // Of a save's event nobody is told that it waits: whose card is open would say who made the save and what it can do.
  // 'awaitingReaction' says a hit creature has a usable reaction: told only where its reactions are the viewer's to know (its sheet is read by all, or theirs).
  const maskStage = event.stage === 'awaitingReaction' && (dmWindow === true || event.against?.kind === 'dc' || event.targets.some((t) => (t.outcome === 'hit' || !!redirect) && !viewer.readByAll(t.creature.tokenId) && viewer.seen?.controlled.has(t.creature.tokenId) !== true));
  const against: CombatEventSent['against'] = event.against?.kind === 'dc' && !(viewer.seeTargetNumbers || viewer.controlsActor)
    ? { kind: 'dc', ability: event.against.ability, ...(event.against.abilities && { abilities: event.against.abilities }) }
    : event.against;
  const reacted = reactionsFor(viewer, reactions);
  // An action's name says what the creature is: not to who reads the creature as unknown, or has it under the fog.
  const actionNamed = !!actor && actor.name !== UNKNOWN_CREATURE;
  return {
    ...(Object.fromEntries(Object.entries(event).filter(([key]) => PLAIN_EVENT_FIELDS.has(key))) as Pick<CombatEvent, 'id' | 'stage' | 'round' | 'secret' | 'createdAt'>),
    // Healing stays `heal`: each target they are sent shows it anyway.
    kind: actorMasked && kind === 'cast' ? KIND_OF_ROLL[event.against?.kind ?? 'none'] : kind,
    groupId: actorMasked ? null : groupId,
    ...(onSuccess && { onSuccess: actorMasked ? { damage: onSuccess.damage } : onSuccess }),
    ...(roll && { roll: attackRollFor(viewer, roll, actorMasked ? undefined : event.actor?.tokenId) }),
    ...(maskStage && { stage: 'rolled' as const }),
    ...(formsLeft.length > 0 && { awaitsForm: formsLeft }),
    ...(awaitsDamage && { awaitsDamage, ...(viewer.controlsActor && { damageQuestion: questionOf(event, viewer) }) }),
    against,
    targets,
    actor,
    ...(!actorMasked && {
      ...(weapon && { weapon }),
      ...(action && actionNamed && { action: { name: action.name } }),
      ...(feature && { feature: { name: feature.name, ...(feature.move && viewer.controlsActor && { move: feature.move }) } }),
      ...(spell && { spell: { id: spell.id, name: spell.name, ...(slotTold && { slotLevel: spell.slotLevel }), ...(spell.from && { from: spell.from }), ...(spell.ritual && { ritual: true as const }) } }),
      ...(options && { options }),
      ...(shape && { area: shape }),
    }),
    ...(damage && (!event.damageFor || event.damageFor.includes(viewer.userId ?? '')) && { damage: { rollId: damage.rollId, parts: damageParts(event, damage), total: damage.total, ...(damage.traits && !actorMasked && { traits: withoutSource(damage.traits) }) } }),
    ...(heal && { heal: { rollId: heal.rollId, total: heal.total } }),
    turn: event.turn && creatureFor(viewer, event.turn),
    ...(reacted && { reactions: reacted }),
    ...(breakdown && viewer.controlsActor && { breakdown }),
  };
}
