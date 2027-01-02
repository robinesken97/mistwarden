// ============================================
// The banner over a map the GM is preparing
//
// While the GM has a map open to prepare on their own page (CampaignContext's
// viewedMap), this sits over the map and says which map is which: "Preparing
// Crypt. The table is on Village." Back to the table shows the table's map
// again; Bring everyone here moves the table to the map being prepared, as
// the Map Library's Set Active does, asking which tokens go along.
//
// A fight on the way of a travel map (TravelCard.tsx) is played on a scene of its own. Once it is over, or before it began,
// the same place holds the one way back: the table goes to the travel map again.
//
// Drawn once, in the page's map part, so both arrangements show it. On the
// compact layout the map's slot gives its buttons a finger's size; upright
// the names and the buttons take two rows, and on a phone on its side one,
// with short labels shown and the full ones as their names. There, too, the
// phone's Back while preparing goes back to the table, asking whatever holds
// the map first.
//
// It also says what it cannot show: which controls still reach the table
// (the campaign's own: the spirit layer, the atmosphere, the vibe and the
// session), and why preparing ended when it ended from elsewhere. A screen
// reader is told when preparing starts and ends, and the keyboard is put on
// the map when the banner it was on goes.
// ============================================

import { useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { useCampaign, TableKeptMovingError, type PreparingEnded } from '@/contexts/CampaignContext';
import { isPhoneLayout, useCompactLayout, useTableLayout } from '@/contexts/LayoutContext';
import { TABLE_CARD } from '@/constants/layout';
import { useCombatState, useGameStore } from '@/stores/gameStore';
import { CampaignRole, TokenType } from '@/types';
import { floatingBanner, useTableChrome } from '@/stores/tableChromeStore';
import { useToast } from '@/contexts/ToastContext';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useTableSwitch } from '@/hooks/useTableSwitch';
import { SIDEWAYS_QUERY } from '@/constants/layout';
import Button from '@/components/ui/Button';
import { cardMotion, useMotionRef } from '@/components/ui/slideAway';
import { cn } from '@/utils/cn';
import { dialogOpened, nextOpening } from '@/components/campaign/compact/sheetHistory';
import { apiErrorMessage } from '@/utils/errors';
import TokenTransferConfirmation from './TokenTransferConfirmation';
import { focusTheMap } from '@/utils/focusTheMap';

/** Why preparing ended, as the GM is told. */
export function preparingEndedMessage(ended: PreparingEnded): string {
  return ended.reason === 'deleted'
    ? `${ended.mapName} was deleted, so you are back on the table's map.`
    : "You are no longer the DM, so you are back on the table's map.";
}

/**
 * Whether the banner holds the phone's Back: on the compact layout while a
 * map is being prepared, where Back goes back to the table, asking whatever
 * holds the map first. Elsewhere Paint holds Back itself, while it has paint
 * not saved; each reads this, so Back is never held twice or by no one.
 */
export function preparingHoldsBack(compact: boolean, isPreparing: boolean): boolean {
  return compact && isPreparing;
}

const BAR_BUTTON = 'min-h-10 pointer-coarse:min-h-11 px-4! py-0! rounded-xl! text-sm';

