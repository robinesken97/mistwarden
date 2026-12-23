// Added for Mistwarden on 2026-12-22.
// Log entries typed by hand from the approved sketch (nacht/skizzen/log-a6), for the dev page and the component tests.

import type { Token } from '@/types';
import type { LogBlock, LogDetails, LogDie, LogEntry, LogNote, LogRing, LogRollLine, LogRow, LogTerm } from '@/components/campaign/log/model';
import type { DamageType } from '@/utils/rules/effects/model';

const token = (name: string, type: 'player' | 'npc', disposition: 'hostile' | null = null) => ({ name, type, disposition }) as unknown as Token;
const creature = (name: string, type: 'player' | 'npc' = 'npc', disposition: 'hostile' | null = 'hostile'): LogRing => ({ kind: 'creature', token: token(name, type, disposition) });
const pc = (name: string) => creature(name, 'player', null);
const spellRing = (name: string, tone: 'harms' | 'helps' | 'plain' = 'harms'): LogRing => ({ kind: 'symbol', symbol: { kind: 'spell', name }, tone });

const d = (faces: number, value: number, state?: LogDie['state']): LogDie => ({ faces, value, ...(state && { state }) });
const term = (dice: LogDie[], bonus: number | null = null, type: DamageType | null = null): LogTerm => ({ dice, bonus, type });
const roll = (terms: LogTerm[], total: number, expression: string | null = null, mode: LogRollLine['mode'] = null): LogRollLine => ({ terms, total, expression, mode, reason: null, added: [] });
const attack = (hit: LogRollLine, damage: LogRollLine | null = null, notes: Extract<LogDetails, { kind: 'attack' }>['notes'] = []): LogDetails => ({ kind: 'attack', toHit: hit, ac: null, slot: null, damage, notes });
const check = (of: 'damage' | 'heal' | 'save' | 'roll', line: LogRollLine | null, notes: Extract<LogDetails, { kind: 'roll' }>['notes'] = []): LogDetails => ({ kind: 'roll', of, roll: line, notes });
const toHit = (value: number, bonus: number, state?: LogDie['state']) => roll([term([d(20, value, state)], bonus)], value + bonus);

const row = (key: string, ring: LogRing, name: string, rest: Partial<LogRow> = {}): LogRow => ({
  key, ring, name: { text: name }, states: [], second: [], middle: null, result: null, tint: null, details: null, ...rest,
});
const die = (value: number, figure: number | string, caption: string, state?: LogDie['state'], extra: Partial<NonNullable<LogRow['middle']>> = {}, tone: 'muted' | 'critical' | 'danger' | 'success' = 'muted'): LogRow['middle'] => ({
  show: { kind: 'die', die: d(20, value, state), figure: String(figure) }, caption: { text: caption, tone }, mode: null, ...extra,
});
const damage = (value: number, ...types: Array<[DamageType, number?]>): LogRow['result'] => ({
  kind: 'figure', value, of: 'damage', basis: 'taken', applied: true, types: types.map(([type, amount]) => ({ type, amount: amount ?? null })),
});
const total = (value: number): LogRow['result'] => ({ kind: 'figure', value, of: 'total', basis: 'rolled', applied: true, types: [] });
const healed = (value: number): LogRow['result'] => ({ kind: 'figure', value, of: 'heal', basis: 'taken', applied: true, types: [] });
const word = (text: string, tone: 'success' | 'danger' | 'plain' | 'muted', caption: string | null = null): LogRow['result'] => ({ kind: 'word', word: text, tone, caption });
const DOWN = { kind: 'down', text: 'down', status: 'set', dmOnly: false } as const;
const weapon = (name: string) => ({ kind: 'weapon', name }) as const;
const entry = (key: string, rows: LogRow[], rest: Partial<LogEntry> = {}): LogEntry => ({ key, at: '2026-12-01T20:14:00', who: null, dmOnly: false, joined: false, status: null, head: null, rows, ...rest });
const group = (key: string, name: string, ring: LogRing, at: string, entries: LogEntry[], sum: NonNullable<Extract<LogBlock, { kind: 'group' }>['head']>['sum'] = null): LogBlock => ({
  kind: 'group', key, head: { name: { text: name }, ring, at: at.includes('T') ? at : `2026-12-01T${at}:00`, dmOnly: false, sum }, entries,
});
const dmGroup = (block: LogBlock): LogBlock => (block.kind === 'group' && block.head ? { ...block, head: { ...block.head, dmOnly: true } } : block);
const round = (n: number): LogBlock => ({ kind: 'round', key: `round-${n}`, round: n });

