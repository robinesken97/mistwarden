// Added for Mistwarden on 2026-12-22.
import { useRef } from 'react';
import { changeFeaturePool, createSlotFromPoints, sheetPools, slotToPoints } from '@/utils/featureBlocks';
import { lineText } from '@/utils/logLine';
import type socketClient from '@/services/socket';
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems/fifthEdition';

/** The sheet with `by` points back in (or, below 0, spent from) feature `index`'s pool. Refuses what the pool does not hold. */
export function shiftPool(sheet: Sheet, index: number, name: string, by: number): Sheet {
  const pool = sheetPools(sheet).find((p) => p.index === index && p.name === name);
  if (!pool) throw new Error('The features changed meanwhile. Open the sheet again.');
  if (pool.remaining + by < 0) throw new Error(`${name} has only ${pool.remaining} left.`);
  return changeFeaturePool(sheet, index, name, { remaining: Math.min(pool.max, pool.remaining + by) }).sheet;
}

export interface FeaturePoolActions {
  /** `by` below 0 spends; `told` says a spend in the chat, so the GM knows what to heal (Lay on Hands). True once it is saved. */
  shift: (index: number, name: string, by: number, told?: boolean) => Promise<boolean>;
  /** Sorcery points made into a spell slot of `slot`, or a slot of it into points (Font of Magic). */
  convert: (index: number, name: string, what: 'create' | 'turn', slot: number | 'pact') => void;
  /** A feature's die given to another character (the server spends the use). Only with a campaign and its socket. */
  give?: { campaignId: string; selfId: string; send: (index: number, name: string, toCharacterId: string) => Promise<GiveRefusal | null> };
  /** A form taken by the feature's use (Wild Shape): useSheetForm.ts. */
  shape?: import('./useSheetForm').FormShapeActions;
}

/** Why a die was not given; `lost` where the server did not answer, so the use may be spent all the same. */
export interface GiveRefusal { error: string; lost?: boolean }

/** What giving a die needs from the table. */
export interface PoolTable {
  socket: Pick<typeof socketClient, 'grantDie'>;
  campaignId: string;
  characterId: string;
  reload: () => void;
  warn: (warning: string) => void;
}

/** What the sheet does with a feature's pool: each change is a step applied to the sheet as stored now. */
export function useFeaturePools({ move, say, table }: {
  table?: PoolTable;
  move: (change: (sheet: Sheet) => Sheet, failed: string) => Promise<boolean>;
  say: (text: string) => Promise<void>;
}): FeaturePoolActions {
  // Features with a slot made or a die given under way: a double tap never does it twice. Points are counted tap by tap.
  const busy = useRef(new Set<number>());
  const once = (index: number, run: () => Promise<unknown>) => {
    if (busy.current.has(index)) return;
    busy.current.add(index);
    void run().finally(() => busy.current.delete(index));
  };
  return {
    shift: async (index, name, by, told) => {
      const done = await move((sheet) => shiftPool(sheet, index, name, by), `The points of ${name} could not be saved.`);
      if (done && told && by < 0) await say(lineText('uses', name, by === -1 ? '1 point' : `${-by} points`));
      return done;
    },
    convert: (index, name, what, slot) => once(index, () => move(
      (sheet) => (what === 'create' ? createSlotFromPoints(sheet, index, name, Number(slot)) : slotToPoints(sheet, index, name, slot)),
      'The spell slot could not be saved.')),
    give: table && {
      campaignId: table.campaignId,
      selfId: table.characterId,
      send: async (featureIndex, featureName, toCharacterId) => {
        if (busy.current.has(featureIndex)) return { error: 'The die is already on its way.' };
        busy.current.add(featureIndex);
        try {
          const answer = await table.socket.grantDie({ fromCharacterId: table.characterId, featureIndex, featureName, toCharacterId });
          if (answer.ok) { if (answer.warning) table.warn(answer.warning); return null; }
          // A lost answer may have spent the use: the sheet is read again, and nothing is sent twice.
          table.reload();
          return 'local' in answer && answer.local
            ? { error: 'No answer from the server. Check the uses left before you give it again.', lost: true }
            : { error: answer.error };
        } finally {
          busy.current.delete(featureIndex);
        }
      },
    },
  };
}
