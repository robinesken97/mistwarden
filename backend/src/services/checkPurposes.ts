// Added for Mistwarden on 2027-01-01.
/**
 * What a check the DM asks for is for (`purpose` of `check.request`, services/rollRequests.ts) and what its total brings about:
 *
 * - `trap`, `secretDoor`: against the DC to find it that the trap or the door has (SRD 5.1, Traps).
 * - `hidden`: against the Stealth total a hiding creature keeps (stealth.ts soughtBy).
 * - `contest`: against another creature's own check (SRD 5.1, Contests). A tie leaves things as they were.
 * - `disarm`: against the trap's DC to disable it, by its own rule (trapDetection.ts disarmTrap).
 *
 * All of it is the DMs': a player is asked for a check and told their total, whatever it is for. Nothing found is shown by
 * itself: the outcome names it, and the DM shows it.
 *
 * By `automation.standardActions`, as Hide and Search go: `auto` rolls a contest's other side where the DM plays it, disarms the trap
 * or sets it off, and makes the Search action's roll; `suggest` hands the DM what is ready to send; `manual` does nothing by
 * itself. What the DM asks for with a purpose is compared in each of them.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { readTokens } from '../utils/prisma-json';
import type { CheckPurpose, CheckRequest } from '../validators/rollRequests';
import { DOOR_NOT_SECRET, TRAP_NOT_FOUND, type TrapDisarm } from '../validators/traps';
import type { EconomyUse } from '../validators/economy';
import type { Token } from '../websocket/shared';
import { inBackground } from '../utils/backgroundWork';
import { isDoor, storedWalls } from './doorLocks';
import { toGms } from './falls';
import { rollCheck, soughtBy, stealthKept, type HiddenSought, type StealthTotals } from './stealth';
import { disarmTrap, trapOf } from './trapDetection';
import { campaignSettings, modeOf, type AutomationMode, type EconomyActor, type Outcome } from './turnEconomy';

const refuse = (error: string) => ({ ok: false as const, error });

/** What an asked check came to, for the DMs alone. What is found names what the DM's Show sends. */
export type CheckOutcome =
  /** Shown with `trap.state { areaId, hidden: false }`. */
  | { kind: 'trap'; found: true; areaId: string; mapId: string; name: string | null }
  /** Shown with `wall:update`, the door without `secret`. */
  | { kind: 'secretDoor'; found: true; mapId: string; wallId: string }
  | { kind: 'trap' | 'secretDoor'; found: false }
  | { kind: 'hidden'; found: boolean; creatures: HiddenSought[] }
  | { kind: 'contest'; result: 'won' | 'lost' | 'tie'; against: { creatureId: string; name: string; total: number | null } }
  /** `applied`: the trap is disarmed, left armed or set off already; else `disarm` is the body `trap.disarm` takes. `problem`: why it was not applied. */
  | { kind: 'disarm'; success: boolean; applied: boolean; areaId: string; setOff?: boolean; disarm?: TrapDisarm; problem?: string };

/** A purpose as it is kept with the request: what it reads of the trap is settled as the DM asks. */
export interface HeldPurpose { asked: CheckPurpose; dc: number | null; name?: string | null; mapId?: string; /** The creature at the trap. */ tokenId?: string; how?: TrapDisarm['how']; /** Who hid as the DM asked. */ hiding?: StealthTotals | null }

interface Asked { characterId: string | null; tokenId: string | null; name: string }

export const standardMode = async (campaignId: string): Promise<AutomationMode> => modeOf((await campaignSettings(campaignId)).automation, 'standardActions');

