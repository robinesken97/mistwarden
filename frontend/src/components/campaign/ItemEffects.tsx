// Added for Mistwarden on 2026-12-25.
// ============================================
// ItemEffects: the item editor's group "Effects" and the window that writes one (drawing /dev/flows?f=effects): a row for each
// effect in words, "Add effect" at the end. An item whose rules the app has by its name (the instance's mapping, the SRD's table)
// shows them as built in. They give way to effects of the item's own, as on the sheet (rules/effects/evaluate.ts), and the rows say so.
// ============================================

import { useId, useState, type ReactNode } from 'react';
import { dieOption } from '@/components/ui/DieButton';
import { nameOption, nameSymbol, withSymbol } from '@/components/ui/nameSymbol';
import { ChevronRight, Dices, Eye, Footprints, Heart, HeartPulse, KeyRound, PawPrint, Plus, Shield, ShieldCheck, Sparkles, Swords, Trash2, Zap } from 'lucide-react';
import { RingSymbol } from '@/components/common/ChangeList';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { Block, BlockRows, Hint } from '@/components/ui/Block';
import { Button } from '@/components/ui';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import IconButton from '@/components/ui/IconButton';
import { Select } from '@/components/ui/Input';
import NumberField from '@/components/ui/NumberField';
import { Row } from '@/components/ui/Row';
import { SCENE_SEG } from '@/components/ui/SettingsBlocks';
import { useFeatureMappingsQuery } from '@/hooks/useFeatureMappings';
import { cn } from '@/utils/cn';
import {
  BONUS_TARGETS, DICE, EFFECT_KINDS, NEW_EFFECT, ROLL_TARGETS, SET_TARGETS, SUMMON_NUMBERS, draftHealDealt, draftModifier, draftNatural1, draftPoison, effectDraft, effectLines, newEffect, newTrigger, takesDice, targetLabel, whenLabel, whenOptions, withModifier,
  type EffectDraft, type EffectKind, type EffectLine, type Option,
} from '@/utils/itemEffects';
import { ABILITY_LABELS, CREATURE_TYPES, type AbilityKey } from '@/utils/rules/fifthEdition';
import { DAMAGE_TYPES, EFFECTS_PER_SOURCE_MAX, EFFECT_CONDITIONS, SENSES, type Effect, type Modifier, type Trigger } from '@/utils/rules/effects/model';
import { builtInItemEffects } from '@/utils/rules/effects/resync';
import { EditorField, EditorHead, EditorSwitch, EditorWindow } from './EditorWindow';
import { DiceFields } from './ItemEditor';
import { RING_TONE } from '@/utils/spellKinds';
import { AREA_BOX, FIELD_BOX, NUMBER_BOX, SELECT_BOX } from './npcEditor/shared';

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function symbolOf(m: Modifier | null, on1?: EffectDraft, poison = false): ReactNode {
  if (poison) return <DamageTypeIcon type="poison" size={20} />;
  if (on1?.what === 'healDealt') return <HeartPulse aria-hidden="true" />;
  if (on1?.does === 'damage') return <DamageTypeIcon type={on1.type} size={20} />;
  if (on1?.does === 'condition') return nameSymbol(capital(on1.conditions[0]), { size: 20 });
  if (on1) return <Dices aria-hidden="true" />;
  if (m?.kind === 'resist' && m.damage.length === 1) return <DamageTypeIcon type={m.damage[0]} size={20} />;
  if (m?.kind === 'resist' || m?.kind === 'conditionImmunity') return <ShieldCheck aria-hidden="true" />;
  if (m?.kind === 'sense') return <Eye aria-hidden="true" />;
  if (m?.kind === 'summonBuff') return <PawPrint aria-hidden="true" />;
  if (m?.kind === 'itemGate') return <KeyRound aria-hidden="true" />;
  const target = m?.kind === 'bonus' || m?.kind === 'set' ? m.target : m?.kind === 'roll' ? `${m.on.kind}.` : '';
  const [group, key] = target.split('.');
  if (group === 'score') return <AbilityIcon ability={ABILITY_LABELS[key as AbilityKey].toLowerCase() as never} size={20} />;
  const Icon = { ac: Shield, save: ShieldCheck, check: Dices, skill: Dices, attack: Swords, damage: Swords, speed: Footprints, hpMax: Heart, initiative: Zap }[group] ?? Sparkles;
  return <Icon aria-hidden="true" />;
}

