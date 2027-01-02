// Ported for Mistwarden on 2026-11-27 from the author's earlier mistwarden-vtt (apps/client/src/dice), same author.
// Simple dice view using CSS 3D: the same throw and the same show as in the 3D view, with flat bodies and without a second
// WebGL context (fallback and 'simple' in the settings).
import { dot, norm, type Vec } from './geometry';
import type { DiceView } from './layer';
import { faceNumbers } from './numbers';
import { bodyOf, rotate, support, type Body } from './throw';
import { DISTANCE, FULL_WIDTH, lookAt, TILT, type Played } from './timeline';

const LIGHT = norm([-0.6, 0.08, 0.8]);

interface CssDie { body: Body; box: HTMLElement; faces: HTMLElement[]; shadow: HTMLElement; glow: HTMLElement | null }

const div = (className: string, parent: HTMLElement) => {
  const el = document.createElement('div');
  el.className = className;
  parent.append(el);
  return el;
};
/** Three axes and a place as CSS has them, column by column. */
const matrix = (x: Vec, y: Vec, z: Vec, p: Vec) => `matrix3d(${[...x, 0, ...y, 0, ...z, 0, ...p, 1].map((v) => v.toFixed(4)).join(',')})`;
const C = Math.cos(TILT), S = Math.sin(TILT);
/** The camera's own axes: seen from the table they turn a flat thing to the viewer, seen from the screen they lay the table down. */
const VIEW: [Vec, Vec, Vec] = [[1, 0, 0], [0, -C, -S], [0, -S, C]];

export function createCssView(host: HTMLElement): DiceView {
  const stage = div('dice-css', host), table = div('dice-css-table', stage);
  let dice: CssDie[] = [];
  let play: Played | null = null;

  return {
    build(next, color, ink) {
      this.clear();
      play = next;
      dice = next.show.dice.map((die): CssDie => {
        const body = bodyOf(die.kind, next.show.scale);
        const shadow = div('dice-css-shadow', table);
        const glow = next.show.mood === 'crit' && die.kept ? div('dice-css-glow', table) : null;
        const box = div('dice-css-die', table);
        const faces = body.faces.map((f, i) => {
          const size = 2 * f.R + 2, el = div('dice-css-face', box);
          Object.assign(el.style, {
            width: `${size}px`, height: `${size}px`, left: `${-size / 2}px`, top: `${-size / 2}px`, background: color, color: ink,
            clipPath: `polygon(${f.loc.map(([x, y]) => `${(size / 2 + x).toFixed(2)}px ${(size / 2 - y).toFixed(2)}px`).join(',')})`,
            transform: matrix(f.u, [-f.v[0], -f.v[1], -f.v[2]], f.n, f.c),
          });
          for (const n of faceNumbers(die.kind, body.faces, die.labels, i, die.face)) {
            const number = div('dice-css-number', el);
            number.textContent = n.text;
            number.style.fontSize = `${n.size * f.R}px`;
            Object.assign(number.style, {
              left: `${size / 2 + n.x * f.R}px`, top: `${size / 2 - n.y * f.R}px`, opacity: n.faint ? '0.42' : '1',
              textDecoration: n.underlined ? 'underline' : 'none', transform: `translate(-50%, -50%) rotate(${n.turn}rad)`,
            });
          }
          return el;
        });
        return { body, box, faces, shadow, glow };
      });
    },
    frame(ms, { width, center, target, alpha }) {
      if (!play || !width) return;
      const zoom = Math.min(1, width / FULL_WIDTH), { scale } = play.show;
      stage.style.perspective = `${DISTANCE * zoom}px`;
      stage.style.perspectiveOrigin = `${center.x}px ${center.y}px`;
      table.style.left = `${center.x}px`;
      table.style.top = `${center.y}px`;
      table.style.transform = `scale3d(${zoom},${zoom},${zoom}) ${matrix(...VIEW, [0, 0, 0])}`;
      const goal = { x: (target.x - center.x) / zoom, y: (target.y - center.y) / zoom };
      const ground = Math.max(0, 1 - Math.max(0, ms - play.leaveAt) / 160);
      dice.forEach(({ body, box, faces, shadow, glow }, i) => {
        const look = lookAt(play as Played, i, ms, goal), a = look.alpha * alpha;
        const axes = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec[]).map((v) => rotate(look.q, v).map((c) => c * look.size) as Vec);
        box.style.transform = matrix(axes[0], axes[1], axes[2], look.p);
        faces.forEach((el, j) => {
          const light = 0.55 + 0.45 * Math.max(0, dot(rotate(look.q, body.faces[j].n), LIGHT));
          el.style.filter = `brightness(${(light * (1 - 0.72 * look.dark) * (1 + 0.5 * look.glow)).toFixed(3)})`;
          // On the faces, not on the die: see-through, a whole die would be drawn flat.
          el.style.opacity = a.toFixed(3);
        });
        const high = Math.max(0, look.p[2] - support(body, look.q));
        shadow.style.transform = `${matrix([1, 0, 0], [0, 1, 0], [0, 0, 1], [look.p[0], look.p[1], 0])} scale(${((scale * (2.7 + high / 70)) / 100).toFixed(3)})`;
        shadow.style.opacity = ((a * ground * 0.75) / (1 + high / 60)).toFixed(3);
        if (glow) {
          glow.style.transform = `${matrix(...VIEW, [look.p[0], look.p[1] + 50 * S, look.p[2] - 50 * C])} scale(${((scale * (4.6 + 1.6 * look.glow)) / 100).toFixed(3)})`;
          glow.style.opacity = (0.85 * look.glow * alpha).toFixed(3);
        }
      });
    },
    clear() {
      table.replaceChildren();
      dice = [];
      play = null;
    },
    destroy() {
      stage.remove();
    },
  };
}
