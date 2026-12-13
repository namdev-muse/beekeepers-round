// The Beekeeper's Round v0.1.0 — 3D honeycomb routing puzzle.
// Three.js 0.160.0 via CDN import map, no build step. The sim lives
// in physics.js (pure, deterministic); this file owns the apiary
// scene, the comb board, input, juice and the ledger UI.
//
// One readable verb: tap a comb cell to turn it 60 degrees (1 turn)
// and route honey from the hive entrance to every brood/flower
// cell. Glowing channels show where honey IS, never where it
// should go (no oracle).
import * as THREE from 'three';
import {
  VERSION, LEVELS, levelById, createGame, applyAction, scoreFor,
  rankFor, rotatableCells, targetCells, cellDef,
} from './physics.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SAVE_KEY = 'beekeepers-round-save-v1';

// ------------------------------------------------------------------
// Save + settings
// ------------------------------------------------------------------
const defaultSettings = {
  volume: 80, shake: true, flash: true, music: true, sfx: true,
  largeText: false, contrast: false, muted: false,
};
let save = { unlocked: 1, best: {}, settings: { ...defaultSettings } };
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) {
    const parsed = JSON.parse(raw);
    save = {
      unlocked: Math.max(1, Math.min(LEVELS.length, parsed.unlocked || 1)),
      best: parsed.best || {},
      settings: { ...defaultSettings, ...(parsed.settings || {}) },
    };
  }
} catch { /* fresh save */ }
if (params.get('unlock') === '1') save.unlocked = LEVELS.length;
function persist() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ }
}
const settings = save.settings;

// ------------------------------------------------------------------
// Audio: generative Web Audio — wooden taps, a honey hum that lifts
// as targets connect, a denial buzz, a win chime, plucked apiary
// music. Everything is synthesised; no audio files.
// ------------------------------------------------------------------
let audioCtx = null;
let masterGain = null;
let musicTimer = null;
let musicStep = 0;
function ensureAudio() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return;
  }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = settings.muted ? 0 : settings.volume / 100;
    masterGain.connect(audioCtx.destination);
    startMusic();
  } catch { audioCtx = null; }
}
function tone(freq, dur, { type = 'sine', gain = 0.16, slideTo = null, delay = 0 } = {}) {
  if (!audioCtx || !settings.sfx) return;
  const t0 = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(masterGain);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}
function knock() {
  if (!audioCtx || !settings.sfx) return;
  tone(190, 0.11, { type: 'triangle', gain: 0.22, slideTo: 95 });
  tone(720, 0.05, { type: 'sine', gain: 0.05 });
}
function humLift(targets) {
  const base = 262 * Math.pow(1.335, targets);
  tone(base, 0.5, { type: 'sine', gain: 0.13, slideTo: base * 1.5 });
  tone(base * 2, 0.4, { type: 'sine', gain: 0.05, slideTo: base * 3, delay: 0.05 });
}
function buzz() {
  tone(98, 0.22, { type: 'square', gain: 0.07, slideTo: 82 });
  tone(104, 0.22, { type: 'square', gain: 0.05, slideTo: 87 });
}
function winChime() {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
    tone(f, 0.55, { type: 'triangle', gain: 0.15, delay: i * 0.11 }));
}
function failTone() {
  tone(330, 0.4, { type: 'triangle', gain: 0.12, slideTo: 247 });
  tone(247, 0.55, { type: 'triangle', gain: 0.12, slideTo: 196, delay: 0.18 });
}
const SCALE = [262, 294, 330, 392, 440, 523, 587, 659];
const MELODY = [0, 2, 4, 2, 5, 4, 2, 1, 0, 2, 4, 7, 5, 4, 2, -1];
function startMusic() {
  if (musicTimer || !audioCtx) return;
  musicTimer = setInterval(() => {
    if (!settings.music || settings.muted || !audioCtx) return;
    const note = MELODY[musicStep % MELODY.length];
    musicStep++;
    if (note < 0) return;
    const t0 = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = SCALE[note];
    g.gain.setValueAtTime(0.045, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.9);
    osc.connect(g).connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + 1);
  }, 460);
}
function applyAudioSettings() {
  if (masterGain) masterGain.gain.value = settings.muted ? 0 : settings.volume / 100;
  $('btn-mute').textContent = settings.muted ? 'Sound: off' : 'Sound: on';
  $('btn-mute-hud').textContent = settings.muted ? '✕' : '♪';
}

// ------------------------------------------------------------------
// Renderer / scene — sunlit apiary, ACES, soft shadows
// ------------------------------------------------------------------
const wrap = $('canvas-wrap');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;
wrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fd0ec);
scene.fog = new THREE.Fog(0xc4e2d9, 26, 60);

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 120);
const camBase = new THREE.Vector3(0, 0.4, 15);
camera.position.copy(camBase);

