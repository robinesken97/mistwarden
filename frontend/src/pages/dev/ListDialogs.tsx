// Added for Mistwarden on 2026-12-25.
// ============================================
// The dialogs that list what happens (design rules 5), with sample data, for
// ui-check and pictures: a dev-only page (App.tsx). Reached through
// /dev/table-dialogs?c=<dialog>: remove, leave, asset, paint, zip, rules,
// reset, handover, uvtt, campaign-import. Names are invented or SRD 5.1.
// ============================================

import { useContext, useEffect } from 'react';
import { CampaignContext } from '@/contexts/CampaignContext';
import { api } from '@/services/api';
import campaignService from '@/services/campaign.service';
import RemoveTokenDialog from '@/components/campaign/RemoveTokenDialog';
import { LeaveCampaignDialog } from '@/components/campaign/LeaveCampaign';
import AssetInUseDialog from '@/components/assets/AssetInUseDialog';
import { PaintSaveQuestion } from '@/components/campaign/PaintQuestions';
import AssetZipImportModal from '@/components/assets/AssetZipImportModal';
import RulesSettings from '@/components/campaign/RulesSettings';
import CampaignSettings from '@/components/campaign/CampaignSettings';
import MapManager from '@/components/campaign/MapManager';
import CampaignImportDialog from '@/components/campaign/CampaignImportDialog';
import { TokenDisposition, TokenType, type AssetUse, type CampaignMap } from '@/types';
import { noop, token } from './panelHarness';

export const LIST_DIALOGS = ['remove', 'leave', 'asset', 'paint', 'zip', 'rules', 'reset', 'handover', 'uvtt', 'campaign-import'];

const CAMPAIGN = { id: 'dev', name: 'The Lantern Road', ownerId: 'dm' };

const TOKENS = [
  token('aria', 'Aria', TokenType.PLAYER, TokenDisposition.FRIENDLY),
  token('borin', 'Borin', TokenType.PLAYER, TokenDisposition.FRIENDLY),
  token('ogre', 'Ogre', TokenType.NPC, TokenDisposition.HOSTILE),
  token('goblin', 'Goblin Boss', TokenType.NPC, TokenDisposition.HOSTILE),
  token('wisp', 'Cultist Archer of the Frozen Lantern Order', TokenType.NPC, TokenDisposition.NEUTRAL),
  token('crate', 'Supply crate', TokenType.OBJECT, TokenDisposition.NEUTRAL),
];

const USAGE: AssetUse[] = [
  { kind: 'map', name: 'Lantern Road', campaignId: 'dev', campaignName: 'The Lantern Road', count: 1 },
  { kind: 'token', name: 'Ambush at the ford', campaignId: 'dev', campaignName: 'The Lantern Road', count: 3 },
  { kind: 'character', name: 'Aria Moonshadow', campaignId: 'dev', campaignName: 'The Lantern Road', count: 1 },
  { kind: 'creature', name: 'Goblin Boss', campaignId: null, campaignName: null, count: 1 },
  { kind: 'vibePeriod', name: 'Dusk', campaignId: 'dev', campaignName: 'The Lantern Road', count: 1 },
  { kind: 'map', name: null, campaignId: null, campaignName: null, count: 2 },
];

const SHARING = ['Lantern Road by night', 'Old road'].map((name) => ({ id: name, name, imageUrl: null })) as unknown as CampaignMap[];

const stub = api as unknown as Record<string, unknown>;
(campaignService as unknown as Record<string, unknown>).getCampaigns = async () => [{ ...CAMPAIGN, memberships: [] }];
stub.importAssetZip = async () => ({
  job: {
    id: 'j1', status: 'done', total: 9, processed: 9, imported: [{ id: 'a', name: 'Wolf' }],
    skipped: [{ file: 'maps/readme.txt', reason: 'Not an image.' }, { file: 'maps/the-long-watchtower-above-the-three-rivers.psd', reason: 'The file type is not supported.' }], skippedCount: 4,
    duplicates: ['Goblin Boss', 'Supply crate'], duplicateCount: 2,
  },
});
stub.getAssetZipImport = stub.importAssetZip;
stub.getCampaignSources = async () => ({ sources: [
  { tag: 'SRD', name: 'System Reference Document 5.1', edition: '2014', builtIn: true, allowed: true },
  { tag: 'SRD24', name: 'System Reference Document 5.2', edition: '2024', builtIn: true, allowed: false },
] });
stub.listCampaignInvitations = async () => ({ invitations: [] });
stub.importUVTT = async () => { throw Object.assign(new Error('ask'), { isAxiosError: true, response: { status: 409, data: { code: 'UVTT_IMPORT_NEEDS_CONFIRMATION', outOfBounds: { walls: 79, doors: 20, lights: 3 }, objectWalls: 12 } } }); };

