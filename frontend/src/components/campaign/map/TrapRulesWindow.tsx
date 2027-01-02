// Added for Mistwarden on 2026-12-26.
/**
 * The window behind "More trap rules" on the trigger card (approved drawing /dev/flows?f=trap): what a trap does beyond
 * one save and one damage. It works on a copy: Done takes it over, Cancel leaves the trap as it was. Nothing is sent
 * from here; the trap goes to the server as it is placed (trapRules.ts trapRuleFields).
 */

import { Fragment, useState, type ReactNode } from 'react';
import { Bomb, Crosshair } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import { Select } from '@/components/ui/Input';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import NumberField from '@/components/ui/NumberField';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import FoldHead from '@/components/campaign/npcEditor/FoldHead';
import { NUMBER_BOX } from '@/components/campaign/npcEditor/shared';
import { AREA_LIMITS } from '@/constants/areaLimits';
import { ABILITY_KEYS, ABILITY_LABELS, type AbilityKey } from '@/utils/rules/fifthEdition';
import { EFFECT_CONDITIONS, type EffectCondition } from '@/utils/rules/effects/model';
import { GHOST_IN_ROW } from './cardParts';
import { DICE_BOX } from './SpellAreaCard';
import { attackWords, conditionWords, extraWords, hasBurst, setOffWords, turnWords, spellLevelMax, spellWords, trapRulesProblem, type TrapCard, type TrapRules } from './trapRules';
import { nameOption, slotPart, symbolPart } from '@/components/ui/nameSymbol';
import DiceTerm from '@/components/ui/DiceTerm';
import RuleText from '@/components/ui/RuleText';
import type { Ability } from '@/utils/levelUp';
import { cn } from '@/utils/cn';
import DcPart, { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import { useUnsaved } from '@/components/common/useUnsaved';

const capitalised = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const ON_SAVE = [['half', 'Half'], ['none', 'None'], ['full', 'Full']] as const;
/** Names of any length (a door's label) wrap inside the row. */
const WIDE = `${GHOST_IN_ROW} max-w-44 [--select-col:11rem]`;

/** A number box with its unit or sign beside it, so that every figure says what it is. */
function Num({ label, value, onChange, onSettle, unit, before, min = 0, max }: { label: string; value: number; onChange: (n: number) => void; onSettle?: (n: number) => void; unit?: ReactNode; before?: ReactNode; min?: number; max?: number }) {
  return (
    <span className="flex items-center gap-1.5">
      {before && <span className="text-sm text-ink-muted">{before}</span>}
      <NumberField value={value} onChange={onChange} onSettle={onSettle} min={min} max={max} aria-label={label} className={`${NUMBER_BOX} w-14`} />
      {unit && <span className="text-sm text-ink-muted">{unit}</span>}
    </span>
  );
}

function AbilitySelect({ label, value, onChange, none }: { label: string; value: AbilityKey | null; onChange: (ability: AbilityKey | null) => void; none?: boolean }) {
  return (
    <Select aria-label={label} value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as AbilityKey | null)} optionIcon={nameOption('ability')} className={cn(WIDE, !value && 'pl-8.5!')}>
      {none && <option value="">None</option>}
      {ABILITY_KEYS.map((a) => <option key={a} value={a} data-hint={ABILITY_LABELS[a]}>{a.toUpperCase()}</option>)}
    </Select>
  );
}

function ConditionSelect({ label, value, not, onChange }: { label: string; value: EffectCondition | null; /** The other one: a trap gives each once. */ not: EffectCondition | null; onChange: (condition: EffectCondition | null) => void }) {
  return (
    <Select aria-label={label} value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as EffectCondition | null)} optionIcon={nameOption()} /* "None" keeps the symbol's place, so the words of both rows share one line. */ className={cn(WIDE, !value && 'pl-8.5!')}>
      <option value="">None</option>
      {EFFECT_CONDITIONS.filter((c) => c !== not).map((c) => <option key={c} value={c}>{capitalised(c)}</option>)}
    </Select>
  );
}

