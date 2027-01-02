// Added for Mistwarden on 2026-12-18.
/**
 * A character takes a creature's shape from the Creature Library: a feature
 * use (Wild Shape) or a spell (Polymorph, True Polymorph, Shapechange,
 * Animal Shapes). The rules are rules/transform.ts; this keeps the form and
 * its consequences. A spell's cast at the table starts one through
 * services/castForms.ts.
 *
 * Where the form lives:
 * - On the sheet, `hp.form` (validators/game-systems/fifthEdition.schema.ts):
 *   its hit points on top of the character's own, which it leaves alone, and
 *   what ends it. Inside the existing hit point structure, so it goes out
 *   with the hit points (`character.hp.updated`, the sheet) to exactly whom
 *   they go. Damage and healing meet it in websocket/handlers/characters.ts
 *   applyHpDelta: the form first, what goes past 0 to the character's own,
 *   and the form ends.
 * - On the character's tokens: the creature's picture and size, the old ones
 *   kept in `hp.form.looks` and put back as it ends.
 * - A row of the table's effects (ActiveEffect, `effect.form: true`) that
 *   times it: its rounds (the feature's hours, the spell's hour), and for a
 *   spell the caster's concentration (`concentrationOf`). The row shows the
 *   time left in the effects list like any other. Whatever ends the row (its
 *   rounds, `time.pass`, a rest, the concentration, End by hand, Dispel)
 *   ends the form (endFormsOfRows, called from clearEffectConditions, which
 *   every end path reaches); a True Polymorph whose row ran its whole
 *   duration stays until dispelled: the form is then `permanent`, kept by a
 *   new row with no clock and no concentration, with the spell's level, which
 *   Dispel Magic, End by hand and Revert end.
 *
 * - A creature with a stat block and no sheet carries its form on its token
 *   (`turned`, turnToken): the token is the new creature, what it was is
 *   kept beside it and comes back by the same row, or at 0 hit points.
 *
 * - A copy of the creature (`hp.form.creature`): a creature deleted from the
 *   library while the form runs leaves the form whole, its values read from
 *   the copy (formCreatureOf).
 *
 * Sends: `character.form.started { characterId, name, source, permanent? }`
 * and `character.form.ended { characterId, name, reason }` to those who may read
 * the character's hit points (services/sheetHp.ts emitToSheetHpReaders: a
 * polymorphed NPC's form and source reach no one its sheet is kept from), the
 * hit points again as `character.hp.updated` to the same readers (as it starts, with the form's beside
 * the own ones, and as it ends, the own alone), the sheet as `character:updated`,
 * the maps whose tokens changed and the initiative order.
 */

