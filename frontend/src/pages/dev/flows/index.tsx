// /dev/flows?f=travel&s=usual: the drawings of the flows that have a server and no screen yet.
import { WebSocketContext } from '@/contexts/WebSocketContext';
import Travel from './Travel';
import Trap from './Trap';
import Tables from './Tables';
import Effects from './Effects';
import Summon from './Summon';
import BreakFree from './BreakFree';

export default function Flows() {
  const params = new URLSearchParams(window.location.search);
  const state = params.get('s') ?? 'usual';
  return (
    <WebSocketContext.Provider value={{ socket: null, connected: true, joinedEpoch: 1 } as never}>
      <div className="min-h-page bg-surface-dark">
        {(params.get('f') ?? 'travel') === 'travel' && <Travel state={state} />}
        {params.get('f') === 'trap' && <Trap state={state} />}
        {params.get('f') === 'tables' && <Tables state={state} />}
        {params.get('f') === 'effects' && <Effects state={state} />}
        {params.get('f') === 'summon' && <Summon state={state} />}
        {params.get('f') === 'escape' && <BreakFree state={state} />}
      </div>
    </WebSocketContext.Provider>
  );
}
