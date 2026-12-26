// Added for Mistwarden on 2026-12-23.
import { describe, expect, it } from 'vitest';
import type { DiceRolledEvent } from '@/types';
import type { CombatEventSent, CombatRoll } from '@/utils/rules/effects/combatEvent';
import { eventsWithoutSecret } from '../diceLog';

const die = (rollId: string | null, extra: Record<string, unknown> = {}) => ({ rollId, total: 23, face: 17, formula: '1d20 + 6', ...extra }) as unknown as CombatRoll;
const event = (over: Record<string, unknown>) => ({ secret: false, targets: [], ...over }) as unknown as CombatEventSent;
const roll = (id: string, secret: boolean) => ({ id, secret }) as unknown as DiceRolledEvent;

describe('the combat events with the eye closed', () => {
  it('drops a secret event whole', () => {
    expect(eventsWithoutSecret({ a: event({ secret: true }), b: event({}) }, [])).toEqual({ b: event({}) });
  });

  it("takes a secret attacker's roll out: no die, total or formula stays", () => {
    const seen = eventsWithoutSecret({ a: event({ roll: die('r1') }) }, [roll('r1', true)]);
    expect(seen.a.roll).toBeUndefined();
    expect(JSON.stringify(seen)).not.toMatch(/23|17|1d20/);
  });

  it('takes out the secret save alone: its outcome and an open save beside it stay', () => {
    const targets = [{ outcome: 'fail', roll: die('npc') }, { outcome: 'success', roll: die('pc', { total: 19 }) }];
    const seen = eventsWithoutSecret({ a: event({ targets }) }, [roll('npc', true), roll('pc', false)]);
    expect(seen.a.targets).toEqual([{ outcome: 'fail', roll: undefined }, targets[1]]);
  });
});
