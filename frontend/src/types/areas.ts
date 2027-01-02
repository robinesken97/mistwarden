// ============================================
// Spell areas on the map, as the server sends them and as the AoE panel
// sends them (backend/docs/WEBSOCKET_DOCUMENTATION.md).
//
// `MapArea` has the fields of the server's AreaSent
// (backend/src/services/mapAreas.ts), and each broadcast the same fields as
// the server's; backend/src/__tests__/keepInStep.test.ts fails while they differ.
// ============================================

import type { AreaConditionLasts, AreaDamageWhen, AreaEffect, AreaElement, AreaKind, AreaShape, DamageOnSave, TrapAttackTargets, TriggerFiresOn, TriggerOn } from '@/constants/areaLimits';
import type { AbilityKey } from '@/utils/rules/fifthEdition';
import type { DamageType, EffectCondition } from '@/utils/rules/effects/model';
import type { TrapLight } from '@/utils/rules/traps';

/** A trap's attack rolls: d20 + `bonus` against Armor Class, `count` for each creature it deals to, or `random`, each at one picked within `rangeFt`. */
export interface TrapAttack { bonus: number; count: number; targets: TrapAttackTargets; rangeFt?: number }

/** An area as the server sends it. */
export interface MapArea {
  id: string;
  /** Who placed it; null once their account is deleted. */
  authorId: string | null;
  audience: 'ALL' | 'GM';
  shape: string;
  /** Map pixels from the map's top-left corner. */
  anchorX: number;
  anchorY: number;
  /** Radians, clockwise from pointing right. */
  angle: number;
  sizeFt: number;
  widthFt: number | null;
  exact: boolean;
  element: string;
  animated: boolean;
  label: string | null;
  spellId: string | null;
  /** The token it moves with; its anchor is that token's centre. */
  followTokenId: string | null;
  /** Rounds left; null lasts until ended. */
  remainingRounds: number | null;
  /** What it does to creatures inside (areaLimits.ts AREA_EFFECTS). */
  effect: string;
  /** Dice dealt on entering and at the start of a turn inside, as "3d8". */
  damage: string | null;
  damageType: string | null;
  saveAbility: string | null;
  saveDc: number | null;
  /** The condition a failed save gives. */
  condition?: string | null;
  /** How long it lasts (areaLimits.ts AREA_CONDITION_LASTS), its rounds, and the ability of the save that ends it. */
  conditionLasts?: string | null;
  conditionRounds?: number | null;
  conditionSave?: string | null;
  /** A wall (a line) that blocks sight, or movement. */
  blocksSight: boolean;
  blocksMovement: boolean;
  /** Its squares are difficult terrain: a move into one costs double. */
  difficultTerrain: boolean;
  /** Feet of movement a foot inside costs (Plant Growth: 4); null: difficultTerrain decides. */
  movementCost: number | null;
  /** When its dice are dealt: `enter`, `moved` (per 5 feet travelled inside) or `turnEnd` (areaLimits.ts AREA_DAMAGE_WHEN). */
  damageWhen: string;
  /** The character whose concentration holds it; it ends with that concentration. */
  concentrationOf: string | null;
  /** The caster's character, concentrating or not, to the DM alone. */
  casterCharacterId?: string | null;
  /** `area`, or `trigger` (p10): a square that waits for a creature (backend services/areaTriggers.ts). */
  kind: string;
  /** A trigger's: `any` creature (also where null), or one `kind`, `triggerCreatureType`. */
  triggerFiresOn: string | null;
  triggerCreatureType: string | null;
  /** A trigger's: it is gone once it fired. */
  onceOnly: boolean;
  /** A trigger's: no player is sent it until it fires. */
  hiddenFromPlayers: boolean;
  /** A trigger's: what sets it off, `enter`, `door` (triggerDoorId opened) or `manual` (areaLimits.ts TRIGGER_ON). */
  triggerOn: string;
  triggerDoorId: string | null;
  /** A trigger's burst: every creature within this many feet of its anchor is dealt its dice (Glyph of Warding: 20). */
  burstFt: number | null;
  /** The spell a trigger holds, cast when it fires in place of its dice (Glyph of Warding's spell glyph). */
  storedSpellId: string | null;
  storedSpellName: string | null;
  storedSpellLevel: number | null;
  /** The slot a spell glyph is cast with, when above 3rd: it then holds a spell up to that level. Null: 3rd. */
  glyphSlotLevel: number | null;
  /** A trap's, to the DM alone and on a trigger alone: the DCs to notice, disable and dispel it, whether it is magical, and whether it is disarmed. */
  detectDc?: number | null;
  disableDc?: number | null;
  magical?: boolean | null;
  dispelDc?: number | null;
  disabled?: boolean;
  /** What a trap does as it goes off, to the DM alone and on a trigger alone: its attack rolls, a second kind of damage, what a passed save leaves of each. */
  attack?: TrapAttack | null;
  /** Its place in the initiative order and its actions there, the DM's alone: it then stays on the scene. Null: it acts only when it is set off. */
  turnOrder?: { initiative: number; actions: number } | null;
  extraDamage?: string | null;
  extraDamageType?: string | null;
  damageOnSave?: string | null;
  extraDamageOnSave?: string | null;
  /** The condition it gives whatever the save says, and the check to get free. */
  conditionAlways?: string | null;
  escapeDc?: number | null;
  escapeAbility?: string | null;
  /** Feet it drops a creature. */
  fallFt?: number | null;
  createdAt: string;
}

