// Added for Mistwarden on 2026-12-27.
/**
 * What a feature adds to an attack roll once it is seen (rules/fifthEdition.ts DieAction `add`), and the disadvantage it takes
 * off it (`straight`), on the attack's own card: by its attacker, or by another who helps (`whose` other). Asked for by
 * `dice.roll` (services/dice.ts), which pays, rolls and logs in `spend`. Nothing is spent on an attack that shows a hit (but where the first d20 makes it a critical one), one
 * that is over or not settled, a natural 1, or one that has the same feature already. What a player is told rests on the
 * card they were sent: where that shows no outcome the help is spent and added, and says nothing of it.
 */

import type { Server } from 'socket.io';
import type { CombatEvent } from '../utils/rules/effects/combatEvent';
import { opposed } from '../utils/rules/effects/aura';
import { attackResult, d20Mode, keptD20 } from '../utils/rules/combatResolve';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { prisma } from '../config/database';
import { projectCombatEvent } from './combatEventView';
import { NOT_MISSED, countOnAttack, critMinAgainst, eventTokens, ofThisTurn, oneAtATime, readEvent, sendCombatEvent, setCritDice, sheetOf, storeEvent, turnToHit, viewersFor, type CombatMember } from './combatEvents';
import { say } from './featureTurn';
import { attackerModifiers } from './hitFollowUps';
import { sidesOf } from './sides';
import { mapTokens } from './turnEconomy';

/** How long after its roll an attack takes help outside a fight. */
export const HELP_LASTS_MS = 10 * 60 * 1000;

export interface Help {
  characterId: string;
  /** The feature, as the card names it. */
  name: string;
  do: 'add' | 'straight';
  /** What it adds as the card lists it: `1d6`, `10`. */
  dice: string;
  /** Another creature's attack: how far away at most, where the feature says so. */
  other?: { feet?: number };
}

/** Said of a roll whose disadvantage cannot be taken off. */
export const NO_SUCH_ROLL = 'That roll had no disadvantage';
export const NO_ATTACK = 'There is no attack to help';
export const BY_HAND = "Another creature's check or save is counted by hand";

const refuse = (error: string) => ({ ok: false as const, error });
type Rolled = { ok: true; roll: { result: number; secret?: boolean | null } } | { ok: false };
type Breakdown = Parameters<typeof d20Mode>[0] & Parameters<typeof keptD20>[0];

/** The first d20 of a roll made with disadvantage and the one that counted; null for any other roll. */
export function firstOfTwo(breakdown: unknown): { first: number; kept: number } | null {
  const rolled = breakdown as Breakdown;
  const first = (rolled as Parameters<typeof keptD20>[0])?.rolls?.find((r) => r.type === 'dice' && r.sides === 20)?.results?.[0];
  const kept = keptD20(rolled);
  return d20Mode(rolled) === 'disadvantage' && typeof first === 'number' && kept !== null ? { first, kept } : null;
}

/** The last attack of another creature that is no enemy of this character's and that the member is sent, or null: there is none to help. */
export async function attackToHelp(member: CombatMember, characterId: string): Promise<string | null> {
  const { campaignId } = member;
  const rows = await prisma.combatEvent.findMany({
    where: { campaignId, unansweredAt: null, createdAt: { gt: new Date(Date.now() - HELP_LASTS_MS) }, ...(member.role !== 'GM' && { secret: false }) },
    orderBy: { createdAt: 'desc' }, take: 20, select: { id: true },
  });
  for (const { id } of rows) {
    const event = await readEvent(campaignId, id);
    if (event?.kind !== 'attack' || !event.actor || event.actor.characterId === characterId) continue;
    const sent = projectCombatEvent(event, (await viewersFor(campaignId, event, [member]))(member));
    if (!sent?.actor || 'masked' in sent.actor) continue;
    const tokens = await eventTokens(campaignId, event);
    const [actor, helper] = [tokens.find((t) => t.id === event.actor!.tokenId), tokens.find((t) => t.characterId === characterId)];
    if (!actor) continue;
    const sides = await sidesOf(campaignId, helper ? [actor, helper] : [actor]);
    if (!opposed(sides.get(actor.id), helper ? sides.get(helper.id) : 'party')) return id;
  }
  return null;
}

/** Why the help does not reach the attacker; null where it does. */
async function outOfReach(campaignId: string, event: CombatEvent, { characterId, name, other }: Help): Promise<string | null> {
  if (!other?.feet) return null;
  const table = await mapTokens(campaignId, event.actor!.mapId);
  const actor = table?.tokens.find((t) => t.id === event.actor!.tokenId);
  const own = table?.tokens.filter((t) => t.characterId === characterId) ?? [];
  if (!table || !actor || own.length === 0) return `${name} reaches ${other.feet} feet, and its user is not on the attacker's map`;
  const away = Math.min(...own.map((t) => tokenDistanceFt(t, actor, table)));
  return away > other.feet ? `${name} reaches ${other.feet} feet, and the attacker is ${away} feet away` : null;
}

