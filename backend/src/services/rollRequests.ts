// Added for Mistwarden on 2026-12-25.
/**
 * The DM asks for a check: an ability check, a skill check or a saving throw, of one creature or several.
 *
 * - `check.request`: each creature's player is sent a prompt (`check.prompt`), the GMs the whole request (`check.state`).
 * - `check.answer`: one roll a creature, made here with what its conditions, effects and features give, or the d20 rolled at
 *   the table where the campaign rolls its dice there, as for `combat.save`. The DM may answer for anyone.
 * - `check.close`: the DM ends the request with what was rolled, or withdraws it. It ends by itself once all have rolled.
 *
 * A group check (SRD 5.1, Group Checks): with a DC the group succeeds when at least half of those asked do; whoever has not
 * rolled when the DM closes it is no success. A saving throw is each creature's own and has no verdict.
 *
 * What players are told: of their own creatures alone, one message a creature, so nothing says that others were asked or how
 * many. The DC and their own success only with `showDc`. The group's verdict is the DM's, to announce: a player's part is over
 * with their own answers. A roll from a character sheet every member reads is
 * public, any other the GMs' and that creature's players'.
 *
 * A Stealth check is kept as `stealth.roll` keeps one (services/stealth.ts keepStealth) and as secret: its roller and the GMs read it,
 * nobody else, not even another player of that creature.
 *
 * A check that needs sight (`check.sight`; SRD 5.1, Blinded) fails without a roll for a blinded creature where the campaign's
 * `conditionsOnRolls` is `auto`. With `suggest`, and where only the DM knows of the blindness, it is rolled and the DM is told.
 *
 * - A `purpose` (services/checkPurposes.ts) says what the check is for: it brings the DC, or a second creature with a check of its own
 *   (`against`), and each answer its `outcome`. Both are the DMs' alone. Such a request has no group verdict.
 * - `helped` on a creature asked: advantage on that check by the DM's word, whatever `conditionsOnRolls` says.
 * - An answer may name a die the character holds (`die`): rolled with it and used up. With a typed total it is only used up.
 *
 * A save the app would roll for a creature whose player throws the dice by hand is asked with the same cards (`askRoll`): a zone's, a
 * turn's, a ward's, and the few checks it rolls so. It is `byApp` to the DMs, stays open for a day, and whoever rolls it goes on with the answer.
 * A chase asks its checks here too (services/chase.ts, AskedFor): it brings its own advantage or disadvantage, hears each result, and one the
 * server answers itself in the same breath is `quiet`: no card is sent for it.
 *
 * Requests are kept in memory, as open contests are (services/turnEconomy.ts): one is gone with a server restart.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { readTokens } from '../utils/prisma-json';
import { inBackground } from '../utils/backgroundWork';
import { spendRefusal, takeGrantedDie } from '../utils/featureSpend';
import { firstDieIs } from '../utils/foretold';
import {
  ABILITY_LABELS, abilityModifier, abilityTermOf, breakdown, conditionsOnRollsMode, FIFTH_EDITION_ABILITY_NAMES, ABILITY_KEYS, fifthEditionCustomSkillBreakdown, fifthEditionSkillBreakdown, findSkill, grantedDieFits, readGrantedDice, sameGrantedDie, formatModifier, ruledTerms, sheetAbilityModifier,
  sheetAbilityScore, sheetProficiencyBonus, totalLevel, type Breakdown,
} from '../utils/rules/fifthEdition';
import { checkTerms, collectModifiers, grantedProficiencyTerms, situationOffers, statTerms, withTold, type SituationOffer } from '../utils/rules/effects/evaluate';
import { sheetWithoutHiddenConditions } from '../utils/sheetConditions';
import type { RollTerm } from '../utils/rules/effects/rollTerms';
import type { AbilityKey, StatTarget } from '../utils/rules/effects/model';
import type { AskedCheck, CheckAnswer, CheckClose, CheckRequest } from '../validators/rollRequests';
import type { AuthenticatedFields } from '../websocket/auth';
import type { Token } from '../websocket/shared';
import { bestEffort, campaignSockets, emitCharacterUpdated, stillInCampaign } from '../websocket/utils';
import { isThievesTools } from '../validators/rollRequests';
import { contestOutcome, outcomeFor, settlePurpose, standardMode, tellOutcome, type CheckOutcome, type HeldPurpose } from './checkPurposes';
import { carries, toolSkill } from './toolChecks';
import { typedExpression, typedRefusal, typedWords } from './typedRolls';
import { rollForMember } from './dice';
import { tellGms } from './falls';
import { d20Ruling, effectsOn, saveRoller, skillCheck, type D20Ruling } from './effectClock';
import { seenBy, termsReadBy, type Seen } from './effects';
import { playersAmong } from './permissions';
import { sheetReadByAll } from './sheetHp';
import { fifthBlock, keepStealth, listedSkill, sheetHas, sneakingToken } from './stealth';
import { formOf, formViewOf } from './transform';
import type { EconomyActor, Outcome } from './turnEconomy';
import { sheetPlayers, tokenPlayers } from '../utils/standIns';
import { automaticSuccess, proficiencyDice, tableRulesOf, type TableRules } from '../utils/rules/tableRules';

const refuse = (error: string) => ({ ok: false as const, error });

/** At most this many open requests per campaign. */
export const OPEN_REQUESTS_MAX = 20;
/** A request not rolled out within this long is dropped (when next read), as a contest is. */
export const REQUEST_TTL_MS = 30 * 60 * 1000;
/** One of the app's own stays for a day: what it decides waits for it. */
const ASK_TTL_MS = 24 * 60 * 60 * 1000;

/** What a creature rolled. `total` is null where a condition decided a save without a roll (`automatic`); `success` where there is no DC. */
export interface CheckResult { total: number | null; success: boolean | null; automatic?: true; /** The DM's alone: the automatic success rule decided, whatever was rolled. */ byRule?: true; /** The DM's alone: the token whose Stealth total this is now; absent for a creature not on the map the table is on. */ kept?: string }

/** A check as asked, its ability settled. */
type SettledCheck = Required<Pick<AskedCheck, 'kind' | 'ability'>> & { skill?: string; tool?: string; sight?: true };

interface AskedCreature {
  creatureId: string; characterId: string | null; tokenId: string | null; name: string; result: CheckResult | null;
  /** The DM says another helps it. */
  helped?: true;
  /** The other side of a contest, with its own check. */
  against?: true; check?: SettledCheck; label?: string;
  outcome?: CheckOutcome;
}

