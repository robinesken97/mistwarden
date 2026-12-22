/**
 * utils/combatEventRows (Mistwarden, 2026-12-19): the combat events as the rows a log draws, the columns' widths from
 * what the viewer was sent, and the dice log's double rolls merged.
 *
 * The GM's and the player's copies below are written out by hand after backend/src/services/combatEventView.ts
 * (projectCombatEvent): a GM gets the event whole; a player gets no DC (not their save, not their cast), no NPC save
 * roll, no amount before `applied`, no defenses with `playersSeeDefenses` off, an unseen target masked only as the
 * actor's controller, a secret event not at all.
 */

import { describe, expect, it } from 'vitest';
import { rollDice } from '@/utils/dice-parser';
import { withDamageParts, type DamageRollPart } from '@/utils/rules/effects/damageParts';
import { FOLD_AT } from '@/components/ui/DiceFold';
import {
  combatColumns, combatEventRows, eventDamageDice, eventHead, eventRollIds, eventWord, isGmCall, isWaiting, levelLabel, loggedEvents, mergeEventRolls, rowCreature,
  saveState, targetRow, type MergedLogItem,
} from '@/utils/combatEventRows';
import { UNKNOWN_CREATURE } from '@/utils/tokenDisplayName';
import type { CombatEventSent, CombatTargetSent } from '@/utils/rules/effects/combatEvent';
import type { DiceRolledEvent } from '@/types';

const creature = (tokenId: string, name = tokenId, more: { realName?: string } = {}) => ({ tokenId, mapId: 'map-1', name, ...more });
const target = (tokenId: string, more: Partial<CombatTargetSent> = {}): CombatTargetSent => ({ creature: creature(tokenId), ...more });
const masked = (more: Partial<CombatTargetSent> = {}): CombatTargetSent => ({ creature: { masked: true, name: UNKNOWN_CREATURE }, ...more });
const event = (id: string, more: Partial<CombatEventSent> = {}): CombatEventSent => ({
  id, kind: 'cast', stage: 'rolled', groupId: null, actor: creature('wizard', 'Aldra'), targets: [], against: { kind: 'dc', dc: 15, ability: 'dex' },
  spell: { id: null, name: 'Fireball', slotLevel: 3 }, round: 2, turn: null, secret: false, createdAt: '2026-12-19T10:00:00.000Z', ...more,
});
const roll = (id: string | undefined, timestamp: string, more: Partial<DiceRolledEvent> = {}): DiceRolledEvent => ({
  ...(id !== undefined && { id }), userId: 'u1', userName: 'Robin', characterName: 'Aldra', expression: '8d6', result: 28,
  breakdown: { rolls: [], modifier: 0, total: 28 } as unknown as DiceRolledEvent['breakdown'], purpose: null, timestamp, ...more,
});

// ── One Fireball, as the GM and as a player sent it ──

/** Applied: the orc failed (28 in full), the PC passed (half, resisted), the goblin is the GM's call, the ghoul waits. */
const GM_COPY = event('fb', {
  stage: 'applied',
  damage: { rollId: 'r-dmg', parts: [{ amount: 28, type: 'fire' }], total: 28 },
  targets: [
    { creature: creature('orc', 'Orc', { realName: 'Grakh the Cruel' }), roll: { rollId: 'r-orc', total: 7, face: 6 }, outcome: 'fail', damage: { amount: 28, applied: true, defenses: [] } },
    { creature: creature('pc', 'Tamsin'), roll: { rollId: 'r-pc', total: 18, face: 15 }, outcome: 'success', damage: { amount: 7, applied: true, half: true, defenses: ['resistance'] } },
    { creature: creature('gob', 'Goblin'), outcome: null, damage: { amount: 0, applied: false, defenses: [], secret: true } },
    { creature: creature('ghoul', 'Ghoul'), pending: true },
  ] as CombatTargetSent[],
});

/** The PC's player (they own `pc`, not the actor; playersSeeDefenses off; the ghoul is hidden from them, so left out). */
const PLAYER_COPY = event('fb', {
  stage: 'applied',
  against: { kind: 'dc', dc: 15, ability: 'dex' }, // their own save: the DC is shown
  damage: { rollId: 'r-dmg', parts: [{ amount: 28, type: 'fire' }], total: 28 },
  actor: creature('wizard', 'Aldra'),
  targets: [
    // An NPC's save roll is not theirs to read; its amount not either (no hp, no defenses).
    { creature: creature('orc', 'Orc'), outcome: 'fail', damage: { applied: true } },
    // Their own PC: the roll and the amount (they read its hit points); defenses as a PC's, read by all.
    { creature: creature('pc', 'Tamsin'), roll: { rollId: 'r-pc', total: 18, face: 15 }, outcome: 'success', damage: { amount: 7, applied: true, half: true, defenses: ['resistance'] } },
    { creature: creature('gob', 'Goblin'), outcome: null, damage: { applied: false } },
  ],
});

