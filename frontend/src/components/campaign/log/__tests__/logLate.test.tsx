// While a roll's dice roll over the map its figures stand in the log unseen: those alone, and a screen reader has them at once.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DiceRolledEvent } from '@/types';
import { rollDice } from '@/utils/dice-parser';
import type { MergedLogItem } from '@/utils/combatEventRows';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { LogViewer } from '../eventEntry';
import { logBlocks } from '../logBlocks';
import LogRow from '../LogRow';
import type { LogGroup } from '../model';

const AT = '2027-01-02T20:14:00.000Z';
const viewer = (rolling: string | null): LogViewer => ({ isGm: true, lookup: () => null, controls: () => false, rolling });
const roll = (id: string, expression: string, more: Partial<DiceRolledEvent> = {}): DiceRolledEvent => {
  const breakdown = rollDice(expression, () => 0.6);
  return { id, userId: 'u', userName: 'Dana', characterName: 'Brann', expression, result: breakdown.total, breakdown, purpose: null, timestamp: AT, ...more };
};
const creature = (tokenId: string) => ({ tokenId, mapId: 'm', name: tokenId });
const event = (more: Partial<CombatEventSent>): CombatEventSent => ({
  id: 'e', kind: 'attack', stage: 'applied', groupId: null, actor: creature('Brann'), targets: [], against: null, round: 2, turn: creature('Brann'), secret: false, createdAt: AT, ...more,
});
type Item = MergedLogItem<DiceRolledEvent>;
/** Each row's `late`, and the head's sum's. */
const lates = (items: Item[], rolling: string | null) => {
  const [group] = logBlocks(items, viewer(rolling)).filter((b): b is LogGroup => b.kind === 'group');
  return [...group.entries.flatMap((e) => [...(e.head ? [e.head] : []), ...e.rows]).map((r) => r.late), group.head?.sum?.late];
};
const item = (r: DiceRolledEvent): Item => ({ kind: 'roll', key: r.id!, roll: r });

describe('a roll whose dice still roll', () => {
  it('keeps its own row back, and nothing when it has landed', () => {
    const items = [item(roll('a', '1d20+5')), item(roll('b', '1d20+2'))];
    expect(lates(items, 'b').slice(0, 2)).toEqual([undefined, 'all']);
    expect(logBlocks(items, viewer(null))).toEqual(logBlocks(items, { ...viewer(null), rolling: undefined }));
  });

  it('of the damage keeps back the damage alone, not the d20 known before', () => {
    const items = [item(roll('hit', '1d20+5', { kind: 'attack' })), item(roll('dmg', '1d8+3', { kind: 'damage', attackRollId: 'hit' }))];
    expect(lates(items, 'dmg')[0]).toBe('result');
    expect(lates(items, 'hit')[0]).toBe('all');
  });

  it('in a fight: the damage waits in every target, a save only in its own', () => {
    const save = (id: string, total: number) => ({ creature: creature(id), outcome: 'fail' as const, roll: { rollId: `save-${id}`, total, face: 3 }, damage: { amount: 21, applied: true, defenses: [] } });
    const fireball = event({
      kind: 'save', against: { kind: 'dc', dc: 15, ability: 'dex' }, spell: { id: null, name: 'Fireball', slotLevel: 3 },
      damage: { rollId: 'dmg', total: 21, parts: [{ amount: 21, type: 'fire' }] }, targets: [save('wolf', 7), save('bandit', 9)],
    });
    const items: Item[] = [{ kind: 'event', key: 'event:e', event: fireball, rolls: [roll('dmg', '6d6'), roll('save-wolf', '1d20'), roll('save-bandit', '1d20')] }];
    expect(lates(items, 'dmg')).toEqual(['all', 'result', 'result', true]);
    expect(lates(items, 'save-bandit')).toEqual([undefined, undefined, 'all', true]);
    expect(lates(items, 'another')).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('is in the page for a screen reader from the start', () => {
    const [group] = logBlocks([item(roll('a', '1d20+5'))], viewer('a')).filter((b): b is LogGroup => b.kind === 'group');
    const { container } = render(<LogRow row={group.entries[0].rows[0]} open={false} onToggle={() => {}} />);
    const row = container.querySelector('[data-late="all"]')!;
    expect(row.querySelector('[data-log-result]')?.textContent).toContain('18');
    expect(row.querySelector('[data-log-result]')?.closest('[aria-hidden]')).toBeNull();
  });
});