const fireDice = [3, 5, 2, 4, 1, 6, 3, 4].map((v) => d(6, v));
const fireball = (key: string) => row(key, spellRing('Fireball'), 'Fireball', {
  second: [{ kind: 'save', dc: 15, abilities: ['dex'] }],
  middle: { show: { kind: 'term', expression: '8d6' }, caption: { text: '3rd level', tone: 'muted', slot: true }, mode: null },
  result: damage(28, ['fire']),
  details: check('damage', roll([term(fireDice, null, 'fire')], 28, '8d6'), [{ kind: 'onSuccess', damage: 'half', abilities: ['dex'] }]),
});
const saved = (key: string, ring: LogRing, name: string, face: number, bonus: number, passed: boolean, taken: number, rest: Partial<LogRow> = {}, note: LogNote | null = null) => row(key, ring, name, {
  middle: die(face, face + bonus, passed ? 'Success' : 'Fail', face === 1 ? 'fumble' : face === 20 ? 'critical' : undefined, {}, passed ? 'success' : 'danger'),
  result: damage(taken, ['fire']),
  details: check('save', roll([term([d(20, face)], bonus)], face + bonus), note ? [note] : []),
  ...rest,
});

const longsword = row('brann-longsword', creature('Bandit'), 'Bandit', {
  second: [weapon('Longsword')],
  middle: die(15, 22, 'to hit', undefined, { mode: 'advantage' }),
  result: damage(17, ['slashing']),
  details: attack(roll([term([d(20, 15), d(20, 9, 'dropped')], 7)], 22, null, 'advantage'), roll([term([d(8, 7), d(6, 5)], 5, 'slashing')], 17)),
});
const critical = row('brann-critical', creature('Bandit'), 'Bandit', {
  states: [DOWN], second: [weapon('Longsword')], tint: 'critical',
  middle: die(20, 27, 'Critical', 'critical', {}, 'critical'),
  result: damage(24, ['slashing']),
  details: attack(toHit(20, 7, 'critical'), roll([term([d(8, 6), d(8, 4), d(6, 5), d(6, 4)], 5, 'slashing')], 24)),
});
const fumble = row('brann-fumble', creature('Bandit Captain'), 'Bandit Captain', {
  second: [weapon('Dagger')], tint: 'fumble',
  middle: die(1, 8, 'Natural 1', 'fumble', {}, 'danger'),
  result: word('Miss', 'danger'),
  details: attack(toHit(1, 7, 'fumble')),
});
// The sketch's fourth attacker is no SRD creature: an invented name of the same length that wraps the same way.
const veteran = row('veteran', creature('Hobgoblin Veteran'), 'Hobgoblin Veteran', {
  second: [weapon('Longsword')],
  middle: die(12, 19, 'to hit', undefined, { mode: 'disadvantage' }),
  result: damage(11, ['slashing']),
  details: attack(roll([term([d(20, 12), d(20, 17, 'dropped')], 7)], 19, null, 'disadvantage'), roll([term([d(8, 6)], 5, 'slashing')], 11)),
});

// The sketch says "31 min ago" of its first two turns.
const AGO = new Date(Date.now() - 31 * 60_000).toISOString();

