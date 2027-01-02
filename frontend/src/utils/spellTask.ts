// Added for Mistwarden on 2027-01-02.
/** What a class's spell step asks for, in words: its title and sentence, how far it is, what is open, and what goes past the rules. Every choice past them stays allowed. */
import type { OpenClassSpells, OpenSpell } from '@/utils/rules/classSpells';

/** Something that differs from the rules, with its reason and what to do about it. Never a stop. */
export interface RuleNote { id: string; text: string; advice: string }

export interface SpellTask {
  title: string;
  text: string;
  cantrips: { count: number; limit?: number };
  /** Beside "Suggest": how many are prepared, known or in the book. */
  counters: Array<{ word: string; count: number; limit?: number; over: boolean }>;
  /** Choices still open, and the same in words ("2 cantrips and 1 spell"). */
  open: number;
  left: string;
  notes: RuleNote[];
}

/** What lessons teach (species, feats, class features), by lower-cased name: it has a card of its own. `beside`: it does not count toward the class's numbers. */
export interface Taught { all: ReadonlySet<string>; beside: ReadonlySet<string> }

const ORDINALS = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];
export const spellKey = (name: string) => name.trim().toLowerCase();
export const ordinalLevel = (level: number) => `${ORDINALS[level]} level`;
const counted = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const levelsUpTo = (highest: number) => (highest <= 1 ? '1st level' : highest === 2 ? '1st and 2nd level' : `1st to ${ordinalLevel(highest)}`);
/** Whose list the class chooses from: a Fighter's casting subclass has the wizard's. */
export const listName = (c: Pick<OpenClassSpells, 'lists'>) => c.lists[c.lists.length - 1].toLowerCase();

const takeAway = (n: number) => (n === 1 ? 'Take one away, or keep it if your DM allows it.' : `Take ${n} away, or keep them if your DM allows it.`);
const orWords = (words: readonly string[]) => words.map((w) => w.toLowerCase()).join(' or ');

const held = (s: OpenSpell) => s.state === 'prepared' || s.state === 'known' || s.state === 'book';

export function spellTask(c: OpenClassSpells, taught: Taught = { all: new Set(), beside: new Set() }): SpellTask {
  const levelled = c.levels.flatMap((l) => l.spells);
  const mine = (s: OpenSpell) => s.counts && !taught.beside.has(spellKey(s.name));
  const cantrips = c.cantripSpells.filter(mine).length;
  const ready = levelled.filter(mine).length;
  const book = levelled.filter((s) => held(s) && !taught.beside.has(spellKey(s.name))).length;
  const { max } = c;
  const list = listName(c);
  const levels = levelsUpTo(c.highest);

  const asks = {
    list: max && `prepare ${counted(max, 'spell')}`,
    known: max && counted(max, 'spell'),
    book: `${counted(c.book ?? 0, 'spell')} for your book${max ? `, then prepare ${max}` : ''}`,
  }[c.way];
  const words = [c.cantrips ? `choose ${counted(c.cantrips, 'cantrip')}` : '', asks ? (c.way === 'list' || c.cantrips ? asks : `choose ${asks}`) : ''].filter(Boolean).join(' and ');
  const title = words ? words[0].toUpperCase() + words.slice(1) : 'Choose your spells';

  const schools = c.schools && `They are ${orWords(c.schools)}${c.anySchool ? `, but for ${c.anySchool} of any school` : ''}.`;
  const text = [
    c.cantrips ? `Pick ${counted(c.cantrips, 'cantrip')}.` : '',
    !c.highest ? '' : {
      list: `From all ${list} spells of ${levels}, prepare ${max ? `${max} in total` : 'the ones you want ready'}.`,
      known: `Learn ${max ?? 'your'} ${list} spells of ${levels}. You can always cast what you know.`,
      book: `Write ${c.book} ${list} spells of ${levels} into your book with the first circle, then choose ${max ?? 'some'} of them to prepare with the second.`,
    }[c.way],
    schools ?? '',
    `Press a spell to read it${c.way === 'book' ? '' : ', press the circle at the right to choose it'}.`,
  ].filter(Boolean).join(' ');

  const over = (count: number, limit: number | undefined) => limit !== undefined && count > limit;
  const notes: RuleNote[] = [];
  const tooMany = (id: string, count: number, limit: number | undefined, said: string, why: string) => {
    if (over(count, limit)) notes.push({ id, text: `${count} of ${limit} ${said}. ${why}`, advice: takeAway(count - limit!) });
  };
  tooMany('cantrips', cantrips, c.cantrips, 'cantrips', c.why.cantrips);
  tooMany('book', c.way === 'book' ? book : 0, c.book, 'spells in the book', `A ${c.name.toLowerCase()} of level ${c.level} starts with ${c.book}.`);
  tooMany('spells', ready, max, c.way === 'known' ? 'known' : 'prepared', c.counts.spells.why);
  const own = [...c.cantripSpells, ...levelled].filter((s) => !taught.all.has(spellKey(s.name)));
  for (const s of own) if (s.note) notes.push({ id: `list:${spellKey(s.name)}`, text: s.note.why, advice: takeAway(1) });
  const strange = own.filter((s) => s.otherSchool && !s.note && held(s)).length;
  if (c.schools && strange > (c.anySchool ?? 0)) {
    notes.push({ id: 'schools', text: `${counted(strange, 'spell')} of another school. A ${c.name.toLowerCase()} of level ${c.level} learns ${orWords(c.schools)}${c.anySchool ? `, and ${c.anySchool} of any school` : ' only'}.`, advice: takeAway(strange - (c.anySchool ?? 0)) });
  }

  const openOf = (limit: number | undefined, count: number) => Math.max(0, (limit ?? 0) - count);
  const openCantrips = openOf(c.cantrips, cantrips);
  const openBook = c.way === 'book' ? openOf(c.book, book) : 0;
  const openReady = openOf(max, ready);
  const open = openCantrips + openBook + openReady;
  const left = [
    openCantrips && counted(openCantrips, 'cantrip'),
    openBook && `${counted(openBook, 'spell')} for the book`,
    openReady && (c.way === 'book' ? `${openReady} to prepare` : counted(openReady, 'spell')),
  ].filter((w): w is string => !!w);
  return {
    title, text, notes, open,
    cantrips: { count: cantrips, limit: c.cantrips },
    counters: c.highest ? [
      ...(c.way === 'book' ? [{ word: 'Book', count: book, limit: c.book, over: over(book, c.book) }] : []),
      { word: c.way === 'known' ? 'Known' : 'Prepared', count: ready, limit: max, over: over(ready, max) },
    ] : [],
    left: left.length > 1 ? `${left.slice(0, -1).join(', ')} and ${left[left.length - 1]}` : left[0] ?? '',
  };
}