/** What the purpose is about, read and checked as the DM asks. */
export async function settlePurpose(campaignId: string, { purpose, check }: Pick<CheckRequest, 'purpose' | 'check'>, creatures: readonly Asked[]): Promise<Outcome<{ purpose: HeldPurpose | null }>> {
  const held = (rest: Omit<HeldPurpose, 'asked'>) => ({ ok: true as const, purpose: { asked: purpose!, ...rest } });
  switch (purpose?.kind) {
    case undefined: return { ok: true, purpose: null };
    case 'contest': return held({ dc: null });
    case 'trap':
    case 'disarm': {
      const trap = await trapOf(prisma, campaignId, purpose.areaId);
      if (!trap) return refuse(TRAP_NOT_FOUND);
      if (purpose.kind === 'trap') return trap.detectDc === null ? refuse('That trap has no DC to find it: give it one first') : held({ dc: trap.detectDc, mapId: trap.mapId, name: trap.label });
      const how = check.kind === 'tool' ? 'tools' : 'arcana';
      if (trap.disabled) return refuse('This trap is disabled already');
      if (how === 'arcana' && !trap.magical) return refuse('Intelligence (Arcana) disarms a magic trap only');
      if (trap.disableDc === null) return refuse('This trap has no DC to disarm it: mark it disabled instead');
      const map = await prisma.map.findUnique({ where: { id: trap.mapId }, select: { tokens: true } });
      const [who] = creatures;
      const tokens = readTokens(map?.tokens);
      const token = tokens.find((t) => t.id === who.tokenId) ?? tokens.find((t) => !!who.characterId && t.characterId === who.characterId);
      return token ? held({ dc: trap.disableDc, mapId: trap.mapId, name: trap.label, tokenId: token.id, how }) : refuse('That creature is not on the map of the trap');
    }
    case 'secretDoor': {
      const map = await prisma.map.findFirst({ where: { id: purpose.mapId, campaignId }, select: { wallSegments: true } });
      const door = map && storedWalls(map.wallSegments).find((w) => w.id === purpose.wallId && isDoor(w) && w.secret);
      if (!door) return refuse(DOOR_NOT_SECRET);
      return door.findDc === undefined ? refuse('That door has no DC to find it: give it one first') : held({ dc: door.findDc });
    }
    case 'hidden': {
      const hiding = await stealthKept(campaignId);
      return purpose.tokenId && !hiding?.totals.has(purpose.tokenId) ? refuse('That creature keeps no Stealth total on this map: roll its Stealth first') : held({ dc: null, hiding });
    }
  }
}

/** What one creature's check came to, a contest's aside (contestOutcome). `success` is the check's own against the DC. */
export async function outcomeFor(io: Server, actor: EconomyActor, { asked, dc, name, mapId, tokenId, how, hiding }: HeldPurpose, creature: Asked, requestId: string, { total, success }: { total: number | null; success: boolean | null }): Promise<CheckOutcome | undefined> {
  const { campaignId } = actor;
  switch (asked.kind) {
    case 'trap': return success ? { kind: 'trap', found: true, areaId: asked.areaId, mapId: mapId!, name: name ?? null } : { kind: 'trap', found: false };
    case 'secretDoor': return success ? { kind: 'secretDoor', found: true, mapId: asked.mapId, wallId: asked.wallId } : { kind: 'secretDoor', found: false };
    case 'hidden': {
      const creatures = await soughtBy(campaignId, creature, total, hiding ?? null, asked.tokenId);
      return { kind: 'hidden', found: creatures.some((c) => c.found), creatures };
    }
    case 'disarm': {
      // A check decided without its dice, or by a rule, stands for a total that says the same.
      const counted = success ? Math.max(total ?? dc!, dc!) : Math.min(total ?? dc! - 1, dc! - 1);
      const body: TrapDisarm = { areaId: asked.areaId, tokenId: tokenId!, total: counted, how: how!, setsOff: asked.setsOff === true, requestId };
      const waiting = { kind: 'disarm' as const, success: success === true, applied: false, areaId: asked.areaId, disarm: body };
      if ((await standardMode(campaignId)) !== 'auto') return waiting;
      // By the rules' own hand: the DM asked for it, whoever rolled.
      const done = await disarmTrap(io, { ...actor, role: 'GM' }, body);
      return done.ok ? { kind: 'disarm', success: done.disabled, applied: true, areaId: asked.areaId, setOff: done.setOff } : { ...waiting, problem: done.error };
    }
    case 'contest': return undefined;
  }
}

/** SRD 5.1, Contests: the higher total wins, and a tie leaves things as they were. A check failed without a roll is below any total. */
export function contestOutcome(total: number | null, against: { creatureId: string; name: string; total: number | null }): CheckOutcome {
  const [own, other] = [total ?? -Infinity, against.total ?? -Infinity];
  return { kind: 'contest', result: own > other ? 'won' : own < other ? 'lost' : 'tie', against };
}

const listed = (creatures: readonly HiddenSought[]): string => creatures.map((c) => `${c.name} (Stealth ${c.stealth}${c.light === 'dark' ? ', in darkness: by hearing only' : c.light === 'blocked' ? ', behind a wall' : ''})`).join(', ');

