// The Beekeeper's Round v0.5.0 — 3D honeycomb routing puzzle.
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
  rankFor, rotatableCells, targetCells, cellDef, DIRS, liveMask, cellKey,
  gustsOf,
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
let humOsc = null;
let humGain = null;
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
    // Ambient bee hum: a soft sawtooth whose pitch and swell lift
    // as more cells drink — the apiary itself reports progress.
    humOsc = audioCtx.createOscillator();
    humOsc.type = 'sawtooth';
    humOsc.frequency.value = 98;
    const humFilter = audioCtx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 420;
    humGain = audioCtx.createGain();
    humGain.gain.value = 0;
    humOsc.connect(humFilter).connect(humGain).connect(masterGain);
    humOsc.start();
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
// Each numbered cell knocks at its own pentatonic pitch, so a
// route played by ear climbs the scale as it crosses the comb.
const KNOCK_SCALE = [196, 220, 247, 294, 330, 392, 440, 494];
function knock(cellIdx = 0) {
  if (!audioCtx || !settings.sfx) return;
  const f = KNOCK_SCALE[Math.max(0, Math.min(7, cellIdx))];
  tone(f, 0.12, { type: 'triangle', gain: 0.22, slideTo: f * 0.52 });
  tone(f * 3.8, 0.045, { type: 'sine', gain: 0.045 });
  tone(f * 2, 0.07, { type: 'sine', gain: 0.06, delay: 0.012 });
}
function settleClick(cellIdx = 0) {
  const f = KNOCK_SCALE[Math.max(0, Math.min(7, cellIdx))];
  tone(f * 1.5, 0.06, { type: 'triangle', gain: 0.09, slideTo: f });
}
function retreatTone() {
  tone(392, 0.28, { type: 'sine', gain: 0.1, slideTo: 262 });
  tone(262, 0.34, { type: 'sine', gain: 0.07, slideTo: 196, delay: 0.09 });
}
let lastHoverTick = 0;
function hoverTick() {
  const now = performance.now();
  if (!audioCtx || now - lastHoverTick < 80) return;
  lastHoverTick = now;
  tone(880, 0.035, { type: 'sine', gain: 0.025 });
}
function warningTick(left) {
  tone(left <= 1 ? 1175 : 880, 0.14, { type: 'triangle', gain: 0.11 });
  tone(left <= 1 ? 1175 : 880, 0.14, { type: 'triangle', gain: 0.08, delay: 0.16 });
}
function updateHum() {
  if (!audioCtx || !humGain) return;
  const t = audioCtx.currentTime;
  const on = settings.sfx && !settings.muted;
  const fed = state ? state.targets : 0;
  const gain = !on ? 0 : screen === 'complete' ? 0.028
    : screen === 'playing' ? 0.011 + fed * 0.007 : 0.008;
  humGain.gain.setTargetAtTime(gain, t, 0.4);
  humOsc.frequency.setTargetAtTime(98 + fed * 13, t, 0.4);
}
function humLift(targets) {
  const base = 262 * Math.pow(1.335, targets);
  [1, 1.25, 1.5].forEach((m, i) =>
    tone(base * m, 0.42, { type: 'sine', gain: 0.11, delay: i * 0.07 }));
  tone(base * 2, 0.4, { type: 'sine', gain: 0.045, slideTo: base * 3, delay: 0.16 });
}
function sealSound() {
  // Warm wax pressed home: a soft low thud with a sticky top.
  tone(147, 0.22, { type: 'sine', gain: 0.2, slideTo: 98 });
  tone(587, 0.09, { type: 'triangle', gain: 0.05, delay: 0.03 });
}
function gustSound() {
  // Wind through the frames: a falling breath, then leaves.
  tone(740, 0.5, { type: 'sine', gain: 0.07, slideTo: 220 });
  tone(1180, 0.34, { type: 'triangle', gain: 0.035, slideTo: 340, delay: 0.06 });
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
  updateHum();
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
renderer.toneMappingExposure = 1.16;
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
// Warm rim from behind-left so comb, bees and hive roofs separate
// from the meadow instead of flattening into it (M5 lighting pass).
const rim = new THREE.DirectionalLight(0xffd9a0, 0.85);
rim.position.set(-9, 7, -7);
scene.add(rim);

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
      const shade = ['#eec96f', '#f6e09c', '#f0d27e', '#f9e7b2'][(row * 7 + col * 3) % 4];
      g.fillStyle = shade;
      g.fill();
      g.strokeStyle = 'rgba(185,111,13,0.55)';
      g.lineWidth = 2;
      g.stroke();
      g.beginPath();
      g.arc(x - r * 0.28, y - r * 0.3, r * 0.22, 0, Math.PI * 2);
      g.fillStyle = 'rgba(255,250,224,0.5)';
      g.fill();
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
  for (let i = 0; i < 7; i++) {
    const x = (i * 83 + 40) % s; const y = (i * 61 + 30) % s;
    g.beginPath(); g.ellipse(x, y, 9, 5.5, 0.3, 0, Math.PI * 2);
    g.strokeStyle = 'rgba(70,45,20,0.65)'; g.lineWidth = 2.5; g.stroke();
    g.beginPath(); g.ellipse(x, y, 4, 2.4, 0.3, 0, Math.PI * 2);
    g.fillStyle = 'rgba(70,45,20,0.55)'; g.fill();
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
// Frame backboard (M5): painted sage board with a faint comb
// watermark and a stitched keeper's border — the comb cells sit
// ON it and read against it, instead of wallpaper behind wallpaper.
const backboardTex = canvasTexture(512, (g, s) => {
  const grad = g.createRadialGradient(s / 2, s * 0.42, s * 0.1, s / 2, s / 2, s * 0.78);
  grad.addColorStop(0, '#e7ddba');
  grad.addColorStop(0.65, '#d9cf9f');
  grad.addColorStop(1, '#b7ad7d');
  g.fillStyle = grad; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 2400; i++) {
    const x = (i * 197) % s; const y = (i * 311) % s;
    g.fillStyle = i % 2 ? 'rgba(125,155,106,0.16)' : 'rgba(255,250,224,0.16)';
    g.fillRect(x, y, 4, 2);
  }
  const r = 34;
  g.strokeStyle = 'rgba(138,104,68,0.20)'; g.lineWidth = 3;
  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 9; col++) {
      const x = col * r * 1.74 + (row % 2 ? r * 0.87 : 0);
      const y = row * r * 1.5;
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = Math.PI / 3 * k + Math.PI / 6;
        const px = x + Math.cos(a) * r * 0.92;
        const py = y + Math.sin(a) * r * 0.92;
        if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath(); g.stroke();
    }
  }
  g.strokeStyle = 'rgba(101,74,44,0.55)'; g.lineWidth = 4;
  g.setLineDash([14, 10]);
  g.strokeRect(20, 20, s - 40, s - 40);
  g.setLineDash([]);
});

