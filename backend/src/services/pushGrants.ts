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
 * (Shove pushes through its contest, turnEconomy.ts shovePush.)
 *
 * The event must be resolved or applied and not cancelled by a reaction; the
 * target must be on the map named, with a failed save (or a hit); the push
 * goes away from the event's actor, at most the feet granted, once per event
 * and target. Who may send it is forcedMove.ts's rule: the DM, or the player
 * who controls the actor's token.
 *
 * shortcut: the pushes made are remembered in memory, so a server restart
 * offers an unmade one again for an event still open; the event itself is
 * not written (services/combatEvents.ts is another package's file). Store a
 * `moved` consequence on the target once that file has a seam for it.
 */

import { prisma } from '../config/database';
import { collectSheetFeatures } from '../utils/featureEntries';
import { CombatEventSchema } from '../validators/combatEvent';
import type { CombatEvent } from '../utils/rules/effects/combatEvent';

export interface PushRule {
  /** The name the chat's line and the card give it. */
  source: string;
  feet: number;
  direction: 'away' | 'toward';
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

/** A push an event grants one target. */
export interface PushGrant extends PushRule {
  eventId: string;
  tokenId: string;
  /** The event's actor's token: the push goes away from it. */
  fromTokenId: string;
}

/**
 * The push this event grants this target, or the sentence why not. Pure:
 * `hasFeature` says whether the actor's sheet lists the rule's feature.
 */
export function grantIn(event: CombatEvent, tokenId: string, mapId: string, hasFeature: (feature: string) => boolean): PushGrant | string {
  const rule = event.spell ? PUSH_RULES[event.spell.name.trim().toLowerCase()] : undefined;
  if (!rule) return 'That event pushes no creature.';
  if (event.stage !== 'resolved' && event.stage !== 'applied') return 'Its rolls are not all in yet.';
  if (event.reactions?.some((r) => r.cancels)) return 'A reaction stopped it: nothing is pushed.';
  if (!event.actor || event.actor.mapId !== mapId) return 'Its caster is not on this map.';
  const target = event.targets.find((t) => t.creature.tokenId === tokenId && t.creature.mapId === mapId);
  if (!target) return 'That creature is not one of its targets.';
  if (rule.on === 'fail' && target.outcome !== 'fail') return `${rule.source} pushes only a creature that fails its save.`;
  if (rule.on === 'hit' && target.outcome !== 'hit') return `${rule.source} pushes only a creature it hits.`;
  if (rule.feature && !hasFeature(rule.feature)) return `${event.actor.name} has no ${rule.source}.`;
  return { ...rule, eventId: event.id, tokenId, fromTokenId: event.actor.tokenId };
}

/** Pushes made, by `eventId:tokenId`; the oldest forgotten past MADE_MAX. */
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
  const row = await prisma.combatEvent.findUnique({ where: { id: eventId }, select: { campaignId: true, data: true } });
  const parsed = row && row.campaignId === campaignId ? CombatEventSchema.safeParse(row.data) : null;
  if (!parsed?.success) return 'That event is not in this campaign.';
  const event = parsed.data;
  let features: string[] | null = null;
  const characterId = event.actor?.characterId;
  const rule = event.spell ? PUSH_RULES[event.spell.name.trim().toLowerCase()] : undefined;
  if (rule?.feature && characterId) {
    const sheet = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { data: true } });
    features = collectSheetFeatures(sheet?.data).map((f) => f.name.trim().toLowerCase());
  }
  return grantIn(event, tokenId, mapId, (feature) => !!features?.includes(feature));
}
