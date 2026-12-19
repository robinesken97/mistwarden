// Added for Mistwarden on 2026-12-18 (D3).
/** Door locks, Arcane Lock and Knock as rules (services/doorLocks.ts), and what a player is sent of a lock (utils/spirit-layer.ts). */

import {
  afterRounds, arcaneLockApplied, arcaneLocksApplied, closedByPlayer, creaturesOf, knock, lockDcOf, lockedDoorCrossed, openedDoors, playerMayOpen,
  DOOR_NOT_LOCKED, KNOCK_ROUNDS, NOT_A_DOOR,
} from '../doorLocks';
import { openerOf, targetsOf } from '../areaTriggers';
import { wallSentTo, wallChangeReachesPlayers } from '../../utils/spirit-layer';
import { WallSegmentSchema } from '../../validators/walls';
import { NewAreaSchema, TRIGGER_STORED_SPELL_REFUSAL } from '../../validators/areas';
import { tokenCentre } from '../../utils/tokenCentre';
import type { WallSegment } from '../../types/walls';
import type { Token } from '../../websocket/shared';
import type { AreaFrame } from '../../utils/areaGeometry';

const door = (over: Partial<WallSegment> = {}): WallSegment => ({ id: 'd', x1: 100, y1: 0, x2: 100, y2: 100, type: 'door-locked', ...over });
const arcane = (over: Partial<WallSegment> = {}) => door({ arcaneLock: true, lockPasses: ['char-wizard', 'tok-guard'], ...over });

describe('the DC to pick or force a lock', () => {
  it('is its own, 10 more under an Arcane Lock that holds, none where the GM set none', () => {
    expect(lockDcOf(door({ lockDc: 15 }))).toBe(15);
    expect(lockDcOf(arcane({ lockDc: 15 }))).toBe(25);
    expect(lockDcOf(arcane({ lockDc: 15, lockSuppressedRounds: 40 }))).toBe(15);
    expect(lockDcOf(door())).toBeNull();
  });
});

describe('who opens a locked door', () => {
  it('nobody for a mundane lock; an Arcane Lock\'s caster and named creatures for one it alone holds', () => {
    expect(playerMayOpen(door({ lockDc: 12 }), new Set(['char-wizard']))).toBe(false);
    expect(playerMayOpen(arcane(), new Set(['char-wizard']))).toBe(true);
    expect(playerMayOpen(arcane(), new Set(['tok-guard']))).toBe(true);
    expect(playerMayOpen(arcane(), new Set(['char-rogue']))).toBe(false);
    // Knock suppressed it: it is no longer locked, so there is nothing to pass.
    expect(playerMayOpen(arcane({ type: 'door-closed', lockSuppressedRounds: 10 }), new Set(['char-wizard']))).toBe(false);
  });

  it('the creatures a player answers for are the tokens they control and those tokens\' characters', () => {
    const ids = creaturesOf([{ id: 't1', characterId: 'c1', controlledBy: 'u' }, { id: 't2', controlledBy: 'other' }, { id: 't3', controlledBy: 'u' }], 'u');
    expect([...ids].sort()).toEqual(['c1', 't1', 't3']);
  });

  it('a door an Arcane Lock holds is locked again when a player shuts it; a plain one is not', () => {
    expect(closedByPlayer(arcane({ type: 'door-closed' })).type).toBe('door-locked');
    expect(closedByPlayer(arcane({ type: 'door-closed', lockSuppressedRounds: 5 })).type).toBe('door-closed');
    expect(closedByPlayer(door({ type: 'door-closed', lockDc: 10 })).type).toBe('door-closed');
  });
});

