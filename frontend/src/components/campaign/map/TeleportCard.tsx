// Added for Mistwarden on 2026-12-14 (p08 move-tele).
// ============================================
// The Teleport card beside the map's rail (approved move-tele mock cards 11
// to 16), in the style of the Spell area card: the spell as a ghost library
// field that opens the shared spell picker, the destination's
// distance and line of sight as a line of facts, the creatures within 5 feet that may
// come along (a switch each, as many as the spell takes, Q5 a), Vanishes for
// 1 round (in a fight), the Automation line, then Cancel and Teleport.
//
// Opened from a token's menu (Teleport) for a token this viewer may move.
// The destination is a press on the map (useTeleport's tool); the map draws
// the ring, the sight line and the ghost (layers/drawTeleport.ts).
//
// From a sheet's feature (teleport.feature) the feature stands where the spell
// did; take-along and Vanishes are a spell's, and one that moves another
// creature has its switches where take-along stands.
// ============================================

import { useId, useMemo, useState } from 'react';
import { Eye, EyeOff, Ruler, WandSparkles, Sparkles } from 'lucide-react';
import type { Token } from '@/types';
import { useCampaignSpellsQuery } from '@/hooks/queries';
import { FilterSelect } from '@/components/campaign/LibraryRow';
import Button from '@/components/ui/Button';
import AutomationHint from '@/components/ui/AutomationHint';
import LibraryField from '@/components/ui/LibraryField';
import { Block, BlockHeader, BlockStack, Hint } from '@/components/ui/Block';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { PickerDialog } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc, TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { spellSymbol } from '@/utils/libraryRowContent';
import { levelInWords, rangeInFeet } from '@/utils/spells';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import type { Teleport, TeleportSpell } from './useTeleport';

/** A fact's symbol, 6 px before its word, on the capitals' middle. */
const FACT = { 'aria-hidden': true, className: `mr-1.5 inline-block size-4 ${ICON_ON_CAPS_16}` } as const;

const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
/** The spells the picker offers first: the SRD's teleports. Any spell can still be picked ("Any spell"). */
const TELEPORTS = /^(misty step|dimension door)$|teleport/i;

const ACTION_WORDS = { action: 'Action', bonus: 'Bonus action', reaction: 'Reaction' } as const;

/** "1 bonus action" as "Bonus action". */
const castingInBrief = (casting: string | null | undefined): string | null => {
  const words = (casting ?? '').replace(/^1\s+/, '').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : null;
};

/** Whether two tokens' squares touch (within 5 feet on a 5-foot grid): the take-along candidates; the server checks again. */
export function nextTo(a: Pick<Token, 'position' | 'size'>, b: Pick<Token, 'position' | 'size'>): boolean {
  const gap = (p: number, ps: number, q: number, qs: number) => Math.max(0, q - (p + ps), p - (q + qs));
  const dx = gap(a.position.x, a.size?.width ?? 1, b.position.x, b.size?.width ?? 1);
  const dy = gap(a.position.y, a.size?.height ?? 1, b.position.y, b.size?.height ?? 1);
  return Math.max(dx, dy) === 0;
}

export interface TeleportCardProps {
  campaignId: string | undefined;
  isGM: boolean;
  /** The teleporting token. */
  token: Token;
  /** The map's tokens this viewer is sent. */
  tokens: readonly Token[];
  /** The token is in the fight now: Vanishes is offered. */
  inFight: boolean;
  teleport: Teleport;
  /** Square names as the token card writes them. */
  squareName?: (cell: { x: number; y: number }) => string;
}

