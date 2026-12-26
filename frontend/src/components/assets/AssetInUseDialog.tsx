// ============================================
// AssetInUseDialog
//
// The second question when deleting an asset the server says is still used:
// where it is used, and whether to delete it anyway. The first question, "delete
// this?", is each caller's own.
// ============================================

import { FileText, Map as MapIcon, Music, PawPrint, Sunset, User, UserRoundCog, CircleUser, Stamp, type LucideIcon, TriangleAlert } from 'lucide-react';
import { ListGroup, Value } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import type { AssetUse, AssetUseKind } from '@/types';
import { assetUseRow } from '@/utils/assetUse';

const SYMBOL: Record<AssetUseKind, LucideIcon> = {
  map: MapIcon, token: CircleUser, character: User, characterTemplate: UserRoundCog, creature: PawPrint,
  tokenTemplate: Stamp, campaignSetting: Music, vibePeriod: Sunset, document: FileText,
};

interface AssetInUseDialogProps {
  isOpen: boolean;
  assetName: string;
  usage: AssetUse[];
  /** Uses the server counted but did not list. */
  omitted: number;
  isLoading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function AssetInUseDialog({
  isOpen,
  assetName,
  usage,
  omitted,
  isLoading,
  onConfirm,
  onCancel,
}: AssetInUseDialogProps) {
  return (
    <ConfirmDialog
      isOpen={isOpen}
      title="Asset is in use"
      subtitle={assetName}
      message="This asset is still in use. If you delete it anyway, the file is removed for good and each place listed below is left without it."
      confirmLabel="Delete anyway"
      icon={TriangleAlert}
      variant="danger"
      isLoading={isLoading}
      onConfirm={onConfirm}
      onCancel={onCancel}
      list
    >
      <ListGroup
        name="Used in"
        count={usage.length + omitted}
        more={omitted}
        rows={usage.map((use, index) => {
          const { title, parts, count } = assetUseRow(use);
          const Icon = SYMBOL[use.kind];
          return { id: String(index), symbol: <Icon aria-hidden="true" />, title, parts, trailing: count === null ? undefined : <Value>{count}</Value> };
        })}
      />
    </ConfirmDialog>
  );
}