describe('a target that waits, and one that is the GM\'s call', () => {
  it('waits only where it says `pending: true`', () => {
    expect(isWaiting(target('a', { pending: true }))).toBe(true);
    expect(saveState(target('a', { pending: true }))).toBe('waiting');
  });

  it('reads `outcome: null` as the GM\'s call, never as waiting', () => {
    const t = target('a', { outcome: null });
    expect(isWaiting(t)).toBe(false);
    expect(isGmCall(t)).toBe(true);
    expect(saveState(t)).toBe('gmCall');
  });

  it('reads a pending target as waiting even if an outcome field came with it', () => {
    const t = target('a', { pending: true, outcome: null });
    expect(saveState(t)).toBe('waiting');
    expect(isGmCall(t)).toBe(false);
  });

  it('reads no outcome as no roll asked (damage, heal, effect), and a decided one as decided', () => {
    expect(saveState(target('a'))).toBe('none');
    expect(saveState(target('a', { outcome: 'fail' }))).toBe('decided');
    expect(saveState(target('a', { outcome: 'hit' }))).toBe('decided');
  });

  it('counts the waiting and the GM\'s calls apart on the head', () => {
    const head = eventHead(GM_COPY);
    expect(head.waiting).toBe(1);
    expect(head.gmCalls).toBe(1);
    const rows = combatEventRows(GM_COPY).rows;
    expect(rows.map((r) => [r.key, r.state, r.outcome])).toEqual([
      ['orc', 'decided', 'fail'], ['pc', 'decided', 'success'], ['gob', 'gmCall', null], ['ghoul', 'waiting', null],
    ]);
  });
});

describe('a masked target', () => {
  it('is named by the placeholder, with no token id, and keyed by its place', () => {
    const e = event('m', { kind: 'attack', against: { kind: 'ac' }, stage: 'resolved', targets: [masked({ outcome: 'hit', critical: true }), masked({ outcome: 'miss' })] });
    const { rows } = combatEventRows(e);
    expect(rows.map((r) => r.creature)).toEqual([
      { name: UNKNOWN_CREATURE, realName: null, tokenId: null, masked: true },
      { name: UNKNOWN_CREATURE, realName: null, tokenId: null, masked: true },
    ]);
    expect(rows.map((r) => r.key)).toEqual(['masked:0', 'masked:1']);
    expect(rows[0]).toMatchObject({ state: 'decided', outcome: 'hit', critical: true, ac: null, damage: null, roll: null });
  });

  it('waits when it says `pending`, and is the GM\'s call with `outcome: null`, with no token id either way', () => {
    const e = event('m', { targets: [masked({ pending: true }), masked({ outcome: null })] });
    const { head, rows } = combatEventRows(e, { viewerIsGm: true });
    expect(rows.map((r) => [r.key, r.state, r.outcome, r.creature.tokenId])).toEqual([['masked:0', 'waiting', null, null], ['masked:1', 'gmCall', null, null]]);
    expect(head).toMatchObject({ waiting: 1, gmCalls: 1 });
  });

  it('never crashes on a creature with neither token id nor name, and says nothing happened only for a creature it may know', () => {
    const odd = { creature: { masked: true } as unknown as CombatTargetSent['creature'] };
    expect(rowCreature(odd.creature)).toEqual({ name: UNKNOWN_CREATURE, realName: null, tokenId: null, masked: true });
    const row = targetRow(event('x', { stage: 'applied' }), odd, 0, { viewerIsGm: true });
    expect(row.noEffect).toBe(false);
  });

  it('names a masked actor and a masked reactor by the placeholder too', () => {
    const e = event('x', { actor: { masked: true, name: UNKNOWN_CREATURE }, reactions: [{ name: 'Counterspell', by: { masked: true, name: UNKNOWN_CREATURE } as never, cancels: true }] });
    const head = eventHead(e);
    expect(head.actor).toEqual({ name: UNKNOWN_CREATURE, realName: null, tokenId: null, masked: true });
    expect(head.cancelledBy).toEqual({ name: 'Counterspell', by: { name: UNKNOWN_CREATURE, realName: null, tokenId: null, masked: true } });
  });

  it('draws the row of a masked actor\'s cast as it is sent: a save, with no spell, group or source of the half', () => {
    const { spell: _spell, ...sent } = event('x', { kind: 'save', groupId: null, onSuccess: { damage: 'none' }, against: { kind: 'dc', ability: 'dex' }, stage: 'resolved', actor: { masked: true, name: UNKNOWN_CREATURE }, targets: [target('pc', { outcome: 'fail' })] });
    expect(eventHead(sent)).toMatchObject({ kind: 'save', spell: null, against: { kind: 'dc', ability: 'dex' }, actor: { masked: true } });
    expect(targetRow(sent, sent.targets[0], 0, { viewerIsGm: false })).toMatchObject({ key: 'pc', outcome: 'fail' });
  });
});

