// Flow 5: breaking free: the real parts with sample data. s=effects (the sheet's Effects tab), turn (over the Actions of the
// own turn), creature (the creature block's effects), log (the rows of three tries). The buttons ask the server, so here
// they answer nothing.
import { useEffect, useState } from 'react';
import { AuthContext } from '@/contexts/AuthContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import LogStream from '@/components/campaign/log/LogStream';
import { rollEntry } from '@/components/campaign/log/rollEntry';
import EffectsSection from '@/components/campaign/tokenCard/EffectsSection';
import Sheet from '@/components/sheet/Sheet';
import { TurnActions } from '@/components/sheet/tab-sheet/Actions';
import { RowGroup } from '@/components/ui/Row';
import { useGameStore } from '@/stores/gameStore';
import type { Character, CombatantEntry, DiceRolledEvent, Token } from '@/types';
import type { EffectView } from '@/types/effects';

const held = (id: string, target: object, effect: object): EffectView => ({ id, ...target, remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false, effect: { tone: 'harmful', ...effect } }) as unknown as EffectView;
const NET = { name: 'Restrained', source: { kind: 'item', name: 'Net' }, modifiers: [{ kind: 'condition', condition: 'restrained' }], escape: { dc: 10, ability: 'str' } };
const FROG = { name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }], escape: { dc: 11 } };
const MAREN = { id: 'maren', name: 'Maren', characterId: 'maren', type: 'player', disposition: null, controlledBy: 'me', conditions: [] } as unknown as Token;
const OGRE = { ...MAREN, id: 'ogre', name: 'Ogre', characterId: null, type: 'npc', disposition: 'hostile' } as Token;
const SHEET = {
  id: 'maren', name: 'Maren', gameSystem: 'FIFTH_EDITION', campaignId: null,
  data: { characterName: 'Maren', class: 'Fighter', level: 3, classes: [{ name: 'Fighter', level: 3 }], proficiencyBonus: 2, skills: {}, savingThrows: {}, stats: {}, speed: 30, inventory: [], attacks: [], armorClass: 16, hp: { current: 20, maximum: 28, temporary: 0 }, conditions: [] },
} as unknown as Character;
const tried = (key: string, face: number, label: string) => rollEntry(key, {
  userId: 'me', userName: 'Player', characterName: 'Maren', expression: '1d20+2', result: face + 2, purpose: 'Escape (Strength)', label, kind: 'check', timestamp: '2026-12-01T20:14:00.000Z',
  breakdown: { expression: '1d20+2', total: face + 2, formula: '', rolls: [{ type: 'dice', notation: '1d20', sides: 20, count: 1, results: [face] }, { type: 'modifier', value: 2 }] },
} as unknown as DiceRolledEvent);
const SOCKET = { escapeEffect: async () => ({ ok: false, error: 'No server here.' }), askThrow: async () => ({ ok: true, expression: '1d20+2', purpose: 'Escape (Strength)' }), on() {}, off() {} };

export default function BreakFree({ state }: { state: string }) {
  useState(() => {
    useGameStore.setState({
      tokens: { maren: MAREN, ogre: OGRE },
      effects: [held('net', { targetCharacterId: 'maren' }, NET), held('frog', { targetCharacterId: 'maren' }, FROG), held('ogre-net', { targetTokenId: 'ogre' }, NET)],
    });
    return null;
  });
  useEffect(() => {
    [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent?.includes('Effects'))?.click();
  }, []);
  const combatant = { tokenId: 'maren', name: 'Maren', mapId: 'm', economy: { action: false, bonus: false, reaction: false, movementFt: 0 } } as unknown as CombatantEntry;
  return (
    <AuthContext.Provider value={{ user: { id: 'me' } } as never}>
      <WebSocketContext.Provider value={{ socket: SOCKET, connected: true, joinedEpoch: 1 } as never}>
        <div className="mx-auto min-h-page w-full max-w-md bg-paper-white px-4 py-4">
          {state === 'turn' && <RowGroup title="Actions"><TurnActions characterId="maren" combatant={combatant} socket={SOCKET as never} /></RowGroup>}
          {state === 'log' && <LogStream blocks={[{ kind: 'group', key: 'g', head: { name: { text: 'Maren' }, ring: { kind: 'creature', token: MAREN }, at: '2026-12-01T20:14:00', dmOnly: false, sum: null }, entries: [tried('a', 5, 'Escape \u00b7 DC 10'), tried('b', 14, 'Escape \u00b7 DC 10'), tried('c', 9, 'Escape')] }]} />}
          {state === 'creature' && <EffectsSection token={OGRE} gmView interactive docked escapes effects={useGameStore.getState().effects.filter((e) => e.targetTokenId === 'ogre')} onEnd={() => {}} onHide={() => {}} />}
          {!['turn', 'log', 'creature'].includes(state) && <Sheet character={SHEET} content={{ sheet: () => null }} />}
        </div>
      </WebSocketContext.Provider>
    </AuthContext.Provider>
  );
}