const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x8aa86b, 0.85);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0cd, 2.4);
sun.position.set(7, 11, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -12; sun.shadow.camera.right = 12;
sun.shadow.camera.top = 10; sun.shadow.camera.bottom = -8;
sun.shadow.bias = -0.0004;
scene.add(sun);
const fill = new THREE.DirectionalLight(0xbcd9ff, 0.5);
fill.position.set(-8, 4, 6);
scene.add(fill);

// Procedural canvas textures: wax comb, timber grain, meadow.
function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
const waxTex = canvasTexture(256, (g, s) => {
  g.fillStyle = '#f3d98b'; g.fillRect(0, 0, s, s);
  const r = 13;
  for (let row = 0; row < 12; row++) {
    for (let col = 0; col < 12; col++) {
      const x = col * r * 1.74 + (row % 2 ? r * 0.87 : 0);
      const y = row * r * 1.5;
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = Math.PI / 3 * k + Math.PI / 6;
        const px = x + Math.cos(a) * r * 0.92;
        const py = y + Math.sin(a) * r * 0.92;
        if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath();
      g.fillStyle = row % 3 === 0 ? '#eec96f' : '#f6e09c';
      g.fill();
      g.strokeStyle = 'rgba(185,111,13,0.55)';
      g.lineWidth = 2;
      g.stroke();
    }
  }
});
const timberTex = canvasTexture(256, (g, s) => {
  g.fillStyle = '#96703f'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 46; i++) {
    const y = (i * 37) % s;
    g.strokeStyle = i % 3 ? 'rgba(90,60,28,0.35)' : 'rgba(210,170,110,0.4)';
    g.lineWidth = 1 + (i % 4);
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(s * 0.3, y + ((i * 13) % 9) - 4, s * 0.7, y + ((i * 7) % 9) - 4, s, y);
    g.stroke();
  }
});
const meadowTex = canvasTexture(512, (g, s) => {
  g.fillStyle = '#87ab63'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 2600; i++) {
    const x = (i * 197) % s; const y = (i * 311) % s;
    g.fillStyle = ['#7d9b6a', '#97ba72', '#6f8f57', '#a9c47e'][i % 4];
    g.fillRect(x, y, 3, 7);
  }
  for (let i = 0; i < 130; i++) {
    const x = (i * 271) % s; const y = (i * 173) % s;
    g.fillStyle = ['#f7ecd2', '#f5b93f', '#d98cae'][i % 3];
    g.beginPath(); g.arc(x, y, 3.2, 0, Math.PI * 2); g.fill();
  }
});
meadowTex.repeat.set(6, 6);

const MAT = {
  wax: new THREE.MeshStandardMaterial({ map: waxTex, roughness: 0.62 }),
  waxSide: new THREE.MeshStandardMaterial({ color: 0xd9a94e, roughness: 0.7 }),
  decoy: new THREE.MeshStandardMaterial({ color: 0xb8a888, roughness: 0.95 }),
  entrance: new THREE.MeshStandardMaterial({ color: 0x8a6844, map: timberTex, roughness: 0.85 }),
  brood: new THREE.MeshStandardMaterial({ color: 0xe8b45a, map: waxTex, roughness: 0.55 }),
  flower: new THREE.MeshStandardMaterial({ color: 0xa9c47e, roughness: 0.7 }),
  timber: new THREE.MeshStandardMaterial({ map: timberTex, roughness: 0.85 }),
  timberDark: new THREE.MeshStandardMaterial({ color: 0x654a2c, roughness: 0.9 }),
  channelDry: new THREE.MeshStandardMaterial({ color: 0x9c6a24, roughness: 0.85 }),
  channelWet: new THREE.MeshStandardMaterial({
    color: 0xf5a623, roughness: 0.25,
    emissive: 0xb96f0d, emissiveIntensity: 0.85,
  }),
  brass: new THREE.MeshStandardMaterial({ color: 0xc9973f, metalness: 0.75, roughness: 0.35 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x4c4a46, metalness: 0.6, roughness: 0.55 }),
  cream: new THREE.MeshStandardMaterial({ color: 0xfdf3d8, roughness: 0.6 }),
  petal: new THREE.MeshStandardMaterial({ color: 0xf3e3ee, roughness: 0.55 }),
  petalPink: new THREE.MeshStandardMaterial({ color: 0xd98cae, roughness: 0.55 }),
  sage: new THREE.MeshStandardMaterial({ color: 0x7d9b6a, roughness: 0.9 }),
  sageDark: new THREE.MeshStandardMaterial({ color: 0x57744a, roughness: 0.9 }),
  terracotta: new THREE.MeshStandardMaterial({ color: 0xc1663e, roughness: 0.85 }),
  whitePaint: new THREE.MeshStandardMaterial({ color: 0xf2ead6, roughness: 0.8 }),
  darkHole: new THREE.MeshStandardMaterial({ color: 0x2c1c0c, roughness: 1 }),
};

// ------------------------------------------------------------------
// Apiary set dressing: meadow, hive boxes, trees, clouds, flowers
// ------------------------------------------------------------------
const world = new THREE.Group();
scene.add(world);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(34, 48),
  new THREE.MeshStandardMaterial({ map: meadowTex, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = -4.6;
ground.receiveShadow = true;
world.add(ground);

function hiveBox(x, z, scale, paintMat, rotY) {
  const g = new THREE.Group();
  const tiers = 3;
  for (let i = 0; i < tiers; i++) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.62, 1.25), i % 2 ? MAT.timber : paintMat);
    box.position.y = 0.31 + i * 0.64;
    box.castShadow = box.receiveShadow = true;
    g.add(box);
    const rim = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.09, 1.35), MAT.timberDark);
    rim.position.y = 0.64 + i * 0.64;
    rim.castShadow = true;
    g.add(rim);
  }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.45, 0.62, 4), MAT.terracotta);
  roof.position.y = 0.31 + tiers * 0.64 + 0.28;
  roof.rotation.y = Math.PI / 4;
  roof.scale.z = 0.78;
  roof.castShadow = true;
  g.add(roof);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.13, 0.05), MAT.darkHole);
  slot.position.set(0, 0.22, 0.65);
  g.add(slot);
  const stand = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.14, 1.45), MAT.timberDark);
  stand.position.y = 0.02;
  stand.castShadow = stand.receiveShadow = true;
  g.add(stand);
  g.position.set(x, -4.55, z);
  g.scale.setScalar(scale);
  g.rotation.y = rotY;
  world.add(g);
  return g;
}
hiveBox(-7.6, -3.4, 1.25, MAT.whitePaint, 0.35);
hiveBox(7.8, -3.8, 1.1, MAT.sage, -0.3);
hiveBox(-10.5, -6.5, 1.5, MAT.terracotta, 0.5);
hiveBox(10.8, -7, 1.45, MAT.whitePaint, -0.45);
hiveBox(0, -11, 1.7, MAT.sage, 0.08);

