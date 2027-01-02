// Added for Mistwarden on 2026-12-26.
/**
 * A save before an attack on a warded creature (model.ts modifier `ward`): the spell Sanctuary, Tranquility, Nature's Sanctuary.
 *
 * SRD 5.1, Sanctuary: "any creature who targets the warded creature with an attack or a harmful spell must first make a Wisdom
 * saving throw. On a failed save, the creature must choose a new target or lose the attack or spell." An area is not stopped.
 *
 * - `againstWard` is asked by combat.request and contest.start once nothing else can refuse the attack, and what it took goes back on a
 *   failure: an attack that is refused for another reason asks for no save, and choosing a new target costs nothing.
 *   By `automation.effects`: `auto` rolls the save and refuses the attack on a failure, `suggest` rolls it and says what it came to,
 *   `manual` only says that it is due.
 * - A failure holds while the attacker spends nothing of its turn: a new target, or the attack marked as used by hand, is the way on.
 *   A success holds for the attack it was made for, also where that is asked again (a material that was missing). Out of a fight
 *   both hold for a round. The DM who asks again after a failure has decided: the attack goes on.
 * - One that succeeds against a ward with `immuneRounds` is marked safe from it, for the DM alone (saveAttack.ts saveAttackImmunity).
 * - The ward ends by its state as its holder attacks or harms (`endWardOf`, unconsciousStates.ts endStates `harming`).
 *
 * **What a player learns.** Nothing of a ward they are not sent (a hidden effect, a feature on a sheet they do not read): no save, no
 * refusal and no word in the answer; the DM alone is told. So too where only the creature type of the attacker, which is the DM's,
 * would decide it, and where a spell reaches no enemy but one they are not sent.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { ABILITY_LABELS, fifthEditionSpellSaveDC } from '../utils/rules/fifthEdition';
import { opposed } from '../utils/rules/effects/aura';
import { collectModifiers } from '../utils/rules/effects/evaluate';
import { formulaValue } from '../utils/rules/effects/formula';
import type { CombatRequest } from '../utils/rules/effects/combatEvent';
import { readEffects, type Effect, type FeatureSaveAttack, type Modifier } from '../utils/rules/effects/model';
import { saveAttackImmunity } from '../utils/rules/effects/saveAttack';
import { withSpellAbility } from '../utils/rules/spellAbility';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { getState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { knownTypeOf } from './areaTriggers';
// Cycles (combatEvents.ts and turnEconomy.ts import this file), used at call time only.
import { harmful } from './bindingSources';
import { sheetOf } from './combatEvents';
import { hookReaders, rollRowSave, saveDc, saveTags } from './effectClock';
import { campaignEffectsMode, inForce } from './effects';
import { tellGms } from './falls';
import { markSafe } from './oncePerTarget';
import { sheetReadByAll } from './sheetHp';
import { throwsRealDice } from './realDice';
import { sidesOf } from './sides';
import { formOf } from './transform';
import { endStates } from './unconsciousStates';
import { bestEffort } from '../websocket/utils';

type WardModifier = Extract<Modifier, { kind: 'ward' }>;
interface Ward { name: string; ward: WardModifier; dc: number | null; spell: boolean; /** No player is to know of it. */ secret: boolean; holderId: string | null; /** Who put it on the creature, for one of the table's effects that names them. */ from: string[] }
interface Asker { campaignId: string; userId: string; role?: string }

/** How long an answer holds out of a fight: one round. */
const ROUND_MS = 6000;
interface Kept { passed: boolean; turn: string | null; at: number }
/** What each attacker's save against a warded creature came to, by `attacker>target:ward`, for the attack it was made for. In memory, as the open cards are. */
const answers = new Map<string, Map<string, Kept>>();

/** The saves a player with real dice is asked for now, and how much longer than a round their answer holds: the attack is asked for anew. */
const asking = new Set<string>();
const ASKED_HOLDS_MS = 60_000;

/** What an attacker has spent of its turn: a change of it means that another attack was made, or this one lost. */
function turnKey(campaignId: string, tokenId: string): string | null {
  const { active, turnId, combatants } = getState(campaignId);
  const c = active ? combatants.find((x) => x.tokenId === tokenId) : undefined;
  if (!c) return null;
  const { action, bonus, reaction, attacks, bonusAttacks, counted } = c.economy ?? {};
  return JSON.stringify([turnId, action, bonus, reaction, attacks, bonusAttacks, counted?.length]);
}

const holds = (kept: Kept | undefined, turn: string | null): kept is Kept => !!kept && kept.turn === turn && (turn !== null || Date.now() - kept.at < ROUND_MS);

