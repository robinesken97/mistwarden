// Added for Mistwarden on 2026-12-25.
/**
 * Spells that are cast over more than one moment (SRD 5.1), both held by their caster's concentration until they go off:
 *
 * - A spell cast with Ready (Actions in Combat, Ready): its slot is spent and its concentration begins as it is readied
 *   (`economy.use` ready with `spell`). It is let go with the reaction (the DM's ready.fire, the card's Use:
 *   services/reactions.ts), and is then cast like any other but for the slot, the turn, the components and Counterspell,
 *   which it had when it was readied. Not let go before the next turn starts, or its concentration broken, it is lost and
 *   the slot stays spent.
 * - A casting time of a minute or more in a fight (Casting Time, Longer Casting Times; the campaign's `longCasting`):
 *   `castLong` begins it with this turn's action, `castOn` goes on with it, ten turns a minute. A turn that ends without,
 *   or a broken concentration, breaks it off and no slot is spent. After the last one the spell is ready and is cast like
 *   any other, but for the turn. Outside a fight nothing is counted.
 *
 * What is held stands in the economy (`readied.spell`, `casting`), which only the DM and the creature's player are sent, and
 * on the sheet as its concentration with `holding`. The two follow each other: the economy goes where the sheet stops
 * concentrating (registerHeldSpellHooks), the sheet's concentration where the economy no longer holds the spell
 * (settleHeldSpell). Where the campaign keeps concentration by hand (`automation.concentration` manual) none is written.
 * A creature without a sheet concentrates on its token the same way (services/creatureConcentration.ts), the GM's alone.
 * Once cast, the concentration of holding is the spell's own from then on where it is a concentration spell (castHeld).
 */

import type { Server } from 'socket.io';
import { randomUUID } from 'crypto';
import type { Character } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { openSave } from '../utils/concentrationSaves';
import { slotsOnCastMode, takeInnate, takeSpellSlot } from '../utils/featureSpend';
import { toJson } from '../utils/prisma-json';
import { spellCostKind } from '../utils/rules/fifthEdition';
import { ritualCastable } from '../utils/rules/effects/castingOptions';
import { innateSpells } from '../utils/rules/effects/innate';
import { sheetSpellsNamed } from '../utils/rules/spellAbility';
import { withoutConcentration } from '../utils/concentrationSaves';
import { castingRounds, sameSpell } from '../utils/rules/castingTime';
import { tableRulesOf } from '../utils/rules/tableRules';
import type { EconomyUse } from '../validators/economy';
import { economyOf, getState, type HeldSpell, type TurnEconomy } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { inBackground } from '../utils/backgroundWork';
import { bestEffort, emitCharacterUpdated, getSocketInstance, onCharacterUpdated } from '../websocket/utils';
import { coveredFrame } from './areaZones';
import { castComponents, castsWithoutComponents, spokenProblem, voiceOf } from './castComponents';
import { MINDLESS, mindOf } from './spellResults';
import { keptPrepared, preparedProblem, unpreparedNote } from './combatCosts';
import { castConcentration, concentrationModeOf, type CastConcentration } from './creatureConcentration';
import { mapOfToken } from './creatureCombat';
import { sheetOut } from './bindingConditions';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { campaignEffectsMode, endConcentration, resendEffects } from './effects';
import { NotPaid } from './featureSave';
import { resendInitiativeState } from './initiative';
import { noticeRule } from './ruleNotice';
import { endConcentrationOf } from './concentration';
import { formOf } from './transform';
import { castAnyway, takeTurn } from './turnCosts';
// Cycles (both read this file), used at call time only.
import { askedByToken } from './heldEntries';
import { castInFormRefusal, isSpoken, spellRowOf, tableMap } from './combatEvents';
import { endReadyCard } from './reactions';
import { endHiding } from './stealth';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { tellGms } from './falls';
import { changeEconomy, emitToTokenPeople, modeOf, spendsSlot, type CampaignSettings, type EconomyActor, type Outcome } from './turnEconomy';

const refuse = (error: string) => ({ ok: false as const, error });
const lower = (text: unknown): string => (typeof text === 'string' ? text.trim().toLowerCase() : '');
type Holding = 'readied' | 'casting';
type AskedSpell = NonNullable<EconomyUse['spell']>;

