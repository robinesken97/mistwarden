// Added for Mistwarden on 2026-12-14.
/**
 * The Markdown readers' shared clean-up (markdownText.ts): HTML comments out,
 * words a line wrap split put back. All text is invented for these tests.
 */

import { joinHyphenated, withoutComments, wordsOf } from '../markdownText';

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