/** The wards on a creature: its own features', and those of the table's effects on it. */
async function wardsOn(campaignId: string, target: Token): Promise<Ward[]> {
  const own = await sheetOf(campaignId, target);
  const rows = (await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), ...(own ? { targetCharacterId: own.id } : { targetTokenId: target.id }) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }))
    .flatMap((row) => (readEffects([row.effect]) ?? []).map((effect) => ({ row, effect })));
  const found: Ward[] = [];
  for (const { source, modifier } of collectModifiers({ sheet: own?.data, applied: rows.map((r) => r.effect), mind: formOf(own?.data)?.mind })) {
    if (modifier.kind !== 'ward' || found.some((w) => w.name === source.name)) continue;
    const from = rows.find((r) => r.effect.modifiers.includes(modifier));
    const dc = from ? await saveDc(campaignId, from.row, from.effect, modifier.dc === 'spellDC' ? 'sourceSpellDC' : modifier.dc, own?.data)
      : modifier.dc === 'spellDC' ? fifthEditionSpellSaveDC(withSpellAbility(own?.data, modifier.class ? { class: modifier.class } : {})) : formulaValue(modifier.dc, own?.data);
    found.push({ name: source.name, ward: modifier, dc, spell: source.kind === 'spell', holderId: own?.id ?? null, secret: from ? from.row.hidden : !own || !(await sheetReadByAll(campaignId, own)), from: [from?.row.sourceTokenId, from?.row.sourceCharacterId].filter((id): id is string => !!id) });
  }
  return found;
}

const onAttacker = (attacker: Token, sheetId: string | undefined) => (sheetId ? { targetCharacterId: sheetId } : { targetTokenId: attacker.id });
const immunityTo = (ward: Ward): Effect | undefined => saveAttackImmunity(ward.name, { immuneRounds: ward.ward.immuneRounds } as FeatureSaveAttack);
const wardSource = (ward: Ward, target: Token) => (ward.holderId ? { sourceCharacterId: ward.holderId } : { sourceTokenId: target.id });

/**
 * Whether an attacker is kept from the creatures it names by a ward on one of them, as the head of this file says. `request` left
 * out: an attack without a roll of its own (a grapple, a shove). `area`: the spell has one, so it targets nobody.
 */
export async function againstWard(io: Server, asker: Asker, attacker: Token, targets: readonly Token[], opts: { request?: CombatRequest; area?: boolean; secret?: boolean } = {}): Promise<{ refusal?: string; warning?: string }> {
  const { campaignId } = asker;
  const { request } = opts;
  const attacks = !request || request.kind === 'attack';
  if (opts.area || targets.length === 0 || (!attacks && !request.spell)) return {};
  const gm = asker.role === 'GM';
  const warnings: string[] = [];
  let harms: boolean | undefined = attacks || undefined;
  for (const target of targets) {
    if (target.id === attacker.id) continue;
    const wards = (await wardsOn(campaignId, target)).filter((w) => attacks || w.ward.spells);
    if (wards.length === 0) continue;
    harms ??= await harmful(campaignId, request!);
    if (!harms) return {};
    const by = await sheetOf(campaignId, attacker);
    const type = knownTypeOf(attacker, !!by && (await sheetReadByAll(campaignId, by)), by?.data);
    const mode = await campaignEffectsMode(campaignId);
    for (const w of wards) {
      const { ability, by: types } = w.ward;
      if (types && type !== null && !types.includes(type)) continue;
      const safe = immunityTo(w);
      if (safe && (await prisma.activeEffect.count({ where: { ...inForce(campaignId), ...onAttacker(attacker, by?.id), ...wardSource(w, target), effect: { path: ['name'], equals: safe.name } } })) > 0) continue;
      const names = `${tokenDisplayName(attacker)} attacks ${tokenDisplayName(target)}`;
      const due = `first a ${ability === 'wis' ? 'Wisdom' : ability.toUpperCase()} save${w.dc === null ? '' : `, DC ${w.dc}`}; on a failure a new target, or the attack is lost`;
      // Not the asker's to know of, or not known whether it counts: said to the DM, and nothing is rolled.
      const unknown = !!types && type === null;
      if (unknown || w.dc === null || mode === 'manual' || (!gm && w.secret)) {
        const said = `${w.name}: ${names}: ${due}${unknown ? `, if it is a ${types.join(' or ')}: its creature type is not known` : ''}.`;
        if (gm) warnings.push(said);
        else await tellGms(campaignId, w.name, said, target.id);
        if (!gm && !w.secret && !unknown) warnings.push(`${w.name} protects the target: make its saving throw first. On a failure choose a new target, or the attack is lost`);
        continue;
      }
      const key = `${attacker.id}>${target.id}:${w.name}`;
      const kept = answers.get(campaignId)?.get(key);
      const turn = turnKey(campaignId, attacker.id);
      let passed = holds(kept, turn) ? kept.passed : null;
      const again = passed !== null;
      if (passed === null) {
        const row = { targetCharacterId: by?.id ?? null, targetTokenId: attacker.id, hidden: w.secret || opts.secret === true || attacker.visible === false };
        // Against who cast the ward, where it names them, else against the creature itself. Kept for the attack it is made for.
        const save = async (holdsFor = 0): Promise<boolean | null> => {
          const saved = await rollRowSave(io, campaignId, row, ability, w.name, w.dc, undefined, { tags: saveTags({ spell: w.spell, named: w.name }), askers: w.from.length ? w.from : [target.id, w.holderId], ...(await hookReaders(campaignId, row)), mayAsk: true });
          if (!saved || saved.passed === null) {
            await tellGms(campaignId, w.name, `${w.name}: ${names}: ${due}. ${saved?.leftToDm ? 'You ended the request' : 'It could not be rolled'}: roll it by hand.`, target.id);
            return null;
          }
          const mine = answers.get(campaignId) ?? new Map<string, Kept>();
          answers.set(campaignId, mine.set(key, { passed: saved.passed, turn: turnKey(campaignId, attacker.id), at: Date.now() + holdsFor }));
          if (saved.passed && safe) await markSafe(io, campaignId, onAttacker(attacker, by?.id), wardSource(w, target), safe);
          return saved.passed;
        };
        if (!row.hidden && (await throwsRealDice(campaignId, row))) {
          // The attack is not made yet, and nothing of it is spent: it is asked for again once the number is in.
          const id = `${campaignId}:${key}`;
          if (asking.has(id) && gm) { warnings.push(`${w.name}: ${tokenDisplayName(attacker)} is still asked for the save`); continue; }
          if (!asking.has(id)) {
            asking.add(id);
            void bestEffort('ward.save', async () => { try { await save(ASKED_HOLDS_MS); } finally { asking.delete(id); } });
          }
          return { refusal: `${w.name}: first ${gm ? tokenDisplayName(attacker) : 'you'} ${gm ? 'makes' : 'make'} a ${ABILITY_LABELS[ability]} save, with real dice. Attack again once it is in` };
        }
        passed = await save();
        if (passed === null) continue;
      }
      if (passed) continue;
      const failed = `${w.name}: ${gm ? `${tokenDisplayName(attacker)} failed` : 'you failed'} the save to attack ${gm ? tokenDisplayName(target) : 'that creature'}. Choose a new target, or the attack is lost`;
      if (mode === 'suggest' || (gm && again)) { warnings.push(failed); continue; }
      return { refusal: `${failed}${gm ? '. Ask again to attack all the same' : ''}` };
    }
  }
  return warnings.length > 0 ? { warning: warnings.join('. ') } : {};
}

