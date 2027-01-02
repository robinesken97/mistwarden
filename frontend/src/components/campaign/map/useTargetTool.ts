// Added for Mistwarden on 2026-12-25.
// ============================================
// First the action, then the target: the map's side of stores/targetStore.ts. While a choice stands on this map a press
// takes the creature under it and does nothing else: no selection, no card, no token moved, no door opened (and a
// selection from before is let go); a drag pans.
// A right click that did not drag, or a long press on a creature, is not the choice's: it opens the creature as it does
// with no choice. A right drag pans.
// The keys step a cursor over the same creatures and take the one it stands on. An area is placed with the AoE template.
//
// Everything here comes from `drawn`, the tokens the screen shows this viewer: what it marks, steps over and says is the
// same whether or not another creature stands there.
// ============================================

import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Token } from '@/types';
import type { ContextMap } from '@/utils/rules/targetContext';
import { cancelTargets, clearTargetResult, pressTarget, rayWord, rollWithoutTarget, tableSeen, takesCreatures, useTargets, type TargetChoice } from '@/stores/targetStore';
import { useGameStore } from '@/stores/gameStore';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { isAnyTrapOpen } from '@/hooks/useFocusTrap';
import { keyBelongsToMap, mapKeyAction } from './keyboard';
import { TAP_SLOP_PX } from './gestures';
import { OUT_OF_REACH } from './namePlates';
import { targetLook, type TargetLook } from './layers/drawTargets';
import type { MapControls, MapTool, PointerAt } from './tools/types';
import type { MapLayer } from './useRenderLoop';

/** The bar of a choice carries this attribute: the keys that step over the creatures work from it too. */
export const TARGET_BAR = 'data-target-bar';

interface UseTargetToolArgs {
  map: (Omit<ContextMap, 'tokens'> & { id: string }) | null;
  /** Every token this page holds, for the actor and whether it still stands. */
  tokens: readonly Token[];
  /** Those the screen shows this viewer. */
  drawn: readonly Token[];
  drawnIds: ReadonlySet<string>;
  /** Player Preview is on: targets are not chosen there. */
  previewing: boolean;
  /** The targets take the map's presses and keys (map/inputOwner.ts). */
  owns: boolean;
  /** Changes when the turn passes or the table is joined again: the last result goes. */
  resultEnds: string;
  mapControls: MapControls;
  markDirty: (...layers: MapLayer[]) => void;
  /** The topmost token the screen shows at a point (PointerAt.gridPoint). */
  tokenAt: (x: number, y: number) => Token | null;
  setHoverToken: (token: Token | null) => void;
  keepInView: (token: Token) => void;
  mapElement: () => HTMLElement | null;
  /** An action's targets are now chosen here: what else took the map's presses is put away. */
  onOpen: (choice: TargetChoice) => void;
  /** The AoE template is up, for an area. */
  templateUp: boolean;
  putTemplateAway: () => void;
}

/** What the token layer draws of it, read at draw time. */
export interface TargetDrawn { look: TargetLook | null; cursor: string | null }

