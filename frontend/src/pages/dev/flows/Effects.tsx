// Flow 6: an item's effects in the item editor, and the window that writes one: the real ItemForm, ItemEffects and EffectWindow, saving
// nowhere. /dev/flows?f=effects&s=
//   item       three effects            empty      none                  builtin   an SRD item, its rules built in
//   replaced   the same with one of its own           full      as many as an item holds
//   window     New effect, a bonus      dice       a bonus to every save with a die
//   set        set a value              advantage  advantage or disadvantage
//   resist     damage resistance        immunity   condition immunity    sense     a sense
//   edit       Edit effect, with Remove
//   poison     a poison for a weapon, in the group; poison2 its window
//   heals      healing on a hit          summoned   what summoned creatures get      users      who can use the item
//   natural1   what a natural 1 does, in the group; wielder, wielder2 and wielder3 its window (damage, condition, text)
// `lasting` is still the drawing: the DM's lasting change has its server on the branch lasting-changes (LastingGiveSchema).
import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { cn } from '@/utils/cn';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import { Select } from '@/components/ui/Input';
import { EditorField, EditorHead, EditorWindow } from '@/components/campaign/EditorWindow';
import { EffectWindow, ItemEffects } from '@/components/campaign/ItemEffects';
import { ItemForm } from '@/components/campaign/ItemEditor';
import { FIELD_BOX, NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import NumberField from '@/components/ui/NumberField';
import { SCENE_SEG } from '@/components/ui/SettingsBlocks';
import type { ItemSummary } from '@/types/items';
import { ROLL_TARGETS, type EffectDraft } from '@/utils/itemEffects';
import { poisonEffect } from '@/utils/rules/effects/poisons';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import type { DamageType, Effect, Modifier, Trigger } from '@/utils/rules/effects/model';
import { nothing } from './kit';

const NAME = 'Ring of Warding';
const effect = (modifier: Modifier, name = NAME): Effect => ({ name, source: { kind: 'item', name }, modifiers: [modifier] });
const THREE = [
  effect({ kind: 'bonus', target: 'ac', amount: 1 }), effect({ kind: 'bonus', target: 'save.all', amount: 1 }),
  effect({ kind: 'resist', damage: ['fire'], level: 'resistance', nonmagical: true }),
];
const item = (name: string, effects: Effect[]): ItemSummary => ({
  ...EMPTY_STRUCTURE, id: 'i1', name, source: 'custom', gameSystem: null, campaignId: 'dev', kind: 'wondrous', subtype: null, rarity: 'rare', requiresAttunement: true, attunementNote: null, costCp: 500_000,
  weightLb: null, damage: null, properties: [], armorClass: null, strengthReq: null, bonus: null, stealthDisadvantage: false, hidden: false, baseItemId: null, updatedAt: '2026-12-25T00:00:00.000Z', effects,
});
const natural1 = (action: Trigger['action']): Effect => ({ name: NAME, source: { kind: 'item', name: NAME }, modifiers: [], trigger: { on: 'natural1', action } });
const ITEMS: Record<string, ItemSummary> = {
  item: item(NAME, THREE),
  builtin: item('Cloak of Protection', []),
  replaced: item('Cloak of Protection', [effect({ kind: 'sense', sense: 'darkvision', feet: 60 }, 'Cloak of Protection')]),
  full: item(NAME, Array.from({ length: 10 }, (_, i) => THREE[i % 3])),
  poison: item('Night Resin', [poisonEffect('Night Resin', { dc: 13, damage: { count: 2, sides: 6, half: true }, conditions: ['poisoned'], rounds: 10 })]),
  natural1: item(NAME, [
    natural1({ damage: { count: 1, sides: 6 }, type: 'necrotic' }), natural1({ modifiers: [{ kind: 'condition', condition: 'poisoned' }] }), natural1({ prompt: 'The blade stays stuck.' }),
  ]),
};
/** What each window state opens with. */
const WINDOWS: Record<string, Partial<EffectDraft>> = {
  window: {}, dice: { stat: 'save.all', dice: '1', die: 'd4' }, set: { what: 'set' }, advantage: { what: 'roll', roll: ROLL_TARGETS.find(([, label]) => label === 'Stealth checks')![0], when: '["inDimLight"]' },
  resist: { what: 'resist' }, immunity: { what: 'conditionImmunity', conditions: ['charmed', 'frightened'] }, sense: { what: 'sense' }, edit: {},
  poison2: { what: 'poison', dc: 13, dice: '2', die: 'd6', conditions: ['poisoned'] },
  heals: { what: 'healDealt', only: 'necrotic' }, users: { what: 'itemGate', classes: 'Cleric, Druid', minLevel: '5' },
  summoned: { what: 'summonBuff', gives: { hp: 'Wizard level', hpPerHitDie: '', toHit: '', damage: 'PB', saves: '', tempHp: '' }, magical: true, spells: 'Animate Dead' },
  wielder: { what: 'natural1', dice: '1', die: 'd6', type: 'necrotic' }, wielder2: { what: 'natural1', does: 'condition', conditions: ['poisoned'] }, wielder3: { what: 'natural1', does: 'text', text: 'The blade stays stuck.' },
};

export default function Effects({ state }: { state: string }) {
  const [win, setWin] = useState(state in WINDOWS);
  if (state === 'lasting') return <LastingWindow onClose={nothing} />;
  return (
    <>
      <ItemForm item={ITEMS[state] ?? item(NAME, [])} description="" origin="campaign" showWeight={false} onSave={async () => {}} onClose={nothing}
        extra={({ name, effects, setEffects }) => (
          <div ref={(el) => { setTimeout(() => el?.scrollIntoView({ block: 'end' }), 300); }}><ItemEffects name={name} effects={effects} onChange={setEffects} /></div>
        )} />
      {win && <EffectWindow itemName={NAME} start={WINDOWS[state]} was={state === 'edit' ? THREE[0].modifiers[0] : undefined} onRemove={state === 'edit' ? () => setWin(false) : undefined} onSave={() => setWin(false)} onClose={() => setWin(false)} />}
    </>
  );
}

// ── The drawing of the lasting change ──

const opts = (list: string[]) => list.map((o) => <option key={o} value={o}>{o}</option>);
function Pick({ label, hint, list, value, onChange }: { label: string; hint?: string; list: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <EditorField label={label} hint={hint}>
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={SELECT_BOX}>{opts(list)}</Select>
    </EditorField>
  );
}

const LASTING_KINDS = ['Lower hit point maximum', 'Lower an ability score', 'Set an ability score', 'Damage resistance', 'Condition immunity'];
const ENDS = ['A long rest', 'Greater Restoration', 'Remove Curse', 'Only by hand'];

function LastingWindow({ onClose }: { onClose: () => void }) {
  const [what, setWhat] = useState('Lower hit point maximum');
  const [amount, setAmount] = useState(7);
  const [level, setLevel] = useState<'resistance' | 'immunity'>('resistance');
  const [type, setType] = useState<DamageType>('fire');
  const [ends, setEnds] = useState('A long rest');
  const [from, setFrom] = useState('Vampire bite');
  return (
    <EditorWindow icon={Sparkles} title="Lasting change" subtitle="Aldric" verb="Give" values={null} canSubmit busy={false} onSubmit={onClose} onClose={onClose}>
      <EditorHead>Effect</EditorHead>
      <Pick label="What" list={LASTING_KINDS} value={what} onChange={setWhat} />
      {what === 'Damage resistance' && (<>
        <ChoiceSegments label="Level" value={level} onChange={setLevel} className={SCENE_SEG} options={[['resistance', 'Resistance'], ['immunity', 'Immunity']]} />
        <EditorField label="Damage type"><DamageTypeSelect aria-label="Damage type" value={type} onChange={(t) => t && setType(t)} className={SELECT_BOX} /></EditorField>
      </>)}
      <div className="grid grid-cols-[4.5rem_1fr] items-start gap-x-2 has-[>:only-child]:grid-cols-1">
        {what === 'Lower hit point maximum' && (
          <EditorField label="Amount" htmlFor="amount"><NumberField id="amount" value={amount} onChange={setAmount} min={1} className={cn(NUMBER_BOX, 'w-full!')} /></EditorField>
        )}
        <Pick label="Ends" hint="What takes it away." list={ENDS} value={ends} onChange={setEnds} />
      </div>
      <EditorField label="From" htmlFor="from" hint="Shown to the player as the source.">
        <input id="from" value={from} onChange={(e) => setFrom(e.target.value)} className={cn(FIELD_BOX, 'w-full')} />
      </EditorField>
    </EditorWindow>
  );
}
