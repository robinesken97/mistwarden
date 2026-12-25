/**
 * Putting a UVTT's refusal into words.
 *
 * Before importing, the server may want an answer about two things: walls that
 * fall outside the file's own picture, and walls it carries for its furniture.
 * These read that reply and turn it into what the GM sees, so the counts stay
 * accurate, the zeroes stay out of it, and the dialog asks about whichever of
 * the two actually applies.
 */

import { describe, it, expect } from 'vitest';
import {
  uvttImportDecision,
  uvttImportMessage, uvttImportNotes,
  uvttImportTitle,
  hasOutOfBounds,
} from '../uvttImport';

/** An axios-shaped rejection carrying the server's 409 body. */
const refusal = (outOfBounds: unknown, objectWalls = 0) => ({
  response: {
    status: 409,
    data: { code: 'UVTT_IMPORT_NEEDS_CONFIRMATION', outOfBounds, objectWalls },
  },
});

describe('uvttImportDecision', () => {
  it('reads the counts off the refusal', () => {
    expect(uvttImportDecision(refusal({ walls: 79, doors: 20, lights: 0 }))).toEqual({
      outOfBounds: { walls: 79, doors: 20, lights: 0 },
      objectWalls: 0,
    });
  });

  it('reads furniture walls on their own, with nothing out of bounds', () => {
    expect(uvttImportDecision(refusal({ walls: 0, doors: 0, lights: 0 }, 12))).toEqual({
      outOfBounds: { walls: 0, doors: 0, lights: 0 },
      objectWalls: 12,
    });
  });

  it('treats missing and negative numbers as none', () => {
    expect(uvttImportDecision(refusal({ walls: 4, doors: -1 }))).toEqual({
      outOfBounds: { walls: 4, doors: 0, lights: 0 },
      objectWalls: 0,
    });
  });

  it.each([
    ['nothing at all', undefined],
    ['a plain error', new Error('boom')],
    ['a response with no body', { response: {} }],
    ['a body with no counts', { response: { data: { code: 'X' } } }],
    ['counts that are all zero', refusal({ walls: 0, doors: 0, lights: 0 })],
    ['counts that are not numbers', refusal({ walls: 'lots' })],
  ])('answers undefined for %s, so the caller can fall back', (_label, err) => {
    expect(uvttImportDecision(err)).toBeUndefined();
  });
});

describe('what the dialog asks', () => {
  const outOfBoundsOnly = { outOfBounds: { walls: 79, doors: 20, lights: 0 }, objectWalls: 0 };
  const furnitureOnly = { outOfBounds: { walls: 0, doors: 0, lights: 0 }, objectWalls: 12 };
  const both = { outOfBounds: { walls: 4, doors: 0, lights: 0 }, objectWalls: 12 };

  it('leads with the picture problem when there is one', () => {
    expect(uvttImportTitle(outOfBoundsOnly)).toMatch(/outside this map's picture/);
    expect(uvttImportMessage(outOfBoundsOnly)).toContain('cropped the picture');
    expect(uvttImportNotes(outOfBoundsOnly)).toEqual({ outside: expect.stringContaining('imports normally') });
  });

  it('asks only about the furniture when the picture is fine', () => {
    expect(uvttImportTitle(furnitureOnly)).toMatch(/furniture/i);
    const message = uvttImportMessage(furnitureOnly);
    expect(message).toContain('walls of their own');
    // Nothing about cropping, because nothing was cropped.
    expect(message).not.toMatch(/cropped the picture/);
    // The lead names the furniture, so the note does not say it again.
    expect(uvttImportNotes(furnitureOnly).furniture).toMatch(/^They block sight the same way\./);
    expect(uvttImportNotes(furnitureOnly).outside).toBeUndefined();
  });

  it('covers both when both apply', () => {
    const message = uvttImportMessage(both);
    expect(message).toContain('cropped the picture');
    expect(uvttImportNotes(both).furniture).toMatch(/walls of their own\. They block sight the same way\./);
  });

  it('says whether the picture is the problem', () => {
    expect(hasOutOfBounds(outOfBoundsOnly.outOfBounds)).toBe(true);
    expect(hasOutOfBounds(furnitureOnly.outOfBounds)).toBe(false);
  });

  it('still asks when the counts did not come through', () => {
    expect(uvttImportMessage(undefined)).toMatch(/Import it anyway\?$/);
  });
});
