/**
 * The new log's model (Mistwarden, 2026-12-22): events and rolls as entries, each as the DM and as a player is sent them. The copies are
 * written by hand after backend/src/services/combatEventView.ts, as pages/dev/eventSample.ts writes its own.
 */

import { sheetBlocks, type SheetLine } from '../sheetLines';
import { lineText } from '@/utils/logLine';
import { castText } from '@/utils/sheetMechanics';
import { describe, expect, it } from 'vitest';
import { sampleEvents, sampleRolls, type SampleViewer } from '@/pages/dev/eventSample';
import type { DiceRolledEvent, Token } from '@/types';
import { mergeEventRolls } from '@/utils/combatEventRows';
import { rollDice } from '@/utils/dice-parser';
import { NOT_CONFIRMED, type CombatEventSent, type CombatTargetSent } from '@/utils/rules/effects/combatEvent';
import { withDamageParts, type DamageRollPart } from '@/utils/rules/effects/damageParts';
import { UNKNOWN_CREATURE } from '@/utils/tokenDisplayName';
import { eventEntry, type LogViewer } from '../eventEntry';
import { logBlocks } from '../logBlocks';
import type { LogBlock, LogGroup, LogRow, LogSaid } from '../model';
import { namedIn, rollEntry, savedRollSymbol } from '../rollEntry';

const token = (id: string) => ({ id }) as Token;
const DM: LogViewer = { isGm: true, lookup: token, controls: () => false };
const PLAYER: LogViewer = { isGm: false, lookup: (id) => (id === 'odo' || id === 'ilse' ? token(id) : undefined), controls: (t) => t.id === 'odo' };
const AT = '2026-12-22T20:14:00.000Z';

const creature = (tokenId: string, name = tokenId, more: { realName?: string } = {}) => ({ tokenId, mapId: 'm', name, ...more });
const masked = { masked: true as const, name: UNKNOWN_CREATURE };
const target = (tokenId: string, more: Partial<CombatTargetSent> = {}): CombatTargetSent => ({ creature: creature(tokenId), ...more });
const event = (more: Partial<CombatEventSent>): CombatEventSent => ({
  id: 'e', kind: 'attack', stage: 'applied', groupId: null, actor: creature('brann', 'Brann'), targets: [], against: { kind: 'ac' },
  round: 2, turn: creature('brann', 'Brann'), secret: false, createdAt: AT, ...more,
});
/** A roll by the real parser, with these dice shown in turn. */
function roll(id: string, expression: string, faces: Array<[number, number]>, more: Partial<DiceRolledEvent> = {}, parts?: DamageRollPart[]): DiceRolledEvent {
  let at = 0;
  const breakdown = withDamageParts(rollDice(expression, () => { const [value, sides] = faces[at++]; return (value - 0.5) / sides; }), parts);
  return { id, userId: 'u', userName: 'Dana', characterName: 'Brann', expression, result: breakdown.total, breakdown, purpose: null, timestamp: AT, ...more };
}
/** Only the DM's entry of what was applied and can still be taken back carries its event, for the menu's Undo. */
it('an entry offers Undo to the DM alone, where there is something to take back and for a day', () => {
  const now = new Date().toISOString();
  const offers = (more: Partial<CombatEventSent>, viewer = DM) => eventEntry('k', event({ createdAt: now, undoable: true, ...more }), [], viewer).undo !== undefined;
  expect(offers({})).toBe(true);
  expect(offers({}, PLAYER)).toBe(false);
  expect(offers({ undoable: undefined })).toBe(false);
  expect(offers({ stage: 'resolved' })).toBe(false);
  expect(offers({ createdAt: new Date(Date.now() - 25 * 3600_000).toISOString() })).toBe(false);
});

const one = (e: CombatEventSent, rolls: DiceRolledEvent[] = [], viewer = DM): LogRow => {
  const entry = eventEntry('k', e, rolls, viewer);
  expect(entry.rows).toHaveLength(1);
  return entry.rows[0];
};
const plain = (r: DiceRolledEvent, damage?: DiceRolledEvent) => rollEntry('k', r, damage).rows[0];

const attackRoll = roll('hit', '2d20kh1+5', [[17, 20], [9, 20]], { kind: 'attack', label: 'Flame Tongue · Unseen', purpose: 'Flame Tongue Attack (Advantage: Unseen)' });
const bladeRoll = roll('dmg', '1d8+3+2d6', [[5, 8], [2, 6], [4, 6]], { kind: 'damage', label: 'Flame Tongue' }, [{ expression: '1d8+3', type: 'slashing' }, { expression: '2d6', type: 'fire' }]);
const damage = { rollId: 'dmg', total: 14, parts: [{ amount: 8, type: 'slashing' as const }, { amount: 6, type: 'fire' as const }] };
const attack = (t: Partial<CombatTargetSent>, more: Partial<CombatEventSent> = {}) =>
  event({ weapon: { name: 'Flame Tongue' }, roll: { rollId: 'hit', total: 22, face: 17, mode: 'advantage' }, damage, targets: [target('bandit', t)], ...more });

