// Added for Mistwarden on 2026-12-26.
/**
 * The paper's Equipment: one head, one line with coins, load and attunement, then
 * the carried things in groups under one kind of head, each thing in one place with
 * all that belongs to it: the circles to tick, its values, its weight, its text.
 * Column heads stand once at each page's top. With room to write (on by default),
 * each group ends with empty rows, the last page is filled to the frame and each
 * coin has a line (styles/print.css).
 * Two forms to choose from, by `?items=`: a, the magic items as cards and the gear in
 * three columns; b, one table.
 */

import { createElement, Fragment, type ReactNode } from 'react';
import { FlameKindling, Hand, Heart, ShieldHalf, Weight } from 'lucide-react';
import Price, { UnitCoin } from '@/components/ui/Price';
import { armorClassOf, attackNamed, placeFact, pounds, rowWeight, weaponFacts } from '@/components/sheet/tab-inventory/model';
import { carriedGlyph, itemDisplayName, itemKindWord, KIND_WORDS } from '@/utils/libraryRowContent';
import Markdown from '@/components/common/Markdown';
import type { CardWidth } from '@/utils/printSpells';
import { canEquip, inventoryFacts, inventoryParts, noSemicolons } from '@/utils/libraryRows';
import { showsItemWeight } from '@/utils/encumbrance';
import { carryingCapacity, fifthEditionAttunementMax, sheetAbilityScore } from '@/utils/rules/fifthEdition';
import { carriedWeight, tableRulesOf } from '@/utils/rules/tableRules';
import { statTerms } from '@/utils/rules/effects';
import { standingModifiers } from '@/utils/printFeatures';
import { entryKind } from '@/utils/inventorySort';
import { readFeatureUses } from '@/utils/featureEntries';
import { ammoKindOf } from '@/utils/rules/itemUse';
import type { ItemSummary } from '@/types/items';
import type { Character } from '@/types';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems';
import { PrintCard } from './PrintCard';
import type { PrintBlock, Section } from './PrintPages';
import { Circles, Damage, FactIcon, Ico, Parts, PrintPicture } from './PrintSymbol';

/** `struck`: the sheet has an attack of its name, which makes it something to hold as in the app. */
type Entry = { item: FifthEditionInventoryItem; linked: ItemSummary | null; text: string | null; struck: boolean };

/** What is worn, held or attuned to changes at the table: ticked by hand, as Prepared is, never printed. */
const attunes = ({ item, linked }: Entry) => !!(item.attuned || item.requiresAttunement || linked?.requiresAttunement);
const wearable = ({ item, linked, struck }: Entry) => !!item.equipped || canEquip(item, linked ?? undefined, struck);
const potionish = (entry: Entry) => {
  const kind = entryKind(entry);
  return kind === 'potion' || kind === 'scroll' || (!kind && /\b(potion|scroll)\b/i.test(entry.item.name));
};
// A kind alone says magic only of a row typed by hand: an unidentified item's row links to the plain
// thing it looks like, and nothing may tell what it is.
const MAGIC_KINDS = new Set(['ring', 'wondrous', 'rod', 'staff', 'wand']);
const rarityOf = ({ item, linked }: Entry) => linked?.rarity ?? item.rarity;
const magic = (entry: Entry) => !!rarityOf(entry) || attunes(entry) || (!entry.item.libraryItemId && !entry.linked && MAGIC_KINDS.has(entry.item.kind ?? ''));
/** A magic thing's library text, as far as this reader may read it; a mundane one's is never printed. */
const textOf = (entry: Entry) => (entry.linked && (magic(entry) || (potionish(entry) && !!rarityOf(entry))) ? entry.text : null);

const GROUPS = ['Weapons and Armor', 'Magic Items', 'Potions and Scrolls', 'Gear'] as const;
/** What is used up stands with the potions and scrolls, magic or not. */
const groupOf = (entry: Entry) => (potionish(entry) || entry.item.consumable ? 2 : magic(entry) ? 1
  : wearable(entry) || ['weapon', 'armor', 'shield'].includes(entryKind(entry) ?? '') ? 0 : 3);
