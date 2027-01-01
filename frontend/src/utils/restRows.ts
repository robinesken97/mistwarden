// Added for Mistwarden on 2026-12-23.
/**
 * What a rest changes, as rows for the rest window: "Comes back" and "Ends", each with what it was and what it becomes.
 * A pure before/after difference of takeRest (utils/featureUses.ts), so the window cannot say anything the rest does not do.
 * What is no number on the sheet (a roll to make, a thing to do by hand) stays a text line: restNotes.
 */
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems/fifthEdition';
import { ORDINAL, type RestKind } from './featureUses';
import { collectSheetFeatures, readFeatureUses, settleKi } from './featureEntries';
import { groupFeatures } from './featureGroups';
import { hitDiceMaximum } from './hitDice';
import { baseFeatureName, innateSpells } from './rules/effects';
import { exhaustionLevel, poolMaximum, readFeaturePool, readGrantedDice, sameGrantedDie } from './rules/fifthEdition';
import { spellKind, type RingKind } from './spellKinds';

export type RestRowKind = 'hp' | 'form' | 'slots' | 'pactSlots' | 'hitDice' | 'feature' | 'innate' | 'overchannel' | 'item' | 'temporary' | 'concentration' | 'effect' | 'die' | 'exhaustion';

export interface RestRow {
  id: string;
  kind: RestRowKind;
  title: string;
  sub?: string;
  from?: number;
  to?: number;
  tone: RingKind;
  /** What the symbol is looked up by: a feature's class, a spell's name, an item's place in the inventory. */
  symbol?: string | number;
}

export interface RestForm { name: string; current: number; maximum: number }