describe('the GM\'s copy and a player\'s', () => {
  it('heads the GM\'s with the DC, the level and the rolled damage', () => {
    expect(eventHead(GM_COPY)).toMatchObject({
      eventId: 'fb', kind: 'cast', stage: 'applied', spell: { name: 'Fireball', slotLevel: 3, level: '3rd level' },
      against: { kind: 'dc', dc: 15, ability: 'dex', abilities: ['dex'] }, damage: { rollId: 'r-dmg', total: 28 }, notApplied: false,
      actor: { name: 'Aldra', tokenId: 'wizard', masked: false },
    });
  });

  it('heads a spell sent without its slot level with its name alone: no level is guessed, not even a cantrip\'s', () => {
    expect(eventHead(event('fb', { spell: { id: null, name: 'Fireball' } })).spell).toMatchObject({ name: 'Fireball', slotLevel: null, level: '' });
    expect(eventHead(event('fb', { spell: { id: null, name: 'Fire Bolt', slotLevel: null } })).spell?.level).not.toBe('');
  });

  it('heads a player\'s with no DC where it was withheld, the ability still', () => {
    const withheld = event('fb', { against: { kind: 'dc', ability: 'wis', abilities: ['wis', 'cha'] } });
    expect(eventHead(withheld).against).toEqual({ kind: 'dc', dc: null, ability: 'wis', abilities: ['wis', 'cha'] });
  });

  it('gives the GM the real name, the save rolls and every amount with its marks', () => {
    const rows = combatEventRows(GM_COPY, { viewerIsGm: true }).rows;
    expect(rows[0].creature).toEqual({ name: 'Orc', realName: 'Grakh the Cruel', tokenId: 'orc', masked: false });
    expect(rows[0].roll).toEqual({ rollId: 'r-orc', total: 7, face: 6 });
    expect(rows[0].damage).toEqual({ amount: 28, applied: true, marks: [], rolled: 28, changed: false });
    expect(rows[1].damage).toEqual({ amount: 7, applied: true, marks: ['half', 'resistance'], rolled: 28, changed: true });
    expect(rows[1].ability).toBe('dex');
  });

  it('gives a player only what they were sent: no NPC roll, no NPC amount, no real name, no hidden target', () => {
    const rows = combatEventRows(PLAYER_COPY).rows;
    expect(rows.map((r) => r.key)).toEqual(['orc', 'pc', 'gob']);
    expect(rows[0].creature.realName).toBeNull();
    expect(rows[0].roll).toBeNull();
    expect(rows[0].damage).toEqual({ amount: null, applied: true, marks: [], rolled: 28, changed: false });
    expect(rows[1].roll).toEqual({ rollId: 'r-pc', total: 18, face: 15 });
    expect(rows[1].damage?.amount).toBe(7);
    expect(rows[2].state).toBe('gmCall');
  });

  it('says "no effect" only in the GM\'s log of a settled event, never on a waiting target or the GM\'s call', () => {
    const settled = event('s', { stage: 'resolved', targets: [target('a', { outcome: 'success', roll: { rollId: null, total: 20, face: 18 } }), target('b', { pending: true }), target('c', { outcome: null })] });
    expect(combatEventRows(settled, { viewerIsGm: true }).rows.map((r) => r.noEffect)).toEqual([true, false, false]);
    expect(combatEventRows(settled).rows.map((r) => r.noEffect)).toEqual([false, false, false]);
    expect(combatEventRows({ ...settled, stage: 'applied' }, { viewerIsGm: true }).rows[0].noEffect).toBe(true);
    expect(combatEventRows({ ...settled, stage: 'rolled' }, { viewerIsGm: true }).rows[0].noEffect).toBe(false);
  });

  it('says no "no effect" while a reaction window is open (`awaitingReaction`): the result may still change', () => {
    const open = event('s', { kind: 'attack', against: { kind: 'ac' }, stage: 'awaitingReaction', targets: [target('a', { outcome: 'miss' })] });
    expect(combatEventRows(open, { viewerIsGm: true }).rows[0].noEffect).toBe(false);
    expect(combatEventRows({ ...open, stage: 'resolved' }, { viewerIsGm: true }).rows[0].noEffect).toBe(true);
  });

  it('never says "no effect" on a hit whose damage the GM rolls by hand, nor on a failed save with nothing put on', () => {
    // An attack with no damage request: the event carries the hit alone, the damage comes as its own roll.
    const byHand = event('a', { kind: 'attack', against: { kind: 'ac' }, stage: 'applied', spell: undefined, roll: { rollId: 'r-hit', total: 19, face: 14 }, targets: [target('orc', { outcome: 'hit' }), target('gob', { outcome: 'miss' })] });
    expect(combatEventRows(byHand, { viewerIsGm: true }).rows.map((r) => r.noEffect)).toEqual([false, true]);
    const failed = event('f', { stage: 'applied', targets: [target('orc', { outcome: 'fail', roll: { rollId: null, total: 4, face: 3 } })] });
    expect(combatEventRows(failed, { viewerIsGm: true }).rows[0].noEffect).toBe(false);
  });

  it('keeps every roll id for the wiring to reach the dice.rolled entry (the bonus is not total - face under Bless)', () => {
    const attack = event('a', { kind: 'attack', against: { kind: 'ac' }, roll: { rollId: 'r-hit', total: 19, face: 14 }, damage: { rollId: 'r-dmg', parts: [], total: 9 } });
    expect(eventHead(attack).roll).toEqual({ rollId: 'r-hit', total: 19, face: 14 });
    expect(eventHead(attack).damage).toEqual({ rollId: 'r-dmg', total: 9, parts: [] });
  });

  it('takes the target\'s own pick, else the event\'s ability, but null where the event offers a choice and the pick is not sent', () => {
    const choice = event('c', { against: { kind: 'dc', dc: 15, ability: 'str', abilities: ['str', 'dex'] } });
    expect(targetRow(choice, target('a', { outcome: 'success', ability: 'dex' }), 0).ability).toBe('dex');
    expect(targetRow(choice, target('b', { outcome: 'success' }), 1).ability).toBeNull();
    expect(targetRow(choice, target('c', { pending: true }), 2).ability).toBeNull();
    const plain = event('p', { against: { kind: 'dc', ability: 'wis' } });
    expect(targetRow(plain, target('a', { outcome: 'fail' }), 0).ability).toBe('wis');
    expect(targetRow(event('x', { against: { kind: 'dc', ability: 'wis', abilities: ['wis'] } }), target('a'), 0).ability).toBe('wis');
    expect(targetRow(event('x', { kind: 'attack', against: { kind: 'ac' } }), target('a', { outcome: 'hit' }), 0).ability).toBeNull();
  });

  it('names the weapon an attack is made with on the head, and none for an event stored before events named one', () => {
    const swing = event('w', { kind: 'attack', against: { kind: 'ac' }, weapon: { name: 'Longsword' } });
    expect(eventHead(swing).weapon).toEqual({ name: 'Longsword' });
    expect(eventHead(event('o', { kind: 'attack', against: { kind: 'ac' } })).weapon).toBeNull();
  });

  it('says once on the head that a resolved event is not applied yet', () => {
    expect(eventHead(event('r', { stage: 'resolved' })).notApplied).toBe(true);
    expect(eventHead(event('r', { stage: 'rolled' })).notApplied).toBe(false);
  });

  it('marks a resistance and a vulnerability that met (`both`) as both, each mark once, and drops consequence kinds it does not know', () => {
    const t = target('a', {
      outcome: 'fail',
      damage: { amount: 10, applied: true, defenses: ['both', 'resistance'] },
      consequences: [{ kind: 'condition', condition: 'prone', status: 'applied' }, { kind: 'levitated', status: 'applied' } as never],
    });
    const row = targetRow(event('x', { damage: { rollId: null, parts: [], total: 10 } }), t, 0);
    expect(row.damage?.marks).toEqual(['resistance', 'vulnerability']);
    expect(row.damage?.changed).toBe(false);
    expect(row.consequences.map((c) => c.kind)).toEqual(['condition']);
  });
});

