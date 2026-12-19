// Added for Mistwarden on 2026-12-06. Restyled on 2026-12-12 to docs/mockups/gm-overview.html.
/**
 * GM Character Overview Modal
 *
 * Side-by-side overview of all characters in the campaign for the GM:
 * name, class + level, HP (+ temp), AC, passive Perception, hit dice,
 * conditions and exhaustion, spell slots (the sheet's slot strip, read-only),
 * inspiration (a pill, or − count + with Campaign.inspirationAsPoints; saved via
 * the existing character update path), and
 * per-character level-up approval when Campaign.requireLevelUpApproval is on.
 *
 * Every card has the same five rows, so cards side by side are equally tall and
 * their rows line up (18.12., style B): the name as the app's row (ui/Row, its
 * initial in the 40 px ring), the sheet's vital tiles (look B, sheetStyle
 * VITAL_*) with each element's symbol on its label, conditions as their symbols
 * and words (no pills), the sheet's slot strip, and the GM's actions as rows
 * with a switch (ui-design-rules §4: on/off is a switch, never a pill).
 *
 * Stays in sync via the same WebSocket events as the character sheet and
 * roster (`character.updated`, `character.hp.updated`, `roster.updated`).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronsUp, Dices, Heart, Loader2, Shield, Users, type LucideIcon } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Row, RowGroup, RowText } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import StateIcon from '@/components/ui/StateIcon';
import { DieIcon } from '@/components/ui/DieButton';
import FramedPicture from '@/components/assets/FramedPicture';
import { Avatar } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { SpellSlotStrip } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import {
  CAP,
  VITAL_HP_BAR,
  VITAL_HP_FILL,
  VITAL_LABEL,
  VITAL_LINE,
  VITAL_NOTE,
  VITAL_TILE,
  VITAL_UNIT,
  VITAL_VALUE,
  VITAL_VALUE_ROW,
  sheetAccentVariables,
} from '@/components/character-sheets/fifth-edition/sheetStyle';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useToast } from '@/contexts/ToastContext';
import { useCharacterHp } from '@/stores/gameStore';
import { api } from '@/services/api';
import { cn } from '@/utils/cn';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import {
  exhaustionLevel,
  fifthEditionSkillBonus,
  passiveScore,
  fifthEditionArmorClass,
  slotChips,
} from '@/utils/rules/fifthEdition';
import { hitDiceMaximum, hitDieExpression } from '@/utils/hitDice';
import { dieForExpression, type DieFace } from '@/utils/rollFormula';
import { conditionState, type StateKind } from '@/utils/tokenStates';
import { adjustInspiration, inspirationCount, INSPIRATION_MAX } from '@/utils/inspiration';
import { GAME_SYSTEM_SHORT_LABELS, isGameSystem } from '@/constants/game-systems';
import type { Character, GmOverviewCharacter } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

export interface GmCharacterOverviewModalProps {
  open: boolean;
  campaignId: string;
  requireLevelUpApproval?: boolean;
  /** Inspiration is a count the GM gives one at a time; off, a yes/no pill. */
  inspirationAsPoints?: boolean;
  onClose: () => void;
  /** Optional click handler to inspect a character's full sheet. */
  onOpenCharacter?: (characterId: string) => void;
  /** Tile layouts to compare (r14c, set only by the dev harness): unset is today's. */
  tiles?: TileLayout;
}

export type TileLayout = 'a' | 'b' | 'c' | 'd';

/**
 * How the four vital tiles sit in the card's grid, per layout (whole class names, for Tailwind). `now` is today's 2 x 2.
 * rows: the card's subgrid rows (identity, tile rows, conditions, slots, actions); cols: its columns; span: a full-width row.
 */
const TILE_LAYOUTS = {
  now: { rows: 'row-span-6', cols: 'grid-cols-2', hp: 'mt-u12', ac: 'mt-u12', per: 'mt-u8', hit: 'mt-u8' },
  a: { rows: 'row-span-6', cols: 'grid-cols-2', hp: 'mt-u12', ac: 'mt-u12', per: 'mt-u8', hit: 'mt-u8' },
  b: { rows: 'row-span-5', cols: 'grid-cols-4', hp: 'mt-u12', ac: 'mt-u12', per: 'mt-u12', hit: 'mt-u12' },
  c: { rows: 'row-span-6', cols: 'grid-cols-3', hp: 'mt-u12 col-span-3', ac: 'mt-u8', per: 'mt-u8', hit: 'mt-u8' },
  d: { rows: 'row-span-6', cols: 'grid-cols-6', hp: 'mt-u12 col-span-4', ac: 'mt-u12 col-span-2', per: 'mt-u8 col-span-3', hit: 'mt-u8 col-span-3' },
} as const;