interface HeldRequest {
  id: string; campaignId: string; check: SettledCheck; label: string; purpose: HeldPurpose | null;
  dc: number | null; showDc: boolean; creatures: AskedCreature[]; startedAt: number;
  /** Who was sent each creature's prompt, by its id: told of its end too where they are no longer its player (its token hidden since). */
  prompted: Map<string, Set<string>>;
  /** The map whose whole party is asked for Stealth (services/partyStealth.ts). */
  partyOn?: string;
  /** What the answers so far bring about, one after the other. */
  settling: Promise<void>;
  /** A roll the app asks for itself (askRoll): how it is made with the answer, and who waits for it. */
  ask?: { d20?: D20Ruling; roll: (by: EconomyActor, given: RollGiven) => Promise<RollMade | null>; done: (made: RollMade | null) => void; /** The combat event that waits for it. */ eventId?: string };
  from?: AskedFor;
}
export type RollGiven = Pick<CheckAnswer, 'typed' | 'face'>;
interface RollMade { total: number | null; passed: boolean | null; rollId?: string }

/** What a service of the server's asks with, beside the DM's request. `edge`: advantage or disadvantage by the DM's word, whatever `conditionsOnRolls` says. `text`: what the check is about, as the creature's players are told it. */
export interface AskedFor { edge?: { label: string; effect: 'adv' | 'dis' }; text?: string; quiet?: true; answered?: (creatureId: string, result: CheckResult) => Promise<void> }

/** The request as the GMs are sent it (`check.state`). */
export interface CheckState {
  requestId: string;
  check: HeldRequest['check'];
  label: string;
  dc: number | null;
  showDc: boolean;
  status: 'open' | 'done' | 'closed' | 'withdrawn';
  creatures: AskedCreature[];
  /** How many succeeded so far; null without a DC. */
  successes: number | null;
  /** The `creatureId` of each that has not rolled. */
  missing: string[];
  /** Of those, whom no player has been sent the prompt of: the DM's to roll. */
  unasked: string[];
  verdict: Verdict | null;
  /** The app asks for it, as the player throws the dice by hand: nothing follows where it is ended without an answer. */
  byApp?: true;
  /** What the check is for; left out for none. Each creature's `outcome` says what came of it. */
  purpose?: CheckRequest['purpose'];
  /** What the check is about, as the prompts say it. */
  text?: string;
}

/** One creature's prompt, as its players are sent it (`check.prompt`). `dc` only where the DM shows it. */
export interface CheckPrompt { requestId: string; creatureId: string; characterId: string | null; tokenId: string | null; name: string; check: HeldRequest['check']; label: string; /** What the check is about: a chase's (services/chase.ts) what is in the way. */ text?: string; dc?: number; /** The DM set advantage by another's help. */ helped?: true; /** For real dice. */ d20?: D20Ruling; /** What the creature's features do in a situation the app cannot know: a switch each. */ offers?: SituationOffer[]; /** `d20` with one that gives advantage switched on. */ d20Told?: D20Ruling }

export type Verdict = 'success' | 'failure';

/** The group's result (SRD 5.1, Group Checks): "If at least half the group succeeds, the whole group succeeds." */
export const groupVerdict = (asked: number, successes: number): Verdict => (successes * 2 >= asked ? 'success' : 'failure');

const requests = new Map<string, HeldRequest>();
/** Rolled out, with a disarm that waits for a DM to send it: kept for their pages to have again, until it is sent, put away or past REQUEST_TTL_MS. */
const waitingDisarms = new Map<string, HeldRequest>();
/** The creatures a roll is being made for now, so that two answers at once are one roll. */
const rolling = new WeakSet<AskedCreature>();

/** The open requests of a campaign, or its `waitingDisarms`; those past REQUEST_TTL_MS are dropped here. */
function campaignRequests(campaignId: string, kept = requests): HeldRequest[] {
  const now = Date.now();
  return [...kept.values()].filter((r) => {
    if (r.campaignId !== campaignId) return false;
    if (now - r.startedAt <= (r.ask ? ASK_TTL_MS : REQUEST_TTL_MS)) return true;
    kept.delete(r.id);
    r.ask?.done(null);
    return false;
  });
}

/** Forget a campaign's open requests (it is deleted), or every campaign's (a restore replaces them all). */
export function clearRollRequests(campaignId?: string): void {
  for (const kept of [requests, waitingDisarms]) for (const r of kept.values()) if (campaignId === undefined || r.campaignId === campaignId) kept.delete(r.id);
}

/** Whether the roll is kept, and secret, as hiding. */
const isStealth = ({ skill }: SettledCheck): boolean => skill === 'stealth';

/** The open request that asks the party on this map for Stealth, or null. */
export function openPartyRequest(campaignId: string, mapId: string): CheckState | null {
  const held = campaignRequests(campaignId).find((r) => r.partyOn === mapId);
  return held ? stateOf(held, 'open') : null;
}

/** What the roll is called: "Strength (Intimidation) Check", "Wisdom Check", "Dexterity Save". */
export function checkLabel({ kind, ability, skill, tool }: SettledCheck): string {
  return `${ABILITY_LABELS[ability]}${skill ? ` (${findSkill(skill)?.label ?? skill})` : tool ? ` (${tool})` : ''} ${kind === 'save' ? 'Save' : 'Check'}`;
}

// ── A creature's bonus ──

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const nameOf = (ability: AbilityKey) => FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(ability)];
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * A stat block's bonus to a check, its effects aside: the ability's modifier, or for a skill it lists that total, with the
 * skill's own ability taken out and `ability` put in where another is used. Null where the scores it needs are not there.
 */
export function blockCheckBonus(statBlock: unknown, ability: AbilityKey, skill?: string): number | null {
  const block = fifthBlock(statBlock);
  if (!block) return null;
  const modifier = (key: AbilityKey) => { const score = num(rec(block.abilities)[key]); return score === null ? null : abilityModifier(score); };
  const own = skill ? findSkill(skill)?.ability : undefined;
  const listed = skill && own ? listedSkill(block, skill) : null;
  if (listed === null || own === ability) return listed ?? modifier(ability);
  const [from, to] = [modifier(own!), modifier(ability)];
  return from === null || to === null ? null : listed - from + to;
}