describe('an event with no targets, and a secret one', () => {
  it('is a head alone with nothing waiting', () => {
    const { head, rows } = combatEventRows(event('empty', { targets: [] }));
    expect(rows).toEqual([]);
    expect(head).toMatchObject({ waiting: 0, gmCalls: 0, eventId: 'empty' });
    expect(combatColumns([event('empty', { targets: [] })])).toEqual({ totals: [], digits: 2, damage: 'none', amountDigits: 1, maxMarks: 0, conditions: [] });
  });

  it('is absent from a player\'s events (the server does not send it): no entry, its rolls stay ordinary if any came', () => {
    const secret = { ...GM_COPY, id: 'sec', secret: true };
    const gmList = mergeEventRolls({ rolls: [roll('r-s', '2026-12-19T10:00:01.000Z', { combatEventId: 'sec', secret: true })], order: 'oldestFirst', events: { sec: secret }, rendered: ['sec'] });
    expect(gmList.map((i) => i.kind)).toEqual(['event']);
    // The player's store lacks it: even asked to render 'sec', there is nothing to render.
    const playerList = mergeEventRolls({ rolls: [roll('own', '2026-12-19T10:00:02.000Z')], order: 'oldestFirst', events: {}, rendered: ['sec'] });
    expect(playerList.map((i) => i.key)).toEqual(['own']);
    expect(playerList.some((i) => i.kind === 'event')).toBe(false);
  });
});

