// Added for Mistwarden on 2026-12-26.
import { describe, expect, it } from 'vitest';
import type { LogBlock, LogGroup, LogRow, LogSystemLine } from '@/components/campaign/log/model';
import type { DiceRolledEvent } from '@/types';
import { lineText } from '@/utils/logLine';
import { castText } from '@/utils/sheetMechanics';
import { playLogBlocks } from '../playLogBlocks';
import { playLogItems } from '../playLogItems';
import { PLAY_LOG_LIMIT, type PlayLogEntry } from '../usePlayRolls';

const viewer = { isGm: true, lookup: () => null, controls: () => true, players: new Set(['u1']) };
const at = (minute: number) => `2026-12-26T10:${String(minute).padStart(2, '0')}:00.000Z`;
const line = (n: number, what: string, who = 'Mira'): PlayLogEntry => ({ key: `l${n}`, kind: 'line', who, text: `${who} ${what}`, timestamp: at(n) });
const roll = (n: number, expression: string, result: number, more: Partial<DiceRolledEvent> = {}): PlayLogEntry => ({
  key: `r${n}`, kind: 'roll',
  roll: { userId: 'u1', userName: 'Robin', characterName: 'Mira', expression, result, purpose: 'Perception Check', kind: 'check', label: 'Perception', timestamp: at(n), secret: false, breakdown: { expression, total: result, formula: '', rolls: [] }, ...more } as DiceRolledEvent,
});

const blocks = (entries: PlayLogEntry[]) => playLogBlocks(playLogItems(entries, {}, true), viewer, 'u1');
const groups = (all: LogBlock[]) => all.filter((b): b is LogGroup => b.kind === 'group');
const rows = (all: LogBlock[]): LogRow[] => groups(all).flatMap((g) => g.entries.flatMap((e) => e.rows));
const said = (all: LogBlock[]) => all.filter((b): b is LogSystemLine => b.kind === 'system');

describe('playLogBlocks', () => {
  it('draws a line with a die as a roll row: name, level, terms and total', () => {
    const [group] = groups(blocks([line(1, castText('Fireball', { level: 3 }, '8d6 = 27'))]));
    expect(group.head).toMatchObject({ name: { text: 'Mira' }, at: at(1) });
    expect(group.entries[0].rows).toEqual([expect.objectContaining({
      key: 'l1',
      ring: expect.objectContaining({ symbol: { kind: 'spell', name: 'Fireball' } }),
      name: { text: 'Fireball' },
      second: [{ kind: 'text', text: 'Cast' }],
      middle: { show: { kind: 'term', expression: '8d6' }, caption: { text: '3rd level', tone: 'muted', slot: true }, mode: null },
      result: { kind: 'figure', value: 27, of: 'total', basis: 'rolled', applied: true, types: [] },
      details: null,
    })]);
  });

  it('gives each roll of a line its own row, healing as healing', () => {
    const [damage, heal] = rows(blocks([line(1, castText('Vampiric Touch', { level: 3 }, '3d6 = 12 · heals 1d8+3 = 9'))]));
    expect(damage.result).toMatchObject({ value: 12, of: 'total' });
    expect(heal).toMatchObject({ key: 'l1:2', name: { text: 'Vampiric Touch' }, second: [{ kind: 'text', text: 'Healing' }], result: { value: 9, of: 'heal' } });
    expect(heal.middle).toMatchObject({ show: { expression: '1d8 + 3' }, caption: null });
  });

  it('keeps what else the line says in the second line', () => {
    const all = rows(blocks([
      line(1, castText('Hellish Rebuke', { level: 2, source: 'Infernal Legacy' }, '2d10 = 11')),
      line(2, lineText('uses', 'Wand of Sparks', '5 of 7 charges left', '1d4+1 = 3')),
      line(3, lineText('drinks', 'Potion of Healing', 'healed 7', '2d4+2 = 7')),
      line(4, lineText('drinks', 'Potion of Healing', 'healed 2', '2d4+2 = 7')),
      line(5, lineText('rolls', 'Wild Magic', null, '1d100 = 45: a flock of birds')),
    ]));
    expect(all.map((r) => r.second.map((p) => (p.kind === 'text' ? p.text : p.kind)))).toEqual([
      ['Cast', 'Infernal Legacy'],
      ['Used', '5 of 7 charges left'],
      ['Drunk'],
      ['Drunk', 'healed 2'],
      ['Rolled', 'a flock of birds'],
    ]);
    expect(all.map((r) => r.result && r.result.kind === 'figure' && [r.result.of, r.result.value])).toEqual([['total', 11], ['total', 3], ['heal', 7], ['heal', 7], ['total', 45]]);
    expect(all[1].ring).toMatchObject({ symbol: { kind: 'die', faces: 4 } });
  });

  it('keeps a die whose total is not known, with no figure', () => {
    const [row] = rows(blocks([line(1, castText('Fireball', { level: 3 }, '8d6'))]));
    expect(row).toMatchObject({ middle: { show: { kind: 'term', expression: '8d6' } }, result: null });
  });

  it('says a line without a die as a system line, numbers marked for ink, a period at its end', () => {
    const all = blocks([line(1, castText('Shield', { level: 1 })), line(2, lineText('regains', '5 HP', 'Blessed Healer')), { key: 'old', kind: 'line', text: 'Something older.', timestamp: at(3) }]);
    expect(said(all).map((s) => [s.text, s.inkNumbers])).toEqual([
      ['Mira casts Shield (1st level).', true],
      ['Mira regains 5 HP (Blessed Healer).', true],
      ['Something older.', true],
    ]);
    expect(rows(all)).toEqual([]);
  });

  it('keeps names that hold "=" or a middle dot whole', () => {
    const all = rows(blocks([line(1, castText('Orb · Lesser = 2', { level: 1 }, '2d6 = 8'))]));
    expect(all).toHaveLength(1);
    expect(all[0].name.text).toBe('Orb · Lesser = 2');
  });

  it('keeps the order, rolls and lines under one head', () => {
    const all = blocks([roll(1, '1d20+3', 17), line(2, castText('Fireball', { level: 3 }, '8d6 = 27')), roll(3, '1d20', 5)]);
    expect(groups(all)).toHaveLength(1);
    expect(rows(all).map((r) => r.key)).toEqual(['r1', 'l2', 'r3']);
  });

  it('loses nothing of a full log', () => {
    const entries = Array.from({ length: PLAY_LOG_LIMIT }, (_, i) => (i % 3 === 0 ? line(i, castText('Shield', { level: 1 })) : i % 3 === 1 ? line(i, castText('Fireball', { level: 3 }, '8d6 = 27')) : roll(i, '1d20', 5)));
    const all = blocks(entries);
    const keys = all.flatMap((b) => (b.kind === 'group' ? b.entries.flatMap((e) => e.rows.map((r) => r.key)) : b.kind === 'system' ? [b.key] : []));
    expect(keys).toEqual(entries.map((e) => e.key));
  });
});
