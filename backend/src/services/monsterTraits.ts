// Added for Mistwarden on 2026-12-25.
/**
 * What a stat block creature's traits do by themselves (SRD 5.1): as a creature's turn starts near it (Stench, a petrifying
 * gaze) and as it dies (Death Burst). utils/creatureRiders.ts reads the traits; `when` says which act.
 *
 * - `onTraitTurn` runs as a turn begins (services/effectClock.ts onTurnChange), `onTraitDeath` where a hit takes a token to 0
 *   hit points (websocket/handlers/damage.ts damageToken; a value the DM types is no hit).
 * - A save goes through services/areaZones.ts zoneDamage, over an area that is never stored: the save, half damage, the condition
 *   on the effect clock and who reads which roll are a zone's, by the campaign's `effects` automation. A death is only said to
 *   the DM in `suggest` and `manual`.
 * - Only said to the DM, for them to judge and roll: a gaze (its owner chooses, and sight and averted eyes are the table's), a
 *   save the text ties to anything else, and a trait whose consequence no area holds. Not while the text wants the creature able
 *   to act and it is incapacitated.
 * - A creature the players do not know of never acts by itself: a hidden one, or one that somebody who is sent the saving
 *   creature is not sent whole (`openly`), is the DM's to run. What a player reads of any other names neither the trait nor its creature: the condition
 *   ("Poisoned"), or `EXPLOSION` for damage alone.
 * - Safe for 24 hours after a success: a DM-only effect on the creature, from that one source.
 */

import { createHash } from 'crypto';
import type { Server } from 'socket.io';
import type { MapArea } from '@prisma/client';
import { prisma } from '../config/database';
import { entriesOf } from '../utils/creatureActions';
import { followUpEffectName, ridersOf, type CreatureRider } from '../utils/creatureRiders';
import { heldEffectsOn, immuneConditions } from '../utils/sheetConditions';
import { ABILITY_LABELS } from '../utils/rules/fifthEdition';
import type { Effect } from '../utils/rules/effects/model';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { tokenCentre, type GridFrame } from '../utils/tokenCentre';
import type { Token } from '../websocket/shared';
import { getState as getCombatState } from '../websocket/initiativeState';
import { bestEffort } from '../websocket/utils';
import { unstoredArea, zoneDamage, type ZoneRow } from './areaZones';
import { isStatBlockCreature } from './creatureCombat';
import { gmRoller } from './dice';
import { tell, type HookRow } from './effectClock';
import { applyEffect, campaignEffectsMode, inForce } from './effects';
import { playersSeeing } from './forcedMove';
import { canReact } from './reactions';
import { mapTokens, tokenSheet } from './turnEconomy';

type TraitMap = NonNullable<Awaited<ReturnType<typeof mapTokens>>>;
/** A trait's save with the text of the entry no field holds. */
interface Trait { rider: CreatureRider; unread: string[] }

const EXPLOSION = 'Explosion';

/** The traits of a creature that ask a save within some feet at this moment. */
function traitsAt(token: Token, when: NonNullable<CreatureRider['when']>): Trait[] {
  if (!isStatBlockCreature(token)) return [];
  return entriesOf(token.statBlock, 'traits').flatMap((entry) => {
    const { riders, unread } = ridersOf(entry);
    return riders.filter((r) => r.when === when && r.save && r.area?.shape === 'radius' && r.area.feet).map((rider) => ({ rider, unread }));
  });
}

const isUp = (t: Token) => !(t.hp && t.hp.current <= 0);
/** A creature that can still save: a stat block's is dead at 0 hit points, a character is not. */
const canBeMet = (t: Token, source: Token) => t.id !== source.id && t.type !== 'object' && t.layer === source.layer && (!!t.characterId || isUp(t));
const inReach = (source: Token, token: Token, map: TraitMap, { rider }: Trait) => tokenDistanceFt(source, token, map) <= rider.area!.feet!;

/** The area's id stands in the source of the effect it gives, which players are sent: it names neither the creature nor the trait. */
const areaId = (source: Token, { name }: CreatureRider): string => `trait-${createHash('sha256').update(`${source.id}|${name}`).digest('hex').slice(0, 24)}`;