describe('an attack', () => {
  const rolls = [attackRoll, bladeRoll];

  it('is one row with its target, its d20, and what was taken of each type', () => {
    const row = one(attack({ ac: 15, outcome: 'hit', damage: { amount: 14, applied: true, defenses: [] } }), rolls);
    expect(row).toMatchObject({
      ring: { kind: 'creature', token: { id: 'bandit' } },
      name: { text: 'bandit' },
      second: [{ kind: 'weapon', name: 'Flame Tongue' }],
      middle: { show: { kind: 'die', die: { faces: 20, value: 17 }, figure: '22' }, caption: { text: 'to hit' }, mode: 'advantage' },
      result: { kind: 'figure', value: 14, of: 'damage', basis: 'taken', types: [{ type: 'slashing', amount: 8 }, { type: 'fire', amount: 6 }] },
      tint: null,
    });
  });

  it('names the effects whose dice the server added, and none the viewer is not told of', () => {
    const roll = { rollId: null, total: 20, face: 15, dice: [{ name: 'Bless', dice: '1d4', total: 3 }, { name: 'Bane', dice: '-1d4', total: -2 }, { dice: '1d4', total: 1 }] };
    const { details } = eventEntry('k', event({ roll, targets: [target('bandit', { outcome: 'hit' })] }), [], PLAYER).rows[0];
    expect(details?.kind === 'attack' && details.toHit?.added.map((a) => a.text)).toEqual(['Bless +3', 'Bane -2']);
  });

  it('says what a roll is made of in place of the sentence that names the same', () => {
    const bless = { label: 'Bless', amount: 0, kind: 'spell' as const, dice: '1d4' };
    const terms = [{ label: 'Strength', amount: 3, kind: 'ability' as const, key: 'strength' }, { label: 'Proficiency', amount: 2, kind: 'proficiency' as const }, bless];
    const more = { roll: { rollId: 'hit', total: 25, face: 17, mode: 'advantage' as const, dice: [{ name: 'Bless', dice: '1d4', total: 3 }, { name: 'Bane', dice: '-1d4', total: -2 }] } };
    const hit = (r: DiceRolledEvent) => { const { details } = one(attack({ outcome: 'hit' }, more), [r, bladeRoll]); return details?.kind === 'attack' ? details.toHit : null; };
    expect(hit({ ...attackRoll, terms })).toMatchObject({ parts: terms, added: [{ text: 'Bane -2' }] });
    expect(hit(attackRoll)?.parts).toBeUndefined();
    expect(hit(attackRoll)?.added.map((a) => a.text)).toEqual(['Bless +3', 'Bane -2']);
  });

  it('opens to a ledger whose dice are the equation, a dropped die marked', () => {
    const row = one(attack({ ac: 15, outcome: 'hit', damage: { amount: 14, applied: true, defenses: [] } }), rolls);
    expect(row.details).toMatchObject({
      kind: 'attack', ac: 15, slot: null,
      toHit: { terms: [{ dice: [{ faces: 20, value: 17 }, { faces: 20, value: 9, state: 'dropped' }], bonus: 5, type: null }], total: 22, mode: 'advantage', reason: 'Unseen' },
      damage: { terms: [{ dice: [{ faces: 8, value: 5 }], bonus: 3, type: 'slashing' }, { dice: [{ value: 2 }, { value: 4 }], bonus: null, type: 'fire' }], total: 14 },
    });
  });

  it('shows Hit, never the rolled sum, where the amount is not sent', () => {
    const row = one(attack({ outcome: 'hit', damage: { applied: true } }), rolls, PLAYER);
    expect(row.result).toEqual({ kind: 'word', word: 'Hit', tone: 'success', caption: null });
    expect(row.details).toMatchObject({ kind: 'attack', ac: null, damage: { total: 14 } });
  });

  it('reads the same while its damage is still to come, whether or not the event says it waits', () => {
    const waiting = attack({ outcome: 'hit' }, { stage: 'rolled', damage: undefined, awaitsDamage: true });
    const { awaitsDamage: _, ...untold } = waiting;
    for (const viewer of [DM, PLAYER]) {
      expect(one(waiting, rolls, viewer).result).toEqual({ kind: 'word', word: 'Hit', tone: 'success', caption: null });
      expect(eventEntry('k', waiting, rolls, viewer)).toEqual(eventEntry('k', untold, rolls, viewer));
    }
  });

  it('takes a type\'s share from the DM\'s parts, and gives a player none where a defense changed the amount', () => {
    const parts = [{ type: 'slashing', from: 8, amount: 4, level: 'resistance', sources: [] }, { type: 'fire', from: 6, amount: 6, level: null, sources: [] }] as NonNullable<CombatTargetSent['damage']>['parts'];
    const gm = one(attack({ outcome: 'hit', damage: { amount: 10, applied: true, defenses: ['resistance'], parts } }), rolls);
    expect(gm.result).toMatchObject({ value: 10, types: [{ type: 'slashing', amount: 4 }, { type: 'fire', amount: 6 }] });
    expect(gm.second).toContainEqual({ kind: 'mark', mark: 'resistance' });
    const player = one(attack({ outcome: 'hit', damage: { amount: 10, applied: true } }), rolls, PLAYER);
    expect(player.result).toMatchObject({ value: 10, types: [{ type: 'slashing', amount: null }, { type: 'fire', amount: null }] });
    expect(player.second).toEqual([{ kind: 'weapon', name: 'Flame Tongue' }]);
  });

  it('is gold on a critical hit and red on a natural 1', () => {
    expect(one(attack({ outcome: 'hit', critical: true }), rolls)).toMatchObject({ tint: 'critical', middle: { show: { die: { state: 'critical' } }, caption: { text: 'Critical' } } });
    const miss = one(attack({ outcome: 'miss', critical: true }, { roll: { rollId: null, total: 6, face: 1 }, damage: undefined }), []);
    expect(miss).toMatchObject({ tint: 'fumble', middle: { show: { die: { value: 1, state: 'fumble' } }, caption: { text: 'Natural 1' } }, result: { word: 'Miss' } });
  });

  it('names what made it critical, marks what only the DM reads, and is no critical where that was not confirmed', () => {
    const gm = one(attack({ outcome: 'hit', critical: true, automatic: [{ result: 'critical', reason: 'Paralyzed', hidden: true }] }), rolls);
    expect(gm.details).toMatchObject({ notes: [{ kind: 'automatic', result: 'critical', reason: 'Paralyzed', dmOnly: true }] });
    const player = one(attack({ outcome: 'hit', critical: true }), rolls, PLAYER);
    expect(player).toMatchObject({ tint: 'critical', details: { notes: [] } });
    const asked = one(attack({ outcome: 'hit', automatic: [{ result: 'critical', reason: NOT_CONFIRMED }] }), rolls);
    expect(asked).toMatchObject({ tint: null, middle: { caption: { text: 'to hit' } }, details: { notes: [{ kind: 'notConfirmed' }] } });
  });

  it('gives the slot the caption, and the ledger where Critical has it', () => {
    const bolt = { weapon: undefined, spell: { id: null, name: 'Guiding Bolt', slotLevel: 1 } };
    expect(one(attack({ outcome: 'hit' }, bolt), rolls).middle?.caption).toEqual({ text: '1st level', tone: 'muted', slot: true });
    expect(one(attack({ outcome: 'hit', critical: true }, bolt), rolls)).toMatchObject({ middle: { caption: { text: 'Critical' } }, details: { slot: '1st level' } });
  });

  it('says nothing of a slot that is not told, nor of a cantrip', () => {
    for (const spell of [{ id: null, name: 'Fire Bolt' }, { id: null, name: 'Fire Bolt', slotLevel: null }]) {
      const row = one(attack({ outcome: 'hit', critical: true }, { weapon: undefined, spell }), rolls, PLAYER);
      expect(row.details).toMatchObject({ slot: null });
      expect(JSON.stringify(row)).not.toMatch(/level|Cantrip/);
    }
  });

  it('stands without its dice where the rolls are not in the log', () => {
    const row = one(attack({ outcome: 'miss' }, { damage: undefined }), []);
    expect(row.middle?.show).toMatchObject({ kind: 'die', die: { value: 17 }, figure: '22' });
    expect(row.details).toMatchObject({ toHit: { terms: [], total: 22, expression: null, mode: 'advantage' }, damage: null });
  });

  it('that misses says Miss and nothing under it, to the DM as well', () => {
    const miss = attack({ ac: 25, outcome: 'miss' }, { damage: undefined });
    for (const viewer of [DM, PLAYER]) expect(one(miss, rolls, viewer).result).toEqual({ kind: 'word', word: 'Miss', tone: 'danger', caption: null });
  });

  it('says so where the DM decides', () => {
    expect(one(attack({ ac: null, outcome: null, damage: { amount: 14, applied: false, defenses: [] } }), rolls).result).toMatchObject({ word: "DM's call" });
  });
});

describe('what became of the damage', () => {
  const tookOf = (t: Partial<CombatTargetSent>, viewer = DM, more: Partial<CombatEventSent> = {}) => {
    const { details } = one(attack({ outcome: 'hit', ...t }, more), [], viewer);
    return details?.notes.filter((n) => n.kind === 'took');
  };

  it('is told where it changed on its way, with what changed it', () => {
    const fire = { damage: { rollId: null, total: 28, parts: [{ amount: 28, type: 'fire' as const }] } };
    expect(tookOf({ damage: { amount: 7, applied: true, half: true, defenses: ['resistance'] } }, DM, fire))
      .toEqual([{ kind: 'took', amount: 7, rolled: 28, marks: ['half', 'resistance'], type: 'fire', down: null }]);
    expect(tookOf({ damage: { amount: 0, applied: true, defenses: ['immunity'] } }, PLAYER, fire))
      .toEqual([{ kind: 'took', amount: 0, rolled: 28, marks: ['immunity'], type: 'fire', down: null }]);
    // Two types took part: neither is named.
    expect(tookOf({ damage: { amount: 9, applied: true } })).toEqual([{ kind: 'took', amount: 9, rolled: 14, marks: [], type: null, down: null }]);
  });

  it('is told where it brought the creature down, and not where the figure says it all', () => {
    const all = { damage: { amount: 14, applied: true } };
    expect(tookOf(all)).toEqual([]);
    expect(tookOf({ ...all, consequences: [{ kind: 'down', status: 'applied' }] })).toMatchObject([{ amount: 14, rolled: 14, down: 'down' }]);
    expect(tookOf({ ...all, consequences: [{ kind: 'killed', status: 'applied' }] })).toMatchObject([{ down: 'killed' }]);
    expect(tookOf({ ...all, consequences: [{ kind: 'down', status: 'proposed' }] })).toEqual([]);
  });

  it('is not told where the amount is not sent or not applied', () => {
    expect(tookOf({ damage: { applied: true, half: true }, consequences: [{ kind: 'down', status: 'applied' }] }, PLAYER)).toEqual([]);
    expect(tookOf({ damage: { amount: 7, applied: false, half: true } })).toEqual([]);
  });
});

describe('what the DM took back', () => {
  it('is marked on the same row, its amount muted, without what it had put on the creature', () => {
    const row = one(attack({ outcome: 'hit', takenBack: true, damage: { amount: 14, applied: true }, consequences: [{ kind: 'down', status: 'applied' }] }), []);
    expect(row).toMatchObject({ states: [], second: [{ kind: 'text', text: 'Taken back' }, { kind: 'weapon' }], result: { kind: 'figure', value: 14, applied: false, takenBack: true } });
    expect(row.details?.notes.filter((n) => n.kind === 'took') ?? []).toEqual([]);
  });
});

