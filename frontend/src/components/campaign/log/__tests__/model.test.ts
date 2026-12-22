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
  : `${b.head ? `${b.head.name}${b.head.turn ? '*' : ''}` : '-'}: ${b.rows.map((r) => `${r.key}${r.kind !== 'event' && r.who ? `@${r.who}` : ''}${r.kind === 'roll' && r.damage ? `+${r.damage.id}` : ''}`).join(' ')}`));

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

  it("never puts a roll of an unknown turn under another's turn: it gets a head by the name the reader is sent", () => {
    const blocks = logBlocks([
      roll('a', { fight: { round: 1, turn: maren, tokenId: 't1' } }),
      roll('b', { fight: { round: 1, turn: null }, characterName: 'Kestrel' }),
      roll('c', { fight: { round: 1, turn: null }, characterName: 'Kestrel' }),
      roll('d', { fight: { round: 1, turn: maren, tokenId: 't1' } }),
      roll('e', { fight: { round: 2, turn: null } }),
    ]);
    expect(shape(blocks)).toEqual(['R1', 'Maren*: a', 'Kestrel: b c', 'Maren*: d', 'R2', 'Maren: e']);
    expect(blocks[2]).toMatchObject({ head: { turn: false, hidden: false } });
  });

  it("heads a hidden creature's turn by its real name for the GM, marked", () => {
    const [, group] = logBlocks([roll('a', { fight: { round: 1, turn: { tokenId: 't9', name: 'Unknown', realName: 'Spy' }, tokenId: 't9' }, realName: 'Spy', characterName: 'Unknown' })]);
    expect(group).toMatchObject({ head: { name: 'Spy', turn: true, hidden: true, tokenId: 't9' }, rows: [{ who: undefined }] });
  });

  it('puts the first damage of an attack into its row, every further one into its own right after it, and leaves damage of an unlisted attack alone', () => {
    expect(shape(logBlocks([
      roll('a'),
      roll('b', { attackRollId: 'a' }),
      roll('c', { attackRollId: 'gone' }),
      roll('d', { attackRollId: 'a' }),
    ]))).toEqual(['Maren: a+b d c']);
    // Under the attack's head, not under the one that was opened since.
    expect(shape(logBlocks([
      roll('a'),
      roll('e', { characterName: 'Kestrel', userId: 'u2' }),
      roll('b', { attackRollId: 'a' }),
      roll('d', { attackRollId: 'a' }),
    ]))).toEqual(['Maren: a+b d', 'Kestrel: e']);
  });

  it('starts a new head after five minutes of quiet since the row before, or in another quarter hour', () => {
    const rolls = (...minutes: number[]) => shape(logBlocks(minutes.map((m) => roll(`m${m}`, { timestamp: new Date(Date.UTC(2026, 11, 22, 21, m)).toISOString() }))));
    expect(rolls(0, 4, 8)).toEqual(['Maren: m0 m4 m8']);
    expect(rolls(0, 6)).toEqual(['Maren: m0', 'Maren: m6']);
    expect(rolls(13, 14, 16)).toEqual(['Maren: m13 m14', 'Maren: m16']);
    // The oldest drops off: the others stand as they did.
    expect(rolls(4, 8)).toEqual(['Maren: m4 m8']);
  });

  it("holds a sheet's line to the same time limits", () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 22, 21, minute)).toISOString();
    const line = (key: string, minute: number, who?: string): LogSource => ({ kind: 'line', key, text: 'casts Bless', timestamp: at(minute), who });
    expect(shape(logBlocks([roll('a', { timestamp: at(0) }), line('l1', 2), line('l2', 40), line('l3', 41, 'Maren'), line('l4', 59, 'Maren')])))
      .toEqual(['Maren: a l1', '-: l2', 'Maren: l3', 'Maren: l4']);
    expect(shape(logBlocks([roll('a', { timestamp: at(0), fight: { round: 1, turn: maren, tokenId: 't1' } }), line('l1', 40)]))).toEqual(['R1', 'Maren*: a', '-: l1']);
  });

  it("leaves an event's name line out only under the head of that very creature, in that very state", () => {
    const hidden = { tokenId: 't9', mapId: 'm', name: 'Unknown creature', realName: 'Goblin' };
    const event = (id: string, actor: CombatEventSent['actor'], over: Partial<CombatEventSent> = {}): LogSource => ({
      kind: 'event', key: id, rolls: [], event: { id, round: 1, turn: hidden, actor, targets: [], createdAt: time(), ...over } as CombatEventSent,
    });
    const rows = logBlocks([
      event('same', hidden),
      // Another creature of the same name, hidden as well.
      event('other', { ...hidden, tokenId: 't8' }),
      // The head's creature, shown to the players since.
      event('shown', { tokenId: 't9', mapId: 'm', name: 'Goblin' }),
      event('masked', { masked: true, name: 'Goblin' }),
      event('secret', hidden, { secret: true }),
    ]).flatMap((b) => (b.kind === 'group' ? b.rows : []));
    expect(rows.map((r) => [r.key, r.kind === 'event' && r.said])).toEqual([['same', true], ['other', false], ['shown', false], ['masked', false], ['secret', false]]);
  });

  it('names a row without a token under a head that differs in being hidden', () => {
    const spy = { tokenId: 't9', mapId: 'm', name: 'Unknown creature', realName: 'Spy' };
    const [, group] = logBlocks([
      roll('a', { fight: { round: 1, turn: spy, tokenId: 't9' }, realName: 'Spy', characterName: 'Unknown creature' }),
      roll('b', { fight: { round: 1, turn: spy }, characterName: 'Spy' }),
    ]);
    expect(group.kind === 'group' && group.rows[1].kind !== 'event' && group.rows[1].who).toBe('Spy');
  });

  it('marks a hidden name on every row that does not already stand under its marked head, and never puts an open roll under one', () => {
    const rows = (blocks: LogBlock[]) => blocks.flatMap((b) => (b.kind === 'group' ? b.rows.map((r) => `${b.head?.hidden ? '(h)' : ''}${r.key}${r.kind === 'roll' && r.hidden ? '!' : ''}`) : []));
    const spy = { tokenId: 't9', mapId: 'm', name: 'Unknown creature', realName: 'Spy' };
    expect(rows(logBlocks([
      roll('a', { fight: { round: 1, turn: spy, tokenId: 't9' }, realName: 'Spy', characterName: 'Unknown creature' }),
      // Someone else's hidden roll in that turn is marked on its row; an open one is not.
      roll('b', { fight: { round: 1, turn: spy, tokenId: 't8' }, realName: 'Imp', characterName: 'Unknown creature' }),
      roll('c', { fight: { round: 1, turn: spy, tokenId: 't1' } }),
      // The creature is shown from here on: a head without the mark.
      roll('d', { fight: { round: 1, turn: { tokenId: 't9', name: 'Spy' }, tokenId: 't9' }, characterName: 'Spy' }),
    ]))).toEqual(['(h)a', '(h)b!', '(h)c', 'd']);
    expect(rows(logBlocks([
      roll('a', { realName: 'Spy', characterName: 'Unknown creature' }),
      roll('b', { characterName: 'Spy' }),
    ]))).toEqual(['(h)a', 'b']);
  });

  it('keeps an event in its place, under the turn it was made in, and alone where no turn is told', () => {
    const event = (id: string, over: Partial<CombatEventSent>): LogSource => ({
      kind: 'event', key: id, rolls: [], event: { id, round: null, turn: null, actor: null, targets: [], createdAt: time(), ...over } as CombatEventSent,
    });
    expect(shape(logBlocks([
      event('e0', {}),
      roll('a', { fight: { round: 1, turn: maren, tokenId: 't1' } }),
      event('e1', { round: 1, turn: maren }),
      event('e2', { round: 1, turn: { masked: true, name: 'Unknown creature' } }),
      event('e3', { round: 1, turn: wolf }),
    ]))).toEqual(['-: e0', 'R1', 'Maren*: a e1', '-: e2', 'Wolf*: e3']);
  });

  it('keeps a head when its attack drops off and only the damage that hung on it is left', () => {
    const kept = new Map<string, string>();
    const attack = roll('a'), first = roll('b', { attackRollId: 'a' }), more = roll('c', { attackRollId: 'a' }), last = roll('d');
    const [before] = logBlocks([attack, first, more, last], kept);
    expect(logBlocks([first, more, last], kept).map((b) => b.key)).toEqual([before.key]);
    expect(logBlocks([more, last], kept).map((b) => b.key)).toEqual([before.key]);
  });

  it('counts the damage hung on an attack as the row before', () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 22, 21, minute)).toISOString();
    expect(shape(logBlocks([roll('a', { timestamp: at(0) }), roll('b', { timestamp: at(4), attackRollId: 'a' }), roll('c', { timestamp: at(6) })])))
      .toEqual(['Maren: a+b c']);
    // A damage rolled in the next quarter hour does not split off what was rolled before it.
    expect(shape(logBlocks([roll('a', { timestamp: at(12) }), roll('b', { timestamp: at(16), attackRollId: 'a' }), roll('c', { timestamp: at(13) })])))
      .toEqual(['Maren: a+b c']);
  });

  it('keeps the round bars when an earlier fight, or the first row under a bar, drops off', () => {
    const kept = new Map<string, string>();
    const fight = { round: 1, turn: maren, tokenId: 't1' };
    const old = [roll('a', { fight }), roll('b')];
    const now = [roll('c', { fight }), roll('d', { attackRollId: 'c', fight }), roll('e', { fight })];
    const bars = (items: LogSource[]) => logBlocks(items, kept).flatMap((b) => (b.kind === 'round' ? [b.key] : []));
    const [, second] = bars([...old, ...now]);
    expect(bars(now)).toEqual([second]);
    expect(bars(now.slice(1))).toEqual([second]);
    expect(bars(now.slice(2))).toEqual([second]);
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