const MAT = {
  wax: new THREE.MeshStandardMaterial({ map: waxTex, roughness: 0.62 }),
  waxSide: new THREE.MeshStandardMaterial({ color: 0xd9a94e, roughness: 0.7 }),
  decoy: new THREE.MeshStandardMaterial({ color: 0xb8a888, roughness: 0.95 }),
  entrance: new THREE.MeshStandardMaterial({ color: 0x8a6844, map: timberTex, roughness: 0.85 }),
  brood: new THREE.MeshStandardMaterial({ color: 0xe8b45a, map: waxTex, roughness: 0.55 }),
  flower: new THREE.MeshStandardMaterial({ color: 0xa9c47e, roughness: 0.7 }),
  timber: new THREE.MeshStandardMaterial({ map: timberTex, roughness: 0.85 }),
  timberDark: new THREE.MeshStandardMaterial({ color: 0x654a2c, roughness: 0.9 }),
  channelDry: new THREE.MeshStandardMaterial({ color: 0x8a5a1e, roughness: 0.8 }),
  channelGroove: new THREE.MeshStandardMaterial({ color: 0x5d3c12, roughness: 0.95 }),
  channelWet: new THREE.MeshStandardMaterial({
    color: 0xf7b733, roughness: 0.16, metalness: 0.05,
    emissive: 0xc47a10, emissiveIntensity: 0.85,
  }),
  waxRim: new THREE.LineBasicMaterial({ color: 0x9a6414, transparent: true, opacity: 0.85 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xc9973f, metalness: 0.75, roughness: 0.35 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x4c4a46, metalness: 0.6, roughness: 0.55 }),
  cream: new THREE.MeshStandardMaterial({ color: 0xfdf3d8, roughness: 0.6 }),
  petal: new THREE.MeshStandardMaterial({ color: 0xf3e3ee, roughness: 0.55 }),
  petalPink: new THREE.MeshStandardMaterial({ color: 0xd98cae, roughness: 0.55 }),
  sage: new THREE.MeshStandardMaterial({ color: 0x7d9b6a, roughness: 0.9, flatShading: true }),
  sageDark: new THREE.MeshStandardMaterial({ color: 0x57744a, roughness: 0.9, flatShading: true }),
  terracotta: new THREE.MeshStandardMaterial({ color: 0xc1663e, roughness: 0.85, flatShading: true }),
  whitePaint: new THREE.MeshStandardMaterial({ color: 0xf2ead6, roughness: 0.8 }),
  darkHole: new THREE.MeshStandardMaterial({ color: 0x2c1c0c, roughness: 1 }),
  waspFace: new THREE.MeshStandardMaterial({ color: 0x6e5a3a, map: timberTex, roughness: 0.95 }),
  waspStripe: new THREE.MeshStandardMaterial({ color: 0xe8c51c, roughness: 0.5 }),
  waspDark: new THREE.MeshStandardMaterial({ color: 0x241a0c, roughness: 0.65 }),
  waxCap: new THREE.MeshStandardMaterial({
    color: 0xf3d98b, map: waxTex, roughness: 0.45,
    emissive: 0x8a5a10, emissiveIntensity: 0.18,
  }),
  leaf: new THREE.MeshStandardMaterial({ color: 0x6f9a52, roughness: 0.85, flatShading: true }),
  leafLight: new THREE.MeshStandardMaterial({ color: 0x93b96e, roughness: 0.9, flatShading: true }),
  blossom: new THREE.MeshStandardMaterial({ color: 0xf3d9e4, roughness: 0.6 }),
  hillFar: new THREE.MeshStandardMaterial({ color: 0x6f9a72, roughness: 1, flatShading: true }),
  hillNear: new THREE.MeshStandardMaterial({ color: 0x5d814c, roughness: 1, flatShading: true }),
  stone: new THREE.MeshStandardMaterial({ color: 0xb9ac94, roughness: 0.95, flatShading: true }),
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

// Gradient sky dome (M5): zenith -> horizon -> warm meadow haze,
// warmed by the season. A flat clear colour read as a backdrop;
// this reads as morning air. Plus the sun herself, low and kind.
const skyUniforms = {
  topColor: { value: new THREE.Color(0x7fb8e6) },
  midColor: { value: new THREE.Color(0xa8d4ea) },
  botColor: { value: new THREE.Color(0xe8eec9) },
};
const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(70, 28, 16),
  new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform vec3 topColor; uniform vec3 midColor; uniform vec3 botColor; varying vec3 vP;',
      'void main(){ float h = normalize(vP).y;',
      ' vec3 c = h > 0.18 ? mix(midColor, topColor, smoothstep(0.18, 0.75, h))',
      ' : mix(botColor, midColor, smoothstep(-0.12, 0.18, h));',
      ' gl_FragColor = vec4(c, 1.0); }',
    ].join('\n'),
  }));
world.add(skyDome);
const sunDisc = new THREE.Group();
{
  const haloTex = canvasTexture(128, (g, s) => {
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,236,170,0.95)');
    grad.addColorStop(0.35, 'rgba(255,214,120,0.45)');
    grad.addColorStop(1, 'rgba(255,214,120,0)');
    g.fillStyle = grad; g.fillRect(0, 0, s, s);
  });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(11, 11),
    new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, depthWrite: false }));
  sunDisc.add(halo);
  const core = new THREE.Mesh(new THREE.CircleGeometry(1.15, 32),
    new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
  core.position.z = 0.1;
  sunDisc.add(core);
  sunDisc.position.set(10.6, 7.9, -26);
  world.add(sunDisc);
}
// Layered hills on the horizon, far sage behind near green.
[[-18, -23, 14, 4.4, MAT.hillFar], [5, -25, 17, 5.4, MAT.hillFar],
 [21, -22, 13, 3.9, MAT.hillFar], [-13, -19, 11, 3.0, MAT.hillNear],
 [15, -20, 12, 3.4, MAT.hillNear]].forEach(([x, z, r, h, mat]) => {
  const hill = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 10), mat);
  hill.scale.y = h / r;
  hill.position.set(x, -4.7, z);
  world.add(hill);
});
// Split-rail fence wandering behind the hives + a stone path to
// the frame: the apiary is a kept place, not a meadow diorama.
{
  const postGeo = new THREE.BoxGeometry(0.16, 1.15, 0.16);
  const railGeo = new THREE.BoxGeometry(2.3, 0.11, 0.07);
  for (let i = 0; i < 13; i++) {
    const x = -14.4 + i * 2.4;
    if (Math.abs(x) < 3.4) continue;
    const post = new THREE.Mesh(postGeo, MAT.timberDark);
    post.position.set(x, -4.05, -8.6 - Math.abs(x) * 0.06);
    post.rotation.z = Math.sin(i * 2.7) * 0.05;
    post.castShadow = true;
    world.add(post);
    if (i < 12 && Math.abs(x + 2.4) >= 3.4) {
      [0.32, -0.18].forEach((dy) => {
        const rail = new THREE.Mesh(railGeo, MAT.timber);
        rail.position.set(x + 1.2, -3.85 + dy, -8.6 - Math.abs(x + 1.2) * 0.06);
        rail.rotation.z = Math.sin(i * 1.9 + dy) * 0.035;
        rail.castShadow = true;
        world.add(rail);
      });
    }
  }
  for (let i = 0; i < 6; i++) {
    const stone = new THREE.Mesh(new THREE.CylinderGeometry(0.55 - i * 0.03, 0.62 - i * 0.03, 0.12, 7), MAT.stone);
    stone.position.set(Math.sin(i * 1.4) * 0.5, -4.56, 3.4 - i * 1.15);
    stone.rotation.y = i * 0.8;
    stone.receiveShadow = true;
    world.add(stone);
  }
}
// Foreground clover at the frame's feet, big and near, so the
// shot has a front layer the eye can rest on.
{
  const leafGeo = new THREE.SphereGeometry(0.3, 8, 6);
  const stemGeo2 = new THREE.CylinderGeometry(0.035, 0.05, 0.72, 5);
  [[-6.4, 3.2], [-5.5, 4.1], [6.2, 3.4], [5.4, 4.3], [-7.3, 2.2], [7.2, 2.3]].forEach(([x, z], ci) => {
    for (let k = 0; k < 5; k++) {
      const stem = new THREE.Mesh(stemGeo2, MAT.sageDark);
      const sx = x + Math.sin(ci * 9 + k * 2.4) * 0.45;
      stem.position.set(sx, -4.28, z + Math.cos(k * 2.1) * 0.3);
      stem.rotation.z = Math.sin(k * 3.1 + ci) * 0.22;
      world.add(stem);
      for (let j = 0; j < 3; j++) {
        const leaf = new THREE.Mesh(leafGeo, j % 2 ? MAT.leaf : MAT.leafLight);
        const a = j * (Math.PI * 2 / 3) + k;
        leaf.position.set(sx + Math.cos(a) * 0.24, -3.9 + (k % 3) * 0.08, z + Math.cos(k * 2.1) * 0.3 + Math.sin(a) * 0.1);
        leaf.scale.set(1, 0.38, 1);
        leaf.castShadow = true;
        world.add(leaf);
      }
    }
    const bloom = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 0),
      ci % 2 ? MAT.petalPink : MAT.cream);
    bloom.position.set(x, -3.76, z);
    bloom.castShadow = true;
    world.add(bloom);
  });
}
// Two swallows stitching the sky, far off.
const birds = [];
for (let i = 0; i < 3; i++) {
  const b = new THREE.Group();
  const wingGeoB = new THREE.BoxGeometry(0.62, 0.045, 0.16);
  const wings = [-1, 1].map((side) => {
    const w = new THREE.Mesh(wingGeoB, MAT.waspDark);
    w.position.x = side * 0.3;
    b.add(w);
    return w;
  });
  b.position.set(-14 + i * 9, 7.6 + i * 0.9, -19 - i * 2);
  world.add(b);
  birds.push({ g: b, wings, speed: 0.55 + i * 0.13, phase: i * 2.2 });
}
// Drifting pollen motes in the sun between keeper and comb.
const MOTES_N = 130;
const motePos = new Float32Array(MOTES_N * 3);
for (let i = 0; i < MOTES_N; i++) {
  motePos[i * 3] = Math.sin(i * 12.9898) * 9;
  motePos[i * 3 + 1] = -3.6 + ((i * 37) % 80) / 10;
  motePos[i * 3 + 2] = 1.6 + ((i * 53) % 40) / 10;
}
const moteGeo = new THREE.BufferGeometry();
moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({
  color: 0xffe9a8, size: 0.055, transparent: true, opacity: 0.75, depthWrite: false,
}));
motes.frustumCulled = false;
world.add(motes);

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
  const landing = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.07, 0.42), MAT.timber);
  landing.position.set(0, 0.13, 0.82);
  landing.castShadow = landing.receiveShadow = true;
  g.add(landing);
  const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.7, 8), MAT.timberDark);
  ridge.rotation.z = Math.PI / 2;
  ridge.position.y = 0.31 + tiers * 0.64 + 0.58;
  ridge.castShadow = true;
  g.add(ridge);
  const stencil = new THREE.Mesh(new THREE.CircleGeometry(0.21, 6),
    new THREE.MeshStandardMaterial({ color: 0xe39a1e, roughness: 0.6 }));
  stencil.position.set(0.52, 1.28, 0.64);
  stencil.rotation.z = Math.PI / 6;
  g.add(stencil);
  for (let i = 0; i < tiers; i++) {
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 0.05), MAT.timberDark);
    grip.position.set(0, 0.42 + i * 0.64, 0.64);
    g.add(grip);
  }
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
  [[-0.75, 2.45, 0.75], [0.8, 2.6, -0.8]].forEach(([bx, by, rz]) => {
    const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.15, 1.7, 6), MAT.timberDark);
    branch.position.set(bx * 0.55, by, 0);
    branch.rotation.z = rz;
    branch.castShadow = true;
    g.add(branch);
  });
  const blobs = [[0, 3.4, 0, 1.7], [-1, 2.7, 0.3, 1.15], [1, 2.8, -0.2, 1.25], [0.3, 4.3, 0, 1.2]];
  const greens = [MAT.sageDark, MAT.sage, MAT.leafLight, MAT.sage];
  blobs.forEach(([bx, by, bz, br], i) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(br, 1), greens[i % greens.length]);
    m.position.set(bx, by, bz);
    m.rotation.set(i * 0.7, i * 1.3, 0);
    m.castShadow = true;
    g.add(m);
    for (let k = 0; k < 6; k++) {
      const dot = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 0),
        k % 3 ? MAT.blossom : MAT.cream);
      const a = k * 2.4 + i * 1.7;
      dot.position.set(bx + Math.cos(a) * br * 0.82, by + Math.sin(a * 1.3) * br * 0.55,
        bz + br * 0.62);
      g.add(dot);
    }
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
  const mat = new THREE.MeshStandardMaterial({ color: i % 2 ? 0xfff6e6 : 0xffffff, roughness: 1, transparent: true, opacity: 0.94, flatShading: true });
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
      g, wings, gather: null, scatter: 0, gcx: null, gcy: null,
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

