// Added for Mistwarden on 2027-01-01.
import type { SubclassListRow, ClassListRow } from './classes';
import type { BackgroundRow, FeatRow, SpeciesRow } from './characterOptions';
import type { MappingRow } from '@/utils/rules/effects/resync';

/** What the server tells the campaign's DM and an administrator of a DM only entry (backend services/librarySources.ts); nobody else is told. */
export interface DmOnlyMark {
  dmOnly?: true;
  /** Whether the campaign's DM shows it to the players there. */
  shownToPlayers?: boolean;
}

/** The kinds the DM shows by the library's own mark; an item by the campaign's version of it. */
export type ShownEntryKind = 'creatures' | 'spells' | 'classes' | 'subclasses' | 'species' | 'backgrounds' | 'feats';

/** An entry of the server's library as Administration lists it. */
export interface AdminLibraryEntry {
  kind: ShownEntryKind | 'items';
  id: string;
  name: string;
  source: string;
  className?: string;
  dmOnly: boolean;
  /** The mark is the entry's own, not its book's. */
  ownMark: boolean;
}

/** What a sheet has of the library's DM only entries (GET /api/characters/:id/library). */
export interface HeldEntries {
  classes: ClassListRow[];
  subclasses: SubclassListRow[];
  species: SpeciesRow[];
  backgrounds: BackgroundRow[];
  feats: FeatRow[];
  mappings: MappingRow[];
}
