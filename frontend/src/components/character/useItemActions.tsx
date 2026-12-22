// Added for Mistwarden on 2026-12-22 (3a, items).
// ============================================
// What an item of the 5E sheet does beyond Use: a Spell Scroll read and a spell cast from a wand or staff, both answered
// by the server (item.scroll.read, item.charges.cast), ammunition fired by hand (a sheet save) and searched for after the
// fight (item.ammo.recover). The dialog says the server's answer. One action is out at a time, so a double tap spends once,
// and nothing is sent again on its own.
// ============================================

import { useRef, useState, type ReactNode } from 'react';
import { Search, ScrollText, WandSparkles, type LucideIcon } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import type { ItemAck, socketClient } from '@/services/socket';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { RollMode } from '@/utils/rollModes';
import { lineText } from '@/utils/logLine';
import { fireAmmunition } from '@/utils/sheetMechanics';

export interface ItemActions {
  /** A request is out: the server buttons wait for its answer. */
  busy: boolean;
  /** Spend by hand: one piece off the row, without a table too. */
  fire: (index: number, name: string) => void;
  /** What needs the server: absent without a joined table. */
  table?: {
    read: (index: number, name: string) => void;
    cast: (index: number, name: string, spell: string, spend?: boolean) => void;
    recover: () => void;
    /** Why there is no search for ammunition now, or null. */
    noSearch: string | null;
  };
}

interface Result { title: string; icon: LucideIcon; lines: string[]; anyway?: () => void }

interface Options {
  socket?: typeof socketClient | null;
  characterId: string;
  campaignId?: string | null;
  isGm: boolean;
  inFight: boolean;
  rollMode: RollMode;
  move: (change: (sheet: FifthEditionCharacterData) => FifthEditionCharacterData, failed: string) => Promise<boolean>;
  say: (text: string) => Promise<void>;
  reload: () => void;
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
const signed = (n: number) => (n < 0 ? `${n}` : `+${n}`);
const charge = (n: number) => `${n} charge${n === 1 ? '' : 's'}`;

export function useItemActions({ socket, characterId, campaignId, isGm, inFight, rollMode, move, say, reload }: Options): { items: ItemActions; dialog: ReactNode; open: boolean } {
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const out = useRef(false);

  const once = async (action: () => Promise<unknown>) => {
    if (out.current) return;
    out.current = true;
    try { await action(); } finally { out.current = false; }
  };

  // One request: the answer's lines in the dialog, or the server's refusal; then the sheet as the server holds it now.
  const ask = <T,>(title: string, icon: LucideIcon, request: () => Promise<ItemAck<T>>, told: (answer: Extract<ItemAck<T>, { ok: true }>) => { lines: string[]; anyway?: () => void; log?: string }) =>
    void once(async () => {
      setBusy(true);
      try {
        const answer = await request();
        if (!answer.ok) {
          setResult({ title, icon, lines: [sentence(answer.error), ...(answer.local ? ['Check the inventory before you try again.'] : [])] });
          return;
        }
        const { log, lines, anyway } = told(answer as Extract<ItemAck<T>, { ok: true }>);
        setResult({ title, icon, anyway, lines: [...lines, ...(answer.warning ? [sentence(answer.warning)] : [])] });
        if (log) await say(log);
      } finally {
        setBusy(false);
        reload();
      }
    });

  const read = (index: number, name: string, onClassList?: boolean): void => ask(
    name, ScrollText,
    () => socket!.readScroll({ characterId, itemIndex: index, itemName: name, ...(rollMode !== 'normal' && { mode: rollMode }), ...(onClassList && { onClassList }) }),
    (a) => {
      // Stays in the pack: nothing to tell the table. The DM may rule the spell onto the list and read it (the server takes that word from the GM alone).
      if (a.outcome === 'unintelligible') return { lines: [`${a.spell} is not on the reader's class list, so the scroll cannot be read. It is not used up.`], ...(isGm && { anyway: () => read(index, name, true) }) };
      const checked = a.check ? `Ability check ${a.check.total} against DC ${a.check.dc}: ${a.outcome === 'failed' ? 'failed' : 'passed'}.` : null;
      if (a.outcome === 'failed') return { lines: [checked ?? 'The ability check failed.', `${a.spell} is lost and the scroll is used up.`], log: lineText('uses', name, 'the check failed') };
      if (a.outcome !== 'cast') return { lines: ['The scroll was not read.'] };
      return {
        lines: [...(checked ? [checked] : []), `${a.spell} is cast ${a.level ? `at level ${a.level}` : 'as a cantrip'}.`, `Save DC ${a.saveDc}, attack bonus ${signed(a.attackBonus)}.`, 'The scroll is used up.'],
        log: lineText('uses', name),
      };
    },
  );

  const cast = (index: number, name: string, spell: string, spend?: boolean) => ask(
    name, WandSparkles,
    () => socket!.castFromItem({ characterId, itemIndex: index, itemName: name, spell, ...(spend === false && { spend }) }),
    (a) => {
      const numbers = [a.saveDc !== undefined && `save DC ${a.saveDc}`, a.attackBonus !== undefined && `attack bonus ${signed(a.attackBonus)}`, a.abilityModifier !== undefined && /cure wounds/i.test(a.spell) && `spellcasting modifier ${signed(a.abilityModifier)}`].filter((part): part is string => !!part);
      const left = a.left === null ? '' : `, ${a.left} left`;
      return {
        lines: [
          `${a.spell} is cast ${a.level ? `at level ${a.level}` : 'as a cantrip'}.`,
          ...(numbers.length ? [sentence(numbers.join(', ').replace(/^./, (c) => c.toUpperCase()))] : []),
          ...(a.charges === 0 ? ['It takes no charge.'] : [a.spent ? `${charge(a.charges)} spent${left}.` : `No charge was taken${left}.`]),
          ...(a.lastChargeD20 ? ["That was the last charge: roll a d20 as the item's text says."] : []),
        ],
        log: lineText('casts', a.spell, `from ${name}`),
      };
    },
  );

  const recover = () => ask(
    'Recover ammunition', Search,
    () => socket!.recoverAmmo(characterId),
    (a) => ({ lines: a.recovered.length ? a.recovered.map((row) => `${row.name}: ${row.count} back.`) : ['Nothing was spent since the last search.'] }),
  );

  const items: ItemActions = {
    busy,
    fire: (index, name) => void once(() => move((sheet) => fireAmmunition(sheet, index, name), 'The shot could not be saved.')),
    ...(socket && campaignId && {
      table: {
        read: (index, name) => read(index, name),
        cast,
        recover,
        noSearch: inFight && !isGm ? 'Search for it after the fight.' : null,
      },
    }),
  };

  const dialog = result && (
    <Modal open title={result.title} icon={result.icon} onClose={() => setResult(null)}
      footer={<>
        {result.anyway && <Button type="button" variant="soft" disabled={busy} onClick={result.anyway}>Read anyway</Button>}
        <Button type="button" variant="soft-accent" onClick={() => setResult(null)}>Done</Button>
      </>}>
      {/* One text, a sentence a line (paragraphs would read as unruled rows), trimmed to its ink so the head's 24 px and the footer's air hold. */}
      <p role="status" className="whitespace-pre-line text-base text-ink [text-box:trim-both_cap_alphabetic] not-supports-[text-box:trim-both_cap_alphabetic]:-my-[.3125rem]">{result.lines.join('\n')}</p>
    </Modal>
  );

  return { items, dialog, open: !!result };
}