/** An attack or a cast stands: what its actor's saves against wards came to is used up. */
export function wardsAnswered(campaignId: string, tokenId: string): void {
  const mine = answers.get(campaignId);
  if (!mine) return;
  for (const key of [...mine.keys()]) if (key.startsWith(`${tokenId}>`)) mine.delete(key);
  if (mine.size === 0) answers.delete(campaignId);
}

/**
 * A creature attacked, or cast a spell that affects these: a Sanctuary on itself is over (its state ends by `harming`). A spell
 * counts where one of `affected` is on another side. `sent`: the tokens a player is sent (null for the DM): where only creatures
 * beyond those are enemies, the end of the ward would tell of them, so the DM decides.
 */
export async function endWardOf(io: Server, campaignId: string, actor: Token, affected: readonly Token[] | 'attack', sent: ReadonlySet<string> | null): Promise<void> {
  const sides = affected === 'attack' ? null : await sidesOf(campaignId, [actor, ...affected]);
  const enemies = affected === 'attack' ? null : affected.filter((t) => t.id !== actor.id && opposed(sides!.get(t.id), sides!.get(actor.id)));
  if (enemies && enemies.length === 0) return;
  const sheet = await sheetOf(campaignId, actor);
  const creature = sheet ? { characterId: sheet.id } : { tokenId: actor.id };
  if (enemies && sent && !enemies.some((t) => sent.has(t.id))) {
    const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), ...(sheet ? { targetCharacterId: sheet.id } : { targetTokenId: actor.id }) }, select: { effect: true } });
    for (const { effect } of rows) {
      const e = readEffects([effect])?.[0];
      if (e?.inState?.ends?.includes('harming')) await tellGms(campaignId, e.name, `${e.name}: ${tokenDisplayName(actor)} cast a spell that affects ${enemies.map(tokenDisplayName).join(', ')}, which its player does not see. By the rules it is over: end it by hand.`, actor.id);
    }
    return;
  }
  await endStates(io, campaignId, creature, 'harming');
}

/** For tests: forget what every save came to. */
export const clearWards = (campaignId: string): void => { answers.delete(campaignId); };
