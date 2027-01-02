// Added for Mistwarden on 2027-01-02.
/**
 * The blocks of a feature that `feature.use` carries out (rules/effects/model.ts SlotTrade to PlacesArea), as its row offers them: which
 * there are, what each costs and what it gives now. Pure. The server works all of it out again (backend services/featureUse.ts,
 * utils/slotTrade.ts, utils/chosenCost.ts, utils/aheadDice.ts).
 */

import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { SPELL_SLOTS_MAX } from '@/constants/sheetLimits';
import { collectSheetFeatures, type FeatureEntry } from '@/utils/featureEntries';
import { baseFeatureName } from '@/utils/rules/effects';
import { namedLeft } from '@/utils/rules/effects/dice';
import { sheetModifiers } from '@/utils/rules/effects/evaluate';
import { formulaValue } from '@/utils/rules/effects/formula';
import { AHEAD_DICE_MAX, readEffects, type ChosenCost, type Modifier, type PlacesArea, type RollAhead, type SlotTrade } from '@/utils/rules/effects/model';
import { costAmount, costPayerNames, type FeatureCost } from '@/utils/rules/fifthEdition';
import { remainingSlots } from '@/utils/sheetMechanics';

type Sheet = FifthEditionCharacterData;
export type Of<K extends Modifier['kind']> = Extract<Modifier, { kind: K }>;
export type AheadDie = NonNullable<Sheet['aheadDice']>[number];

/** The blocks of one kind a listed feature has: its own effects', else its mapping's (the server's blocksOf). */
export function blocksOf<K extends Modifier['kind']>(sheet: unknown, entry: Pick<FeatureEntry, 'name' | 'effects'>, kind: K): Of<K>[] {
  const is = (m: Modifier): m is Of<K> => m.kind === kind;
  const own = (readEffects(entry.effects) ?? []).flatMap((e) => (e.off ? [] : e.modifiers)).filter(is);
  const name = baseFeatureName(entry.name);
  return own.length > 0 ? own : sheetModifiers(sheet).flatMap(({ source, modifier }) => (is(modifier) && baseFeatureName(source.name) === name ? [modifier] : []));
}

/** The blocks a feature's row carries out, in the order it lists them. */
export const BLOCK_KINDS = ['slotTrade', 'chosenCost', 'allyActs', 'placesArea', 'showsDefenses', 'makesItem', 'rollAhead'] as const;
export type BlockKind = typeof BLOCK_KINDS[number];

const WORDS = { action: 'an action', bonus: 'a bonus action' } as const;

/**
 * What a use takes: said before it is pressed. `short`: too little is left for it. `limit`: it is the feature's own uses that are gone where another
 * feature pays, which the server refuses the DM too. `charged`: it is short for another reason (the wrong shape), so the DM who goes on is charged all the same. `payer`: whose counter it is taken from, where one counts it. `unit`: what the counter counts.
 */
export interface Price { text?: string; short: boolean; limit?: true; charged?: true; payer?: string; unit: Unit; /** Another feature that pays, by its place in the list, and how many it gives for the least of it, and the price in words. */ from?: { index: number; amount: number; takes: string } }
export type Unit = 'point' | 'use';

/** Whether a use can go on: the server lets the DM go on without a price that is short, and says so. */
export const canPay = ({ short, limit }: Price, dm: boolean): boolean => !short || (dm && !limit);