/** A creature's bonus to a check with its effects' numbers, by its terms, or null where nothing gives one. `hiddenToo` false leaves out the effects only the GM knows of. */
export async function checkBonus(campaignId: string, sheet: unknown, token: Token | null, row: { targetCharacterId: string | null; targetTokenId: string | null }, { ability, skill, tool }: SettledCheck, hiddenToo: boolean): Promise<Breakdown | null> {
  const applied = await effectsOn(campaignId, row, hiddenToo);
  const form = formOf(sheet);
  const mods = collectModifiers({ sheet, applied, mind: form?.mind });
  if (row.targetCharacterId && !form) {
    if (!sheetHas(sheet, nameOf(ability), skill && findSkill(skill)?.ability === ability ? skill : '')) return null;
    if (tool) return fifthEditionCustomSkillBreakdown(sheet, toolSkill(sheet, tool, nameOf(ability)) ?? { name: tool, ability: nameOf(ability) }, mods);
    return skill
      ? fifthEditionSkillBreakdown(sheet, skill, mods, ability)
      : breakdown([abilityTermOf(nameOf(ability), sheetAbilityModifier(sheet, nameOf(ability))), ...checkTerms(sheet, ability, mods)]);
  }
  const view = form ? await formViewOf(sheet) : null;
  if (form && !view) return null;
  // A form reads as a stat block: its scores and the skill totals worked out for it (rules/transform.ts formView).
  const base = view
    ? blockCheckBonus({
      abilities: Object.fromEntries(ABILITY_KEYS.map((key) => [key, view.abilities[key].score])),
      skills: Object.fromEntries(Object.entries(view.skills).map(([key, s]) => [key, s.bonus])),
    }, ability, skill)
    : blockCheckBonus(token?.statBlock, ability, skill);
  if (base === null) return null;
  const targets: StatTarget[] = [...(skill ? [`skill.${skill}` as StatTarget] : []), `check.${ability}`, 'check.all'];
  // Half a proficiency a feature gives (Jack of All Trades) goes with the character into its form.
  const granted = view && !(skill && view.skills[skill]?.proficient) ? grantedProficiencyTerms({ what: 'skill', skill: skill ?? null, ability }, 'none', mods, sheet) : [];
  return breakdown([{ label: 'Stat block', amount: base }, ...granted, ...statTerms(targets, mods, sheet ?? {})]);
}

// ── The campaign's optional check rules (utils/rules/tableRules.ts) ──

const checkRules = async (campaignId: string): Promise<TableRules> =>
  tableRulesOf((await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rules: true } }))?.rules);

/**
 * Whether the automatic success rule passes this check: from a sheet's score and proficiency (`terms`, its breakdown), or
 * a stat block's score and listed skills. A creature in a form rolls.
 */
function passesByRule(sheet: unknown, statBlock: unknown, { kind, ability, skill }: SettledCheck, dc: number, terms: readonly RollTerm[] | undefined): boolean {
  if (kind === 'save' || (sheet && formOf(sheet))) return false;
  if (sheet) {
    const name = nameOf(ability);
    const stored = num(rec(rec(rec(sheet).stats)[name]).score);
    const bonus = sheetProficiencyBonus(sheet);
    return automaticSuccess({
      dc, score: stored === null ? null : sheetAbilityScore(sheet, name, stored), level: totalLevel(sheet),
      proficient: !!terms?.some((t) => t.granted || ((t.kind === 'proficiency' || t.kind === 'expertise') && t.amount >= bonus)),
    });
  }
  const block = fifthBlock(statBlock);
  if (!block) return false;
  return automaticSuccess({ dc, score: num(rec(block.abilities)[ability]), level: 0, proficient: !!skill && listedSkill(block, skill) !== null });
}

// ── Who is asked, and who is told ──

/** The campaign's tokens with one of these ids, on any of its maps, by id. */
async function tokensById(campaignId: string, ids: readonly string[]): Promise<Map<string, { token: Token; mapId: string }>> {
  if (!ids.length) return new Map();
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
  return new Map(maps.flatMap((m) => readTokens(m.tokens).filter((t) => ids.includes(t.id)).map((token) => [token.id, { token, mapId: m.id }] as const)));
}

/** The players of each creature now, by its id, and what each of them is sent of the map. */
interface Players { of: Map<string, string[]>; seen: Map<string, Seen> }

/** A creature's players: who plays its sheet, and who plays the token the DM named, where they are sent it. */
async function playersOf(campaignId: string, creatures: readonly AskedCreature[]): Promise<Players> {
  const [owners, tokens] = await Promise.all([
    prisma.character.findMany({ where: { campaignId, id: { in: creatures.flatMap((c) => c.characterId ?? []) } }, select: { id: true, userId: true } }),
    tokensById(campaignId, creatures.flatMap((c) => c.tokenId ?? [])),
  ]);
  const ownerOf = new Map(owners.map((c) => [c.id, c.userId]));
  const sheetOf = (c: AskedCreature) => (c.characterId && ownerOf.has(c.characterId) ? sheetPlayers({ id: c.characterId, userId: ownerOf.get(c.characterId)! }) : []);
  const controllersOf = (c: AskedCreature) => (c.tokenId ? tokenPlayers(tokens.get(c.tokenId)?.token) : []);
  const players = await playersAmong(campaignId, [...new Set(creatures.flatMap((c) => [...sheetOf(c), ...controllersOf(c)]))]);
  const seen = players.length ? await seenBy(campaignId, players.map((userId) => ({ userId, role: 'PLAYER' }))) : new Map<string, Seen>();
  const theirs = (c: AskedCreature) => players.filter((userId) =>
    sheetOf(c).includes(userId) || (controllersOf(c).includes(userId) && seen.get(userId)?.tokenIds.has(c.tokenId!)));
  return { of: new Map(creatures.map((c) => [c.creatureId, theirs(c)])), seen };
}

const successesOf = (r: HeldRequest) => r.creatures.filter((c) => c.result?.success).length;
/** What this creature is asked for: a contest's other side its own check. */
const checkOf = (r: HeldRequest, c: AskedCreature): SettledCheck => c.check ?? r.check;
/** The verdict of a request that has ended: a group check's with a DC, else none. */
const verdictOf = (r: HeldRequest): Verdict | null => (r.purpose || r.dc === null || r.check.kind === 'save' ? null : groupVerdict(r.creatures.length, successesOf(r)));

const stateOf = (r: HeldRequest, status: CheckState['status']): CheckState => ({
  requestId: r.id, check: r.check, label: r.label, dc: r.dc, showDc: r.showDc, status,
  creatures: r.creatures.map((c) => ({ ...c })), successes: r.dc === null ? null : successesOf(r),
  missing: r.creatures.filter((c) => !c.result).map((c) => c.creatureId),
  unasked: r.creatures.filter((c) => !c.result && !r.prompted.has(c.creatureId)).map((c) => c.creatureId),
  verdict: status === 'done' || status === 'closed' ? verdictOf(r) : null,
  ...(r.purpose && { purpose: r.purpose.asked }), ...(r.from?.text && { text: r.from.text }), ...(r.ask && { byApp: true as const }),
});

/** Advantage the DM gives a creature that another helps. */
const HELPED_BY_DM = { label: 'Helped', effect: 'adv' } as const;
/** What the DM's word gives this creature's roll. */
const givenByDm = (r: HeldRequest, c: AskedCreature): Array<NonNullable<AskedFor['edge']>> => [...(c.helped ? [HELPED_BY_DM] : []), ...(r.from?.edge ? [r.from.edge] : [])];
/** That word alone, as a mode: both ways cancel. */
const modeByDm = (r: HeldRequest, c: AskedCreature): 'advantage' | 'disadvantage' | undefined => {
  const given = new Set(givenByDm(r, c).map((g) => g.effect));
  return given.size !== 1 ? undefined : given.has('adv') ? 'advantage' : 'disadvantage';
};

