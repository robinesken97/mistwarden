// Added for Mistwarden on 2026-12-14.
// ============================================
// ItemForm: the Item Library's editor (sketch bibliothek 9-editors).
//
// One window whose groups follow the item's type: Basics (name, item type,
// Magical and its fields), Weapon, Armor or Shield, Value and weight,
// Description, Players. A group the type hides keeps its values, so the type
// can change back. The server writes the text fields older readers take
// (subtype, damage, properties, armorClass) from the structured ones
// (utils/rules/effects/itemFields.ts).
// ============================================

import { Fragment, useId, useState, type ReactNode } from 'react';
import { dieOption } from '@/components/ui/DieButton';
import { weaponSymbol } from '@/components/ui/TermParts';
import { Package, Ruler, Shield, Weight } from 'lucide-react';
import { WeaponFact } from '@/components/ui/TermParts';
import { CoinIcon } from '@/components/ui/Price';
import { apiErrorMessage } from '@/utils/errors';
import { coinsOf, costFromCoins, type Coins } from '@/utils/itemCost';
import ItemKindIcon, { type ItemKindSymbol } from '@/components/ui/ItemKindIcon';
import { Select } from '@/components/ui/Input';
import { Block, Hint } from '@/components/ui/Block';
import { SCENE_SEG } from '@/components/ui/SettingsBlocks';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import AbilityIcon from '@/components/ui/AbilityIcon';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import { EditorField, EditorHead, EditorSwitch, EditorWindow } from './EditorWindow';
import { AREA_BOX, FIELD_BOX, NUMBER_BOX, SELECT_BOX } from './npcEditor/shared';
import type { DamageType, Effect } from '@/utils/rules/effects/model';
import { withItemName } from '@/utils/itemEffects';
import {
  DAMAGE_DICE, EMPTY_STRUCTURE, MATERIALS_BY_KIND, WEAPON_PILLS, filledStructure, propertyName,
  type ArmorCategory, type ItemMaterial, type ItemStructure, type WeaponCategory, type WeaponHands, type WeaponPill, type WeaponRange,
} from '@/utils/rules/effects/itemFields';
import { ITEM_RARITIES, type ItemInput, type ItemSummary } from '@/types/items';
import { useAutofocusMark } from '@/hooks/useFocusTrap';
import { cn } from '@/utils/cn';

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The item types, in the menu's order. */
const TYPE_ORDER = ['weapon', 'armor', 'wondrous', 'shield', 'potion', 'scroll', 'ring', 'rod', 'staff', 'wand', 'gear', 'tool', 'mount', 'vehicle', 'trade'] as const;
/** The kinds a magic bonus is offered for: a weapon's to attack and damage, armor's and a shield's to AC, a wondrous item's shown (Robin 14.12.). */
const BONUS_KINDS = new Set(['weapon', 'armor', 'shield', 'wondrous']);
const PILL_WORDS: Record<WeaponPill, string> = {
  finesse: 'Finesse', light: 'Light', heavy: 'Heavy', reach: 'Reach', thrown: 'Thrown', ammunition: 'Ammunition', loading: 'Loading', special: 'Special',
};
/** A material's name and, for one that does something, what it does. */
const MATERIAL_WORDS: Record<ItemMaterial, [string, string?]> = {
  none: ['Normal'],
  silvered: ['Silvered', 'Overcomes resistance of some creatures to non-silvered weapons.'],
  adamantine: ['Adamantine', 'Critical hits against you become normal hits.'],
  mithral: ['Mithral', 'No Strength requirement, no stealth disadvantage.'],
};
const PILL_HELP: Record<WeaponPill, string> = {
  finesse: 'Strength or Dexterity.', light: 'Fits two-weapon fighting.', heavy: 'Small creatures have disadvantage.', reach: '5 ft farther.',
  thrown: 'Can be thrown, has a range.', ammunition: 'Needs ammunition, has a range.', loading: 'One shot per action.', special: 'See the description.',
};