function tree(x, z, scale) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 2.6, 7), MAT.timberDark);
  trunk.position.y = 1.3;
  trunk.castShadow = true;
  g.add(trunk);
  const blobs = [[0, 3.4, 0, 1.7], [-1, 2.7, 0.3, 1.15], [1, 2.8, -0.2, 1.25], [0.3, 4.3, 0, 1.2]];
  blobs.forEach(([bx, by, bz, br], i) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(br, 1), i % 2 ? MAT.sage : MAT.sageDark);
    m.position.set(bx, by, bz);
    m.castShadow = true;
    g.add(m);
  });
  g.position.set(x, -4.55, z);
  g.scale.setScalar(scale);
  world.add(g);
}
tree(-12, -8, 1.5); tree(12.5, -9, 1.7); tree(-6, -13, 1.9); tree(6.5, -13.5, 1.8); tree(0, -16, 2.2);

// Clover flowers + grass tufts in the foreground meadow.
{
  const stemGeo = new THREE.CylinderGeometry(0.02, 0.03, 0.5, 5);
  const headGeo = new THREE.IcosahedronGeometry(0.11, 0);
  const petalMats = [MAT.cream, MAT.petalPink, new THREE.MeshStandardMaterial({ color: 0xf5b93f, roughness: 0.6 })];
  for (let i = 0; i < 90; i++) {
    const x = Math.sin(i * 12.9898) * 13;
    const z = -1 - ((i * 7.13) % 7) + (i % 5 === 0 ? 4.4 : 0);
    if (Math.abs(x) < 5.6 && z > -2.5) continue;
    const stem = new THREE.Mesh(stemGeo, MAT.sageDark);
    stem.position.set(x, -4.32, z);
    world.add(stem);
    const head = new THREE.Mesh(headGeo, petalMats[i % 3]);
    head.position.set(x, -4.02, z);
    head.castShadow = true;
    world.add(head);
  }
  const tuftGeo = new THREE.ConeGeometry(0.16, 0.55, 5);
  for (let i = 0; i < 70; i++) {
    const x = Math.cos(i * 7.77) * 14;
    const z = 2.6 - ((i * 3.71) % 9);
    if (Math.abs(x) < 5.4 && z > -2) continue;
    const tuft = new THREE.Mesh(tuftGeo, i % 2 ? MAT.sage : MAT.sageDark);
    tuft.position.set(x, -4.35, z);
    tuft.rotation.z = Math.sin(i * 3.3) * 0.18;
    world.add(tuft);
  }
}

// Drifting clouds.
const clouds = [];
for (let i = 0; i < 7; i++) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.92 });
  for (let j = 0; j < 4; j++) {
    const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8 + (j % 3) * 0.35, 1), mat);
    puff.position.set(j * 1.05 - 1.6, Math.sin(j * 2.1) * 0.25, 0);
    puff.scale.y = 0.55;
    g.add(puff);
  }
  g.position.set(-16 + i * 5.2, 6.4 + (i % 3) * 1.1, -15 - (i % 2) * 4);
  world.add(g);
  clouds.push(g);
}

// Bees: striped ellipsoid, fluttering wings, lazy orbit paths.
const bees = [];
{
  const bodyGeo = new THREE.SphereGeometry(0.16, 14, 10);
  const stripeGeo = new THREE.TorusGeometry(0.145, 0.045, 8, 18);
  const wingGeo = new THREE.CircleGeometry(0.17, 12);
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, roughness: 0.3,
  });
  const beeAmber = new THREE.MeshStandardMaterial({ color: 0xf0a92e, roughness: 0.55 });
  const beeDark = new THREE.MeshStandardMaterial({ color: 0x3a2a12, roughness: 0.7 });
  for (let i = 0; i < 14; i++) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(bodyGeo, beeAmber);
    body.scale.set(1.35, 1, 1);
    body.castShadow = true;
    g.add(body);
    [-0.07, 0.08].forEach((ox) => {
      const stripe = new THREE.Mesh(stripeGeo, beeDark);
      stripe.position.x = ox;
      stripe.rotation.y = Math.PI / 2;
      stripe.scale.set(1, 1, 0.9);
      g.add(stripe);
    });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), beeDark);
    head.position.x = 0.24;
    g.add(head);
    const wings = [];
    [-1, 1].forEach((side) => {
      const wing = new THREE.Mesh(wingGeo, wingMat);
      wing.position.set(-0.02, 0.15, side * 0.13);
      wing.rotation.x = -Math.PI / 2.4 * side;
      g.add(wing);
      wings.push(wing);
    });
    g.scale.setScalar(0.72);
    world.add(g);
    bees.push({
      g, wings,
      cx: Math.sin(i * 2.4) * 7.5, cy: 0.2 + (i % 5) * 0.7, cz: 0.2 - (i % 4) * 0.9,
      rx: 1.6 + (i % 4) * 0.7, rz: 0.9 + (i % 3) * 0.5,
      speed: 0.35 + (i % 5) * 0.09, phase: i * 1.37,
    });
  }
}

// Pollen particle pool for connect / win bursts.
const POLLEN_N = 320;
const pollenPos = new Float32Array(POLLEN_N * 3);
const pollenVel = new Float32Array(POLLEN_N * 3);
const pollenLife = new Float32Array(POLLEN_N);
const pollenGeo = new THREE.BufferGeometry();
pollenGeo.setAttribute('position', new THREE.BufferAttribute(pollenPos, 3));
const pollen = new THREE.Points(pollenGeo, new THREE.PointsMaterial({
  color: 0xffcf6e, size: 0.13, transparent: true, opacity: 0.95, depthWrite: false,
}));
pollen.frustumCulled = false;
scene.add(pollen);
let pollenCursor = 0;
function burst(x, y, z, count, spread = 1.6) {
  for (let n = 0; n < count; n++) {
    const i = pollenCursor;
    pollenCursor = (pollenCursor + 1) % POLLEN_N;
    pollenPos[i * 3] = x; pollenPos[i * 3 + 1] = y; pollenPos[i * 3 + 2] = z;
    const a = Math.random() * Math.PI * 2;
    const v = (0.4 + Math.random() * 0.9) * spread;
    pollenVel[i * 3] = Math.cos(a) * v;
    pollenVel[i * 3 + 1] = Math.random() * 1.7 * spread;
    pollenVel[i * 3 + 2] = Math.sin(a) * v * 0.4 + 0.5;
    pollenLife[i] = 0.9 + Math.random() * 0.7;
  }
}
function stepPollen(dt) {
  for (let i = 0; i < POLLEN_N; i++) {
    if (pollenLife[i] <= 0) { pollenPos[i * 3 + 1] = -50; continue; }
    pollenLife[i] -= dt;
    pollenVel[i * 3 + 1] -= 2.2 * dt;
    pollenPos[i * 3] += pollenVel[i * 3] * dt;
    pollenPos[i * 3 + 1] += pollenVel[i * 3 + 1] * dt;
    pollenPos[i * 3 + 2] += pollenVel[i * 3 + 2] * dt;
  }
  pollenGeo.attributes.position.needsUpdate = true;
}
for (let i = 0; i < POLLEN_N; i++) pollenPos[i * 3 + 1] = -50;