describe('the columns (from the copy as sent)', () => {
  it('counts the GM\'s totals and the changed damage column', () => {
    expect(combatColumns([GM_COPY])).toEqual({ totals: ['28', '7', '18'], digits: 2, damage: 'changed', amountDigits: 2, maxMarks: 2, conditions: [] });
  });

  it('never widens a player\'s columns by a total or amount they were not sent', () => {
    // A three-digit NPC save total and amount exist only in the GM's copy.
    const gm = event('big', {
      stage: 'applied', damage: { rollId: null, parts: [], total: 12 },
      targets: [{ creature: creature('boss'), roll: { rollId: null, total: 105, face: 20 }, outcome: 'success', damage: { amount: 120, applied: true, defenses: ['vulnerability'] } }],
    });
    const player = event('big', { stage: 'applied', damage: { rollId: null, parts: [], total: 12 }, targets: [{ creature: creature('boss'), outcome: 'success', damage: { applied: true } }] });
    expect(combatColumns([gm])).toMatchObject({ digits: 3, damage: 'changed', amountDigits: 3 });
    expect(combatColumns([player])).toEqual({ totals: ['12'], digits: 2, damage: 'none', amountDigits: 1, maxMarks: 0, conditions: [] });
  });

  it('counts the totals of the list\'s other entries, whose figures stand in the same column', () => {
    expect(combatColumns([GM_COPY], ['150'])).toMatchObject({ totals: ['150', '28', '7', '18'], digits: 3 });
  });

  it('sizes an amount column without marks as "amount", and takes the widest over a list', () => {
    const plain = event('p', { stage: 'applied', damage: { rollId: null, parts: [], total: 9 }, targets: [target('a', { outcome: 'fail', damage: { amount: 9, applied: true } })] });
    expect(combatColumns([plain]).damage).toBe('amount');
    expect(combatColumns([plain, GM_COPY]).damage).toBe('changed');
    expect(combatColumns([event('a', { roll: { rollId: null, total: 1234, face: 20 } }), plain]).digits).toBe(4);
  });

  it('counts the most marks under one amount: up to four (half and all three defenses, of different types)', () => {
    const three = event('t', { stage: 'applied', damage: { rollId: null, parts: [], total: 30 }, targets: [target('a', { outcome: 'success', damage: { amount: 7, applied: true, half: true, defenses: ['both'] } })] });
    expect(combatColumns([three]).maxMarks).toBe(3);
    expect(combatColumns([three]).amountDigits).toBe(1);
    const four = event('f', { stage: 'applied', damage: { rollId: null, parts: [], total: 30 }, targets: [target('a', { outcome: 'success', damage: { amount: 4, applied: true, half: true, defenses: ['immunity', 'both'] } })] });
    expect(combatColumns([four]).maxMarks).toBe(4);
  });

  it('lists each condition sent once, and none withheld from the viewer', () => {
    const cond = (condition: 'paralyzed' | 'prone') => ({ kind: 'condition' as const, condition, status: 'applied' as const });
    const gm = event('h', { targets: [target('a', { outcome: 'fail', consequences: [cond('paralyzed')] }), target('b', { outcome: 'fail', consequences: [cond('paralyzed'), cond('prone')] })] });
    expect(combatColumns([gm]).conditions).toEqual(['paralyzed', 'prone']);
    // The player was not sent b's (a hidden or proposed consequence): it never widens their word box.
    const player = event('h', { targets: [target('a', { outcome: 'fail', consequences: [cond('paralyzed')] }), target('b', { outcome: 'fail', consequences: [] })] });
    expect(combatColumns([player]).conditions).toEqual(['paralyzed']);
  });
});

