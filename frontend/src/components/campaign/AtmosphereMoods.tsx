// Added for Mistwarden on 2026-12-05.
// ============================================
// The Atmosphere panel's moods and weather (GM only). A mood is one tap for
// the map's tint, the weather and a playlist: the tap goes to the server as
// atmosphere.control { action: 'mood' }, and every page takes the result
// from the now-playing state (stores/atmosphereStore) and the weather event.
// The weather pills set the weather on its own (atmosphere.effect.set).
// ============================================

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Ban, CloudFog, CloudRain, Leaf, Music, Palette, Plus, Snowflake, Sparkles, Wind, type LucideIcon } from 'lucide-react';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { api } from '@/services/api';
import { cn } from '@/utils/cn';
import { Button, Field, Input, Modal, Select, DIALOG_ACTIONS } from '@/components/ui';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import type { AtmosphereEffect, AtmosphereMood, AtmospherePlaylist } from '@/types';
import { Block, BlockHeader } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';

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

/**
 * The weather as a row of pills, one chosen: a radio group, the arrows
 * moving the choice. Each pill is drawn as the house's chips are (CheckChip):
 * 32 px with a mouse, 44 px on a touch screen, semibold so a choice never
 * changes a width; an icon where a chip has its dot. The pills wrap.
 */