/** The area a rider acts as; null where an area cannot hold what it gives. */
function areaOf(mapId: string, map: TraitMap, source: Token, rider: CreatureRider): MapArea | null {
  const { save, conditions, damage, duration, repeatSave } = rider;
  if (conditions.length > 1 || damage.length > 2 || rider.ongoingDamage.length || rider.hpMaxReduction || rider.scoreReduction || rider.curse || rider.targetFilter || rider.maxSize) return null;
  if (repeatSave && (repeatSave.once || repeatSave.at !== 'turnEnd')) return null;
  // The clock counts as the creature's own turn starts (areaConditions.ts): "until the start of its next turn" is one round.
  const rounds = !duration ? null : 'rounds' in duration ? duration.rounds : 'of' in duration && duration.until === 'turnStart' && duration.of === 'target' ? 1 : undefined;
  if (rounds === undefined || (repeatSave && !rounds)) return null;
  const [first, second] = damage.map((d) => ({ dice: d.dice ?? String(d.average), type: d.type }));
  const onSave = save!.half ? 'half' : 'none';
  return {
    ...unstoredArea(mapId, areaId(source, rider), source, tokenCentre(source, map as GridFrame), rider.area!.feet!),
    saveAbility: save!.ability, saveDc: save!.dc,
    ...(first && { damage: first.dice, damageType: first.type, damageOnSave: onSave }),
    ...(second && { extraDamage: second.dice, extraDamageType: second.type, extraDamageOnSave: onSave }),
    ...(conditions.length > 0 && { condition: conditions[0], conditionLasts: repeatSave ? 'save' : rounds ? 'rounds' : 'removed', conditionRounds: rounds, conditionSave: repeatSave ? save!.ability : null }),
  };
}

const effectOf = (trait: string): Effect => ({ name: trait, source: { kind: 'feature', name: trait }, modifiers: [] });
/** A line for the DMs alone, on the creature it is about. */
const say = (io: Server, campaignId: string, token: Token, trait: string, text: string) => {
  const row: HookRow = { id: `statblock:${token.id}:${trait}`, targetTokenId: token.id, targetCharacterId: null, sourceCharacterId: null, sourceTokenId: null, hidden: true };
  return tell(io, campaignId, row, effectOf(trait), `${trait}: ${text}`, null);
};

/** "Constitution saving throw, DC 10: poisoned on a failure". */
function wordsOf({ save, damage, conditions, repeatSave }: CreatureRider): string {
  const dealt = damage.map((d) => `${d.dice ?? d.average} ${d.type} damage`).join(' and ');
  const gives = [...(dealt ? [`${dealt}${save!.half ? ', half on a success' : ' on a failure'}`] : []), ...(conditions.length ? [`${conditions.join(' and ')} on a failure`] : [])];
  return `${ABILITY_LABELS[save!.ability]} saving throw, DC ${save!.dc}: ${gives.join('; ')}${repeatSave ? ', and it saves again each turn' : ''}`;
}

/**
 * Whether the players may see that this creature acts on that one: it is not hidden, and every player and spectator who is
 * sent the other, if only as a shape, is sent it whole. They read the other's rolls and condition, whoever plays it.
 */
async function openly(campaignId: string, source: Token, token: Token): Promise<boolean> {
  if (source.visible === false) return false;
  const { seen } = await playersSeeing(campaignId, token.id);
  return [...seen.values()].every((s) => !s.sent.has(token.id) || s.tokenIds.has(source.id));
}

const immunityName = (trait: string) => `Immune to ${trait}`;
const targetOf = (token: Token) => (token.characterId ? { targetCharacterId: token.characterId } : { targetTokenId: token.id });

/** Whether the creature is safe from this trait of this source: it succeeded within a day, or its condition does nothing to it. */
async function isSafe(campaignId: string, source: Token, token: Token, { immuneRounds, name, conditions, damage }: CreatureRider): Promise<boolean> {
  if (immuneRounds && await prisma.activeEffect.count({
    where: { ...inForce(campaignId), ...targetOf(token), sourceTokenId: source.id, effect: { path: ['name'], equals: immunityName(name) } },
  }) > 0) return true;
  if (damage.length > 0 || conditions.length === 0) return false;
  const immune = immuneConditions(conditions, {
    sheet: await tokenSheet(campaignId, token), statBlock: token.statBlock,
    applied: await heldEffectsOn(prisma, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id }),
  });
  return immune.length === conditions.length;
}

async function rememberSuccess(io: Server, campaignId: string, source: Token, token: Token, { name, immuneRounds }: CreatureRider): Promise<void> {
  const gm = await gmRoller(campaignId);
  if (!gm || !immuneRounds) return;
  await applyEffect(io, { ...gm, role: 'GM' }, {
    targets: [{ tokenId: token.id }], sourceTokenId: source.id, clockTokenId: token.id, hidden: true,
    effect: { ...effectOf(name), name: immunityName(name), duration: { rounds: immuneRounds }, tone: 'neutral' },
  });
}

