// Added for Mistwarden on 2026-12-26.
import { describe, expect, it } from 'vitest';
import type { LogBlock, LogGroup, LogRow, LogSystemLine } from '@/components/campaign/log/model';
import type { DiceRolledEvent } from '@/types';
import { lineText } from '@/utils/logLine';
import { castText } from '@/utils/sheetMechanics';
import { carriedGlyph, classSymbol, itemSymbol } from '@/utils/libraryRowContent';
import { choiceSymbol } from '@/utils/optionIcons';
import type { SpellSummary } from '@/types/spells';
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
    expect(all[1].ring).toMatchObject({ symbol: { kind: 'item', src: itemSymbol('').src } });
  });

  it('keeps a die whose total is not known, with no figure', () => {
    const [row] = rows(blocks([line(1, castText('Fireball', { level: 3 }, '8d6'))]));
    expect(row).toMatchObject({ middle: { show: { kind: 'term', expression: '8d6' } }, result: null });
  });

  it('says a line without a die that casts nothing as a system line, numbers marked for ink, a period at its end', () => {
    const all = blocks([line(2, lineText('regains', '5 HP', 'Blessed Healer')), { key: 'old', kind: 'line', text: 'Something older.', timestamp: at(3) }]);
    expect(said(all).map((s) => [s.text, s.inkNumbers])).toEqual([
      ['Mira regains 5 HP (Blessed Healer).', true],
      ['Something older.', true],
    ]);
    expect(rows(all)).toEqual([]);
  });

  it('draws a cast without a die as a row: the spell\'s symbol, "Cast", its level under the gem', () => {
    const all = blocks([line(1, castText('Misty Step', { level: 2 })), line(2, castText('Detect Magic', 'ritual'))]);
    expect(said(all)).toEqual([]);
    expect(rows(all)).toEqual([
      expect.objectContaining({ ring: expect.objectContaining({ symbol: { kind: 'spell', name: 'Misty Step' } }), name: { text: 'Misty Step' }, second: [{ kind: 'text', text: 'Cast' }], middle: { show: null, caption: { text: '2nd level', tone: 'muted', slot: true }, mode: null }, result: null, details: null }),
      expect.objectContaining({ name: { text: 'Detect Magic' }, second: [{ kind: 'text', text: 'Cast' }, { kind: 'text', text: 'Ritual' }], middle: null }),
    ]);
  });

  it('says damage that only repeats the total once: the figure with its symbol', () => {
    const [row] = rows(blocks([line(1, lineText('uses', 'Overchannel', 'takes 9 necrotic damage', '2d12 = 9'))]));
    expect(row.second).toEqual([{ kind: 'text', text: 'Used' }]);
    expect(row.result).toMatchObject({ value: 9, of: 'damage', basis: 'rolled', types: [{ type: 'necrotic', amount: null }] });
  });

  it('gives a potion, a carried item, a class feature and a Hit Die their own symbols', () => {
    const sheet = { inventory: [{ name: 'Wand of Sparks', kind: 'wand' }] } as never;
    const all = rows(playLogBlocks(playLogItems([
      line(1, lineText('drinks', 'Potion of Healing', 'healed 7', '2d4+2 = 7')),
      line(2, lineText('uses', 'Wand of Sparks', '5 of 7 charges left', '1d4+1 = 3')),
      line(3, lineText('uses', 'Overchannel', null, '2d12 = 9')),
      line(4, lineText('uses', 'Second Wind', 'healed 7', '1d10+2 = 7')),
      roll(5, '1d10+2', 8, { purpose: 'Spend a Hit Die (Paladin)', kind: 'hitdie', label: 'Paladin' }),
      roll(6, '1d4+1', 4, { purpose: 'Wand of Sparks', kind: 'custom', label: 'Wand of Sparks' }),
    ], {}, true), viewer, 'u1', new Map(), sheet));
    expect(all.map((r) => r.ring.kind === 'symbol' && r.ring.symbol)).toEqual([
      { kind: 'item', src: itemSymbol('potion').src },
      { kind: 'item', src: carriedGlyph({ name: 'Wand of Sparks', kind: 'wand' }) },
      { kind: 'item', src: choiceSymbol('wizard').src },
      { kind: 'item', src: classSymbol({ name: 'fighter' }).src },
      { kind: 'die', faces: 10, own: true },
      { kind: 'item', src: carriedGlyph({ name: 'Wand of Sparks', kind: 'wand' }) },
    ]);
    // A drink helps, so its ring is the inventory's green; a wand or a feature stays grey.
    expect(all.map((r) => r.ring.kind === 'symbol' && r.ring.tone).slice(0, 2)).toEqual(['helps', 'plain']);
  });

  it('words a cast out of a line as the event\'s row does', () => {
    const all = rows(blocks([line(1, castText('Alarm', 'ritual')), line(2, lineText('casts', 'Magic Missile', 'from Wand of Sparks', '3d4+3 = 10'))]));
    expect(all.map((r) => r.second.map((p) => p.kind === 'text' && p.text))).toEqual([['Cast', 'Ritual'], ['Cast', 'Wand of Sparks']]);
  });

  it('draws a total typed from real dice as the cast it is, with the hand mark', () => {
    const all = rows(blocks([
      line(1, lineText('rolls', 'Fireball', null, '8d6 = 27')),
      line(2, lineText('rolls', 'Gloom Lance', 'typed', '2d6 = 7')),
      line(3, castText('Fireball', { level: 3 }, '8d6 = 21', ['typed'])),
    ]));
    expect(all.map((r) => r.second.map((p) => p.kind === 'text' && p.text))).toEqual([['Cast', 'typed'], ['Cast', 'typed'], ['Cast', 'typed']]);
    expect(all.map((r) => r.ring.kind === 'symbol' && r.ring.symbol.kind)).toEqual(['spell', 'spell', 'spell']);
  });

  it('gives a line between two rolls of a fight their round, not "Outside a fight"', () => {
    const fight = { round: 2, turn: { tokenId: 't1', name: 'Mira' }, tokenId: 't1' };
    const all = blocks([roll(1, '1d20', 5, { fight }), line(2, castText('Shield', { level: 1 })), roll(3, '1d20', 6, { fight })]);
    expect(all.filter((b) => b.kind === 'round').map((b) => b.kind === 'round' && b.round)).toEqual([2]);
    expect(groups(all)).toHaveLength(1);
  });

  const served = (n: number, expression: string, result: number, purpose: string, more: Partial<DiceRolledEvent> = {}) => {
    const kind = / Healing /.test(purpose) ? 'heal' : 'damage';
    return roll(n, expression, result, { purpose, kind, label: purpose.replace(/ (Damage|Healing)/, ''), ...more });
  };

  it('draws a cast\'s damage once where the server\'s roll and the sheet\'s line name the same cast: the server\'s', () => {
    const all = rows(blocks([
      served(1, '8d6', 27, 'Fireball Damage (3rd level, Careful Spell)'),
      served(1, '1d8+3', 9, 'Fireball Healing (3rd level, 1d8+3)', { id: 'h' }),
      line(1, castText('Fireball', { level: 3 }, '8d6 = 27 · heals 1d8+3 = 9', ['Careful Spell'])),
    ].map((e, i) => (e.kind === 'roll' ? { ...e, key: `s${i}` } : e))));
    expect(all.map((r) => r.key)).toEqual(['s0', 's1']);
    expect(all[0].second.map((p) => p.kind === 'text' && p.text)).toContain('Careful Spell');
  });

  it('keeps both where the line and the roll cannot be told to belong together', () => {
    expect(rows(blocks([served(1, '8d6', 26, 'Fireball Damage (3rd level)'), line(1, castText('Fireball', { level: 3 }, '8d6 = 27'))]))).toHaveLength(2);
    expect(rows(blocks([served(1, '8d6', 27, 'Fireball Damage (4th level)'), line(1, castText('Fireball', { level: 3 }, '8d6 = 27'))]))).toHaveLength(2);
    expect(rows(blocks([served(1, '8d6', 27, 'Fireball Damage (3rd level)', { characterName: 'Brann' }), line(1, castText('Fireball', { level: 3 }, '8d6 = 27'))]))).toHaveLength(2);
    expect(rows(blocks([served(1, '8d6', 27, 'Fireball Damage (3rd level)'), line(9, castText('Fireball', { level: 3 }, '8d6 = 27'))]))).toHaveLength(2);
    // Two casts, one server roll: the second line keeps its row.
    expect(rows(blocks([served(1, '8d6', 27, 'Fireball Damage (3rd level)'), line(1, castText('Fireball', { level: 3 }, '8d6 = 27')), line(1, castText('Fireball', { level: 3 }, '8d6 = 27'))].map((e, i) => ({ ...e, key: `k${i}` }))))).toHaveLength(2);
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

  it('puts the spell\'s damage type under a cast\'s figure, from the sheet\'s link or the library by name', () => {
    const spells = [{ id: 's1', name: 'Fireball', damage: '8d6 fire' }, { id: 's2', name: 'Vampiric Touch', damage: '3d6 necrotic' }] as SpellSummary[];
    const sheet = { spellcasting: { spells: [{ name: 'Boom', librarySpellId: 's1' }] } } as never;
    const entries = [castText('Boom', { level: 3 }, '8d6 = 27'), castText('Vampiric Touch', { level: 3 }, '3d6 = 12 · heals 1d8+3 = 9'), castText('Light', null, '1d4 = 2')].map((t, i) => line(i + 1, t));
    const results = rows(playLogBlocks(playLogItems(entries, {}, true), viewer, 'u1', undefined, sheet, spells)).map((r) => r.result?.kind === 'figure' && [r.result.of, r.result.types.map((t) => t.type)]);
    expect(results).toEqual([['damage', ['fire']], ['damage', ['necrotic']], ['heal', []], ['total', []]]);
  });

  it('shows both types of a sum and none of a spell whose types are alternatives', () => {
    const spells = [{ id: 's1', name: 'Flame Strike', damage: '4d6 fire; 4d6 radiant' }, { id: 's2', name: 'Spirit Guardians', damage: '3d8 radiant; 3d8 necrotic' }] as SpellSummary[];
    const entries = [castText('Flame Strike', { level: 5 }, '8d6 = 27'), castText('Spirit Guardians', { level: 3 }, '3d8 = 14')].map((t, i) => line(i + 1, t));
    const results = rows(playLogBlocks(playLogItems(entries, {}, true), viewer, 'u1', undefined, undefined, spells)).map((r) => r.result?.kind === 'figure' && [r.result.of, r.result.types.map((t) => t.type)]);
    expect(results).toEqual([['damage', ['fire', 'radiant']], ['total', []]]);
  });

  it('loses nothing of a full log', () => {
    const entries = Array.from({ length: PLAY_LOG_LIMIT }, (_, i) => (i % 3 === 0 ? line(i, castText('Shield', { level: 1 })) : i % 3 === 1 ? line(i, castText('Fireball', { level: 3 }, '8d6 = 27')) : roll(i, '1d20', 5)));
    const all = blocks(entries);
    const keys = all.flatMap((b) => (b.kind === 'group' ? b.entries.flatMap((e) => e.rows.map((r) => r.key)) : b.kind === 'system' ? [b.key] : []));
    expect(keys).toEqual(entries.map((e) => e.key));
  });
});