/** `before` is the sheet the rest is taken on, `after` what takeRest made of it; `form` the shape a long rest heals too. */
export function restRows(before: Sheet, after: Sheet, kind: RestKind, form?: RestForm | null): { back: RestRow[]; ends: RestRow[] } {
  const back: RestRow[] = [];
  const ends: RestRow[] = [];
  const up = (row: RestRow) => { if (row.from !== undefined && row.to !== undefined && row.to > row.from) back.push(row); };

  if (before.hp && after.hp) up({ id: 'hp', kind: 'hp', title: 'Hit points', from: before.hp.current, to: after.hp.current, tone: 'plain' });
  if (form) up({ id: 'form', kind: 'form', title: `${form.name} hit points`, from: form.current, to: form.maximum, tone: 'plain' });

  const slots = before.spellcasting?.slots ?? {};
  for (const [level, slot] of Object.entries(slots) as Array<[string, { total: number; expended: number } | undefined]>) {
    const then = (after.spellcasting?.slots as Record<string, { total: number; expended: number }> | undefined)?.[level];
    if (slot && then) up({ id: `slots-${level}`, kind: 'slots', title: `${ORDINAL[Number(level) - 1] ?? level}-level slots`, from: slot.total - slot.expended, to: then.total - then.expended, tone: 'plain' });
  }
  const pact = before.spellcasting?.pactSlots;
  const pactAfter = after.spellcasting?.pactSlots;
  if (pact && pactAfter) up({ id: 'pact', kind: 'pactSlots', title: 'Spell slots (Pact Magic)', from: pact.total - pact.expended, to: pactAfter.total - pactAfter.expended, tone: 'plain' });

  (before.hitDice ?? []).forEach((pool, i) => {
    const die = pool.die ?? /d\d+/.exec(pool.total ?? '')?.[0];
    const max = hitDiceMaximum(pool);
    if (max !== null) up({ id: `dice-${i}`, kind: 'hitDice', title: 'Hit Dice', sub: die, from: pool.remaining ?? 0, to: after.hitDice?.[i]?.remaining ?? 0, tone: 'plain', symbol: die });
  });

  // Features keep their places through a rest, so they are matched by place. Old Ki uses count in the pool (settleKi), as the rest reads them.
  const held = collectSheetFeatures(before).map(settleKi);
  const rested = collectSheetFeatures(after);
  const classes = new Map<number, string>();
  for (const group of groupFeatures(before, held)) {
    const name = group.kind === 'Class' ? group.name : group.kind === 'Subclass' ? group.ofClass : undefined;
    if (name) for (const item of group.items) classes.set(item.index, name);
  }
  const pools: RestRow[] = [];
  const uses: RestRow[] = [];
  held.forEach((feature, i) => {
    const hands = baseFeatureName(feature.name) === 'lay on hands';
    const row = { title: feature.name, kind: 'feature' as const, symbol: classes.get(i), tone: (hands ? 'helps' : 'plain') as RingKind };
    const pool = readFeaturePool(feature.pool);
    const poolNow = readFeaturePool(rested[i]?.pool);
    if (pool && poolNow) {
      const max = poolMaximum(pool, before);
      pools.push({ ...row, id: `pool-${i}`, ...(hands && { sub: 'HP in the pool' }), from: Math.max(0, max - pool.used), to: Math.max(0, max - poolNow.used) });
    }
    const spent = readFeatureUses(feature.uses);
    const now = readFeatureUses(rested[i]?.uses);
    // Uses the pool took over (old Ki uses) stand at nothing spent after settleKi, so `up` drops them.
    if (spent && now) uses.push({ ...row, id: `uses-${i}`, from: spent.max - spent.used, to: now.max - now.used });
  });
  pools.forEach(up);
  uses.forEach(up);

  const innate = innateSpells(after);
  for (const spell of innateSpells(before)) {
    const now = innate.find((s) => s.key === spell.key);
    if (spell.uses && !spell.cost && now?.uses) up({ id: `innate-${spell.key}`, kind: 'innate', title: spell.spell ?? spell.source, ...(spell.spell && { sub: spell.source }), from: spell.uses.max - spell.uses.used, to: now.uses.max - now.uses.used, tone: spellKind({ name: spell.spell ?? spell.source }), symbol: spell.spell ?? spell.source });
  }
  if (before.overchannelUsed && !after.overchannelUsed) back.push({ id: 'overchannel', kind: 'overchannel', title: 'Overchannel', sub: 'First use free again', tone: 'plain' });

  if (!after.zeroHpSaves) for (const name of Object.keys(before.zeroHpSaves ?? {})) back.push({ id: `zero-${name}`, kind: 'feature', title: name, sub: 'First DC again', tone: 'plain' });

  (before.inventory ?? []).forEach((item, i) => {
    const charges = readFeatureUses(item.charges);
    const now = readFeatureUses(after.inventory?.[i]?.charges);
    if (charges && now) up({ id: `item-${i}`, kind: 'item', title: item.name, sub: 'Charges', from: charges.max - charges.used, to: now.max - now.used, tone: 'plain', symbol: i });
  });

  const temporary = before.hp?.temporary ?? 0;
  // A short rest leaves them; a long rest takes them all, and what a feature then grants is a note of its own.
  if (kind === 'long' && temporary > 0) ends.push({ id: 'temporary', kind: 'temporary', title: 'Temporary hit points', from: temporary, to: 0, tone: 'plain' });

  const spell = before.concentration?.spell;
  if (spell && !after.concentration) ends.push({ id: 'concentration', kind: 'concentration', title: spell, sub: 'Concentration', tone: spellKind({ name: spell }), symbol: spell });

  const kept = new Set((after.activeEffects ?? []).map((e) => e.id));
  for (const effect of before.activeEffects ?? []) {
    // What hangs on the concentration goes with its row above.
    if (kept.has(effect.id) || effect.until === 'concentration' || effect.fades) continue;
    ends.push({ id: `effect-${effect.id}`, kind: 'effect', title: effect.name, sub: typeof effect.source === 'string' ? effect.source : undefined, tone: spellKind({ name: effect.name }), symbol: effect.name });
  }

  const left = readGrantedDice(after);
  readGrantedDice(before).forEach((die, i) => {
    if (!left.some((d) => sameGrantedDie(d, die))) ends.push({ id: `die-${i}`, kind: 'die', title: die.featureName, sub: `From ${die.from}`, tone: 'helps', symbol: die.die });
  });

  const tired = exhaustionLevel(before.exhaustionLevel);
  const rest = exhaustionLevel(after.exhaustionLevel);
  if (rest < tired) ends.push({ id: 'exhaustion', kind: 'exhaustion', title: 'Exhaustion', from: tired, to: rest, tone: 'harms' });

  return { back, ends };
}

/** takeRest's lines that a row already says (restRows). */
const SAID = [
  /^(Pact slots back|Uses back|Pools back|Charges back|Dice over|Effects ended|Hit dice regained|Spell slots back): /,
  /^Concentration on .+ ended$/,
  /[Hh]it points \d+ → \d+$/,
  /^Exhaustion \d+ → \d+$/,
  // A feature's points given back in a short rest ("Sorcerous Restoration: Sorcery Points back 4"): the pool's own row.
  /: .+ back \d+$/,
];

/** What stays a sentence: the rolls to make, what to do by hand, what a feature grants. */
export const restNotes = (lines: readonly string[]): string[] => lines.filter((line) => !SAID.some((said) => said.test(line)));