describe('Arcane Lock put on by the GM', () => {
  it('locks a shut door, not an open one, nor one it already held or Knock suppresses', () => {
    expect(arcaneLockApplied(door({ type: 'door-closed' }), arcane({ type: 'door-closed' })).type).toBe('door-locked');
    expect(arcaneLockApplied(undefined, arcane({ type: 'door-closed' })).type).toBe('door-locked');
    expect(arcaneLockApplied(door({ type: 'door-open' }), arcane({ type: 'door-open' })).type).toBe('door-open');
    // The GM unlocks a door the spell already holds by hand: that stands.
    expect(arcaneLockApplied(arcane(), arcane({ type: 'door-closed' })).type).toBe('door-closed');
    expect(arcaneLockApplied(door({ type: 'door-closed' }), arcane({ type: 'door-closed', lockSuppressedRounds: 5 })).type).toBe('door-closed');
  });

  it('in a list, each door against its own before', () => {
    const before = [door({ id: 'a', type: 'door-closed' }), arcane({ id: 'b', type: 'door-closed' })];
    const after = [arcane({ id: 'a', type: 'door-closed' }), arcane({ id: 'b', type: 'door-closed' })];
    expect(arcaneLocksApplied(before, after).map((d) => d.type)).toEqual(['door-locked', 'door-closed']);
  });
});

describe('Knock', () => {
  it('unlocks a mundane lock, the door still shut and its lock kept', () => {
    expect(knock(door({ lockDc: 15 }))).toEqual({ door: door({ lockDc: 15, type: 'door-closed' }), suppressed: false });
  });

  it('suppresses an Arcane Lock for 10 minutes, the door unlocked meanwhile', () => {
    const knocked = knock(arcane({ lockDc: 15 }));
    expect(knocked).toEqual({ door: arcane({ lockDc: 15, type: 'door-closed', lockSuppressedRounds: KNOCK_ROUNDS }), suppressed: true });
    expect(KNOCK_ROUNDS).toBe(100);
  });

  it('is refused on a door nothing holds shut, and on a wall', () => {
    expect(knock(door({ type: 'door-closed' }))).toEqual({ refused: DOOR_NOT_LOCKED });
    expect(knock(door({ type: 'wall' }))).toEqual({ refused: NOT_A_DOOR });
  });

  it('runs out after its rounds, and a shut door is locked again; an open one stays open', () => {
    const suppressed = arcane({ type: 'door-closed', lockSuppressedRounds: 100 });
    expect(afterRounds(suppressed, 1).lockSuppressedRounds).toBe(99);
    const back = afterRounds(suppressed, 100);
    expect(back.type).toBe('door-locked');
    expect('lockSuppressedRounds' in back).toBe(false);
    expect(afterRounds(arcane({ type: 'door-open', lockSuppressedRounds: 3 }), 10).type).toBe('door-open');
    const plain = door({ type: 'door-closed' });
    expect(afterRounds(plain, 10)).toBe(plain);
  });
});

describe('a walk through a door', () => {
  it('is stopped by a locked door, not by an open, closed or other one', () => {
    const from = { x: 50, y: 50 };
    const to = { x: 150, y: 50 };
    expect(lockedDoorCrossed([door()], from, to)?.id).toBe('d');
    expect(lockedDoorCrossed([door({ type: 'door-closed' }), door({ type: 'door-open' })], from, to)).toBeNull();
    expect(lockedDoorCrossed([door()], from, { x: 90, y: 50 })).toBeNull();
  });
});

describe('the doors opened', () => {
  it('are those not open before and open after', () => {
    const before = [door({ id: 'a', type: 'door-closed' }), door({ id: 'b', type: 'door-open' }), door({ id: 'c', type: 'door-locked' })];
    const after = [door({ id: 'a', type: 'door-open' }), door({ id: 'b', type: 'door-open' }), door({ id: 'c', type: 'door-closed' }), door({ id: 'new', type: 'door-open' })];
    expect(openedDoors(before, after).map((d) => d.id)).toEqual(['a']);
  });
});