describe('names and rings', () => {
  it('gives the DM the creature\'s own name as hidden, a player the sent one', () => {
    const gm = one(event({ targets: [{ creature: creature('gob', UNKNOWN_CREATURE, { realName: 'Skarn' }), outcome: 'miss' }] }));
    expect(gm.name).toEqual({ text: 'Skarn', hidden: true });
    const player = one(event({ targets: [{ creature: creature('gob', UNKNOWN_CREATURE), outcome: 'miss' }] }), [], PLAYER);
    expect(player).toMatchObject({ name: { text: UNKNOWN_CREATURE }, ring: { kind: 'creature', token: null } });
  });

  it('looks nothing up for a masked creature', () => {
    const lookup = () => { throw new Error('looked up'); };
    expect(one(event({ targets: [{ creature: masked, outcome: 'hit' }] }), [], { isGm: false, lookup, controls: () => true })).toMatchObject({ name: { text: UNKNOWN_CREATURE }, ring: { token: null }, result: { word: 'Hit' } });
  });

  it('titles a masked actor\'s event by its kind alone', () => {
    const against = { kind: 'dc', ability: 'wis' } as const;
    expect(one(event({ actor: masked, turn: null, targets: [target('odo', { outcome: 'hit' })] }), [], PLAYER).second).toEqual([{ kind: 'text', text: 'Attack' }]);
    expect(one(event({ kind: 'save', actor: masked, against, targets: [target('odo', { outcome: 'fail' })] }), [], PLAYER).second).toEqual([{ kind: 'save', dc: null, abilities: ['wis'] }]);
    const several = eventEntry('k', event({ kind: 'save', actor: masked, against, targets: [target('odo', { outcome: 'fail' }), target('ilse', { pending: true })] }), [], PLAYER);
    expect(several.head).toMatchObject({ name: { text: 'Saving throw' }, middle: null, result: null, details: null });
    expect(eventEntry('k', event({ kind: 'effect', actor: masked, against: null, targets: [target('odo'), target('ilse')] }), [], PLAYER).head).toMatchObject({ name: { text: 'Effect' }, second: [] });
  });
});

describe('a save', () => {
  const of = (viewer: SampleViewer, id: string) => eventEntry('k', sampleEvents(viewer)[id], sampleRolls(viewer).filter((r) => r.combatEventId === id), viewer === 'gm' ? DM : PLAYER);

  it('has a row for the spell with what was rolled, and one for each target', () => {
    const fire = of('gm', 'ev-fire');
    expect(fire.head).toMatchObject({
      ring: { kind: 'symbol', symbol: { kind: 'spell', name: 'Fireball' }, tone: 'harms' },
      second: [{ kind: 'save', dc: 15, abilities: ['dex'] }],
      middle: { show: { kind: 'term', expression: '8d6' }, caption: { text: '3rd level', slot: true } },
      result: { value: 28, basis: 'rolled', types: [{ type: 'fire', amount: null }] },
      details: { of: 'damage', roll: { total: 28 } },
    });
    expect(fire.rows.map((r) => [r.name.text, r.middle?.caption?.text, r.result?.kind === 'figure' && r.result.value, r.second])).toEqual([
      ['Skarn', 'Fail', 28, []],
      ['Imp', 'Success', 0, [{ kind: 'mark', mark: 'half' }, { kind: 'mark', mark: 'immunity' }]],
      ['Odo', 'Success', 7, [{ kind: 'mark', mark: 'half' }, { kind: 'mark', mark: 'resistance' }]],
    ]);
  });

  it('tells a player an outcome without its die, its DC and its amount', () => {
    const fire = of('onlooker', 'ev-fire');
    expect(fire.head?.second).toEqual([{ kind: 'save', dc: null, abilities: ['dex'] }]);
    expect(fire.rows[0]).toMatchObject({ name: { text: UNKNOWN_CREATURE }, second: [], middle: null, result: { word: 'Fail', caption: null }, details: null });
    expect(fire.rows).toHaveLength(2);
    expect(JSON.stringify(fire)).not.toMatch(/Skarn|Imp/);
  });

  it('waits only where the target waits, and leaves the rest to the DM', () => {
    expect(of('gm', 'ev-hold').rows.map((r) => r.result)).toMatchObject([{ word: 'Waiting' }, { word: "DM's call" }]);
    expect(of('target', 'ev-hold').rows.map((r) => r.result)).toMatchObject([{ word: 'Waiting' }]);
  });

  const hold = (t: Partial<CombatTargetSent>, more: Partial<CombatEventSent> = {}) =>
    event({ kind: 'cast', spell: { id: null, name: 'Hold Person', slotLevel: 2 }, against: { kind: 'dc', dc: 15, ability: 'wis' }, targets: [target('odo', t)], ...more });

  it('without damage on one target stands under the spell\'s own row, so neither row has a third line', () => {
    const entry = eventEntry('k', hold({ roll: { rollId: null, total: 8, face: 6 }, outcome: 'fail', consequences: [{ kind: 'condition', condition: 'paralyzed', status: 'applied' }] }), [], PLAYER);
    expect(entry.head).toMatchObject({ name: { text: 'Hold Person' }, second: [{ kind: 'save', dc: 15, abilities: ['wis'] }], middle: { caption: { text: '2nd level' } }, result: null });
    expect(entry.rows).toMatchObject([{
      ring: { token: { id: 'odo' } },
      second: [],
      states: [{ kind: 'condition', text: 'paralyzed', status: 'set', dmOnly: false }],
      middle: { show: { kind: 'die', figure: '8' }, caption: { text: 'save' } },
      result: { word: 'Fail', tone: 'danger' },
    }]);
  });

  it('names a natural 20 and a natural 1 where the outcome would stand, and tints the row', () => {
    const save = (face: number, more: Partial<CombatTargetSent> = {}) => one(hold({ roll: { rollId: null, total: face + 2, face }, outcome: face === 20 ? 'success' : 'fail', ...more }), [], PLAYER);
    expect(save(20)).toMatchObject({ tint: 'critical', middle: { show: { die: { state: 'critical' } }, caption: { text: 'Natural 20', tone: 'critical' } } });
    expect(save(1)).toMatchObject({ tint: 'fumble', middle: { show: { die: { state: 'fumble' } }, caption: { text: 'Natural 1', tone: 'danger' } } });
    expect(save(6).tint).toBeNull();
    // A natural does not decide a save: where the outcome says otherwise, the outcome's word stands alone.
    for (const [face, outcome, word] of [[20, 'fail', 'Fail'], [1, 'success', 'Success']] as const) {
      const row = save(face, { outcome });
      expect(row).toMatchObject({ tint: null, result: { word } });
      expect(JSON.stringify(row.middle)).not.toMatch(/Natural|critical|fumble/);
    }
    // An automatic failure shows no die, so it has no natural.
    expect(save(20, { outcome: 'fail', automatic: [{ result: 'fail', reason: 'Stunned' }] }).tint).toBeNull();
    const own = plain(roll('r', '1d20+3', [[20, 20]], { kind: 'save', label: 'Constitution', purpose: 'Constitution Save' }));
    expect(own).toMatchObject({ tint: 'critical', middle: { caption: { text: 'Natural 20' } } });
    expect(plain(roll('r', '1d20+3', [[20, 20]], { kind: 'check', label: 'Perception' })).tint).toBeNull();
  });

  it('failed without a roll names the condition where it is told, and says only Fail where it is not', () => {
    const gm = one(hold({ outcome: 'fail', automatic: [{ result: 'fail', reason: 'Stunned', hidden: true }] }));
    expect(gm).toMatchObject({ middle: { show: { kind: 'reason', name: 'Stunned', dmOnly: true } }, result: { word: 'Fail', caption: 'automatic' } });
    const player = one(hold({ outcome: 'fail' }), [], PLAYER);
    expect(player).toMatchObject({ middle: null, result: { word: 'Fail', caption: null }, details: null });
  });

  it('says to the DM alone what was not put on, and that nothing followed', () => {
    const row = one(hold({ outcome: 'fail', consequences: [{ kind: 'condition', condition: 'paralyzed', status: 'proposed' }] }));
    expect(row.states).toEqual([{ kind: 'condition', text: 'paralyzed', status: 'notSet', dmOnly: true }]);
    expect(one(hold({ outcome: 'success' })).result).toMatchObject({ word: 'Success', caption: 'No effect' });
    expect(one(hold({ outcome: 'success' }), [], PLAYER).result).toMatchObject({ word: 'Success', caption: null });
  });

  it('tells the DM alone the options, the cover and what others reacted with, a player their own creature\'s reaction', () => {
    const reactions = [{ name: 'Shield', by: creature('odo') }, { name: 'Parry', by: creature('ilse') }, { name: 'Protection', by: masked }] as CombatTargetSent['reactions'];
    const cast = hold({ outcome: 'success', passedBy: 'Sculpt Spells', disadvantage: 'Heightened Spell', cover: { label: 'Half cover', amount: 2 }, reactions }, { options: ['Heightened Spell'] });
    expect(one(cast).details).toEqual({ kind: 'roll', of: 'save', roll: null, notes: [
      { kind: 'passedBy', text: 'Sculpt Spells' }, { kind: 'disadvantage', text: 'Heightened Spell' }, { kind: 'cover', text: 'Half cover +2' },
      { kind: 'reaction', text: 'Shield' }, { kind: 'reaction', text: 'Parry' }, { kind: 'reaction', text: 'Protection' },
    ] });
    // The casting's own options stand with the spell's row.
    expect(eventEntry('k', cast, [], DM).head?.details).toMatchObject({ notes: [{ kind: 'option', text: 'Heightened Spell' }] });
    expect(one(cast, [], PLAYER).details).toEqual({ kind: 'roll', of: 'save', roll: null, notes: [{ kind: 'reaction', text: 'Shield' }] });
    expect(one(cast, [], { ...PLAYER, controls: () => false }).details).toBeNull();
  });

  it('names the ability chosen, only where it is sent', () => {
    const grease = (t: Partial<CombatTargetSent>) => eventEntry('k', event({ kind: 'save', against: { kind: 'dc', ability: 'str', abilities: ['str', 'dex'] }, targets: [target('odo', t), target('imp', { outcome: 'fail' })] }), [], PLAYER);
    expect(grease({ outcome: 'fail', ability: 'dex' }).rows[0].second).toEqual([{ kind: 'save', dc: null, abilities: ['dex'] }]);
    expect(grease({ outcome: 'fail' }).rows[0].second).toEqual([]);
  });
});

