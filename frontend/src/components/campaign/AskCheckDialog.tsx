// Added for Mistwarden on 2026-12-26.
/**
 * The DM asks for a check (`check.request`): up to 20 creatures for a skill check, an ability check or a saving throw. Of more
 * than one creature with a DC the server works out the group check. Their players are asked one by one, and learn the DC and
 * how it went only where it is shown. How the request goes on comes as `check.state`.
 */

import { useState } from 'react';
import { CircleUserRound, Dices, Plus, ShieldCheck } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { CampaignRole, TokenType } from '@/types';
import type { CreatureRef } from '@/types/effects';
import type { CheckRequest } from '@/types/tableCards';
import { Block, BlockHeader, BlockStack } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import Field from '@/components/ui/Field';
import { Input, Select } from '@/components/ui/Input';
import Modal, { OVER_FOOTER } from '@/components/ui/Modal';
import { ListScroll } from '@/components/common/ChangeList';
import { CAP } from '@/components/ui/SettingsBlocks';
import { PickerDialog } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { cn } from '@/utils/cn';
import { tableRulesOf } from '@/utils/rules/tableRules';
import { ABILITY_KEYS, ABILITY_LABELS, FIFTH_EDITION_SKILLS, type AbilityKey } from '@/utils/rules/fifthEdition';
import { CHIP, TargetChip } from './EffectTargets';
import { EditorSwitch } from './EditorWindow';
import { NUMBER_BOX, SELECT_BOX } from './npcEditor/shared';
import { nameOption } from '@/components/ui/nameSymbol';

/** The server's limits (validators/rollRequests.ts, effects.ts). */
const TARGETS_MAX = 20;
const DC_MAX = 99;
const DONE_QUERY = { isLoading: false, isError: false, error: null };

type Kind = Exclude<CheckRequest['check']['kind'], 'tool'>;
const KINDS: ReadonlyArray<readonly [Kind, string]> = [['skill', 'Skill'], ['ability', 'Ability'], ['save', 'Saving throw']];

/** Somebody who can be asked: a token on the map in view, or a player's character without one there. */
interface Asked { id: string; name: string; ref: CreatureRef; party: boolean }

export default function AskCheckDialog({ onClose }: { onClose: () => void }) {
  const { campaign } = useCampaign();
  const { socket } = useWebSocket();
  const tokens = useGameStore((s) => s.tokens);
  const otherAbility = tableRulesOf(campaign?.rules).skillOtherAbility;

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

  const [askedIds, setAskedIds] = useState<string[]>(() => everyone.filter((a) => a.party).slice(0, TARGETS_MAX).map((a) => a.id));
  const [before, setBefore] = useState<string[] | null>(null);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<Kind>('skill');
  const [skill, setSkill] = useState('perception');
  // Empty: the skill's own.
  const [withAbility, setWithAbility] = useState<AbilityKey | ''>('');
  const [ability, setAbility] = useState<AbilityKey>('str');
  const [dc, setDc] = useState('');
  const [showDc, setShowDc] = useState(false);
  const [sight, setSight] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const asked = askedIds.flatMap((id) => everyone.find((a) => a.id === id) ?? []);
  const others = everyone.filter((a) => !askedIds.includes(a.id));
  const found = others.filter((a) => a.name.toLowerCase().includes(search.trim().toLowerCase()));
  const hasDc = dc.trim() !== '';
  const badDc = hasDc && !(/^\d+$/.test(dc.trim()) && Number(dc) >= 1 && Number(dc) <= DC_MAX);
  const own = FIFTH_EDITION_SKILLS.find((s) => s.key === skill)!.ability;

  const ask = async () => {
    setBusy(true);
    setError('');
    const answer = await socket.requestCheck({
      targets: asked.map((a) => a.ref),
      check: kind === 'save' ? { kind, ability } : { ...(kind === 'skill' ? { kind, skill, ...(otherAbility && withAbility && withAbility !== own && { ability: withAbility }) } : { kind, ability }), ...(sight && { sight }) },
      ...(hasDc && { dc: Number(dc) }),
      ...(hasDc && showDc && { showDc }),
    });
    setBusy(false);
    // The request's own card (combat/TableCards.tsx) says who was asked.
    if (answer.ok) onClose();
    else setError(answer.error);
  };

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
          <Button variant="soft-accent" onClick={() => void ask()} loading={busy} disabled={asked.length === 0 || badDc}>Ask</Button>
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
            <ChoiceSegments label="Roll" value={kind} options={KINDS} onChange={setKind} fit />
          </Block>
          {kind === 'skill' ? (
            <>
              <Field label="Skill">
                {(control) => (
                  <Select {...control} className={SELECT_BOX} value={skill} onChange={(e) => { setSkill(e.target.value); setWithAbility(''); }} optionIcon={nameOption('skill')}>
                    {FIFTH_EDITION_SKILLS.map((s) => <option key={s.key} value={s.key} data-hint={s.ability.toUpperCase()}>{s.label}</option>)}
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
              {(control) => <Select {...control} className={SELECT_BOX} value={ability} onChange={(e) => setAbility(e.target.value as AbilityKey)} optionIcon={nameOption('ability')}>{abilities}</Select>}
            </Field>
          )}
          <Field label="DC" icon={<ShieldCheck />} error={badDc ? `A whole number from 1 to ${DC_MAX}.` : null}
            hint={kind === 'save' ? 'Left empty, you judge the rolls.' : 'Left empty, you judge the rolls. With one, a group succeeds when at least half of it does.'}>
            {(control) => <Input {...control} inputMode="numeric" className={`${NUMBER_BOX} w-full`} value={dc} maxLength={2} onChange={(e) => setDc(e.target.value)} />}
          </Field>
          {kind !== 'save' && <EditorSwitch label="Needs sight" hint="A blinded creature fails it." checked={sight} onChange={setSight} />}
          <EditorSwitch label="Show the DC" hint={hasDc ? 'The players asked see it, and whether they made it.' : 'Needs a DC.'} checked={hasDc && showDc} disabled={!hasDc} onChange={setShowDc} />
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
