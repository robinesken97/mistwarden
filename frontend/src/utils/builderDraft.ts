// Added for Mistwarden on 2027-01-01.
/**
 * The character builder's choices, kept on this device while it is open, so
 * that a reload or a closed tab loses nothing: one draft per user and
 * campaign (or the instance's library). A picture is not in it.
 */
import { optionalStorage } from '@/utils/optionalStorage';
import { hash } from '@/utils/playerColor';
import { classPickerIds } from '@/utils/spells';
import { withoutPicksOf } from '@/utils/featureChoices';
import { emptyBuilderState, speciesNumbers, type BuilderFeat, type BuilderState } from '@/utils/characterBuilder';
import { pickedRow, sameName } from '@/utils/onePerName';
import type { ClassListRow, SubclassListRow } from '@/types/classes';
import type { SpellSummary } from '@/types/spells';
import type { BackgroundRow, FeatRow, SpeciesRow } from '@/types/characterOptions';

export interface BuilderDraft {
  state: BuilderState; step: number; rolls: number[]; skipped: string[];
  /** Made with the draft and the same in every tab that shows it: with the choices it names one creation (creationId). */
  id?: string;
  /** Whether the character is to belong to the campaign, or only takes its books. */
  join?: boolean;
  /** The class is from another book than the chosen spells were picked for, and they are still to be compared with its list (settleSpells). */
  spellsUnread?: boolean;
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
    return { state: { ...emptyBuilderState(), ...kept.state }, step: kept.step ?? 0, rolls: kept.rolls ?? [], skipped: kept.skipped ?? [], id: kept.id, join: kept.join, creating: kept.creating, spellsUnread: kept.spellsUnread };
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

/** The id a character is created with: of one draft and the same choices there is one character, from whichever tab it is sent and however often. */
export const creationId = (id: string, { state, join }: Pick<BuilderDraft, 'state' | 'join'>) => `${id}:${hash(JSON.stringify([state, join ?? null])).toString(36)}`;

export const dropDraft = (key: string) => optionalStorage.removeItem(key);

/** A choice taken back, and by which the builder sees that it was made anew. */
export type Gone = { what: 'species' | 'subspecies' | 'background' | 'class' | 'subclass'; name: string } | { what: 'feat'; name: string; list: 'species' | 'extra' | 'level'; at: number };
export const stillGone = (gone: Gone[], { species, background, cls, speciesFeats, extraFeats, improvements }: BuilderState) => gone.filter((g) => {
  // A feat's slot that is gone itself asks for none any more.
  if (g.what === 'feat') return (g.list === 'species' ? speciesFeats[g.at] : g.list === 'extra' ? extraFeats[g.at] : improvements[g.at]?.mode === 'feat' ? improvements[g.at].feat : undefined) === null;
  const { what } = g;
  return what === 'species' ? !species : what === 'subspecies' ? !species?.subspecies : what === 'background' ? !background : what === 'class' ? !cls : !cls?.subclass;
});

/** A choice that is another book's now: its name, and that book. */
export interface Moved { name: string; source: string }
/** The moved choices that still stand, one line a name and book. */
export function stillMoved(moved: Moved[], { species, background, cls, speciesFeats, extraFeats, improvements }: BuilderState): Moved[] {
  const held = [species?.name, background?.name, cls?.name, cls?.subclass, ...[...speciesFeats, ...extraFeats, ...Object.values(improvements).map((i) => i.feat)].map((f) => f?.name)];
  return moved.filter((m, i) => held.includes(m.name) && moved.findIndex((o) => o.name === m.name && o.source === m.source) === i);
}

/**
 * The chosen spells once their class is another book's (settleDraft `moved`): those the library no longer has, or that its list
 * does not hold, go and are named. `sheet` is the one the choices make, for what a subclass or a feature adds to the list. The
 * player's own spells have no row and stay.
 */
export function settleSpells(chosen: BuilderState['spells'], library: readonly SpellSummary[], className: string, sheet: unknown): { spells: BuilderState['spells']; left: string[] } {
  const offered = classPickerIds(library, className, sheet);
  const left: string[] = [];
  const spells = chosen.flatMap((spell) => {
    if (!spell.librarySpellId) return [spell];
    const row = library.find((r) => r.id === spell.librarySpellId) ?? library.find((r) => sameName(r.name, spell.name));
    if (row && (!offered || offered.has(row.id))) return [{ ...spell, librarySpellId: row.id }];
    left.push(spell.name);
    return [];
  });
  return { spells, left };
}

/**
 * A draft's choices on the library as it is today: a row that was written
 * anew is found by its name and book, and a choice the library no longer has is taken
 * back with what hangs on it (`gone` names those). Where only another book
 * still has the name, the choice is that book's now (`moved` names it) without
 * the picks it does not offer; those of its features' choices withPicks
 * (utils/featureChoices.ts) leaves out and names. The player's own entries have
 * no row and stay.
 */
export function settleDraft(
  state: BuilderState,
  library: { species: SpeciesRow[]; backgrounds: BackgroundRow[]; classes: ClassListRow[]; subclasses: SubclassListRow[]; feats: FeatRow[] },
): { state: BuilderState; gone: Gone[]; moved: Moved[] } {
  const gone: Gone[] = [];
  const moved: Moved[] = [];
  const next = { ...state };
  /** Whether the draft's book is not the one its row is from; a draft from before the book was kept does not say. */
  const moves = (row: Moved | undefined, source: string | undefined) => {
    if (!row || !source || row.source === source) return false;
    moved.push({ name: row.name, source: row.source });
    return true;
  };
  const offered = (from: string[] | undefined) => (skill: string) => !from?.length || from.includes(skill);
  const find = <T extends { id: string; name: string; source: string }>(what: Exclude<Gone['what'], 'feat'>, rows: T[], chosen: { id?: string; name: string; source?: string }) => {
    const row = pickedRow(rows, chosen);
    if (!row) gone.push({ what, name: chosen.name });
    return row;
  };
  if (state.species?.id) {
    const { subspecies } = state.species;
    const row = find('species', library.species, state.species);
    const sub = row?.data.subspecies.find((s) => sameName(s.name, subspecies));
    if (row && subspecies && !sub) gone.push({ what: 'subspecies', name: subspecies });
    next.species = row ? { ...state.species, id: row.id, subspecies: sub?.name } : null;
    if (!row || (subspecies && !sub)) Object.assign(next, { speciesChoices: [], speciesSkills: [], speciesFeats: [], choicePicks: withoutPicksOf(next.choicePicks, 'species') });
    if (row && moves(row, state.species.source)) {
      const { skillChoices, skillsFrom } = speciesNumbers(row, sub?.name);
      next.species = { ...next.species!, source: row.source };
      next.speciesSkills = next.speciesSkills.filter(offered(skillsFrom)).slice(0, skillChoices ?? 0);
    }
  }
  if (state.background?.id) {
    const row = find('background', library.backgrounds, state.background);
    next.background = row ? { ...state.background, id: row.id } : null;
    if (!row) Object.assign(next, { gold: null, backgroundSkills: [] });
    else if (moves(row, state.background.source)) {
      const { count = 0, from } = row.data.skillChoices ?? {};
      next.background = { ...next.background!, source: row.source };
      // One place per select: a pick taken back leaves its own empty.
      next.backgroundSkills = state.backgroundSkills.slice(0, count).map((s) => (offered(from)(s) ? s : ''));
    }
  }
  if (state.cls?.id) {
    const { subclass, subclassSource } = state.cls;
    const row = find('class', library.classes, state.cls);
    next.cls = row ? { ...state.cls, id: row.id } : null;
    if (!row) Object.assign(next, { classSkills: [], equipmentChoices: [], spells: [], choicePicks: withoutPicksOf(next.choicePicks, 'class', 'subclass') });
    else if (moves(row, state.cls.source)) {
      const { hitDie, skillChoices } = row.progression;
      next.cls = { ...next.cls!, source: row.source, hitDie };
      // The equipment's options are counted in the old book's lines.
      Object.assign(next, { classSkills: state.classSkills.filter(offered(skillChoices?.from)).slice(0, skillChoices?.count ?? 0), equipmentChoices: [], wealth: undefined });
    }
    if (row && subclass) {
      const held = find('subclass', library.subclasses.filter((s) => sameName(s.className, row.name)), { name: subclass, source: subclassSource });
      next.cls = { ...next.cls!, subclass: held?.name, ...(held && moves(held, subclassSource) && { subclassSource: held.source }) };
      if (!held) next.choicePicks = withoutPicksOf(next.choicePicks, 'subclass');
    }
  }
  const feat = (f: BuilderFeat | null, list: 'species' | 'extra' | 'level', at: number): BuilderFeat | null => {
    if (!f?.id) return f;
    const row = pickedRow(library.feats, f);
    if (!row) { gone.push({ what: 'feat', name: f.name, list, at }); return null; }
    const { ability } = f;
    return { ...f, id: row.id, ...(moves(row, f.source) && { source: row.source, ability: ability && row.data.abilityBonus?.from.includes(ability) ? ability : undefined }) };
  };
  next.speciesFeats = next.speciesFeats.map((f, i) => feat(f, 'species', i));
  next.extraFeats = next.extraFeats.map((f, i) => feat(f, 'extra', i));
  next.improvements = Object.fromEntries(Object.entries(next.improvements).map(([level, x]) => [level, { ...x, feat: feat(x.feat, 'level', Number(level)) }]));
  return { state: next, gone, moved };
}
