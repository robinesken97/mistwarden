import { describe, it, expect } from 'vitest';
import { tierAt, isSeen, isSeenToken, perceivesInvisible, sensesOf, type Viewer, type Lit, type RulePolygon, type RulePoint } from '../visibilityRule';

// Axis-aligned rectangle polygons and a plain containment test stand in for
// the raycaster: the rule only ever asks "is this point inside".
const rect = (x1: number, y1: number, x2: number, y2: number): RulePolygon => ({
  points: [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }],
});
const inside = (p: RulePoint, poly: RulePolygon) => {
  if (poly.points.length < 3) return false;
  const xs = poly.points.map((q) => q.x);
  const ys = poly.points.map((q) => q.y);
  return p.x >= Math.min(...xs) && p.x <= Math.max(...xs) && p.y >= Math.min(...ys) && p.y <= Math.max(...ys);
};

const WHOLE = rect(0, 0, 1000, 1000);
const viewer = (over: Partial<Viewer> = {}): Viewer => ({ cx: 100, cy: 100, sight: WHOLE, darkvisionPx: 0, selfPx: 25, ...over });
const torch = (over: Partial<Lit> = {}): Lit => ({ cx: 500, cy: 500, reach: WHOLE, brightPx: 100, dimPx: 200, ...over });

describe('tierAt', () => {
  it('is dark outside every viewer\'s line of sight, however lit', () => {
    const v = viewer({ sight: rect(0, 0, 200, 200) });
    expect(tierAt({ x: 500, y: 500 }, [v], [torch()], false, inside)).toBe('dark');
    expect(tierAt({ x: 500, y: 500 }, [v], [torch()], true, inside)).toBe('dark');
    expect(tierAt({ x: 500, y: 500 }, [], [torch()], true, inside)).toBe('dark');
  });

  it('is bright everywhere in sight under global illumination', () => {
    expect(tierAt({ x: 900, y: 900 }, [viewer()], [], true, inside)).toBe('bright');
  });

  it('a viewer\'s own square is dim, with no light and no darkvision', () => {
    expect(tierAt({ x: 110, y: 110 }, [viewer()], [], false, inside)).toBe('dim');
    expect(tierAt({ x: 140, y: 100 }, [viewer()], [], false, inside)).toBe('dark');
  });

  it('darkvision shows the dark as dim, out to its radius', () => {
    const v = viewer({ darkvisionPx: 300 });
    expect(tierAt({ x: 350, y: 100 }, [v], [], false, inside)).toBe('dim');
    expect(tierAt({ x: 450, y: 100 }, [v], [], false, inside)).toBe('dark');
  });

  it('bright light is bright, dim light is dim, beyond the dim radius is dark', () => {
    expect(tierAt({ x: 550, y: 500 }, [viewer()], [torch()], false, inside)).toBe('bright');
    expect(tierAt({ x: 650, y: 500 }, [viewer()], [torch()], false, inside)).toBe('dim');
    expect(tierAt({ x: 750, y: 500 }, [viewer()], [torch()], false, inside)).toBe('dark');
  });

  it('a light reaches only where its own polygon says: not through its walls', () => {
    const lamp = torch({ reach: rect(400, 400, 600, 600) });
    expect(tierAt({ x: 650, y: 500 }, [viewer()], [lamp], false, inside)).toBe('dark');
  });

  it('two dim lights make bright, and darkvision in dim light makes bright', () => {
    const a = torch({ cx: 500, cy: 500 });
    const b = torch({ cx: 800, cy: 500 });
    expect(tierAt({ x: 650, y: 500 }, [viewer()], [a, b], false, inside)).toBe('bright');
    const dv = viewer({ darkvisionPx: 1000 });
    expect(tierAt({ x: 650, y: 500 }, [dv], [a], false, inside)).toBe('bright');
  });

  it('isSeen is anything but dark', () => {
    expect(isSeen({ x: 110, y: 110 }, [viewer()], [], false, inside)).toBe(true);
    expect(isSeen({ x: 900, y: 900 }, [viewer()], [], false, inside)).toBe(false);
  });
});

describe('magical darkness', () => {
  // A square of darkness from (300,50) to (400,150): the viewer at (100,100) looks along y = 100 into it.
  const dark = (p: RulePoint) => p.x >= 300 && p.x <= 400 && p.y >= 50 && p.y <= 150;
  const dv = viewer({ darkvisionPx: 600 });
  const at = (x: number, y: number, v = dv, lights: Lit[] = [], gi = false) => tierAt({ x, y }, [v], lights, gi, inside, dark);

  it('is the same as no darkness where there is none', () => {
    expect(tierAt({ x: 250, y: 100 }, [dv], [], false, inside, undefined)).toBe('dim');
    expect(at(250, 100)).toBe('dim');
    expect(at(250, 100, viewer())).toBe('dark');
  });

  it('darkvision shows nothing inside it', () => {
    expect(at(350, 100)).toBe('dark');
  });

  it('darkvision does not see through it, though the point is in range and in sight', () => {
    expect(at(500, 100)).toBe('dark');
    expect(at(500, 300)).toBe('dim');
  });

  it('a viewer inside it makes nothing out by darkvision, but knows where it stands', () => {
    const inDark = viewer({ cx: 350, cy: 100, darkvisionPx: 600 });
    expect(at(360, 100, inDark)).toBe('dim');
    expect(at(500, 100, inDark)).toBe('dark');
    expect(at(250, 100, inDark)).toBe('dark');
  });

  it('light does not illuminate it, but lights what lies beyond', () => {
    const lamp = torch({ cx: 500, cy: 100, brightPx: 400, dimPx: 500 });
    expect(at(350, 100, viewer(), [lamp])).toBe('dark');
    expect(at(550, 100, viewer(), [lamp])).toBe('bright');
  });

  it('a light inside it is smothered', () => {
    const lamp = torch({ cx: 350, cy: 100, brightPx: 400, dimPx: 500 });
    expect(at(250, 100, viewer(), [lamp])).toBe('dark');
  });

  it('global illumination does not reach it', () => {
    expect(at(350, 100, viewer(), [], true)).toBe('dark');
    expect(at(500, 100, viewer(), [], true)).toBe('bright');
  });

  it('isSeen follows', () => {
    expect(isSeen({ x: 350, y: 100 }, [dv], [], false, inside, dark)).toBe(false);
    expect(isSeen({ x: 250, y: 100 }, [dv], [], false, inside, dark)).toBe(true);
  });
});

