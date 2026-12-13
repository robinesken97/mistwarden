// ============================================
// A token's details, in the card at the bottom-left of the map (on the
// compact layout, docked across the map's foot): a large view
// of its picture, its name and square, the hit points this viewer may see,
// its conditions in full, its initiative while it is in the turn order, and
// whether the viewer may move it.
//
// Conditions are listed here in full, for everyone rather than the GM alone.
// The badges drawn on the token are only two letters each, which is enough to
// tell them apart at a glance but not to learn them, and a player who cannot
// read what is afflicting a creature cannot play around it.
// ============================================

import type { ReactNode } from 'react';
import { EyeOff, ScrollText, X } from 'lucide-react';
import { conditionKey } from '@/utils/conditions';
import type { Position, Token } from '@/types';
import type { CharacterHpInfo } from '@/utils/characterHp';
import { useTokenInitiative, useCharacterIcons, useEffectsOfToken } from '@/stores/gameStore';
import { effectMeta } from '@/utils/effectView';
import TokenSymbol from './TokenSymbol';
import { tokenIcon } from './map/tokenSymbols';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { placeholderColor } from './map/layers/drawTokens';
import FramedPicture from '@/components/assets/FramedPicture';

/**
 * A condition's pill, amber as its badge on the map, with its name as the
 * token carries it: a listed one in the list's spelling, a typed one as typed.
 * The Token Roster's rows use it too.
 */
export const CONDITION_PILL = 'px-1.5 py-0.5 rounded-ui bg-warm-amber/20 border border-warm-amber/40 text-xs font-medium text-brand-ink';

interface TokenDetailsCardProps {
  token: Token;
  /** The square named under the token's name, in the compact layout's dock. */
  square: Position;
  /**
   * The hit points this viewer may see, as `visibleTokenHp` decides: a
   * character's from its sheet, a creature's own only for the GM or once its
   * HP bar is on. Null shows no row.
   */
  hp: CharacterHpInfo | null;
  /** The token's picture, when it has one this viewer is sent. */
  imageSrc?: string;
  /** Whether this viewer may move the token; if not, the card says so. */
  mayMove: boolean;
  /**
   * Given, the card has a close button that calls it, and lets every other
   * press through to the map under it: the selection's card stays over the
   * map until it is closed, where a player may want to put a token down.
   * The hover card goes with the pointer and has neither.
   */
  onClose?: () => void;
  /**
   * In the compact layout's dock at the map's foot, which places it: the
   * dock's width on a phone, 352 pixels from a small tablet up.
   */
  docked?: boolean;
  /**
   * How far a held token has come (MapCanvas), taking no presses: in the
   * dock it stands before the card; in the corner it is part of the card's
   * line under the name (Carried, only once the token has moved).
   */
  above?: ReactNode;
  /**
   * The GM's way to the token's stat block (or its character's sheet): a
   * button before Close, named `statBlockLabel`, an icon alone on a phone.
   */
  onStatBlock?: () => void;
  statBlockLabel?: string;
  statBlockIconOnly?: boolean;
  /**
   * What the buttons of the effects list do (the card that stays open only):
   * end or decline an effect, and the GM's accept of a proposal. Without them
   * the list has no buttons.
   */
  onEndEffect?: (id: string) => void;
  onAcceptEffect?: (id: string) => void;
  /** The GM's DM-only switch on each effect: a DM-only effect is sent to no player. */
  onHideEffect?: (id: string, hidden: boolean) => void;
}

/** The card's box in the compact layout's dock. */
const DOCKED_BOX = 'relative glass-panel px-4 py-3 bg-parchment/95 backdrop-blur-xs w-full sm:w-88 shadow-lg';

/** One labelled row: the label, then its value right after it. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="shrink-0 text-xs uppercase tracking-wide text-warm-gray">
        {label}
      </span>
      <span className="min-w-0 text-sm text-brand-ink">{children}</span>
    </div>
  );
}

/** The eye-off mark of what the GM keeps from the players (DM only). */
function DmOnlyMark() {
  return (
    <span className="ml-1 inline-flex align-[-0.125em] text-ink-muted" title="DM only">
      <EyeOff className="size-[0.9em]" aria-hidden="true" />
      <span className="sr-only">(DM only)</span>
    </span>
  );
}

/** A condition on the token; one the GM keeps from the players carries the eye-off mark. */
function ConditionPill({ condition, dmOnly }: { condition: string; dmOnly: boolean }) {
  return (
    <span className={CONDITION_PILL}>
      {condition}
      {dmOnly && <DmOnlyMark />}
    </span>
  );
}

/** The most effects the card lists; the rest are counted in a line under them. */
const EFFECTS_SHOWN = 6;
/** A label set on its cap height, as the sheet's buttons are. */
const CAP = '[text-box:trim-both_cap_alphabetic]';
const EFFECT_BUTTON = 'pointer-events-auto inline-flex h-8.5 pointer-coarse:h-11 w-full items-center justify-center rounded-ui border border-ink/20 bg-ink/[.03] px-1 text-[0.875rem] pointer-coarse:text-base font-medium text-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand';

