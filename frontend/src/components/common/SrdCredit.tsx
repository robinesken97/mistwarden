// Added for Mistwarden on 2027-01-02.
import { Block, Hint } from '@/components/ui/Block';
import NoticeText from '@/components/common/NoticeText';
import { SRD_ATTRIBUTION, SRD_MODIFIED } from '@/constants/gameContentNotices';

/** The credit the SRD's CC BY 4.0 licence asks for wherever its material is shown. At a list's end it stands like a row: a hairline, 12 px of ink on both sides. */
export default function SrdCredit({ className = 'border-t border-hairline py-3' }: { className?: string }) {
  return (
    <Block className={className}>
      <Hint as="div"><NoticeText text={SRD_ATTRIBUTION} /></Hint>
      <Hint as="div"><NoticeText text={SRD_MODIFIED} /></Hint>
    </Block>
  );
}