/** An area as `area:add` takes it; the server sets its id, author and time. */
export interface NewArea {
  shape: AreaShape;
  anchorX: number;
  anchorY: number;
  angle: number;
  sizeFt: number;
  widthFt: number | null;
  exact: boolean;
  element: AreaElement;
  animated?: boolean;
  label?: string | null;
  spellId?: string | null;
  /** The GM's choice; a player's is for everyone whatever this says. */
  audience?: 'ALL' | 'GM';  /** A token on the map to move with (a player's: one they control); the server sets the anchor to its centre. */
  followTokenId?: string | null;
  remainingRounds?: number | null;
  effect?: AreaEffect;
  /** Dice such as "3d8" or "2d10+2". */
  damage?: string | null;
  damageType?: DamageType | null;
  saveAbility?: AbilityKey | null;
  /** Needs saveAbility. Left out, the followed character's spell save DC is used where it has one. */
  saveDc?: number | null;
  /** GM only, and only on a line. */
  blocksSight?: boolean;
  blocksMovement?: boolean;
  /** Its squares are difficult terrain (Spike Growth, Web), whatever `effect` says. */
  difficultTerrain?: boolean;
  /** Feet of movement a foot inside costs, 2 to 4 (Plant Growth, Wall of Thorns: 4); null: difficultTerrain decides. */
  movementCost?: number | null;
  /** When its dice are dealt (constants/areaLimits.ts AREA_DAMAGE_WHEN); `enter` by default. */
  damageWhen?: AreaDamageWhen;
  /** The condition a failed save gives; a spell's from the SRD is filled in by the server where left out. */
  condition?: EffectCondition | null;
  conditionLasts?: AreaConditionLasts | null;
  conditionRounds?: number | null;
  conditionSave?: AbilityKey | null;
  /** The character whose concentration holds it: the server ends it with that concentration. */
  concentrationOf?: string | null;
  /** The character that casts it, concentrating or not: whoever plays it is sent the save DC. */
  casterCharacterId?: string | null;
  /** `trigger`: the DM's alone; no follow, wall or zone effect. */
  kind?: AreaKind;
  /** A trigger's: `any` (the default) or `kind`, which needs `triggerCreatureType` (SRD creature types, lower case). */
  triggerFiresOn?: TriggerFiresOn | null;
  triggerCreatureType?: string | null;
  /** A trigger's; default true. */
  onceOnly?: boolean;
  /** A trigger's; default false. Players are sent it once it fires (and it stays). */
  hiddenFromPlayers?: boolean;
  /** A trigger's; default `enter`. `door` needs `triggerDoorId`. */
  triggerOn?: TriggerOn;
  triggerDoorId?: string | null;
  /** A trigger's burst in feet (Glyph of Warding's explosive runes: 20); default none. */
  burstFt?: number | null;
  /** The spell a trigger holds (Glyph of Warding's spell glyph); default none. */
  storedSpellId?: string | null;
  storedSpellName?: string | null;
  storedSpellLevel?: number | null;
  glyphSlotLevel?: number | null;
  /** A trap's, from the DM alone and on a trigger alone: the DCs to notice, disable and dispel it, whether it is magical, and whether it is disarmed. */
  detectDc?: number | null;
  disableDc?: number | null;
  magical?: boolean | null;
  dispelDc?: number | null;
  disabled?: boolean;
  /** What a trap does as it goes off, from the DM alone and on a trigger alone: its attack rolls, a second kind of damage (dice, or a whole number as `damage` may be on a trigger), what a passed save leaves of each. */
  attack?: TrapAttack | null;
  /** Its place in the initiative order and its actions there, the DM's alone: it then stays on the scene. Null: it acts only when it is set off. */
  turnOrder?: { initiative: number; actions: number } | null;
  extraDamage?: string | null;
  extraDamageType?: DamageType | null;
  damageOnSave?: DamageOnSave | null;
  extraDamageOnSave?: DamageOnSave | null;
  /** The condition it gives whatever the save says, until removed, and the check to get free of it, else of `condition` (both or neither). */
  conditionAlways?: EffectCondition | null;
  escapeDc?: number | null;
  escapeAbility?: AbilityKey | null;
  /** Feet it drops a creature, 10 to 200, on a trap without `attack`: falling damage no save lessens, and prone. */
  fallFt?: number | null;
}

