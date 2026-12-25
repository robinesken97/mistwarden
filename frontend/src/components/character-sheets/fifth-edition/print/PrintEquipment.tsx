// Added for Mistwarden on 2026-12-26.
/**
 * The paper's Equipment: coins and attunement at its head, then the carried things in four groups of two columns each
 * (worn and held, potions and scrolls, gear, treasure), the treasure text under Treasure (styles/print.css).
 */

import { type ReactNode } from 'react';
import { FlameKindling } from 'lucide-react';
import { UnitCoin } from '@/components/ui/Price';
import { carriedGlyph, itemDisplayName } from '@/utils/libraryRowContent';
import { showsItemWeight } from '@/utils/encumbrance';
import { carryingCapacity, fifthEditionAttunementMax, sheetAbilityScore } from '@/utils/rules/fifthEdition';
import { carriedWeight, tableRulesOf } from '@/utils/rules/tableRules';
import { statTerms } from '@/utils/rules/effects';
import { standingModifiers } from '@/utils/printFeatures';
import { entryKind } from '@/utils/inventorySort';
import type { ItemSummary } from '@/types/items';
import type { Character } from '@/types';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems';
import { section, type Section } from './PrintPages';
import { canEquip } from '@/utils/libraryRows';
import { Circles, Ico, PrintPicture } from './PrintSymbol';
import { Flow } from './PrintFlow';

type Entry = { item: FifthEditionInventoryItem; linked: ItemSummary | null };

const GROUPS = ['Worn and held', 'Potions and scrolls', 'Gear', 'Treasure'] as const;
type Group = (typeof GROUPS)[number];

/** What is worn, held or attuned to changes at the table: ticked by hand, as Prepared is, never printed. */
const attunes = ({ item, linked }: Entry) => !!(item.attuned || item.requiresAttunement || linked?.requiresAttunement);
const wearable = ({ item, linked }: Entry) => !!item.equipped || canEquip(item, linked ?? undefined);

function groupOf(entry: Entry): Group {
  const kind = entryKind(entry);
  if (wearable(entry) || attunes(entry)) return 'Worn and held';
  if (kind === 'potion' || kind === 'scroll' || (!kind && /\b(potion|scroll)\b/i.test(entry.item.name))) return 'Potions and scrolls';
  return kind === 'trade' ? 'Treasure' : 'Gear';
}

const ATTUNED = <span aria-hidden="true"><Ico><FlameKindling /></Ico></span>;

/** A wand's charges to tick off, as a feature's uses: circles, a box to write in for many. */
function Charges({ max }: { max: number }) {
  return max > 10 ? <span className="pp-one"><i className="pp-write" />of {max}</span> : <Circles count={max} label="charges" />;
}

function Item({ entry, weighs }: { entry: Entry; weighs: boolean }) {
  const { item, linked } = entry;
  return (
    <div className="pp-item" data-weighs={weighs || undefined}>
      <span className="pp-item-qty"><span>{(item.quantity ?? 1) !== 1 && `x ${item.quantity}`}</span>{wearable(entry) && <Circles count={1} label="equipped" />}</span>
      <span>
        <PrintPicture src={carriedGlyph(item, linked)} />
        {itemDisplayName(item.name)}
        {attunes(entry) && <span className="pp-one pp-attune">{ATTUNED}<Circles count={1} label="attuned" /></span>}
        {!!item.charges?.max && <> <Charges max={item.charges.max} /></>}
        {item.notes && <div className="pp-muted pp-small"><Flow text={item.notes} /></div>}
      </span>
      {weighs && <span className="pp-item-weight">{item.weight != null ? `${item.weight} lb` : ''}</span>}
    </div>
  );
}

export function equipmentSection(character: Character, linked: ReadonlyArray<ItemSummary | null> | undefined): Section<ReactNode> {
  const data = character.data as FifthEditionCharacterData;
  const weighs = showsItemWeight(character.campaign);
  const entries = (data.inventory ?? []).flatMap((item, at): Entry[] => (item && item.name && item.quantity !== 0 ? [{ item, linked: linked?.[at] ?? null }] : []));
  const treasure = data.treasure?.trim();
  const mods = standingModifiers(data);
  const toAttune = entries.some(attunes);
  const strength = data.stats?.strength?.score;
  const larger = statTerms(['carry'], mods, data).reduce((n, t) => n + Math.max(0, t.amount), 0);
  const load = weighs && typeof strength === 'number'
    ? `${Number(carriedWeight(data.inventory, tableRulesOf(character.campaign?.rules), data.currency).toFixed(2))} / ${carryingCapacity(sheetAbilityScore(data, 'strength', strength), larger).carry} lb`
    : null;

  const money = (data.currency || toAttune) && (
    <p key="coins" className="print-keep pp-coins">
      {data.currency && (['pp', 'gp', 'ep', 'sp', 'cp'] as const).map((coin) => <span key={coin} className="pp-one"><UnitCoin coin={coin} size={24} />{data.currency![coin] ?? 0}</span>)}
      {toAttune && <span className="pp-one">{ATTUNED}Up to {fifthEditionAttunementMax(data, mods)} attuned</span>}
    </p>
  );
  const toWear = entries.some(wearable);
  const legend = (
    <p key="legend" className="pp-marks" aria-hidden="true">
      {toWear && <span><Circles count={1} label="equipped" />Equipped</span>}
      {toAttune && <span>{ATTUNED}<Circles count={1} label="attuned" />Attuned</span>}
    </p>
  );
  const groups = GROUPS.flatMap((name) => {
    const own = entries.filter((e) => groupOf(e) === name);
    const rows: ReactNode[] = [];
    for (let i = 0; i < own.length; i += 2) rows.push(<div key={`${name}-${i}`} className="pp-item-row print-keep">{own.slice(i, i + 2).map((entry, n) => <Item key={n} entry={entry} weighs={weighs} />)}</div>);
    // One line stands centred as Appearance does, more stands in frames as the stories do.
    if (name === 'Treasure' && treasure) {
      if (treasure.length <= 90 && !treasure.includes('\n')) rows.push(<p key="treasure" className="print-keep pp-center">{treasure}</p>);
      else treasure.split(/\n{2,}/).forEach((part, i) => rows.push(<div key={`treasure-${i}`} className="pp-box print-keep"><p className="pp-text">{part}</p></div>));
    }
    if (name === 'Worn and held' && own.length > 0) rows.push(legend);
    // A group's line never stands without its first row.
    return rows.map((row, i) => (i > 0 ? row : <div key={name} className="print-keep pp-flowroot"><h3 className="pp-sub print-heading">{name}</h3>{row}</div>));
  });
  const rows = entries.length > 0 || treasure ? [money, ...groups] : [<p key="none" className="pp-muted">None recorded</p>, money];
  // A short list is never cut: a page break would leave one row of it alone on the next page.
  const whole = entries.length <= 8 && (treasure?.length ?? 0) < 300;
  return section('equipment', load ? <span>Equipment <span className="pp-muted pp-small">{load}</span></span> : 'Equipment', rows, undefined, whole ? rows.length : undefined);
}
