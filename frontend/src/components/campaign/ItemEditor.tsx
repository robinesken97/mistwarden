// Added for Mistwarden on 2026-12-14.
// ============================================
// ItemForm: the Item Library's editor (approved mock itemedit, Robin 14.12.).
//
// One dialog whose groups follow the item's type: the type tiles first, the
// name, then Magic (Magical, Rarity, Bonus, attunement), Weapon (category,
// range, damage, hands, properties and range in feet), Armor (category, base
// AC, Strength, Stealth), Shield (AC bonus), Material, Value and weight,
// Description and Visibility. A group the type hides keeps its values, so the
// type can change back. The server writes the text fields older readers take
// (subtype, damage, properties, armorClass) from the structured ones
// (utils/rules/effects/itemFields.ts).
//
// Rhythm (three tiers, Robin 14.12.): a field's label to its control 12 px,
// fields 16 apart, sub-header groups set apart by a hairline with 12 px of ink
// on either side, rows in a group 12 above and below with a hairline between
// (SettingsGroup, SettingsRow group).
// ============================================

import { Fragment, useId, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { apiErrorMessage } from '@/utils/errors';
import { coinsOf, costFromCoins, type Coins } from '@/utils/itemCost';
import { itemSymbol } from '@/utils/libraryRowContent';
import { Button, Modal } from '@/components/ui';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { Hint } from '@/components/ui/Block';
import { CAP, GROUP_ROW, GroupRowLabel, OnOff, SettingsGroup, SettingsRow } from '@/components/ui/SettingsBlocks';
import { Seg } from '@/components/campaign/map/cardParts';
import { SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import TogglePill from '@/components/ui/TogglePill';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import { DieButton } from '@/components/ui/DieButton';
import { CoinIcon } from '@/components/ui/Price';
import type { DamageType } from '@/utils/rules/effects/model';
import {
  DAMAGE_DICE, EMPTY_STRUCTURE, MATERIALS_BY_KIND, WEAPON_PILLS, filledStructure, propertyName,
  type ArmorCategory, type ItemMaterial, type ItemStructure, type WeaponCategory, type WeaponHands, type WeaponPill, type WeaponRange,
} from '@/utils/rules/effects/itemFields';
import { ITEM_RARITIES, type ItemInput, type ItemSummary } from '@/types/items';
import { cn } from '@/utils/cn';

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The type tiles (mock 2): weapon, armor and wondrous first, three wide, then the rest four to a row. */
const TYPE_ORDER = ['weapon', 'armor', 'wondrous', 'shield', 'potion', 'scroll', 'ring', 'rod', 'staff', 'wand', 'gear', 'tool', 'mount', 'vehicle', 'trade'] as const;
/** The kinds a magic bonus is offered for: a weapon's to attack and damage, armor's and a shield's to AC, a wondrous item's shown (Robin 14.12.). */
const BONUS_KINDS = new Set(['weapon', 'armor', 'shield', 'wondrous']);
const BONUS_HINT: Record<string, string> = {
  weapon: 'Added to attack and damage rolls',
  armor: 'Added to AC',
  shield: 'Added to AC',
  wondrous: 'Shown on the item. Its rules or the sheet say what it adds to',
};
const PILL_WORDS: Record<WeaponPill, string> = {
  finesse: 'Finesse', light: 'Light', heavy: 'Heavy', reach: 'Reach', thrown: 'Thrown', ammunition: 'Ammunition', loading: 'Loading', special: 'Special',
};
const MATERIAL_ROWS: Record<ItemMaterial, [string, string]> = {
  none: ['Normal', 'No special effect'],
  silvered: ['Silvered', 'Overcomes resistance of some creatures to non-silvered weapons'],
  adamantine: ['Adamantine', 'Critical hits against you become normal hits'],
  mithral: ['Mithral', 'No Strength requirement, no stealth disadvantage'],
};
const DEX_LINE: Record<ArmorCategory, string> = {
  light: 'AC before Dexterity. Light armor adds the full Dex bonus',
  medium: 'AC before Dexterity. Medium armor adds at most +2 Dex',
  heavy: 'AC before Dexterity. Heavy armor adds no Dex bonus',
};

interface Draft {
  name: string;
  kind: string;
  magical: boolean;
  rarity: string;
  bonus: number | null;
  requiresAttunement: boolean;
  attunementNote: string;
  material: ItemMaterial;
  weaponCategory: WeaponCategory | null;
  weaponRange: WeaponRange | null;
  damageDice: string;
  damageType: DamageType;
  hands: WeaponHands | null;
  versatileDie: string;
  rangeNormal: string;
  rangeLong: string;
  properties: string[];
  armorCategory: ArmorCategory | null;
  baseAc: string;
  shieldAc: string;
  strengthReq: number | null;
  stealthDisadvantage: boolean;
  coins: Coins;
  weight: string;
  description: string;
  hidden: boolean;
}

const text = (n: number | null) => (n === null ? '' : String(n));

/** The draft of an item, or of a new one; its structure read from its text where the backfill has not filled it (itemFields.ts filledStructure). */
export function draftOf(item: ItemSummary | null, description: string): Draft {
  const s: ItemStructure = item ? filledStructure(item, item) : EMPTY_STRUCTURE;
  return {
    name: item?.name ?? '',
    kind: item?.kind ?? 'gear',
    magical: (item?.rarity ?? null) !== null,
    rarity: item?.rarity ?? 'uncommon',
    bonus: item?.bonus ?? null,
    requiresAttunement: item?.requiresAttunement ?? false,
    attunementNote: item?.attunementNote ?? '',
    material: s.material,
    weaponCategory: s.weaponCategory,
    weaponRange: s.weaponRange,
    damageDice: s.damageDice ?? '',
    damageType: s.damageType ?? 'slashing',
    hands: s.hands,
    versatileDie: s.versatileDie ?? '',
    rangeNormal: text(s.rangeNormal),
    rangeLong: text(s.rangeLong),
    properties: item?.properties ?? [],
    armorCategory: s.armorCategory,
    baseAc: text(s.baseAc),
    shieldAc: text(s.shieldAc),
    strengthReq: item?.strengthReq ?? null,
    stealthDisadvantage: item?.stealthDisadvantage ?? false,
    coins: coinsOf(item?.costCp ?? null),
    weight: item?.weightLb === null || item?.weightLb === undefined ? '' : String(item.weightLb),
    description,
    hidden: item?.hidden ?? false,
  };
}

const whole = (s: string): number | null | 'invalid' => (s.trim() === '' ? null : /^\d+$/.test(s.trim()) ? Number(s.trim()) : 'invalid');

/** The draft as the server takes it, or what is wrong with it. */
export function draftInput(d: Draft): ItemInput | string {
  const costCp = costFromCoins(d.coins);
  if (costCp === 'invalid') return 'Value is whole gold, silver and copper pieces.';
  const weight = d.weight.trim();
  const weightLb = weight === '' ? null : Number(weight);
  if (weightLb !== null && !(weightLb >= 0)) return 'Weight is a number of pounds.';
  const dice = d.damageDice.trim().toLowerCase();
  if (dice && !DAMAGE_DICE.test(dice)) return 'Damage is dice, as 1d8, or a number.';
  const versatileDie = d.versatileDie.trim().toLowerCase();
  if (versatileDie && !DAMAGE_DICE.test(versatileDie)) return 'The two-handed die is dice, as 1d10.';
  const rangeNormal = whole(d.rangeNormal);
  const rangeLong = whole(d.rangeLong);
  if (rangeNormal === 'invalid' || rangeLong === 'invalid') return 'A range is a whole number of feet.';
  const baseAc = whole(d.baseAc);
  if (baseAc === 'invalid') return 'Base AC is a whole number.';
  const shieldAc = whole(d.shieldAc.replace(/^\+/, ''));
  if (shieldAc === 'invalid') return 'The AC bonus is a whole number.';
  const ranged = d.properties.some((p) => ['thrown', 'ammunition'].includes(propertyName(p)));
  return {
    name: d.name.trim(),
    kind: d.kind,
    // Magical off: a mundane item, with no rarity, bonus or attunement.
    rarity: d.magical ? d.rarity : null,
    bonus: d.magical && d.bonus ? d.bonus : null,
    requiresAttunement: d.magical && d.requiresAttunement,
    attunementNote: d.magical && d.requiresAttunement && d.attunementNote.trim() !== '' ? d.attunementNote.trim() : null,
    material: d.material,
    weaponCategory: d.weaponCategory,
    weaponRange: d.weaponRange,
    damageDice: dice || null,
    damageType: dice ? d.damageType : null,
    hands: d.hands,
    versatileDie: versatileDie || null,
    // The range belongs to Thrown or Ammunition; without either it is kept for when one comes back on.
    rangeNormal: ranged || rangeNormal !== null ? rangeNormal : null,
    rangeLong: ranged || rangeLong !== null ? rangeLong : null,
    properties: d.properties,
    armorCategory: d.armorCategory,
    baseAc,
    shieldAc,
    strengthReq: d.strengthReq,
    stealthDisadvantage: d.stealthDisadvantage,
    costCp,
    weightLb,
    description: d.description,
    hidden: d.hidden,
  };
}

/** A field's label over its control (Type, Name): 14/20 muted on its cap band, 12 px of ink above the control. */
function FieldLabel({ htmlFor, id, children }: { htmlFor?: string; id?: string; children: ReactNode }) {
  const Tag = htmlFor ? 'label' : 'div';
  return <Tag id={id} htmlFor={htmlFor} className="flex h-2.5 items-center text-sm text-ink-muted"><span className={CAP}>{children}</span></Tag>;
}

/** Each library symbol's ink box in its 512 frame (x, y, w, h): the tile centres the ink, not the frame (mock itemedit 2, icons by ink). */
const ICON_INK: Record<(typeof TYPE_ORDER)[number], readonly [number, number, number, number]> = {
  weapon: [21, 23, 471, 471], armor: [20, 67, 473, 403], wondrous: [19, 88, 472, 327], shield: [49, 20, 417, 472], potion: [19, 22, 466, 465],
  scroll: [31, 18, 459, 474], ring: [46, 123, 421, 266], rod: [17, 21, 471, 474], staff: [18, 20, 473, 473], wand: [19, 22, 473, 470],
  gear: [63, 18, 384, 475], tool: [33, 57, 446, 432], mount: [24, 20, 459, 473], vehicle: [24, 118, 465, 368], trade: [20, 95, 472, 322],
};

/** A library symbol as a 24 px mask in the text colour, its ink centred and filling 96 % of the box (rem, so it grows with the 1920 px root size). */
function symbolMask(kind: (typeof TYPE_ORDER)[number]): React.CSSProperties {
  const src = `url("${itemSymbol(kind, null).src}")`;
  const [x, y, w, h] = ICON_INK[kind];
  const side = Math.max(w, h) * 1.04;
  const rem = (units: number) => `${((units * 24) / side / 16).toFixed(4)}rem`;
  const size = `${rem(512)} ${rem(512)}`;
  const position = `${rem(-(x + w / 2 - side / 2))} ${rem(-(y + h / 2 - side / 2))}`;
  return { maskImage: src, WebkitMaskImage: src, maskSize: size, WebkitMaskSize: size, maskPosition: position, WebkitMaskPosition: position, maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat' };
}

/**
 * The type tiles (mock 2): a filled track, twelve columns so rows of three and of four both end flush, each tile its
 * library symbol (assets/library-icons, coloured by a mask) over its name; the chosen one a step lighter, its symbol in the accent.
 */
function TypeTiles({ value, onChange, labelledBy, describedBy }: { value: string; onChange: (kind: string) => void; labelledBy: string; describedBy: string }) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const at = TYPE_ORDER.indexOf(value as (typeof TYPE_ORDER)[number]);
    const next = (Math.max(at, 0) + step + TYPE_ORDER.length) % TYPE_ORDER.length;
    onChange(TYPE_ORDER[next]);
    (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} aria-describedby={describedBy} onKeyDown={onKeyDown} className={cn('grid grid-cols-12', SEGMENT_TRACK)}>
      {TYPE_ORDER.map((kind, i) => {
        const on = kind === value;
        return (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on || (!TYPE_ORDER.includes(value as (typeof TYPE_ORDER)[number]) && i === 0) ? 0 : -1}
            onClick={() => onChange(kind)}
            className={cn(
              'flex h-16 min-w-0 flex-col items-center justify-center gap-2 rounded-lg text-base font-medium whitespace-nowrap transition-colors',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand',
              i < 3 ? 'col-span-4' : 'col-span-3',
              on ? 'bg-fill-on text-ink' : 'text-ink-secondary hover:text-ink',
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className={cn('size-6 shrink-0', on && 'text-brand-ink')} style={symbolMask(kind)}><rect width="24" height="24" fill="currentColor" /></svg>
            <span className={CAP}>{capital(kind)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A small filled box for a number or dice (mock `.num`): 44 px high, the value centred. */
const BOX = 'input-field-number h-11! min-h-11 rounded-xl! border-transparent! px-0! text-center text-base lining-nums';

/** A die tile, the dice box and what follows (mock 9, 10): the die shows the dice's kind; it does not roll here. */
function DiceRow({ value, onChange, label, children }: { value: string; onChange: (v: string) => void; label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <DieButton expression={DAMAGE_DICE.test(value) && value.includes('d') ? value : '1d6'} disabled tabIndex={-1} aria-hidden="true" className="disabled:cursor-default" />
      <Input value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} maxLength={5} className={cn(BOX, 'w-14!')} />
      {children}
    </div>
  );
}

/** A unit after a box, muted 14 (mock `.u`). */
const Unit = ({ children }: { children: ReactNode }) => <span className={cn('whitespace-nowrap text-sm text-ink-muted', CAP)}>{children}</span>;

export interface ItemFormProps {
  /** Null for a new item of the campaign's own. */
  item: ItemSummary | null;
  /** A new item's starting values (the dev harness's filled-in New item). */
  from?: ItemSummary;
  /** The item's description, read in full before the form opens. */
  description: string;
  /** Where the item comes from: a server item is saved as the campaign's own version of it. */
  origin: 'server' | 'changed' | 'campaign';
  /** Weight only where the campaign tracks encumbrance (mock 14); a hidden weight is kept. */
  showWeight: boolean;
  onSave: (input: ItemInput) => Promise<void>;
  onClose: () => void;
}

export function ItemForm({ item, from, description, origin, showWeight, onSave, onClose }: ItemFormProps) {
  const [draft, setDraft] = useState(() => draftOf(item ?? from ?? null, description));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const id = useId();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setCoin = (coin: keyof Coins, value: string) => setDraft((d) => ({ ...d, coins: { ...d.coins, [coin]: value } }));
  const hasPill = (pill: WeaponPill) => draft.properties.some((p) => propertyName(p) === pill);
  const togglePill = (pill: WeaponPill) => setDraft((d) => ({
    ...d,
    properties: d.properties.some((p) => propertyName(p) === pill) ? d.properties.filter((p) => propertyName(p) !== pill) : [...d.properties, PILL_WORDS[pill]],
  }));
  const chooseMaterial = (material: ItemMaterial) => setDraft((d) => ({
    ...d,
    material,
    // Mithral armor asks no Strength and gives no Stealth disadvantage (mock 20).
    ...(material === 'mithral' && { strengthReq: null, stealthDisadvantage: false }),
  }));
  // A weapon picked for the first time starts as the rules read one with nothing set: simple, melee, one hand.
  const chooseKind = (next: string) => setDraft((d) => ({
    ...d,
    kind: next,
    ...(next === 'weapon' && { weaponCategory: d.weaponCategory ?? 'simple', weaponRange: d.weaponRange ?? 'melee', hands: d.hands ?? 'one' }),
  }));
  const kind = draft.kind;
  const materials = MATERIALS_BY_KIND[kind];
  const mithral = kind === 'armor' && draft.material === 'mithral';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = draftInput(draft);
    if (typeof input === 'string') { setError(input); return; }
    setSaving(true);
    setError(null);
    try {
      await onSave(input);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not save the item. Try again.');
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled={saving}
      title={item ? `Edit ${item.name}` : 'New item'}
      panelClassName="p-u16 border-ink/10 bg-surface sm:max-w-[438px]"
      footer={<>
        {/* Two equal buttons at every width (mock 15). */}
        <Button type="button" variant="soft" className="sm:grow! sm:basis-0!" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" variant="soft-accent" className="sm:grow! sm:basis-0!" form={`${id}-form`} loading={saving} disabled={draft.name.trim() === ''}>Save</Button>
      </>}
    >
      {/* The last row's grey line gives back its 4 px of air, so the footer's 16 px (Modal) sits 12 + 12 under its ink. */}
      <form id={`${id}-form`} onSubmit={(e) => void submit(e)} className="-mb-1 flex flex-col" data-item-form="">
        {origin !== 'campaign' && (
          <p className="mb-4 text-sm text-ink-secondary">
            {origin === 'server'
              ? 'Saving keeps a version of this server item for this campaign. The server’s item stays as it is.'
              : 'This campaign’s own version of a server item. Reset, under the item in the list, brings the server’s back.'}
          </p>
        )}

        <div className="flex flex-col gap-3">
          <FieldLabel id={`${id}-type`}>Type</FieldLabel>
          <TypeTiles value={kind} onChange={chooseKind} labelledBy={`${id}-type`} describedBy={`${id}-type-hint`} />
          <Hint id={`${id}-type-hint`}>What the item is. The groups below follow it. Trade means goods for sale, like grain or silk</Hint>
        </div>

        <div className="mt-4 flex flex-col gap-3">
          <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
          <Input id={`${id}-name`} value={draft.name} onChange={(e) => set('name', e.target.value)} maxLength={100} autoFocus required className="h-11! rounded-xl! border-transparent! px-3! text-base" />
        </div>

        <SettingsGroup title="Magic">
          <SettingsRow group label="Magical" hint="Magic items have a rarity. Magic weapons overcome nonmagical resistance" hintId={`${id}-magical`}>
            <OnOff label="Magical" checked={draft.magical} onChange={(v) => set('magical', v)} describedBy={`${id}-magical`} />
          </SettingsRow>
          {draft.magical && (<>
            <SettingsRow group label="Rarity" hint="How rare it is. Shown in the library" hintId={`${id}-rarity`}>
              <Select aria-label="Rarity" aria-describedby={`${id}-rarity`} value={draft.rarity} onChange={(e) => set('rarity', e.target.value)} className="-my-2.5 -mr-2 min-h-11! w-auto text-base">
                {ITEM_RARITIES.map((r) => <option key={r} value={r}>{capital(r)}</option>)}
              </Select>
            </SettingsRow>
            {BONUS_KINDS.has(kind) && (
              <SettingsRow group stacked label="Bonus" hint={BONUS_HINT[kind]}>
                <div>
                  <Seg label="Bonus" caption={null} size="field" value={draft.bonus ?? 0} onChange={(v) => set('bonus', v || null)}
                    options={[{ value: 0, label: 'Base' }, { value: 1, label: '+1' }, { value: 2, label: '+2' }, { value: 3, label: '+3' }]} />
                </div>
              </SettingsRow>
            )}
            <SettingsRow group label="Requires attunement" hint="A character can attune to three items at once" hintId={`${id}-attune`}>
              <OnOff label="Requires attunement" checked={draft.requiresAttunement} onChange={(v) => set('requiresAttunement', v)} describedBy={`${id}-attune`} />
            </SettingsRow>
            {draft.requiresAttunement && (
              <SettingsRow group stacked label="Attunement note" hint="Who may attune, as “by a cleric”" hintId={`${id}-note`}>
                <Input value={draft.attunementNote} onChange={(e) => set('attunementNote', e.target.value)} maxLength={300} placeholder="Anyone may attune"
                  aria-label="Attunement note" aria-describedby={`${id}-note`} className="h-11! rounded-xl! border-transparent! px-3! text-base" />
              </SettingsRow>
            )}
          </>)}
        </SettingsGroup>

        {kind === 'weapon' && (
          <SettingsGroup title="Weapon">
            <SettingsRow group stacked label="Category" hint="Decides which classes are proficient">
              <div><Seg label="Category" caption={null} size="field" value={draft.weaponCategory} onChange={(v) => v && set('weaponCategory', v)}
                options={[{ value: 'simple', label: 'Simple' }, { value: 'martial', label: 'Martial' }]} /></div>
            </SettingsRow>
            <SettingsRow group stacked label="Range" hint="Melee attacks use Strength, ranged use Dexterity">
              <div><Seg label="Range" caption={null} size="field" value={draft.weaponRange} onChange={(v) => v && set('weaponRange', v)}
                options={[{ value: 'melee', label: 'Melee' }, { value: 'ranged', label: 'Ranged' }]} /></div>
            </SettingsRow>
            <SettingsRow group stacked label="Damage" hint="Rolled on a hit. The type decides who resists it">
              <DiceRow value={draft.damageDice} onChange={(v) => set('damageDice', v)} label="Damage dice">
                <DamageTypeSelect aria-label="Damage type" value={draft.damageType} onChange={(t) => set('damageType', t)} className="-ml-3 min-h-11! w-auto text-base" />
              </DiceRow>
            </SettingsRow>
            <SettingsRow group stacked label="Hands" hint="Two hands fill both hand slots">
              <div><Seg label="Hands" caption={null} size="field" value={draft.hands} onChange={(v) => v && set('hands', v)}
                options={[{ value: 'one', label: 'One hand' }, { value: 'two', label: 'Two hands' }, { value: 'versatile', label: 'Versatile' }]} /></div>
              {draft.hands === 'versatile' && (
                <DiceRow value={draft.versatileDie} onChange={(v) => set('versatileDie', v)} label="Die in two hands"><Unit>when used in two hands</Unit></DiceRow>
              )}
            </SettingsRow>
            <SettingsRow group stacked label="Properties" hint="What the weapon can do">
              <div className="flex flex-wrap gap-2">
                {WEAPON_PILLS.map((pill) => (
                  <TogglePill key={pill} on={hasPill(pill)} onToggle={() => togglePill(pill)} className="h-11! px-4! text-base!">{PILL_WORDS[pill]}</TogglePill>
                ))}
              </div>
              {(hasPill('thrown') || hasPill('ammunition')) && (
                <div className="flex items-center gap-2">
                  <Input type="number" inputMode="numeric" min={0} value={draft.rangeNormal} onChange={(e) => set('rangeNormal', e.target.value)} aria-label="Normal range in feet" className={cn(BOX, 'w-14!')} />
                  <Unit>ft normal</Unit>
                  <Input type="number" inputMode="numeric" min={0} value={draft.rangeLong} onChange={(e) => set('rangeLong', e.target.value)} aria-label="Long range in feet" className={cn(BOX, 'ml-2 w-14!')} />
                  <Unit>ft long</Unit>
                </div>
              )}
              <Hint className="mt-2! -mb-1!">
                Finesse: Str or Dex. Light: fits two-weapon fighting. Heavy: Small creatures have disadvantage. Reach: 5 ft farther. Thrown: can be thrown, has a range.
                Ammunition: needs ammo, has a range. Loading: one shot per action. Special: see the description
              </Hint>
            </SettingsRow>
          </SettingsGroup>
        )}

        {kind === 'armor' && (
          <SettingsGroup title="Armor">
            <SettingsRow group stacked label="Category" hint="Decides how much Dexterity adds to AC">
              <div><Seg label="Armor category" caption={null} size="field" value={draft.armorCategory} onChange={(v) => v && set('armorCategory', v)}
                options={[{ value: 'light', label: 'Light' }, { value: 'medium', label: 'Medium' }, { value: 'heavy', label: 'Heavy' }]} /></div>
            </SettingsRow>
            <SettingsRow group label="Base AC" hint={draft.armorCategory ? DEX_LINE[draft.armorCategory] : 'AC before Dexterity. Pick a category for the Dex bonus'} hintId={`${id}-ac`}>
              <Input type="number" inputMode="numeric" min={0} max={30} value={draft.baseAc} onChange={(e) => set('baseAc', e.target.value)} aria-label="Base AC" aria-describedby={`${id}-ac`} className={cn(BOX, 'w-11!')} />
            </SettingsRow>
            <SettingsRow group label="Strength requirement" hint={mithral ? 'Mithral armor has none' : 'Below it, speed drops by 10 ft'} hintId={`${id}-str`}>
              <Select aria-label="Strength requirement" aria-describedby={`${id}-str`} value={String(draft.strengthReq ?? '')} disabled={mithral}
                onChange={(e) => set('strengthReq', e.target.value ? Number(e.target.value) : null)} className="-my-2.5 -mr-2 min-h-11! w-auto text-base">
                <option value="">None</option>
                {[...new Set([13, 15, ...(draft.strengthReq ? [draft.strengthReq] : [])])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>Strength {n}</option>)}
              </Select>
            </SettingsRow>
            <SettingsRow group label="Stealth disadvantage" hint={mithral ? 'Mithral armor gives none' : 'Disadvantage on Dexterity (Stealth) checks'} hintId={`${id}-stealth`}>
              <OnOff label="Stealth disadvantage" checked={draft.stealthDisadvantage} onChange={(v) => set('stealthDisadvantage', v)} disabled={mithral} describedBy={`${id}-stealth`} />
            </SettingsRow>
          </SettingsGroup>
        )}

        {kind === 'shield' && (
          <SettingsGroup title="Shield">
            <SettingsRow group label="AC bonus" hint="Added to AC while carried in a hand" hintId={`${id}-shield`}>
              <Input inputMode="numeric" value={draft.shieldAc === '' ? '' : `+${draft.shieldAc.replace(/^\+/, '')}`} onChange={(e) => set('shieldAc', e.target.value.replace(/^\+/, ''))}
                maxLength={3} aria-label="AC bonus" aria-describedby={`${id}-shield`} className={cn(BOX, 'w-11!')} />
            </SettingsRow>
          </SettingsGroup>
        )}

        {materials && (
          <SettingsGroup title="Material">
            <div role="radiogroup" aria-label="Material" className="flex flex-col">
              {materials.map((m) => {
                const on = draft.material === m;
                const [label, hint] = MATERIAL_ROWS[m];
                return (
                  // A row per choice (mock 12): a real radio, hidden, so the arrows and a screen reader work as on any radio group; the row is its label.
                  <Fragment key={m}>
                    <input type="radio" id={`${id}-material-${m}`} name={`${id}-material`} value={m} checked={on} onChange={() => chooseMaterial(m)} className="peer sr-only" />
                    <label htmlFor={`${id}-material-${m}`}
                      className={cn(GROUP_ROW, 'grid cursor-pointer grid-cols-[minmax(0,1fr)_1.25rem] items-center gap-x-3 first-of-type:border-t-0 peer-focus-visible:outline-2 peer-focus-visible:outline-brand')}>
                      <GroupRowLabel label={label} hint={hint} />
                      {on ? <Check className="size-5 text-brand-ink" aria-hidden="true" /> : <span className="size-5" aria-hidden="true" />}
                    </label>
                  </Fragment>
                );
              })}
            </div>
          </SettingsGroup>
        )}

        <SettingsGroup title={showWeight ? 'Value and weight' : 'Value'}>
          <SettingsRow group stacked label="Value" hint="What it costs in a shop">
            <div className="grid grid-cols-[1.5fr_1fr_1fr] gap-3">
              {(['gp', 'sp', 'cp'] as const).map((coin) => (
                <label key={coin} className="flex h-11 min-w-0 items-center gap-1 rounded-xl bg-fill px-2.5 focus-within:ring-2 focus-within:ring-brand">
                  <CoinIcon coin={coin} />
                  <input type="number" inputMode="numeric" min={0} step={1} value={draft.coins[coin]} onChange={(e) => setCoin(coin, e.target.value)} aria-label={`Value, ${coin}`} placeholder="0"
                    className="input-field-number min-w-0 flex-1 bg-transparent px-1 text-base text-ink lining-nums outline-none" />
                  <Unit>{coin}</Unit>
                </label>
              ))}
            </div>
          </SettingsRow>
          {showWeight && (
            <SettingsRow group label="Weight" hint="In pounds. Shown because this campaign tracks encumbrance" hintId={`${id}-weight`}>
              <span className="flex items-center gap-2">
                <Input type="number" inputMode="decimal" min={0} step="any" value={draft.weight} onChange={(e) => set('weight', e.target.value)} aria-label="Weight in pounds" aria-describedby={`${id}-weight`} className={cn(BOX, 'w-11!')} />
                <span className={cn('text-base', CAP)}>lb</span>
              </span>
            </SettingsRow>
          )}
        </SettingsGroup>

        <SettingsGroup title="Description">
          <div className="py-3">
            <Textarea aria-label="Description" value={draft.description} onChange={(e) => set('description', e.target.value)} rows={3} className="block min-h-24 rounded-xl! border-transparent! px-4! py-3! text-base leading-6" />
          </div>
        </SettingsGroup>

        <SettingsGroup title="Visibility">
          <SettingsRow group label="Hidden from players" hint="Players see it once a character of theirs holds it" hintId={`${id}-hidden`}>
            <OnOff label="Hidden from players" checked={draft.hidden} onChange={(v) => set('hidden', v)} describedBy={`${id}-hidden`} />
          </SettingsRow>
        </SettingsGroup>

        {error && <p role="alert" className="mt-3 text-sm text-danger-ink">{error}</p>}
      </form>
    </Modal>
  );
}
