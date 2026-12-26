// Added for Mistwarden on 2026-12-26.
/**
 * The paper's Equipment: coins and attunement at its head, then one list of the
 * carried things over the whole width, every item built alike: a circle to tick
 * for what can be equipped, the item, what the app's Inventory says of it, a
 * circle for what needs attunement, its weight; under a magic item its text, under
 * any item the player's note. The treasure text stands after the list (styles/print.css).
 */

import { createElement, Fragment, type ReactNode } from 'react';
import { FlameKindling, Hand, Heart, ShieldHalf } from 'lucide-react';
import Price, { UnitCoin } from '@/components/ui/Price';
import { armorClassOf, attackNamed, placeFact, pounds, rowWeight, weaponFacts } from '@/components/sheet/tab-inventory/model';
import { carriedGlyph, itemDisplayName, KIND_WORDS } from '@/utils/libraryRowContent';
import { canEquip, inventoryFacts, inventoryParts, noSemicolons } from '@/utils/libraryRows';
import { showsItemWeight } from '@/utils/encumbrance';
import { carryingCapacity, fifthEditionAttunementMax, sheetAbilityScore } from '@/utils/rules/fifthEdition';
import { carriedWeight, tableRulesOf } from '@/utils/rules/tableRules';
import { statTerms } from '@/utils/rules/effects';
import { standingModifiers } from '@/utils/printFeatures';
import { entryKind } from '@/utils/inventorySort';
import { readFeatureUses } from '@/utils/featureEntries';
import type { ItemSummary } from '@/types/items';
import type { Character } from '@/types';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems';
import { section, type Section } from './PrintPages';
import { Circles, Damage, FactIcon, Ico, Parts, PrintPicture } from './PrintSymbol';
import { chunks, Flow } from './PrintFlow';

/** `struck`: the sheet has an attack of its name, which makes it something to hold as in the app. */
type Entry = { item: FifthEditionInventoryItem; linked: ItemSummary | null; text: string | null; struck: boolean };

/** What is worn, held or attuned to changes at the table: ticked by hand, as Prepared is, never printed. */
const attunes = ({ item, linked }: Entry) => !!(item.attuned || item.requiresAttunement || linked?.requiresAttunement);
const wearable = ({ item, linked, struck }: Entry) => !!item.equipped || canEquip(item, linked ?? undefined, struck);
const potionish = (entry: Entry) => {
  const kind = entryKind(entry);
  return kind === 'potion' || kind === 'scroll' || (!kind && /\b(potion|scroll)\b/i.test(entry.item.name));
};
const MAGIC_KINDS = new Set(['ring', 'wondrous', 'rod', 'staff', 'wand', 'potion', 'scroll']);
/** A thing whose library text is printed under it; a mundane one has none. */
const magic = (entry: Entry) => !!(entry.linked?.rarity ?? entry.item.rarity) || attunes(entry) || MAGIC_KINDS.has(entryKind(entry) ?? '');

/** What can be equipped first, then other magic items, potions and scrolls, gear, trade goods; inside each as the sheet has them. */
const rank = (entry: Entry) => (wearable(entry) ? 0 : potionish(entry) ? 2 : magic(entry) ? 1 : entryKind(entry) === 'trade' ? 4 : 3);

const ATTUNED = <span aria-hidden="true"><Ico><FlameKindling /></Ico></span>;

/**
 * A wand's charges to tick off, as a feature's uses: circles, a box to write in for many. Each piece of the row has its own (as a
 * healer's kit's uses are counted, rules/itemUse.ts gearLeft): a set each, and past a few pieces one box for all of them.
 */
function Charges({ max, pieces }: { max: number; pieces: number }) {
  const sets = pieces <= 4 ? Math.max(1, pieces) : 1;
  const each = sets === pieces || pieces < 1 ? max : max * pieces;
  return <>{Array.from({ length: sets }, (_, i) => (
    <Fragment key={i}>{i > 0 && ' '}{each > 10 ? <span className="pp-one"><i className="pp-write" />of {each}</span> : <Circles count={each} label="charges" />}</Fragment>
  ))}</>;
}

const symbol = (icon: typeof Hand) => <Ico>{createElement(icon)}</Ico>;

