// ============================================
// Spell areas on the map, as the server sends them and as the AoE panel
// sends them (backend/docs/WEBSOCKET_DOCUMENTATION.md).
//
// `MapArea` has the fields of the server's AreaSent
// (backend/src/services/mapAreas.ts), and each broadcast the same fields as
// the server's; backend/src/__tests__/keepInStep.test.ts fails while they differ.
// ============================================

import type { AreaEffect, AreaElement, AreaShape } from '@/constants/areaLimits';
import type { AbilityKey } from '@/utils/rules/fifthEdition';
import type { DamageType } from '@/utils/rules/effects/model';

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
  /** A wall (a line) that blocks sight, or movement. */
  blocksSight: boolean;
  blocksMovement: boolean;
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
}

export interface AreaAddEvent { mapId: string; area: NewArea; opId?: string }
export type AreaAddAck = { ok: true; id: string; opId?: string } | { ok: false; error: string };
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
  when: 'enter' | 'turnStart';
  mode: 'auto' | 'suggest' | 'manual';
  dice: string;
  damageType: DamageType | null;
  rolled?: number;
  save?: { ability: AbilityKey; dc: number | null; total?: number | null; passed?: boolean | null };
  amount?: number;
  applied: boolean;
}