/** The save itself, as a zone's. */
async function runSave(io: Server, campaignId: string, area: MapArea, source: Token, token: Token, rider: CreatureRider): Promise<void> {
  const name = rider.conditions.length > 0 ? followUpEffectName(rider.conditions) : EXPLOSION;
  const row: ZoneRow = { targetCharacterId: null, targetTokenId: null, ...targetOf(token), hidden: token.visible === false, effect: { name } };
  let passed: boolean | null = null;
  await zoneDamage(io, campaignId, area, row, token, source, rider.when === 'turnStart' ? 'turnStart' : 'appear', undefined, undefined, false, (judged) => { passed = judged; });
  if (passed) await rememberSuccess(io, campaignId, source, token, rider);
}

/** The turn of `change.next` begins: what stands near it asks its saves of it. Never throws. */
export async function onTraitTurn(io: Server, campaignId: string, change: { next: string | null }): Promise<void> {
  if (!change.next) return;
  await bestEffort('traits.turn', async () => {
    const mapId = getCombatState(campaignId).combatants.find((c) => c.tokenId === change.next)?.mapId;
    const map = mapId ? await mapTokens(campaignId, mapId) : null;
    const token = map?.tokens.find((t) => t.id === change.next);
    if (!mapId || !map || !token) return;
    for (const source of map.tokens) {
      if (!isUp(source) || !canBeMet(token, source)) continue;
      for (const trait of traitsAt(source, 'turnStart').filter((t) => inReach(source, token, map, t))) {
        await bestEffort('traits.turn.one', async () => {
          const { rider } = trait;
          const provisos = rider.provisos ?? [];
          if (provisos.some((p) => /\bincapacitated\b/i.test(p)) && !canReact(source)) return;
          if (await isSafe(campaignId, source, token, rider)) return;
          const area = rider.forces || provisos.length > 0 ? null : areaOf(mapId, map, source, rider);
          const starts = `${token.name} starts its turn within ${rider.area!.feet} feet of ${source.name}.`;
          if (!area || !(await openly(campaignId, source, token))) {
            const judge = [...(rider.forces ? [`${source.name} may force it`] : []), ...provisos, ...(rider.forces ? ['the creature may avert its eyes'] : [])];
            return say(io, campaignId, token, rider.name, `${starts} ${wordsOf(rider)}.${judge.length ? ` You judge: ${judge.join('; ')}.` : ''} Roll it by hand.`);
          }
          await say(io, campaignId, token, rider.name, starts);
          await runSave(io, campaignId, area, source, token, rider);
        });
      }
    }
  });
}

/** A hit took this token to 0 hit points and killed it: what it does as it dies, once, over the creatures in reach. `token` as it stood before the hit. Never throws. */
export async function onTraitDeath(io: Server, campaignId: string, mapId: string, token: Token): Promise<void> {
  const traits = traitsAt(token, 'death');
  if (traits.length === 0) return;
  await bestEffort('traits.death', async () => {
    const map = await mapTokens(campaignId, mapId);
    if (!map) return;
    const mode = await campaignEffectsMode(campaignId);
    for (const trait of traits) {
      const { rider, unread } = trait;
      const met = map.tokens.filter((t) => canBeMet(t, token) && inReach(token, t, map, trait));
      const area = mode === 'auto' && !rider.provisos?.length ? areaOf(mapId, map, token, rider) : null;
      const own: Token[] = [];
      const hand: Token[] = [];
      for (const t of met) (area && await openly(campaignId, token, t) ? own : hand).push(t);
      const names = (list: readonly Token[]) => list.map((t) => t.name).join(', ');
      const text = [
        `${token.name} dies.`, met.length === 0 ? `No creature within ${rider.area!.feet} feet.` : `${wordsOf(rider)}.`,
        ...(own.length ? [`Rolled for ${names(own)}.`] : []), ...(hand.length ? [`Roll by hand for ${names(hand)}.`] : []),
        ...unread.map((u) => `${u.replace(/\.$/, '')}.`),
      ];
      await say(io, campaignId, token, rider.name, text.join(' '));
      for (const t of own) await bestEffort('traits.death.one', () => runSave(io, campaignId, area!, token, t, rider));
    }
  });
}