// Honey ring shockwaves: a flat amber ring that expands and fades
// where a cell connects — impact you can read in one still frame.
const rings = [];
{
  const ringGeo = new THREE.RingGeometry(0.42, 0.55, 36);
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: 0xf5a623, transparent: true, opacity: 0, depthWrite: false,
      side: THREE.DoubleSide,
    }));
    m.visible = false;
    scene.add(m);
    rings.push({ m, t: 1 });
  }
}
let ringCursor = 0;
function spawnRing(x, y, z = 0.62, big = false) {
  const r = rings[ringCursor];
  ringCursor = (ringCursor + 1) % rings.length;
  r.m.position.set(x, y, z);
  r.t = 0;
  r.big = big;
  r.m.visible = true;
}
function stepRings(dt) {
  for (const r of rings) {
    if (r.t >= 1) { r.m.visible = false; continue; }
    r.t = Math.min(1, r.t + dt / (r.big ? 0.85 : 0.55));
    const e = 1 - Math.pow(1 - r.t, 3);
    r.m.scale.setScalar(0.5 + e * (r.big ? 3.4 : 2.1));
    r.m.material.opacity = (1 - r.t) * 0.85;
  }
}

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
const armGeo = new THREE.BoxGeometry(R * 0.98, R * 0.32, 0.11);
armGeo.translate(R * 0.46, 0, 0);
const grooveGeo = new THREE.BoxGeometry(R * 1.0, R * 0.46, 0.07);
grooveGeo.translate(R * 0.46, 0, 0);
const capGeo = new THREE.SphereGeometry(R * 0.17, 12, 9);
const hubGeo = new THREE.CylinderGeometry(R * 0.3, R * 0.3, 0.12, 18);
hubGeo.rotateX(Math.PI / 2);
const pinGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.2, 12);
pinGeo.rotateX(Math.PI / 2);
const nailGeo = new THREE.SphereGeometry(0.05, 8, 6);

// Brass number badges: the key that turns each cell, stamped on
// the comb itself so keyboard play is legible at a glance.
const badgeTexCache = new Map();
function badgeTexture(n) {
  if (badgeTexCache.has(n)) return badgeTexCache.get(n);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2);
  const grad = g.createRadialGradient(46, 42, 8, 64, 64, 60);
  grad.addColorStop(0, '#ffd97a'); grad.addColorStop(0.6, '#e39a1e');
  grad.addColorStop(1, '#b96f0d');
  g.fillStyle = grad; g.fill();
  g.lineWidth = 6; g.strokeStyle = '#7a4a08'; g.stroke();
  g.fillStyle = '#4a2c05';
  g.font = '800 64px Georgia, serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(n), 64, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  badgeTexCache.set(n, tex);
  return tex;
}
const hitGeo = new THREE.CircleGeometry(R * 1.04, 6);
const hitMat = new THREE.MeshBasicMaterial({ visible: false });