/** Adds `help` to the attack `eventId`, or takes its disadvantage off, once `spend` has taken its cost; `spend` is given what the attack comes to without the disadvantage. */
export async function helpAttack<T extends Rolled>(io: Server, member: CombatMember, eventId: string, help: Help, spend: (total?: number) => Promise<T>): Promise<T | { ok: false; error: string }> {
  const { campaignId } = member;
  return oneAtATime(eventId, async () => {
    const event = await readEvent(campaignId, eventId);
    const actor = event ? (await eventTokens(campaignId, event)).find((t) => t.id === event.actor?.tokenId) : undefined;
    if (!event?.roll || !actor || event.kind !== 'attack' || (actor.characterId === help.characterId) === !!help.other) return refuse('That attack is not this character\'s');
    const sent = projectCombatEvent(event, (await viewersFor(campaignId, event, [member]))(member));
    if (!sent) return refuse('That attack is over');
    const settled = event.stage === 'resolved' || event.stage === 'applied';
    // Only a first d20 that makes a hit a critical one still changes it.
    const hit = sent.targets[0]?.outcome === 'hit';
    if (hit && (help.do === 'add' || !settled)) return refuse(NOT_MISSED);
    if (!ofThisTurn(campaignId, event)) return refuse('That attack is over');
    // Also said of one that waits on a reaction: its card does not tell that it does.
    if (!settled) return refuse('That attack is not settled yet');
    if (event.roll.dice?.some((d) => d.name === help.name)) return refuse(`${help.name} counts on that attack already`);
    const far = await outOfReach(campaignId, event, help);
    if (far) return refuse(far);
    // A hit goes on as its attacker's, whoever helped: their dice, and applied as theirs is.
    const attacker: CombatMember = help.other ? { campaignId, userId: event.missed?.by ?? member.userId, role: event.byPlayer ? 'PLAYER' : 'GM' } : member;
    if (help.do === 'add') {
      if (sent.roll?.face === 1) return refuse('A Natural 1 misses whatever is added');
      const spent = await spend();
      // A secret number adds nothing to a public card, whose total would show it.
      if (spent.ok && (!spent.roll.secret || event.secret)) await countOnAttack(io, attacker, event, { name: help.name, dice: help.dice, total: spent.roll.result, from: help.other ? 'dm' : 'sheet' });
      return spent;
    }
    const row = event.roll.rollId ? await prisma.diceRoll.findUnique({ where: { id: event.roll.rollId }, select: { breakdown: true } }) : null;
    const dice = firstOfTwo(row?.breakdown);
    // Another d20 counts since (a reroll): the two first dice say nothing any more.
    if (!dice || event.roll.mode !== 'disadvantage' || event.roll.face !== dice.kept) return refuse(NO_SUCH_ROLL);
    const [target] = event.targets;
    const mods = await attackerModifiers(campaignId, actor);
    const hitOn = (await eventTokens(campaignId, event)).find((t) => t.id === target?.creature.tokenId);
    const judged = attackResult({ total: event.roll.total - dice.kept + dice.first, face: dice.first }, typeof target?.ac === 'number' ? target.ac : null, hitOn && await critMinAgainst(campaignId, event, actor, hitOn, mods, dice.first), false);
    // A hit a reaction made a normal one stays that.
    const now = { ...judged, critical: judged.critical && !target?.reactions?.some((r) => r.normal) };
    if (hit && (!now.critical || target.critical)) return refuse(NOT_MISSED);
    const total = event.roll.total - dice.kept + dice.first;
    const spent = await spend(total);
    if (!spent.ok || (spent.roll.secret && !event.secret)) return spent;
    const { mode: _mode, ...roll } = event.roll;
    event.roll = { ...roll, total, face: dice.first };
    const lifted = target?.outcome === 'miss' && !event.denied && now.outcome === 'hit';
    if (now.critical && (lifted || (target?.outcome === 'hit' && !target.critical))) {
      target.critical = true;
      const sheet = event.missed ? await sheetOf(campaignId, actor) : null;
      if (event.missed && sheet) setCritDice(event.missed, mods, sheet.data);
      // shortcut: damage that is rolled already is not doubled; roll the critical dice here once a table asks for it.
      if (!event.missed) await say(io, campaignId, { id: help.characterId, userId: member.userId }, help.name, 'The attack is a critical hit now. Its damage was not rolled as one: add the critical dice by hand.', true);
    }
    if (lifted) {
      await turnToHit(io, attacker, event);
      return spent;
    }
    await storeEvent(campaignId, event);
    await sendCombatEvent(io, campaignId, event);
    return spent;
  });
}
