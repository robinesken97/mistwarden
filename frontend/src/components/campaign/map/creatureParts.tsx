// ============================================
// The GM's controls for what the server keeps of a stat block creature
// (backend services/creatureCombat.ts): Recharge, X/Day, legendary actions,
// Legendary Resistance, the Multiattack's steps and the forms of its Shapechanger
// trait, for the card's block (creature/BlockTab). The server reads the stat block;
// what it does not name gets no control. GM only (StatBlockCards).
// ============================================

import { useEffect, useState, type ReactNode } from 'react';
import type { GameSystem, Token } from '@/types';
import type { CreatureUpdateRequest } from '@/services/socket';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { rollForResult, tokenRollFields, useTableRoll } from '@/hooks/useTableRoll';
import type { RollButton } from '@/components/campaign/npc-stat-blocks/FifthEditionStatBlock';

export type EntryList = 'traits' | 'actions' | 'bonusActions' | 'reactions' | 'legendaryActions';
type Entry = { name: string; description: string };
type Ref = { list: EntryList; name: string; key: string };
type Count = { max: number; used: number; left: number };

/** A spell of a creature's list, its name lowercased as the server keeps it. */
export interface CreatureSpell { name: string; note?: string; beforeCombat?: true }

/** One of its spellcasting traits with what is left of it; `slots` null: cantrips. */
export interface CreatureCasting {
  trait: string;
  innate: boolean;
  ability: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
  saveDc: number | null;
  attackBonus: number | null;
  casterLevel: number | null;
  atWill: CreatureSpell[];
  levels: Array<{ level: number; spells: CreatureSpell[]; slots: Count | null }>;
  perDay: Array<CreatureSpell & Count>;
  /** Set where the trait's name counts the uses: one counter for its spells. */
  dailyKey?: string;
}

/** The creature as `token.creature.get` and `.state` send it (backend utils/creatureState.ts, the fields used here). */
export interface CreatureView {
  recharge: Array<Ref & { recharge: { min: number } | { rest: 'short' | 'long' }; ready: boolean; rolled?: number }>;
  daily: Array<Ref & Count>;
  legendary: { max: number | null; used: number; left: number | null; actions: Array<{ name: string; key: string; cost: number }> } | null;
  legendaryResistance: Count | null;
  multiattack: { text: string; steps: Array<{ kind: 'use' | 'attack'; count: number; label: string; action: string | null }> } | null;
  /** `current` null: its true form. `unusable`: the entries it cannot use as it is now. */
  form: { current: string | null; options: Array<{ name: string; size: string | null }>; noActions: boolean; unusable: Array<{ list: EntryList; name: string }> } | null;
  spellcasting?: CreatureCasting[];
  /** Spellcasting traits the server could not read. */
  spellsUnread?: string[];
}

/** What the card's block draws for the GM. */
export interface CreatureParts {
  /** The buttons of an entry, whether it is used up, and the line under it. */
  entry: (list: EntryList, item: Entry) => { buttons: RollButton[]; /** A Multiattack's steps. */ steps: string[]; spent: boolean; note?: string; /** Uses of a daily entry or a resistance. */ count?: Count; /** It belongs to another form than the creature's now. */ otherForm: boolean; /** A legendary action there are enough left for: count it, and take that back. */ legendary?: { spend: () => Promise<boolean>; giveBack: () => Promise<void> } };
  /** The forms it can take, the one it is in, and the change to another (null: its true one). */
  forms: { current: string | null; options: Array<{ name: string; size: string | null }>; change: (form: string | null) => void } | null;
  /** The legendary actions left of those there are. */
  legendary: { left: number; max: number } | null;
  /** The buttons of the legendary actions as a whole, above them. */
  legendaryButtons: RollButton[];
  /** A roll of the entry was made: a ready Recharge entry is spent by it. */
  rolled: (list: EntryList, item: Entry) => void;
  /** Its spells, and what spends or gives back a slot or a use; each answers whether the server took it. */
  casting: CreatureCasting[];
  stepSlot: (level: number, step: 1 | -1) => Promise<boolean>;
  stepSpell: (name: string, step: 1 | -1) => Promise<boolean>;
  /** A spell list could not be read: the DM counts it by hand. */
  unread?: boolean;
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

  const send = (change: Omit<CreatureUpdateRequest, 'mapId' | 'tokenId'>) =>
    Promise.resolve(socket.updateCreature({ mapId, tokenId: token.id, ...change })).then((ack) => {
      if (ack?.ok) setView(ack.creature as CreatureView);
      return !!ack?.ok;
    });
  const casting = view.spellcasting ?? [];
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

  // The Multiattack's steps, as its second line says them ("2 Claws").
  const multiattackSteps = (list: EntryList, item: Entry): string[] => {
    const multi = view.multiattack;
    if (!multi || (list !== 'actions' && list !== 'bonusActions') || !/^Multiattack\b/i.test(item.name.trim()) || item.description.trim() !== multi.text) return [];
    return multi.steps.map((step) => {
      const name = step.label.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
      return step.kind === 'use' ? name : `${step.count} ${name}`;
    });
  };

  return {
    casting,
    unread: !!view.spellsUnread?.length,
    stepSlot: (level, step) => send({ slot: { level, step } }),
    stepSpell: (name, step) => send({ spell: { key: name, step } }),
    entry: (list, item) => {
      const recharge = rechargeOf(list, item);
      const daily = view.daily.find((d) => d.list === list && d.name === item.name);
      const resistance = list === 'traits' && /^Legendary Resistance\b/i.test(item.name) ? view.legendaryResistance : null;
      const action = list === 'legendaryActions' ? legendary?.actions.find((a) => a.name === item.name) : undefined;
      const words = action && action.cost > 1 ? `Use ${action.cost} actions` : 'Use';
      const affordable = !!action && !view.form?.noActions && action.cost <= (legendary!.left ?? 0);
      const spend = () => send({ legendary: { spend: action!.key } });
      return {
        steps: multiattackSteps(list, item),
        buttons: [
          ...(recharge ? rechargeButtons(recharge) : []),
          ...(daily ? countButtons(daily.key, daily, (step) => send({ daily: { key: daily.key, step } })) : []),
          ...(resistance ? countButtons('Legendary Resistance', resistance, (step) => send({ resistance: { step } })) : []),
          ...(action ? [{ label: words, name: `${words}: ${action.key}`, disabled: !affordable, onClick: () => void spend() }] : []),
        ],
        spent: recharge?.ready === false || daily?.left === 0 || resistance?.left === 0,
        count: daily ?? resistance ?? undefined,
        note: recharge?.rolled ? `Rolled ${recharge.rolled}, still spent.` : undefined,
        otherForm: !!view.form?.unusable.some((e) => e.list === list && e.name === item.name),
        ...(affordable && { legendary: { spend, giveBack: async () => { for (let i = 0; i < action!.cost; i++) await send({ legendary: { step: -1 } }); } } }),
      };
    },
    forms: view.form && { current: view.form.current, options: view.form.options, change: (form) => send({ form }) },
    legendary: legendary && { left: legendary.left!, max: legendary.max! },
    legendaryButtons: legendary && legendary.used > 0 ? [{ label: 'Give back', name: 'Give back: legendary action', onClick: () => send({ legendary: { step: -1 } }) }] : [],
    rolled,
  };
}
