// Added for Mistwarden on 2026-12-06.
/** The class library as its routes send it (backend routes/campaignClasses.ts). */

import type { ClassProgression, LibraryClass, LibrarySubclass, SubclassProgression } from '@/utils/levelUp';
import type { OnePerName } from '@/utils/onePerName';

export interface ClassListRow {
  id: string;
  name: string;
  /** "srd", "custom", or "custom:<tag>" for an imported book's. */
  source: string;
  gameSystem: string | null;
  campaignId: string | null;
  progression: ClassProgression;
  /** A class symbol's key, set by an administrator; null leaves the name's own. */
  icon?: string | null;
  updatedAt: string;
}

interface SubclassRow extends Omit<ClassListRow, 'progression'> {
  className: string;
  progression: SubclassProgression;
}

export type SubclassListRow = OnePerName<SubclassRow>;

/** A class read whole: its texts are null for a reader without the right to an imported book's. */
export interface ClassDetail extends ClassListRow, LibraryClass {
  description: string | null;
  subclasses: Array<OnePerName<SubclassRow & LibrarySubclass & { description: string | null }>>;
}
