// Added for Mistwarden on 2027-01-01.
/**
 * The character builder's choices, kept on this device while it is open, so
 * that a reload or a closed tab loses nothing: one draft per user and
 * campaign (or the instance's library). A picture is not in it.
 */
import { optionalStorage } from '@/utils/optionalStorage';
import { withoutPicksOf } from '@/utils/featureChoices';
import { emptyBuilderState, type BuilderFeat, type BuilderState } from '@/utils/characterBuilder';
import type { ClassListRow, SubclassListRow } from '@/types/classes';
import type { BackgroundRow, FeatRow, SpeciesRow } from '@/types/characterOptions';

export interface BuilderDraft {
  state: BuilderState; step: number; rolls: number[]; skipped: string[];
  /** Whether the character is to belong to the campaign, or only takes its books. */
  join?: boolean;
  /** Sent to the server, and no answer came back: the character may exist already. */
  creating?: boolean;
}

/** Raised when BuilderState changes so that an older draft no longer fits. */
const VERSION = 1;

export const draftKey = (userId: string, campaignId: string | null) => `mistwarden:character-draft:${userId}:${campaignId ?? 'library'}`;

export function readDraft(key: string): BuilderDraft | null {
  try {
    const kept = JSON.parse(optionalStorage.getItem(key) ?? 'null') as (Partial<BuilderDraft> & { v?: number }) | null;
    if (kept?.v !== VERSION || !kept.state) return null;
    return { state: { ...emptyBuilderState(), ...kept.state }, step: kept.step ?? 0, rolls: kept.rolls ?? [], skipped: kept.skipped ?? [], join: kept.join, creating: kept.creating };
  } catch {
    return null;
  }
}

/** Whether the draft is kept now; a browser can refuse, or be full. */
export function keepDraft(key: string, draft: BuilderDraft): boolean {
  const text = JSON.stringify({ v: VERSION, ...draft });
  optionalStorage.setItem(key, text);
  return optionalStorage.getItem(key) === text;
}

export const dropDraft = (key: string) => optionalStorage.removeItem(key);

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A choice taken back, and by which the builder sees that it was made anew. */
export type Gone = { what: 'species' | 'subspecies' | 'background' | 'class' | 'subclass'; name: string } | { what: 'feat'; name: string; list: 'species' | 'extra' | 'level'; at: number };
export const stillGone = (gone: Gone[], { species, background, cls, speciesFeats, extraFeats, improvements }: BuilderState) => gone.filter((g) => {
  // A feat's slot that is gone itself asks for none any more.
  if (g.what === 'feat') return (g.list === 'species' ? speciesFeats[g.at] : g.list === 'extra' ? extraFeats[g.at] : improvements[g.at]?.mode === 'feat' ? improvements[g.at].feat : undefined) === null;
  const { what } = g;
  return what === 'species' ? !species : what === 'subspecies' ? !species?.subspecies : what === 'background' ? !background : what === 'class' ? !cls : !cls?.subclass;
});

/**
 * A draft's choices on the library as it is today: a row that was written
 * anew is found by its name, and a choice the library no longer has is taken
 * back with what hangs on it (`gone` names those). The player's own entries
 * have no row and stay.
 */
export function settleDraft(
  state: BuilderState,
  library: { species: SpeciesRow[]; backgrounds: BackgroundRow[]; classes: ClassListRow[]; subclasses: SubclassListRow[]; feats: FeatRow[] },
): { state: BuilderState; gone: Gone[] } {
  const gone: Gone[] = [];
  const next = { ...state };
  const rowOf = <T extends { id: string; name: string }>(rows: T[], chosen: { id?: string; name: string }) => rows.find((r) => r.id === chosen.id) ?? rows.find((r) => same(r.name, chosen.name));
  const find = <T extends { id: string; name: string }>(what: Exclude<Gone['what'], 'feat'>, rows: T[], chosen: { id?: string; name: string }) => {
    const row = rowOf(rows, chosen);
    if (!row) gone.push({ what, name: chosen.name });
    return row;
  };
  if (state.species?.id) {
    const { subspecies } = state.species;
    const row = find('species', library.species, state.species);
    const sub = !subspecies || !!row?.data.subspecies.some((s) => s.name === subspecies);
    if (row && !sub) gone.push({ what: 'subspecies', name: subspecies });
    next.species = row ? { ...state.species, id: row.id, ...(sub ? {} : { subspecies: undefined }) } : null;
    if (!row || !sub) Object.assign(next, { speciesChoices: [], speciesSkills: [], speciesFeats: [], choicePicks: withoutPicksOf(next.choicePicks, 'species') });
  }
  if (state.background?.id) {
    const row = find('background', library.backgrounds, state.background);
    next.background = row ? { ...state.background, id: row.id } : null;
    if (!row) Object.assign(next, { gold: null, backgroundSkills: [] });
  }
  if (state.cls?.id) {
    const { subclass } = state.cls;
    const row = find('class', library.classes, state.cls);
    next.cls = row ? { ...state.cls, id: row.id } : null;
    if (!row) Object.assign(next, { classSkills: [], equipmentChoices: [], spells: [], choicePicks: withoutPicksOf(next.choicePicks, 'class', 'subclass') });
    else if (subclass && !library.subclasses.some((s) => same(s.className, row.name) && s.name === subclass)) {
      gone.push({ what: 'subclass', name: subclass });
      next.cls = { ...next.cls!, subclass: undefined };
      next.choicePicks = withoutPicksOf(next.choicePicks, 'subclass');
    }
  }
  const feat = (f: BuilderFeat | null, list: 'species' | 'extra' | 'level', at: number): BuilderFeat | null => {
    if (!f?.id) return f;
    const row = rowOf(library.feats, f);
    if (!row) gone.push({ what: 'feat', name: f.name, list, at });
    return row ? { ...f, id: row.id } : null;
  };
  next.speciesFeats = next.speciesFeats.map((f, i) => feat(f, 'species', i));
  next.extraFeats = next.extraFeats.map((f, i) => feat(f, 'extra', i));
  next.improvements = Object.fromEntries(Object.entries(next.improvements).map(([level, x]) => [level, { ...x, feat: feat(x.feat, 'level', Number(level)) }]));
  return { state: next, gone };
}
