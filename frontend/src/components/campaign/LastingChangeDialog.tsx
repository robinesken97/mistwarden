// Added for Mistwarden on 2026-12-26.
// ============================================
// Lasting change: the DM lowers a character's hit point maximum or an ability
// score, sets a score, gives a resistance or an immunity, or a curse
// (utils/rules/effects/lasting.ts). Built as Apply effect is (same head,
// blocks and footer), sent as one `character.lasting.give`. The button is off
// while the answer is out: two equal changes add up. A hit point maximum of 0
// is said in the window, for the DM to decide what it means.
// ============================================

import { useId, useState, type ReactNode } from 'react';
import { ChartNoAxesColumn, FlameKindling, Hand, Heart, Hourglass, Infinity as LastingIcon, ListChecks, Moon, ScrollText } from 'lucide-react';
import socket from '@/services/socket';
import { ABILITY_KEYS } from '@/utils/rules/fifthEdition';
import { DAMAGE_TYPES, EFFECT_CONDITIONS, type AbilityKey, type DamageType, type EffectCondition } from '@/utils/rules/effects/model';
import { LASTING_DICE, LASTING_SPELL_NAMES, type LastingChange, type LastingEnd, type LastingKind } from '@/utils/rules/effects/lasting';
import Modal, { ModalLead } from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Block, BlockStack, Hint } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { CastSymbol } from '@/components/ui/SpellAndLevel';
import ElementIcon from '@/components/ui/ElementIcon';
import { nameOption } from '@/components/ui/nameSymbol';
import { lastingSymbol } from './lastingSymbols';
import { NUMBER_BOX, SELECT_BOX } from './npcEditor/shared';
import { cn } from '@/utils/cn';
import { useUnsaved } from '@/components/common/useUnsaved';

const KINDS = ['hpMax', 'scoreLower', 'scoreSet', 'damage', 'condition', 'curse'] as const satisfies readonly LastingKind[];
const KIND_WORDS: Record<LastingKind, string> = {
  hpMax: 'Lower hit point maximum', scoreLower: 'Lower ability score', scoreSet: 'Set ability score',
  damage: 'Damage resistance or immunity', condition: 'Condition immunity', curse: 'Curse',
};
const END_WORDS: Record<LastingEnd, string> = {
  shortRest: 'Short Rest', longRest: 'Long Rest', greaterRestoration: LASTING_SPELL_NAMES.greaterRestoration, removeCurse: LASTING_SPELL_NAMES.removeCurse, manual: 'By hand',
};
const endSymbol = (end: LastingEnd, size: number): ReactNode => {
  if (end === 'greaterRestoration' || end === 'removeCurse') return <CastSymbol name={LASTING_SPELL_NAMES[end]} className={size > 14 ? 'size-4' : 'size-3.5'} />;
  const Icon = end === 'shortRest' ? FlameKindling : end === 'longRest' ? Moon : Hand;
  return <Icon aria-hidden="true" style={{ width: size, height: size }} />;
};
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** The number as the server takes it (validators/effects.ts), or null. */
const whole = (text: string, min: number, max: number): number | null => (/^\d+$/.test(text) && Number(text) >= min && Number(text) <= max ? Number(text) : null);

export interface LastingChangeDialogProps {
  characterId: string;
  name: string;
  onClose: () => void;
}

