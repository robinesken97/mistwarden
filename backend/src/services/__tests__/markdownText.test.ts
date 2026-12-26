// Added for Mistwarden on 2026-12-14.
/**
 * The Markdown readers' shared clean-up (markdownText.ts): HTML comments out,
 * words a line wrap split put back. All text is invented for these tests,
 * but for fixtures/srdCleanTexts.json: SRD 5.1 texts (CC BY 4.0,
 * GAME_CONTENT_NOTICES.md), as Open5e serves them, that the clean-up must
 * leave byte for byte.
 */

import {
  cleanText, docWords, endsMidSentence, finishedTextWarnings, joinHyphenated, textWarnings, withoutComments, wordsOf,
} from '../markdownText';
import SRD_TEXTS from './fixtures/srdCleanTexts.json';

describe('withoutComments', () => {
  it('blanks a picture caption line, and joins a sentence it broke', () => {
    const lines = ['The lantern hums', '', '*[Illustration: A lantern on a hook]*', '', 'softly at night.', '_[Map 2.1: Old Mill (Book p. 9)]_', '*[Full-page illustration]*', 'See *[Illustration: kept inline]* here.'];
    const out = withoutComments(lines, false);
    expect(out).toHaveLength(lines.length);
    expect(out).toEqual(['The lantern hums softly at night.', '', '', '', '', '', '', 'See *[Illustration: kept inline]* here.']);
  });

  it('blanks a comment line, keeping the line count, and takes inline comments out', () => {
    const lines = ['A lamp.', '', '<!-- Book p. 3 -->', '', 'B <!-- Book Page 4 --> C', '<!-- x --> At the start.', 'At the end. <!-- x -->'];
    expect(withoutComments(lines, false)).toEqual(['A lamp.', '', '', '', 'B C', 'At the start.', 'At the end.']);
  });

  it('keeps a page marker line only when asked, and never joins across it', () => {
    const lines = ['The lamp glows a pale', '', '<!-- p. 3 -->', '', 'green light.'];
    expect(withoutComments(lines, true)).toEqual(lines);
    expect(withoutComments(lines, false)).toEqual(['The lamp glows a pale green light.', '', '', '', '']);
  });

  it('joins a sentence a comment broke, moving the rest of its paragraph up and the blank lines below it', () => {
    const lines = ['The lamp glows a pale', '', '<!-- Book p. 3 -->', '', 'green while the moon is up', 'and dims at dawn.', '', 'Next.'];
    const out = withoutComments(lines, true);
    expect(out).toHaveLength(lines.length);
    expect(out).toEqual(['The lamp glows a pale green while the moon is up', 'and dims at dawn.', '', '', '', '', '', 'Next.']);
  });

  it('does not join after a full stop, before a capital, or onto a heading or a table row', () => {
    for (const lines of [
      ['It glows.', '', '<!-- Book p. 3 -->', '', 'more text.'],
      ['It glows', '', '<!-- Book p. 3 -->', '', 'More text.'],
      ['## Lamp', '', '<!-- Book p. 3 -->', '', 'more text.'],
      ['| 1 | Teal |', '', '<!-- Book p. 3 -->', '', 'more text.'],
    ]) {
      expect(withoutComments(lines, false)).toEqual([lines[0], '', '', '', lines[4]]);
    }
  });
});

describe('joinHyphenated', () => {
  const words = wordsOf('A creature with a two-handed staff, luminous at night, fires ammunition and arrows.');

  it('joins a word split at a line end or before a space when the document writes it as one word', () => {
    expect(joinHyphenated('The crea-\nture sees.', words)).toBe('The creature sees.');
    expect(joinHyphenated('It is lumi- nous.', words)).toBe('It is luminous.');
    expect(joinHyphenated('It is lumi-\n\nnous.', words)).toBe('It is luminous.');
  });

  it('keeps the hyphen when the document writes the word hyphenated', () => {
    expect(joinHyphenated('A two- handed grip.', words)).toBe('A two-handed grip.');
    expect(joinHyphenated('A two-\nhanded grip.', words)).toBe('A two-handed grip.');
  });

  it('leaves a pair the document does not know, and a capital after a blank line', () => {
    expect(joinHyphenated('It needs ammunition- arrows or bolts.', words)).toBe('It needs ammunition- arrows or bolts.');
    expect(joinHyphenated('The crea-\n\nTure.', words)).toBe('The crea-\n\nTure.');
    expect(joinHyphenated('A crea- Ture.', words)).toBe('A crea- Ture.');
  });
});

