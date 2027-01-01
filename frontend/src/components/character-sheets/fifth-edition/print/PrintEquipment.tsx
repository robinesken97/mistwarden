// Added for Mistwarden on 2026-12-26.
/**
 * The paper's Inventory: one head, one line with coins, load and attunement, then
 * the carried things in groups under one kind of head, each thing in one place with
 * all that belongs to it: the circles to tick, its values, its weight, its text.
 * The groups in rows are tables: every kind of value in its own column under its head, short lines between them
 * (print.css .pp-inv), what has no column under the name. With room to write (on by default), each group ends with
 * empty rows, the Treasure has ruled lines under it and the last page is filled to the frame.
 */

import { createElement, Fragment, type ReactNode } from 'react';
import { Coins, FlameKindling, Heart, ShieldHalf, Weight } from 'lucide-react';
import { UnitCoin } from '@/components/ui/Price';
import { priceInBrief } from '@/utils/itemCost';
import { armorClassOf, attackNamed, placeFact, pounds, rowWeight, weaponFacts } from '@/components/sheet/tab-inventory/model';
import { carriedGlyph, itemDisplayName, itemKindWord, KIND_WORDS } from '@/utils/libraryRowContent';
import Markdown from '@/components/common/Markdown';
import type { CardWidth } from '@/utils/printSpells';
import { canEquip, inventoryFacts, inventoryParts, noSemicolons, pickedScrollSpell } from '@/utils/libraryRows';
import { showsItemWeight } from '@/utils/encumbrance';
import { diceExpressionProblem } from '@/utils/diceExpression';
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
import { chunks, Flow } from './PrintFlow';
import type { PrintBlock, Section } from './PrintPages';
import { Circles, Damage, FactIcon, Ico, Legend, Parts, PrintPicture, SpellPicture, symbolType } from './PrintSymbol';
import oneHanded from '@/assets/library-icons/weapon-one-handed.svg?raw';
import twoHanded from '@/assets/library-icons/weapon-two-handed.svg?raw';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import { WEAPON_FACTS } from '@/components/ui/TermParts';

/** `struck`: the sheet has an attack of its name, which makes it something to hold as in the app. */
type Entry = { item: FifthEditionInventoryItem; linked: ItemSummary | null; text: string | null; struck: boolean };

/** What is worn, held or attuned to changes at the table: ticked by hand, as Prepared is, never printed. */
const attunes = ({ item, linked }: Entry) => !!(item.attuned || item.requiresAttunement || linked?.requiresAttunement);
const wearable = ({ item, linked, struck }: Entry) => !!item.equipped || canEquip(item, linked ?? undefined, struck);
const potionish = (entry: Entry) => {
  const kind = entryKind(entry);
  return kind === 'potion' || kind === 'scroll' || !!entry.item.scroll || (!kind && /\b(potion|scroll)\b/i.test(entry.item.name));
};
// A kind alone says magic only of a row typed by hand: an unidentified item's row links to the plain
// thing it looks like, and nothing may tell what it is.
const MAGIC_KINDS = new Set(['ring', 'wondrous', 'rod', 'staff', 'wand']);
/** A library row of these kinds has its text printed, rarity or not: a plain thing that hides a magic one is linked as gear or a weapon. */
const TEXT_KINDS = new Set([...MAGIC_KINDS, 'potion', 'scroll']);
const rarityOf = ({ item, linked }: Entry) => linked?.rarity ?? item.rarity;
const magic = (entry: Entry) => !!rarityOf(entry) || attunes(entry) || (!entry.item.libraryItemId && !entry.linked && MAGIC_KINDS.has(entry.item.kind ?? ''));
/** The sentences of a text that say more than the dice already printed beside it. */
function beyondDice(text: string, roll: string): string | null {
  const tight = (words: string) => words.replace(/\s/g, '');
  const dice = tight(roll).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const plain = new RegExp(`^(?:you|thecreature)?regains?${dice}hitpoints(?:whenyoudrink(?:thispotion|it))?[.!]?$`, 'i');
  return text.split(/\n{2,}/)
    .map((part) => part.split(/(?<=[.!?])\s+/).filter((sentence) => !plain.test(tight(sentence))).join(' '))
    .filter(Boolean).join('\n\n') || null;
}