import { randomUUID } from 'crypto';
import type { Character, Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { readTokens, toJson } from '../utils/prisma-json';
import type { FormSight } from '../utils/visibilityRule';
import { rescaleSenses } from '../utils/tokenSenses';
import type { Token } from '../websocket/shared';
import { withMapsLocked } from '../utils/mapTokens';
import { parseChallengeRating, sheetClassLevel, sheetProficiencyBonus } from '../utils/rules/fifthEdition';
import { mappingName, type MappingRow } from '../utils/rules/effects/resync';
import { readFeatureUses } from '../utils/featureEntries';
import {
  featureRule, formCreatureCopy, formRefusal, formView, limitsAtLevel, spellRule, transformSpell, widestLimits,
  type FormCreature, type FormCreatureCopy, type FormView, type LimitsAtLevel, type TransformRule,
  wildShapeUnlimited,
} from '../utils/rules/transform';
import type { Effect } from '../utils/rules/effects/model';
import { collectModifiers, type SourcedModifier, printedSenses } from '../utils/rules/effects/evaluate';
import { defensesAgainst, hitAfterDefenses, statBlockDefenses, type HitPart, type HitTraits, type PartDefense } from '../utils/rules/effects/res';
import { heldEffectsOn, sheetConditions, sheetWithoutHiddenConditions } from '../utils/sheetConditions';
import { INCAPACITATING } from '../utils/creatureState';
import { diedOfExhaustion } from '../utils/rules/hitPoints';
import { preferBookRows } from '../utils/preferBookRows';
import { extractAssetId } from '../utils/asset-urls';
import { canReadAsset, canReadAssetById } from './permissions';
import { TokenSizeSchema, TokenSightRadiusSchema } from '../validators/tokens';
import { afterFogEdited, type FoggedTokens } from './fogChange';
import { FOG_SELECT } from './fogCover';
import { broadcastMapData } from '../websocket/shared';
import { bestEffort, emitCharacterUpdated, getSocketInstance, onCharacterUpdated } from '../websocket/utils';
import { getState as getCombatState, setState as setCombatState } from '../websocket/initiativeState';
import { resendInitiativeState } from './initiative';
// Cycles (each reaches this file), used at call time only.
import { slotClaim, takeClaim } from './combatCosts';
import { featureUser } from './featureHeal';
import { emitHitPoints, emitToSheetHpReaders, sheetReadRule } from './sheetHp';
import { sheetOffEffects } from './effectFollow';
// A cycle (bindingConditions.ts reaches this file), used at call time only.
import { sheetOffAtZero } from './bindingConditions';
import { sheetWithoutHiddenSaves } from '../utils/concentrationSaves';
import { formOf, withStoredForm } from './storedForm';

export { formOf, withStoredForm };
import { rowsInPlay, mappingsOnSheet } from './featureMappings';
// A cycle (effects.ts reaches this file through effectConditions.ts), used at call time only.
import { minutesHeld } from './calendar';
import { endRows, isSource, resendEffects, type EndedRow } from './effects';
import { endConcentrationOfEffects } from './areaConcentration';
// A cycle (creatureCombat.ts reaches this file), used at call time only.
import { throughForm } from './effectSize';
import { backFromCreature, intoCreature, isStatBlockCreature, mapOfToken, sendCreatureState } from './creatureCombat';
import { campaignLibrary, type CampaignLibrary, type LibraryReader } from './librarySources';
import { playsSheet } from '../utils/standIns';

/** A form as the sheet keeps it in `hp.form`. */
export interface StoredForm {
  creatureId: string;
  name: string;
  current: number;
  maximum: number;
  source: { kind: 'feature' | 'spell'; name: string };
  mind: 'own' | 'form';
  /** The character's own Intelligence, Wisdom and Charisma though the mind is the form's (TransformRule). */
  ownScores?: true;
  effectId?: string;
  permanentAfterFull?: boolean;
  permanent?: true;
  /** A spell's level, for the row a lasting form keeps (Dispel Magic checks it). */
  spellLevel?: number;
  /**
   * The creature as the library had it when the form began: what the form reads where the library no longer has it
   * (deleted while the form runs, formCreatureOf), cut to what the form reads (rules/transform.ts formCreatureCopy): it
   * travels wherever the sheet is read. Never its picture: `looks` and viewForm's checked `picture` cover that. Absent on
   * a form begun before it was kept, or too large to keep. Written by this service alone: a sheet sent keeps the stored
   * form (withStoredForm), a created, imported or copied one brings none (droppedForm), a restored backup is cut again
   * (trimStoredFormCopies).
   */
  creature?: FormCreatureCopy;
  looks: Array<{ tokenId: string; imageUrl: string; size: { width: number; height: number } }>;
}

/** The most of a stat block a form keeps on the sheet, as JSON: a stat block from the library is far smaller. */
const STORED_CREATURE_MAX = 64 * 1024;

/** A character row as sent again. */
type SentCharacter = Pick<Character, 'id' | 'userId' | 'gameSystem' | 'data'>;

/** Why a form ended, as `character.form.ended` says it. */
export type FormEndReason = 'revert' | 'zero' | 'duration' | 'ended';

export type FormOutcome<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

export interface FormMember { campaignId: string; userId: string; role: string | undefined }

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** `sheet` without its form; its own hit points as they are. */
export function withoutForm<T>(sheet: T): T {
  const s = rec(sheet);
  const { form: _gone, ...hp } = rec(s.hp);
  return { ...s, hp } as T;
}

/** A form as answered (the start, `character.form.view`): without the copy of its creature, which the page has as `view`. */
export function publicForm(form: StoredForm): Omit<StoredForm, 'creature'> {
  const { creature: _copy, ...rest } = form;
  return rest;
}

/** `sheet` without a form, as a created, imported or copied sheet and a template are stored: only this service writes one. Unchanged where it holds none. */
export function droppedForm<T>(sheet: T): T {
  return rec(rec(sheet).hp).form === undefined ? sheet : withoutForm(sheet);
}

/**
 * Cut the copy every stored form keeps of its creature to the pick-list (rules/transform.ts formCreatureCopy), each
 * under its row's lock: what a backup restored brings is no more than this version writes. Returns how many it changed.
 */
export async function trimStoredFormCopies(client: typeof prisma = prisma): Promise<number> {
  const rows = await client.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Character" WHERE jsonb_typeof(data::jsonb #> '{hp,form,creature}') IS NOT NULL`;
  let changed = 0;
  for (const { id } of rows) {
    await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${id} FOR UPDATE`;
      const row = await tx.character.findUnique({ where: { id }, select: { data: true } });
      const form = row ? rec(rec(row.data).hp).form : undefined;
      if (!row || !form || typeof form !== 'object') return;
      const raw = (form as StoredForm).creature;
      const cut = formCreatureCopy(raw);
      const next = cut && JSON.stringify(cut).length <= STORED_CREATURE_MAX ? cut : undefined;
      if (JSON.stringify(next) === JSON.stringify(raw)) return;
      const { creature: _raw, ...rest } = form as StoredForm;
      const s = rec(row.data);
      await tx.character.update({ where: { id }, data: { data: toJson({ ...s, hp: { ...rec(s.hp), form: next ? { ...rest, creature: next } : rest } }) } });
      changed += 1;
    });
  }
  return changed;
}

// ── A feature's limits ──

/** What the sheet's transforming features allow, and the feature whose uses a start spends; null without one. */
export function featureLimits(sheet: unknown, rows: readonly MappingRow[]): { limits: LimitsAtLevel; spends: string | null; choices: FormChoice[]; action?: 'action' | 'bonus' } | null {
  const found = mappingsOnSheet(sheet, rows, (m) => !!m.transform);
  // A block that costs more and whose challenge ratings begin at a later level is not there yet: it would set no limit.
  const blocks = found.map(({ mapping }) => ({ uses: mapping.transform!.uses ?? 1, steps: !!mapping.transform!.maxCr, limits: limitsAtLevel(mapping.transform!, sheetClassLevel(sheet, mapping.transform!.class)) }))
    .filter((b) => b.uses === 1 || !b.steps || b.limits.maxCr !== null);
  const limits = widestLimits(blocks.map((b) => b.limits));
  if (!limits) return null;
  const spends = found.find(({ mapping }) => mapping.uses)?.name ?? null;
  const action = (['bonus', 'action'] as const).find((a) => found.some(({ mapping }) => mapping.transform!.action === a));
  // What costs one use is one shape together; each block that costs more is judged by itself, cheapest first, with the
  // others' challenge rating, types, barred speeds and hours where it names none.
  const base = widestLimits(blocks.filter((b) => b.uses === 1).map((b) => b.limits));
  const costly = blocks.filter((b) => b.uses > 1).sort((a, b) => a.uses - b.uses).map(({ uses, limits: own }) => ({
    uses, rule: featureRule({ maxCr: own.maxCr ?? base?.maxCr ?? null, types: own.types ?? base?.types ?? null, noSpeeds: own.noSpeeds ?? base?.noSpeeds ?? null, hours: own.hours ?? base?.hours ?? null }),
  }));
  return { limits, spends: spends === 'wild shape' && wildShapeUnlimited(sheet) ? null : spends, choices: [...(base ? [{ uses: 1, rule: featureRule(base) }] : []), ...costly], ...(action && { action }) };
}

/** The first of the choices that allows the creature; where none does, the first, whose refusal says why. */
export const formChoice = (choices: readonly FormChoice[], creature: FormCreature): FormChoice => choices.find((c) => formRefusal(creature, c.rule) === null) ?? choices[0];

/** A shape a feature allows, and the uses taking it costs. */
export interface FormChoice { uses: number; rule: TransformRule }

/** A form's senses as its tokens carry them (utils/visibilityRule.ts formSensed), in the map's squares. */
function formSight(senses: unknown, feetPerSquare: number | null): FormSight {
  const { darkvision, blindsight, truesight } = printedSenses(senses);
  const squares = (feet: number) => Math.min(TokenSightRadiusSchema.maxValue ?? 200, feet / (feetPerSquare || 5));
  return { darkvision: squares(darkvision), blindsight: squares(blindsight), truesight: squares(truesight) };
}

/**
 * `tokens` as they are placed or copied onto a map: one of a character in a form carries the form's senses, any other none.
 * Its own where it has them (a copy), else another token's of the character, so that what the GM set holds; else those of the
 * creature the form kept, else of the library's. Where none of these is left (a creature too large to keep, then deleted)
 * the token keeps its own senses: nothing says what the form's were.
 */
export async function withFormSight<T extends { characterId?: string | null; formSight?: FormSight }>(
  db: Prisma.TransactionClient, campaignId: string, tokens: readonly T[], feetPerSquare: number | null,
): Promise<T[]> {
  const ids = [...new Set(tokens.flatMap((t) => (t.characterId ? [t.characterId] : [])))];
  const characters = ids.length ? await db.character.findMany({ where: { id: { in: ids }, campaignId }, select: { id: true, data: true } }) : [];
  const inForm = characters.flatMap((c) => { const form = formOf(c.data); return form ? [{ id: c.id, form }] : []; });
  const maps = inForm.length ? await db.map.findMany({ where: { campaignId }, select: { tokens: true, feetPerSquare: true } }) : [];
  const senses = new Map<string, FormSight>();
  for (const { id, form } of inForm) {
    const held = maps.flatMap((m) => readTokens(m.tokens).flatMap((t) => (t.characterId === id && t.formSight ? [rescaleSenses({ formSight: t.formSight }, m.feetPerSquare, feetPerSquare).formSight] : [])))[0];
    const block = held ? undefined : form.creature?.statBlock ?? (await db.creatureTemplate.findUnique({ where: { id: form.creatureId }, select: { statBlock: true } }))?.statBlock;
    const sight = held ?? (block ? formSight(rec(block).senses, feetPerSquare) : undefined);
    if (sight) senses.set(id, sight);
  }
  return tokens.map(({ formSight: had, ...t }) => {
    const sight = t.characterId ? senses.get(t.characterId) && (had ?? senses.get(t.characterId)) : undefined;
    return (sight ? { ...t, formSight: sight } : t) as T;
  });
}

/** `sheet` with `count` uses of the feature named `name` (as a mapping key holds it) spent, or why not. */
function spendUse(sheet: unknown, name: string, count = 1): Record<string, unknown> | string {
  const s = rec(sheet);
  const list = Array.isArray(s.featuresAndTraits) ? [...s.featuresAndTraits] : [];
  const index = list.findIndex((e) => typeof e !== 'string' && mappingName(String(rec(e).name ?? '')) === name);
  if (index === -1) return `The sheet lists no ${name} to spend a use of`;
  const entry = rec(list[index]);
  const uses = readFeatureUses(entry.uses);
  if (!uses) return `${entry.name} has no count of uses`;
  if (uses.used >= uses.max) return `No uses of ${entry.name} left`;
  if (uses.used + count > uses.max) return `That form takes ${count} uses of ${entry.name}, and ${uses.max - uses.used} is left`;
  list[index] = { ...entry, uses: { ...uses, used: uses.used + count } };
  return { ...s, featuresAndTraits: list };
}

// ── Start ──

export interface FormStart {
  characterId: string;
  creatureId: string;
  source: { kind: 'feature' } | { kind: 'spell'; name: string; casterCharacterId?: string };
}

/**
 * The creatures a member may choose a form from: the instance's of a source the campaign's library lists (`hidden`,
 * campaignLibrary), and for the GM the campaign's own, whose names may tell a player something.
 */
export const choosable = (member: FormMember, hidden: CampaignLibrary['hidden']): Prisma.CreatureTemplateWhereInput => ({
  AND: [
    member.role === 'GM' ? { OR: [{ campaignId: null }, { campaignId: member.campaignId }] } : { campaignId: null },
    { OR: [{ gameSystem: 'FIFTH_EDITION' }, { gameSystem: null }] },
    hidden,
  ],
});

const readerOf = (member: FormMember): LibraryReader => ({ userId: member.userId, isGm: member.role === 'GM' });

/** The creature `creatureId`, where the member may choose it. */
export async function libraryCreature(member: FormMember, creatureId: string) {
  const { hidden } = await campaignLibrary(member.campaignId, readerOf(member));
  return prisma.creatureTemplate.findFirst({
    where: { id: creatureId, ...choosable(member, hidden) },
    select: { id: true, name: true, challengeRating: true, creatureType: true, statBlock: true, imageUrl: true, size: true },
  });
}

/** A creature a character may become, as `character.form.options` lists it: these five fields and no other. */
/** `picture`: the creature's own, where the viewer may be shown it (listedPicture). */
export interface FormOption { id: string; name: string; challengeRating: string | null; creatureType: string | null; speed: string | null; picture?: string }

/** What the list of options is limited to, for the line above it. */
export type FormLimit = Pick<TransformRule, 'maxCr' | 'types' | 'noSpeeds'>;

/**
 * The creatures the character's transforming feature allows now (Wild Shape), by challenge and then name, one per name
 * (preferBookRows; two books' rows that read the same are one), and the limit they were chosen by. For the character's
 * owner and the GM; anyone else is answered as for a character that is not there.
 */
export async function formOptions(member: FormMember, characterId: string): Promise<FormOutcome<{ options: FormOption[]; limit: FormLimit }>> {
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId: member.campaignId }, select: { id: true, userId: true, gameSystem: true, data: true } });
  if (!character || !ownsOrRuns(member, character)) return refuse('Character not found');
  if (character.gameSystem !== 'FIFTH_EDITION') return refuse(NOT_5E);
  const found = featureLimits(character.data, await rowsInPlay(member.campaignId, character.data));
  if (!found) return refuse(NO_FEATURE);
  const { maxCr, types, noSpeeds } = featureRule(found.limits);
  const allowed: FormOption[] = [];
  for (const { rule } of found.choices) allowed.push(...(await optionsFor(member, rule)));
  return { ok: true, limit: { maxCr, types, noSpeeds }, options: inOrder(allowed) };
}

/** By challenge and then name, one per name, challenge, type and speed. */
function inOrder(options: readonly FormOption[]): FormOption[] {
  const challenge = (o: FormOption) => parseChallengeRating(o.challengeRating) ?? 0;
  const distinct = new Map(options.map((o) => [JSON.stringify([o.name.toLowerCase(), o.challengeRating, o.creatureType, o.speed]), o]));
  return [...distinct.values()].sort((a, b) => challenge(a) - challenge(b) || a.name.localeCompare(b.name));
}

/** The creatures the member may choose from that `rule` allows, by challenge and then name, one per name. */
export async function optionsFor(member: FormMember, rule: TransformRule): Promise<FormOption[]> {
  const { hidden, prefers } = await campaignLibrary(member.campaignId, readerOf(member));
  // One of a name before the rule is asked, as the library lists them; the stat blocks are read only for the types and the
  // challenge it allows, by the columns alone. A row whose column is empty is judged by its block.
  const tooHigh = (c: { challengeRating: string | null }): boolean => rule.maxCr !== null && (parseChallengeRating(c.challengeRating) ?? 0) > rule.maxCr;
  const names = await prisma.creatureTemplate.findMany({ where: choosable(member, hidden), select: { id: true, name: true, source: true, campaignId: true, challengeRating: true, creatureType: true } });
  // The campaign's own creature stands for its name only where it can be taken itself: else the library's stays.
  const own = await prisma.creatureTemplate.findMany({
    where: { AND: [choosable(member, hidden), { campaignId: member.campaignId }, { id: { in: names.filter((c) => c.campaignId !== null && !tooHigh(c)).map((c) => c.id) } }] },
    select: { id: true, name: true, challengeRating: true, creatureType: true, statBlock: true },
  });
  const fit = new Set(own.filter((c) => formRefusal(c, rule) === null).map((c) => c.id));
  const ofType = preferBookRows(names.filter((c) => c.campaignId === null || fit.has(c.id)), prefers).filter((c) =>
    (c.creatureType === null || !rule.types.length || rule.types.some((t) => c.creatureType!.toLowerCase().includes(t.toLowerCase())))
    && !tooHigh(c));
  const creatures = await prisma.creatureTemplate.findMany({
    where: { id: { in: ofType.map((c) => c.id) } },
    select: { id: true, name: true, challengeRating: true, creatureType: true, statBlock: true, imageUrl: true },
    // A fixed order: of two that read the same below, the same one stands for both every time.
    orderBy: { id: 'asc' },
  });
  const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  const options = await Promise.all(creatures.filter((c) => formRefusal(c, rule) === null).map(async (c): Promise<FormOption> => {
    const block = rec(c.statBlock);
    const picture = await listedPicture(member, c.imageUrl);
    return { id: c.id, name: c.name, challengeRating: c.challengeRating ?? text(block.challengeRating), creatureType: c.creatureType ?? text(block.creatureType), speed: text(block.speed), ...(picture && { picture }) };
  }));
  return inOrder(options);
}

export const NOT_5E = 'Only a 5E character can take a creature\'s shape';
const NO_FEATURE = 'The character has no feature that transforms';

/** Why the character cannot use a feature now, or null: at 0 hit points, or by a condition that incapacitates (SRD 5.1: it can't take actions). */
function cannotAct(sheet: unknown, gm: boolean): string | null {
  const own = rec(rec(sheet).hp).current;
  if (typeof own === 'number' && own <= 0) return 'The character is at 0 hit points and can\'t take a form';
  if (diedOfExhaustion(rec(sheet).exhaustionLevel)) return 'The character is dead and can\'t take a form';
  const by = (held: readonly string[]) => INCAPACITATING.find((c) => held.includes(c));
  const why = by(conditionsOf(gm ? sheet : sheetWithoutHiddenConditions(sheet)));
  if (why) return `The character is ${why} and can't take a form`;
  // A player is not told a condition only the DM sees.
  return by(conditionsOf(sheet)) ? 'The character can\'t take a form now' : null;
}

const conditionsOf = (sheet: unknown): string[] => sheetConditions('FIFTH_EDITION', sheet).map((c) => c.toLowerCase());

/** What the source of a form decides of it (turnCharacter). */
export interface FormPlan {
  rule: TransformRule;
  source: StoredForm['source'];
  /** The feature a use of which it takes. */
  spends?: string | null;
  /** How many of its uses; 1 where absent. */
  uses?: number;
  spellLevel?: number;
  /** Whose spell it is, by sheet or by token (a stat block): its concentration holds the form, its turns count it down. */
  caster?: { characterId: string } | { tokenId: string } | null;
  /** The row that times it is the GM's alone (a secret cast). */
  hidden?: boolean;
  /** Runs in the same transaction before anything is written: why it cannot start after all, or null. */
  within?: (tx: Prisma.TransactionClient, effectId: string | undefined) => Promise<string | null>;
}

/** What `turnCharacter` reads of the creature (libraryCreature). */
export type FormSubject = NonNullable<Awaited<ReturnType<typeof libraryCreature>>>;

/**
 * Turn the character into the creature, by a feature its owner or the GM
 * uses, or by a spell on the GM's word alone (a cast at the table goes
 * through services/castForms.ts, which knows who cast it). Refused where it
 * is in a form already, the creature is not one the rule allows, or a
 * feature use has none left.
 */
export async function startForm(io: Server, member: FormMember, data: FormStart): Promise<FormOutcome<{ form: StoredForm; view: FormView; warning?: string }>> {
  const { campaignId } = member;
  const gm = member.role === 'GM';
  const character = await prisma.character.findFirst({ where: { id: data.characterId, campaignId }, select: { id: true, userId: true, gameSystem: true, data: true } });
  if (!character) return refuse('Character not found');
  if (!ownsOrRuns(member, character)) return refuse('You can only transform your own character');
  if (!gm && data.source.kind === 'spell') return refuse('Cast the spell at the table, or ask the DM');
  if (character.gameSystem !== 'FIFTH_EDITION') return refuse(NOT_5E);
  const creature = await libraryCreature(member, data.creatureId);
  if (!creature) return refuse('Creature not found');

  let plan: FormPlan;
  let action: 'action' | 'bonus' | undefined;
  if (data.source.kind === 'spell') {
    const spell = transformSpell(data.source.name);
    if (!spell) return refuse(`${data.source.name} is not a spell that transforms`);
    const caster = data.source.casterCharacterId ?? null;
    if (caster && !(await prisma.character.findFirst({ where: { id: caster, campaignId }, select: { id: true } }))) return refuse('Caster not found');
    const level = rec(character.data).level;
    const own = rec(rec(character.data).hp).current;
    if (spell.noEffectAtZero && typeof own === 'number' && own <= 0) return refuse(`${titleOf(data.source.name)} has no effect on a creature with 0 hit points`);
    plan = { rule: spellRule(spell, typeof level === 'number' ? level : 1), source: { kind: 'spell', name: titleOf(data.source.name) }, spellLevel: spell.level, caster: caster ? { characterId: caster } : null };
  } else {
    const found = featureLimits(character.data, await rowsInPlay(campaignId, character.data));
    if (!found) return refuse(NO_FEATURE);
    const { rule, uses } = formChoice(found.choices, creature);
    plan = { rule, source: { kind: 'feature', name: titleOf(found.spends ?? 'Wild Shape') }, spends: found.spends, uses };
    action = found.action;
  }
  return withAction(io, member, character, action, () => turnCharacter(io, member, character, creature, plan));
}

/** Change shape for the action a mapping asks for it (`transform.action`), there or back; it is given back where the shape stays (`done` refused, or answered null). */
async function withAction<T extends object>(io: Server, member: FormMember, character: { id: string; gameSystem: string | null }, action: 'action' | 'bonus' | undefined, done: () => Promise<FormOutcome<T> | null>): Promise<FormOutcome<T & { warning?: string }>> {
  const user = action ? await featureUser(member, character.id) : null;
  if (user && !user.ok) return user;
  const claim = user?.own && action ? slotClaim(member.role, character.gameSystem, user.settings, action, undefined) : null;
  const turn = claim ? takeClaim(member.campaignId, user!.own!.token.id, `form:${randomUUID()}`, claim) : null;
  if (turn && !turn.ok) return refuse(turn.error);
  let changed: FormOutcome<T> | null = null;
  try {
    changed = await done();
  } finally {
    if (!changed?.ok) turn?.undo?.();
    if (turn?.undo) await resendInitiativeState(io, member.campaignId);
  }
  if (!changed) return { ok: true } as FormOutcome<T & { warning?: string }>;
  const warnings = [...(user?.warnings ?? []), ...(turn?.warnings ?? [])];
  return changed.ok && warnings.length > 0 ? { ...changed, warning: warnings.map((w) => w.replace(/\.$/, '')).join('. ') } : changed;
}

/** The row of the table's effects that times a form on a sheet or a token. */
async function writeFormRow(tx: Prisma.TransactionClient, { campaignId, userId }: FormMember, effectId: string, target: { characterId: string } | { tokenId: string }, creature: string, { rule, source, spellLevel, caster, hidden }: FormPlan): Promise<void> {
  const effect: Effect = {
    name: `${source.name}: ${creature}`,
    source: { kind: source.kind, name: source.name },
    modifiers: [],
    ...(rule.rounds !== null && { duration: { rounds: rule.rounds } }),
    ...(rule.concentration && { concentration: true }),
    ...(spellLevel !== undefined && { spellLevel }),
    form: true,
  };
  const by = caster ?? target;
  const clock = getCombatState(campaignId).combatants.find((c) => ('tokenId' in by ? c.tokenId === by.tokenId : c.characterId === by.characterId))?.tokenId ?? null;
  await tx.activeEffect.create({
    data: {
      id: effectId, campaignId, ...('tokenId' in target ? { targetTokenId: target.tokenId } : { targetCharacterId: target.characterId }), appliedById: userId, ...(hidden && { hidden: true }),
      // A spell with no caster named has none: its target is not who may end it.
      ...(caster ? ('tokenId' in caster ? { sourceTokenId: caster.tokenId } : { sourceCharacterId: caster.characterId }) : source.kind === 'feature' && 'characterId' in target && { sourceCharacterId: target.characterId }),
      concentrationOf: rule.concentration && caster ? ('tokenId' in caster ? caster.tokenId : caster.characterId) : null, clockTokenId: clock, remainingRounds: rule.rounds, effect: effect as unknown as Prisma.InputJsonValue,
    },
  });
}

/** Turn `character` into `creature` as `plan` says, all of it or none. Who may is the caller's to decide. */
export async function turnCharacter(io: Server, member: FormMember, character: { id: string }, creature: FormSubject, plan: FormPlan): Promise<FormOutcome<{ form: StoredForm; view: FormView }>> {
  const { campaignId } = member;
  const { rule, spellLevel, source } = plan;
  const chosen: FormCreature = { name: creature.name, challengeRating: creature.challengeRating, creatureType: creature.creatureType, statBlock: creature.statBlock };
  const refusal = formRefusal(chosen, rule);
  if (refusal) return refuse(refusal);
  const block = rec(creature.statBlock);
  const maximum = Math.trunc(block.hpMax as number);
  const size = TokenSizeSchema.safeParse(creature.size);

  // The character's tokens, on every map of the campaign.
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
  const mapIds = maps.filter((m) => readTokens(m.tokens).some((t) => t.characterId === character.id)).map((m) => m.id);

  const outcome = await withMapsLocked(mapIds, async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${character.id} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: character.id }, select: { data: true, campaignId: true } });
    // Read again under the lock: a character that left meanwhile would take the form with it.
    if (!fresh || fresh.campaignId !== campaignId) return refuse('Character not found');
    if (formOf(fresh.data)) return refuse('The character is in a form already: revert first');
    const unable = source.kind === 'feature' ? cannotAct(fresh.data, member.role === 'GM') : null;
    if (unable) return refuse(unable);
    const effectId = rule.rounds !== null || rule.concentration ? randomUUID() : undefined;
    const late = await plan.within?.(tx, effectId);
    if (late) return refuse(late);
    let sheet: unknown = fresh.data;
    if (plan.spends) {
      const spent = spendUse(sheet, plan.spends, plan.uses);
      if (typeof spent === 'string') return refuse(spent);
      sheet = spent;
    }
    const looks: StoredForm['looks'] = [];
    const changed: Before = new Map();
    for (const mapId of mapIds) {
      const map = await tx.map.findUnique({ where: { id: mapId }, select: { tokens: true, feetPerSquare: true, ...FOG_SELECT } });
      if (!map) continue;
      let touched = false;
      // The looks keep each token's size without the effects that change it (services/effectSize.ts).
      const into = (own: Token[]) => own.map((t) => {
        if (t.characterId !== character.id) return t;
        touched = true;
        // Every token of the character senses as the form does; only the looks kept for its end are limited.
        const sensed = { ...t, formSight: formSight(block.senses, map.feetPerSquare) };
        if (looks.length >= 20) return sensed;
        looks.push({ tokenId: t.id, imageUrl: t.imageUrl, size: t.size });
        return { ...sensed, ...(creature.imageUrl && { imageUrl: creature.imageUrl }), ...(size.success && { size: size.data }) };
      });
      const { tokens } = (await throughForm(tx, campaignId, { characterId: character.id }, map, readTokens(map.tokens), (own) => ({ tokens: into(own) })))!;
      if (touched) {
        await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
        changed.set(mapId, map);
      }
    }
    if (effectId) {
      await writeFormRow(tx, member, effectId, { characterId: character.id }, creature.name, plan);
    }
    const kept = formCreatureCopy({ challengeRating: creature.challengeRating, creatureType: creature.creatureType, statBlock: creature.statBlock });
    const form: StoredForm = {
      creatureId: creature.id, name: creature.name, current: maximum, maximum, source, mind: rule.mind, ...(rule.ownScores && { ownScores: true }),
      ...(effectId && { effectId }), ...(rule.permanentAfterFull && { permanentAfterFull: true }), ...(spellLevel !== undefined && { spellLevel }),
      ...(kept && JSON.stringify(kept).length <= STORED_CREATURE_MAX && { creature: kept }), looks,
    };
    const s = rec(sheet);
    const updated = await tx.character.update({ where: { id: character.id }, data: { data: toJson({ ...s, hp: { ...rec(s.hp), form } }) } });
    return { ok: true as const, form, updated, changed };
  });
  if (!outcome.ok) return outcome;

  const view = (await formViewOf(outcome.updated.data, await effectsOn(campaignId, character.id, member.role === 'GM'))) ?? formView(outcome.updated.data, chosen, rule, sheetProficiencyBonus(outcome.updated.data));
  await afterChange(io, campaignId, outcome.updated, outcome.changed, outcome.form.looks, creature.imageUrl);
  // The hit points with the form's beside them (utils/characterHp.ts), as damage to it sends them: the bars show the form's from now on.
  await emitHitPoints(io, campaignId, character.id);
  await emitToSheetHpReaders(io, campaignId, character.id, 'character.form.started', (_r, whole) => (whole ? { characterId: character.id, name: creature.name, source: outcome.form.source } : { characterId: character.id }));
  return { ok: true, form: publicForm(outcome.form), view };
}