/** Text trimmed to its cap height, so it centres on what is drawn. */
const TRIM = '[text-box:trim-both_cap_alphabetic]';
const PANEL = 'rounded-[0.875rem] border border-ink/12 bg-surface';
/** A status on the line under the title: shown, not pressed. */
const TAG = 'inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-sm';
/** − and + beside the count: round, the pill's border, 36 px with a mouse and 44 px on a touch screen. */
const STEP =
  'inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-ink/20 text-ink-muted transition-colors hover:text-ink pointer-coarse:size-11 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';

/**
 * The − and + glyphs, drawn from y 4 to y 20 of their 24-unit box. A minus has
 * no height of its own: an unstroked guide over the same span gives it the plus's box.
 */
const GLYPHS = {
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
} as const;

function Glyph({ name, filled = false }: { name: keyof typeof GLYPHS; filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4.5 shrink-0" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={GLYPHS[name]} />
      {name === 'minus' && <path d="M12 4v16" stroke="none" />}
    </svg>
  );
}

/** The hit dice left and at full, and each kind of die once (the class's: d6 for a wizard), as the sheet's Hit Dice tile reads them. */
function readHitDice(data: FifthEditionCharacterData): { remaining: number; maximum: number; faces: DieFace[] } | null {
  const pools = Array.isArray(data.hitDice) ? data.hitDice : [];
  if (pools.length === 0) return null;

  let remaining = 0;
  let maximum = 0;
  const faces: DieFace[] = [];

  for (const pool of pools) {
    maximum += hitDiceMaximum(pool) ?? 0;
    remaining += typeof pool.remaining === 'number' && Number.isFinite(pool.remaining)
      ? Math.max(0, pool.remaining)
      : 0;
    const die = hitDieExpression(pool, 0);
    const face = die ? dieForExpression(die) : null;
    if (face && !faces.includes(face)) faces.push(face);
  }

  return { remaining, maximum, faces };
}

/**
 * One of the sheet's vital tiles (look B, sheetStyle VITAL_*): the label on its capitals with the element's symbol (ui-design-rules §5),
 * 12 px of ink under it the figures. Pinned to the top, so the tiles of a row are as high as the Hit Points tile with its bar.
 */
function VitalTile({ icon: Icon, inkY = 0, label, labelExtra, nowrap = false, said, foot, className, children }: {
  icon: LucideIcon;
  /** How far the glyph's ink sits below the middle of its 24-unit box: the box is moved by it, so the ink centres on the capitals (rules §3: the icon's ink box, never a nudge). */
  inkY?: number;
  label: string; said: string; foot?: React.ReactNode; className?: string; children: React.ReactNode;
  /** A fact beside the label on the same line (r14c variant a: the temporary hit points, so no tile gains a line). */
  labelExtra?: React.ReactNode;
  /** The figures stay on their one fixed-height line (r14c variants c and d: the temporary hit points beside them). */
  nowrap?: boolean;
}) {
  return (
    <div className={cn(VITAL_TILE, className)} role="group" aria-label={said}>
      <div data-tile-label className={cn(VITAL_LABEL, 'flex items-center justify-center gap-1.5')}>
        {/* The symbol overhangs the capitals' 8.5 px line, so it never makes the label taller. */}
        <Icon viewBox={`0 ${inkY} 24 24`} className="-my-1 size-3.5 shrink-0 text-brand-ink" aria-hidden="true" />
        <span className={CAP}>{label}</span>
        {labelExtra}
      </div>
      <div className={cn(VITAL_VALUE_ROW, VITAL_LINE)} aria-hidden="true">
        <div data-tile-value className={cn(VITAL_VALUE, 'flex items-center justify-center gap-x-1.5', nowrap ? 'flex-nowrap' : 'flex-wrap')}>{children}</div>
      </div>
      {foot}
    </div>
  );
}