function cellFaceMat(cell) {
  if (cell.kind === 'entrance') return MAT.entrance;
  if (cell.kind === 'wasp') return MAT.waspFace;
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

  // Backboard: painted sage board inside the frame (M5) — comb
  // cells read against it instead of blending into wax wallpaper.
  const back = new THREE.Mesh(
    new THREE.BoxGeometry(boardBounds.w, boardBounds.h, 0.16),
    new THREE.MeshStandardMaterial({ map: backboardTex, roughness: 0.95 }));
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
  // Inner trim + brass corner brackets: the frame is joined
  // joinery, not four planks that happen to meet.
  const trim = 0.09;
  const mkTrim = (w, h, x, y) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.1), MAT.timberDark);
    m.position.set(x, y, -0.18);
    board.add(m);
  };
  mkTrim(boardBounds.w, trim, boardBounds.cx, maxY - trim / 2);
  mkTrim(boardBounds.w, trim, boardBounds.cx, minY + trim / 2);
  mkTrim(trim, boardBounds.h, minX + trim / 2, boardBounds.cy);
  mkTrim(trim, boardBounds.h, maxX - trim / 2, boardBounds.cy);
  [[minX - rail / 2, maxY + rail / 2], [maxX + rail / 2, maxY + rail / 2],
   [minX - rail / 2, minY - rail / 2], [maxX + rail / 2, minY - rail / 2]].forEach(([x, y]) => {
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.52, 0.08), MAT.brass);
    bracket.position.set(x, y, 0.16);
    bracket.castShadow = true;
    board.add(bracket);
  });
  // Hanging chains from the top rail, and the keeper's stencilled
  // name plate for this frame screwed to it.
  [-1, 1].forEach((side) => {
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.35, 6), MAT.iron);
    chain.position.set(boardBounds.cx + side * (boardBounds.w / 2 - 0.82), maxY + rail + 0.58, -0.3);
    chain.rotation.z = side * 0.22;
    board.add(chain);
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.04, 8, 16), MAT.iron);
    hook.position.set(boardBounds.cx + side * (boardBounds.w / 2 - 0.98), maxY + rail + 0.08, -0.18);
    board.add(hook);
  });
  {
    const plateCanvas = document.createElement('canvas');
    plateCanvas.width = 1024; plateCanvas.height = 104;
    const g2 = plateCanvas.getContext('2d');
    g2.fillStyle = '#654a2c'; g2.fillRect(0, 0, 1024, 104);
    g2.strokeStyle = 'rgba(255,236,190,0.85)'; g2.lineWidth = 5;
    g2.strokeRect(10, 10, 1004, 84);
    g2.fillStyle = '#f7ecd2';
    g2.font = '800 52px Georgia, serif';
    g2.textAlign = 'center'; g2.textBaseline = 'middle';
    g2.fillText(`HIVE ${level.id} — ${level.name.toUpperCase()}`, 512, 56, 960);
    const plateTex = new THREE.CanvasTexture(plateCanvas);
    plateTex.colorSpace = THREE.SRGBColorSpace;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.3),
      new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.8 }));
    plate.position.set(boardBounds.cx, maxY + rail / 2, 0.14);
    board.add(plate);
  }
  // Easel legs so the frame stands in the meadow.
  [-1, 1].forEach((side) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.4, 0.3), MAT.timber);
    leg.position.set(boardBounds.cx + side * (boardBounds.w / 2 - 0.4), minY - 1.7, -0.55);
    leg.rotation.x = 0.16;
    leg.castShadow = true;
    board.add(leg);
  });

  const rotIndex = new Map(rotatableCells(level).map((c, i) => [c.id, i]));
  for (const cell of level.cells) {
    const { x, y } = axialXY(cell.q, cell.r);
    const group = new THREE.Group();
    group.position.set(x, y, 0);
    const spinner = new THREE.Group();
    group.add(spinner);

    let faceMat = cellFaceMat(cell);
    if (cell.rotatable) {
      // Each comb cell its own wax: a deterministic tint walk so
      // the board is hand-poured, not stamped from one swatch.
      faceMat = faceMat.clone();
      faceMat.color = new THREE.Color().setHSL(
        0.11 + ((cell.q * 3 + cell.r * 5) % 5) * 0.006,
        0.62, 0.86 + ((cell.q + cell.r * 2) % 4) * 0.025);
    }
    const hex = new THREE.Mesh(hexGeo, faceMat);
    hex.castShadow = hex.receiveShadow = true;
    hex.userData.cellId = cell.id;
    spinner.add(hex);
    const rimLine = new THREE.LineSegments(
      new THREE.EdgesGeometry(hexGeo), MAT.waxRim);
    rimLine.position.z = 0.012;
    spinner.add(rimLine);

    // Channel arms in the authored orientation; the spinner carries
    // scramble + taps, so arms always match the sim mask.
    const arms = [];
    for (const d of cell.mask) {
      // A carved groove under every channel: dark, wider, still —
      // honey (or its absence) runs IN something.
      const groove = new THREE.Mesh(grooveGeo, MAT.channelGroove);
      groove.rotation.z = -d * Math.PI / 3;
      groove.position.z = 0.21;
      spinner.add(groove);
      const arm = new THREE.Mesh(armGeo, MAT.channelDry);
      arm.rotation.z = -d * Math.PI / 3;
      arm.position.z = 0.27;
      arm.castShadow = true;
      spinner.add(arm);
      arms.push(arm);
      const cap = new THREE.Mesh(capGeo, MAT.channelDry);
      const a = -d * Math.PI / 3;
      cap.position.set(Math.cos(a) * R * 0.92, Math.sin(a) * R * 0.92, 0.27);
      spinner.add(cap);
      arms.push(cap);
    }
    const hub = new THREE.Mesh(hubGeo, MAT.channelDry);
    hub.position.z = 0.27;
    spinner.add(hub);
    arms.push(hub);
    const hubRing = new THREE.Mesh(new THREE.TorusGeometry(R * 0.31, 0.035, 8, 24),
      MAT.channelGroove);
    hubRing.position.z = 0.3;
    spinner.add(hubRing);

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
      const arch = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.045, 8, 20), MAT.brass);
      arch.position.z = 0.44;
      group.add(arch);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.42, 4), MAT.terracotta);
      roof.position.set(0, R * 0.82, 0.22);
      roof.rotation.y = Math.PI / 4;
      roof.scale.z = 0.72;
      roof.castShadow = true;
      group.add(roof);
    }
    if (cell.kind === 'target' && cell.label && cell.label.includes('flower')) {
      const centre = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0xf5b93f, roughness: 0.5 }));
      centre.position.z = 0.42;
      group.add(centre);
      for (let k = 0; k < 3; k++) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.2, 9, 7), MAT.leaf);
        const la = k * (Math.PI * 2 / 3) + 0.5;
        leaf.position.set(Math.cos(la) * 0.38, Math.sin(la) * 0.38, 0.3);
        leaf.scale.set(1.25, 0.5, 0.35);
        leaf.rotation.z = la;
        leaf.castShadow = true;
        group.add(leaf);
      }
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
        const capDot = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), MAT.brass);
        capDot.position.set(lx, ly + 0.13, 0.5);
        group.add(capDot);
      });
    }
    if (cell.kind === 'wasp') {
      // A wasp hole: dark mouth in grey timber, and the wasp
      // herself — yellow-banded, narrow-waisted, watching.
      const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.3, 20), MAT.darkHole);
      mouth.position.z = 0.4;
      group.add(mouth);
      const abdomen = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), MAT.waspStripe);
      abdomen.position.set(0.1, -0.26, 0.52);
      abdomen.scale.set(1.25, 0.85, 0.8);
      abdomen.rotation.z = -0.5;
      abdomen.castShadow = true;
      group.add(abdomen);
      [-0.08, 0.05].forEach((ox) => {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.045, 8, 16), MAT.waspDark);
        band.position.set(0.1 + ox, -0.26 - ox * 0.5, 0.52);
        band.rotation.y = Math.PI / 2;
        band.rotation.z = -0.5;
        group.add(band);
      });
      const thorax = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), MAT.waspDark);
      thorax.position.set(-0.14, -0.13, 0.52);
      group.add(thorax);
      [-1, 1].forEach((side) => {
        const wing = new THREE.Mesh(new THREE.CircleGeometry(0.2, 12),
          new THREE.MeshStandardMaterial({
            color: 0xffffff, transparent: true, opacity: 0.5,
            side: THREE.DoubleSide, roughness: 0.3,
          }));
        wing.position.set(-0.16, -0.08, 0.5 + side * 0.1);
        wing.rotation.x = -Math.PI / 2.6 * side;
        wing.rotation.z = 0.5;
        group.add(wing);
      });
    }
    if (cell.kind === 'decoy') {
      const crack = new THREE.Mesh(new THREE.BoxGeometry(R * 1.15, 0.045, 0.03), MAT.timberDark);
      crack.rotation.z = 0.7;
      crack.position.z = 0.27;
      group.add(crack);
      const crack2 = new THREE.Mesh(new THREE.BoxGeometry(R * 0.7, 0.04, 0.03), MAT.timberDark);
      crack2.rotation.z = -0.45;
      crack2.position.set(0.08, -0.14, 0.27);
      group.add(crack2);
    }

    // Fat non-rotating hit proxy: taps land on the cell you aimed
    // at even while its neighbour is mid-turn.
    const hit = new THREE.Mesh(hitGeo, hitMat);
    hit.rotation.z = Math.PI / 2;
    hit.position.z = 0.5;
    hit.userData.cellId = cell.id;
    group.add(hit);
    if (cell.rotatable) {
      const badge = new THREE.Mesh(
        new THREE.PlaneGeometry(0.34, 0.34),
        new THREE.MeshBasicMaterial({
          map: badgeTexture(rotIndex.get(cell.id) + 1), transparent: true,
        }));
      badge.position.set(R * 0.58, -R * 0.62, 0.56);
      group.add(badge);
    }

    // Wax seal cap: hidden until the keeper seals this cell, then
    // a stamped wax disc sits over the pin — sealed reads at a
    // glance, in a still frame, without opening the ledger.
    let sealCap = null;
    if (cell.rotatable) {
      sealCap = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.52, R * 0.58, 0.14, 6), MAT.waxCap);
      disc.rotation.x = Math.PI / 2;
      disc.rotation.z = Math.PI / 6;
      disc.castShadow = true;
      sealCap.add(disc);
      const stamp = new THREE.Mesh(new THREE.TorusGeometry(R * 0.3, 0.035, 8, 6), MAT.brass);
      stamp.rotation.z = Math.PI / 6;
      stamp.position.z = 0.09;
      sealCap.add(stamp);
      sealCap.position.z = 0.52;
      sealCap.visible = false;
      group.add(sealCap);
    }
    // Gust marker: a wind-swirl of leaves over the cell the season
    // will knock, shown until the gust has spent itself.
    let gustMark = null;
    if (gustsOf(level).some((g) => g.cell === cell.id)) {
      gustMark = new THREE.Group();
      for (let k = 0; k < 5; k++) {
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.44, 5),
          k % 2 ? MAT.leaf : MAT.sage);
        const a = k * (Math.PI * 2 / 5);
        leaf.position.set(Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0);
        leaf.rotation.z = a + Math.PI / 2.4;
        leaf.castShadow = true;
        gustMark.add(leaf);
      }
      gustMark.position.set(R * 0.78, R * 1.02, 0.72);
      group.add(gustMark);
    }

    board.add(group);
    cellViews.set(cell.id, {
      group, spinner, arms, cell, x, y, hit, sealCap, gustMark, sealPop: 0,
      idx: rotIndex.has(cell.id) ? rotIndex.get(cell.id) : -1,
      rotZ: -cell.rot * Math.PI / 3,
      targetRotZ: -cell.rot * Math.PI / 3,
      pop: 0, wiggle: 0, lift: 0,
      tween: null, tweenQueue: [],
      wet: false, wetAt: -1, drainAt: -1, flowPulse: 0,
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
  hoverRing = new THREE.Line(ringGeo.clone(),
    new THREE.LineBasicMaterial({ color: 0x57744a, linewidth: 2 }));
  hoverRing.position.z = 0.58;
  hoverRing.visible = false;
  board.add(hoverRing);

  fitCamera();
}
let selectionRing = null;
let hoverRing = null;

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
let elapsed = 0;
let hoveredId = null;
let sealMode = false; // next tap seals instead of turning
let prevConnected = new Set();
let prevHud = { left: null, targets: null };
const feedbackCounts = {
  rotations: 0, denials: 0, connects: 0, retreats: 0, wins: 0, fails: 0,
  seals: 0, gusts: 0, gustsBlocked: 0,
};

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
function pop(text, worldX, worldY, cls = '') {
  const v = new THREE.Vector3(worldX, worldY, 0.6).project(camera);
  const el = document.createElement('span');
  el.className = `pop ${cls}`;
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
  const pulse = (el) => {
    el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
  };
  if (prevHud.left !== null && prevHud.left !== left) pulse(leftEl);
  if (prevHud.targets !== null && prevHud.targets !== state.targets) pulse(tEl);
  prevHud = { left, targets: state.targets };
  updateHum();
  $('hud-bar').style.width = `${(left / level.budget) * 100}%`;
  $('hud-par-marker').style.left = `${((level.budget - level.par) / level.budget) * 100}%`;
  $('hint').textContent = level.hint;
  const rows = targets.map((t) => {
    const fed = state.connected.includes(t.id);
    return `<div class="ledger-row${fed ? ' fed' : ''}"><span>${t.label}</span>` +
      `<span class="state">${fed ? 'drinking ✓' : 'thirsty'}</span></div>`;
  });
  if (level.cells.some((c) => c.kind === 'wasp')) {
    rows.push('<div class="ledger-row wasp-row"><span>Wasp hole</span>' +
      '<span class="state">keep honey out</span></div>');
  }
  $('ledger-rows').innerHTML = rows.join('');
  refreshChips();
  refreshSeasonSky();
}

// The three ledger chips stop being sealed pages as their systems
// bind: nectar stock, wax seals in hand, season deadline + gusts.
// Before that they stay "?" pages that explain themselves.
function refreshChips() {
  const systems = level.systems || {};
  const nectarChip = $('chip-nectar');
  const sealChip = $('chip-seal');
  const seasonChip = $('chip-season');
  if (typeof systems.nectar === 'number') {
    nectarChip.textContent = `Nectar ${state.nectar}`;
    nectarChip.className = 'chip chip-live' + (state.nectar <= 2 ? ' chip-low' : '');
    nectarChip.style.setProperty('--fill',
      `${Math.max(0, Math.min(100, (state.nectar / systems.nectar) * 100))}%`);
  } else {
    nectarChip.textContent = '? Nectar';
    nectarChip.className = 'chip chip-locked';
    nectarChip.style.removeProperty('--fill');
  }
  if (state.sealsLeft !== null || systems.seals) {
    sealChip.textContent = sealMode
      ? `Seal which cell? (${state.sealsLeft})`
      : `Wax seal ×${state.sealsLeft}`;
    sealChip.className = 'chip chip-live chip-seal' +
      (sealMode ? ' chip-armed' : '') + (state.sealsLeft === 0 ? ' chip-low' : '');
  } else {
    sealChip.textContent = '? Wax seal';
    sealChip.className = 'chip chip-locked';
  }
  const gusts = gustsOf(level);
  const nextGust = gusts.find((g, i) => !state.gustsFired.includes(i));
  if (typeof systems.deadline === 'number' || gusts.length) {
    const cellNo = (id) => rotatableCells(level).findIndex((c) => c.id === id) + 1;
    seasonChip.textContent = typeof systems.deadline === 'number'
      ? `Season ends ${systems.deadline}` : 'Turning season';
    seasonChip.className = 'chip chip-live' +
      (typeof systems.deadline === 'number' &&
       systems.deadline - state.turns <= 3 && state.status === 'playing'
        ? ' chip-low' : '');
    $('system-line').textContent = nextGust
      ? `Gust at turn ${nextGust.turn} knocks cell ${cellNo(nextGust.cell)} back two steps${state.sealed.includes(nextGust.cell) ? ' — sealed, it will hold' : ''}.`
      : (gusts.length ? 'The gust has spent itself.' : '');
  } else {
    seasonChip.textContent = '? Season';
    seasonChip.className = 'chip chip-locked';
    $('system-line').textContent = '';
  }
}

// The season is visible in the world, not only in the ledger: as
// the deadline nears the sun drops and the sky warms toward dusk.
const SKY_DAY = new THREE.Color(0x9fd0ec);
const SKY_DUSK = new THREE.Color(0xf2b879);
const FOG_DAY = new THREE.Color(0xc4e2d9);
const FOG_DUSK = new THREE.Color(0xe8c9a0);
function refreshSeasonSky() {
  const systems = level.systems || {};
  const span = typeof systems.deadline === 'number' ? systems.deadline : level.budget;
  const k = screen === 'menu' ? 0 : Math.max(0, Math.min(1, state.turns / span));
  scene.background.copy(SKY_DAY).lerp(SKY_DUSK, k * k * 0.85);
  scene.fog.color.copy(FOG_DAY).lerp(FOG_DUSK, k * k * 0.8);
  skyUniforms.topColor.value.setHex(0x7fb8e6).lerp(new THREE.Color(0x7d86c4), k * k * 0.8);
  skyUniforms.midColor.value.setHex(0xa8d4ea).lerp(new THREE.Color(0xf2b879), k * k * 0.85);
  skyUniforms.botColor.value.setHex(0xe8eec9).lerp(new THREE.Color(0xf7cf9a), k * k * 0.8);
  sunDisc.position.set(10.6 - k * 15, 7.9 - k * 4.8, -26);
  sun.position.set(7 - k * 9, 11 - k * 6.5, 8);
  sun.intensity = 2.4 - k * 0.55;
}

// BFS distance from the entrance across mutually open channels,
// so new honey can light cell-by-cell along its actual route.
function flowDistances() {
  const byKey = new Map(level.cells.map((c) => [cellKey(c.q, c.r), c]));
  const entrance = level.cells.find((c) => c.kind === 'entrance');
  const dist = new Map();
  if (!entrance) return dist;
  dist.set(entrance.id, 0);
  const queue = [entrance];
  while (queue.length) {
    const cell = queue.shift();
    const mask = liveMask(cell, state.rots);
    for (let d = 0; d < 6; d++) {
      if (!(mask & (1 << d))) continue;
      const next = byKey.get(cellKey(cell.q + DIRS[d].q, cell.r + DIRS[d].r));
      if (!next || dist.has(next.id)) continue;
      if (!(liveMask(next, state.rots) & (1 << ((d + 3) % 6)))) continue;
      dist.set(next.id, dist.get(cell.id) + 1);
      queue.push(next);
    }
  }
  return dist;
}

function setWet(view, wet) {
  view.wet = wet;
  const mat = wet ? MAT.channelWet : MAT.channelDry;
  view.arms.forEach((arm) => { arm.material = mat; });
}

// Honey arrives as a wave along the route (staggered by BFS
// distance) and retreats the instant a channel breaks — cause
// and effect readable in under a second. Bees gather at fed cells.
function refreshChannels(instant = false) {
  const connected = new Set(state.connected);
  const dist = flowDistances();
  for (const view of cellViews.values()) {
    const wet = connected.has(view.cell.id);
    if (instant) {
      view.wetAt = -1; view.drainAt = -1;
      setWet(view, wet);
    } else if (wet && !prevConnected.has(view.cell.id)) {
      view.wetAt = elapsed + (dist.get(view.cell.id) || 0) * 0.085;
      view.drainAt = -1;
    } else if (!wet && prevConnected.has(view.cell.id)) {
      view.wetAt = -1;
      setWet(view, false);
    }
  }
  prevConnected = connected;
  const fedViews = targetCells(level)
    .filter((t) => connected.has(t.id))
    .map((t) => cellViews.get(t.id))
    .filter(Boolean);
  bees.forEach((bee, i) => {
    const v = fedViews.length && i < fedViews.length * 3
      ? fedViews[i % fedViews.length] : null;
    bee.gather = v ? { x: v.x, y: v.y } : null;
  });
}

function buildHiveCards() {
  const fed = LEVELS.filter((lv) => save.best[lv.id]).length;
  const ranks = LEVELS.map((lv) => save.best[lv.id] && save.best[lv.id].rank)
    .filter(Boolean);
  const tally = $('menu-progress');
  if (tally) {
    tally.textContent = fed === 0
      ? "Keeper's tally — no frames fed yet. The round is yours."
      : `Keeper's tally — ${fed} of ${LEVELS.length} frames fed` +
        (ranks.length ? ` · best ranks ${ranks.join(' ')}` : '') +
        (fed === LEVELS.length ? ' · the whole round, done clean.' : '.');
  }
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
      `<span class="card-sub">${locked ? 'Feed the frame before it' :
        `${targetCells(lv).length} to feed · par ${lv.par} · ${lv.budget} turns${systemTags(lv)}`}</span></span>` +
      `<span class="card-best">${best ? `${best.rank} · ${best.score}` : ''}</span>`;
    btn.addEventListener('click', () => { ensureAudio(); startLevel(lv.id); });
    wrapEl.appendChild(btn);
  }
}

