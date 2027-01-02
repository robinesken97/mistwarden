// Added for Mistwarden on 2026-12-25.
// A scene's conditions (rain, a hot day) in Edit scene: the rows, and the small
// window for one. Each change is saved at once, onto the list as it is stored.
import { nameOption } from '@/components/ui/nameSymbol';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { CloudSun, Hourglass, Pencil, Plus, Trash2 } from 'lucide-react';
import mapService from '@/services/map.service';
import socketClient from '@/services/socket';
import Modal from '@/components/ui/Modal';
import { Button, Input, Select } from '@/components/ui';
import { Row, RowGroup } from '@/components/ui/Row';
import DcPart from '@/components/ui/DcPart';
import { Block, BlockRow, BlockRows, BlockStack, Hint } from '@/components/ui/Block';
import { FIELD, FieldLabel, OnOff } from '@/components/ui/SettingsBlocks';
import { NUMBER_BOX, SELECT_BOX } from './npcEditor/shared';
import ScenesMenu from './ScenesMenu';
import { useRowMenu } from './panelList';
import { EndMore } from '@/components/common/rowParts';
import { ABILITY_KEYS } from '@/utils/rules/fifthEdition';
import { randomId } from '@/utils/uuid';
import { cn } from '@/utils/cn';
import type { CampaignMap } from '@/types';
import { useUnsaved } from '@/components/common/useUnsaved';

export type SceneCondition = NonNullable<CampaignMap['sceneConditions']>[number];
type Effect = SceneCondition['effects'][number];
type Ability = (typeof ABILITY_KEYS)[number];

/** As the server's validator (validators/maps.ts). */
const MAX = 5;
const EFFECTS: Array<[Effect, string, string]> = [
  ['rangedDisadvantage', 'Ranged attacks have disadvantage', 'Ranged disadvantage'],
  ['sightPerceptionDisadvantage', 'Perception by sight has disadvantage', 'Sight disadvantage'],
  ['hearingPerceptionDisadvantage', 'Perception by hearing has disadvantage', 'Hearing disadvantage'],
  ['hotWeather', 'Hot weather on a travel day', 'Hot weather'],
  ['strongWind', 'Strong wind: ranged attacks and hearing have disadvantage', 'Strong wind'],
  ['extremeHeat', 'Extreme heat: a save every hour, for those without water', 'Extreme heat'],
  ['extremeCold', 'Extreme cold: a save every hour', 'Extreme cold'],
  ['highAltitude', 'High altitude: travel hours count double for a forced march', 'High altitude'],
];
const FIELDS = ['label', 'shown', 'effects', 'save'] as const;

/** A field's value, whatever order the database gives its keys and effects in. */
const valueOf = (c: SceneCondition, key: (typeof FIELDS)[number]) =>
  JSON.stringify(key === 'effects' ? [...c.effects].sort() : key === 'save' ? c.save && [c.save.ability, c.save.dc, c.save.everyMinutes] : c[key]);

/** The stored entry with only what was changed here (from `before` to `after`): what another DM changed stays. */
export function changedOnto(latest: SceneCondition, before: SceneCondition, after: SceneCondition): SceneCondition {
  const changed = FIELDS.filter((k) => valueOf(before, k) !== valueOf(after, k)).map((k) => [k, after[k]]);
  return { ...latest, ...Object.fromEntries(changed) };
}

/** A row's second line: who sees it, then what it does. */
const factsOf = (c: SceneCondition): ReactNode[] => [
  c.shown === false ? 'DM only' : 'Players see it',
  ...EFFECTS.filter(([e]) => c.effects.includes(e)).map(([, , short]) => short),
  ...(c.save ? [<>{c.save.ability.toUpperCase()} save <DcPart save said dc={c.save.dc} /><span className="ml-1">every {c.save.everyMinutes} min</span></>] : []),
];

const messageOf = (err: unknown) =>
  (err as { response?: { data?: { message?: string } } }).response?.data?.message || (err instanceof Error ? err.message : 'Could not save the condition.');