interface SheetConcentration { spell?: unknown; librarySpellId?: unknown; holding?: unknown; pendingSaves?: unknown[] }
const concentrationOf = (sheet: unknown): SheetConcentration | null => {
  const held = (sheet as { concentration?: unknown } | null)?.concentration;
  return held && typeof held === 'object' ? held as SheetConcentration : null;
};
/** Whether the sheet's concentration holds a spell this way, whichever spell. */
const holds = (sheet: unknown, as?: Holding): boolean => { const h = concentrationOf(sheet)?.holding; return as ? h === as : h === 'readied' || h === 'casting'; };

export const SAVE_FIRST = 'Roll the concentration save first.';
/** A held spell whose concentration still owes a save (SRD 5.1, Concentration): it goes off only after that one. What the DM rolled in secret holds up nothing, which would tell of it. */
export const saveOwed = (sheet: unknown): boolean => holds(sheet) && !!concentrationOf(sheet)?.pendingSaves?.some(openSave);

/** Whether the sheet concentrates on this very spell itself: it was cast. */
const concentratesOn = (sheet: unknown, spell: HeldSpell): boolean => {
  const { spell: name, librarySpellId: id, holding } = concentrationOf(sheet) ?? {};
  return typeof name === 'string' && holding === undefined && sameSpell({ name, ...(typeof id === 'string' && { id }) }, spell);
};

const entryOf = (campaignId: string, tokenId: string) => {
  const state = getState(campaignId);
  return state.active ? state.combatants.find((c) => c.tokenId === tokenId) : undefined;
};
const turnsBegun = (campaignId: string, tokenId: string): number => getState(campaignId).turnsBegun?.[tokenId] ?? 0;

/** A line to the DM and the creature's player alone, as a turn hook's notice reaches them. */
const tellHolder = (io: Server, campaignId: string, token: Pick<Token, 'id' | 'controlledBy' | 'characterId' | 'summon'>, effect: string, text: string): Promise<void> =>
  emitToTokenPeople(io, campaignId, [token], 'effect.hook', { effect, text, tokenId: token.id });

// ── Beginning ──

/** What of the spell the server knows: its row, its level, and why this creature cannot hold it. */
interface Known { sheet: { id: string; data: unknown } | null; /** Cast by what a feature gives: no slot, its use is the sheet's to count. */ innate?: true; /** The key of the feature's use this cast takes. */ use?: string; /** That use is spent, where the asker may go on. */ spent?: string; /** Not on the sheet: the DM's word. */ unlisted?: true; /** Without a row, but of the list of a class that prepares: said, and held all the same (services/combatCosts.ts unpreparedNote). */ note?: string; ritual: boolean; row: Awaited<ReturnType<typeof spellRowOf>>; level: number; castingTime: string | null }

async function knownSpell(campaignId: string, token: Token, spell: AskedSpell, { dm, automation, ritual }: { dm: boolean; automation: unknown; ritual?: boolean }): Promise<Outcome<Known>> {
  const row = await spellRowOf(campaignId, spell);
  const character = token.characterId ? await prisma.character.findFirst({ where: { id: token.characterId, campaignId, gameSystem: 'FIFTH_EDITION' } }) : null;
  if (!character) return { ok: true, sheet: null, row, level: row?.level ?? spell.slotLevel ?? 0, castingTime: row?.castingTime ?? null, ritual: row?.ritual !== false };
  const data = sheetAsRead(character.gameSystem, character.data);
  const named = sheetSpellsNamed(data, spell) as Array<{ name: string; ritualOnly?: true; level?: unknown; castingTime?: unknown; ritual?: unknown }>;
  // The sheet's own row comes first, what its features give after it.
  const own = named[0];
  const given = innateSpells(data).filter((s) => s.spell && lower(s.spell) === lower(spell.name));
  const cantrips = (data as { spellcasting?: { cantrips?: unknown } } | null)?.spellcasting?.cantrips;
  const cantrip = Array.isArray(cantrips) && cantrips.some((name) => lower(name) === lower(spell.name));
  // Which way is meant where both cast it: with a slot level the slot, without one the feature's free use while one is left.
  const left = given.some((s) => !s.uses || s.uses.used < s.uses.max);
  const bySlot = given.length < named.length || given.some((s) => s.slotsToo);
  const innate = !cantrip && given.length > 0 && !(bySlot && (spell.slotLevel != null || !left));
  // Cast at will it takes nothing, so that way comes first.
  const free = innate ? given.find((s) => !s.uses) ?? given.find((s) => s.uses!.used < s.uses!.max) : undefined;
  const spent = innate && !left && !ritual ? `The free use of ${spell.name} is spent.` : undefined;
  if (spent && !dm && slotsOnCastMode(automation) === 'auto') return refuse(spent);
  const noRow = own.level === undefined && given.length === 0 && !cantrip;
  // One a feature keeps always prepared is the character's, with a row or without.
  const always = noRow && (await keptPrepared(campaignId, data, spell.name));
  const note = noRow && !always ? await unpreparedNote(campaignId, data, spell, row, undefined) : null;
  const unlisted = noRow && !always && !note;
  if (unlisted && !dm) return refuse(`${spell.name} is not among this character's spells`);
  const form = formOf(data);
  const inForm = form ? await castInFormRefusal(campaignId, spell, data, form.mind, false) : null;
  if (inForm) return refuse(inForm);
  const level = row?.level ?? (typeof own.level === 'number' ? own.level : noRow ? spell.slotLevel ?? 0 : cantrip ? 0 : given[0]?.level ?? 0);
  return { ok: true, sheet: { id: character.id, data }, row, level, castingTime: row?.castingTime ?? (typeof own.castingTime === 'string' ? own.castingTime : null), ...(innate && { innate }), ...(free?.uses && { use: free.key }), ...(spent && { spent }), ...(unlisted && { unlisted }), ...(note && { note }),
    ritual: named.some((s) => ritualCastable(data, { ...s, ...(always && { alwaysPrepared: true }), ritual: s.ritual === true || row?.ritual === true })) };
}

