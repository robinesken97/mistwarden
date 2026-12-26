// Added for Mistwarden on 2026-12-22 (3a, items).
// ============================================
// What an item of the 5E sheet does beyond Use: a Spell Scroll read and a spell cast from a wand or staff, both answered
// by the server (item.scroll.read, item.charges.cast), ammunition fired by hand (a sheet save) and searched for after the
// fight (item.ammo.recover). The dialog says the server's answer (a scroll or a cast as a cast's head, ItemCastResult). One server action is out at a time, so a double tap spends
// once, and nothing is sent again on its own. A shot by hand is a queued sheet save like any other: every tap counts.
// ============================================

import { useRef, useState, type ReactNode } from 'react';
import { Search, ScrollText, WandSparkles, type LucideIcon } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import type { SheetRollHandler } from '@/components/character-sheets/useSheetRolls';
import type { ItemAck, socketClient } from '@/services/socket';
import type { TypedRoll } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { RollMode } from '@/utils/rollModes';
import type { Ability } from '@/utils/levelUp';
import { lineText } from '@/utils/logLine';
import { itemSpellCast, scrollSpellOf } from '@/utils/rules/itemUse';
import { formatModifier, spellcastingAbilityKey, spellcastingAbilityModifier } from '@/utils/rules/fifthEdition';
import type { AskLook } from '@/components/sheet/useAskRoll';
import { withBestSpellAbility } from '@/utils/rules/spellAbility';
import { fireAmmunition, seenRow } from '@/utils/sheetMechanics';
import ItemCastResult, { type CastView } from './ItemCastResult';
import { lastingSpellOf } from '@/utils/rules/effects/lasting';

export interface ItemActions {
  /** The button whose request is out (`read 0`, `cast 1 Fireball`, `recover`), or null: the server buttons wait for its answer. */
  busy: string | null;
  /** Spend by hand: one piece off the row, without a table too. */
  fire: (index: number, name: string) => void;
  /** What needs the server: absent without a joined table. */
  table?: {
    read: (index: number, name: string) => void;
    /** `charges`: how many go into a spell that grows with them; its cost where unset. */
    cast: (index: number, name: string, spell: string, spend?: boolean, charges?: number) => void;
    recover: () => void;
    /** Why there is no search for ammunition now, or null. */
    noSearch: string | null;
  };
}

interface Result { title: string; icon: LucideIcon; view?: CastView; lines: string[]; anyway?: () => void }

/** An item's cast told to the server before the item spends anything (useSheetActions.tsx). `run` is what follows once it is taken, "Cast anyway" pressed later too. */
export interface ItemCastTold { item: string; spell: { name: string; level: number }; castFrom: 'item' | 'scroll'; run: () => Promise<void>; dropped?: () => void }
/** Null where there is nobody to tell it of (no token of its own on the map): the item then casts by itself. */
export type TellItemCast = (cast: ItemCastTold) => Promise<boolean> | null;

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
  /** The sheet as shown: its casting classes and level. */
  sheet: FifthEditionCharacterData;
  /** How the page files its rolls: the scroll's check is logged so (the server keeps an NPC's secret by itself). */
  filed?: { characterName?: string; tokenId?: string; mapId?: string; secret?: boolean };
  /** Real dice (useSheetView): asks for a scroll's check, so that the server rolls none. */
  typedRoll?: (expression: string, purpose: string, look: AskLook) => Promise<TypedRoll | null>;
  /** The sheet's own roll, for the dice of a spell cast. */
  onRoll?: SheetRollHandler;
  /** Absent where a cast is not told to the server. */
  tell?: TellItemCast;
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
const charge = (n: number) => `${n} charge${n === 1 ? '' : 's'}`;