/** The sketch's evening. */
export const EVENING: LogBlock[] = [
  { kind: 'round', key: 'before', round: null },
  group('odo-perception', 'Odo', pc('Odo'), AGO, [entry('perception', [row('perception', { kind: 'symbol', symbol: { kind: 'skill', name: 'Perception' }, tone: 'plain' }, 'Perception', {
    second: [{ kind: 'text', text: 'Check' }], middle: die(12, '+5', 'bonus'), result: total(17), details: check('roll', roll([term([d(20, 12)], 5)], 17)),
  })])]),
  group('brann-bow', 'Brann', pc('Brann'), AGO, [entry('bow', [row('bow', creature('Bandit'), 'Bandit', {
    second: [weapon('Longbow')], middle: die(14, 20, 'to hit'), result: damage(8, ['piercing']), details: attack(toHit(14, 6), roll([term([d(8, 5)], 3, 'piercing')], 8)),
  })])]),
  round(2),
  group('brann', 'Brann', pc('Brann'), '20:14', [entry('brann-1', [longsword]), entry('brann-2', [critical], { joined: true }), entry('brann-3', [fumble], { joined: true })], { damage: { total: 41, type: 'slashing' }, heal: null }),
  group('odo', 'Odo', pc('Odo'), '20:15', [entry('odo-flame', [
    row('flame', creature('Bandit Captain'), 'Bandit Captain', {
      second: [weapon('Flame Tongue')], middle: die(15, 21, 'to hit'), result: damage(14, ['slashing', 8], ['fire', 6]),
      details: attack(toHit(15, 6), roll([term([d(8, 5)], 3, 'slashing'), term([d(6, 4), d(6, 2)], null, 'fire')], 14)),
    }),
    row('flame-miss', creature('Bandit'), 'Bandit', { second: [weapon('Flame Tongue')], middle: die(4, 10, 'to hit'), result: word('Miss', 'danger'), details: attack(toHit(4, 6)) }),
  ])]),
  dmGroup(group('skarn', 'Skarn', creature('Skarn'), '20:16', [entry('skarn-scimitar', [
    row('scimitar', pc('Odo'), 'Odo', { second: [weapon('Scimitar')], middle: die(17, 22, 'to hit'), result: damage(7, ['slashing']), details: attack(toHit(17, 5), roll([term([d(6, 4)], 3, 'slashing')], 7)) }),
    row('poisoned', pc('Odo'), 'Odo', {
      states: [{ kind: 'effect', text: 'Poison', status: 'set', dmOnly: false }], second: [{ kind: 'save', dc: 13, abilities: ['dex'] }],
      middle: die(6, 8, 'save'), result: word('Fail', 'danger'), details: check('save', roll([term([d(20, 6)], 2)], 8)),
    }),
  ], { dmOnly: true })])),
  group('ilse', 'Ilse', pc('Ilse'), '20:18', [
    entry('stealth', [row('stealth', { kind: 'symbol', symbol: { kind: 'skill', name: 'Stealth' }, tone: 'plain' }, 'Stealth check', {
      middle: die(14, '+5', 'bonus'), result: total(19), details: check('roll', roll([term([d(20, 14)], 5)], 19)),
    })], { dmOnly: true }),
    entry('fireball', [
      saved('skarn-fire', creature('Skarn'), 'Skarn', 9, 2, false, 28, { states: [DOWN] }, { kind: 'took', amount: 28, rolled: 28, marks: [], type: 'fire', down: 'down' }),
      saved('imp-fire', creature('Imp'), 'Imp', 15, 3, true, 0, { second: [{ kind: 'mark', mark: 'immunity' }] }, { kind: 'took', amount: 0, rolled: 28, marks: ['immunity'], type: 'fire', down: null }),
      saved('odo-fire', pc('Odo'), 'Odo', 14, 3, true, 7, { second: [{ kind: 'mark', mark: 'resistance' }] }, { kind: 'took', amount: 7, rolled: 28, marks: ['half', 'resistance'], type: 'fire', down: null }),
    ], { head: fireball('fireball-head') }),
  ], { damage: { total: 35, type: 'fire' }, heal: null }),
  group('tamsin-bolt', 'Tamsin', pc('Tamsin'), '20:19', [entry('guiding', [row('guiding', creature('Bandit Captain'), 'Bandit Captain', {
    second: [{ kind: 'spell', name: 'Guiding Bolt', tone: 'harms' }], middle: die(15, 20, '1st level', undefined, { caption: { text: '1st level', tone: 'muted', slot: true } }), result: damage(14, ['radiant']),
    details: attack(toHit(15, 5), roll([term([d(6, 3), d(6, 5), d(6, 2), d(6, 4)], null, 'radiant')], 14)),
  })])]),
  round(3),
  group('tamsin', 'Tamsin', pc('Tamsin'), '20:21', [
    entry('firebolt', [row('firebolt', creature('Bandit'), 'Bandit', {
      second: [{ kind: 'spell', name: 'Fire Bolt', tone: 'harms' }], middle: die(14, 18, 'to hit'), result: damage(11, ['fire']),
      details: attack(toHit(14, 4), roll([term([d(10, 8), d(10, 3)], null, 'fire')], 11)),
    })]),
    entry('healing-word', [row('healing-word', pc('Brann'), 'Brann', {
      second: [{ kind: 'spell', name: 'Healing Word', tone: 'helps' }],
      middle: { show: { kind: 'die', die: d(4, 4), figure: '+3' }, caption: { text: '1st level', tone: 'muted', slot: true }, mode: null }, result: healed(7),
      details: check('heal', roll([term([d(4, 4)], 3)], 7, '1d4 + 3')),
    })], { joined: true }),
  ], { damage: { total: 11, type: 'fire' }, heal: 7 }),
  group('brann-auto', 'Brann', pc('Brann'), '20:22', [entry('paralyzed', [row('paralyzed', { kind: 'symbol', symbol: { kind: 'ability', ability: 'str' }, tone: 'plain' }, 'STR save', {
    second: [{ kind: 'save', dc: 14, abilities: [] }],
    middle: { show: { kind: 'reason', name: 'paralyzed', dmOnly: false }, caption: null, mode: null }, result: word('Fail', 'danger', 'automatic'),
    details: check('save', null, [{ kind: 'automatic', result: 'fail', reason: 'paralyzed', dmOnly: false }]),
  })])]),
  group('odo-con', 'Odo', pc('Odo'), '20:23', [entry('con', [row('con', { kind: 'symbol', symbol: { kind: 'ability', ability: 'con' }, tone: 'plain' }, 'CON save', {
    second: [{ kind: 'save', dc: 13, abilities: [] }], middle: die(11, 14, 'save'), result: word('Success', 'success'), details: check('save', roll([term([d(20, 11)], 3)], 14)),
  })])]),
  group('ilse-misty', 'Ilse', pc('Ilse'), '20:24', [entry('misty', [row('misty', spellRing('Misty Step', 'plain'), 'Misty Step', {
    second: [{ kind: 'text', text: 'Cast' }], middle: { show: null, caption: { text: '2nd level', tone: 'muted', slot: true }, mode: null },
  })])]),
  { kind: 'round', key: 'outside', round: null },
  group('tamsin-cure', 'Tamsin', pc('Tamsin'), '20:40', [
    entry('cure', [row('cure', pc('Brann'), 'Brann', {
      second: [{ kind: 'spell', name: 'Cure Wounds', tone: 'helps' }],
      middle: { show: { kind: 'die', die: d(8, 6), figure: '+3' }, caption: { text: '1st level', tone: 'muted', slot: true }, mode: null }, result: healed(9),
      details: check('heal', roll([term([d(8, 6)], 3)], 9, '1d8 + 3')),
    })]),
    entry('plain', [row('plain', { kind: 'symbol', symbol: { kind: 'die', faces: 6 }, tone: 'plain' }, '2d6 + 3', {
      name: { text: '2d6 + 3', term: true }, second: [{ kind: 'text', text: 'Roll' }],
      middle: { show: { kind: 'dice', dice: [d(6, 4), d(6, 6)] }, caption: null, mode: null }, result: total(13), details: check('roll', roll([term([d(6, 4), d(6, 6)], 3)], 13, '2d6 + 3')),
    })]),
  ]),
];