/** Dice as the two boxes show them: "2d6" is 2 and d6, a flat number ("1") has no die. */
export function splitDice(dice: string): [count: string, die: string] {
  const m = /^(\d*)(d\d+)$/.exec(dice.trim().toLowerCase());
  return m ? [m[1], m[2]] : [dice, ''];
}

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
  effects: readonly Effect[];
  /** The name the item opened with: effects that go by it follow a new one. */
  opened: string;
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
    effects: item?.effects ?? [],
    opened: item?.name ?? '',
  };
}

/** Dice as typed: a die without a number is one of them ("d8" is "1d8"). */
const diceOf = (s: string) => s.trim().toLowerCase().replace(/^d/, '1d');

const whole = (s: string): number | null | 'invalid' => (s.trim() === '' ? null : /^\d+$/.test(s.trim()) ? Number(s.trim()) : 'invalid');

/** The draft as the server takes it, or what is wrong with it. */
export function draftInput(d: Draft): ItemInput | string {
  const costCp = costFromCoins(d.coins);
  if (costCp === 'invalid') return 'Value is whole gold, silver and copper pieces.';
  const weight = d.weight.trim();
  const weightLb = weight === '' ? null : Number(weight);
  if (weightLb !== null && !(weightLb >= 0)) return 'Weight is a number of pounds.';
  const dice = diceOf(d.damageDice);
  if (dice && !DAMAGE_DICE.test(dice)) return 'Damage is dice, as 1d8, or a number.';
  const versatileDie = diceOf(d.versatileDie);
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
    effects: withItemName(d.effects, d.opened, d.name.trim()),
  };
}

/** The count, the die and, for the damage, its type. `of` tells a screen reader which dice these are. */
export function DiceFields({ value, onChange, of = '', type }: {
  value: string; onChange: (dice: string) => void; of?: string; type?: ReactNode;
}) {
  const [count, die] = splitDice(value);
  const countId = useId();
  return (
    // The die is never narrower than its "d12": on a phone the letters broke under each other.
    <div className="field-row grid grid-cols-[1fr_minmax(max-content,1.2fr)_2.4fr] items-start gap-x-2">
      <EditorField label="Dice" htmlFor={countId}>
        <input id={countId} aria-label={`Dice${of}`} inputMode="numeric" maxLength={2} value={count} onChange={(e) => onChange(`${e.target.value.replace(/\D/g, '')}${die}`)} className={cn(NUMBER_BOX, 'w-full!')} />
      </EditorField>
      <EditorField label="Die">
        {/* A die chosen with no number yet is one of them. */}
        <Select optionIcon={dieOption} aria-label={`Die${of}`} value={die} onChange={(e) => onChange(e.target.value ? `${count || '1'}${e.target.value}` : count)} className={SELECT_BOX}>
          <option value="">None</option>
          {['d4', 'd6', 'd8', 'd10', 'd12'].map((d) => <option key={d} value={d}>{d}</option>)}
        </Select>
      </EditorField>
      {type}
    </div>
  );
}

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
  /** The second line of a new item's window: where it goes. */
  campaignName?: string;
  /** A group of its own at the end of the form (an item's effects), over the form's own draft. */
  extra?: (form: { name: string; effects: readonly Effect[]; setEffects: (effects: Effect[]) => void }) => ReactNode;
  onSave: (input: ItemInput) => Promise<void>;
  onClose: () => void;
}