/**
 * The effects on what the token stands for (the table's ActiveEffect rows):
 * the name over its grey line (rounds left, source), and, in the card that
 * stays open, an End where this viewer may end it and an Accept where a
 * player's proposal waits for the GM. A name is never cut off.
 */
function TokenEffects({ token, onEnd, onAccept, onHide }: { token: Token; onEnd?: (id: string) => void; onAccept?: (id: string) => void; onHide?: (id: string, hidden: boolean) => void }) {
  const effects = useEffectsOfToken(token);
  if (effects.length === 0) return null;
  const shown = effects.slice(0, EFFECTS_SHOWN);
  const accept = !!onAccept && shown.some((v) => v.canAccept);
  const end = !!onEnd && shown.some((v) => v.canEnd);
  // One fixed slot per kind of control, so each lines up across the rows.
  const columns = ['minmax(0,1fr)', accept && '4.5rem', end && '4rem', onHide && '2.75rem'].filter(Boolean).join(' ');
  return (
    <ul aria-label="Effects" className="mt-1.5 w-full">
      {shown.map((view) => (
        <li key={view.id} className="grid min-h-11 items-center gap-x-2 border-t border-ink/10 py-1 first:border-t-0" style={{ gridTemplateColumns: columns }}>
          <span className="min-w-0">
            <span className="block text-sm leading-tight font-semibold text-brand-ink wrap-break-word">
              {view.effect.name}
              {view.hidden && <DmOnlyMark />}
            </span>
            <span className="mt-1 block text-xs leading-tight text-ink-muted wrap-break-word">{effectMeta(view)}</span>
          </span>
          {accept && (view.canAccept
            ? <button type="button" className={EFFECT_BUTTON} aria-label={`Accept ${view.effect.name}`} onClick={() => onAccept?.(view.id)}><span className={CAP}>Accept</span></button>
            : <span />)}
          {end && (view.canEnd
            ? <button type="button" className={EFFECT_BUTTON} aria-label={`${view.pending ? 'Decline' : 'End'} ${view.effect.name}`} onClick={() => onEnd?.(view.id)}><span className={CAP}>End</span></button>
            : <span />)}
          {onHide && (
            <button
              type="button"
              aria-pressed={view.hidden === true}
              aria-label={`DM only: ${view.effect.name}`}
              title={view.hidden ? 'DM only. Show it to the players' : 'Hide it from the players'}
              onClick={() => onHide(view.id, !view.hidden)}
              className={`${EFFECT_BUTTON} ${view.hidden ? 'border-brand/60 bg-brand/10' : ''}`}
            >
              <EyeOff className="size-4" aria-hidden="true" />
            </button>
          )}
        </li>
      ))}
      {effects.length > shown.length && <li className="pt-1 text-xs text-ink-muted">and {effects.length - shown.length} more</li>}
    </ul>
  );
}