export function WeatherPills({ label, value, onChange }: { label: string; value: string | null; onChange: (id: AtmosphereEffect | null) => void }) {
  const group = useRef<HTMLDivElement>(null);
  const chosen = WEATHER.findIndex((w) => w.id === value);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (Math.max(chosen, 0) + step + WEATHER.length) % WEATHER.length;
    onChange(WEATHER[next].id);
    (group.current?.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div ref={group} role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className="flex flex-wrap gap-1.5">
      {WEATHER.map(({ id, label: text, icon: Icon, description }, i) => {
        const on = i === chosen;
        return (
          <button
            key={text}
            type="button"
            role="radio"
            aria-checked={on}
            title={description}
            tabIndex={on || (chosen < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(id)}
            className={cn(
              'inline-flex min-h-8 pointer-coarse:min-h-11 shrink-0 select-none items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition-colors',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand',
              on ? 'border-brand bg-brand/15 text-brand-ink' : 'border-ink-muted/30 text-ink-secondary hover:bg-ink/5',
            )}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            {text}
          </button>
        );
      })}
    </div>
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
const tileBackground = (hue: string) => `linear-gradient(150deg, ${hue}, color-mix(in srgb, ${hue} 35%, #0d0d10))`;

export function MoodGrid({ campaignId, moods, error, reload }: {
  campaignId: string;
  moods: AtmosphereMood[] | null;
  error: string | null;
  reload: () => void;
}) {
  const { socket } = useWebSocket();
  const activeId = useAtmosphereStore((s) => s.nowPlaying?.mood?.id ?? null);
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState<AtmosphereMood | 'new' | null>(null);

  // A tap puts the mood in force; on the one in force it ends its tint (the weather and music stay).
  const tap = (mood: AtmosphereMood) => {
    if (editing) setDialog(mood);
    else socket?.emitAtmosphereControl({ action: 'mood', moodId: mood.id === activeId ? null : mood.id });
  };

  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-u8">
        <BlockHeader tone="sub">Moods</BlockHeader>
        {moods && moods.length > 0 && (
          <button
            type="button"
            onClick={() => setEditing((on) => !on)}
            className="touch-hit -mr-1 rounded-lg px-1 text-[13px] font-medium text-brand-ink hover:underline"
          >
            {editing ? 'Done' : 'Edit'}
          </button>
        )}
      </div>

      {moods === null && !error && <p className="text-sm text-ink-secondary">Loading moods…</p>}
      {moods && (
        // Two to a row on a phone, where a touch screen's 16 px names fit no third.
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {moods.map((mood) => {
            const on = mood.id === activeId;
            const Weather = mood.effect ? weatherOf(mood.effect)?.icon : undefined;
            return (
              <button
                key={mood.id}
                type="button"
                aria-pressed={editing ? undefined : on}
                aria-label={editing ? `Edit ${mood.name}` : mood.name}
                title={editing ? 'Edit this mood' : on ? 'Tap again to end its tint.' : 'Tint, weather and music in one tap'}
                onClick={() => tap(mood)}
                className={cn(
                  'relative flex h-21 min-w-0 flex-col justify-end rounded-[14px] border p-2.5 text-left text-[#f3efe8] transition-shadow',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                  on ? 'border-brand ring-2 ring-brand' : 'border-[#ffffff1f] hover:ring-1 hover:ring-[#ffffff4d]',
                )}
                style={{ backgroundImage: tileBackground(mood.hue) }}
              >
                {on && !editing && <span className="absolute left-2 top-2 rounded-full bg-brand px-1.5 py-0.5 text-[11px] font-bold leading-4 text-brand-text">Active</span>}
                <span className="absolute right-2.5 top-2.5 flex gap-1 opacity-85" aria-hidden="true">
                  {editing ? <Palette className="size-3.5" /> : (
                    <>
                      {Weather && <Weather className="size-3.5" />}
                      {mood.playlistId && <Music className="size-3.5" />}
                    </>
                  )}
                </span>
                <span className="truncate text-[13px] font-semibold [text-shadow:0_1px_2px_rgb(0_0_0/0.55)]">{mood.name}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setDialog('new')}
            className="flex h-21 min-w-0 flex-col items-center justify-center gap-1 rounded-[14px] border-[1.5px] border-dashed border-ink/15 text-[13px] text-ink-secondary hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <Plus className="size-[18px]" aria-hidden="true" />
            New mood
          </button>
        </div>
      )}
      <p className="mt-2 text-xs text-ink-secondary">
        {editing ? 'Tap a mood to change or delete it.' : "A mood sets the map's tint, the weather and the music in one tap."}
      </p>
      {error && <p className="mt-2 text-sm text-danger-ink">{error}</p>}

      {dialog && (
        <MoodDialog
          campaignId={campaignId}
          mood={dialog === 'new' ? null : dialog}
          onClose={() => setDialog(null)}
          onSaved={() => { setDialog(null); reload(); }}
        />
      )}
    </section>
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
  const [deleting, setDeleting] = useState(false);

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

  const remove = async () => {
    if (!mood) return;
    setSaving(true);
    try {
      await api.deleteMood(campaignId, mood.id);
      onSaved();
    } catch (e) {
      setDeleting(false);
      failed(e, 'Could not delete the mood.');
    }
  };

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={mood ? 'Edit mood' : 'New mood'}
        icon={Palette}
        closeDisabled={saving}
        footer={
          <div className={DIALOG_ACTIONS}>
            {mood && <Button variant="danger" onClick={() => setDeleting(true)} disabled={saving}>Delete</Button>}
            <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button onClick={save} loading={saving}>{mood ? 'Save' : 'Create'}</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-u24">
          <Field label="Name" required>
            {(props) => <Input {...props} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Sewer" />}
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
          <Block>
            <FieldLabel as="div">Weather</FieldLabel>
            <WeatherPills label="Weather" value={effect} onChange={setEffect} />
          </Block>
          <Field label="Playlist" hint={playlists?.length === 0 && own.length === 0 ? 'Make a playlist under Music first.' : 'Starts from its first track; one already playing goes on.'}>
            {(props) => (
              <Select {...props} value={playlistId} onChange={(e) => setPlaylistId(e.target.value)} disabled={!playlists}>
                <option value="">None: the music stays as it is.</option>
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
      <ConfirmDialog
        isOpen={deleting}
        title="Delete mood"
        message={`Delete "${mood?.name ?? ''}"? Its playlist stays. If it is in force, its tint ends.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={remove}
        onCancel={() => setDeleting(false)}
      />
    </>
  );
}
