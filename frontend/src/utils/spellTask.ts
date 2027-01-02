// Added for Mistwarden on 2027-01-02.
/** What a class's spell step asks for, in words: its title and sentence, how far it is, what is open, and what goes past the rules. Every choice past them stays allowed. */
import { listed } from '@/utils/listed';
import { nameKey } from '@/utils/onePerName';
import type { OpenClassSpells, OpenSpell } from '@/utils/rules/classSpells';

/** Something that differs from the rules, with its reason and what to do about it. Never a stop. */
export interface RuleNote { id: string; text: string; advice: string }

export interface SpellsLeft { cantrips: number; spells: number; prepare: number }

export interface SpellTask {
  title: string;
  text: string;
  cantrips: { count: number; limit?: number };
  /** Beside "Suggest": how many are prepared, known or in the book. */
  counters: Array<{ word: string; count: number; limit?: number; over: boolean }>;
  /** Choices still open, and what they are. `prepare`: only a book's, whose `spells` are the ones to write into it. */
  open: number;
  left: SpellsLeft;
  notes: RuleNote[];
}

/**
 * What lessons teach (species, feats, class features), by lower-cased name: in the builder each has a card of its own. `beside`: what
 * stands only there, so the step asks for the class's own number. Without it (sheet, level-up) the numbers hold what features add.
 * `within`: spells still to pick on a card though the class's number holds them (Magical Secrets), which the list leaves room for.
 */
export interface Taught { all: ReadonlySet<string>; beside: ReadonlySet<string>; within?: number }

const ORDINALS = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];
/** As the class's list tells two spells apart: an iPad's curly apostrophe makes no second one. */
export const spellKey = (name: string) => nameKey({ name }).trim();
export const ordinalLevel = (level: number) => `${ORDINALS[level]} level`;
const counted = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** "2 cantrips and 4 spells": what is open, in words. */
export const leftWords = ({ cantrips, spells, prepare }: SpellsLeft) =>
  listed([cantrips ? counted(cantrips, 'cantrip') : '', spells ? counted(spells, 'spell') : '', prepare ? `${prepare} to prepare` : ''].filter(Boolean));
export const levelsUpTo = (highest: number) => (highest <= 1 ? '1st level' : highest === 2 ? '1st and 2nd level' : `1st to ${ordinalLevel(highest)}`);
/** Whose list the class chooses from: a Fighter's casting subclass has the Wizard's. */
export const listName = (c: Pick<OpenClassSpells, 'lists'>) => c.lists[c.lists.length - 1];

const sentence = (s: string) => s[0].toUpperCase() + s.slice(1);
/** What to do about `n` too many, in every step that counts. */
export const takeBack = (n: number) => (n === 1 ? 'Take one back, or keep it if your DM allows it.' : `Take ${n} back, or keep them if your DM allows it.`);
/** "3 of 2 chosen.": a number gone past, or null. `why`: where the number comes from. */
export const overNote = (id: string, count: number, limit: number | undefined, said = 'chosen', why = ''): RuleNote | null =>
  (limit === undefined || count <= limit ? null : { id, text: [`${count} of ${limit} ${said}.`, why].filter(Boolean).join(' '), advice: takeBack(count - limit) });
/** A choice whose prerequisites are not met, and what it lacks. */
export const unmetNote = (name: string, lacks: readonly string[]): RuleNote => ({ id: `unmet:${name}`, text: `${name} needs ${listed([...lacks])}.`, advice: 'Take it back, or keep it if your DM allows it.' });
export const noteWords = (n: RuleNote) => `${n.text} ${n.advice}`;
/** "a Cleric", "an Artificer". */
export const aClass = (name: string) => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
const orWords = (words: readonly string[]) => words.map((w) => w.toLowerCase()).join(' or ');

/** A cantrip a species or feat gives already: nobody chooses it again. */
export const givenCantrip = (s: OpenSpell) => s.level === 0 && s.state === 'open' && s.sources.some((x) => x.kind === 'given');
const held = (s: OpenSpell) => s.state === 'prepared' || s.state === 'known' || s.state === 'book';