/** The switches a character's features offer on this check (model.ts `situation`), none of an effect only the GMs know of. A form reads as a stat block and a save has none. */
async function offersOn(campaignId: string, characterId: string, sheet: unknown, { kind, ability, skill }: HeldRequest['check']): Promise<SituationOffer[]> {
  if (kind === 'save' || !sheet || formOf(sheet)) return [];
  return situationOffers(sheet, { kind: 'check', ability, ...(skill && { skill }) }, collectModifiers({ sheet, applied: await effectsOn(campaignId, { targetCharacterId: characterId, targetTokenId: null }, false) }));
}

/** By creature, the d20 the server would roll for each prompt still to answer (a player with real dice throws it by hand) and the switches it offers. Only a sheet has those. */
const rulingsOf = async (r: HeldRequest): Promise<Map<string, Pick<CheckPrompt, 'd20' | 'offers' | 'd20Told'>>> => new Map(await Promise.all(r.creatures.filter((c) => !c.result && c.characterId).map(async (c) => {
  // As rollFor makes the roll of a creature its player answers for: nothing only the GMs know of.
  if (r.ask) return [c.creatureId, r.ask.d20 ? { d20: r.ask.d20 } : {}] as const;
  const check = checkOf(r, c);
  const weighed = async (d20: string) => (await skillCheck(r.campaignId, { id: '', characterId: c.characterId, conditions: [] }, check.skill ?? '', check.ability, d20, false, givenByDm(r, c), false)).ruled;
  const ruled = check.kind === 'save' ? (await saveRoller(r.campaignId, { targetCharacterId: c.characterId, targetTokenId: null }, check.ability, [], false))?.mode : await weighed('1d20');
  const byDm = modeByDm(r, c);
  const d20 = d20Ruling(ruled) ?? (byDm && !ruled ? { mode: byDm } : undefined);
  const sheet = check.kind === 'save' ? null : (await prisma.character.findFirst({ where: { id: c.characterId!, campaignId: r.campaignId, gameSystem: 'FIFTH_EDITION' }, select: { data: true } }))?.data;
  const offers = await offersOn(r.campaignId, c.characterId!, sheet, check);
  // Where conditions are kept by hand nothing else weighs on it.
  const told = offers.some((o) => o.does === 'adv') ? await weighed('2d20kh1') : undefined;
  const d20Told = told ? d20Ruling(told) : { mode: 'advantage' as const };
  return [c.creatureId, { ...(d20 && { d20 }), ...(offers.length > 0 && { offers }), ...(offers.some((o) => o.does === 'adv') && d20Told && { d20Told }) }] as const;
})));

/** The prompts a player has still to answer, kept as sent to them; each names its token only where they are sent it. */
const promptsFor = (r: HeldRequest, { of, seen }: Players, userId: string, d20: Awaited<ReturnType<typeof rulingsOf>>): CheckPrompt[] => r.creatures.filter((c) => !c.result && of.get(c.creatureId)!.includes(userId)).map((c) => {
  const { creatureId, characterId, tokenId, name, helped } = c;
  r.prompted.set(creatureId, (r.prompted.get(creatureId) ?? new Set()).add(userId));
  return { requestId: r.id, creatureId, characterId, tokenId: tokenId && seen.get(userId)?.tokenIds.has(tokenId) ? tokenId : null, name, check: checkOf(r, c), label: c.label ?? r.label, ...(r.from?.text && { text: r.from.text }), ...(helped && { helped }), ...(r.showDc && { dc: r.dc! }), ...d20.get(creatureId) };
});

/** Whether a creature's prompt is this member's to see end: they are its player now, or were sent it. */
const askedOf = (r: HeldRequest, { of }: Players, creatureId: string, userId: string): boolean => of.get(creatureId)!.includes(userId) || r.prompted.get(creatureId)?.has(userId) === true;

/** A result as the creature's players may read it: whether it was enough tells of the DC. A save a condition decided says so itself. */
const resultFor = (r: HeldRequest, { total, success, automatic }: CheckResult) => ({ total, ...((r.showDc || automatic) && { success }), ...(automatic && { automatic }) });

/** What a player is sent of a change: prompts of their creatures, the answer of one, that the request is over for them. */
interface ToPlayer { prompts?: CheckPrompt[]; answered?: object | false; over?: object | false }

/** Send the GMs the state and each player what `toPlayer` gives them (`only`: one of the two); after the change is made, so a failure is only logged. */
async function send(io: Server, r: HeldRequest, status: CheckState['status'], toPlayer: (userId: string) => ToPlayer, only?: 'GM' | 'PLAYER'): Promise<void> {
  if (r.from?.quiet) return;
  await bestEffort('check.state', async () => {
    const sockets = stillInCampaign(await campaignSockets(io, r.campaignId), r.campaignId);
    // Ended while this was on its way: the end is sent by who ended it, and an "open" after it would reopen the card.
    const overtaken = status === 'open' && !requests.has(r.id);
    const players = sockets.map((s) => { const { role, userId } = s as unknown as AuthenticatedFields; return role === 'PLAYER' && userId && only !== 'GM' ? toPlayer(userId) : null; });
    // After the prompts are made out: the state says who was sent none.
    const state = stateOf(r, status);
    for (const [i, s] of sockets.entries()) {
      if ((s as unknown as AuthenticatedFields).role === 'GM' && !overtaken && only !== 'PLAYER') s.emit('check.state', state);
      const { prompts, answered, over } = players[i] ?? {};
      for (const prompt of overtaken ? [] : prompts ?? []) s.emit('check.prompt', prompt);
      if (answered) s.emit('check.answered', answered);
      if (over) s.emit('check.over', over);
    }
  });
}

// ── The events ──