/** A state's symbol in its kind's colour, as the map's badges (tokenCard/stateTone): harmful red, beneficial green, neutral blue. */
const KIND_INK: Readonly<Record<StateKind, string>> = { harmful: 'text-danger-ink', beneficial: 'text-success-ink', neutral: 'text-info-ink' };

/** An 18 px state symbol before its word in a line of parts, centred on the word's capitals (LibraryRow INLINE_SYMBOL, for 18 px). */
const STATE_SYMBOL = 'mr-1.5 inline-block [vertical-align:calc(.35em-9px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-9px)]';

/** An action row's symbol: the grey ring of the roll's situation rows (RollSituationRows), the symbol in white. */
const ACTION_RING = '#8d8b96';

/** A section: a sub-header over its content, a hairline over it (16 px of ink either side) as every group of rows. */
function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return <RowGroup as="div" title={label} className="row-group-ruled col-span-full min-w-0">{children}</RowGroup>;
}

export default function GmCharacterOverviewModal({
  open,
  campaignId,
  requireLevelUpApproval = false,
  inspirationAsPoints = false,
  onClose,
  onOpenCharacter,
  tiles,
}: GmCharacterOverviewModalProps) {
  const layout = TILE_LAYOUTS[tiles ?? 'now'];
  const { socket } = useWebSocket();
  const { showToast } = useToast();
  const characterHpCache = useCharacterHp();

  const [characters, setCharacters] = useState<GmOverviewCharacter[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busyInspiration, setBusyInspiration] = useState<Record<string, boolean>>({});
  const [busyApproval, setBusyApproval] = useState<Record<string, boolean>>({});

  const fetchSeq = useRef(0);

  const fetchOverview = useCallback(async (showSpinner = false) => {
    if (!campaignId) return;
    const seq = ++fetchSeq.current;
    if (showSpinner) setLoading(true);
    try {
      const { characters: next } = await api.getCampaignCharacterOverview(campaignId);
      if (seq !== fetchSeq.current) return;
      setCharacters(next);
      setLoadFailed(false);
    } catch (error) {
      if (seq !== fetchSeq.current) return;
      setLoadFailed(true);
      showToast(apiErrorMessage(error) || 'Could not load the party overview.', 'error');
    } finally {
      if (seq === fetchSeq.current) setLoading(false);
    }
  }, [campaignId, showToast]);

  useEffect(() => {
    if (!open) return;
    void fetchOverview(true);
  }, [open, fetchOverview]);

  // Live updates: reuse the existing character & roster WebSocket events.
  useEffect(() => {
    if (!open || !socket || !campaignId) return;

    const handleCharacterUpdated = (payload: { characterId?: string; character?: Character }) => {
      if (!payload?.characterId) return;
      if (payload.character) {
        const updated = payload.character;
        setCharacters((prev) => {
          const exists = prev.some((c) => c.id === updated.id);
          if (!exists) return prev;
          return prev.map((c) => (c.id === updated.id ? { ...updated, owner: c.owner } : c));
        });
      } else {
        void fetchOverview(false);
      }
    };

    const handleHpUpdated = (payload: { characterId?: string }) => {
      if (!payload?.characterId) return;
      void fetchOverview(false);
    };

    const handleRosterUpdated = () => {
      void fetchOverview(false);
    };

    socket.on('character.updated', handleCharacterUpdated);
    socket.on('character.hp.updated', handleHpUpdated);
    socket.on('roster.updated', handleRosterUpdated);

    return () => {
      socket.off('character.updated', handleCharacterUpdated);
      socket.off('character.hp.updated', handleHpUpdated);
      socket.off('roster.updated', handleRosterUpdated);
    };
  }, [open, socket, campaignId, fetchOverview]);

  /** Gives (+1) or takes (-1) one inspiration. */
  const handleAdjustInspiration = async (character: GmOverviewCharacter, delta: number) => {
    if (character.gameSystem !== 'FIFTH_EDITION') return;
    const sheet = character.data as FifthEditionCharacterData;
    const next = adjustInspiration(sheet.inspiration, delta, inspirationAsPoints);

    setBusyInspiration((prev) => ({ ...prev, [character.id]: true }));
    try {
      const { character: saved } = await api.updateCharacter(character.id, {
        data: { ...sheet, inspiration: next },
        updatedAt: character.updatedAt,
      });
      setCharacters((prev) =>
        prev.map((c) => (c.id === character.id ? { ...saved, owner: c.owner } : c)),
      );
    } catch (error) {
      if (apiErrorStatus(error) === 409) {
        void fetchOverview(false);
        showToast('Character changed on another screen — refreshed.', 'info');
      } else {
        showToast(apiErrorMessage(error) || 'Could not update inspiration.', 'error');
      }
    } finally {
      setBusyInspiration((prev) => ({ ...prev, [character.id]: false }));
    }
  };

  const handleToggleLevelUpApproval = async (character: GmOverviewCharacter) => {
    const nextApproved = !character.levelUpApproved;
    setBusyApproval((prev) => ({ ...prev, [character.id]: true }));
    try {
      const { character: saved } = await api.setCharacterLevelUpApproval(
        campaignId,
        character.id,
        nextApproved,
      );
      setCharacters((prev) =>
        prev.map((c) => (c.id === character.id ? { ...saved, owner: c.owner } : c)),
      );
      showToast(
        nextApproved
          ? `Level-up approved for ${character.name}`
          : `Level-up approval revoked for ${character.name}`,
        'success',
      );
    } catch (error) {
      showToast(apiErrorMessage(error) || 'Could not update level-up approval.', 'error');
    } finally {
      setBusyApproval((prev) => ({ ...prev, [character.id]: false }));
    }
  };

  const countLabel = `${characters.length} ${characters.length === 1 ? 'PC' : 'PCs'}`;
  // On a line of their own under the title, at every width.
  const titleBelow = (
    <>
      <span className={cn(TAG, 'border-ink/20 text-ink-muted lining-nums tabular-nums')}>
        <span className={TRIM}>{countLabel}</span>
      </span>
      {requireLevelUpApproval && (
        <span className={cn(TAG, 'border-brand/40 bg-brand/12 text-brand-ink')}>
          <span className={TRIM}>Approval on</span>
        </span>
      )}
    </>
  );

  return (
    <Modal
      icon={Users}
      open={open}
      onClose={onClose}
      title="Party overview"
      titleBelow={titleBelow}
      phoneSheet
      // Opened from the Party sheet on a phone, whose handle stays the only one.
      phoneSheetHandle={false}
      fitContent
      // The card surface (ui-design-rules §1), so its title tile reads as on every other dialog (was surface-light at 95 %).
      panelClassName="max-w-6xl p-u16 sm:p-u24 border-brand/20 bg-surface"
    >
      <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
        {loading && characters.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-u8 py-12 text-ink-muted">
            <Loader2 className="size-6 animate-spin text-brand-ink" aria-hidden="true" />
            <p className="text-sm">Loading party overview</p>
          </div>
        ) : loadFailed && characters.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-u12 py-12 text-center">
            <p className="text-sm text-ink-muted">Could not load the party overview.</p>
            <Button variant="secondary" onClick={() => void fetchOverview(true)}>
              Try again
            </Button>
          </div>
        ) : characters.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-u8 py-12 text-center text-ink-muted">
            <Users className="size-8 opacity-60" aria-hidden="true" />
            <p className="text-sm">No characters are assigned to this campaign yet.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-u16 md:grid-cols-2 xl:grid-cols-3">
            {characters.map((character) => {
              const is5e = character.gameSystem === 'FIFTH_EDITION';
              const sheet = is5e ? (character.data as FifthEditionCharacterData) : null;
              const displayName = (sheet?.characterName?.trim() || character.name).trim();
              const classLine = sheet
                ? `Level ${sheet.level ?? 1} ${sheet.class || 'Adventurer'}`
                : isGameSystem(character.gameSystem)
                  ? GAME_SYSTEM_SHORT_LABELS[character.gameSystem]
                  : 'Character';
              const owner = character.owner?.displayName;
              // Class and player as parts of the row's second line (the rows' parts: a short hairline between them, never a middle dot, whole parts wrap).
              const subLine = <span className="library-row-parts">{[classLine, owner].filter(Boolean).map((part, index) => <span key={`${index}:${part}`}>{part}</span>)}</span>;

              // Live HP: prefer WebSocket HP cache if present, fall back to sheet HP.
              const cachedHp = characterHpCache[character.id];
              const hpCurrent = cachedHp?.current ?? sheet?.hp?.current;
              const hpMax = cachedHp?.max ?? sheet?.hp?.maximum;
              const hpTemp = cachedHp?.temp ?? sheet?.hp?.temporary ?? 0;
              const hpKnown = typeof hpCurrent === 'number' && typeof hpMax === 'number';
              const hpShare = hpKnown && hpMax > 0 ? Math.min(100, Math.max(0, (hpCurrent / hpMax) * 100)) : 0;

              const acValue =
                sheet && typeof sheet.armorClass === 'number' ? (fifthEditionArmorClass(sheet).value ?? sheet.armorClass) : null;

              const passiveValue = sheet
                ? passiveScore(
                    fifthEditionSkillBonus(sheet, 'perception') +
                      (sheet.passivePerceptionBonus ?? 0),
                  )
                : null;

              const hitDice = sheet ? readHitDice(sheet) : null;

              const conditions =
                sheet && Array.isArray(sheet.conditions)
                  ? sheet.conditions.filter((c) => typeof c === 'string' && c.trim().length > 0)
                  : [];
              const exhaustion = sheet ? exhaustionLevel(sheet.exhaustionLevel) : 0;
              // Each state as its symbol and its word (§5), exhaustion first: no pill, a short hairline between two (§2).
              const states = [
                ...(exhaustion > 0 ? [{ key: 'exhaustion', name: `Exhaustion ${exhaustion}`, icon: 'exhausted' as const, kind: 'harmful' as const }] : []),
                // The index keeps two copies of one condition apart (a sheet's list is free text).
                ...conditions.map((condition, index) => ({ key: `condition-${index}:${condition}`, ...conditionState(condition), name: condition })),
              ];

              const hasSlots = sheet?.spellcasting ? slotChips(sheet).length > 0 : false;
              const inspiration = inspirationCount(sheet?.inspiration);
              const inspired = inspiration > 0;
              const approved = Boolean(character.levelUpApproved);
              const savingInspiration = Boolean(busyInspiration[character.id]);
              const savingApproval = Boolean(busyApproval[character.id]);

              // The app's row (ui/Row): the picture or the initial in the 40 px ring, the name bold over the second line.
              const identity = (
                <>
                  <span className="row-ring">
                    {character.tokenImageUrl ? (
                      <FramedPicture src={character.tokenImageUrl} alt="" className="size-10 rounded-full object-cover" />
                    ) : (
                      <Avatar name={displayName} />
                    )}
                  </span>
                  <RowText title={displayName} line={subLine} />
                </>
              );

              return (
                <article
                  key={character.id}
                  data-testid={`overview-card-${character.id}`}
                  className={cn(PANEL, 'grid grid-rows-subgrid gap-x-u8 gap-y-0 p-u16', layout.rows, layout.cols)}
                >
                  {/* Row 1: who. The whole row opens the sheet; at least 44 px to press (hit-44 over the 40 px row, which keeps its height). */}
                  {onOpenCharacter ? (
                    <button
                      type="button"
                      onClick={() => onOpenCharacter(character.id)}
                      aria-label={`Open the sheet of ${displayName}`}
                      className="row row-lead row-flush hit-44 col-span-full self-start rounded-[0.625rem] text-left text-ink hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand"
                    >
                      {identity}
                    </button>
                  ) : (
                    <div className="row row-lead row-flush col-span-full self-start">{identity}</div>
                  )}

                  {/* Rows 2 and 3: the sheet's vital tiles: HP (its bar and temp line under the figures), AC, passive Perception and hit dice (the class's die, no "d6" written).
                      They are items of the card's own subgrid, so each tile row is as high as the tallest card's: the pairs line up across siblings (rules §3). */}
                  <VitalTile
                    className={layout.hp}
                    icon={Heart}
                    // lucide's heart: its point reaches lower than its lobes rise (ink 2.6 to 22.3 of 24), so its ink sits 0.45 units low.
                    inkY={0.45}
                    label="HP"
                    // Variants a and b: the temporary hit points on the label's line, so the tile has the same lines with and without them.
                    labelExtra={(tiles === 'a' || tiles === 'b') && hpTemp > 0 ? <span className={cn(CAP, 'ml-1 text-xs normal-case tracking-normal text-info-ink')}>+{hpTemp} temp</span> : undefined}
                    nowrap={tiles === 'c' || tiles === 'd'}
                    said={hpKnown ? `Hit points ${hpCurrent} of ${hpMax}${hpTemp > 0 ? `, ${hpTemp} temporary` : ''}` : 'Hit points unknown'}
                    // Temporary hit points on the tile's fact line under the bar (sheetStyle VITAL_NOTE): beside the figures "138 / 144 +12 temp" would wrap onto the bar.
                    foot={tiles ? (
                      // The bar in a slot as high as a fact line's capitals, so HP and the tile beside it (a fact line) have the same lines.
                      <div className="mt-3 flex h-2 w-full items-center justify-center text-xs supports-[height:1cap]:h-[1cap]" role="presentation">
                        {/* Unknown hit points keep the slot, empty, so the tile is as high as its neighbours. */}
                        {hpKnown && <div className={cn('w-4/5 rounded-full bg-ink/10', tiles === 'c' ? 'h-1' : 'h-2')}><div className={cn('rounded-full bg-success', tiles === 'c' ? 'h-1' : 'h-2')} style={{ width: `${hpShare}%` }} /></div>}
                      </div>
                    ) : <>
                      {hpKnown && <div className={VITAL_HP_BAR} role="presentation"><div className={VITAL_HP_FILL} style={{ width: `${hpShare}%` }} /></div>}
                      {hpTemp > 0 && <div className={VITAL_NOTE} aria-hidden="true"><span className="text-info-ink">+{hpTemp} temp</span></div>}
                    </>}
                  >
                    <span className={cn(CAP, (tiles === 'c' || tiles === 'd') && 'whitespace-nowrap')}>
                      {hpKnown ? <>{hpCurrent}<span className={VITAL_UNIT}> / {hpMax}</span></> : '—'}
                      {/* Variants c and d: the temporary hit points in the figures' line, on its baseline as the maximum. */}
                      {(tiles === 'c' || tiles === 'd') && hpKnown && hpTemp > 0 && <span className={cn(VITAL_UNIT, 'ml-1.5 text-info-ink')}>+{hpTemp} temp</span>}
                    </span>
                  </VitalTile>
                  {/* "Armor class" on the fact line under the figures, as the HP tile's "+5 temp" (Robin 18.12.: "unter AC kann ruhig Armor Class stehen"): the tile is as high as HP's with its bar, so it filled with empty air. */}
                  <VitalTile
                    className={layout.ac}
                    icon={Shield}
                    label="AC"
                    said={acValue === null ? 'Armor class unknown' : `Armor class ${acValue}`}
                    foot={tiles === 'c' ? undefined : <div className={VITAL_NOTE} aria-hidden="true">Armor class</div>}
                  >
                    <span className={CAP}>{acValue ?? '—'}</span>
                  </VitalTile>
                  <VitalTile
                    className={layout.per}
                    icon={SKILL_ICONS.perception}
                    label="Perception"
                    said={passiveValue === null ? 'Passive Perception unknown' : `Passive Perception ${passiveValue}`}
                    foot={tiles === 'b' ? <div className={VITAL_NOTE} aria-hidden="true">Passive</div> : undefined}
                  >
                    <span className={CAP}>{passiveValue ?? '—'}{passiveValue !== null && tiles !== 'b' && <span className={VITAL_UNIT}> passive</span>}</span>
                  </VitalTile>
                  <VitalTile
                    className={layout.hit}
                    icon={Dices}
                    label="Hit dice"
                    said={hitDice ? `Hit dice ${hitDice.remaining} of ${hitDice.maximum}${hitDice.faces.length ? `, ${hitDice.faces.map((f) => `d${f}`).join(' and ')}` : ''}` : 'No hit dice'}
                    foot={tiles === 'b' ? <div className={VITAL_NOTE} aria-hidden="true">Remaining</div> : undefined}
                  >
                    <span className={CAP}>{hitDice ? <>{hitDice.remaining}<span className={VITAL_UNIT}>/{hitDice.maximum}</span></> : '—'}</span>
                    {hitDice && hitDice.faces.length > 0 && (
                      // The sheet's die beside the count, hanging out of the line (a 28 px box in a 22.5 px line), so it never makes the tile taller.
                      <span data-hit-die className={cn('-my-1 flex items-center', hitDice.faces.length > 1 && '-space-x-1')}>
                        {hitDice.faces.map((face) => <DieIcon key={face} face={face} size={hitDice.faces.length > 1 ? 24 : 28} className="text-ink-secondary" />)}
                      </span>
                    )}
                  </VitalTile>

                  {/* Row 4: conditions and exhaustion, each its symbol (in its kind's colour) and its word */}
                  <Section label="Conditions">
                    {states.length > 0 ? (
                      // The rows' line of parts (index.css .library-row-parts): a short hairline between two, whole parts wrap.
                      <p className="parts-line text-sm">
                        <span className="library-row-parts">
                          {states.map((state) => (
                            <span key={state.key} className="whitespace-nowrap text-ink capitalize">
                              <StateIcon name={state.icon} size={18} className={cn(STATE_SYMBOL, KIND_INK[state.kind])} />
                              {state.name}
                            </span>
                          ))}
                        </span>
                      </p>
                    ) : (
                      <p className={cn(TRIM, 'text-sm text-ink-muted')}>None</p>
                    )}
                  </Section>

                  {/* Row 5: spell slots, the sheet's strip read-only in the character's colour */}
                  <Section label="Spell slots">
                    {hasSlots && sheet?.spellcasting ? (
                      // The strip brings 12 px of its own over its chips, for the sheet; the group's 16 are enough here.
                      <div className="-mt-u12" style={sheetAccentVariables(sheet.themeColor)}>
                        <SpellSlotStrip spellcasting={sheet.spellcasting} />
                      </div>
                    ) : (
                      <p className={cn(TRIM, 'text-sm text-ink-muted')}>No spell slots</p>
                    )}
                  </Section>

                  {/* Row 6: the GM's actions, as rows: on/off is a switch (§4); inspiration as points keeps its − count + in the same slot */}
                  <RowGroup as="div" className="row-group-ruled col-span-full min-w-0">
                    <div className="row-list">
                      <Row
                        lead={<SymbolDisc ring={ACTION_RING} className="size-10"><StateIcon name="boon" size={20} /></SymbolDisc>}
                        title="Inspiration"
                        line="Advantage once"
                        trailing={inspirationAsPoints ? (
                          <span className="flex shrink-0 items-center gap-u8" role="group" aria-label={`Inspiration of ${displayName}`}>
                            <button
                              type="button"
                              disabled={!is5e || savingInspiration || inspiration === 0}
                              aria-label={`Take one inspiration from ${displayName}`}
                              onClick={() => void handleAdjustInspiration(character, -1)}
                              className={STEP}
                            >
                              <Glyph name="minus" />
                            </button>
                            {/* Trimmed as a block (a flex item), so its line is the figure's capitals and centres on the − and + by their ink in every font. */}
                            <span data-testid="inspiration-count" aria-live="polite" className={cn(TRIM, 'min-w-8 text-center text-base font-bold text-ink lining-nums tabular-nums')}>
                              <span className="sr-only">Inspiration: </span>
                              {inspiration}
                            </span>
                            <button
                              type="button"
                              disabled={!is5e || savingInspiration || inspiration >= INSPIRATION_MAX}
                              aria-label={`Give inspiration to ${displayName}`}
                              onClick={() => void handleAdjustInspiration(character, 1)}
                              className={STEP}
                            >
                              <Glyph name="plus" />
                            </button>
                          </span>
                        ) : (
                          <OnOff
                            label={`Inspiration for ${displayName}`}
                            checked={inspired}
                            disabled={!is5e || savingInspiration}
                            onChange={(next) => void handleAdjustInspiration(character, next ? 1 : -1)}
                          />
                        )}
                      />
                      {requireLevelUpApproval && (
                        <Row
                          lead={<SymbolDisc ring={ACTION_RING} className="size-10"><ChevronsUp className="size-5" aria-hidden="true" /></SymbolDisc>}
                          title="Level up"
                          line={(sheet?.level ?? 1) >= 20 ? 'Level 20 is the highest' : `Allow level ${(sheet?.level ?? 1) + 1}`}
                          trailing={(
                            <OnOff
                              label={`Level-up approval for ${displayName}`}
                              checked={approved}
                              disabled={!is5e || savingApproval}
                              onChange={() => void handleToggleLevelUpApproval(character)}
                            />
                          )}
                        />
                      )}
                    </div>
                  </RowGroup>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