describe('healing, effects, casts', () => {
  const healRoll = roll('heal', '1d4+3', [[4, 4]], { kind: 'heal', label: 'Healing Word' });
  const heal = (t: Partial<CombatTargetSent>, more: Partial<CombatEventSent> = {}) =>
    event({ kind: 'cast', against: null, spell: { id: null, name: 'Healing Word', slotLevel: 1 }, heal: { rollId: 'heal', total: 7 }, targets: [target('brann', t)], ...more });

  it('heals one target in one row', () => {
    expect(one(heal({ heal: { amount: 7, applied: true } }), [healRoll])).toMatchObject({
      second: [{ kind: 'spell', name: 'Healing Word', tone: 'helps' }],
      middle: { show: { kind: 'die', die: { faces: 4, value: 4 }, figure: '+3' }, caption: { text: '1st level', slot: true } },
      result: { value: 7, of: 'heal', basis: 'taken' },
      details: { of: 'heal' },
    });
  });

  it('gives a player no amount that is not sent, not even the one rolled', () => {
    expect(one(heal({ heal: { applied: true } }), [healRoll], PLAYER).result).toBeNull();
  });

  it('tells the DM who was not healed', () => {
    expect(one(heal({ heal: { amount: 0, applied: false, withheld: 'undead' } })).result).toEqual({ kind: 'word', word: 'Not healed', tone: 'muted', caption: 'undead' });
    expect(one(heal({ heal: { amount: 7, applied: false } })).result).toMatchObject({ word: 'Not healed', caption: null });
  });

  it('shows a cast without a target as one row that does not open', () => {
    const step = eventEntry('k', event({ kind: 'cast', against: null, spell: { id: null, name: 'Misty Step', slotLevel: 2 } }), [], PLAYER);
    expect(step.head).toBeNull();
    expect(step.rows).toMatchObject([{ name: { text: 'Misty Step' }, second: [{ kind: 'text', text: 'Cast' }], middle: { show: null, caption: { text: '2nd level' } }, result: null, details: null }]);
  });

  it('says what a told cast came from and was cast with, to everybody, once', () => {
    const cast = event({ kind: 'cast', against: null, spell: { id: null, name: 'Fog Cloud', slotLevel: 1, from: 'Relic', ritual: true }, options: ['Overchannel'] });
    for (const viewer of [PLAYER, DM]) {
      const [row] = eventEntry('k', cast, [], viewer).rows;
      expect(row.second.map((p) => 'text' in p && p.text)).toEqual(['Cast', 'Relic', 'Ritual', 'Overchannel']);
      expect(row.details).toBeNull();
    }
  });

  it('stands a told cast and the damage and healing rolled for it in one entry', () => {
    const cast = event({ kind: 'cast', against: null, spell: { id: null, name: 'Fireball', slotLevel: 3 } });
    const damage = roll('d', '2d6', [[4, 6], [5, 6]], { kind: 'damage', purpose: 'Fireball damage', combatEventId: 'e' }, [{ expression: '2d6', type: 'fire' }]);
    const heal = roll('h', '1d8+3', [[5, 8]], { kind: 'heal', purpose: 'Fireball healing (3rd level)', combatEventId: 'e' });
    const entry = eventEntry('k', cast, [heal, damage], PLAYER);
    expect(entry.dmOnly).toBe(false);
    expect(entry.rows).toMatchObject([
      { name: { text: 'Fireball' }, second: [{ text: 'Cast' }], middle: { caption: { text: '3rd level' } }, result: { value: 9, of: 'damage', types: [{ type: 'fire' }] }, details: { kind: 'roll', of: 'damage', roll: { total: 9 } } },
      { name: { text: 'Fireball' }, second: [{ text: 'Healing' }], result: { value: 8, of: 'heal' }, details: { kind: 'roll', of: 'heal' } },
    ]);
    expect(entry.rows.map((r) => r.key)).toEqual(['k:head', 'k:head:2']);
    // A roll nobody else was sent keeps its mark, the cast being public.
    expect(eventEntry('k', cast, [{ ...damage, secret: true }], DM).dmOnly).toBe(true);
  });

  it('puts a total typed from real dice into its told cast\'s row', () => {
    const cast = event({ kind: 'cast', against: null, spell: { id: null, name: 'Fireball', slotLevel: 3 } });
    const line: SheetLine = { kind: 'line', key: 'l', who: 'Brann', text: `Brann ${lineText('rolls', 'Fireball', 'typed', '8d6 = 27')}`, at: '2026-12-22T20:16:30.000Z', userId: 'u' };
    const entries = sheetBlocks([{ key: 'e', kind: 'event', event: cast, rolls: [] }, line], DM).flatMap((b) => (b.kind === 'group' ? b.entries : []));
    expect(entries).toHaveLength(1);
    expect(entries[0].rows).toMatchObject([{ second: [{ text: 'Cast' }, { text: 'typed' }], middle: { show: { expression: '8d6' }, caption: { text: '3rd level' } }, result: { value: 27 } }]);
  });

  it('gives a typed total to the cast before it, never to one made after', () => {
    const cast = (key: string, at: string) => ({ key, kind: 'event' as const, event: event({ kind: 'cast', against: null, spell: { id: null, name: 'Fireball', slotLevel: 3 }, createdAt: at }), rolls: [] });
    const typedAt = (key: string, total: number, at: string): SheetLine => ({ kind: 'line', key, who: 'Brann', text: `Brann ${lineText('rolls', 'Fireball', 'typed', `8d6 = ${total}`)}`, at, userId: 'u' });
    const all = [cast('first', '2026-12-22T20:00:00.000Z'), typedAt('a', 27, '2026-12-22T20:00:20.000Z'), cast('second', '2026-12-22T20:02:00.000Z'), typedAt('b', 14, '2026-12-22T20:02:20.000Z')];
    const totals = (until: number) => sheetBlocks(all.slice(0, until), DM).flatMap((b) => (b.kind === 'group' ? b.entries : []))
      .map((e) => [e.key, ...e.rows.map((r) => (r.result?.kind === 'figure' ? r.result.value : null))]);
    expect(totals(2)).toEqual([['first', 27]]);
    expect(totals(3)).toEqual([['first', 27], ['second', null]]);
    expect(totals(4)).toEqual([['first', 27], ['second', 14]]);
  });

  it('words a cast\'s second roll by its kind', () => {
    const cast = event({ kind: 'cast', against: null, spell: { id: null, name: 'Fireball', slotLevel: 3 } });
    const damage = (id: string) => roll(id, '2d6', [[4, 6], [5, 6]], { kind: 'damage', purpose: 'Fireball damage', combatEventId: 'e' });
    expect(eventEntry('k', cast, [damage('a'), damage('b')], PLAYER).rows.map((r) => r.second)).toMatchObject([[{ text: 'Cast' }], [{ text: 'Damage' }]]);
  });

  it('puts an effect beside its target', () => {
    const row = one(event({ kind: 'effect', against: null, spell: { id: null, name: 'Bless' }, targets: [target('odo', { consequences: [{ kind: 'effect', name: 'Bless', status: 'applied' }] })] }), [], PLAYER);
    expect(row).toMatchObject({ states: [{ kind: 'effect', text: 'Bless', status: 'set' }], middle: null, result: null });
  });

  it('says what stopped it and what is not applied yet', () => {
    const cancelled = event({ kind: 'cast', stage: 'resolved', against: null, spell: { id: null, name: 'Misty Step' }, reactions: [{ name: 'Counterspell', by: creature('ilse', 'Ilse'), cancels: true }] });
    const named = { kind: 'cancelled', name: 'Counterspell', by: { text: 'Ilse' } };
    expect(eventEntry('k', cancelled, [], DM).status).toEqual(named);
    // A player reads whose it was of their own creature alone; Ilse's token is sent, and not theirs.
    expect(eventEntry('k', cancelled, [], PLAYER).status).toEqual({ kind: 'cancelled', name: null, by: null });
    expect(eventEntry('k', cancelled, [], { ...PLAYER, controls: (t) => t.id === 'ilse' }).status).toEqual(named);
    expect(eventEntry('k', attack({ outcome: 'hit' }, { stage: 'resolved' }), [], DM).status).toEqual({ kind: 'notApplied' });
    expect(eventEntry('k', attack({ outcome: 'hit' }, { stage: 'awaitingReaction' }), [], DM).status).toBeNull();
    expect(eventEntry('k', attack({ outcome: 'hit' }, { stage: 'resolved', unanswered: true }), [], DM).status).toEqual({ kind: 'unanswered' });
  });
});

