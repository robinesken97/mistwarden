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
//
// Under the head the card is a stack of sections (approved token mock, cards
// 7 and 8), each its own file in ./tokenCard: the conditions and the effects
// as effect rows, then one slot per later page (hit points and damage by
// hand, movement, senses, control, zones). A section with nothing to say
// renders nothing; a page fills its own slot file and leaves this one alone.
// ============================================

import { useState, type ReactNode } from 'react';
import { ScrollText, Sparkles, X } from 'lucide-react';
import type { Position, Token } from '@/types';
import type { CharacterHpInfo } from '@/utils/characterHp';
import { bloodiedShown } from '@/utils/rules/hitPoints';
import { useTokenInitiative, useCharacterIcons, useEffectsOfToken } from '@/stores/gameStore';
import TokenSymbol from './TokenSymbol';
import { tokenIcon } from './map/tokenSymbols';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { placeholderColor } from './map/layers/drawTokens';
import FramedPicture from '@/components/assets/FramedPicture';
import Button from '@/components/ui/Button';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import ApplyEffectDialog from './ApplyEffectDialog';
import { BlockStack } from '@/components/ui/Block';
import ConditionsSection from './tokenCard/ConditionsSection';
import EffectsSection from './tokenCard/EffectsSection';
import HpDamageSlot from './tokenCard/HpDamageSlot';
import MovementSlot from './tokenCard/MovementSlot';
import SensesSlot from './tokenCard/SensesSlot';
import ControlSlot from './tokenCard/ControlSlot';
import ZonesSlot from './tokenCard/ZonesSlot';
import type { TokenCardSlotProps } from './tokenCard/slotProps';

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
   * Given, the card has a close button that calls it, and lets presses on
   * its head through to the map under it: the selection's card stays over
   * the map until it is closed, where a player may want to put a token down.
   * Its conditions and effects take the presses on them, so they scroll
   * where the map is short. The hover card goes with the pointer and has
   * neither.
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
  /** The climbing and swimming speeds the token's form gives (a creature's, in Wild Shape or Polymorph), which the movement block names instead of the double cost; the campaign page does not pass it yet. */
  formSpeeds?: TokenCardSlotProps['formSpeeds'];
  /** Where the token stands on difficult terrain, what makes it so: "In Spike Growth, difficult terrain" (terrain mock 7). */
  terrain?: string | null;
  /**
   * The GM's way to the token's stat block (or its character's sheet): a
   * soft button under the head, named `statBlockLabel`, sharing its row with
   * Apply effect (ctrl mock 1). `statBlockIconOnly` no longer applies: the
   * row has room for the words at every width.
   */
  onStatBlock?: () => void;
  statBlockLabel?: string;
  /** shortcut: kept because MapCanvas still passes it (p08 owns MapCanvas this wave); drop it with that line. */
  statBlockIconOnly?: boolean;
  /**
   * What the buttons of the effects list do (the card that stays open only):
   * end or decline an effect, and the GM's accept of a proposal. Without them
   * the list has no buttons.
   */
  onEndEffect?: (id: string) => void | Promise<unknown>;
  onAcceptEffect?: (id: string) => void | Promise<unknown>;
  /** The GM's DM-only switch on each effect: a DM-only effect is sent to no player. */
  onHideEffect?: (id: string, hidden: boolean) => void;
  /** The viewer sees the token as the GM (not while looking through a player); for the sections (./tokenCard). */
  gmView?: boolean;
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

/**
 * The sections under the card's head, a hairline between every two (16 px of ink on both sides, index.css .block-stack-ruled): in the corner 24rem wide
 * (rows size to the card, not their words, so the corner card takes this
 * width once it has any), docked the dock's width. None at all for a token
 * with nothing to show.
 */
function Sections({ slot, className, onEnd, onAccept, onHide }: { slot: TokenCardSlotProps; className: string; onEnd?: (id: string) => void; onAccept?: (id: string) => void; onHide?: (id: string, hidden: boolean) => void }) {
  const effects = useEffectsOfToken(slot.token);
  return (
    // Scrolls inside the card where the map is short, so it takes the presses on it (the rest of the card lets them through to the map).
    // 4 px of room on every side, so the scroller does not clip the discs' rings, the buttons' focus rings or the ink over and under the trimmed lines (an i's dot, a comma).
    <BlockStack className={`block-stack-ruled mt-3 -mx-1 -mb-1 min-h-0 overflow-y-auto overscroll-contain p-1 pointer-events-auto empty:hidden ${className}`}>
      <ConditionsSection {...slot} />
      <EffectsSection {...slot} effects={effects} onEnd={onEnd} onAccept={onAccept} onHide={onHide} />
      <HpDamageSlot {...slot} />
      <MovementSlot {...slot} />
      <SensesSlot {...slot} />
      <ControlSlot {...slot} />
      <ZonesSlot {...slot} />
    </BlockStack>
  );
}