describe('the dice log\'s double rolls', () => {
  const rolls = [
    roll('own-1', '2026-12-19T09:59:00.000Z'),
    roll('r-dmg', '2026-12-19T10:00:00.500Z', { combatEventId: 'fb' }),
    roll('own-2', '2026-12-19T10:00:01.000Z'),
    roll('r-pc', '2026-12-19T10:00:02.000Z', { combatEventId: 'fb' }),
    // No `combatEventId` (an older client's copy) but its id is one of the event's rolls.
    roll('r-orc', '2026-12-19T10:00:03.000Z'),
    // Names an event the viewer is not shown: stays an ordinary roll.
    roll('r-gone', '2026-12-19T10:00:04.000Z', { combatEventId: 'not-here' }),
  ];

  it('lists every roll id an event names', () => {
    expect(eventRollIds(GM_COPY).sort()).toEqual(['r-dmg', 'r-orc', 'r-pc']);
  });

  const keys = <R,>(items: Array<MergedLogItem<R>>) => items.map((i) => i.key);
  const newest = [...rolls].reverse();

  it('merges the rendered event\'s rolls into one entry where its first stood, each roll once, in both orders', () => {
    const items = mergeEventRolls({ rolls, order: 'oldestFirst', events: { fb: GM_COPY }, rendered: ['fb'] });
    expect(keys(items)).toEqual(['own-1', 'event:fb', 'own-2', 'r-gone']);
    const entry = items[1];
    expect(entry.kind === 'event' && entry.rolls.map((r) => r.id)).toEqual(['r-dmg', 'r-pc', 'r-orc']);
    const shown = items.flatMap((i) => (i.kind === 'roll' ? [i.roll.id] : i.rolls.map((r) => r.id)));
    expect(new Set(shown).size).toBe(shown.length);
    expect(shown.sort()).toEqual(rolls.map((r) => r.id).sort());
    // The Dice tab's newest-first list: the same entries, the other way round; the event's own rolls still oldest first.
    const down = mergeEventRolls({ rolls: newest, order: 'newestFirst', events: { fb: GM_COPY }, rendered: ['fb'] });
    expect(keys(down)).toEqual(['r-gone', 'own-2', 'event:fb', 'own-1']);
    expect(down[2].kind === 'event' && down[2].rolls.map((r) => r.id)).toEqual(['r-dmg', 'r-pc', 'r-orc']);
  });

  it('takes in only the rolls of the events rendered, not every event kept', () => {
    const items = mergeEventRolls({ rolls, order: 'oldestFirst', events: { fb: GM_COPY }, rendered: [] });
    expect(keys(items)).toEqual(rolls.map((r) => r.id));
    expect(items.every((i) => i.kind === 'roll')).toBe(true);
    // A rendered id the record does not hold renders nothing.
    expect(keys(mergeEventRolls({ rolls: [], order: 'oldestFirst', events: {}, rendered: ['gone'] }))).toEqual([]);
  });

  it('keeps a roll whose event is not in the store as an ordinary roll, also where that event is asked for', () => {
    const own = roll('r-x', '2026-12-19T10:00:00.000Z', { combatEventId: 'gone' });
    for (const order of ['oldestFirst', 'newestFirst'] as const) {
      expect(mergeEventRolls({ rolls: [own], order, events: {}, rendered: ['gone'] })).toEqual([{ kind: 'roll', key: 'r-x', roll: own }]);
    }
  });

  it('orders events and rolls of one moment the same way each time: the roll first, then the events by id', () => {
    const at = '2026-12-19T10:00:00.000Z';
    const [a, b] = [event('a', { createdAt: at }), event('b', { createdAt: at })];
    for (const [events, rendered] of [[{ a, b }, ['a', 'b']], [{ b, a }, ['b', 'a']]] as const) {
      expect(keys(mergeEventRolls({ rolls: [roll('R', at)], order: 'oldestFirst', events, rendered }))).toEqual(['R', 'event:a', 'event:b']);
      expect(keys(mergeEventRolls({ rolls: [roll('R', at)], order: 'newestFirst', events, rendered }))).toEqual(['event:b', 'event:a', 'R']);
    }
  });

  it('logs the events a log can draw, less those it dropped the rolls of', () => {
    const early = event('early', { createdAt: '2026-12-19T09:00:00.000Z' });
    const events = { early, fb: GM_COPY, dmg: event('dmg', { kind: 'damage' }) };
    expect(loggedEvents(events, rolls)).toEqual(['early', 'fb']);
    // A full log's oldest roll is later than it: it scrolled out with its rolls.
    expect(loggedEvents(events, rolls, { full: true })).toEqual(['fb']);
    // The DM cleared the dice: gone with them, back once a roll of it comes after.
    const cleared = new Set(['early', 'fb']);
    expect(loggedEvents(events, [], { cleared })).toEqual([]);
    expect(loggedEvents(events, [roll('late', '2026-12-19T10:05:00.000Z', { combatEventId: 'fb' })], { cleared })).toEqual(['fb']);
  });

  it('logs healing, an effect and a cast only told, with or without a roll, the healing\'s roll in its entry', () => {
    const plain = { against: null, stage: 'applied' as const, createdAt: '2026-12-19T10:01:00.000Z' };
    const heal = event('heal', { ...plain, kind: 'heal', spell: undefined, heal: { rollId: 'r-heal', total: 12 }, targets: [target('pc', { heal: { amount: 9, applied: true } }), target('ghoul', { heal: { amount: 12, applied: false, withheld: 'undead' } })] });
    const events = { heal, bless: event('bless', { ...plain, kind: 'effect' }), step: event('step', { ...plain, kind: 'cast' }) };
    expect(loggedEvents(events, [])).toEqual(['heal', 'bless', 'step']);
    expect(eventRollIds(heal)).toEqual(['r-heal']);
    const { head, rows } = combatEventRows(heal, { viewerIsGm: true });
    expect(head.heal).toEqual({ rollId: 'r-heal', total: 12 });
    expect(rows.map((r) => [r.state, r.outcome, r.noEffect, r.heal?.withheld])).toEqual([['none', null, false, undefined], ['none', null, false, 'undead']]);
    expect([heal, events.bless, GM_COPY].map(eventWord)).toEqual(['Healing', 'Effect', 'Saving throw']);
  });

  it('places a rendered event none of whose rolls is in the list by its time, in both orders', () => {
    const effect = event('eff', { kind: 'effect', createdAt: '2026-12-19T10:00:00.700Z' });
    const late = event('late', { createdAt: '2026-12-19T11:00:00.000Z' });
    const early = event('early', { createdAt: '2026-12-19T09:00:00.000Z' });
    const events = { late, fb: GM_COPY, eff: effect, early };
    const rendered = ['late', 'fb', 'eff', 'early'];
    const up = mergeEventRolls({ rolls, order: 'oldestFirst', events, rendered });
    expect(keys(up)).toEqual(['event:early', 'own-1', 'event:fb', 'event:eff', 'own-2', 'r-gone', 'event:late']);
    const down = mergeEventRolls({ rolls: newest, order: 'newestFirst', events, rendered });
    expect(keys(down)).toEqual([...keys(up)].reverse());
    expect(keys(mergeEventRolls({ rolls: [], order: 'oldestFirst', events, rendered: ['late', 'early'] }))).toEqual(['event:early', 'event:late']);
    expect(keys(mergeEventRolls({ rolls: [], order: 'newestFirst', events, rendered: ['late', 'early'] }))).toEqual(['event:late', 'event:early']);
  });

  it('puts an event between the rolls it was made between in a newest-first list ([R3, E, R1], not [E, R3, R1])', () => {
    const r1 = roll('R1', '2026-12-19T10:00:00.000Z');
    const r3 = roll('R3', '2026-12-19T10:00:03.000Z');
    const e = event('E', { kind: 'effect', createdAt: '2026-12-19T10:00:02.000Z' });
    expect(keys(mergeEventRolls({ rolls: [r3, r1], order: 'newestFirst', events: { E: e }, rendered: ['E'] }))).toEqual(['R3', 'event:E', 'R1']);
    expect(keys(mergeEventRolls({ rolls: [r1, r3], order: 'oldestFirst', events: { E: e }, rendered: ['E'] }))).toEqual(['R1', 'event:E', 'R3']);
  });

  it('keys a roll with no id (a paused session\'s local roll) by its place in the list as given', () => {
    const items = mergeEventRolls({ rolls: [roll(undefined, '2026-12-19T10:00:00.000Z')], order: 'oldestFirst', events: {}, rendered: [] });
    expect(items).toHaveLength(1);
    expect(items[0].key).toBe('roll:0:2026-12-19T10:00:00.000Z');
    const two = mergeEventRolls({ rolls: [roll(undefined, '2026-12-19T10:00:05.000Z'), roll(undefined, '2026-12-19T10:00:00.000Z')], order: 'newestFirst', events: {}, rendered: [] });
    expect(keys(two)).toEqual(['roll:0:2026-12-19T10:00:05.000Z', 'roll:1:2026-12-19T10:00:00.000Z']);
  });
});