describe('a plain roll', () => {
  it('shows a check\'s die, what is added and the total', () => {
    expect(plain(roll('r', '1d20+5', [[12, 20]], { kind: 'check', label: 'Perception' }))).toMatchObject({
      ring: { symbol: { kind: 'skill', name: 'Perception' } }, name: { text: 'Perception' }, second: [{ kind: 'text', text: 'Check' }],
      middle: { show: { kind: 'die', die: { value: 12 }, figure: '+5' }, caption: null }, result: { value: 17, of: 'total' }, tint: null,
    });
  });

  it('names a save by its ability, with the DC only where its label carries it', () => {
    const save = (label: string) => plain(roll('r', '1d20+3', [[11, 20]], { kind: 'save', label, purpose: 'Constitution Save (Poison)' }));
    expect(save('Poison · DC 13')).toMatchObject({ ring: { symbol: { kind: 'ability', ability: 'con' } }, name: { text: 'CON save' }, second: [{ kind: 'text', text: 'Poison' }, { kind: 'save', dc: 13 }], result: { value: 14 } });
    expect(save('Poison · the save DC').second).toEqual([{ kind: 'text', text: 'Poison' }]);
    expect(save('Constitution').second).toEqual([]);
  });

  it('says of a total rolled with real dice that it was typed', () => {
    const typed = (kind: DiceRolledEvent['kind'], purpose: string, label = '') => plain(roll('r', '17', [], { kind, label, purpose })).second.slice(-1)[0];
    expect(typed('save', 'Dexterity Save (Fireball) (typed)', 'Fireball · DC 15')).toEqual({ kind: 'text', text: 'typed' });
    expect(typed('initiative', 'Odo Initiative (typed, natural 20)', 'Odo')).toEqual({ kind: 'text', text: 'typed, natural 20' });
    expect(typed('initiative', 'Odo Initiative', 'Odo')).toBeUndefined();
    // An attack at a target: a die the app rolled beside it, or rolled again after it.
    expect(typed('attack', 'Longsword Attack (typed, the app rolled the other d20)', 'Longsword')).toEqual({ kind: 'text', text: 'typed, the app rolled the other d20' });
    expect(typed('attack', 'Longsword Attack (typed) (Lucky: 1 rolled again)', 'Longsword')).toEqual({ kind: 'text', text: 'typed' });
    expect(typed('damage', 'Longsword damage (Critical) (typed)', 'Longsword')).toEqual({ kind: 'text', text: 'typed' });
  });

  it('adds Bless to the bonus and takes Bane off in the equation', () => {
    const row = plain(roll('r', '1d20+1d4-1d6+2', [[10, 20], [3, 4], [5, 6]], { kind: 'check', label: 'Stealth' }));
    expect(row.middle?.show).toMatchObject({ figure: null });
    expect(row.details).toMatchObject({ roll: { terms: [{ dice: [{ value: 10 }, { value: 3 }], bonus: 2 }, { dice: [{ value: 5 }], negative: true, bonus: null }], total: 10 } });
  });

  it('shows two dice, and the formula from three on', () => {
    const free = plain(roll('r', '2d6+3', [[4, 6], [6, 6]]));
    expect(free).toMatchObject({ name: { text: '2d6 + 3', term: true }, second: [{ text: 'Roll' }], middle: { show: { kind: 'dice', dice: [{ value: 4 }, { value: 6 }] } }, result: { value: 13 } });
    expect(plain(roll('r', '3d6', [[1, 6], [2, 6], [3, 6]])).middle?.show).toEqual({ kind: 'term', expression: '3d6' });
  });

  it('gives no equation for a formula that is no plain sum', () => {
    expect(plain(roll('r', '1d6*3', [[4, 6]])).details).toMatchObject({ roll: { terms: [], total: 12 } });
  });

  it('shows what is added without a word under the die', () => {
    const middle = (expression: string, ...faces: Array<[number, number]>) => plain(roll('r', expression, faces)).middle;
    const term = (expression: string) => ({ show: { kind: 'term', expression }, caption: null, mode: null });
    expect(middle('1d6*3', [4, 6])).toEqual(term('1d6*3'));
    expect(middle('1d6/2', [4, 6])).toEqual(term('1d6/2'));
    expect(middle('10-1d4', [3, 4])).toEqual(term('-1d4 + 10'));
    expect(middle('1d8-1d4', [6, 8], [3, 4])).toEqual(term('1d8 - 1d4'));
    expect(middle('1d6+3', [4, 6])).toEqual({ show: { kind: 'die', die: { faces: 6, value: 4 }, figure: '+3' }, caption: null, mode: null });
    expect(middle('1d20-1d4', [12, 20], [3, 4])).toEqual({ show: { kind: 'die', die: { faces: 20, value: 12 }, figure: '-3' }, caption: null, mode: null });
  });

  it('failed by a condition has no dice', () => {
    const row = plain({ ...roll('r', '1d20', [[1, 20]]), expression: '0', result: 0, breakdown: { expression: '0', rolls: [], total: 0, formula: '0' }, kind: 'save', label: 'Strength · Paralyzed', purpose: 'Strength Save (Automatic failure: Paralyzed)' });
    expect(row).toMatchObject({ name: { text: 'STR save' }, second: [], middle: { show: { kind: 'reason', name: 'Paralyzed', dmOnly: false } }, result: { word: 'Fail', caption: 'automatic' }, tint: null });
  });

  it('takes a slot from the label alone', () => {
    const cure = (label: string) => plain(roll('r', '1d8+3', [[6, 8]], { kind: 'heal', label }));
    expect(cure('Cure Wounds (1st level, WIS +3)')).toMatchObject({ ring: { symbol: { kind: 'spell', name: 'Cure Wounds' }, tone: 'helps' }, middle: { caption: { text: '1st level', slot: true } }, details: { roll: { added: [{ text: 'WIS +3' }] } } });
    expect(cure('Cure Wounds').middle?.caption).toBeNull();
  });

  it('never says whether an attack hit, and calls its damage rolled', () => {
    expect(plain(attackRoll)).toMatchObject({ middle: { show: { figure: '22' }, caption: { text: 'to hit' } }, result: null });
    expect(plain(attackRoll, bladeRoll).result).toMatchObject({ value: 14, basis: 'rolled', types: [{ type: 'slashing', amount: 8 }, { type: 'fire', amount: 6 }] });
  });

  it('is marked where the players are not sent it', () => {
    expect(rollEntry('k', { ...attackRoll, secret: true }).dmOnly).toBe(true);
    expect(rollEntry('k', { ...attackRoll, secret: true, toMembers: true }).dmOnly).toBe(false);
    expect(rollEntry('k', attackRoll).dmOnly).toBe(false);
  });
});