export default function LastingChangeDialog({ characterId, name, onClose }: LastingChangeDialogProps) {
  const [kind, setKind] = useState<LastingKind>('hpMax');
  const [amount, setAmount] = useState('');
  const [ability, setAbility] = useState<AbilityKey>('str');
  const [level, setLevel] = useState<'resistance' | 'immunity'>('resistance');
  const [damage, setDamage] = useState<DamageType>('necrotic');
  const [condition, setCondition] = useState<EffectCondition>('charmed');
  const [curse, setCurse] = useState('');
  const [daily, setDaily] = useState('');
  const [source, setSource] = useState('');
  const [ends, setEnds] = useState<LastingEnd>('longRest');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dead, setDead] = useState(false);
  // The answer was lost after the change was sent: a second press would give it twice.
  const [unknown, setUnknown] = useState(false);
  const ids = { kind: useId(), amount: useId(), ability: useId(), damage: useId(), condition: useId(), curse: useId(), daily: useId(), source: useId(), ends: useId() };

  const change = ((): LastingChange | null => {
    switch (kind) {
      case 'hpMax': { const reduceBy = whole(amount, 1, 999); return reduceBy === null ? null : { kind: 'hpMax', reduceBy }; }
      case 'scoreLower': { const reduceBy = whole(amount, 1, 30); return reduceBy === null ? null : { kind: 'score', ability, reduceBy }; }
      case 'scoreSet': { const setTo = whole(amount, 0, 30); return setTo === null ? null : { kind: 'score', ability, setTo }; }
      case 'damage': return { kind: 'damage', level, damage };
      case 'condition': return { kind: 'condition', immuneTo: condition };
      case 'curse': return !curse.trim() || (daily.trim() !== '' && !LASTING_DICE.test(daily.trim())) ? null : { kind: 'curse', name: curse.trim(), ...(daily.trim() && { daily: daily.trim() }) };
    }
  })();
  const ready = !!change && !!source.trim();

  const pickKind = (next: LastingKind) => {
    setKind(next);
    setAmount('');
    if (next === 'curse') setEnds('removeCurse');
  };

  const give = async () => {
    if (!change || !source.trim() || busy) return;
    setBusy(true);
    setError('');
    const answer = await socket.emitLastingGive({ characterId, change, source: source.trim(), ends });
    setBusy(false);
    if (!answer.ok && answer.local && !answer.unsent) {
      setUnknown(true);
      setError('No answer came, so it may have been added. Check the Effects tab before you add it again.');
    } else if (!answer.ok) setError(answer.error);
    else if (answer.dies) setDead(true);
    else onClose();
  };

  const unsaved = useUnsaved(!dead && (curse !== '' || daily !== '' || source !== ''), onClose, { busy });
  const score = kind === 'scoreLower' || kind === 'scoreSet';
  const numberLabel = kind === 'scoreSet' ? 'Set to' : 'Lower by';
  return (
    <Modal
      mid
      icon={LastingIcon}
      open
      onClose={unsaved.close}
      title="Lasting change"
      subtitle={name}
      closeDisabled={busy}
      footer={dead ? <Button type="button" variant="soft-accent" onClick={onClose}>Done</Button> : <>
        <Button type="button" variant="soft" onClick={unsaved.close} disabled={busy}>Cancel</Button>
        <Button type="button" variant="soft-accent" onClick={give} loading={busy} disabled={!ready || unknown}>Add change</Button>
      </>}
    >
      {unsaved.dialog}
      {dead ? (
        <p role="alert" className="text-base text-ink">The hit point maximum of {name} is 0, so {name} dies.</p>
      ) : (
        <>
        <ModalLead>Stays on the character until a rest, a spell or you end it.</ModalLead>
        <BlockStack>
          <Block>
            <FieldLabel htmlFor={ids.kind} icon={<ListChecks />}>What</FieldLabel>
            <Select id={ids.kind} aria-label="What" value={kind} onChange={(e) => pickKind(e.target.value as LastingKind)} className={SELECT_BOX}
              optionIcon={(key, closed) => lastingSymbol(key as LastingKind, closed ? 14 : 16)}>
              {KINDS.map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}
            </Select>
          </Block>

          {score && (
            <Block>
              <FieldLabel htmlFor={ids.ability} icon={<ChartNoAxesColumn />}>Ability</FieldLabel>
              <Select id={ids.ability} aria-label="Ability" value={ability} onChange={(e) => setAbility(e.target.value as AbilityKey)} className={SELECT_BOX} optionIcon={nameOption('ability')}>
                {ABILITY_KEYS.map((key) => <option key={key} value={key}>{key.toUpperCase()}</option>)}
              </Select>
            </Block>
          )}

          {(score || kind === 'hpMax') && (
            <Block>
              <FieldLabel htmlFor={ids.amount} icon={lastingSymbol(kind, 14)}>{numberLabel}</FieldLabel>
              <input id={ids.amount} type="number" inputMode="numeric" min={kind === 'scoreSet' ? 0 : 1} max={kind === 'hpMax' ? 999 : 30} value={amount}
                onChange={(e) => setAmount(e.target.value)} className={cn(NUMBER_BOX, 'w-full')} />
            </Block>
          )}

          {kind === 'damage' && (<>
            <ChoiceSegments label="Level" fit value={level} onChange={setLevel} options={[['resistance', 'Resistance'], ['immunity', 'Immunity']]} />
            <Block>
              <FieldLabel htmlFor={ids.damage} icon={<ElementIcon name="resisted" size={14} />}>Damage type</FieldLabel>
              <Select id={ids.damage} aria-label="Damage type" value={damage} onChange={(e) => setDamage(e.target.value as DamageType)} className={SELECT_BOX} optionIcon={nameOption()}>
                {DAMAGE_TYPES.map((type) => <option key={type} value={type}>{capital(type)}</option>)}
              </Select>
            </Block>
          </>)}

          {kind === 'condition' && (
            <Block>
              <FieldLabel htmlFor={ids.condition} icon={<ElementIcon name="immune" size={14} />}>Condition</FieldLabel>
              <Select id={ids.condition} aria-label="Condition" value={condition} onChange={(e) => setCondition(e.target.value as EffectCondition)} className={SELECT_BOX} optionIcon={nameOption()}>
                {EFFECT_CONDITIONS.map((c) => <option key={c} value={c}>{capital(c)}</option>)}
              </Select>
            </Block>
          )}

          {kind === 'curse' && (<>
            <Block>
              <FieldLabel htmlFor={ids.curse}>Name of the curse</FieldLabel>
              <Input id={ids.curse} value={curse} maxLength={100} onChange={(e) => setCurse(e.target.value)} />
            </Block>
            <Block>
              <FieldLabel htmlFor={ids.daily} icon={<Heart />}>Lost each day <span className="font-normal text-ink-muted">(optional)</span></FieldLabel>
              <Input id={ids.daily} value={daily} maxLength={7} onChange={(e) => setDaily(e.target.value)} />
              <Hint>Dice such as 3d6, taken off the hit point maximum for every 24 hours.</Hint>
            </Block>
          </>)}

          <Block>
            <FieldLabel htmlFor={ids.source} icon={<ScrollText />}>Source</FieldLabel>
            <Input id={ids.source} value={source} maxLength={100} onChange={(e) => setSource(e.target.value)} />
            <Hint>Where it came from.</Hint>
          </Block>

          <Block>
            <FieldLabel htmlFor={ids.ends} icon={<Hourglass />}>Ends with</FieldLabel>
            <Select id={ids.ends} aria-label="Ends with" value={ends} onChange={(e) => setEnds(e.target.value as LastingEnd)} className={SELECT_BOX}
              optionIcon={(key, closed) => endSymbol(key as LastingEnd, closed ? 14 : 16)}>
              {(Object.keys(END_WORDS) as LastingEnd[]).map((end) => <option key={end} value={end}>{END_WORDS[end]}</option>)}
            </Select>
          </Block>

          {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
        </BlockStack>
        </>
      )}
    </Modal>
  );
}