/** What the app's Inventory says of an item, in its row and opened (tab-inventory facts and second line), each a part. */
function detailsOf({ item, linked }: Entry, attacks: ReadonlyArray<{ name: string; damageRoll?: string }>): ReactNode[] {
  const rarity = linked?.rarity ?? item.rarity;
  const weapon = weaponFacts(item, linked, attacks);
  const fact = placeFact(item, linked);
  const ac = weapon ? undefined : armorClassOf(fact);
  const charges = readFeatureUses(item.charges);
  const rolled = item.charges?.rechargeRoll;
  // The Inventory's second line leads with the weapon's category or the armor's weight class, where it knows it.
  // Not on a cloak or a ring: their second line says "Attuned", which changes at the table.
  const lead = ['weapon', 'armor'].includes(inventoryFacts(item, linked).kind) ? inventoryParts(item, linked)[0] : undefined;
  return [
    rarity && <span className="pp-capital">{rarity}</span>,
    // Not the die, the AC or the bare kind word that stand there where neither is known.
    lead && !/\d/.test(lead.text) && !KIND_WORDS.includes(lead.text) && lead.text,
    weapon?.damage && <Damage roll={weapon.damage} type={weapon.damageType} named />,
    weapon?.versatile && <span className="pp-one">{symbol(Hand)}Versatile <Damage roll={weapon.versatile} /></span>,
    ...(weapon?.properties ?? []).filter((word) => !(word === 'versatile' && weapon?.versatile)).map((word) => (
      <span className="pp-one pp-capital"><FactIcon word={word} />{word}</span>
    )),
    ac && <span className="pp-one">{symbol(ShieldHalf)}AC {ac}</span>,
    !weapon && item.useRoll && <span className="pp-one"><Damage roll={item.useRoll} />{item.heals && <> {symbol(Heart)}healing</>}</span>,
    charges ? <span className="pp-charges">Charges <Charges max={charges.max} pieces={item.quantity ?? 1} /></span> : inventoryFacts(item, linked).charges,
    charges && charges.recharge !== 'none' && (
      <span className="pp-one">Recharge {rolled ? <Damage roll={rolled} /> : 'all charges'} at {charges.recharge === 'dawn' ? 'dawn' : `a ${charges.recharge} rest`}</span>
    ),
    linked?.requiresAttunement && linked.attunementNote && `Requires attunement ${linked.attunementNote}.`,
  ].filter(Boolean);
}

const weightOf = (item: FifthEditionInventoryItem) => (item.weight ? pounds(rowWeight(item)) : '');

const nameOf = ({ item, linked }: Entry) => (
  <span className="pp-inv-name">
    <span><PrintPicture src={carriedGlyph(item, linked)} /></span>
    <span>{itemDisplayName(item.name)}{(item.quantity ?? 1) !== 1 && <span className="pp-muted pp-one"> x {item.quantity}</span>}</span>
  </span>
);

/** From this many on, the things with nothing to say of them stand two to a row at the list's end, or they would fill a page. */
const PAIRED_FROM = 8;
const bare = (entry: Entry, attacks: ReadonlyArray<{ name: string; damageRoll?: string }>) =>
  !wearable(entry) && !attunes(entry) && !entry.item.value && !entry.item.notes && !entry.item.curse && !(entry.text && magic(entry))
  && detailsOf(entry, attacks).length === 0;

/** Two such things: the first under Item, the second from the Details' line. */
const pairBlock = (pair: Entry[], weighs: boolean) => (
  <div className="pp-inv-item print-keep">
    <div className="pp-inv" data-weighs={weighs || undefined}>
      <span />
      {pair.map((entry, at) => (
        <span className="pp-inv-half" key={at}>{nameOf(entry)}{weighs && <span className="pp-inv-weight">{weightOf(entry.item)}</span>}</span>
      ))}
    </div>
  </div>
);

/** One item: its row, and under it from the name's line the curse the sheet shows, the player's note and the text of a magic one. */
function itemBlocks(entry: Entry, weighs: boolean, attacks: ReadonlyArray<{ name: string; damageRoll?: string }>): ReactNode[] {
  const { item, linked, text } = entry;
  const details = detailsOf(entry, attacks);
  const notes = item.notes ? (linked ? item.notes : noSemicolons(item.notes)) : '';
  const curse = item.curse;
  const [first, ...rest] = text && magic(entry) ? chunks(text) : [];
  const about = (curse || notes || first) && (
    <div className="pp-inv-about">
      {curse && <p className="pp-text"><strong>{curse.lifted ? 'Curse lifted.' : 'Cursed.'}</strong> {curse.text}</p>}
      {notes && <div className="pp-muted pp-small"><Flow text={notes} /></div>}
      {first && <div className="pp-inv-text"><Flow text={first} terms /></div>}
    </div>
  );
  const row = (
    <div className="pp-inv-item print-keep">
      <div className="pp-inv" data-weighs={weighs || undefined}>
        <span className="pp-inv-tick">{wearable(entry) && <Circles count={1} label="equipped" />}</span>
        {nameOf(entry)}
        {/* A price is said only where nothing else is. */}
        <span>{details.length > 0 ? <Parts parts={details} /> : item.value ? <Price costCp={Math.round(item.value * 100)} exact /> : null}</span>
        <span className="pp-inv-tick">{attunes(entry) && <Circles count={1} label="attuned" />}</span>
        {weighs && <span className="pp-inv-weight">{weightOf(item)}</span>}
      </div>
      {about}
    </div>
  );
  return [row, ...rest.map((part) => <div className="pp-inv-item print-keep"><div className="pp-inv-about"><div className="pp-inv-text"><Flow text={part} terms /></div></div></div>)];
}

