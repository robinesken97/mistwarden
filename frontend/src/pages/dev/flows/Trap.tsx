// Flow 3: the trap editor's rest, behind one row of the trigger card: the real card and window with sample data.
import { useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import SpellAreaCard, { useAreaChoices } from '@/components/campaign/map/SpellAreaCard';
import { RailCard } from '@/components/campaign/map/cardParts';
import { NO_TRAP_RULES, type TrapRules } from '@/components/campaign/map/trapRules';
import type { AoEConfig } from '@/components/campaign/map/layers/drawOverlays';
import { nothing } from './kit';

const AREAS = { areas: [], mayErase: () => true, remove: nothing, clearMine: nothing } as never;
const DOORS = [{ id: 'north', name: 'Door 1 at 6, 3' }, { id: 'cellar', name: 'Door 2 at 11, 8' }];
const FILLED: TrapRules = {
  ...NO_TRAP_RULES, attacks: true, attack: { bonus: 8, count: 2, targets: 'trigger', rangeFt: 20 }, extraDice: '2d6', extraType: 'poison', extraOnSave: 'none',
  condition: 'restrained', escapeAbility: 'str', escapeDc: 12, burstFt: 10, acts: true, turn: { initiative: 15, actions: 2 },
};

/** s=usual, card-filled, window, filled (the window with the rules set). */
export default function Trap({ state }: { state: string }) {
  const choices = useAreaChoices();
  const [config, setConfig] = useState<AoEConfig>({ shape: 'cube', sizeFt: 5 });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    choices.setKind('trigger');
    choices.setDice('2d10');
    choices.setDamageType('piercing');
    choices.setSaveAbility('dex');
    choices.setSaveDc(15);
    if (state === 'filled' || state === 'card-filled') choices.setTrapRules(FILLED);
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);
  // The window opens as a press on the row opens it.
  useEffect(() => {
    if (!ready || (state !== 'window' && state !== 'filled')) return;
    [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('More trap rules'))?.click();
  }, [ready, state]);
  return (
    <div className="mx-auto w-90 max-w-full p-2">
      <RailCard title="Spell area" icon={Zap} onClose={nothing} strip={false}>
        <SpellAreaCard
          campaignId={undefined} isGM mayDraw coarsePointer={false} userId="dm" tokens={[]}
          config={config} setConfig={setConfig} anchored={false} clearAnchor={nothing}
          snap setSnap={nothing} persist setPersist={nothing}
          choices={choices} areas={AREAS} onSpell={nothing} onCleared={nothing} doors={DOORS}
        />
      </RailCard>
    </div>
  );
}