export function useTargetTool({
  map, tokens, drawn, drawnIds, previewing, owns, resultEnds, mapControls, markDirty, tokenAt, setHoverToken, keepInView, mapElement, onOpen, templateUp, putTemplateAway,
}: UseTargetToolArgs) {
  const choice = useTargets((s) => (s.choice?.mapId === map?.id ? s.choice : null));
  const marks = useTargets((s) => s.marks);
  const mapId = map?.id ?? null;

  const look = useMemo(
    () => (map && choice ? targetLook(choice, marks, drawn, tokens.find((t) => t.id === choice.actorTokenId), map) : null),
    [map, choice, marks, drawn, tokens],
  );
  // The keys' cursor, for the choice it was set in and while its creature is shown.
  const [stepped, setStepped] = useState<{ source: TargetChoice['source']; id: string } | null>(null);
  const cursor = look && stepped?.source === choice?.source && stepped !== null && look.marks.has(stepped.id) ? stepped.id : null;

  const drawnRef = useRef<TargetDrawn>({ look: null, cursor: null });
  useEffect(() => {
    drawnRef.current = { look, cursor };
    markDirty('tokens');
  }, [look, cursor, markDirty]);

  // What the screen shows changed: marks on what it no longer does go, and the choice with its map or its actor.
  useEffect(() => tableSeen({ mapId, there: new Set(tokens.map((t) => t.id)), drawn: drawnIds }), [mapId, tokens, drawnIds, choice]);
  useEffect(() => () => clearTargetResult(), [mapId, resultEnds]);
  useEffect(() => () => cancelTargets(), []);

  // In Player Preview an action rolls as it does with no map; turning the preview on ends a choice and a result.
  const wasPreviewing = useRef(previewing);
  useEffect(() => {
    const already = wasPreviewing.current;
    wasPreviewing.current = previewing;
    // The DM's own result is not what the previewed player is shown.
    if (previewing && !already) clearTargetResult();
    if (!previewing || !choice) return;
    if (already && choice.without) rollWithoutTarget();
    else cancelTargets();
  }, [previewing, choice]);

  // `source` stays the same object while a choice stands, whatever slot is picked for it.
  const source = choice?.source ?? null;
  const open = useEffectEvent(() => { if (choice && !previewing) onOpen(choice); });
  useEffect(() => { if (source) open(); }, [source]);

  // An area's template goes with its choice, and the choice with its template (another tool was taken up).
  const area = choice?.need.kind === 'area' ? source : null;
  const had = useRef({ area, templateUp });
  const pairTemplate = useEffectEvent(() => {
    const before = had.current;
    had.current = { area, templateUp };
    if (before.area && !area && templateUp) putTemplateAway();
    else if (area && before.area === area && before.templateUp && !templateUp) cancelTargets();
  });
  // Before the paint: the tool's own card would flash up otherwise.
  useLayoutEffect(() => pairTemplate(), [area, templateUp]);

  const press = useRef<{ x: number; y: number; id: string | null } | null>(null);
  // The creature a press took: no hover card opens under the resting pointer until it has left it.
  const [picked, setPicked] = useState<string | null>(null);
  const takes = owns && look !== null;
  const tool: MapTool = {
    down({ e, via, gridPoint }: PointerAt) {
      if (!takes) return false;
      press.current = { x: e.clientX, y: e.clientY, id: via === 'drag' ? null : tokenAt(gridPoint.x, gridPoint.y)?.id ?? null };
      mapControls.startDrag(e);
      return true;
    },
    move({ e, gridPoint }: PointerAt) {
      if (picked && tokenAt(gridPoint.x, gridPoint.y)?.id !== picked) setPicked(null);
      if (!takes) return false;
      const held = press.current;
      if (held && Math.hypot(e.clientX - held.x, e.clientY - held.y) >= TAP_SLOP_PX) held.id = null;
      // The mouse points now, not the keys.
      if (cursor) setStepped(null);
      mapControls.handleDrag(e);
      setHoverToken(tokenAt(gridPoint.x, gridPoint.y));
      return true;
    },
    up() {
      const id = press.current?.id;
      press.current = null;
      if (!takes || !id) return;
      setPicked(id);
      // A token selected before would bring its card and bar back the moment the choice ends, as if the tap had opened them.
      useGameStore.getState().selectToken(null);
      pressTarget(id);
    },
    cancel() { press.current = null; },
    leave() { setPicked(null); },
  };

  /** The keys while creatures are chosen; true when the choice used the press. */
  const key = (e: KeyboardEvent): boolean => {
    if (!takes || !look) return false;
    const onMap = keyBelongsToMap(e, mapElement());
    const inBar = !e.defaultPrevented && !isAnyTrapOpen() && !!document.activeElement?.closest(`[${TARGET_BAR}]`);
    const action = mapKeyAction(e);
    if (action?.kind === 'step' && (onMap || inBar)) {
      const ids = [...look.marks.keys()];
      const at = cursor ? ids.indexOf(cursor) : action.direction > 0 ? -1 : 0;
      const next = drawn.find((t) => t.id === ids[(at + action.direction + ids.length) % ids.length]);
      if (next && source && !e.repeat) {
        setStepped({ source, id: next.id });
        setHoverToken(null);
        keepInView(next);
        mapElement()?.focus({ preventScroll: true });
      }
    } else if (onMap && (action?.kind === 'menu' || (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey))) {
      if (cursor && !e.repeat) pressTarget(cursor);
    // The keys of the selected token rest: nothing is moved, turned or hidden while a target is chosen.
    } else if (!onMap || !(action?.kind === 'move' || action?.kind === 'turn' || action?.kind === 'visibility')) return false;
    e.preventDefault();
    return true;
  };

  const at = cursor ? drawn.find((t) => t.id === cursor) : undefined;
  const mark = cursor && look ? look.marks.get(cursor) : undefined;
  const rays = cursor ? look?.rays?.get(cursor) : undefined;
  /** For the live region: the creature the keys stand on, by the name this viewer may use. */
  const said = at ? [tokenDisplayName(at), mark === 'dim' && (look!.barred.get(cursor!) ?? OUT_OF_REACH).toLowerCase(), mark === 'picked' && (rays ? `${rays} ${rayWord(choice!.need, rays)}` : 'chosen')].filter(Boolean).join(', ') : '';

  return { tool, key, drawnRef, said, takes, picked };
}

/** Whether the choice open now is one of creatures on this map or an area on it. */
export const useChoiceOn = (mapId: string | undefined): 'creatures' | 'area' | null =>
  useTargets((s) => (s.choice === null || s.choice.mapId !== mapId ? null : takesCreatures(s) ? 'creatures' : 'area'));