describe('senses beyond darkvision', () => {
  // The same square of darkness; the viewer at (100,100) looks along y = 100 into it.
  const dark = (p: RulePoint) => p.x >= 300 && p.x <= 400 && p.y >= 50 && p.y <= 150;
  const walled = rect(0, 0, 250, 1000); // a wall at x = 250: nothing past it in line of sight
  const at = (x: number, y: number, v: Viewer, withDark = true, gi = false) => tierAt({ x, y }, [v], [], gi, inside, withDark ? dark : undefined);

  it('sensesOf reads the token fields, in px, and ignores what is not a positive number or a true flag', () => {
    expect(sensesOf({ sightRadius: 2, effectSightRadius: 5, blindsightRadius: 3, truesightRadius: 4, seesInvisible: true, ignoresMagicalDarkness: true }, 50))
      .toEqual({ darkvisionPx: 250, blindsightPx: 150, truesightPx: 200, seesInvisible: true, ignoresDark: true });
    expect(sensesOf({ blindsightRadius: -1, truesightRadius: 'far', seesInvisible: 1, ignoresMagicalDarkness: 'yes' }, 50))
      .toEqual({ darkvisionPx: 0, blindsightPx: 0, truesightPx: 0, seesInvisible: false, ignoresDark: false });
  });

  it('blindsight sees within its radius through a wall, in the dark and in magical darkness, dim, not beyond', () => {
    const v = viewer({ sight: walled, blindsightPx: 300 });
    expect(at(350, 100, v)).toBe('dim');
    expect(at(350, 100, v, false)).toBe('dim');
    expect(at(450, 100, v)).toBe('dark');
    expect(at(350, 100, viewer({ sight: walled }))).toBe('dark');
  });

  it('blindsight never makes ground brighter than sight does', () => {
    expect(at(150, 100, viewer({ blindsightPx: 300 }), false, true)).toBe('bright');
  });

  it('truesight sees within its radius in the dark and in magical darkness, in line of sight only', () => {
    const v = viewer({ truesightPx: 300 });
    expect(at(350, 100, v)).toBe('dim');
    expect(at(350, 100, v, false)).toBe('dim');
    expect(at(450, 100, v)).toBe('dark');
    expect(at(350, 100, viewer({ sight: walled, truesightPx: 300 }))).toBe('dark');
  });

  it('darkvision works in magical darkness for a viewer that ignores it: inside, through, standing in it', () => {
    const v = viewer({ darkvisionPx: 600, ignoresDark: true });
    expect(at(350, 100, v)).toBe('dim');
    expect(at(500, 100, v)).toBe('dim');
    expect(at(500, 100, viewer({ darkvisionPx: 600 }))).toBe('dark');
    expect(at(500, 100, viewer({ cx: 350, cy: 100, darkvisionPx: 600, ignoresDark: true }))).toBe('dim');
  });

  it('ignoring magical darkness gives no sight where there is no darkvision, and no global light inside it', () => {
    expect(at(350, 100, viewer({ ignoresDark: true }))).toBe('dark');
    expect(at(350, 100, viewer({ darkvisionPx: 600, ignoresDark: true }), true, true)).toBe('dim');
  });

  it('perceivesInvisible: the flag, truesight or blindsight within their radius', () => {
    const p = { x: 300, y: 100 };
    expect(perceivesInvisible(viewer(), p)).toBe(false);
    expect(perceivesInvisible(viewer({ darkvisionPx: 600, ignoresDark: true }), p)).toBe(false);
    expect(perceivesInvisible(viewer({ seesInvisible: true }), p)).toBe(true);
    expect(perceivesInvisible(viewer({ truesightPx: 300 }), p)).toBe(true);
    expect(perceivesInvisible(viewer({ truesightPx: 100 }), p)).toBe(false);
    expect(perceivesInvisible(viewer({ blindsightPx: 250 }), p)).toBe(true);
  });

  it('an invisible creature is seen only by the viewers that perceive it, and only where the rule sees it', () => {
    const p = { x: 300, y: 100 };
    const seeIt = (vs: Viewer[], gi = true, withDark = false) => isSeenToken(p, true, vs, [], gi, inside, withDark ? dark : undefined);
    expect(seeIt([viewer()])).toBe(false);
    expect(isSeenToken(p, false, [viewer()], [], true, inside)).toBe(true);
    expect(seeIt([viewer({ seesInvisible: true })])).toBe(true);
    // One who sees it in the light counts, though another who sees invisible stands behind a wall.
    expect(seeIt([viewer({ sight: walled, seesInvisible: true }), viewer()])).toBe(false);
    // Seeing invisible is not seeing in the dark, nor in magical darkness.
    expect(seeIt([viewer({ seesInvisible: true })], false)).toBe(false);
    expect(seeIt([viewer({ seesInvisible: true })], true, true)).toBe(false);
    expect(seeIt([viewer({ truesightPx: 300 })], false, true)).toBe(true);
  });
});