/**
 * The voice a spell with a verbal component takes as it is readied or its casting begins, as any cast does (SRD 5.1, Verbal;
 * services/castComponents.ts). `cast` is what follows once it is held: the hiding place is given away.
 */
async function voiceFor(actor: EconomyActor, token: Token, known: Known, spell: AskedSpell): Promise<Outcome<{ warning?: string; cast?: () => Promise<void> }>> {
  const { campaignId } = actor;
  const gm = actor.role === 'GM';
  if (!known.sheet && castsWithoutComponents(token.statBlock, spell.name)) return { ok: true };
  const entry = entryOf(campaignId, token.id);
  const table = entry && await isSpoken(campaignId, spell, known.sheet?.data) ? await tableMap(campaignId, entry.mapId) : null;
  if (!table) return { ok: true };
  const voice = await voiceOf(campaignId, table.map.id, token, known.sheet?.data, await coveredFrame(prisma, table.map), gm ? null : actor.userId);
  const mind = spokenProblem(spell.name, await mindOf(campaignId, token, known.sheet?.data), { effects: await campaignEffectsMode(campaignId), gm }, MINDLESS);
  if (mind.refusal) return refuse(mind.refusal);
  const { refusal, warning = mind.warning, forDm } = spokenProblem(spell.name, voice, { effects: await campaignEffectsMode(campaignId), gm });
  if (refusal) return refuse(refusal);
  return { ok: true, ...(warning && { warning }), cast: async () => {
    if (forDm) void tellGms(campaignId, spell.name, `${token.name} cast ${spell.name} aloud where it cannot speak, by something its player does not know of.`, token.id);
    if (!voice.shown && !voice.kept) await bestEffort('stealth.spell', () => endHiding(campaignId, token, 'spell'));
  } };
}

type Pay = (tx: Parameters<typeof takeSpellSlot>[0]) => Promise<Character | null>;