export function useItemActions({ socket, characterId, campaignId, isGm, inFight, rollMode, move, say, reload, sheet, filed, typedRoll, onRoll, tell }: Options): { items: ItemActions; dialog: ReactNode; open: boolean } {
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const out = useRef(false);

  // `before`: the cast to tell the server first, which then stands in the log in place of the chat line. `cast` of an answer: one that is known only now.
  // One request: the answer in the dialog, or the server's refusal under the head it was asked with; then the sheet as the server holds it now.
  const ask = <T,>(key: string, title: string, icon: LucideIcon, asked: CastView | undefined, request: () => Promise<ItemAck<T> | null>, told: (answer: Extract<ItemAck<T>, { ok: true }>) => { view?: CastView; lines: string[]; anyway?: () => void; log?: string; cast?: Omit<ItemCastTold, 'run' | 'dropped'> }, before?: () => Promise<Omit<ItemCastTold, 'run' | 'dropped'> | null>) =>
    void (async () => {
      if (out.current) return;
      out.current = true;
      setBusy(key);
      const go = async (inLog: boolean) => {
        try {
          const answer = await request();
          if (!answer) return;
          if (!answer.ok) {
            setResult({ title, icon, view: asked, lines: [sentence(answer.error), ...(answer.local ? ['Check the inventory before you try again.'] : [])] });
            return;
          }
          const { log, view, lines, anyway, cast } = told(answer as Extract<ItemAck<T>, { ok: true }>);
          setResult({ title, icon, view, anyway, lines: [...(answer.warning ? [sentence(answer.warning)] : []), ...lines] });
          // Refused, a cast known only now leaves the chat line: what it was cast from is spent.
          let taken = inLog;
          // A spell that asks at whom first is still being picked: its line is written where the pick is dropped.
          const picks = !!cast && !!lastingSpellOf(cast.spell.name);
          const telling = !inLog && cast ? tell?.({ ...cast, run: async () => { taken = true; }, ...(picks && log && { dropped: () => void say(log) }) }) : null;
          await telling;
          if (log && !taken && !(telling && picks)) await say(log);
        } finally {
          reload();
        }
      };
      try {
        const cast = tell && await before?.();
        await ((cast && tell({ ...cast, run: () => go(true) })) || go(false));
      } finally {
        out.current = false;
        setBusy(null);
      }
    })();

  // As the server casts from an item: with the best ability of the character's casting classes.
  const caster = withBestSpellAbility(sheet);
  const castingAbility = spellcastingAbilityKey(caster.spellcasting?.ability) as Ability | null;
  const head = (spell: string | null | undefined, level: number | null = null): CastView | undefined => (spell ? { spell, level, cast: false } : undefined);

  const read = (index: number, name: string, onClassList?: boolean): void => {
    const send = (more: { byHand?: boolean; typed?: TypedRoll; look?: boolean }) => socket!.readScroll({ characterId, itemIndex: index, itemName: name, ...(rollMode !== 'normal' && { mode: rollMode }), ...(onClassList && { onClassList }), ...more, ...(filed && { roll: filed }) });
    ask(
    `read ${index}`, name, ScrollText, head(scrollSpellOf(sheet.inventory?.[index] ?? { name })?.spell),
    async () => {
      const answer = await send(typedRoll ? { byHand: true } : {});
      if (!typedRoll || !answer.ok || answer.outcome !== 'check') return answer;
      const d20 = rollMode === 'advantage' ? '2d20kh1' : rollMode === 'disadvantage' ? '2d20kl1' : '1d20';
      const typed = await typedRoll(`${d20}${formatModifier(spellcastingAbilityModifier(caster))}`, `Reading check, DC ${answer.dc}`, { icon: ScrollText });
      return typed && send({ typed });
    },
    (a) => {
      // Stays in the pack: nothing to tell the table. The DM may rule the spell onto the list and read it (the server takes that word from the GM alone).
      if (a.outcome === 'unintelligible') return { view: { spell: a.spell, level: null, cast: false, unreadable: true }, lines: [`${a.spell} is not on the reader's class list, so the scroll cannot be read. It is not used up.`], ...(isGm && { anyway: () => read(index, name, true) }) };
      const check = a.check && { total: a.check.total, dc: a.check.dc, passed: a.outcome !== 'failed', ability: castingAbility };
      if (a.outcome === 'failed') return { view: { spell: a.spell, level: null, cast: false, check }, lines: [`${a.spell} is lost and the scroll is used up.`], log: lineText('uses', name, 'the check failed') };
      if (a.outcome !== 'cast') return { view: head(a.spell), lines: ['The scroll was not read.'] };
      return {
        view: { spell: a.spell, level: a.level, cast: true, check, saveDc: a.saveDc, attackBonus: a.attackBonus, abilityModifier: spellcastingAbilityModifier(caster) },
        lines: ['The scroll is used up.'],
        log: lineText('uses', name),
        cast: { item: name, spell: { name: a.spell, level: a.level }, castFrom: 'scroll' },
      };
    },
    // The check comes before the cast: with one to make, the cast is told once it is passed.
    async () => {
      const seen = await send({ look: true });
      return seen.ok && seen.outcome === 'cast' ? { item: name, spell: { name: seen.spell, level: seen.level }, castFrom: 'scroll' } : null;
    },
    );
  };

  const cast = (index: number, name: string, spell: string, spend?: boolean, charges?: number) => ask(
    `cast ${index} ${spell}`, name, WandSparkles, head(spell),
    () => socket!.castFromItem({ characterId, itemIndex: index, itemName: name, spell, ...(charges !== undefined && { charges }), ...(spend === false && { spend }) }),
    (a) => {
      const left = a.left === null ? '' : `, ${a.left} left`;
      return {
        view: { spell: a.spell, level: a.level, cast: true, saveDc: a.saveDc, attackBonus: a.attackBonus, abilityModifier: a.abilityModifier ?? spellcastingAbilityModifier(caster) },
        lines: [
          ...(a.charges === 0 ? ['It takes no charge.'] : [a.spent ? `${charge(a.charges)} spent${left}.` : `No charge was taken${left}.`]),
          ...(a.lastChargeD20 ? ["That was the last charge: roll a d20 as the item's text says."] : []),
        ],
        log: lineText('casts', a.spell, `from ${name}`),
      };
    },
    async () => {
      const made = itemSpellCast(sheet.inventory?.[index] ?? { name }, spell, { saveDc: 0, attackBonus: 0, abilityModifier: 0 }, charges);
      return made.ok ? { item: name, spell: { name: made.spell, level: made.level }, castFrom: 'item' } : null;
    },
  );

  const recover = () => ask(
    'recover', 'Recover ammunition', Search, undefined,
    () => socket!.recoverAmmo(characterId),
    (a) => ({ lines: a.recovered.length ? a.recovered.map((row) => `${row.name}: ${row.count} back.`) : ['Nothing was spent since the last search.'] }),
  );

  const items: ItemActions = {
    busy,
    fire: (index, name) => {
      const seen = seenRow(sheet.inventory, index);
      void move((stored) => fireAmmunition(stored, index, name, { overrule: isGm, seen }), 'The shot could not be saved.');
    },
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
        {result.anyway && <Button type="button" variant="soft" loading={!!busy} onClick={result.anyway}>Read anyway</Button>}
        <Button type="button" variant="soft-accent" onClick={() => setResult(null)}>Done</Button>
      </>}>
      {/* Without a spell: one text, a sentence a line (paragraphs would read as unruled rows), trimmed to its ink so the head's 24 px and the footer's air hold. */}
      {result.view
        ? <ItemCastResult view={result.view} lines={result.lines} campaignId={campaignId ?? null} characterLevel={sheet.level ?? 1} onRoll={onRoll} />
        : <p role="status" className="whitespace-pre-line text-base text-ink [text-box:trim-both_cap_alphabetic] not-supports-[text-box:trim-both_cap_alphabetic]:-my-[.3125rem]">{result.lines.join('\n')}</p>}
    </Modal>
  );

  return { items, dialog, open: !!result };
}