describe('a lock as a player is sent it', () => {
  it('is none of its fields, and a locked door is a closed one', () => {
    const sent = wallSentTo('PLAYER', arcane({ lockDc: 15, lockSuppressedRounds: 3 }));
    expect(sent).toEqual({ id: 'd', x1: 100, y1: 0, x2: 100, y2: 100, type: 'door-closed' });
    expect(wallSentTo('GM', arcane({ lockDc: 15 }))).toMatchObject({ lockDc: 15, arcaneLock: true });
  });

  it('a lock set, changed or suppressed on a closed door changes nothing a player has', () => {
    expect(wallChangeReachesPlayers(door({ type: 'door-closed' }), arcane({ lockDc: 20 }))).toBe(false);
    expect(wallChangeReachesPlayers(arcane(), arcane({ type: 'door-closed', lockSuppressedRounds: 100 }))).toBe(false);
    expect(wallChangeReachesPlayers(arcane(), arcane({ type: 'door-open' }))).toBe(true);
  });

  it('is taken with its limits', () => {
    expect(WallSegmentSchema.safeParse({ ...door(), id: '7c0a5f3e-58cf-4a5d-9a57-2b6bb1b0a8f1', lockDc: 31 }).success).toBe(false);
    expect(WallSegmentSchema.safeParse({ ...door(), id: '7c0a5f3e-58cf-4a5d-9a57-2b6bb1b0a8f1', lockSuppressedRounds: 101 }).success).toBe(false);
    expect(WallSegmentSchema.safeParse({ ...arcane({ lockDc: 30, lockSuppressedRounds: 100 }), id: '7c0a5f3e-58cf-4a5d-9a57-2b6bb1b0a8f1' }).success).toBe(true);
  });
});

// ── Glyph of Warding (services/areaTriggers.ts) ──

const frame: AreaFrame = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };
const tok = (id: string, x: number, y: number, extra: Partial<Token> = {}): Token => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [], metadata: {}, type: 'npc', ...extra,
});

describe('whom a glyph deals to', () => {
  const at = tokenCentre({ position: { x: 10, y: 10 }, size: { width: 1, height: 1 } }, frame);
  const glyph = { anchorX: at.x, anchorY: at.y, exact: false };
  const tokens = [tok('in', 10, 10), tok('near', 13, 10), tok('far', 15, 10), tok('box', 11, 10, { type: 'object' })];

  it('explosive runes: every creature within its 20-foot burst, no object', () => {
    expect(targetsOf({ ...glyph, burstFt: 20 }, tokens[0], tokens, frame).map((t) => t.id)).toEqual(['in', 'near']);
  });

  it('the burst ends at 20 feet: a creature 20 feet off is in it, one 25 feet off is not', () => {
    const edge = [tok('at20', 14, 10), tok('at25', 15, 10), tok('diag', 13, 13)];
    expect(targetsOf({ ...glyph, burstFt: 20 }, null, edge, frame).map((t) => t.id)).toEqual(['at20']);
  });

  it('no creature on the spirit layer, which is another plane: not caught, never the opener', () => {
    const spirit = [tok('ghost', 10, 10, { layer: 'spirit' }), tok('in', 11, 10)];
    expect(targetsOf({ ...glyph, burstFt: 20 }, null, spirit, frame).map((t) => t.id)).toEqual(['in']);
    expect(openerOf({ x1: 500, y1: 450, x2: 500, y2: 550 }, [tok('ghost', 10, 9, { layer: 'spirit' })], frame, null)).toBeNull();
  });

  it('else the creature that set it off, and nobody when none did', () => {
    expect(targetsOf({ ...glyph, burstFt: null }, tokens[2], tokens, frame).map((t) => t.id)).toEqual(['far']);
    expect(targetsOf({ ...glyph, burstFt: null }, null, tokens, frame)).toEqual([]);
  });

  it('a door is opened by the opener\'s creature nearest it, else any creature nearest', () => {
    const d = { x1: 500, y1: 450, x2: 500, y2: 550 };
    const list = [tok('mine', 4, 9, { controlledBy: 'u' }), tok('npc', 10, 9), tok('box', 9, 9, { type: 'object' })];
    expect(openerOf(d, list, frame, 'u')?.id).toBe('mine');
    expect(openerOf(d, list, frame, null)?.id).toBe('npc');
    expect(openerOf(d, [], frame, null)).toBeNull();
  });
});

