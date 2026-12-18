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

/** Every word in a document, lower case, hyphenated ones whole ("two-handed") and plain ones ("creature"). */
export function wordsOf(markdown: string): Set<string> {
  return new Set((markdown.match(/[A-Za-z]+(?:-[A-Za-z]+)*/g) ?? []).map((w) => w.toLowerCase()));
}

/**
 * A word a line wrap split put back together by the words of its own
 * document: "crea-\nture", "crea- ture", and "crea-\n\nture" (a page break
 * made a paragraph of the rest, which starts in lower case). It is kept
 * hyphenated when the document writes it so elsewhere ("two-handed"), joined
 * when it writes it as one word ("creature"), else left as it is (a dash that
 * lost its spaces: "ammunition- arrows").
 */
export function joinHyphenated(text: string, words: Set<string>): string {
  return text.replace(/([A-Za-z]+)-(?:\n([A-Za-z]+)|(?:\n\n| +)([a-z][A-Za-z]*))/g, (whole, left: string, wrapped?: string, spaced?: string) => {
    const right = wrapped ?? spaced!;
    if (words.has(`${left}-${right}`.toLowerCase())) return `${left}-${right}`;
    if (words.has(`${left}${right}`.toLowerCase())) return `${left}${right}`;
    return whole;
  });
}