/** `amount` (up to `most`, where it is chosen) of the first of `names` on the sheet, one of the feature's own uses where those limit it, and the action; `first`: what it costs before these. */
function price(sheet: Sheet, feature: FeatureEntry, names: readonly string[], amount: number, action?: 'action' | 'bonus', most = amount, first?: string): Price {
  const features = collectSheetFeatures(sheet);
  const same = (a: string) => (b: string) => baseFeatureName(a) === baseFeatureName(b);
  const payer = features.find((f) => names.some(same(f.name)));
  const left = payer && namedLeft(features, names, sheet);
  const unit: Unit = payer?.pool ? 'point' : 'use';
  const word = (n: number) => `${unit}${n === 1 ? '' : 's'}`;
  const of = payer && !same(payer.name)(feature.name) ? ` of ${payer.name}` : '';
  const from = of && left !== undefined ? { from: { index: features.indexOf(payer!), amount, takes: `${most > amount ? `${amount} to ${most}` : amount} ${word(most)}${of}` } } : {};
  // A feature that counts uses of its own and costs another's points has those uses as its limit.
  const own = feature.uses && !names.some(same(feature.name)) ? feature.uses.max - feature.uses.used : undefined;
  const counter = left !== undefined ? payer!.name : own !== undefined ? feature.name : undefined;
  if (own === 0) return { text: 'Needs 1 use, 0 left.', short: true, limit: true, payer: counter, unit, ...from };
  if (names.length > 0 && (left ?? 0) < amount) {
    return { text: left === undefined ? `Needs ${amount} of ${payer?.name ?? names[0]}, which the sheet does not count.` : `Needs ${amount} ${word(amount)}${of}, ${left} left.`, short: true, payer: counter, unit, ...from };
  }
  const upTo = Math.min(most, left ?? most);
  const parts = [
    first,
    left !== undefined && `${upTo > amount ? `${amount} to ${upTo}` : amount} ${word(upTo)}${of}`,
    own !== undefined && '1 use',
    action && WORDS[action],
  ].filter((p): p is string => !!p);
  return { ...(parts.length > 0 && { text: `Costs ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]}.${of && left !== undefined ? ` ${left} ${word(left)} left.` : ''}` }), short: false, payer: counter, unit, ...from };
}

/** What a block's `cost` takes, else one of the feature's own uses where it counts them. */
export const priceOf = (sheet: Sheet, feature: FeatureEntry, { cost, action }: { cost?: FeatureCost; action?: 'action' | 'bonus' }): Price =>
  price(sheet, feature, cost ? costPayerNames(cost) : feature.uses ? [feature.name] : [], cost ? costAmount(cost, sheet) : 1, action);

/** What a state takes in words: "1 use and a bonus action", "free" where it takes nothing. A change to another of its group takes its action alone, and what the sheet does not count is not taken (backend services/featureStates.ts). */
export function stateCost(sheet: Sheet, feature: FeatureEntry, { cost, action, change }: { cost?: FeatureCost; action?: 'action' | 'bonus'; change?: { action?: 'action' | 'bonus' } }, changes: boolean): string {
  const takes = changes ? change?.action : action;
  const counted = !changes && !!cost && namedLeft(collectSheetFeatures(sheet), costPayerNames(cost), sheet) !== undefined;
  const { unit, from } = priceOf(sheet, feature, { cost });
  const amount = cost ? costAmount(cost, sheet) : 1;
  const spent = counted ? from?.takes ?? `${amount} ${unit}${amount === 1 ? '' : 's'}` : !changes && feature.uses ? '1 use' : undefined;
  return [spent, takes && WORDS[takes]].filter(Boolean).join(' and ') || 'free';
}

const named = (from: string | string[] | undefined, feature: FeatureEntry): string[] => (from ? [from].flat() : [feature.name]);

/** What a slot costs by this trade, over its levels. */
export const slotPrice = (sheet: Sheet, feature: FeatureEntry, { from, slot, action }: SlotTrade): Price =>
  price(sheet, feature, named(from, feature), Math.min(...slot!.costs), action, Math.max(...slot!.costs));

/** The slots of a level the sheet has, a pact's too, and those left. */
const slotsAt = (sheet: Sheet, level: number): { total: number; left: number } => {
  const pact = sheet.spellcasting?.pactSlots;
  const same = pact?.level === level;
  return { total: (sheet.spellcasting?.slots?.[String(level) as '1']?.total ?? 0) + (same ? pact.total : 0), left: remainingSlots(sheet, level) + (same ? remainingSlots(sheet, 'pact') : 0) };
};