const flame = (key: string, sum: number, slashing: number, types: Array<[DamageType, number]>, cold: LogDie[] = []) => row(key, creature('Hobgoblin Veteran'), 'Hobgoblin Veteran', {
  second: [weapon('Flame Tongue')], middle: die(15, 21, 'to hit'), result: damage(sum, ...types),
  details: attack(toHit(15, 6), roll([
    term([d(8, 5)], slashing, 'slashing'), term([d(6, 4), d(6, 2)], null, 'fire'), term([d(8, 4), d(8, 5)], null, 'radiant'),
    ...(cold.length ? [term(cold, null, 'cold')] : []),
  ], sum)),
});

const natural = (face: 20 | 1): Partial<LogRow> => ({
  tint: face === 20 ? 'critical' : 'fumble',
  middle: face === 20 ? die(20, 27, 'Natural 20', 'critical', {}, 'critical') : die(1, 2, 'Natural 1', 'fumble', {}, 'danger'),
});
const automaticFail = (key: string, ability: 'str' | 'dex', dc: number, reason: string) => row(key, { kind: 'symbol', symbol: { kind: 'ability', ability }, tone: 'plain' }, `${ability.toUpperCase()} save`, {
  second: [{ kind: 'save', dc, abilities: [] }],
  middle: { show: { kind: 'reason', name: reason, dmOnly: false }, caption: null, mode: null }, result: word('Fail', 'danger', 'automatic'),
  details: check('save', null, [{ kind: 'automatic', result: 'fail', reason, dmOnly: false }]),
});
const manyDice = (key: string, name: string, faces: number[], total: number) => row(key, { kind: 'symbol', symbol: { kind: 'die', faces: 6 }, tone: 'plain' }, name, {
  name: { text: name, term: true }, second: [{ kind: 'text', text: 'Roll' }],
  middle: { show: { kind: 'term', expression: '+3' }, caption: { text: 'bonus', tone: 'muted' }, mode: null }, result: { kind: 'figure', value: total, of: 'total', basis: 'rolled', applied: true, types: [] },
  details: check('roll', roll([term(faces.map((v) => d(6, v)), 3)], total, name)),
});

