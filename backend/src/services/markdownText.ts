// Added for Mistwarden on 2026-12-14.
/**
 * Clean-up shared by the Markdown readers (items, spells, stat blocks,
 * character options): what a book's conversion leaves in the text that is
 * not the book's words.
 */

const PAGE_MARKER = /^<!--\s*p\.\s*\d+\s*-->$/i;
const HEADING_OR_TABLE = /^\s*(?:#{1,6}\s|\|)/;
/** A picture's caption a conversion wrote on a line of its own: `*[Illustration: …]*`, `*[Map 4.1: …]*`, `*[Full-page illustration]*`. */
const CAPTION = /^\s*([*_]{1,2})\[(?:Full-page illustration|Illustration|(?:Poster )?Map|Chart|Diagram)\b[^\]]*\]\1\s*$/i;
/** A paragraph that ends a sentence: a full stop, colon, ! or ?, then closing quotes, brackets or emphasis. */
const ENDS_SENTENCE = /[.!?:]["'”’)\]*_]*\s*$/;

/**
 * The lines with every HTML comment taken out (`<!-- Book p. 112 -->`, whole
 * line or inline), as many lines as before so line numbers still hold: a
 * comment's own line becomes blank, and so does a picture's caption line
 * (`*[Illustration: …]*`), which is not the book's text either. With `keepPageMarkers`, a line that is
 * only `<!-- p. 12 -->` stays: the spell and stat block readers end a block
 * there. A comment printed at a page break inside a sentence does not break
 * the paragraph: when the text before it ends without a full stop and the
 * text after it starts in lower case, the paragraph after it is moved up onto
 * the line before (one space between) and the blank lines go below it.
 */
export function withoutComments(lines: string[], keepPageMarkers: boolean): string[] {
  const cut: boolean[] = [];
  // shortcut: a comment or a caption that spans lines is not seen, and a comment line with no blank line around it
  // becomes one (a paragraph break unless joined); the books' conversions write them on a line of their own.
  // Upgrade if a converter does otherwise.
  const out = lines.map((line, i) => {
    if (CAPTION.test(line)) {
      cut[i] = true;
      return '';
    }
    if (!line.includes('<!--') || (keepPageMarkers && PAGE_MARKER.test(line.trim()))) return line;
    const text = line.replace(/ *<!--.*?--> */g, ' ').replace(/^ (?=\S)| $/g, '');
    cut[i] = text.trim() === '';
    return cut[i] ? '' : text;
  });
  for (let i = 0; i < out.length; i++) {
    if (!cut[i]) continue;
    let before = i - 1;
    while (before >= 0 && out[before].trim() === '') before--;
    let after = i + 1;
    while (after < out.length && out[after].trim() === '') after++;
    if (before < 0 || after >= out.length || !/^[a-z]/.test(out[after].trim())) continue;
    if (HEADING_OR_TABLE.test(out[before]) || PAGE_MARKER.test(out[before].trim()) || ENDS_SENTENCE.test(out[before])) continue;
    let last = after;
    while (last + 1 < out.length && out[last + 1].trim() !== '' && !HEADING_OR_TABLE.test(out[last + 1])) last++;
    const moved = out.slice(after + 1, last + 1);
    out[before] = `${out[before].trimEnd()} ${out[after].trim()}`;
    out.splice(before + 1, last - before, ...moved, ...Array<string>(after - before).fill(''));
    i = last;
  }
  return out;
}

/** Two halves of a word a line wrap split with a hyphen: "crea-\nture", "crea-\n\nture", "crea- ture". */
const SPLIT_PAIR = /([A-Za-z]+)-(?:\n\n?| +)([a-z][A-Za-z]*)/g;
const WORD = /[A-Za-z]+(?:-[A-Za-z]+)*/g;

/**
 * The words of a document, for judging what a conversion split: each word in
 * lower case, hyphenated ones whole ("two-handed") and plain ones
 * ("creature"), with how often each stands on its own. The halves of a word a
 * line wrap split ("crea-" "ture") are not counted as words. Added for
 * Mistwarden on 2026-12-18 (`counts`, `text`); `words` is wordsOf's.
 */
export interface DocWords {
  words: Set<string>;
  counts: Map<string, number>;
  /** The document as read, for counting a pair of words or a token in it. */
  text: string;
}

export function docWords(markdown: string): DocWords {
  const counts = new Map<string, number>();
  for (const w of markdown.replace(SPLIT_PAIR, ' ').match(WORD) ?? []) {
    const key = w.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return { words: new Set(counts.keys()), counts, text: markdown };
}

/** Every word in a document, lower case, hyphenated ones whole ("two-handed") and plain ones ("creature"). */
export function wordsOf(markdown: string): Set<string> {
  return docWords(markdown).words;
}

/**
 * A word a line wrap split put back together by the words of its own
 * document: "crea-\nture", "crea- ture", and "crea-\n\nture" (a page break
 * made a paragraph of the rest, which starts in lower case). It is kept
 * hyphenated when the document writes it so elsewhere ("two-handed"), joined
 * when it writes it as one word ("creature"), else left as it is (a dash that
 * lost its spaces: "ammunition- arrows").
 *
 * At a line end (not before a space), a pair the document does not know is
 * joined too unless both halves are words of their own in it ("in-\ncreases"
 * joined, "half-\norc" left): a typesetter's hyphen, which no word of the
 * document stands for. Added for Mistwarden on 2026-12-18.
 */
export function joinHyphenated(text: string, words: Set<string>): string {
  return text.replace(/(?<![A-Za-z'’])([A-Za-z]+)-(?:\n([A-Za-z]+)|(\n\n)([a-z][A-Za-z]*)|( +)([a-z][A-Za-z]*))/g, (whole, left: string, wrapped?: string, _page?: string, paged?: string, _spaces?: string, spaced?: string) => {
    const right = wrapped ?? paged ?? spaced!;
    if (words.has(`${left}-${right}`.toLowerCase())) return `${left}-${right}`;
    if (words.has(`${left}${right}`.toLowerCase())) return `${left}${right}`;
    const lineEnd = spaced === undefined && /^[a-z]/.test(right);
    if (lineEnd && !(words.has(left.toLowerCase()) && words.has(right.toLowerCase()))) return `${left}${right}`;
    return whole;
  });
}

/** An HTML comment a line-by-line pass did not see: one over several lines, or one written as text (`&lt;!-- … --&gt;`). */
const LEFT_COMMENT = /[ \t]*(?:<!--[\s\S]*?-->|&lt;!--[\s\S]*?--&gt;)[ \t]*/g;
/** A text that ends a sentence: a full stop, colon, ! or ?, then closing quotes, brackets or emphasis. */
const ENDS_TEXT = /[.!?:]["'”’)\]*_]*$/;
/** The shortest paragraph a "printed twice" check drops: shorter ones ("Hit: 5.") repeat in a text on purpose. */
const MIN_REPEATED_PARAGRAPH = 30;

/**
 * A finished text (an entry's description, a trait's text) cleaned of what a
 * book's conversion left in it, for a new import. Only what is certain is
 * changed: HTML comments left in it (page markers `<!-- Book p. 12 -->`),
 * words a line end split with a hyphen (joinHyphenated), and a paragraph
 * printed twice (the same words, the later one dropped; also a whole line
 * that starts and ends as a sentence, as a stat block's entry joins its
 * paragraphs with a single line break). A text with none of
 * these comes back as it was, byte for byte. What only looks wrong (a word
 * split by a space, stray characters, a text that stops mid-sentence) is left
 * as it is and said by textWarnings and endsMidSentence. Added for Mistwarden
 * on 2026-12-18.
 */
export function cleanText(text: string, words: Set<string>): { text: string; warnings: string[] } {
  const warnings: string[] = [];
  let out = text;
  if (out.includes('<!--') || out.includes('&lt;!--')) {
    out = out.replace(LEFT_COMMENT, ' ').split('\n').map((l) => (l.trim() === '' ? '' : l.replace(/^ (?=\S)| $/g, ''))).join('\n')
      .replace(/\n{3,}/g, '\n\n').trim();
  }
  out = joinHyphenated(out, words);
  const parts = out.split(/(\n[ \t]*\n\s*)/);
  const seen = new Set<string>();
  const kept: string[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const paragraph = parts[i].trim();
    if (paragraph.length >= MIN_REPEATED_PARAGRAPH && !paragraph.startsWith('|') && seen.has(paragraph)) {
      warnings.push(`Dropped a paragraph printed twice: "${short(paragraph)}"`);
      continue;
    }
    seen.add(paragraph);
    kept.push(...(kept.length ? [parts[i - 1]] : []), parts[i]);
  }
  if (warnings.length) out = kept.join('');
  // A paragraph a reader joined to the rest with a single line break (a stat block's entry): a whole line that is a
  // sentence or more, printed again; a line a wrap cut from a paragraph does not start and end as one.
  const lines = out.split('\n');
  const seenLines = new Set<string>();
  const keptLines = lines.filter((line) => {
    const t = line.trim();
    if (t.length < MIN_REPEATED_PARAGRAPH || !/^["“*_]*[A-Z0-9]/.test(t) || !ENDS_TEXT.test(t) || t.startsWith('|')) return true;
    if (!seenLines.has(t)) { seenLines.add(t); return true; }
    warnings.push(`Dropped a paragraph printed twice: "${short(t)}"`);
    return false;
  });
  if (keptLines.length !== lines.length) out = keptLines.join('\n');
  return { text: out, warnings };
}

const short = (text: string, length = 40) => (text.length > length ? `${text.slice(0, length)}…` : text);
const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const countIn = (text: string, pattern: string, flags: string) => (text.match(new RegExp(`(?<![A-Za-z])${pattern}(?![A-Za-z])`, flags)) ?? []).length;

/** Symbols no sentence is written with, when a token is nothing else: "]*", "~". */
const STRAY_SYMBOLS = /[[\]{}~^\\`@<>]/;
/** Short capitals a rules text uses on purpose, even once. */
const ABBREVIATIONS = new Set(['AC', 'DC', 'HP', 'XP', 'CR', 'GM', 'DM', 'NPC', 'NPCS', 'PC', 'PCS', 'STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA', 'SRD', 'OK']);
const MAX_EXAMPLES = 5;

/**
 * What only looks like a conversion's mistake in a finished text, said and
 * never changed (a dry run lists it): a word that a space seems to split
 * ("ad vantage", where the file has "advantage" and "vantage" stands nowhere
 * else on its own), a hyphen left before a space or a line end ("half-\norc"),
 * and a lone token of stray characters ("]*", "~") or of capitals that are
 * no word and stand once in the file ("RET"). Table rows are not read. One
 * warning per finding, with at most five examples. Added for Mistwarden on
 * 2026-12-18.
 */
export function textWarnings(text: string, doc: DocWords): string[] {
  const splits = new Set<string>();
  const hyphens = new Set<string>();
  const stray = new Set<string>();
  /** Whether a word stands on its own in the file more often than in the pair. */
  const ownWord = (w: string, pair: number) => (doc.counts.get(w.toLowerCase()) ?? 0) > pair;
  for (const line of text.split('\n')) {
    if (line.trim().startsWith('|')) continue;
    const tokens = [...line.matchAll(/\S+/g)].map((m) => ({ text: m[0], at: m.index! }));
    tokens.forEach((t, k) => {
      // A list item's or a quote's marker first on the line is no token.
      const bare = k === 0 && /^(?:[>*+-]+|\d+\.)$/.test(t.text) ? '' : t.text;
      if (bare && /^[^\p{L}\p{N}]+$/u.test(bare) && STRAY_SYMBOLS.test(bare)) stray.add(bare);
      const caps = bare.replace(/^[("'“‘]+|[)"'”’.,;:!?]+$/g, '');
      // Once in the file, in any case: a word or a name in capitals stands more often.
      if (/^[A-Z]{2,5}$/.test(caps) && !ABBREVIATIONS.has(caps) && !/^[IVXLC]+$/.test(caps) && (doc.counts.get(caps.toLowerCase()) ?? 0) <= 1) stray.add(caps);
      const next = tokens[k + 1];
      if (!next || next.at !== t.at + t.text.length + 1) return;
      const a = /^[("'“‘*_]*([A-Za-z]+)$/.exec(t.text)?.[1];
      const b = /^([a-z]+)[)"'”’.,;:!?*_]*$/.exec(next.text)?.[1];
      if (!a || !b || a.length + b.length < 5) return;
      if (!doc.words.has(`${a}${b}`.toLowerCase())) return;
      const pair = countIn(doc.text, `${escapeRegex(a)} ${escapeRegex(b)}`, 'gi');
      if (!(ownWord(a, pair) && ownWord(b, pair))) splits.add(`${a} ${b}`);
    });
  }
  for (const m of text.matchAll(/(?<![A-Za-z'’])([A-Za-z]+)-(?:\n| +)([a-z][A-Za-z]*)/g)) hyphens.add(`${m[1]}- ${m[2]}`);
  const list = (set: Set<string>) => [...set].slice(0, MAX_EXAMPLES).map((s) => `"${s}"`).join(', ') + (set.size > MAX_EXAMPLES ? ` and ${set.size - MAX_EXAMPLES} more` : '');
  return [
    ...(splits.size ? [`Possible words split by a space, not changed: ${list(splits)}`] : []),
    ...(hyphens.size ? [`Hyphen before a space or line end, not changed: ${list(hyphens)}`] : []),
    ...(stray.size ? [`Stray characters, not changed: ${list(stray)}`] : []),
  ];
}

/** A line of a spell list: "At will: …", "3/day each: …", "1st level (4 slots): …". */
const SPELL_LIST_LINE = /^[*_]*(?:At will|\d+\/day(?: each)?|Cantrips?(?: \(at will\))?|\d+(?:st|nd|rd|th) level\b[^:]{0,30})[*_]*:/i;

/**
 * Whether a finished text stops mid-sentence: its last line is no table row,
 * list item or heading, nor the last of a list that a line ending with a
 * colon introduced or a spell list's line, and ends with no full stop, colon, ! or ?. A text
 * that does may have been cut short by the conversion; the import says so and
 * never adds to it. Added for Mistwarden on 2026-12-18.
 */
export function endsMidSentence(text: string): boolean {
  const lines = text.trim().split('\n').map((l) => l.trim());
  const last = lines.pop()!;
  if (!last || /^(?:\||#|[-*+] |\d+\. )/.test(last)) return false;
  // The last item of a list a line ending with a colon introduced ("one of the following forms:"), or of a spell list ("1/day: …").
  if (lines.some((l) => /:["'”’*_]*$/.test(l)) || SPELL_LIST_LINE.test(last)) return false;
  return !ENDS_TEXT.test(last);
}

/** The warnings a dry run gives for one finished text: what textWarnings finds, and that it is empty or stops mid-sentence. `label` names the text in an entry of several ("Bite"). */
export function finishedTextWarnings(text: string, doc: DocWords, label?: string): string[] {
  const at = label ? `"${label}": ` : '';
  if (!text.trim()) return [`${at}No text`];
  return [
    ...(endsMidSentence(text) ? [`${at}Text ends mid-sentence ("…${text.trim().slice(-40)}"): check the book, nothing was added`] : []),
    ...textWarnings(text, doc).map((w) => at + w),
  ];
}
