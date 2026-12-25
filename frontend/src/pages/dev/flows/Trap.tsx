// Flow 3: the trap editor's rest, behind one row of today's trigger card (validators/areas.ts NewAreaSchema).
import { useEffect, useState } from 'react';
import { Bomb, Zap } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { Select } from '@/components/ui/Input';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import FoldHead from '@/components/campaign/npcEditor/FoldHead';
import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import SpellAreaCard, { DICE_BOX, useAreaChoices } from '@/components/campaign/map/SpellAreaCard';
import { RailCard } from '@/components/campaign/map/cardParts';
import { EFFECT_CONDITIONS } from '@/utils/rules/effects/model';
import { ABILITIES } from '@/utils/characterBuilder';
import type { AoEConfig } from '@/components/campaign/map/layers/drawOverlays';
import { Footer, Num, nothing } from './kit';

const capitalised = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const short = (ability: string) => ability.slice(0, 3).toUpperCase();
const AREAS = { areas: [], mayErase: () => true, remove: nothing, clearMine: nothing } as never;
const ON_SAVE = [['half', 'Half'], ['none', 'None'], ['full', 'Full']] as const;

function Card({ line, onOpen }: { line: string; onOpen: () => void }) {
  const choices = useAreaChoices();
  const [config, setConfig] = useState<AoEConfig>({ shape: 'cube', sizeFt: 5 });
  useEffect(() => {
    choices.setKind('trigger');
    choices.setDice('2d10');
    choices.setDamageType('piercing');
    choices.setSaveAbility('dex');
    choices.setSaveDc(15);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);
  return (
    <div className="mx-auto w-90 max-w-full p-2">
      <RailCard title="Spell area" icon={Zap} onClose={nothing} strip={false}>
        <SpellAreaCard
          campaignId={undefined} isGM mayDraw coarsePointer={false} userId="dm" tokens={[]}
          config={config} setConfig={setConfig} anchored={false} clearAnchor={nothing}
          snap setSnap={nothing} persist setPersist={nothing}
          choices={choices} areas={AREAS} onSpell={nothing} onCleared={nothing}
          trapMore={{ line, onOpen }}
        />
      </RailCard>
    </div>
  );
}

function Window({ filled, onClose }: { filled: boolean; onClose: () => void }) {
  const [onSave, setOnSave] = useState<'half' | 'none' | 'full'>('half');
  const [attacks, setAttacks] = useState(filled);
  const [at, setAt] = useState<'trigger' | 'random'>('random');
  const [condition, setCondition] = useState(filled ? 'restrained' : '');
  const [lasts, setLasts] = useState<'removed' | 'rounds' | 'save'>('removed');
  const [by, setBy] = useState<'enter' | 'door' | 'manual'>('enter');
  return (
    <Modal open onClose={onClose} title="Trap rules" icon={Bomb} size="sm" phoneSheet fitContent footer={<Footer primary="Done" onPrimary={onClose} onCancel={onClose} />}>
      <div className="min-h-0 overflow-y-auto pb-1.5">
        <ChoiceSegments label="Damage on a made save" value={onSave} options={ON_SAVE} onChange={setOnSave} />
        <FoldHead title="Attack" value={filled ? '+8, 2 at random' : 'none'}>
          <div>
            <SettingsRow label="It attacks" hint="Rolled against Armor Class when it fires."><OnOff label="It attacks" checked={attacks} onChange={setAttacks} /></SettingsRow>
            {attacks && (
              <>
                <SettingsRow label="Attack bonus"><Num label="Attack bonus" value={8} onChange={nothing} before="+" min={-5} max={20} /></SettingsRow>
                <SettingsRow label="Attacks"><Num label="Number of attacks" value={2} onChange={nothing} min={1} max={10} /></SettingsRow>
                <ChoiceSegments className="mt-3" label="At" value={at} options={[['trigger', 'Who set it off'], ['random', 'Random creatures']]} onChange={setAt} />
                {at === 'random' && <SettingsRow label="Within"><Num label="Within feet of the trap" value={20} onChange={nothing} unit="ft" /></SettingsRow>}
              </>
            )}
          </div>
        </FoldHead>
        <FoldHead title="Extra damage" value={filled ? '2d6 poison' : 'none'}>
          <div>
            <SettingsRow label="Dice and type">
              <span className="flex items-center gap-2">
                <input aria-label="Extra damage dice" defaultValue={filled ? '2d6' : ''} placeholder="2d6" className={DICE_BOX} />
                <DamageTypeSelect aria-label="Extra damage type" value="poison" onChange={nothing} className="w-auto text-base" />
              </span>
            </SettingsRow>
            <ChoiceSegments className="mt-3" label="On a made save" value="none" options={ON_SAVE} onChange={nothing} />
          </div>
        </FoldHead>
        <FoldHead title="Condition" value={condition ? `${condition}, DC 12 STR` : 'none'}>
          <div>
            <SettingsRow label="On a failed save">
              <Select aria-label="Condition on a failed save" value={condition} onChange={(e) => setCondition(e.target.value)} className={`${SELECT_BOX} w-40!`}>
                <option value="">None</option>
                {EFFECT_CONDITIONS.map((c) => <option key={c} value={c}>{capitalised(c)}</option>)}
              </Select>
            </SettingsRow>
            <SettingsRow label="In any case" hint="Also after a made save.">
              <Select aria-label="Condition in any case" value="" onChange={nothing} className={`${SELECT_BOX} w-40!`}>
                <option value="">None</option>
                {EFFECT_CONDITIONS.map((c) => <option key={c} value={c}>{capitalised(c)}</option>)}
              </Select>
            </SettingsRow>
            {condition && (
              <>
                <ChoiceSegments className="mt-3" label="Ends" value={lasts} options={[['removed', 'By hand'], ['rounds', 'Rounds'], ['save', 'A save']]} onChange={setLasts} />
                {lasts === 'rounds' && <SettingsRow label="Rounds"><Num label="Rounds the condition lasts" value={10} onChange={nothing} min={1} /></SettingsRow>}
                {lasts === 'save' && (
                  <SettingsRow label="Save that ends it">
                    <Select aria-label="Save that ends it" value="constitution" onChange={nothing} className={`${SELECT_BOX} w-22!`}>
                      {ABILITIES.map((a) => <option key={a} value={a}>{short(a)}</option>)}
                    </Select>
                  </SettingsRow>
                )}
                <SettingsRow label="Escape" hint="To get free.">
                  <span className="flex items-center gap-2">
                    <Select aria-label="Escape ability" value="strength" onChange={nothing} className={`${SELECT_BOX} w-22!`}>
                      {ABILITIES.map((a) => <option key={a} value={a}>{short(a)}</option>)}
                    </Select>
                    <Num label="Escape DC" value={12} onChange={nothing} before="DC" min={1} max={30} />
                  </span>
                </SettingsRow>
              </>
            )}
          </div>
        </FoldHead>
        <FoldHead title="Set off by" value={filled ? 'stepping on it, 10 ft burst' : 'stepping on it'}>
          <div>
            <ChoiceSegments label="Set off by" hideLabel value={by} options={[['enter', 'A step'], ['door', 'A door'], ['manual', 'By hand']]} onChange={setBy} />
            {by === 'door' && (
              <SettingsRow label="Door" hint="Fires when it is opened.">
                <Select aria-label="Door" value="north" onChange={nothing} className={`${SELECT_BOX} w-40!`}><option value="north">North door</option><option value="cellar">Cellar door</option></Select>
              </SettingsRow>
            )}
            <SettingsRow label="Burst" hint="Everyone this close is hit. 0: only who set it off."><Num label="Burst radius in feet" value={filled ? 10 : 0} onChange={nothing} unit="ft" /></SettingsRow>
          </div>
        </FoldHead>
        <FoldHead title="Stored spell" value="none">
          <div>
            <SettingsRow label="Spell" hint="A glyph casts it when it fires."><input aria-label="Stored spell" placeholder="Hold Person" className={`${DICE_BOX} w-40!`} /></SettingsRow>
            <SettingsRow label="Spell level"><Num label="Spell level" value={2} onChange={nothing} min={1} max={9} /></SettingsRow>
            <SettingsRow label="Glyph slot" hint="3 to 9. Holds a spell up to this level."><Num label="Glyph slot level" value={3} onChange={nothing} min={3} max={9} /></SettingsRow>
          </div>
        </FoldHead>
      </div>
    </Modal>
  );
}

export default function Trap({ state }: { state: string }) {
  const [open, setOpen] = useState(state === 'window' || state === 'filled');
  const filled = state === 'filled' || state === 'card-filled';
  return (
    <>
      <Card line={filled ? 'Attack +8, restrained, burst 10 ft' : 'Attack, condition, set off by, stored spell'} onOpen={() => setOpen(true)} />
      {open && <Window filled={filled} onClose={() => setOpen(false)} />}
    </>
  );
}
