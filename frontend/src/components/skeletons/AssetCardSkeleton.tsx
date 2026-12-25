// ============================================
// AssetCardSkeleton
// Pulse skeleton matching AssetCard (grid + list variants)
// ============================================

import { Row } from '@/components/ui/Row';

interface AssetCardSkeletonProps {
  viewMode?: 'grid' | 'list';
}

const BAR = 'block h-2.5 rounded-[5px] bg-fill';

export default function AssetCardSkeleton({ viewMode = 'grid' }: AssetCardSkeletonProps) {
  if (viewMode === 'list') {
    return (
      <Row
        aria-hidden="true"
        lead={<span className="size-10 rounded-full bg-fill" />}
        title={<span className={`${BAR} w-[52%]`} />}
        line={<span className={`${BAR} w-[74%]`} />}
      />
    );
  }
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      <span className="block aspect-4/3 rounded-xl bg-fill" />
      <span className={`${BAR} w-[70%]`} />
      <span className={`${BAR} w-[90%]`} />
    </div>
  );
}
