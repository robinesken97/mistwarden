// Added for Mistwarden on 2026-12-06.
/** The class library as its routes send it (backend routes/campaignClasses.ts). */

import type { DmOnlyMark } from '@/types/dmOnly';
import type { ClassProgression, LibraryClass, LibrarySubclass, SubclassProgression } from '@/utils/levelUp';
import type { OnePerName } from '@/utils/onePerName';

export interface ClassListRow extends DmOnlyMark {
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
type SubclassDetailRow = SubclassRow & LibrarySubclass & { description: string | null };

/** A class read whole: its texts are null for a reader without the right to an imported book's. */
export interface ClassDetail extends ClassListRow, LibraryClass {
  description: string | null;
  subclasses: Array<OnePerName<SubclassDetailRow>>;
  /** The rows of a name that stands in several books which `subclasses` does not give with their own texts, for a character that holds one of them; `unlisted`: of a book the campaign has switched off. Absent from an older server. */
  sameNamed?: Array<SubclassDetailRow & { unlisted?: boolean }>;
}