export function equipmentSection(
  character: Character,
  linked: ReadonlyArray<ItemSummary | null> | undefined,
  texts?: ReadonlyArray<string | null>,
): Section<ReactNode> {
  const data = character.data as FifthEditionCharacterData;
  const weighs = showsItemWeight(character.campaign);
  const attacks = data.attacks ?? [];
  const entries = (data.inventory ?? [])
    .flatMap((item, at): Entry[] => (item && item.name && item.quantity !== 0 ? [{ item, linked: linked?.[at] ?? null, text: texts?.[at] ?? null, struck: !!attackNamed(attacks, item.name) }] : []))
    .sort((a, b) => rank(a) - rank(b));
  const treasure = data.treasure?.trim();
  const mods = standingModifiers(data);
  const strength = data.stats?.strength?.score;
  const larger = statTerms(['carry'], mods, data).reduce((n, t) => n + Math.max(0, t.amount), 0);
  const load = weighs && typeof strength === 'number'
    ? `${Number(carriedWeight(data.inventory, tableRulesOf(character.campaign?.rules), data.currency).toFixed(2))} / ${carryingCapacity(sheetAbilityScore(data, 'strength', strength), larger).carry} lb`
    : null;

  const toAttune = entries.some(attunes);
  const money = (data.currency || toAttune) && (
    <p className="pp-coins">
      {data.currency && (['pp', 'gp', 'ep', 'sp', 'cp'] as const).map((coin) => <span key={coin} className="pp-one"><UnitCoin coin={coin} size={24} />{data.currency![coin] ?? 0}</span>)}
      {toAttune && <span className="pp-one">{ATTUNED}Up to {fifthEditionAttunementMax(data, mods)} attuned</span>}
    </p>
  );
  const columns = entries.length > 0 && (
    <div className="pp-inv pp-inv-head" data-weighs={weighs || undefined}>
      <span className="pp-inv-tick">Equipped</span><span className="pp-inv-item-head">Item</span><span>Details</span><span className="pp-inv-tick">Attuned</span>
      {weighs && <span className="pp-inv-weight">Weight</span>}
    </div>
  );
  const loose = entries.filter((entry) => bare(entry, attacks));
  const paired = loose.length >= PAIRED_FROM ? loose : [];
  const items = [
    ...entries.filter((entry) => !paired.includes(entry)).flatMap((entry) => itemBlocks(entry, weighs, attacks)),
    ...Array.from({ length: Math.ceil(paired.length / 2) }, (_, i) => pairBlock(paired.slice(2 * i, 2 * i + 2), weighs)),
  ];

  // One line stands centred as Appearance does, more stands in frames as the stories do.
  const treasured: ReactNode[] = !treasure ? []
    : treasure.length <= 90 && !treasure.includes('\n') ? [<p className="pp-center">{treasure}</p>]
      : treasure.split(/\n{2,}/).map((part) => <div className="pp-box"><p className="pp-text">{part}</p></div>);
  // The sub-head never stands without the text's first part.
  const after = treasured.map((part, i) => (
    <div className="print-keep pp-flowroot">{i === 0 && <h3 className="pp-sub print-heading">Treasure</h3>}{part}</div>
  ));

  const rows = entries.length > 0 || treasure ? [...items, ...after] : [<p className="pp-muted">None recorded</p>];
  // A short plain list is never cut: a page break would leave one row of it alone on the next page.
  const whole = entries.length <= 8 && !entries.some((entry) => entry.text && magic(entry)) && (treasure?.length ?? 0) < 300;
  return section(
    'equipment',
    load ? <span>Equipment <span className="pp-muted pp-small">{load}</span></span> : 'Equipment',
    rows.map((row, i) => <Fragment key={i}>{row}</Fragment>),
    columns || undefined,
    whole ? rows.length : undefined,
    { lead: money || undefined, listed: items.length },
  );
}
