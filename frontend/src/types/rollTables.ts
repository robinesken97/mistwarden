// Added for Mistwarden on 2026-12-25.
// Random tables, what a roll on one answers, and what the DM gives of it (backend validators/randomTables.ts, services/randomTables.ts,
// services/libraryTables.ts, validators/loot.ts). The DM only.
import type { TableRollResult } from './tableCards';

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
  };
}

export interface CampaignTable { id: string; name: string; die: string; min?: number; max?: number; rows: TableRow[] }
/** A library table as the list has it, without its rows. */
export interface LibraryTableHead extends TableRef { name: string; die: string; min?: number; max?: number }
export type LibraryTable = LibraryTableHead & { rows: TableRow[] };

export interface RolledItem { name: string; count: number; /** In gold pieces, of an item that is not the library's. */ value?: number; /** The library item of its name. */ itemId?: string }
export interface TableRoll extends TableRollResult {
  steps: Array<TableRollResult['steps'][number] & {
    die: string;
    /** The dice in the row's text. */
    dice?: Array<{ expression: string; total: number }>;
    given?: {
      coins?: Array<{ coin: Coin; amount: number }>;
      items?: RolledItem[];
      creatures?: Array<{ name: string; count: number }>;
    };
  }>;
  coins?: Partial<Record<Coin, number>>;
  items?: RolledItem[];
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
