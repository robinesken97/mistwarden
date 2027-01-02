/**
 * Time of Day period editor (the vibe periods)
 *
 * GM-only modal for adding, editing, and removing time-of-day periods.
 * Each period has a name, hue color and CSS filter (built via sliders); it
 * changes only the map's look. Music comes from moods, so a period has no track.
 * Saves to PUT /api/campaigns/:id/vibe — backend validates and persists.
 */

import { useState, useCallback, useId } from 'react';
import { Plus, RotateCcw, Clock, type LucideIcon } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import Toast, { useToast } from '@/components/Toast';
import api from '@/services/api';
import type { CampaignMap, VibePeriod, VibeSettings } from '@/types';
import { Block, BlockHeader, BlockStack, Button, Hint, Input, Modal } from '@/components/ui';
import { ModalLead } from '@/components/ui/Modal';
import SheetRow from '@/components/sheet/SheetRow';
import { AddLine } from '@/components/sheet/tab-effects/AddRows';
import { FIRST_LEVEL, pictureAddress } from '@/components/campaign/map/mapPictureLevel';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';
import { apiErrorMessage, errorSummary } from '@/utils/errors';
import { CAMPAIGN_LIMITS } from '@/constants/campaignLimits';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { periodIcon, periodPicture, pictureOnScreen } from '@/utils/periodPicture';
import { FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { Slider } from '@/components/campaign/map/cardParts';
import { useUnsaved } from '@/components/common/useUnsaved';

// ============================================
// Default presets (mirrors backend vibe-presets.ts)
// ============================================

const DEFAULT_PERIODS: VibePeriod[] = [
  { name: 'dawn', hue: '#E8B4C8', filter: 'brightness(0.92) saturate(0.95) hue-rotate(-5deg)', audio: null, picture: 'day' },
  { name: 'day',  hue: '#FFFFFF', filter: 'brightness(1.0) saturate(1.0)', audio: null, picture: 'day' },
  { name: 'dusk', hue: '#FF9966', filter: 'brightness(0.85) saturate(1.1)', audio: null, picture: 'day' },
  { name: 'night', hue: '#1A1A2E', filter: 'brightness(0.6) saturate(0.7) contrast(1.1)', audio: null, picture: 'night' },
];

/** Whether `periods` are not the default ones, in what a period holds that the editor changes. */
function differsFromDefaults(periods: VibePeriod[]): boolean {
  const key = (p: VibePeriod) => [p.name, p.hue, p.filter ?? '', periodPicture(p), p.lightsDecide === true].join('|');
  return periods.map(key).join('\n') !== DEFAULT_PERIODS.map(key).join('\n');
}

const PICTURE_CHOICES = [['day', 'Day'], ['night', 'Night']] as const;

// ============================================
// Filter string helpers
// ============================================

interface FilterValues {
  brightness: number;  // 0.3 – 1.5
  saturate: number;    // 0.0 – 2.0
  contrast: number;    // 0.5 – 1.5
  hueRotate: number;   // -90 – 90 (degrees)
}

function parseFilter(filterStr: string): FilterValues {
  const get = (name: string, defaultVal: number) => {
    const m = filterStr.match(new RegExp(`${name}\\(([\\d.-]+)(?:deg)?\\)`));
    return m ? parseFloat(m[1]) : defaultVal;
  };
  return {
    brightness: get('brightness', 1.0),
    saturate:   get('saturate',   1.0),
    contrast:   get('contrast',   1.0),
    hueRotate:  get('hue-rotate', 0),
  };
}

function buildFilter(v: FilterValues): string {
  const parts: string[] = [];
  if (Math.abs(v.brightness - 1.0) > 0.001) parts.push(`brightness(${v.brightness.toFixed(2)})`);
  if (Math.abs(v.saturate - 1.0) > 0.001)   parts.push(`saturate(${v.saturate.toFixed(2)})`);
  if (Math.abs(v.contrast - 1.0) > 0.001)   parts.push(`contrast(${v.contrast.toFixed(2)})`);
  if (Math.abs(v.hueRotate) > 0.5)           parts.push(`hue-rotate(${Math.round(v.hueRotate)}deg)`);
  return parts.length ? parts.join(' ') : 'brightness(1.0) saturate(1.0)';
}

// ============================================
// Period editor sub-component
// ============================================

interface PeriodEditorProps {
  period: VibePeriod;
  map: CampaignMap | null;
  canDelete: boolean;
  onChange: (updated: VibePeriod) => void;
  onDelete: () => void;
}

function PeriodEditor({ period, map, canDelete, onChange, onDelete }: PeriodEditorProps) {
  const filterVals = parseFilter(period.filter ?? '');
  const pictureHelpId = useId();
  const lightsHelpId = useId();
  const nameId = useId();
  const hueId = useId();

  const updateFilterVal = (key: keyof FilterValues, val: number) => {
    onChange({ ...period, filter: buildFilter({ ...filterVals, [key]: val }) });
  };

  // What the map shows in this period: its night picture without the tint, else its own under it.
  const url = pictureOnScreen(map, { vibeSettings: { periods: [period] }, currentVibe: period.name });
  const tinted = !url || url === map?.imageUrl;

  return (
    <BlockStack>
      <Block>
        <FieldLabel htmlFor={nameId}>Name</FieldLabel>
        <Input
          id={nameId}
          type="text"
          value={period.name}
          maxLength={CAMPAIGN_LIMITS.maxVibePeriodNameLength}
          onChange={(e) => onChange({ ...period, name: e.target.value })}
          placeholder="e.g. midday or twilight"
          className="h-11 rounded-[10px]! border-ink/20! bg-surface-dark!"
        />
      </Block>

      {/* Which picture of a map it shows */}
      <Block>
        <ChoiceSegments
          label="Map picture"
          value={periodPicture(period)}
          options={PICTURE_CHOICES}
          onChange={(picture) => onChange({ ...period, picture })}
          describedBy={pictureHelpId}
          className="pointer-fine:[&_[role=radio]]:h-10"
        />
        <Hint id={pictureHelpId} className="text-wrap!">Night shows a map’s night picture without this tint. A map without one shows its picture under the tint.</Hint>
      </Block>

      {/* Global light off on every scene while it is in force */}
      <SettingsRow bare className="gap-x-3!" label="Lights decide" hint={<span className="block text-wrap">Global light is off on every scene with dynamic lighting while this period is on. Only lights and darkvision show players the map.</span>} hintId={lightsHelpId}>
        <OnOff label="Lights decide" checked={period.lightsDecide === true} onChange={(v) => onChange({ ...period, lightsDecide: v })} describedBy={lightsHelpId} />
      </SettingsRow>

      <Block>
        <FieldLabel htmlFor={hueId}>Color</FieldLabel>
        <div className="flex items-center gap-3">
          <input
            type="color"
            value={period.hue}
            aria-label="Pick the color"
            onChange={(e) => onChange({ ...period, hue: e.target.value })}
            className="size-11 shrink-0 cursor-pointer rounded-[10px] border border-float-edge bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-[9px] [&::-webkit-color-swatch]:border-0 [&::-moz-color-swatch]:border-0"
          />
          <Input
            id={hueId}
            type="text"
            value={period.hue}
            maxLength={7}
            onChange={(e) => {
              if (/^#[0-9A-Fa-f]{0,6}$/.test(e.target.value)) onChange({ ...period, hue: e.target.value });
            }}
            placeholder="#FF9966"
            className="h-11 rounded-[10px]! border-ink/20! bg-surface-dark!"
          />
        </div>
      </Block>

      <Block>
        <BlockHeader as="h4" tone="sub" size={16}>Visual filter</BlockHeader>
        {/* The sketch's pitch (se-edit-end): 32 px from a caption to its track's middle and on to the next caption. */}
        <div className="-mb-2.5 flex flex-col gap-3.5 [&_.field-label]:-mb-2.5!">
          <Block><Slider label="Brightness" valueText={filterVals.brightness.toFixed(2)} min={0.3} max={1.5} step={0.05} value={filterVals.brightness} onChange={(v) => updateFilterVal('brightness', v)} /></Block>
          <Block><Slider label="Saturation" valueText={filterVals.saturate.toFixed(2)} min={0} max={2} step={0.05} value={filterVals.saturate} onChange={(v) => updateFilterVal('saturate', v)} /></Block>
          <Block><Slider label="Contrast" valueText={filterVals.contrast.toFixed(2)} min={0.5} max={1.5} step={0.05} value={filterVals.contrast} onChange={(v) => updateFilterVal('contrast', v)} /></Block>
          <Block><Slider label="Hue shift" valueText={`${Math.round(filterVals.hueRotate)}°`} min={-90} max={90} step={5} value={filterVals.hueRotate} onChange={(v) => updateFilterVal('hueRotate', v)} /></Block>
        </div>
      </Block>

      <Block>
        <FieldLabel as="div">Preview</FieldLabel>
        <div role="img" aria-label="The map under this tint" className="relative h-20 overflow-hidden rounded-xl">
          {/* A plain ground where no map is on the table. */}
          <div
            className={cn('absolute inset-0 bg-cover bg-center', !url && 'bg-linear-to-br/srgb from-success via-success to-warning')}
            style={{ backgroundImage: url ? `url("${pictureAddress(url, FIRST_LEVEL)}")` : undefined, filter: tinted ? period.filter || undefined : undefined }}
          />
          {tinted && <div className="absolute inset-0 opacity-15 mix-blend-multiply" style={{ backgroundColor: period.hue }} />}
        </div>
      </Block>

      {/* On the opened row's lighter surface the soft fill would read darker than it: one step lighter (sketch se-edit-end). */}
      <Button variant="soft" className="w-full text-danger-ink! bg-[color-mix(in_srgb,var(--color-ink)_10%,var(--color-fill-on))]! hover:bg-[color-mix(in_srgb,var(--color-ink)_16%,var(--color-fill-on))]!" onClick={onDelete} disabled={!canDelete} title={canDelete ? undefined : 'Cannot remove the only period.'}>
        Delete period
      </Button>
    </BlockStack>
  );
}

// ============================================
// Main Modal
// ============================================

interface ConfigureVibeModalProps {
  onClose: () => void;
}

export default function ConfigureVibeModal({ onClose }: ConfigureVibeModalProps) {
  const { campaign, currentMap, viewedMap, updateVibeSettings } = useCampaign();
  const { toast, showToast, hideToast } = useToast();

  // Initialize local state from campaign's current vibeSettings
  const [periods, setPeriods] = useState<VibePeriod[]>(
    () => (campaign?.vibeSettings?.periods ?? DEFAULT_PERIODS).map((p) => ({ ...p }))
  );
  /** As opened or last saved. */
  const [kept, setKept] = useState(() => JSON.stringify(periods));
  const [isSaving, setIsSaving] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  // One period at a time stands open in its place in the list.
  const [open, setOpen] = useState<number | null>(null);
  const { ref: bodyRef, more } = useScrollMore<HTMLDivElement>(undefined, 'y');

  const unsaved = useUnsaved(JSON.stringify(periods) !== kept, onClose, { busy: isSaving });

  // ============================================
  // Period CRUD
  // ============================================

  const handlePeriodChange = useCallback((index: number, updated: VibePeriod) => {
    setPeriods((prev) => prev.map((p, i) => (i === index ? updated : p)));
  }, []);

  const handleAddPeriod = () => {
    setOpen(periods.length);
    setPeriods((prev) => [
      ...prev,
      { name: `Period ${prev.length + 1}`, hue: '#AABBCC', filter: 'brightness(1.0) saturate(1.0)', audio: null, picture: 'day' },
    ]);
  };

  const handleDeletePeriod = (index: number) => {
    setOpen(null);
    setPeriods((prev) => prev.filter((_, i) => i !== index));
  };

  const restoreDefaults = () => {
    setOpen(null);
    setPeriods(DEFAULT_PERIODS.map((p) => ({ ...p })));
    setConfirmRestore(false);
  };

  // The person's own periods are lost by it, so it asks first; periods that are the defaults lose nothing.
  const handleRestoreDefaults = () => (differsFromDefaults(periods) ? setConfirmRestore(true) : restoreDefaults());

  // ============================================
  // Validation
  // ============================================

  const validate = (): string | null => {
    if (periods.length === 0) return 'At least one period is required.';
    if (periods.length > CAMPAIGN_LIMITS.maxVibePeriods) return `Maximum ${CAMPAIGN_LIMITS.maxVibePeriods} periods allowed.`;
    const names = periods.map((p) => p.name.trim().toLowerCase());
    for (const name of names) {
      if (!name) return 'All period names must be non-empty.';
      if (name.length > CAMPAIGN_LIMITS.maxVibePeriodNameLength) return `Period names must be ${CAMPAIGN_LIMITS.maxVibePeriodNameLength} characters or fewer.`;
    }
    const unique = new Set(names);
    if (unique.size !== names.length) return 'Period names must be unique.';
    for (const p of periods) {
      if (!/^#[0-9A-Fa-f]{6}$/.test(p.hue)) {
        return `"${p.name}" has an invalid hue color. Use format #RRGGBB.`;
      }
    }
    return null;
  };

  // ============================================
  // Save
  // ============================================

  const handleSave = async () => {
    const error = validate();
    if (error) {
      showToast(error, 'error');
      return;
    }

    if (!campaign) return;

    const newSettings: VibeSettings = {
      ...(campaign.vibeSettings ?? {}),
      enabled: true, // always keep enabled when DM is actively managing it
      periods: periods.map((p) => ({
        ...p,
        name: p.name.trim(),
        filter: p.filter || 'brightness(1.0) saturate(1.0)',
        picture: periodPicture(p),
        // A period no longer plays a track, so an old one is dropped on save
        // (it could also be gone, and the server would refuse the save).
        audio: null,
      })),
    };

    setIsSaving(true);
    try {
      const result = await api.updateVibeSettings(campaign.id, newSettings);
      // Patch local context so VibeTracker reflects new periods immediately
      updateVibeSettings(result.vibeSettings, result.currentVibe);
      showToast('Times of day saved!', 'success');
      setKept(JSON.stringify(periods));
      setTimeout(onClose, 900);
    } catch (err) {
      console.error('Failed to save the times of day:', errorSummary(err));
      showToast(apiErrorMessage(err) || 'Failed to save the times of day.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // ============================================
  // Render
  // ============================================

  const addLine = (icon: LucideIcon, label: string, onClick: () => void) => (
    <div data-row-item="">
      <button type="button" onClick={onClick} className="flex w-full items-center py-[11.5px] text-left focus-visible:outline-2 focus-visible:outline-brand">
        <AddLine icon={icon}>{label}</AddLine>
      </button>
    </div>
  );

  return (
    <>
      <Modal mid
        open
        onClose={unsaved.close}
        title="Time of day"
        icon={Clock}
        size="sm"
        closeDisabled={isSaving}
        fitContent
        footer={
          <>
            <Button onClick={unsaved.close} disabled={isSaving} variant="soft">
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={isSaving || periods.length === 0}>
              {isSaving ? 'Saving' : 'Save'}
            </Button>
          </>
        }
      >
        {unsaved.dialog}
        {/* The room beside the list is for an opened period's surface and the focus rings, which the scrolling box would cut; it fades where there is more. */}
        <div ref={bodyRef} className={cn('flex-1 min-h-0 scroll-py-12 overflow-y-auto -mx-4 px-4', scrollFade(more, { axis: 'y' }))}>
          <ModalLead className="text-wrap!">The periods of a day and how each one looks on the map.</ModalLead>
          {/* No pull under the footer: in this scrolling box it would only leave 12 px to scroll (and fade) past.
              The last line needs no air below it: the footer has its own. */}
          <div className="row-list mb-0! [&>[data-row-item]:last-child>button]:pb-0">
            {periods.map((period, index) => {
              const Icon = periodIcon(period.name);
              const name = period.name.trim();
              return (
                <SheetRow
                  key={index}
                  symbol={<Icon aria-hidden="true" />}
                  title={name ? name.charAt(0).toUpperCase() + name.slice(1) : `Period ${index + 1}`}
                  parts={open === index ? undefined : [
                    ...(periodPicture(period) === 'night' ? ['Night picture'] : []),
                    ...(period.lightsDecide ? ['Lights decide'] : []),
                  ]}
                  chevron
                  open={open === index}
                  onToggle={() => setOpen(open === index ? null : index)}
                  details={{
                    body: (
                      <PeriodEditor
                        period={period}
                        map={viewedMap ?? currentMap}
                        canDelete={periods.length > 1}
                        onChange={(updated) => handlePeriodChange(index, updated)}
                        onDelete={() => handleDeletePeriod(index)}
                      />
                    ),
                  }}
                />
              );
            })}
            {periods.length < CAMPAIGN_LIMITS.maxVibePeriods && addLine(Plus, 'Add period', handleAddPeriod)}
            {addLine(RotateCcw, 'Restore defaults', handleRestoreDefaults)}
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={confirmRestore}
        title="Restore the default periods?"
        message="This replaces your own periods with Dawn, Day, Dusk and Night. Nothing is saved until you press Save."
        confirmLabel="Restore"
        icon={RotateCcw}
        variant="quiet"
        onConfirm={restoreDefaults}
        onCancel={() => setConfirmRestore(false)}
      />

      <Toast message={toast.message} type={toast.type} show={toast.show} onClose={hideToast} />
    </>
  );
}