describe('a glyph as area:add takes it', () => {
  const base = { kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: 0, anchorY: 0 };
  it('takes what sets it off, its burst and the spell it holds', () => {
    expect(NewAreaSchema.parse({ ...base, burstFt: 20 })).toMatchObject({ triggerOn: 'enter', burstFt: 20, storedSpellName: null });
    expect(NewAreaSchema.safeParse({ ...base, triggerOn: 'door', triggerDoorId: '7c0a5f3e-58cf-4a5d-9a57-2b6bb1b0a8f1' }).success).toBe(true);
    expect(NewAreaSchema.parse({ ...base, storedSpellName: 'Hold Person', storedSpellLevel: 3 })).toMatchObject({ storedSpellName: 'Hold Person', storedSpellLevel: 3 });
  });

  it('refuses a door trigger without its door, a door without the trigger on it, a spell level without the spell, and glyph fields on an area', () => {
    expect(NewAreaSchema.safeParse({ ...base, triggerOn: 'door' }).success).toBe(false);
    expect(NewAreaSchema.safeParse({ ...base, triggerDoorId: '7c0a5f3e-58cf-4a5d-9a57-2b6bb1b0a8f1' }).success).toBe(false);
    expect(NewAreaSchema.safeParse({ ...base, storedSpellLevel: 3 }).success).toBe(false);
    expect(NewAreaSchema.safeParse({ ...base, storedSpellName: 'Fireball', storedSpellLevel: 10 }).success).toBe(false);
    expect(NewAreaSchema.safeParse({ ...base, kind: 'area', burstFt: 20 }).success).toBe(false);
    expect(NewAreaSchema.safeParse({ ...base, kind: 'area', triggerOn: 'manual' }).success).toBe(false);
  });

  // SRD Glyph of Warding: a spell glyph holds a spell of 3rd level or lower; cast with a higher slot, one up to that slot's level.
  it('refuses a stored spell above 3rd level, unless the glyph is cast with a slot of that level or higher', () => {
    const refused = NewAreaSchema.safeParse({ ...base, storedSpellName: 'Banishment', storedSpellLevel: 4 });
    expect(refused.success).toBe(false);
    expect(refused.error?.issues[0]?.message).toBe(TRIGGER_STORED_SPELL_REFUSAL);
    expect(NewAreaSchema.parse({ ...base, storedSpellName: 'Banishment', storedSpellLevel: 4, glyphSlotLevel: 4 }))
      .toMatchObject({ storedSpellLevel: 4, glyphSlotLevel: 4 });
    expect(NewAreaSchema.safeParse({ ...base, storedSpellName: 'Cone of Cold', storedSpellLevel: 5, glyphSlotLevel: 4 }).success).toBe(false);
    expect(NewAreaSchema.parse({ ...base, storedSpellName: 'Fireball', storedSpellLevel: 3 })).toMatchObject({ glyphSlotLevel: null });
    // A slot level below the glyph's own 3rd, above 9th, or with no spell held.
    expect(NewAreaSchema.safeParse({ ...base, storedSpellName: 'Fireball', storedSpellLevel: 2, glyphSlotLevel: 2 }).success).toBe(false);
    expect(NewAreaSchema.safeParse({ ...base, storedSpellName: 'Fireball', storedSpellLevel: 3, glyphSlotLevel: 10 }).success).toBe(false);
    expect(NewAreaSchema.safeParse({ ...base, glyphSlotLevel: 5 }).success).toBe(false);
    expect(NewAreaSchema.safeParse({ ...base, kind: 'area', glyphSlotLevel: 5 }).success).toBe(false);
  });
});