/** Ask for a check. The DM's alone (the handler refuses anyone else). */
export async function requestCheck(io: Server, actor: EconomyActor, data: CheckRequest, partyOn?: string, from?: AskedFor): Promise<Outcome<{ request: CheckState; warning?: string }>> {
  if (actor.role !== 'GM') return refuse('Only the DM can ask for a check');
  const { campaignId } = actor;
  const contest = data.purpose?.kind === 'contest' ? data.purpose : null;
  const asked = contest ? [...data.targets, contest.against] : data.targets;
  const tokens = await tokensById(campaignId, asked.flatMap((t) => ('tokenId' in t ? t.tokenId : [])));
  const characterIds = asked.flatMap((t) => ('characterId' in t ? t.characterId : tokens.get(t.tokenId)?.token.characterId ?? []));
  const characters = new Map((await prisma.character.findMany({ where: { id: { in: characterIds }, campaignId }, select: { id: true, name: true, gameSystem: true, data: true } })).map((c) => [c.id, c]));
  // One entry a creature: a character named by its sheet and by its token counts once.
  const creatures = new Map<string, AskedCreature>();
  for (const [at, target] of asked.entries()) {
    const token = 'tokenId' in target ? tokens.get(target.tokenId)?.token : undefined;
    if ('tokenId' in target && !token) return refuse('Token not found');
    if (token?.type === 'object') return refuse('An object makes no check');
    const characterId = 'characterId' in target ? target.characterId : token!.characterId ?? null;
    const character = characterId ? characters.get(characterId) : undefined;
    if (characterId && !character) return refuse('Character not found');
    if (character && character.gameSystem !== 'FIFTH_EDITION') return refuse('Checks are asked of 5E characters only');
    const creatureId = characterId ?? token!.id;
    const known = creatures.get(creatureId);
    const other = contest && at === data.targets.length ? settled(contest.check) : null;
    if (known && other) return refuse('A contest is between two creatures');
    if (known) { known.tokenId ??= token?.id ?? null; if (target.helped) known.helped = true; }
    else {
      creatures.set(creatureId, {
        creatureId, characterId, tokenId: token?.id ?? null, name: character?.name ?? token!.name ?? 'Creature', result: null,
        ...(target.helped && { helped: true as const }), ...(other && { against: true as const, check: other, label: checkLabel(other) }),
      });
    }
  }
  const check = settled(data.check);
  const unlike = [check, ...(contest ? [settled(contest.check)] : [])].some((c) => c.kind === 'skill' && c.ability !== findSkill(c.skill!)?.ability);
  if (unlike && !(await checkRules(campaignId)).skillOtherAbility) return refuse('This campaign asks a skill only with its own ability');
  const purpose = await settlePurpose(campaignId, data, [...creatures.values()]);
  if (!purpose.ok) return purpose;
  // A tool that is not in the inventory is said to the DM, who may have it lent; a creature without a sheet has none to read.
  const without = check.tool ? [...creatures.values()].filter((c) => !c.against && c.characterId && !carries(characters.get(c.characterId)!.data, check.tool!)).map((c) => c.name) : [];
  const warning = without.length ? `${without.join(', ')} ${without.length > 1 ? 'carry' : 'carries'} no ${isThievesTools(check.tool!) ? "thieves' tools" : check.tool}` : undefined;
  const held: HeldRequest = {
    id: randomUUID(), campaignId, check, label: checkLabel(check), purpose: purpose.purpose, dc: purpose.purpose?.dc ?? data.dc ?? null, showDc: data.showDc === true, creatures: [...creatures.values()], startedAt: Date.now(), prompted: new Map(), settling: Promise.resolve(),
  };
  if (partyOn) held.partyOn = partyOn;
  if (from) held.from = from;
  const players = await playersOf(campaignId, held.creatures);
  // Nothing is awaited between the count and the request being kept.
  if (campaignRequests(campaignId).filter((r) => !r.ask).length >= OPEN_REQUESTS_MAX) return refuse('Too many requests are open. Close one first.');
  requests.set(held.id, held);
  const d20 = await rulingsOf(held);
  await send(io, held, 'open', (userId) => ({ prompts: promptsFor(held, players, userId, d20) }));
  // The other side of a contest that no player has: by itself where the table is automatic, else, or where nothing gives its bonus, the DM's to roll.
  const other = held.creatures.find((c) => c.against && !players.of.get(c.creatureId)!.length);
  if (other && (await standardMode(campaignId)) === 'auto') await answerCheck(io, actor, { requestId: held.id, creatureId: other.creatureId });
  return { ok: true, request: stateOf(held, 'open'), ...(warning && { warning }) };
}

/**
 * Ask a creature's player for a roll the app would make, and the DMs, who may roll it for them or end it: `roll` makes it with the
 * answer. What it came to; null where it was ended without one. Waits as long as they do.
 */
export async function askRoll<T extends RollMade>(io: Server, campaignId: string, { characterId, tokenId, name, check, label, dc, showDc, d20, eventId }: { characterId: string | null; tokenId: string | null; name: string; check: SettledCheck; label: string; dc: number | null; showDc: boolean; d20?: D20Ruling; eventId?: string }, roll: (by: EconomyActor, given: RollGiven) => Promise<T | null>): Promise<T | null> {
  let done: (made: T | null) => void = () => undefined;
  const made = new Promise<T | null>((resolve) => { done = resolve; });
  const held: HeldRequest = {
    id: randomUUID(), campaignId, check, label, purpose: null, dc, showDc: showDc && dc !== null, startedAt: Date.now(), prompted: new Map(), settling: Promise.resolve(),
    creatures: [{ creatureId: (characterId ?? tokenId)!, characterId, tokenId, name, result: null }],
    ask: { ...(d20 && { d20 }), roll, done: done as (made: RollMade | null) => void, ...(eventId && { eventId }) },
  };
  requests.set(held.id, held);
  const players = await playersOf(campaignId, held.creatures);
  const rulings = await rulingsOf(held);
  await send(io, held, 'open', (userId) => ({ prompts: promptsFor(held, players, userId, rulings) }));
  return made;
}

/** A combat event the DM wants to go on: what it still asks for so is rolled by the app. */
export async function rollAsksOf(io: Server, campaignId: string, eventId: string, userId: string): Promise<void> {
  for (const r of campaignRequests(campaignId).filter((a) => a.ask?.eventId === eventId)) await answerCheck(io, { campaignId, userId, role: 'GM' }, { requestId: r.id, creatureId: r.creatures[0].creatureId });
}

/** The check with its ability: the skill's own where none is named, Dexterity for thieves' tools. */
const settled = (check: AskedCheck): SettledCheck => ({ ...check, ability: check.ability ?? (check.kind === 'skill' ? findSkill(check.skill)!.ability : 'dex') });

/** One answer whether the request is over, never was, is answered already, or is of a creature that is not theirs: it tells a player nothing of others asked. */
export const NOT_ASKED = 'No check is asked of that creature of yours now';