function systemTags(lv) {
  const systems = lv.systems || {};
  const tags = [];
  if (typeof systems.nectar === 'number') tags.push('nectar');
  if (systems.seals) tags.push('wax seal');
  if (gustsOf(lv).length) tags.push('gust');
  if (systems.wasp) tags.push('wasp hole');
  return tags.length ? ` · ${tags.join(' · ')}` : '';
}

function startLevel(id) {
  level = levelById(id);
  state = createGame(level);
  selectedIdx = 0;
  sealMode = false;
  screen = 'playing';
  if (document.activeElement) document.activeElement.blur();
  bees.forEach((bee) => { bee.scatter = 0; });
  buildBoard(level);
  refreshChannels(true);
  refreshHud();
  setHudVisible(true);
  showOverlay(null);
  intro(`Hive ${level.id} — ${level.name}`);
  $('sr-status').textContent = `Hive ${level.id}, ${level.name}. ${level.hint}`;
}

function toMenu() {
  screen = 'menu';
  sealMode = false;
  level = LEVELS[0];
  state = createGame(level);
  buildBoard(level);
  refreshChannels(true);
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
    targetCells(level).forEach((t, i) => {
      const v = cellViews.get(t.id);
      if (!v) return;
      setTimeout(() => {
        burst(v.x, v.y, 0.7, 60, 2.1);
        spawnRing(v.x, v.y, 0.66, true);
      }, i * 160);
    });
    $('complete-title').textContent = 'The frame is fed';
    $('complete-rank').textContent = rank;
    $('complete-line').textContent =
      `Every cell drinking in ${state.turns} turns (par ${level.par})` +
      (state.nectar !== null ? `, with ${state.nectar} nectar to spare` : '') + '. ' +
      (rank === 'S' ? 'The queen herself could not have turned it cleaner.' :
       rank === 'A' ? 'A tidy round, keeper.' : 'Fed is fed — the bees approve.');
    const scoreEl = $('complete-score');
    const t0 = performance.now();
    const countUp = () => {
      const k = Math.min(1, (performance.now() - t0) / 750);
      scoreEl.textContent = `${Math.round(score * (1 - Math.pow(1 - k, 3)))} pts`;
      if (k < 1 && screen === 'complete') requestAnimationFrame(countUp);
    };
    requestAnimationFrame(countUp);
    const rankEl = $('complete-rank');
    rankEl.classList.remove('stamp'); void rankEl.offsetWidth;
    rankEl.classList.add('stamp');
    $('btn-next').textContent = level.id >= LEVELS.length ? 'Back to the round list' : 'Next frame';
    // On the final frame btn-next IS the way back — no duplicate.
    $('btn-menu-complete').classList.toggle('hidden', level.id >= LEVELS.length);
    screen = 'complete';
    setTimeout(() => { if (screen === 'complete') showOverlay('screen-complete'); }, 850);
  } else {
    feedbackCounts.fails++;
    lastFeedback = 'fail';
    failTone();
    trauma = Math.min(1, trauma + 0.35);
    const reasons = {
      'budget-spent': 'The turns ran out with cells still thirsty. The comb keeps its secrets — turn it fresh.',
      'season-turned': 'The season turned before the frame was fed. Seal early, turn with purpose.',
      'wasp-leak': 'Honey leaked into a wasp hole. The wasps send their thanks.',
      'nectar-dry': 'The nectar stock ran dry with cells still thirsty. Sealing drinks no nectar — spend wax, not honey.',
      'sealed-shut': 'Every cell sealed in wax, and still thirsty. A seal is forever; place it last, not first.',
    };
    $('gameover-title').textContent = 'The round is spent';
    $('gameover-line').textContent = reasons[state.failReason] || reasons['budget-spent'];
    $('gameover-score').textContent = `${score} pts · fed ${state.targets}/${targetCells(level).length}`;
    // The honey drains back out of the comb and the bees scatter.
    const dist = flowDistances();
    for (const view of cellViews.values()) {
      if (view.wet) view.drainAt = elapsed + 0.25 + (dist.get(view.cell.id) || 0) * 0.07;
    }
    bees.forEach((bee) => { bee.gather = null; bee.scatter = 1; });
    screen = 'gameover';
    setTimeout(() => { if (screen === 'gameover') showOverlay('screen-gameover'); }, 700);
  }
  refreshHud();
}

