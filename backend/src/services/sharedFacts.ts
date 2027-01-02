// Added for Mistwarden on 2027-01-02.
/**
 * One fact of a creature's stat block for the players: its Armor Class, a resistance, a trait, its hit points as a word.
 *
 * The DM picks from what the creature has just now (`token.facts.get`) and shares one, or takes it back (`token.fact.share`). It is
 * kept on the token (`sharedFacts`), and who is sent the token whole is sent the fact in words beside it (utils/tokenMask.ts
 * factsSent): never the stat block, nor that there is more to know. A character's sheet is its own matter: only a creature with a stat
 * block of its own has facts here.
 */

import type { Server } from 'socket.io';
import { z } from 'zod';
import { prisma } from '../config/database';
import { entriesOf } from '../utils/creatureActions';
import { withMapsLocked } from '../utils/mapTokens';
import { readTokens, toJson } from '../utils/prisma-json';
import { DEFENSE_FACTS, hitPointWord, readSharedFacts, type SharedFact } from '../utils/tokenMask';
import { ChangedOnly } from '../websocket/changedOnly';
import type { Token } from '../websocket/shared';
import { isStatBlockCreature, sendMapNow } from './creatureCombat';
import { defensesShown } from './shownDefenses';

const MAX_FACTS = 40;
const id = z.string().min(1).max(100);
const text = z.string().min(1).max(300);
export const TokenFactsGetSchema = z.object({ mapId: id, tokenId: id }).strict();
export const TokenFactShareSchema = z.object({
  mapId: id, tokenId: id, shared: z.boolean(),
  fact: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('ac') }).strict(), z.object({ kind: z.literal('hp') }).strict(),
    z.object({ kind: z.enum(DEFENSE_FACTS), what: text }).strict(),
    z.object({ kind: z.literal('trait'), name: text, withText: z.literal(true).optional() }).strict(),
  ], { error: 'A fact is of the kind ac, hp, immunity, resistance, vulnerability, conditionImmunity or trait' }),
}).strict();
type Share = z.infer<typeof TokenFactShareSchema>;

/** A fact the DM may share: as it reads now, and whether the players have it. */
export interface FactOffered { fact: SharedFact; text: string; shared: boolean }
type Outcome = { ok: true; facts: FactOffered[] } | { ok: false; error: string };

const keyOf = (f: SharedFact): string => ('what' in f ? `${f.kind}:${f.what}` : f.kind === 'trait' ? `trait:${f.name}` : f.kind);

async function factsOf(campaignId: string, token: Token): Promise<FactOffered[]> {
  const { all } = await defensesShown(campaignId, token);
  const shared = new Map(readSharedFacts(token.sharedFacts).map((f) => [keyOf(f), f]));
  const ac = token.statBlock?.ac;
  const word = hitPointWord(token.hp);
  const now: Array<Omit<FactOffered, 'shared'>> = [
    ...(typeof ac === 'number' || (typeof ac === 'string' && ac) ? [{ fact: { kind: 'ac' as const }, text: String(ac) }] : []),
    ...(word ? [{ fact: { kind: 'hp' as const }, text: word }] : []),
    ...([['immunity', all.immunities], ['resistance', all.resistances], ['vulnerability', all.vulnerabilities], ['conditionImmunity', all.conditions]] as const)
      .flatMap(([kind, list]) => list.map((what) => ({ fact: { kind, what }, text: what }))),
    ...entriesOf(token.statBlock, 'traits').map(({ name }) => ({ fact: { kind: 'trait' as const, name }, text: name })),
  ];
  const held = new Set(now.map(({ fact }) => keyOf(fact)));
  // One shared while an effect gave it, and gone since: still told, so the DM can take it back.
  const past = [...shared.values()].filter((f) => !held.has(keyOf(f))).map((fact) => ({ fact, text: 'what' in fact ? fact.what : fact.kind === 'trait' ? fact.name : '' }));
  return [...now, ...past].map((f) => ({ ...f, fact: shared.get(keyOf(f.fact)) ?? f.fact, shared: shared.has(keyOf(f.fact)) }));
}

const NO_BLOCK = 'That token has no stat block of its own';

/** What the DM may share of a creature on a map. */
export async function offeredFacts(campaignId: string, mapId: string, tokenId: string): Promise<Outcome> {
  const map = await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
  const token = readTokens(map?.tokens ?? null).find((t) => t.id === tokenId);
  if (!token) return { ok: false, error: 'Token not found on this map' };
  return isStatBlockCreature(token) ? { ok: true, facts: await factsOf(campaignId, token) } : { ok: false, error: NO_BLOCK };
}

/** Share one, or take it back. The table is sent the map again, a player only where their copy changed. */
export async function shareFact(io: Server, campaignId: string, { mapId, tokenId, fact, shared }: Share): Promise<Outcome> {
  const offered = await offeredFacts(campaignId, mapId, tokenId);
  if (!offered.ok) return offered;
  const key = keyOf(fact);
  if (shared && !offered.facts.some((f) => keyOf(f.fact) === key)) return { ok: false, error: 'The creature has nothing of that kind' };
  const changed = new ChangedOnly();
  await changed.prime(() => sendMapNow(io, campaignId, mapId, 'players', changed));
  const refused = await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
    const tokens = readTokens(map?.tokens ?? null);
    const at = tokens.findIndex((t) => t.id === tokenId);
    if (!isStatBlockCreature(tokens[at])) return at < 0 ? 'Token not found on this map' : NO_BLOCK;
    const { sharedFacts, ...token } = tokens[at];
    const kept = readSharedFacts(sharedFacts).filter((f) => keyOf(f) !== key);
    if (shared && kept.length >= MAX_FACTS) return `At most ${MAX_FACTS} facts of one creature are shared`;
    const next = shared ? [...kept, fact] : kept;
    tokens[at] = { ...token, ...(next.length > 0 && { sharedFacts: next }) };
    await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    return null;
  });
  if (refused) return { ok: false, error: refused };
  await sendMapNow(io, campaignId, mapId, 'everyone', changed);
  return offeredFacts(campaignId, mapId, tokenId);
}
