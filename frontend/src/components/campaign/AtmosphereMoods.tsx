// Added for Mistwarden on 2026-12-05.
// ============================================
// The Atmosphere panel's moods and weather (GM only). A mood is one tap for
// the map's tint, the weather and a playlist: the tap goes to the server as
// atmosphere.control { action: 'mood' }, and every page takes the result
// from the now-playing state (stores/atmosphereStore) and the weather event.
// The weather row sets the weather on its own (atmosphere.effect.set).
// ============================================

import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { useCallback, useEffect, useState } from 'react';
import { Ban, Cloud, CloudFog, CloudRain, Leaf, Music, Pencil, Plus, Snowflake, Sparkles, Trash2, Wind, type LucideIcon } from 'lucide-react';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { api } from '@/services/api';
import { cn } from '@/utils/cn';
import { Button, Field, Input, Modal, Select } from '@/components/ui';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import type { AtmosphereEffect, AtmosphereMood, AtmospherePlaylist } from '@/types';
import { Row, RowGroup } from '@/components/ui/Row';
import { RingSymbol } from '@/components/common/ChangeList';
import { useRowMenu } from './panelList';
import ScenesMenu from './ScenesMenu';

// ============================================
// Weather
// ============================================

export const WEATHER: ReadonlyArray<{ id: AtmosphereEffect | null; label: string; icon: LucideIcon; description: string }> = [
  { id: 'rain', label: 'Rain', icon: CloudRain, description: 'Falling rain drops' },
  { id: 'mist', label: 'Mist', icon: CloudFog, description: 'Drifting fog banks' },
  { id: 'leaves', label: 'Leaves', icon: Leaf, description: 'Falling autumn leaves' },
  { id: 'sparkles', label: 'Sparkles', icon: Sparkles, description: 'Twinkling magic sparks' },
  { id: 'snow', label: 'Snow', icon: Snowflake, description: 'Gentle snowfall' },
  { id: 'wind', label: 'Wind', icon: Wind, description: 'Sweeping gusts of wind' },
  { id: null, label: 'None', icon: Ban, description: 'No weather' },
];

const weatherOf = (id: string | null) => WEATHER.find((w) => w.id === id) ?? null;

const WEATHER_OPTIONS = [
  <option key="none" value="">None</option>,
  ...WEATHER.filter((w) => w.id).map((w) => <option key={w.id} value={w.id!}>{w.label}</option>),
];

/** The weather on its own, as a row with its choice at the end. */
export function WeatherRow({ value, onChange }: { value: string | null; onChange: (id: AtmosphereEffect | null) => void }) {
  const Icon = weatherOf(value)?.icon ?? Ban;
  return (
    <Row
      lead={<RingSymbol><Icon /></RingSymbol>}
      title="Over the map"
      trailing={(
        <Select aria-label="Weather" value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as AtmosphereEffect | null)}>
          {WEATHER_OPTIONS}
        </Select>
      )}
    />
  );
}

// ============================================
// Moods
// ============================================

/** The campaign's moods; the server adds the starters the first time. */
export function useMoods(campaignId: string | undefined) {
  const [moods, setMoods] = useState<AtmosphereMood[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    if (!campaignId) return;
    api.listMoods(campaignId)
      .then(({ moods: list }) => { setMoods(list); setError(null); })
      .catch(() => setError('Could not load the moods.'));
  }, [campaignId]);
  useEffect(reload, [reload]);
  return { moods, error, reload };
}

/** A tile's face: the mood's tint, darkening down and to the right; dark in every theme, so its text is a fixed light colour. */
const tileBackground = (hue: string) => `linear-gradient(160deg, ${hue}, #131312 130%)`;

