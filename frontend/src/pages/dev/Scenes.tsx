// Added for Mistwarden on 2026-12-15.
// ============================================
// /dev/scenes: the Scenes panel and its dialogs with sample data, for the
// panel waves and ui-check: a dev-only route (App.tsx, never in a production
// build). The real MapManager in the Library slot (the rail beside the map on
// a wide screen, a sheet on a phone), the real SceneCopyDialog and GridAlign.
// MapDimensionField and MapGridShapeFields are inside the Create and Edit
// scene dialogs (?c=manager&open=create | edit), as in the app.
//
//   ?c=manager&state=empty|filled|long|error   the panel
//   ?c=manager&sketch[&open=fold|sketchCreate|sketchEdit]   the sketch's content (vergleich.mjs)
//   ?c=manager&open=templates | search | duplicate | template | create | edit | move | delete
//   ?c=copy&open=duplicate | template | duplicateTemplate   the copy dialog (state=error: the server refuses)
//   ?c=align[&state=error]                       Align on map, in the Edit scene dialog
// Sample names are SRD 5.1 or invented.
// ============================================

import { useState } from 'react';
import { Grid3x3 } from 'lucide-react';
import MapManager from '@/components/campaign/MapManager';
import SceneCopyDialog, { type SceneCopyKind } from '@/components/campaign/SceneCopyDialog';
import GridAlign from '@/components/campaign/GridAlign';
import { Modal } from '@/components/ui';
import { InPanelContext, PanelCloseContext } from '@/components/ui/SlideOver';
import { OPEN, ONLY, PLAYER, Page, Rail, STATE, Table, noop, sketch, usePress } from './panelHarness';

/** A picture with a grid printed on it, 70 px cells on 1400 x 980, for Align on map. */
const PICTURE = (() => {
  const lines = Array.from({ length: 21 }, (_, i) => `<path d="M${i * 70} 0V980M0 ${i * 70}H1400" stroke="#6b5b45" stroke-width="2"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="980"><rect width="1400" height="980" fill="#c9b894"/>${lines}<rect x="280" y="210" width="420" height="280" fill="#8a7a63"/><circle cx="1000" cy="600" r="150" fill="#7d8f6a"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
})();

const COPY_KINDS: Record<string, SceneCopyKind> = { duplicate: 'duplicate', template: 'saveAsTemplate', duplicateTemplate: 'duplicateTemplate' };

/** What a state presses once the panel is drawn. */
const STEPS: Record<string, Array<{ name: string; row?: string; value?: string }>> = {
  templates: [{ name: 'Templates, 2' }],
  duplicate: [{ name: 'More for Crypt', row: 'Duplicate' }],
  template: [{ name: 'More for Crypt', row: 'Save as template' }],
  create: [{ name: 'New scene', row: 'New scene' }],
  edit: [{ name: 'More for Crypt', row: 'Edit' }],
  move: [{ name: 'More for Crypt', row: 'Move to folder' }],
  delete: [{ name: 'More for Crypt', row: 'Delete' }],
  // With ?sketch: the sketch's states.
  fold: [{ name: 'No folder, 3 scenes' }],
  sketchCreate: [
    { name: 'New scene', row: 'New scene' },
    { name: 'Name', value: 'Flooded crypt' },
    { name: 'Width (squares)', value: '18' },
    { name: 'Height (squares)', value: '18' },
    { name: 'Grid size (px)', value: '70' },
  ],
  sketchEdit: [{ name: 'More for Lighthouse, lower floor', row: 'Edit' }],
};

function Manager() {
  usePress(OPEN && STEPS[OPEN] ? STEPS[OPEN] : null);
  return (
    <Rail label={`Scenes panel, ${PLAYER ? 'player (GM only, nothing is drawn)' : 'GM'}, state ${STATE}${OPEN ? `, ${OPEN}` : ''}`} height={sketch ? 'h-[51.625rem]' : undefined}>
      <InPanelContext.Provider value>
        <PanelCloseContext.Provider value="fold">
          <div className="absolute inset-0 flex flex-col overflow-y-auto">{!PLAYER && <MapManager isOpen onClose={noop} />}</div>
        </PanelCloseContext.Provider>
      </InPanelContext.Provider>
    </Rail>
  );
}

function Copy() {
  const kind = COPY_KINDS[OPEN ?? 'duplicate'] ?? 'duplicate';
  return (
    <section className="flex flex-col gap-2">
      <p className="text-sm text-ink-muted">Copy dialog, {kind}{STATE === 'error' ? ', the server refuses' : ''}</p>
      <SceneCopyDialog kind={kind} sourceName="Crypt" tableName="Lantern Road" onClose={noop}
        onSubmit={async () => (STATE === 'error' ? 'A scene with that name already exists. Choose another name.' : null)} />
    </section>
  );
}

function Align() {
  const [applied, setApplied] = useState<string | null>(null);
  return (
    <>
      <Modal open onClose={noop} title="Fit the grid" icon={Grid3x3} size="xl" fitViewport>
        <GridAlign imageUrl={STATE === 'error' ? '/missing-picture.png' : PICTURE} gridType="square" cellsAcross={20} onApply={(r) => setApplied(JSON.stringify(r))} onCancel={noop} />
      </Modal>
      <p className="text-sm text-ink-muted">Align on map{STATE === 'error' ? ', the picture does not load' : ''}. {applied ?? ''}</p>
    </>
  );
}

const INDEX: Array<[string, string]> = [
  ['manager, filled', '?c=manager'], ['manager, empty', '?c=manager&state=empty'], ['manager, long', '?c=manager&state=long'], ['manager, error', '?c=manager&state=error'],
  ['manager, templates', '?c=manager&open=templates'], ['duplicate', '?c=manager&open=duplicate'], ['save as template', '?c=manager&open=template'], ['create', '?c=manager&open=create'],
  ['edit', '?c=manager&open=edit'], ['move', '?c=manager&open=move'], ['delete', '?c=manager&open=delete'], ['copy dialog', '?c=copy'], ['copy dialog, refused', '?c=copy&state=error'], ['align', '?c=align'], ['align, error', '?c=align&state=error'],
];

export default function Scenes() {
  return (
    <Table>
      <Page title="Scenes (dev)">
        {(!ONLY || ONLY === 'manager') && <Manager />}
        {ONLY === 'copy' && <Copy />}
        {ONLY === 'align' && <Align />}
        {!ONLY && (
          <nav aria-label="States" className="text-sm text-ink-muted">
            <p className="mb-2">States</p>
            <ul className="flex flex-col gap-1">{INDEX.map(([name, q]) => <li key={q}><a className="underline" href={`/dev/scenes${q}`}>{name}</a></li>)}</ul>
          </nav>
        )}
      </Page>
    </Table>
  );
}
