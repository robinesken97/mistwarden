/**
 * Finding and removing U+0000, the null character PostgreSQL cannot store,
 * in what a request, an event or a campaign archive carries.
 */

import { holdsLoneSurrogate, holdsNulCharacter, LONE_SURROGATE_REFUSAL, NUL_REFUSAL, removeNulCharacters, unstorableTextRefusal } from '../nulCharacter';

/** A list nested `depth` deep, with `inner` at the bottom. */
function nested(depth: number, inner: unknown): unknown {
  let value: unknown = inner;
  for (let i = 0; i < depth; i++) value = [value];
  return value;
}

describe('holdsNulCharacter', () => {
  it.each([
    ['text', 'a\u0000b'],
    ['an item of a list', ['ok', 'a\u0000b']],
    ['a value of an object', { name: 'ok', notes: { text: '\u0000' } }],
    ['a key', { notes: { 'sec\u0000ret': 1 } }],
    ['an object made without a prototype, as a form is read', Object.assign(Object.create(null), { tags: 'a\u0000' })],
  ])('finds it in %s', (_where, value) => {
    expect(holdsNulCharacter(value)).toBe(true);
  });

  it.each([
    ['plain text', 'Written as \\u0000'],
    ['numbers, flags and nothing', [1, true, null, undefined, { a: 2 }]],
    ['a function, as an event passes its acknowledgement', [() => '\u0000']],
    ['the bytes of a Buffer', Buffer.from('a\u0000b')],
  ])('finds none in %s', (_where, value) => {
    expect(holdsNulCharacter(value)).toBe(false);
  });

  it('walks data nested deeper than the call stack goes', () => {
    expect(holdsNulCharacter(nested(200_000, 'a\u0000'))).toBe(true);
    expect(holdsNulCharacter(nested(200_000, 'a'))).toBe(false);
  });
});

describe('removeNulCharacters', () => {
  it('takes it out of every text, keys included, and counts what it took', () => {
    const data = { name: 'Gob\u0000lin', 'not\u0000es': ['\u0000a\u0000', 7], statBlock: { speed: '30 ft.' } };

    const { value, removed } = removeNulCharacters(data);

    expect(value).toBe(data);
    expect(value).toEqual({ name: 'Goblin', notes: ['a', 7], statBlock: { speed: '30 ft.' } });
    expect(removed).toBe(4);
  });

  it('returns text given on its own without it', () => {
    expect(removeNulCharacters('a\u0000b')).toEqual({ value: 'ab', removed: 1 });
    expect(removeNulCharacters({ a: 'b' })).toEqual({ value: { a: 'b' }, removed: 0 });
  });

  it('keeps a key that reads __proto__ once cleaned as a key, leaving the prototype alone', () => {
    const data = JSON.parse('{"__pro\\u0000to__": {"polluted": true}}') as Record<string, unknown>;

    removeNulCharacters(data);

    expect(Object.getPrototypeOf(data)).toBe(Object.prototype);
    expect(Object.keys(data)).toEqual(['__proto__']);
    expect('polluted' in data).toBe(false);
  });

  it('walks data nested deeper than the call stack goes', () => {
    const deep = nested(200_000, 'a\u0000');
    expect(removeNulCharacters(deep).removed).toBe(1);
    expect(holdsNulCharacter(deep)).toBe(false);
  });
});

describe('a lone surrogate, which the database cannot store either (Mistwarden, 2026-12-20)', () => {
  it.each([
    ['a high half alone', 'Long\ud800sword'],
    ['a low half alone', '\udc00'],
    ['a high half at the end', 'Longsword\ud83d'],
    ['a key', { notes: { 'sec\udfffret': 1 } }],
    ['text deep in a list', nested(1000, ['ok', 'a\ud800'])],
  ])('finds it in %s, and refuses it with its own message', (_where, value) => {
    expect(holdsLoneSurrogate(value)).toBe(true);
    expect(unstorableTextRefusal(value)).toBe(LONE_SURROGATE_REFUSAL);
  });

  it('finds none in a whole pair (an emoji), plain text or numbers', () => {
    for (const value of ['Longsword \ud83d\udde1', 'Longsword', [1, null, { a: 'b' }]]) {
      expect(holdsLoneSurrogate(value)).toBe(false);
      expect(unstorableTextRefusal(value)).toBeNull();
    }
  });

  it('answers U+0000 as before, also beside a lone surrogate', () => {
    expect(unstorableTextRefusal({ a: 'x\u0000' })).toBe(NUL_REFUSAL);
    expect(unstorableTextRefusal({ a: 'x\u0000', b: '\ud800' })).toBe(NUL_REFUSAL);
  });
});