export function MoodGrid({ campaignId, moods, error, reload }: {
  campaignId: string;
  moods: AtmosphereMood[] | null;
  error: string | null;
  reload: () => void;
}) {
  const { socket } = useWebSocket();
  const activeId = useAtmosphereStore((s) => s.nowPlaying?.mood?.id ?? null);
  const [dialog, setDialog] = useState<AtmosphereMood | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AtmosphereMood | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const { menu, setMenu, handlers } = useRowMenu(true);
  const opened = moods?.find((m) => m.id === menu?.key);

  // A tap puts the mood in force; on the one in force it ends its tint (the weather and music stay).
  const tap = (mood: AtmosphereMood) => socket?.emitAtmosphereControl({ action: 'mood', moodId: mood.id === activeId ? null : mood.id });

  const remove = async () => {
    if (!deleting) return;
    setRemoveError(null);
    try {
      await api.deleteMood(campaignId, deleting.id);
      reload();
    } catch (e) {
      setRemoveError((e as { response?: { data?: { message?: string } } }).response?.data?.message ?? 'Could not delete the mood.');
    }
    setDeleting(null);
  };

  return (
    <RowGroup title="Moods" className="[&_.group-note]:text-center" note={moods === null && !error ? 'Loading moods.' : 'A mood sets tint, weather and music in one tap.'}>
      {moods && (
        <div className="grid grid-cols-3 gap-u8" {...handlers}>
          {moods.map((mood) => {
            const on = mood.id === activeId;
            const Weather = mood.effect ? weatherOf(mood.effect)?.icon : undefined;
            return (
              <button
                key={mood.id}
                type="button"
                data-menu={mood.id}
                aria-pressed={on}
                aria-label={mood.name}
                title="Right-click for more."
                onClick={() => tap(mood)}
                className={cn(
                  'relative h-21 min-w-0 select-none rounded-xl border text-left text-[#f3efe8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                  on ? 'border-brand' : 'border-transparent',
                )}
                style={{ backgroundImage: tileBackground(mood.hue) }}
              >
                {on && <span className="absolute left-1.5 top-1.5 flex h-[18px] items-center rounded-full bg-brand px-1.5 text-xs font-bold text-brand-text"><span className="[text-box:trim-both_cap_alphabetic]">Active</span></span>}
                <span className="absolute right-1.5 top-u8 flex gap-u4" aria-hidden="true">
                  {Weather && <Weather className="size-3.5" />}
                  {mood.playlistId && <Music className="size-3.5" />}
                </span>
                <span className="absolute inset-x-u8 bottom-u12 break-words text-sm font-semibold leading-4 [text-box:trim-both_cap_alphabetic] [text-shadow:0_1px_2px_rgb(0_0_0/0.55)]">{mood.name}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setDialog('new')}
            className="flex h-21 min-w-0 flex-col items-center justify-center gap-u12 rounded-xl border-[1.5px] border-dashed border-ink/22 text-sm text-ink-secondary hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <Plus className="size-[18px]" aria-hidden="true" />
            <span className="[text-box:trim-both_cap_alphabetic]">New mood</span>
          </button>
        </div>
      )}
      {(error || removeError) && <p role="alert" className="mt-u8 text-sm text-danger-ink">{error ?? removeError}</p>}

      {menu && opened && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`} label={`More for ${opened.name}`} sheetTitle={opened.name} asPanel opened={menu} align={menu.align} onClose={() => setMenu(null)}
          items={[
            { kind: 'command', id: 'edit', label: 'Edit mood', icon: Pencil, run: () => setDialog(opened) },
            { kind: 'command', id: 'delete', label: 'Delete mood', icon: Trash2, tone: 'danger', run: () => setDeleting(opened) },
          ]}
        />
      )}
      {dialog && (
        <MoodDialog
          campaignId={campaignId}
          mood={dialog === 'new' ? null : dialog}
          onClose={() => setDialog(null)}
          onSaved={() => { setDialog(null); reload(); }}
        />
      )}
      <ConfirmDialog
        isOpen={deleting !== null}
        title="Delete mood"
        icon={Trash2}
        message={`Delete “${deleting?.name ?? ''}”? Its playlist stays. If it is in force, its tint ends.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />
    </RowGroup>
  );
}

const HEX = /^#[0-9a-fA-F]{6}$/;

function MoodDialog({ campaignId, mood, onClose, onSaved }: {
  campaignId: string;
  mood: AtmosphereMood | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(mood?.name ?? '');
  const [hue, setHue] = useState(mood?.hue ?? '#3b2a5e');
  const [effect, setEffect] = useState<AtmosphereEffect | null>(mood?.effect ?? null);
  const [playlistId, setPlaylistId] = useState(mood?.playlistId ?? '');
  const [playlists, setPlaylists] = useState<AtmospherePlaylist[] | null>(null);
  const [own, setOwn] = useState<AtmospherePlaylist[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // The campaign's, and the GM's own, which play in every campaign they run (Mistwarden).
    Promise.all([api.listPlaylists(campaignId), api.listOwnPlaylists()])
      .then(([here, mine]) => { setPlaylists(here.playlists); setOwn(mine.playlists); })
      .catch(() => setError('Could not load the playlists.'));
  }, [campaignId]);
  // One that is neither: another GM's own, kept as it is unless changed.
  const othersPlaylist = !!playlists && !!mood?.playlistId && ![...playlists, ...own].some((p) => p.id === mood.playlistId);

  const failed = (e: unknown, fallback: string) => {
    setError((e as { response?: { data?: { message?: string } } }).response?.data?.message ?? fallback);
    setSaving(false);
  };

  const save = async () => {
    if (!name.trim()) { setError('Give the mood a name.'); return; }
    if (!HEX.test(hue)) { setError('The tint must be a colour as #RRGGBB.'); return; }
    setSaving(true);
    setError(null);
    const body = { name: name.trim(), hue, effect, playlistId: playlistId || null };
    try {
      if (mood) await api.updateMood(campaignId, mood.id, body);
      else await api.createMood(campaignId, body);
      onSaved();
    } catch (e) {
      failed(e, 'Could not save the mood.');
    }
  };

  return (
      <Modal mid
        open
        onClose={onClose}
        title={mood ? 'Edit mood' : 'New mood'}
        icon={Cloud}
        closeDisabled={saving}
        footer={<>
          <Button variant="soft" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="soft-accent" onClick={save} loading={saving} disabled={!mood && !name.trim()}>{mood ? 'Save' : 'Create'}</Button>
        </>}
      >
        <div className="flex flex-col gap-u24">
          <Field label="Name" required>
            {(props) => <Input {...props} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Name of the mood" />}
          </Field>
          <Field label="Tint" hint="Laid over the map for everyone while the mood is in force.">
            {(props) => (
              <div className="flex items-center gap-u12">
                <input
                  type="color"
                  value={HEX.test(hue) ? hue : '#000000'}
                  onChange={(e) => setHue(e.target.value)}
                  aria-label="Pick the tint"
                  className="h-11 w-14 shrink-0 cursor-pointer rounded-lg border border-ink/15 bg-transparent"
                />
                <Input {...props} value={hue} maxLength={7} onChange={(e) => setHue(e.target.value)} className="font-mono" />
              </div>
            )}
          </Field>
          <Field label="Weather">
            {(props) => (
              <Select {...props} className={SELECT_BOX} value={effect ?? ''} onChange={(e) => setEffect((e.target.value || null) as AtmosphereEffect | null)}>
                {WEATHER_OPTIONS}
              </Select>
            )}
          </Field>
          <Field label="Playlist" hint={playlists?.length === 0 && own.length === 0 ? 'Make a playlist under Music first.' : 'Starts from its first track. One already playing goes on.'}>
            {(props) => (
              <Select {...props} className={SELECT_BOX} value={playlistId} onChange={(e) => setPlaylistId(e.target.value)} disabled={!playlists}>
                <option value="">None: the music stays as it is</option>
                {othersPlaylist && <option value={mood!.playlistId!}>Another DM&apos;s own (plays only for them)</option>}
                {own.length === 0
                  ? playlists?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)
                  : (
                    <>
                      <optgroup label="This campaign">{playlists?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
                      <optgroup label="Yours, in every campaign">{own.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
                    </>
                  )}
              </Select>
            )}
          </Field>
          {error && <p className="text-sm text-danger-ink" role="alert">{error}</p>}
        </div>
      </Modal>
  );
}
