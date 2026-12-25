// Flow 1: the travel day window (/travel/preview, apply, confirm).
import { useState } from 'react';
import { Footprints } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import TogglePill from '@/components/ui/TogglePill';
import DcPart from '@/components/ui/DcPart';
import FoldHead from '@/components/campaign/npcEditor/FoldHead';
import PassTime from '@/components/campaign/PassTime';
import { Change, ListBody, ListGroup, type ListRow } from '@/components/common/ChangeList';
import { Footer, Num, nothing, ring } from './kit';

const PEOPLE = [
  { name: 'Maren', rations: 6 },
  { name: 'Tovi', rations: 0 },
  { name: 'Ilsa', rations: 4 },
  { name: 'Bram', rations: 9 },
];
const NAMES = PEOPLE.map((p) => p.name);

const traveller = (name: string, parts: ListRow['parts'], from: string, to: string): ListRow => ({ id: name, symbol: ring(name), bare: true, title: name, parts, trailing: <Change from={from} to={to} /> });

function Window({ state }: { state: 'usual' | 'march' | 'check' }) {
  const march = state === 'march';
  const [pace, setPace] = useState<'fast' | 'normal' | 'slow'>(march ? 'fast' : 'normal');
  const [hours, setHours] = useState(march ? 10 : 8);
  const [terrain, setTerrain] = useState(false);
  const [hot, setHot] = useState(false);
  const [check, setCheck] = useState<'none' | 'navigate' | 'forage'>(state === 'check' ? 'forage' : 'none');
  const [dc, setDc] = useState(12);
  const [rollers, setRollers] = useState(['Tovi']);
  const lead = march
    ? '40 miles at a fast pace. Passive Perception is 5 lower. Hours 9 and 10 are a forced march.'
    : '24 miles at a normal pace. Everyone eats and drinks enough, nothing changes.';
  return (
    <Modal open onClose={nothing} title="Travel day" icon={Footprints} size="sm" phoneSheet fitContent footer={<Footer primary="Travel" />}>
      <ListBody lead={lead}>
        <div className="mt-6">
          <ChoiceSegments label="Pace" value={pace} options={[['fast', 'Fast'], ['normal', 'Normal'], ['slow', 'Slow']]} onChange={setPace} />
        </div>
        <div className="mt-3">
          <SettingsRow label="Hours"><Num label="Hours of travel" value={hours} onChange={setHours} max={24} /></SettingsRow>
          <div className="flex flex-wrap gap-2 py-3">
            <TogglePill on={terrain} onToggle={() => setTerrain((v) => !v)}>Difficult terrain</TogglePill>
            <TogglePill on={hot} onToggle={() => setHot((v) => !v)}>Hot weather</TogglePill>
          </div>
          <SettingsRow label="Food and water" hint="What each one gets.">
            <span className="flex gap-3">
              <Num label="Pounds of food each" value={march ? 0.5 : 1} onChange={nothing} unit="lb" />
              <Num label="Gallons of water each" value={march ? 0.5 : 1} onChange={nothing} unit="gal" />
            </span>
          </SettingsRow>
        </div>
        {march && (
          <>
            <ListGroup name="Exhaustion" note="The higher level if the saves fail." rows={[
              traveller('Maren', [<DcPart save key="a" dc={11} ability="constitution" />, <DcPart save key="b" dc={12} ability="constitution" />], '0', '0 to 2'),
              traveller('Ilsa', ['Half water', <DcPart save key="w" dc={15} ability="constitution" />], '1', '1 to 5'),
              traveller('Bram', ['Half water', <DcPart save key="w" dc={15} ability="constitution" />], '0', '0 to 3'),
            ]} />
            <ListGroup name="Days without food" rows={[
              traveller('Tovi', ['Half a pound of food'], '1', '1.5'),
              traveller('Ilsa', ['Half a pound of food'], '0', '0.5'),
            ]} />
          </>
        )}
        <div className="mt-3">
          <ChoiceSegments label="Check" value={check} options={[['none', 'None'], ['navigate', 'Navigate'], ['forage', 'Forage']]} onChange={setCheck} />
        </div>
        {check !== 'none' && (
          <div className="mt-1">
            <SettingsRow label="Difficulty" hint="WIS (Survival)."><Num label="Check DC" value={dc} onChange={setDc} before="DC" min={1} max={30} /></SettingsRow>
            <SettingsRow label="Who rolls" stacked>
              <span className="flex flex-wrap gap-1.5">
                {NAMES.map((n) => <TogglePill key={n} on={rollers.includes(n)} onToggle={() => setRollers((r) => (r.includes(n) ? r.filter((x) => x !== n) : [...r, n]))}>{n}</TogglePill>)}
              </span>
            </SettingsRow>
          </div>
        )}
        <FoldHead title="Travelers" value="all 4">
          <div>
            <div className="flex flex-wrap gap-1.5">{NAMES.map((n) => <TogglePill key={n} on onToggle={nothing}>{n}</TogglePill>)}</div>
            <div className="mt-2">
              {PEOPLE.map((p) => (
                <SettingsRow key={p.name} label={p.name} hint={`${p.rations} rations in the pack.`}>
                  <span className="flex gap-3">
                    <Num label={`Pounds of food for ${p.name}`} value={1} onChange={nothing} unit="lb" />
                    <Num label={`Gallons of water for ${p.name}`} value={1} onChange={nothing} unit="gal" />
                  </span>
                </SettingsRow>
              ))}
            </div>
          </div>
        </FoldHead>
        <FoldHead title="Afterwards" value="time passes">
          <div>
            <SettingsRow label="Pass the time" hint={`Effects run down by ${hours} hours.`}><OnOff label="Pass the time" checked onChange={nothing} /></SettingsRow>
            <SettingsRow label="Tell the table" hint="A line in the log with the miles."><OnOff label="Tell the table" checked onChange={nothing} /></SettingsRow>
          </div>
        </FoldHead>
      </ListBody>
    </Modal>
  );
}

function Confirm() {
  return (
    <Modal open onClose={nothing} title="Travel day" icon={Footprints} size="sm" phoneSheet fitContent footer={<Footer primary="Apply" />}>
      <ListBody lead="40 miles travelled. The saves are rolled, nothing is written on the sheets yet.">
        <ListGroup name="Exhaustion" rows={[
          traveller('Maren', [<DcPart save key="a" dc={11} ability="constitution" />, '14, passed', <DcPart save key="b" dc={12} ability="constitution" />, '9, failed'], '0', '1'),
          traveller('Ilsa', ['Half water', <DcPart save key="w" dc={15} ability="constitution" />, '8, failed'], '1', '3'),
          traveller('Bram', ['Half water', <DcPart save key="w" dc={15} ability="constitution" />, '17, passed'], '0', '0'),
        ]} />
        <ListGroup name="Days without food" rows={[
          traveller('Tovi', ['Half a pound of food'], '1', '1.5'),
          traveller('Ilsa', ['Half a pound of food'], '0', '0.5'),
        ]} />
      </ListBody>
    </Modal>
  );
}

export default function Travel({ state }: { state: string }) {
  if (state === 'menu') return <PassTime open rules="2014" onClose={nothing} onTravel={nothing} />;
  if (state === 'confirm') return <Confirm />;
  return <Window state={state === 'march' || state === 'check' ? state : 'usual'} />;
}