/**
 * Turn a creature that is only a token with a stat block (services/creatureCombat.ts isStatBlockCreature) into `creature`: its
 * stat block, hit points, size, senses and picture are the form's, what it was is kept on the token (`turned`, the GM's
 * alone) and comes back with the end of the row that times it (endTokenForm). It keeps its name. Who may is the caller's to decide.
 */
export async function turnToken(io: Server, member: FormMember, { mapId, tokenId }: { mapId: string; tokenId: string }, creature: FormSubject, plan: FormPlan): Promise<FormOutcome> {
  const { campaignId } = member;
  const { rule, source, spellLevel } = plan;
  const refusal = formRefusal(creature, rule);
  if (refusal) return refuse(refusal);
  const block = rec(creature.statBlock);
  const size = TokenSizeSchema.safeParse(creature.size);
  const effectId = randomUUID();
  const written = await withMapsLocked([mapId], async (tx): Promise<FormOutcome<{ token: Token; was: FoggedTokens }>> => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true, snapTokens: true, wallSegments: true, feetPerSquare: true, ...FOG_SELECT } });
    const token = readTokens(map?.tokens ?? null).find((t) => t.id === tokenId);
    if (!map || !isStatBlockCreature(token)) return refuse('Token not found on this map');
    if (token.turned) return refuse('The creature is in a form already: end that first');
    const late = await plan.within?.(tx, effectId);
    if (late) return refuse(late);
    const { int, wis, cha } = rec(rec(token.statBlock).abilities);
    // shortcut: of its own mind (Shapechange) only the three scores stay; its proficiencies when a stat block casts it at a table.
    const abilities = { ...rec(block.abilities), ...((rule.ownScores || rule.mind === 'own') && { int, wis, cha }) };
    const into = (own: Token[]) => intoCreature(own, tokenId, {
      statBlock: { creatureType: creature.creatureType ?? undefined, challengeRating: creature.challengeRating ?? undefined, ...block, abilities },
      creatureTemplateId: creature.id, formSight: formSight(block.senses, map.feetPerSquare), hpMax: Math.trunc(block.hpMax as number),
      ...(creature.imageUrl && { imageUrl: creature.imageUrl }), ...(size.success && { size: size.data }),
    }, { effectId, name: creature.name, source, ...(spellLevel !== undefined && { spellLevel }), ...(rule.permanentAfterFull && { permanentAfterFull: true }) }, map);
    const { tokens } = (await throughForm(tx, campaignId, { tokenId }, map, readTokens(map.tokens), (own) => ({ tokens: into(own) })))!;
    await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    await writeFormRow(tx, member, effectId, { tokenId }, creature.name, plan);
    return { ok: true, token: tokens.find((t) => t.id === tokenId)!, was: map };
  });
  if (!written.ok) return written;
  await tokenChanged(io, campaignId, mapId, written.token, written.was);
  await resendEffects(campaignId, io);
  return { ok: true };
}