/** One creature's roll, for its player or the DM. A second one is refused. */
export async function answerCheck(io: Server, actor: EconomyActor, data: CheckAnswer): Promise<Outcome<CheckResultSent>> {
  const gm = actor.role === 'GM';
  if (data.bonus !== undefined && !gm) return refuse('Only the DM can give the bonus');
  const inApp = data.face !== undefined ? await typedRefusal(actor.campaignId) : null;
  if (inApp) return refuse(inApp);
  const held = campaignRequests(actor.campaignId).find((r) => r.id === data.requestId);
  // Read for the whole request, or for the ids given where there is none, never by whether the creature named is among
  // those asked: how long a refusal takes says no more than its words.
  const all = await playersOf(actor.campaignId, held?.creatures ?? [{ creatureId: data.creatureId, characterId: data.creatureId, tokenId: data.creatureId, name: '', result: null }]);
  const creature = held?.creatures.find((c) => c.creatureId === data.creatureId);
  if (!held || !creature || !requests.has(held.id)) return refuse(gm ? 'That request is over' : NOT_ASKED);
  const players = all.of.get(creature.creatureId)!;
  if (!gm && !players.includes(actor.userId)) return refuse(NOT_ASKED);
  // A player's request is over with their answer where nobody else was asked: the refusal is the same where others were.
  if (creature.result || rolling.has(creature)) return refuse(gm ? 'That check is rolled already' : NOT_ASKED);

  rolling.add(creature);
  let rolled: Outcome<Rolled>;
  let sneaking: Awaited<ReturnType<typeof sneakingToken>> = null;
  try {
    if (isStealth(checkOf(held, creature))) sneaking = await sneakingToken(actor.campaignId, creature, actor.userId);
    rolled = await rollFor(io, actor, held, creature, players, data);
  } finally {
    rolling.delete(creature);
  }
  if (!rolled.ok) return rolled;
  // Closed while the dice fell: the roll stands in the log, the request does not wait for it.
  if (!requests.has(held.id)) return refuse('The request was closed before the roll was in');
  const { total, passes, byRule, rollId } = rolled;
  const result: CheckResult = { total, success: byRule || (passes ?? (held.dc === null || creature.against || total === null ? null : total >= held.dc)), ...(passes !== undefined && { automatic: true }), ...(byRule && { byRule }), ...(sneaking && total !== null && { kept: sneaking.token.id }) };
  creature.result = result;
  if (sneaking && total !== null) keepStealth(actor.campaignId, sneaking, total, actor.userId);

  const done = held.creatures.every((c) => c.result);
  if (done) requests.delete(held.id);
  const { requestId, creatureId } = data;
  const isAsked = (c: AskedCreature, userId: string) => askedOf(held, all, c.creatureId, userId);
  // Settled now, not as it is sent: the last of two answers at once ends a player's part, and only that one.
  const waiting = held.creatures.filter((c) => !c.result);
  await send(io, held, done ? 'done' : 'open', (userId) => (isAsked(creature, userId) ? {
    // Who is no longer its player hears that the prompt has ended, not what was rolled; of Stealth, anyone but its roller.
    answered: { requestId, creatureId, ...(players.includes(userId) && (!isStealth(checkOf(held, creature)) || userId === actor.userId) && resultFor(held, result)) },
    over: !waiting.some((c) => isAsked(c, userId)) && { requestId },
  } : {}), held.purpose ? 'PLAYER' : undefined);
  const { answered } = held.from ?? {};
  // Not waited for: the chase it goes back to may be at work on a step of its own.
  if (answered) inBackground('what a check asked in a chase brought about', () => answered(creatureId, result));
  // What the check was for is worked out after the player has their answer, whose time would tell of it. The DMs' state goes out with it.
  held.ask?.done(rolled.made ?? null);
  if (held.purpose) {
    held.settling = held.settling.then(async () => {
      const outcomes = await settleOutcomes(io, actor, held, creature);
      if (outcomes.some((c) => c.outcome?.kind === 'disarm' && c.outcome.disarm)) waitingDisarms.set(held.id, held);
      await send(io, held, done ? 'done' : 'open', () => ({}), 'GM');
      for (const c of outcomes) await tellOutcome(held.campaignId, held.label, c, c.result!.total, c.outcome!);
    });
    inBackground('what an asked check brought about', () => held.settling);
  }
  return { ok: true, creatureId: creature.creatureId, ...(actor.role === 'GM' ? result : resultFor(held, result)), ...(rollId && { rollId }) };
}

/** What this answer settles of the request's purpose: its creature's own outcome, or a contest's for each whose other side has rolled too. */
async function settleOutcomes(io: Server, actor: EconomyActor, held: HeldRequest, creature: AskedCreature): Promise<AskedCreature[]> {
  if (!held.purpose) return [];
  if (held.purpose.asked.kind !== 'contest') {
    // The roll stands whatever comes of this.
    await bestEffort('check.outcome', async () => { creature.outcome = await outcomeFor(io, actor, held.purpose!, creature, held.id, creature.result!); });
    return creature.outcome ? [creature] : [];
  }
  const other = held.creatures.find((c) => c.against);
  if (!other?.result) return [];
  const ready = held.creatures.filter((c) => !c.against && c.result && !c.outcome);
  for (const c of ready) c.outcome = contestOutcome(c.result!.total, { creatureId: other.creatureId, name: other.name, total: other.result.total });
  return ready;
}

type CheckResultSent = { creatureId: string; total: number | null; success?: boolean | null; automatic?: true; byRule?: true; rollId?: string };
type Rolled = { total: number | null; passes?: boolean; byRule?: true; rollId?: string; made?: RollMade };

/** Whether a creature is blinded for a check that needs sight: it `fails`, or the DM is told (`tell`) where the table only suggests it or the roll's readers do not know. Null where it sees, or conditions are kept by hand. */
async function blindedFor(campaignId: string, sheet: unknown, token: Token | null, row: { targetCharacterId: string | null; targetTokenId: string | null }, hiddenToo: boolean): Promise<'fails' | 'tell' | null> {
  const table = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true } });
  const mode = conditionsOnRollsMode(table?.automation);
  if (mode === 'manual') return null;
  const isBlinded = (c: unknown) => typeof c === 'string' && c.trim().toLowerCase() === 'blinded';
  const blinded = async (all: boolean): Promise<boolean> => {
    const marked = sheet ? rec(all ? sheet : sheetWithoutHiddenConditions(sheet)).conditions : token?.conditions.filter((c) => all || !token.hiddenConditions?.includes(c));
    return (Array.isArray(marked) && marked.some(isBlinded)) || (await effectsOn(campaignId, row, all)).some((e) => !e.off && e.modifiers.some((m) => m.kind === 'condition' && m.condition === 'blinded'));
  };
  if (await blinded(hiddenToo)) return mode === 'auto' ? 'fails' : 'tell';
  return !hiddenToo && (await blinded(true)) ? 'tell' : null;
}

