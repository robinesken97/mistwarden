// Added for Mistwarden on 2026-12-19 (P8).
/**
 * A push that a resolved combat event grants (`token.push` with `eventId`,
 * services/forcedMove.ts). SRD 5.1:
 * - Thunderwave: "On a failed save, a creature takes 2d8 thunder damage and is
 *   pushed 10 feet away from you."
 * - Gust of Wind: "Each creature that starts its turn in the line must succeed
 *   on a Strength saving throw or be pushed 15 feet away from you".
 * - Repelling Blast (Eldritch Invocation): "When you hit a creature with
 *   eldritch blast, you can push the creature up to 10 feet away from you in a
 *   straight line." Only where the caster's sheet lists the invocation.
 * - A feature's save that moves whoever fails it (model.ts FeatureSaveAttack `move`), away or toward.
 * (Shove pushes through its contest, turnEconomy.ts shovePush.)
 *
 * The event must be of now: in a fight, until its caster's own next turn
 * begins (combatEvent.ts casterTurnBegan), as a reaction card or a save may
 * keep it open past the caster's turn; outside one,
 * made outside a fight, within OUTSIDE_FIGHT_MS and before a later combat
 * event of the campaign, another ray of the same cast aside, is resolved or
 * applied (there are no turns to count).
 * The event must be resolved or applied and not cancelled by a reaction; the
 * target must be on the map named, with a failed save (or a hit); the push
 * goes away from the event's actor (or, for a feature's, toward it), at most the feet granted, once per event
 * and target. Who may send it is forcedMove.ts's rule: the DM, or the player
 * who controls the actor's token.
 *
 * A push that moves no square (a wall or a creature right behind it) does not
 * use the grant up: it may be tried again once the way is clear.
 */

import { prisma } from '../config/database';
import { collectSheetFeatures } from '../utils/featureEntries';
import { CombatEventSchema } from '../validators/combatEvent';
import { casterTurnBegan, type CombatEvent, type FightOrder } from '../utils/rules/effects/combatEvent';
import { getState } from '../websocket/initiativeState';

/** Outside a fight, how long after its event a push may still be made: there are no turns to count. */
export const OUTSIDE_FIGHT_MS = 60_000;

/** The table's clock as a grant is judged: whether a fight runs, its round and order, and the time now (ms). */
export interface GrantClock extends FightOrder {
  active: boolean;
  now: number;
  /** Outside a fight: a later combat event of the campaign, of another cast, has been resolved or applied since. */
  laterResolved?: boolean;
  /** The turns each combatant has begun (initiativeState.ts turnsBegun): with the event's count, what decides casterTurnBegan. */
  turnsBegun?: Readonly<Record<string, number>>;
}

/** Why the event is too old to push from now, or null. */
function tooOld(event: Pick<CombatEvent, 'round' | 'turn' | 'actor' | 'createdAt' | 'actorTurnsBegun'>, clock: GrantClock): string | null {
  if (clock.active) {
    if (event.round === null) return 'That push came before the fight: it can no longer be made.';
    if (casterTurnBegan({ round: event.round, turnTokenId: event.turn?.tokenId ?? null, casterTurnsBegun: event.actorTurnsBegun }, event.actor?.tokenId ?? '', clock)) return 'That push has passed: it holds until its caster\'s next turn begins.';
    return null;
  }
  if (event.round !== null) return 'That push was for a fight that is over.';
  if (clock.laterResolved) return 'That push has passed: another roll was resolved since.';
  if (clock.now - Date.parse(event.createdAt) > OUTSIDE_FIGHT_MS) return 'That push has passed: outside a fight, push within a minute of the spell.';
  return null;
}

export interface PushRule {
  /** The name the chat's line and the card give it. */
  source: string;
  feet: number;
  direction: 'away' | 'toward' | 'either';
  /** What the target's outcome must be. */
  on: 'fail' | 'hit';
  /** A feature the actor's sheet must list, lower case (an invocation). */
  feature?: string;
}

/** The spells whose event grants a push, by lower-case spell name. */
export const PUSH_RULES: Readonly<Record<string, PushRule>> = {
  thunderwave: { source: 'Thunderwave', feet: 10, direction: 'away', on: 'fail' },
  'gust of wind': { source: 'Gust of Wind', feet: 15, direction: 'away', on: 'fail' },
  'eldritch blast': { source: 'Repelling Blast', feet: 10, direction: 'away', on: 'hit', feature: 'repelling blast' },
};

const ruleOf = ({ spell, feature }: Pick<CombatEvent, 'spell' | 'feature'>): PushRule | undefined => (spell ? PUSH_RULES[spell.name.trim().toLowerCase()]
  : feature?.move ? { source: feature.name, feet: feature.move, direction: 'either', on: 'fail' } : undefined);

