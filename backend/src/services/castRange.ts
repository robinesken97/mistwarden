// Added for Mistwarden on 2027-01-01.
/**
 * A spell's range at a cast on creatures of the map (`combat.request` with a spell; SRD 5.1, Casting a Spell: Range):
 * a target farther than the range says is asked back or warned of, by the campaign's `effects` automation as a
 * missing material component is (castComponents.ts). `auto` refuses a player, `suggest` refuses with `anyway: true`,
 * `manual` warns; the DM may pass it in every mode.
 *
 * Nothing is judged where the map or the caster's token is missing, on a cast that is not aimed from the caster's
 * space (an area, a later turn of a running spell, a reaction, an opportunity attack) and on a range that is no
 * distance (Self, Sight, Unlimited). A creature the asker is not sent is judged by nobody here: the service refuses
 * it as one that is not there. The words name no creature and no distance.
 */

import { prisma } from '../config/database';
import { readTokens } from '../utils/prisma-json';
import { attackSpellRange } from '../utils/rules/effects/spellMods';
import { distantRange } from '../utils/rules/effects/castingOptions';
import { tokenDistanceFt, type ContextMap } from '../utils/rules/targetContext';
import type { CombatRequest } from '../utils/rules/effects/combatEvent';
import type { TurnFields } from '../validators/combatEvent';
import { GRID_FRAME_SELECT } from '../validators/maps';
import { spellRowOf, type CombatMember } from './combatEvents';
import { askedByToken } from './heldEntries';
import { campaignEffectsMode, seenBy } from './effects';
import { attackerModifiers } from './hitFollowUps';
import { canControlToken, canReadMap } from './permissions';
import { opportunityOf } from './reactions';

/** SRD 5.1's spells that attack or ask a save from a thing the spell made, not from the caster. */
const FROM_ELSEWHERE = new Set(['spiritual weapon', 'arcane sword', 'arcane hand', 'guardian of faith', 'faithful hound', 'flaming sphere', 'moonbeam', 'call lightning']);
/** Spells whose further targets are measured from the first one. */
const FIRST_TARGET_ONLY = new Set(['chain lightning']);

/** The feet a library range reaches from the caster; null where it names no distance. */
export function rangeFeet(range: string | null | undefined): number | null {
  const text = (range ?? '').trim();
  if (/^touch$/i.test(text)) return 5;
  const feet = /^(\d+)\s*(?:feet|foot|ft\.?)$/i.exec(text);
  if (feet) return Number(feet[1]);
  const miles = /^(\d+)\s*miles?$/i.exec(text);
  return miles ? Number(miles[1]) * 5280 : null;
}

/** `range`: the question is this one, answered with `beyondRange`, so that no other yes answers it. */
export type CastRange = { ok: true; warning?: string } | { ok: false; error: string; anyway?: true; range?: true };

export async function castRange(member: CombatMember, request: CombatRequest & TurnFields): Promise<CastRange> {
  const pass: CastRange = { ok: true };
  const { campaignId } = member;
  const spell = request.spell;
  if (!spell || request.actorTokenId === null || request.goesOn || (request.kind === 'save' && request.area)) return pass;
  if (request.kind === 'attack' && request.reaction) return pass;
  const name = spell.name.trim().toLowerCase();
  if (FROM_ELSEWHERE.has(name)) return pass;
  const ids = (request.kind === 'attack' ? [request.targetTokenId] : request.targetTokenIds).slice(0, FIRST_TARGET_ONLY.has(name) ? 1 : undefined);
  if (ids.length === 0) return pass;
  const chance = opportunityOf(campaignId, request.actorTokenId);
  if (chance && ids.includes(chance.moverId)) return pass;

  const map = await prisma.map.findFirst({
    where: { id: request.mapId, campaignId },
    select: { ...GRID_FRAME_SELECT, tokens: true, feetPerSquare: true, diagonalRule: true, campaign: { select: { gameSystem: true, currentMapId: true } } },
  });
  if (!map || (map.campaign.gameSystem ?? 'FIFTH_EDITION') !== 'FIFTH_EDITION' || !(map.gridSize > 0) || !canReadMap(member.role, request.mapId, map.campaign.currentMapId)) return pass;
  const tokens = readTokens(map.tokens);
  const actor = tokens.find((t) => t.id === request.actorTokenId);
  if (!actor || !canControlToken(member.role, actor, member.userId)) return pass;
  const gm = member.role === 'GM';
  const sent = gm ? null : (await seenBy(campaignId, [{ userId: member.userId, role: 'PLAYER' }])).get(member.userId)?.sent;
  const targets = ids.flatMap((id) => (gm || sent?.has(id) ? tokens.find((t) => t.id === id) ?? [] : []));
  if (targets.length !== ids.length) return pass;

  const row = await spellRowOf(campaignId, await askedByToken(campaignId, spell, gm, actor.characterId));
  // A spell with an area is aimed at a point within its range: its creatures may stand farther.
  if (!row || row.area) return pass;
  let range: string | null = row.range;
  if (row.attackType) range = attackSpellRange(range, await attackerModifiers(campaignId, actor)) ?? null;
  if (request.casting?.metamagic?.includes('Distant Spell')) range = distantRange(range) ?? range;
  const reaches = rangeFeet(range);
  if (reaches === null) return pass;
  const frame: ContextMap = { ...map, feetPerSquare: map.feetPerSquare ?? 5, diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat', gridType: map.gridType as ContextMap['gridType'], tokens: [] };
  if (!targets.some((t) => t.id !== actor.id && tokenDistanceFt(actor, t, frame) > reaches)) return pass;

  const words = `Out of range: ${spell.name} reaches ${reaches} ft`;
  const mode = await campaignEffectsMode(campaignId);
  if (mode === 'manual' || (request.beyondRange && (gm || mode === 'suggest'))) return { ok: true, warning: words };
  return { ok: false, error: words, ...((gm || mode === 'suggest') && { anyway: true as const, range: true as const }) };
}