/** The map, the order and the GM's view of a creature sent again after it took a form or left one. */
async function tokenChanged(io: Server, campaignId: string, mapId: string, token: Token, was: FoggedTokens | null): Promise<void> {
  await afterChange(io, campaignId, null, new Map([[mapId, was]]), [{ tokenId: token.id, imageUrl: token.imageUrl, size: token.size }], null);
  if (isStatBlockCreature(token)) await sendCreatureState(io, campaignId, mapId, token);
}

/** The row `effectId` that made this token another creature has ended: it is what it was again, or stays for good where a True Polymorph ran its whole duration. */
async function endTokenForm(io: Server, campaignId: string, tokenId: string, effectId: string, reason: FormEndReason, hidden = false): Promise<void> {
  const mapId = (await mapOfToken(campaignId, tokenId))?.mapId;
  if (!mapId) return;
  const done = await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findUnique({ where: { id: mapId }, select: { tokens: true, snapTokens: true, wallSegments: true, feetPerSquare: true, ...FOG_SELECT } });
    const stored = readTokens(map?.tokens ?? null);
    const turned = stored.find((t) => t.id === tokenId)?.turned;
    if (!map || turned?.effectId !== effectId) return null;
    const lasts = reason === 'duration' && turned.permanentAfterFull && !turned.permanent;
    const tokens = lasts
      ? stored.map((t) => (t.id === tokenId ? { ...t, turned: { ...turned, effectId: randomUUID(), permanent: true as const } } : t))
      : (await throughForm(tx, campaignId, { tokenId }, map, stored, (own) => ({ tokens: backFromCreature(own, tokenId, map) })))!.tokens;
    const token = tokens.find((t) => t.id === tokenId)!;
    if (lasts) await tx.activeEffect.create({ data: { id: token.turned!.effectId, campaignId, targetTokenId: tokenId, hidden, effect: lastingEffect(turned) as unknown as Prisma.InputJsonValue } });
    await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    return { token, lasts, was: map };
  });
  if (!done) return;
  if (done.lasts) await resendEffects(campaignId, io);
  else await tokenChanged(io, campaignId, mapId, done.token, done.was);
}

