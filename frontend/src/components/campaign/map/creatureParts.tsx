// ============================================
// The GM's controls for what the server keeps of a stat block creature
// (backend services/creatureCombat.ts): Recharge, X/Day, legendary actions,
// Legendary Resistance and the Multiattack's steps, as buttons in the grids of
// the card's 5E block (FifthEditionStatBlock). The server reads the stat block;
// what it does not name gets no control. GM only (StatBlockCards).
// ============================================

import { useEffect, useState, type ReactNode } from 'react';
import type { GameSystem, Token } from '@/types';
import type { CreatureUpdateRequest } from '@/services/socket';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { rollForResult, tokenRollFields, useTableRoll } from '@/hooks/useTableRoll';
import { actionRolls } from '@/utils/npcRolls';
import type { RollButton } from '@/components/campaign/npc-stat-blocks/FifthEditionStatBlock';

export type EntryList = 'traits' | 'actions' | 'bonusActions' | 'reactions' | 'legendaryActions';
type Entry = { name: string; description: string };
type Ref = { list: EntryList; name: string; key: string };
type Count = { max: number; used: number; left: number };

/** The creature as `token.creature.get` and `.state` send it (backend utils/creatureState.ts, the fields used here). */
export interface CreatureView {
  recharge: Array<Ref & { recharge: { min: number } | { rest: 'short' | 'long' }; ready: boolean; rolled?: number }>;
  daily: Array<Ref & Count>;
  legendary: { max: number | null; used: number; left: number | null; actions: Array<{ name: string; key: string; cost: number }> } | null;
  legendaryResistance: Count | null;
  multiattack: { text: string; steps: Array<{ count: number; label: string; action: string | null }> } | null;
}

/** What the card's block draws for the GM. */
export interface CreatureParts {
  /** The buttons of an entry, whether it is used up, and the line under it. */
  entry: (list: EntryList, item: Entry) => { buttons: RollButton[]; spent: boolean; note?: string };
  /** What is left, beside the Legendary Actions heading. */
  legendaryCount: ReactNode;
  /** The buttons of the legendary actions as a whole, above them. */
  legendaryButtons: RollButton[];
  /** A roll of the entry was made: a ready Recharge entry is spent by it. */
  rolled: (list: EntryList, item: Entry) => void;
}

/** "Use" with what is left, muted. */
const countLabel = ({ left, max }: Count): ReactNode => <>Use <span className="text-ink-muted">{left} of {max}</span></>;

/** A counted entry's buttons: one use, and once one is spent what gives it back. */
function countButtons(key: string, count: Count, step: (by: 1 | -1) => void): RollButton[] {
  return [
    { label: countLabel(count), name: `Use ${count.left} of ${count.max}: ${key}`, disabled: count.left === 0, onClick: () => step(1) },
    ...(count.used > 0 ? [{ label: 'Give back', name: `Give back: ${key}`, onClick: () => step(-1) }] : []),
  ];
}

