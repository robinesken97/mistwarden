/**
 * The DM puts a disease, a poison or a madness on a creature and steps it on
 * (utils/afflictions.ts has the data and the rules). Each is one effect row
 * (services/effects.ts), so who sees it, its conditions and its end are an
 * effect's: a hidden row is sent to no player and its save is secret, the DM
 * or anyone who may end an effect on the creature ends a visible one, and its
 * state is in `effect.source.id`. Nothing advances by itself: as time passes the
 * DM is told which saves are due (services/timePassing.ts dueSaves).
 *
 * Immunity (SRD 5.1) keeps one off: to disease, to being poisoned or to poison
 * damage, a petrified creature to both, and a gnome to Cackle Fever. One already
 * in a creature that is petrified is "suspended, not neutralized": its clock
 * stands (suspendedRows, services/effectClock.ts) and it is not stepped on; both go
 * on once the petrification ends.
 */

import type { Server } from 'socket.io';
import type { ActiveEffect, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { rollDice } from '../utils/dice-parser';
import { readTokens } from '../utils/prisma-json';
import { heldEffectsOn, immuneConditions, sheetConditions } from '../utils/sheetConditions';
import { collectModifiers } from '../utils/rules/effects/evaluate';
import { damageAfterDefenses, statBlockDefenses } from '../utils/rules/effects/res';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import {
  MADNESS, afflictionById, afflictionEffect, afterPoisonSave, afterRest, isPoisonOrDisease, madnessRow, poisonLasts, readStateId, roundsOf, saveOwed, startState,
  type Affliction, type SaveResult,
} from '../utils/afflictions';
import type { AfflictionAdvance, AfflictionApply } from '../validators/afflictions';
import { applyEffect, endRows, resendEffects, resolveTargets, type EffectMember, type EffectOutcome } from './effects';
import { clearEffectConditions, effectConditions, setEffectConditions, type EndedRow } from './effectConditions';
import { rollOneDie, rollRowSave, saveTags } from './effectClock';
import { dropSaveClock } from './timePassing';

type Creature = AfflictionApply['targets'][number];
type Resolved = { characterId: string } | { tokenId: string };

/** What became of one creature. `id`: the effect row, none where nothing lasts or it is immune. */
export interface AfflictedTarget {
  target: Resolved;
  id?: string;
  immune?: string;
  text: string[];
}

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** The features whose SRD text is "immune to disease and poison"; their mappings carry the poison damage alone. */
const DISEASE_AND_POISON = ['Purity of Body', "Nature's Ward"];

interface Immunities {
  /** Why it can't catch a disease, be poisoned, or be harmed by poison; null where it can. */
  disease: string | null;
  poisoned: string | null;
  poisonDamage: string | null;
  gnome: boolean;
  /** A character of another game system. */
  otherSystem: boolean;
}

async function immunitiesOf(campaignId: string, target: Resolved): Promise<Immunities> {
  const applied = await heldEffectsOn(prisma, campaignId, target);
  let sheet: unknown;
  let statBlock: unknown;
  let conditions: string[];
  let otherSystem = false;
  let gnome: boolean;
  if ('characterId' in target) {
    const character = await prisma.character.findFirst({ where: { id: target.characterId, campaignId }, select: { data: true, gameSystem: true } });
    otherSystem = !!character && character.gameSystem !== 'FIFTH_EDITION';
    sheet = character ? sheetAsRead(character.gameSystem, character.data) : undefined;
    conditions = sheetConditions(character?.gameSystem ?? null, sheet);
    gnome = /\bgnome\b/i.test(String((sheet as { race?: unknown } | undefined)?.race ?? ''));
  } else {
    const maps = await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } });
    const token = maps.flatMap((m) => readTokens(m.tokens)).find((t) => t.id === target.tokenId);
    statBlock = token?.statBlock;
    conditions = Array.isArray(token?.conditions) ? token.conditions : [];
    gnome = /\bgnome\b/i.test(String((statBlock as { type?: unknown } | undefined)?.type ?? ''));
  }
  const mods = [...collectModifiers({ sheet, applied: applied.map((a) => a.effect) }), ...statBlockDefenses(statBlock).modifiers];
  const both = mods.find((m) => DISEASE_AND_POISON.includes(m.effectName))?.effectName
    ?? (conditions.some((c) => c.toLowerCase() === 'petrified') ? 'Petrified' : null);
  const immune = immuneConditions(['disease', 'poisoned'], { sheet, statBlock, applied });
  const by = (condition: string) => immune.find((i) => i.condition === condition)?.sources.join(', ') ?? null;
  const damage = damageAfterDefenses(1, 'poison', false, mods);
  return {
    disease: both ?? by('disease'),
    poisoned: both ?? by('poisoned'),
    poisonDamage: both ?? (damage.level === 'immunity' ? damage.sources.join(', ') : null),
    gnome,
    otherSystem,
  };
}

