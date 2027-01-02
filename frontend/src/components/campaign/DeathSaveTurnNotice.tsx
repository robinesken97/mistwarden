// Added for Mistwarden on 2026-12-12.
/**
 * The prompts on the table page for a character of this user's, with no sheet
 * of it open: the death save on its turn at 0 hit points (neither dead nor
 * stable), Roll death save or a d20 rolled by hand, then the outcome; a death
 * save proposal of the suggest mode whenever it comes; a concentration save
 * owed. Worked out from the initiative order and the character as stored
 * (useDeathSaves, useConcentrationSave), so a reload or a reconnect shows
 * them again. The owner's alone; the GM rolls for an absent player from the
 * sheet. The notices stack in one place: the open dock panel's slot, or the
 * host over the map.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { api } from '@/services/api';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { concentrationJudged, concentrationSaveRoll, useConcentrationSave } from '@/components/character/useConcentrationSave';
import { useSheetView } from '@/components/sheet/useSheetView';
import { useAskRoll } from '@/components/sheet/useAskRoll';
import { lineText } from '@/utils/logLine';
import { concentrationMode, dropConcentrationSave, endConcentration } from '@/utils/sheetMechanics';
import { MessageType, type Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useDeathSaves, useDeathSavesOnASheet } from '@/components/character/useDeathSaves';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { FoldingNotice } from '@/components/ui/PromptCard';
import StateIcon from '@/components/ui/StateIcon';
import { Heart } from 'lucide-react';
import { holdNotices, InTableNotice, typingIn, useHeld, type Held } from '@/components/ui/noticeFold';
import { glide, noticeMotion } from '@/components/ui/slideAway';
import { holdPressAfterMove, stackMoved } from '@/components/ui/stackSettle';
import { useStatBlockCards } from '@/components/campaign/map/statCardSlots';
import { isPhoneLayout, useTableLayout } from '@/contexts/LayoutContext';
import { ConcentrationHint, DeathSaveHint } from '@/components/character-sheets/fifth-edition/components/LivePanels';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { useTableChrome } from '@/stores/tableChromeStore';
import { CARD_COLUMN, NOTICE_EDGES_CLASS } from '@/constants/layout';
import { cn } from '@/utils/cn';
import { playsSheet } from '@/utils/standIns';

// ── The table's notices stack in one place over the map (TableNoticeHost), so two never cover each other ──

const slotListeners = new Set<() => void>();
let floatSlot: HTMLElement | null = null;
const setFloatSlot = (element: HTMLElement | null) => {
  if (floatSlot === element) return;
  floatSlot = element;
  for (const listener of slotListeners) listener();
};

/** Where a table notice goes: the stack over the map. */
function useNoticeSlot(): HTMLElement | null {
  return useSyncExternalStore((listener) => { slotListeners.add(listener); return () => { slotListeners.delete(listener); }; }, () => floatSlot);
}

// The order the notices came in: a box joins the slot by it.
let arrivals = 0;

/** A notice in its slot, in the character's accent colour; `null` until the page has a slot. */
export function TableNotice({ themeColor, children, ...data }: { themeColor?: string; children: React.ReactNode } & { [key: `data-${string}`]: boolean | string | undefined }) {
  const slot = useNoticeSlot();
  // The card's own box, put in the slot in the order it came, so nothing in it is drawn anew: what was typed stays.
  const [box] = useState(() => {
    const el = document.createElement('div');
    // Alone in its slot, a card may be held below its height (its rows scroll); several keep theirs and the stack scrolls.
    el.className = 'flex flex-col only:min-h-0';
    el.dataset.arrived = String(++arrivals);
    return el;
  });
  useLayoutEffect(() => {
    if (!slot) return;
    glide(slot, () => slot.insertBefore(box, [...slot.children].find((c) => Number((c as HTMLElement).dataset.arrived) > Number(box.dataset.arrived)) ?? null));
    const leave = noticeMotion(box);
    // A card that comes or goes moves the others (stackSettle); noticeFold says when one unfolds.
    stackMoved();
    return () => { leave?.(); glide(slot, () => box.remove()); stackMoved(); };
  }, [slot, box]);
  // Counted once a card is in the stack: a new card folds whatever stood in front of the cards, unless it is typed in.
  const shown = !!slot;
  useLayoutEffect(() => {
    if (!shown) return;
    holdNotices((typingIn()?.dataset.holds as Held | undefined) ?? null);
    useTableChrome.setState((st) => ({ waiting: st.waiting + 1 }));
    return () => {
      useTableChrome.setState((st) => ({ waiting: st.waiting - 1 }));
      if (!useTableChrome.getState().waiting) holdNotices(null);
    };
  }, [shown]);
  if (!slot) return null;
  return createPortal(
    <div data-table-card="" onClickCapture={holdPressAfterMove} className="flex min-h-0 flex-col" style={sheetAccentVariables(themeColor)} {...data}>
      <InTableNotice.Provider value>{children}</InTableNotice.Provider>
    </div>,
    box,
  );
}