/** All of the sketch's lang.png: five targets, three and four damage types, more than two dice, twelve dice, four attacks, what runs by itself. */
export const LONG: LogBlock[] = [
  round(4),
  group('long-ilse', 'Ilse', pc('Ilse'), '20:30', [entry('long-fireball', [
    saved('dragon', creature('Adult Red Dragon'), 'Adult Red Dragon', 20, 7, true, 0, { second: [{ kind: 'mark', mark: 'immunity' }], ...natural(20) }),
    saved('veteran-fire', creature('Hobgoblin Veteran'), 'Hobgoblin Veteran', 1, 1, false, 28, { states: [DOWN], ...natural(1) }),
    saved('long-skarn', creature('Skarn'), 'Skarn', 9, 2, false, 28),
    saved('long-imp', creature('Imp'), 'Imp', 15, 3, true, 0, { second: [{ kind: 'mark', mark: 'immunity' }] }),
    saved('long-odo-fire', pc('Odo'), 'Odo', 14, 3, true, 7, { second: [{ kind: 'mark', mark: 'resistance' }] }),
  ], { head: fireball('long-fireball-head') })], { damage: { total: 63, type: 'fire' }, heal: null }),
  round(5),
  group('long-odo', 'Odo', pc('Odo'), '20:31', [entry('types', [
    flame('three', 23, 3, [['slashing', 8], ['fire', 6], ['radiant', 9]]),
    flame('four', 31, 7, [['slashing', 12], ['fire', 6], ['radiant', 9], ['cold', 4]], [d(6, 4)]),
  ])], { damage: { total: 54, type: null }, heal: null }),
  round(6),
  group('long-tamsin', 'Tamsin', pc('Tamsin'), '20:31', [entry('four-dice', [manyDice('four-dice', '4d6 + 3', [2, 5, 3, 6], 19)])]),
  round(7),
  group('long-twelve', 'Tamsin', pc('Tamsin'), '20:32', [entry('twelve', [manyDice('twelve', '12d6 + 3', [3, 5, 2, 4, 1, 6, 3, 4, 2, 5, 6, 1], 45)])]),
  round(8),
  group('long-brann', 'Brann', pc('Brann'), '20:32', [entry('four-attacks', [
    { ...longsword, key: 'l-longsword' }, { ...critical, key: 'l-critical' }, { ...fumble, key: 'l-fumble' }, veteran,
  ])], { damage: { total: 52, type: 'slashing' }, heal: null }),
  round(9),
  group('long-unconscious', 'Odo', pc('Odo'), '20:33', [entry('unconscious', [automaticFail('unconscious', 'str', 14, 'unconscious')])]),
  group('long-petrified', 'Tamsin', pc('Tamsin'), '20:33', [entry('petrified', [automaticFail('petrified', 'dex', 13, 'petrified')])]),
  group('long-auto', 'Brann', pc('Brann'), '20:34', [entry('long-critical', [row('long-critical', creature('Bandit'), 'Bandit', {
    second: [weapon('Longsword')], tint: 'critical', middle: die(14, 21, 'Critical', 'critical', {}, 'critical'), result: damage(15, ['slashing']),
    details: attack(toHit(14, 7, 'critical'), roll([term([d(8, 6), d(8, 4)], 5, 'slashing')], 15), [{ kind: 'automatic', result: 'critical', reason: 'paralyzed', dmOnly: false }]),
  })])]),
];

