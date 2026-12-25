/**
 * PaintQuestions
 * What Paint asks the GM: before Save writes over the map's picture (Save
 * over it, or Not now, which Esc is too), naming the other maps using it;
 * about paint not saved, before something takes it off the screen (Save my
 * painting, Discard my painting, or Not now, which Esc is too; before the
 * map is deleted, Discard or Not now), and, when its map left the screen
 * without asking, what to do with the painting left behind (Download my
 * painting, where the keyboard starts, or Discard my painting: a choice
 * must be made, so Esc does nothing there).
 */

import { Download, Paintbrush } from 'lucide-react';
import SceneThumb from '@/components/campaign/SceneThumb';
import { PictureGroup } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { Button, Modal } from '@/components/ui';
import type { CampaignMap } from '@/types';
import { leavingQuestion, type PaintLeaveAnswer, type PaintLeaving } from './map/paint/usePaintGuards';
import type { PaintLeftover } from './map/paint/usePaintSurface';

const DISCARD_LINK = 'touch-target text-sm text-danger-ink underline underline-offset-2 hover:no-underline disabled:opacity-50';

/** What Save asks before it writes over the picture of `mapName`. */
export function saveQuestion(mapName: string): string {
  return `Saving will overwrite the current picture of ${mapName}, and no earlier version is kept. Are you sure you want to continue?`;
}

export function PaintSaveQuestion({ open, mapName, sharing, onSave, onCancel }: {
  open: boolean;
  mapName: string;
  /** The other maps of the campaign using the picture. */
  sharing: readonly CampaignMap[];
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      isOpen={open}
      title="Overwrite the map's picture?"
      message={saveQuestion(mapName)}
      confirmLabel="Save over it"
      cancelLabel="Not now"
      variant="warning"
      onConfirm={onSave}
      onCancel={onCancel}
      list={sharing.length > 0}
    >
      <PictureGroup
        name="Also changes"
        count={sharing.length}
        note={sharing.length > 1 ? 'These scenes use the same picture.' : 'It uses the same picture.'}
        rows={sharing.map((map) => ({ id: map.id, lead: <SceneThumb map={map} className="size-10 rounded-lg" />, title: map.name }))}
      />
    </ConfirmDialog>
  );
}

export function PaintLeaveQuestion({ leaving, mapName, overwrites, answering, onAnswer }: {
  leaving: PaintLeaving | null;
  mapName: string;
  /** A save would write over the map's picture. */
  overwrites: boolean;
  answering: boolean;
  onAnswer: (answer: PaintLeaveAnswer) => void;
}) {
  if (leaving === 'delete') {
    return (
      <ConfirmDialog
        isOpen
        title="Discard your painting?"
        message={leavingQuestion(mapName, leaving)}
        confirmLabel="Discard my painting"
        cancelLabel="Not now"
        variant="danger"
        onConfirm={() => onAnswer('discard')}
        onCancel={() => onAnswer('later')}
      />
    );
  }
  return (
    <ConfirmDialog
      isOpen={leaving !== null}
      title="Save your painting?"
      message={leaving ? leavingQuestion(mapName, leaving, overwrites) : ''}
      confirmLabel="Save my painting"
      cancelLabel="Not now"
      variant="warning"
      isLoading={answering}
      onConfirm={() => onAnswer('save')}
      onCancel={() => onAnswer('later')}
    >
      <button type="button" onClick={() => onAnswer('discard')} disabled={answering} className={DISCARD_LINK}>
        Discard my painting
      </button>
    </ConfirmDialog>
  );
}

/** Why the painting was left behind, as the GM is told. */
export function leftoverWords(leftover: PaintLeftover): string {
  return leftover.reason === 'not-gm'
    ? `You are no longer the DM, so your painting of ${leftover.mapName} cannot be saved. Download it to keep it as a picture; a draft also stays in this browser until you sign out, offered back if you are the DM again.`
    : `${leftover.mapName} is no longer on your screen, so your painting of it was not saved. Download it to keep it as a picture.`;
}

export function PaintLeftoverQuestion({ leftover, onDownload, onDiscard }: {
  leftover: PaintLeftover | null;
  onDownload: () => void;
  onDiscard: () => void;
}) {
  return (
    <Modal
      open={leftover !== null}
      onClose={() => undefined}
      closeDisabled
      title="Your painting was not saved"
      icon={Paintbrush}
      size="sm"
      layer="overlay"
      footer={
        <>
          <button type="button" onClick={onDiscard} className={DISCARD_LINK}>
            Discard my painting
          </button>
          <Button type="button" icon={Download} onClick={onDownload} data-autofocus="">
            Download my painting
          </Button>
        </>
      }
    >
      {leftover && <p className="text-sm text-ink-secondary">{leftoverWords(leftover)}</p>}
    </Modal>
  );
}
