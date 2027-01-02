// Added for Mistwarden on 2026-12-22.
/**
 * A dice roll of its own as the log's entry (model.ts). A plain roll names no target, no damage taken, no DC and no outcome: what its label
 * carries of them is shown, the rest is left out. Pure, over the rolls the viewer was sent.
 */

import { NO_SYMBOL } from '@/components/ui/TermParts';
import type { DiceMacro, DiceRollDetail, DiceRolledEvent } from '@/types';
import { dieForExpression } from '@/utils/rollFormula';
import { autoFailed, damageTermTypes, displayExpression, KIND_WORD, keptD20, rollKindLabel, rollMode, rollParts, splitReason, type RollKind } from '@/utils/rollKinds';
import { srdWeaponByName } from '@/utils/rules/effects/attacks';
import { damageByType, signedTerms, soundDamageParts, typesOfDice } from '@/utils/rules/effects/damageParts';
import type { DamageType } from '@/utils/rules/effects/model';
import type { HitPart } from '@/utils/rules/effects/res';
import type { RollTerm as BonusTerm } from '@/utils/rules/effects/rollTerms';
import { ABILITY_KEYS, ABILITY_LABELS, findSkill, type AbilityKey } from '@/utils/rules/fifthEdition';
import { isHiddenRoll } from '@/utils/secretRolls';
import { SRD_SPELL_KINDS, spellKey } from '@/utils/spellKinds';
import type { LogCaption, LogDie, LogEntry, LogMiddle, LogNote, LogPart, LogResult, LogRing, LogRollLine, LogRow, LogSource, LogSymbol, LogTerm } from './model';

type D20State = 'critical' | 'fumble' | null;

const diceGroups = (roll: DiceRolledEvent): DiceRollDetail[] => (Array.isArray(roll.breakdown?.rolls) ? roll.breakdown.rolls : []).filter((g) => g.type === 'dice');

/** A group's dice, each marked where it was dropped or rolled again. The kept ones are counted off, since equal faces cannot be told apart. */
function diceOf(group: DiceRollDetail, state: D20State): LogDie[] {
  const left = [...(group.kept ?? group.results ?? [])];
  return (group.results ?? []).map((value, i) => {
    const at = left.indexOf(value);
    if (at >= 0) left.splice(at, 1);
    const again = group.rerolls?.find((r) => r.index === i);
    const mark = at < 0 ? 'dropped' : group.sides === 20 ? state : null;
    return { faces: group.sides ?? 0, value, ...(mark && { state: mark }), ...(again && { rerolled: { from: again.from, reason: again.reason } }) };
  });
}

/** What the roll's one d20 says by itself; a damage or healing d20 says nothing. */
export function d20State(kind: RollKind | null, roll: DiceRolledEvent): D20State {
  if (kind === 'damage' || kind === 'heal' || kind === 'hitdie') return null;
  const face = keptD20(roll.breakdown);
  return face === 1 ? 'fumble' : face === 20 || (face !== null && roll.critical) ? 'critical' : null;
}

const TERM = /([+-]?)(\d*d\d+(?:(?:k[hl]|d[lh])\d+)?|\d+)/gi;

/** A save's 20 and 1 are named where its outcome would stand, and tint the row (approved log). Neither decides a save, so an outcome that says otherwise stands alone. */
export const naturalSave = (face: number | null | undefined, outcome?: string | null): { tint: D20State; caption: LogCaption } | null =>
  face === 20 && outcome !== 'fail' ? { tint: 'critical', caption: { text: 'Natural 20', tone: 'critical' } }
    : face === 1 && outcome !== 'success' ? { tint: 'fumble', caption: { text: 'Natural 1', tone: 'danger' } } : null;