/** A slot level of a trade: what it costs or gives, and why it cannot be had now. */
export interface TradeLevel { level: number; worth: number; /** What its worth is counted in. */ unit: Unit; price: Price; no?: string }

/** The levels one way of a trade has: `slot` buys one, `points` gives one up. */
export function tradeLevels(sheet: Sheet, feature: FeatureEntry, trade: SlotTrade, way: 'slot' | 'points'): TradeLevel[] {
  const names = named(trade.from, feature);
  if (way === 'slot') {
    return (trade.slot?.costs ?? []).map((worth, i) => {
      const level = i + 1;
      const own = sheet.spellcasting?.slots?.[String(level) as '1'];
      const pact = sheet.spellcasting?.pactSlots;
      const free = trade.slot!.spent ? (own?.expended ?? 0) > 0 || (pact?.level === level && pact.expended > 0) : (own?.total ?? 0) < SPELL_SLOTS_MAX;
      const cost = price(sheet, feature, names, worth, trade.action);
      return { level, worth, unit: cost.unit, price: cost, ...(!free ? { no: trade.slot!.spent ? 'None is spent' : 'No room for more' } : cost.short && { no: 'Too little left' }) };
    });
  }
  const { points } = trade;
  if (!points) return [];
  const payer = collectSheetFeatures(sheet).find((f) => names.some((n) => baseFeatureName(n) === baseFeatureName(f.name)));
  const spent = payer?.pool?.used ?? payer?.uses?.used ?? 0;
  // The price of this way is the slot: what the feature limits it to, and its action. Uses it gives back are no limit.
  const cost = names.some((n) => baseFeatureName(n) === baseFeatureName(feature.name)) ? price(sheet, { ...feature, uses: undefined }, [], 0, trade.action) : priceOf(sheet, feature, { action: trade.action });
  return Array.from({ length: points.highest ?? 9 }, (_, i) => i + 1).flatMap((level) => {
    const { total, left } = slotsAt(sheet, level);
    if (total === 0) return [];
    return [{ level, worth: points.each ?? points.perLevel! * level, unit: payer?.pool ? 'point' : 'use', price: cost, ...(left === 0 ? { no: 'No slot left' } : spent === 0 ? { no: 'Nothing is spent' } : cost.short && { no: 'No uses left' }) }];
  });
}

/** Who pays where a slot does. */
export const SLOTS = 'the spell slots';

/** What `points` of a chosen cost take, or from its least to its most; of one that takes a slot, one of that level, or of any it may have. */
function chosenPrice(sheet: Sheet, feature: FeatureEntry, block: ChosenCost, points?: number): Price {
  const { from, slot, least = 1, action } = block;
  const most = Math.max(least, formulaValue(block.most, sheet));
  const shaped = (cost: Price): Price => (!cost.limit && needsShape(sheet, block) ? { ...cost, text: `Used only in ${shapeWord(sheet)}.`, ...(!cost.short && { charged: true }), short: true } : cost);
  if (!slot) return shaped(price(sheet, feature, named(from, feature), points ?? least, action, points ?? most));
  const own = price(sheet, feature, [], 0, action, 0, points ? `a level ${points} slot` : 'a spell slot');
  const cost = { ...own, payer: own.payer ? `${SLOTS} and ${own.payer}` : SLOTS };
  const left = (points ? [points] : spendPoints(sheet, block)).some((level) => slotsAt(sheet, level).left > 0);
  return shaped(left || cost.short ? cost : { ...cost, text: points ? `No level ${points} slot left.` : 'No spell slot left.', short: true });
}

