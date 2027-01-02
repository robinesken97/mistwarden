// Added for Mistwarden on 2026-12-19.
/**
 * What the client sends, as the server reads it: every payload in the client's fixture
 * (frontend/src/services/__tests__/fixtures/clientPayloads.json, which the client's socket tests assert its methods send)
 * passes the validator of its event. A field the client adds and the server's strict schema does not know fails here.
 */

import { TokenFactShareSchema, TokenFactsGetSchema } from '../../services/sharedFacts';
import fs from 'fs';
import path from 'path';
import type { ZodType } from 'zod';
import { CombatDamageAnswerSchema, CombatEventIdSchema, CombatRequestSchema, CombatSaveAnswerSchema, CombatSpareSchema, CombatUndoSchema } from '../combatEvent';
import { EconomySetSchema, EconomyUseSchema, ReactionResolveSchema } from '../economy';
import { InitiativeEndTurnSchema, InitiativeLairSetSchema, LairRegionalGetSchema, LairRegionalRollSchema, InitiativeRollGroupSchema } from '../initiative';
import { BreathOutSchema } from '../suffocating';
import { UndeadWeaknessSchema } from '../turnUndead';
import { AfflictionAdvanceSchema, AfflictionApplySchema } from '../afflictions';
import { ConditionSourceSchema, EffectEndSchema, RestWakeSchema, TimePassSchema } from '../effects';
import { EncounterStartSchema, NothingSchema } from '../encounters';
import { FormCharacterSchema, FormOptionsSchema, FormStartSchema } from '../transform';
import { TokenCreatureGetSchema, TokenCreatureUpdateSchema } from '../creatureCombat';
import { DoorNoticeSchema } from '../traps';
import { AreaMoveSchema } from '../movement';
import { TokenFallSchema, TokenUnseatSchema } from '../falls';
import { DiceRollSchema } from '../dice';
import { CheckRequestSchema } from '../rollRequests';
import { PerceptionSchema, StealthAskPartySchema, StealthClearSchema, StealthRollGroupSchema } from '../stealth';

const fixture = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../frontend/src/services/__tests__/fixtures/clientPayloads.json'), 'utf8')) as Record<string, unknown>;

const SCHEMAS: Record<string, ZodType> = {
  'combat.request': CombatRequestSchema,
  'combat.save': CombatSaveAnswerSchema,
  'combat.damage': CombatDamageAnswerSchema,
  'combat.resolve': CombatEventIdSchema,
  'combat.apply': CombatEventIdSchema,
  'combat.spare': CombatSpareSchema,
  'combat.undo': CombatUndoSchema,
  'reaction.resolve': ReactionResolveSchema,
  'character.form.start': FormStartSchema,
  'character.form.revert': FormCharacterSchema,
  'character.form.options': FormOptionsSchema,
  'character.form.view': FormCharacterSchema,
  'token.creature.get': TokenCreatureGetSchema,
  'token.creature.update': TokenCreatureUpdateSchema,
  'area.move': AreaMoveSchema,
  'check.request': CheckRequestSchema,
  'stealth.compare': PerceptionSchema,
  'stealth.clear': StealthClearSchema,
  'stealth.ask.party': StealthAskPartySchema,
  'stealth.roll.group': StealthRollGroupSchema,
  'travel.pace.clear': NothingSchema,
  'rest.wake': RestWakeSchema,
  'encounter.join': EncounterStartSchema,
  'time.pass': TimePassSchema,
  'surprise.suggest': PerceptionSchema,
  'initiative.rollGroup': InitiativeRollGroupSchema,
  'initiative.lair.set': InitiativeLairSetSchema,
  'lair.regional.get': LairRegionalGetSchema,
  'lair.regional.roll': LairRegionalRollSchema,
  'token.facts.get': TokenFactsGetSchema,
  'token.fact.share': TokenFactShareSchema,
  'breath.out': BreathOutSchema,
  'token.fall': TokenFallSchema,
  'token.unseat': TokenUnseatSchema,
  'undead.weakness': UndeadWeaknessSchema,
  'affliction.apply': AfflictionApplySchema,
  'affliction.advance': AfflictionAdvanceSchema,
  'condition.source': ConditionSourceSchema,
  'economy.set': EconomySetSchema,
  'economy.use': EconomyUseSchema,
  'initiative.endTurn': InitiativeEndTurnSchema,
  'effect.end': EffectEndSchema,
  'door.notice': DoorNoticeSchema,
};

describe('the client\'s payloads', () => {
  it('names only events this test knows the validator of', () => {
    expect(Object.keys(fixture).filter((k) => !k.startsWith('_')).sort()).toEqual(Object.keys(SCHEMAS).sort());
  });

  for (const [event, schema] of Object.entries(SCHEMAS)) {
    it(`passes ${event}`, () => {
      const payloads = fixture[event] as unknown[];
      expect(payloads.length).toBeGreaterThan(0);
      for (const payload of payloads) {
        const parsed = schema.safeParse(payload);
        expect(parsed.success ? 'ok' : `${JSON.stringify(payload)}: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`).toBe('ok');
      }
    });
  }
});

// The page reads a roll's kind off its purpose (rollKinds.ts rollKindLabel) and sends it with `dice.roll`: each must pass.
describe("the kinds of roll the client sends", () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../../../../frontend/src/utils/rollKinds.ts'), 'utf8');
  const kinds = [...(source.match(/export const ROLL_KINDS = \[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);

  it('are read from the client', () => expect(kinds).toContain('attack'));

  it('are all kinds the server takes', () => {
    expect(kinds.filter((kind) => !DiceRollSchema.safeParse({ expression: '1d8', kind }).success)).toEqual([]);
  });
});