describe('the head\'s dice', () => {
  const part = (expression: string, type: DamageRollPart['type']): DamageRollPart => ({ expression, type });
  /** Dice that show these values in turn (all of `sides`). */
  const showing = (sides: number, values: number[]) => { let i = 0; return () => (values[i++] - 0.5) / sides; };
  /** A damage roll as the server stores and sends it for an event (`combatEventId`), made by the real parser. */
  const damageRoll = (id: string, parts: DamageRollPart[], random: () => number, more: Partial<DiceRolledEvent> = {}): DiceRolledEvent => {
    const expression = parts.map((p) => p.expression).join('+');
    const breakdown = withDamageParts(rollDice(expression, random), parts);
    return roll(id, '2026-12-19T10:00:01.000Z', { expression, result: breakdown.total, kind: 'damage', breakdown, combatEventId: 'fb', ...more });
  };

  it('reads one type\'s faces off the event\'s damage roll, its sum beside them, no fold', () => {
    const r = damageRoll('r-dmg', [part('8d6', 'fire')], showing(6, [6, 2, 5, 3, 4, 4, 1, 3]));
    const e = event('fb', { damage: { rollId: 'r-dmg', parts: [{ amount: 28, type: 'fire' }], total: 28 } });
    expect(eventDamageDice(e, [roll('other', '2026-12-19T10:00:00.000Z'), r])).toEqual({
      lines: [{ type: 'fire', expression: '8d6', faces: [6, 2, 5, 3, 4, 4, 1, 3], sum: 28 }], count: 8, folded: false, foldFace: 6, sums: [],
      formula: '8d6', types: ['fire'], flat: false,
    });
  });

  it('gives a giant roll of two types a DieRow per type, folded past FOLD_AT, with the sums per type for the right column', () => {
    const faces = Array.from({ length: 40 }, (_, i) => (i % 6) + 1);
    const r = damageRoll('r-big', [part('20d6', 'fire'), part('20d6', 'bludgeoning')], showing(6, faces));
    const fire = faces.slice(0, 20).reduce((a, b) => a + b, 0);
    const blunt = faces.slice(20).reduce((a, b) => a + b, 0);
    const parts = [{ amount: fire, type: 'fire' as const }, { amount: blunt, type: 'bludgeoning' as const }];
    const e = event('fb', { spell: { id: null, name: 'Meteor Swarm', slotLevel: 9 }, damage: { rollId: 'r-big', parts, total: fire + blunt } });
    const dice = eventDamageDice(e, [r]);
    expect(dice?.count).toBe(40);
    expect(dice?.count).toBeGreaterThan(FOLD_AT);
    expect(dice?.folded).toBe(true);
    expect(dice?.foldFace).toBe(6);
    expect(dice?.lines.map((l) => [l.type, l.expression, l.faces.length, l.sum])).toEqual([['fire', '20d6', 20, fire], ['bludgeoning', '20d6', 20, blunt]]);
    expect(dice?.sums).toEqual(parts);
  });

  it('finds the roll by the event when the event names no roll id, and folds mixed dice with no single symbol', () => {
    const faces = [...Array.from({ length: 10 }, () => 3), ...Array.from({ length: 4 }, () => 5)];
    let i = 0;
    const random = () => { const v = faces[i]; const sides = i < 10 ? 6 : 8; i++; return (v - 0.5) / sides; };
    const r = damageRoll('r-x', [part('10d6+4d8', 'force')], random);
    const e = event('fb', { damage: { rollId: null, parts: [{ amount: 50, type: 'force' }], total: 50 } });
    const dice = eventDamageDice(e, [roll('save', '2026-12-19T10:00:00.000Z', { combatEventId: 'fb', kind: 'save' }), r]);
    expect(dice?.lines).toEqual([{ type: 'force', expression: '10d6+4d8', faces, sum: 50 }]);
    expect(dice).toMatchObject({ count: 14, folded: true, foldFace: null, sums: [] });
  });

  it('gives a weapon\'s formula whole, its flat bonus and a rider\'s type with it', () => {
    const r = damageRoll('r-w', [part('1d8+3', 'slashing'), part('1d6', 'radiant')], showing(6, [4, 2]));
    const e = event('fb', { kind: 'attack', damage: { rollId: 'r-w', parts: [{ amount: 8, type: 'slashing' }, { amount: 2, type: 'radiant' }], total: 10 } });
    expect(eventDamageDice(e, [r])).toMatchObject({ formula: '1d8 + 1d6 + 3', types: ['slashing', 'radiant'], flat: true });
  });

  it('is null with no damage rolled, or its roll not in the list (the head shows its total alone)', () => {
    expect(eventDamageDice(event('fb'), [])).toBeNull();
    expect(eventDamageDice(event('fb', { damage: { rollId: 'r-dmg', parts: [], total: 28 } }), [roll('own', '2026-12-19T10:00:00.000Z')])).toBeNull();
  });
});

describe('the level', () => {
  it('words a slot and a cantrip', () => {
    expect(levelLabel(1)).toBe('1st level');
    expect(levelLabel(9)).toBe('9th level');
    expect(levelLabel(null)).toBe('Cantrip');
  });
});