/** The controls of this token's creature, or undefined: not 5E, a character's token, or nothing answered. */
export function useCreatureParts(token: Token, gameSystem: GameSystem | null): CreatureParts | undefined {
  const { socket, joinedEpoch } = useWebSocket();
  const tableRoll = useTableRoll(socket);
  const mapId = useGameStore((s) => s.tokensMapId);
  const wanted = gameSystem === 'FIFTH_EDITION' && !token.characterId;
  const [view, setView] = useState<CreatureView | null>(null);
  const [rolling, setRolling] = useState(false);

  useEffect(() => {
    if (!wanted || !mapId) return;
    let live = true;
    const hear = (m: { mapId: string; tokenId: string; creature: unknown }) => {
      if (live && m.mapId === mapId && m.tokenId === token.id) setView(m.creature as CreatureView);
    };
    socket.onCreatureState(hear);
    void Promise.resolve(socket.getCreature(mapId, token.id)).then((ack) => {
      if (live && ack?.ok) setView(ack.creature as CreatureView);
    });
    return () => { live = false; socket.off('token.creature.state', hear); };
    // The block is read by the server: a changed block is asked about again.
  }, [socket, joinedEpoch, wanted, mapId, token.id, token.statBlock]);

  if (!wanted || !mapId || !view) return undefined;

  const send = (change: Omit<CreatureUpdateRequest, 'mapId' | 'tokenId'>) => {
    void Promise.resolve(socket.updateCreature({ mapId, tokenId: token.id, ...change })).then((ack) => {
      if (ack?.ok) setView(ack.creature as CreatureView);
    });
  };
  const rechargeOf = (list: EntryList, item: Entry) => view.recharge.find((r) => r.list === list && r.name === item.name);
  const rolled = (list: EntryList, item: Entry) => {
    const entry = rechargeOf(list, item);
    if (entry?.ready) send({ recharge: { key: entry.key, ready: false } });
  };

  const rollRecharge = async (entry: CreatureView['recharge'][number], min: number) => {
    setRolling(true);
    const event = await rollForResult(socket, tableRoll, { expression: '1d6', purpose: `Recharge: ${entry.name}`, secret: true, ...tokenRollFields(token.id, mapId) });
    setRolling(false);
    // A roll that falls short is kept with the entry, so every window of the GM's shows it.
    if (event) send({ recharge: { key: entry.key, ready: event.result >= min, rolled: event.result } });
  };

  const rechargeButtons = (entry: CreatureView['recharge'][number]): RollButton[] => {
    const { key, ready, recharge } = entry;
    if (ready) return [{ label: 'Use', name: `Use: ${key}`, onClick: () => send({ recharge: { key, ready: false } }) }];
    const words = 'min' in recharge ? `Recharge ${recharge.min < 6 ? `${recharge.min}-6` : 6}` : '';
    return [
      ...('min' in recharge ? [{ label: words, name: `${words}: ${key}`, die: '1d6', disabled: rolling, onClick: () => void rollRecharge(entry, recharge.min) }] : []),
      { label: 'Ready', name: `Ready: ${key}`, onClick: () => send({ recharge: { key, ready: true } }) },
    ];
  };

  const legendary = view.legendary?.max != null ? view.legendary : null;

  // Each step's attack to tap, as often as it is made (above three, once with the number); a step no roll answers gets none.
  const multiattackButtons = (list: EntryList, item: Entry): RollButton[] => {
    const multi = view.multiattack;
    if (!multi || (list !== 'actions' && list !== 'bonusActions') || !/^Multiattack\b/i.test(item.name.trim()) || item.description.trim() !== multi.text) return [];
    return multi.steps.flatMap((step) => {
      const found = ([['actions', 'Action'], ['bonusActions', 'Bonus Action']] as const).flatMap(([l, kind]) => {
        const entry = token.statBlock?.[l]?.find((e) => e.name === step.action);
        return entry ? [{ l, kind, entry }] : [];
      })[0];
      if (!found) return [];
      const rolls = actionRolls(found.entry, found.kind);
      const roll = rolls.attack ?? rolls.damage[0];
      if (!roll) return [];
      const words = found.entry.name.replace(/\s*\([^)]*\)\s*$/, '');
      const button = { label: step.count > 3 ? `${step.count} × ${words}` : words, roll, onClick: () => rolled(found.l, found.entry) };
      return Array.from({ length: step.count > 3 ? 1 : step.count }, () => button);
    });
  };

  return {
    entry: (list, item) => {
      const recharge = rechargeOf(list, item);
      const daily = view.daily.find((d) => d.list === list && d.name === item.name);
      const resistance = list === 'traits' && /^Legendary Resistance\b/i.test(item.name) ? view.legendaryResistance : null;
      const action = list === 'legendaryActions' ? legendary?.actions.find((a) => a.name === item.name) : undefined;
      const words = action && action.cost > 1 ? `Use ${action.cost} actions` : 'Use';
      return {
        buttons: [
          ...multiattackButtons(list, item),
          ...(recharge ? rechargeButtons(recharge) : []),
          ...(daily ? countButtons(daily.key, daily, (step) => send({ daily: { key: daily.key, step } })) : []),
          ...(resistance ? countButtons('Legendary Resistance', resistance, (step) => send({ resistance: { step } })) : []),
          ...(action ? [{ label: words, name: `${words}: ${action.key}`, disabled: action.cost > (legendary!.left ?? 0), onClick: () => send({ legendary: { spend: action.key } }) }] : []),
        ],
        spent: recharge?.ready === false || daily?.left === 0 || resistance?.left === 0,
        note: recharge?.rolled ? `Rolled ${recharge.rolled}, still spent.` : undefined,
      };
    },
    // In the block's head line, where a count stands beside its title.
    legendaryCount: legendary && <span className="font-normal normal-case tracking-normal text-ink-muted">{`${legendary.left} of ${legendary.max} left`}</span>,
    legendaryButtons: legendary && legendary.used > 0 ? [{ label: 'Give back', name: 'Give back: legendary action', onClick: () => send({ legendary: { step: -1 } }) }] : [],
    rolled,
  };
}