/** A push an event grants one target. */
export interface PushGrant extends PushRule {
  eventId: string;
  tokenId: string;
  /** The event's actor's token: the push goes away from it. */
  fromTokenId: string;
  /** The event is secret: the players' chat line names neither its spell nor its caster (forcedMove.ts). */
  secret?: true;
}

/**
 * The push this event grants this target, or the sentence why not. Pure:
 * `hasFeature` says whether the actor's sheet lists the rule's feature.
 */
export function grantIn(event: CombatEvent, tokenId: string, mapId: string, hasFeature: (feature: string) => boolean, clock: GrantClock): PushGrant | string {
  const rule = ruleOf(event);
  if (!rule) return 'That event pushes no creature.';
  if (event.stage !== 'resolved' && event.stage !== 'applied') return 'Its rolls are not all in yet.';
  const old = tooOld(event, clock);
  if (old) return old;
  if (event.reactions?.some((r) => r.cancels)) return 'A reaction stopped it: nothing is pushed.';
  if (!event.actor || event.actor.mapId !== mapId) return 'Its caster is not on this map.';
  const target = event.targets.find((t) => t.creature.tokenId === tokenId && t.creature.mapId === mapId);
  if (!target) return 'That creature is not one of its targets.';
  if (rule.on === 'fail' && target.outcome !== 'fail') return `${rule.source} pushes only a creature that fails its save.`;
  if (rule.on === 'hit' && target.outcome !== 'hit') return `${rule.source} pushes only a creature it hits.`;
  if (rule.feature && !hasFeature(rule.feature)) return `${event.actor.name} has no ${rule.source}.`;
  return { ...rule, eventId: event.id, tokenId, fromTokenId: event.actor.tokenId, ...(event.secret && { secret: true as const }) };
}

/**
 * Pushes made, by `eventId:tokenId`; the oldest forgotten past MADE_MAX.
 * shortcut: kept in this process's memory only, so a server restart (or a second server instance) offers an unmade
 * push whose caster's next turn has not begun again; the event itself is not written (services/combatEvents.ts is another
 * package's file). Store a `moved` consequence on the target, and read it here, once that file has a seam for it.
 */
const made = new Set<string>();
const MADE_MAX = 2000;
const key = (g: Pick<PushGrant, 'eventId' | 'tokenId'>) => `${g.eventId}:${g.tokenId}`;

export const pushMade = (g: Pick<PushGrant, 'eventId' | 'tokenId'>): boolean => made.has(key(g));

/** Mark it made; false where it already was (another push won the race). */
export function markPushMade(g: Pick<PushGrant, 'eventId' | 'tokenId'>): boolean {
  if (made.has(key(g))) return false;
  made.add(key(g));
  if (made.size > MADE_MAX) made.delete(made.values().next().value as string);
  return true;
}

/** Give it back: the push it was marked for did not happen. */
export const unmarkPush = (g: Pick<PushGrant, 'eventId' | 'tokenId'>): void => { made.delete(key(g)); };

/** Forget every push made (tests). */
export function clearPushesMade(): void {
  made.clear();
}

/** Read the stored event and the grant it gives (grantIn), or the sentence why not. */
export async function readGrant(campaignId: string, eventId: string, tokenId: string, mapId: string): Promise<PushGrant | string> {
  const row = await prisma.combatEvent.findUnique({ where: { id: eventId }, select: { campaignId: true, groupId: true, data: true, createdAt: true } });
  const parsed = row && row.campaignId === campaignId ? CombatEventSchema.safeParse(row.data) : null;
  if (!parsed?.success) return 'That event is not in this campaign.';
  const event = parsed.data;
  let features: string[] | null = null;
  const characterId = event.actor?.characterId;
  const rule = ruleOf(event);
  if (rule?.feature && characterId) {
    const sheet = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { data: true } });
    features = collectSheetFeatures(sheet?.data).map((f) => f.name.trim().toLowerCase());
  }
  const fight = getState(campaignId);
  // Outside a fight, a later event resolved or applied ends it (the next action at the table has happened), but not another ray of the same cast.
  const laterResolved = !fight.active && !!(await prisma.combatEvent.findFirst({
    where: {
      campaignId, id: { not: eventId }, createdAt: { gt: row!.createdAt },
      OR: (['resolved', 'applied'] as const).map((stage) => ({ data: { path: ['stage'], equals: stage } })),
      // `not` alone would skip the events of no group (SQL null).
      ...(row!.groupId && { AND: [{ OR: [{ groupId: null }, { groupId: { not: row!.groupId } }] }] }),
    },
    select: { id: true },
  }));
  return grantIn(event, tokenId, mapId, (feature) => !!features?.includes(feature), { ...fight, now: Date.now(), laterResolved });
}
