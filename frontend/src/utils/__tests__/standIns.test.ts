import { beforeEach, describe, expect, it } from 'vitest';
import type { Campaign, CampaignMembership } from '@/types';
import { heardStandIn, holdStandIns, playsSheet, playsToken, standInNote, useStandIns } from '../standIns';

/** The twin of the server's check (backend utils/standIns.ts): Tomas stands in for Mara, who owns Cael. */
const cael = { id: 'cael', userId: 'mara', name: 'Cael' };
const read = (standIn: { userId: string; until: 'session' | 'manual' } | null) => holdStandIns({ characters: [{ ...cael, standIn }] } as unknown as Pick<Campaign, 'characters'>);

beforeEach(() => {
  useStandIns.setState({ held: {}, changes: 0 });
  read({ userId: 'tomas', until: 'session' });
});

describe('who plays a character', () => {
  it('is its owner and the stand-in, until that ends', () => {
    expect(['mara', 'tomas', 'ben', undefined].map((id) => playsSheet(id, cael))).toEqual([true, true, false, false]);
    read(null);
    expect(['mara', 'tomas'].map((id) => playsSheet(id, cael))).toEqual([true, false]);
  });

  it('holds for the token while it names the owner, not for one handed to someone else', () => {
    expect(playsToken('tomas', { controlledBy: 'mara', characterId: 'cael' })).toBe(true);
    expect(playsToken('mara', { controlledBy: 'mara', characterId: 'cael' })).toBe(true);
    expect(playsToken('tomas', { controlledBy: 'vampire', characterId: 'cael' })).toBe(false);
    expect(playsToken('tomas', { controlledBy: null, characterId: 'cael' })).toBe(false);
    expect(playsToken('tomas', { controlledBy: 'mara', characterId: 'her-other-one' })).toBe(false);
    expect(playsToken('tomas', { controlledBy: 'mara', characterId: null })).toBe(false);
  });

  it('holds for what the character has summoned, whose caster is not sent', () => {
    const summon = {} as never;
    expect(playsToken('tomas', { controlledBy: 'mara', characterId: null, summon })).toBe(true);
    expect(playsToken('ben', { controlledBy: 'mara', characterId: null, summon })).toBe(false);
  });
});

describe('the table saying so', () => {
  const said = (standIn: { userId: string; until: 'session' } | null, viewer: string) =>
    heardStandIn({ action: 'character.standIn', characterId: 'cael', userId: 'mara', standIn }, viewer);

  it('counts a change only for the one it concerns', () => {
    said(null, 'ben');
    expect(playsSheet('tomas', cael)).toBe(false);
    expect(useStandIns.getState().changes).toBe(0);
    said({ userId: 'tomas', until: 'session' }, 'tomas');
    said(null, 'tomas');
    expect(useStandIns.getState().changes).toBe(2);
  });

  it('passes over anything else said of the roster', () => {
    heardStandIn({ action: 'member.left', characterId: 'cael', userId: 'mara' }, 'tomas');
    expect(playsSheet('tomas', cael)).toBe(true);
  });
});

describe('the line in the sheet\'s head', () => {
  const members = [['mara', 'Mara'], ['tomas', 'Tomas']].map(([userId, displayName]) => ({ userId, user: { displayName } })) as unknown as CampaignMembership[];

  it('says to each side who plays, and for how long', () => {
    expect(standInNote(cael, 'tomas', members)).toBe('You stand in for Mara, for this session.');
    expect(standInNote(cael, 'mara', members)).toBe('Tomas plays Cael for this session.');
    read({ userId: 'tomas', until: 'manual' });
    expect(standInNote(cael, 'tomas', members)).toBe('You stand in for Mara.');
    read(null);
    expect(standInNote(cael, 'mara', members)).toBeUndefined();
  });
});