/** The dice and flat numbers of a roll by damage type; empty where the formula is no plain sum or does not add up to the total. */
function termsOf(roll: DiceRolledEvent, state: D20State): LogTerm[] {
  const expression = (roll.breakdown?.expression ?? roll.expression).replace(/\s+/g, '');
  const groups = diceGroups(roll);
  const types = damageTermTypes(roll);
  const parts = types && roll.breakdown?.parts ? soundDamageParts(roll.breakdown.parts, roll.breakdown.expression) : null;
  const terms: LogTerm[] = [];
  let at = 0;
  let sum = 0;
  const termFor = (type: DamageType | null, negative: boolean): LogTerm => {
    let term = terms.find((t) => t.type === type && !!t.negative === negative);
    if (!term) terms.push(term = { dice: [], bonus: null, type, ...(negative && { negative: true as const }) });
    return term;
  };
  for (const part of parts ?? [{ expression, type: types?.find((t) => t !== null) ?? null }]) {
    const tokens = [...part.expression.replace(/\s+/g, '').matchAll(TERM)];
    if (tokens.map((t) => t[0]).join('') !== part.expression.replace(/\s+/g, '')) return [];
    for (const [, sign, token] of tokens) {
      const minus = sign === '-';
      let amount = Number(token);
      if (Number.isNaN(amount)) {
        const group = groups[at++];
        if (!group) return [];
        amount = group.total ?? 0;
        termFor(part.type, minus).dice.push(...diceOf(group, state));
      } else if (amount !== 0) {
        const term = termFor(part.type, false);
        term.bonus = (term.bonus ?? 0) + (minus ? -amount : amount);
      }
      sum += minus ? -amount : amount;
    }
  }
  return at === groups.length && sum === roll.result ? terms : [];
}

