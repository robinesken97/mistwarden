// Added for Mistwarden on 2026-12-14.
// ============================================
// The shared blocks on one page, for ui-check at the five widths: a dev-only
// route (/dev/blocks, App.tsx, never in a production build). Sample names are
// SRD 5.1 or neutral.
// ============================================

import { useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { DieButton, DieIcon } from '@/components/ui/DieButton';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import StateIcon from '@/components/ui/StateIcon';
import StatusPill from '@/components/ui/StatusPill';
import Button from '@/components/ui/Button';
import Price from '@/components/ui/Price';
import QuantitySelect from '@/components/ui/QuantitySelect';
import AutomationHint from '@/components/ui/AutomationHint';
import Tooltip from '@/components/ui/Tooltip';
import { CAP, OnOff, SettingsCard } from '@/components/ui/SettingsBlocks';
import { ItemRow, StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { itemType } from '@/utils/libraryRowContent';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';

const EFFECTS: StateIconName[] = ['bless', 'mark', 'crown', 'ghost', 'glyph', 'target', 'sun', 'portal', 'waves', 'wall', 'frightened', 'prone', 'charmed'];

const ring = (icon: StateIconName) => (
  <span aria-hidden="true" className="grid size-full place-items-center rounded-full bg-surface-light text-ink ring-2 ring-inset ring-ink-muted">
    <StateIcon name={icon} size={20} />
  </span>
);

export default function BlocksGallery() {
  const [type, setType] = useState<DamageType>('bludgeoning');
  const [arrows, setArrows] = useState(12);
  const [potions, setPotions] = useState(3);
  const [equipped, setEquipped] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  return (
    <main className="relative z-10 flex min-h-page flex-col items-center bg-canvas px-4 py-6 text-ink md:px-6">
      <div className="w-full max-w-[85rem]">
      <h1 className="font-heading text-xl font-semibold">Shared blocks</h1>
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <SettingsCard title="Damage types" note="Each symbol in its colour, beside its word">
          <div className="flex flex-wrap gap-x-4 gap-y-3">
            {DAMAGE_TYPES.map((t) => (
              <span key={t} className="inline-flex items-center gap-1.5 text-base">
                <DamageTypeIcon type={t} />
                <span className={CAP}>{damageTypeName(t)}</span>
              </span>
            ))}
          </div>
          <label htmlFor="gallery-dt" className="mt-4 text-sm text-ink-muted"><span className={CAP}>Amount and type</span></label>
          <div className="mt-1.5 flex">
            <DamageTypeSelect id="gallery-dt" aria-label="Damage type" value={type} onChange={setType} className="w-auto" />
          </div>
        </SettingsCard>

        <SettingsCard title="Dice" note="44 px die buttons, then two d20 for advantage and disadvantage, then the 20 px dice of chips">
          <div className="flex flex-wrap items-center gap-2">
            {['1d4', '1d6', '1d8', '1d10', '1d12', '1d20+7'].map((e) => <DieButton key={e} expression={e} />)}
            <DieButton expression="1d20+7" mode="adv" />
            <DieButton expression="1d20+7" mode="dis" />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {([4, 6, 8, 10, 12, 20] as const).map((f) => <DieIcon key={f} face={f} label={`+1d${f}`} />)}
          </div>
        </SettingsCard>


        <SettingsCard title="Effect symbols" note="The map pictograms in a panel, named on a tap">
          <div className="flex flex-wrap items-center gap-3 text-accent-ink">
            {EFFECTS.map((name) => <StateIcon key={name} name={name} label={name} />)}
          </div>
        </SettingsCard>

        <SettingsCard title="Chips" note="Terms, riders, reasons and states">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill size="md">WIS +3</StatusPill>
            <StatusPill size="md" tone="brand" icon={<StateIcon name="mark" size={14} />}>Hunter&apos;s Mark</StatusPill>
            <StatusPill size="md" tone="brand" icon={<DieIcon face={6} size={14} />}>Divine Favor</StatusPill>
            <StatusPill size="md" tone="ok">Supreme Healing, maximised</StatusPill>
            <StatusPill size="md" tone="warn">Used</StatusPill>
            <StatusPill size="md" tone="danger" icon={<DamageTypeIcon type="fire" size={14} />}>Resisted</StatusPill>
          </div>
        </SettingsCard>

        <SettingsCard title="Buttons" note="One soft button system, the main action in the accent">
          <div className="grid grid-cols-2 gap-3">
            <Button variant="soft">Cancel</Button>
            <Button variant="soft-accent">Cast</Button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button variant="soft" icon={ArrowRight}>Move</Button>
            <Button variant="soft">End</Button>
            <Button variant="soft" iconOnly icon={X} aria-label="Close" />
          </div>
        </SettingsCard>

        <SettingsCard title="Prices" note="A coin in its metal, the number, the unit muted">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-base">
            <Price costCp={500000} named />
            <Price costCp={3000000} exact named />
            <Price costCp={1250000} named />
            <Price costCp={150} named />
            <Price costCp={7} named />
          </div>
          <div className="mt-3 text-[13px] leading-[18px] text-ink-muted">
            <Price costCp={5000} small />
          </div>
        </SettingsCard>

        <SettingsCard title="Rows with slots" note="Quantity and a switch in fixed columns, an empty slot keeps its width" body="list">
          <ul>
            <StaticLibraryRow symbol={ring('target')} name="Arrows" parts={['Ammunition', '1 lb']} slots={[{ width: 64, node: <QuantitySelect value={arrows} onChange={setArrows} aria-label="Quantity of Arrows" /> }, { width: 44 }]} />
            <StaticLibraryRow symbol={ring('faith')} name="Longsword" parts={['Martial weapon', '1d8 slashing']} slots={[{ width: 64, node: <QuantitySelect value={1} onChange={() => {}} aria-label="Quantity of Longsword" /> }, { width: 44, node: <OnOff label="Equipped" checked={equipped} onChange={setEquipped} /> }]} />
            <StaticLibraryRow symbol={ring('drop')} name="Potion of Healing" parts={['Potion', 'Common']} slots={[{ width: 64, node: <QuantitySelect value={potions} onChange={setPotions} aria-label="Quantity of Potion of Healing" /> }, { width: 44 }]} />
            <StaticLibraryRow symbol={ring('bless')} name="Bless" parts={['3 creatures', '1 min']} slots={[{ width: 64, node: <Button variant="soft" className="w-full px-0!">Move</Button> }, { width: 64, node: <Button variant="soft" className="w-full px-0!">End</Button> }]} />
          </ul>
        </SettingsCard>

        <SettingsCard title="Rarity over price" note="One right slot, the pills one width" body="list">
          <ul className="@container library-rows-item">
            {[
              { name: 'Flame Tongue', parts: ['Weapon', 'Sword'], rarity: 'rare', cost: 500000 },
              { name: 'Ring of Protection', parts: ['Ring'], rarity: 'rare', cost: 350000 },
              { name: 'Potion of Healing', parts: ['Potion'], rarity: 'common', cost: 5000 },
              { name: 'Cloak of Displacement', parts: ['Wondrous item'], rarity: 'rare', cost: 1600000 },
            ].map((item, i) => (
              <ItemRow key={item.name} symbol={ring('glyph')} name={item.name} parts={item.parts} type={itemType(item.rarity)} price={<Price costCp={item.cost} />} stacked expanded={open === i} onToggle={() => setOpen(open === i ? null : i)} />
            ))}
          </ul>
        </SettingsCard>

        <SettingsCard title="Hints and tooltips" note="What the app does by itself, and a tooltip">
          <AutomationHint ruleKey="opportunityAttacks">Asked by the app.</AutomationHint>
          <div className="mt-3">
            <AutomationHint ruleKey="standardActions">Use marks the action as used above. Tap a yellow chip to undo it by hand.</AutomationHint>
          </div>
          <div className="mt-3 flex items-center gap-2 text-base">
            <Tooltip content="Radiant" tap><DamageTypeIcon type="radiant" /></Tooltip>
            <span className={CAP}>Tap the sun for its name</span>
          </div>
        </SettingsCard>
      </div>
      </div>
    </main>
  );
}