// Added for Mistwarden on 2026-12-18.
describe('joinHyphenated at a line end', () => {
  const words = wordsOf('The moss glows. A king of the marsh. Moss-\nking is a title.');

  it('joins a pair the document does not know when a half is no word of its own, and leaves one whose halves both are', () => {
    expect(joinHyphenated('It is glim-\nmering.', words)).toBe('It is glimmering.');
    expect(joinHyphenated('It is glim-\n\nmering.', words)).toBe('It is glimmering.');
    expect(joinHyphenated('The moss-\nking.', words)).toBe('The moss-\nking.');
    // Before a space it is no line end: left unless the document knows the word.
    expect(joinHyphenated('It is glim- mering.', words)).toBe('It is glim- mering.');
  });

  it('does not count the halves of a split word as words of the document', () => {
    expect(wordsOf('A glim-\nmering lamp.').has('glim')).toBe(false);
  });
});

describe('cleanText', () => {
  it('leaves SRD text byte for byte, by its own words and by all of them', () => {
    const texts = SRD_TEXTS as Array<{ kind: string; name: string; text: string }>;
    expect(texts.length).toBeGreaterThan(40);
    const all = docWords(texts.map((t) => t.text).join('\n\n')).words;
    for (const { name, text } of texts) {
      expect({ name, text: cleanText(text, all).text }).toEqual({ name, text });
      expect({ name, text: cleanText(text, docWords(text).words).text }).toEqual({ name, text });
      expect(cleanText(text, all).warnings).toEqual([]);
    }
  });

  it('takes out a page comment over two lines or written as text', () => {
    const words = wordsOf('');
    expect(cleanText('The lamp <!-- Book\np. 4 --> glows.', words).text).toBe('The lamp glows.');
    expect(cleanText('The lamp glows.\n\n&lt;!-- Book p. 4 --&gt;\n\nIt hums.', words).text).toBe('The lamp glows.\n\nIt hums.');
  });

  it('drops a paragraph printed twice, and says so; a short line may repeat', () => {
    const twice = 'The lamp burns for an hour on one wick.';
    const out = cleanText(`${twice}\n\nIt hums.\n\n${twice}\n\nHit: 3.\n\nHit: 3.`, wordsOf(''));
    expect(out.text).toBe(`${twice}\n\nIt hums.\n\nHit: 3.\n\nHit: 3.`);
    expect(out.warnings).toEqual([expect.stringMatching(/^Dropped a paragraph printed twice: "The lamp burns/)]);
  });

  it('never joins a word a space split', () => {
    const doc = 'You have advantage on the check. You have ad vantage on it.';
    expect(cleanText(doc, wordsOf(doc)).text).toBe(doc);
  });
});

describe('textWarnings', () => {
  const file = [
    'You have advantage on the check, which increases the bonus.',
    'Walk a round path. Go around the pond. Each round it dims.',
    'You have ad vantage on it, and it in creases. ]* The lamp ~ hums. RET',
    'A half- orc. A moss-',
    'king.',
    '| ]* | ~ |',
  ].join('\n');
  const doc = docWords(file);

  it('says a word a space seems to split, stray characters, and a hyphen left before a space or a line end', () => {
    expect(textWarnings(file, doc)).toEqual([
      'Possible words split by a space, not changed: "ad vantage", "in creases"',
      'Hyphen before a space or line end, not changed: "half- orc", "moss- king"',
      'Stray characters, not changed: "]*", "~", "RET"',
    ]);
  });

  it('says nothing of two words that stand on their own ("a round"), capitals that are rules terms, or a table row', () => {
    expect(textWarnings('Walk a round path. The DC is 12 and the AC 14.\n| ]* |', doc)).toEqual([]);
  });
});

describe('endsMidSentence and finishedTextWarnings', () => {
  it('finds a text that stops mid-sentence, but not one that ends a list, a table or a spell list', () => {
    expect(endsMidSentence('The lamp glows and')).toBe(true);
    expect(endsMidSentence('The lamp glows.')).toBe(false);
    expect(endsMidSentence('It asks: "Who goes there?"')).toBe(false);
    expect(endsMidSentence('Pick one:\nTeal\nAmber')).toBe(false);
    expect(endsMidSentence('Colours.\n| 1 | Teal |')).toBe(false);
    expect(endsMidSentence('It casts these.\nAt will: light\n1/day each: fog cloud')).toBe(false);
    expect(endsMidSentence('Wares.\n- A lamp')).toBe(false);
  });

  it('says an empty text and one that stops mid-sentence, naming the text', () => {
    const doc = docWords('');
    expect(finishedTextWarnings('  ', doc, 'Bite')).toEqual(['"Bite": No text']);
    expect(finishedTextWarnings('The lamp glows and', doc)).toEqual(['Text ends mid-sentence ("…The lamp glows and"): check the book, nothing was added']);
    expect(finishedTextWarnings('The lamp glows.', doc)).toEqual([]);
  });
});
