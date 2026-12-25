// Added for Mistwarden on 2026-12-25.
/**
 * The diseases, poisons and madness tables of SRD 5.1 that `affliction.apply` takes, as the DM's window lists them
 * (components/campaign/AfflictionDialog.tsx), and which step the DM can take on one (tokenCard/AfflictionSteps.tsx).
 * What each does is the server's: backend/src/utils/afflictions.ts, whose data
 * backend/src/__tests__/keepInStep.test.ts compares with this list.
 */

export type AfflictionKind = 'disease' | 'poison' | 'madness';

export interface AfflictionEntry {
  id: string;
  name: string;
  kind: AfflictionKind;
  /** The DC of the Constitution save against it; none for madness. */
  dc?: number;
  /** Kept from the players unless the DM says otherwise. */
  hidden?: true;
  /** A save failed by 5 or more adds something. */
  failedByFive?: true;
  /** What `affliction.advance` does to it: another save, or a rest without one. Absent: nothing to advance. */
  step?: 'save' | 'rest';
}

export const AFFLICTION_LIST: readonly AfflictionEntry[] = [
  { id: 'cackle-fever', name: 'Cackle Fever', kind: 'disease', dc: 10, hidden: true, step: 'save' },
  { id: 'sewer-plague', name: 'Sewer Plague', kind: 'disease', dc: 11, hidden: true, step: 'save' },
  { id: 'sight-rot', name: 'Sight Rot', kind: 'disease', dc: 15, hidden: true, step: 'rest' },
  { id: 'assassins-blood', name: "Assassin's Blood", kind: 'poison', dc: 10 },
  { id: 'burnt-othur-fumes', name: 'Burnt Othur Fumes', kind: 'poison', dc: 13, step: 'save' },
  { id: 'crawler-mucus', name: 'Crawler Mucus', kind: 'poison', dc: 13, step: 'save' },
  { id: 'drow-poison', name: 'Drow Poison', kind: 'poison', dc: 13, failedByFive: true },
  { id: 'essence-of-ether', name: 'Essence of Ether', kind: 'poison', dc: 15 },
  { id: 'malice', name: 'Malice', kind: 'poison', dc: 15 },
  { id: 'midnight-tears', name: 'Midnight Tears', kind: 'poison', dc: 17, hidden: true },
  { id: 'oil-of-taggit', name: 'Oil of Taggit', kind: 'poison', dc: 13 },
  { id: 'pale-tincture', name: 'Pale Tincture', kind: 'poison', dc: 16, step: 'save' },
  { id: 'purple-worm-poison', name: 'Purple Worm Poison', kind: 'poison', dc: 19 },
  { id: 'serpent-venom', name: 'Serpent Venom', kind: 'poison', dc: 11 },
  { id: 'torpor', name: 'Torpor', kind: 'poison', dc: 15 },
  { id: 'truth-serum', name: 'Truth Serum', kind: 'poison', dc: 11 },
  { id: 'wyvern-poison', name: 'Wyvern Poison', kind: 'poison', dc: 15 },
  { id: 'madness-short', name: 'Short-Term Madness', kind: 'madness' },
  { id: 'madness-long', name: 'Long-Term Madness', kind: 'madness' },
  { id: 'madness-indefinite', name: 'Indefinite Madness', kind: 'madness' },
];

/**
 * The step the DM can take on the affliction an effect's `source.id` names ("aff:cackle-fever;dc=9;f=1", sent to the DM
 * alone), or null where it is no affliction or has nothing to advance. `symptoms`: a disease that still incubates.
 */
export function afflictionStep(sourceId: string | undefined): 'save' | 'rest' | 'symptoms' | null {
  if (!sourceId?.startsWith('aff:')) return null;
  const [id, ...state] = sourceId.slice('aff:'.length).split(';');
  const entry = AFFLICTION_LIST.find((a) => a.id === id);
  if (!entry?.step) return null;
  return state.includes('i') ? 'symptoms' : entry.step;
}