export function ItemEffects({ name, effects, onChange }: { name: string; effects: readonly Effect[]; onChange: (effects: Effect[]) => void }) {
  const mappings = useFeatureMappingsQuery().data ?? [];
  const [open, setOpen] = useState<EffectLine | 'new' | null>(null);
  const own = effectLines(effects);
  const builtIn = effectLines(builtInItemEffects(name, mappings));
  const full = effects.length >= EFFECTS_PER_SOURCE_MAX;
  const edited = open !== 'new' ? open : null;
  return (
    <>
      <Block>
        <EditorHead>Effects</EditorHead>
        <BlockRows>
          {builtIn.map((row, i) => (
            <Row key={`built-in-${i}`} off={own.length > 0} lead={<RingSymbol ring={RING_TONE[row.ring]}>{symbolOf(row.m, row.natural1, row.coats)}</RingSymbol>} title={row.title} tag="Built in"
              line={own.length > 0 ? 'Off while the item has effects of its own.' : row.line} />
          ))}
          {own.map((row) => {
            const title = row.damage ? <DiceTerm groups={[row.damage]} size={18} tap={false} /> : row.title;
            const parts = { lead: <RingSymbol ring={RING_TONE[row.ring]}>{symbolOf(row.m, row.natural1 ?? row.healDealt, row.coats)}</RingSymbol>, title, line: row.line };
            const key = `${row.effect}-${row.modifier}`;
            return (row.m && effectDraft(row.m)) || row.natural1 || row.healDealt || row.poison
              ? <Row key={key} as="button" className="w-full text-left" onClick={() => setOpen(row)} {...parts} trailing={<ChevronRight className="size-5 text-ink-muted" aria-hidden="true" />} />
              : <Row key={key} {...parts} trailing={<IconButton icon={Trash2} label={`Remove ${row.title}`} onClick={() => onChange(withModifier(effects, row, null))} />} />;
          })}
          {!full && (
            <Row as="button" className="w-full text-left" onClick={() => setOpen('new')} lead={<RingSymbol ring="border-dashed border-ink/22 text-ink-secondary"><Plus aria-hidden="true" /></RingSymbol>} title="Add effect"
              line={own.length + builtIn.length === 0 ? 'What the item does while equipped or attuned.' : undefined} />
          )}
        </BlockRows>
        {full && <Hint>{`An item has at most ${EFFECTS_PER_SOURCE_MAX} effects.`}</Hint>}
      </Block>
      {open && (
        <EffectWindow itemName={name} was={edited?.m ?? undefined} wasTrigger={edited?.natural1 ?? edited?.healDealt ?? edited?.poison} onClose={() => setOpen(null)}
          onSave={(made) => {
            // What waits for a natural 1 or a hit is a trigger, and everything else a modifier; an edit never turns one into the other.
            if ('kind' in made) onChange(edited ? withModifier(effects, edited, made) : [...effects, newEffect(made)]);
            else onChange(edited ? effects.map((e, i) => (i === edited.effect ? { ...e, trigger: made } : e)) : [...effects, newTrigger(made)]);
            setOpen(null);
          }}
          onRemove={edited ? () => { onChange(withModifier(effects, edited, null)); setOpen(null); } : undefined} />
      )}
    </>
  );
}

/** A select under its label. A stored value the list does not offer stands in it as one more, so that it is seen and kept. */
function Pick({ label, hint, list, value, other, onChange }: { label: string; hint?: string; list: readonly Option[]; value: string; other?: (value: string) => string; onChange: (v: string) => void }) {
  const hintId = useId();
  const options = list.some(([v]) => v === value) || !other ? list : [...list, [value, other(value)] as Option];
  return (
    <EditorField label={label} hint={hint} hintId={hintId}>
      <Select aria-label={label} aria-describedby={hint ? hintId : undefined} value={value} onChange={(e) => onChange(e.target.value)} className={SELECT_BOX} optionIcon={(v, closed) => nameOption()(options.find(([known]) => known === v)![1].replace(/ (save|score|checks)$/, ''), closed)}>
        {options.map(([v, words]) => <option key={v} value={v}>{words}</option>)}
      </Select>
    </EditorField>
  );
}

const SET_LIMITS = (stat: string): [min: number, max: number] => (stat.startsWith('speed.') ? [5, 300] : [1, 30]);

