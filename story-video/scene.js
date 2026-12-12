// "The Star Jar": a vertical 3D blocky-character story with one-word captions.
// Every frame is a pure function of time t (renderAt(t)), so it renders deterministically.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const W = 720, H = 1280;
const TL = await (await fetch('build/timeline.json')).json();

// ---------------------------------------------------------------- renderer
const glCanvas = document.createElement('canvas');
glCanvas.id = 'gl'; document.body.appendChild(glCanvas);
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, W / H, 0.05, 900);

// ---------------------------------------------------------------- helpers
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const lerp = (a, b, k) => a + (b - a) * k;
const mats = new Map();
function mat(color, o = {}) {
  const key = color + JSON.stringify(o);
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0, ...o }));
  return mats.get(key);
}
function box(w, h, d, color, x = 0, y = 0, z = 0, parent, o = {}) {
  const m = new THREE.Mesh(o.round ? new RoundedBoxGeometry(w, h, d, 3, o.round) : new THREE.BoxGeometry(w, h, d),
    color instanceof THREE.Material ? color : mat(color, o.m || {}));
  m.position.set(x, y, z); m.castShadow = o.cast !== false; m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}
function cyl(rt, rb, h, color, x, y, z, parent, seg = 20, o = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), color instanceof THREE.Material ? color : mat(color, o));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const glowTex = canvasTex(128, 128, (g, w) => {
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.55)');
  r.addColorStop(0.6, 'rgba(255,255,255,.12)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, w, w);
});
function glow(color, size, x, y, z, parent, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  s.scale.set(size, size, 1); s.position.set(x, y, z); s.userData.base = opacity;
  if (parent) parent.add(s);
  return s;
}
// deterministic pseudo random
let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// ---------------------------------------------------------------- sky + lights
const skyU = { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, bot: { value: new THREE.Color() } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, uniforms: skyU, fog: false,
  vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform vec3 top, mid, bot; varying vec3 vP;
    void main(){ float h = vP.y; vec3 c = h > 0.08 ? mix(mid, top, smoothstep(0.08, 0.6, h)) : mix(bot, mid, smoothstep(-0.05, 0.08, h));
    gl_FragColor = vec4(c, 1.); }`
}));
scene.add(sky);
scene.fog = new THREE.Fog(0xffffff, 60, 260);

const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1); scene.add(hemi);
const fill = new THREE.PointLight('#fff0e2', 1, 0, 0); scene.add(fill);
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

const PRESETS = {
  day:    { sky: ['#3f86dd', '#a8d0f4', '#e8f2ff'], sun: ['#fff0d8', 2.7], dir: [30, 50, 25], hemi: ['#cfe6ff', '#6b8f4e', 1.1], exp: 1.0, bloom: 0.25, night: 0 },
  golden: { sky: ['#4a56a8', '#f2a77c', '#ffd8a0'], sun: ['#ffb070', 3.0], dir: [-35, 16, -40], hemi: ['#ffd9b6', '#4d5b3c', 1.0], exp: 1.05, bloom: 0.45, night: 0.25 },
  dusk:   { sky: ['#2b1f63', '#c55a8f', '#ff9d7d'], sun: ['#ff8f74', 1.9], dir: [-40, 10, -30], hemi: ['#c09ae0', '#2c2445', 0.8], exp: 1.05, bloom: 0.6, night: 0.6 },
  night:  { sky: ['#060c2e', '#1a2b66', '#3a4a8a'], sun: ['#9fb4ff', 1.2], dir: [20, 40, -20], hemi: ['#6f86d8', '#2a2f55', 1.4], exp: 1.2, bloom: 0.7, night: 1, fill: 1.0 },
  inNight:{ sky: ['#060c2e', '#1a2b66', '#3a4a8a'], sun: ['#9fb4ff', 0.4], dir: [10, 30, -40], hemi: ['#9a8fe0', '#3a2a48', 1.1], exp: 1.15, bloom: 0.55, night: 1, fill: 0.85 },
  inDay:  { sky: ['#3f86dd', '#a8d0f4', '#e8f2ff'], sun: ['#fff0d8', 2.2], dir: [10, 30, -40], hemi: ['#ffe9f4', '#6b4a6a', 1.0], exp: 1.0, bloom: 0.35, night: 0 },
};
let nightAmt = 0;
function applyPreset(name, focus) {
  const p = PRESETS[name];
  skyU.top.value.set(p.sky[0]); skyU.mid.value.set(p.sky[1]); skyU.bot.value.set(p.sky[2]);
  scene.fog.color.set(p.sky[2]);
  sun.color.set(p.sun[0]); sun.intensity = p.sun[1];
  sun.position.copy(focus).add(V(...p.dir)); sun.target.position.copy(focus);
  const sc = sun.shadow.camera; sc.left = sc.bottom = -22; sc.right = sc.top = 22; sc.near = 1; sc.far = 160; sc.updateProjectionMatrix();
  hemi.color.set(p.hemi[0]); hemi.groundColor.set(p.hemi[1]); hemi.intensity = p.hemi[2];
  renderer.toneMappingExposure = p.exp; bloom.strength = p.bloom; nightAmt = p.night;
  fill.intensity = p.fill ?? 0.5;
  for (const w of nightWindows) w.material.emissiveIntensity = p.night * 1.4;
  for (const l of lampLights) { l.light.intensity = p.night * 60; l.glow.material.opacity = p.night * 0.9; l.bulb.material.emissiveIntensity = p.night * 3; }
  sky.position.copy(camera.position);
}

// ---------------------------------------------------------------- characters
const faceCache = new Map();
function faceTex(expr, girl) {
  const key = expr + girl;
  if (faceCache.has(key)) return faceCache.get(key);
  const t = canvasTex(256, 256, (g) => {
    g.lineCap = 'round'; g.lineJoin = 'round';
    const ink = '#1a1222';
    const eye = (x, y, s = 1) => {
      g.fillStyle = ink; g.beginPath(); g.ellipse(x, y, 13 * s, 19 * s, 0, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x + 4, y - 7, 5 * s, 0, 7); g.fill();
    };
    const arcEye = (x, y, up) => { g.strokeStyle = ink; g.lineWidth = 8; g.beginPath(); up ? g.arc(x, y + 8, 14, Math.PI * 1.1, Math.PI * 1.9) : g.arc(x, y - 6, 14, Math.PI * 0.15, Math.PI * 0.85); g.stroke(); };
    const brows = (tilt, thick) => { g.strokeStyle = ink; g.lineWidth = thick; g.beginPath(); g.moveTo(70, 84 - tilt); g.lineTo(108, 84 + tilt); g.moveTo(148, 84 + tilt); g.lineTo(186, 84 - tilt); g.stroke(); };
    const blush = () => { g.fillStyle = 'rgba(255,120,150,.45)'; for (const x of [62, 194]) { g.beginPath(); g.ellipse(x, 158, 20, 11, 0, 0, 7); g.fill(); } };
    const bw = girl ? 5 : 9;
    g.strokeStyle = ink; g.fillStyle = ink; g.lineWidth = 7;
    if (expr === 'happy') {
      arcEye(90, 125, true); arcEye(166, 125, true); brows(-3, bw);
      g.fillStyle = '#2a0f18'; g.beginPath(); g.moveTo(96, 158); g.quadraticCurveTo(128, 214, 160, 158); g.closePath(); g.fill();
      g.fillStyle = '#ff7d93'; g.beginPath(); g.ellipse(128, 186, 14, 8, 0, 0, 7); g.fill();
      if (girl) blush();
    } else if (expr === 'sleep') {
      arcEye(90, 128, false); arcEye(166, 128, false); g.beginPath(); g.arc(128, 160, 12, 0.2, Math.PI - 0.2); g.stroke(); if (girl) blush();
    } else {
      const big = expr === 'o' ? 1.12 : 1;
      eye(90, 125, big); eye(166, 125, big);
      if (expr === 'sad' || expr === 'cry') {
        brows(-9, bw); g.beginPath(); g.arc(128, 188, 20, Math.PI * 1.2, Math.PI * 1.8); g.stroke();
        if (expr === 'cry') {
          g.fillStyle = 'rgba(140,200,255,.9)';
          for (const x of [84, 172]) { g.beginPath(); g.moveTo(x - 6, 150); g.quadraticCurveTo(x, 200, x + 6, 150); g.fill(); }
          g.fillStyle = 'rgba(160,215,255,.7)'; for (const x of [80, 156]) { g.beginPath(); g.ellipse(x + 10, 136, 12, 5, 0, 0, 7); g.fill(); }
        }
      } else if (expr === 'o') {
        brows(-6, bw); g.beginPath(); g.ellipse(128, 175, 11, 14, 0, 0, 7); g.fill();
      } else if (expr === 'smile') {
        brows(-2, bw); g.beginPath(); g.arc(128, 150, 26, Math.PI * 0.2, Math.PI * 0.8); g.stroke(); if (girl) blush();
      } else { // neutral
        brows(0, bw); g.beginPath(); g.moveTo(112, 172); g.lineTo(144, 170); g.stroke();
      }
    }
  });
  faceCache.set(key, t);
  return t;
}
function torsoTex(base, kind) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(48, 158, 160, 70);          // pocket
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, 238, w, 18);              // hem
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(100, 0, 8, 70); g.fillRect(148, 0, 8, 62); // strings
    if (kind === 'heart') {
      g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(128, 140);
      g.bezierCurveTo(70, 100, 92, 60, 128, 88); g.bezierCurveTo(164, 60, 186, 100, 128, 140); g.fill();
    } else if (kind === 'star') {
      g.fillStyle = '#f2c24f'; g.beginPath();
      for (let i = 0; i < 10; i++) { const r = i % 2 ? 16 : 38, a = -Math.PI / 2 + i * Math.PI / 5; g.lineTo(128 + r * Math.cos(a), 108 + r * Math.sin(a)); }
      g.fill();
    }
  });
}
function makeChar(o) {
  const c = new THREE.Group();
  const body = new THREE.Group(); c.add(body);
  const shirt = mat(o.shirt), pants = mat(o.pants), skin = mat(o.skin), shoe = mat(o.shoe);
  const front = new THREE.MeshStandardMaterial({ map: torsoTex(o.shirt, o.chest), roughness: 0.8 });
  const torso = new THREE.Mesh(new RoundedBoxGeometry(2, 2, 1, 2, 0.08), [shirt, shirt, shirt, shirt, front, shirt]);
  torso.position.y = 3; torso.castShadow = torso.receiveShadow = true; body.add(torso);
  const limb = (x, y, cloth, end) => {
    const p = new THREE.Group(); p.position.set(x, y, 0); body.add(p);
    box(0.98, 1.6, 0.98, cloth, 0, -0.8, 0, p, { round: 0.08 });
    box(0.98, 0.42, 0.98, end, 0, -1.79, 0, p, { round: 0.08 });
    return p;
  };
  const armL = limb(-1.5, 3.95, shirt, skin), armR = limb(1.5, 3.95, shirt, skin);
  const legL = limb(-0.5, 2, pants, shoe), legR = limb(0.5, 2, pants, shoe);
  const head = new THREE.Group(); head.position.y = 4; body.add(head);
  box(0.8, 0.3, 0.8, skin, 0, 0.12, 0, head);
  box(1.35, 1.3, 1.3, skin, 0, 0.88, 0, head, { round: 0.28 });
  const faceMat = new THREE.MeshStandardMaterial({ map: faceTex('smile', o.girl), transparent: true, roughness: 0.6 });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.22, 1.22), faceMat); face.position.set(0, 0.86, 0.656); head.add(face);
  const hc = o.hairColor;
  if (o.girl) {
    box(1.5, 0.42, 1.5, hc, 0, 1.6, -0.02, head, { round: 0.18 });
    box(1.5, 1.9, 0.5, hc, 0, 0.75, -0.55, head, { round: 0.18 });
    box(0.36, 1.75, 1.25, hc, -0.66, 0.85, -0.05, head, { round: 0.14 });
    box(0.36, 1.75, 1.25, hc, 0.66, 0.85, -0.05, head, { round: 0.14 });
    box(1.1, 0.3, 0.3, hc, 0.1, 1.38, 0.6, head, { round: 0.12 }); // bangs
    box(0.3, 0.22, 0.2, o.accent, 0.55, 1.55, 0.6, head, { round: 0.08 });
    box(0.3, 0.22, 0.2, o.accent, 0.82, 1.55, 0.6, head, { round: 0.08 });
  } else {
    box(1.5, 0.5, 1.5, hc, 0, 1.6, -0.03, head, { round: 0.2 });
    box(1.48, 1.0, 0.4, hc, 0, 1.05, -0.56, head, { round: 0.15 });
    for (let i = 0; i < 4; i++) box(0.42, 0.34, 0.4, hc, -0.5 + i * 0.34, 1.86 + (i % 2) * 0.08, 0.35 - i * 0.05, head, { round: 0.12 });
    box(1.2, 0.26, 0.32, hc, 0, 1.4, 0.58, head, { round: 0.1 });
    box(0.22, 0.6, 1.2, hc, -0.7, 1.1, -0.05, head, { round: 0.08 });
    box(0.22, 0.6, 1.2, hc, 0.7, 1.1, -0.05, head, { round: 0.08 });
  }
  c.userData = { body, armL, armR, legL, legR, head, faceMat, girl: !!o.girl };
  return c;
}
function pose(c, p = {}) {
  const u = c.userData;
  const ph = p.phase || 0, wk = p.walk || 0;
  const s = Math.sin(ph);
  u.legL.rotation.set(s * 0.65 * wk, 0, 0); u.legR.rotation.set(-s * 0.65 * wk, 0, 0);
  u.armL.rotation.set(-s * 0.55 * wk + (p.armL || 0), 0, -(p.armLz ?? 0.04));
  u.armR.rotation.set(s * 0.55 * wk + (p.armR || 0), 0, p.armRz ?? 0.04);
  u.body.position.y = Math.abs(Math.cos(ph)) * 0.12 * wk + (p.breath ? Math.sin(p.breath) * 0.03 : 0);
  u.head.rotation.set(p.pitch || 0, p.yaw || 0, p.roll || 0);
  if (p.sit) { u.legL.rotation.x = u.legR.rotation.x = -Math.PI / 2; u.body.position.y -= 1.1; }
  if (p.kneel) { u.legL.rotation.x = u.legR.rotation.x = Math.PI / 2 * p.kneel; u.body.position.y -= 1.5 * p.kneel; }
  if (p.lie) { u.legL.rotation.x = u.legR.rotation.x = 0; }
  if (p.face) u.faceMat.map = faceTex(p.face, u.girl);
}
const emmy = makeChar({ girl: true, shirt: '#a77ce3', pants: '#6f8fcf', skin: '#e9b98f', shoe: '#f5f3fb', hairColor: '#3a2016', accent: '#e86ab5', chest: 'heart' });
const geo = makeChar({ shirt: '#22306b', pants: '#3a3d48', skin: '#d9a576', shoe: '#ece9e2', hairColor: '#141018', chest: 'star' });
scene.add(emmy, geo);
// matcha cup held by whoever
const matcha = new THREE.Group();
cyl(0.32, 0.26, 0.9, '#e9f5df', 0, 0, 0, matcha, 16, { transparent: true, opacity: 0.85 });
cyl(0.29, 0.24, 0.62, '#8fbf5a', 0, -0.12, 0, matcha, 16);
cyl(0.34, 0.34, 0.08, '#ffffff', 0, 0.47, 0, matcha, 16);
cyl(0.04, 0.04, 0.6, '#3bb273', 0.1, 0.75, 0, matcha, 6).rotation.z = -0.2;
scene.add(matcha);

// ---------------------------------------------------------------- star jar
const starShape = new THREE.Shape();
for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.42 : 1, a = Math.PI / 2 + i * Math.PI / 5; i ? starShape.lineTo(r * Math.cos(a), r * Math.sin(a)) : starShape.moveTo(r * Math.cos(a), r * Math.sin(a)); }
const starGeo = new THREE.ExtrudeGeometry(starShape, { depth: 0.35, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 1 });
starGeo.center();
const starMat = new THREE.MeshStandardMaterial({ color: '#ffd45e', emissive: '#ffb732', emissiveIntensity: 0.9, roughness: 0.4 });
const glassMat = new THREE.MeshStandardMaterial({ color: '#e6f3ff', transparent: true, opacity: 0.24, roughness: 0.05, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide });
function makeJar(s = 1) {
  const j = new THREE.Group(); j.scale.setScalar(s);
  const glass = cyl(0.5, 0.5, 1.25, glassMat, 0, 0.625, 0, j, 32); glass.castShadow = false;
  cyl(0.38, 0.4, 0.22, '#b07a4a', 0, 1.36, 0, j, 20);               // cork
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.05, 8, 32), glassMat); rim.rotation.x = Math.PI / 2; rim.position.y = 1.24; j.add(rim);
  const div = new THREE.Mesh(new THREE.BoxGeometry(0.015, 1.1, 0.9), new THREE.MeshStandardMaterial({ color: '#cfe6ff', transparent: true, opacity: 0.18, depthWrite: false })); div.position.y = 0.6; j.add(div);
  const ribbon = cyl(0.51, 0.51, 0.1, '#e86ab5', 0, 1.1, 0, j, 32);
  const stars = { L: [], R: [] };
  for (const side of ['L', 'R']) {
    for (let i = 0; i < 26; i++) {
      const row = Math.floor(i / 5), col = i % 5;
      const st = new THREE.Mesh(starGeo, starMat); st.scale.setScalar(0.085);
      const sx = side === 'L' ? -1 : 1;
      st.position.set(sx * (0.08 + ((col * 0.37 + row * 0.19) % 1) * 0.32), 0.08 + row * 0.12 + (col % 2) * 0.03, -0.3 + ((col * 0.53 + row * 0.31) % 1) * 0.6);
      st.rotation.set(rnd() * 6, rnd() * 6, rnd() * 6); st.visible = false; j.add(st); stars[side].push(st);
    }
  }
  const inner = glow('#ffc864', 1.7, 0, 0.6, 0, j, 0);
  j.userData = { stars, inner, ribbon };
  return j;
}
function fillJar(j, nL, nR, glowAmt = 0) {
  j.userData.stars.L.forEach((s, i) => s.visible = i < nL);
  j.userData.stars.R.forEach((s, i) => s.visible = i < nR);
  j.userData.inner.material.opacity = glowAmt;
}
const fallingStar = new THREE.Mesh(starGeo, starMat); fallingStar.scale.setScalar(0.1); scene.add(fallingStar);
const fallGlow = glow('#ffd27a', 0.9, 0, 0, 0, scene, 0);

// ---------------------------------------------------------------- town
const town = new THREE.Group(); scene.add(town);
const nightWindows = [], lampLights = [], windowGlows = [];
const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), mat('#57a83c'));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; town.add(ground);
const roadTex = canvasTex(64, 512, (g, w, h) => { g.fillStyle = '#3b4a78'; g.fillRect(0, 0, w, h); g.fillStyle = '#e8e6d8'; for (let y = 0; y < h; y += 128) g.fillRect(29, y, 6, 64); });
roadTex.wrapT = THREE.RepeatWrapping; roadTex.repeat.set(1, 20);
const road = new THREE.Mesh(new THREE.PlaneGeometry(9, 260), new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.6 }));
road.rotation.x = -Math.PI / 2; road.position.set(0, 0.02, -60); road.receiveShadow = true; town.add(road);
for (const sx of [-1, 1]) {
  box(3.2, 0.3, 260, '#c9c4bd', sx * 6.1, 0.15, -60, town, { cast: false });
  box(0.35, 0.36, 260, '#9e9890', sx * 4.6, 0.18, -60, town, { cast: false });
}
const HOUSE = [['#f1d27a', '#b2332e'], ['#e86f5a', '#3d3a4a'], ['#8fc3e6', '#6b3a2a'], ['#f4f0e6', '#2f6e5a'], ['#b18ad8', '#3a2f5c'], ['#9bd18a', '#8a3a2e'], ['#f5b37a', '#4a3b6b']];
function house(x, z, face, ci, porch) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = face; town.add(g);
  const [wall, roof] = HOUSE[ci % HOUSE.length];
  box(10, 7.2, 9, wall, 0, 3.6, 0, g);
  box(10, 0.4, 9.4, '#ffffff', 0, 7.25, 0, g);
  const rg = new THREE.CylinderGeometry(0.01, 7.3, 4, 4, 1); rg.rotateY(Math.PI / 4); rg.scale(1, 1, 0.92);
  const r = new THREE.Mesh(rg, mat(roof)); r.position.y = 9.4; r.castShadow = true; g.add(r);
  const winMat = new THREE.MeshStandardMaterial({ color: '#a9c6e8', emissive: '#ffc574', emissiveIntensity: 0, roughness: 0.2 });
  for (const [wx, wy] of [[-2.8, 5.2], [2.8, 5.2], [-2.8, 1.9]]) {
    box(2.2, 2.2, 0.2, '#ffffff', wx, wy, 4.55, g);
    const pane = box(1.8, 1.8, 0.1, winMat, wx, wy, 4.63, g, { cast: false }); nightWindows.push(pane);
    box(0.12, 1.8, 0.14, '#ffffff', wx, wy, 4.7, g); box(1.8, 0.12, 0.14, '#ffffff', wx, wy, 4.7, g);
    box(0.5, 2.2, 0.15, roof, wx - 1.45, wy, 4.6, g); box(0.5, 2.2, 0.15, roof, wx + 1.45, wy, 4.6, g);
    box(2.2, 0.4, 0.5, '#7a4a2e', wx, wy - 1.25, 4.8, g);
    for (let k = 0; k < 5; k++) box(0.22, 0.22, 0.22, ['#ff5a7a', '#ffd23f', '#5ad1ff', '#b36bff', '#7ee06b'][k], wx - 0.8 + k * 0.4, wy - 0.95, 4.85, g, { cast: false });
    const wg = glow('#ffc874', 3, wx, wy, 4.9, g, 0); windowGlows.push(wg);
  }
  box(1.7, 3, 0.2, '#2f5fd0', 2.8, 1.5, 4.56, g);
  if (porch) {
    box(6.5, 0.4, 3, '#e8e2d8', 2.2, 0.2, 6, g);
    box(6.8, 0.25, 3.2, '#ffffff', 2.2, 3.7, 6.05, g);
    for (const px of [-0.9, 5.3]) box(0.3, 3.4, 0.3, '#ffffff', px, 2.0, 7.4, g);
  }
  return g;
}
function tree(x, z, s = 1, kind = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s); town.add(g);
  if (kind === 0) {
    cyl(0.35, 0.45, 3.2, '#5a3a24', 0, 1.6, 0, g, 8);
    const leaf = mat('#3fae3a');
    for (const [a, b, c, r] of [[0, 4.4, 0, 1.9], [1.2, 4.0, 0.3, 1.4], [-1.1, 4.1, -0.2, 1.5], [0.2, 5.4, 0.2, 1.4]]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), leaf); m.position.set(a, b, c); m.castShadow = true; g.add(m);
    }
  } else {
    cyl(0.3, 0.35, 1.6, '#5a3a24', 0, 0.8, 0, g, 8);
    for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.ConeGeometry(2.2 - i * 0.55, 2.6, 9), mat('#2f6b3c')); m.position.y = 2.4 + i * 1.5; m.castShadow = true; g.add(m); }
  }
}
function car(x, z, color, rot = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; town.add(g);
  box(2.2, 1.0, 4.4, color, 0, 0.85, 0, g, { round: 0.18 });
  box(1.9, 0.85, 2.3, color, 0, 1.7, -0.2, g, { round: 0.16 });
  box(1.94, 0.6, 2.0, '#9fc2dd', 0, 1.72, -0.2, g, { m: { roughness: 0.15 } });
  for (const [wx, wz] of [[-1.05, 1.4], [1.05, 1.4], [-1.05, -1.4], [1.05, -1.4]]) { const w = cyl(0.45, 0.45, 0.35, '#1d1d22', wx, 0.45, wz, g, 14); w.rotation.z = Math.PI / 2; }
  const hl = new THREE.MeshStandardMaterial({ color: '#fff8e0', emissive: '#fff3c4', emissiveIntensity: 0.6 });
  box(0.5, 0.3, 0.1, hl, -0.65, 0.95, 2.21, g); box(0.5, 0.3, 0.1, hl, 0.65, 0.95, 2.21, g);
  return g;
}
function lamp(x, z, withLight) {
  const g = new THREE.Group(); g.position.set(x, 0, z); town.add(g);
  cyl(0.13, 0.17, 6.4, '#26242b', 0, 3.2, 0, g, 8);
  box(1.4, 0.15, 0.2, '#26242b', Math.sign(-x) * 0.6, 6.3, 0, g);
  const bulb = box(0.6, 0.25, 0.5, new THREE.MeshStandardMaterial({ color: '#fff2cc', emissive: '#ffd68a', emissiveIntensity: 0 }), Math.sign(-x) * 1.1, 6.15, 0, g);
  const gl = glow('#ffcf7a', 5, Math.sign(-x) * 1.1, 6.0, 0, g, 0);
  let light = { intensity: 0 };
  if (withLight) { light = new THREE.PointLight('#ffcf8a', 0, 18, 1.6); light.position.set(Math.sign(-x) * 1.1, 5.8, 0); g.add(light); }
  lampLights.push({ light, glow: gl, bulb });
}
const carCols = ['#d94141', '#2f6fd8', '#f2c14e', '#7a4fd0', '#e8e8ea', '#3e9d6a', '#c46a2c', '#283244'];
for (let i = 0; i < 9; i++) {
  const z = 30 - i * 16;
  house(-15, z, Math.PI / 2, i * 2, i === 3);
  house(15, z - 8, -Math.PI / 2, i * 2 + 1, i === 2);
  tree(-9.2, z - 8, 0.9 + (i % 3) * 0.1, i % 3 === 2 ? 1 : 0);
  tree(9.3, z, 0.95, i % 4 === 1 ? 1 : 0);
  lamp(-5.2, z - 4, i >= 1 && i <= 4); lamp(5.2, z - 12, i >= 1 && i <= 4);
  if (i % 2 === 0) car(-3, z - 1, carCols[i % 8]);
  car(3, z - 10, carCols[(i + 3) % 8], Math.PI);
  for (let k = 0; k < 9; k++) box(0.25, 1.4, 0.18, '#ffffff', -8.3, 0.7, z - 2 - k * 0.8, town);
  box(0.12, 0.2, 7.4, '#ffffff', -8.3, 1.1, z - 5.2, town);
}
for (let i = 0; i < 14; i++) tree(-30 - (i % 3) * 6, 20 - i * 12, 1.4, 1), tree(30 + (i % 3) * 6, 14 - i * 12, 1.4, i % 2);

// rain
const RAIN = 2200;
const rainPos = new Float32Array(RAIN * 6), rainSeed = [];
for (let i = 0; i < RAIN; i++) rainSeed.push([rnd() * 40 - 20, rnd() * 22, rnd() * 40 - 20, 0.8 + rnd() * 0.4]);
const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: '#b9c9ff', transparent: true, opacity: 0.45 }));
rain.frustumCulled = false; scene.add(rain);
function updateRain(t, center, on) {
  rain.visible = on; if (!on) return;
  for (let i = 0; i < RAIN; i++) {
    const [x, y0, z, sp] = rainSeed[i];
    const y = ((y0 - t * 26 * sp) % 22 + 22) % 22;
    rainPos.set([center.x + x, y, center.z + z, center.x + x - 0.05, y + 0.9, center.z + z], i * 6);
  }
  rainGeo.attributes.position.needsUpdate = true;
}
// scooter
const scooter = new THREE.Group(); scene.add(scooter);
box(1.0, 0.5, 3.6, '#e8eef6', 0, 1.0, 0, scooter, { round: 0.2 });
box(1.0, 1.6, 0.5, '#e8eef6', 0, 1.9, 1.45, scooter, { round: 0.2 });
box(1.0, 0.35, 1.9, '#2a2630', 0, 1.42, -0.55, scooter, { round: 0.15 });
box(2.0, 0.15, 0.15, '#2a2630', 0, 2.8, 1.5, scooter);
for (const wz of [1.5, -1.5]) { const w = cyl(0.55, 0.55, 0.35, '#18161c', 0, 0.55, wz, scooter, 14); w.rotation.z = Math.PI / 2; }
const headLamp = box(0.5, 0.3, 0.1, new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#fff4cf', emissiveIntensity: 3 }), 0, 2.2, 1.72, scooter);
glow('#fff1c8', 2.0, 0, 2.2, 1.9, scooter, 0.6);
const scootLight = new THREE.SpotLight('#fff3d0', 80, 30, 0.6, 0.6, 1.4); scootLight.position.set(0, 2.2, 1.8); scooter.add(scootLight, scootLight.target); scootLight.target.position.set(0, 0, 12);

// ---------------------------------------------------------------- rooms
function roomShell(cx, wallCol, floorCol, stripe) {
  const g = new THREE.Group(); g.position.set(cx, 0, 0); scene.add(g);
  const floorTex = canvasTex(256, 256, (c, w, h) => { c.fillStyle = floorCol; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(0,0,0,.18)'; for (let y = 0; y < h; y += 32) c.fillRect(0, y, w, 2); for (let y = 0; y < h; y += 32) c.fillRect(((y * 7) % 200) + 20, y, 2, 32); });
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(3, 3);
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.7 }));
  fl.rotation.x = -Math.PI / 2; fl.position.y = 0.02; fl.receiveShadow = true; g.add(fl);
  const wallTex = canvasTex(256, 256, (c, w, h) => { c.fillStyle = wallCol; c.fillRect(0, 0, w, h); c.fillStyle = stripe; for (let x = 0; x < w; x += 32) c.fillRect(x, 0, 12, h); });
  wallTex.wrapS = THREE.RepeatWrapping; wallTex.repeat.set(4, 1);
  const wm = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.9 });
  // back wall with a window hole (built from 4 boxes) at x∈[-1.6,1.6], y∈[3,6.4]
  box(5.4, 8, 0.4, wm, -4.3, 4, -7, g); box(5.4, 8, 0.4, wm, 4.3, 4, -7, g);
  box(3.2, 3, 0.4, wm, 0, 1.5, -7, g); box(3.2, 1.6, 0.4, wm, 0, 7.2, -7, g);
  box(0.4, 8, 14, wm, -7, 4, 0, g); box(0.4, 8, 14, wm, 7, 4, 0, g);
  box(14, 0.4, 14, '#efe8f5', 0, 8.1, 0, g);
  box(3.8, 0.3, 1.0, '#ffffff', 0, 3.0, -6.6, g);                      // sill
  box(0.25, 3.6, 0.5, '#ffffff', -1.7, 4.7, -6.8, g); box(0.25, 3.6, 0.5, '#ffffff', 1.7, 4.7, -6.8, g);
  box(3.6, 0.25, 0.5, '#ffffff', 0, 6.5, -6.8, g); box(0.12, 3.4, 0.2, '#ffffff', 0, 4.7, -6.85, g);
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(30, 20), new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false }));
  outside.position.set(0, 5, -9); g.add(outside);
  const moon = glow('#eaf0ff', 1.6, 0.6, 5.6, -8.8, g, 0); const moonCore = glow('#ffffff', 0.55, 0.6, 5.6, -8.7, g, 0);
  // bed
  const bed = new THREE.Group(); bed.position.set(-4.2, 0, -2.8); g.add(bed);
  box(4.2, 1.0, 7, '#7a5236', 0, 0.5, 0, bed); box(4.2, 2.6, 0.4, '#7a5236', 0, 1.3, -3.4, bed);
  box(4.0, 0.7, 6.6, '#fbf7ff', 0, 1.35, 0.05, bed, { round: 0.2 });
  box(4.1, 0.25, 4.6, stripe, 0, 1.75, 1.05, bed, { round: 0.12 });
  box(2.6, 0.55, 1.2, '#ffffff', 0, 1.95, -2.5, bed, { round: 0.25 });
  // nightstand + lamp
  box(1.6, 1.8, 1.4, '#7a5236', -1.2, 0.9, -6.1, g);
  cyl(0.15, 0.25, 0.8, '#efe2c8', -1.2, 2.2, -6.1, g, 12);
  const shade = cyl(0.45, 0.65, 0.7, new THREE.MeshStandardMaterial({ color: '#fff0d0', emissive: '#ffcf8a', emissiveIntensity: 0.55 }), -1.2, 2.9, -6.1, g, 16);
  const lampL = new THREE.PointLight('#ffc27a', 30, 16, 1.5); lampL.position.set(-1.2, 3.0, -5.6); g.add(lampL);
  const lampG = glow('#ffc27a', 2.2, -1.2, 2.9, -6.0, g, 0.35);
  const rug = new THREE.Mesh(new THREE.CircleGeometry(2.6, 40), mat(stripe)); rug.rotation.x = -Math.PI / 2; rug.position.set(1.5, 0.03, 0.5); rug.receiveShadow = true; g.add(rug);
  return { g, outside, moon, moonCore, lampL, lampG, shade, bed };
}
const R1 = roomShell(100, '#f3d9ea', '#c48a5a', '#e4b6d8');   // Emmy's room
const R2 = roomShell(200, '#2c3a73', '#8a6040', '#34448a');   // Geo's room
function roomMode(R, night) {
  R.outside.material.color.set(night ? '#0b1640' : '#bfe2ff');
  R.moon.material.opacity = night ? 0.8 : 0; R.moonCore.material.opacity = night ? 1 : 0;
  R.lampL.intensity = night ? 22 : 4; R.lampG.material.opacity = night ? 0.35 : 0.08;
}
const jar = makeJar(1.1); jar.position.set(100.8, 3.15, -6.55); scene.add(jar);
const neighborJar = makeJar(1.3); scene.add(neighborJar); fillJar(neighborJar, 22, 22, 0);
// phone on pillow
const phone = new THREE.Group(); phone.position.set(97.3, 1.76, -4.4); phone.rotation.x = -Math.PI / 2; phone.rotation.z = 0.4; scene.add(phone);
box(0.7, 1.35, 0.08, '#1b1b22', 0, 0, 0, phone, { cast: false });
const callTex = canvasTex(128, 256, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#5b3aa8'); gr.addColorStop(1, '#1d2a66'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff'; g.font = 'bold 22px sans-serif'; g.textAlign = 'center'; g.fillText('Geo ♡', 64, 70); g.font = '16px sans-serif'; g.fillText('03:12:48', 64, 96);
  g.fillStyle = '#ff4f6a'; g.beginPath(); g.arc(64, 200, 18, 0, 7); g.fill();
});
const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.2), new THREE.MeshBasicMaterial({ map: callTex, toneMapped: false })); screen.position.z = 0.05; phone.add(screen);
glow('#8f7dff', 2.2, 0, 0, 0.3, phone, 0.55);

// Geo's room: shelves of small glowing jars + a storage box
const SHELF_N = 6 * 8;
const tinyGlass = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.28, 0.62, 14), glassMat, SHELF_N + 24);
const tinyFill = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.24, 0.24, 0.5, 10), new THREE.MeshStandardMaterial({ color: '#ffd45e', emissive: '#ffb02e', emissiveIntensity: 0.75 }), SHELF_N + 24);
const tinyCork = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.22, 0.14, 10), mat('#b07a4a'), SHELF_N + 24);
scene.add(tinyGlass, tinyFill, tinyCork);
const shelfGlowPos = [];
const tmpM = new THREE.Matrix4();
let ti = 0;
function tinyJar(x, y, z) {
  tmpM.makeTranslation(x, y + 0.31, z); tinyGlass.setMatrixAt(ti, tmpM);
  tmpM.makeTranslation(x, y + 0.27, z); tinyFill.setMatrixAt(ti, tmpM);
  tmpM.makeTranslation(x, y + 0.68, z); tinyCork.setMatrixAt(ti, tmpM);
  shelfGlowPos.push(x, y + 0.3, z); ti++;
}
for (let r = 0; r < 6; r++) {
  scene.add(box(5.0, 0.18, 1.0, '#c9a27a', 204.3, 1.6 + r * 1.05, -6.3));
  for (let c = 0; c < 8; c++) tinyJar(202.2 + c * 0.6, 1.69 + r * 1.05, -6.3);
}
scene.add(box(0.2, 6.6, 1.0, '#c9a27a', 201.7, 4.3, -6.3), box(0.2, 6.6, 1.0, '#c9a27a', 206.9, 4.3, -6.3));
const crate = new THREE.Group(); scene.add(crate);
box(3, 0.15, 2.2, '#b8875a', 0, 0.08, 0, crate); box(3, 0.9, 0.15, '#b8875a', 0, 0.5, 1.05, crate); box(3, 0.9, 0.15, '#b8875a', 0, 0.5, -1.05, crate);
box(0.15, 0.9, 2.2, '#b8875a', -1.45, 0.5, 0, crate); box(0.15, 0.9, 2.2, '#b8875a', 1.45, 0.5, 0, crate);
const crateStart = ti;
for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) tinyJar(0, 0, 0);
function placeCrate(x, z) {
  crate.position.set(x, 0, z);
  let k = crateStart;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
    const px = x - 1.05 + c * 0.7, pz = z - 0.6 + r * 0.6;
    tmpM.makeTranslation(px, 0.46, pz); tinyGlass.setMatrixAt(k, tmpM);
    tmpM.makeTranslation(px, 0.42, pz); tinyFill.setMatrixAt(k, tmpM);
    tmpM.makeTranslation(px, 0.83, pz); tinyCork.setMatrixAt(k, tmpM);
    shelfGlowPos.splice(k * 3, 3, px, 0.45, pz); k++;
  }
  tinyGlass.instanceMatrix.needsUpdate = tinyFill.instanceMatrix.needsUpdate = tinyCork.instanceMatrix.needsUpdate = true;
  jarGlowPts.geometry.attributes.position.array.set(shelfGlowPos); jarGlowPts.geometry.attributes.position.needsUpdate = true;
}
tinyGlass.count = tinyFill.count = tinyCork.count = ti;
const jarGlowPts = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(shelfGlowPos, 3)),
  new THREE.PointsMaterial({ map: glowTex, color: '#ffc45c', size: 0.8, sizeAttenuation: true, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
scene.add(jarGlowPts);
const geoLight = new THREE.PointLight('#ffbe6a', 0, 14, 1.4); scene.add(geoLight);

// floating sparkles (for glow moments)
const SPK = 160, spkSeed = [];
for (let i = 0; i < SPK; i++) spkSeed.push([rnd() * 2 - 1, rnd(), rnd() * 2 - 1, rnd()]);
const spkGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(SPK * 3), 3));
const sparkles = new THREE.Points(spkGeo, new THREE.PointsMaterial({ map: glowTex, color: '#ffe3a0', size: 0.35, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
sparkles.frustumCulled = false; scene.add(sparkles);
function updateSparkles(t, c, r, h, amt) {
  sparkles.visible = amt > 0; sparkles.material.opacity = amt;
  const a = spkGeo.attributes.position.array;
  spkSeed.forEach(([x, y, z, s], i) => { a[i * 3] = c.x + x * r + Math.sin(t * 0.7 + s * 9) * 0.3; a[i * 3 + 1] = c.y + ((y * h + t * (0.4 + s * 0.5)) % h); a[i * 3 + 2] = c.z + z * r; });
  spkGeo.attributes.position.needsUpdate = true;
}
// foreground bokeh discs (the dreamy out-of-focus circles of the reference look)
const bokeh = [];
for (let i = 0; i < 6; i++) { const b = glow(['#ffd9a0', '#c9b6ff', '#9fd4ff'][i % 3], 0.5, 0, 0, 0, scene, 0); bokeh.push(b); }
function updateBokeh(t, amt) {
  const f = new THREE.Vector3(), r = new THREE.Vector3(), u = new THREE.Vector3();
  camera.getWorldDirection(f); r.crossVectors(f, camera.up).normalize(); u.crossVectors(r, f).normalize();
  bokeh.forEach((b, i) => {
    const px = Math.sin(i * 2.1 + t * 0.15) * 0.75, py = -0.9 + (i % 3) * 0.7 + Math.cos(i + t * 0.1) * 0.15;
    b.position.copy(camera.position).addScaledVector(f, 2.2).addScaledVector(r, px * 0.55).addScaledVector(u, py * 0.9);
    b.scale.setScalar(0.22 + (i % 3) * 0.12); b.material.opacity = amt * (0.35 + (i % 2) * 0.25);
  });
}

// ---------------------------------------------------------------- post
const composer = new EffectComposer(renderer);
composer.setPixelRatio(1); composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.5, 0.55, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, flash: { value: 0 }, time: { value: 0 }, sat: { value: 1.08 }, warm: { value: 1 }, dark: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float flash, time, sat, warm, dark; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + time*7.13) * 43758.5453); }
    void main(){
      vec2 d = vUv - .5; float r2 = dot(d,d);
      vec3 c; c.r = texture2D(tDiffuse, vUv + d*0.006).r; c.g = texture2D(tDiffuse, vUv).g; c.b = texture2D(tDiffuse, vUv - d*0.006).b;
      float l = dot(c, vec3(.299,.587,.114)); c = mix(vec3(l), c, sat);
      c *= mix(vec3(1.), vec3(1.05,1.0,.93), warm);
      c = c*1.04 - .015; c *= 1. - dark;
      c *= 1. - smoothstep(.12, .62, r2) * .55;
      c += (h(vUv*vec2(720.,1280.)) - .5) * .035;
      c = mix(c, vec3(1.,.985,.96), flash);
      gl_FragColor = vec4(clamp(c,0.,1.), 1.);
    }`
});
composer.addPass(grade);