export default function PreparingBanner() {
  const { campaign, userRole, isPreparing, viewedMap, currentMap, backToTable, preparingEnded, clearPreparingEnded } = useCampaign();
  const compact = useCompactLayout();
  const phone = isPhoneLayout(useTableLayout());
  const coverLeft = useTableChrome((st) => st.mapCover.left);
  const sideways = useMediaQuery(SIDEWAYS_QUERY);
  const { showToast } = useToast();
  const tableSwitch = useTableSwitch();
  const fighting = useCombatState().active;
  /** Creatures of the scene the players do not see yet: those of a fight on the way stand hidden at first. */
  const unseen = useGameStore((st) => Object.values(st.tokens).filter((t) => t.type === TokenType.NPC && t.visible === false).length);
  const [leaving, setLeaving] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const goBack = async () => {
    setLeaving(true);
    try {
      await backToTable();
    } catch (err: unknown) {
      showToast(
        err instanceof TableKeptMovingError ? err.message : apiErrorMessage(err) || "Could not load the table's map. Try again.",
        'error',
      );
    } finally {
      setLeaving(false);
    }
  };
  // For the phone's Back, whose entry is held for as long as preparing lasts.
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;

  useEffect(() => {
    if (!preparingHoldsBack(compact, isPreparing)) return;
    const entry = dialogOpened(() => { void goBackRef.current(); }, nextOpening());
    return () => entry.release();
  }, [compact, isPreparing]);

  // Preparing ended from elsewhere: the map deleted, or the GM seat gone.
  useEffect(() => {
    if (!preparingEnded) return;
    showToast(preparingEndedMessage(preparingEnded), 'info');
    clearPreparingEnded();
  }, [preparingEnded, clearPreparingEnded, showToast]);

  // What a screen reader is told, in a region that stays on the page so the
  // change is read: preparing starting, the table moving meanwhile, and the
  // page going back to the table.
  const viewedName = viewedMap?.name ?? '';
  const tableName = currentMap?.name ?? null;
  const tableWords = tableName ? `The table is on ${tableName}.` : 'The table is on no scene.';
  const [announcement, setAnnouncement] = useState('');
  const wasPreparing = useRef(false);
  useEffect(() => {
    if (isPreparing) {
      setAnnouncement(`Preparing ${viewedName}. ${tableWords}`);
    } else if (wasPreparing.current) {
      setAnnouncement(tableName ? `Back on the table's map, ${tableName}.` : "Back on the table's map.");
      // The banner held the keyboard, and has gone: it goes to the map.
      const focused = document.activeElement;
      if (!focused || focused === document.body || !focused.isConnected) focusTheMap();
    }
    wasPreparing.current = isPreparing;
  }, [isPreparing, viewedName, tableName, tableWords]);

  const banner = useMotionRef(cardMotion.above, floatingBanner);

  // The banner has no room for a message of its own.
  const { error: switchError, clearError } = tableSwitch;
  useEffect(() => {
    if (!switchError) return;
    showToast(switchError, 'error');
    clearError();
  }, [switchError, clearError, showToast]);

  const live = <p role="status" className="sr-only">{announcement}</p>;
  const travelMap = !isPreparing && userRole === CampaignRole.GM && !fighting ? campaign?.maps?.find((m) => m.id === viewedMap?.travelFrom?.mapId) : undefined;
  if (travelMap) return (
    <>
      {live}
      <div ref={banner} role="region" aria-label="On the way" data-table-card="" className={cn('flex items-center gap-x-4 pl-4 pr-2 py-2 text-sm text-ink', TABLE_CARD, 'absolute right-[max(0.5rem,env(safe-area-inset-right))] top-17 z-[31] max-w-[calc(100%-1rem)]')}>
        <div className="min-w-0 space-y-1 leading-5 [overflow-wrap:anywhere]">
          <p>On the way through <b className="font-semibold">{travelMap.name}</b>.</p>
          {unseen > 0 && <p className="text-ink-muted">{unseen === 1 ? '1 creature is' : `${unseen} creatures are`} hidden. Select {unseen === 1 ? 'it' : 'them'} on the map, then press Reveal to Players.</p>}
        </div>
        <Button type="button" variant="secondary" className={cn(BAR_BUTTON, 'shrink-0 whitespace-nowrap')} onClick={() => { void tableSwitch.requestSwitch(travelMap); }} loading={tableSwitch.switching} title="The whole table goes back to the travel map, where the party stopped.">
          Back to the travel map
        </Button>
      </div>
    </>
  );
  if (!isPreparing || !viewedMap) return live;
  const short = compact && sideways;

  const help = helpOpen && (
    <p id="preparing-what-reaches-the-table" className="basis-full text-xs">
      Edits to this map reach no player. The campaign's own controls still change every player's screen: the
      Spirit Layer (opening it, its style, who is on it), the music, the moods, the time of day and the session controls.
      Travel on a map you prepare passes time for the whole campaign.
    </p>
  );
  const confirm = tableSwitch.pending && (
    <TokenTransferConfirmation
      title="Bring everyone here"
      tokens={tableSwitch.tableTokens}
      fromMap={currentMap}
      targetMap={tableSwitch.pending}
      onConfirm={(ids) => { void tableSwitch.confirm(ids); }}
      onCancel={tableSwitch.cancel}
      isSwitching={tableSwitch.switching}
    />
  );

  // A floating card under the top cards, over the map only: the words, What reaches the table?, then the two
  // ways out. On a phone upright the two ways out
  // are a row of their own, two equal buttons; on its side they are short.
  return (
    <>
      {live}
      <div
        role="region"
        aria-label="Preparing a scene"
        ref={banner}
        data-table-card=""
        style={{ left: coverLeft + 8 }}
        // 60 px tall on touch, 56 with a mouse: 8 + the buttons + 8, its 1 px border inside.
        className={cn(
          'flex flex-wrap items-center text-sm text-ink',
          TABLE_CARD, 'absolute right-[max(0.5rem,env(safe-area-inset-right))] top-17 z-[31]',
          'border-[color-mix(in_srgb,var(--color-warning)_45%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_12%,var(--color-surface))]',
          // 8 + a row of 44 (+ 8 + the buttons' 44 on a phone upright) + 8, its 1 px border inside.
          'gap-x-2 px-4 pt-2 pb-2', phone && !short ? 'gap-y-2' : 'gap-y-1',
        )}
      >
        {/* Wraps rather than cuts the names off: two lines of 20 px fit the row of 44. */}
        <p className="min-w-0 flex-1 leading-5 [overflow-wrap:anywhere]">
          Preparing <b className="font-semibold text-warning-ink">{viewedMap.name}</b>.{' '}
          {currentMap
            ? <>The table is on <b className="font-semibold text-warning-ink">{currentMap.name}</b>.</>
            : 'The table is on no scene.'}
        </p>
        <button
          type="button"
          onClick={() => setHelpOpen((open) => !open)}
          aria-expanded={helpOpen}
          aria-controls={helpOpen ? 'preparing-what-reaches-the-table' : undefined}
          aria-label="What reaches the table?"
          title="What reaches the table?"
          className="-mr-1 inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand"
        >
          <Info className="w-5 h-5" aria-hidden="true" />
        </button>
        <div className={cn('flex gap-2', phone && !short && 'order-last grid basis-full grid-cols-2')}>
          <Button
            type="button"
            variant="secondary"
            data-tour="back-to-table"
            className={BAR_BUTTON}
            onClick={() => { void goBack(); }}
            loading={leaving}
            aria-label="Back to the table"
            title="Show the table's map again. The map you are preparing stays as you left it."
          >
            {short ? 'Back' : 'Back to the table'}
          </Button>
          <Button
            type="button"
            className={BAR_BUTTON}
            onClick={() => { void tableSwitch.requestSwitch(viewedMap); }}
            loading={tableSwitch.switching && !tableSwitch.pending}
            aria-label="Bring everyone here"
            title="Make this the active scene, moving every player onto it."
          >
            {short ? 'Bring everyone' : 'Bring everyone here'}
          </Button>
        </div>
        {help}
        {confirm}
      </div>
    </>
  );
}
