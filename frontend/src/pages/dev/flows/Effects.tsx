// Flow 6: an item's effects in the item editor, and the one effect window (what, how much, when).
// Server shapes: modifierSchema (validators/effects.ts) for items; LastingGiveSchema (branch lasting-changes) for the DM's own feature.
import { useState, type ReactNode } from 'react';
import { ChevronRight, Plus, Shield, ShieldCheck, Sparkles } from 'lucide-react';
import { cn } from '@/utils/cn';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import { Select } from '@/components/ui/Input';
import { Block, BlockRows, Hint } from '@/components/ui/Block';
import { EditorField, EditorHead, EditorWindow } from '@/components/campaign/EditorWindow';
import { FIELD_BOX, NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import NumberField from '@/components/ui/NumberField';
import { SCENE_SEG } from '@/components/ui/SettingsBlocks';
import { Row } from '@/components/ui/Row';
import { RingSymbol } from '@/components/common/ChangeList';
import { ItemForm } from '@/components/campaign/ItemEditor';
import type { DamageType } from '@/utils/rules/effects/model';
import { nothing } from './kit';

const ITEM = { id: 'i1', name: 'Ring of Warding', kind: 'wondrous', magical: true, rarity: 'rare', requiresAttunement: true, costCp: 500000, hidden: false, properties: [] } as never;

function EffectRow({ symbol, title, line, onOpen }: { symbol: ReactNode; title: string; line: string; onOpen: () => void }) {
  return <Row as="button" className="w-full text-left" onClick={onOpen} lead={<RingSymbol grey>{symbol}</RingSymbol>} title={title} line={line} trailing={<ChevronRight className="size-5 text-ink-muted" aria-hidden="true" />} />;
}

function EffectsGroup({ empty, onOpen }: { empty: boolean; onOpen: () => void }) {
  return (
    <div ref={(el) => { setTimeout(() => el?.scrollIntoView({ block: 'end' }), 300); }}>
      <Block>
      <EditorHead>Effects</EditorHead>
      <BlockRows>
        {!empty && (
          <>
            <EffectRow onOpen={onOpen} symbol={<Shield aria-hidden="true" />} title="+1 to Armor Class" line="While in use" />
            <EffectRow onOpen={onOpen} symbol={<ShieldCheck aria-hidden="true" />} title="+1 to every save" line="While in use" />
            <EffectRow onOpen={onOpen} symbol={<DamageTypeIcon type="fire" size={20} />} title="Resistance to fire" line="While in use, nonmagical fire only" />
          </>
        )}
        <Row as="button" className="w-full text-left" onClick={onOpen} lead={<RingSymbol grey><Plus aria-hidden="true" /></RingSymbol>} title="Add effect" line={empty ? 'What the item does while equipped or attuned.' : undefined} />
      </BlockRows>
      </Block>
    </div>
  );
}

const WHEN = ['While in use', 'Without armor', 'Without a shield', 'Against spells', 'Against poison', 'Against being frightened', 'Against being charmed', 'In dim light', 'In sunlight'];
const STATS = ['Armor Class', 'Initiative', 'Every save', 'STR save', 'DEX save', 'CON save', 'INT save', 'WIS save', 'CHA save', 'Every check', 'Attack rolls', 'Damage rolls', 'Spell save DC', 'Spell attack', 'Walking speed', 'Hit point maximum'];

const opts = (list: string[]) => list.map((o) => <option key={o} value={o}>{o}</option>);
function Pick({ label, hint, list, value, onChange }: { label: string; hint?: string; list: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <EditorField label={label} hint={hint}>
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={SELECT_BOX}>{opts(list)}</Select>
    </EditorField>
  );
}

// What the item editor offers, and what the DM's own lasting change takes.
const ITEM_KINDS = ['Bonus', 'Set a value', 'Advantage or disadvantage', 'Damage resistance', 'Condition immunity', 'Sense'];
const LASTING_KINDS = ['Lower hit point maximum', 'Lower an ability score', 'Set an ability score', 'Damage resistance', 'Condition immunity'];
const ENDS = ['A long rest', 'Greater Restoration', 'Remove Curse', 'Only by hand'];

function EffectWindow({ state, onClose }: { state: string; onClose: () => void }) {
  const lasting = state === 'lasting';
  const [what, setWhat] = useState(lasting ? 'Lower hit point maximum' : state === 'resist' ? 'Damage resistance' : 'Bonus');
  const [stat, setStat] = useState('Armor Class');
  const [amount, setAmount] = useState(lasting ? 7 : 1);
  const [dice, setDice] = useState('');
  const [die, setDie] = useState('None');
  const [when, setWhen] = useState('While in use');
  const [level, setLevel] = useState<'resistance' | 'immunity' | 'vulnerability'>('resistance');
  const [type, setType] = useState<DamageType>('fire');
  const [ends, setEnds] = useState('A long rest');
  const [from, setFrom] = useState('Vampire bite');
  const number = (label: string, min: number) => (
    <EditorField label={label} htmlFor="amount"><NumberField id="amount" value={amount} onChange={setAmount} min={min} className={cn(NUMBER_BOX, 'w-full!')} /></EditorField>
  );
  return (
    <EditorWindow icon={Sparkles} title={lasting ? 'Lasting change' : 'New effect'} subtitle={lasting ? 'Aldric' : 'Ring of Warding'} verb={lasting ? 'Give' : 'Add'}
      values={null} canSubmit busy={false} onSubmit={onClose} onClose={onClose}>
      <EditorHead>Effect</EditorHead>
      <Pick label="What" list={lasting ? LASTING_KINDS : ITEM_KINDS} value={what} onChange={setWhat} />
      {what === 'Bonus' && <Pick label="To" list={STATS} value={stat} onChange={setStat} />}
      {what === 'Bonus' && (
        <Block>
          <div className="grid grid-cols-[4.5rem_4.5rem_1fr] items-start gap-x-2">
            {number('Amount', -10)}
            <EditorField label="Dice" htmlFor="dice"><input id="dice" inputMode="numeric" maxLength={2} placeholder="0" value={dice} onChange={(e) => setDice(e.target.value)} className={cn(NUMBER_BOX, 'w-full!')} /></EditorField>
            <EditorField label="Die"><Select aria-label="Die" value={die} onChange={(e) => setDie(e.target.value)} className={SELECT_BOX}>{opts(['None', 'd4', 'd6', 'd8', 'd10', 'd12'])}</Select></EditorField>
          </div>
          <Hint>The dice come on top. Below zero for a penalty.</Hint>
        </Block>
      )}
      {what === 'Damage resistance' && (
        <ChoiceSegments label="Level" value={level} onChange={setLevel} className={SCENE_SEG}
          options={lasting ? [['resistance', 'Resistance'], ['immunity', 'Immunity']] : [['resistance', 'Resistance'], ['immunity', 'Immunity'], ['vulnerability', 'Vulnerability']]} />
      )}
      {what === 'Damage resistance' && (
        <EditorField label="Damage type"><DamageTypeSelect aria-label="Damage type" value={type} onChange={(t) => t && setType(t)} className={SELECT_BOX} /></EditorField>
      )}
      {lasting ? (
        <div className="grid grid-cols-[4.5rem_1fr] items-start gap-x-2 has-[>:only-child]:grid-cols-1">
          {what === 'Lower hit point maximum' && number('Amount', 1)}
          <Pick label="Ends" hint="What takes it away." list={ENDS} value={ends} onChange={setEnds} />
        </div>
      ) : <Pick label="When" hint="It counts only then." list={WHEN} value={when} onChange={setWhen} />}
      {lasting && (
        <EditorField label="From" htmlFor="from" hint="Shown to the player as the source.">
          <input id="from" value={from} onChange={(e) => setFrom(e.target.value)} className={cn(FIELD_BOX, 'w-full')} />
        </EditorField>
      )}
    </EditorWindow>
  );
}

export default function Effects({ state }: { state: string }) {
  const [win, setWin] = useState(['window', 'resist', 'lasting'].includes(state));
  return (
    <>
      {state !== 'lasting' && (
        <ItemForm item={ITEM} description="" origin="campaign" showWeight={false} onSave={async () => {}} onClose={nothing}
          extra={<EffectsGroup empty={state === 'empty'} onOpen={() => setWin(true)} />} />
      )}
      {win && <EffectWindow state={state} onClose={() => setWin(false)} />}
    </>
  );
}