type HeldDie = NonNullable<CheckAnswer['die']> & { characterId: string };
/** Why a typed total may not hold this die of the sheet; null where it may. */
async function heldDieRefusal(actor: EconomyActor, sheet: unknown, given: HeldDie, kind: 'save' | 'check'): Promise<string | null> {
  const refused = await spendRefusal(actor, given.characterId, 'granted dice');
  if (refused) return refused.error;
  const at = readGrantedDice(sheet)[given.index];
  if (!at || !sameGrantedDie(at, given)) return `The sheet holds no d${given.die} ${given.featureName} die from ${given.from} there`;
  return grantedDieFits(at, kind) ? null : `The ${at.featureName} die is not for this roll`;
}
/** Take it off the sheet: the total holds it. */
async function takeHeldDie(actor: EconomyActor, given: HeldDie): Promise<void> {
  const taken = await prisma.$transaction((tx) => takeGrantedDie(tx, given.characterId, given.index, given));
  if (taken.ok) await emitCharacterUpdated(actor.campaignId, taken.character, { characterId: given.characterId, userId: actor.userId, tokensChanged: false });
}

/** The dice of one answer: made by its roller, logged as any roll is. `passes` where a condition decides a save with no dice. */
async function rollFor(io: Server, actor: EconomyActor, held: HeldRequest, creature: AskedCreature, players: readonly string[], data: CheckAnswer): Promise<Outcome<Rolled>> {
  const { campaignId } = actor;
  const check = checkOf(held, creature);
  const { characterId } = creature;
  if (data.die && !characterId) return refuse('Only a character sheet holds a given die');
  const [character, found] = await Promise.all([
    characterId ? prisma.character.findFirst({ where: { id: characterId, campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, userId: true, npc: true, name: true, data: true } }) : null,
    characterId ? null : tokensById(campaignId, [creature.tokenId!]).then((t) => t.get(creature.tokenId!) ?? null),
  ]);
  if (!character && !found) return refuse('That creature is no longer in the campaign');
  if (held.ask) {
    if (data.die && !data.typed) return refuse('Type the total with that die in it');
    const die = data.die && { characterId: characterId!, ...data.die };
    const refused = die && await heldDieRefusal(actor, character!.data, die, check.kind === 'save' ? 'save' : 'check');
    if (refused) return refuse(refused);
    const made = await held.ask.roll(actor, { ...(data.typed && { typed: data.typed }), ...(data.face !== undefined && { face: data.face }) });
    if (!made) return refuse('The app cannot make this save now');
    if (die) await takeHeldDie(actor, die);
    return { ok: true, total: made.total, made, ...(made.total === null && made.passed !== null && { passes: made.passed }), ...(made.rollId && { rollId: made.rollId }) };
  }
  // Its bonus is the table's to read only where its sheet is; what the GMs alone read counts what only they know of.
  const stealth = isStealth(check);
  const open = !stealth && !!character && await sheetReadByAll(campaignId, character);
  const hiddenToo = stealth ? actor.role === 'GM' : !open && players.length === 0;
  const row = { targetCharacterId: characterId, targetTokenId: characterId ? null : creature.tokenId };
  const missing = refuse(`${creature.name} has no bonus to read for this: the DM can give one`);

  const rules = await checkRules(campaignId);
  // The die for the proficiency bonus, on a sheet's own numbers alone: a stat block's are one total, and a form reads as one.
  const dieFor = character && !formOf(character.data) && rules.proficiencyDie ? sheetProficiencyBonus(character.data) : 0;
  let byRule = false;
  // Real dice: the total as typed is the roll. Who may answer was settled above; no bonus is read and no reroll rule finds a die.
  const { typed } = data;
  // Read again, not taken from the client: a switch its features do not offer counts for nothing.
  const told = data.told && character ? (await offersOn(campaignId, character.id, character.data, check)).filter((o) => data.told!.includes(o.key)) : [];
  const { purpose: label, plus } = withTold('', creature.label ?? held.label, told);
  const toldTerm: RollTerm[] = plus > 0 ? [{ label: 'Double proficiency', amount: plus, granted: true }] : [];
  const d20 = data.mode === 'advantage' || told.some((o) => o.does === 'adv') ? '2d20kh1' : data.mode === 'disadvantage' ? '2d20kl1' : '1d20';
  let expression: string;
  let floor: Awaited<ReturnType<typeof skillCheck>>['floor'];
  let terms: RollTerm[] | undefined;
  const sightless = check.kind !== 'save' && check.sight ? await blindedFor(campaignId, character?.data, found?.token ?? null, row, hiddenToo) : null;
  if (sightless === 'fails') return { ok: true, total: null, passes: false };
  if (sightless === 'tell') await tellGms(campaignId, label, `${creature.name} is blinded: a check that needs sight fails.`, creature.tokenId ?? undefined);
  if (check.kind === 'save') {
    const roller = await saveRoller(campaignId, row, check.ability, data.mode ? [{ label: 'Chosen', effect: data.mode === 'advantage' ? 'adv' : 'dis' }] : [], hiddenToo);
    if (roller?.mode.autoFail || roller?.mode.autoSuccess) return { ok: true, total: null, passes: !roller.mode.autoFail };
    if (typed) expression = typedExpression(typed);
    else {
      // A sheet with neither the score nor a bonus of its own says nothing, as for a check: never +0.
      const blank = !roller || (!!character && !formOf(character.data) && num(rec(rec(rec(character.data).stats)[nameOf(check.ability)]).score) === null && num(rec(rec(rec(character.data).savingThrows)[nameOf(check.ability)]).bonus) === null);
      const bonus = blank ? data.bonus : roller.bonus;
      if (bonus === undefined) return missing;
      const kept = roller?.mode.mode === 'advantage' ? '2d20kh1' : roller?.mode.mode === 'disadvantage' ? '2d20kl1' : '1d20';
      const die = roller && !blank ? proficiencyDice<RollTerm>(roller.terms, dieFor) : null;
      if (roller && die) terms = [...die.terms, ...ruledTerms(roller.mode)];
      expression = roller ? `${kept}${roller.dice}${die?.dice ?? ''}${formatModifier(bonus + roller.mode.modifier - (die?.removed ?? 0))}` : `${d20}${formatModifier(bonus)}`;
    }
  } else if (typed) {
    expression = typedExpression(typed);
    // The total stands as thrown; a low enough DC is passed whatever it says.
    if (rules.autoSuccess && held.dc !== null) {
      const worked = await checkBonus(campaignId, character?.data, found?.token ?? null, row, check, hiddenToo);
      if (passesByRule(character?.data, found?.token.statBlock, check, held.dc, [...(worked?.terms ?? []), ...toldTerm])) byRule = true;
    }
  } else {
    const worked = await checkBonus(campaignId, character?.data, found?.token ?? null, row, check, hiddenToo);
    const bonus = worked?.total ?? data.bonus;
    if (bonus === undefined) return missing;
    // A low enough DC needs no luck. Shown, the DC may say so and nothing is rolled; hidden, the dice fall as ever and
    // the DM alone is told, so the answer says nothing of the DC. A d20 thrown already is kept and logged either way, and Stealth
    // is rolled always: its total is what counts later.
    if (rules.autoSuccess && held.dc !== null && passesByRule(character?.data, found?.token.statBlock, check, held.dc, [...(worked?.terms ?? []), ...toldTerm])) {
      if (held.showDc && data.face === undefined && !stealth) return { ok: true, total: null, passes: true };
      byRule = true;
    }
    const die = worked ? proficiencyDice<RollTerm>(worked.terms, dieFor) : null;
    // The skill's name alone picks what a feature gives it; a plain ability check names none.
    const made = await skillCheck(campaignId, found?.token ?? { id: '', characterId, conditions: [] }, check.skill ?? '', check.ability, `${d20}${die?.dice ?? ''}${formatModifier(bonus - (die?.removed ?? 0))}`, hiddenToo, givenByDm(held, creature));
    ({ expression } = withTold(made.expression, '', told));
    floor = made.floor;
    // The DM's word counts also where the table keeps conditions off its rolls.
    const byDm = made.ruled ? undefined : modeByDm(held, creature);
    if (byDm) {
      const [against, along] = byDm === 'advantage' ? ['2d20kl1', '2d20kh1'] : ['2d20kh1', '2d20kl1'];
      expression = expression.replace(/^(1d20|2d20k[hl]1)/, (rolled) => (rolled === against ? '1d20' : along));
    }
    if (die) terms = [...die.terms, ...(made.terms ?? [])];
  }
  // A typed total holds the die already: it is looked up before the roll and taken off after it.
  const given = data.die && { characterId: characterId!, ...data.die };
  if (given && typed) {
    const refused = await heldDieRefusal(actor, character!.data, given, check.kind === 'save' ? 'save' : 'check');
    if (refused) return refuse(refused);
  }
  // A d20 rolled at the table is the kept one already: advantage and disadvantage were the player's to roll.
  if (data.face !== undefined) expression = expression.replace(/^2d20k[hl]1/, '1d20');
  // Its reroll rules (Lucky), where the roller may use them; a d20 rolled at the table stands.
  const ownRules = !!characterId && data.face === undefined && !typed && !(await spendRefusal(actor, characterId, 'reroll rules'));
  const readers = stealth ? [] : players.filter((userId) => userId !== actor.userId);
  const rolled = await rollForMember(io, actor, {
    expression,
    terms: await termsReadBy(campaignId, actor, row, terms),
    characterName: character?.name ?? found!.token.name,
    purpose: `${label}${/^2d20kh/.test(expression) ? ' (Advantage)' : /^2d20kl/.test(expression) ? ' (Disadvantage)' : ''}${typed ? typedWords(typed) : ''}`,
    kind: check.kind === 'save' ? 'save' : 'check',
    ...(character ? { sheetId: character.id, ...(ownRules && { characterId: character.id }) } : { tokenId: found!.token.id, mapId: found!.mapId }),
    ...(given && !typed && { grantedDie: given }),
    ...(!open && { secret: true }),
  }, undefined, data.face !== undefined ? firstDieIs(data.face) : undefined, undefined, !open && readers.length ? { sentTo: readers, shapeOnly: [] } : undefined, floor);
  if (rolled.ok && given && typed) await takeHeldDie(actor, given);
  return rolled.ok ? { ok: true, total: rolled.roll.result, rollId: rolled.roll.id, ...(byRule && { byRule }) } : refuse(rolled.error);
}