export default function TokenDetailsCard({ token, square, hp, imageSrc, mayMove, formSpeeds, onClose, docked = false, above, terrain, onStatBlock, statBlockLabel = 'Stat block', onEndEffect, onAcceptEffect, onHideEffect, gmView = false }: TokenDetailsCardProps) {
  // `undefined` means "not in the turn order": the row is left out rather
  // than shown blank. `null` means it is, but nothing has rolled.
  const initiative = useTokenInitiative(token.id);
  const classIcons = useCharacterIcons();
  const inTurnOrder = initiative !== undefined;
  // Apply effect: the GM's, on the card that stays open, at a table (it names the campaign's players).
  const tableCampaign = useOptionalCampaign()?.campaign;
  const atTable = !!tableCampaign;
  const mayApply = gmView && !!onClose && atTable;
  const [applying, setApplying] = useState(false);
  // Stat block and Apply effect share one row under the head, in equal halves (ctrl mock 1).
  const actions = (onStatBlock || mayApply) && (
    <div className="pointer-events-auto mt-4 grid auto-cols-fr grid-flow-col gap-3">
      {onStatBlock && <Button type="button" variant="soft" icon={ScrollText} onClick={onStatBlock} aria-label={statBlockLabel}>{statBlockLabel}</Button>}
      {mayApply && <Button type="button" variant="soft" icon={Sparkles} onClick={() => setApplying(true)} aria-haspopup="dialog">Apply effect</Button>}
    </div>
  );
  const dialog = applying && <ApplyEffectDialog source={token} onClose={() => setApplying(false)} />;
  const sections = (className: string) => (
    <Sections
      className={className}
      slot={{ token, gmView, interactive: !!onClose, docked, mayMove, formSpeeds }}
      onEnd={onEndEffect}
      onAccept={onAcceptEffect}
      onHide={onHideEffect}
    />
  );
  // From the hit points this viewer sees, else from what the server says in their place.
  const down = hp ? hp.current <= 0 : token.down === true;
  // The campaign's Bloodied marker (rules.bloodied): at half its hit points or fewer, above 0.
  const bloodied = !down && bloodiedShown(tableCampaign?.rules, hp);
  const bloodiedPill = (
    <span data-bloodied className="whitespace-nowrap px-1.5 py-0.5 rounded-ui bg-warning/10 border border-warning/30 text-xs font-semibold text-warning-ink">
      Bloodied
    </span>
  );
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

  // The wide layout: at the map's bottom left, as wide as it needs: a row
  // of the symbol, the name over its hit points (and initiative, Carried
  // while a held token has moved), and Close; the sections under it.
  if (!docked) {
    return (
      <div className={`absolute bottom-2 left-2 z-20 flex w-max max-w-[calc(100%-1rem)] max-h-[calc(100%-1rem)] flex-col p-4 rounded-xl border border-ink/15 bg-surface/90 shadow-lg backdrop-blur-xs${onClose ? ' pointer-events-none' : ''}`}>
        <div className="flex items-center gap-3">
          {symbol('w-11 h-11')}
          <div className="min-w-0 flex-1">
            <div className="truncate text-base leading-5 font-semibold text-brand-ink">{tokenDisplayName(token)}</div>
            <div className="flex flex-wrap items-baseline gap-x-3 text-[0.8125rem] leading-5 text-ink-muted">
              {hp && (
                <span className="whitespace-nowrap">
                  HP <b className="text-[1rem] font-semibold text-ink tabular-nums">{(hp.form ?? hp).current} / {(hp.form ?? hp).max}</b>
                  {hp.temp > 0 && <span className="text-info-ink"> +{hp.temp}</span>}
                </span>
              )}
              {hp?.form && <span className="whitespace-nowrap">Own <b className="text-[1rem] font-semibold text-ink tabular-nums">{hp.current}</b></span>}
              {down && downPill}
              {bloodied && bloodiedPill}
              {inTurnOrder && (
                <span className="whitespace-nowrap">
                  Initiative <b className="text-[1rem] font-semibold text-ink tabular-nums">{initiative === null ? '—' : initiative}</b>
                </span>
              )}
              {above}
              {terrain && <span>{terrain}</span>}
              {!mayMove && <span>Not yours to move</span>}
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close details"
              title="Close details"
              // Its edge as far from the card's as the symbol's.
              className="pointer-events-auto inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-xl border border-ink/15 bg-ink/5 text-ink-muted hover:text-brand-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
        {actions}
        {sections('w-[24rem] max-w-[calc(100%+0.5rem)]')}
        {dialog}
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
                    {(hp.form ?? hp).current}/{(hp.form ?? hp).max}
                    {hp.temp > 0 && <span className="text-info-ink"> +{hp.temp}</span>}
                  </span>
                </Row>
              )}
              {hp?.form && (
                <Row label="Own HP"><span className="font-mono">{hp.current}/{hp.max}</span></Row>
              )}

              {down && <Row label="Status">{downPill}</Row>}
              {bloodied && <Row label="Status">{bloodiedPill}</Row>}

              {inTurnOrder && (
                <Row label="Initiative">
                  <span className="font-mono">
                    {initiative === null ? '—' : initiative}
                  </span>
                </Row>
              )}
            </div>

            {terrain && <div className="mt-1.5 text-xs text-warm-gray">{terrain}</div>}
            {!mayMove && (
              <div className="mt-1.5 text-xs text-warm-gray">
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
        {actions}
        {sections('')}
        {dialog}
      </div>
    </>
  );
}