describe('the list', () => {
  const items = (list: Array<CombatEventSent | DiceRolledEvent>) => list.map((x) => ('targets' in x ? { kind: 'event' as const, key: x.id, event: x, rolls: [] } : { kind: 'roll' as const, key: x.id!, roll: x }));
  const groups = (blocks: LogBlock[]) => blocks.filter((b): b is LogGroup => b.kind === 'group');
  const hit = (id: string, t: Partial<CombatTargetSent>, more: Partial<CombatEventSent> = {}) => ({ ...attack(t, { damage: { rollId: null, total: 8, parts: [{ amount: 8, type: 'slashing' }] }, ...more }), id });
  const took = (amount: number): Partial<CombatTargetSent> => ({ outcome: 'hit', damage: { amount, applied: true } });

  it('rings a player\'s own roll outside a fight as over their messages', () => {
    const ring = (viewer: LogViewer) => groups(logBlocks(items([roll('p', '1d20', [[9, 20]], { userId: 'u' })]), viewer))[0].head?.ring;
    expect(ring({ ...DM, players: new Set(['u']) })).toMatchObject({ kind: 'creature', token: null, player: true });
    expect(ring({ ...DM, players: new Set(['other']) })).not.toHaveProperty('player');
  });

  it('groups by turn, with a round head and the turn\'s sum, its attacks in one box', () => {
    const blocks = logBlocks(items([hit('a', took(8)), hit('b', took(5)), hit('c', { outcome: 'miss' })]), DM);
    expect(blocks.map((b) => b.kind)).toEqual(['round', 'group']);
    const [turn] = groups(blocks);
    expect(turn.head).toMatchObject({ name: { text: 'Brann' }, ring: { token: { id: 'brann' } }, dmOnly: false, sum: { damage: { total: 13, type: 'slashing' }, heal: null } });
    expect(turn.entries.map((e) => [e.joined, e.who])).toEqual([[false, null], [true, null], [true, null]]);
  });

  it('gives no sum for one amount, nor where one is not told, whatever the reason', () => {
    const sum = (...list: CombatEventSent[]) => groups(logBlocks(items(list), PLAYER))[0].head?.sum;
    expect(sum(hit('a', took(8)))).toBeNull();
    expect(sum(hit('a', took(8)), hit('b', took(5)), hit('c', { outcome: 'hit', damage: { applied: true } }))).toBeNull();
    const open = { outcome: 'hit' } as const;
    expect(sum(hit('a', took(8)), hit('b', took(5)), hit('c', open, { damage: undefined, stage: 'rolled' }))).toBeNull();
    expect(sum(hit('a', took(8)), hit('b', took(5)), hit('c', open, { damage: undefined, stage: 'rolled', awaitsDamage: true }))).toBeNull();
    expect(sum(hit('a', took(8)), hit('b', took(5)), hit('c', { creature: masked, outcome: 'hit' }))).toBeNull();
  });

  it('gives no sum while an amount is only proposed or not decided', () => {
    const sum = (...list: CombatEventSent[]) => groups(logBlocks(items(list), DM))[0].head?.sum;
    const both = { damage: { total: 13, type: 'slashing' }, heal: null };
    const open = { damage: { amount: 4, applied: false, defenses: [] } };
    expect(sum(hit('a', took(8)), hit('b', took(5)))).toEqual(both);
    expect(sum(hit('a', took(8)), hit('b', took(5)), hit('c', { outcome: 'hit', ...open }, { stage: 'resolved' }))).toBeNull();
    expect(sum(hit('a', took(8)), hit('b', took(5)), hit('c', { ac: null, outcome: null, ...open }, { stage: 'resolved' }))).toBeNull();
    expect(sum(hit('a', took(8)), hit('b', took(5)), hit('c', { ac: null, outcome: null }, { stage: 'rolled', damage: undefined }))).toBeNull();
    const stopped = { stage: 'resolved' as const, reactions: [{ name: 'Counterspell', by: creature('ilse'), cancels: true as const }] };
    expect(sum(hit('a', took(8)), hit('b', took(5)), hit('c', { outcome: 'hit', ...open }, stopped))).toEqual(both);
  });

  it('keeps the DM\'s sum over a passed save that took nothing, a player\'s not', () => {
    const burst = (stage: CombatEventSent['stage']) => hit('f', took(8), {
      kind: 'save', stage, against: { kind: 'dc', dc: 15, ability: 'dex' }, onSuccess: { damage: 'half' }, targets: [target('bandit', { ...took(8), outcome: 'fail' }), target('imp', { ...took(4), outcome: 'success' }), target('odo', { outcome: 'success' })],
    });
    const sum = (e: CombatEventSent, viewer: LogViewer) => groups(logBlocks(items([e]), viewer))[0].head?.sum;
    expect(sum(burst('applied'), DM)).toEqual({ damage: { total: 12, type: 'slashing' }, heal: null });
    expect(sum(burst('resolved'), DM)).toBeNull();
    expect(sum(burst('applied'), PLAYER)).toBeNull();
  });

  it('leaves what only the DM reads out of the sum, unless it is all of it', () => {
    const secret = { secret: true };
    const [turn] = groups(logBlocks(items([hit('a', took(8)), hit('b', took(5)), hit('c', took(4), secret)]), DM));
    expect(turn.head).toMatchObject({ dmOnly: false, sum: { damage: { total: 13 } } });
    expect(turn.entries[2]).toMatchObject({ dmOnly: true, joined: false });
    const [hidden] = groups(logBlocks(items([hit('a', took(8), secret), hit('b', took(5), secret)]), DM));
    expect(hidden.head).toMatchObject({ dmOnly: true, sum: { damage: { total: 13 } } });
  });

  it('words a hidden roll as the player\'s own secret, never for the DM', () => {
    const secret = items([roll('s', '1d20', [[9, 20]], { userId: 'u', secret: true })]);
    const [mine] = groups(logBlocks(secret, PLAYER));
    expect([mine.head?.own, mine.entries[0].own]).toEqual([true, true]);
    const [seen] = groups(logBlocks(secret, DM));
    expect([seen.head?.dmOnly, seen.head?.own, seen.entries[0].own]).toEqual([true, undefined, undefined]);
  });

  it('counts a spell\'s own roll not twice, and healing apart', () => {
    const fire = sampleEvents('gm')['ev-fire'];
    const heal = event({ id: 'h', kind: 'heal', against: null, actor: fire.actor, turn: fire.turn, heal: { rollId: null, total: 7 }, targets: [target('odo', { heal: { amount: 7, applied: true } })] });
    expect(groups(logBlocks(items([fire, heal]), DM))[0].head?.sum).toEqual({ damage: { total: 35, type: 'fire' }, heal: 7 });
    expect(groups(logBlocks(items([sampleEvents('onlooker')['ev-fire'], heal]), PLAYER))[0].head?.sum).toBeNull();
  });

  it('names someone else who acts in the turn, and never puts an untold turn under another\'s', () => {
    const [turn] = groups(logBlocks(items([hit('a', took(8)), hit('b', took(5), { actor: creature('odo', 'Odo') })]), DM));
    expect(turn.entries[1]).toMatchObject({ who: { text: 'Odo' }, joined: false });
    const apart = groups(logBlocks(items([hit('a', took(8)), hit('b', took(5), { actor: masked, turn: masked })]), PLAYER));
    expect(apart.map((g) => g.head?.name.text)).toEqual(['Brann', UNKNOWN_CREATURE]);
    expect(apart[1].head?.ring).toEqual({ kind: 'creature', token: null });
  });

  it('puts the damage rolled for an attack in its row, a second one after it', () => {
    const linked = (id: string) => ({ ...bladeRoll, id, attackRollId: 'hit' });
    const [person] = groups(logBlocks(items([attackRoll, linked('d1'), linked('d2')]), DM));
    expect(person.entries.map((e) => [e.key, e.rows[0].result?.kind === 'figure' && e.rows[0].result.value])).toEqual([['hit', 14], ['d2', 14]]);
    expect(groups(logBlocks(items([linked('d1')]), DM))[0].entries).toHaveLength(1);
  });

  it('says "Outside a fight" only in a log that has one, and starts a new head after a while', () => {
    const later = { ...attackRoll, id: 'later', timestamp: '2026-12-22T20:44:00.000Z' };
    expect(logBlocks(items([attackRoll, later]), DM).map((b) => b.kind)).toEqual(['group', 'group']);
    expect(logBlocks(items([attackRoll, hit('a', took(8))]), DM).flatMap((b) => (b.kind === 'round' ? [b.round] : []))).toEqual([null, 2]);
  });

  it('keeps a group\'s key when its oldest entry drops off', () => {
    const kept = new Map<string, string>();
    const all = items([hit('a', took(8)), hit('b', took(5))]);
    const before = logBlocks(all, DM, kept).map((b) => b.key);
    expect(logBlocks(all.slice(1), DM, kept).map((b) => b.key)).toEqual(before);
  });

  it('keeps a group\'s key, and its round\'s, when older entries join above', () => {
    const kept = new Map<string, string>();
    const all = items([hit('a', took(8)), hit('b', took(5)), hit('c', took(2))]);
    const before = logBlocks(all.slice(2), DM, kept).map((b) => b.key);
    expect(logBlocks(all, DM, kept).map((b) => b.key)).toEqual(before);
    expect(logBlocks(all.slice(0, 1), DM, kept).map((b) => b.key)).toEqual(before);
  });

  describe('with what was said', () => {
    const at = (minute: number) => `2026-12-22T20:${String(minute).padStart(2, '0')}:00.000Z`;
    const say = (id: string, minute: number): LogSaid => ({ kind: 'system', key: id, at: at(minute), text: id });
    const three = items([hit('a', took(8), { createdAt: at(10) }), hit('b', took(5), { createdAt: at(12) }), hit('c', took(5), { round: 3, createdAt: at(14) })]);
    const shape = (blocks: LogBlock[]) => blocks.map((b) => (b.kind === 'group' ? b.entries.map((e) => e.key).join('') : b.kind === 'round' ? `round ${b.round}` : b.key));

    it('stands where its time puts it and ends the group, not the round', () => {
      expect(shape(logBlocks(three, DM, new Map(), [say('early', 9), say('mid', 11), say('late', 13), say('end', 15)])))
        .toEqual(['early', 'round 2', 'a', 'mid', 'b', 'late', 'round 3', 'c', 'end']);
      expect(shape(logBlocks([], DM, new Map(), [say('alone', 9)]))).toEqual(['alone']);
    });

    it('that splits a group leaves its first half the key, and the halves two keys', () => {
      const kept = new Map<string, string>();
      const keys = (blocks: LogBlock[]) => blocks.filter((b) => b.kind === 'group').map((b) => b.key);
      const [whole] = keys(logBlocks(three, DM, kept));
      const split = keys(logBlocks(three, DM, kept, [say('mid', 11)]));
      expect(split[0]).toBe(whole);
      expect(new Set(split).size).toBe(3);
      expect(keys(logBlocks(three, DM, kept, [say('mid', 11)]))).toEqual(split);
    });
  });

  it.each(['gm', 'caster', 'target', 'onlooker'] as const)('reads the merged log of the %s', (viewer) => {
    const events = sampleEvents(viewer);
    const merged = mergeEventRolls({ rolls: sampleRolls(viewer), order: 'oldestFirst', events, rendered: Object.keys(events) });
    const blocks = logBlocks(merged, viewer === 'gm' ? DM : PLAYER);
    expect(groups(blocks).reduce((n, g) => n + g.entries.length, 0)).toBe(merged.length);
    expect(/Skarn/.test(JSON.stringify(blocks))).toBe(viewer === 'gm');
  });
});

