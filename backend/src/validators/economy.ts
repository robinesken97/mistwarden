// Added for Mistwarden on 2026-12-14 (C-p07).
/**
 * The turn economy's socket payloads (services/turnEconomy.ts,
 * services/reactions.ts): standard actions, the economy by hand, Grapple and
 * Shove, reaction cards and Ready.
 */

import { TypedRollSchema } from './typedRoll';
import { z } from 'zod';
import { MOVE_MODES } from '../utils/movementCost';

const id = z.string().min(1).max(100);

/** The standard actions of SRD 5.1 that take no attack roll. Grapple and Shove are contests (contest.start). */
export const STANDARD_ACTIONS = ['dash', 'disengage', 'dodge', 'help', 'hide', 'ready', 'search', 'useObject'] as const;
export type StandardAction = (typeof STANDARD_ACTIONS)[number];
/** What else `economy.use` takes that is no action: standing up from prone (half the speed, from the movement), and Action Surge (the action free again, once a turn; its use is the sheet's to spend). */
export const MOVE_ACTIONS = ['standUp', 'actionSurge'] as const;

/** Marking a foe within 5 feet (the campaign's `rules.markFoe`): no slot is taken; `targetTokenId` names it. */
export const MARK_ACTIONS = ['mark'] as const;

/** A spell with a casting time of a minute or more: begun with this turn's action (`castLong`), and gone on with on each later turn (`castOn`); services/heldSpells.ts. */
export const CASTING_ACTIONS = ['castLong', 'castOn'] as const;

/** What no standard action is and a feature lets its holder do as a bonus action (Fast Hands: rules/effects/bonusAttacks.ts BONUS_ACTION_MOVES): with `slot` bonus alone, the check itself is rolled as any. */
export const FEATURE_ACTIONS = ['sleightOfHand', 'thievesTools'] as const;

/** The longest trigger Ready stores. */
export const READY_TRIGGER_MAX = 200;

/**
 * `economy.use`: take a standard action; `slot` bonus for Cunning Action and the like; `spend: false` keeps the slot in
 * suggest mode; `ki` for Step of the Wind (only kept for `undo`). Help may name whom it helps (`help` and
 * `targetTokenId`): `attack` the enemy within 5 feet of the helper, with `allyTokenId` who attacks it; `check` the ally.
 */
const USE_ACTIONS = [...STANDARD_ACTIONS, ...MARK_ACTIONS, ...MOVE_ACTIONS, ...FEATURE_ACTIONS, ...CASTING_ACTIONS] as const;
export const EconomyUseSchema = z.object({
  tokenId: id,
  action: z.enum(USE_ACTIONS, { error: `action must be one of ${USE_ACTIONS.join(', ')}` }),
  slot: z.enum(['action', 'bonus']).optional(),
  spend: z.boolean().optional(),
  trigger: z.string().trim().min(1).max(READY_TRIGGER_MAX).optional(),
  ki: z.literal(true).optional(),
  targetTokenId: id.optional(),
  help: z.enum(['attack', 'check']).optional(),
  allyTokenId: id.optional(),
  /** Ready with a spell, or the spell whose long casting begins. */
  spell: z.object({ id: id.optional(), name: z.string().trim().min(1).max(200), slotLevel: z.number().int().min(1).max(9).optional() }).strict().optional(),
  /** The concentration held now may end. */
  endsConcentration: z.literal(true).optional(),
  /** `false` keeps the slot of a readied spell where slots are only suggested. */
  spendSlot: z.boolean().optional(),
  /** Without the material component that is missing, where that may be passed. */
  anyway: z.literal(true).optional(),
  /** Where the player rolls: on screen, or real dice by hand (services/idleTurn.ts). */
  dice: z.enum(['screen', 'hand']).optional(),
  /** With Search: the Perception total thrown with real dice. */
  typed: TypedRollSchema.optional(),
  /** Cast as a ritual: 10 minutes more, no slot. */
  ritual: z.literal(true).optional(),
}).strict().refine((d) => d.action !== 'ready' || !!d.trigger, { error: 'Ready needs a trigger: what the reaction waits for' })
  .refine((d) => !d.typed || d.action === 'search', { error: 'Only Search takes a total thrown by hand' })
  .refine((d) => d.slot === 'bonus' || !(FEATURE_ACTIONS as readonly string[]).includes(d.action), { error: 'That is taken as a bonus action only' })
  .refine((d) => !!d.spell === (d.action === 'castLong') || (d.action === 'ready' && !!d.spell), { error: 'Ready and a long casting name a spell' })
  .refine((d) => d.action === 'castLong' || !d.ritual, { error: 'Only a long casting is a ritual' })
  .refine((d) => d.action === 'help' || d.action === 'mark' || (!d.targetTokenId && !d.help && !d.allyTokenId), { error: 'Only Help names a creature' })
  .refine((d) => d.action !== 'mark' || (!!d.targetTokenId && !d.help && !d.allyTokenId), { error: 'Mark names the creature marked' })
  .refine((d) => d.action === 'mark' || !!d.targetTokenId === !!d.help, { error: 'Help names a creature and says what it helps with: attack or check' })
  .refine((d) => !!d.allyTokenId === (d.help === 'attack'), { error: 'Help with an attack, and only that, names the ally who attacks' });
export type EconomyUse = z.infer<typeof EconomyUseSchema>;