/** The points a chosen cost can be used for, each more than the one before by what makes it do more; of slots, the levels the sheet has (all, where it has none: the DM may go on). */
function spendPoints(sheet: Sheet, { slot, least = 1, per = 1, most }: ChosenCost): number[] {
  const top = Math.min(slot ? 9 : Infinity, Math.max(least, formulaValue(most, sheet)));
  const all = Array.from({ length: Math.floor((top - least) / per) + 1 }, (_, more) => least + more * per);
  const had = slot ? all.filter((level) => slotsAt(sheet, level).total > 0) : all;
  return had.length > 0 ? had : all;
}

/** The price of a block whose price is chosen, from its least to its most. */
export const spendPrice = (sheet: Sheet, feature: FeatureEntry, block: ChosenCost): Price => chosenPrice(sheet, feature, block);

/** One price of a chosen cost: what it takes, and the dice or the number it comes to where it has one. */
export interface SpendStep { points: number; price: Price; dice?: string; amount?: number }

/** The prices that give something more than the one before. */
export function spendSteps(sheet: Sheet, feature: FeatureEntry, block: ChosenCost): SpendStep[] {
  const { does, each, least = 1, per = 1 } = block;
  const number = 'heal' in does ? does.heal : 'tempHp' in does ? does.tempHp : 'damage' in does ? does.damage : undefined;
  return spendPoints(sheet, block).map((points) => {
    const more = (points - least) / per;
    const dice = typeof number === 'object' && 'sides' in number;
    return {
      points, price: chosenPrice(sheet, feature, block, points),
      ...(dice && { dice: `${formulaValue(number.count, sheet) + (each.dice ?? 0) * more}d${number.sides}` }),
      ...(number !== undefined && !dice && { amount: formulaValue(number, sheet) + (each.amount ?? 0) * more }),
    };
  });
}

/** The dice a placed aura's temporary hit points come from ("2d6"), which its holder may throw. */
export const placedDice = (sheet: Sheet, { tempHp }: PlacesArea): string | undefined =>
  (typeof tempHp === 'object' && 'sides' in tempHp ? `${formulaValue(tempHp.count, sheet)}d${tempHp.sides}` : undefined);

/** How many dice a feature rolls ahead now. */
export const aheadCount = (sheet: Sheet, block: RollAhead): number => Math.min(AHEAD_DICE_MAX, formulaValue(block.count, sheet));

/** The dice rolled ahead that this feature holds. */
export const aheadOf = (sheet: Sheet, feature: Pick<FeatureEntry, 'name'>): AheadDie[] =>
  (sheet.aheadDice ?? []).filter((d) => baseFeatureName(d.feature) === baseFeatureName(feature.name));

/** What the feature that rolled a die lets it do, as the sheet says it now (the server's aheadRule). */
export function aheadRule(sheet: Sheet, die: Pick<AheadDie, 'feature' | 'sides'>): RollAhead | undefined {
  return collectSheetFeatures(sheet).filter((f) => baseFeatureName(f.name) === baseFeatureName(die.feature))
    .flatMap((f) => blocksOf(sheet, f, 'rollAhead')).find((m) => m.sides === die.sides);
}

/** What a block costs at the least. */
const priceOfBlock = (sheet: Sheet, feature: FeatureEntry, block: Of<BlockKind>): Price =>
  (block.kind === 'chosenCost' ? spendPrice(sheet, feature, block) : block.kind === 'slotTrade' && block.slot ? slotPrice(sheet, feature, block) : priceOf(sheet, feature, block.kind === 'rollAhead' || block.kind === 'slotTrade' ? {} : block));

/** The other features this one's blocks cost points or uses of, and what one press gives back to each: as much as a use takes, never more than is spent. */
export function givenBack(sheet: Sheet, feature: FeatureEntry): Array<{ index: number; name: string; amount: number; unit: Unit }> {
  const features = collectSheetFeatures(sheet);
  const found = new Map<number, { index: number; name: string; amount: number; unit: Unit }>();
  for (const block of BLOCK_KINDS.flatMap((kind): Of<BlockKind>[] => blocksOf(sheet, feature, kind))) {
    const { from, unit } = priceOfBlock(sheet, feature, block);
    if (!from || found.has(from.index)) continue;
    const { name, pool, uses } = features[from.index];
    const amount = Math.min(from.amount, pool?.used ?? uses?.used ?? 0);
    if (amount > 0) found.set(from.index, { index: from.index, name, amount, unit });
  }
  return [...found.values()];
}

