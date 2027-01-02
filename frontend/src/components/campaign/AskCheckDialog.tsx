// Added for Mistwarden on 2026-12-26.
/**
 * The DM asks for a check (`check.request`): up to 20 creatures for a skill check, an ability check or a saving throw. Of more
 * than one creature with a DC the server works out the group check. Their players are asked one by one, and learn the DC and
 * how it went only where it is shown. How the request goes on comes as `check.state`.
 *
 * What it is for (checkPurposes.ts): something hidden on the map in view, another creature's check, a trap to disarm. It brings its own
 * DC; where the DM takes another one the request goes without the purpose, and the page keeps it (tableCardsStore `held`).
 */

import { useState } from 'react';
import { CircleUserRound, Dices, Plus, RotateCcw, ShieldCheck } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { CampaignRole, TokenType } from '@/types';
import type { CreatureRef } from '@/types/effects';
import type { CheckAsk, CheckPurpose, CheckRequest } from '@/types/tableCards';
import { useTableCards } from '@/stores/tableCardsStore';
import { Block, BlockHeader, BlockStack } from '@/components/ui/Block';
import ElementIcon from '@/components/ui/ElementIcon';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import Field from '@/components/ui/Field';
import IconButton from '@/components/ui/IconButton';
import { Input, Select } from '@/components/ui/Input';
import Modal, { OVER_FOOTER } from '@/components/ui/Modal';
import { ListScroll } from '@/components/common/ChangeList';
import { Row } from '@/components/ui/Row';
import { CAP, OnOff } from '@/components/ui/SettingsBlocks';
import { PickerDialog } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { useHidden } from '@/components/sheet/tab-sheet/hiding';
import { THIEVES_TOOLS } from '@/utils/toolChecks';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { cn } from '@/utils/cn';
import { tableRulesOf } from '@/utils/rules/tableRules';
import { ABILITY_KEYS, ABILITY_LABELS, FIFTH_EDITION_SKILLS, type AbilityKey } from '@/utils/rules/fifthEdition';
import { answeredBy, askOf, purposesFor } from './checkPurposes';
import { CHIP, TargetChip } from './EffectTargets';
import { EditorSwitch } from './EditorWindow';
import { useAreasOnScreen } from './map/areasOnScreen';
import { NUMBER_BOX, SELECT_BOX } from './npcEditor/shared';
import { TokenSymbolAvatar } from './TokenSymbol';
import { nameOption } from '@/components/ui/nameSymbol';

/** The server's limits (validators/rollRequests.ts, effects.ts). */
const TARGETS_MAX = 20;
const DC_MAX = 99;
const GROUPS = ['Traps', 'Secret doors', 'Hiding', 'Disarm'] as const;
const DONE_QUERY = { isLoading: false, isError: false, error: null };

type Kind = Exclude<CheckRequest['check']['kind'], 'tool'>;
const CONTEST = 'contest';
const KINDS: ReadonlyArray<readonly [Kind, string]> = [['skill', 'Skill'], ['ability', 'Ability'], ['save', 'Saving throw']];

/** Somebody who can be asked: a token on the map in view, or a player's character without one there. */
interface Asked { id: string; name: string; ref: CreatureRef; party: boolean }

