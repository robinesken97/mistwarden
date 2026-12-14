// Added for Mistwarden on 2026-12-14 (p10 trig-item).
// ============================================
// The Spell area card with Place: Trigger (mock trig-item 3 to 9): a square
// the DM hides on the map, which waits for a creature to step on it (backend
// services/areaTriggers.ts). Fires when (any creature or one kind), the
// spell it holds (Effect, the shared spell field), its dice and type, its
// save and DC, how long it stays, and two switches: hidden from players and
// once only. A click on a square places it (MapCanvas placeAreaRef, with
// useAreaChoices' trigger fields).
//
// Each field a block of its own, 16 px apart, under a muted 14 label, as the
// card's area fields (rules 14.12. 09:30: a label over one control is muted;
// the frozen mock drew them 16/600).
// ============================================

import { useId } from 'react';
import { AREA_LIMITS } from '@/constants/areaLimits';
import { ABILITY_KEYS, ABILITY_LABELS, CREATURE_TYPES, type AbilityKey } from '@/utils/rules/fifthEdition';
import { Select } from '@/components/ui/Input';
import { Block, BlockRows, Hint } from '@/components/ui/Block';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import { FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { levelInWords } from '@/utils/spells';
import SpellAreaPicker from './SpellAreaPicker';
import { Seg } from './cardParts';
import { triggerParts } from './areaWords';
import type { AreaChoices } from './SpellAreaCard';
import type { SpellAoE } from '@/utils/spells';

/** As the Spell area card's: a number box of three digits, a text box; 44 px on the input fill. */
const NUMBER_BOX = 'input-field input-field-number h-11 w-14 shrink-0 rounded-xl border-transparent px-0 py-0 text-center text-base lining-nums proportional-nums';
const TEXT_BOX = 'input-field h-11 w-full rounded-xl border-transparent px-3! text-base';


const capitalised = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

export default function TriggerFields({ campaignId, choices }: { campaignId: string | undefined; choices: AreaChoices }) {
  const roundsId = useId();
  const dice = choices.dice.trim();
  const level = choices.spell?.about?.level;
  return (<>
    <Block>
      <FieldLabel as="div">Fires when</FieldLabel>
      <Seg
        size="field"
        label="Fires when"
        caption={null}
        options={[{ value: 'any', label: 'Any creature' }, { value: 'kind', label: 'One kind' }]}
        value={choices.firesOn}
        onChange={(v) => v !== null && choices.setFiresOn(v as 'any' | 'kind')}
      />
      {choices.firesOn === 'kind' && (
        <Select aria-label="Kind of creature" value={choices.creatureType} onChange={(e) => choices.setCreatureType(e.target.value)} className="-my-4 -ml-3 min-h-11! w-auto self-start text-base">
          {CREATURE_TYPES.map((type) => <option key={type} value={type}>{capitalised(type)}</option>)}
        </Select>
      )}
      <Hint>{choices.firesOn === 'kind' ? 'Only this kind of creature sets it off. Characters count as humanoids' : 'Any creature steps on the square. One kind: only undead, humanoids and so on'}</Hint>
    </Block>
    {campaignId && (
      <SpellAreaPicker
        campaignId={campaignId}
        chosen={choices.spell}
        trigger
        // The trigger keeps its one square: the spell fills its name, dice and save, not the template (useAreaChoices applySpell).
        onPick={(aoe: SpellAoE) => choices.applySpell(aoe)}
        parts={[...triggerParts(dice || null, dice ? choices.damageType : null, dice ? { ability: choices.saveAbility, dc: choices.saveDc } : null, false), level !== undefined && levelInWords(level)].filter(Boolean)}
      />
    )}
    <Block>
      <FieldLabel as="div">Damage</FieldLabel>
      <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-3">
        <input
          type="text"
          value={choices.dice}
          onChange={(e) => choices.setDice(e.target.value)}
          placeholder="5d8"
          aria-label="Damage dice"
          spellCheck={false}
          autoComplete="off"
          className={TEXT_BOX}
        />
        <DamageTypeSelect aria-label="Damage type" value={choices.damageType} onChange={choices.setDamageType} className="text-base" />
      </div>
      <Hint>The spell fills the dice. Empty dice: the trigger only tells you</Hint>
    </Block>
    <Block>
      <FieldLabel as="div">Save</FieldLabel>
      {/* The save and its DC on one 44 px line. Nothing works a trigger's DC out: it is typed (the caster's spell save DC). */}
      <div className="flex items-center gap-3">
        <Select aria-label="Saving throw" value={choices.saveAbility ?? ''} onChange={(e) => choices.setSaveAbility((e.target.value || null) as AbilityKey | null)} className="-ml-3 min-h-11! w-auto text-base">
          <option value="">No save</option>
          {ABILITY_KEYS.map((k) => <option key={k} value={k}>{`${ABILITY_LABELS[k]} save`}</option>)}
        </Select>
        {choices.saveAbility && (
          <input
            type="number"
            min={AREA_LIMITS.minSaveDc}
            max={AREA_LIMITS.maxSaveDc}
            value={choices.saveDc ?? ''}
            placeholder="DC"
            aria-label="Save DC"
            onChange={(e) => choices.setSaveDc(e.target.value === '' ? null : Math.min(AREA_LIMITS.maxSaveDc, Math.max(AREA_LIMITS.minSaveDc, parseInt(e.target.value) || AREA_LIMITS.minSaveDc)))}
            className={NUMBER_BOX}
          />
        )}
      </div>
      <Hint>{choices.saveAbility ? 'Type your spell save DC. A save halves the damage' : 'The spell fills the save. It goes with the dice'}</Hint>
    </Block>
    <Block>
      <FieldLabel as="div">Stays</FieldLabel>
      <Seg
        size="field"
        label="Stays"
        caption={null}
        options={[{ value: 'none', label: 'Until triggered' }, { value: 'rounds', label: 'Rounds' }]}
        value={choices.unit === 'none' ? 'none' : 'rounds'}
        onChange={(v) => v !== null && choices.setUnit(v as 'none' | 'rounds')}
      />
      {choices.unit !== 'none' && (
        <div className="flex items-center gap-3">
          <input
            id={roundsId}
            type="number"
            min={1}
            max={999}
            value={choices.count}
            onChange={(e) => choices.setCount(Math.max(1, parseInt(e.target.value) || 1))}
            className={NUMBER_BOX}
            aria-label="Rounds it stays"
          />
          <label htmlFor={roundsId} className="text-base text-ink-muted">{choices.unit === 'rounds' ? 'rounds' : choices.unit}</label>
        </div>
      )}
      <Hint>Until triggered waits for ever. Rounds counts down on the round clock</Hint>
    </Block>
    <BlockRows>
      <SettingsRow label="Hidden from players" hint="Only you see the square, until it fires">
        <OnOff label="Hidden from players" checked={choices.hiddenFromPlayers} onChange={choices.setHiddenFromPlayers} />
      </SettingsRow>
      <SettingsRow label="Once only" hint="The trigger is gone after it fires">
        <OnOff label="Once only" checked={choices.onceOnly} onChange={choices.setOnceOnly} />
      </SettingsRow>
    </BlockRows>
    <Block>
      <Hint>Click a square to place the trigger. When a creature steps on it, you get a card to resolve or skip it</Hint>
    </Block>
  </>);
}
