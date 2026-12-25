// Added for Mistwarden on 2026-12-25.
// The spells of the creature's block (the DM): a group per level with the sheet's slot dots, per-day spells with use pips,
// and Cast. What is left is the server's (token.creature.*); a cast spends by "Spell slots on cast" as the sheet's does.

import { useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightFromLine, Clock, Hand, Hourglass, Ruler, ShieldCheck } from 'lucide-react';
import type { NpcStatBlock } from '@/types';
import type { SpellSummary } from '@/types/spells';
import api from '@/services/api';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useFeatureMappingsQuery } from '@/hooks/useFeatureMappings';
import { chooseTargets } from '@/stores/targetStore';
import { cn } from '@/utils/cn';
import { rangeInBrief, spellSymbol } from '@/utils/libraryRowContent';
import { abilityCode } from '@/utils/libraryRowMeta';
import { abilityModifier } from '@/utils/rules/fifthEdition';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import { levelName, slotsOnCastMode, spendsOnCast } from '@/utils/sheetMechanics';
import { spellDamage } from '@/utils/spellDice';
import { spellHeal } from '@/utils/spellHeal';
import { spellAimTargets } from '@/utils/spells';
import { spellKind } from '@/utils/spellKinds';
import { RowGroup } from '@/components/ui/Row';
import AbilityIcon from '@/components/ui/AbilityIcon';
import AutomationHint from '@/components/ui/AutomationHint';
import Button from '@/components/ui/Button';
import DiceTerm from '@/components/ui/DiceTerm';
import { WINDOW_ACTIONS } from '@/components/ui/Modal';
import StateIcon from '@/components/ui/StateIcon';
import Markdown from '@/components/common/Markdown';
import { UsePips } from '@/components/character-sheets/fifth-edition/components/FeatureUses';
import { useLinkedSpells } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import CastMenu, { slotRow } from '@/components/character-sheets/fifth-edition/components/castMenu';
import CastPopover from '@/components/character-sheets/fifth-edition/components/CastPopover';
import { spellCost } from '@/components/character-sheets/fifth-edition/components/useSpellCast';
import SheetRow, { SheetRowButton } from '@/components/sheet/SheetRow';
import { Slots } from '@/components/sheet/tab-spells';
import { markOf, type SpellsRow } from '@/components/sheet/tab-spells/model';
import { PART, ringOf, SpellSymbol } from '@/components/sheet/tab-spells/SpellLine';
import { reachFtOf, spellReach } from '@/components/sheet/target/reach';
import { sendPress, spellPress, type SpellPressInput } from '@/components/sheet/target/request';
import type { CreatureCasting, CreatureParts, CreatureSpell } from '../creatureParts';
import { useCreaturePlace } from './useCreatureAim';

/** One spell of a list: at `level` 0 a cantrip or "at will"; `uses`: its own "x/day". */
interface Listed { spell: CreatureSpell; level: number; uses: { max: number; used: number; left: number } | null; slotted: boolean }

const capital = (name: string) => name.replace(/(^|[\s-])([a-z])(?=[a-z]{2,}|$)/g, (_, gap: string, letter: string) => gap + letter.toUpperCase());

/** Null where the cast has nothing to count, or nothing is left to count. */
type Ask = { step: 'menu' } | { step: 'none' | 'ask'; level: number | null } | null;

interface RowProps extends Listed {
  casting: CreatureCasting;
  linked: SpellSummary | null;
  statBlock: NpcStatBlock;
  creature: CreatureParts;
  place: ReturnType<typeof useCreaturePlace>;
  onRoll?: (expression: string, purpose: string) => void;
}