export default function AskCheckDialog({ disarm, onClose }: { /** Opened for one creature to disarm this trap. */ disarm?: { areaId: string; tokenId: string }; onClose: () => void }) {
  const { campaign } = useCampaign();
  const { socket } = useWebSocket();
  const { showToast } = useToast();
  const tokens = useGameStore((s) => s.tokens);
  const otherAbility = tableRulesOf(campaign?.rules).skillOtherAbility;
  const { areas, walls, map } = useAreasOnScreen();
  const hidden = useHidden();
  const selected = useGameStore((s) => s.selectedTokenId);

  const players = new Set((campaign?.memberships ?? []).filter((m) => m.role === CampaignRole.PLAYER).map((m) => m.userId));
  const theirs = (campaign?.characters ?? []).filter((c) => players.has(c.userId));
  // The server refuses the whole request for one sheet of another system, so such a character is not offered.
  const foreign = new Set((campaign?.characters ?? []).filter((c) => c.gameSystem !== 'FIFTH_EDITION').map((c) => c.id));
  const seen = new Set<string>(foreign);
  const everyone: Asked[] = [];
  for (const t of Object.values(tokens)) {
    if (t.type === TokenType.OBJECT || (t.characterId && seen.has(t.characterId))) continue;
    if (t.characterId) seen.add(t.characterId);
    everyone.push({ id: t.characterId ?? t.id, name: tokenDisplayName(t), ref: { tokenId: t.id }, party: !!t.characterId && theirs.some((c) => c.id === t.characterId) });
  }
  for (const c of theirs) if (!seen.has(c.id)) everyone.push({ id: c.id, name: c.name, ref: { characterId: c.id }, party: true });

  /** A token's entry: a character stands once, whichever of its tokens is meant. */
  const entryOf = (tokenId: string | null | undefined) => (tokenId ? everyone.find((a) => a.id === (tokens[tokenId]?.characterId ?? tokenId)) : undefined);
  const disarmer = entryOf(disarm?.tokenId);

  const [askedIds, setAskedIds] = useState<string[]>(() => (disarmer ? [disarmer.id] : everyone.filter((a) => a.party).slice(0, TARGETS_MAX).map((a) => a.id)));
  const [before, setBefore] = useState<string[] | null>(null);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<Kind>('skill');
  const [skill, setSkill] = useState(disarm ? THIEVES_TOOLS : 'perception');
  // Empty: the skill's own.
  const [withAbility, setWithAbility] = useState<AbilityKey | ''>('');
  const [ability, setAbility] = useState<AbilityKey>('str');
  // Null: as the trap or the door has it.
  const [typedDc, setDc] = useState<string | null>(null);
  const [purposeKey, setPurposeKey] = useState(disarm ? `disarm:${disarm.areaId}` : '');
  const [againstId, setAgainstId] = useState<string | null>(null);
  const [theirCheck, setTheirCheck] = useState<string | null>(null);
  const [setsOff, setSetsOff] = useState(false);
  const [helps, setHelps] = useState(false);
  const [helpedIds, setHelpedIds] = useState<string[]>([]);
  const [showDc, setShowDc] = useState(false);
  const [sight, setSight] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const asked = askedIds.flatMap((id) => everyone.find((a) => a.id === id) ?? []);
  const others = everyone.filter((a) => !askedIds.includes(a.id));
  const found = others.filter((a) => a.name.toLowerCase().includes(search.trim().toLowerCase()));
  const own = FIFTH_EDITION_SKILLS.find((s) => s.key === skill)?.ability ?? 'dex';
  const withOther = kind === 'skill' && otherAbility && withAbility && withAbility !== own;
  // A save is for nothing but itself (the server takes no purpose and no help with one).
  const check: CheckAsk = kind === 'save' ? { kind, ability } : { ...askOf(kind, kind === 'skill' ? skill : ability), ...(withOther && { ability: withAbility }), ...(sight && { sight }) } as CheckAsk;
  const offered = kind === 'save' ? [] : purposesFor(check, { areas, walls, map, hiders: Object.keys(hidden).flatMap((id) => (tokens[id] ? [{ tokenId: id, name: tokenDisplayName(tokens[id]) }] : [])) });
  const option = offered.find((o) => o.key === purposeKey);
  const contest = kind !== 'save' && purposeKey === CONTEST;
  const against = contest ? others.find((a) => a.id === againstId) ?? others.find((a) => a.id === entryOf(selected)?.id) ?? others[0] : undefined;
  const opposed = theirCheck ?? answeredBy(check);
  const disarming = option?.purpose.kind === 'disarm';
  // Nothing to reach: a contest and a search for who hides go by the other side's total.
  const noDc = contest || option?.purpose.kind === 'hidden';
  const known = option?.dc ?? null;
  const dc = noDc ? '' : typedDc ?? (known === null ? '' : String(known));
  const changed = known !== null && typedDc !== null && typedDc.trim() !== String(known);
  const hasDc = dc.trim() !== '';
  const badDc = hasDc && !(/^\d+$/.test(dc.trim()) && Number(dc) >= 1 && Number(dc) <= DC_MAX);
  const canShow = !noDc && (!option || disarming);
  const helped = kind === 'save' || !helps ? [] : asked.length === 1 ? askedIds : helpedIds;
  const problem = disarming && asked.length > 1 ? 'One creature disarms a trap. Take the others off.'
    : contest && !against ? 'There is nobody else to roll against.' : null;
  const pickRoll = (next: () => void) => { next(); setDc(null); setTheirCheck(null); };

  const ask = async () => {
    setBusy(true);
    setError('');
    const purpose: CheckPurpose | undefined = against ? { kind: 'contest', against: against.ref, check: askOf(...(opposed.split(':') as ['skill' | 'ability', string])) }
      : option?.purpose.kind === 'disarm' ? { ...option.purpose, ...(setsOff && { setsOff }) } : option?.purpose;
    // The DM's own DC, or none to go by: the server would take the trap's or the door's.
    const held = purpose && option && !noDc && (changed || known === null || !hasDc) ? purpose : undefined;
    const answer = await socket.requestCheck({
      targets: asked.map((a) => ({ ...a.ref, ...(helped.includes(a.id) && { helped: true as const }) })),
      check,
      ...(hasDc && (!purpose || held) && { dc: Number(dc) }),
      ...(hasDc && canShow && showDc && { showDc }),
      ...(purpose && !held && { purpose }),
    });
    if (answer.ok && held) useTableCards.getState().purposeHeld(answer.request.requestId, held);
    setBusy(false);
    // The request's own card (combat/TableCards.tsx) says who was asked.
    if (answer.ok) { if (answer.warning) showToast(answer.warning, 'warning'); onClose(); }
    else setError(answer.error);
  };

  const purposeHint = contest ? 'The higher total wins. A tie changes nothing.'
    : option?.purpose.kind === 'hidden' ? 'Against the Stealth totals the app keeps. Nobody else sees what is found.'
      : option && !disarming ? 'Whoever finds it is named to you alone, and you show it from the result.'
        : disarming ? 'The result disarms it.' : 'Choose what is looked for or who is against it, and the result offers the next step.';
  const dcHint = known !== null ? (disarming ? 'The DC to disarm it, from the trap.' : option?.purpose.kind === 'secretDoor' ? 'The DC to find it, from the door.' : 'The DC to find it, from the trap.')
    : option ? 'It has no DC of its own. Left empty, you judge the rolls.'
      : kind === 'save' ? 'Left empty, you judge the rolls.' : 'Left empty, you judge the rolls. With one, a group succeeds when at least half of it does.';
  const abilities = ABILITY_KEYS.map((a) => <option key={a} value={a}>{ABILITY_LABELS[a]}</option>);
  return (
    <Modal
      mid
      icon={Dices}
      open
      onClose={onClose}
      title="Ask for a check"
      closeDisabled={busy}
      phoneSheet
      fitContent
      footer={(
        <>
          <Button variant="soft" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="soft-accent" onClick={() => void ask()} loading={busy} disabled={asked.length === 0 || badDc || problem !== null}>Ask</Button>
        </>
      )}
    >
      <ListScroll>
        <BlockStack>
          <Block>
            <BlockHeader tone="sub" as="div" count={asked.length}>Who</BlockHeader>
            <ul aria-label="Who" className="flex flex-wrap justify-center gap-2">
              {asked.map((a) => (
                <TargetChip key={a.id} token={'tokenId' in a.ref ? tokens[a.ref.tokenId] : undefined} characterId={'characterId' in a.ref ? a.ref.characterId : undefined} name={a.name} onRemove={() => setAskedIds((list) => list.filter((id) => id !== a.id))} />
              ))}
              {asked.length < TARGETS_MAX && others.length > 0 && (
                <li>
                  <button type="button" onClick={() => setBefore(askedIds)} aria-haspopup="dialog" className={`${CHIP} pr-4 pl-3`}>
                    <Plus className="size-3.5 text-ink-muted" aria-hidden="true" />
                    <span className={CAP}>Add creature</span>
                  </button>
                </li>
              )}
            </ul>
          </Block>
          <Block>
            <ChoiceSegments label="Roll" value={kind} options={KINDS} onChange={(k) => pickRoll(() => setKind(k))} fit />
          </Block>
          {kind === 'skill' ? (
            <>
              <Field label="Skill">
                {(control) => (
                  <Select {...control} className={SELECT_BOX} value={skill} onChange={(e) => pickRoll(() => { setSkill(e.target.value); setWithAbility(''); })} optionIcon={(value, closed) => nameOption(value === THIEVES_TOOLS ? 'tool' : 'skill')(value, closed)}>
                    {FIFTH_EDITION_SKILLS.map((s) => <option key={s.key} value={s.key} data-hint={s.ability.toUpperCase()}>{s.label}</option>)}
                    <option value={THIEVES_TOOLS} data-hint="DEX">{THIEVES_TOOLS}</option>
                  </Select>
                )}
              </Field>
              {otherAbility && (
                <Field label="With">
                  {(control) => (
                    <Select {...control} className={SELECT_BOX} value={withAbility || own} onChange={(e) => setWithAbility(e.target.value as AbilityKey)} optionIcon={nameOption('ability')}>{abilities}</Select>
                  )}
                </Field>
              )}
            </>
          ) : (
            <Field label="Ability">
              {(control) => <Select {...control} className={SELECT_BOX} value={ability} onChange={(e) => pickRoll(() => setAbility(e.target.value as AbilityKey))} optionIcon={nameOption('ability')}>{abilities}</Select>}
            </Field>
          )}
          {kind !== 'save' && (
            <Field label="What it is for" hint={purposeHint} error={problem}>
              {(control) => (
                <Select {...control} className={SELECT_BOX} value={contest ? CONTEST : option?.key ?? ''} onChange={(e) => { setPurposeKey(e.target.value); setDc(null); }}>
                  <option value="">Just the roll</option>
                  {GROUPS.map((group) => {
                    const own = offered.filter((o) => o.group === group);
                    return own.length > 0 && <optgroup key={group} label={group}>{own.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</optgroup>;
                  })}
                  <optgroup label="Contest"><option value={CONTEST}>Against another creature</option></optgroup>
                </Select>
              )}
            </Field>
          )}
          {against && (
            <>
              <Field label="Against">
                {(control) => (
                  <Select {...control} className={SELECT_BOX} value={against.id} onChange={(e) => setAgainstId(e.target.value)}>
                    {others.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </Select>
                )}
              </Field>
              <Field label="Their check">
                {(control) => (
                  <Select {...control} className={SELECT_BOX} value={opposed} onChange={(e) => setTheirCheck(e.target.value)} optionIcon={(value, closed) => nameOption(value.startsWith('ability') ? 'ability' : 'skill')(value.split(':')[1], closed)}>
                    <optgroup label="Skills">{FIFTH_EDITION_SKILLS.map((s) => <option key={s.key} value={`skill:${s.key}`} data-hint={s.ability.toUpperCase()}>{s.label}</option>)}</optgroup>
                    <optgroup label="Abilities">{ABILITY_KEYS.map((a) => <option key={a} value={`ability:${a}`}>{ABILITY_LABELS[a]}</option>)}</optgroup>
                  </Select>
                )}
              </Field>
            </>
          )}
          {!noDc && (
            <Field label="DC" icon={kind === 'save' ? <ShieldCheck /> : <ElementIcon name="dc" />} error={badDc ? `A whole number from 1 to ${DC_MAX}.` : null} hint={dcHint}>
              {(control) => (
                <div className="relative">
                  <Input {...control} inputMode="numeric" className={`${NUMBER_BOX} w-full`} value={dc} maxLength={2} onChange={(e) => setDc(e.target.value)} />
                  {changed && <IconButton ghost size="hit" icon={RotateCcw} label={`Back to ${known}`} title={`Back to ${known}.`} className="absolute inset-y-0 right-0" onClick={() => setDc(null)} />}
                </div>
              )}
            </Field>
          )}
          {/* No 44 px floor on the rows (the switch brings its own hit area): 12 px of ink on both sides of each hairline. */}
          <div className="flex flex-col gap-3 empty:hidden [&>*+*]:border-t [&>*+*]:border-hairline [&>*+*]:pt-3! [&>.row]:min-h-0! [&>div>.row]:min-h-0!">
            {disarming && <EditorSwitch label="Failure sets it off" hint="A missed check springs the trap." checked={setsOff} onChange={setSetsOff} />}
            {kind !== 'save' && asked.length > 0 && (
              <div>
                <EditorSwitch label="Somebody helps" hint={asked.length > 1 && helps ? 'Whoever is helped rolls two d20, the higher counts. Choose who.' : 'Whoever is helped rolls two d20, the higher counts.'} checked={helps} onChange={setHelps} />
                {helps && asked.length > 1 && (
                  <ul aria-label="Who is helped" className="mt-3 border-t border-hairline">
                    {asked.map((a) => {
                      const token = 'tokenId' in a.ref ? tokens[a.ref.tokenId] : undefined;
                      return (
                        <Row as="li" key={a.id} title={a.name}
                          lead={<TokenSymbolAvatar token={token} name={a.name} characterId={'characterId' in a.ref ? a.ref.characterId : undefined} type={token?.type ?? TokenType.PLAYER} disposition={token?.disposition ?? null} className="size-10" />}
                          trailing={<OnOff label={`${a.name} is helped`} checked={helpedIds.includes(a.id)} onChange={(on) => setHelpedIds((list) => (on ? [...list, a.id] : list.filter((id) => id !== a.id)))} />} />
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
            {kind !== 'save' && <EditorSwitch label="Needs sight" hint="A blinded creature fails it." checked={sight} onChange={setSight} />}
            {canShow && <EditorSwitch label="Show the DC" hint={hasDc ? 'The players asked see it, and whether they made it.' : 'Needs a DC.'} checked={hasDc && showDc} disabled={!hasDc} onChange={setShowDc} />}
          </div>
        </BlockStack>
      </ListScroll>
      {error && <p role="alert" className={cn(OVER_FOOTER, 'shrink-0 pt-3 text-sm text-danger-ink')}>{error}</p>}

      {before && (
        <PickerDialog
          title="Add creatures"
          icon={CircleUserRound}
          what="creatures"
          search={search}
          onSearch={setSearch}
          filters={null}
          query={DONE_QUERY}
          total={others.length}
          rows={found.map((a) => ({ id: a.id, name: a.name, group: a.party ? 'Party' : 'Creatures' }))
            .sort((a, b) => b.group.localeCompare(a.group) || a.name.localeCompare(b.name))}
          onPick={(id) => {
            const name = everyone.find((a) => a.id === id)?.name ?? '';
            if (askedIds.includes(id)) return { refused: `${name} is asked already.` };
            if (askedIds.length >= TARGETS_MAX) return { refused: `At most ${TARGETS_MAX} creatures are asked at once.` };
            setAskedIds((list) => [...list, id]);
            return `Added ${name}.`;
          }}
          onClose={() => { setAskedIds(before); setBefore(null); setSearch(''); }}
          onDone={() => { setBefore(null); setSearch(''); }}
        />
      )}
    </Modal>
  );
}
