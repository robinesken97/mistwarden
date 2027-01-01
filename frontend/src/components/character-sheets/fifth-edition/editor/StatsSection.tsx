// Added for Mistwarden on 2026-12-25.
// The sheet editor's "Stats" section: abilities, saves, combat numbers, hit points and dice, states, passive senses.

import { originWords } from '@/utils/originWords';
import { useState } from 'react';
import { Footprints, Heart, Shield, Zap } from 'lucide-react';
import type { FifthEditionSavingThrows, FifthEditionStats } from '@/types/game-systems';
import { DieIcon } from '@/components/ui';
import type { DieFace } from '@/utils/rollFormula';
import AbilityIcon from '@/components/ui/AbilityIcon';
import NumberField from '@/components/ui/NumberField';
import ProficiencyPip from '@/components/ui/ProficiencyPip';
import CheckChip from '@/components/ui/CheckChip';
import StateIcon from '@/components/ui/StateIcon';
import { Select } from '@/components/ui/Select';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { Block, Hint } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { EditorHead, EditorSwitch } from '@/components/campaign/EditorWindow';
import { NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { conditionState } from '@/utils/tokenStates';
import { FIFTH_EDITION_CONDITIONS } from '@/utils/conditions';
import { inspirationCount } from '@/utils/inspiration';
import { hitDiceMaximum, hitDieExpression } from '@/utils/hitDice';
import { abilityCode } from '@/utils/libraryRowMeta';
import {
  MAX_BONUS_OVERRIDE, MIN_BONUS_OVERRIDE, exhaustionEffects, formatModifier,
  fifthEditionArmorClass, fifthEditionSpeed,
} from '@/utils/rules/fifthEdition';
import { FIFTH_EDITION_DARKVISION_FEET_MAX, FIFTH_EDITION_HIT_DIE_MAX, SHEET_SHORT_TEXT_MAX } from '@/constants/sheetLimits';
import BackTo from '@/components/ui/BackTo';
import { classGivesSave, defaultHitDice, defaultHitPointMaximum, speciesDefaults } from '@/utils/sheetDefaults';
import { cn } from '@/utils/cn';
import ListLimitNote, { listIsFull } from '../../ListLimitNote';
import { PROFICIENCY_ICON, SKILL_ICONS } from '../components/skillIcons';
import { AddRow, classIcon, ListRow, NoRows, NumberEntry, TextEntry, Worked, type EditorForm } from './shared';

const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;
const FACES: readonly number[] = [4, 6, 8, 10, 12, 20];
// Exhaustion has its own track with six levels.
const CONDITIONS = FIFTH_EDITION_CONDITIONS.filter((name) => name !== 'Exhausted');
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const short = (ability: string) => abilityCode(capital(ability));
const TRIM = '[text-box:trim-both_cap_alphabetic]';

interface Props {
  form: EditorForm;
  levelBonus: number;
  initiativeModifier: number;
  passivePerception: number;
  passiveOtherBonusMin: number;
  exhaustion: number;
}

export default function StatsSection({ form, levelBonus, initiativeModifier, passivePerception, passiveOtherBonusMin, exhaustion }: Props) {
  const { data, errors, update, fieldError, newRow, opened, library } = form;
  const [openDie, setOpenDie] = useState<number | null>(null);
  const hitDice = data.hitDice ?? [];
  // A stored condition the menu does not list (an old "exhausted") stays as a row of its own, so it can be taken off.
  const held = data.conditions ?? [];
  const known = CONDITIONS.map((name) => ({ label: name, value: held.find((c) => c.toLowerCase() === name.toLowerCase()) ?? name.toLowerCase() }));
  const own = held.filter((c) => !known.some((k) => k.value === c));
  const labelOf = (value: string) => known.find((k) => k.value === value)?.label ?? value;
  const ac = fifthEditionArmorClass(data);
  const walk = fifthEditionSpeed(data);
  const armorClass = ac.value ?? data.armorClass;
  const speed = walk.value ?? data.speed;
  // A typed number stays whatever is worn: the way back stands for as long as it is one, where the sheet can work it out.
  const workedOut = (stat: typeof ac, min: number) => (stat.mode === 'manual' && stat.computed && !stat.incomplete ? Math.max(min, stat.computed.total) : undefined);
  const workedAc = workedOut(ac, 1);
  const workedSpeed = workedOut(walk, 0);
  const species = speciesDefaults(data, library);
  const maximum = defaultHitPointMaximum(data, library);

  return (
    <>
      <EditorHead>Ability scores</EditorHead>
      <Block>
        <div className="field-row grid grid-cols-6 gap-x-2">
          {ABILITIES.map((ability) => {
            const stat = data.stats?.[ability as keyof FifthEditionStats];
            return (
              <div key={ability} className="min-w-0 text-center">
                <FieldLabel as="div" className="mb-3 justify-center!">
                  <span className="flex flex-col items-center gap-1">
                    <AbilityIcon ability={ability} size={14} />
                    <span className={cn(TRIM, 'text-xs font-bold tracking-[.05em]')}>{short(ability)}</span>
                  </span>
                </FieldLabel>
                <NumberField aria-label={`${capital(ability)} score`} min={1} max={30} fallback={10} value={stat?.score ?? 10}
                  onChange={(value) => update(`stats.${ability}.score`, value)} aria-invalid={errors[`stats.${ability}`] ? true : undefined}
                  className={cn(NUMBER_BOX, 'w-full px-1!', errors[`stats.${ability}`] && 'border-danger-ink!')} />
                <p data-modifier={ability} className={cn(TRIM, 'mt-3 text-sm text-ink-muted')}>{formatModifier(stat?.modifier ?? 0)}</p>
              </div>
            );
          })}
        </div>
        {ABILITIES.filter((ability) => errors[`stats.${ability}`]).map((ability) => <div key={ability}>{fieldError(`stats.${ability}`)}</div>)}
      </Block>

      <NumberEntry label="Proficiency Bonus" id="fifth-edition-proficiency-bonus" icon={<PROFICIENCY_ICON />} min={2} max={6} fallback={2} value={data.proficiencyBonus}
        onChange={(value) => update('proficiencyBonus', value)}>
        {data.proficiencyBonus !== levelBonus && (
          <Block>
            <Hint>{`Level ${data.level} gives ${formatModifier(levelBonus)}.`}</Hint>
            <BackTo to={formatModifier(levelBonus)} label="Proficiency Bonus" onClick={() => update('proficiencyBonus', levelBonus)} />
          </Block>
        )}
      </NumberEntry>
      <EditorSwitch label="Inspiration" hint="Your DM gives it. Switch it on when you get it and off when you have used it." checked={inspirationCount(data.inspiration) > 0}
        onChange={(on) => update('inspiration', on ? Math.max(1, inspirationCount(data.inspiration)) : 0)} />

      <RowGroup title="Saving throws" note="Worked out from your ability scores and proficiency. The box beside each one is for anything else that adds to it, such as Aura of Protection or a Ring of Protection.">
        <div aria-hidden="true" className="flex justify-end gap-3 pb-2 text-xs text-ink-muted">
          <span className="w-14 text-center">Other</span><span className="w-10 text-center">Bonus</span>
        </div>
        {ABILITIES.map((ability) => {
          const save = data.savingThrows?.[ability as keyof FifthEditionSavingThrows];
          const on = !!save?.proficient;
          const was = classGivesSave(data, ability, library) || !!opened.savingThrows?.[ability as keyof FifthEditionSavingThrows]?.proficient;
          const back = [
            ...(on !== was ? [<BackTo key="prof" to={was ? 'proficient' : 'not proficient'} label={`${capital(ability)} save`} onClick={() => update(`savingThrows.${ability}.proficient`, was)} />] : []),
            ...(save?.otherBonus ? [<BackTo key="other" to={0} label={`other bonus to ${capital(ability)} saves`} onClick={() => update(`savingThrows.${ability}.otherBonus`, 0)} />] : []),
          ];
          return (
            <Row key={ability}
              line={back.length > 0 && <span className="flex flex-wrap gap-2 [&>button]:text-sm!">{back}</span>}
              title={<span className="flex items-center gap-2">
                <button type="button" id={`save-${ability}`} aria-pressed={on} aria-label={`${capital(ability)} save proficiency`}
                  onClick={() => update(`savingThrows.${ability}.proficient`, !on)}
                  className="relative grid size-4 shrink-0 cursor-pointer place-items-center rounded-full after:absolute after:-inset-3.5 focus-visible:outline-2 focus-visible:outline-brand">
                  <ProficiencyPip level={on ? 'proficient' : 'none'} ring />
                </button>
                <AbilityIcon ability={ability} size={18} className="shrink-0 text-ink-secondary" />
                <span className={cn(TRIM, 'min-w-0')}>{capital(ability)}</span>
              </span>}
              trailing={<>
                <NumberField min={MIN_BONUS_OVERRIDE} max={MAX_BONUS_OVERRIDE} fallback={0} value={save?.otherBonus ?? 0}
                  aria-label={`Other bonus to ${capital(ability)} saves`} title="Other bonus"
                  onChange={(value) => update(`savingThrows.${ability}.otherBonus`, value)} className={cn(NUMBER_BOX, 'w-14 px-1!')} />
                <span className={cn(TRIM, 'w-10 shrink-0 text-center text-base', on ? 'font-bold text-brand-ink' : 'text-ink')}>{formatModifier(save?.bonus ?? 0)}</span>
              </>} />
          );
        })}
      </RowGroup>

      <EditorHead>Combat</EditorHead>
      <div className="field-row grid grid-cols-3 gap-x-2">
        <NumberEntry label="Armor Class" id="fifth-edition-armor-class" icon={<Shield />} min={1} fallback={10} value={armorClass}
          onChange={(value) => { update('armorClass', value); update('acMode', 'manual'); }}>
          {fieldError('armorClass')}
        </NumberEntry>
        <NumberEntry label="Speed (ft)" id="fifth-edition-speed" icon={<Footprints />} min={0} fallback={30} value={speed}
          onChange={(value) => { update('speed', value); update('speedMode', 'manual'); }} />
        <Worked label="Initiative" id="fifth-edition-initiative-label" icon={<Zap />} value={formatModifier(initiativeModifier)}
          title={`Dexterity ${formatModifier(data.stats?.dexterity?.modifier ?? 0)}, other ${formatModifier(data.initiativeBonus ?? 0)}`} />
      </div>
      {(workedAc !== undefined || workedSpeed !== undefined) && (
        <Block>
          <Hint>{`${workedAc !== undefined && workedSpeed !== undefined ? 'Armor Class and Speed are' : workedAc !== undefined ? 'Armor Class is' : 'Speed is'} typed by hand and no longer ${workedAc !== undefined && workedSpeed !== undefined ? 'follow' : 'follows'} what you wear.`}</Hint>
          <div className="flex flex-wrap justify-center gap-2">
            {workedAc !== undefined && <BackTo to={`Armor Class ${workedAc}`} onClick={() => { update('armorClass', workedAc); update('acMode', 'computed'); }} />}
            {workedSpeed !== undefined && <BackTo to={`Speed ${workedSpeed} ft`} onClick={() => { update('speed', workedSpeed); update('speedMode', 'computed'); }} />}
          </div>
        </Block>
      )}
      <NumberEntry label="Base walking speed (ft)" id="fifth-edition-base-speed" icon={<Footprints />} min={0} max={200} fallback={null}
        value={data.baseSpeed} onChange={(value) => update('baseSpeed', value)}
        hint={`What your ${originWords(library.edition).one} gives. Speed above is this number after armor and whatever else changes it.`}>
        {species?.speed !== undefined && data.baseSpeed !== undefined && data.baseSpeed !== species.speed && (
          <BackTo to={species.speed} label="Base walking speed" onClick={() => update('baseSpeed', species.speed)} />
        )}
      </NumberEntry>
      <NumberEntry label="Initiative — other bonus" id="initiative-other-bonus" icon={<Zap />} min={MIN_BONUS_OVERRIDE} max={MAX_BONUS_OVERRIDE} fallback={0}
        value={data.initiativeBonus ?? 0} onChange={(value) => update('initiativeBonus', value)}
        hint="A feat that adds to initiative and anything else beyond your Dexterity modifier. Jack of All Trades and Remarkable Athlete are worked out from your features: do not type them here.">
        {!!data.initiativeBonus && <BackTo to={0} label="Initiative, other bonus" onClick={() => update('initiativeBonus', 0)} />}
      </NumberEntry>
      <EditorSwitch label="Advantage on initiative"
        hint="Initiative rolls two d20s and keeps the higher. A level of exhaustion or the Poisoned condition cancels it, and one d20 is rolled."
        checked={data.initiativeAdvantage === true} onChange={(on) => update('initiativeAdvantage', on)} />
      <NumberEntry label="Darkvision (ft)" id="fifth-edition-darkvision" icon={<StateIcon name="eye" size={14} />} min={0} max={FIFTH_EDITION_DARKVISION_FEET_MAX} fallback={0}
        value={data.darkvisionFeet ?? 0} onChange={(value) => update('darkvisionFeet', value)}>
        {species && (data.darkvisionFeet ?? 0) !== species.darkvision && (
          <BackTo to={species.darkvision} label="Darkvision" onClick={() => update('darkvisionFeet', species.darkvision)} />
        )}
      </NumberEntry>

      <EditorHead>Hit points</EditorHead>
      <div className="field-row grid grid-cols-3 gap-x-2">
        {([['maximum', 'Maximum', 1], ['current', 'Current', 0], ['temporary', 'Temporary', 0]] as const).map(([key, label, min]) => (
          <NumberEntry key={key} label={label} id={`fifth-edition-hp-${key}`} icon={<Heart />} aria-label={`${label} hit points`}
            min={min} fallback={min} value={data.hp?.[key] ?? 0} onChange={(value) => update(`hp.${key}`, value)}
            aria-invalid={key === 'maximum' && errors['hp.maximum'] ? true : undefined}>
            {key === 'maximum' && fieldError('hp.maximum')}
          </NumberEntry>
        ))}
      </div>
      {maximum !== undefined && data.hp && data.hp.maximum !== maximum && (
        <Block>
          <Hint>{`Your classes give a maximum of ${maximum}: the first Hit Die in full, then the average or what you rolled, and Constitution.`}</Hint>
          <BackTo to={maximum} label="Hit point maximum" onClick={() => update('hp.maximum', maximum)} />
        </Block>
      )}

      <RowGroup title="Hit Dice" note="One row per class. Die is a single hit die (a Fighter's is d10) and Max is how many of them you have at your level. Left counts down as you spend them on a short rest.">
        {hitDice.length === 0 && <NoRows>No hit dice yet. Add one for each class you have levels in.</NoRows>}
        {hitDice.map((die, i) => {
          const expression = die.die ?? (die.total ? hitDieExpression(die, data.stats?.constitution?.modifier ?? 0) ?? '' : '');
          const max = die.maximum ?? hitDiceMaximum(die) ?? undefined;
          const sides = Number(/d(\d+)/i.exec(expression)?.[1]);
          const left = Math.min(die.remaining, die.maximum ?? hitDiceMaximum(die) ?? die.remaining);
          const error = errors[`hitDice.${i}.class`];
          const given = defaultHitDice(data, die, library);
          return (
            <ListRow key={i}
              symbol={<DieIcon face={(FACES.includes(sides) ? sides : 20) as DieFace} size={20} />}
              title={die.class || 'New hit die'}
              parts={[expression, `${left} of ${max ?? 0} left`].filter(Boolean)}
              open={openDie === i || !!error}
              onToggle={() => setOpenDie(openDie === i ? null : i)}
              removeLabel={`Remove ${die.class || 'this'} hit dice`}
              onRemove={() => { setOpenDie(null); update('hitDice', hitDice.filter((_, at) => at !== i)); }}
            >
              <div className="field-row grid grid-cols-2 gap-x-2">
                <TextEntry label="Class" id={`hit-die-${i}-class`} icon={classIcon(die.class)} aria-label={`Class of hit dice ${i + 1}`} placeholder="Fighter" maxLength={SHEET_SHORT_TEXT_MAX}
                  autoFocus={!die.class} onFocus={() => setOpenDie(i)} value={die.class} onChange={(value) => update(`hitDice.${i}.class`, value)} error={error} />
                <TextEntry label="Die" id={`hit-die-${i}-die`} aria-label={`Hit die of row ${i + 1}`} maxLength={FIFTH_EDITION_HIT_DIE_MAX}
                  title="One hit die, d10 for a Fighter. Something like 2d6 works too if your game uses it."
                  value={expression} onChange={(value) => update(`hitDice.${i}.die`, value)} />
              </div>
              <div className="field-row grid grid-cols-2 gap-x-2">
                <NumberEntry label="Left" id={`hit-die-${i}-left`} aria-label={`Hit dice left in row ${i + 1}`} title="How many are unspent right now."
                  min={0} max={max} fallback={0} value={left} onChange={(value) => update(`hitDice.${i}.remaining`, value)} />
                <NumberEntry label="Max" id={`hit-die-${i}-max`} aria-label={`Hit dice in row ${i + 1} at full`} title="How many this pool holds when nothing is spent."
                  min={0} fallback={0} value={die.maximum ?? hitDiceMaximum(die) ?? 0} onChange={(value) => update(`hitDice.${i}.maximum`, value)} />
              </div>
              {given && (expression.toLowerCase().replace(/^1(?=d)/, '') !== given.die || (max ?? 0) !== given.maximum) && (
                <BackTo to={`${given.maximum}${given.die}`} label={`Hit Dice of ${die.class}`}
                  onClick={() => update(`hitDice.${i}`, { ...die, ...given, remaining: Math.min(left, given.maximum) })} />
              )}
            </ListRow>
          );
        })}
        <AddRow disabled={listIsFull(data.hitDice)}
          onClick={() => { setOpenDie(hitDice.length); update('hitDice', [...hitDice, newRow({ class: data.class || '', die: 'd6', maximum: 1, remaining: 1 })]); }}>
          Add a hit die
        </AddRow>
        <ListLimitNote full={listIsFull(data.hitDice)} />
      </RowGroup>

      <EditorHead>Death saves</EditorHead>
      <div className="field-row grid grid-cols-2 gap-x-2">
        {([['successes', 'Successes', 'success', 'Death save success'], ['failures', 'Failures', 'danger', 'Death save failure']] as const).map(([key, label, tone, name]) => (
          <Block key={key} className="items-center">
            <FieldLabel as="div" className="justify-center!">{label}</FieldLabel>
            <div className="flex gap-2">
              {[1, 2, 3].map((i) => {
                const count = data.deathSaves?.[key] ?? 0;
                return <CheckChip key={i} tone={tone} aria-label={`${name} ${i}`} checked={count >= i}
                  onChange={(e) => update(`deathSaves.${key}`, e.target.checked ? i : i - 1)} />;
              })}
            </div>
          </Block>
        ))}
      </div>

      <EditorHead>Conditions</EditorHead>
      <Select multiple aria-label="Conditions" value={held} className={cn(SELECT_BOX, 'h-auto! min-h-11 py-3! text-left')}
        menuLook={{ search: { label: 'Search conditions', air: 12 } }}
        optionIcon={(value, closed) => (closed && held.length > 1 ? null : <StateIcon name={conditionState(labelOf(value)).icon} size={closed ? 14 : 16} />)}
        display={
          <span className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
            {held.length === 0 && <span className={cn(TRIM, 'text-ink-muted')}>None</span>}
            {held.map((value) => (
              <span key={value} className="flex min-w-0 items-center gap-1.5">
                {held.length > 1 && <StateIcon name={conditionState(labelOf(value)).icon} />}
                <span className={TRIM}>{labelOf(value)}</span>
              </span>
            ))}
          </span>
        }
        onChange={(e) => {
          const chosen = Array.from(e.target.selectedOptions, (o) => o.value);
          update('conditions', [...held.filter((c) => chosen.includes(c)), ...chosen.filter((c) => !held.includes(c))]);
        }}
      >
        {known.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
        {own.map((value) => <option key={value} value={value}>{value}</option>)}
      </Select>

      <RowGroup title="Exhaustion" note="Six levels, and each one carries every level below it. A long rest with food and drink removes one.">
        <Block>
          <div role="group" aria-label="Exhaustion level" className={cn('grid grid-cols-[1.5fr_repeat(6,1fr)]', SEGMENT_TRACK)}>
            {[0, 1, 2, 3, 4, 5, 6].map((level) => (
              <button key={level} type="button" aria-label={level === 0 ? 'No exhaustion' : `Exhaustion level ${level}`} aria-pressed={exhaustion === level}
                onClick={() => update('exhaustionLevel', level)}
                className={cn('touch-hit', SEGMENT_BUTTON, exhaustion !== level ? SEGMENT_OFF : level === 0 ? SEGMENT_ON : 'bg-danger/20 font-semibold text-danger-ink ring-1 ring-danger/50 ring-inset')}>
                {level === 0 ? 'None' : level}
              </button>
            ))}
          </div>
          {exhaustion > 0 && (
            <ul className="text-center text-sm leading-5 text-danger-ink">
              {exhaustionEffects(exhaustion).map((effect) => <li key={effect}>{effect}</li>)}
            </ul>
          )}
        </Block>
      </RowGroup>

      <RowGroup title="Passive checks" note="10 + your Perception bonus, plus anything that raises passive scores without changing the skill, such as a feat worth +5.">
        <div className="field-row grid grid-cols-2 gap-x-2">
          <Worked label="Passive Perception" id="passive-perception" icon={<SKILL_ICONS.perception />} value={passivePerception} />
          <NumberEntry label="Other bonus" id="passive-perception-other-bonus" aria-label="Other bonus to passive Perception"
            min={passiveOtherBonusMin} max={MAX_BONUS_OVERRIDE} fallback={0} value={data.passivePerceptionBonus ?? 0}
            onChange={(value) => update('passivePerceptionBonus', value)}>
           {fieldError('passivePerceptionBonus')}
            {!!data.passivePerceptionBonus && <BackTo to={0} label="other bonus to passive Perception" onClick={() => update('passivePerceptionBonus', 0)} />}
          </NumberEntry>
        </div>
      </RowGroup>
    </>
  );
}