// ------------------------------------------------------------------
// Comb board: timber hive frame + hexagonal cells with channels
// ------------------------------------------------------------------
const R = 0.62; // cell radius
const board = new THREE.Group();
scene.add(board);
let cellViews = new Map(); // id -> {group, arms[], cell, targetRotZ}
let boardBounds = { w: 8, h: 6, cx: 0, cy: 0 };

function axialXY(q, r) {
  return { x: Math.sqrt(3) * R * (q + r / 2), y: 1.5 * R * r };
}

const hexShape = new THREE.Shape();
for (let k = 0; k < 6; k++) {
  const a = Math.PI / 2 - k * Math.PI / 3;
  const x = Math.cos(a) * R * 0.96;
  const y = Math.sin(a) * R * 0.96;
  if (k === 0) hexShape.moveTo(x, y); else hexShape.lineTo(x, y);
}
hexShape.closePath();
const hexGeo = new THREE.ExtrudeGeometry(hexShape, {
  depth: 0.34, bevelEnabled: true, bevelThickness: 0.045, bevelSize: 0.045, bevelSegments: 2,
});
hexGeo.translate(0, 0, -0.17);
const armGeo = new THREE.BoxGeometry(R * 0.98, R * 0.36, 0.1);
armGeo.translate(R * 0.46, 0, 0);
const hubGeo = new THREE.CylinderGeometry(R * 0.3, R * 0.3, 0.12, 18);
hubGeo.rotateX(Math.PI / 2);
const pinGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.2, 12);
pinGeo.rotateX(Math.PI / 2);
const nailGeo = new THREE.SphereGeometry(0.05, 8, 6);

function cellFaceMat(cell) {
  if (cell.kind === 'entrance') return MAT.entrance;
  if (cell.kind === 'decoy') return MAT.decoy;
  if (cell.kind === 'target') return cell.label && cell.label.includes('flower') ? MAT.flower : MAT.brood;
  return MAT.wax;
}

