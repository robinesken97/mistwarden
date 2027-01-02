// Added for Mistwarden on 2027-01-02.
/**
 * Where a 5E sheet's proficiencies, languages, feats, taught spells and starting gear came from, as far as the library's rows
 * do not say it: the picks (`originPicks` on the sheet), each under the id of what offered it. The creator and the level-up
 * write them, a change of species, class or background reads them (originChange.ts). Ids are those of the offers
 * (profGrants.ts) where there is one, and `originId` for the rows' own picks.
 */

import type { FifthEditionCharacterData, OriginPick } from '@/types/game-systems/fifthEdition';

const lower = (s: string | undefined) => (s ?? '').trim().toLowerCase();

/**
 * What a row lets the player pick or gives beside its features. `origin`: the name itself (a species' with its subspecies, which the
 * sheet's text runs together); where it stands, the other picks of that row are on record too. `gear`: each with its number before it.
 */
export type OriginPart = 'origin' | 'skills' | 'languages' | 'feats' | 'gear';

export const originId = (kind: 'species' | 'class' | 'background', owner: string, part: OriginPart) => `${kind}:${lower(owner)}:${part}`;
/** The feat a class level's Ability Score Improvement went to. */
export const classFeatId = (className: string, level: number) => `class:${lower(className)}:feat ${level}`;
/** What a lesson taught (characterBuilder.ts Lesson). */
export const lessonId = (key: string) => `lesson:${lower(key)}`;

export const readPicks = (sheet: Pick<FifthEditionCharacterData, 'originPicks'>, id: string): string[] | undefined =>
  sheet.originPicks?.find((p) => p.id === id)?.names;

/** The picks with `added` in place of those of the same id; one with no names is left out. */
export function withPickRecords(held: readonly OriginPick[] | undefined, added: readonly OriginPick[]): OriginPick[] {
  const next = added.map((p) => ({ id: p.id, names: p.names.map((n) => n.trim()).filter(Boolean) })).filter((p) => p.names.length > 0);
  return [...(held ?? []).filter((p) => !added.some((a) => a.id === p.id)), ...next];
}