stub.previewCampaignImport = async () => ({ formatVersion: 1, exportedAt: '2026-12-20T10:00:00Z', exportedFrom: 'dev', campaignName: 'The Lantern Road', gameSystem: 'FIFTH_EDITION', mapCount: 3, tokenCount: 12, creatureCount: 4, tokenTemplateCount: 2, assetCount: 9, includesAudio: false, totalSizeBytes: 2_400_000 });
stub.importCampaign = async () => ({
  campaignId: 'dev', campaignName: 'The Lantern Road', mapCount: 2, tokenCount: 11, creatureCount: 4, tokenTemplateCount: 2,
  warnings: ['One scene came without its night picture.'],
  skipped: [{ kind: 'map', name: 'Old road', reason: 'Its picture is missing from the archive.' }, { kind: 'token', name: 'Goblin Boss', reason: 'Its map was left out.' }, { kind: 'asset', name: 'rain-loop.ogg', reason: 'The file type is not supported.' }],
});

/** The import's last step, what it left out under it. */
function CampaignImport() {
  useSteps([{ file: 'road.mistwarden' }, { press: 'Import Campaign' }]);
  return <CampaignImportDialog isOpen onClose={noop} />;
}

/** Presses buttons by their words or label, and gives a file input its file, once the page has drawn. */
function useSteps(steps: Array<{ press?: string; file?: string }>) {
  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (const step of steps) {
        await new Promise((r) => setTimeout(r, 500));
        if (cancelled) return;
        if (step.file) {
          const input = document.querySelector<HTMLInputElement>('input[type=file]');
          if (!input) return;
          const files = new DataTransfer();
          files.items.add(new File(['{}'], step.file));
          input.files = files.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (step.press) {
          const all = [...document.querySelectorAll<HTMLElement>('button, summary, [role=menuitem], [role=radio]')];
          all.find((b) => b.textContent?.trim() === step.press || b.getAttribute('aria-label') === step.press)?.click();
        }
      }
    })();
    return () => { cancelled = true; };
  // The steps are fixed for the page's life.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

function Zip() {
  useSteps([{ file: 'assets.zip' }, { press: 'Import' }]);
  return <AssetZipImportModal isOpen onClose={noop} onImported={noop} />;
}

function Rules() {
  useSteps([{ press: '2024 rules' }]);
  return <RulesSettings />;
}

/** Only a practice campaign offers the reset. */
function Reset() {
  const table = useContext(CampaignContext)!;
  useSteps([{ press: 'Reset campaign' }]);
  return (
    <CampaignContext.Provider value={{ ...table, campaign: { ...table.campaign!, isPractice: true } }}>
      <CampaignSettings onClose={noop} onDeleted={noop} />
    </CampaignContext.Provider>
  );
}

function HandOver() {
  useSteps([{ press: 'More for Ilse' }, { press: 'Make DM' }]);
  return <CampaignSettings onClose={noop} onDeleted={noop} />;
}

function Uvtt() {
  useSteps([{ file: 'ford.uvtt' }]);
  return <MapManager isOpen onClose={noop} />;
}

export default function ListDialog({ which }: { which: string }) {
  switch (which) {
    case 'remove':
      return <RemoveTokenDialog token={TOKENS[0]} several={TOKENS} onConfirm={noop} onCancel={noop} />;
    case 'leave':
      return <LeaveCampaignDialog campaign={CAMPAIGN} onClose={noop} onLeft={noop} />;
    case 'asset':
      return <AssetInUseDialog isOpen assetName="ford-map.webp" usage={USAGE} omitted={12} isLoading={false} onConfirm={noop} onCancel={noop} />;
    case 'paint':
      return <PaintSaveQuestion open mapName="Lantern Road" sharing={SHARING} onSave={noop} onCancel={noop} />;
    case 'zip':
      return <Zip />;
    case 'rules':
      return <Rules />;
    case 'reset':
      return <Reset />;
    case 'handover':
      return <HandOver />;
    case 'uvtt':
      return <Uvtt />;
    default:
      return <CampaignImport />;
  }
}