/** An outcome in words, or null where the request's own result says it all. */
function inWords(name: string, total: number | null, outcome: CheckOutcome): string | null {
  switch (outcome.kind) {
    case 'trap': return outcome.found ? `${name} finds a trap${outcome.name ? `: ${outcome.name}` : ''}.` : null;
    case 'secretDoor': return outcome.found ? `${name} finds a secret door.` : null;
    case 'hidden': return outcome.found ? `${name} finds ${listed(outcome.creatures.filter((c) => c.found))}.` : null;
    case 'contest': {
      const { result, against } = outcome;
      const numbers = `${total ?? 'a failed check'} against ${against.total ?? 'a failed check'} for ${against.name}`;
      return result === 'tie' ? `${name} ties the contest, ${numbers}: nothing changes.` : `${name} ${result === 'won' ? 'wins' : 'loses'} the contest: ${numbers}.`;
    }
    case 'disarm':
      if (outcome.problem) return `${name} ${outcome.success ? 'meets' : 'misses'} the DC to disarm the trap. ${outcome.problem}.`;
      if (!outcome.applied) return `${name} ${outcome.success ? 'can disarm the trap: disarm it if you agree' : `fails to disarm the trap${outcome.disarm?.setsOff ? ': set it off if you agree' : ''}`}.`;
      return outcome.success ? `${name} disarms the trap.` : `${name} fails to disarm the trap${outcome.setOff ? ', and it goes off' : ''}.`;
  }
}

interface Told { effect: string; text: string; tokenId?: string; outcome?: CheckOutcome; /** The body of a `check.request` ready to send. */ ask?: CheckRequest }
const tell = (campaignId: string, told: Told): Promise<void> => toGms(campaignId, 'effect.hook', (s) => s.emit('effect.hook', told));

/** Says to the DMs what an asked check brought about. */
export async function tellOutcome(campaignId: string, label: string, creature: Asked, total: number | null, outcome: CheckOutcome): Promise<void> {
  const text = inWords(creature.name, total, outcome);
  if (text) await tell(campaignId, { effect: label, text, ...(creature.tokenId && { tokenId: creature.tokenId }), outcome });
}

// ── The Search action ──

/** What the Search action rolled, for who took it. */
export interface Searched { total: number; rollId: string }

const SEARCH = 'Search';
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/**
 * The Search action of a creature in a fight, once it is marked: a Wisdom (Perception) check against who hides from it. What it found
 * is worked out after the answer, so that neither its words nor its time tell the player that there was somebody.
 */
export async function searchAction(io: Server, actor: EconomyActor, token: Token, mode: AutomationMode, { typed, dice }: Pick<EconomyUse, 'typed' | 'dice'>): Promise<Searched | null> {
  if (mode === 'manual') return null;
  const { campaignId } = actor;
  const ask: CheckRequest = { targets: [{ tokenId: token.id }], check: { kind: 'skill', skill: 'perception' }, purpose: { kind: 'hidden' } };
  const toAsk = (why: string) => inBackground('a search for the DM to ask for', () => tell(campaignId, { effect: SEARCH, text: `${token.name} searches${why}: ask for a Wisdom (Perception) check.`, tokenId: token.id, ask }));
  // Real dice with no total yet: the DM's request asks for it.
  if (mode === 'suggest' || (dice === 'hand' && !typed)) { toAsk(''); return null; }
  // A creature of the DM's own searches in secret.
  const hiding = await stealthKept(campaignId);
  const rolled = await rollCheck(io, actor, { tokenId: token.id, skill: 'perception', ...(actor.role === 'GM' && !token.controlledBy && { secret: true }) }, typed);
  if (!rolled.ok) { toAsk(', and the server cannot roll it'); return null; }
  const { total, rollId } = rolled;
  inBackground('what a search found', async () => {
    const creatures = await soughtBy(campaignId, { tokenId: token.id, characterId: token.characterId ?? null }, total, hiding);
    const outcome: CheckOutcome = { kind: 'hidden', found: creatures.some((c) => c.found), creatures };
    const missed = creatures.filter((c) => !c.found);
    const said = [inWords('', total, outcome)?.trim(), creatures.length === 0 ? 'Nobody hides from it here.' : missed.length > 0 ? `Does not find ${listed(missed)}.` : null].filter((t): t is string => !!t).map(sentence);
    await tell(campaignId, { effect: SEARCH, text: `${token.name} searches: ${total}. ${said.join(' ')}`, tokenId: token.id, outcome });
  });
  return { total, rollId };
}