/** The most free weapon changes a turn that `economy.set` takes. */
export const EQUIP_COUNT_MAX = 20;

/**
 * `economy.set`: the economy by hand; `readied: null` drops a readied action; `moving` the kind of move (null: not
 * chosen). `surprised` is the combatant's, not the turn's, and the DM's alone to set (services/turnEconomy.ts).
 * `undo` with `event` takes back what the attack or cast of that combat event took (services/turnCosts.ts giveBack); the event itself stands.
 * `undo` with `ride` takes back getting on or off a mount this turn (services/riding.ts), alone in its patch.
 * Else `undo` takes the last Dash, Disengage or Dodge back; `of` is how many the sender saw, so it happens once.
 * With `slot` (the bonus action field tapped) it is the one that marked it, and where that one was walked with already
 * the slot alone is freed.
 */
export const EconomySetSchema = z.object({
  tokenId: id,
  patch: z.object({
    action: z.boolean().optional(),
    bonus: z.boolean().optional(),
    reaction: z.boolean().optional(),
    movementFt: z.number().int().min(0).max(10000).optional(),
    dashed: z.boolean().optional(),
    disengaged: z.boolean().optional(),
    readied: z.null().optional(),
    /** Breaks a long casting off, or clears one that was cast. */
    casting: z.null().optional(),
    moving: z.enum(MOVE_MODES).nullable().optional(),
    surprised: z.boolean().optional(),
    /** This turn's free weapon changes made (economy.equip counts them); by hand when the table does it itself. */
    weaponChanges: z.number().int().min(0).max(EQUIP_COUNT_MAX).optional(),
    undo: z.union([
      z.object({ action: z.enum(['dash', 'disengage', 'dodge']), of: z.number().int().min(1), slot: z.literal('bonus').optional() }).strict(),
      z.object({ event: id }).strict(),
      z.object({ ride: z.literal(true) }).strict(),
    ]).optional(),
  }).strict(),
}).strict();
export type EconomySet = z.infer<typeof EconomySetSchema>;

/**
 * `economy.equip`: a change of equipment, at the cost the campaign's rules set (utils/rules/equipCosts.ts).
 * The client never sends a cost. `spend: false` keeps the slot in suggest mode, as for `economy.use`.
 */
export const EconomyEquipSchema = z.object({
  tokenId: id,
  change: z.enum(['weapon', 'shield', 'worn', 'armor'], { error: 'change must be weapon, shield, worn or armor' }),
  spend: z.boolean().optional(),
}).strict();
export type EconomyEquip = z.infer<typeof EconomyEquipSchema>;

/** `contest.start`: Grapple or Shove a creature on the same map. */
export const ContestStartSchema = z.object({
  tokenId: id,
  targetTokenId: id,
  mapId: id,
  /** `disarm`, `overrun`, `climb` and a shove `aside` only where the campaign's rules have them. */
  kind: z.enum(['grapple', 'shove', 'disarm', 'overrun', 'climb']),
  shove: z.enum(['prone', 'push', 'aside']).optional(),
  spend: z.boolean().optional(),
  /** As the bonus action that something done this turn opened (`economy.open`), by the feature named where several did. */
  slot: z.literal('bonus').optional(),
  feature: z.string().min(1).max(200).optional(),
}).strict().refine((d) => !d.feature || d.slot === 'bonus', { error: 'Only a bonus action names the feature that opened it' });
export type ContestStart = z.infer<typeof ContestStartSchema>;

/**
 * A check's dice: one d20, or two keeping the higher or lower (advantage,
 * disadvantage), and a modifier of at most 99. The client works the modifier
 * out from the sheet, as for any roll it sends.
 */
export const CHECK_EXPRESSION = /^\s*(?:1d20|2d20k[hl]1)\s*(?:[+-]\s*\d{1,2})?\s*$/i;

/** `contest.roll`: one side's check, rolled on the server (as dice.roll). */
export const ContestRollSchema = z.object({
  contestId: id,
  side: z.enum(['attacker', 'target']),
  /** `attack`: the attack roll of a disarm. */
  skill: z.enum(['athletics', 'acrobatics', 'attack']),
  expression: z.string().max(40).regex(CHECK_EXPRESSION, { error: 'A check is 1d20, 2d20kh1 or 2d20kl1 with its modifier' }).optional(),
  /** Rolled with real dice: the total, in place of the expression. */
  typed: TypedRollSchema.optional(),
}).strict().refine((r) => (r.expression === undefined) !== (r.typed === undefined), { error: 'Give the dice to roll or the total, one of the two' });
export type ContestRoll = z.infer<typeof ContestRollSchema>;

/** `reaction.resolve`: the holder (or the DM) uses the reaction or lets it pass. On a combat event's card, `option` names the reaction (one of its `options`) and `slotLevel` a spell's slot; `typed` what the die of an option with `dice` showed at the table. */
export const ReactionResolveSchema = z.object({
  id,
  choice: z.enum(['use', 'skip']),
  option: z.string().min(1).max(200).optional(),
  slotLevel: z.number().int().min(1).max(9).optional(),
  /** The new total of a failed save thrown again with real dice, where the option says `typed`, or what the option's `dice` came to. */
  typed: TypedRollSchema.optional(),
}).strict();
export type ReactionResolve = z.infer<typeof ReactionResolveSchema>;

/** `ready.fire`: the DM says a readied trigger happened. */
export const ReadyFireSchema = z.object({ tokenId: id }).strict();
