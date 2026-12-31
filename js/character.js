// Haris as a small 3D character. The torso, shorts, legs and head come from two
// SAM 3D reconstructions; the arms are modelled, because the photo has hands in pockets.
import * as T from './three.min.js';

const SKIN = 0xa87450, SHIRT = 0xe0dcd9;
const X = 2.45, Y = 1.95;                              // the scan is widened a little, for a rounder figure
const HIP = 0.78, HEAD = 2.75;                         // hip height, head scale
const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const mat = (color, roughness = 0.85) => new T.MeshStandardMaterial({ color, roughness });

function mesh(geo, material, parent, x = 0, y = 0, z = 0) {
  const m = new T.Mesh(geo, material);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
const load = async name => {
  const g = await new T.GLTFLoader().loadAsync(new URL(`../model/${name}.glb`, import.meta.url).href);
  let found; g.scene.traverse(o => { if (o.isMesh) found = o.geometry; });
  return found;
};

export async function createCharacter(canvas, size) {
  const [body, face, skinMap] = await Promise.all([load('body'), load('head'),
    new T.TextureLoader().loadAsync(new URL('../model/head.webp', import.meta.url).href)]);
  skinMap.colorSpace = T.SRGBColorSpace; skinMap.flipY = false;

  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(size, size, false);
  const scene = new T.Scene();
  const cam = new T.OrthographicCamera(-2.543, 2.543, 4.737, -0.35, 0.1, 20);
  cam.position.set(0, 0.55, 8);
  cam.rotation.x = -0.06;
  scene.add(new T.HemisphereLight(0xffffff, 0xd2c4b6, 2.5));
  const sun = new T.DirectionalLight(0xfff4e6, 2.0);
  sun.position.set(-2.5, 4, 5);
  scene.add(sun);
  const M = { skin: mat(SKIN), shirt: new T.MeshStandardMaterial({ color: SHIRT, roughness: 0.95, side: T.DoubleSide }), hair: mat(0x1d1815, 0.9), white: mat(0xf6f1ec, 0.35), iris: mat(0x2a1710, 0.25), glint: mat(0xffffff, 0.2) };

  // Skeleton
  const bone = (parent, x, y, z = 0) => { const b = new T.Bone(); b.position.set(x, y, z); parent.add(b); return b; };
  const root = new T.Group(); scene.add(root);
  const hips = bone(root, 0, HIP), torso = bone(hips, 0, 0);
  const leg = s => { const a = bone(hips, s * 0.115, 0), b = bone(a, 0, -0.38); return { a, b }; };
  const LL = leg(1), LR = leg(-1);
  const bones = [hips, torso, LL.a, LL.b, LR.a, LR.b];

  // Scan to rig space, then blend every vertex between the bones near it.
  const p = body.attributes.position, c = body.attributes.color, k = new T.Color(), rgb = [], si = [], sw = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), x = p.getX(i);
    const up = smooth(-0.075, -0.035, y), down = smooth(-0.09, -0.21, y) , knee = smooth(-0.27, -0.32, y), left = smooth(-0.014, 0.014, x);
    p.setXYZ(i, x * X, (y + 0.5) * Y, p.getZ(i) * X);
    k.setRGB(c.getX(i), c.getY(i), c.getZ(i), T.SRGBColorSpace); rgb.push(k.r, k.g, k.b);
    const side = left > 0.5 ? 1 : 0, w = down * (down < 1 ? Math.max(left, 1 - left) : 1);
    si.push(up > 0 ? 1 : 0, side ? 2 : 4, side ? 3 : 5, 0);
    sw.push(up > 0 ? up : 0, up > 0 ? 0 : w * (1 - knee), up > 0 ? 0 : w * knee, up > 0 ? 1 - up : 1 - w);
  }
  body.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  body.setAttribute('skinIndex', new T.Uint16BufferAttribute(si, 4));
  body.setAttribute('skinWeight', new T.Float32BufferAttribute(sw, 4));
  body.computeVertexNormals();
  const skin = new T.SkinnedMesh(body, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: T.DoubleSide }));
  skin.frustumCulled = false;
  root.add(skin); scene.updateMatrixWorld(true);
  skin.bind(new T.Skeleton(bones));

  // Head, with one morph that lifts the corners of the mouth and the cheeks
  const neck = [[0.2, 0.8], [0.172, 0.86], [0.16, 0.94], [0.172, 1.04], [0.21, 1.16], [0, 1.18]];
  mesh(new T.LatheGeometry(neck.map(v => new T.Vector2(...v)), 32), M.skin, torso, 0.01, 0, -0.01).scale.z = 0.95;
  const yoke = [[0.2, 0.56], [0.262, 0.64], [0.288, 0.73], [0.265, 0.805], [0.215, 0.85], [0.19, 0.865]];   // shoulders and round collar
  mesh(new T.LatheGeometry(yoke.map(v => new T.Vector2(...v)).reverse(), 40), M.shirt, torso, 0.01, 0, 0).scale.z = 0.8;
  const collar = mesh(new T.TorusGeometry(0.192, 0.017, 10, 40), M.shirt, torso, 0.01, 0.865, 0); collar.rotation.x = Math.PI / 2; collar.scale.y = 0.88;
  const head = new T.Group(); head.position.set(0, 0.9, 0.02); torso.add(head);
  const roll = new T.Group(); roll.position.y = 0.6; head.add(roll);   // turns the head about its middle
  const fp = face.attributes.position, lift = [];
  for (let i = 0; i < fp.count; i++) {
    const x = fp.getX(i) + 0.006, y = fp.getY(i), front = smooth(0.05, 0.1, fp.getZ(i));
    const g = front * Math.exp(-(((Math.abs(x) - 0.052) / 0.022) ** 2) - (((y - 0.185) / 0.025) ** 2));
    lift.push(Math.sign(x) * 0.008 * g, 0.016 * g, 0.004 * g);
  }
  face.morphAttributes.position = [new T.Float32BufferAttribute(lift, 3)]; face.morphTargetsRelative = true;
  const smooth3 = T.mergeVertices((() => { const g = new T.BufferGeometry(); g.setAttribute('position', fp.clone()); g.setIndex(face.index.clone()); return g; })(), 1e-5);
  smooth3.computeVertexNormals();                      // normals shared across texture seams
  { const at = new Map(), q = smooth3.attributes, key = (a, i) => [a.getX(i), a.getY(i), a.getZ(i)].map(v => Math.round(v * 1e5)).join();
    for (let i = 0; i < q.position.count; i++) at.set(key(q.position, i), i);
    const n = []; for (let i = 0; i < fp.count; i++) { const j = at.get(key(fp, i)) ?? 0; n.push(q.normal.getX(j), q.normal.getY(j), q.normal.getZ(j)); }
    face.setAttribute('normal', new T.Float32BufferAttribute(n, 3)); }
  const skull = mesh(face, new T.MeshStandardMaterial({ map: skinMap, roughness: 0.9, side: T.DoubleSide }), roll, 0.01, -0.675, 0);
  skull.scale.setScalar(HEAD);

  // Clean eyes over the blurry ones of the scan
  const eyes = [], happy = [];
  for (const [x, z, turn] of [[-0.063, 0.139, -0.3], [0.05, 0.147, 0.22]]) {
    const e = new T.Group(); e.position.set(x, 0.273, z - 0.006); e.rotation.y = turn; skull.add(e);
    mesh(new T.SphereGeometry(0.026, 24, 18), M.white, e).scale.set(1, 0.66, 0.45);
    mesh(new T.SphereGeometry(0.0172, 20, 16), M.iris, e, 0, 0.001, 0.0065).scale.set(1, 1.05, 0.5);
    mesh(new T.SphereGeometry(0.0045, 10, 8), M.glint, e, 0.005, 0.007, 0.0135);
    const lid = mesh(new T.TorusGeometry(0.0255, 0.0038, 8, 20, Math.PI), M.hair, e, 0, 0.0005, 0.004); lid.scale.y = 0.72;
    eyes.push(e);
    const h = mesh(new T.TorusGeometry(0.023, 0.0058, 8, 20, Math.PI), M.hair, skull, x, 0.262, z + 0.006);
    h.rotation.y = turn; happy.push(h);
  }

  const ball = new T.Group(); scene.add(ball); ball.visible = false;
  mesh(new T.SphereGeometry(0.19, 28, 20), M.white, ball);
  for (const v of [[0, 1, 0], [0, -1, 0], ...[0, 1, 2, 3, 4].flatMap(i => { const a = i * 1.2566; return [[Math.cos(a) * 0.894, 0.447, Math.sin(a) * 0.894], [Math.cos(a + 0.628) * 0.894, -0.447, Math.sin(a + 0.628) * 0.894]]; })])
    mesh(new T.SphereGeometry(0.066, 12, 8), M.hair, ball, v[0] * 0.133, v[1] * 0.133, v[2] * 0.133);

  // Arms: rotation about x swings forward, about z lifts sideways.
  const arm = s => {
    const a = new T.Group(); a.position.set(s * 0.235, 0.735, 0.0); torso.add(a);
    const sleeve = [[0, 0.115], [0.06, 0.105], [0.105, 0.06], [0.122, 0], [0.13, -0.1], [0.142, -0.245], [0.13, -0.25], [0.11, -0.1]];
    mesh(new T.LatheGeometry(sleeve.map(v => new T.Vector2(...v)).reverse(), 28), M.shirt, a);
    mesh(new T.CapsuleGeometry(0.078, 0.26, 6, 16), M.skin, a, 0, -0.17, 0);
    const b = new T.Group(); b.position.y = -0.33; a.add(b);
    const fore = [[0, 0.075], [0.055, 0.06], [0.077, 0], [0.076, -0.08], [0.062, -0.2], [0.054, -0.27]];
    mesh(new T.LatheGeometry(fore.map(v => new T.Vector2(...v)).reverse(), 20), M.skin, b);
    mesh(new T.SphereGeometry(0.085, 20, 16), M.skin, b, 0, -0.32, 0.005).scale.set(0.72, 1.05, 1);
    const thumb = mesh(new T.CapsuleGeometry(0.024, 0.06, 4, 10), M.skin, b, -s * 0.02, -0.3, 0.075); thumb.rotation.x = -0.45;
    const fingers = mesh(new T.CapsuleGeometry(0.052, 0.05, 6, 14), M.skin, b, 0, -0.385, 0); fingers.scale.set(0.75, 1, 1.25);
    return { a, b };
  };
  const AL = arm(1), AR = arm(-1);

  // Pose = plain numbers, eased towards every frame so actions blend.
  const rest = { yaw: 0, spin: 0, lift: 0, bob: 0, lean: 0, tilt: 0, nod: 0, look: 0, squash: 1,
    al: 0, alz: 0.22, bl: -0.25, ar: 0, arz: 0.22, br: -0.25, ll: 0, kl: 0, lr: 0, kr: 0, smile: 0.55, happy: 0 };
  const now = { ...rest };

  function pose(s, t, k) {                              // k: progress 0..1 of one-shot actions
    const p = { ...rest }, S = Math.sin, w = t * 9;
    p.bob = 0.012 * S(t * 2.4);
    if (s.move === 'walk' || s.move === 'push' || s.move === 'pull') {
      const g = s.move === 'walk' ? 0.62 : 0.8, f = s.move === 'walk' ? w : t * 12;
      p.yaw = s.dir * 1.02;
      p.ll = -g * S(f); p.lr = g * S(f);
      p.kl = 0.9 * Math.max(0, S(f + 2.2)); p.kr = 0.9 * Math.max(0, -S(f + 2.2));
      p.al = 0.55 * S(f); p.ar = -0.55 * S(f); p.bl = p.br = -0.7;
      p.bob = 0.045 * Math.abs(S(f)); p.tilt = 0.04 * S(f); p.look = -s.dir * 0.42;
      if (s.move === 'push') Object.assign(p, { yaw: s.dir * 1.3, al: -1.5, ar: -1.42, bl: -0.12 + 0.1 * S(f), br: -0.12 - 0.1 * S(f), lean: 0.36, look: -s.dir * 0.25, nod: -0.2, smile: 0.8 });
      if (s.move === 'pull') Object.assign(p, { yaw: s.dir * 1.3, al: 1.0, ar: 1.1, bl: -0.1, br: -0.1, lean: 0.3, look: -s.dir * 0.3, smile: 0.8 });
    }
    if (s.move === 'air') Object.assign(p, { yaw: s.dir * 0.7, al: -2.4, ar: -2.4, ll: -0.7, lr: 0.5, kl: 1, kr: 0.9, smile: 1 });
    if (s.hover) { p.smile = 1; p.look = 0; if (s.move === 'idle') p.arz = 0.5; }
    if (s.act === 'wave') Object.assign(p, { yaw: 0, look: 0, ar: 0, arz: 2.55 + 0.35 * S(t * 13), br: -0.2, tilt: 0.1 * S(t * 5), smile: 1, happy: 1 });
    if (s.act === 'jump') {
      const h = S(Math.PI * k);
      Object.assign(p, { yaw: 0, spin: 2 * Math.PI * smooth(0.12, 0.88, k), lift: 0.62 * h, arz: 0.4 + 2 * h, alz: 0.4 + 2 * h, kl: 1.1 * h, kr: 1.1 * h, ll: -0.7 * h, lr: -0.7 * h, squash: 1 - 0.16 * Math.exp(-90 * k * k) - 0.16 * Math.exp(-90 * (1 - k) ** 2), smile: 1, happy: h > 0.3 ? 1 : 0 });
    }
    if (s.act === 'dance') {
      const b = S(t * 9);
      Object.assign(p, { yaw: 0.45 * S(t * 4.5), tilt: 0.16 * b, bob: 0.07 * Math.abs(b), arz: 1.5 + 0.8 * b, alz: 1.5 - 0.8 * b, br: -0.9, bl: -0.9, ll: -0.35 * Math.max(0, b), kl: 0.7 * Math.max(0, b), lr: -0.35 * Math.max(0, -b), kr: 0.7 * Math.max(0, -b), smile: 1, happy: 1 });
    }
    if (s.act === 'love') Object.assign(p, { yaw: 0, tilt: 0.12 * S(t * 4), al: -1.35, ar: -1.35, bl: -1.1, br: -1.1, alz: -0.35, arz: -0.35, smile: 1, happy: 1 });
    const env = smooth(0, 0.12, k) * (1 - smooth(0.88, 1, k));
    if (s.act === 'toss') { const up = smooth(0.1, 0.25, k) * (1 - smooth(0.75, 0.92, k)); Object.assign(p, { yaw: 0, look: 0, al: -0.3, ar: -0.3, alz: 0.4 + 2.2 * up, arz: 0.4 + 2.2 * up, bl: -0.2, br: -0.2, bob: -0.05 * env, smile: 1 }); }
    if (s.act === 'whirl') Object.assign(p, { yaw: 0, look: 0, alz: 1.35, arz: 1.35, tilt: k > 0.72 ? 0.13 * S(t * 7) : 0, smile: 0.9, happy: k > 0.72 ? 1 : 0 });
    if (s.act === 'balloon') Object.assign(p, { yaw: 0, look: 0, al: -0.9, ar: -0.9, bl: -1.9, br: -1.9, alz: 0.5, arz: 0.5, smile: 1 });
    if (s.act === 'bobble') Object.assign(p, { yaw: 0, look: 0, alz: 0.7, arz: 0.7, bl: -1.2, br: -1.2, smile: 1, happy: 1 });
    if (s.act === 'cheer') { const b = Math.abs(S(t * 10)); Object.assign(p, { yaw: 0, look: 0, al: -0.2, ar: -0.2, alz: 2.5 + 0.2 * b, arz: 2.5 + 0.2 * b, bob: 0.1 * b, kl: 0.25 * (1 - b), kr: 0.25 * (1 - b), ll: -0.12 * (1 - b), lr: -0.12 * (1 - b), smile: 1, happy: 1 }); }
    if (s.act === 'header') {                          // lean back, then through the ball
      const hit = smooth(0.34, 0.5, k) * (1 - smooth(0.7, 1, k)), back = smooth(0, 0.3, k) * (1 - smooth(0.34, 0.46, k));
      Object.assign(p, { yaw: s.dir * 1.25, look: 0, lean: -0.3 * back + 0.5 * hit, nod: -0.25 * back + 0.35 * hit, bob: -0.06 * back + 0.06 * hit, alz: 0.9, arz: 0.9, al: 0.7 * hit, ar: 0.7 * hit, ll: -0.35 * hit, lr: 0.3 * hit, kr: 0.4 * hit, smile: 0.9 });
    }
    if (!s.act && s.bounce !== null) { const b = s.bounce; p.alz = p.arz = 0.75; p.bob += 0.05 - 0.09 * b; p.nod = -0.06 - 0.12 * b; p.smile = 0.9; }
    if (!s.act && s.gaze && (s.move === 'idle' || s.move === 'walk')) {   // the head follows the pointer
      p.look = Math.max(-0.95, Math.min(0.95, s.gaze.x * 0.8 - p.yaw)); if (s.bounce === null) p.nod = s.gaze.y * 0.28;
    }
    return p;
  }

  // Head tricks: turn (about y), flip (about x), sway (about z), up (off the neck), size.
  const free = { turn: 0, flip: 0, sway: 0, up: 0, size: 1 }, still = { ...free };
  function trick(act, t, k) {
    const S = Math.sin, PI = Math.PI;
    if (act === 'toss') { const q = Math.max(0, Math.min(1, (k - 0.18) / 0.66)); return { ...still, up: 1.15 * 4 * q * (1 - q), flip: -2 * PI * smooth(0.1, 0.9, q), size: 1 - 0.07 * Math.exp(-(((k - 0.88) / 0.04) ** 2)) }; }
    if (act === 'whirl') return { ...still, turn: 6 * PI * smooth(0.08, 0.72, k), up: 0.1 * S(PI * smooth(0.05, 0.75, k)) };
    if (act === 'balloon') { const g = smooth(0.05, 0.55, k), d = smooth(0.66, 0.74, k); return { ...still, size: 1 + 0.5 * g * (1 - d) + 0.03 * S(t * 26) * g * (1 - d) - 0.14 * S(Math.max(0, k - 0.74) * 48) * Math.exp(-14 * Math.max(0, k - 0.74)) * d }; }
    if (act === 'bobble') { const d = S(PI * Math.min(1, k * 4) / 2) * (1 - k); return { ...still, sway: 0.42 * S(t * 15) * d, turn: 0.35 * S(t * 11) * d, up: 0.06 * Math.abs(S(t * 15)) * d }; }
    return still;
  }

  let blinkAt = 2;
  function render(s, t, dt, k) {
    const p = pose(s, t, k), e = 1 - Math.exp(-dt * (s.act === 'jump' ? 30 : 14));
    for (const n in now) now[n] += (p[n] - now[n]) * e;
    if (s.act === 'jump') { now.spin = p.spin; now.lift = p.lift; } else if (now.spin > Math.PI) now.spin -= 2 * Math.PI;
    root.rotation.y = now.yaw + now.spin;
    root.position.y = now.lift;
    root.scale.set(2 - now.squash, now.squash, 2 - now.squash);
    hips.position.y = HIP + now.bob;
    torso.rotation.set(now.lean, 0, now.tilt);
    const f = trick(s.act, t, k);
    if (s.act) Object.assign(free, f);
    else { free.turn %= 2 * Math.PI; free.flip %= 2 * Math.PI;
      for (const n in free) { if ((n === 'turn' || n === 'flip') && Math.abs(free[n]) > Math.PI) free[n] -= Math.sign(free[n]) * 2 * Math.PI; free[n] += (still[n] - free[n]) * e; } }
    head.position.y = 0.9 + free.up; head.scale.setScalar(free.size); roll.rotation.set(free.flip, free.turn, free.sway);
    head.rotation.set(now.nod - now.lean * 0.6, now.look, now.tilt * 0.7);
    AL.a.rotation.set(now.al, 0, now.alz); AL.b.rotation.x = now.bl;
    AR.a.rotation.set(now.ar, 0, -now.arz); AR.b.rotation.x = now.br;
    LL.a.rotation.x = now.ll; LL.b.rotation.x = now.kl;
    LR.a.rotation.x = now.lr; LR.b.rotation.x = now.kr;
    skull.morphTargetInfluences[0] = Math.max(0, now.smile - 0.4) * 1.6;
    if (t > blinkAt + 0.14) blinkAt = t + 2 + Math.random() * 3;
    const lid = t > blinkAt ? 0.12 : 1, joy = now.happy > 0.5;
    eyes.forEach(g => { g.visible = !joy; g.scale.y = lid; });
    happy.forEach(g => { g.visible = joy; });
    renderer.render(scene, cam);
  }
  // The ball leaves this canvas when he scores, so it is drawn once as frames of a roll.
  function ballFrames(n) {
    const c2 = new T.OrthographicCamera(-0.205, 0.205, 0.205, -0.205, 0.1, 20), out = []; c2.position.z = 8;
    root.visible = false; ball.visible = true;
    for (let i = 0; i < n; i++) {
      ball.rotation.set(0.35, 0.3, -2 * Math.PI * i / n, 'ZXY'); renderer.render(scene, c2);
      const c = document.createElement('canvas'); c.width = c.height = 96; c.getContext('2d').drawImage(canvas, 0, 0, 96, 96); out.push(c);
    }
    root.visible = true; ball.visible = false;
    return out;
  }
  return { render, ballFrames, dispose: () => renderer.dispose() };
}