export function spellTask(c: OpenClassSpells, taught?: Taught): SpellTask {
  const levelled = c.levels.flatMap((l) => l.spells);
  const onCard = (s: OpenSpell) => !!taught?.beside.has(spellKey(s.name));
  const mine = (s: OpenSpell) => s.counts && !onCard(s);
  const number = (kind: 'cantrips' | 'spells', own: number | undefined) => (taught ? { limit: own, why: c.why[kind] } : { limit: c.counts[kind].limit ?? undefined, why: c.counts[kind].why });
  const cantrips = c.cantripSpells.filter(mine).length;
  const ready = levelled.filter(mine).length;
  const book = levelled.filter((s) => held(s) && !onCard(s)).length;
  const { limit: known, why: whyCantrips } = number('cantrips', c.cantrips);
  const { limit: max, why: whySpells } = number('spells', c.max);
  const list = listName(c);
  const levels = levelsUpTo(c.highest);

  const asks = {
    list: max && `prepare ${counted(max, 'spell')}`,
    known: max && counted(max, 'spell'),
    book: `${counted(c.book ?? 0, 'spell')} for your book${max ? `, then prepare ${max}` : ''}`,
  }[c.way];
  const words = [known ? `choose ${counted(known, 'cantrip')}` : '', asks ? (c.way === 'list' || known ? asks : `choose ${asks}`) : ''].filter(Boolean).join(' and ');
  const title = words ? sentence(words) : 'Choose your spells';

  const schools = c.schools && `They are ${orWords(c.schools)}${c.anySchool ? `, but for ${c.anySchool} of any school` : ''}.`;
  const text = [
    known ? `Pick ${counted(known, 'cantrip')}.` : '',
    !c.highest ? '' : {
      list: `From all ${list} spells of ${levels}, prepare ${max ? `${max} in total` : 'the ones you want ready'}.`,
      known: `Learn ${max ?? 'your'} ${list} spells of ${levels}. You can always cast what you know.`,
      book: `Write ${c.book} ${list} spells of ${levels} into your book with the first circle, then choose ${max ?? 'some'} of them to prepare with the second.`,
    }[c.way],
    schools ?? '',
    `Press a spell to read it, press its circle ${c.way === 'book' ? 'again' : 'to choose it or'} to take it back.`,
  ].filter(Boolean).join(' ');

  const over = (count: number, limit: number | undefined) => limit !== undefined && count > limit;
  const notes: RuleNote[] = [];
  const tooMany = (id: string, count: number, limit: number | undefined, said: string, why: string) => {
    const note = overNote(id, count, limit, said, why);
    if (note) notes.push(note);
  };
  tooMany('cantrips', cantrips, known, 'cantrips', whyCantrips);
  tooMany('book', c.way === 'book' ? book : 0, c.book, 'spells in the book', `${sentence(aClass(c.name))} of level ${c.level} starts with ${c.book}.`);
  tooMany('spells', ready, max, c.way === 'known' ? 'known' : 'prepared', whySpells);
  const own = [...c.cantripSpells, ...levelled].filter((s) => !taught?.all.has(spellKey(s.name)));
  for (const s of own) if (s.note) notes.push({ id: `list:${spellKey(s.name)}`, text: s.note.why, advice: takeBack(1) });
  const strange = own.filter((s) => s.otherSchool && !s.note && held(s)).length;
  if (c.schools && strange > (c.anySchool ?? 0)) {
    notes.push({ id: 'schools', text: `${counted(strange, 'spell')} of another school. ${sentence(aClass(c.name))} of level ${c.level} learns ${orWords(c.schools)}${c.anySchool ? `, and ${c.anySchool} of any school` : ' only'}.`, advice: takeBack(strange - (c.anySchool ?? 0)) });
  }

  const openOf = (limit: number | undefined, count: number) => Math.max(0, (limit ?? 0) - count);
  const openCantrips = openOf(known, cantrips);
  const openBook = c.way === 'book' ? openOf(c.book, book) : 0;
  const openReady = openOf(max, ready + (taught?.within ?? 0));
  return {
    title, text, notes,
    open: openCantrips + openBook + openReady,
    left: c.way === 'book' ? { cantrips: openCantrips, spells: openBook, prepare: openReady } : { cantrips: openCantrips, spells: openReady, prepare: 0 },
    cantrips: { count: cantrips, limit: known },
    counters: c.highest ? [
      ...(c.way === 'book' ? [{ word: 'Book', count: book, limit: c.book, over: over(book, c.book) }] : []),
      { word: c.way === 'known' ? 'Known' : 'Prepared', count: ready, limit: max, over: over(ready, max) },
    ] : [],
  };
}

/**
 * What the spells a level-up adds go past: the builder's notes, of the class as it stands after the level, that a spell added now is
 * part of. A spell a lesson brings (`lesson`) is held to that lesson. `book`: how many a book gains with the level.
 */
export function learnedNotes(c: OpenClassSpells, learned: ReadonlyArray<{ name: string; level: number; lesson?: string }>, book?: number): RuleNote[] {
  const own = learned.filter((s) => !s.lesson);
  const levelled = own.filter((s) => s.level > 0);
  const names = new Set(own.map((s) => spellKey(s.name)));
  const about = (n: RuleNote) => (n.id === 'cantrips' ? levelled.length < own.length
    : n.id === 'spells' ? c.way === 'known' && levelled.length > 0
      : n.id === 'schools' ? levelled.length > 0 : n.id.startsWith('list:') && names.has(n.id.slice(5)));
  const inBook = c.way === 'book' ? overNote('book', levelled.length, book, 'spells for the book', `${sentence(aClass(c.name))} writes ${book} with this level.`) : null;
  const rows = [...c.cantripSpells, ...c.levels.flatMap((l) => l.spells)];
  const listless = own.filter((s) => c.listed && rows.some((h) => spellKey(h.name) === spellKey(s.name) && !h.spell));
  return [...(inBook ? [inBook] : []), ...spellTask(c).notes.filter(about),
    ...listless.map((s) => ({ id: `listless:${spellKey(s.name)}`, text: `${s.name} is on no spell list.`, advice: takeBack(1) }))];
}
