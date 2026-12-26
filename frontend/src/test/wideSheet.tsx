// Added for Mistwarden on 2026-12-25.
/** The sheet with every tab in the document (one column), for tests of behaviour that do not care which tab holds it. */

import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Sheet from '@/components/sheet/Sheet';
import type { SheetProps } from '@/components/sheet/types';

const client = new QueryClient();

export default function WideSheet(props: SheetProps): ReactElement {
  return <QueryClientProvider client={client}><Sheet oneColumnByDefault {...props} /></QueryClientProvider>;
}