/** What a block's button says. */
export const blockWord = (block: Of<BlockKind>): string => {
  switch (block.kind) {
    case 'allyActs': return 'Ask ally';
    case 'placesArea': return 'Place';
    case 'showsDefenses': return 'Inspect';
    case 'makesItem': return 'Make';
    case 'rollAhead': return 'Roll';
    case 'chosenCost': return 'heal' in block.does ? 'Heal' : 'Use';
    case 'slotTrade': return block.slot?.spent ? 'Regain' : 'Make';
  }
};

/** What a feature's one button says, which keeps its place at the row's end while the row stands open; undefined where there are several. */
export function rowWord(sheet: Sheet, feature: FeatureEntry): string | undefined {
  const [block, ...others] = BLOCK_KINDS.flatMap((kind): Of<BlockKind>[] => blocksOf(sheet, feature, kind));
  return !block || others.length > 0 || (block.kind === 'slotTrade' && block.slot && block.points) ? undefined : blockWord(block);
}

/** Whether all a feature's blocks take a bonus action: the mark on its ring. */
export function bonusBlocks(sheet: Sheet, feature: FeatureEntry): boolean {
  const blocks = BLOCK_KINDS.flatMap((kind): Of<BlockKind>[] => blocksOf(sheet, feature, kind));
  return blocks.length > 0 && blocks.every((block) => 'action' in block && block.action === 'bonus');
}

/** What the shape a feature gives is called: a Druid's is Wild Shape. */
const shapeWord = (sheet: Sheet): string => (collectSheetFeatures(sheet).some((f) => baseFeatureName(f.name) === 'wild shape') ? 'Wild Shape' : 'another shape');

/** Whether a block waits for its user to be in another shape by a feature. */
const needsShape = (sheet: Sheet, { inForm }: Pick<ChosenCost, 'inForm'>): boolean => !!inForm && sheet.hp?.form?.source.kind !== 'feature';

/** What a feature's closed row says of its price where no counter of its own does: why it is off, or what it takes of another feature or the spell slots. */
export function blocksWait(sheet: Sheet, feature: FeatureEntry): string | undefined {
  if (blocksOf(sheet, feature, 'chosenCost').some((block) => needsShape(sheet, block))) return `Only in ${shapeWord(sheet)}`;
  const usable = canUseBlocks(sheet, feature, false);
  for (const block of BLOCK_KINDS.flatMap((kind): Of<BlockKind>[] => blocksOf(sheet, feature, kind))) {
    const { from, payer, short, limit, unit } = priceOfBlock(sheet, feature, block);
    // Its own counter says that its uses are gone; and where another way can still be used, nothing is off.
    if (limit || (short && usable)) continue;
    if (from) return short ? `Too few ${unit}s left` : from.takes;
    if (payer?.startsWith(SLOTS)) return short ? 'No spell slot left' : '1 spell slot';
  }
  return undefined;
}

/** Whether any of a feature's blocks can be used now, or a die it rolled ahead is left: else its row's "Use" is off. */
export function canUseBlocks(sheet: Sheet, feature: FeatureEntry, dm: boolean): boolean {
  const pays = (block: Of<BlockKind>): boolean => {
    if (block.kind === 'slotTrade') return (['slot', 'points'] as const).some((way) => tradeLevels(sheet, feature, block, way).some((l) => !l.no));
    return canPay(priceOfBlock(sheet, feature, block), dm);
  };
  return aheadOf(sheet, feature).length > 0 || BLOCK_KINDS.some((kind) => blocksOf(sheet, feature, kind).some(pays));
}