export function ItemForm({ item, from, description, origin, showWeight, campaignName, extra, onSave, onClose }: ItemFormProps) {
  const [draft, setDraft] = useState(() => draftOf(item ?? from ?? null, description));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nameFocus = useAutofocusMark();
  const id = useId();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setCoin = (coin: keyof Coins, value: string) => setDraft((d) => ({ ...d, coins: { ...d.coins, [coin]: value } }));
  const hasPill = (pill: WeaponPill) => draft.properties.some((p) => propertyName(p) === pill);
  // Properties the menu does not offer ("Versatile (1d8)") and a picked one's own wording ("Thrown (range 20/60)") stay as they are.
  const pickPills = (picked: WeaponPill[]) => setDraft((d) => ({
    ...d,
    properties: [
      ...d.properties.filter((p) => !(WEAPON_PILLS as readonly string[]).includes(propertyName(p)) || picked.includes(propertyName(p) as WeaponPill)),
      ...picked.filter((pill) => !d.properties.some((p) => propertyName(p) === pill)).map((pill) => PILL_WORDS[pill]),
    ],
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
  const materialHint = MATERIAL_WORDS[draft.material][1];
  const material = materials && (
    <ChoiceSegments label="Material" value={draft.material} onChange={chooseMaterial} className={SCENE_SEG}
      options={materials.map((m) => [m, MATERIAL_WORDS[m][0]] as [ItemMaterial, string])} describedBy={materialHint ? `${id}-material` : undefined} />
  );
  const materialField = material && (materialHint ? <Block>{material}<Hint id={`${id}-material`}>{materialHint}</Hint></Block> : material);
  // `name` is what a screen reader hears where the label alone says too little ("gp").
  const coinBox = (key: string, label: string, name: string, value: string, onChange: (v: string) => void, icon?: ReactNode, mode: 'numeric' | 'decimal' = 'numeric') => (
    <EditorField key={key} label={label} icon={icon} htmlFor={`${id}-${key}`}>
      <input id={`${id}-${key}`} aria-label={name} type="number" inputMode={mode} min={0} step={mode === 'decimal' ? 'any' : 1} value={value} placeholder="0"
        onChange={(e) => onChange(e.target.value)} className={cn(NUMBER_BOX, 'w-full')} />
    </EditorField>
  );

  const submit = async () => {
    if (draft.name.trim() === '') return;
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
    <EditorWindow icon={Package} title={item ? 'Edit item' : 'New item'} subtitle={item ? item.name : campaignName} verb={item ? 'Save' : 'Create'}
      values={draft} canSubmit={draft.name.trim() !== ''} error={error} busy={saving} onSubmit={() => void submit()} onClose={onClose}>
      {origin !== 'campaign' && (
        <p className="text-sm text-ink-secondary">
          {origin === 'server'
            ? 'Saving keeps a version of this server item for this campaign. The server’s item stays as it is.'
            : 'This campaign’s own version of a server item. Reset, under the item in the list, brings the server’s back.'}
        </p>
      )}

      <EditorHead>Basics</EditorHead>
      <EditorField label="Name" htmlFor={`${id}-name`}>
        <input id={`${id}-name`} value={draft.name} onChange={(e) => set('name', e.target.value)} maxLength={100} {...nameFocus} required className={cn(FIELD_BOX, 'w-full')} />
      </EditorField>
      <EditorField label="Item type" hint="The fields below follow it. Trade means goods for sale, like grain or silk." hintId={`${id}-type`}>
        <Select aria-label="Item type" aria-describedby={`${id}-type`} value={kind} onChange={(e) => chooseKind(e.target.value)} className={SELECT_BOX}
          optionIcon={(v, closed) => <ItemKindIcon kind={v as ItemKindSymbol} size={closed ? 14 : 16} />}>
          {TYPE_ORDER.map((k) => <option key={k} value={k}>{capital(k)}</option>)}
        </Select>
      </EditorField>
      <EditorSwitch label="Magical" hint="Magic items have a rarity. Magic weapons overcome nonmagical resistance." checked={draft.magical} onChange={(v) => set('magical', v)} />
      {draft.magical && (<>
        <EditorField label="Rarity" hint="How rare it is. Shown in the library." hintId={`${id}-rarity`}>
          <Select aria-label="Rarity" aria-describedby={`${id}-rarity`} value={draft.rarity} onChange={(e) => set('rarity', e.target.value)} className={SELECT_BOX}>
            {ITEM_RARITIES.map((r) => <option key={r} value={r}>{capital(r)}</option>)}
          </Select>
        </EditorField>
        {BONUS_KINDS.has(kind) && (() => {
          const bonus = (
            <ChoiceSegments label="Bonus" value={String(draft.bonus ?? 0)} onChange={(v) => set('bonus', Number(v) || null)} className={SCENE_SEG}
              options={[['0', 'Base'], ['1', '+1'], ['2', '+2'], ['3', '+3']]} />
          );
          // What a wondrous item's bonus adds to is not known from its type.
          return kind === 'wondrous' ? <Block>{bonus}<Hint>Shown on the item. Its rules or the sheet say what it adds to.</Hint></Block> : bonus;
        })()}
        <EditorSwitch label="Requires attunement" hint="A character can attune to three items at once." checked={draft.requiresAttunement} onChange={(v) => set('requiresAttunement', v)} />
        {draft.requiresAttunement && (
          <EditorField label="Attunement note" htmlFor={`${id}-note`} hint="Who may attune, as “by a Cleric”." hintId={`${id}-note-hint`}>
            <input id={`${id}-note`} value={draft.attunementNote} onChange={(e) => set('attunementNote', e.target.value)} maxLength={300} placeholder="Anyone may attune"
              aria-describedby={`${id}-note-hint`} className={cn(FIELD_BOX, 'w-full')} />
          </EditorField>
        )}
      </>)}

      {kind === 'weapon' && (<>
        <EditorHead>Weapon</EditorHead>
        <div className="field-row grid grid-cols-2 gap-x-2">
          <ChoiceSegments label="Category" value={draft.weaponCategory ?? ''} onChange={(v) => v && set('weaponCategory', v)} className={SCENE_SEG}
            options={[['simple', 'Simple'], ['martial', 'Martial']]} />
          <ChoiceSegments label="Range" value={draft.weaponRange ?? ''} onChange={(v) => v && set('weaponRange', v)} className={SCENE_SEG}
            options={[['melee', 'Melee'], ['ranged', 'Ranged']]} />
        </div>
        <DiceFields value={draft.damageDice} onChange={(v) => set('damageDice', v)}
          type={<EditorField label="Damage type"><DamageTypeSelect aria-label="Damage type" value={draft.damageType} onChange={(t) => set('damageType', t)} className={SELECT_BOX} /></EditorField>} />
        <ChoiceSegments label="Hands" value={draft.hands ?? ''} onChange={(v) => v && set('hands', v)} className={SCENE_SEG}
          options={[['one', 'One hand'], ['two', 'Two hands'], ['versatile', 'Versatile']]} />
        {draft.hands === 'versatile' && (
          <DiceFields value={draft.versatileDie} onChange={(v) => set('versatileDie', v)} of=" in two hands" />
        )}
        <EditorField label="Properties">
          <Select multiple menuColumns={2} aria-label="Properties" value={WEAPON_PILLS.filter(hasPill)} className={SELECT_BOX}
            display={WEAPON_PILLS.some(hasPill) ? WEAPON_PILLS.filter(hasPill).map((p, i) => <Fragment key={p}>{i > 0 && ', '}<WeaponFact word={PILL_WORDS[p]} /></Fragment>) : 'None'} optionLine={(v) => PILL_HELP[v as WeaponPill]} optionIcon={(v) => weaponSymbol(PILL_WORDS[v as WeaponPill])}
            onChange={(e) => pickPills(Array.from(e.target.selectedOptions, (o) => o.value as WeaponPill))}>
            {WEAPON_PILLS.map((pill) => <option key={pill} value={pill}>{PILL_WORDS[pill]}</option>)}
          </Select>
        </EditorField>
        {(hasPill('thrown') || hasPill('ammunition')) && (
          <div className="field-row grid auto-cols-fr grid-flow-col gap-x-2">
            {coinBox('range', 'Range (ft)', 'Normal range in feet', draft.rangeNormal, (v) => set('rangeNormal', v), <Ruler />)}
            {coinBox('long', 'Long (ft)', 'Long range in feet', draft.rangeLong, (v) => set('rangeLong', v), <Ruler />)}
          </div>
        )}
        {materialField}
      </>)}

      {kind === 'armor' && (<>
        <EditorHead>Armor</EditorHead>
        <ChoiceSegments label="Category" value={draft.armorCategory ?? ''} onChange={(v) => v && set('armorCategory', v)} className={SCENE_SEG}
          options={[['light', 'Light'], ['medium', 'Medium'], ['heavy', 'Heavy']]} />
        <Block>
          {/* On touch the segmented control beside it is 48 px high (44 px segments in their track); the box matches. */}
          <div className="field-row grid grid-cols-[5.5rem_1fr] items-start gap-x-2 pointer-coarse:[&_input]:h-12!">
            {coinBox('ac', 'Base AC', 'Base AC', draft.baseAc, (v) => set('baseAc', v), <Shield />)}
            <ChoiceSegments label="Strength requirement" icon={<AbilityIcon ability="strength" />} value={String(draft.strengthReq ?? '')} disabled={mithral} className={SCENE_SEG}
              onChange={(v) => set('strengthReq', v ? Number(v) : null)}
              options={[['', 'None'], ...[...new Set([13, 15, ...(draft.strengthReq ? [draft.strengthReq] : [])])].sort((a, b) => a - b).map((n) => [String(n), String(n)] as [string, string])]} />
          </div>
          {mithral && <Hint>Mithral armor has no Strength requirement.</Hint>}
        </Block>
        <EditorSwitch label="Stealth disadvantage" hint={mithral ? 'Mithral armor gives none.' : 'Stealth checks are rolled with disadvantage while it is worn.'}
          checked={draft.stealthDisadvantage} onChange={(v) => set('stealthDisadvantage', v)} disabled={mithral} />
        {materialField}
      </>)}

      {kind === 'shield' && (<>
        <EditorHead>Shield</EditorHead>
        <EditorField label="AC bonus" icon={<Shield />} htmlFor={`${id}-shield`} hint="Added to AC while carried in a hand." hintId={`${id}-shield-hint`}>
          <input id={`${id}-shield`} inputMode="numeric" value={draft.shieldAc === '' ? '' : `+${draft.shieldAc.replace(/^\+/, '')}`} onChange={(e) => set('shieldAc', e.target.value.replace(/^\+/, ''))}
            maxLength={3} aria-describedby={`${id}-shield-hint`} className={cn(NUMBER_BOX, 'w-full')} />
        </EditorField>
      </>)}

      <EditorHead>{showWeight ? 'Value and weight' : 'Value'}</EditorHead>
      <div className="field-row grid auto-cols-fr grid-flow-col gap-x-2">
        {(['gp', 'sp', 'cp'] as const).map((coin) => coinBox(coin, coin, `Value, ${coin}`, draft.coins[coin], (v) => setCoin(coin, v), <CoinIcon coin={coin} />))}
        {showWeight && coinBox('weight', 'lb', 'Weight in pounds', draft.weight, (v) => set('weight', v), <Weight />, 'decimal')}
      </div>

      <EditorHead>Description</EditorHead>
      <textarea aria-label="Description" value={draft.description} onChange={(e) => set('description', e.target.value)} rows={3} className={AREA_BOX} />

      <EditorHead>Players</EditorHead>
      <EditorSwitch label="Hidden from players" hint={'Players see it once a character of theirs holds\u00a0it.'} checked={draft.hidden} onChange={(v) => set('hidden', v)} />

      {extra?.({ name: draft.name, effects: draft.effects, setEffects: (effects) => set('effects', effects) })}
    </EditorWindow>
  );
}
