// Added for Mistwarden on 2026-12-14.
// ============================================
// Apply effect (approved ctrl mock, card 2; night briefs §0.5 and p06): the
// GM puts an effect from a spell on creatures of the map. Opened from a
// token's card, whose token is the source (its turn counts the rounds, its
// concentration holds the effect). The spell, picked in the shared picker,
// fills the duration, concentration, the condition it gives (srdSpells.ts),
// the option a spell of several effects is cast with (Blindness/Deafness:
// blinded or deafened), and, for a Dominate spell, the Control section: who moves and acts with
// the target, who gets it back, for how long, and whether damage gives the
// target a new save (services/effectControl.ts on the server).
//
// Sent as one `effect.apply`; a refusal is said in the dialog, which stays
// open. GM only, spells only (a hand-made effect is the sheet's).
// ============================================

import { useId, useState } from 'react';
import { WandSparkles, Plus, X, CircleUserRound } from 'lucide-react';
import { CampaignRole, TokenType, type Token } from '@/types';
import type { EffectApplyRequest, CreatureRef } from '@/types/effects';
import type { SpellSummary } from '@/types/spells';
import type { Effect, EffectCondition } from '@/utils/rules/effects/model';
import { spellEffectFor, spellVariantsFor, type SpellMappingRow } from '@/utils/rules/effects/srdSpells';
import { useFeatureMappingsQuery } from '@/hooks/useFeatureMappings';
import { durationRounds, levelInWords } from '@/utils/spells';
import { spellSymbol } from '@/utils/libraryRowContent';
import { conditionState } from '@/utils/tokenStates';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { CONDITION_TEXTS } from '@/constants/conditionTexts';
import socket from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Block, BlockHeader, BlockRows, BlockStack, Hint } from '@/components/ui/Block';
import LibraryField from '@/components/ui/LibraryField';
import { Row } from '@/components/ui/Row';
import StatusPill from '@/components/ui/StatusPill';
import StateIcon from '@/components/ui/StateIcon';
import { CAP, FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { PickerDialog, SpellPicker } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { SymbolDisc } from './TokenSymbol';
import { GHOST_IN_BLOCK, NUMBER_BOX } from './map/SpellAreaCard';

export type DurationUnit = 'rounds' | 'minutes' | 'hours' | 'none';
export interface Span { unit: DurationUnit; count: number }
const PER: Record<Exclude<DurationUnit, 'none'>, number> = { rounds: 1, minutes: 10, hours: 600 };
/** The longest clock `effect.apply` takes (validators/effects.ts): a day. */
const ROUNDS_MAX = 14400;
const TARGETS_MAX = 20;

/** Rounds in the unit that reads best: whole hours, whole minutes from 10 minutes up, else rounds. Null: until ended. */
export function spanOf(rounds: number | null): Span {
  if (rounds === null) return { unit: 'none', count: 1 };
  if (rounds >= 600 && rounds % 600 === 0) return { unit: 'hours', count: rounds / 600 };
  if (rounds >= 100 && rounds % 10 === 0) return { unit: 'minutes', count: rounds / 10 };
  return { unit: 'rounds', count: rounds };
}
const roundsOf = (span: Span): number | null => (span.unit === 'none' ? null : Math.min(ROUNDS_MAX, Math.max(1, span.count) * PER[span.unit]));

/** The SRD spells that hand the creature over: Control starts on, with a new save on damage. */
const HANDS_OVER = /^dominate (beast|person|monster)$/i;

/**
 * What a spell puts on its targets, cast with a slot of `slot`: the instance's own mapping, else the SRD table's effect,
 * scaled for the slot (srdSpells.ts spellEffectFor); else its name alone (the duration and condition are set here).
 * `variant`: the table key of the option it is cast with (spellVariants).
 */
export const spellEffect = (spell: Pick<SpellSummary, 'name'> & Partial<Pick<SpellSummary, 'level'>>, rows: readonly SpellMappingRow[] = [], slot?: number, variant?: string | null): Effect =>
  spellEffectFor(variant ?? spell.name, rows, slot ?? (spell.level || undefined))
  ?? { name: spell.name, source: { kind: 'spell', name: spell.name }, modifiers: [], ...(spell.level ? { spellLevel: slot ?? spell.level } : {}) };

/** The options a spell of several effects is cast with: the instance's own mapping's, else the SRD table's (srdSpells.ts spellVariantsFor). */
export const spellVariants = (spell: Pick<SpellSummary, 'name'>, rows: readonly SpellMappingRow[] = []) => spellVariantsFor(spell.name, rows);
/** Up to five options are segments, more a select (ui-design-rules §4: one of more than 5 is a select). */
const SEGMENTS_MAX = 5;

/** The condition an effect gives (Charmed), if it gives one. */
export const effectCondition = (effect: Effect): EffectCondition | undefined =>
  effect.modifiers.flatMap((m) => (m.kind === 'condition' ? [m.condition] : []))[0];

export interface ApplyChoices {
  effect: Effect;
  source: Pick<Token, 'id'>;
  targets: Array<Pick<Token, 'id' | 'characterId'>>;
  duration: Span;
  concentration: boolean;
  hidden: boolean;
  /** Null: the effect hands nothing over. `controlledBy` / `returnsTo`: a player's user id, or null for the DM; `returnsTo` left out, each token goes back to whoever controls it now (the server's default). */
  control: { controlledBy: string | null; returnsTo?: string | null; time: Span; endsOnDamage: boolean } | null;
}

/** The `effect.apply` the dialog sends: each target once (its character where it has one), at most 20; the dialog's duration and concentration on the effect. */
export function applyRequest(c: ApplyChoices): EffectApplyRequest {
  const rounds = roundsOf(c.duration);
  const { concentration: _spells, duration: _theirs, ...base } = c.effect;
  const seen = new Set<string>();
  const targets: CreatureRef[] = [];
  for (const t of c.targets) {
    const ref: CreatureRef = t.characterId ? { characterId: t.characterId } : { tokenId: t.id };
    const key = 'characterId' in ref ? `c:${ref.characterId}` : `t:${ref.tokenId}`;
    if (!seen.has(key) && targets.length < TARGETS_MAX) { seen.add(key); targets.push(ref); }
  }
  const controlRounds = c.control && roundsOf(c.control.time);
  return {
    targets,
    effect: { ...base, duration: rounds === null ? { until: 'manual' } : { rounds }, ...(c.concentration && { concentration: true }) },
    sourceTokenId: c.source.id,
    ...(c.concentration && { concentration: true }),
    ...(c.hidden && { hidden: true }),
    ...(c.control && {
      control: {
        controlledBy: c.control.controlledBy,
        ...(c.control.returnsTo !== undefined && { returnsTo: c.control.returnsTo }),
        ...(controlRounds !== null && { rounds: controlRounds }),
        endsOnDamage: c.control.endsOnDamage,
      },
    }),
  };
}

/** A spell's duration as the hint says where it came from: "1 minute" for "Concentration, up to 1 minute". */
const spellDuration = (duration: string | null) => (duration ?? '').replace(/^concentration,\s*up to\s*/i, '').trim();
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const DONE_QUERY = { isLoading: false, isError: false, error: null };

/** A number and its unit (rounds, minutes, hours) or Until ended / As long as the effect; the number box hides for the last. */
function SpanField({ id, span, onChange, none, label }: { id: string; span: Span; onChange: (span: Span) => void; none: string; label: string }) {
  return (
    <div className="flex items-center gap-3">
      {span.unit !== 'none' && (
        <input
          id={id}
          type="number"
          min={1}
          max={999}
          value={span.count}
          aria-label={`${label}, number`}
          onChange={(e) => onChange({ ...span, count: Math.max(1, parseInt(e.target.value) || 1) })}
          className={NUMBER_BOX}
        />
      )}
      {/* Alone (no number), the select gives back the air over and under its words, as a ghost select in a block does. */}
      <Select aria-label={`${label}, unit`} value={span.unit} onChange={(e) => onChange({ ...span, unit: e.target.value as DurationUnit })} className={span.unit === 'none' ? GHOST_IN_BLOCK : '-ml-3 w-auto self-start text-base'}>
        <option value="rounds">Rounds</option>
        <option value="minutes">Minutes</option>
        <option value="hours">Hours</option>
        <option value="none">{none}</option>
      </Select>
    </div>
  );
}

/** A target: its name and a remove button, 44 px; Add target is the same chip with a plus. */
const CHIP = 'inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-ink/30 text-base text-ink transition-colors hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';

export interface ApplyEffectDialogProps {
  /** The token whose card opened it: the effect's source. */
  source: Token;
  onClose: () => void;
  /** Filled in at the start (the dev page): a spell and targets. */
  initialSpell?: SpellSummary;
  initialTargetIds?: string[];
}

export default function ApplyEffectDialog({ source, onClose, initialSpell, initialTargetIds = [] }: ApplyEffectDialogProps) {
  const campaign = useOptionalCampaign()?.campaign ?? null;
  const tokens = useGameStore((s) => s.tokens);
  const players = (campaign?.memberships ?? []).filter((m) => m.role === CampaignRole.PLAYER)
    .map((m) => ({ id: m.userId, name: m.user?.displayName ?? 'Player' }));
  const isPlayer = (id: string | null | undefined) => !!id && players.some((p) => p.id === id);
  const sourceName = tokenDisplayName(source);

  const rows = useFeatureMappingsQuery().data ?? [];
  const [spell, setSpell] = useState<SpellSummary | null>(initialSpell ?? null);
  // The slot it is cast with, from the spell's own level up: a higher one scales the effect (upcast.ts).
  const [slot, setSlot] = useState<number | null>(initialSpell?.level ? initialSpell.level : null);
  // The option of a spell of several effects (Blindness/Deafness: blinded), its first until another is picked.
  const [variant, setVariant] = useState<string | null>(initialSpell ? spellVariants(initialSpell, rows)[0]?.key ?? null : null);
  const [effect, setEffect] = useState<Effect | null>(initialSpell ? spellEffect(initialSpell, rows, undefined, variant) : null);
  const [targetIds, setTargetIds] = useState<string[]>(initialTargetIds);
  const [duration, setDuration] = useState<Span>(() => spanOf(initialSpell ? durationRounds(initialSpell.duration) : 10));
  const [concentration, setConcentration] = useState(!!initialSpell && (initialSpell.concentration || !!spellEffect(initialSpell).concentration));
  const [hidden, setHidden] = useState(false);
  const [control, setControl] = useState(!!initialSpell && HANDS_OVER.test(initialSpell.name));
  // The caster commands the creature (Dominate), so the source's player by default.
  const [controlledBy, setControlledBy] = useState(isPlayer(source.controlledBy) ? source.controlledBy! : '');
  // Null until chosen: each target goes back to whoever controls it now; the select shows the first target's.
  const [returnsTo, setReturnsTo] = useState<string | null>(null);
  const [controlTime, setControlTime] = useState<Span>({ unit: 'none', count: 3 });
  const [endsOnDamage, setEndsOnDamage] = useState(!!initialSpell && HANDS_OVER.test(initialSpell.name));
  const [picking, setPicking] = useState<'spell' | 'targets' | null>(null);
  /** The targets as their picker opened, which its Cancel gives back. */
  const [targetsBefore, setTargetsBefore] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ids = { duration: useId(), hint: useId(), control: useId(), slot: useId(), variant: useId() };

  const targets = targetIds.map((id) => tokens[id]).filter((t): t is Token => !!t);
  const firstController = targets[0]?.controlledBy;
  const returnsShown = returnsTo ?? (isPlayer(firstController) ? firstController! : '');
  const condition = effect && effectCondition(effect);

  const variants = spell ? spellVariants(spell, rows) : [];

  const pickSpell = (picked: SpellSummary) => {
    const first = spellVariants(picked, rows)[0]?.key ?? null;
    const fx = spellEffect(picked, rows, undefined, first);
    setVariant(first);
    const rounds = durationRounds(picked.duration) ?? (fx.duration && 'rounds' in fx.duration ? fx.duration.rounds : null);
    setSpell(picked);
    setSlot(picked.level ? picked.level : null);
    setEffect(fx);
    setDuration(spanOf(rounds));
    setConcentration(picked.concentration || !!fx.concentration);
    const hands = HANDS_OVER.test(picked.name);
    setControl(hands);
    setEndsOnDamage(hands);
    setPicking(null);
    return '';
  };

  const pickSlot = (level: number) => {
    if (!spell) return;
    const fx = spellEffect(spell, rows, level, variant);
    setSlot(level);
    setEffect(fx);
    // A longer duration at this slot (Hunter's Mark: 8 hours at 3rd) replaces the one shown.
    if (fx.upcast?.rounds && fx.duration && 'rounds' in fx.duration) setDuration(spanOf(fx.duration.rounds));
  };

  const pickVariant = (key: string) => {
    if (!spell) return;
    const fx = spellEffect(spell, rows, slot ?? undefined, key);
    setVariant(key);
    setEffect(fx);
    // What the spell itself does not say is the option's own: how long it lasts, and whether it is concentrated on.
    if (durationRounds(spell.duration) === null && fx.duration && 'rounds' in fx.duration) setDuration(spanOf(fx.duration.rounds));
    if (!spell.concentration && !!fx.concentration !== !!effect?.concentration) setConcentration(!!fx.concentration);
  };

  const apply = async () => {
    if (!effect || targets.length === 0) return;
    setBusy(true);
    setError('');
    const answer = await socket.emitEffectApply(applyRequest({
      effect, source, targets, duration, concentration, hidden,
      control: control ? { controlledBy: controlledBy || null, ...(returnsTo !== null && { returnsTo: returnsTo || null }), time: controlTime, endsOnDamage } : null,
    })).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : 'No answer from the server.' }));
    setBusy(false);
    if (answer.ok) onClose();
    else setError(answer.error);
  };

  const others = Object.values(tokens).filter((t) => t.type !== TokenType.OBJECT && !targetIds.includes(t.id));
  const wanted = search.trim().toLowerCase();
  const found = others.filter((t) => tokenDisplayName(t).toLowerCase().includes(wanted));
  const durationHint = [
    spell && spellDuration(spell.duration) && `${capital(spellDuration(spell.duration))}, from the spell`,
    duration.unit !== 'none' && `Counts down at the start of ${sourceName}'s turn`,
  ].filter(Boolean).join('. ').replace(/(.)$/, '$1.');
  const conditionWords = condition && CONDITION_TEXTS[capital(condition)]?.summary;

  return (
    <Modal
      icon={WandSparkles}
      open
      onClose={onClose}
      title="Apply effect"
      closeDisabled={busy}
      footer={<>
        <Button type="button" variant="soft" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="button" variant="soft-accent" onClick={apply} loading={busy} disabled={!effect || targets.length === 0}
          aria-label={effect ? `Apply ${effect.name} to ${targets.length} ${targets.length === 1 ? 'creature' : 'creatures'}` : undefined}>
          {`Apply to ${targets.length}`}
        </Button>
      </>}
    >
      <BlockStack>
        <Block>
          <BlockHeader as="div" icon={WandSparkles}>Effect or spell</BlockHeader>
          <LibraryField
            aria-label={spell ? `Effect or spell: ${spell.name}` : 'Effect or spell'}
            aria-describedby={ids.hint}
            placeholder="Choose a spell"
            name={spell?.name}
            symbol={spell && <SymbolDisc {...spellSymbol(spell)} className="size-10" />}
            parts={spell ? [levelInWords(spell.level), spell.saveAbility && `${capital(spell.saveAbility)} save`].filter((p): p is string => !!p) : []}
            onClick={() => setPicking('spell')}
          />
          <Hint id={ids.hint}>Opens the shared spell picker. The spell fills duration, condition and control.</Hint>
        </Block>

        {variants.length > 0 && (variants.length <= SEGMENTS_MAX ? (
          <Block>
            <ChoiceSegments label="Option" fit value={variant} onChange={pickVariant} describedBy={ids.variant}
              options={variants.map((v) => [v.key, capital(v.label)] as const)} />
            <Hint id={ids.variant}>The spell lets the caster choose. Each option puts its own effect on the targets.</Hint>
          </Block>
        ) : (
          <Block>
            <FieldLabel htmlFor={`${ids.variant}-select`}>Option</FieldLabel>
            <Select id={`${ids.variant}-select`} aria-label="Option" aria-describedby={ids.variant} value={variant ?? ''} onChange={(e) => pickVariant(e.target.value)} className={GHOST_IN_BLOCK}>
              {variants.map((v) => <option key={v.key} value={v.key}>{capital(v.label)}</option>)}
            </Select>
            <Hint id={ids.variant}>The spell lets the caster choose. Each option puts its own effect on the targets.</Hint>
          </Block>
        ))}

        {spell && slot !== null && spell.level > 0 && spell.level < 9 && (
          <Block>
            <FieldLabel htmlFor={ids.slot}>Slot level</FieldLabel>
            <Select id={ids.slot} aria-label="Slot level" value={slot} onChange={(e) => pickSlot(Number(e.target.value))} className={GHOST_IN_BLOCK}>
              {Array.from({ length: 10 - spell.level }, (_, i) => spell.level + i).map((level) => <option key={level} value={level}>{levelInWords(level)}</option>)}
            </Select>
            <Hint>A higher slot adds what the spell says. Dispel Magic reads it.</Hint>
          </Block>
        )}

        <Block>
          <BlockHeader tone="sub" as="div" count={targets.length}>Targets</BlockHeader>
          <ul aria-label="Targets" className="flex flex-wrap gap-2">
            {targets.map((t) => (
              <li key={t.id} className={`${CHIP} pr-1.5 pl-4`}>
                <span className={CAP}>{tokenDisplayName(t)}</span>
                <button type="button" aria-label={`Remove ${tokenDisplayName(t)}`} onClick={() => setTargetIds((list) => list.filter((id) => id !== t.id))}
                  className="grid size-8 place-items-center rounded-full text-ink-muted hover:bg-ink/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand">
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
            {targets.length < TARGETS_MAX && (
              <li>
                <button type="button" onClick={() => { setTargetsBefore(targetIds); setPicking('targets'); }} aria-haspopup="dialog" className={`${CHIP} pr-4 pl-3`}>
                  <Plus className="size-3.5 text-ink-muted" aria-hidden="true" />
                  <span className={CAP}>Add target</span>
                </button>
              </li>
            )}
          </ul>
        </Block>

        <Block>
          <FieldLabel htmlFor={ids.duration}>Duration</FieldLabel>
          <SpanField id={ids.duration} label="Duration" span={duration} onChange={setDuration} none="Until ended" />
          {durationHint && <Hint>{durationHint}</Hint>}
        </Block>

        <BlockRows>
          <Row
            lead={<SymbolDisc ring={spellSymbol(null).ring} className="size-10"><StateIcon name="concentrating" size={20} /></SymbolDisc>}
            title="Concentration" line={`Ends when ${sourceName}'s concentration breaks`}
            trailing={<OnOff label="Concentration" checked={concentration} onChange={setConcentration} />}
          />
          {/* A ring too, so the two rows of the list read alike [C]: the symbol the map uses for hidden. */}
          <Row
            lead={<SymbolDisc ring={spellSymbol(null).ring} className="size-10"><StateIcon name="eyeoff" size={20} /></SymbolDisc>}
            title="Hidden" line="Players do not see the effect"
            trailing={<OnOff label="Hidden" checked={hidden} onChange={setHidden} />}
          />
        </BlockRows>

        {condition && (
          <Block>
            <BlockHeader tone="sub" as="div">Condition it applies</BlockHeader>
            <div className="flex flex-wrap gap-1.5">
              <StatusPill size="md" tone="brand" icon={<StateIcon name={conditionState(condition).icon} size={14} />}>{`${capital(condition)} by ${sourceName}`}</StatusPill>
            </div>
            <Hint>{`${capital(condition)}, with ${sourceName} as the source${conditionWords ? `: ${conditionWords.charAt(0).toLowerCase()}${conditionWords.slice(1)}` : ''}`}</Hint>
          </Block>
        )}

        {/* Control: a group of its own (mock 8). */}
        <Block>
          <BlockHeader tone="sub" as="h3" id={ids.control}>Control</BlockHeader>
          <SettingsRow label="Hands over control" hint="Another player moves and acts with the target." bare>
            <OnOff label="Hands over control" checked={control} onChange={setControl} />
          </SettingsRow>
          {control && (<>
            <div className="grid grid-cols-2 gap-3">
              <Block>
                <FieldLabel as="div">Controlled by</FieldLabel>
                <Select aria-label="Controlled by" value={controlledBy} onChange={(e) => setControlledBy(e.target.value)} className={GHOST_IN_BLOCK}>
                  <option value="">DM</option>
                  {players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </Block>
              <Block>
                <FieldLabel as="div">Returns to</FieldLabel>
                <Select aria-label="Returns to" value={returnsShown} onChange={(e) => setReturnsTo(e.target.value)} className={GHOST_IN_BLOCK}>
                  <option value="">DM</option>
                  {players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </Block>
            </div>
            {/* A field group of its own: 24 px of ink from the selects above, as between blocks (the column's 12 and this 12). */}
            <Block className="mt-3">
              <FieldLabel htmlFor={`${ids.control}-for`}>For</FieldLabel>
              <SpanField id={`${ids.control}-for`} label="Control lasts" span={controlTime} onChange={setControlTime} none="As long as the effect" />
              <Hint>{controlTime.unit === 'none' ? 'Until the effect ends.' : 'Or until the effect ends, whichever comes first.'}</Hint>
            </Block>
          </>)}
        </Block>

        {control && (
          <SettingsRow label="Ends when it takes damage" hint="Damage gives the target a new save against the spell." bare>
            <OnOff label="Ends when it takes damage" checked={endsOnDamage} onChange={setEndsOnDamage} />
          </SettingsRow>
        )}

        {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
      </BlockStack>

      {picking === 'spell' && (
        <SpellPicker campaignId={campaign?.id ?? null} title="Choose a spell" action="Use" chosenId={spell?.id} onPick={pickSpell} onClose={() => setPicking(null)} />
      )}
      {picking === 'targets' && (
        <PickerDialog
          title="Add targets"
          icon={CircleUserRound}
          what="creatures"
          search={search}
          onSearch={setSearch}
          filters={null}
          query={DONE_QUERY}
          total={others.length}
          rows={found.map((t) => ({ id: t.id, name: tokenDisplayName(t), group: t.type === TokenType.PLAYER ? 'Players' : 'Creatures' }))
            .sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name))}
          onPick={(id) => {
            const name = tokenDisplayName(tokens[id]);
            // Said only when it happened: a target already in the list, or the list full, is no "Added".
            if (targetIds.includes(id)) return { refused: `${name} is a target already.` };
            if (targetIds.length >= TARGETS_MAX) return { refused: `A cast takes at most ${TARGETS_MAX} targets.` };
            setTargetIds((list) => [...list, id]);
            return `Added ${name}.`;
          }}
          onClose={() => { setTargetIds(targetsBefore); setPicking(null); setSearch(''); }}
          onDone={() => { setPicking(null); setSearch(''); }}
        />
      )}
    </Modal>
  );
}