describe('a saved roll\'s symbol', () => {
  const symbolOf = (name: string, expression = '1d20+5', purpose: string | null = null) => savedRollSymbol({ name, purpose, expression });
  it('is the attack\'s, spell\'s, skill\'s or save\'s own, by its purpose and else its name', () => {
    expect(symbolOf('Longsword')).toEqual({ kind: 'weapon', name: 'Longsword' });
    expect(symbolOf('Hit it', '1d8+3', 'Longsword Damage')).toEqual({ kind: 'weapon', name: 'Longsword' });
    expect(symbolOf('Fireball', '8d6')).toEqual({ kind: 'spell', name: 'Fireball' });
    expect(symbolOf('stealth')).toEqual({ kind: 'skill', name: 'Stealth' });
    expect(symbolOf('Sneaking', '1d20', 'Stealth Check')).toEqual({ kind: 'skill', name: 'Stealth' });
    expect(symbolOf('Dexterity Save').kind).toMatch(/save|ability/);
  });
  it('is the die of its term where nothing else is known', () => {
    expect(symbolOf('Random weather', '1d12')).toEqual({ kind: 'die', faces: 12 });
    expect(symbolOf('Trap Damage', '4d10')).toEqual({ kind: 'die', faces: 10 });
  });
});

describe('a try to break free', () => {
  const tried = (result: number, label: string, purpose = 'Escape (Strength)') => plain({
    userId: 'u', userName: 'P', characterName: 'Maren', expression: '1d20+2', result, purpose, label, kind: 'check', timestamp: '2026-12-26T10:00:00.000Z',
    breakdown: { expression: '1d20+2', total: result, formula: '', rolls: [{ type: 'dice', notation: '1d20', sides: 20, count: 1, results: [result - 2] }, { type: 'modifier', value: 2 }] },
  } as unknown as DiceRolledEvent);

  it('says Free or Held where the DC is told', () => {
    expect(tried(16, 'Escape · DC 10')).toMatchObject({ name: { text: 'Escape' }, middle: { caption: { text: 'STR check' } }, result: { kind: 'word', word: 'Free', caption: 'DC 10' } });
    expect(tried(10, 'Escape · DC 10').result).toMatchObject({ word: 'Free' });
    expect(tried(7, 'Escape · DC 10').result).toMatchObject({ word: 'Held', tone: 'danger' });
  });

  it('is a check with its total where no DC is told, a grapple with its skill', () => {
    expect(tried(7, 'Escape').result).toMatchObject({ kind: 'figure', value: 7, of: 'total' });
    expect(tried(7, 'Escape', 'Escape (Athletics)')).toMatchObject({ ring: { symbol: { kind: 'skill', name: 'Athletics' } }, middle: { caption: { text: 'Athletics check' } } });
  });
});

describe('a check against a told DC', () => {
  it('says the DC in the second line, not after a dot in the name, an older roll too', () => {
    expect(plain(roll('r', '1d20+3', [[12, 20]], { kind: 'check', purpose: 'Spell Scroll (Fireball): spellcasting ability check', label: 'Spell Scroll · DC 13' })))
      .toMatchObject({ name: { text: 'Spell Scroll' }, second: [{ kind: 'text', text: 'Check' }, { kind: 'save', dc: 13, abilities: [], check: true }] });
  });
});