export default function SceneConditions({ campaignId, map }: { campaignId: string; map: Pick<CampaignMap, 'id' | 'name' | 'sceneConditions'> }) {
  const [list, setList] = useState<SceneCondition[]>(map.sceneConditions ?? []);
  const [editing, setEditing] = useState<SceneCondition | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu();
  const target = menu ? list.find((c) => c.id === menu.key) : undefined;

  useEffect(() => {
    let live = true;
    let heard = false;
    const onScene = (e: { mapId: string; sceneConditions: SceneCondition[] | null }) => {
      if (e.mapId !== map.id) return;
      heard = true;
      setList(e.sceneConditions ?? []);
    };
    socketClient.on('map:scene:updated', onScene);
    // The list the panel holds may be old: read it once.
    mapService.getMap(campaignId, map.id).then((m) => { if (live && !heard) setList(m.sceneConditions ?? []); }).catch(() => {});
    return () => { live = false; socketClient.off('map:scene:updated', onScene); };
  }, [campaignId, map.id]);

  /** The change made to the list as it is stored now, so another DM's changes stay. */
  const write = async (change: (stored: SceneCondition[]) => SceneCondition[]) => {
    const next = change((await mapService.getMap(campaignId, map.id)).sceneConditions ?? []);
    const saved = await mapService.updateMap(campaignId, map.id, { sceneConditions: next });
    setList(saved.sceneConditions ?? next);
  };

  const save = async (draft: SceneCondition) => {
    await write((stored) => {
      if (editing === 'new' || !editing) return [...stored, draft];
      if (!stored.some((c) => c.id === draft.id)) throw new Error('Another DM removed this condition.');
      return stored.map((c) => (c.id === draft.id ? changedOnto(c, editing, draft) : c));
    });
    setEditing(null);
  };

  const remove = (id: string) => {
    setError(null);
    write((stored) => stored.filter((c) => c.id !== id)).catch((err) => setError(messageOf(err)));
  };

  return (
    <RowGroup title="Conditions" note={list.length === 0 ? 'What the weather or the place does to rolls.' : undefined}>
      <div {...handlers}>
        {list.map((c) => (
          <Row
            key={c.id}
            data-menu={c.id}
            title={c.label}
            line={<span className="library-row-parts text-sm">{factsOf(c).map((f, i) => <span key={i}>{f}</span>)}</span>}
            trailing={<EndMore name={c.label} menuKey={c.id} open={menu?.key === c.id} onPress={toggleMenu} />}
          />
        ))}
      </div>
      {error && <Hint role="alert" className="text-danger-ink">{error}</Hint>}
      {list.length < MAX && (
        <Button type="button" variant="soft" className="mt-3 w-full" onClick={() => { setError(null); setEditing('new'); }}>
          <Plus className="size-4" aria-hidden="true" />
          Add condition
        </Button>
      )}
      {menu && target && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
          label={`More for ${target.label}`}
          sheetTitle={target.label}
          asPanel
          items={[
            { kind: 'command', id: 'edit', label: 'Edit', icon: Pencil, run: () => setEditing(target) },
            { kind: 'command', id: 'remove', label: 'Remove', icon: Trash2, tone: 'danger', run: () => remove(target.id) },
          ]}
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
        />
      )}
      {editing && <ConditionDialog initial={editing === 'new' ? null : editing} sceneName={map.name} onClose={() => setEditing(null)} onSave={save} />}
    </RowGroup>
  );
}

