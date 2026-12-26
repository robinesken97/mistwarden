// Added for Mistwarden on 2026-12-23.
// The content of the sketches of the Notes and Session panels (leiste-neu 2a to 2e, 3a, 3b), for /dev/themes-table?sketch.

const DAY = (month: number, day: number, time = '12:00') => new Date(`2026-${month}-${String(day).padStart(2, '0')}T${time}:00`).toISOString();
/** Today at `time`, as the sketch's "Today 20:12". */
const today = (time: string) => { const [h, m] = time.split(':').map(Number); const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };

const TEXT: Record<string, string> = {
  salt: 'Found on the pier and on the chapel door: a ring of white salt, about a hand wide.\n\n## What we know\n\n- The same mark in both places.\n- The ferry keeper looked away when we asked.\n\n## Next\n\nAsk Mayor Marsh about the old chapel.',
  warn: 'Do not take the ferry after dusk. The lights under the water are not lanterns.',
  s12: '## Recap\n\nWe took the night ferry and found the salt mark on the chapel door.\n\n## Happened\n\nEdda Marsh hired us to find the three missing boats.\n\n## Loose ends\n\nWho rang the bell under the water?',
};

const note = (id: string, title: string, updatedAt: string, folder: string | null = null, more: object = {}) =>
  ({ id, title, createdAt: updatedAt, updatedAt, folder, kind: 'note', ...more });

export const sketchNotes = (dm: boolean) => dm
  ? {
    folders: ['Secrets', 'Villains'],
    notes: [
      note('prep', 'Prep for session 13', today('18:30')), note('s12', 'Session 12, 14 Dec 2026', DAY(12, 14), null, { kind: 'session' }),
      note('bell', 'Who rang the bell', DAY(12, 12), 'Secrets'), note('keeper', 'What the keeper hides', DAY(12, 7), 'Secrets'),
      note('cult', 'The salt circle', today('17:05'), 'Villains'), note('marsh', 'Edda Marsh', DAY(11, 30), 'Villains'),
    ],
  }
  : {
    folders: ['Clues', 'People'],
    notes: [
      note('shop', 'Shopping list', today('20:12')), note('s12', 'Session 12, 14 Dec 2026', DAY(12, 14), null, { kind: 'session' }),
      note('warn', 'The keeper\u2019s warning', DAY(12, 12), null, { kind: 'lore', fromGm: true, shared: true }),
      note('lights', 'Lights under the water', today('19:55'), 'Clues'), note('salt', 'The salt mark', DAY(12, 14), 'Clues'),
      note('edda', 'Edda Marsh, mayor', DAY(12, 7), 'People'), note('ferry', 'The ferry keeper', DAY(12, 7), 'People'), note('bren', 'Innkeeper Bren', DAY(11, 30), 'People'),
    ],
  };

export const sketchNote = (dm: boolean, id: string) => {
  const found = sketchNotes(dm).notes.find((n) => n.id === id);
  return found && { note: { ...found, content: TEXT[id] ?? 'A note.' } };
};

const ended = (n: number, month: number, day: number, minutes: number, notes: string | null = null) => ({
  id: `sk-${n}`, sessionNumber: n, startedAt: DAY(month, day, '18:00'), endedAt: new Date(new Date(DAY(month, day, '18:00')).getTime() + minutes * 60_000).toISOString(), notes,
});
export const SKETCH_SESSIONS = [
  ended(12, 12, 14, 220, 'The party crossed on the night ferry, found the salt mark on the chapel door and met Mayor Marsh. Still open: who rang the bell under the water.'),
  ended(11, 12, 7, 245), ended(10, 11, 30, 180), ended(9, 11, 16, 150),
];

const VIBE = {
  enabled: true,
  periods: [
    { name: 'Dawn', hue: '#E8B4C8', filter: 'brightness(0.92) saturate(0.95) hue-rotate(-5deg)', audio: null, picture: 'day' },
    { name: 'Day', hue: '#FFFFFF', filter: 'brightness(1.0) saturate(1.0)', audio: null, picture: 'day' },
    { name: 'Dusk', hue: '#FF9966', filter: 'brightness(0.85) saturate(1.1)', audio: null, picture: 'day' },
    { name: 'Night', hue: '#1A1A2E', filter: 'brightness(0.60) saturate(0.70) contrast(1.10)', audio: null, picture: 'night', lightsDecide: true },
  ],
};