function buildBoard(level) {
  while (board.children.length) board.remove(board.children[0]);
  cellViews = new Map();

  const pts = level.cells.map((c) => axialXY(c.q, c.r));
  const minX = Math.min(...pts.map((p) => p.x)) - R * 1.35;
  const maxX = Math.max(...pts.map((p) => p.x)) + R * 1.35;
  const minY = Math.min(...pts.map((p) => p.y)) - R * 1.45;
  const maxY = Math.max(...pts.map((p) => p.y)) + R * 1.45;
  boardBounds = {
    w: maxX - minX, h: maxY - minY,
    cx: (minX + maxX) / 2, cy: (minY + maxY) / 2,
  };

  // Backboard: pale waxed linen inside the frame.
  const linenTex = waxTex.clone();
  linenTex.repeat.set(6, 5);
  linenTex.needsUpdate = true;
  const back = new THREE.Mesh(
    new THREE.BoxGeometry(boardBounds.w, boardBounds.h, 0.16),
    new THREE.MeshStandardMaterial({ color: 0xe9d9ae, map: linenTex, roughness: 0.95 }));
  back.position.set(boardBounds.cx, boardBounds.cy, -0.34);
  back.receiveShadow = true;
  board.add(back);

  // Timber frame rails + corner pegs + hanging bar.
  const rail = 0.34;
  const mkRail = (w, h, x, y) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.5), MAT.timber);
    m.position.set(x, y, -0.12);
    m.castShadow = m.receiveShadow = true;
    board.add(m);
  };
  mkRail(boardBounds.w + rail * 2, rail, boardBounds.cx, maxY + rail / 2);
  mkRail(boardBounds.w + rail * 2, rail, boardBounds.cx, minY - rail / 2);
  mkRail(rail, boardBounds.h, minX - rail / 2, boardBounds.cy);
  mkRail(rail, boardBounds.h, maxX + rail / 2, boardBounds.cy);
  [[minX - rail / 2, maxY + rail / 2], [maxX + rail / 2, maxY + rail / 2],
   [minX - rail / 2, minY - rail / 2], [maxX + rail / 2, minY - rail / 2]].forEach(([x, y]) => {
    const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.72, 10), MAT.timberDark);
    peg.rotation.x = Math.PI / 2;
    peg.position.set(x, y, -0.05);
    peg.castShadow = true;
    board.add(peg);
  });
  // Easel legs so the frame stands in the meadow.
  [-1, 1].forEach((side) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.4, 0.3), MAT.timber);
    leg.position.set(boardBounds.cx + side * (boardBounds.w / 2 - 0.4), minY - 1.7, -0.55);
    leg.rotation.x = 0.16;
    leg.castShadow = true;
    board.add(leg);
  });

  for (const cell of level.cells) {
    const { x, y } = axialXY(cell.q, cell.r);
    const group = new THREE.Group();
    group.position.set(x, y, 0);
    const spinner = new THREE.Group();
    group.add(spinner);

    const hex = new THREE.Mesh(hexGeo, cellFaceMat(cell));
    hex.castShadow = hex.receiveShadow = true;
    hex.userData.cellId = cell.id;
    spinner.add(hex);

    // Channel arms in the authored orientation; the spinner carries
    // scramble + taps, so arms always match the sim mask.
    const arms = [];
    for (const d of cell.mask) {
      const arm = new THREE.Mesh(armGeo, MAT.channelDry);
      arm.rotation.z = -d * Math.PI / 3;
      arm.position.z = 0.24;
      arm.castShadow = true;
      spinner.add(arm);
      arms.push(arm);
    }
    const hub = new THREE.Mesh(hubGeo, MAT.channelDry);
    hub.position.z = 0.24;
    spinner.add(hub);
    arms.push(hub);

    if (cell.rotatable) {
      const pin = new THREE.Mesh(pinGeo, MAT.brass);
      pin.position.z = 0.36;
      spinner.add(pin);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), MAT.brass);
      knob.position.z = 0.48;
      knob.castShadow = true;
      spinner.add(knob);
    } else {
      // Pinned fast: iron nails that never turn with the cell.
      [[-0.34, 0.34], [0.34, 0.34], [-0.34, -0.34], [0.34, -0.34]].forEach(([nx, ny]) => {
        const nail = new THREE.Mesh(nailGeo, MAT.iron);
        nail.position.set(nx * R, ny * R, 0.26);
        group.add(nail);
      });
    }

    if (cell.kind === 'entrance') {
      const hole = new THREE.Mesh(new THREE.CircleGeometry(0.21, 20), MAT.darkHole);
      hole.position.z = 0.42;
      group.add(hole);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 0.42), MAT.timberDark);
      strip.position.set(0, -R * 0.78, 0.28);
      strip.castShadow = true;
      group.add(strip);
    }
    if (cell.kind === 'target' && cell.label && cell.label.includes('flower')) {
      const centre = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0xf5b93f, roughness: 0.5 }));
      centre.position.z = 0.42;
      group.add(centre);
      for (let k = 0; k < 6; k++) {
        const petal = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8),
          k % 2 ? MAT.petalPink : MAT.petal);
        const a = k * Math.PI / 3;
        petal.position.set(Math.cos(a) * 0.27, Math.sin(a) * 0.27, 0.4);
        petal.scale.set(1, 0.72, 0.5);
        petal.rotation.z = a;
        petal.castShadow = true;
        group.add(petal);
      }
    }
    if (cell.kind === 'target' && !(cell.label && cell.label.includes('flower'))) {
      // Brood: a cluster of pale larvae pearls in the cell.
      [[0, 0.1], [-0.17, -0.08], [0.17, -0.08], [0, -0.2]].forEach(([lx, ly]) => {
        const larva = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), MAT.cream);
        larva.position.set(lx, ly, 0.4);
        larva.scale.set(0.85, 1.1, 0.7);
        larva.castShadow = true;
        group.add(larva);
      });
    }
    if (cell.kind === 'decoy') {
      const crack = new THREE.Mesh(new THREE.BoxGeometry(R * 1.15, 0.045, 0.03), MAT.timberDark);
      crack.rotation.z = 0.7;
      crack.position.z = 0.27;
      group.add(crack);
    }

    board.add(group);
    cellViews.set(cell.id, {
      group, spinner, arms, cell, x, y,
      rotZ: -cell.rot * Math.PI / 3,
      targetRotZ: -cell.rot * Math.PI / 3,
      pop: 0,
    });
    spinner.rotation.z = -cell.rot * Math.PI / 3;
  }

  // Selection ring: a brass hex outline around the chosen cell.
  const ringPts = [];
  for (let k = 0; k <= 6; k++) {
    const a = Math.PI / 2 - k * Math.PI / 3;
    ringPts.push(new THREE.Vector3(Math.cos(a) * R * 1.14, Math.sin(a) * R * 1.14, 0));
  }
  const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
  selectionRing = new THREE.Line(ringGeo,
    new THREE.LineBasicMaterial({ color: 0xb96f0d, linewidth: 2 }));
  selectionRing.position.z = 0.55;
  board.add(selectionRing);

  fitCamera();
}
let selectionRing = null;

function fitCamera() {
  const aspect = window.innerWidth / window.innerHeight;
  const vFit = (boardBounds.h / 2 + 1.15) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const hFit = (boardBounds.w / 2 + 2.5) /
    (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect);
  const dist = Math.max(vFit, hFit, 9.5);
  camBase.set(boardBounds.cx, boardBounds.cy + 0.25, dist);
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
}

// ------------------------------------------------------------------
// Game state + screens
// ------------------------------------------------------------------
let screen = 'menu'; // menu | playing | paused | complete | gameover
let level = LEVELS[0];
let state = createGame(level);
let selectedIdx = 0;
let trauma = 0;
let lastFeedback = '';
const feedbackCounts = { rotations: 0, denials: 0, connects: 0, wins: 0, fails: 0 };

function selectedCell() {
  const cells = rotatableCells(level);
  return cells[Math.min(selectedIdx, cells.length - 1)];
}

function showOverlay(id) {
  document.querySelectorAll('.overlay').forEach((el) =>
    el.classList.toggle('open', el.id === id));
}
function setHudVisible(on) {
  $('hud').classList.toggle('hidden', !on);
  $('ledger').classList.toggle('hidden', !on);
  $('controls-line').classList.toggle('hidden', !on);
}

let toastTimer = null;
function toast(text) {
  $('toast-text').textContent = text;
  $('toast').classList.add('show');
  $('sr-status').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2600);
}
let introTimer = null;
function intro(text) {
  $('intro-text').textContent = text;
  $('intro').classList.add('show');
  clearTimeout(introTimer);
  introTimer = setTimeout(() => $('intro').classList.remove('show'), 2100);
}
function pop(text, worldX, worldY) {
  const v = new THREE.Vector3(worldX, worldY, 0.6).project(camera);
  const el = document.createElement('span');
  el.className = 'pop';
  el.textContent = text;
  el.style.left = `${(v.x * 0.5 + 0.5) * window.innerWidth}px`;
  el.style.top = `${(-v.y * 0.5 + 0.5) * window.innerHeight}px`;
  el.style.fontSize = '1.35em';
  $('pops').appendChild(el);
  setTimeout(() => el.remove(), 1150);
}