/** One effect: what, how much and when. `was`: the one edited. It is part of the item's form, which saves it. */
export function EffectWindow({ itemName, was, wasTrigger, start, onSave, onRemove, onClose }: {
  itemName: string;
  was?: Modifier;
  /** The natural 1, the healing on a hit or the poison edited. */
  wasTrigger?: EffectDraft;
  /** The fields a new one opens with (the dev page's states). */
  start?: Partial<EffectDraft>;
  onSave: (made: Modifier | Trigger) => void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<EffectDraft>(() => wasTrigger ?? (was && effectDraft(was)) ?? { ...NEW_EFFECT, ...start });
  const stored = was && effectDraft(was);
  // A choice that takes the picked "When" away sets it back: it would never count. One stored that the list does not offer stays with what it was stored for.
  const set = (patch: Partial<EffectDraft>) => setDraft((d) => {
    const next = { ...d, ...patch };
    const asStored = !!stored && (['what', 'stat', 'roll', 'dice', 'die', 'when'] as const).every((key) => next[key] === stored[key]);
    return asStored || next.what === 'conditionImmunity' || next.what === 'sense' || next.what === 'poison' || whenOptions(next).some(([v]) => v === next.when) ? next : { ...next, when: '[]' };
  });
  const made = draft.what === 'natural1' ? draftNatural1(draft) : draft.what === 'healDealt' ? draftHealDealt(draft) : draft.what === 'poison' ? draftPoison(draft) : draftModifier(draft, was);
  const missing = typeof made === 'string' ? made : null;
  const when = whenOptions(draft);
  const dice = takesDice(draft.stat);
  const box = (label: string, key: 'amount' | 'value' | 'feet' | 'dc' | 'minutes' | 'onWeapon' | 'pieces', min: number, max: number) => (
    <EditorField label={label} htmlFor={`${id}-${key}`}>
      <NumberField id={`${id}-${key}`} value={draft[key]} onChange={(n) => set({ [key]: n })} min={min} max={max} className={cn(NUMBER_BOX, 'w-full!')} />
    </EditorField>
  );
  return (
    <EditorWindow icon={Sparkles} title={was || wasTrigger ? 'Edit effect' : 'New effect'} subtitle={itemName.trim() || undefined} verb={was || wasTrigger ? 'Save' : 'Add'} values={draft} canSubmit={!missing} busy={false}
      onSubmit={() => { if (typeof made !== 'string') onSave(made); }} onClose={onClose}>
      <EditorHead>{wasTrigger ? EFFECT_KINDS.find(([kind]) => kind === wasTrigger.what)![1] : 'Effect'}</EditorHead>
      {!wasTrigger && <Pick label="What" list={was ? EFFECT_KINDS.filter(([kind]) => kind !== 'natural1' && kind !== 'healDealt' && kind !== 'poison') : EFFECT_KINDS} value={draft.what} onChange={(v) => set({ what: v as EffectKind })} />}
      {draft.what === 'natural1' && (<>
        <Block>
          <ChoiceSegments label="Does" value={draft.does} onChange={(does) => set({ does })} className={SCENE_SEG} options={[['damage', 'Damage'], ['condition', 'Condition'], ['text', 'Text']]} />
          <Hint>It happens to the holder on a Natural 1. A weapon counts its own attacks, a worn item any weapon attack.</Hint>
        </Block>
        {draft.does === 'damage' && (
          <DiceFields value={`${draft.dice}${draft.die}`} onChange={(v) => { const [, dice, die = ''] = /^(\d*)(d\d+)?$/.exec(v)!; set({ dice, die }); }}
            type={<EditorField label="Damage type"><DamageTypeSelect aria-label="Damage type" value={draft.type} onChange={(type) => type && set({ type })} className={SELECT_BOX} /></EditorField>} />
        )}
        {draft.does === 'text' && (
          <EditorField label="Text" htmlFor={`${id}-text`}>
            <textarea id={`${id}-text`} rows={3} maxLength={200} value={draft.text} onChange={(e) => set({ text: e.target.value })} className={AREA_BOX} />
          </EditorField>
        )}
      </>)}
      {draft.what === 'poison' && (<>
        <Hint>Whoever carries the item puts it on a weapon. A creature hit with it makes a Constitution save. A failed one brings poison damage, conditions or both.</Hint>
        <div>{box('Save DC', 'dc', 1, 30)}</div>
        <DiceFields value={`${draft.dice}${draft.die}`} onChange={(v) => { const [, dice, die = ''] = /^(\d*)(d\d+)?$/.exec(v)!; set({ dice, die }); }} />
        {draft.die !== '' && <EditorSwitch label="Half on a success" hint="A successful save takes half of the damage." checked={draft.half} onChange={(half) => set({ half })} />}
      </>)}
      {draft.what === 'healDealt' && (<>
        <ChoiceSegments label="Regains" value={draft.share} onChange={(share) => set({ share })} className={SCENE_SEG} options={[['all', 'All the damage'], ['half', 'Half of it']]} />
        <Pick label="Damage type" hint="A weapon counts its own hits, a worn item those of any attack." list={[['', 'Every type'], ...DAMAGE_TYPES.map((t) => [t, capital(t)] as Option)]} value={draft.only} onChange={(only) => set({ only: only as EffectDraft['only'] })} />
      </>)}
      {draft.what === 'summonBuff' && (<>
        <Block>
          <Hint className="mb-3">For the creatures its holder summons or that are bound to them. Write a number, PB, or a level such as Wizard level. Temporary hit points come as the creature arrives.</Hint>
          <div className="field-row grid grid-cols-2 gap-x-2 gap-y-6">
            {SUMMON_NUMBERS.map(([key, label]) => (
              <EditorField key={key} label={label} htmlFor={`${id}-${key}`}>
                <input id={`${id}-${key}`} type="text" maxLength={80} placeholder="None" value={draft.gives[key]} onChange={(e) => set({ gives: { ...draft.gives, [key]: e.target.value } })} className={cn(FIELD_BOX, 'w-full min-w-0')} />
              </EditorField>
            ))}
          </div>
        </Block>
        <EditorSwitch label="Magical attacks" hint="Their weapon attacks count as magical." checked={draft.magical} onChange={(magical) => set({ magical })} />
        <EditorField label="Summoned with" htmlFor={`${id}-spells`}>
          <input id={`${id}-spells`} type="text" maxLength={300} placeholder="Any spell" value={draft.spells} onChange={(e) => set({ spells: e.target.value })} className={cn(FIELD_BOX, 'w-full min-w-0')} />
        </EditorField>
        <EditorField label="Creature types">
          <Select multiple menuColumns={2} optionIcon={nameOption()} aria-label="Creature types" value={draft.types} display={draft.types.map(capital).join(', ') || 'Any'} className={SELECT_BOX}
            onChange={(e) => set({ types: Array.from(e.target.selectedOptions, (o) => o.value) })}>
            {CREATURE_TYPES.map((t) => <option key={t} value={t}>{capital(t)}</option>)}
          </Select>
        </EditorField>
      </>)}
      {draft.what === 'itemGate' && (<>
        <EditorField label="Classes" hint="With commas between them." hintId={`${id}-commas`} htmlFor={`${id}-classes`}>
          <input id={`${id}-classes`} aria-describedby={`${id}-commas`} type="text" maxLength={300} placeholder="Any class" value={draft.classes} onChange={(e) => set({ classes: e.target.value })} className={cn(FIELD_BOX, 'w-full min-w-0')} />
        </EditorField>
        <EditorField label="From level" htmlFor={`${id}-minLevel`}>
          <input id={`${id}-minLevel`} inputMode="numeric" maxLength={2} placeholder="Any" value={draft.minLevel} onChange={(e) => { const n = e.target.value.replace(/\D/g, ''); set({ minLevel: Number(n) > 20 ? '20' : n }); }} className={cn(NUMBER_BOX, 'w-full!')} />
        </EditorField>
        <EditorSwitch label="Attunement" hint="Spells cast from it need it too." checked={draft.attuned} onChange={(attuned) => set({ attuned })} />
      </>)}
      {draft.what === 'bonus' && (<>
        <Pick label="To" list={BONUS_TARGETS} value={draft.stat} other={targetLabel} onChange={(stat) => set({ stat, ...(!takesDice(stat) && { dice: '', die: '' }) })} />
        <Block>
          <div className="field-row grid grid-cols-3 items-start gap-x-2">
            {box('Amount', 'amount', -100, 100)}
            {dice && (<>
              <EditorField label="Dice" htmlFor={`${id}-dice`}>
                <input id={`${id}-dice`} inputMode="numeric" maxLength={2} placeholder="0" value={draft.dice} onChange={(e) => set({ dice: e.target.value.replace(/\D/g, '') })} className={cn(NUMBER_BOX, 'w-full!')} />
              </EditorField>
              <EditorField label="Die">
                {/* A die chosen with no number yet is one of them, as in the item's damage. */}
                <Select aria-label="Die" optionIcon={dieOption} value={draft.die} onChange={(e) => set(e.target.value ? { die: e.target.value, dice: draft.dice || '1' } : { die: '', dice: '' })} className={SELECT_BOX}>
                  <option value="">None</option>
                  {DICE.map((d) => <option key={d} value={d}>{d}</option>)}
                </Select>
              </EditorField>
            </>)}
          </div>
          <Hint>{dice ? 'The dice come on top. Below zero for a penalty.' : 'Below zero for a penalty.'}</Hint>
        </Block>
      </>)}
      {draft.what === 'set' && (<>
        <Pick label="To" list={SET_TARGETS} value={draft.setStat} other={targetLabel} onChange={(setStat) => set({ setStat, value: Math.min(SET_LIMITS(setStat)[1], Math.max(SET_LIMITS(setStat)[0], draft.value)) })} />
        <div>{box(draft.setStat.startsWith('speed.') ? 'Feet' : 'Value', 'value', ...SET_LIMITS(draft.setStat))}</div>
        <EditorSwitch label="Only if higher" hint="Nothing changes where the number is higher already." checked={draft.ifHigher} onChange={(ifHigher) => set({ ifHigher })} />
      </>)}
      {draft.what === 'roll' && (<>
        <ChoiceSegments label="Roll" value={draft.mode} onChange={(mode) => set({ mode })} className={SCENE_SEG} options={[['adv', withSymbol('Advantage', 'Advantage')], ['dis', withSymbol('Disadvantage', 'Disadvantage')]]} />
        <Pick label="To" list={ROLL_TARGETS} value={draft.roll} onChange={(roll) => set({ roll })} />
      </>)}
      {draft.what === 'resist' && (<>
        <ChoiceSegments label="Level" value={draft.level} onChange={(level) => set({ level })} className={SCENE_SEG}
          options={[['resistance', 'Resistance'], ['immunity', 'Immunity'], ['vulnerability', 'Vulnerability']]} />
        <EditorField label="Damage type"><DamageTypeSelect aria-label="Damage type" value={draft.type} onChange={(type) => type && set({ type })} className={SELECT_BOX} /></EditorField>
      </>)}
      {(draft.what === 'conditionImmunity' || draft.what === 'poison' || (draft.what === 'natural1' && draft.does === 'condition')) && (
        <EditorField label="Conditions">
          <Select multiple menuColumns={2} optionIcon={nameOption()} aria-label="Conditions" value={draft.conditions} display={draft.conditions.map(capital).join(', ') || 'None'} className={SELECT_BOX}
            onChange={(e) => set({ conditions: Array.from(e.target.selectedOptions, (o) => o.value) })}>
            {EFFECT_CONDITIONS.map((c) => <option key={c} value={c}>{capital(c)}</option>)}
          </Select>
        </EditorField>
      )}
      {draft.what === 'poison' && (<>
        {draft.conditions.length > 0 && (<>
          <div>{box('Minutes the conditions last', 'minutes', 0, 1440)}</div>
          <Hint>0 lasts until you end it.</Hint>
          <EditorSwitch label="Saves again each turn" hint="A success at the end of its turn ends the conditions." checked={draft.again} onChange={(again) => set({ again })} />
          <Pick label="Save failed by 5 or more" hint="What it adds." list={[['', 'Nothing more'], ...EFFECT_CONDITIONS.filter((c) => !draft.conditions.includes(c)).map((c) => [c, capital(c)] as Option)]} value={draft.deep} other={capital} onChange={(deep) => set({ deep })} />
        </>)}
        <Block>
          <div className="field-row grid grid-cols-2 items-start gap-x-2">
            {box('Minutes on the weapon', 'onWeapon', 0, 1440)}
            {box('Pieces of ammunition', 'pieces', 1, 20)}
          </div>
          <Hint>0 minutes stays until the weapon hits. One dose covers a weapon or this many pieces of ammunition.</Hint>
        </Block>
      </>)}
      {draft.what === 'sense' && (
        <div className="field-row grid grid-cols-2 items-start gap-x-2">
          <Pick label="Sense" list={SENSES.map((s) => [s, capital(s)] as Option)} value={draft.sense} onChange={(v) => set({ sense: v as EffectDraft['sense'] })} />
          {box('Feet', 'feet', 5, 300)}
        </div>
      )}
      {when.length > 1 && <Pick label="When" hint="It counts only then." list={when} value={draft.when} other={whenLabel} onChange={(v) => set({ when: v })} />}
      {onRemove && <Button type="button" variant="soft" className="h-11 w-full text-danger-ink!" icon={Trash2} onClick={onRemove}>Remove</Button>}
      {missing && <p role="status" className="text-sm text-ink-muted">{missing}</p>}
    </EditorWindow>
  );
}
