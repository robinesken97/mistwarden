// Added for Mistwarden on 2026-12-25.
// The days between adventures as the server takes and answers them (backend validators/downtime.ts, services/downtime.ts). The DM only. Money in copper pieces.
import type { Lifestyle, SpellSchool } from '@/utils/rules/dayRules';

export type DowntimeActivity =
  | { kind: 'none' | 'recuperating' | 'researching' }
  | { kind: 'crafting'; name: string; valueCp: number; crafters?: number }
  | { kind: 'profession'; organization?: boolean; performance?: boolean }
  | { kind: 'training'; name: string }
  | { kind: 'copying'; name: string; level: number; school: SpellSchool; own?: boolean }
  | { kind: 'magicItem'; name: string; costCp: number; daysNeeded: number }
  | { kind: 'levelTraining'; costCp: number; daysNeeded: number };

export interface DowntimePlan {
  characterId: string;
  lifestyle: Lifestyle;
  activity: DowntimeActivity;
  hirelings?: { skilled?: number; untrained?: number };
  spellService?: { level: number; costCp: number };
}

/** POST .../downtime/preview; `apply` adds the id and whether the time passes. */
export interface DowntimeRequest { days: number; characters: DowntimePlan[] }
export interface DowntimeApplyRequest extends DowntimeRequest { downtimeId: string; passTime?: boolean }

export interface DowntimeResult {
  characterId: string;
  name?: string;
  status: 'ready' | 'applied' | 'short' | 'refused' | 'already-applied' | 'by-hand' | 'dead' | 'not-found';
  reason?: string;
  costs?: Array<{ what: string; cp: number; atLeast?: true }>;
  totalCp?: number;
  purseCp?: number;
  shortCp?: number;
  save?: { ability: 'con'; dc: number };
  /** The save after recuperating, once rolled; null where the server could not. */
  saved?: { total: number | null; passed: boolean } | null;
  notes?: string[];
}
export interface DowntimePreview { days: number; characters: DowntimeResult[] }
export interface DowntimeApplied extends DowntimePreview { downtimeId: string; timePassed: boolean }
