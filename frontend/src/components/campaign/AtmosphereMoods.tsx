// Added for Mistwarden on 2026-12-05.
// ============================================
// The top bar's moods (GM only, in TimeOfDayMenu's card). A mood is one tap for
// the map's tint, the weather and a playlist: the tap goes to the server as
// atmosphere.control { action: 'mood' }, and every page takes the result
// from the now-playing state (stores/atmosphereStore) and the scene's weather
// (stores/weatherStore). The weather on its own: AtmosphereWeather.tsx.
// ============================================

import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { useCallback, useEffect, useState } from 'react';
import { Cloud, CloudFog, CloudLightning, CloudRain, Flame, Leaf, Pencil, Plus, Snowflake, Sparkles, Trash2, Wind, type LucideIcon } from 'lucide-react';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { api } from '@/services/api';
import { cn } from '@/utils/cn';
import { Button, Field, Input, Modal, Select } from '@/components/ui';
import { centred } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import type { AtmosphereMood, AtmospherePlaylist } from '@/types';
import { WEATHER_KINDS, WEATHER_LABELS, type WeatherKind } from '@/utils/weather';
import { RowGroup } from '@/components/ui/Row';
import { CAP, CHOSEN, useRowMenu } from './panelList';
import ScenesMenu from './ScenesMenu';
import { useUnsaved } from '@/components/common/useUnsaved';

/** A weather's symbol, in a mood, in the weather's tiles and in the top bar. */
export const WEATHER_ICONS: Record<WeatherKind, LucideIcon> = { rain: centred(CloudRain, 0.5), storm: CloudLightning, snow: Snowflake, mist: CloudFog, sand: Wind, ash: centred(Flame, 0.5), leaves: centred(Leaf, -0.5), sparkles: Sparkles };

/** The weather's choices, None first. */
export const WEATHER_OPTIONS = [
  <option key="none" value="">None</option>,
  ...WEATHER_KINDS.map((kind) => <option key={kind} value={kind}>{WEATHER_LABELS[kind]}</option>),
];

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

/** A mood's tile: a button's fill, the one in force filled as the chosen time of day beside it. A long name takes a second line, and every tile grows with it. 4 px apart, so they stand on the columns of the weather's tiles. */
const TILE = 'flex min-h-11 min-w-0 select-none items-center gap-1.5 rounded-[10px] border px-u8 py-[.4375rem] text-left text-sm leading-5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';
const TILE_OFF = 'font-medium text-ink-secondary hover:text-ink';

/** A mood's disc: its tint, darkening down and to the right; dark in every theme, so the symbol on it is a fixed light colour. */
const discBackground = (hue: string) => `linear-gradient(160deg, ${hue}, #131312 130%)`;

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
    <RowGroup title="Moods" className="@container [&_.group-note]:text-center" note={moods === null && !error && 'Loading moods.'}>
      {moods && (
        <div data-box="" className="grid grid-cols-2 gap-1 @min-[30rem]:grid-cols-3" {...handlers}>
          {moods.map((mood) => {
            const on = mood.id === activeId;
            const Weather = mood.effect ? WEATHER_ICONS[mood.effect] : undefined;
            return (
              <button
                key={mood.id}
                type="button"
                data-menu={mood.id}
                aria-pressed={on}
                aria-label={mood.name}
                title={`Sets tint${mood.playlistId ? ', weather and music' : ' and weather'}. Right-click for more.`}
                onClick={() => tap(mood)}
                className={cn(TILE, 'border-transparent', on ? CHOSEN : cn('bg-fill hover:bg-fill-on', TILE_OFF))}
              >
                <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full text-[#f3efe8]" style={{ backgroundImage: discBackground(mood.hue) }}>
                  {Weather && <Weather className="size-3.5" />}
                </span>
                <span className={cn('min-w-0 flex-1 [overflow-wrap:anywhere]', CAP)}>{mood.name}</span>
              </button>
            );
          })}
          <button type="button" onClick={() => setDialog('new')} className={cn(TILE, TILE_OFF, 'border-dashed border-ink/20')}>
            <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center"><Plus className="size-4" /></span>
            <span className={CAP}>New mood</span>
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
        message={`Delete "${deleting?.name ?? ''}"? Its playlist stays. If it is in force, its tint ends.`}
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
  const [effect, setEffect] = useState<WeatherKind | null>(mood?.effect ?? null);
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

  const values = JSON.stringify([name, hue, effect, playlistId]);
  const [opened] = useState(values);
  const unsaved = useUnsaved(values !== opened, onClose, { busy: saving });

  const failed = (e: unknown, fallback: string) => {
    setError((e as { response?: { data?: { message?: string } } }).response?.data?.message ?? fallback);
    setSaving(false);
  };

  const save = async () => {
    if (!name.trim()) { setError('Give the mood a name.'); return; }
    if (!HEX.test(hue)) { setError('The tint must be a color as #RRGGBB.'); return; }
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
        onClose={unsaved.close}
        title={mood ? 'Edit mood' : 'New mood'}
        icon={Cloud}
        closeDisabled={saving}
        footer={<>
          <Button variant="soft" onClick={unsaved.close} disabled={saving}>Cancel</Button>
          <Button variant="soft-accent" onClick={save} loading={saving} disabled={!mood && !name.trim()}>{mood ? 'Save' : 'Create'}</Button>
        </>}
      >
        {unsaved.dialog}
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
              <Select {...props} className={SELECT_BOX} value={effect ?? ''} onChange={(e) => setEffect((e.target.value || null) as WeatherKind | null)}>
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