const SYMBOL = { 'aria-hidden': true, className: `mr-1 inline-block size-4 ${ICON_ON_CAPS_16}` } as const;

/** The card row's second line: what is set, as the window's heads say it, else what the window holds. */
export function TrapRulesLine({ rules: r, saves }: { rules: TrapRules; saves: boolean }) {
  const conditions = [r.condition, r.always].filter((c) => !!c).map((c) => capitalised(c!));
  const setOff = r.setOffBy === 'enter' ? '' : setOffWords({ ...r, burstFt: 0 });
  const parts: ReactNode[] = [
    r.attacks && <><Crosshair {...SYMBOL} /><span className="sr-only">Attack </span>{attackWords(r)}</>,
    saves && r.onSave !== 'half' && (r.onSave === 'none' ? 'No damage on a save' : 'Full damage on a save'),
    !!r.extraDice.trim() && <DiceTerm groups={[{ expression: r.extraDice.trim(), type: r.extraType }]} size={18} tap={false} fontSpace />,
    ...conditions.map((name) => symbolPart(name, name)),
    !!conditions.length && !!r.escapeAbility && <DcPart save dc={r.escapeDc} ability={ABILITY_LABELS[r.escapeAbility].toLowerCase() as Ability} />,
    setOff && capitalised(setOff),
    hasBurst(r) && r.burstFt > 0 && <RuleText text={`Burst ${r.burstFt}\u00a0ft`} />,
    r.acts && turnWords(r.turn),
    r.spellName.trim(),
  ].filter(Boolean);
  if (!parts.length) return 'Attack, condition, set off by, stored spell';
  return <span className="library-row-parts">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>;
}

/** The head's summary of the condition: each with its symbol, the escape as "[save] DC 12 [ability] STR". */
function conditionHead(r: TrapRules): ReactNode {
  const names = [r.condition, r.always].filter((c) => !!c).map((c) => c!.charAt(0).toUpperCase() + c!.slice(1));
  if (!names.length) return conditionWords(r);
  return (
    <>
      {names.map((name, i) => <Fragment key={name}>{i > 0 && ', '}{symbolPart(name, name)}</Fragment>)}
      {r.escapeAbility && <>, <DcPart save dc={r.escapeDc} ability={ABILITY_LABELS[r.escapeAbility].toLowerCase() as Ability} /></>}
    </>
  );
}

