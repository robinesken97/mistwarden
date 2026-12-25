// Added for Mistwarden on 2026-12-25.
import { describe, expect, it } from 'vitest';
import { formatMarkdown, type MarkdownFormat } from '../markdownFormat';

/** The text after the edit, the selection between brackets of its own: "a |b| c". */
const run = (format: MarkdownFormat, marked: string) => {
  const [before, selected = null, after = ''] = marked.split('|');
  const value = before + (selected ?? '') + after;
  const { from, to, text, start, end } = formatMarkdown(format, value, before.length, before.length + (selected ?? '').length);
  const out = value.slice(0, from) + text + value.slice(to);
  return start === end ? `${out.slice(0, start)}|${out.slice(start)}` : `${out.slice(0, start)}|${out.slice(start, end)}|${out.slice(end)}`;
};

describe('formatMarkdown', () => {
  it('puts marks round the words, or the cursor between them', () => {
    expect(run('bold', 'the |third pier| at night')).toBe('the |**third pier**| at night');
    expect(run('italic', 'a |b | c')).toBe('a |*b* | c');
    expect(run('bold', 'a ||')).toBe('a **|**');
    expect(run('bold', '|one\n\ntwo|')).toBe('|**one**\n\n**two**|');
  });
  it('starts each selected line with its mark, once', () => {
    expect(run('heading', 'a\nRe||cap')).toBe('a\n## Re|cap');
    expect(run('list', 'a\n|one\n\n- two\nthree|\nb')).toBe('a\n|- one\n\n- two\n- three|\nb');
    expect(run('quote', '|one\n|two')).toBe('|> one|\ntwo');
    expect(run('list', '||')).toBe('- |');
  });
  it('makes a link: the words first, or the address of the words selected', () => {
    expect(run('link', 'see ||')).toBe('see [|](https://)');
    expect(run('link', 'see |the pier|')).toBe('see [the pier](|https://|)');
  });
});