/** What makes a creature immune to disease, by name; null where nothing does. */
export const diseaseImmunity = async (campaignId: string, target: Resolved): Promise<string | null> => (await immunitiesOf(campaignId, target)).disease;

/** Of these rows, the ids of the poisons and diseases on a creature that is petrified now: their clocks and hooks stand still. */
export async function suspendedRows(tx: Prisma.TransactionClient | typeof prisma, campaignId: string, rows: ReadonlyArray<Pick<ActiveEffect, 'id' | 'targetCharacterId' | 'targetTokenId' | 'effect'>>): Promise<string[]> {
  const candidates = rows.filter((r) => isPoisonOrDisease(readEffects([r.effect])?.[0]));
  if (candidates.length === 0) return [];
  const petrified = (conditions: readonly unknown[] | undefined) => (conditions ?? []).some((c) => typeof c === 'string' && c.trim().toLowerCase() === 'petrified');
  const stone = new Set<string>();
  const characterIds = candidates.flatMap((r) => r.targetCharacterId ?? []);
  if (characterIds.length > 0) {
    for (const c of await tx.character.findMany({ where: { id: { in: characterIds }, campaignId }, select: { id: true, gameSystem: true, data: true } })) {
      if (petrified(sheetConditions(c.gameSystem, sheetAsRead(c.gameSystem, c.data)))) stone.add(c.id);
    }
  }
  if (candidates.some((r) => r.targetTokenId)) {
    const maps = await tx.map.findMany({ where: { campaignId }, select: { tokens: true } });
    for (const t of maps.flatMap((m) => readTokens(m.tokens))) if (petrified(t.conditions)) stone.add(t.id);
  }
  return candidates.filter((r) => stone.has((r.targetCharacterId ?? r.targetTokenId)!)).map((r) => r.id);
}

/** Why the affliction does not take on this creature, or null; a poison may still hurt where it can't poison. */
function refusalFor(affliction: Affliction, immune: Immunities): string | null {
  if (immune.otherSystem) return 'Not a 5E character';
  if (affliction.kind === 'disease') {
    if (immune.disease) return `Immune to disease (${immune.disease})`;
    return affliction.id === 'cackle-fever' && immune.gnome ? 'Gnomes are immune to Cackle Fever' : null;
  }
  if (affliction.kind !== 'poison') return null;
  const conditionBlocked = !affliction.conditions.includes('poisoned') || !!immune.poisoned;
  const damageBlocked = !affliction.damage || !!immune.poisonDamage;
  if (!conditionBlocked || !damageBlocked) return null;
  return `Immune (${[...new Set([immune.poisoned, immune.poisonDamage].filter(Boolean))].join(', ')})`;
}

const onTarget = (t: Resolved) => ('characterId' in t ? { targetCharacterId: t.characterId } : { targetTokenId: t.tokenId });

async function carries(campaignId: string, target: Resolved, affliction: Affliction): Promise<boolean> {
  const rows = await prisma.activeEffect.findMany({ where: { campaignId, ...onTarget(target) }, select: { effect: true } });
  return rows.some((r) => readStateId(readEffects([r.effect])?.[0]?.source.id)?.affliction.id === affliction.id);
}

/** Put one effect on one creature through the table's apply; its row's id. */
async function put(io: Server, member: EffectMember, target: Creature, effect: Effect, hidden: boolean): Promise<EffectOutcome<{ id: string }>> {
  const outcome = await applyEffect(io, member, { targets: [target], effect, hidden });
  if (!outcome.ok) return outcome;
  // The table's own guard against a double tap answered with the row already there.
  return outcome.created.length ? { ok: true, id: outcome.created[0] } : refuse('That was applied a moment ago');
}

/**
 * End a row and, where `effect` is given, put a new one in its place, in one transaction: a refused create
 * leaves the old row as it was. The new row is the old one with the new effect, the conditions it set still
 * its own, so none comes off in between and one the DM unticked stays off. Null where the row is gone (of two
 * requests for the same step, one finds it so).
 */