export default function TeleportCard({ campaignId, isGM, token, tokens, inFight, teleport, squareName = (c) => `(${c.x}, ${c.y})` }: TeleportCardProps) {
  const [picking, setPicking] = useState(false);
  const hintId = useId();
  const { spell, reach, check, dest } = teleport;
  const max = reach?.takeAlongMax ?? 0;
  // Willing creatures within 5 feet: for a player only shown ones on the same plane that are not hostile (the server's rule).
  const near = tokens.filter((t) => t.id !== token.id && t.type !== 'object' && t.layer === token.layer && nextTo(token, t)
    && (isGM || (t.visible !== false && t.disposition !== 'hostile')));
  const by = teleport.feature;
  const other = by?.teleport.who === 'other';
  const range = check?.rangeFt ?? reach?.rangeFt ?? by?.teleport.feet ?? spell.rangeFt;
  const parts = (by
    ? [range !== undefined ? `${range} ft` : null, by.teleport.action ? ACTION_WORDS[by.teleport.action] : null]
    : [spell.level !== undefined ? levelInWords(spell.level) : null, range !== undefined ? `${range} ft` : null, castingInBrief(spell.castingTime)])
    .filter((p): p is string => !!p);
  const name = by?.name ?? spell.name;
  const words = teleport.problem && dest ? teleport.problem : teleport.blocked;
  return (
    <BlockStack>
      <Block>
        <BlockHeader as="div" icon={WandSparkles}>{by ? 'Feature' : 'Spell'}</BlockHeader>
        {by ? (
          <ul aria-label="Feature">
            <StaticLibraryRow symbol={<SymbolDisc {...spellSymbol({ name, school: 'Conjuration' })} className="size-10" />} name={name} parts={parts} />
          </ul>
        ) : <LibraryField
          ghost
          aria-label={`Spell: ${spell.name}`}
          aria-describedby={hintId}
          placeholder="Choose a spell"
          name={spell.name}
          symbol={<SymbolDisc {...spellSymbol(spell)} className="size-10" />}
          parts={parts}
          onClick={() => setPicking(true)}
          // The ghost field shows its 40 px ring 10 px below its top: the header's ink to the ring is the block's 12 (mock `.lab+.fsel.gsx`).
          // Below, 8 px stay between the field's fill on hover and the facts or the hint.
          className="-mt-2.5 -mb-0.5"
        />}
        {dest && (
          <div className="parts-line text-sm"><span data-plain="" className="library-row-parts">
            <span className={check && !check.inRange ? 'text-danger-ink' : undefined}>
              <Ruler {...FACT} />{!check ? 'Destination set' : check.inRange ? `Destination ${check.distanceFt} ft` : `Out of range ${check.distanceFt} ft`}
            </span>
            {check && (
              <span className={check.lineOfSight ? undefined : 'text-danger-ink'}>
                {check.lineOfSight ? <Eye {...FACT} /> : <EyeOff {...FACT} />}{check.lineOfSight ? 'Line of sight' : 'No line of sight'}
              </span>
            )}
          </span></div>
        )}
        {/* A paragraph of its own: 12 px of ink under the facts' symbols. */}
        <Hint id={hintId} className={dest ? 'mt-1' : undefined}>
          {by ? (by.teleport.who === 'swap' ? "Tap a creature's square to change places with it. " : '') : 'Opens the spell picker. '}The destination is the green ghost on the map. Without line of sight the DM can still confirm.
        </Hint>
      </Block>
      {(!by || other) && <Block>
        <BlockHeader tone="sub" as="div">{other ? 'Moves' : 'Take along'}</BlockHeader>
        {near.length > 0 && (
          <ul aria-label={other ? 'Moves' : 'Take along'}>
            {near.map((t) => {
              const on = teleport.takeAlong.includes(t.id);
              return (
                <StaticLibraryRow
                  key={t.id}
                  symbol={<TokenSymbolAvatar token={t} type={t.type} disposition={t.disposition} className="size-10" />}
                  name={tokenDisplayName(t)}
                  parts={['Next to you']}
                  slots={[{ width: 44, node: <OnOff label={other ? `Move ${tokenDisplayName(t)}` : `Take ${tokenDisplayName(t)} along`} checked={on} disabled={!other && !on && teleport.takeAlong.length >= max} onChange={(next) => teleport.toggleTakeAlong(t.id, next)} /> }]}
                />
              );
            })}
          </ul>
        )}
        <Hint>
          {near.length === 0 ? 'Nobody stands within 5 ft. ' : ''}
          {other ? `${name} moves one willing creature within 5 ft, not you.` : max === 0 ? `${spell.name} carries only you.` : `${spell.name} takes along ${max} willing ${max === 1 ? 'creature' : 'creatures'} within 5 ft.`}
        </Hint>
      </Block>}
      {inFight && !by && (
        <SettingsRow label="Vanishes for 1 round" hint="Off: arrives at once. On: the token is hidden until its next turn starts." bare>
          <OnOff label="Vanishes for 1 round" checked={teleport.vanish} onChange={teleport.setVanish} />
        </SettingsRow>
      )}
      <Block>
        {!by && <AutomationHint ruleKey="slotsOnCast">The slot is spent when the spell is cast from the sheet.</AutomationHint>}
        {words && <Hint className={teleport.problem && dest ? 'text-danger-ink' : undefined}>{words}</Hint>}
        <div className="mt-1 grid grid-cols-2 gap-3">
          <Button variant="soft" onClick={teleport.close}>Cancel</Button>
          <Button
            variant="soft-accent"
            aria-label={`Teleport ${tokenDisplayName(token)}${dest ? ` to ${squareName(dest)}` : ''}`}
            disabled={!!teleport.blocked || teleport.busy}
            onClick={() => void teleport.go()}
          >
            Teleport
          </Button>
        </div>
      </Block>
      {picking && campaignId && (
        <SpellDialog campaignId={campaignId} chosenName={spell.name} onPick={(next) => { teleport.setSpell(next); setPicking(false); }} onClose={() => setPicking(false)} />
      )}
    </BlockStack>
  );
}