const extra = (name: string) => ({ name, hue: '#FFFFFF', filter: 'brightness(1.0)', audio: null, picture: 'day' });
/** The drafts of sketch d-list, in the order the server sends them; ages are counted from now. */
export const sketchDrafts = () => [
  ['Jonas', 'backstory', 2, 'Odo of the quay', 'Odo grew up between the nets and the toll house. When the ferry took his brother, he swore to learn what waits under the water.'],
  ['Mira', 'session-summary', 8, null, 'The ferry crossed at night.'],
  ['Lukas', 'backstory', 24, null, 'A toll keeper with a long memory.'],
].map(([name, kind, days, label, text], i) => ({ id: `d${i}`, kind, label, text, createdAt: new Date(Date.now() - (days as number) * 86_400_000).toISOString(), user: { id: `u${i}`, displayName: name } }));

export const sketchVibe = (state: string | null) => {
  const [dawn, day, dusk, night] = VIBE.periods;
  return { enabled: state !== 'off', periods: state === 'many' ? [dawn, day, dusk, extra('Witching hour'), night, extra('Moonless night')] : VIBE.periods };
};

/** The running session of the sketch: number 13, since 19:05, 1:24:05 on the clock (the page's clock stands there). */
export const sketchSession = () => {
  const startedAt = today('19:05');
  const at = new Date(startedAt).getTime() + 5_045_000;
  Date.now = () => at;
  return { id: 'sk-13', sessionNumber: 13, startedAt };
};

/**
 * ?press=Sessions,Session 12,~text: presses, one after another, the button, tab or row of that name (its label, else its
 * text) once it is there; ~text types into the search field, else the text field (of the dialog in front), >name right clicks, ^top and ^end scroll to the opened row's head or foot (with no opened row, to the box's). So a picture or a compare can open a state.
 */
export function pressThrough(steps: string[]): () => void {
  let timer = 0;
  let tries = 0;
  const names = (el: HTMLElement) => [el.getAttribute('aria-label'), el.textContent].map((s) => s?.trim() ?? '');
  const next = (left: string[]) => {
    const [step, ...rest] = left;
    // The compare waits for this, by its selector.
    if (step === undefined) { document.body.dataset.pressed = ''; return; }
    timer = window.setTimeout(() => {
      // An open dialog is in front: only its own buttons.
      const scope = [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].pop() ?? document;
      const all = [...scope.querySelectorAll<HTMLElement>('button, [role=tab], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=option], [role=button]')];
      const typed = step.startsWith('~') ? (scope.querySelector<HTMLInputElement>('input[type=search]') ?? scope.querySelector<HTMLTextAreaElement>('textarea')) : null;
      // >name is a right click: a group head's menu.
      const menu = step.startsWith('>') ? step.slice(1) : null;
      const want = menu ?? step;
      if (step === '^top' || step === '^end') {
        // The opened row's head or foot at the edge of its scrolling box, as the sketch's opened windows stand. Again
        // whenever the box changes size: a compare makes the window taller once the page is quiet.
        const row = scope.querySelector<HTMLElement>('[data-open]');
        let box = row?.parentElement;
        while (box && getComputedStyle(box).overflowY !== 'auto') box = box.parentElement;
        box ??= [...scope.querySelectorAll<HTMLElement>('*')].find((el) => getComputedStyle(el).overflowY === 'auto' && el.scrollHeight > el.clientHeight && el.checkVisibility({ visibilityProperty: true }));
        if (box) {
          const at = box;
          const watch = new ResizeObserver(() => {
            if (!row) at.scrollTop = step === '^top' ? 0 : at.scrollHeight;
            else at.scrollTop += step === '^top'
              ? row.getBoundingClientRect().top - at.getBoundingClientRect().top + 8
              : row.getBoundingClientRect().bottom - at.getBoundingClientRect().bottom + 6;
          });
          // The box and what it holds: the window a compare makes taller, and text that arrives later.
          [at, ...at.children].forEach((el) => watch.observe(el));
        }
        tries = 0;
        next(rest);
        return;
      }
      const hit = step.startsWith('~') ? typed : all.find((el) => names(el).includes(want)) ?? all.find((el) => names(el).some((n) => n.startsWith(want)));
      if (!hit) { if (tries++ < 20) next(left); return; }
      if (typed) {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(typed), 'value')!.set!.call(typed, step.slice(1));
        typed.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (menu) hit.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: hit.getBoundingClientRect().x, clientY: hit.getBoundingClientRect().bottom }));
      else hit.click();
      tries = 0;
      next(rest);
    }, 350);
  };
  timer = window.setTimeout(() => next(steps), 600);
  return () => window.clearTimeout(timer);
}