export interface AreaAddEvent { mapId: string; area: NewArea; anyway?: true; opId?: string }
/** `anyway`: the refusal is a question (the creature lets go of another spell for it), and the same area is placed with `anyway: true`. */
export type AreaAddAck = { ok: true; id: string; opId?: string } | { ok: false; error: string; anyway?: true };
export interface AreaRemoveEvent { mapId: string; areaId: string }
export interface AreaClearEvent { mapId: string }
export interface AreasRequestEvent { mapId: string }

/** `area:added`: to each reader the area may be sent to, the sender included. */
export interface AreaAddedBroadcast {
  mapId: string;
  area: MapArea;
  opId?: string;
}

/** `area:removed`: to the readers who had the area. */
export interface AreaRemovedBroadcast {
  mapId: string;
  areaId: string;
  opId?: string;
}

/** `areas:cleared`: to the readers who had any of them; `authorId` for one member's own. */
export interface AreasClearedBroadcast {
  mapId: string;
  authorId?: string;
  opId?: string;
}

/** `areas:state`: a map's areas as the reader may be sent them, oldest first. */
export interface AreasStateBroadcast {
  mapId: string;
  areas: MapArea[];
}

/**
 * `area.damage`: to the GM alone, for each creature a zone's dice meet, on
 * entering it or starting a turn in it (backend services/areaZones.ts). In
 * `suggest` the DM applies `amount` with `token.damage` (a token) or
 * `character.hp.update` with `damageType` (a character); in `auto` it is
 * applied (`applied`); in `manual` only the dice and the save are said.
 */
export interface AreaDamageEvent {
  areaId: string;
  mapId: string;
  tokenId: string;
  characterId?: string;
  name: string;
  when: 'enter' | 'turnStart' | 'trigger' | 'moved' | 'turnEnd' | 'ram' | 'appear';
  mode: 'auto' | 'suggest' | 'manual';
  dice: string;
  damageType: DamageType | null;
  rolled?: number;
  save?: { ability: AbilityKey; dc: number | null; total?: number | null; passed?: boolean | null };
  amount?: number;
  applied: boolean;
  /** The condition a failed save gives: `dice` is then empty where the area deals none. */
  condition?: EffectCondition;
  /** A trap's damage part by part, where it has two or a save leaves one of them otherwise; `damageType` is then null where they differ, and `amount` (absent in `manual`) what each comes to. */
  parts?: Array<{ dice: string; type: DamageType | null; onSave?: DamageOnSave; amount?: number }>;
  /** Only where a trap's damage is not magical, for the DM who applies it (`suggest`, `manual`); any other's is. */
  magical?: false;
  /** Beside `magical` false, where no attack roll dealt it: a defense "from nonmagical attacks" does not hold against it. */
  attack?: false;
  /** A trap's attack roll was a 20: applied to a character at 0 hit points, two failed death saves. */
  critical?: true;
  /** A proposed amount's own id, sent back with the apply: of two DM windows the server deals it once. */
  shareId?: string;
}

/**
 * `trigger.fired`: to the GM alone, when a creature moves into a trigger
 * (backend services/areaTriggers.ts). The card offers Resolve and Skip
 * (`trigger.resolve`); `mode` is the Attack and damage automation, what
 * Resolve does: `manual` says the dice and DC, `suggest` rolls and proposes,
 * `auto` rolls and applies. The outcome comes as `area.damage` with
 * `when: 'trigger'`. A once-only trigger is already gone from the map.
 */
