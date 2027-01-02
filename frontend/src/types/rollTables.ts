// Added for Mistwarden on 2026-12-25.
// Random tables, what a roll on one answers, and what the DM gives of it (backend validators/randomTables.ts, services/randomTables.ts,
// services/libraryTables.ts, validators/loot.ts). The DM only.
import type { TableRollResult } from './tableCards';
import type { CreatureRef } from './effects';
import type { AbilityKey, DamageType, EffectCondition, Modifier } from '@/utils/rules/effects/model';

export type Coin = 'cp' | 'sp' | 'ep' | 'gp' | 'pp';
export interface TableRef { source: string; key: string }
/** Dice, or a whole number. */
type Amount = string | number;
interface Further { tableId?: string; libraryTable?: TableRef }

export interface TableRow extends Further {
  from: number;
  to: number;
  text: string;
  gives?: {
    coins?: Array<{ dice: Amount; times?: number; coin: Coin }>;
    rolls?: Array<Further & { count: Amount }>;
    items?: Array<{ name: string; count?: Amount; value?: number }>;
    creatures?: Array<{ name: string; count?: Amount }>;
    damage?: Array<{ dice: Amount; type?: DamageType }>;
    healing?: Array<{ dice: Amount }>;
    effects?: TableEffect[];
    hindrance?: Hindrance;
  };
}

/** What is in the way in a chase: the check or save that gets past it, and the feet a failure costs; the row's damage and effects are then a failure's too. */
export interface Hindrance { check?: ({ kind: 'ability' | 'save'; ability: AbilityKey } | { kind: 'skill'; skill: string }) & { dc: number }; feet?: number }

/** An effect in a row's own words. Without `rounds` it lasts until the DM ends it. */
export interface TableEffect { name: string; conditions?: EffectCondition[]; modifiers?: Modifier[]; rounds?: number }
export interface RolledDamage { amount: number; type: DamageType | null }
/** What was done to one creature, and what could not be. */
export interface AppliedTo { name: string; done: string[]; problems: string[] }
/** POST .../tables/apply: what a result does to creatures, once for a `requestId`. */
export interface ApplyResultRequest { requestId: string; targets: CreatureRef[]; damage?: RolledDamage[]; healing?: number; effects?: TableEffect[] }

export interface CampaignTable { id: string; name: string; die: string; min?: number; max?: number; rows: TableRow[] }
/** A library table as the list has it, without its rows. */
export interface LibraryTableHead extends TableRef { name: string; die: string; min?: number; max?: number }
export type LibraryTable = LibraryTableHead & { rows: TableRow[] };

export interface RolledItem { name: string; count: number; /** In gold pieces, of an item that is not the library's. */ value?: number; /** The library item of its name. */ itemId?: string }
export interface TableRoll extends TableRollResult {
  /** The roll's own id: what it does is applied once for it. */
  rollId: string;
  steps: Array<TableRollResult['steps'][number] & {
    die: string;
    /** The dice in the row's text. */
    dice?: Array<{ expression: string; total: number }>;
    given?: {
      coins?: Array<{ coin: Coin; amount: number }>;
      items?: RolledItem[];
      creatures?: Array<{ name: string; count: number }>;
      damage?: RolledDamage[];
      healing?: number;
      effects?: TableEffect[];
      hindrance?: Hindrance;
    };
  }>;
  coins?: Partial<Record<Coin, number>>;
  items?: RolledItem[];
  /** What happens to each creature it is applied to. */
  damage?: RolledDamage[];
  healing?: number;
  effects?: TableEffect[];
  /** Done at once, to the creatures named with the roll; `applyError`: why not. */
  applied?: AppliedTo[];
  applyError?: string;
  /** Whether the table heard it, and why not. */
  shared: boolean;
  shareError?: string;
}

/** POST .../loot/give: every sheet or none, once for a `requestId`. */
export interface GiveLootRequest {
  requestId: string;
  gives: Array<{
    characterId: string;
    coins?: Partial<Record<Coin, number>>;
    items?: Array<{ itemId: string; quantity: number } | { name: string; quantity: number; value?: number }>;
  }>;
}