export default function TrapRulesWindow({ rules, card, doors, onDone, onClose }: {
  rules: TrapRules;
  card: TrapCard;
  /** The map's doors, for a trap that one sets off. */
  doors: ReadonlyArray<{ id: string; name: string }>;
  onDone: (rules: TrapRules) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(rules);
  const set = (change: Partial<TrapRules>) => setDraft((r) => ({ ...r, ...change }));
  const attack = (change: Partial<TrapRules['attack']>) => setDraft((r) => ({ ...r, attack: { ...r.attack, ...change } }));
  const problem = trapRulesProblem(draft, card);
  const { condition, always } = draft;
  const unsaved = useUnsaved(JSON.stringify(draft) !== JSON.stringify(rules), onClose);
  return (
    <Modal
      open onClose={unsaved.close} title="Trap rules" icon={Bomb} size="sm" phoneSheet fitContent
      footer={<>
        <Button type="button" variant="soft" onClick={unsaved.close}>Cancel</Button>
        <Button type="button" variant="soft-accent" disabled={problem !== null} onClick={() => { onDone(draft); onClose(); }}>Done</Button>
      </>}
    >
      {unsaved.dialog}
      <div className="-mx-4 min-h-0 overflow-y-auto px-4 pb-1.5">
        <ChoiceSegments label="Damage on a made save" value={draft.onSave} options={ON_SAVE} onChange={(onSave) => set({ onSave })} className="fields-mid" />
        <FoldHead title="Attack" value={draft.attacks ? <><Crosshair {...SYMBOL} />{attackWords(draft)}</> : attackWords(draft)}>
          <div>
            <SettingsRow label="It attacks" hint="Rolled against Armor Class when it fires."><OnOff label="It attacks" checked={draft.attacks} onChange={(attacks) => set({ attacks })} /></SettingsRow>
            {draft.attacks && (
              <>
                <SettingsRow label="Attack bonus"><Num label="Attack bonus" value={draft.attack.bonus} onChange={(bonus) => attack({ bonus })} before={draft.attack.bonus < 0 ? undefined : '+'} min={AREA_LIMITS.minAttackBonus} max={AREA_LIMITS.maxAttackBonus} /></SettingsRow>
                <SettingsRow label="Attacks"><Num label="Number of attacks" value={draft.attack.count} onChange={(count) => attack({ count })} min={1} max={AREA_LIMITS.maxAttacks} /></SettingsRow>
                <ChoiceSegments className="mt-3" label="At" value={draft.attack.targets} options={[['trigger', 'Who set it off'], ['random', 'Random creatures']]} onChange={(targets) => attack({ targets })} />
                {draft.attack.targets === 'random' && <SettingsRow label="Within"><Num label="Within feet of the trap" value={draft.attack.rangeFt} onChange={(rangeFt) => attack({ rangeFt })} unit="ft" min={AREA_LIMITS.minSizeFt} max={AREA_LIMITS.maxSizeFt} /></SettingsRow>}
              </>
            )}
          </div>
        </FoldHead>
        <FoldHead title="Extra damage" value={draft.extraDice.trim()
          ? <DiceTerm groups={[{ expression: draft.extraDice.trim(), type: draft.extraType }]} size={18} tap={false} fontSpace />
          : extraWords(draft)}>
          <div>
            <SettingsRow label="Dice and type">
              <span className="flex items-center gap-2">
                <input type="text" aria-label="Extra damage dice" value={draft.extraDice} onChange={(e) => set({ extraDice: e.target.value })} placeholder="2d6" spellCheck={false} autoComplete="off" className={DICE_BOX} />
                <DamageTypeSelect aria-label="Extra damage type" value={draft.extraType} onChange={(extraType) => set({ extraType })} className="w-auto text-base" />
              </span>
            </SettingsRow>
            <ChoiceSegments className="mt-3" label="On a made save" value={draft.extraOnSave} options={ON_SAVE} onChange={(extraOnSave) => set({ extraOnSave })} />
          </div>
        </FoldHead>
        <FoldHead title="Condition" value={conditionHead(draft)}>
          <div>
            <SettingsRow label="On a failed save"><ConditionSelect label="Condition on a failed save" value={condition} not={always} onChange={(c) => set({ condition: c })} /></SettingsRow>
            <SettingsRow label="In any case" hint="Also after a made save."><ConditionSelect label="Condition in any case" value={always} not={condition} onChange={(c) => set({ always: c })} /></SettingsRow>
            {condition && (
              <>
                <ChoiceSegments className="mt-3" label="Ends" value={draft.lasts} options={[['removed', 'By hand'], ['rounds', 'Rounds'], ['save', 'A save']]} onChange={(lasts) => set({ lasts })} />
                {draft.lasts === 'rounds' && <SettingsRow label="Rounds"><Num label="Rounds the condition lasts" value={draft.rounds} onChange={(rounds) => set({ rounds })} min={1} max={AREA_LIMITS.maxRounds} /></SettingsRow>}
                {draft.lasts === 'save' && <SettingsRow label="Save that ends it"><AbilitySelect label="Save that ends it" value={draft.lastsSave} onChange={(lastsSave) => lastsSave && set({ lastsSave })} /></SettingsRow>}
              </>
            )}
            {(condition || always) && (
              // The one check a trap has is for the condition no save prevents, where it gives both (backend areaConditions.ts trapEscape).
              <SettingsRow label="Escape" hint={condition && always ? `To get free of ${always}.` : 'To get free.'}>
                <AbilitySelect label="Escape ability" value={draft.escapeAbility} none onChange={(escapeAbility) => set({ escapeAbility })} />
              </SettingsRow>
            )}
            {(condition || always) && draft.escapeAbility && (
              <SettingsRow label="Escape DC"><Num label="Escape DC" value={draft.escapeDc} onChange={(escapeDc) => set({ escapeDc })} min={AREA_LIMITS.minTrapDc} max={AREA_LIMITS.maxTrapDc} /></SettingsRow>
            )}
          </div>
        </FoldHead>
        <FoldHead title="Set off by" value={<RuleText text={setOffWords(draft)} />}>
          <div>
            <ChoiceSegments label="Set off by" hideLabel value={draft.setOffBy} options={[['enter', 'A step'], ['door', 'A door'], ['manual', 'By hand']]} onChange={(setOffBy) => set({ setOffBy })} />
            {draft.setOffBy === 'door' && (
              <SettingsRow label="Door" hint={doors.length ? 'Fires when it is opened.' : 'This scene has no door.'}>
                <Select aria-label="Door" value={draft.doorId ?? ''} disabled={!doors.length} onChange={(e) => set({ doorId: e.target.value || null })} className={WIDE}>
                  <option value="">Choose</option>
                  {doors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </Select>
              </SettingsRow>
            )}
            {hasBurst(draft) && <SettingsRow label="Burst" hint="Everyone this close is hit. 0: only who set it off."><Num label="Burst radius in feet" value={draft.burstFt} onChange={(burstFt) => set({ burstFt })} onSettle={(ft) => set({ burstFt: ft === 0 ? 0 : Math.max(AREA_LIMITS.minSizeFt, ft) })} unit="ft" max={AREA_LIMITS.maxSizeFt} /></SettingsRow>}
          </div>
        </FoldHead>
        <FoldHead title="In the initiative order" value={draft.acts ? turnWords(draft.turn) : 'no'}>
          <div>
            <SettingsRow label="Acts by itself" hint="In every round of a fight, on whoever is in it. It then stays on the scene."><OnOff label="Acts by itself" checked={draft.acts} onChange={(acts) => set({ acts })} /></SettingsRow>
            {draft.acts && (
              <>
                <SettingsRow label="Initiative" hint="After everyone with the same number."><Num label="Initiative of the trap" value={draft.turn.initiative} onChange={(initiative) => set({ turn: { ...draft.turn, initiative } })} min={AREA_LIMITS.minTrapInitiative} max={AREA_LIMITS.maxTrapInitiative} /></SettingsRow>
                <SettingsRow label="Actions each round"><Num label="Actions each round" value={draft.turn.actions} onChange={(actions) => set({ turn: { ...draft.turn, actions } })} min={1} max={AREA_LIMITS.maxTrapActions} /></SettingsRow>
              </>
            )}
          </div>
        </FoldHead>
        <FoldHead title="Stored spell" value={spellWords(draft)}>
          <div>
            <SettingsRow label="Spell" hint="Its card names it when it fires, for you to cast."><input type="text" aria-label="Stored spell" value={draft.spellName} onChange={(e) => set({ spellName: e.target.value })} maxLength={AREA_LIMITS.maxStoredSpellNameLength} placeholder="Hold Person" autoComplete="off" className={`${DICE_BOX} w-40!`} /></SettingsRow>
            <SettingsRow label="Spell level"><Num label="Spell level" value={draft.spellLevel} onChange={(spellLevel) => set({ spellLevel })} min={AREA_LIMITS.minStoredSpellLevel} max={spellLevelMax(draft.glyphSlot)} /></SettingsRow>
            <SettingsRow label={slotPart('Glyph slot')} hint="3 to 9. Holds a spell up to this level."><Num label="Glyph slot level" value={draft.glyphSlot} onChange={(glyphSlot) => set({ glyphSlot })} onSettle={(glyphSlot) => set({ glyphSlot, spellLevel: Math.min(draft.spellLevel, spellLevelMax(glyphSlot)) })} min={AREA_LIMITS.minGlyphSlotLevel} max={AREA_LIMITS.maxGlyphSlotLevel} /></SettingsRow>
          </div>
        </FoldHead>
        {problem && <Hint role="alert" className="mt-4 text-danger-ink">{problem}</Hint>}
      </div>
    </Modal>
  );
}