/** The shared picker over the campaign's spells, the teleports first; asked for only once it opens. */
function SpellDialog({ campaignId, chosenName, onPick, onClose }: { campaignId: string; chosenName: string; onPick: (spell: TeleportSpell) => void; onClose: () => void }) {
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState('');
  const [teleportsOnly, setTeleportsOnly] = useState(true);
  const spells = useCampaignSpellsQuery(campaignId, true);
  const all = useMemo(() => spells.data ?? [], [spells.data]);
  const wanted = search.trim().toLowerCase();
  const shown = all
    .filter((s) => (!teleportsOnly || TELEPORTS.test(s.name)) && (!wanted || s.name.toLowerCase().includes(wanted)) && (level === '' || s.level === Number(level)))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  return (
    <PickerDialog
      campaignId={campaignId}
      title="Choose a spell"
      icon={Sparkles}
      what="spells"
      action="Use"
      chosenId={all.find((s) => s.name === chosenName)?.id}
      search={search}
      onSearch={setSearch}
      filters={[
        <FilterSelect key="level" aria-label="Spell level" widest={['Level', 'Lv 9', 'Cantrip']} short={level === '' ? 'Level' : level === '0' ? 'Cantrip' : `Lv ${level}`} value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">All levels</option>
          {LEVELS.map((l) => <option key={l} value={l}>{levelInWords(l)}</option>)}
        </FilterSelect>,
        <FilterSelect key="kind" aria-label="Kind" widest={['Teleports', 'Any spell']} short={teleportsOnly ? 'Teleports' : 'Any spell'} value={teleportsOnly ? 'teleport' : ''} onChange={(e) => setTeleportsOnly(e.target.value === 'teleport')}>
          <option value="teleport">Teleports</option>
          <option value="">Any spell</option>
        </FilterSelect>,
      ]}
      query={spells}
      total={all.length}
      rows={shown.map((s) => ({
        id: s.id, name: s.name, group: levelInWords(s.level), symbol: spellSymbol(s),
        parts: [s.range, castingInBrief(s.castingTime)].filter((p): p is string => !!p),
      }))}
      onPick={(id) => {
        const s = all.find((x) => x.id === id);
        if (!s) return 'That spell is gone';
        onPick({ name: s.name, rangeFt: rangeInFeet(s.range), level: s.level, school: s.school, castingTime: s.castingTime, spellId: s.id });
        return '';
      }}
      onClose={onClose}
    />
  );
}