async function replaceRow(io: Server, campaignId: string, rowId: string, effect: Effect | null): Promise<{ id?: string } | null> {
  const ended: EndedRow[] = [];
  const made = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "ActiveEffect" WHERE id = ${rowId} FOR UPDATE`;
    const old = await tx.activeEffect.findFirst({ where: { id: rowId, campaignId } });
    if (!old) return null;
    if (!effect) {
      await endRows(tx, { id: rowId, campaignId }, ended);
      return { added: false };
    }
    await tx.activeEffect.delete({ where: { id: rowId } });
    const { id: _id, createdAt: _createdAt, control: _control, effect: was, ...kept } = old;
    const row = await tx.activeEffect.create({ data: { ...kept, effect: effect as unknown as Prisma.InputJsonValue } });
    const before = effectConditions(readEffects([was])?.[0]);
    return { id: row.id, added: effectConditions(effect).some((c) => !before.includes(c)) };
  });
  if (!made) return null;
  await resendEffects(campaignId, io);
  await clearEffectConditions(ended);
  // Only a condition the old effect did not give is new to the creature (Sight Rot reaching -5).
  if (made.id && made.added) await setEffectConditions(io, campaignId, [made.id]);
  return { id: made.id };
}

/** What Sight Rot leaves behind: blinded until magic restores the sight, no longer the disease (no `source.id`). */
function blindnessLeft(name: string): { effect: Effect; text: string[] } {
  return {
    effect: { name: `Blinded (${name})`, source: { kind: 'condition', name }, modifiers: [{ kind: 'condition', condition: 'blinded' }], duration: { until: 'manual' }, tone: 'harmful' },
    text: ['It stays blinded until magic such as Lesser Restoration or Heal restores its sight: end the effect then.'],
  };
}

/** The DM puts an affliction on creatures. An immune one, or one that has it already, is answered so and the rest go on. */
export async function applyAffliction(io: Server, member: EffectMember, data: AfflictionApply): Promise<EffectOutcome<{ targets: AfflictedTarget[] }>> {
  if (member.role !== 'GM') return refuse('Only the DM can apply a disease, poison or madness');
  const affliction = afflictionById(data.affliction);
  if (!affliction) return refuse('Unknown affliction');
  const resolved = await resolveTargets(member, data.targets);
  if (!resolved.ok) return resolved;
  const hidden = data.hidden ?? (affliction.kind === 'disease' || affliction.id === 'midnight-tears');

  const targets: AfflictedTarget[] = [];
  for (const t of resolved.targets) {
    const target: Resolved = 'characterId' in t ? { characterId: t.characterId } : { tokenId: t.tokenId };
    const immune = await immunitiesOf(member.campaignId, target);
    const refusal = refusalFor(affliction, immune);
    if (refusal) { targets.push({ target, immune: refusal, text: [refusal] }); continue; }
    // Madness adds up (a new flaw each time); a disease or a poison is had or not.
    if (affliction.kind !== 'madness' && (await carries(member.campaignId, target, affliction))) {
      targets.push({ target, text: [`Already has ${affliction.name}.`] });
      continue;
    }

    const roll = affliction.kind === 'madness' ? data.roll ?? rollOneDie(100) : undefined;
    const state = startState(affliction, {
      incubating: data.incubating, failedByFive: data.failedByFive, roll,
      ...(affliction.kind === 'madness' && madnessRow(affliction, roll!)?.blindedOrDeafened && { senseRoll: rollOneDie(4) }),
    });
    let rounds: number | undefined;
    const rolled: string[] = [];
    if (affliction.kind === 'madness' && affliction.lasts) {
      const amount = rollOneDie(affliction.lasts.die) * affliction.lasts.times;
      rounds = roundsOf(amount, affliction.lasts.unit);
      rolled.push(`Lasts ${amount} ${affliction.lasts.unit}.`);
    }
    if (affliction.kind === 'poison' && affliction.duration && 'hours' in affliction.duration) {
      const { count, sides } = affliction.duration.hours;
      const hours = rollDice(`${count}d${sides}`).total;
      rounds = roundsOf(hours, 'hours');
      rolled.push(`Lasts ${hours} hours.`);
    }
    // Cured and caught anew: its day starts over.
    await dropSaveClock(member.campaignId, target, affliction.id);
    const built = afflictionEffect(affliction, state, rounds);
    const text = [...built.text, ...rolled];

    // A poison that only hurts, or one that can't poison this creature: told, nothing stays on it.
    if (affliction.kind === 'poison' && (!poisonLasts(affliction) || (immune.poisoned && affliction.conditions.includes('poisoned')))) {
      targets.push({ target, text: immune.poisoned && affliction.conditions.length ? [...text, `Immune to being poisoned (${immune.poisoned}): only the damage counts.`] : text });
      continue;
    }
    if (affliction.kind === 'poison' && immune.poisonDamage && affliction.damage) text.push(`Immune to poison damage (${immune.poisonDamage}).`);
    const made = await put(io, member, target, built.effect, hidden);
    targets.push(made.ok ? { target, id: made.id, text } : { target, text: [made.error] });
  }
  return { ok: true, targets };
}

export interface Advanced {
  recovered: boolean;
  /** The row that stands for the new state; none once recovered. */
  id?: string;
  /** The save made for this step; `total` where the server rolled it. */
  save?: { total: number | null; passed: boolean };
  text: string[];
}

/**
 * The DM steps one creature's affliction on: a disease after a long rest, a
 * poison after its repeated save. The save is the server's roll (secret for a
 * hidden row) or the result the DM gives. The old row ends and, unless the
 * creature recovered, a new one holds the new state (replaceRow).
 */
export async function advanceAffliction(io: Server, member: EffectMember, data: AfflictionAdvance): Promise<EffectOutcome<Advanced>> {
  if (member.role !== 'GM') return refuse('Only the DM can advance a disease or poison');
  const { campaignId } = member;
  const row = await prisma.activeEffect.findFirst({ where: { id: data.id, campaignId, pending: false } });
  const stored = row && readEffects([row.effect])?.[0];
  const read = readStateId(stored?.source.id);
  if (!row || !stored || !read) return refuse('Effect not found');
  const { affliction, state } = read;
  if (affliction.kind === 'madness' || (affliction.kind === 'poison' && !affliction.repeat)) return refuse(`${affliction.name} has nothing to advance; end it when it is over`);

  // Nothing is rolled or written: the DM who wants it to go on all the same ends the petrification or the effect.
  if ((await suspendedRows(prisma, campaignId, [row])).length > 0) return { ok: true, recovered: false, id: row.id, text: [`Petrified: ${affliction.name} is suspended and goes on when the petrification ends.`] };

  const owed = saveOwed(affliction, state);
  let result: SaveResult | null = null;
  let save: Advanced['save'];
  if (owed) {
    if (data.result) {
      result = data.result;
      save = { total: null, passed: result === 'success' };
    } else {
      const saved = await rollRowSave(io, campaignId, row, owed.ability, affliction.name, owed.dc, undefined, { tags: saveTags({ damage: affliction.kind === 'poison' ? ['poison'] : [] }) });
      if (!saved || saved.passed === null) return refuse('The server cannot roll this save: roll it and send the result');
      result = saved.passed ? 'success' : 'failure';
      save = { total: saved.total, passed: saved.passed };
    }
  }

  const step = affliction.kind === 'disease'
    ? afterRest(affliction, state, result, data.d6 ?? rollOneDie(6), data.ointment === true)
    : afterPoisonSave(affliction, state, result!);
  const text = [...step.text];
  if (step.madness) {
    const table = MADNESS.find((m) => m.id === 'madness-indefinite')!;
    const roll = rollOneDie(100);
    text.push(`Indefinite madness rolled (d100: ${roll}): ${madnessRow(table, roll)!.text} Put it on the creature with Affliction (Madness) in its token menu.`);
  }

  // Sight Rot cured once it has blinded: the disease ends, the blindness stays on a row of its own for the DM to end.
  const next = step.state
    ? afflictionEffect(affliction, step.state, row.remainingRounds ?? undefined)
    : step.blinded ? blindnessLeft(affliction.name) : null;
  const made = await replaceRow(io, campaignId, row.id, next?.effect ?? null);
  if (!made) return refuse('Effect not found');
  // What changed may be what the new row says first (Sewer Plague's exhaustion).
  return { ok: true, recovered: !step.state, ...(made.id && { id: made.id }), ...(save && { save }), text: [...new Set([...text, ...(next?.text ?? [])])] };
}