/**
 * The stack the table's notices (a death save, a concentration save, the
 * table's questions) go in: on the body, as the
 * compact layout's panels are (compact/BottomSheet.tsx), so it is in front
 * of the dock's panel; a dialog opened later is in front of it. Over the
 * table's floating frame: above the bottom bar, the full width
 * on a phone and elsewhere a column of a stat block's width beside the rail,
 * the newest at the foot (on a phone an open stat block's head over them,
 * `noticeHeadSlot`); it says how far up it reaches (`notices`), which a
 * stat block and the area card keep clear of. Off the table: under the header,
 * and at the foot from 1024 px. Once it does not fit it scrolls, held at the
 * newest (column-reverse). The scroller is 12 px wider than the cards: its bar
 * lies beside them, and their shadows are not cut at the sides. Mounted once.
 */
export function TableNoticeHost() {
  const cover = useTableChrome((st) => st.mapCover);
  const mapTop = useTableChrome((st) => st.mapTop);
  const rail = useTableChrome((st) => st.rail);
  const block = useStatBlockCards((st) => st.cards.length > 0);
  const layout = useTableLayout();
  const table = cover.top > 0;
  const held = useHeld();
  // Under the top cards (a toast, an encounter's strip), over what is held open below: a phone's stat block, the dock's sheet.
  const toastRoom = useTableChrome((st) => st.toastRoom + st.stripRoom);
  // A phone's panel as its head alone stands on the cards (DesktopTable).
  const sheetHead = useTableChrome((st) => st.sheetHead);
  // A phone's video stands between those and the cards: the oldest scroll out where it is (AtmosphereYouTube).
  const videoRoom = useTableChrome((st) => st.videoRoom);
  const atTop = table && held !== null && (held === 'sheet' || isPhoneLayout(layout));
  const stack = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = stack.current;
    if (!el || !table) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      useTableChrome.setState({
        notices: el.offsetHeight && !atTop ? Math.max(0, Math.round(window.innerHeight - box.top)) : 0,
        stackFoot: el.offsetHeight && atTop ? Math.round(box.bottom) : 0,
      });
    };
    measure();
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    watch?.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      watch?.disconnect();
      window.removeEventListener('resize', measure);
      useTableChrome.setState({ notices: 0, stackFoot: 0 });
    };
  }, [table, cover, mapTop, atTop, toastRoom, sheetHead, videoRoom]);
  const clear = (px: number) => (px ? `min(${px}px, 50dvh)` : undefined);
  // Under a notice at the top of the column; wide and on a tablet an open stat block's head stays in its place above the stack.
  const top = cover.top ? `calc(${clear(cover.top)} + ${mapTop + toastRoom + (sheetHead?.height ?? 0) + (atTop ? 0 : videoRoom)}px${block && !isPhoneLayout(layout) ? ' + 4.25rem' : ''})` : undefined;
  const headSlot = useCallback((el: HTMLDivElement | null) => useTableChrome.setState({ noticeHeadSlot: el }), []);
  return (
    <FloatingLayer motion={null}>
      <div
        data-notice-host=""
        className={cn(
          // Under a card the DM opened from the map's rail (z-31, MapRail), which stands in the same place.
          'pointer-events-none fixed inset-x-0 z-50 flex justify-center in-data-rail-card:z-30',
          table
            ? cn('top-[calc(0.5rem+env(safe-area-inset-top))] px-2 sm:justify-end', atTop ? 'items-start' : 'items-end', cover.bottom ? 'bottom-2' : 'bottom-[max(0.5rem,env(safe-area-inset-bottom))]')
            : cn(NOTICE_EDGES_CLASS, 'items-start px-3 min-[1024px]:items-end min-[1024px]:justify-end min-[1024px]:pr-[4.75rem]'),
        )}
        style={{
          marginTop: top, marginRight: cover.right || undefined, marginBottom: atTop ? undefined : clear(sheetHead?.foot ?? cover.bottom), marginLeft: cover.left || undefined,
          // Left of the rail, 8 px between them as between the other cards.
          paddingRight: table && layout !== 'phone' && rail ? rail + 16 : undefined,
        }}
      >
        <div
          ref={stack}
          className={cn(
            'pointer-events-auto flex max-h-full w-full flex-col',
            table ? CARD_COLUMN.max : 'max-w-[48rem] min-[1024px]:max-w-[min(48rem,calc(100vw-36rem))]',
          )}
        >
          <div ref={headSlot} className="shrink-0 pb-2 empty:hidden" />
          {/* A hard upper edge, no fade: the map never shows through a card's words, and an open card's head stands at it. */}
          <div className="-mx-2 -mb-2 flex min-h-0 flex-col-reverse overflow-y-auto px-2 pb-2 has-[>:empty]:hidden">
            <div ref={setFloatSlot} className="flex flex-col gap-2 has-[>:only-child]:min-h-0" />
          </div>
        </div>
      </div>
    </FloatingLayer>
  );
}