/** A magic thing's library text, as far as this reader may read it; a mundane one's is never printed. */
function textOf(entry: Entry): string | null {
  const text = entry.linked && (magic(entry) || TEXT_KINDS.has(entry.linked.kind) || (potionish(entry) && !!rarityOf(entry))) ? entry.text : null;
  const roll = entry.item.useRoll;
  return text && roll && potionish(entry) && rarityOf(entry) === 'common' ? beyondDice(text, roll) : text;
}

/** The two groups with the table's columns first, right under their heads, then the cards. */
const GROUPS = ['Weapons and Armor', 'Potions and Scrolls', 'Magic Items', 'Gear'] as const;
/** What is used up stands with the potions and scrolls, magic or not. */
const groupOf = (entry: Entry) => (potionish(entry) || entry.item.consumable ? 1 : magic(entry) ? 2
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

const symbol = (icon: typeof Heart) => <Ico>{createElement(icon)}</Ico>;

/** What the app's Inventory says of an item, in its row and opened (tab-inventory facts and second line). */
function readOf(entry: Entry, attacks: Attacks) {
  const { item, linked } = entry;
  const weapon = weaponFacts(item, linked, attacks);
  const fact = placeFact(item, linked);
  const charges = readFeatureUses(item.charges);
  const rolled = item.charges?.rechargeRoll;
  // The Inventory's second line leads with the weapon's category or the armor's weight class, where it knows it.
  // Not on a cloak or a ring: their second line says "Attuned", which changes at the table.
  const lead = ['weapon', 'armor'].includes(inventoryFacts(item, linked).kind) ? inventoryParts(item, linked)[0] : undefined;
  // A property that is a bare word is its symbol, named under the group as under the attacks; the versatile dice stand beside theirs.
  const words = (weapon?.properties ?? []).filter((word) => !(word === 'versatile' && weapon?.versatile));
  const spell = pickedScrollSpell(item);
  return {
    spell: spell && <span className="pp-one pp-inv-spell"><SpellPicture spell={{ name: spell }} />{spell}</span>,
    // Not the die, the AC or the bare kind word that stand there where neither is known.
    lead: lead && !/\d/.test(lead.text) && !KIND_WORDS.includes(lead.text) ? lead.text : undefined,
    damage: weapon?.damage ? { roll: weapon.damage, type: weapon.damageType } : undefined,
    versatile: weapon?.versatile,
    marks: words.filter(bare).map(capital),
    words: words.filter((word) => !bare(word)).map((word) => <span className="pp-one pp-capital"><FactIcon word={word} />{word}</span>),
    ac: weapon ? undefined : armorClassOf(fact),
    useRoll: weapon ? undefined : item.useRoll,
    charges: charges ? <span className="pp-charges">Charges <Charges max={charges.max} /></span> : inventoryFacts(item, linked).charges,
    recharge: charges && charges.recharge !== 'none' && (
      <span className="pp-one">Recharge {rolled ? <Damage roll={rolled} /> : 'all charges'} at {charges.recharge === 'dawn' ? 'dawn' : `a ${charges.recharge} rest`}</span>
    ),
  };
}

const healing = (entry: Entry) => !!entry.item.heals && <> {symbol(Heart)}healing</>;

/** The values of a magic item's card and of a thing of Gear, each a part of one line. */
function detailsOf(entry: Entry, attacks: Attacks): ReactNode[] {
  const read = readOf(entry, attacks);
  return [
    read.spell,
    read.lead,
    read.damage && <Damage roll={read.damage.roll} type={read.damage.type} />,
    read.versatile && <span className="pp-one">{facts(['Versatile'])} <Damage roll={read.versatile} /></span>,
    read.marks.length > 0 && facts(read.marks),
    ...read.words,
    read.ac && <span className="pp-one">{symbol(ShieldHalf)}AC {read.ac}</span>,
    read.useRoll && <span className="pp-one"><Damage roll={read.useRoll} />{healing(entry)}</span>,
    read.charges,
    read.recharge,
  ].filter(Boolean);
}

/** What one piece costs, in copper: the sheet's own value, else the library's. */
const costOf = ({ item, linked }: Entry) => (item.value ? Math.round(item.value * 100) : linked?.costCp || null);

/** What is used up has a circle for each piece to tick, up to `most`. */
const ticksUsed = (entry: Entry, most = 10) => usedUp(entry) && (entry.item.quantity ?? 1) >= 1 && (entry.item.quantity ?? 1) <= most;
/** As many circles as the column of the potions and scrolls holds; more pieces are a number to write. */
const IN_COLUMN = 4;

/** The pieces to tick as they are used, named as a wand's charges are. */
const usedCircles = (entry: Entry) => ticksUsed(entry) && <span className="pp-charges">Used <Circles count={entry.item.quantity ?? 1} label="left" /></span>;

/** A thing's values as printed in Gear under its name. */
const valuesOf = (entry: Entry, attacks: Attacks): ReactNode[] => [...detailsOf(entry, attacks), usedCircles(entry)].filter(Boolean);

const weightOf = (item: FifthEditionInventoryItem) => (item.weight ? pounds(rowWeight(item)) : '');

/** `column`: the row has its circles, or the box for the number left, in a column of their own. */
function Count({ entry, column = false }: { entry: Entry; column?: boolean }) {
  const count = entry.item.quantity ?? 1;
  if (count === 1 || ticksUsed(entry, column ? IN_COLUMN : undefined)) return null;
  return <><span className="pp-muted pp-one"> x {count}</span>{usedUp(entry) && !column && <> <i className="pp-write" /></>}</>;
}

/** `under`: what stands in small print under the name, the symbol beside both; `below`: the texts under them. */
const nameOf = (entry: Entry, column = false, under?: ReactNode, below?: ReactNode) => (
  <div className="pp-inv-name">
    <span><PrintPicture src={carriedGlyph(entry.item, entry.linked)} /></span>
    <div>{itemDisplayName(entry.item.name)}<Count entry={entry} column={column} />{under}</div>
    {below}
  </div>
);

const capital = (word: string) => word.replace(/^./, (letter) => letter.toUpperCase());
const bare = (word: string) => WEAPON_FACTS[word.toLowerCase()] !== undefined;
/** Properties as their symbols alone, as the attacks table has them. */
const facts = (words: readonly string[]) => (
  <span className="pp-facts" role="img" aria-label={words.join(', ')}>{words.map((word) => <FactIcon key={word} word={word} />)}</span>
);

type Weapon = NonNullable<ReturnType<typeof weaponFacts>>;

/** The dice by the hands they are swung with: two-handed ones in Two-handed, a versatile one's larger die there too. */
function handsOf(weapon: Weapon) {
  const two = weapon.properties.some((word) => word.toLowerCase() === 'two-handed');
  return { one: two ? undefined : weapon.damage, two: two ? weapon.damage : weapon.versatile };
}

/** A table's columns say the hands, so their two words are no symbols there; without the dice to say it, they stay. */
function tableMarks(weapon: Weapon, marks: readonly string[]) {
  const said = [handsOf(weapon).two && 'two-handed', weapon.versatile && 'versatile'];
  return marks.filter((word) => !said.includes(word.toLowerCase()));
}

/** What the weapons' symbols stand for, each once: damage types, then properties. A card says the hands by symbol. */
function legendOf(entries: readonly Entry[], attacks: Attacks) {
  const weapons = entries.flatMap((entry) => {
    const weapon = weaponFacts(entry.item, entry.linked, attacks);
    return weapon ? [{ weapon, hands: groupOf(entry) === 0 }] : [];
  });
  return {
    types: [...new Set(weapons.map(({ weapon }) => symbolType(weapon.damage, weapon.damageType)).filter((type) => type !== undefined))],
    words: [...new Set(weapons.flatMap(({ weapon, hands }) => {
      const words = [...(weapon.versatile ? ['versatile'] : []), ...weapon.properties.filter(bare)];
      return hands ? tableMarks(weapon, words) : words;
    }).map(capital))],
  };
}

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

/** The circles of a row's first column, named by the column's head: to equip, or for `uses` each piece used up. */
function rowTicks(entry: Entry, uses: boolean): ReactNode {
  if (!uses) return wearable(entry) && <Circles count={1} label="equipped" />;
  if (!usedUp(entry)) return null;
  return ticksUsed(entry, IN_COLUMN) ? <Circles count={entry.item.quantity ?? 1} label="left" /> : <i className="pp-write" />;
}

/** A damage in its column: the dice ending on one line, the type's symbol behind them; what no symbol says in words. */
function dice(roll: string | undefined, type?: string, heals = false) {
  if (!roll) return null;
  const mark = symbolType(roll, type);
  const typed = !mark && (!!type || diceExpressionProblem(roll) !== null);
  return (
    <>
      <span className={typed ? 'pp-inv-die pp-inv-typed' : 'pp-inv-die'}><Damage roll={roll} type={typed ? type : undefined} /></span>
      {mark && <span className="pp-inv-mark" data-damage={mark} role="img" aria-label={damageTypeName(mark)}><Ico><DamageTypeIcon type={mark} size={12} /></Ico></span>}
      {heals && <span className="pp-inv-mark" data-heal role="img" aria-label="healing">{symbol(Heart)}</span>}
    </>
  );
}

/** A note of one short line stands under the name; a longer one, and a curse, follow it at the size of a text. */
const shortNote = ({ item, linked }: Entry) => {
  const notes = item.notes ? (linked ? item.notes : noSemicolons(item.notes)) : '';
  return !item.curse && notes.length <= 80 && !notes.includes('\n') ? notes : '';
};

const withoutNote = (entry: Entry): Entry => ({ ...entry, item: { ...entry.item, notes: '' } });
/** What stands in small print under a name: its values, then the short note. */
const smallPrint = (values: ReactNode[], note: string) => (values.length > 0 || note) && (
  <span className="pp-inv-n">
    {values.length > 0 && <Parts parts={values} />}
    {note && <span className="pp-md"><Markdown>{note}</Markdown></span>}
  </span>
);

/** One item's row: its values in their columns, everything else under the name. `uses`: the table of what is used up. */
function itemBlock(entry: Entry, weighs: boolean, attacks: Attacks, uses: boolean): ReactNode {
  const { item } = entry;
  const read = readOf(entry, attacks);
  const weapon = weaponFacts(item, entry.linked, attacks);
  const hands = weapon ? handsOf(weapon) : { one: undefined, two: undefined };
  const type = read.damage?.type;
  const heals = !!read.useRoll && !!item.heals;
  const roll = read.damage?.roll ?? read.useRoll;
  const marks = weapon && !uses ? tableMarks(weapon, read.marks) : read.marks;
  const note = shortNote(entry);
  // What the columns have no place for is said in words.
  const more = [
    read.spell, kindLine(entry), read.lead, !uses && read.useRoll && <span className="pp-one"><Damage roll={read.useRoll} />{healing(entry)}</span>,
    ...(uses ? [read.ac && `AC ${read.ac}`, read.versatile && <span className="pp-one">{facts(['Versatile'])} <Damage roll={read.versatile} /></span>, marks.length > 0 && facts(marks)] : []),
    ...read.words, !uses && usedCircles(entry), read.charges, read.recharge,
    uses && wearable(entry) && tick('equipped', 'Equipped'), attunes(entry) && tick('attuned', 'Attuned'),
  ].filter(Boolean);
  const text = textOf(entry);
  const own = about(note ? withoutNote(entry) : entry);
  const below = (text || own) && (
    <div className="pp-inv-about">
      {text && <div className="pp-inv-text pp-md"><Markdown terms>{text}</Markdown></div>}
      {own}
    </div>
  );
  return (
    <div className="pp-inv-item print-keep">
      <div className="pp-inv" data-table={uses ? 'used' : 'weapons'} data-weighs={weighs || undefined}>
        <span className="pp-inv-tick">{rowTicks(entry, uses)}</span>
        {nameOf(entry, uses, smallPrint(more, note), below)}
        {uses ? (
          <span className="pp-inv-effect">{dice(roll, type, heals)}</span>
        ) : (
          <>
            <span className="pp-inv-one">{dice(hands.one, type)}</span>
            <span className="pp-inv-two">{dice(hands.two, type)}</span>
            <span className="pp-inv-props">{marks.length > 0 && facts(marks)}</span>
            <span className="pp-inv-ac">{read.ac}</span>
          </>
        )}
        <span className="pp-inv-value">{priceInBrief(costOf(entry))}</span>
        {weighs && <span className="pp-inv-weight">{weightOf(item)}</span>}
      </div>
    </div>
  );
}

/** A text this long goes on over a page's end; what follows its first paragraphs stands in rows of its own. */
const LONG_TEXT = 600;

/** One item's rows: a single one, or with a long text its first paragraphs beside the values and the others under them, no hairline between. */
function itemRows(entry: Entry, weighs: boolean, attacks: Attacks, uses: boolean): ReactNode[] {
  const text = textOf(entry) ?? '';
  const pieces = text.length > LONG_TEXT ? chunks(text, LONG_TEXT) : [];
  if (pieces.length < 2) return [itemBlock(entry, weighs, attacks, uses)];
  // A note stands with the values: the rows that go on hold the text alone.
  return [
    <div data-goes-on="">{itemBlock({ ...entry, text: pieces[0]! }, weighs, attacks, uses)}</div>,
    ...pieces.slice(1).map((piece, i) => (
      <div data-goes-on={i < pieces.length - 2 ? '' : undefined} data-went-on="">
        <div className="pp-inv-item print-keep">
          <div className="pp-inv" data-table={uses ? 'used' : 'weapons'} data-weighs={weighs || undefined}>
            <span />
            <div className="pp-inv-name"><span /><div className="pp-inv-about"><div className="pp-inv-text pp-md"><Markdown terms>{piece}</Markdown></div></div></div>
            {Array.from({ length: (uses ? 2 : 5) + (weighs ? 1 : 0) }, (_, at) => <span key={at} />)}
          </div>
        </div>
      </div>
    )),
  ];
}

/** An empty row of a table to write in, with its lines and the circle its column names. */
const blankRow = (weighs: boolean, uses: boolean) => (
  <div className="pp-inv-item pp-blank print-keep">
    <div className="pp-inv" data-table={uses ? 'used' : 'weapons'} data-weighs={weighs || undefined}>
      <span className="pp-inv-tick"><Circles count={1} label={uses ? 'left' : 'equipped'} /></span>
      {Array.from({ length: (uses ? 3 : 6) + (weighs ? 1 : 0) }, (_, i) => <span key={i} />)}
    </div>
  </div>
);

const valueHead = <span><Ico><Coins /></Ico>Value</span>;
const weightHead = <span><Ico><Weight /></Ico>Weight</span>;
const handHead = (drawing: string, word: string) => <span><span className="pp-hand" aria-hidden="true" dangerouslySetInnerHTML={{ __html: drawing.replace(/#fff\b/g, 'currentColor') }} />{word}</span>;

/** A table's head: what each column holds. */
const tableHead = (weighs: boolean, uses: boolean) => (
  <div className="pp-inv pp-inv-head" data-table={uses ? 'used' : 'weapons'} data-weighs={weighs || undefined}>
    <span className="pp-inv-tick">{uses ? 'Used' : 'Equipped'}</span>
    <span className="pp-inv-name">Item</span>
    {uses ? <span>Effect</span> : (
      <>
        {handHead(oneHanded, 'One-handed')}
        {handHead(twoHanded, 'Two-handed')}
        <span>Properties</span>
        <span><Ico><ShieldHalf /></Ico>AC</span>
      </>
    )}
    {valueHead}
    {weighs && weightHead}
  </div>
);

/** Gear's head, the same twice. */
const gearHead = (weighs: boolean) => (
  <div className="pp-gear pp-gear-head">
    {[0, 1].map((at) => (
      <div className="pp-inv pp-inv-head" data-table="gear" data-weighs={weighs || undefined} key={at}>
        <span className="pp-inv-name">Item</span>
        {valueHead}
        {weighs && weightHead}
      </div>
    ))}
  </div>
);

/** Two things of Gear side by side: name and under it what else there is to say, value, weight; none: a row to write in. */
const gearBlock = (pair: Entry[], weighs: boolean, attacks: Attacks) => (
  <div className={pair.length ? 'pp-gear print-keep' : 'pp-gear pp-blank print-keep'}>
    {[0, 1].map((at) => {
      const entry = pair[at];
      const details = entry ? valuesOf(entry, attacks) : [];
      const text = entry ? textOf(entry) : null;
      const note = entry ? shortNote(entry) : '';
      const own = entry && about(note ? withoutNote(entry) : entry);
      return (
        <div className="pp-gear-item" key={at}>
          <div className="pp-inv" data-table="gear" data-weighs={weighs || undefined}>
            {entry ? nameOf(entry, false, smallPrint(details, note), (text || own) && (
              <div className="pp-inv-about">
                {text && <div className="pp-inv-text pp-md"><Markdown terms>{text}</Markdown></div>}
                {own}
              </div>
            )) : <span />}
            <span className="pp-inv-value">{entry && priceInBrief(costOf(entry))}</span>
            {weighs && <span className="pp-inv-weight">{entry && weightOf(entry.item)}</span>}
          </div>
        </div>
      );
    })}
  </div>
);

/** A note this long takes its thing out of Gear's two columns: a row there is never cut, so it moved on as a whole page. */
const isLong = ({ item }: Entry) => (item.notes?.length ?? 0) > 600;

/**
 * A thing of Gear with a very long note, over the whole width, in pieces of whole paragraphs that run on a next page.
 * shortcut: a single paragraph is never split; split by sentences if one ever fills more than a page.
 */
function longGear(entry: Entry, weighs: boolean, attacks: Attacks): ReactNode[] {
  const details = valuesOf(entry, attacks);
  const text = textOf(entry);
  const { notes = '' } = entry.item;
  return chunks(entry.linked ? notes : noSemicolons(notes), 900).map((chunk, i, all) => (
    <div className={i < all.length - 1 ? 'pp-gear-long print-keep' : 'pp-gear-long pp-inv-item print-keep'}>
      {i === 0 && <div className="pp-inv" data-table="gear" data-weighs={weighs || undefined}>{nameOf(entry)}<span className="pp-inv-value">{priceInBrief(costOf(entry))}</span>{weighs && <span className="pp-inv-weight">{weightOf(entry.item)}</span>}</div>}
      <div className="pp-gear-about">
        {i === 0 && (
          <>
            {details.length > 0 && <Parts parts={details} />}
            {text && <div className="pp-inv-text pp-md"><Markdown terms>{text}</Markdown></div>}
            {about({ ...entry, item: { ...entry.item, notes: '' } })}
          </>
        )}
        <div className="pp-muted pp-md"><Flow text={chunk} always /></div>
      </div>
    </div>
  ));
}

const tick = (label: string, word: string) => <span className="pp-one"><Circles count={1} label={label} /> {word}</span>;

/** A magic item's card: its rarity, kind and weight under the name, then the circles, the values, and its text in one column. */
const itemCard = (entry: Entry, weighs: boolean, attacks: Attacks) => (span: CardWidth) => {
  const text = textOf(entry);
  const ticks = [wearable(entry) && tick('equipped', 'Equipped'), attunes(entry) && tick('attuned', 'Attuned')].filter(Boolean);
  const values = [...detailsOf(entry, attacks), usedCircles(entry)].filter(Boolean);
  return (
    <PrintCard
      data-item-card
      span={span}
      name={<><PrintPicture src={carriedGlyph(entry.item, entry.linked)} />{itemDisplayName(entry.item.name)}<Count entry={entry} /></>}
      line={<Parts parts={[kindLine(entry), priceInBrief(costOf(entry)), weighs && weightOf(entry.item)]} />}
    >
      {ticks.length + values.length > 0 && (
        <div className="pp-card-facts">
          {ticks.length > 0 && <Parts parts={ticks} />}
          {values.length > 0 && <Parts parts={values} />}
        </div>
      )}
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
        <div className="pp-card-facts"><Parts parts={[tick('equipped', 'Equipped'), tick('attuned', 'Attuned')]} /></div>
        {[0, 1, 2].map((line) => <i key={line} className="pp-write-line" />)}
      </PrintCard>
    ))}
  </div>
);

/** The Treasure's rows, as the other tables': the thing and its value, empty ones to write in. */
export const treasureRow = (text?: string) => (
  <div className="pp-treasure pp-inv-item print-keep">
    <div className="pp-inv" data-table="treasure"><span className="pp-inv-name">{text}</span><span /></div>
  </div>
);
export const treasureHead = (title: ReactNode) => (
  <>
    {title}
    <div className="pp-inv pp-inv-head" data-table="treasure"><span className="pp-inv-name">Item</span>{valueHead}</div>
  </>
);
/** The ruled lines under what is printed, at least. */
const TREASURE_LINES = 6;

/** The legend of the weapons' symbols, as wide as the Attacks' so that its words stand as far apart. */
const marksUnder = (types: ReturnType<typeof legendOf>['types'], words: string[]) => <div className="pp-inv-legend"><Legend types={types} words={words} /></div>;

/** The Inventory of the sheet to fill in by hand (BlankSheet): every group empty, Gear down to the page's foot. */
export function BlankEquipment() {
  const head = (title: string) => <h3 className="pp-sub print-heading">{title}</h3>;
  const rows = (count: number, node: ReactNode) => Array.from({ length: count }, (_, i) => <Fragment key={i}>{node}</Fragment>);
  return (
    <>
      <h2 className="pp-h print-heading">Inventory</h2>
      <p className="pp-coins" data-write>
        {(['pp', 'gp', 'ep', 'sp', 'cp'] as const).map((coin) => (
          <span key={coin} className="pp-coin"><UnitCoin coin={coin} size={24} /><i className="pp-write-line" /></span>
        ))}
        <span className="pp-coin"><span aria-hidden="true"><Ico><Weight /></Ico></span><i className="pp-write-line" />lb</span>
        <span className="pp-one">{ATTUNED}Up to 3 attuned</span>
      </p>
      {head('Weapons and Armor')}
      {tableHead(true, false)}
      {rows(5, blankRow(true, false))}
      {head('Potions and Scrolls')}
      {tableHead(true, true)}
      {rows(2, blankRow(true, true))}
      {head('Magic Items')}
      {rows(2, blankCards)}
      {head('Gear')}
      {gearHead(true)}
      <div className="pp-lines"><div>{rows(30, gearBlock([], true, []))}</div></div>
    </>
  );
}

export function equipmentSection(
  character: Character,
  linked: ReadonlyArray<ItemSummary | null> | undefined,
  texts?: ReadonlyArray<string | null>,
  /** Room to write by hand. */
  write = true,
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
    <p className="pp-coins">
      {(write || data.currency) && (['pp', 'gp', 'ep', 'sp', 'cp'] as const).map((coin) => (
        <span key={coin} className="pp-coin"><UnitCoin coin={coin} size={24} /><span className="pp-muted pp-small">{amount(coin)}</span></span>
      ))}
      {load && <span className="pp-one"><span aria-hidden="true"><Ico><Weight /></Ico></span>{load}</span>}
      {toAttune && <span className="pp-one">{ATTUNED}Up to {fifthEditionAttunementMax(data, mods)} attuned</span>}
    </p>
  );
  const head = (title: string) => <h3 className="pp-sub print-heading">{title}</h3>;
  const page = (continued: boolean) => (
    <h2 className="pp-h print-heading">{continued ? <span>Inventory <span className="pp-muted pp-small">continued</span></span> : 'Inventory'}</h2>
  );
  // What stands over a page that goes on, with a group in rows the names of its columns too.
  const after = page(true);

  // Each group as rows; the cards of the magic items stand as one deck.
  type Row = { over: ReactNode; node: ReactNode } | { over: ReactNode; block: PrintBlock };
  const rows: Row[] = [];
  const kept = (nodes: ReactNode) => <div className="print-keep pp-flowroot">{nodes}</div>;
  const keyed = (nodes: ReactNode[]) => nodes.map((node, i) => <Fragment key={i}>{node}</Fragment>);
  const group = (title: string, items: ReactNode[], room: ReactNode[], { cols = null as ReactNode, foot = null as ReactNode, long = false } = {}) => {
    const over = cols ? <>{after}{cols}</> : after;
    // A group's empty rows are never all that goes to a next page: its last thing goes with them.
    const units = items.length > 0 && room.length > 0 ? [...items.slice(0, -1), keyed([items[items.length - 1], ...room])] : [...items, ...room];
    // What names its symbols never stands alone either.
    if (foot && units.length > 0) units[units.length - 1] = keyed([units[units.length - 1], foot]);
    // Its head is never left at a page's foot with less than two rows, or one that is high.
    const beside = long ? 1 : 2;
    rows.push({ over: after, node: kept(<>{head(title)}{cols}{keyed(units.slice(0, beside))}</>) });
    units.slice(beside).forEach((unit) => rows.push({ over, node: kept(unit) }));
  };
  const pairs = (own: Entry[]) => Array.from({ length: Math.ceil(own.length / 2) }, (_, i) => gearBlock(own.slice(2 * i, 2 * i + 2), weighs, attacks));
  const blanks = (count: number, node: ReactNode) => (write ? Array.from({ length: count }, () => node) : []);
  const { types, words } = legendOf(entries, attacks);
  const legend = types.length + words.length > 0 ? marksUnder(types, words) : null;
  // With no row of weapons (no room to write, only magic ones) the legend stands over their cards.
  const unlisted = !write && !entries.some((entry) => groupOf(entry) === 0);
  GROUPS.forEach((title, at) => {
    const own = entries.filter((entry) => groupOf(entry) === at);
    if (own.length === 0 && !write) return;
    if (title === 'Magic Items' && own.length > 0) {
      rows.push({ over: after, block: { head: <>{head(title)}{unlisted && legend}</>, again: after, cards: own.map((entry) => itemCard(entry, weighs, attacks)) } });
      // Two empty cards at least, four cards in all: with fewer than two written, two rows of them.
      // On a next page they stand under their head again, with what follows.
      if (write) rows.push({ over: <>{after}{head(title)}</>, node: kept(own.length < 2 ? keyed([blankCards, blankCards]) : blankCards) });
    } else if (title === 'Gear') {
      const long = own.filter(isLong).flatMap((entry) => longGear(entry, weighs, attacks));
      group(title, [...pairs(own.filter((entry) => !isLong(entry))), ...long], blanks(3, gearBlock([], weighs, attacks)), { cols: gearHead(weighs) });
    } else if (title === 'Magic Items') {
      group(title, [], blanks(2, blankCards), { long: true });
    } else {
      // Weapons and Armor has five rows at least, two of them empty.
      const empty = at === 0 ? Math.max(2, 5 - own.length) : 2;
      const uses = title === 'Potions and Scrolls';
      group(title, own.flatMap((entry) => itemRows(entry, weighs, attacks, uses)), blanks(empty, blankRow(weighs, uses)), { cols: tableHead(weighs, uses), foot: uses ? null : legend, long: !!own[0] && (textOf(own[0])?.length ?? 0) > LONG_TEXT });
    }
  });
  if (write) {
    // What the last page has left goes to more rows of Gear and to the Treasure's lines, which are never cut from their head.
    const own = treasure ? treasure.split(/\n+/).filter((part) => part.trim()) : [];
    rows.push({ over: after, block: { fill: gearBlock([], weighs, attacks), head: treasureHead(head('Treasure')), rows: own.map(treasureRow), line: treasureRow(), min: TREASURE_LINES } });
  } else if (treasure) {
    // One line stands centred as Appearance does, more stands in frames as the stories do.
    const parts = treasure.length <= 90 && !treasure.includes('\n') ? [<p className="pp-center">{treasure}</p>]
      : treasure.split(/\n{2,}/).map((part) => <div className="pp-box print-keep"><p className="pp-text">{part}</p></div>);
    parts.forEach((part, i) => rows.push({ over: after, node: i === 0 ? kept(<>{head('Treasure')}{part}</>) : part }));
  }
  if (rows.length === 0) rows.push({ over: after, node: <p className="pp-muted">None recorded</p> });

  // A short plain list is never cut: a page break would leave one row of it alone on the next page.
  const whole = !write && entries.length <= 8 && !entries.some(isLong) && (treasure?.length ?? 0) < 300 && rows.every((row) => 'node' in row);
  const top = <>{page(false)}{money}</>;
  const lead = rows[0]!;
  // Cards that open the list take its head along, so that it never stays behind at a page's foot.
  const opened = 'block' in lead && lead.block && typeof lead.block === 'object' && 'cards' in lead.block ? lead.block : null;
  const first = rows.slice(0, whole ? rows.length : 1);
  const blocks: PrintBlock[] = [
    opened ? { ...opened, head: <>{top}{opened.head}</> } : (
      <div key="equipment" className="print-keep pp-flowroot">
        {top}
        {first.map((row, i) => 'node' in row && <Fragment key={i}>{row.node}</Fragment>)}
      </div>
    ),
  ];
  const heads = new Map<PrintBlock, ReactNode>();
  rows.slice(opened ? 1 : first.length).forEach((row, i) => {
    const block = 'block' in row ? row.block : <Fragment key={`equipment-${i}`}>{row.node}</Fragment>;
    blocks.push(block);
    heads.set(block, row.over);
  });
  return { blocks, heads };
}