/** The window for one condition. It keeps its own draft: what arrives meanwhile does not replace a field being typed. */
function ConditionDialog({ initial, sceneName, onClose, onSave }: { initial: SceneCondition | null; sceneName: string; onClose: () => void; onSave: (draft: SceneCondition) => Promise<void> }) {
  const nameId = useId();
  const [label, setLabel] = useState(initial?.label ?? '');
  const [shown, setShown] = useState(initial?.shown !== false);
  const [effects, setEffects] = useState<Effect[]>(initial?.effects ?? []);
  const [asks, setAsks] = useState(!!initial?.save);
  const [ability, setAbility] = useState<Ability>(initial?.save?.ability ?? 'con');
  const [dc, setDc] = useState(String(initial?.save?.dc ?? 10));
  const [every, setEvery] = useState(String(initial?.save?.everyMinutes ?? 60));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const whole = (text: string, max: number) => /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= max;
  const ready = label.trim() !== '' && (!asks || (whole(dc, 30) && whole(every, 1440)));

  // Everything set here, as it was opened: compared whole.
  const values = JSON.stringify([label, shown, effects, asks, ability, dc, every]);
  const [opened] = useState(values);
  const unsaved = useUnsaved(values !== opened, onClose, { busy });

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave({
        id: initial?.id ?? randomId(),
        label: label.trim(),
        shown,
        effects: EFFECTS.map(([e]) => e).filter((e) => effects.includes(e)),
        save: asks ? { ability, dc: Number(dc), everyMinutes: Number(every) } : undefined,
      });
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };

  const footer = (
    <>
      <Button type="button" variant="soft" onClick={unsaved.close} disabled={busy}>Cancel</Button>
      <Button type="button" variant="soft-accent" onClick={submit} disabled={!ready || busy}>Save</Button>
    </>
  );

  return (
    <Modal mid open onClose={unsaved.close} title={initial ? 'Edit condition' : 'Add condition'} subtitle={sceneName} icon={CloudSun} layer="overlay" closeDisabled={busy} fitContent panelClassName="p-u16 border-float-edge bg-surface sm:max-w-md" footer={footer}>
      {unsaved.dialog}
      <BlockStack className="min-h-0 overflow-y-auto overscroll-contain">
        <Block>
          <FieldLabel htmlFor={nameId}>Name</FieldLabel>
          <Input id={nameId} value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} className={FIELD} />
        </Block>
        <BlockRows>
          <BlockRow label="Shown to players" hint="Off, only the DM sees it and no public roll counts it.">
            <OnOff label="Shown to players" checked={shown} onChange={setShown} />
          </BlockRow>
          {EFFECTS.map(([effect, text]) => (
            <BlockRow key={effect} label={text}>
              <OnOff label={text} checked={effects.includes(effect)} onChange={(on) => setEffects((now) => (on ? [...now, effect] : now.filter((e) => e !== effect)))} />
            </BlockRow>
          ))}
          <BlockRow label="Asks for a save" hint="Counted as time passes outside a fight. You are told when one is due.">
            <OnOff label="Asks for a save" checked={asks} onChange={setAsks} />
          </BlockRow>
        </BlockRows>
        {asks && (
          <div className="field-row grid grid-cols-3 gap-u12">
            <Block>
              <FieldLabel as="div">Ability</FieldLabel>
              <Select aria-label="Ability" optionIcon={nameOption('ability')} className={SELECT_BOX} value={ability} onChange={(e) => setAbility(e.target.value as Ability)}>
                {ABILITY_KEYS.map((key) => <option key={key} value={key}>{key.toUpperCase()}</option>)}
              </Select>
            </Block>
            <Block>
              <FieldLabel htmlFor={`${nameId}-dc`}>DC</FieldLabel>
              <input id={`${nameId}-dc`} type="number" min={1} max={30} value={dc} onChange={(e) => setDc(e.target.value)} className={cn(NUMBER_BOX, 'w-full')} />
            </Block>
            <Block>
              <FieldLabel htmlFor={`${nameId}-every`} icon={<Hourglass />}>Minutes</FieldLabel>
              <input id={`${nameId}-every`} type="number" min={1} max={1440} value={every} onChange={(e) => setEvery(e.target.value)} className={cn(NUMBER_BOX, 'w-full')} />
            </Block>
          </div>
        )}
        {error && <Hint role="alert" className="text-danger-ink">{error}</Hint>}
      </BlockStack>
    </Modal>
  );
}