/**
 * End every such form on these maps whose row is gone: the row goes first and the token after it, so a server stopped
 * between the two leaves a creature that nothing would turn back. Called at the start, and before a spell asks what its target is.
 */
export async function endTokenFormsWithoutRow(where: Prisma.MapWhereInput = {}, tokenId?: string): Promise<void> {
  const maps = await prisma.map.findMany({ where, select: { campaignId: true, tokens: true } });
  const turned = maps.flatMap((m) => readTokens(m.tokens).flatMap((t) => (t.turned && (!tokenId || t.id === tokenId) ? [{ campaignId: m.campaignId, tokenId: t.id, effectId: t.turned.effectId }] : [])));
  if (turned.length === 0) return;
  const rows = new Set((await prisma.activeEffect.findMany({ where: { id: { in: turned.map((t) => t.effectId) } }, select: { id: true } })).map((r) => r.id));
  for (const t of turned) if (!rows.has(t.effectId)) await endTokenForm(getSocketInstance(), t.campaignId, t.tokenId, t.effectId, 'ended');
}

/** Damage took such a form's hit points to 0 and the creature is itself again (services/creatureCombat.ts creatureBroken, by the caller, who sends the map): its row ends, the concentration with it. Never throws. */
export async function creatureFormBroken(io: Server, campaignId: string, mapId: string, tokenId: string, effectId: string): Promise<void> {
  await bestEffort('forms.token.zero', async () => {
    const rows: EndedRow[] = [];
    await endRows(prisma, { id: effectId, campaignId }, rows);
    await resendEffects(campaignId, io);
    const token = (await mapOfToken(campaignId, tokenId))?.token;
    // Whoever wrote the hit points follows what the size took across the fog.
    if (token) await tokenChanged(io, campaignId, mapId, token, null);
    await endConcentrationOfEffects(rows);
  });
}

