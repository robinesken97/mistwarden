// Draws the show with three.js on its own clear canvas over the map. Loaded with the first roll.
import {
  AdditiveBlending, AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Points, PointsMaterial, Scene, ShadowMaterial, WebGLRenderer, type Texture,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { add, mul, type Face } from './geometry';
import { seeded } from './plan';
import type { DiceView } from './layer';
import { device } from './mode';
import { crackPicture, facePictures, roundedBody, softSpot } from './mesh';
import { bodyOf, support } from './throw';
import { CAMERA, DISTANCE, FULL_WIDTH, lookAt, type Played, type ShownDie } from './timeline';

const GOLD = '255,196,92';
const SPARKS = 34;
const SHADOW = 0.3;
/** WebGL worked out by the processor: the light of the room alone would freeze the whole table for seconds. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|software|offscreen/i;

interface Drawn { group: Group; body: Mesh<BufferGeometry, MeshStandardMaterial>; spot: Mesh<PlaneGeometry, MeshBasicMaterial>; crack: Mesh<PlaneGeometry, MeshBasicMaterial> | null; color: Color }

const bodyLook = (p: { map: Texture; depth: Texture }) => ({ map: p.map, emissiveMap: p.map, bumpMap: p.depth, bumpScale: 4, roughnessMap: p.depth, roughness: 1, metalness: 0.06 });

export function createThreeView(host: HTMLElement): DiceView {
  // Asked once per page: the view is let go after a rest and built again with the next roll.
  if (device.software) throw new Error('Software WebGL');
  const canvas = document.createElement('canvas');
  canvas.className = 'dice-gl';
  // Throws without WebGL, and below without a graphics card; the simple view then takes over.
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  const gl = renderer.getContext(), named = gl.getExtension('WEBGL_debug_renderer_info');
  if (SOFTWARE.test(String(gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))) {
    device.software = true;
    renderer.dispose();
    renderer.forceContextLoss();
    throw new Error('Software WebGL');
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  host.append(canvas);

  const scene = new Scene();
  const light = new PMREMGenerator(renderer);
  const room = light.fromScene(new RoomEnvironment(), 0.05);
  light.dispose();
  scene.environment = room.texture;
  scene.environmentIntensity = 0.5;
  const camera = new PerspectiveCamera(30, 1, 10, 4000);
  camera.position.set(...CAMERA);
  camera.lookAt(0, 0, 0);
  scene.add(new AmbientLight(0xffffff, 0.2));
  const sun = new DirectionalLight(0xfff1dc, 2.1);
  // From the side, not opposite the camera: there every die lying flat would flash white.
  sun.position.set(-430, 60, 570);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 5;
  Object.assign(sun.shadow.camera, { near: 1, far: 1600, left: -560, right: 560, top: 560, bottom: -560 });
  scene.add(sun);
  const shade = new ShadowMaterial({ opacity: SHADOW, depthWrite: false });
  const floor = new Mesh(new PlaneGeometry(4000, 4000), shade);
  floor.receiveShadow = true;
  floor.renderOrder = -2;
  scene.add(floor);

  const plane = new PlaneGeometry(1, 1);
  const dark = softSpot('0,0,0'), gold = softSpot(GOLD);
  const glow = new Mesh(plane, new MeshBasicMaterial({ map: gold, transparent: true, depthWrite: false, blending: AdditiveBlending }));
  glow.renderOrder = -1;
  glow.quaternion.copy(camera.quaternion);
  const sparkPlaces = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(SPARKS * 3), 3));
  const sparks = new Points(sparkPlaces, new PointsMaterial({ map: gold, size: 15, transparent: true, depthWrite: false, blending: AdditiveBlending, color: 0xffe2a8 }));
  sparks.frustumCulled = false;
  glow.visible = sparks.visible = false;
  scene.add(glow, sparks);

  // One of each kind of material for as long as the view lives: their programs are built once, while it loads, and not in the middle of
  // the first 1 or after every roll (a material's program goes with its last user).
  const kept = [
    new MeshStandardMaterial(bodyLook({ map: dark, depth: dark })), new MeshStandardMaterial({ ...bodyLook({ map: dark, depth: dark }), transparent: true }),
    new MeshBasicMaterial({ map: dark, transparent: true, depthWrite: false, alphaTest: 1 }),
  ].map((material) => new Mesh(plane, material));
  for (const mesh of kept) { mesh.visible = false; scene.add(mesh); }
  renderer.compile(scene, camera);

  const geometries = new Map<string, BufferGeometry>();
  const pictures = new Map<string, { map: Texture; depth: Texture }>();
  let crackMap: Texture | null = null;
  let drawn: Drawn[] = [];
  let play: Played | null = null;
  let fly: { x: number; y: number; z: number; size: number }[] = [];
  let size = '';

  const cached = <T,>(map: Map<string, T>, key: string, make: () => T): T => {
    let made = map.get(key);
    if (!made) map.set(key, (made = make()));
    return made;
  };

  function drawDie(die: ShownDie, scale: number, color: string, ink: string, cracked: boolean, random: () => number): Drawn {
    const geometry = cached(geometries, `${die.kind}/${scale}`, () => roundedBody(die.kind, scale));
    const picture = cached(pictures, `${die.kind}/${color}/${die.labels[1]}${die.kind === 4 ? `/${die.face}` : ''}`, () => facePictures(die.kind, die.labels, color, ink, die.face));
    const body = new Mesh(geometry, new MeshStandardMaterial(bodyLook(picture)));
    body.castShadow = true;
    const group = new Group().add(body);
    const spot = new Mesh(plane, new MeshBasicMaterial({ map: dark, transparent: true, depthWrite: false }));
    spot.renderOrder = -1;
    scene.add(group, spot);
    let crack: Drawn['crack'] = null;
    if (cracked) {
      const face: Face = bodyOf(die.kind, scale).faces[die.face];
      crackMap ??= crackPicture(random);
      crack = new Mesh(plane, new MeshBasicMaterial({ map: crackMap, transparent: true, depthWrite: false, alphaTest: 1 }));
      // From beside the number, so that it stays readable.
      crack.position.set(...add(add(face.c, mul(face.n, 0.35)), add(mul(face.u, face.R * 0.26), mul(face.v, face.R * -0.27))));
      crack.scale.setScalar(face.R * 2.5);
      crack.lookAt(...add(face.c, mul(face.n, 10)));
      group.add(crack);
    }
    return { group, body, spot, crack, color: new Color(1, 1, 1) };
  }

  function clear(): void {
    for (const d of drawn) {
      scene.remove(d.group, d.spot);
      d.body.material.dispose();
      d.spot.material.dispose();
      d.crack?.material.dispose();
    }
    drawn = [];
    play = null;
    glow.visible = sparks.visible = false;
    renderer.render(scene, camera);
  }

  return {
    build(next, color, ink) {
      clear();
      play = next;
      const random = seeded(`look/${next.show.seed}`);
      drawn = next.show.dice.map((die) => drawDie(die, next.show.scale, color, ink, next.show.mood === 'fumble' && die.kept && die.kind === 20, random));
      fly = Array.from({ length: SPARKS }, () => { const a = random() * 6.283, v = 130 + random() * 260; return { x: Math.cos(a) * v, y: Math.sin(a) * v, z: 60 + random() * 260, size: random() }; });
    },
    frame(ms, { width, height, center, target, alpha }) {
      if (!play || !width || !height) return;
      const zoom = Math.min(1, width / FULL_WIDTH);
      const key = `${width}x${height}/${center.x},${center.y}`;
      if (size !== key) {
        size = key;
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.fov = (2 * Math.atan(height / 2 / (DISTANCE * zoom)) * 180) / Math.PI;
        camera.setViewOffset(width, height, width / 2 - center.x, height / 2 - center.y, width, height);
      }
      const { show, leaveAt } = play;
      const goal = { x: (target.x - center.x) / zoom, y: (target.y - center.y) / zoom };
      shade.opacity = SHADOW * alpha * (1 - Math.max(0, Math.min(1, (ms - leaveAt) / 160)));
      glow.visible = sparks.visible = false;
      drawn.forEach((d, i) => {
        const die = show.dice[i];
        const look = lookAt(play as Played, i, ms, goal);
        const a = look.alpha * alpha;
        d.group.position.set(...look.p);
        d.group.quaternion.set(...look.q);
        d.group.scale.setScalar(look.size);
        d.group.visible = a > 0.01;
        d.body.castShadow = a > 0.6;
        const m = d.body.material;
        if (m.transparent !== a < 1) { m.transparent = a < 1; m.needsUpdate = true; }
        m.opacity = a;
        m.color.setRGB(1 - 0.8 * look.dark, 1 - 0.82 * look.dark, 1 - 0.76 * look.dark);
        m.envMapIntensity = 1 - 0.6 * look.dark;
        m.emissive.setRGB(0.55 * look.glow, 0.42 * look.glow, 0.12 * look.glow);
        if (d.crack) { d.crack.visible = look.dark > 0; d.crack.material.alphaTest = Math.max(0.05, 1 - look.dark); d.crack.material.opacity = a; }
        // The soft dark right under the die: small and strong when it touches, wide and faint when it is high.
        const high = Math.max(0, look.p[2] - support(bodyOf(die.kind, show.scale), look.q));
        d.spot.position.set(look.p[0], look.p[1], 0.5);
        d.spot.scale.setScalar(show.scale * (2.5 + high / 70));
        d.spot.material.opacity = (a * 0.62 * shade.opacity) / SHADOW / (1 + high / 45);
        if (show.mood === 'crit' && die.kept && look.glow > 0) {
          glow.visible = sparks.visible = true;
          glow.position.copy(d.group.position).addScaledVector(camera.position, -0.05);
          glow.scale.setScalar(show.scale * (4.6 + 1.6 * look.glow));
          glow.material.opacity = 0.85 * look.glow * alpha;
          const t = (ms - play!.lifts[i]) / 1000;
          const places = sparkPlaces.attributes.position;
          const slow = 1 - Math.exp(-3.2 * t);
          fly.forEach((s, k) => places.setXYZ(k, look.p[0] + (s.x * slow) / 2.2, look.p[1] + (s.y * slow) / 2.2 - 40 * t * t, look.p[2] + (s.z * slow) / 2.2 - 160 * t * t * s.size));
          places.needsUpdate = true;
          sparks.material.opacity = Math.max(0, 1 - t / 0.75) * alpha;
          sparks.material.size = 13 * (1 - 0.5 * Math.min(1, t / 0.75));
        }
      });
      renderer.render(scene, camera);
    },
    clear,
    destroy() {
      clear();
      for (const g of geometries.values()) g.dispose();
      for (const p of pictures.values()) { p.map.dispose(); p.depth.dispose(); }
      crackMap?.dispose();
      for (const mesh of kept) mesh.material.dispose();
      for (const t of [dark, gold]) t.dispose();
      room.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
