// Added for Mistwarden on 2026-12-25.
// ============================================
// Placing the creatures of a summoning or raising spell (POST
// .../maps/:id/summons): which spells the route knows, the choices each has
// for a slot, in the server's order (its `option` is a place in that list),
// and the line a sheet's cast says in the log. The server judges every
// request again (backend services/summons.ts); this only decides what the DM
// is offered.
// ============================================

import type { CreatureTemplate } from '@/types';
import { levelName } from './sheetMechanics';
import { creatureTypeWord, parseChallengeRating } from './rules/fifthEdition';
import { ANIMATE_DEAD_FORMS, animateDeadCount, conjureOptions, createUndeadOptions, spellKey } from './rules/effects/summons';

interface SummonSpell {
  name: string;
  level: number;
  /** The spell's range in feet (SRD 5.1). */
  rangeFt: number;
  /** The creature types it brings, as the server reads them; none for a spell that raises its own forms. */
  types: readonly string[];
  /** Over the list of creatures. */
  title: string;
}

export const SUMMON_SPELLS: readonly SummonSpell[] = [
  { name: 'Animate Dead', level: 3, rangeFt: 10, types: [], title: 'Forms' },
  { name: 'Conjure Animals', level: 3, rangeFt: 60, types: ['beast'], title: 'Beasts' },
  { name: 'Conjure Celestial', level: 7, rangeFt: 90, types: ['celestial'], title: 'Celestials' },
  { name: 'Conjure Elemental', level: 5, rangeFt: 90, types: ['elemental'], title: 'Elementals' },
  { name: 'Conjure Fey', level: 6, rangeFt: 90, types: ['fey', 'beast'], title: 'Fey and beasts' },
  { name: 'Conjure Minor Elementals', level: 4, rangeFt: 90, types: ['elemental'], title: 'Elementals' },
  { name: 'Conjure Woodland Beings', level: 4, rangeFt: 60, types: ['fey'], title: 'Fey' },
  { name: 'Create Undead', level: 6, rangeFt: 10, types: [], title: 'Forms' },
];

export const summonSpell = (name: string): SummonSpell | undefined => SUMMON_SPELLS.find((s) => spellKey(s.name) === spellKey(name));

/** One choice of a cast: how many creatures at most, and which. Its place in the list is the request's `option`. */
export interface SummonOption { count: number; maxCr?: number; forms?: readonly string[] }

/** The choices of a spell with a slot, in the server's order (backend services/summons.ts summonOptions). */
export function summonOptions(spell: string, slot: number): SummonOption[] {
  const raised = spellKey(spell) === 'animate dead' ? animateDeadCount(slot) : null;
  if (raised) return [{ count: raised.animate, forms: ANIMATE_DEAD_FORMS }];
  return (spellKey(spell) === 'create undead' ? createUndeadOptions(slot) : conjureOptions(spell, slot)) ?? [];
}

export const crWord = (cr: number): string => (cr > 0 && cr < 1 ? `1/${1 / cr}` : String(cr));

/** A creature's challenge rating and type as the server reads them for a cast: the row's own before its stat block's. */
export const summonCr = (c: CreatureTemplate): number | null => parseChallengeRating(c.challengeRating ?? c.statBlock?.challengeRating);
const typeOf = (c: CreatureTemplate) => creatureTypeWord(c.creatureType ?? c.statBlock?.creatureType ?? undefined);

/** What of the library this choice brings, the highest challenge rating first. Of two rows alike in name and rating the first stands. */
export function creaturesFor(spell: SummonSpell, option: SummonOption, library: readonly CreatureTemplate[]): CreatureTemplate[] {
  const key = (c: CreatureTemplate) => `${c.name.trim().toLowerCase()}|${summonCr(c)}`;
  const fits = library.filter((c) => {
    if (option.forms) return option.forms.includes(c.name.trim().toLowerCase());
    const cr = summonCr(c);
    return spell.types.includes(typeOf(c) ?? '') && cr !== null && cr <= option.maxCr!;
  });
  const seen = new Set<string>();
  return fits.filter((c) => !seen.has(key(c)) && seen.add(key(c)))
    .sort((a, b) => (summonCr(b) ?? 0) - (summonCr(a) ?? 0) || a.name.localeCompare(b.name));
}

// ── A cast, as the DM's side hears of it ──

/** A cast whose creatures are to be placed. `slotLevel` null: not known, so the window asks. */
export interface SummonCast {
  casterCharacterId: string;
  casterTokenId?: string | null;
  /** Null: opened from the caster's token, so the window asks. */
  spell: string | null;
  slotLevel: number | null;
  /** The log's line it was opened from, which stops offering it once the creatures stand. */
  logKey?: string;
}

const SAID = new RegExp(`^(.+) casts (${SUMMON_SPELLS.map((s) => s.name).join('|')}) \\(([^,)]+)`, 'i');

/** A summoning cast as a sheet says it in the log (sheetMechanics.ts castText), or null: "Maren casts Conjure Animals (3rd level)". */
export function saidSummon(text: string): { caster: string; spell: string; slotLevel: number } | null {
  const found = SAID.exec(text);
  const slotLevel = found ? [1, 2, 3, 4, 5, 6, 7, 8, 9].find((level) => levelName(level) === found[3].trim()) : undefined;
  const cast = found && slotLevel ? summonAt(found[2], slotLevel) : null;
  return found && cast && { caster: found[1], ...cast };
}

/** The spell by its own name, where it brings creatures at this level. */
export function summonAt(name: string, slotLevel: number): { spell: string; slotLevel: number } | null {
  const spell = summonSpell(name);
  return spell && summonOptions(spell.name, slotLevel).length > 0 ? { spell: spell.name, slotLevel } : null;
}

/** Sent on `window` by the log's Place creatures: the map opens its window (detail: SummonCast), and a panel that lies over the map folds. */
export const PLACE_CREATURES_EVENT = 'mistwarden:place-creatures';
export const requestSummon = (cast: SummonCast): void => { window.dispatchEvent(new CustomEvent<SummonCast>(PLACE_CREATURES_EVENT, { detail: cast })); };