/** What keeps a form that outlasted its spell: a row with no clock and no concentration, for Dispel Magic and End to reach. */
const lastingEffect = ({ name, source, spellLevel }: Pick<StoredForm, 'name' | 'source' | 'spellLevel'>): Effect =>
  ({ name: `${source.name}: ${name}`, source, modifiers: [], ...(spellLevel !== undefined && { spellLevel }), form: true });

export const titleOf = (name: string): string => name.trim().replace(/\b[a-z]/g, (c) => c.toUpperCase());

// ── End ──

/**
 * Revert: who may (mayRevert) ends the character's form by choice (Wild
 * Shape: a bonus action, taken where the mapping names an action; a spell: its
 * caster ending it by hand). Its own hit points are as they were before.
 */
export async function revertForm(io: Server, member: FormMember, characterId: string): Promise<FormOutcome<{ warning?: string }>> {
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId: member.campaignId }, select: { id: true, userId: true, gameSystem: true, data: true } });
  if (!character) return refuse('Character not found');
  // Whoever does not own it is not told that a spell holds it.
  if (!(await mayRevert(member, character))) return refuse(ownsOrRuns(member, character) ? 'Only its caster or the DM ends that form' : 'You can only revert your own character');
  // A form already ended (0 hit points, its time, another Revert) is the shape asked for: nothing to do, and no error.
  const action = formOf(character.data)?.source.kind === 'feature' ? featureLimits(character.data, await rowsInPlay(member.campaignId, character.data))?.action : undefined;
  return withAction(io, member, character, action, async () => ((await endForm(io, member.campaignId, characterId, 'revert')) ? { ok: true } : null));
}

/** The character's owner and the GM, never a spectator (as handlers/transform.ts refuses one). */
const ownsOrRuns = (member: FormMember, character: { id: string; userId: string }): boolean =>
  member.role !== 'SPECTATOR' && (member.role === 'GM' || playsSheet(member.userId, character));

/** Who may end a character's form by choice: of a feature its owner and the GM; of a spell the GM and whoever runs its caster (services/effects.ts isSource), never the one it was cast on. */
async function mayRevert(member: FormMember, character: { id: string; userId: string; data: unknown }): Promise<boolean> {
  const form = formOf(character.data);
  if (member.role === 'GM' || form?.source.kind !== 'spell') return ownsOrRuns(member, character);
  const row = form.effectId ? await prisma.activeEffect.findFirst({ where: { id: form.effectId, campaignId: member.campaignId } }) : null;
  return !!row && isSource(member, row);
}

/**
 * End the character's form: off the sheet, its row ended, its tokens as they
 * looked, the table told. `onlyRow`: only the form that row times (the row
 * ended; a True Polymorph's that ran its whole duration makes the form
 * permanent instead). `onlyIf`: only where the sheet, read under its lock, still
 * says so. `hidden`: the ended row was the DM's alone, so the lasting one is too. False where there was nothing to end.
 */
export async function endForm(io: Server, campaignId: string, characterId: string, reason: FormEndReason, onlyRow?: string, onlyIf?: (sheet: unknown) => boolean, hidden = false): Promise<boolean> {
  const rows: EndedRow[] = [];
  const done = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} AND "campaignId" = ${campaignId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
    const form = fresh ? formOf(fresh.data) : null;
    if (!form || (onlyRow !== undefined && form.effectId !== onlyRow) || (onlyIf && !onlyIf(fresh!.data))) return null;
    if (onlyRow !== undefined && reason === 'duration' && form.permanentAfterFull && !form.permanent) {
      // Held its whole duration: it lasts until dispelled.
      const effectId = randomUUID();
      await tx.activeEffect.create({ data: { id: effectId, campaignId, targetCharacterId: characterId, hidden, effect: lastingEffect(form) as unknown as Prisma.InputJsonValue } });
      const s = rec(fresh!.data);
      const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...s, hp: { ...rec(s.hp), form: { ...form, effectId, permanent: true } } }) } });
      return { form, updated, permanent: true as const };
    }
    const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(withoutForm(fresh!.data)) } });
    if (form.effectId && onlyRow === undefined) await endRows(tx, { id: form.effectId, campaignId }, rows);
    return { form, updated, permanent: false as const };
  });
  if (!done) return false;
  if (done.permanent) {
    await emitCharacterUpdated(campaignId, done.updated, { characterId, tokensChanged: false });
    await resendEffects(campaignId, io);
    await emitToSheetHpReaders(io, campaignId, characterId, 'character.form.started', (_r, whole) => (whole ? { characterId, name: done.form.name, source: done.form.source, permanent: true } : { characterId, permanent: true }));
    return true;
  }
  await formEnded(io, campaignId, characterId, done.form, reason, done.updated);
  // After the sheet above is sent: a caster in its own form would be shown its old concentration again.
  await endConcentrationOfEffects(rows);
  if (done.form.effectId && onlyRow === undefined) await resendEffects(campaignId, io);
  return true;
}

/** A form taken off a sheet as its character left the campaign (or joined one, where an older version left it on): what formsLeft carries through. */
export interface LeftForm { campaignId: string; characterId: string; /** Null for a character in none, whose row at 0 hit points ended (services/bindingConditions.ts). */ form: StoredForm | null; rows: EndedRow[] }

/**
 * End the form of every character `where` names, inside the transaction that takes them out of their campaign: off the
 * sheet and its row ended, whatever follows the commit. A form that stayed would lock the sheet at no table, with no
 * Revert. One an older version left on a character without a campaign ends too, at the table its row still stands at. The caller hands the answer to formsLeft once it has committed.
 * The effects it was under stay behind too, and with them the hit points they held above its own maximum, and the
 * Unconscious that 0 hit points set (services/bindingConditions.ts sheetOffAtZero).
 */
