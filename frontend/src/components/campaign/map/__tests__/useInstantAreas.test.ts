import { describe, it, expect } from 'vitest';
import type { MapArea } from '@/types/areas';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { spentInstantAreas } from '../useInstantAreas';

const spells = new Map([['fb', { name: 'Fireball', instant: true }], ['web', { name: 'Web', instant: false }]]);
const area = (spellId: string, authorId = 'me') => ({ id: spellId + authorId, spellId, authorId, createdAt: '2026-12-25T10:00:00.000Z' }) as MapArea;
const event = (name: string, stage: string, createdAt = '2026-12-25T10:00:05.000Z') =>
  ({ stage, createdAt, spell: { id: null, name } }) as CombatEventSent;

describe('spentInstantAreas', () => {
  const spent = (a: MapArea, e: CombatEventSent) => spentInstantAreas([a], [e], 'me', spells).length === 1;

  it('takes an instant area away once a later event of its spell is applied', () => {
    expect(spent(area('fb'), event('Fireball', 'applied'))).toBe(true);
  });

  it('keeps it before the damage is dealt, after an older cast, for another spell or author, and keeps a lasting one', () => {
    expect(spent(area('fb'), event('Fireball', 'resolved'))).toBe(false);
    expect(spent(area('fb'), event('Fireball', 'applied', '2026-12-25T09:59:00.000Z'))).toBe(false);
    expect(spent(area('fb'), event('Ice Storm', 'applied'))).toBe(false);
    expect(spent(area('fb', 'other'), event('Fireball', 'applied'))).toBe(false);
    expect(spent(area('web'), event('Web', 'applied'))).toBe(false);
  });
});
