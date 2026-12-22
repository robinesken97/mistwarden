// ============================================
// The GM's controls for what the server keeps of a stat block creature
// (backend services/creatureCombat.ts): Recharge, X/Day, legendary actions,
// Legendary Resistance and the Multiattack's steps, under the entries of the
// card's 5E block (FifthEditionStatBlock). The server reads the stat block;
// what it does not name gets no control. GM only (StatBlockCards).
// ============================================

import { useEffect, useState, type ReactNode } from 'react';
import type { GameSystem, Token } from '@/types';
import type { CreatureUpdateRequest } from '@/services/socket';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { rollForResult, tokenRollFields, useTableRoll } from '@/hooks/useTableRoll';
import { actionRolls } from '@/utils/npcRolls';
import Button from '@/components/ui/Button';
import { DieButton } from '@/components/ui/DieButton';
import { Row } from '@/components/ui/Row';
import { UsesPill } from '@/components/character-sheets/fifth-edition/components/FeatureGroups';
import { RollButtons } from '@/components/campaign/npc-stat-blocks/FifthEditionStatBlock';

export type EntryList = 'traits' | 'actions' | 'bonusActions' | 'reactions' | 'legendaryActions';
type Entry = { name: string; description: string };
type Ref = { list: EntryList; name: string; key: string };
type Count = { max: number; used: number; left: number };

/** The creature as `token.creature.get` and `.state` send it (backend utils/creatureState.ts, the fields used here). */
export interface CreatureView {
  recharge: Array<Ref & { recharge: { min: number } | { rest: 'short' | 'long' }; ready: boolean }>;
  daily: Array<Ref & Count>;
  legendary: { max: number | null; used: number; left: number | null; actions: Array<{ name: string; cost: number }> } | null;
  legendaryResistance: Count | null;
  multiattack: { text: string; steps: Array<{ count: number; label: string; action: string | null }> } | null;
}

/** What the card's block draws under its lines. */
export interface CreatureParts {
  under: (list: EntryList, item: Entry) => ReactNode;
  legendaryHead: ReactNode;
  /** A roll of the entry was made: a ready Recharge entry is spent by it. */
  rolled: (list: EntryList, item: Entry) => void;
}

const plural = (n: number) => (n === 1 ? '1 action' : `${n} actions`);

function rechargeWords(recharge: CreatureView['recharge'][number]['recharge']): string {
  if ('rest' in recharge) return recharge.rest === 'short' ? 'Recharges after a short or long rest.' : 'Recharges after a long rest.';
  return `Recharges on ${recharge.min < 6 ? `${recharge.min}-6` : 6}.`;
}

