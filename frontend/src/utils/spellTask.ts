// Added for Mistwarden on 2027-01-02.
/** What a class's spell step asks for, in words: its title and sentence, how far it is, what is open, and what goes past the rules. Every choice past them stays allowed. */
import { listed } from '@/utils/listed';
import { nameKey } from '@/utils/onePerName';
import { limitCount, type OpenClassSpells, type OpenSpell, type SpellGain } from '@/utils/rules/classSpells';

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
export const takeAway = (n: number) => (n === 1 ? 'Take one away, or keep it if your DM allows it.' : `Take ${n} away, or keep them if your DM allows it.`);
/** "a Cleric", "an Artificer". */
export const aClass = (name: string) => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
const orWords = (words: readonly string[]) => words.map((w) => w.toLowerCase()).join(' or ');

/** A cantrip a species or feat gives already: nobody chooses it again. */
export const givenCantrip = (s: OpenSpell) => s.level === 0 && s.state === 'open' && s.sources.some((x) => x.kind === 'given');
/** Given by a feature, a species or a feat: nobody chooses it or takes it back. */
export const givenSpell = (s: OpenSpell) => s.state === 'always' || s.state === 'given' || givenCantrip(s);
/** Who gives a spell, or whose list it is on. `teacher`: who teaches it, where a lesson does (the builder). */
export function spellSourceName(s: OpenSpell, teacher?: string): string {
  const from = teacher ?? (s.sources.find((x) => x.kind === 'always' || x.kind === 'given') ?? s.sources[0])?.text.split(':')[0];
  if (from && (teacher !== undefined || givenSpell(s) || !s.sources.some((x) => x.kind === 'sheet'))) return from.replace(/ spell list$/, '');
  return s.spell ? 'Added' : 'Your own';
}
const held = (s: OpenSpell) => s.state === 'prepared' || s.state === 'known' || s.state === 'book';
/** Whose a spell is that the character had before: the list shows it, and nobody chooses it here. */
export const ON_SHEET = 'Your sheet';
/** The class's spells on the sheet beside those picked now, by name. */
export const keptSpells = (c: OpenClassSpells, picked: ReadonlySet<string>) =>
  [...c.cantripSpells, ...c.levels.flatMap((l) => l.spells)].filter((s) => held(s) && !picked.has(spellKey(s.name))).map((s) => spellKey(s.name));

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
    if (over(count, limit)) notes.push({ id, text: `${count} of ${limit} ${said}. ${why}`, advice: takeAway(count - limit!) });
  };
  tooMany('cantrips', cantrips, known, 'cantrips', whyCantrips);
  tooMany('book', c.way === 'book' ? book : 0, c.book, 'spells in the book', `${sentence(aClass(c.name))} of level ${c.level} starts with ${c.book}.`);
  tooMany('spells', ready, max, c.way === 'known' ? 'known' : 'prepared', whySpells);
  const own = [...c.cantripSpells, ...levelled].filter((s) => !taught?.all.has(spellKey(s.name)));
  for (const s of own) if (s.note) notes.push({ id: `list:${spellKey(s.name)}`, text: s.note.why, advice: takeAway(1) });
  const strange = own.filter((s) => s.otherSchool && !s.note && held(s)).length;
  if (c.schools && strange > (c.anySchool ?? 0)) {
    notes.push({ id: 'schools', text: `${counted(strange, 'spell')} of another school. ${sentence(aClass(c.name))} of level ${c.level} learns ${orWords(c.schools)}${c.anySchool ? `, and ${c.anySchool} of any school` : ' only'}.`, advice: takeAway(strange - (c.anySchool ?? 0)) });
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

/** The same for a level gained (`c` after it): what is new to choose, and what goes past it. `onTop`: picked for a feature beside the class's number, on a card of its own. */
export function levelTask(c: OpenClassSpells, gain: SpellGain, picked: ReadonlyArray<{ name: string; level: number; onTop?: boolean }>): Pick<SpellTask, 'title' | 'text' | 'notes' | 'cantrips' | 'counters'> {
  const mine = picked.filter((s) => !s.onTop);
  const cantrips = limitCount(gain.cantrips, mine.filter((s) => s.level === 0).length);
  const spells = c.way === 'list' ? c.counts.spells : limitCount(gain.learn, mine.filter((s) => s.level > 0).length);
  const more = c.way === 'list' ? gain.prepare?.more ?? 0 : gain.learn.count ?? 0;
  const words = [
    gain.cantrips.count ? `choose ${counted(gain.cantrips.count, 'cantrip')}` : '',
    more > 0 ? { list: `prepare ${more} more ${more === 1 ? 'spell' : 'spells'}`, known: `learn ${counted(more, 'spell')}`, book: `write ${counted(more, 'spell')} into your book` }[c.way] : '',
  ].filter(Boolean).join(' and ');
  const text = [
    gain.opens ? `Spells of ${ordinalLevel(gain.opens)} are open now.` : '',
    c.way === 'list' && gain.prepare ? `You can prepare ${gain.prepare.max} in all.` : '',
    c.way === 'book' ? 'Prepare them on your sheet after a long rest.' : '',
    'Press a spell to read it, press its circle to choose it or to take it back.',
  ].filter(Boolean).join(' ');
  const notes: RuleNote[] = [];
  const tooMany = (id: string, { kind, count, limit, why }: typeof spells, said: string) => { if (kind === 'over') notes.push({ id, text: `${limit ? `${count} of ${limit} ${said}. ` : ''}${why}`, advice: takeAway(count - limit!) }); };
  tooMany('cantrips', cantrips, 'new cantrips');
  tooMany('spells', spells, c.way === 'list' ? 'prepared' : 'new spells');
  const names = new Set(mine.map((s) => spellKey(s.name)));
  const chosen = [...c.cantripSpells, ...c.levels.flatMap((l) => l.spells)].filter((s) => names.has(spellKey(s.name)));
  for (const s of chosen) if (s.note) notes.push({ id: `list:${spellKey(s.name)}`, text: s.note.why, advice: takeAway(1) });
  const strange = chosen.filter((s) => s.otherSchool && !s.note).length;
  if (c.schools && strange > (gain.anySchool ?? 0)) {
    notes.push({ id: 'schools', text: `${counted(strange, 'spell')} of another school. ${sentence(aClass(c.name))} learns ${orWords(c.schools)}${gain.anySchool ? `, and at this level ${gain.anySchool} of any school` : ' at this level'}.`, advice: takeAway(strange - (gain.anySchool ?? 0)) });
  }
  const count = ({ count: n, limit }: typeof spells) => ({ count: n, limit: limit ?? undefined });
  return {
    title: words ? sentence(words) : `Your spells at level ${gain.level}`, text, notes, cantrips: count(cantrips),
    counters: c.highest && (c.way === 'list' || more > 0 || spells.count > 0) ? [{ word: { list: 'Prepared', known: 'Learned', book: 'Book' }[c.way], ...count(spells), over: spells.kind === 'over' }] : [],
  };
}