export default function TokenDetailsCard({ token, square, hp, imageSrc, mayMove, onClose, docked = false, above, onStatBlock, statBlockLabel = 'Stat block', statBlockIconOnly = false, onEndEffect, onAcceptEffect, onHideEffect }: TokenDetailsCardProps) {
  // `undefined` means "not in the turn order": the row is left out rather
  // than shown blank. `null` means it is, but nothing has rolled.
  const initiative = useTokenInitiative(token.id);
  const classIcons = useCharacterIcons();
  const inTurnOrder = initiative !== undefined;
  const conditions = token.conditions ?? [];
  const dmOnly = new Set((token.hiddenConditions ?? []).map(conditionKey));
  // From the hit points this viewer sees, else from what the server says in their place.
  const down = hp ? hp.current <= 0 : token.down === true;
  const downPill = (
    <span className="whitespace-nowrap px-1.5 py-0.5 rounded-ui bg-danger/10 border border-danger/30 text-xs font-semibold text-danger-ink">
      Down
    </span>
  );

  const symbol = (size: string) => imageSrc ? (
    <FramedPicture
      src={imageSrc}
      alt=""
      className={`${size} rounded-ui object-cover border-2 border-warm-amber/50 shrink-0`}
    />
  ) : !(token.obscured && !token.name) ? (
    <TokenSymbol icon={tokenIcon(token, classIcons)} type={token.type} disposition={token.disposition} className={size} />
  ) : (
    <div
      className={`${size} rounded-ui border-2 border-warm-amber/50 shrink-0 flex items-center justify-center text-2xl font-semibold text-white`}
      style={{ backgroundColor: placeholderColor(token) }}
      aria-hidden="true"
    >
      {(token.name || '?').charAt(0).toUpperCase()}
    </div>
  );

  // The wide layout: one row at the map's bottom left, as wide as it needs:
  // the symbol, the name over its hit points (and initiative, conditions,
  // Carried while a held token has moved), and Close.
  if (!docked) {
    return (
      <div className={`absolute bottom-2 left-2 z-20 flex w-max max-w-[calc(100%-1rem)] items-center gap-3 px-3 py-2 rounded-xl border border-ink/15 bg-surface/90 shadow-lg backdrop-blur-xs${onClose ? ' pointer-events-none' : ''}`}>
        {symbol('w-11 h-11')}
        <div className="min-w-0">
          <div className="truncate text-base leading-5 font-semibold text-brand-ink">{tokenDisplayName(token)}</div>
          <div className="flex flex-wrap items-baseline gap-x-3 text-[0.8125rem] leading-5 text-ink-muted">
            {hp && (
              <span className="whitespace-nowrap">
                HP <b className="text-[1rem] font-semibold text-ink tabular-nums">{hp.current} / {hp.max}</b>
                {hp.temp > 0 && <span className="text-info-ink"> +{hp.temp}</span>}
              </span>
            )}
            {down && downPill}
            {inTurnOrder && (
              <span className="whitespace-nowrap">
                Initiative <b className="text-[1rem] font-semibold text-ink tabular-nums">{initiative === null ? '—' : initiative}</b>
              </span>
            )}
            {above}
            {!mayMove && <span className="italic">Not yours to move</span>}
          </div>
          {conditions.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1" aria-label="Conditions">
              {conditions.map((condition) => <ConditionPill key={condition} condition={condition} dmOnly={dmOnly.has(conditionKey(condition))} />)}
            </div>
          )}
          <TokenEffects token={token} onEnd={onClose ? onEndEffect : undefined} onAccept={onClose ? onAcceptEffect : undefined} onHide={onClose ? onHideEffect : undefined} />
        </div>
        {onStatBlock && (
          <button
            type="button"
            onClick={onStatBlock}
            aria-label={statBlockLabel}
            title={statBlockLabel}
            className={`pointer-events-auto inline-flex h-10 pointer-coarse:h-11 min-w-10 pointer-coarse:min-w-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-ink/15 bg-ink/5 text-sm font-semibold text-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand ${statBlockIconOnly ? 'px-0' : 'px-3'}`}
          >
            <ScrollText className="size-4 shrink-0" aria-hidden="true" />
            {!statBlockIconOnly && statBlockLabel}
          </button>
        )}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            title="Close details"
            // A box like Stat block's, 8 px after it, its edge as far from the card's as the symbol's.
            className={`pointer-events-auto inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-xl border border-ink/15 bg-ink/5 text-ink-muted hover:text-brand-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand${onStatBlock ? ' -ml-1' : ''}`}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      {above && <div className="self-start">{above}</div>}
      <div className={`${DOCKED_BOX}${onClose ? ' pointer-events-none' : ''}`}>
        <div className="flex items-start gap-3">
          {/* Large enough to actually recognise the art. On the map a token
              is often only a few dozen pixels at play zoom, which is what
              made "token images are hard to see" a real complaint. */}
          {symbol('w-18 h-18')}

          <div className="min-w-0 flex-1">
            {/* The square under the name, so it does not stand apart in the row. */}
            <div className="mb-1.5">
              <span className="block text-sm font-semibold text-brand-ink truncate">
                {tokenDisplayName(token)}
              </span>
              <span className="block text-xs text-stone-gray font-mono">
                ({square.x}, {square.y})
              </span>
            </div>

            <div className="space-y-1">
              {hp && (
                <Row label="HP">
                  <span className="font-mono">
                    {hp.current}/{hp.max}
                    {hp.temp > 0 && <span className="text-info-ink"> +{hp.temp}</span>}
                  </span>
                </Row>
              )}

              {down && <Row label="Status">{downPill}</Row>}

              {conditions.length > 0 && (
                <Row label="Conditions">
                  <span className="flex flex-wrap gap-1">
                    {conditions.map((condition) => <ConditionPill key={condition} condition={condition} dmOnly={dmOnly.has(conditionKey(condition))} />)}
                  </span>
                </Row>
              )}

              {inTurnOrder && (
                <Row label="Initiative">
                  <span className="font-mono">
                    {initiative === null ? '—' : initiative}
                  </span>
                </Row>
              )}
            </div>

            <TokenEffects token={token} onEnd={onClose ? onEndEffect : undefined} onAccept={onClose ? onAcceptEffect : undefined} onHide={onClose ? onHideEffect : undefined} />

            {!mayMove && (
              <div className="mt-1.5 text-xs text-warm-gray italic">
                Not yours to move
              </div>
            )}
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close details"
              title="Close details"
              className="pointer-events-auto -mr-2 -mt-1 p-2 shrink-0 touch-target inline-flex items-center justify-center rounded-ui text-stone-gray hover:text-brand-ink hover:bg-moss-green/10 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}

        </div>
      </div>
    </>
  );
}