/** The controls of this token's creature, or undefined: not 5E, a character's token, or nothing answered. */
export function useCreatureParts(
  token: Token,
  gameSystem: GameSystem | null,
  onRoll: (expression: string, purpose: string) => void,
): CreatureParts | undefined {
  const { socket, joinedEpoch } = useWebSocket();
  const tableRoll = useTableRoll(socket);
  const mapId = useGameStore((s) => s.tokensMapId);
  const wanted = gameSystem === 'FIFTH_EDITION' && !token.characterId;
  const [view, setView] = useState<CreatureView | null>(null);
  /** The last recharge roll made here, shown while the entry stands as it left it. */
  const [last, setLast] = useState<{ key: string; ready: boolean; result: number } | null>(null);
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
    if (!event) return;
    const ready = event.result >= min;
    setLast({ key: entry.key, ready, result: event.result });
    if (ready) send({ recharge: { key: entry.key, ready: true } });
  };

  /** A count with what spends one and, once one is spent, what gives it back. */
  const countRow = (title: string, used: number, giveBack: () => void, use?: ReactNode) => (
    <Row
      flush
      title={title}
      trailing={(used > 0 || use) && <>
        {used > 0 && <Button variant="soft" onClick={giveBack}>Give back</Button>}
        {use}
      </>}
    />
  );

  const rechargeRow = (list: EntryList, item: Entry) => {
    const entry = rechargeOf(list, item);
    if (!entry) return null;
    const { key, ready, recharge } = entry;
    return (
      <Row
        flush
        title={ready ? 'Ready.' : rechargeWords(recharge)}
        line={last?.key === key && last.ready === ready ? `Rolled ${last.result}.` : undefined}
        trailing={ready ? (
          <Button variant="soft" aria-label={`Use ${key}`} onClick={() => send({ recharge: { key, ready: false } })}>Use</Button>
        ) : <>
          {'min' in recharge && <DieButton expression="1d6" aria-label={`Roll to recharge ${key}`} title="Roll 1d6 to recharge." disabled={rolling} onClick={() => void rollRecharge(entry, recharge.min)} />}
          <Button variant="soft" aria-label={`${key} is ready`} onClick={() => send({ recharge: { key, ready: true } })}>Ready</Button>
        </>}
      />
    );
  };

  const dailyRow = (list: EntryList, item: Entry) => {
    const entry = view.daily.find((d) => d.list === list && d.name === item.name);
    if (!entry) return null;
    return (
      <Row
        flush
        title="Uses left"
        trailing={<UsesPill name={entry.key} uses={{ max: entry.max, used: entry.used, recharge: 'long' }} onSet={(used) => send({ daily: { key: entry.key, used } })} />}
      />
    );
  };

  const resistanceRow = (list: EntryList, item: Entry) => {
    const r = view.legendaryResistance;
    if (!r || list !== 'traits' || !/^Legendary Resistance\b/i.test(item.name)) return null;
    return countRow(`${r.left} of ${r.max} left.`, r.used, () => send({ resistance: { used: r.used - 1 } }),
      <Button variant="soft" aria-label="Use Legendary Resistance" disabled={r.left === 0} onClick={() => send({ resistance: { spend: true } })}>Use</Button>);
  };

  const legendary = view.legendary?.max != null ? view.legendary : null;
  const legendaryRow = (list: EntryList, item: Entry) => {
    const action = list === 'legendaryActions' ? legendary?.actions.find((a) => a.name === item.name) : undefined;
    if (!action) return null;
    return (
      <Row
        flush
        title={`Costs ${plural(action.cost)}.`}
        trailing={<Button variant="soft" aria-label={`Use ${action.name}`} disabled={action.cost > (legendary!.left ?? 0)} onClick={() => send({ legendary: { spend: action.name } })}>Use</Button>}
      />
    );
  };

  // Each step a tap to its attack's roll; a step no attack of the block answers stays words.
  const multiattackRow = (list: EntryList, item: Entry) => {
    const multi = view.multiattack;
    if (!multi || (list !== 'actions' && list !== 'bonusActions') || !/^Multiattack\b/i.test(item.name.trim()) || item.description.trim() !== multi.text) return null;
    const steps = multi.steps.map((step) => {
      const found = ([['actions', 'Action'], ['bonusActions', 'Bonus Action']] as const).flatMap(([l, kind]) => {
        const entry = token.statBlock?.[l]?.find((e) => e.name === step.action);
        return entry ? [{ l, kind, entry }] : [];
      })[0];
      const rolls = found && actionRolls(found.entry, found.kind);
      const roll = rolls?.attack ?? rolls?.damage[0];
      const words = found ? found.entry.name.replace(/\s*\([^)]*\)\s*$/, '') : step.label;
      return {
        label: step.count > 1 ? `${step.count} × ${words}` : words,
        roll,
        after: found && (() => rolled(found.l, found.entry)),
      };
    });
    return steps.some((s) => s.roll) ? <RollButtons rolls={steps} onRoll={onRoll} className="flex flex-wrap items-center gap-2 py-1" /> : null;
  };

  return {
    under: (list, item) => {
      const rows = [multiattackRow(list, item), rechargeRow(list, item), dailyRow(list, item), resistanceRow(list, item), legendaryRow(list, item)].filter(Boolean);
      // The sheet's uses pill draws its focus ring in the sheet's accent, which a card has none of.
      return rows.length > 0 && <div className="pt-1 pb-2 [--sheet-accent:var(--color-brand)]">{rows.map((row, i) => <div key={i}>{row}</div>)}</div>;
    },
    // In the block's head line, where a count stands beside its title.
    legendaryHead: legendary && <>
      <span className="font-normal normal-case tracking-normal text-ink-muted">{`${legendary.left} of ${legendary.max} left.`}</span>
      {legendary.used > 0 && (
        <Button variant="soft-ghost" className="-my-3.5 -mr-4 ml-auto normal-case tracking-normal" onClick={() => send({ legendary: { used: legendary.used - 1 } })}>Give back</Button>
      )}
    </>,
    rolled,
  };
}