/** Take what the spell costs now and begin its concentration, in one step under the sheet's lock. */
async function takeHold(campaignId: string, known: Known, spell: HeldSpell, holding: Holding, { slot, concentrates, pay }: { slot: number | null; concentrates: boolean; pay?: Pay }): Promise<Character | null> {
  const id = known.sheet?.id;
  if (!id || (slot === null && !concentrates && !pay)) return null;
  const ended: EndedRow[] = [];
  let effects = 0;
  const written = await prisma.$transaction(async (tx) => {
    let character = pay ? await pay(tx) : null;
    if (slot !== null) {
      const taken = await takeSpellSlot(tx, id, slot);
      if (!taken.ok) throw new NotPaid(taken.error);
      character = taken.character;
    }
    if (!concentrates) return character;
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${id} FOR UPDATE`;
    const fresh = await tx.character.findUniqueOrThrow({ where: { id } });
    effects = await endConcentration(campaignId, id, tx, ended);
    const data = { ...withoutConcentration(sheetAsRead(fresh.gameSystem, fresh.data) as object), concentration: { spell: spell.name, ...(spell.id && { librarySpellId: spell.id }), startedAt: new Date().toISOString(), holding } };
    return tx.character.update({ where: { id }, data: { data: toJson(data) } });
  });
  if (effects > 0) await resendEffects(campaignId, getSocketInstance());
  await clearEffectConditions(ended, { concentration: false });
  return written;
}

/** Creatures whose sheet is just being written: the hook must not read the sheet of before as a broken concentration. */
const beginning = new Set<string>();
const keyOf = (campaignId: string, tokenId: string) => JSON.stringify([campaignId, tokenId]);

type Held = Outcome<{ economy: TurnEconomy; warning?: string }>;

/** What holding a spell does to a creature's concentration: refused until the GM agreed in `suggest`, or `begin`. Null for a sheet, and where nothing changes. */
async function creatureHold(io: Server, actor: EconomyActor, token: Token, known: Known, asked: AskedSpell, holding: Holding, settings: CampaignSettings, data: EconomyUse): Promise<CastConcentration> {
  if (known.sheet) return null;
  const { gameSystem } = await prisma.campaign.findUniqueOrThrow({ where: { id: actor.campaignId }, select: { gameSystem: true } });
  if (gameSystem && gameSystem !== 'FIFTH_EDITION') return null;
  return castConcentration(io, { campaignId: actor.campaignId, gm: actor.role === 'GM', actor: token, spell: asked, row: known.row, automation: settings.automation, anyway: data.endsConcentration === true, holding });
}

/** What ends before a new spell can be held, as a refusal that asks; null where nothing does or the asker said yes. */
function asksToEnd(known: Known, data: EconomyUse, does: string): string | null {
  const held = concentrationOf(known.sheet?.data)?.spell;
  return typeof held === 'string' && held && !data.endsConcentration ? `${does} ends the concentration on ${held}` : null;
}

/**
 * Hold a spell: the economy first, at once, so two presses cannot take one action twice; then the sheet. Where the sheet
 * refuses (no slot left), the turn is given back.
 */
async function begin(io: Server, actor: EconomyActor, token: Token, known: Known, spell: HeldSpell, holding: Holding, settings: CampaignSettings, data: EconomyUse, put: (e: TurnEconomy) => TurnEconomy | string, more: { slot: number | null; warnings: Array<string | undefined | null>; pay?: Pay; cast?: () => Promise<void>; creature: CastConcentration }): Promise<Held> {
  const { campaignId } = actor;
  const mode = modeOf(settings.automation, 'standardActions');
  const warnings = more.warnings.flatMap((w) => w?.replace(/\.$/, '') ?? []);
  const key = keyOf(campaignId, token.id);
  if (beginning.has(key)) return refuse('That spell is on its way already');
  beginning.add(key);
  try {
    let before: TurnEconomy | undefined;
    const changed = changeEconomy(campaignId, token.id, (e) => {
      before = e;
      const { economy, problems } = takeTurn(e, randomUUID(), { kind: 'cast', slot: 'action', cantrip: known.level === 0 }, spendsSlot(mode, data.spend));
      if (problems.length > 0 && mode !== 'manual' && ((mode === 'auto' && actor.role !== 'GM') || (e.action && spendsSlot(mode, data.spend)))) return problems[0];
      if (mode !== 'manual') warnings.push(...problems.map(castAnyway));
      return put(mode === 'manual' ? e : economy);
    });
    if (!changed.ok) return changed;
    let written: Character | null;
    try {
      written = await takeHold(campaignId, known, spell, holding, { slot: more.slot, concentrates: settings.automation.concentration !== 'manual', pay: more.pay });
    } catch (error) {
      changeEconomy(campaignId, token.id, () => before!);
      if (error instanceof NotPaid) return refuse(error.message);
      throw error;
    }
    if (written) await emitCharacterUpdated(campaignId, written, { characterId: written.id, userId: actor.userId, tokensChanged: false });
    // A player is not answered later for it, nor told: what the creature concentrated on is the GM's.
    const held = more.creature && 'begin' in more.creature ? more.creature.begin() : undefined;
    if (actor.role === 'GM') await held;
    await resendInitiativeState(io, campaignId);
    await more.cast?.();
    return { ...changed, ...(warnings.length > 0 && { warning: warnings.join('. ') }) };
  } finally {
    beginning.delete(key);
  }
}

/** The DM is told of a player's spell that is not prepared, as at a cast (combatCosts.ts turnClaim); the DM who holds it reads it in the answer. */
function tellNote(actor: EconomyActor, token: Token, { note }: Known, spell: AskedSpell): void {
  if (note && actor.role !== 'GM') void tellGms(actor.campaignId, spell.name, `${tokenDisplayName(token)}: ${note}.`, token.id);
}

/** Ready a spell (the head of this file). */
export async function readySpell(io: Server, actor: EconomyActor, token: Token, settings: CampaignSettings, data: EconomyUse, warning?: string): Promise<Held> {
  const asked = await askedByToken(actor.campaignId, data.spell!, actor.role === 'GM', token.characterId);
  const known = await knownSpell(actor.campaignId, token, asked, { dm: actor.role === 'GM', automation: settings.automation });
  if (!known.ok) return known;
  if (known.castingTime && spellCostKind(known.castingTime) !== 'action') return refuse('Only a spell with a casting time of 1 action can be readied');
  const slotLevel = known.level === 0 || known.innate ? null : asked.slotLevel ?? known.level;
  if (slotLevel !== null && slotLevel < known.level) return refuse(`${asked.name} needs a slot of level ${known.level} or higher`);
  const { sheet, row } = known;
  const strict = modeOf(settings.automation, 'standardActions') === 'auto' && actor.role !== 'GM';
  const refused = sheet ? preparedProblem(sheet.data, asked, row, undefined, undefined, slotLevel !== null) : null;
  if (refused && strict) return refuse(refused);
  const unprepared = refused ?? known.note;
  const ends = asksToEnd(known, data, 'Readying a spell');
  if (ends) return refuse(ends);
  const creature = await creatureHold(io, actor, token, known, asked, 'readied', settings, data);
  if (creature && 'refusal' in creature) return refuse(creature.refusal);
  const voice = await voiceFor(actor, token, known, asked);
  if (!voice.ok) return voice;
  // Cast as any spell, so its material is asked for and used up now.
  const materials = sheet ? castComponents({ sheet, spell: asked, row, rules: settings.rules, effects: await campaignEffectsMode(actor.campaignId), gm: actor.role === 'GM', anyway: data.anyway === true }) : null;
  if (materials && !materials.ok) return materials;
  const slots = slotsOnCastMode(settings.automation);
  const spell: HeldSpell = { ...(row?.id && { id: row.id }), name: row?.name ?? asked.name, slotLevel };
  const byHand = slotLevel !== null && (!sheet || known.unlisted || slots === 'manual') ? `Mark the level ${slotLevel} slot by hand` : known.use && slots === 'manual' ? `Mark the use of ${asked.name} by hand` : null;
  // A feature's use goes as a slot does, by the same campaign rule, in the step that pays the material.
  const use = known.use && (slots === 'auto' || (slots === 'suggest' && data.spendSlot !== false)) ? known.use : undefined;
  const pay: Pay | undefined = use ? async (tx) => {
    await materials?.pay?.(tx);
    const taken = await takeInnate(tx, sheet!.id, use);
    if (!taken.ok) throw new NotPaid(taken.error);
    return taken.character;
  } : materials?.pay;
  const begun = await begin(io, actor, token, known, spell, 'readied', settings, data,
    (e) => (e.reaction ? 'The reaction is used this round: nothing to ready it with' : { ...withoutHeld(e, 'casting'), readied: { trigger: data.trigger!, spell } }),
    { slot: sheet && !known.unlisted && slotLevel !== null && (slots === 'auto' || (slots === 'suggest' && data.spendSlot !== false)) ? slotLevel : null, warnings: [warning, unprepared, known.spent, voice.warning, materials?.warning, byHand], pay, cast: voice.cast, creature });
  if (begun.ok) tellNote(actor, token, known, asked);
  return begun;
}

/** Begin a casting time of a minute or more, or go on with it (the head of this file). */
export async function castLong(io: Server, actor: EconomyActor, token: Token, settings: CampaignSettings, data: EconomyUse, warning?: string): Promise<Held> {
  const { campaignId } = actor;
  if (getState(campaignId).currentTokenId !== token.id) return refuse('A long casting takes the action of the creature\'s own turn');
  const now = turnsBegun(campaignId, token.id);
  if (data.action === 'castOn') {
    const mode = modeOf(settings.automation, 'standardActions');
    const changed = changeEconomy(campaignId, token.id, (e) => {
      const { casting } = e;
      if (!casting) return 'No long casting is under way';
      if (casting.done >= casting.rounds) return `${casting.spell.name} is ready to be cast`;
      if (casting.at === now) return 'This turn\'s action went into the casting already';
      if (mode !== 'manual' && spendsSlot(mode, data.spend) && e.action) return 'The action is used this turn.';
      return { ...e, ...(spendsSlot(mode, data.spend) && { action: true }), casting: { ...casting, done: casting.done + 1, at: now } };
    });
    if (!changed.ok) return changed;
    await resendInitiativeState(io, campaignId);
    return { ...changed, ...(warning && { warning }) };
  }
  const asked = await askedByToken(actor.campaignId, data.spell!, actor.role === 'GM', token.characterId);
  const known = await knownSpell(campaignId, token, asked, { dm: actor.role === 'GM', automation: settings.automation, ritual: data.ritual === true });
  if (!known.ok) return known;
  const rounds = castingRounds(known.castingTime, data.ritual === true);
  if (rounds === null) return refuse(`${asked.name} has no casting time of a minute or more`);
  if (data.ritual && !known.ritual) return refuse(`${asked.name} cannot be cast as a ritual here`);
  const ends = asksToEnd(known, data, 'A long casting');
  if (ends) return refuse(ends);
  const creature = await creatureHold(io, actor, token, known, asked, 'casting', settings, data);
  if (creature && 'refusal' in creature) return refuse(creature.refusal);
  const voice = await voiceFor(actor, token, known, asked);
  if (!voice.ok) return voice;
  const slotLevel = known.level === 0 || known.innate || data.ritual ? null : asked.slotLevel ?? known.level;
  const spell: HeldSpell = { ...(known.row?.id && { id: known.row.id }), name: known.row?.name ?? asked.name, slotLevel, ...(data.ritual && { ritual: true as const }) };
  const begun = await begin(io, actor, token, known, spell, 'casting', settings, data, (e) => ({ ...withoutHeld(e, 'readied'), casting: { spell, rounds, done: 1, at: now } }), { slot: null, warnings: [warning, known.note, known.spent, voice.warning], cast: voice.cast, creature });
  if (begun.ok) tellNote(actor, token, known, asked);
  if (begun.ok && tableRulesOf(settings.rules).longCasting) noticeRule(campaignId, settings.rules, 'longCasting');
  return begun;
}

// ── Going off ──

/** The held spell this cast is, by the economy now: one let go with the reaction, or a long casting that is done, begun as the ritual it is cast as or not. */
export function heldCast(campaignId: string, tokenId: string | undefined, spell: { id?: string; name: string; slotLevel?: number | null } | undefined, ritual: boolean): Holding | null {
  const entry = tokenId && spell ? entryOf(campaignId, tokenId) : undefined;
  if (!entry || !spell) return null;
  const { readied, casting } = economyOf(entry);
  const level = (held: HeldSpell) => held.slotLevel === null || spell.slotLevel == null || spell.slotLevel === held.slotLevel;
  if (readied?.released && readied.spell && sameSpell(readied.spell, spell) && level(readied.spell)) return 'readied';
  if (casting && casting.done >= casting.rounds && sameSpell(casting.spell, spell) && (casting.spell.ritual === true) === ritual) return 'casting';
  return null;
}

/** The economy without the held spell that was just cast. */
export function withoutHeld(e: TurnEconomy, holding: Holding): TurnEconomy {
  const next = { ...e };
  delete next[holding];
  return next;
}

/** Why a spell of a minute or more cannot be cast with one action now, or null: not in a fight, the rule off, or its casting done. */
export function longCastProblem(campaignId: string, rules: unknown, spellName: string, castingTime: string | null | undefined, ritual: boolean): string | null {
  const rounds = castingRounds(castingTime, ritual);
  if (rounds === null || !tableRulesOf(rules).longCasting) return null;
  noticeRule(campaignId, rules, 'longCasting');
  return `${spellName} takes the action of ${rounds} turns in a row: begin its casting first`;
}

// ── Ending ──

/** Whether what the sheet or the token concentrates on is held by its concentration, and by the economy no more. */
function heldNoMore(campaignId: string, tokenId: string, sheet: unknown): boolean {
  const entry = entryOf(campaignId, tokenId);
  const e = entry && economyOf(entry);
  return (holds(sheet, 'readied') && !(e?.readied?.spell && !e.readied.released)) || (holds(sheet, 'casting') && !e?.casting);
}

/**
 * A held spell was cast for a character, and the cast stands: the concentration of holding it is over, and where the spell
 * needs concentration it is the spell's own from now on. No effect ends by it: what the spell held before ended as it was
 * held, so the rows there are the ones this cast put on. The page's own cast then saves the same concentration. Never throws.
 */
export async function castHeld(campaignId: string, characterId: string, tokenId: string, uses: Holding, spell: AskedSpell): Promise<void> {
  await bestEffort('spells.cast', async () => {
    const row = await spellRowOf(campaignId, spell);
    const { automation } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { automation: true } });
    const byHand = concentrationModeOf(automation) === 'manual';
    const written = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
      const fresh = await tx.character.findFirst({ where: { id: characterId, campaignId, gameSystem: 'FIFTH_EDITION' } });
      if (!fresh) return null;
      const data = sheetAsRead(fresh.gameSystem, fresh.data) as object;
      const held = concentrationOf(data);
      // A readied spell let go is held no more; a long casting is until now, unless the concentration broke meanwhile. Another spell's stays.
      if (held ? !heldNoMore(campaignId, tokenId, data) : uses === 'casting' || byHand) return null;
      const own = sheetSpellsNamed(data, spell)[0] as { concentration?: unknown; duration?: unknown };
      const begins = !byHand && (own.concentration === true || row?.concentration === true) && sheetOut(data) === null;
      if (!held && !begins) return null;
      const duration = row?.duration ?? (typeof own.duration === 'string' ? own.duration : null);
      const concentration = { spell: row?.name ?? spell.name, ...(row?.id && { librarySpellId: row.id }), startedAt: new Date().toISOString(), ...(duration && { duration }) };
      return tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...withoutConcentration(data), ...(begins && { concentration }) }) } });
    });
    if (written) await emitCharacterUpdated(campaignId, written, { characterId, userId: written.userId, tokensChanged: false });
  });
}

/**
 * The sheet's concentration on a held spell ends where the economy no longer holds it: let go, lost as the next turn
 * started, dropped by hand, broken off, or its fight over. The name of the spell where it ended here. Never throws.
 */
export async function settleHeldSpell(campaignId: string, characterId: string | null | undefined, tokenId: string): Promise<string | null> {
  let spell: string | null = null;
  if (beginning.has(keyOf(campaignId, tokenId))) return spell;
  await bestEffort('spells.held', async () => {
    if (!characterId) {
      const held = concentrationOf((await mapOfToken(campaignId, tokenId))?.token.creatureState)?.spell;
      const { ended } = await endConcentrationOf(campaignId, { tokenId }, ({ concentration }) => heldNoMore(campaignId, tokenId, { concentration }));
      if (ended && typeof held === 'string') spell = held;
      return;
    }
    const character = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { gameSystem: true, data: true } });
    if (character?.gameSystem !== 'FIFTH_EDITION' || !holds(character.data)) return;
    const { character: written, ended } = await endConcentrationOf(campaignId, { characterId }, (sheet) => heldNoMore(campaignId, tokenId, sheet));
    if (!ended) return;
    const held = concentrationOf(character.data)?.spell;
    if (typeof held === 'string') spell = held;
    await emitCharacterUpdated(campaignId, written, { characterId, userId: written.userId, tokensChanged: false });
  });
  return spell;
}

/** The combatants of a fight that is over hold nothing any more. */
export async function settleAfterFight(campaignId: string, combatants: ReadonlyArray<{ tokenId: string; characterId: string | null }>): Promise<void> {
  const creatures = combatants.some((c) => !c.characterId) ? await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } }) : [];
  const holding = new Set(creatures.flatMap((m) => (Array.isArray(m.tokens) ? m.tokens as unknown as Token[] : [])).filter((t) => holds(t.creatureState)).map((t) => t.id));
  for (const c of combatants) if (c.characterId || holding.has(c.tokenId)) await settleHeldSpell(campaignId, c.characterId, c.tokenId);
}

/** A turn passed: a long casting whose turn ended without its action is broken off, and a spell readied before the turn that starts is lost.*/
export async function heldSpellTurn(io: Server, campaignId: string, change: { prev: string | null; next: string | null }): Promise<void> {
  const tokenOf = async (tokenId: string) => {
    const entry = entryOf(campaignId, tokenId);
    const map = entry && await prisma.map.findFirst({ where: { id: entry.mapId, campaignId }, select: { tokens: true } });
    return { entry, token: (Array.isArray(map?.tokens) ? map.tokens as unknown as Token[] : []).find((t) => t.id === tokenId) };
  };
  if (change.prev) {
    // Alone in the order its next turn has begun already.
    const begun = turnsBegun(campaignId, change.prev) - (change.prev === change.next ? 1 : 0);
    let broken: HeldSpell | undefined;
    const changed = changeEconomy(campaignId, change.prev, (e) => {
      if (!e.casting || e.casting.at >= begun) return null;
      broken = e.casting.spell;
      return withoutHeld(e, 'casting');
    });
    if (changed.ok && broken) {
      const { entry, token } = await tokenOf(change.prev);
      await resendInitiativeState(io, campaignId);
      await settleHeldSpell(campaignId, entry?.characterId ?? token?.characterId, change.prev);
      if (token) await tellHolder(io, campaignId, token, broken.name, `The casting of ${broken.name} is broken off: the turn ended without its action. No slot is spent.`);
    }
  }
  if (change.next) {
    const { entry, token } = await tokenOf(change.next);
    const characterId = entry?.characterId ?? token?.characterId;
    const lost = characterId || holds(token?.creatureState) ? await settleHeldSpell(campaignId, characterId, change.next) : null;
    if (token && lost) await tellHolder(io, campaignId, token, lost, `The readied ${lost} was not let go and is lost. A slot spent on it stays spent.`);
  }
}

/** A sheet was sent that no longer concentrates on the spell its combatant holds: the spell is gone. `left`: the caster itself is, so also one let go, and where the campaign keeps concentration by hand. */
async function followSheet(campaignId: string, holder: { characterId: string } | { tokenId: string }, sheet: unknown, left = false): Promise<void> {
  const state = getState(campaignId);
  if (!state.active) return;
  for (const { tokenId, mapId } of state.combatants.filter((c) => ('tokenId' in holder ? c.tokenId === holder.tokenId : c.characterId === holder.characterId))) {
    if (beginning.has(keyOf(campaignId, tokenId))) continue;
    const entry = entryOf(campaignId, tokenId)!;
    const { readied, casting } = economyOf(entry);
    const gone: Holding[] = [...(readied?.spell && (left || !readied.released) && !holds(sheet, 'readied') ? ['readied' as const] : []), ...(casting && !holds(sheet, 'casting') ? ['casting' as const] : [])];
    if (gone.length === 0) continue;
    const { automation } = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true } })) ?? {};
    if ((automation as { concentration?: unknown } | null | undefined)?.concentration === 'manual' && !left) continue;
    // Cast from the sheet without a target on the map: the concentration is the spell's own now, and nothing was broken off.
    const cast = !!casting && concentratesOn(sheet, casting.spell);
    let dropped = false;
    const changed = changeEconomy(campaignId, tokenId, (e) => {
      const next = gone.reduce((left, holding) => (left[holding] === (holding === 'readied' ? readied : casting) ? withoutHeld(left, holding) : left), e);
      dropped = next !== e;
      return dropped ? next : null;
    });
    if (!changed.ok || !dropped) continue;
    const io = getSocketInstance();
    await resendInitiativeState(io, campaignId);
    if (gone.includes('readied')) await endReadyCard(io, campaignId, tokenId);
    const map = await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
    const token = (Array.isArray(map?.tokens) ? map.tokens as unknown as Token[] : []).find((t) => t.id === tokenId);
    if (!token) continue;
    for (const holding of gone) {
      if (holding === 'casting' && cast) continue;
      const { name, slotLevel } = (holding === 'readied' ? readied!.spell : casting!.spell)!;
      await tellHolder(io, campaignId, token, name, holding === 'readied'
        ? `The concentration is over: the readied ${name} is lost.${slotLevel === null ? '' : ' Its slot stays spent.'}`
        : `The concentration is over: the casting of ${name} is broken off. No slot is spent.`);
    }
  }
}

/** A creature's concentration that held a spell is over (services/concentration.ts), or another spell's now: the spell is gone with it. Never throws. */
export const dropHeldSpell = (campaignId: string, tokenId: string, now: { concentration: unknown }): Promise<void> =>
  bestEffort('spells.held', () => followSheet(campaignId, { tokenId }, now));

/** A character left its campaign (services/characterLeaving.ts): what it readied with a spell or was casting is lost. Never throws. */
export const loseHeldSpells = (campaignId: string, characterId: string): Promise<void> =>
  bestEffort('spells.held', () => followSheet(campaignId, { characterId }, { concentration: null }, true));

let unhook: (() => void) | null = null;
/** Follow every sheet that is sent. Once per process. */
export function registerHeldSpellHooks(): void {
  if (unhook) return;
  unhook = onCharacterUpdated(({ campaignId, characterId, gameSystem, data }) => {
    if (gameSystem === 'FIFTH_EDITION') inBackground('spells.held', () => bestEffort('spells.held', () => followSheet(campaignId, { characterId }, data)));
  });
}