/**
 * The prompts of each of this user's 5E characters, with no sheet of it open:
 * its death save on its turn at 0 hit points, a death save proposal (suggest)
 * or outcome whenever it comes, and a concentration save owed. Worked out
 * from the order and the character as stored (useDeathSaves,
 * useConcentrationSave), so a reload or a reconnect shows them again.
 */
export function TableCharacterNotices({ userId, mine, isGm }: {
  userId: string;
  /** Ids of this user's characters in the campaign. */
  mine: ReadonlySet<string>;
  /** The viewer is the GM: a concentration save of the GM's own character is never rolled by itself (a hidden token's roll is the GM's to make). */
  isGm: boolean;
}) {
  return <>{[...mine].map((id) => <CharacterNotices key={id} characterId={id} userId={userId} isGm={isGm} />)}</>;
}

function CharacterNotices({ characterId, userId, isGm }: { characterId: string; userId: string; isGm: boolean }) {
  const { socket } = useWebSocket();
  const campaign = useOptionalCampaign()?.campaign;
  const automation = campaign?.automation;
  const [character, setCharacter] = useState<Character | null>(null);

  // The character as stored, read now and again when its hit points or sheet change.
  useEffect(() => {
    let cancelled = false;
    const read = () => { void api.getCharacter(characterId).then(({ character: fresh }) => { if (!cancelled) setCharacter(fresh); }).catch(() => undefined); };
    read();
    const changed = (data: { characterId?: string }) => { if (data?.characterId === characterId) read(); };
    socket.on('character.hp.updated', changed);
    socket.on('character.updated', changed);
    return () => { cancelled = true; socket.off('character.hp.updated', changed); socket.off('character.updated', changed); };
  }, [socket, characterId]);

  const shown = character && playsSheet(userId, character) && character.gameSystem === 'FIFTH_EDITION' ? character : null;
  const data = shown?.data as FifthEditionCharacterData | undefined;
  const deathSaves = useDeathSaves({ socket, characterId, data, mayRoll: !!shown });
  // A roll made here goes as the character's token rolls: masked or secret where the token is hidden (services/dice.ts).
  const tokenId = useGameStore((s) => Object.values(s.tokens).find((t) => t.characterId === characterId)?.id);
  const mapId = useGameStore((s) => s.tokensMapId);
  const mode = concentrationMode(automation as Parameters<typeof concentrationMode>[0]);
  // With real dice (useSheetView, or a campaign that rolls at the table) the app rolls nothing here either: no save rolls itself, and the number is asked for.
  const view = useSheetView(characterId);
  const realDice = view.realDice || (!isGm && automation?.dice === 'table');
  const asked = useAskRoll();
  /** The sheet as stored now, changed and saved; false where it could not be. */
  const change = (next: (sheet: FifthEditionCharacterData) => FifthEditionCharacterData) =>
    api.getCharacter(characterId)
      .then(({ character: fresh }) => api.updateCharacter(characterId, { data: next(fresh.data as FifthEditionCharacterData), updatedAt: fresh.updatedAt }))
      .then(() => true, () => false);
  const save = useConcentrationSave({
    socket: realDice ? null : socket, characterId, concentration: data?.concentration, mayRoll: !!shown, ownsCharacter: !!shown && !isGm, mode: realDice ? 'suggest' : mode,
    rollContext: tokenId && mapId ? { tokenId, mapId } : undefined,
    local: realDice && shown && data ? {
      roll: async ({ dc }) => {
        const { expression, purpose } = concentrationSaveRoll(data, 'normal', shown.gameSystem, campaign);
        const total = await asked.total(expression, purpose, { title: 'Concentration', icon: <StateIcon name="concentrating" size={20} /> });
        if (total === null) return null;
        const passed = total >= dc;
        const ends = !passed && mode === 'auto';
        const held = data.concentration?.spell;
        if (!await change((sheet) => concentrationJudged(sheet, ends))) return null;
        if (ends && held) {
          void socket.sendChatMessage({
            content: lineText('ends concentration on', held),
            sheet: { characterId, ...(tokenId && mapId && { tokenId, mapId }) },
            type: MessageType.PLAYER,
            clientId: `cast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
          });
        }
        return { total, passed };
      },
      dismiss: () => void change(dropConcentrationSave),
    } : undefined,
  });
  // A sheet of the character open at the table says it in its own notice bar.
  const onASheet = useDeathSavesOnASheet(shown?.id);
  // A moment after the sheet has gone, not with it: a notice folds a phone's sheet, so both drawn at once would take each other away without end.
  const [alone, setAlone] = useState(false);
  useEffect(() => {
    if (onASheet) { setAlone(false); return; }
    const wait = setTimeout(() => setAlone(true), 100);
    return () => clearTimeout(wait);
  }, [onASheet]);
  if (!shown || onASheet || !alone) return null;
  // A failed save in suggest or manual: the player ends it here, as on the sheet.
  const end = () => void change((sheet) => endConcentration(sheet).sheet);
  // An open panel on a phone or a tablet covers the screen: the prompts go in it, above its content, so they hide nothing.
  return (
    <>
      {(deathSaves.due || deathSaves.pending) && (
        <TableNotice themeColor={data?.themeColor} data-death-save-notice>
          <FoldingNotice title="Death save" icon={Heart} danger lead={deathSaves.due ? `${shown.name} is at 0 hit points. Roll a death save.` : deathSaves.pending?.text}>
            <DeathSaveHint name={shown.name} deathSave={realDice ? { ...deathSaves, roll: undefined } : deathSaves} />
          </FoldingNotice>
        </TableNotice>
      )}
      {save.check && (
        <TableNotice themeColor={data?.themeColor} data-concentration-notice>
          <FoldingNotice title="Concentration" icon={<StateIcon name="concentrating" size={20} />} danger
            lead={save.check.result
              ? `${save.check.result.passed ? 'Held' : 'Broken'}${save.check.result.total === null ? '' : ` with a Constitution save of ${save.check.result.total}`}.`
              : `${save.check.damage === undefined ? 'Damage' : `${save.check.damage} damage`} while concentrating on ${save.check.spell}.`}>
            <ConcentrationHint check={save.check} holding={!!data?.concentration} byHand={realDice}
              live={{ concentrationMode: mode, rollConSave: save.roll, endConcentration: end, dismissConcentrationCheck: save.dismiss }} />
          </FoldingNotice>
        </TableNotice>
      )}
      {asked.dialog}
    </>
  );
}