// ---------------------------------------------------------------- camera + shots
function cam(from, to, lookFrom, lookTo, p, fov = 40, shake = 1, t = 0, fixed = false) {
  const k = ease(p);
  if (fixed) { to = from; lookTo = lookFrom; }
  camera.position.lerpVectors(from, to, k);
  camera.position.x += (Math.sin(t * 0.9) * 0.6 + Math.sin(t * 2.3) * 0.25) * 0.035 * shake;
  camera.position.y += (Math.sin(t * 1.1 + 1) * 0.5 + Math.sin(t * 2.9) * 0.2) * 0.035 * shake;
  camera.lookAt(new THREE.Vector3().lerpVectors(lookFrom, lookTo, k));
  camera.fov = fov * 1.45; camera.updateProjectionMatrix();
}
function place(c, x, y, z, ry) { c.position.set(x, y, z); c.rotation.set(0, ry, 0); c.visible = true; }
const EJ = V(100.8, 3.15, -6.55); // Emmy's jar
const at = (v, dx, dy, dz) => V(v.x + dx, v.y + dy, v.z + dz);

// each shot: (u = seconds into shot, p = 0..1, L = line) -> sets the whole world
function orb(t, yaw, pitch, dist) { return V(t.x + Math.sin(yaw) * Math.cos(pitch) * dist, t.y + Math.sin(pitch) * dist, t.z + Math.cos(yaw) * Math.cos(pitch) * dist); }
// camera that orbits target t1->t2 from [yaw, pitch, dist] a->b
function oc(t1, t2, a, b, p, fov, shake, u) {
  const k = ease(p), t = new THREE.Vector3().lerpVectors(t1, t2, k);
  cam(orb(t, lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)), null, t, null, 0, fov, shake, u, true);
}
const SHOTS = {
  town(u, p) {
    applyPreset('golden', V(0, 0, -20));
    place(emmy, -6, 0.3, 12 - u * 1.2, Math.PI); place(geo, -6.2, 0.3, 4 - u * 1.3, Math.PI);
    pose(emmy, { walk: 1, phase: u * 6, face: 'smile' }); pose(geo, { walk: 1, phase: u * 6 + 1, face: 'smile' });
    cam(V(-3, 26, 52), V(-1.5, 18, 34), V(0, 0, -30), V(0, 0, -36), p, 42, 0.5, u);
  },
  jarDrop(u, p) {
    applyPreset('inDay', EJ); roomMode(R1, false);
    fillJar(jar, 6, 0, 0.1);
    const k = clamp((u - 0.9) / 0.9);
    fallingStar.visible = u < 1.9; fallGlow.material.opacity = u < 1.9 ? 0.8 : 0;
    fallingStar.position.copy(at(EJ, -0.3 + Math.sin(k * 3) * 0.05, 2.6 - k * 2.2, 0.05)); fallingStar.rotation.set(u * 4, u * 3, 0);
    fallGlow.position.copy(fallingStar.position);
    if (u >= 1.9) fillJar(jar, 7, 0, 0.1 + Math.max(0, 0.6 - (u - 1.9)) * 0.5);
    oc(at(EJ, 0, 0.8, 0), at(EJ, 0, 0.7, 0), [0.3, 0.16, 5.0], [0.15, 0.1, 3.9], p, 38, 1, u);
  },
  jarGlow(u, p) {
    applyPreset('dusk', V(-12, 0, -16));
    const hp = V(-15 + 4.63, 5.2, -18 + 2.8);
    neighborJar.position.set(hp.x + 0.3, 4.15, hp.z); neighborJar.visible = true;
    fillJar(neighborJar, 26, 26, 0.6 + Math.sin(u * 3) * 0.1);
    windowGlows.forEach((w, i) => w.material.opacity = (i % 3 === 0 ? 0.8 : 0.2));
    place(emmy, -5.0, 0.3, -20.2, -Math.PI / 2 - 0.5); pose(emmy, { face: 'o', pitch: -0.25 });
    place(geo, -4.2, 0.3, -23, -Math.PI / 2 - 0.7); pose(geo, { face: 'smile', pitch: -0.2 });
    oc(at(hp, 0, -0.4, 0), at(hp, 0, -0.5, 0), [1.0, 0.05, 15], [1.15, 0.1, 8.5], p, 40, 1, u);
  },
  emmyJar(u, p) {
    applyPreset('inDay', EJ); roomMode(R1, false);
    place(emmy, 103.0, 0, -5.4, -0.97); pose(emmy, { face: 'happy', armR: -0.7, pitch: 0.12, yaw: -0.45, breath: u * 2 });
    fillJar(jar, Math.min(18, 7 + Math.floor(u * 4.5)), 0, 0.12);
    oc(V(102.0, 3.9, -5.8), V(102.0, 4.0, -5.8), [-0.35, 0.12, 9.5], [-0.25, 0.1, 8.0], p, 40, 1, u);
  },
  matcha(u, p) {
    applyPreset('day', V(-6, 0, -2));
    const wk = ease(Math.min(1, u / 1.2));
    place(emmy, -6.0, 0.3, -2.2, 0); place(geo, -6.0, 0.3, 1.6 + (1 - wk) * 2.5, Math.PI);
    const give = ease((u - 1.2) / 0.8);
    pose(emmy, { face: give > 0.5 ? 'happy' : 'o', armR: -1.1 * give });
    pose(geo, { face: 'smile', walk: u < 1.2 ? 1 : 0, phase: u * 7, armL: -1.25 * (1 - give * 0.4) });
    geo.updateMatrixWorld(); emmy.updateMatrixWorld();
    const handG = new THREE.Vector3(0, -1.9, 0); geo.userData.armL.localToWorld(handG);
    const handE = new THREE.Vector3(0, -1.9, 0); emmy.userData.armR.localToWorld(handE);
    matcha.visible = true; matcha.position.lerpVectors(handG, handE, give).add(V(0, 0.35, 0));
    oc(V(-6, 3.8, -0.3), V(-6, 4.0, -0.3), [1.15, 0.1, 13], [0.98, 0.08, 10.5], p, 40, 1, u);
  },
  rain(u, p) {
    const z = -18 - u * 7;
    applyPreset('night', V(0, 0, z));
    scooter.visible = true; scooter.position.set(0, 0, z); scooter.rotation.y = Math.PI;
    place(geo, 0, 0, z - 0.4, Math.PI); pose(geo, { sit: 1, armL: -1.2, armR: -1.2, face: 'smile' });
    place(emmy, 0, 0, z + 1.1, Math.PI); pose(emmy, { sit: 1, armL: -1.3, armR: -1.3, face: 'happy', roll: 0.12 });
    geo.userData.body.position.y += 0.75; emmy.userData.body.position.y += 0.75;
    updateRain(u, scooter.position, true);
    const t = at(scooter.position, 0, 3.0, 0);
    oc(t, t, [-(Math.PI - 1.0), 0.32, 12], [-(Math.PI - 0.8), 0.26, 10], p, 40, 1.2, u);
  },
  call(u, p) {
    applyPreset('inNight', V(100, 0, -2)); roomMode(R1, true);
    place(emmy, 95.8, 2.25, -0.4, 0); emmy.rotation.set(-Math.PI / 2, 0, 0); pose(emmy, { face: 'sleep', armR: 0.2 });
    phone.visible = true;
    oc(V(96.3, 2.0, -4.4), V(96.3, 2.0, -4.6), [0.9, 0.8, 7.5], [0.75, 0.72, 6.2], p, 40, 0.7, u);
  },
  jarPush(u, p) {
    applyPreset('inNight', EJ); roomMode(R1, true);
    fillJar(jar, 22, 0, 0.08);
    oc(at(EJ, 0, 0.7, 0), at(EJ, 0.2, 0.6, 0), [0.05, 0.14, 5.4], [0.22, 0.1, 3.6], p, 38, 0.8, u);
  },
  jarEmpty(u, p) {
    applyPreset('inNight', EJ); roomMode(R1, true);
    fillJar(jar, 22, 0, 0.05);
    grade.uniforms.sat.value = 0.75;
    oc(at(EJ, 0.3, 0.6, 0), at(EJ, 0.3, 0.55, 0), [0.38, 0.1, 3.0], [0.42, 0.08, 2.5], p, 34, 0.6, u);
  },
  nightCheck(u, p) {
    applyPreset('inNight', EJ); roomMode(R1, true); fillJar(jar, 22, 0, 0.08);
    place(emmy, 101.6, 0, -4.0, -2.6); pose(emmy, { face: 'neutral', pitch: 0.35, breath: u });
    oc(V(100.8, 4.0, -5.3), V(100.8, 3.9, -5.3), [-0.45, 0.15, 10.5], [-0.35, 0.12, 8.8], p, 40, 0.8, u);
  },
  sadClose(u, p) {
    applyPreset('inNight', EJ); roomMode(R1, true);
    place(emmy, 100.4, 0, -4.4, 0.2); pose(emmy, { face: 'sad', pitch: 0.25, breath: u });
    const hd = V(100.5, 4.8, -4.3);
    oc(hd, hd, [0.4, 0.06, 5.2], [0.28, 0.04, 4.3], p, 36, 0.8, u);
  },
  bedSad(u, p) {
    applyPreset('inNight', V(100, 0, -2)); roomMode(R1, true);
    place(emmy, 97.6, 0.3, -2.2, 1.41); pose(emmy, { face: 'sad', sit: 1, pitch: 0.4, armL: -0.4, armR: -0.4 });
    emmy.userData.body.position.y += 0.6;
    oc(V(97.8, 3.0, -2.2), V(97.8, 3.1, -2.2), [1.0, 0.12, 11], [1.15, 0.1, 9], p, 42, 0.8, u);
  },
  tearClose(u, p) {
    applyPreset('inNight', V(100, 0, -2)); roomMode(R1, true);
    place(emmy, 97.6, 0.3, -2.2, 1.41); pose(emmy, { face: 'cry', sit: 1, pitch: 0.2 });
    emmy.userData.body.position.y += 0.6;
    const hd = V(97.8, 4.65, -2.2);
    grade.uniforms.sat.value = 0.8;
    oc(hd, hd, [1.66, 0.05, 4.6], [1.52, 0.04, 3.9], p, 36, 0.6, u);
  },
  porch(u, p) {
    applyPreset('dusk', V(8, 0, -9));
    place(emmy, 8.4, 0, -7.6, -2.3); pose(emmy, { face: 'sad', pitch: 0.15 });
    place(geo, 6.4, 0.3, -9.4, 0.84); pose(geo, { face: 'smile' });
    windowGlows.forEach((w, i) => w.material.opacity = (i % 4 === 0 ? 0.5 : 0));
    oc(V(7.4, 3.2, -8.5), V(7.4, 3.4, -8.5), [-0.95, 0.06, 17], [-0.8, 0.06, 14], p, 40, 1, u);
  },
  ask(u, p) {
    applyPreset('dusk', V(8, 0, -9));
    place(emmy, 8.4, 0, -7.6, -2.3); pose(emmy, { face: u > 0.5 ? 'o' : 'sad', pitch: -0.12 });
    place(geo, 6.4, 0.3, -9.4, 0.84); pose(geo, { face: 'neutral' });
    const hd = V(8.4, 4.8, -7.6);
    oc(hd, hd, [-1.72, 0.1, 9.5], [-1.78, 0.1, 8.5], p, 38, 0.8, u);
  },
  walk(u, p) {
    const z = -20 - u * 2.2;
    applyPreset('night', V(0, 0, z));
    place(geo, -3.6, 0, z, Math.PI); place(emmy, -0.3, 0, z, Math.PI);
    pose(geo, { walk: 0.8, phase: u * 6.5, face: 'smile', armLz: 0.3 }); pose(emmy, { walk: 0.8, phase: u * 6.5 + 0.4, face: 'smile', armRz: 0.3 });
    geo.userData.armL.rotation.x = emmy.userData.armR.rotation.x = 0;
    windowGlows.forEach((w) => w.material.opacity = 0.3);
    const t = V(-1.95, 3.3, z);
    oc(t, t, [Math.PI + 0.3, 0.08, 13], [Math.PI + 0.15, 0.08, 10.5], p, 40, 1, u);
  },
  kneel(u, p) {
    applyPreset('inNight', V(200, 0, -2)); roomMode(R2, true);
    place(geo, 196.2, 0, 3.6, Math.PI); pose(geo, { kneel: ease(u / 0.8), armL: -0.9, armR: -0.9, face: 'smile', pitch: 0.3 });
    place(emmy, 193.4, 0, 5.6, 2.5); pose(emmy, { face: 'o', pitch: 0.35 });
    const k = ease((u - 1.4) / 1.6);
    placeCrate(195.8, lerp(-1.6, 1.9, k));
    geoLight.position.set(195.8, 1.5, 1.9); geoLight.intensity = 8 * k;
    oc(V(196.6, 1.8, 2.8), V(196.4, 1.6, 2.6), [1.45, 0.3, 10], [1.3, 0.26, 8.5], p, 40, 0.8, u);
  },
  reveal(u, p) {
    applyPreset('inNight', V(200, 0, -2)); roomMode(R2, true);
    placeCrate(195.8, 1.9); geoLight.position.set(195.8, 2, 1.9); geoLight.intensity = 10;
    place(geo, 196.2, 0, 3.6, Math.PI); pose(geo, { kneel: 1, armL: -0.9, armR: -0.9, face: 'smile', pitch: 0.4 });
    updateSparkles(u, V(195.8, 0.5, 1.9), 1.6, 3, 1);
    const t = V(195.8, 0.6, 1.9);
    oc(t, t, [1.3, 0.75, 6.0], [1.2, 0.95, 4.6], p, 42, 0.5, u);
  },
  shelf(u, p) {
    applyPreset('inNight', V(203, 0, -6)); roomMode(R2, true);
    placeCrate(195.8, 1.9); geoLight.position.set(204.3, 4, -4.5); geoLight.intensity = 4;
    updateSparkles(u, V(204.3, 1.4, -5.6), 3, 6, 0.6);
    oc(V(204.3, 2.4, -6.3), V(204.3, 5.6, -6.3), [-0.12, 0.04, 7.5], [0.1, 0.0, 7.0], p, 40, 0.5, u);
  },
  geoSmile(u, p) {
    applyPreset('inNight', V(203, 0, -6)); roomMode(R2, true); geoLight.position.set(204.3, 4, -4.5); geoLight.intensity = 10;
    place(geo, 202.8, 0, -3.0, -0.2); pose(geo, { face: 'smile', breath: u, yaw: 0.15 });
    updateSparkles(u, V(204.3, 1.4, -5.6), 3, 6, 0.5);
    const hd = V(202.8, 4.95, -3.0);
    oc(hd, hd, [0.15, 0.05, 5.2], [0.02, 0.04, 4.4], p, 36, 0.6, u);
  },
  finale(u, p) {
    applyPreset('inNight', V(203, 0, -6)); roomMode(R2, true); geoLight.position.set(204.3, 4, -3.5); geoLight.intensity = 14;
    place(geo, 203.0, 0, -2.6, Math.PI / 2 - 0.1); place(emmy, 204.6, 0, -2.6, -Math.PI / 2 + 0.1);
    pose(geo, { face: 'happy', armL: -1.4, armR: -1.4, armLz: -0.25, armRz: -0.25, pitch: 0.1 });
    pose(emmy, { face: 'happy', armL: -1.3, armR: -1.3, armLz: -0.3, armRz: -0.3, roll: 0.15, pitch: 0.2 });
    updateSparkles(u, V(203.8, 0.5, -4), 4, 8, 1);
    oc(V(203.8, 4.0, -2.6), V(203.8, 3.6, -3.0), [0.05, 0.12, 7.5], [0.0, 0.3, 11.5], p, 40, 0.5, u);
  },
};