describe('a sheet line among rolls and events', () => {
  const line = (who: string, text: string, more: Partial<SheetLine> = {}): SheetLine => ({ kind: 'line', key: 'l', who, text: `${who} ${text}`, at: '2026-12-22T20:14:30.000Z', userId: 'u', ...more });
  const said = (l: SheetLine): LogSaid => ({ kind: 'system', key: l.key, at: l.at, text: l.text });
  const ofGoblin = (more: Partial<DiceRolledEvent> = {}) => roll('r', '1d20', [[5, 20]], { characterName: 'Goblin', fight: { round: 2, turn: { tokenId: 'gob', name: 'Goblin' }, tokenId: 'gob' }, ...more });
  const draw = (r: DiceRolledEvent, l: SheetLine) => sheetBlocks([{ key: 'r', kind: 'roll', roll: r }, l], DM, undefined, [said(l)]);
  const groupsOf = (all: LogBlock[]) => all.filter((b): b is LogGroup => b.kind === 'group');
  const roundsOf = (all: LogBlock[]) => all.flatMap((b) => (b.kind === 'round' ? [b.round] : []));

  it('takes a turn over only where it names the caster', () => {
    const all = draw(ofGoblin(), line('Mira', castText('Shield', { level: 1 })));
    expect(groupsOf(all).map((g) => g.head?.name.text)).toEqual(['Goblin', 'Mira']);
    expect(roundsOf(all)).toEqual([2]);
    expect(groupsOf(draw(ofGoblin(), line('Goblin', castText('Shield', { level: 1 }))))).toHaveLength(1);
  });

  it('takes no fight over after the gap', () => {
    const all = draw(ofGoblin(), line('Goblin', castText('Shield', { level: 1 }), { at: '2026-12-23T00:14:00.000Z' }));
    expect(roundsOf(all)).toEqual([2, null]);
  });

  it('keeps one head over a cast and the check that follows it', () => {
    const viewer = { ...DM, rolledBy: () => ({ shown: null, said: '' }) };
    const cast = event({ kind: 'cast', against: null, spell: { id: null, name: 'Bless', slotLevel: 1 } });
    const check = roll('c', '1d20', [[5, 20]], { timestamp: '2026-12-22T20:14:10.000Z', fight: { round: 2, turn: { tokenId: 'brann', name: 'Brann' }, tokenId: 'brann' } });
    expect(groupsOf(logBlocks([{ key: 'e', kind: 'event', event: cast, rolls: [] }, { key: 'c', kind: 'roll', roll: check }], viewer))).toHaveLength(1);
  });

  it('is as secret as the line it stands for', () => {
    const [group] = groupsOf(draw(ofGoblin({ secret: true }), line('Goblin', castText('Shield', { level: 1 }), { secret: true })));
    expect(group.entries).toHaveLength(2);
    expect(group.head?.dmOnly).toBe(true);
  });

  it('draws only the roll the server has none of', () => {
    const served = roll('h', '8d6', Array.from({ length: 8 }, () => [3, 6] as [number, number]), { characterName: 'Brann', purpose: 'Vampiric Touch Damage (3rd level)', kind: 'damage', label: 'Vampiric Touch', timestamp: '2026-12-22T20:14:30.000Z' });
    const all = draw(served, line('Brann', castText('Vampiric Touch', { level: 3 }, `8d6 = ${served.result} · heals 1d8+3 = 9`), { keep: true }));
    expect(all.filter((b) => b.kind === 'system')).toEqual([]);
    expect(groupsOf(all).flatMap((g) => g.entries.flatMap((e) => e.rows.map((r) => r.result?.kind === 'figure' && r.result.value)))).toEqual([served.result, 9]);
  });

  it('draws a typed total as a row where the server has no roll for it', () => {
    const l = line('Brann', castText('Fireball', { level: 3 }, '8d6 = 27', ['typed']), { keep: true });
    const all = sheetBlocks([l], DM, undefined, [said(l)]);
    expect(all.filter((b) => b.kind === 'system')).toEqual([]);
    expect(groupsOf(all)).toHaveLength(1);
  });
});

describe('what a roll is made of', () => {
  const wisdom = { label: 'Wisdom', amount: 3, kind: 'ability' as const, key: 'wisdom' };
  const parts = (purpose: string, label: string, terms: DiceRolledEvent['terms']) => {
    const { details } = plain(roll('t', '1d20+3', [[14, 20]], { kind: 'check', purpose, label, terms }));
    return details?.kind === 'roll' ? details.roll?.parts : 'no roll';
  };

  it('leaves out what the row says already, what has no name and what adds nothing', () => {
    expect(parts('Perception Check', 'Perception', [wisdom])).toEqual([wisdom]);
    expect(parts('Perception Check', 'Perception', [wisdom, { label: 'Proficiency', amount: 0, kind: 'proficiency' }])).toEqual([wisdom]);
    expect(parts('Wisdom Check', 'Wisdom', [wisdom])).toBeUndefined();
    expect(parts('Perception Check', 'Perception', [{ label: 'Other', amount: 3 }])).toBeUndefined();
    expect(parts('Perception Check', 'Perception', undefined)).toBeUndefined();
  });

  it('reads a stored roll whose key or effect name would be a broken pattern', () => {
    const odd = { ...wisdom, key: '(' };
    expect(parts('Wisdom Check', 'Wisdom', [odd])).toEqual([odd]);
    const { details } = plain(roll('t', '1d8+4', [[8, 5]], { kind: 'heal', purpose: 'Cure Wounds healing (WIS +3, +1 Banner +1)', label: 'Cure Wounds (WIS +3, +1 Banner +1)', terms: [wisdom, { label: '+1 Banner', amount: 1, kind: 'item', key: 'wondrous' }] }));
    expect(details).toMatchObject({ roll: { parts: [wisdom, { label: '+1 Banner' }] } });
    expect(namedIn([wisdom], '+1 Banner +1')).toBe(false);
    expect(namedIn([wisdom], 'WIS +3')).toBe(true);
  });

  const die = (label: string, dice: string) => ({ label, amount: 0, kind: 'effect' as const, dice });
  const listed = (entry: DiceRolledEvent) => { const { details } = plain(entry); return details?.kind === 'roll' ? details.roll?.parts : 'no roll'; };

  it('gives each source its own die, from the last one back, with what it showed', () => {
    const terms = [wisdom, die('Bless', '1d4'), die('Guidance', '1d4'), die('Bane', '-1d4')];
    expect(listed(roll('t', '1d20+1d4+1d4-1d4+3', [[14, 20], [3, 4], [1, 4], [2, 4]], { kind: 'check', label: 'Perception', terms })))
      .toEqual([wisdom, { ...terms[1], rolled: 3 }, { ...terms[2], rolled: 1 }, { ...terms[3], rolled: -2 }]);
    // The weapon's own d4 stands first: the effect's is the one after it.
    expect(listed(roll('t', '1d4+1d4+3', [[4, 4], [1, 4]], { kind: 'damage', terms: [wisdom, die('Hex', '1d4')] }))).toEqual([wisdom, { ...die('Hex', '1d4'), rolled: 1 }]);
  });

  it('names a damage type only where the damage has several, and a flat number\'s only where one type has any', () => {
    const smite = die('Divine Smite', '2d8');
    const several = (expression: string, types: Array<'slashing' | 'radiant'>) => listed(roll('t', expression, [[5, 8], [6, 8], [3, 8]], { kind: 'damage', terms: [wisdom, smite] },
      expression.split(/\+(?=2d8)/).map((e, i) => ({ expression: e, type: types[i] }))));
    expect(several('1d8+3+2d8', ['slashing', 'radiant'])).toEqual([{ ...wisdom, type: 'slashing' }, { ...smite, rolled: 9, type: 'radiant' }]);
    expect(several('1d8+3+2d8', ['slashing', 'slashing'])).toEqual([wisdom, { ...smite, rolled: 9 }]);
    expect(listed(roll('t', '1d8+1+2', [[5, 8]], { kind: 'damage', terms: [wisdom, { label: 'Rage', amount: 0, dice: '9d9' }] }, [{ expression: '1d8+1', type: 'slashing' }, { expression: '2', type: 'fire' }])))
      .toEqual([wisdom, { label: 'Rage', amount: 0, dice: '9d9' }]);
  });
});
