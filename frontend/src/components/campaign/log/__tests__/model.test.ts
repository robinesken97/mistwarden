// Added for Mistwarden on 2026-12-22.
import { describe, it, expect } from 'vitest';
import { logBlocks, type LogSource, type LogBlock } from '../model';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { DiceRolledEvent } from '@/types';

let at = 0;
const time = (minutes = 0) => new Date(Date.UTC(2026, 11, 22, 20, minutes, ++at % 60)).toISOString();

const roll = (id: string, over: Partial<DiceRolledEvent> = {}): LogSource => ({
  kind: 'roll',
  key: id,
  roll: {
    id, userId: 'u1', userName: 'Robin', characterName: 'Maren', expression: '1d20', result: 12,
    breakdown: { formula: '1d20', rolls: [12], total: 12 }, purpose: null, timestamp: time(), ...over,
  } as DiceRolledEvent,
});

const maren = { tokenId: 't1', mapId: 'm', name: 'Maren' };
const wolf = { tokenId: 't2', mapId: 'm', name: 'Wolf' };

/** The blocks as short text: "R1", or "head(turn): row row". */
const shape = (blocks: LogBlock[]) => blocks.map((b) => (b.kind === 'round' ? `R${b.round}`
  : `${b.head ? `${b.head.name}${b.head.turn ? '*' : ''}` : '-'}: ${b.rows.map((r) => `${r.key}${r.who ? `@${r.who}` : ''}${r.kind === 'roll' && r.damage.length ? `+${r.damage.map((d) => d.id).join('+')}` : ''}`).join(' ')}`));

describe('logBlocks', () => {
  it('heads rolls outside a fight by person, and starts anew after five minutes', () => {
    expect(shape(logBlocks([
      roll('a'),
      roll('b'),
      roll('c', { characterName: 'Kestrel', userId: 'u2' }),
      roll('d'),
      roll('e', { timestamp: time(30) }),
    ]))).toEqual(['Maren: a b', 'Kestrel: c', 'Maren: d', 'Maren: e']);
  });

  it('sets a round bar and heads a fight by turn, naming a row of someone else', () => {
    const fight = { round: 1, turn: maren, tokenId: 't1' };
    expect(shape(logBlocks([
      roll('a', { fight }),
      roll('b', { fight: { round: 1, turn: maren, tokenId: 't2' }, characterName: 'Wolf', userName: 'Dana' }),
      roll('c', { fight: { round: 1, turn: wolf, tokenId: 't2' }, characterName: 'Wolf' }),
      roll('d', { fight: { round: 2, turn: maren, tokenId: 't1' } }),
    ]))).toEqual(['R1', 'Maren*: a b@Wolf', 'Wolf*: c', 'R2', 'Maren*: d']);
  });

  it('joins a roll of an unknown turn to the open turn under its roller, and tells nothing of the creature', () => {
    const blocks = logBlocks([
      roll('a', { fight: { round: 1, turn: maren, tokenId: 't1' } }),
      roll('b', { fight: { round: 1, turn: null }, characterName: 'Kestrel' }),
      // The first of a new round in a hidden creature's turn: a head of the roller's own.
      roll('c', { fight: { round: 2, turn: null }, characterName: 'Kestrel' }),
      roll('d', { fight: { round: 2, turn: null } }),
    ]);
    expect(shape(blocks)).toEqual(['R1', 'Maren*: a b@Kestrel', 'R2', 'Kestrel: c', 'Maren: d']);
    expect(blocks[3]).toMatchObject({ head: { turn: false, hidden: false } });
  });

  it("heads a hidden creature's turn by its real name for the GM, marked", () => {
    const [, group] = logBlocks([roll('a', { fight: { round: 1, turn: { tokenId: 't9', name: 'Unknown', realName: 'Spy' }, tokenId: 't9' }, realName: 'Spy', characterName: 'Unknown' })]);
    expect(group).toMatchObject({ head: { name: 'Spy', turn: true, hidden: true, tokenId: 't9' }, rows: [{ who: undefined }] });
  });

  it('puts every damage roll of an attack into its row, and leaves damage of an attack that is not listed alone', () => {
    expect(shape(logBlocks([
      roll('a'),
      roll('b', { attackRollId: 'a' }),
      roll('c', { attackRollId: 'gone' }),
      roll('d', { attackRollId: 'a' }),
    ]))).toEqual(['Maren: a+b+d c']);
  });

  it('keeps an event in its place, under the turn it was made in, and alone outside a fight', () => {
    const event = (id: string, over: Partial<CombatEventSent>): LogSource => ({
      kind: 'event', key: id, rolls: [], event: { id, round: null, turn: null, actor: null, targets: [], createdAt: time(), ...over } as CombatEventSent,
    });
    expect(shape(logBlocks([
      event('e0', {}),
      roll('a', { fight: { round: 1, turn: maren, tokenId: 't1' } }),
      event('e1', { round: 1, turn: maren }),
      event('e2', { round: 1, turn: { masked: true, name: 'Unknown creature' } }),
      event('e3', { round: 1, turn: wolf }),
    ]))).toEqual(['-: e0', 'R1', 'Maren*: a e1 e2', 'Wolf*: e3']);
  });

  it("keeps a sheet's line under the open head without moving the round", () => {
    const line = (key: string, who?: string): LogSource => ({ kind: 'line', key, text: 'Maren casts Bless', timestamp: time(), who });
    expect(shape(logBlocks([
      line('l0'),
      roll('a', { fight: { round: 1, turn: maren, tokenId: 't1' } }),
      line('l1', 'Maren'),
      roll('b', { fight: { round: 1, turn: maren, tokenId: 't1' } }),
    ]))).toEqual(['-: l0', 'R1', 'Maren*: a l1 b']);
    expect(shape(logBlocks([roll('a'), line('l1'), line('l2', 'Kestrel')]))).toEqual(['Maren: a l1', 'Kestrel: l2']);
  });
});