// ---------------------------------------------------------------- captions + frame
const out = document.getElementById('out');
const ctx = out.getContext('2d');
await document.fonts.load('800 60px Cap');
function caption(t) {
  for (const L of TL.lines) {
    if (t < L.speech - 0.05 || t > L.speech + L.dur + 0.25) continue;
    let w = null;
    for (const x of L.words) if (x.t <= t) w = x;
    if (!w) return;
    const age = t - w.t, s = 1 + 0.12 * Math.max(0, 1 - age / 0.09);
    ctx.save(); ctx.translate(W / 2, H * 0.585); ctx.scale(s, s);
    ctx.font = '800 58px Cap'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.miterLimit = 2;
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3;
    ctx.strokeStyle = '#000'; ctx.lineWidth = 10; ctx.strokeText(w.w, 0, 0);
    ctx.shadowColor = 'transparent'; ctx.fillStyle = '#fff'; ctx.fillText(w.w, 0, 0);
    ctx.restore();
    return;
  }
}
function resetWorld() {
  for (const o of [emmy, geo, scooter, matcha, phone, neighborJar, fallingStar]) o.visible = false;
  fallGlow.material.opacity = 0; emmy.rotation.set(0, 0, 0);
  updateRain(0, V(0, 0, 0), false); updateSparkles(0, V(0, 0, 0), 1, 1, 0);
  grade.uniforms.sat.value = 1.08; geoLight.intensity = 0; placeCrate(195.8, -1.6);
  fillJar(jar, 0, 0, 0);
}
window.renderAt = function (t) {
  const i = Math.max(0, TL.lines.findIndex(L => t >= L.start && t < L.end));
  const L = TL.lines[i];
  const u = t - L.start, d = L.end - L.start;
  resetWorld();
  SHOTS[L.shot](u, u / d, L);
  sky.position.copy(camera.position);
  fill.position.copy(camera.position).add(V(0, 1.5, 0));
  updateBokeh(t, ['town', 'matcha', 'jarGlow', 'porch', 'walk', 'finale', 'shelf'].includes(L.shot) ? 1 : 0.4);
  let flash = L.flash ? Math.max(0, 1 - u / 0.7) ** 1.6 : 0;
  const end = TL.lines[TL.lines.length - 1];
  const fadeOut = clamp((t - (end.speech + end.dur + 0.4)) / 1.2);
  flash = Math.max(flash, fadeOut);
  grade.uniforms.flash.value = flash; grade.uniforms.time.value = t;
  composer.render();
  ctx.drawImage(glCanvas, 0, 0, W, H);
  if (fadeOut < 0.5) caption(t);
  if (fadeOut > 0) {
    ctx.globalAlpha = clamp((fadeOut - 0.5) * 2); ctx.fillStyle = '#22306b'; ctx.textAlign = 'center';
    ctx.font = '800 44px Cap'; ctx.fillText('Geo & Emmy', W / 2, H * 0.5); ctx.globalAlpha = 1;
  }
  return out.toDataURL('image/jpeg', 0.92);
};
window.TOTAL = TL.total;
window.__dbg = { PRESETS, hemi, sun, renderer, bloom, scene, camera, grade, R1, R2, geoLight, lampLights };
window.ready = true;