function refreshHud() {
  const left = Math.max(0, level.budget - state.turns);
  $('hud-hive').textContent = `Hive ${level.id} — ${level.name}`;
  const leftEl = $('hud-turns-left');
  leftEl.textContent = `☀ ${left}`;
  leftEl.classList.toggle('low', left <= 3 && state.status === 'playing');
  $('hud-turns').textContent = `Turn ${state.turns} / ${level.budget} · par ${level.par}`;
  const targets = targetCells(level);
  const tEl = $('hud-targets');
  tEl.textContent = `Fed ${state.targets}/${targets.length}`;
  tEl.classList.toggle('fed', state.targets === targets.length);
  $('hud-score').textContent = `${scoreFor(level, state)} pts`;
  $('hud-bar').style.width = `${(left / level.budget) * 100}%`;
  $('hud-par-marker').style.left = `${((level.budget - level.par) / level.budget) * 100}%`;
  $('hint').textContent = level.hint;
  const rows = targets.map((t) => {
    const fed = state.connected.includes(t.id);
    return `<div class="ledger-row${fed ? ' fed' : ''}"><span>${t.label}</span>` +
      `<span class="state">${fed ? 'drinking ✓' : 'thirsty'}</span></div>`;
  }).join('');
  $('ledger-rows').innerHTML = rows;
}

function refreshChannels() {
  const connected = new Set(state.connected);
  for (const view of cellViews.values()) {
    const wet = connected.has(view.cell.id);
    const mat = wet ? MAT.channelWet : MAT.channelDry;
    view.arms.forEach((arm) => { arm.material = mat; });
  }
}

function buildHiveCards() {
  const wrapEl = $('hive-cards');
  wrapEl.innerHTML = '';
  for (const lv of LEVELS) {
    const locked = lv.id > save.unlocked;
    const best = save.best[lv.id];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hive-card';
    btn.disabled = locked;
    btn.innerHTML =
      `<span class="card-hex">${locked ? '?' : lv.id}</span>` +
      `<span class="card-main"><span class="card-name">${locked ? 'Sealed frame' : lv.name}</span><br>` +
      `<span class="card-sub">${locked ? 'Feed the frame before it to unseal' :
        `${targetCells(lv).length} to feed · par ${lv.par} · ${lv.budget} turns`}</span></span>` +
      `<span class="card-best">${best ? `${best.rank} · ${best.score}` : ''}</span>`;
    btn.addEventListener('click', () => { ensureAudio(); startLevel(lv.id); });
    wrapEl.appendChild(btn);
  }
}

function startLevel(id) {
  level = levelById(id);
  state = createGame(level);
  selectedIdx = 0;
  screen = 'playing';
  buildBoard(level);
  refreshChannels();
  refreshHud();
  setHudVisible(true);
  showOverlay(null);
  intro(`Hive ${level.id} — ${level.name}`);
  $('sr-status').textContent = `Hive ${level.id}, ${level.name}. ${level.hint}`;
}

function toMenu() {
  screen = 'menu';
  level = LEVELS[0];
  state = createGame(level);
  buildBoard(level);
  refreshChannels();
  setHudVisible(false);
  buildHiveCards();
  showOverlay('screen-menu');
}

function endRound() {
  const score = scoreFor(level, state);
  if (state.status === 'won') {
    feedbackCounts.wins++;
    lastFeedback = 'win';
    const rank = rankFor(level, state);
    const prev = save.best[level.id];
    if (!prev || score > prev.score) {
      save.best[level.id] = { score, rank, turns: state.turns };
    }
    save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, level.id + 1));
    persist();
    winChime();
    if (settings.flash) {
      $('flash').classList.add('on');
      setTimeout(() => $('flash').classList.remove('on'), 140);
    }
    for (const t of targetCells(level)) {
      const v = cellViews.get(t.id);
      if (v) burst(v.x, v.y, 0.7, 60, 2.1);
    }
    $('complete-title').textContent = 'The frame is fed';
    $('complete-rank').textContent = rank;
    $('complete-line').textContent =
      `Every cell drinking in ${state.turns} turns (par ${level.par}). ` +
      (rank === 'S' ? 'The queen herself could not have turned it cleaner.' :
       rank === 'A' ? 'A tidy round, keeper.' : 'Fed is fed — the bees approve.');
    $('complete-score').textContent = `${score} pts`;
    $('btn-next').textContent = level.id >= LEVELS.length ? 'Back to the round list' : 'Next frame';
    screen = 'complete';
    setTimeout(() => { if (screen === 'complete') showOverlay('screen-complete'); }, 850);
  } else {
    feedbackCounts.fails++;
    lastFeedback = 'fail';
    failTone();
    trauma = Math.min(1, trauma + 0.35);
    const reasons = {
      'budget-spent': 'The turns ran out with cells still thirsty. The comb keeps its secrets — turn it fresh.',
      'season-turned': 'The season turned before the frame was fed.',
      'wasp-leak': 'Honey leaked into a wasp hole. The wasps send their thanks.',
    };
    $('gameover-title').textContent = 'The round is spent';
    $('gameover-line').textContent = reasons[state.failReason] || reasons['budget-spent'];
    $('gameover-score').textContent = `${score} pts · fed ${state.targets}/${targetCells(level).length}`;
    screen = 'gameover';
    setTimeout(() => { if (screen === 'gameover') showOverlay('screen-gameover'); }, 700);
  }
  refreshHud();
}