export interface TriggerFiredEvent {
  id: string;
  areaId: string;
  mapId: string;
  /** Null when it went off with nobody to deal to (a warded door opened with no creature on the map); `tokenName` is then empty. */
  tokenId: string | null;
  characterId?: string;
  tokenName: string;
  name: string;
  spellId: string | null;
  dice: string | null;
  damageType: DamageType | null;
  save?: { ability: AbilityKey; dc: number | null };
  /** The condition a failed save gives. */
  condition?: EffectCondition;
  hidden: boolean;
  onceOnly: boolean;
  mode: 'auto' | 'suggest' | 'manual';
  /** What set it off: a creature moving in, its door opened, the DM (`trigger.fire`). */
  triggerOn: TriggerOn;
  /** Its burst: this creature was caught in it, whoever set it off. */
  burstFt?: number;
  /** It acted on its own place in the initiative order: which of its actions this is. */
  acts?: { action: number; of: number };
  /** The spell it holds (Glyph of Warding's spell glyph): Resolve deals nothing, the DM casts it at this creature. */
  storedSpell?: { id: string | null; name: string; level: number | null };
  /** What else a trap does (services/trapAttacks.ts): its attack rolls, made as it is resolved, its second kind of damage, what a passed save leaves of each. */
  attack?: TrapAttack;
  extra?: { dice: string; damageType: DamageType | null };
  damageOnSave?: DamageOnSave;
  extraDamageOnSave?: DamageOnSave;
  /** The condition it gives whatever the save says, and the check to get free. */
  conditionAlways?: EffectCondition;
  escape?: { ability: AbilityKey; dc: number };
  /** Feet it drops the creature. */
  fallFt?: number;
  /** A creature crossed a zone with dice (a drag names no path, so only the straight line shows it): Resolve if its way led through. One card per zone, creature and turn; it drops with the turn. */
  crossingTurn?: string;
}

/** One character against one trap (backend services/trapDetection.ts), told to the DM alone. */
export interface TrapCharacter {
  tokenId: string;
  name: string;
  /** Its passive Perception, the light and the scene counted; null where nothing gives it. */
  passive: number | null;
  light: TrapLight;
  /** The conditions of the scene counted in `passive`, by their labels. */
  reasons?: string[];
  /** Null where it cannot be told: no passive, no DC, or a square it does not see. */
  notices: boolean | null;
  distanceFt: number;
  /** No wall between it and the trap. */
  inSight: boolean;
}

/** `trap.noticed`: to the DM alone, unasked, as a creature ends a move near a trap it notices or may notice. */
export interface TrapNoticedEvent { areaId: string; mapId: string; characters: TrapCharacter[] }

/** `trap.notice`: who would notice this trap in passing. */
export type TrapNoticeAck = { ok: true; areaId: string; mapId: string; detectDc: number | null; characters: TrapCharacter[]; checks: string[] } | { ok: false; error: string };

/** `trap.state`: show or hide a trap, disable or arm it. */
export interface TrapStateEvent { areaId: string; hidden?: boolean; disabled?: boolean }
export type TrapStateAck = { ok: true; areaId: string; hidden: boolean; disabled: boolean } | { ok: false; error: string };

/** `trap.disarm`: the total of a check against a trap; with `setsOff` a failure sets it off at the creature. */
export interface TrapDisarmEvent { areaId: string; tokenId: string; total: number; how: 'tools' | 'arcana' | 'dispel'; setsOff?: boolean; /** Sent twice with one id it is done once: an asked check's (CheckOutcome). */ requestId?: string }
export type TrapDisarmAck = { ok: true; areaId: string; disabled: boolean; setOff: boolean; checks: string[] } | { ok: false; error: string };

/** `trap.sense`: Find Traps cast by a creature; `line` is to read out, `traps` for the DM's own view. */
export type TrapSenseAck = { ok: true; line: string; traps: Array<{ areaId: string; nature: string; distanceFt: number }> } | { ok: false; error: string };

/** `trigger.fire`: the DM sets a trigger off by hand, at `tokenId` or at nobody. Answered like `trigger.resolve`; the card comes as `trigger.fired`. */
export interface TriggerFireEvent { mapId: string; areaId: string; tokenId: string | null }

/** `trigger.resolve`: the DM's answer to a card. */
export interface TriggerResolveEvent { id: string; choice: 'resolve' | 'skip' }
export type TriggerResolveAck = { ok: true; id: string } | { ok: false; error: string };

/** `trigger.resolved`: to the GMs, once a card is answered (close it on every DM page). */
export interface TriggerResolvedEvent {
  id: string;
  areaId: string;
  mapId: string;
  choice: 'resolve' | 'skip';
  /** The attack rolls a trap made, in order: `outcome` null where the creature's Armor Class (`ac`) is not known. */
  attacks?: Array<{ tokenId: string; name: string; face: number | null; total: number; ac: number | null; outcome: 'hit' | 'miss' | null }>;
}