const bandit = (key: string, rest: Partial<LogRow>) => row(key, creature('Bandit'), 'Bandit', { second: [weapon('Longsword')], middle: die(15, 22, 'to hit'), ...rest });
const notNew = (kind: 'attack' | 'damage', reason: string): LogDetails => attack(toHit(15, 7), kind === 'damage' ? roll([term([d(8, 7)], 5, 'slashing')], 12) : null, [{ kind: 'reaction', text: reason }]);

const concentration = (key: string, face: number, passed: 'success' | 'danger') => row(key, { kind: 'symbol', symbol: { kind: 'ability', ability: 'con' }, tone: 'plain' }, 'CON save', {
  second: [{ kind: 'text', text: 'Concentration' }, { kind: 'save', dc: 12, abilities: [] }],
  middle: die(face, face + 3, 'save'), result: word(passed === 'success' ? 'Success' : 'Fail', passed), details: check('save', roll([term([d(20, face)], 3)], face + 3)),
});

/** The states the sketch does not show, in the result column's word style. */
export const STATES: LogBlock[] = [
  round(5),
  group('states', 'Brann', pc('Brann'), '20:45', [
    entry('waiting', [bandit('waiting', { result: word('Waiting', 'muted'), details: notNew('attack', 'Waiting for the reaction') })]),
    entry('dm-call', [bandit('dm-call', { result: word("DM's call", 'muted') }), bandit('hit', { result: word('Hit', 'plain') })]),
    entry('not-applied', [bandit('proposed', {
      result: { kind: 'figure', value: 12, of: 'damage', basis: 'taken', applied: false, types: [{ type: 'slashing', amount: null }] },
      states: [{ kind: 'condition', text: 'prone', status: 'proposed', dmOnly: false }],
    })], { status: { kind: 'notApplied' } }),
    entry('not-healed', [row('not-healed', { kind: 'creature', token: null }, 'Ghoul', {
      name: { text: 'Ghoul', hidden: true }, second: [{ kind: 'spell', name: 'Cure Wounds', tone: 'helps' }], result: word('Not healed', 'muted', 'undead'),
    })], { dmOnly: true }),
    entry('not-set', [bandit('not-set', { result: damage(12, ['slashing']), states: [{ kind: 'condition', text: 'prone', status: 'notSet', dmOnly: false }, { kind: 'effect', text: 'Bane', status: 'set', dmOnly: false }] })]),
    entry('no-effect', [bandit('no-effect', { result: word('No effect', 'muted') })], { dmOnly: true }),
    entry('cancelled', [bandit('cancelled', { second: [{ kind: 'spell', name: 'Magic Missile', tone: 'harms' }], middle: null })], { status: { kind: 'cancelled', name: 'Counterspell', by: { text: 'Kesh' } } }),
    entry('auto-critical', [bandit('auto-critical', {
      states: [{ kind: 'killed', text: 'killed', status: 'set', dmOnly: false }], tint: 'critical', middle: die(12, 19, 'Critical', 'critical', {}, 'critical'), result: damage(21, ['slashing']),
      details: attack(toHit(12, 7, 'critical'), roll([term([d(8, 5), d(8, 6), d(8, 2), d(8, 3)], 5, 'slashing')], 21), [{ kind: 'automatic', result: 'critical', reason: 'paralyzed', dmOnly: false }]),
    })]),
    entry('who', [bandit('other', { result: word('Miss', 'danger') })], { who: { text: 'Kesh' } }),
    entry('concentration-saved', [concentration('held', 11, 'success')]),
    entry('concentration-lost', [bandit('lost', { result: damage(9, ['fire']), states: [{ kind: 'other', text: 'Concentration broken', status: 'set', dmOnly: false }] })]),
  ]),
];

/** Every row that opens. */
export const openable = (blocks: readonly LogBlock[]): string[] =>
  blocks.flatMap((block) => (block.kind === 'group' ? block.entries.flatMap((e) => [...(e.head ? [e.head] : []), ...e.rows].filter((r) => r.details).map((r) => r.key)) : []));
