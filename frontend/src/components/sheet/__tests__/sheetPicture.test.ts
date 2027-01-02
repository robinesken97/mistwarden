// Added for Mistwarden on 2027-01-02.
/** Which picture stands over a character's sheet: what the map shows of it, and to a reader never more than that. */
import { describe, expect, it } from 'vitest';
import type { Token } from '@/types';
import { act, renderHook } from '@testing-library/react';
import { sheetPicture, tokenOf, useRepainted } from '../sheetPicture';
import { aldric, character, inForm } from './fixtures';

const OWN = '/api/assets/tokens/own', FACE = '/api/assets/tokens/face', BEAR = '/api/assets/tokens/bear';
const plain = character(aldric, { tokenImageUrl: OWN });
const painted = character({ ...aldric, portraitUrl: FACE }, { tokenImageUrl: OWN });
const bear = { ...inForm(), tokenImageUrl: OWN };
const token = (imageUrl: string, more: Partial<Token> = {}) => ({ id: 't', characterId: 'c1', imageUrl, obscured: false, ...more }) as Token;
const MASKED = token('', { obscured: true });

describe('sheetPicture', () => {
  it.each([
    ['its token picture', { character: plain, token: token(OWN) }, OWN, OWN],
    ['the same picture under its bare id', { character: painted, token: token('own') }, FACE, FACE],
    ['the sheet\'s own portrait before it', { character: painted, token: token(OWN) }, FACE, FACE],
    ['a portrait where neither has a token picture', { character: character({ ...aldric, portraitUrl: FACE }), token: token('') }, FACE, FACE],
    ['its portrait to its player and the DM where the DM gave its token a picture, to a reader that one', { character: character({ ...aldric, portraitUrl: FACE }), token: token(BEAR) }, FACE, BEAR],
    ['the DM\'s picture where it has none of its own', { character: character(), token: token(BEAR) }, BEAR, BEAR],
    ['none at all', { character: character(), token: token('') }, undefined, undefined],
    ['to a reader none without a token on their map', { character: painted, token: undefined }, FACE, undefined],
    ['to a reader none of a masked one', { character: painted, token: MASKED }, FACE, undefined],
    ['what the DM put on its token in place of its own', { character: painted, token: token(BEAR) }, BEAR, BEAR],
    ['to a reader none where the map has none', { character: painted, token: token('') }, FACE, undefined],
    ['the form\'s while it is changed', { character: bear, token: token(BEAR) }, BEAR, BEAR],
    ['its own on its own page then, to a reader still the form\'s', { character: bear, token: token(BEAR), own: true }, OWN, BEAR],
  ])('%s', (_, seen, insider, reader) => {
    expect([sheetPicture({ ...seen, insider: true }), sheetPicture({ ...seen, insider: false })]).toEqual([insider, reader]);
  });

  it('shows the masked token\'s picture to its own player, who is sent it', () => {
    expect(sheetPicture({ character: plain, token: token(OWN, { obscured: true }), insider: true })).toBe(OWN);
  });
});

it('looks at the token the sheet was opened from, else at the character\'s first', () => {
  const tokens = { a: token(OWN, { id: 'a' }), b: token(BEAR, { id: 'b' }), x: token(FACE, { id: 'x', characterId: 'c2' }) };
  expect([tokenOf(tokens, 'c1', 'b')?.id, tokenOf(tokens, 'c1', 'x')?.id, tokenOf(tokens, 'c1')?.id, tokenOf(tokens, 'c9')]).toEqual(['b', 'a', 'a', undefined]);
});

it('takes a newly saved picture at once, and a disguise given after it', () => {
  const view = renderHook(({ shown, own }) => useRepainted(token(shown), own)?.imageUrl, { initialProps: { shown: OWN, own: OWN } });
  const now = (shown: string, own: string) => { act(() => view.rerender({ shown, own })); return view.result.current; };
  expect(view.result.current).toBe(OWN);
  expect([now(OWN, FACE), now(FACE, FACE), now(BEAR, FACE), now(OWN, FACE)]).toEqual([FACE, FACE, BEAR, OWN]);
});