function doAction(action) {
  if (screen !== 'playing') return { ok: false, denial: 'hive-ended' };
  ensureAudio();
  const fedBefore = targetCells(level).filter((t) => state.connected.includes(t.id));
  const result = applyAction(level, state, action);
  if (!result.ok) {
    feedbackCounts.denials++;
    lastFeedback = `denial:${result.denial}`;
    toast(result.message);
    buzz();
    const view = action.cell ? cellViews.get(action.cell) : null;
    if (view) view.wiggle = 1;
    const ledger = $('ledger');
    ledger.classList.remove('shake'); void ledger.offsetWidth;
    ledger.classList.add('shake');
    if (settings.shake) trauma = Math.min(1, trauma + 0.16);
    return result;
  }
  state = result.state;
  if (action.type === 'rotate') {
    feedbackCounts.rotations++;
    lastFeedback = 'rotate';
    const view = cellViews.get(action.cell);
    knock(view ? view.idx : 0);
    if (view) queueTurn(view);
    const left = level.budget - state.turns;
    if (state.status === 'playing' && left <= 3 && left > 0) {
      warningTick(left);
      if (left === 3) toast('Three turns of daylight left on this frame.');
    }
    const idx = rotatableCells(level).findIndex((c) => c.id === action.cell);
    if (idx >= 0) selectedIdx = idx;
  }
  if (action.type === 'seal') {
    feedbackCounts.seals++;
    lastFeedback = 'seal';
    sealMode = false;
    const view = cellViews.get(action.cell);
    sealSound();
    if (view) {
      view.sealPop = 1;
      if (view.sealCap) view.sealCap.visible = true;
      burst(view.x, view.y, 0.72, 22, 1.1);
      pop('Sealed in wax', view.x, view.y + 0.85);
    }
    const idx = rotatableCells(level).findIndex((c) => c.id === action.cell);
    if (idx >= 0) selectedIdx = idx;
    toast('Sealed fast. That cell will not turn again — gust or no gust.');
  }
  // Season gust: leaves, a knocked-back cell, or wax holding firm.
  if (result.events && result.events.gust) {
    const gust = result.events.gust;
    const view = cellViews.get(gust.cell);
    const cellNo = rotatableCells(level).findIndex((c) => c.id === gust.cell) + 1;
    gustSound();
    bees.forEach((bee) => { bee.scatter = Math.max(bee.scatter, 0.55); });
    if (gust.blocked) {
      feedbackCounts.gustsBlocked++;
      lastFeedback = 'gust-blocked';
      if (view) {
        burst(view.x, view.y + 0.4, 0.72, 26, 1.5);
        pop('The wax holds', view.x, view.y + 0.95);
      }
      toast(`The gust breaks on cell ${cellNo}'s wax seal. It holds.`);
    } else {
      feedbackCounts.gusts++;
      lastFeedback = 'gust';
      if (view) {
        queueGustTurn(view);
        burst(view.x, view.y + 0.4, 0.72, 34, 1.9);
        pop(`Gust! Cell ${cellNo} knocked back`, view.x, view.y + 0.95, 'retreat');
      }
      toast(`A gust knocks cell ${cellNo} back two steps. Two turns to fix it — or seal earlier next time.`);
      if (settings.shake) trauma = Math.min(1, trauma + 0.22);
    }
    if (view && view.gustMark) view.gustMark.visible = false;
  } else if (state.status === 'playing') {
    // Preview the next gust two turns out, while sealing is cheap.
    const nextGust = gustsOf(level).find((g, i) => !state.gustsFired.includes(i));
    if (nextGust && nextGust.turn - state.turns === 2 &&
        !state.sealed.includes(nextGust.cell)) {
      const cellNo = rotatableCells(level).findIndex((c) => c.id === nextGust.cell) + 1;
      warningTick(2);
      toast(`Wind rising: a gust knocks cell ${cellNo} at turn ${nextGust.turn}. Seal it, or budget the fix.`);
    } else if (state.nectar === 2) {
      warningTick(2);
      toast('Two nectar left in the stock. Every turn of comb drinks one.');
    }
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
  const fedAfter = new Set(
    targetCells(level).filter((t) => state.connected.includes(t.id)).map((t) => t.id));
  for (const t of fedBefore) {
    if (!fedAfter.has(t.id)) {
      feedbackCounts.retreats++;
      lastFeedback = 'retreat';
      retreatTone();
      const view = cellViews.get(t.id);
      if (view) pop(`${t.label} thirsty again`, view.x, view.y + 0.8, 'retreat');
    }
  }
  refreshChannels();
  refreshHud();
  if (state.status !== 'playing') endRound();
  return result;
}

// Turns queue per cell and play as distinct 60-degree tweens, so
// rapid taps never blur into the wrong cell visually.
function queueTurn(view) {
  view.targetRotZ -= Math.PI / 3;
  view.tweenQueue.push(view.targetRotZ);
  view.pop = 1;
}
// A gust knocks a cell back two steps widdershins: the spinner
// sweeps the other way, twice as far, so weather reads as weather.
function queueGustTurn(view) {
  view.targetRotZ += 2 * Math.PI / 3;
  view.tweenQueue.push(view.targetRotZ);
  view.pop = 1;
}
function rotateCell(id) { return doAction({ type: 'rotate', cell: id }); }
function sealCell(id) { return doAction({ type: 'seal', cell: id }); }

// ------------------------------------------------------------------
// Input: raycast taps, keys 1-8, arrows + Enter, R/P/M/Esc
// ------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downAt = null;
renderer.domElement.addEventListener('pointerdown', (ev) => {
  downAt = { x: ev.clientX, y: ev.clientY };
});
const hoverPointer = { x: -10, y: -10, active: false };
renderer.domElement.addEventListener('pointermove', (ev) => {
  hoverPointer.x = (ev.clientX / window.innerWidth) * 2 - 1;
  hoverPointer.y = -(ev.clientY / window.innerHeight) * 2 + 1;
  hoverPointer.active = true;
});
renderer.domElement.addEventListener('pointerleave', () => {
  hoverPointer.active = false;
  hoveredId = null;
});
renderer.domElement.addEventListener('pointerup', (ev) => {
  if (!downAt) return;
  const moved = Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y);
  downAt = null;
  if (moved > 8 || screen !== 'playing') return;
  pointer.x = (ev.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(ev.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const proxies = [...cellViews.values()].map((v) => v.hit);
  const hits = raycaster.intersectObjects(proxies, false);
  if (hits.length) {
    const id = hits[0].object.userData.cellId;
    if (sealMode) sealCell(id);
    else rotateCell(id);
  }
});
// Right-click a cell to seal it where it stands.
renderer.domElement.addEventListener('contextmenu', (ev) => {
  ev.preventDefault();
  if (screen !== 'playing') return;
  pointer.x = (ev.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(ev.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const proxies = [...cellViews.values()].map((v) => v.hit);
  const hits = raycaster.intersectObjects(proxies, false);
  if (hits.length) sealCell(hits[0].object.userData.cellId);
});

window.addEventListener('keydown', (ev) => {
  const key = ev.key.toLowerCase();
  // Holding a key down must not spam turns — one tap, one turn.
  if (ev.repeat && (key === 'enter' || key === ' ' || key === 's' || (key >= '1' && key <= '8'))) return;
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
    } else if (key === 's') {
      sealCell(selectedCell().id);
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

document.addEventListener('pointerover', (ev) => {
  if (ev.target.closest && ev.target.closest('.btn, .hive-card, .chip, .icon-btn')) {
    hoverTick();
  }
});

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
$('chip-nectar').addEventListener('click', () => {
  ensureAudio();
  const systems = level.systems || {};
  toast(typeof systems.nectar === 'number'
    ? `Nectar stock: ${state.nectar} of ${systems.nectar} left. Every turn of comb drinks one; sealing drinks none.`
    : 'A sealed page: nectar stock will limit your turning in later frames.');
  tone(392, 0.18, { type: 'triangle', gain: 0.07 });
});
$('chip-seal').addEventListener('click', () => {
  ensureAudio();
  if (state.sealsLeft === null) {
    toast('A sealed page: wax seals will lock a cell fast in later frames.');
    tone(392, 0.18, { type: 'triangle', gain: 0.07 });
    return;
  }
  if (screen !== 'playing') return;
  if (state.sealsLeft === 0) {
    toast('No wax seals left on this frame.');
    buzz();
    return;
  }
  sealMode = !sealMode;
  toast(sealMode
    ? 'Wax in hand: tap the cell to seal it where it stands. Sealing is forever and costs one turn.'
    : 'Wax put away. Taps turn comb again.');
  tone(sealMode ? 523 : 392, 0.16, { type: 'triangle', gain: 0.08 });
  refreshChips();
});
$('chip-season').addEventListener('click', () => {
  ensureAudio();
  const systems = level.systems || {};
  const gusts = gustsOf(level);
  if (typeof systems.deadline !== 'number' && !gusts.length) {
    toast('A sealed page: the turning season will set deadlines in later frames.');
  } else {
    const cellNo = (id) => rotatableCells(level).findIndex((c) => c.id === id) + 1;
    const gustText = gusts.map((g) => `gust knocks cell ${cellNo(g.cell)} at turn ${g.turn}`).join('; ');
    toast(`The season ends at turn ${systems.deadline ?? level.budget}` +
      (gustText ? `; ${gustText}. Sealed cells shrug the gust off.` : '.'));
  }
  tone(392, 0.18, { type: 'triangle', gain: 0.07 });
});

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
  refreshChannels(true);
});

// ------------------------------------------------------------------
// Animation loop: bee orbits, cloud drift, cell tweens, honey pulse,
// trauma shake written to a camera offset only.
// ------------------------------------------------------------------
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  for (const bee of bees) {
    const t = elapsed * bee.speed * (1 + bee.scatter * 1.6) + bee.phase;
    // Gathered bees orbit the fed cell they are tending; the
    // orbit centre glides there instead of teleporting.
    const wantX = bee.gather ? bee.gather.x : bee.cx + bee.scatter * Math.sign(bee.cx || 1) * 3;
    const wantY = bee.gather ? bee.gather.y : bee.cy + bee.scatter * 1.6;
    if (bee.gcx === null) { bee.gcx = bee.cx; bee.gcy = bee.cy; }
    bee.gcx += (wantX - bee.gcx) * Math.min(1, dt * 1.8);
    bee.gcy += (wantY - bee.gcy) * Math.min(1, dt * 1.8);
    bee.scatter = Math.max(0, bee.scatter - dt * 0.25);
    const orbitR = bee.gather ? 0.55 : 1;
    const x = bee.gcx + Math.cos(t) * bee.rx * orbitR;
    const z = (bee.gather ? 1.15 : bee.cz) + Math.sin(t * 1.31) * bee.rz * orbitR;
    const y = bee.gcy + Math.sin(t * 2.3) * 0.32;
    const nx = bee.gcx + Math.cos(t + 0.05) * bee.rx * orbitR;
    const nz = (bee.gather ? 1.15 : bee.cz) + Math.sin((t + 0.05) * 1.31) * bee.rz * orbitR;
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
  birds.forEach((bird) => {
    bird.g.position.x += dt * bird.speed;
    bird.g.position.y += Math.sin(elapsed * 1.7 + bird.phase) * dt * 0.35;
    if (bird.g.position.x > 24) bird.g.position.x = -24;
    const flapB = Math.sin(elapsed * 9 + bird.phase * 3) * 0.55;
    bird.wings[0].rotation.z = flapB;
    bird.wings[1].rotation.z = -flapB;
  });
  motes.position.y = Math.sin(elapsed * 0.24) * 0.22;
  motes.position.x = Math.sin(elapsed * 0.11) * 0.5;

  // Hover preview: the cell under the cursor lifts and rings in
  // sage — preview before commit, never an oracle.
  if (screen === 'playing' && hoverPointer.active) {
    pointer.set(hoverPointer.x, hoverPointer.y);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(
      [...cellViews.values()].map((v) => v.hit), false);
    hoveredId = hits.length ? hits[0].object.userData.cellId : null;
  } else if (screen !== 'playing') {
    hoveredId = null;
  }
  renderer.domElement.style.cursor = hoveredId ? 'pointer' : '';
  if (hoverRing) {
    const hv = hoveredId ? cellViews.get(hoveredId) : null;
    hoverRing.visible = !!hv && screen === 'playing';
    if (hv) {
      hoverRing.position.x = hv.x;
      hoverRing.position.y = hv.y;
      hoverRing.scale.setScalar(1.06 + Math.sin(elapsed * 5) * 0.02);
    }
  }

  // Cell turns: queued 60-degree tweens, easeOutBack overshoot,
  // a lift toward the keeper mid-turn, settle click on landing.
  for (const view of cellViews.values()) {
    if (!view.tween && view.tweenQueue.length) {
      view.tween = { from: view.rotZ, to: view.tweenQueue.shift(), t: 0, dur: 0.27 };
    }
    let liftZ = 0;
    if (view.tween) {
      const tw = view.tween;
      tw.t += dt / tw.dur;
      const k = Math.min(1, tw.t);
      const c = 1.35;
      const ease = 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2);
      view.rotZ = tw.from + (tw.to - tw.from) * ease;
      view.spinner.rotation.z = view.rotZ;
      liftZ = Math.sin(k * Math.PI) * 0.24;
      if (tw.t >= 1) {
        view.rotZ = tw.to;
        view.spinner.rotation.z = tw.to;
        view.tween = null;
        if (!view.tweenQueue.length) settleClick(view.idx);
      }
    }
    const wantLift = hoveredId === view.cell.id && view.cell.rotatable ? 0.13 : 0;
    view.lift += (wantLift - view.lift) * Math.min(1, dt * 12);
    view.group.position.z = liftZ + view.lift;
    if (view.wiggle > 0) {
      view.wiggle = Math.max(0, view.wiggle - dt * 3.2);
      view.group.position.x = view.x +
        Math.sin(view.wiggle * Math.PI * 5) * 0.055 * view.wiggle;
    } else {
      view.group.position.x = view.x;
    }
    if (view.pop > 0) {
      view.pop = Math.max(0, view.pop - dt * 4.2);
      const sc = 1 + Math.sin(view.pop * Math.PI) * 0.07;
      view.group.scale.setScalar(sc);
    }
    if (view.gustMark && view.gustMark.visible) {
      view.gustMark.rotation.z = elapsed * 2.6;
      const gs = 1 + Math.sin(elapsed * 5.2) * 0.14;
      view.gustMark.scale.setScalar(gs);
    }
    if (view.sealCap && view.sealCap.visible && view.sealPop > 0) {
      view.sealPop = Math.max(0, view.sealPop - dt * 3.4);
      const ss = 1 + Math.sin(view.sealPop * Math.PI) * 0.45;
      view.sealCap.scale.setScalar(ss);
    }
    // Honey wave arrival / drain departure.
    if (view.wetAt >= 0 && elapsed >= view.wetAt) {
      view.wetAt = -1;
      setWet(view, true);
      view.flowPulse = 1;
      burst(view.x, view.y, 0.62, 7, 0.8);
      if (view.cell.kind === 'target') spawnRing(view.x, view.y);
    }
    if (view.drainAt >= 0 && elapsed >= view.drainAt) {
      view.drainAt = -1;
      setWet(view, false);
    }
    if (view.flowPulse > 0) {
      view.flowPulse = Math.max(0, view.flowPulse - dt * 3);
      const s2 = 1 + Math.sin(view.flowPulse * Math.PI) * 0.16;
      view.arms.forEach((arm) => arm.scale.set(s2, s2, 1));
    }
  }
  stepRings(dt);
  // Honey glow breathes so flow reads in a still frame and in motion.
  MAT.channelWet.emissiveIntensity = 0.78 + Math.sin(elapsed * 3.4) * 0.22;

  // Selection ring follows the chosen cell with a gentle pulse.
  if (selectionRing) {
    const cell = selectedCell();
    const view = cell ? cellViews.get(cell.id) : null;
    selectionRing.visible = screen === 'playing' && !!view;
    selectionRing.material.color.setHex(sealMode ? 0xc1663e : 0xb96f0d);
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
refreshChannels(true);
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
    hovered: hoveredId,
    nectar: state.nectar,
    sealsLeft: state.sealsLeft,
    sealed: [...state.sealed],
    sealMode,
    deadline: (level.systems && level.systems.deadline) || null,
    gusts: gustsOf(level).map((g, i) => ({ ...g, fired: state.gustsFired.includes(i) })),
    beesGathered: bees.filter((b) => b.gather).length,
    queuedTurns: [...cellViews.values()]
      .reduce((n, v) => n + v.tweenQueue.length + (v.tween ? 1 : 0), 0),
    unlocked: save.unlocked,
    settings: { ...settings },
    feedback: { ...feedbackCounts },
    lastFeedback,
  }),
  startLevel: (id) => startLevel(id),
  rotate: (cell) => rotateCell(cell),
  act: (action) => doAction(action),
};