/** "typed", "typed, natural 20", "typed, the app rolled the other d20": real dice (backend services/typedRolls.ts), also before what a roll spent or rolled again; null for a roll of the app's. */
const typedNote = (purpose: string | null | undefined): string | null => / \((typed(?:, natural (?:1|20)|, the app rolled the other d20)?)\)(?= \(|$)/.exec(purpose ?? '')?.[1] ?? null;

/**
 * What the opened row says of a roll's bonus: nothing of a term that adds nothing, nor of a lone one the row says already
 * ("WIS +3" of a Wisdom check) or that names no source ("Other").
 */
function partsOf(roll: DiceRolledEvent, what: string): BonusTerm[] | undefined {
  const parts = (roll.terms ?? []).filter((t) => t.dice || t.amount !== 0);
  const [only] = parts;
  const key = only?.kind === 'ability' ? only.key?.toLowerCase() : undefined;
  const said = what.toLowerCase();
  if (!only || (parts.length === 1 && (NO_SYMBOL.includes(only.label) || (!!key && (said === key || said.startsWith(`${key} (`)))))) return undefined;
  return sourced(roll, parts);
}

/** The parts with what their dice showed, and their damage type where the damage has several. What the data cannot say is left out. */
function sourced(roll: DiceRolledEvent, parts: readonly BonusTerm[]): LogSource[] {
  const expression = roll.breakdown?.expression ?? roll.expression;
  const groups = diceGroups(roll);
  const free = (signedTerms(expression) ?? []).flatMap(({ sign, term }) => (term.includes('d') ? [`${sign < 0 ? '-' : ''}${term}`] : []));
  const lined = free.length === groups.length;
  const several = new Set(damageByType(roll)?.flatMap((p) => p.type ?? [])).size > 1;
  const typed = several ? soundDamageParts(roll.breakdown?.parts, expression) ?? [] : [];
  const ofDice = several ? typesOfDice(roll.breakdown?.parts, expression) : [];
  // A flat number has a type only where every part that has one is of the same.
  const flat = new Set(typed.filter((p) => (signedTerms(p.expression) ?? []).some(({ term }) => !term.includes('d'))).map((p) => p.type));
  const ofFlat = flat.size === 1 ? [...flat][0] : null;
  const out: LogSource[] = [...parts];
  // What effects and riders add stands after the roll's own dice, so from the last term back each takes the last free die like its own.
  for (let i = out.length - 1; i >= 0; i -= 1) {
    const { dice } = out[i];
    const at = dice ? free.lastIndexOf(dice.toLowerCase()) : -1;
    if (at >= 0) free[at] = '';
    const type = dice ? ofDice[at] : ofFlat;
    out[i] = { ...out[i], ...(lined && at >= 0 && { rolled: (dice!.startsWith('-') ? -1 : 1) * (groups[at].total ?? 0) }), ...(type && { type }) };
  }
  return out;
}

/** Whether `text` ("Disciple of Life +4") says a term the list shows. */
export const namedIn = (parts: readonly BonusTerm[] | undefined, text: string): boolean => {
  const name = /^(.+) [+-]\d+$/.exec(text)?.[1];
  return !!name && !!parts?.some((t) => t.label === name || (t.kind === 'ability' && !!t.key?.toLowerCase().startsWith(name.toLowerCase())));
};

/** A roll as its own equation. `state`: the d20's, where something else than its face decided (a critical range, a condition). */
export function rollLine(roll: DiceRolledEvent, state?: D20State): LogRollLine {
  const { kind, label } = rollKindLabel(roll);
  const { what, reason } = splitReason(label, roll.purpose);
  const parts = partsOf(roll, what);
  return {
    terms: termsOf(roll, state === undefined ? d20State(kind, roll) : state),
    total: roll.result,
    expression: displayExpression(roll.expression, roll.breakdown),
    mode: rollMode(roll.breakdown),
    reason: reason ?? typedNote(roll.purpose),
    // What the list of the bonus names is not said again under it.
    added: rollParts(kind, what).terms.filter((t) => !namedIn(parts, t.text)),
    ...(parts && { parts }),
  };
}

/** The damage types under a figure: an amount beside each only where there are several. */
export const figureTypes = (parts: readonly HitPart[], told: boolean): Array<{ type: DamageType; amount: number | null }> =>
  parts.flatMap(({ type, amount }) => (type ? [{ type, amount: told && parts.length > 1 ? amount : null }] : []));

export const muted = (text: string): LogCaption => ({ text, tone: 'muted' });
export const slotCaption = (level: string): LogCaption => ({ text: level, tone: 'muted', slot: true });

/** A d20 with its total and what it is compared for: an attack, a save. */
export function d20Middle(roll: DiceRolledEvent | undefined, sent: { total: number; face: number | null }, state: D20State, caption: LogCaption | null, mode: LogMiddle['mode'] = null): LogMiddle {
  const face = sent.face;
  return {
    show: face === null ? { kind: 'total', total: sent.total } : { kind: 'die', die: { faces: 20, value: face, ...(state && { state }) }, figure: String(sent.total) },
    caption,
    mode: mode ?? (roll ? rollMode(roll.breakdown) : null),
  };
}

/** A roll whose total stands in the right column: one die with what is added, two dice, or the formula. `slot`: the spell's level, under the die. */
export function rolledMiddle(roll: DiceRolledEvent, slot: LogCaption | null): LogMiddle | null {
  const { kind } = rollKindLabel(roll);
  const state = d20State(kind, roll);
  const isKept = (d: LogDie) => d.state !== 'dropped';
  const kept = diceGroups(roll).flatMap((g) => diceOf(g, state).filter(isKept));
  // The dice that are added: none where the formula is no plain sum, so that nothing is called a bonus that is none.
  const plus = termsOf(roll, state).flatMap((t) => (t.negative ? [] : t.dice.filter(isKept)));
  const mode = rollMode(roll.breakdown);
  // The one d20 leads; Bless's die counts to what is added.
  const d20 = plus.filter((d) => d.faces === 20);
  const lead = d20.length === 1 ? d20[0] : kept.length === 1 ? plus[0] : undefined;
  if (lead) {
    const added = roll.result - lead.value;
    return { show: { kind: 'die', die: lead, figure: added === 0 ? null : `${added > 0 ? '+' : '-'}${Math.abs(added)}` }, caption: slot, mode };
  }
  if (kept.length === 0) return slot && { show: null, caption: slot, mode: null };
  return { show: kept.length === 2 && plus.length === 2 ? { kind: 'dice', dice: plus } : { kind: 'term', expression: displayExpression(roll.expression, roll.breakdown) }, caption: slot, mode };
}

/** The slot level a damage or healing label carries ("Cure Wounds (2nd level)"). */
const slotOf = (at: string | undefined): LogCaption | null => (at ? slotCaption(at.replace(/^at /, '')) : null);

const symbol = (s: Extract<LogRing, { kind: 'symbol' }>['symbol'], tone: Extract<LogRing, { kind: 'symbol' }>['tone'] = 'plain'): LogRing => ({ kind: 'symbol', symbol: s, tone });

const abilityNamed = (text: string): AbilityKey | null => ABILITY_KEYS.find((a) => new RegExp(`^${ABILITY_LABELS[a]}\\b`, 'i').test(text)) ?? null;

/** A save's name and what its label tells beside it: the server's says "Hold Person · DC 15", or "the save DC" where the number is not told. */
function saveRow(what: string, purpose: string): Pick<LogRow, 'ring' | 'name' | 'second'> {
  const ability = abilityNamed(purpose) ?? abilityNamed(what);
  const second = what.split(' · ').flatMap((text): LogPart[] => {
    const dc = text.match(/^DC (\d+)$/);
    if (dc) return [{ kind: 'save', dc: Number(dc[1]), abilities: [] }];
    return /^the (?:spell )?save DC$/.test(text) || (ability !== null && text === ABILITY_LABELS[ability]) ? [] : [{ kind: 'text', text }];
  });
  return {
    ring: symbol(ability ? { kind: 'ability', ability } : { kind: 'save' }),
    name: { text: ability ? `${ability.toUpperCase()} save` : KIND_WORD.save },
    second,
  };
}

/** Ring, name and second line of a roll by its kind. */
function subject(kind: RollKind | null, what: string, roll: Pick<DiceRolledEvent, 'expression' | 'purpose' | 'breakdown' | 'result'>): Pick<LogRow, 'ring' | 'name' | 'second'> {
  const word: LogPart[] = [{ kind: 'text', text: KIND_WORD[kind ?? 'custom'] }];
  if (kind === 'save') return saveRow(what, roll.purpose ?? '');
  if (kind === 'initiative') return { ring: symbol({ kind: 'initiative' }), name: { text: KIND_WORD.initiative }, second: [] };
  const faces = dieForExpression(roll.expression);
  if (!what) return { ring: symbol({ kind: 'die', faces }), name: { text: displayExpression(roll.expression, roll.breakdown), term: true }, second: word };
  const name = { text: what };
  const spell = SRD_SPELL_KINDS.get(spellKey(what));
  if (spell && kind !== 'check') return { ring: symbol({ kind: 'spell', name: what }, spell), name, second: word };
  if (kind === 'attack') return { ring: symbol({ kind: 'weapon', name: what }), name, second: word };
  if (kind === 'heal') return { ring: symbol({ kind: 'heal' }, 'helps'), name, second: word };
  if (kind === 'damage') {
    const parts = damageByType(roll);
    return { ring: symbol({ kind: 'damage', type: parts?.length === 1 ? parts[0].type ?? null : null }), name, second: word };
  }
  if (kind === 'check') {
    // A check against a told DC ("Spell Scroll · DC 13", older rolls too): the DC stands in the second line.
    const [, own = what, dc] = /^(.*?)(?: · DC (\d+))?$/.exec(what) ?? [];
    const skill = findSkill(own);
    const ability = abilityNamed(own);
    const second: LogPart[] = dc ? [...word, { kind: 'save', dc: Number(dc), abilities: [], check: true }] : word;
    return { ring: symbol(skill ? { kind: 'skill', name: skill.label } : ability ? { kind: 'ability', ability } : { kind: 'die', faces }), name: { text: own }, second };
  }
  return { ring: symbol({ kind: 'die', faces }), name, second: word };
}

/**
 * A saved roll's symbol, before it is rolled: what its purpose, else its name, says it is, read as the log reads a roll's. A bare name counts
 * where it is an SRD weapon's, a skill's or a spell's ("Longsword", "Stealth"); anything else has the die of its dice.
 */
export function savedRollSymbol({ name, purpose, expression }: Pick<DiceMacro, 'name' | 'purpose' | 'expression'>): LogSymbol {
  for (const said of [purpose, name]) {
    const text = said?.trim();
    if (!text) continue;
    const { kind, label } = rollKindLabel({ purpose: text });
    const { what } = rollParts(kind, splitReason(label, text).what);
    const read = (kind === null || kind === 'damage') && srdWeaponByName(what) ? 'attack' : kind ?? (findSkill(what) ? 'check' : null);
    const { ring } = subject(read, what, { expression, purpose: text, breakdown: undefined as never, result: 0 });
    if (ring.kind === 'symbol' && ring.symbol.kind !== 'die' && !(ring.symbol.kind === 'damage' && ring.symbol.type === null)) return ring.symbol;
  }
  return { kind: 'die', faces: dieForExpression(expression) };
}

/** A try to break free, as the server names it (backend services/escape.ts): "Escape (Strength)", its label "Escape · DC 10" where the DC is told. */
const ESCAPE = /^Escape \((Athletics|Acrobatics|Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\)/;
function escapeRow(roll: DiceRolledEvent): Pick<LogRow, 'ring' | 'name' | 'second' | 'middle' | 'result'> | null {
  const by = roll.kind === 'check' ? ESCAPE.exec(roll.purpose ?? '')?.[1] : undefined;
  if (!by) return null;
  const ability = abilityNamed(by);
  const word = `${ability ? ability.toUpperCase() : by} check`;
  const said = /DC (\d+)$/.exec(roll.label ?? '');
  const face = keptD20(roll.breakdown);
  return {
    ring: symbol(ability ? { kind: 'ability', ability } : { kind: 'skill', name: by }), name: { text: 'Escape' }, second: [],
    middle: d20Middle(roll, { total: roll.result, face }, d20State('check', roll), muted(word)),
    // Whether it got free is told where the DC is; else the total alone, as any check's.
    result: said
      ? { kind: 'word', word: roll.result >= Number(said[1]) ? 'Free' : 'Held', tone: roll.result >= Number(said[1]) ? 'success' : 'danger', caption: `DC ${said[1]}` }
      : resultOf('check', roll),
  };
}

/** What a roll came to, in the right column. */
function resultOf(kind: RollKind | null, roll: DiceRolledEvent): LogResult {
  const of = kind === 'damage' || kind === 'heal' ? kind : 'total';
  return { kind: 'figure', value: roll.result, of, basis: 'rolled', applied: true, types: of === 'damage' ? figureTypes(damageByType(roll) ?? [], true) : [] };
}

/** A roll of its own, with the damage roll that names it (`attackRollId`) in its row. */
export function rollEntry(key: string, roll: DiceRolledEvent, damage?: DiceRolledEvent): LogEntry {
  const { kind, label } = rollKindLabel(roll);
  const { what: said, reason } = splitReason(label, roll.purpose);
  const { what, at } = rollParts(kind, said);
  const of = subject(kind, what, roll);
  const typed = typedNote(roll.purpose);
  const row = { key, ...of, ...(typed && { second: [...of.second, { kind: 'text' as const, text: typed }] }), states: [], tint: null };
  const entry = { key, at: roll.timestamp, who: null, dmOnly: isHiddenRoll(roll) || (!!damage && isHiddenRoll(damage)), joined: false, status: null, head: null };

  if (autoFailed(roll.purpose)) {
    const reasons = (reason ?? '').split(',').map((r) => r.trim()).filter(Boolean);
    const notes = reasons.map((r): LogNote => ({ kind: 'automatic', result: 'fail', reason: r, dmOnly: false }));
    return { ...entry, rows: [{
      ...row,
      middle: reasons.length > 0 ? { show: { kind: 'reason', name: reasons[0], dmOnly: false }, caption: null, mode: null } : null,
      result: { kind: 'word', word: 'Fail', tone: 'danger', caption: 'automatic' },
      details: notes.length > 0 ? { kind: 'roll', of: kind === 'save' ? 'save' : 'roll', roll: null, notes } : null,
    }] };
  }

  const line = rollLine(roll);
  if (kind === 'attack' && keptD20(roll.breakdown) !== null) {
    const state = d20State(kind, roll);
    const caption: LogCaption = state === 'critical' ? { text: 'Critical', tone: 'critical' } : state === 'fumble' ? { text: 'Natural 1', tone: 'danger' } : muted('to hit');
    return { ...entry, rows: [{
      ...row,
      middle: d20Middle(roll, { total: roll.result, face: keptD20(roll.breakdown) }, state, caption),
      // Whether it hit is not told: the damage rolled for it, or nothing.
      result: damage ? resultOf('damage', damage) : null,
      tint: state,
      details: { kind: 'attack', toHit: line, ac: null, slot: null, damage: damage ? rollLine(damage) : null, notes: [] },
    }] };
  }
  const natural = kind === 'save' ? naturalSave(keptD20(roll.breakdown)) : null;
  const middle = rolledMiddle(roll, slotOf(at));
  return { ...entry, rows: [{
    ...row,
    tint: natural?.tint ?? null,
    middle: natural && middle ? { ...middle, caption: natural.caption } : middle,
    result: resultOf(kind, roll),
    ...escapeRow(roll),
    details: diceGroups(roll).length > 0 ? { kind: 'roll', of: kind === 'damage' || kind === 'heal' || kind === 'save' ? kind : 'roll', roll: line, notes: [] } : null,
  }] };
}
