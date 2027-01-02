// Added for Mistwarden on 2026-12-25.
// ============================================
// What the DM keeps about a character's items, as the server sends it to the DM alone (backend services/itemSecrets.ts,
// itemCurses.ts): what an unidentified item truly is, and the curses their players do not know of.
// ============================================

import type { ArtifactKind, ArtifactProperty } from '@/utils/rules/effects/artifacts';
import type { ItemMind, KeptMind, MindDemand, MindField } from '@/utils/rules/itemLore';

/** A curse as the DM writes it. `revealOn`: what shows it to the player. */
export interface ItemCurse { text: string; bindsAttunement: boolean; bindsWearing: boolean; revealOn: 'attune' | 'equip' | 'dm' }

interface EntryBase {
  id: string;
  /** The name the row has on the sheet. */
  visibleName: string;
  /** The rows of that name when the list was read; none where the row is gone. */
  rows: Array<{ inventoryIndex: number; quantity: number | null }>;
}
export interface UnidentifiedEntry extends EntryBase {
  kind: 'unidentified';
  /** "+1 Longsword, uncommon". */
  trueName: string;
  trueRow: { name?: string; curse?: ItemCurse };
  /** What the true item would do and does not yet: "+1 not counted". */
  notCounted: string[];
}
export interface CurseEntry extends EntryBase { kind: 'curse'; curse: ItemCurse | null }
export type ItemSecretEntry = UnidentifiedEntry | CurseEntry;

export type IdentifyWay = 'dm' | 'spell' | 'rest' | 'attuned';
/** Onto the row at its place, or as a new one where the sheet has none. `curseToo` left out: the item decides. */
export type IdentifyRequest = { how: IdentifyWay; curseToo?: boolean } & ({ inventoryIndex: number; expectedName: string } | { asNewRow: true });
export interface IdentifyResult {
  item: { name: string };
  /** Attacks of the item whose numbers were typed by hand. */
  typedAttacks: Array<{ name: string; note: string }>;
  curse?: { revealed: boolean };
  /** Why the chat line was not sent. */
  chatError?: string;
}

/** A row by its place and the name it has there: refused where another stands there now. */
export interface RowRef { inventoryIndex: number; expectedName: string }
export type CurseRef = RowRef | { secretId: string };

/** What the DM keeps of a sentient item or an artifact, in `lore` beside the list's `secrets` (backend services/itemLore.ts). `rows`: the rows that are it now, each with what it shows. */
export interface ItemLoreEntry {
  id: string;
  visibleName: string;
  mind?: KeptMind;
  /** The DC of the save against its control. */
  controlDc?: number;
  artifact?: ArtifactProperty[];
  rows: Array<{ inventoryIndex: number; quantity: number | null; mind?: ItemMind; artifact?: ArtifactProperty[] }>;
}
/** `scores: 'roll'`: the server rolls them. null takes the mind away. `artifact`: all its properties, a new one without an id. What is left out stays. */
export type LoreRequest = CurseRef & { artifact?: Array<Omit<ArtifactProperty, 'id'> & { id?: string }> | null; mind?: (Omit<KeptMind, 'scores'> & { scores?: KeptMind['scores'] | 'roll' }) | null };
export type ShowLoreRequest = RowRef & { secretId: string; mind?: MindField[]; /** Ids of properties. */ artifact?: string[] };
/** How many properties of each kind are rolled on the tables. */
export type RollArtifactRequest = CurseRef & { draw: Partial<Record<ArtifactKind, number>> };
export interface MindContestRequest { secretId: string; demand?: MindDemand | (string & {}); typed?: { item: number; owner: number } }
/** Without `totals` nothing was rolled: both are rolled by hand with these bonuses. */
export interface MindContestResult { rolled: boolean; bonus: { item: number; owner: number | null }; totals?: { item: number; owner: number }; winner?: 'item' | 'owner' | 'tie'; demand?: string }
export interface MindControlRequest { secretId: string; repeat?: true; result?: { passed: boolean; hours?: number } }
/** `applied` false: what was rolled waits for the DM, who sends it back as `result`. */
export interface MindControlResult { dc: number; immune?: true; rolled?: boolean; total?: number | null; passed?: boolean; hours?: number; applied?: boolean; ended?: boolean }
