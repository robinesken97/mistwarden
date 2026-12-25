// Flow 6: an item's effects in the item editor, and the one effect window (what, how much, when).
// Server shapes: modifierSchema (validators/effects.ts) for items; LastingGiveSchema (branch lasting-changes) for the DM's own feature.
import { useState, type ReactNode } from 'react';
import { ChevronRight, Plus, Shield, ShieldCheck, Sparkles } from 'lucide-react';
import Modal, { SCROLL_TO_EDGE } from '@/components/ui/Modal';
import { cn } from '@/utils/cn';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import { Input, Select } from '@/components/ui/Input';
import { SettingsGroup, SettingsRow } from '@/components/ui/SettingsBlocks';
import { BlockRows } from '@/components/ui/Block';
import NumberField from '@/components/ui/NumberField';
import { Row } from '@/components/ui/Row';
import { RingSymbol } from '@/components/common/ChangeList';
import { ItemForm } from '@/components/campaign/ItemEditor';
import { NUMBER_BOX } from '@/components/campaign/map/SpellAreaCard';
import type { DamageType } from '@/utils/rules/effects/model';
import { Footer, nothing } from './kit';

const ITEM = { id: 'i1', name: 'Ring of Warding', kind: 'wondrous', magical: true, rarity: 'rare', requiresAttunement: true, costCp: 500000, hidden: false, properties: [] } as never;

function EffectRow({ symbol, title, line, onOpen }: { symbol: ReactNode; title: string; line: string; onOpen: () => void }) {
  return <Row as="button" className="w-full text-left" onClick={onOpen} lead={<RingSymbol grey>{symbol}</RingSymbol>} title={title} line={line} trailing={<ChevronRight className="size-5 text-ink-muted" aria-hidden="true" />} />;
}

function EffectsGroup({ empty, onOpen }: { empty: boolean; onOpen: () => void }) {
  return (
    <div ref={(el) => { setTimeout(() => el?.scrollIntoView({ block: 'end' }), 300); }}>
      <SettingsGroup title="Effects">
        {!empty && (
          <>
            <EffectRow onOpen={onOpen} symbol={<Shield aria-hidden="true" />} title="+1 to Armor Class" line="While in use" />
            <EffectRow onOpen={onOpen} symbol={<ShieldCheck aria-hidden="true" />} title="+1 to every save" line="While in use" />
            <EffectRow onOpen={onOpen} symbol={<DamageTypeIcon type="fire" size={20} />} title="Resistance to fire" line="While in use, nonmagical fire only" />
          </>
        )}
        <Row as="button" className="w-full text-left" onClick={onOpen} lead={<RingSymbol grey><Plus aria-hidden="true" /></RingSymbol>} title="Add effect" line={empty ? 'What the item does while equipped or attuned.' : undefined} />
      </SettingsGroup>
    </div>
  );
}

const WHEN = ['While in use', 'Without armor', 'Without a shield', 'Against spells', 'Against poison', 'Against being frightened', 'Against being charmed', 'In dim light', 'In sunlight'];
const STATS = ['Armor Class', 'Initiative', 'Every save', 'STR save', 'DEX save', 'CON save', 'INT save', 'WIS save', 'CHA save', 'Every check', 'Attack rolls', 'Damage rolls', 'Spell save DC', 'Spell attack', 'Walking speed', 'Hit point maximum'];

const opts = (list: string[]) => list.map((o) => <option key={o} value={o}>{o}</option>);
function Pick({ label, hint, list, value, onChange }: { label: string; hint: string; list: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <SettingsRow label={label} hint={hint}>
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="-mr-2 min-h-11! w-auto shrink-0 text-base">{opts(list)}</Select>
    </SettingsRow>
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
  const [die, setDie] = useState('');
  const [when, setWhen] = useState('While in use');
  const [level, setLevel] = useState<'resistance' | 'immunity' | 'vulnerability'>('resistance');
  const [type, setType] = useState<DamageType>('fire');
  const [ends, setEnds] = useState('A long rest');
  const [from, setFrom] = useState('Vampire bite');
  return (
    <Modal open onClose={onClose} title={lasting ? 'Lasting change' : 'Add effect'} icon={Sparkles} size="sm" phoneSheet fitContent
      footer={<Footer primary={lasting ? 'Give' : 'Add'} onPrimary={onClose} onCancel={onClose} />}>
      {/* The item editor's rows, in one order for both windows: what, how much, when; the free text last. */}
      <BlockRows className={cn('min-h-0 overflow-y-auto', SCROLL_TO_EDGE)}>
        <Pick label="What" hint="Kind of change." list={lasting ? LASTING_KINDS : ITEM_KINDS} value={what} onChange={setWhat} />
        {what === 'Bonus' && <Pick label="To" hint="What it adds to." list={STATS} value={stat} onChange={setStat} />}
        {what === 'Bonus' && (
          <SettingsRow label="Amount" hint="Below zero for a penalty.">
            <NumberField value={amount} onChange={setAmount} min={-10} aria-label="Amount" className={NUMBER_BOX} />
          </SettingsRow>
        )}
        {what === 'Bonus' && (
          <SettingsRow label="Die" hint="Added on top, as 1d4.">
            <Input value={die} onChange={(e) => setDie(e.target.value)} aria-label="Die" placeholder="None" maxLength={5} className={`${NUMBER_BOX} w-18!`} />
          </SettingsRow>
        )}
        {what === 'Lower hit point maximum' && (
          <SettingsRow label="Amount" hint="Hit points taken off the maximum.">
            <NumberField value={amount} onChange={setAmount} min={1} aria-label="Amount" className={NUMBER_BOX} />
          </SettingsRow>
        )}
        {what === 'Damage resistance' && (
          <SettingsRow stacked label="Level" hint="How much of the damage counts.">
            <ChoiceSegments hideLabel label="Resistance level" value={level} onChange={setLevel}
              options={lasting ? [['resistance', 'Resistance'], ['immunity', 'Immunity']] : [['resistance', 'Resistance'], ['immunity', 'Immunity'], ['vulnerability', 'Vulnerability']]} />
          </SettingsRow>
        )}
        {what === 'Damage resistance' && (
          <SettingsRow label="Damage" hint="The type it is about.">
            <DamageTypeSelect aria-label="Damage type" value={type} onChange={(t) => t && setType(t)} className="-mr-2 min-h-11! w-auto shrink-0 text-base" />
          </SettingsRow>
        )}
        {lasting ? <Pick label="Ends" hint="What takes it away." list={ENDS} value={ends} onChange={setEnds} />
          : <Pick label="When" hint="It counts only then." list={WHEN} value={when} onChange={setWhen} />}
        {lasting && (
          <SettingsRow stacked label="From" hint="Shown to the player as the source.">
            <Input value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" className="h-11! rounded-xl! border-transparent! px-3! text-base" />
          </SettingsRow>
        )}
      </BlockRows>
    </Modal>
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
