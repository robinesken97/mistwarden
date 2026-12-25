// Flow 4: after a summoning or raising spell, pick how many and which creature, then place them one after the other.
// The window, the bar and the log's button are the table's own (map/SummonWindow.tsx, map/SummonBar.tsx, log/useLogSummon.tsx) with
// sample creatures; the map behind the bar is a stand-in. States: window, undead, menu, log, start, place, all.
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LogStream from '@/components/campaign/log/LogStream';
import { PlaceCreaturesButton } from '@/components/campaign/log/useLogSummon';
import type { LogBlock } from '@/components/campaign/log/model';
import SummonBar from '@/components/campaign/map/SummonBar';
import SummonWindow from '@/components/campaign/map/SummonWindow';
import { api } from '@/services/api';
import type { Character, CreatureTemplate, Message } from '@/types';
import type { SummonCast } from '@/utils/summoning';
import { nothing, ring } from './kit';

const creature = (name: string, challengeRating: string, creatureType = 'Medium beast') =>
  ({ id: name, name, challengeRating, creatureType, imageUrl: null, statBlock: { creatureType, challengeRating }, size: { width: 1, height: 1 }, disposition: 'friendly' }) as unknown as CreatureTemplate;
const LIBRARY = [
  creature('Giant Elk', '2'), creature('Rhinoceros', '2'), creature('Brown Bear', '1'), creature('Dire Wolf', '1'), creature('Giant Spider', '1'),
  creature('Black Bear', '1/2'), creature('Crocodile', '1/2'), creature('Warhorse', '1/2'), creature('Elk', '1/4'), creature('Giant Badger', '1/4'), creature('Wolf', '1/4'),
  creature('Ghoul', '1', 'Medium undead'), creature('Ghast', '2', 'Medium undead'), creature('Wight', '3', 'Medium undead'),
  creature('Skeleton', '1/4', 'Medium undead'), creature('Zombie', '1/4', 'Medium undead'),
];
/** Only while this page is drawn: the window reads the campaign's library and the caster's sheet. */
function sample() {
  api.listCreatures = async (_campaign, { search, type } = {}) => {
    const creatures = LIBRARY.filter((c) => (!search || c.name.toLowerCase().includes(search)) && (!type || c.creatureType!.endsWith(type.toLowerCase())));
    return { creatures, total: creatures.length, limit: 100, offset: 0, creatureKinds: ['Beast', 'Undead'] };
  };
  api.getCharacter = async () => ({ character: { data: { concentration: { spell: 'Conjure Animals' } } } as unknown as Character }) as Awaited<ReturnType<typeof api.getCharacter>>;
}

const CASTS: Record<string, SummonCast> = {
  window: { casterCharacterId: 'maren', spell: 'Conjure Animals', slotLevel: 3 },
  undead: { casterCharacterId: 'maren', spell: 'Create Undead', slotLevel: 8 },
  menu: { casterCharacterId: 'maren', spell: null, slotLevel: null },
};

const at = '2026-12-25T18:00:00.000Z';
const text = 'Maren casts Conjure Animals (3rd level)';
const LOG: LogBlock[] = [{
  kind: 'message', key: 'cast', at, name: 'Maren', dm: false, own: false, text, whisper: null, state: { kind: 'sent' },
  message: { id: 'cast', campaignId: 'c', userId: 'u', type: 'PLAYER', content: text, metadata: null, createdAt: at } as unknown as Message,
}];
const offer = () => <PlaceCreaturesButton onClick={nothing} />;

export default function Summon({ state }: { state: string }) {
  const [client] = useState(() => { sample(); return new QueryClient(); });
  if (state in CASTS) {
    return <QueryClientProvider client={client}><SummonWindow campaignId="c" cast={CASTS[state]} onPlace={nothing} onClose={nothing} /></QueryClientProvider>;
  }
  if (state === 'log') return <div className="mx-auto max-w-md bg-paper-white p-4"><LogStream blocks={LOG} under={offer} /></div>;
  return <Table placed={state === 'start' ? 0 : state === 'all' ? 8 : 3} />;
}

/** The squares already chosen, on a stand-in for the map; the bar at the foot is the sketch bogen-final/ablauf.png. */
function Table({ placed }: { placed: number }) {
  const spots = [[2, 2], [3, 2], [4, 2], [2, 3], [4, 3], [2, 4], [3, 4], [4, 4]];
  return (
    <div className="mx-auto flex h-dvh w-full max-w-md flex-col bg-surface-dark">
      <div className="relative min-h-0 flex-1 bg-[size:48px_48px] bg-[image:linear-gradient(to_right,color-mix(in_srgb,var(--color-ink)_8%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_srgb,var(--color-ink)_8%,transparent)_1px,transparent_1px)]">
        <span className="absolute" style={{ left: 3 * 48 + 4, top: 3 * 48 + 4 }}>{ring('Maren')}</span>
        {spots.slice(0, placed).map(([x, y]) => <span key={`${x}-${y}`} className="absolute" style={{ left: x * 48 + 4, top: y * 48 + 4 }}>{ring('Wolf', 'friendly', 'monster')}</span>)}
      </div>
      <SummonBar className="border-t border-hairline" creature={LIBRARY.find((c) => c.name === 'Wolf')!} placed={placed} count={8} onUndo={nothing} onDone={nothing} onCancel={nothing} />
    </div>
  );
}