/** What goes piece by piece at the table: up to ten are circles to tick. */
const usedUp = (entry: Entry) => potionish(entry) || !!entry.item.consumable || !!ammoKindOf(entry.item) || /\brations?\b/i.test(entry.item.name);

/** "Uncommon, wondrous item", what the item demands to be attuned behind it. */
function kindLine(entry: Entry): string {
  const rarity = rarityOf(entry);
  const kind = entryKind(entry);
  const note = entry.linked?.requiresAttunement && entry.linked.attunementNote;
  const line = [rarity, rarity && kind && itemKindWord(kind).toLowerCase(), note && `requires attunement ${note}`].filter(Boolean).join(', ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

const ATTUNED = <span aria-hidden="true"><Ico><FlameKindling /></Ico></span>;

/** A wand's charges to tick off, as a feature's uses: circles, a box to write in for many. */
function Charges({ max }: { max: number }) {
  return max > 10 ? <span className="pp-one"><i className="pp-write" />of {max}</span> : <Circles count={max} label="charges" />;
}

const symbol = (icon: typeof Hand) => <Ico>{createElement(icon)}</Ico>;

/** What the app's Inventory says of an item, in its row and opened (tab-inventory facts and second line), each a part. */
function detailsOf(entry: Entry, attacks: ReadonlyArray<{ name: string; damageRoll?: string }>): ReactNode[] {
  const { item, linked } = entry;
  const weapon = weaponFacts(item, linked, attacks);
  const fact = placeFact(item, linked);
  const ac = weapon ? undefined : armorClassOf(fact);
  const charges = readFeatureUses(item.charges);
  const rolled = item.charges?.rechargeRoll;
  // The Inventory's second line leads with the weapon's category or the armor's weight class, where it knows it.
  // Not on a cloak or a ring: their second line says "Attuned", which changes at the table.
  const lead = ['weapon', 'armor'].includes(inventoryFacts(item, linked).kind) ? inventoryParts(item, linked)[0] : undefined;
  return [
    // Not the die, the AC or the bare kind word that stand there where neither is known.
    lead && !/\d/.test(lead.text) && !KIND_WORDS.includes(lead.text) && lead.text,
    weapon?.damage && <Damage roll={weapon.damage} type={weapon.damageType} named />,
    weapon?.versatile && <span className="pp-one">{symbol(Hand)}Versatile <Damage roll={weapon.versatile} /></span>,
    ...(weapon?.properties ?? []).filter((word) => !(word === 'versatile' && weapon?.versatile)).map((word) => (
      <span className="pp-one pp-capital"><FactIcon word={word} />{word}</span>
    )),
    ac && <span className="pp-one">{symbol(ShieldHalf)}AC {ac}</span>,
    !weapon && item.useRoll && <span className="pp-one"><Damage roll={item.useRoll} />{item.heals && <> {symbol(Heart)}healing</>}</span>,
    charges ? <span className="pp-charges">Charges <Charges max={charges.max} /></span> : inventoryFacts(item, linked).charges,
    charges && charges.recharge !== 'none' && (
      <span className="pp-one">Recharge {rolled ? <Damage roll={rolled} /> : 'all charges'} at {charges.recharge === 'dawn' ? 'dawn' : `a ${charges.recharge} rest`}</span>
    ),
  ].filter(Boolean);
}

const weightOf = (item: FifthEditionInventoryItem) => (item.weight ? pounds(rowWeight(item)) : '');

function Count({ entry }: { entry: Entry }) {
  const count = entry.item.quantity ?? 1;
  if (usedUp(entry) && count >= 1 && count <= 10) return <> <Circles count={count} label="left" /></>;
  if (count === 1) return null;
  return <><span className="pp-muted pp-one"> x {count}</span>{usedUp(entry) && <> <i className="pp-write" /></>}</>;
}

const nameOf = (entry: Entry) => (
  <span className="pp-inv-name">
    <span><PrintPicture src={carriedGlyph(entry.item, entry.linked)} /></span>
    <span>{itemDisplayName(entry.item.name)}<Count entry={entry} /></span>
  </span>
);

/** From this many on, the things with nothing to say of them stand two to a row at the list's end, or they would fill a page. */
const PAIRED_FROM = 8;
const bare = (entry: Entry, attacks: ReadonlyArray<{ name: string; damageRoll?: string }>) =>
  !wearable(entry) && !attunes(entry) && !entry.item.value && !entry.item.notes && !entry.item.curse && !textOf(entry)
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

/** The curse the sheet shows and the player's note. */
function about({ item, linked }: Entry) {
  const notes = item.notes ? (linked ? item.notes : noSemicolons(item.notes)) : '';
  const curse = item.curse;
  return (curse || notes) ? (
    <>
      {curse && <p className="pp-text"><strong>{curse.lifted ? 'Curse lifted.' : 'Cursed.'}</strong> {curse.text}</p>}
      {notes && <div className="pp-muted pp-small pp-md"><Markdown>{notes}</Markdown></div>}
    </>
  ) : null;
}

type Attacks = ReadonlyArray<{ name: string; damageRoll?: string }>;

/** One item's row: everything at its top, a magic item's text under its values. */
function itemBlock(entry: Entry, weighs: boolean, attacks: Attacks): ReactNode {
  const { item } = entry;
  const details = detailsOf(entry, attacks);
  const line = kindLine(entry);
  const text = textOf(entry);
  const own = about(entry);
  return (
    <div className="pp-inv-item print-keep">
      <div className="pp-inv" data-weighs={weighs || undefined}>
        <span className="pp-inv-tick">{wearable(entry) && <Circles count={1} label="equipped" />}</span>
        <div>
          {nameOf(entry)}
          {line && <div className="pp-muted pp-inv-line">{line}</div>}
        </div>
        <div>
          {/* A price is said only where nothing else is. */}
          {details.length > 0 ? <Parts parts={details} /> : item.value && !text ? <Price costCp={Math.round(item.value * 100)} exact /> : null}
          {text && <div className="pp-inv-text pp-md"><Markdown terms>{text}</Markdown></div>}
        </div>
        <span className="pp-inv-tick">{attunes(entry) && <Circles count={1} label="attuned" />}</span>
        {weighs && <span className="pp-inv-weight">{weightOf(item)}</span>}
      </div>
      {own && <div className="pp-inv-about">{own}</div>}
    </div>
  );
}

/** An empty row of the table to write in, its circles as the group's rows have them. */
const blankRow = (weighs: boolean, equip: boolean, attune: boolean) => (
  <div className="pp-inv-item pp-blank print-keep">
    <div className="pp-inv" data-weighs={weighs || undefined}>
      <span className="pp-inv-tick">{equip && <Circles count={1} label="equipped" />}</span>
      <span />
      <span />
      <span className="pp-inv-tick">{attune && <Circles count={1} label="attuned" />}</span>
    </div>
  </div>
);

/** Three things of Gear side by side (form a): name, number, weight, under them what else there is to say; none: a row to write in. */
const gearBlock = (three: Entry[], weighs: boolean, attacks: Attacks) => (
  <div className={three.length ? 'pp-gear print-keep' : 'pp-gear pp-blank print-keep'}>
    {[0, 1, 2].map((at) => {
      const entry = three[at];
      if (!entry) return three.length ? <span key={at} /> : <div className="pp-gear-item" key={at} />;
      const details = detailsOf(entry, attacks);
      return (
        <div className="pp-gear-item" key={at}>
          <span className="pp-inv-half">{nameOf(entry)}{weighs && <span className="pp-inv-weight">{weightOf(entry.item)}</span>}</span>
          <div className="pp-gear-about">
            {details.length > 0 ? <Parts parts={details} /> : entry.item.value ? <Price costCp={Math.round(entry.item.value * 100)} exact /> : null}
            {about(entry)}
          </div>
        </div>
      );
    })}
  </div>
);

const tick = (label: string, word: string) => <span className="pp-one"><Circles count={1} label={label} /> {word}</span>;

/** A magic item's card (form a): the circles, its values and weight in one line, then its text in one column. */
const itemCard = (entry: Entry, weighs: boolean, attacks: Attacks) => (span: CardWidth) => {
  const text = textOf(entry);
  return (
    <PrintCard
      data-item-card
      span={span}
      name={<><PrintPicture src={carriedGlyph(entry.item, entry.linked)} />{itemDisplayName(entry.item.name)}<Count entry={entry} /></>}
      line={kindLine(entry)}
    >
      <div className="pp-card-cast pp-card-facts">
        <Parts parts={[wearable(entry) && tick('equipped', 'Equipped'), attunes(entry) && tick('attuned', 'Attuned'), ...detailsOf(entry, attacks), weighs && weightOf(entry.item)]} />
      </div>
      <div className="pp-card-text">
        {text && <Markdown terms>{text}</Markdown>}
        {about(entry)}
      </div>
    </PrintCard>
  );
};

/** Two empty cards side by side: a line for the name, the circles, lines for what it does. */
const blankCards = (
  <div className="pp-card-row print-keep">
    {[0, 1].map((at) => (
      <PrintCard key={at} data-item-card span={3} name={<i className="pp-name-space" />} line="">
        <div className="pp-card-cast pp-card-facts"><Parts parts={[tick('equipped', 'Equipped'), tick('attuned', 'Attuned')]} /></div>
        {[0, 1, 2].map((line) => <i key={line} className="pp-write-line" />)}
      </PrintCard>
    ))}
  </div>
);

export function equipmentSection(
  character: Character,
  linked: ReadonlyArray<ItemSummary | null> | undefined,
  texts?: ReadonlyArray<string | null>,
  // `variant`: the two forms, until one is chosen. `write`: room to write by hand.
  { variant = 'a', write = true }: { variant?: 'a' | 'b'; write?: boolean } = {},
): Section {
  const data = character.data as FifthEditionCharacterData;
  const weighs = showsItemWeight(character.campaign);
  const attacks = data.attacks ?? [];
  const entries = (data.inventory ?? [])
    .flatMap((item, at): Entry[] => (item && item.name && item.quantity !== 0 ? [{ item, linked: linked?.[at] ?? null, text: texts?.[at] ?? null, struck: !!attackNamed(attacks, item.name) }] : []));
  const treasure = data.treasure?.trim();
  const mods = standingModifiers(data);
  const strength = data.stats?.strength?.score;
  const larger = statTerms(['carry'], mods, data).reduce((n, t) => n + Math.max(0, t.amount), 0);
  const load = weighs && typeof strength === 'number'
    ? `${Number(carriedWeight(data.inventory, tableRulesOf(character.campaign?.rules), data.currency).toFixed(2))} / ${carryingCapacity(sheetAbilityScore(data, 'strength', strength), larger).carry} lb`
    : null;

  const toAttune = write || entries.some(attunes);
  const amount = (coin: 'pp' | 'gp' | 'ep' | 'sp' | 'cp') => data.currency?.[coin] ?? 0;
  const money = (write || data.currency || toAttune || load) && (
    <p className="pp-coins" data-write={write || undefined}>
      {(write || data.currency) && (['pp', 'gp', 'ep', 'sp', 'cp'] as const).map((coin) => (write ? (
        <span key={coin} className="pp-coin">
          <span><UnitCoin coin={coin} size={24} /><span className="pp-muted pp-small">{amount(coin)}</span></span>
          <i className="pp-write-line" />
        </span>
      ) : <span key={coin} className="pp-one"><UnitCoin coin={coin} size={24} />{amount(coin)}</span>))}
      {load && <span className="pp-one"><span aria-hidden="true"><Ico><Weight /></Ico></span>{load}</span>}
      {toAttune && <span className="pp-one">{ATTUNED}Up to {fifthEditionAttunementMax(data, mods)} attuned</span>}
    </p>
  );
  const columns = (write || entries.length > 0) && (
    <div className="pp-inv pp-inv-head" data-weighs={weighs || undefined}>
      <span className="pp-inv-tick">Equipped</span><span className="pp-inv-item-head">Item</span><span>Details</span><span className="pp-inv-tick">Attuned</span>
      {weighs && <span className="pp-inv-weight">Weight</span>}
    </div>
  );
  const head = (title: string) => <h3 className="pp-sub print-heading">{title}</h3>;
  const page = (continued: boolean) => (
    <h2 className="pp-h print-heading">{continued ? <span>Equipment <span className="pp-muted pp-small">continued</span></span> : 'Equipment'}</h2>
  );
  // What stands over a page that goes on; over the treasure there are no columns.
  const again = <>{page(true)}{columns}</>;
  const after = page(true);

  // Each group as rows, its head kept with the first of them; the cards of form a stand as one deck.
  type Row = { over: ReactNode } & ({ node: ReactNode } | { block: PrintBlock });
  const rows: Row[] = [];
  const group = (title: string | null, nodes: ReactNode[], over: ReactNode = again) => {
    nodes.forEach((node, i) => rows.push({ over, node: i === 0 && title ? <div className="print-keep pp-flowroot">{head(title)}{node}</div> : node }));
  };
  const threes = (own: Entry[]) => Array.from({ length: Math.ceil(own.length / 3) }, (_, i) => gearBlock(own.slice(3 * i, 3 * i + 3), weighs, attacks));
  GROUPS.forEach((title, at) => {
    const own = entries.filter((entry) => groupOf(entry) === at);
    if (own.length === 0 && !write) return;
    const room = !write ? [] : at === 0 ? [0, 1].map(() => blankRow(weighs, true, false))
      : at === 1 ? (variant === 'a' ? [blankCards] : [0, 1].map(() => blankRow(weighs, true, true)))
        : at === 2 ? [0, 1].map(() => blankRow(weighs, false, false))
          : [variant === 'a' ? gearBlock([], weighs, attacks) : blankRow(weighs, false, false)];
    if (variant === 'a' && at === 1 && own.length > 0) {
      rows.push({ over: again, block: { head: head(title), again, cards: own.map((entry) => itemCard(entry, weighs, attacks)) } });
      group(null, room);
    } else if (variant === 'a' && at === 3) {
      group(title, [...threes(own), ...room]);
    } else if (at === 3 && own.length >= PAIRED_FROM && own.every((entry) => bare(entry, attacks))) {
      group(title, [...Array.from({ length: Math.ceil(own.length / 2) }, (_, i) => pairBlock(own.slice(2 * i, 2 * i + 2), weighs)), ...room]);
    } else {
      group(title, [...own.map((entry) => itemBlock(entry, weighs, attacks)), ...room]);
    }
  });
  // What the last page has left takes more rows of Gear.
  if (write) rows.push({ over: again, block: { fill: variant === 'a' ? gearBlock([], weighs, attacks) : blankRow(weighs, false, false) } });
  // One line stands centred as Appearance does, more stands in frames as the stories do.
  group('Treasure', !treasure ? []
    : treasure.length <= 90 && !treasure.includes('\n') ? [<p className="pp-center">{treasure}</p>]
      : treasure.split(/\n{2,}/).map((part) => <div className="pp-box print-keep"><p className="pp-text">{part}</p></div>), after);
  if (rows.length === 0) rows.push({ over: after, node: <p className="pp-muted">None recorded</p> });

  // A short plain list is never cut: a page break would leave one row of it alone on the next page.
  const whole = !write && entries.length <= 8 && (treasure?.length ?? 0) < 300 && rows.every((row) => 'node' in row);
  const first = rows.slice(0, whole ? rows.length : 'node' in rows[0]! ? 1 : 0);
  const blocks: PrintBlock[] = [
    <div key="equipment" className="print-keep pp-flowroot">
      {page(false)}{money}{columns}
      {first.map((row, i) => 'node' in row && <Fragment key={i}>{row.node}</Fragment>)}
    </div>,
  ];
  const heads = new Map<PrintBlock, ReactNode>();
  rows.slice(first.length).forEach((row, i) => {
    const block = 'block' in row ? row.block : <Fragment key={`equipment-${i}`}>{row.node}</Fragment>;
    blocks.push(block);
    heads.set(block, row.over);
  });
  return { blocks, heads };
}