function SpellRow({ spell, level, uses, slotted, casting, linked, statBlock, creature, place, onRoll }: RowProps) {
  const campaign = useOptionalCampaign();
  const campaignId = campaign?.campaign?.id ?? null;
  const mode = spendsOnCast(slotsOnCastMode(campaign?.campaign?.automation));
  const mappings = useFeatureMappingsQuery().data;
  const client = useQueryClient();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState<Ask>(null);

  const title = linked?.name ?? capital(spell.name);
  // The spell's own level: the library's, else the list's.
  const spellLevel = linked?.level ?? level;
  const school = linked?.school ?? undefined;
  const characterLevel = casting.casterLevel ?? 1;
  const slots = casting.levels.flatMap((l) => (l.level >= level && l.slots ? [{ level: l.level, left: l.slots.left }] : []));
  const counted = slotted || !!uses;
  const none = counted && (uses ? uses.left === 0 : slots.every((s) => s.left === 0));
  const refusal = uses ? 'No use left.' : 'No spell slot left.';
  const full = useQuery({
    queryKey: ['campaign-spell', campaignId, linked?.id],
    queryFn: () => api.getCampaignSpell(campaignId, linked!.id),
    enabled: open && !!linked && !!campaignId,
    staleTime: 5 * 60_000,
  });

  /** The slot it goes at; per day and at will a spell goes at its own level. */
  const at = (slot: number | null) => slot ?? (spellLevel > 0 ? spellLevel : null);
  const damage = (slot: number | null) => (linked?.damage
    ? spellDamage({ damage: linked.damage, higherLevel: linked.higherLevel, scaledDamage: linked.scaledDamage, spellLevel, slotLevel: at(slot), characterLevel })
    : []);
  const heal = (slot: number | null) => (linked?.healing
    ? spellHeal({ healing: linked.healing, higherLevel: linked.higherLevel, spellLevel, slotLevel: at(slot), abilityMod: abilityModifier(statBlock.abilities?.[casting.ability] ?? 10), mods: [], school: school ?? '', classes: linked.classes })
    : null);

  /** Its dice where no target is chosen: the attack's d20, else the heal, else the damage. */
  const roll = (slot: number | null) => {
    if (!onRoll || !linked) return;
    const bonus = casting.attackBonus ?? 0;
    const healed = heal(slot);
    if (linked.attackType) onRoll(`1d20${bonus >= 0 ? '+' : ''}${bonus}`, `${title} Attack`);
    else if (healed) onRoll(healed.expression, `${title} Healing`);
    else for (const part of damage(slot).slice(0, linked.damageAddsUp ? undefined : 1)) onRoll(part.expression, `${title} Damage`);
  };

  const cast = async (slot: number | null, spend: boolean) => {
    setAsk(null);
    const take = () => (!spend ? Promise.resolve(true) : uses ? creature.setSpellUses(spell.name, uses.used + 1) : creature.stepSlot(slot!, 1));
    const plain = () => { void take(); roll(slot); };
    if (!place || !linked || !onRoll) { plain(); return; }
    // How many creatures a spell takes is said by its text alone (Bless); without it, one.
    const text = await client.fetchQuery({ queryKey: ['campaign-spell', campaignId, linked.id], queryFn: () => api.getCampaignSpell(campaignId, linked.id), staleTime: 5 * 60_000 })
      .then((row) => row.description ?? '', () => '');
    const healed = heal(slot);
    const input: SpellPressInput = {
      spell: { name: title, level: spellLevel, school }, linked, slotLevel: at(slot), characterLevel, mods: [], mappings,
      attackBonus: casting.attackBonus ?? 0, innate: casting.innate, ...(casting.saveDc !== null && { dc: casting.saveDc }),
      ...(healed && { heal: healed.expression }), targets: spellAimTargets(text, casting.innate),
    };
    const reach = spellReach(linked.range);
    const decision = place.decide(spellPress(place.ctx, input, place.situationOf(reach === 'self' ? null : reach)));
    if (decision.way === 'plain') { plain(); return; }
    const { mapId, attacker, secret, ask: request } = place;
    chooseTargets({
      mapId, actorTokenId: attacker.id, secret, source: { key: `spell:${spell.name}`, name: title, symbol: <SpellSymbol row={row} />, sheet: attacker.id }, mode: 'normal',
      need: decision.pressed.need!, reachFt: reachFtOf(reach === 'self' ? null : reach), self: decision.pressed.self, without: plain,
      send: sendPress({
        pressed: decision.pressed, ask: request,
        ...(spend && { cast: { spell: () => ({ name: title, spellLevel, slotLevel: at(slot), ritual: false, spend: true }), run: take } }),
      }),
    });
  };

  const choose = (slot: number | null) => {
    if (mode === 'ask' && counted) setAsk({ step: 'ask', level: slot });
    else void cast(slot, mode === 'spend' && counted);
  };
  const press = () => {
    if (!counted || uses) {
      if (none && mode !== 'leave') setAsk({ step: 'none', level: null });
      else choose(null);
      return;
    }
    // By hand every level is offered; else the levels with a slot left.
    const free = mode === 'leave' ? slots : slots.filter((s) => s.left > 0);
    if (free.length === 0) setAsk({ step: 'none', level });
    else if (free.length > 1 || free[0]!.level !== level) setAsk({ step: 'menu' });
    else choose(level);
  };

  const row = { spell: { name: title, level: spellLevel, school }, linked, index: -1 } as SpellsRow;
  const time = linked?.castingTime;
  const length = spellCost(time);
  const range = linked?.range;
  const reach = range ? rangeInBrief(range) : null;
  const duration = linked?.duration;
  const dice = damage(slotted ? level : null);
  const healed = heal(slotted ? level : null);
  const save = linked?.saveAbility;
  const touch = reach === 'Touch' || reach === 'Self';
  const Reach = touch ? ArrowRightFromLine : Ruler;
  const lasts = !dice.length && !healed && !save && !linked?.concentration && duration && !/instant/i.test(duration) ? duration : null;
  const ac = (srdSpellEffect(title)?.modifiers ?? []).flatMap((m) => (m.kind === 'bonus' && typeof m.amount === 'number' && m.target === 'ac' ? [`+${m.amount} AC`] : []));
  const parts: ReactNode[] = [
    spell.note && capital(spell.note),
    spell.beforeCombat && 'Cast before combat',
    length && !length.cost && !open && `${length.label} to cast`,
    ...ac,
    dice.length > 0 && <DiceTerm groups={dice.map(({ expression, type }) => ({ expression, type }))} size={18} tap={false} />,
    healed && <DiceTerm groups={[{ expression: healed.expression }]} size={18} tap={false} />,
    save && <><ShieldCheck className={PART} aria-hidden="true" />{casting.saveDc !== null && `DC ${casting.saveDc}`}<AbilityIcon ability={save} size={18} className={cn(PART, 'ml-1.5')} />{abilityCode(save)}</>,
    linked?.concentration && <><StateIcon name="concentrating" size={18} className={cn(PART, 'text-spirit-ink')} />Concentration</>,
    lasts && touch && lasts,
    reach && !ac.length && <><Reach className={PART} aria-hidden="true" />{reach}</>,
    lasts && !touch && lasts,
  ].filter(Boolean) as ReactNode[];
  const facts = ([
    ['Casting Time', Clock, time], ['Range', Ruler, range], ['Components', Hand, linked?.components], ['Duration', Hourglass, duration],
  ] as const).flatMap(([label, Icon, value]) => (value ? [{ icon: <Icon aria-hidden="true" />, label, value }] : []));
  const kind = school && (spellLevel === 0 ? `${school} cantrip` : `${levelName(spellLevel).replace(' ', '-')} ${school.toLowerCase()}`);
  const spent = mode !== 'leave' && none;

  return (
    <>
      <SheetRow
        symbol={<SpellSymbol row={row} />} tone={linked ? ringOf(linked) : spellKind(row.spell) === 'plain' ? undefined : ringOf(row.spell)}
        mark={markOf(time)} title={title} parts={parts.length ? parts : undefined} dim={spent}
        aiming={place?.chosen === `spell:${spell.name}`}
        trailing={<SheetRowButton ref={trigger} aria-label={`Cast ${title}`} title={spent ? refusal : undefined} className={cn(spent && 'opacity-[.42]')} onClick={press}>Cast</SheetRowButton>}
        open={open} onToggle={linked ? () => setOpen((now) => !now) : undefined}
        details={linked ? { school: kind, facts, text: full.data?.description ? <div className="break-words"><Markdown terms>{full.data.description}</Markdown></div> : full.isLoading ? 'Loading description...' : undefined } : undefined}
        // In the text block, so the ring and "Cast" stand on the middle of all three lines; --sheet-accent is the sheet panel's, not set here.
        chips={uses && (
          <span className="relative z-10 -mt-1.25 -mb-2.75 [--sheet-accent:var(--color-brand)]">
            <UsePips name={title} uses={{ max: uses.max, used: uses.used, recharge: 'none' }} onSet={(used) => void creature.setSpellUses(spell.name, used)} />
          </span>
        )}
      />
      {ask && (
        <CastPopover anchor={trigger} title={`Cast ${title}`} symbol={spellSymbol({ ...row.spell, school: school ?? '' })} menu={ask.step === 'menu'} shows={ask.step} onClose={() => setAsk(null)}
          subtitle={ask.step === 'menu' ? undefined : ask.level !== null ? levelName(ask.level) : uses ? `${uses.max} per day` : undefined}>
          {ask.step === 'menu' ? (
            <CastMenu name={title} onChoose={(choice) => { if (typeof choice === 'number') choose(choice); }}
              rows={slots.filter((s) => mode === 'leave' || s.left > 0).map((slot) => {
                const grown = damage(slot.level);
                return slotRow(slot, grown.length ? { text: <DiceTerm groups={grown.map(({ expression, type }) => ({ expression, type }))} size={18} tap={false} /> } : null, mode !== 'leave');
              })} />
          ) : (
            <div className="@container text-sm text-ink">
              <p className="text-base/5 font-semibold [text-box:trim-both_cap_alphabetic]">{ask.step === 'none' ? refusal : uses ? `Spend a use of ${title}?` : `Spend a ${levelName(ask.level!).replace(' level', '-level')} slot?`}</p>
              {ask.step === 'ask' && <AutomationHint ruleKey="slotsOnCast" stop>The app asks first.</AutomationHint>}
              <div className={`mt-1 ${WINDOW_ACTIONS}`}>
                <Button variant="soft" onClick={() => setAsk(null)}>Cancel</Button>
                {ask.step === 'ask' && <Button variant="soft" onClick={() => void cast(ask.level, false)}>{uses ? 'Keep use' : 'Keep slot'}</Button>}
                <Button variant="soft-accent" onClick={() => void cast(ask.level, ask.step === 'ask')}>{ask.step === 'none' ? 'Cast anyway' : uses ? 'Spend use' : 'Spend slot'}</Button>
              </div>
            </div>
          )}
        </CastPopover>
      )}
    </>
  );
}

