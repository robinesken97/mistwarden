// Added for Mistwarden on 2026-12-14 (p10 trig-item).
// ============================================
// The Spell area card with Place: Trigger (mock trig-item 3 to 9): a square
// the DM hides on the map, which waits for a creature to step on it (backend
// services/areaTriggers.ts). Fires when (any creature or one kind), the
// spell it holds (Effect, the shared spell field), its dice and type, its
// save and DC, how long it stays, and two switches: hidden from players and
// once only. A click on a square places it (MapCanvas placeAreaRef, with
// useAreaChoices' trigger fields). What makes it a trap to find and disarm
// (backend services/trapDetection.ts) sits in one closed fold.
//
// Each field a block of its own, 16 px apart, under a muted 14 label, as the
// card's area fields (rules 14.12. 09:30: a label over one control is muted;
// the frozen mock drew them 16/600).
// ============================================

import { creatureTypeSymbol } from '@/components/campaign/identityParts';
import { SymbolGlyph } from '@/components/campaign/OptionIcon';
import { useEffect, useId, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Row } from '@/components/ui/Row';
import { CREATURE_TYPES } from '@/utils/rules/fifthEdition';
import { Select } from '@/components/ui/Input';
import { Block, BlockRow, BlockRows, Hint } from '@/components/ui/Block';
import FoldHead from '@/components/campaign/npcEditor/FoldHead';
import { AREA_LIMITS } from '@/constants/areaLimits';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import { FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { levelInWords } from '@/utils/spells';
import SpellAreaPicker from './SpellAreaPicker';
import TrapRulesWindow from './TrapRulesWindow';
import { trapRulesLine } from './trapRules';
import { Seg } from './cardParts';
import { triggerParts } from './areaWords';
import { DC_BOX, DICE_BOX, SaveRow, type AreaChoices } from './SpellAreaCard';
import type { SpellAoE } from '@/utils/spells';

/** As the Spell area card's: a number box of three digits, a text box; 44 px on the input fill. */
const NUMBER_BOX = 'input-field input-field-number h-11 w-14 shrink-0 rounded-xl border-transparent px-0 py-0 text-center text-base lining-nums proportional-nums';


/**
 * A number that may be left empty: taken as it is typed once it is within its limits, so a click on the map finds it,
 * and brought within them on blur.
 */
function OptionalNumber({ label, value, min, max, onChange, placeholder }: { label: string; value: number | null; min: number; max: number; onChange: (value: number | null) => void; placeholder: string }) {
  const [draft, setDraft] = useState(value === null ? '' : String(value));
  useEffect(() => { if (value !== null) setDraft(String(value)); }, [value]);
  const type = (text: string) => {
    setDraft(text);
    const n = Number(text);
    onChange(text !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null);
  };
  const settle = () => {
    const n = Math.round(Number(draft));
    if (draft === '' || !Number.isFinite(n)) { setDraft(''); onChange(null); return; }
    const kept = Math.min(max, Math.max(min, n));
    setDraft(String(kept));
    if (kept !== value) onChange(kept);
  };
  return <input type="number" min={min} max={max} value={draft} placeholder={placeholder} aria-label={label} onChange={(e) => type(e.target.value)} onBlur={settle} className={max > 99 ? NUMBER_BOX : DC_BOX} />;
}

/** What makes the trigger a trap to find and disarm, shut until the DM opens it: the usual trap needs none of it. */
function DetectionFold({ choices }: { choices: AreaChoices }) {
  const { detectDc, disableDc, dispelDc, magical, fallFt } = choices;
  const dc = { min: AREA_LIMITS.minTrapDc, max: AREA_LIMITS.maxTrapDc, placeholder: 'DC' };
  const summary = [magical !== null && (magical ? 'Magical' : 'Mechanical'), detectDc !== null && `Notice ${detectDc}`, disableDc !== null && `Disarm ${disableDc}`, magical && dispelDc !== null && `Dispel ${dispelDc}`, fallFt !== null && `Falls ${fallFt} ft`].filter(Boolean).join(', ');
  return (
    <Block>
      <FoldHead title="Detection and disarming" value={summary}>
        <BlockRows>
          <BlockRow label="Notice" hint="Against passive Perception."><OptionalNumber label="DC to notice" value={detectDc} onChange={choices.setDetectDc} {...dc} /></BlockRow>
          <BlockRow label="Disarm" hint="With thieves' tools."><OptionalNumber label="DC to disarm" value={disableDc} onChange={choices.setDisableDc} {...dc} /></BlockRow>
          <BlockRow label="Falls" hint="Feet it drops the creature."><OptionalNumber label="Feet it drops the creature" value={fallFt} onChange={choices.setFallFt} min={AREA_LIMITS.minFallFt} max={AREA_LIMITS.maxFallFt} placeholder="ft" /></BlockRow>
        </BlockRows>
        <FieldLabel as="div" className="mt-3">Kind of trap</FieldLabel>
        <Seg
          size="field"
          label="Kind of trap"
          caption={null}
          deselect
          options={[{ value: 'mechanical', label: 'Mechanical' }, { value: 'magical', label: 'Magical' }]}
          value={magical === null ? null : magical ? 'magical' : 'mechanical'}
          onChange={(v) => choices.setMagical(v === null ? null : v === 'magical')}
        />
        <Hint>{magical === false ? 'Its damage is not magical.' : magical ? 'Arcana disarms it too. Its damage is magical.' : 'With neither chosen, its damage counts as magical.'}</Hint>
        {magical && (
          <BlockRows>
            <BlockRow label="Dispel" hint="Against Dispel Magic."><OptionalNumber label="DC to dispel" value={dispelDc} onChange={choices.setDispelDc} {...dc} /></BlockRow>
          </BlockRows>
        )}
      </FoldHead>
    </Block>
  );
}

const capitalised = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

const typeOption = (type: string, closed?: boolean) => { const symbol = creatureTypeSymbol(type); return symbol ? <SymbolGlyph src={symbol.src} className={closed ? 'size-3.5' : 'size-4'} /> : null; };

export default function TriggerFields({ campaignId, choices, doors }: { campaignId: string | undefined; choices: AreaChoices; doors: ReadonlyArray<{ id: string; name: string }> }) {
  const [rulesOpen, setRulesOpen] = useState(false);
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
        <Select aria-label="Kind of creature" optionIcon={typeOption} value={choices.creatureType} onChange={(e) => choices.setCreatureType(e.target.value)} className="-my-4 -ml-3 min-h-11! w-auto self-start text-base">
          {CREATURE_TYPES.map((type) => <option key={type} value={type}>{capitalised(type)}</option>)}
        </Select>
      )}
      <Hint>{choices.firesOn === 'kind' ? 'Only this kind of creature sets it off. Characters count as humanoids.' : 'Any creature steps on the square. One kind: only undead, humanoids and so on.'}</Hint>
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
      <div className="flex items-center gap-3">
        <input
          type="text"
          value={choices.dice}
          onChange={(e) => choices.setDice(e.target.value)}
          placeholder="5d8"
          aria-label="Damage dice"
          spellCheck={false}
          autoComplete="off"
          className={DICE_BOX}
        />
        <DamageTypeSelect aria-label="Damage type" value={choices.damageType} onChange={choices.setDamageType} className="-ml-3 w-auto text-base" />
      </div>
      <Hint>{choices.fallFt === null ? 'The spell fills the dice. Empty dice: the trigger only tells you.' : 'The spell fills the dice.'}</Hint>
    </Block>
    {/* The save as a row, as the area card's (SaveRow); nothing works a trigger's DC out, so it is typed. */}
    <BlockRows>
      <SaveRow choices={choices} />
      <Row as="button" onClick={() => setRulesOpen(true)} className="w-full text-left" fill="hover:before:bg-fill" title="More trap rules" line={trapRulesLine(choices.trapRules, !!choices.saveAbility)} trailing={<ChevronRight aria-hidden="true" className="size-4 text-ink-muted" />} />
    </BlockRows>
    {rulesOpen && (
      <TrapRulesWindow rules={choices.trapRules} card={{ deals: !!dice, saveAbility: choices.saveAbility, saveDc: choices.saveDc, fallFt: choices.fallFt }} doors={doors} onDone={choices.setTrapRules} onClose={() => setRulesOpen(false)} />
    )}
    <DetectionFold choices={choices} />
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
      <Hint>Until triggered waits for ever. Rounds counts down on the round clock.</Hint>
    </Block>
    <BlockRows>
      <SettingsRow label="Hidden from players" hint="Only you see the square, until it fires.">
        <OnOff label="Hidden from players" checked={choices.hiddenFromPlayers} onChange={choices.setHiddenFromPlayers} />
      </SettingsRow>
      <SettingsRow label="Once only" hint="The trigger is gone after it fires.">
        <OnOff label="Once only" checked={choices.onceOnly} onChange={choices.setOnceOnly} />
      </SettingsRow>
    </BlockRows>
    <Block>
      <Hint>Click a square to place the trigger. When a creature steps on it, you get a card to resolve or skip it.</Hint>
    </Block>
  </>);
}