/** The DM ends a request: with its verdict from what was rolled, or withdrawn, with none. */
export async function closeCheck(io: Server, actor: EconomyActor, data: CheckClose): Promise<Outcome<{ request: CheckState }>> {
  if (actor.role !== 'GM') return refuse('Only the DM can close a request');
  const held = campaignRequests(actor.campaignId).find((r) => r.id === data.requestId);
  // Rolled out already, its disarm put away: nobody is told, as nothing changes.
  const waits = held ? undefined : campaignRequests(actor.campaignId, waitingDisarms).find((r) => r.id === data.requestId);
  if (waits) {
    waitingDisarms.delete(waits.id);
    return { ok: true, request: stateOf(waits, 'done') };
  }
  if (!held) return refuse('That request is over');
  requests.delete(held.id);
  held.ask?.done(null);
  const status = data.withdraw ? 'withdrawn' : 'closed';
  const all = await playersOf(actor.campaignId, held.creatures);
  // For everyone else it was over with their own answer: another message would tell them that somebody had not rolled.
  const waiting = held.creatures.filter((c) => !c.result);
  await held.settling;
  await send(io, held, status, (userId) => ({
    over: waiting.some((c) => askedOf(held, all, c.creatureId, userId)) && { requestId: held.id, ...(data.withdraw && { withdrawn: true }) },
  }));
  return { ok: true, request: stateOf(held, status) };
}

/** A DM sent the disarm an asked check came to (`trap.disarm` with its `requestId`): the DMs' cards say what it did, and it waits no longer. */
export async function disarmSent(io: Server, campaignId: string, requestId: string | undefined, { disabled, setOff }: { disabled: boolean; setOff: boolean }): Promise<void> {
  const held = requestId ? campaignRequests(campaignId, waitingDisarms).find((r) => r.id === requestId) : undefined;
  if (!held) return;
  waitingDisarms.delete(held.id);
  for (const c of held.creatures) if (c.outcome?.kind === 'disarm') c.outcome = { kind: 'disarm', success: disabled, applied: true, areaId: c.outcome.areaId, setOff };
  await send(io, held, 'done', () => ({}), 'GM');
}

/** Whether this request still waits for a roll: a restart and REQUEST_TTL_MS end one. */
export const requestOpen = (campaignId: string, requestId: string): boolean => campaignRequests(campaignId).some((r) => r.id === requestId);

/** What is open for a member after a reconnect: every request for the GM, the prompts still to answer for a player. */
export async function openRollRequests(campaignId: string, role: string | undefined, userId: string | undefined): Promise<{ states: CheckState[]; prompts: CheckPrompt[] }> {
  if (role === 'GM') return { states: [...campaignRequests(campaignId, waitingDisarms).map((r) => stateOf(r, 'done')), ...campaignRequests(campaignId).map((r) => stateOf(r, 'open'))], prompts: [] };
  if (role !== 'PLAYER' || !userId) return { states: [], prompts: [] };
  const mine = await Promise.all(campaignRequests(campaignId).map(async (r) => ({ r, players: await playersOf(campaignId, r.creatures), d20: await rulingsOf(r) })));
  // Read after the wait: what was answered or closed meanwhile asks nothing any more.
  return { states: [], prompts: mine.flatMap(({ r, players, d20 }) => (requests.has(r.id) ? promptsFor(r, players, userId, d20) : [])) };
}