function doAction(action) {
  if (screen !== 'playing') return { ok: false, denial: 'hive-ended' };
  ensureAudio();
  const result = applyAction(level, state, action);
  if (!result.ok) {
    feedbackCounts.denials++;
    lastFeedback = `denial:${result.denial}`;
    toast(result.message);
    buzz();
    if (settings.shake) trauma = Math.min(1, trauma + 0.16);
    return result;
  }
  state = result.state;
  if (action.type === 'rotate') {
    feedbackCounts.rotations++;
    lastFeedback = 'rotate';
    knock();
    const view = cellViews.get(action.cell);
    if (view) {
      view.targetRotZ -= Math.PI / 3;
      view.pop = 1;
    }
    const idx = rotatableCells(level).findIndex((c) => c.id === action.cell);
    if (idx >= 0) selectedIdx = idx;
  }
  if (result.events && result.events.targetsGained > 0) {
    feedbackCounts.connects += result.events.targetsGained;
    lastFeedback = 'connect';
    humLift(state.targets);
    for (const id of result.events.newlyConnected) {
      const cell = cellDef(level, id);
      const view = cellViews.get(id);
      if (cell && cell.kind === 'target' && view) {
        burst(view.x, view.y, 0.7, 42, 1.7);
        pop(`${cell.label} fed!`, view.x, view.y + 0.8);
      }
    }
  }
  refreshChannels();
  refreshHud();
  if (state.status !== 'playing') endRound();
  return result;
}

function rotateCell(id) { return doAction({ type: 'rotate', cell: id }); }

// ------------------------------------------------------------------
// Input: raycast taps, keys 1-8, arrows + Enter, R/P/M/Esc
// ------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downAt = null;
renderer.domElement.addEventListener('pointerdown', (ev) => {
  downAt = { x: ev.clientX, y: ev.clientY };
});
renderer.domElement.addEventListener('pointerup', (ev) => {
  if (!downAt) return;
  const moved = Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y);
  downAt = null;
  if (moved > 8 || screen !== 'playing') return;
  pointer.x = (ev.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(ev.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hexes = [...cellViews.values()].map((v) => v.spinner.children[0]);
  const hits = raycaster.intersectObjects(hexes, false);
  if (hits.length) rotateCell(hits[0].object.userData.cellId);
});

window.addEventListener('keydown', (ev) => {
  const key = ev.key.toLowerCase();
  if (key === 'm') { toggleMute(); return; }
  if (screen === 'playing') {
    const cells = rotatableCells(level);
    if (key >= '1' && key <= '8') {
      const cell = cells[Number(key) - 1];
      if (cell) rotateCell(cell.id);
    } else if (key === 'arrowright' || key === 'arrowdown' || key === 'tab') {
      ev.preventDefault();
      selectedIdx = (selectedIdx + 1) % cells.length;
      tone(520, 0.05, { gain: 0.04 });
    } else if (key === 'arrowleft' || key === 'arrowup') {
      ev.preventDefault();
      selectedIdx = (selectedIdx + cells.length - 1) % cells.length;
      tone(470, 0.05, { gain: 0.04 });
    } else if (key === 'enter' || key === ' ') {
      ev.preventDefault();
      rotateCell(selectedCell().id);
    } else if (key === 'r') {
      startLevel(level.id);
    } else if (key === 'p' || key === 'escape') {
      pauseGame();
    }
  } else if (screen === 'paused' && (key === 'p' || key === 'escape')) {
    resumeGame();
  } else if (screen === 'menu' && (key === 'enter' || key === ' ')) {
    ensureAudio();
    startLevel(Math.min(save.unlocked, LEVELS.length));
  }
});

function pauseGame() {
  if (screen !== 'playing') return;
  screen = 'paused';
  showOverlay('screen-pause');
}
function resumeGame() {
  if (screen !== 'paused') return;
  screen = 'playing';
  showOverlay(null);
}
function toggleMute() {
  ensureAudio();
  settings.muted = !settings.muted;
  persist();
  applyAudioSettings();
  toast(settings.muted ? 'Sound off — the bees hum on regardless.' : 'Sound on.');
}

// ------------------------------------------------------------------
// UI wiring
// ------------------------------------------------------------------
$('btn-play').addEventListener('click', () => {
  ensureAudio();
  startLevel(Math.min(save.unlocked, LEVELS.length));
});
$('btn-how').addEventListener('click', () => showOverlay('screen-how'));
$('btn-how-back').addEventListener('click', () => showOverlay('screen-menu'));
$('btn-settings').addEventListener('click', () => showOverlay('screen-settings'));
$('btn-settings-back').addEventListener('click', () => showOverlay('screen-menu'));
$('btn-mute').addEventListener('click', toggleMute);
$('btn-mute-hud').addEventListener('click', toggleMute);
$('btn-pause').addEventListener('click', pauseGame);
$('btn-resume').addEventListener('click', resumeGame);
$('btn-restart-pause').addEventListener('click', () => startLevel(level.id));
$('btn-quit-pause').addEventListener('click', toMenu);
$('btn-next').addEventListener('click', () => {
  if (level.id >= LEVELS.length) toMenu();
  else startLevel(level.id + 1);
});
$('btn-replay').addEventListener('click', () => startLevel(level.id));
$('btn-menu-complete').addEventListener('click', toMenu);
$('btn-retry').addEventListener('click', () => startLevel(level.id));
$('btn-menu-gameover').addEventListener('click', toMenu);
const sealedPages = {
  'chip-nectar': 'A sealed page: nectar stock will limit your turning in later frames.',
  'chip-seal': 'A sealed page: wax seals will lock a cell fast in later frames.',
  'chip-season': 'A sealed page: the turning season will set deadlines in later frames.',
};
for (const [id, text] of Object.entries(sealedPages)) {
  $(id).addEventListener('click', () => { ensureAudio(); toast(text); tone(392, 0.18, { type: 'triangle', gain: 0.07 }); });
}

function bindSettings() {
  $('set-volume').value = settings.volume;
  $('set-shake').checked = settings.shake;
  $('set-flash').checked = settings.flash;
  $('set-music').checked = settings.music;
  $('set-sfx').checked = settings.sfx;
  $('set-text').checked = settings.largeText;
  $('set-contrast').checked = settings.contrast;
  document.body.classList.toggle('large-text', settings.largeText);
  document.body.classList.toggle('contrast', settings.contrast);
  applyAudioSettings();
}
$('set-volume').addEventListener('input', (ev) => {
  settings.volume = Number(ev.target.value);
  persist(); applyAudioSettings();
});
for (const [id, key] of [['set-shake', 'shake'], ['set-flash', 'flash'],
  ['set-music', 'music'], ['set-sfx', 'sfx']]) {
  $(id).addEventListener('change', (ev) => { settings[key] = ev.target.checked; persist(); });
}
$('set-text').addEventListener('change', (ev) => {
  settings.largeText = ev.target.checked;
  document.body.classList.toggle('large-text', settings.largeText);
  persist();
});
$('set-contrast').addEventListener('change', (ev) => {
  settings.contrast = ev.target.checked;
  document.body.classList.toggle('contrast', settings.contrast);
  persist();
});

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  fitCamera();
});
renderer.domElement.addEventListener('webglcontextlost', (ev) => {
  ev.preventDefault();
  toast('The apiary light flickered — restoring the frame…');
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  buildBoard(level);
  refreshChannels();
});