export default function SpellGroups({ tokenId, statBlock, creature, onRoll }: { tokenId: string; statBlock: NpcStatBlock; creature: CreatureParts; onRoll?: (expression: string, purpose: string) => void }) {
  const campaignId = useOptionalCampaign()?.campaign?.id ?? null;
  const place = useCreaturePlace(tokenId);
  const groups = creature.casting.flatMap((casting) => {
    const group = (name: string, listed: Listed[], end?: ReactNode) => (listed.length ? [{ casting, name, listed, end }] : []);
    const perDay = [...new Set(casting.perDay.map((s) => s.max))].sort((a, b) => b - a);
    return [
      ...casting.levels.flatMap(({ level, spells, slots }) => group(
        level === 0 ? 'Cantrips' : levelName(level),
        spells.map((spell) => ({ spell, level, uses: null, slotted: !!slots })),
        slots && <Slots level={level} pools={[{ pool: level, total: slots.max, left: slots.left }]} onMark={(_, spend) => void creature.stepSlot(level, spend ? 1 : -1)} />,
      )),
      ...perDay.flatMap((max) => {
        const spells = casting.perDay.filter((s) => s.max === max);
        // "each" where every spell counts its own; a trait named by its count has one for all.
        return group(`${max} per day${spells.length > 1 && !casting.dailyKey ? ' each' : ''}`, spells.map(({ max: _max, used, left, ...spell }) => ({ spell, level: 0, uses: { max, used, left }, slotted: false })));
      }),
      ...group('At will', casting.atWill.map((spell) => ({ spell, level: 0, uses: null, slotted: false }))),
    ];
  });
  const names = [...new Set(groups.flatMap((g) => g.listed.map((l) => l.spell.name)))];
  const { linked } = useLinkedSpells(campaignId, names.map((byName) => ({ byName })));
  const rowOf = new Map(names.map((name, i) => [name, linked[i] ?? null]));
  return (
    <>
      {groups.map(({ casting, name, listed, end }) => (
        <RowGroup key={`${casting.trait}:${name}`} title={name} end={end}>
          {listed.map((l) => <SpellRow key={l.spell.name} {...l} casting={casting} linked={rowOf.get(l.spell.name) ?? null} statBlock={statBlock} creature={creature} place={place} onRoll={onRoll} />)}
        </RowGroup>
      ))}
    </>
  );
}
