// ============================================
// The Spell Library, as the server sends it (backend/src/routes/spells.ts,
// campaignSpells.ts and services/spellLibrary.ts).
// ============================================

import type { DmOnlyMark } from '@/types/dmOnly';
import type { AreaElement, AreaShape } from '@/constants/areaLimits';
import type { GameSystem } from '@/types';
import type { SpellCostKind } from '@/utils/rules/fifthEdition';

/** A spell's area as a MapArea takes it: a sphere's or cylinder's radius, a cone's or line's length, a cube's side. */
export interface SpellArea {
  shape: AreaShape;
  sizeFt: number;
  /** A line's width only. */
  widthFt?: number;
}

/** A spell as a campaign's list sends it: every field but the description. */
export interface SpellSummary extends DmOnlyMark {
  id: string;
  name: string;
  /** "srd" for the seeded SRD 5.1 spells, "custom:<tag>" for one imported from Markdown, "custom" for every other. */
  source: string;
  gameSystem: GameSystem | null;
  /** Null for an SRD or instance spell, the campaign's id for its own. */
  campaignId: string | null;
  level: number;
  school: string | null;
  castingTime: string | null;
  range: string | null;
  components: string | null;
  duration: string | null;
  concentration: boolean;
  ritual: boolean;
  area: SpellArea | null;
  element: AreaElement;
  /**
   * Mechanics read from the description where not given (backend
   * services/spellMechanics.ts; Mistwarden, 2026-12-11). The server always
   * sends them; optional so a summary built by hand needs none.
   */
  /** "8d6 fire"; several joined by "; ". */
  damage?: string | null;
  saveAbility?: 'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma' | null;
  attackType?: 'melee' | 'ranged' | null;
  /** Dice per slot level above the base ("1d6"), per two ("1d8/2"), or a cantrip's step ("cantrip:1d10"). */
  higherLevel?: string | null;
  /** The hit points a healing spell gives back: "1d8+mod" (plus the spellcasting ability modifier), "4d8+15", or a flat "70". Grown by higherLevel (utils/spellDice.ts spellHealing). */
  healing?: string | null;
  /** Darts or rays at the spell's own level (Magic Missile 3); each is its own spell attack where attackType is set. */
  projectiles?: number | null;
  /** More of them per slot level above the spell's (1). */
  projectilesPerSlot?: number | null;
  /** Damage on a hit at the end of the target's next turn ("2d4 acid"), not counted in damage; grown by higherLevel like it. */
  delayedDamage?: string | null;
  /** What a missed spell attack still deals: half of the damage on a hit, or none. */
  missEffect?: 'half' | 'none' | null;
  /** Hit points of creatures the spell affects, lowest first ("5d8"); grown by higherLevel. */
  hpPool?: string | null;
  /** Casting rolls no damage or healing (a rider, retaliation, a later turn); null reads it by SRD name (utils/spellDice.ts). */
  noCastDamage?: boolean | null;
  /** The damage entries are one sum, or alternatives; null reads it by SRD name. */
  damageAddsUp?: boolean | null;
  /** The damage entries higherLevel grows: "all", or damage types (the first entry of one); null grows the first. */
  scaledDamage?: string | null;
  /** What a successful saving throw leaves of the damage: half or none; null keeps half. */
  saveEffect?: 'half' | 'none' | null;
  /** What casting it costs on a turn, from castingTime (utils/rules/fifthEdition.ts spellCostKind). */
  castingTimeKind?: SpellCostKind | null;
  /** The class spell lists it is on ("Wizard"), for a class filter; empty where none is known. */
  classes?: string[];
  /** When it last changed: a sheet's linked row compares it with its librarySyncedAt. */
  updatedAt: string;
}

/** One spell in full. */
export interface SpellTemplate extends SpellSummary {
  /** Null for an imported spell read by anyone but the GM or an administrator. */
  description: string | null;
  createdById: string | null;
  createdAt: string;
}

/** What a spell form sends; the server checks it. */
export interface SpellInput {
  name: string;
  level: number;
  school?: string | null;
  castingTime?: string | null;
  range?: string | null;
  components?: string | null;
  duration?: string | null;
  concentration?: boolean;
  ritual?: boolean;
  description?: string;
  area?: SpellArea | null;
  element?: AreaElement;
  damage?: string | null;
  saveAbility?: SpellSummary['saveAbility'];
  attackType?: SpellSummary['attackType'];
  higherLevel?: string | null;
  healing?: string | null;
  projectiles?: number | null;
  projectilesPerSlot?: number | null;
  delayedDamage?: string | null;
  missEffect?: SpellSummary['missEffect'];
  hpPool?: string | null;
  noCastDamage?: boolean | null;
  damageAddsUp?: boolean | null;
  scaledDamage?: string | null;
  saveEffect?: SpellSummary['saveEffect'];
  classes?: string[];
}

/** What a Markdown spell import reports, per heading (backend services/spellImport.ts). */
export interface SpellImportReport {
  sourceTag: string;
  dryRun: boolean;
  /** The bold Casting Time lines read: each is in one row that was imported, updated, refused or not read. */
  castingTimeLines: number;
  counts: { imported: number; updated: number; unchanged?: number; kept?: number; skipped: number; errors: number };
  rows: Array<
    | { line: number; name: string; status: 'imported' | 'updated' | 'unchanged' | 'kept'; warnings: string[] }
    | { line: number; name: string; status: 'skipped'; reason: string }
    | { line: number; name: string; status: 'error'; errors: string[]; warnings: string[] }
  >;
}

export interface SpellSeedStatus {
  srdCount: number;
  seedInProgress: boolean;
  /** Whether the caller is a platform admin, who alone imports the SRD and writes the instance's own spells. */
  canSeed: boolean;
}