// ------------------------------------------------------------------
// Animation loop: bee orbits, cloud drift, cell tweens, honey pulse,
// trauma shake written to a camera offset only.
// ------------------------------------------------------------------
const clock = new THREE.Clock();
let elapsed = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  for (const bee of bees) {
    const t = elapsed * bee.speed + bee.phase;
    const x = bee.cx + Math.cos(t) * bee.rx;
    const z = bee.cz + Math.sin(t * 1.31) * bee.rz;
    const y = bee.cy + Math.sin(t * 2.3) * 0.32;
    const nx = bee.cx + Math.cos(t + 0.05) * bee.rx;
    const nz = bee.cz + Math.sin((t + 0.05) * 1.31) * bee.rz;
    bee.g.position.set(x, y, z);
    bee.g.rotation.y = Math.atan2(-(nz - z), nx - x);
    bee.g.rotation.z = Math.sin(t * 3.1) * 0.16;
    const flap = Math.sin(elapsed * 46 + bee.phase * 7) * 0.75;
    bee.wings[0].rotation.x = -Math.PI / 2.4 + flap;
    bee.wings[1].rotation.x = Math.PI / 2.4 - flap;
  }
  clouds.forEach((cloud, i) => {
    cloud.position.x += dt * (0.14 + i * 0.02);
    if (cloud.position.x > 22) cloud.position.x = -22;
  });

  // Cell rotation tweens with a small overshoot settle + pop scale.
  for (const view of cellViews.values()) {
    const diff = view.targetRotZ - view.rotZ;
    if (Math.abs(diff) > 0.0005) {
      view.rotZ += diff * Math.min(1, dt * 13);
      view.spinner.rotation.z = view.rotZ;
    }
    if (view.pop > 0) {
      view.pop = Math.max(0, view.pop - dt * 4.2);
      const s = 1 + Math.sin(view.pop * Math.PI) * 0.07;
      view.group.scale.setScalar(s);
    }
  }
  // Honey glow breathes so flow reads in a still frame and in motion.
  MAT.channelWet.emissiveIntensity = 0.78 + Math.sin(elapsed * 3.4) * 0.22;

  // Selection ring follows the chosen cell with a gentle pulse.
  if (selectionRing) {
    const cell = selectedCell();
    const view = cell ? cellViews.get(cell.id) : null;
    selectionRing.visible = screen === 'playing' && !!view;
    if (view) {
      selectionRing.position.x = view.x;
      selectionRing.position.y = view.y;
      const s = 1 + Math.sin(elapsed * 4) * 0.03;
      selectionRing.scale.setScalar(s);
    }
  }

  // Board sway on the menu; still and readable in play.
  if (screen === 'menu') {
    board.rotation.y = Math.sin(elapsed * 0.22) * 0.06;
    board.position.y = Math.sin(elapsed * 0.5) * 0.07;
  } else {
    board.rotation.y *= 0.92;
    board.position.y *= 0.92;
  }

  stepPollen(dt);

  // Camera: base fit + menu drift + trauma shake offset.
  trauma = Math.max(0, trauma - dt * 1.7);
  const shakeAmp = settings.shake ? trauma * trauma * 0.34 : 0;
  const driftX = screen === 'menu' ? Math.sin(elapsed * 0.16) * 0.55 : 0;
  camera.position.set(
    camBase.x + driftX + (Math.random() - 0.5) * shakeAmp,
    camBase.y + (Math.random() - 0.5) * shakeAmp,
    camBase.z);
  camera.lookAt(boardBounds.cx, boardBounds.cy - (camera.aspect < 1 ? boardBounds.h * 0.5 : 0), 0);

  renderer.render(scene, camera);
}

// ------------------------------------------------------------------
// Boot + deep link + test hooks (not in player-facing UI)
// ------------------------------------------------------------------
bindSettings();
buildHiveCards();
buildBoard(level);
refreshChannels();
setHudVisible(false);
showOverlay('screen-menu');
animate();

const deepLevel = Number(params.get('level') || 0);
if (deepLevel >= 1 && deepLevel <= LEVELS.length) startLevel(deepLevel);

window.__beekeepers = {
  version: VERSION,
  info: () => ({
    version: VERSION,
    screen,
    levelId: level.id,
    turn: state.turns,
    budget: level.budget,
    par: level.par,
    status: state.status,
    failReason: state.failReason,
    score: scoreFor(level, state),
    targets: state.targets,
    targetsTotal: targetCells(level).length,
    connected: [...state.connected],
    rots: { ...state.rots },
    selected: selectedCell() ? selectedCell().id : null,
    unlocked: save.unlocked,
    settings: { ...settings },
    feedback: { ...feedbackCounts },
    lastFeedback,
  }),
  startLevel: (id) => startLevel(id),
  rotate: (cell) => rotateCell(cell),
  act: (action) => doAction(action),
};