export async function endFormsLeaving(tx: Prisma.TransactionClient, where: Prisma.CharacterWhereInput): Promise<LeftForm[]> {
  const ids = (await tx.character.findMany({ where, select: { id: true } })).map((c) => c.id);
  if (ids.length === 0) return [];
  await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ANY(${ids}::text[]) ORDER BY id FOR UPDATE`;
  const left: LeftForm[] = [];
  for (const { id, campaignId, gameSystem, data } of await tx.character.findMany({ where: { id: { in: ids } }, select: { id: true, campaignId: true, gameSystem: true, data: true } })) {
    const form = formOf(data);
    const own = form ? withoutForm(data) : data;
    const rows: EndedRow[] = [];
    const sheet = campaignId ? await sheetOffAtZero(tx, campaignId, id, sheetOffEffects(gameSystem, own), rows) : sheetWithoutHiddenSaves(own);
    if (sheet !== data) await tx.character.update({ where: { id }, data: { data: toJson(sheet) } });
    if (!form) {
      if (campaignId && rows.length > 0) left.push({ campaignId, characterId: id, form, rows });
      continue;
    }
    const row = !campaignId && form.effectId ? await tx.activeEffect.findUnique({ where: { id: form.effectId }, select: { campaignId: true } }) : null;
    const at = campaignId ?? row?.campaignId;
    if (!at) continue;
    if (form.effectId) await endRows(tx, { id: form.effectId, campaignId: at }, rows);
    left.push({ campaignId: at, characterId: id, form, rows });
  }
  return left;
}

/** What follows forms ended by endFormsLeaving, at the table left behind: the tokens and the order look as before, the effects are sent, a caster's concentration ends. The sheet itself goes to nobody there any more. Never throws. */
export async function formsLeft(left: readonly LeftForm[]): Promise<void> {
  for (const { campaignId, characterId, form, rows } of left) {
    try {
      const io = getSocketInstance();
      if (form) await formEnded(io, campaignId, characterId, form, 'ended');
      await endConcentrationOfEffects(rows);
      if (form?.effectId || rows.length > 0) await resendEffects(campaignId, io);
    } catch (err) {
      logger.warn('a form ended with its character leaving was not carried through', { err, campaignId, characterId });
    }
  }
}

/** A feature's form on an unconscious character (SRD 5.1, Wild Shape: "You automatically revert if you fall unconscious") or a dead one (exhaustion 6); a spell's lasts. */
const endsUnconscious = (sheet: unknown): boolean =>
  formOf(sheet)?.source.kind === 'feature' && (conditionsOf(sheet).includes('unconscious') || diedOfExhaustion(rec(sheet).exhaustionLevel));

let unhook: (() => void) | null = null;

/** End such a form whatever made the character unconscious: every change of a sheet's conditions sends the sheet. Once per process. */
export function registerFormHooks(): void {
  if (unhook) return;
  unhook = onCharacterUpdated(({ campaignId, characterId, gameSystem, data }) => {
    if (gameSystem !== 'FIFTH_EDITION' || !endsUnconscious(data)) return;
    void endForm(getSocketInstance(), campaignId, characterId, 'ended', undefined, endsUnconscious)
      .catch((err) => logger.warn('an unconscious character\'s form was not ended', { err, campaignId, characterId }));
  });
}

/**
 * What follows a form gone from the sheet, by any path (endForm, or damage
 * that took the form's hit points to 0, websocket/handlers/characters.ts):
 * the tokens look as before, the row that timed it ends, the table is told.
 * The sheet and its hit points are sent by the caller where it changed them,
 * else here (`updated`). Never throws.
 */
export async function formEnded(
  io: Server, campaignId: string, characterId: string, form: StoredForm, reason: FormEndReason,
  updated?: SentCharacter,
): Promise<void> {
  try {
    const rows: EndedRow[] = [];
    if (reason === 'zero' && form.effectId) {
      await endRows(prisma, { id: form.effectId, campaignId }, rows);
      await resendEffects(campaignId, io);
    }
    const back = new Map(form.looks.map((l) => [l.tokenId, l]));
    const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
    // Its senses go from every token of the character, one placed or copied since the form began too.
    const sensed = (t: Token) => t.characterId === characterId && t.formSight !== undefined;
    const mapIds = maps.filter((m) => readTokens(m.tokens).some((t) => back.has(t.id) || sensed(t))).map((m) => m.id);
    const changed = mapIds.length ? await withMapsLocked(mapIds, async (tx) => {
      const out: Before = new Map();
      const sheet = (await tx.character.findUnique({ where: { id: characterId }, select: { data: true } }))?.data;
      for (const mapId of mapIds) {
        const map = await tx.map.findUnique({ where: { id: mapId }, select: { tokens: true, feetPerSquare: true, ...FOG_SELECT } });
        if (!map) continue;
        const itself = (own: Token[]) => own.map((t) => {
          const { formSight: _gone, ...rest } = t;
          const bare = sensed(t) ? rest : t;
          const look = back.get(t.id);
          return look ? { ...bare, imageUrl: look.imageUrl, size: look.size } : bare;
        });
        const { tokens } = (await throughForm(tx, campaignId, { characterId }, map, readTokens(map.tokens), (own) => ({ tokens: itself(own) }), sheet))!;
        await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
        out.set(mapId, map);
      }
      return out;
    }) : new Map();
    // At 0 the hit point change that ended it has sent the hit points already.
    if (updated && reason !== 'zero') await emitHitPoints(io, campaignId, characterId);
    await afterChange(io, campaignId, updated ?? null, changed, form.looks, null);
    await endConcentrationOfEffects(rows);
    await emitToSheetHpReaders(io, campaignId, characterId, 'character.form.ended', (_r, whole) => (whole ? { characterId, name: form.name, reason } : { characterId }));
  } catch (err) {
    logger.warn('a form\'s end was not carried through', { err, campaignId, characterId });
  }
}

/** The maps a form wrote, each as it was before; null where the caller follows the fog itself. */
type Before = Map<string, FoggedTokens | null>;

/** The sheet, the maps and the order sent again after a form changed. `imageUrl`: the order's pictures (null: as each token's look was). */
async function afterChange(
  io: Server, campaignId: string,
  updated: SentCharacter | null,
  maps: Before, looks: StoredForm['looks'], imageUrl: string | null,
): Promise<void> {
  if (updated) await emitCharacterUpdated(campaignId, updated, { characterId: updated.id, tokensChanged: maps.size > 0 });
  const current = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const shown = current?.currentMapId && maps.has(current.currentMapId) ? await prisma.map.findUnique({ where: { id: current.currentMapId } }) : null;
  if (shown) await broadcastMapData(io, campaignId, shown);
  // The order keeps a picture of each combatant: the form's, or its own again.
  const state = getCombatState(campaignId);
  const byToken = new Map(looks.map((l) => [l.tokenId, l]));
  let moved = false;
  const combatants = state.combatants.map((c) => {
    const look = byToken.get(c.tokenId);
    if (!look) return c;
    moved = true;
    return { ...c, imageUrl: imageUrl ?? look.imageUrl };
  });
  if (moved) setCombatState(campaignId, { ...state, combatants });
  // The order names the form too, on a token that came after the form began as well.
  if (moved || (updated && state.combatants.some((c) => c.characterId === updated.id))) await resendInitiativeState(io, campaignId);
  // A new size may have taken a token across the fog.
  const was = shown && maps.get(shown.id);
  if (shown && was) await afterFogEdited(io, campaignId, shown.id, was, shown);
}

/**
 * Rows of the table's effects that have ended, by any path: a form one of them
 * timed ends with it. Its rounds run out (`remainingRounds` at 0) is the
 * duration's end, which a True Polymorph outlasts. Called from
 * clearEffectConditions; never throws.
 */
export async function endFormsOfRows(io: Server, rows: ReadonlyArray<{ id: string; campaignId: string; targetCharacterId: string | null; targetTokenId: string | null; effect: unknown; hidden: boolean; remainingRounds?: number | null }>): Promise<void> {
  for (const row of rows) {
    if (!isFormRow(row)) continue;
    try {
      const reason: FormEndReason = typeof row.remainingRounds === 'number' && row.remainingRounds <= 0 ? 'duration' : 'ended';
      if (row.targetCharacterId) await endForm(io, row.campaignId, row.targetCharacterId, reason, row.id, undefined, row.hidden);
      else if (row.targetTokenId) await endTokenForm(io, row.campaignId, row.targetTokenId, row.id, reason, row.hidden);
    } catch (err) {
      logger.warn('a form did not end with its effect', { err, campaignId: row.campaignId, effectId: row.id });
    }
  }
}

/** Whether a row of the table's effects times a form. */
export const isFormRow = (row: { effect: unknown }): boolean => rec(row.effect).form === true;

/** A form by a spell: whoever it was cast on has no say in its end. */
export const isSpellForm = (row: { effect: unknown }): boolean => isFormRow(row) && rec(rec(row.effect).source).kind === 'spell';

/** What `character.form.view` answers: the form, its page (FormView), the rounds left on its row, its picture, whether the viewer may revert. */
export type FormPage = {
  form: Omit<StoredForm, 'creature'> | null;
  view: FormView | null;
  /** The rounds left on the row that times it; null for a form with no clock (a lasting True Polymorph). */
  remainingRounds: number | null;
  /** The creature's picture where this viewer may be shown it (listedPicture), else null. */
  picture: string | null;
  /** The viewer may end the form (revertForm, mayRevert). */
  canRevert: boolean;
};

/**
 * The form's page over the sheet, for whoever reads the sheet whole (services/sheetHp.ts sheetReadRule: the GM, the
 * owner, every member for a PC, a player handed the creature to play); anyone else is told the character is not there.
 * Without a form, all null: the sheet's own page. Its Armor Class counts the effects on the character the viewer is
 * shown (a hidden one the GM's alone).
 */
export async function viewForm(member: FormMember, characterId: string): Promise<FormOutcome<FormPage>> {
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId: member.campaignId }, select: { id: true, userId: true, data: true } });
  if (!character) return refuse('Character not found');
  const reader = { userId: member.userId, role: member.role };
  if (!(await sheetReadRule(member.campaignId, [character], [reader])).whole(reader, character)) return refuse('Character not found');
  const canRevert = await mayRevert(member, character);
  const form = formOf(character.data);
  if (!form) return { ok: true, form: null, view: null, remainingRounds: null, picture: null, canRevert };
  const row = form.effectId ? await prisma.activeEffect.findFirst({ where: { id: form.effectId, campaignId: member.campaignId }, select: { remainingRounds: true } }) : null;
  const view = await formViewOf(character.data, await effectsOn(member.campaignId, character.id, member.role === 'GM'));
  return { ok: true, form: publicForm(form), view, remainingRounds: row?.remainingRounds != null ? row.remainingRounds + (member.role === 'GM' ? 0 : (await minutesHeld(member.campaignId)).minutes * 10) : null, picture: await pictureFor(member, character.data), canRevert };
}

/** The table's effects on a character a viewer is shown: every one for the GM, none hidden for anyone else (services/effects.ts projectEffects). */
async function effectsOn(campaignId: string, characterId: string, gm: boolean): Promise<Effect[]> {
  return (await heldEffectsOn(prisma, campaignId, { characterId })).filter((h) => gm || !h.hidden).map((h) => h.effect);
}

/** The picture of the form's creature where the viewer may be shown it (listedPicture), else null; none once the library no longer has it. */
async function pictureFor(member: FormMember, sheet: unknown): Promise<string | null> {
  const form = formOf(sheet);
  if (!form) return null;
  const row = await prisma.creatureTemplate.findFirst({ where: { id: form.creatureId ?? '' }, select: { imageUrl: true } });
  return listedPicture(member, row?.imageUrl ?? null);
}

/** `url` where the app serves it to `userId` (an asset they may read), else null. */
async function servedPicture(url: string | null, userId: string): Promise<string | null> {
  const assetId = extractAssetId(url);
  return url && assetId && (await canReadAssetById(assetId, userId, false)) ? url : null;
}

/**
 * `url` as the list of options and the form's page show it. A player gets a picture only where it is theirs to read whatever stands on a
 * map: the instance's, one of this campaign's, or their own upload. By the serving rule alone, a picture would appear
 * there once a hidden token bears it, and say that the creature is there.
 */
async function listedPicture(member: FormMember, url: string | null): Promise<string | null> {
  if (member.role === 'GM') return servedPicture(url, member.userId);
  const id = extractAssetId(url);
  const asset = id ? await prisma.asset.findUnique({ where: { id }, select: { id: true, type: true, scope: true, uploadedById: true, campaignId: true } }) : null;
  if (!asset) return null;
  const apartFromTokens = asset.scope === 'GLOBAL' || asset.uploadedById === member.userId || (asset.scope === 'CAMPAIGN' && asset.campaignId === member.campaignId);
  return apartFromTokens && (await canReadAsset(asset, member.userId, false)) ? url : null;
}

/**
 * The values of the form a sheet is in (its Armor Class and saves for combat events and saves, services/combatEvents.ts,
 * effectClock.ts saveRoller; the form's page, viewForm), its creature read from the library or the form's copy; null
 * outside a form or where neither has it. Its Armor Class counts what of the sheet still counts (formSheetModifiers)
 * and the table's effects `applied` on the character, as a creature's stat block does.
 */
export async function formViewOf(sheet: unknown, applied: readonly Effect[] = []): Promise<FormView | null> {
  const form = formOf(sheet);
  const creature = await formCreatureOf(sheet);
  if (!form || !creature) return null;
  const mods = formSheetModifiers(sheet, form.mind, applied);
  return formView(sheet, creature, { mind: form.mind, keepsProficiencies: form.mind === 'own', ...(form.ownScores && { ownScores: true }) }, sheetProficiencyBonus(sheet), mods);
}

/**
 * What of a sheet still counts on a creature in a form (its Armor Class, saves and defenses; services/combatEvents.ts,
 * effectClock.ts saveRoller): the effects on the creature itself (the sheet's own active effects, source kind `manual`:
 * Shield of Faith, Barkskin) always; where the form keeps its mind (Wild Shape) its features too, all but its items
 * (gear that merges into the form is the GM's call). With them the table's effects `applied`, in the same call: a spell
 * on the sheet by hand and on the table counts once.
 */
export function formSheetModifiers(sheet: unknown, mind: StoredForm['mind'], applied?: readonly Effect[]): SourcedModifier[] {
  return collectModifiers({ sheet, applied, mind });
}

/**
 * The creature of the form a sheet is in (its stat block: the form's defenses), with the form's mind: the library's,
 * else the copy the form kept of it (a creature deleted while the form runs); null outside a form or where neither has it.
 */
export async function formCreatureOf(sheet: unknown, db: Prisma.TransactionClient = prisma): Promise<(FormCreature & { mind: StoredForm['mind'] }) | null> {
  const form = formOf(sheet);
  if (!form) return null;
  // Prisma drops an `undefined` filter: a form that names no creature would get any row of the library.
  const creature = await db.creatureTemplate.findFirst({ where: { id: form.creatureId ?? '' }, select: { name: true, challengeRating: true, creatureType: true, statBlock: true } });
  if (creature) return { ...creature, mind: form.mind };
  // Read through the pick-list again: a copy from an older version or a backup holds no more than a new one.
  const kept = formCreatureCopy(form.creature);
  return kept ? { name: form.name, challengeRating: kept.challengeRating, creatureType: kept.creatureType, statBlock: kept.statBlock, mind: form.mind } : null;
}

/**
 * One hit of typed parts on a sheet after its defenses, each type on its own and the types added up: the sheet's with the
 * table's effects on it (`applied`), or, in a form, the form's stat block defenses, the table's effects and what of the
 * sheet still counts (formSheetModifiers: its own active effects; in a Wild Shape its features, never its items). A form
 * whose creature is gone keeps the sheet's. The one count of the automatic mode (combatEvents.ts defend) and of a hit
 * applied by hand (`character.hp.update` with `parts`). `attacker`: the attacker's modifiers (res.ts defensesAgainst).
 */
export async function sheetHitAfterDefenses(
  sheet: unknown, applied: readonly Effect[], parts: readonly HitPart[], traits: HitTraits, attacker: readonly SourcedModifier[] = [], db: Prisma.TransactionClient = prisma,
): Promise<{ amount: number; parts: PartDefense[]; unread: string[] }> {
  const { modifiers, unread } = await defensesOnSheet(sheet, applied, db);
  return { ...hitAfterDefenses(parts, traits, defensesAgainst(attacker, modifiers, traits)), unread };
}

/** The modifiers a character's defenses are read from, its form's printed ones in their place while it is in one; `unread`: what of that text no rule reads. */
export async function defensesOnSheet(sheet: unknown, applied: readonly Effect[], db: Prisma.TransactionClient = prisma): Promise<{ modifiers: SourcedModifier[]; unread: string[] }> {
  const form = await formCreatureOf(sheet, db);
  const printed = form ? statBlockDefenses(form.statBlock) : null;
  return { modifiers: form && printed ? [...printed.modifiers, ...formSheetModifiers(sheet, form.mind, applied)] : collectModifiers({ sheet, applied }), unread: printed?.unread ?? [] };
}
