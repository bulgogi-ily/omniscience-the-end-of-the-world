// Omniscience: four pillars of knowledge around a golden armillary. Pure three.js, fully offline.
import * as THREE from "./vendor/three.module.min.js";
import { OrbitControls } from "./vendor/OrbitControls.js";
import { RoomEnvironment } from "./vendor/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "./vendor/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "./vendor/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "./vendor/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "./vendor/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "./vendor/jsm/postprocessing/ShaderPass.js";
import { SAOPass } from "./vendor/jsm/postprocessing/SAOPass.js";

const { pillars, counts } = window.OMNI;
const canvas = document.getElementById("scene");
const fades = [...document.querySelectorAll(".fade")];
const hint = document.querySelector(".hint");
const curtain = document.getElementById("curtain");
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const SERIF = '"Times New Roman", Times, serif';

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
} catch (e) {
  document.body.classList.add("nogl");
  throw e;
}
const DPR = Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(DPR);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.88;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const HORIZON = new THREE.Color("#f3e6d2");
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(HORIZON, 45, 120);

// soft reflections for gold, bronze and polished marble
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

// sky: warm cream overhead fading to a pale haze at the horizon
const sky = new THREE.Mesh(new THREE.SphereGeometry(120, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color("#ead6b6") }, mid: { value: HORIZON }, glow: { value: new THREE.Color("#fff6e6") } },
  vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
  fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 glow; varying vec3 vP;
    void main(){ float h = vP.y; vec3 c = mix(mid, top, smoothstep(0.02, 0.65, h));
      c = mix(c, glow, exp(-abs(h) * 9.0) * 0.6); gl_FragColor = vec4(c, 1.); }`,
}));
scene.add(sky);

const CENTRE_Y = 3.15;
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 300);
const TARGET = new THREE.Vector3(0, 3.6, 0);
const HOME = new THREE.Vector3(12.5, 10.8, 28.5);   // turned so all four pillars separate
const camParam = new URLSearchParams(location.search).get("cam");  // e.g. ?cam=6,6,9 for a close-up
const DEBUG = new URLSearchParams(location.search).has("debug");
const camPos = camParam ? new THREE.Vector3(...camParam.split(",").map(Number)) : null;
camera.position.copy(HOME);

const controls = new OrbitControls(camera, canvas);
controls.target.copy(TARGET);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = false;
controls.minDistance = 8;
controls.maxDistance = 42;
controls.minPolarAngle = 0.35;
controls.maxPolarAngle = 1.45;
controls.autoRotate = false;
controls.autoRotateSpeed = 0.3;
controls.rotateSpeed = 0.55;

// ------------------------------------------------------------ light (golden hour)
scene.add(new THREE.HemisphereLight("#fff1dc", "#a88a60", 0.38));
const sun = new THREE.DirectionalLight("#ffd6a0", 3.1);
sun.position.set(10, 14, 7);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 60 });
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.02;
scene.add(sun);
const fill = new THREE.DirectionalLight("#dfe6ff", 0.35);  // cool bounce from the opposite side
fill.position.set(-10, 6, -8);
scene.add(fill);
const glow = new THREE.PointLight("#ffd08a", 10, 10, 1.7);
glow.position.set(0, CENTRE_Y, 0);
scene.add(glow);

// ------------------------------------------------------------ post: bloom, vignette, grain
const target = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
const composer = new EffectComposer(renderer, target);
composer.addPass(new RenderPass(scene, camera));
const sao = new SAOPass(scene, camera);   // soft shadow in every crevice: flutes, scrolls, carvings
Object.assign(sao.params, { saoBias: 0.6, saoIntensity: 0.022, saoScale: 6, saoKernelRadius: 22,
  saoMinResolution: 0, saoBlur: true, saoBlurRadius: 6, saoBlurStdDev: 3.5, saoBlurDepthCutoff: 0.002 });
composer.addPass(sao);
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.45, 2.4);  // only flames, the heart, glints
composer.addPass(bloom);
composer.addPass(new OutputPass());
const finish = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, t: { value: 0 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
  fragmentShader: `uniform sampler2D tDiffuse; uniform float t; varying vec2 vUv;
    float n(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + t) * 43758.5453); }
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = vUv - .5; float v = smoothstep(.85, .25, length(d * vec2(1.0, 1.15)));
      c.rgb *= mix(vec3(.80, .72, .62), vec3(1.), v); c.rgb = mix(c.rgb, c.rgb * vec3(1.02, .99, .95), .5);
      c.rgb += (n(vUv * 900.) - .5) * .018; gl_FragColor = c; }`,
});
composer.addPass(finish);

// soft contact shadows where stone meets stone (cheap ambient occlusion)
function contactShadow(size, strength = 0.42) {
  const tex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, `rgba(70,45,20,${strength})`); gr.addColorStop(0.45, `rgba(70,45,20,${strength * 0.55})`);
    gr.addColorStop(1, "rgba(70,45,20,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  m.renderOrder = 1;
  return m;
}

// ------------------------------------------------------------ textures & materials
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
function veins(g, w, h, n, alpha) {
  for (let i = 0; i < w * h / 100; i++) {
    g.fillStyle = `rgba(150,120,80,${Math.random() * 0.05})`;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
  for (let v = 0; v < n; v++) {
    g.strokeStyle = `rgba(140,115,85,${alpha * (0.5 + Math.random())})`;
    g.lineWidth = 0.6 + Math.random() * 1.6;
    g.beginPath();
    let x = Math.random() * w, y = 0;
    g.moveTo(x, y);
    while (y < h) { x += (Math.random() - 0.5) * 34; y += 10 + Math.random() * 22; g.lineTo(x, y); }
    g.stroke();
  }
}
const marbleMap = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = "#f4ecdc"; g.fillRect(0, 0, w, h); veins(g, w, h, 9, 0.12);
}, [1, 1]);
const marble = (tint = "#ffffff") => new THREE.MeshStandardMaterial({ color: tint, map: marbleMap, roughness: 0.42,
  envMapIntensity: 0.32 });
const gold = new THREE.MeshStandardMaterial({ color: "#d8b06a", metalness: 1, roughness: 0.24, envMapIntensity: 1.25 });
const bronze = new THREE.MeshStandardMaterial({ color: "#6f4c2a", metalness: 0.9, roughness: 0.38, envMapIntensity: 0.9,
  side: THREE.DoubleSide });

// Greek key (meander) unit, drawn into a strip
function meanderStrip(g, x0, y0, u, n, color) {
  g.strokeStyle = color;
  g.lineWidth = u * 0.22;
  g.lineCap = "square";
  for (let k = 0; k < n; k++) {
    const x = x0 + k * u * 4;
    g.beginPath();
    g.moveTo(x, y0 + u * 3);
    g.lineTo(x, y0);
    g.lineTo(x + u * 3, y0);
    g.lineTo(x + u * 3, y0 + u * 2);
    g.lineTo(x + u, y0 + u * 2);
    g.lineTo(x + u, y0 + u);
    g.lineTo(x + u * 2, y0 + u);
    g.moveTo(x, y0 + u * 3);
    g.lineTo(x + u * 4, y0 + u * 3);
    g.stroke();
  }
}

// ------------------------------------------------------------ platform
const RADII = [8.9, 8.15, 7.4], STEP = 0.32;
const riserTex = (r) => canvasTex(512, 64, (g, w, h) => {
  g.fillStyle = "#ece0c8"; g.fillRect(0, 0, w, h);
  veins(g, w, h, 2, 0.06);
  g.fillStyle = "rgba(150,115,70,.55)";
  g.fillRect(0, 6, w, 3); g.fillRect(0, h - 9, w, 3);
  meanderStrip(g, 4, 17, 10, 13, "rgba(150,115,70,.6)");
}, [Math.round((2 * Math.PI * r) / 1.2), 1]);
RADII.forEach((r, i) => {
  const geo = new THREE.CylinderGeometry(r, r, STEP, 128);
  const side = new THREE.MeshStandardMaterial({ map: riserTex(r), roughness: 0.6 });
  const m = new THREE.Mesh(geo, [side, marble("#efe4cf"), marble("#efe4cf")]);
  m.position.y = -3 * STEP + STEP / 2 + i * STEP;  // top step's surface sits at y = 0
  m.receiveShadow = true;
  m.castShadow = i > 0;
  scene.add(m);
});
const ground = new THREE.Mesh(new THREE.CircleGeometry(110, 64),
  new THREE.MeshStandardMaterial({ color: "#dccaad", roughness: 1, envMapIntensity: 0.2 }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = -3 * STEP - 0.01;
ground.receiveShadow = false;   // long shadows spilling off the platform read as smudges from above
scene.add(ground);
const platformShadow = contactShadow(23, 0.3);
platformShadow.position.y = ground.position.y + 0.004;
scene.add(platformShadow);

// inlaid mosaic floor (canvas x -> world x, canvas y -> world z)
const FLOOR_R = RADII[2], RING = 4.9;
const angleOf = (i) => Math.PI / 4 + i * Math.PI / 2;
const floorTex = canvasTex(2048, 2048, (g, S) => {
  const c = S / 2, px = (m) => (m / FLOOR_R) * c;
  g.fillStyle = "#f1e7d3"; g.fillRect(0, 0, S, S);
  veins(g, S, S, 30, 0.05);
  // quadrant inlays facing each pillar
  pillars.forEach((p, i) => {
    const a = angleOf(i);
    g.beginPath(); g.moveTo(c, c);
    g.arc(c, c, px(6.3), a - Math.PI / 4 + 0.03, a + Math.PI / 4 - 0.03);
    g.closePath();
    g.fillStyle = p.color + "1f"; g.fill();
  });
  // concentric rings
  g.strokeStyle = "rgba(150,115,70,.45)";
  [[1.55, 3], [2.0, 2], [6.3, 4], [6.45, 2], [7.2, 3]].forEach(([r, w]) => {
    g.lineWidth = w; g.beginPath(); g.arc(c, c, px(r), 0, Math.PI * 2); g.stroke();
  });
  // 16-point compass star around the altar
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, long = k % 2 === 0, R = px(long ? 3.6 : 2.6), w = 0.11;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * R, c + Math.sin(a) * R);
    g.lineTo(c + Math.cos(a + w) * px(1.6), c + Math.sin(a + w) * px(1.6));
    g.lineTo(c + Math.cos(a - w) * px(1.6), c + Math.sin(a - w) * px(1.6));
    g.closePath();
    g.fillStyle = long ? "rgba(176,138,85,.55)" : "rgba(176,138,85,.3)"; g.fill();
  }
  // Greek-key border ring
  const N = 120, R0 = px(6.62), u = px(0.11);
  for (let k = 0; k < N; k++) {
    g.save(); g.translate(c, c); g.rotate((k / N) * Math.PI * 2);
    g.translate(-u * 2, -R0 - u * 3);
    meanderStrip(g, 0, 0, u, 1, "rgba(150,115,70,.55)");
    g.restore();
  }
  // pillar names inlaid along the arc, in front of each column
  g.textAlign = "center"; g.textBaseline = "middle";
  pillars.forEach((p, i) => {
    const a = angleOf(i), name = p.name.toUpperCase();
    g.font = `${px(0.36)}px ${SERIF}`;
    g.fillStyle = "rgba(110,85,55,.6)";
    const R = px(RING + 1.25), step = 0.07;
    [...name].forEach((ch, k) => {
      const t = a + (k - (name.length - 1) / 2) * step;
      g.save(); g.translate(c + Math.cos(t) * R, c + Math.sin(t) * R); g.rotate(t + Math.PI / 2);
      g.fillText(ch, 0, 0); g.restore();
    });
  });
});
const floor = new THREE.Mesh(new THREE.CircleGeometry(FLOOR_R - 0.01, 128),
  new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.42 }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = 0.003;
floor.receiveShadow = true;
scene.add(floor);

// central altar: pedestal, glowing pool, beam of light rising to the armillary
const altar = new THREE.Group();
const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 0.5, 64), marble());
pedestal.position.y = 0.25; pedestal.castShadow = pedestal.receiveShadow = true;
const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.48, 0.12, 64), marble());
pedBase.position.y = 0.06; pedBase.receiveShadow = true;
const rim = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.055, 12, 96).rotateX(Math.PI / 2), gold);
rim.position.y = 0.5;
const pool = new THREE.Mesh(new THREE.CircleGeometry(1.06, 64).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: "#f3dfb3", emissive: "#e8b86a", emissiveIntensity: 0.55,
    metalness: 0.6, roughness: 0.1 }));
pool.position.y = 0.47;
const beamTex = canvasTex(4, 256, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, "rgba(255,226,170,0)"); gr.addColorStop(1, "rgba(255,226,170,.55)");
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});
const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.9, 2.4, 48, 1, true),
  new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
beam.position.y = 0.5 + 1.2;
const altarShadow = contactShadow(4.2, 0.45);
altar.add(altarShadow, pedBase, pedestal, rim, pool, beam);
scene.add(altar);

// four bronze braziers between the pillars
const flameTex = canvasTex(64, 128, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h * 0.72, 2, w / 2, h * 0.6, h * 0.55);
  gr.addColorStop(0, "rgba(255,245,200,1)"); gr.addColorStop(0.35, "rgba(255,170,70,.85)");
  gr.addColorStop(1, "rgba(255,120,30,0)");
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(w / 2, 0);
  g.quadraticCurveTo(w, h * 0.65, w / 2, h); g.quadraticCurveTo(0, h * 0.65, w / 2, 0); g.fill();
});
const braziers = [];
for (let k = 0; k < 4; k++) {
  const a = (k * Math.PI) / 2, b = new THREE.Group();
  b.position.set(Math.cos(a) * 6.75, 0, Math.sin(a) * 6.75);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 0.14, 32), marble()); foot.position.y = 0.07;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 1.0, 24), bronze); stem.position.y = 0.64;
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 12), bronze); knot.position.y = 0.62;
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.36, 32, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), bronze);
  bowl.position.y = 1.5;
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.03, 8, 48).rotateX(Math.PI / 2), gold); lip.position.y = 1.5;
  [foot, stem, knot, bowl].forEach((m) => (m.castShadow = true));
  const flames = [0, 1].map((j) => {
    const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false, color: new THREE.Color(2.6, 2.1, 1.5) }));
    f.position.y = 1.78; f.scale.set(0.5 - j * 0.15, 0.85 - j * 0.25, 1);
    b.add(f);
    return f;
  });
  const light = new THREE.PointLight("#ffae5a", 3.5, 5, 1.8);
  light.position.y = 1.9;
  b.add(foot, stem, knot, bowl, lip, light);
  const bs = contactShadow(1.3, 0.4);
  bs.position.y = 0.005;
  b.add(bs);
  scene.add(b);
  braziers.push({ flames, light, seed: Math.random() * 10, pos: b.position.clone() });
}

// ------------------------------------------------------------ text sprites
function engraving(text) {  // name carved into a plinth face
  return canvasTex(512, 80, (g, w, h) => {
    g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `52px ${SERIF}`; g.letterSpacing = "14px";
    g.fillStyle = "rgba(255,255,255,.55)"; g.fillText(text, w / 2 + 1, h / 2 + 2);  // lit lower edge
    g.fillStyle = "rgba(95,72,45,.75)"; g.fillText(text, w / 2, h / 2);
  });
}

// ------------------------------------------------------------ columns
const H = 6.2, SHAFT_B = 0.74, SHAFT_T = H - 0.95, SHAFT_H = SHAFT_T - SHAFT_B;
// ------------------------------------------------------------ carved shafts
// Each shaft is sculpted from a height map drawn on a canvas: a carved drum frieze at the
// bottom, a spiral relief band winding up (like Trajan's Column), and a laurel garland at
// the top. The height map displaces real geometry and also drives fine bump detail.
const MOTIFS = {
  science: ["⚛️", "⚙️", "🔭", "🧪", "🧬", "🔬", "🪐", "π", "∑", "☄️", "🧲", "⚗️", "∞", "🌡️", "✴️"],
  history: ["👑", "⚔️", "🛡️", "📜", "🏺", "⏳", "⚓️", "🏛️", "🪖", "🗡️", "🏹", "🕊️", "♜", "Ⅻ"],
  culture: ["🎭", "🎻", "🎵", "🪶", "📖", "🖌️", "🎨", "🏆", "🥁", "♪", "🎹", "⚽️", "♞", "🎺"],
  geography: ["🏔️", "🌊", "🧭", "🌍", "🌋", "⛵️", "🌲", "🐚", "☀️", "🏝️", "❄️", "🗺️", "🌙", "🌵"],
};
const CW = 2048, CH = 2560;                  // u around the shaft, v up the shaft
const BAND_A = [0.035, 0.205], BAND_C = [0.885, 0.965];
const TURNS = 2.25, SP_V0 = 0.27, SP_V1 = 0.835, SP_W = 0.075;
const spiralV = (s) => SP_V0 + (s / TURNS) * (SP_V1 - SP_V0);
function carvedAt(u, v) {
  if ((v > BAND_A[0] && v < BAND_A[1]) || (v > BAND_C[0] && v < BAND_C[1])) return true;
  for (let k = 0; k <= Math.ceil(TURNS); k++) {
    const s = u + k;
    if (s <= TURNS + 0.02 && Math.abs(v - spiralV(s)) < SP_W / 2) return true;
  }
  return false;
}
const yOf = (v) => (1 - v) * CH;
const shade = (h) => `rgb(${h * 255 | 0},${h * 255 | 0},${h * 255 | 0})`;
function domed(g, x, y, rx, ry, rot = 0, top = 1) {  // a rounded raised blob (bead, egg, leaf)
  g.save(); g.translate(x, y); g.rotate(rot); g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  gr.addColorStop(0, shade(top)); gr.addColorStop(1, shade(top * 0.55));
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rx, 0, Math.PI * 2); g.fill(); g.restore();
}
function rosette(g, x, y, r) {
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    domed(g, x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.42, r * 0.22, a, 0.9);
  }
  domed(g, x, y, r * 0.3, r * 0.3, 0, 1);
}
function buildCarving(slug) {
  const base = document.createElement("canvas");
  base.width = CW; base.height = CH;
  const g = base.getContext("2d");
  g.fillStyle = "#000"; g.fillRect(0, 0, CW, CH);
  const FIELD = 0.3, FILLET = 0.85;
  const wrapX = (x, f) => { for (const dx of [-CW, 0, CW]) f(x + dx); };

  // --- drum frieze (band A) and garland band (band C): recessed field with raised borders
  for (const [v0, v1] of [BAND_A, BAND_C]) {
    g.fillStyle = shade(FIELD); g.fillRect(0, yOf(v1), CW, yOf(v0) - yOf(v1));
    g.fillStyle = shade(FILLET);
    g.fillRect(0, yOf(v1), CW, 16); g.fillRect(0, yOf(v0) - 16, CW, 16);
  }
  // bead-and-reel under band A, egg-and-dart along its top
  for (let x = 0; x < CW; x += 32) {
    domed(g, x + 8, yOf(BAND_A[0]) - 30, 10, 10, 0, 0.95);
    domed(g, x + 24, yOf(BAND_A[0]) - 30, 6, 3.5, 0, 0.8);
  }
  for (let x = 0; x < CW; x += 64) {
    domed(g, x + 22, yOf(BAND_A[1]) + 42, 18, 24, 0, 0.95);
    g.fillStyle = shade(0.75);
    g.beginPath(); g.moveTo(x + 54, yOf(BAND_A[1]) + 22); g.lineTo(x + 50, yOf(BAND_A[1]) + 66);
    g.lineTo(x + 58, yOf(BAND_A[1]) + 66); g.fill();
  }

  // --- spiral band: field, raised edges, drawn unwrapped and repeated across the seam
  const spiralPath = (offset) => {
    g.beginPath();
    for (let s = 0; s <= TURNS; s += 0.002) {
      const x = s * CW, y = yOf(spiralV(s)) + offset;
      s === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
  };
  const halfPx = (SP_W / 2) * CH;
  for (let k = 0; k <= Math.ceil(TURNS); k++) {
    g.save(); g.translate(-k * CW, 0);
    spiralPath(0); g.strokeStyle = shade(FIELD); g.lineWidth = SP_W * CH; g.lineCap = "butt"; g.stroke();
    for (const off of [-halfPx + 11, halfPx - 11]) {
      spiralPath(off); g.strokeStyle = shade(FILLET); g.lineWidth = 22; g.stroke();
    }
    g.restore();
  }

  // --- garland of laurel swags with rosettes and ribbons (band C)
  const swags = 8, gy = yOf(BAND_C[1]) + 26, sag = (yOf(BAND_C[0]) - yOf(BAND_C[1])) * 0.62;
  for (let i = 0; i < swags; i++) {
    const x0 = (i / swags) * CW, x1 = ((i + 1) / swags) * CW;
    for (let t = 0.04; t < 0.97; t += 0.035) {
      const x = x0 + (x1 - x0) * t, y = gy + Math.sin(Math.PI * t) * sag;
      const tan = Math.atan2(Math.cos(Math.PI * t) * sag * Math.PI, x1 - x0);
      domed(g, x, y - 9, 15, 6, tan - 0.5, 0.9);
      domed(g, x, y + 9, 15, 6, tan + 0.5, 0.9);
    }
    rosette(g, x0, gy, 26);
    g.strokeStyle = shade(0.7); g.lineWidth = 6;
    for (const d of [-1, 1]) {
      g.beginPath(); g.moveTo(x0, gy + 20);
      g.bezierCurveTo(x0 + d * 22, gy + 60, x0 - d * 12, gy + 90, x0 + d * 10, gy + 120); g.stroke();
    }
  }

  // --- motifs, drawn in colour on their own layer, then turned into relief height
  const mot = document.createElement("canvas");
  mot.width = CW; mot.height = CH;
  const m = mot.getContext("2d");
  m.textAlign = "center"; m.textBaseline = "middle";
  const font = (px) => `${px}px "Apple Color Emoji", "Apple Symbols", "Segoe UI Emoji", "Times New Roman", serif`;
  const list = MOTIFS[slug];
  // drum frieze: large motifs alternating with rosettes
  const aMid = (yOf(BAND_A[0]) + yOf(BAND_A[1])) / 2, aSize = (yOf(BAND_A[0]) - yOf(BAND_A[1])) * 0.56;
  for (let i = 0; i < 6; i++) {
    const x = (i + 0.5) * (CW / 6);
    m.font = font(aSize); m.fillStyle = "#fff";
    wrapX(x, (xx) => m.fillText(list[i % list.length], xx, aMid + 6));
    wrapX(x + CW / 12, (xx) => rosette(g, xx, aMid, 30));
  }
  // spiral band: a procession of smaller motifs, tilted to follow the band
  const perTurn = 9, n = Math.floor(TURNS * perTurn);
  const slope = Math.atan2(-(SP_V1 - SP_V0) * CH, TURNS * CW);
  m.font = font(SP_W * CH * 0.62);
  for (let j = 0; j < n; j++) {
    const s = (j + 0.5) / perTurn, x = (s % 1) * CW, y = yOf(spiralV(s));
    wrapX(x, (xx) => {
      m.save(); m.translate(xx, y + 3); m.rotate(slope);
      m.fillText(list[(j + 6) % list.length], 0, 0); m.restore();
    });
  }
  const md = m.getImageData(0, 0, CW, CH).data;
  const bd = g.getImageData(0, 0, CW, CH);
  const out = bd.data;
  for (let i = 0; i < out.length; i += 4) {
    const a = md[i + 3];
    if (a) {
      const lum = (md[i] * 0.3 + md[i + 1] * 0.59 + md[i + 2] * 0.11) / 255;
      const h = 255 * (a / 255) * (0.5 + 0.5 * lum);
      if (h > out[i]) out[i] = out[i + 1] = out[i + 2] = h;
    }
  }
  g.putImageData(bd, 0, 0);
  // soften edges into rounded relief
  const fin = document.createElement("canvas");
  fin.width = CW; fin.height = CH;
  const f = fin.getContext("2d");
  f.filter = "blur(1.6px)";
  f.drawImage(base, 0, 0);
  return { canvas: fin, data: f.getImageData(0, 0, CW, CH).data };
}

function carvedShaft(slug) {
  const { canvas: hc, data } = buildCarving(slug);
  const geo = new THREE.CylinderGeometry(1, 1, SHAFT_H, 320, 448, true);
  const pos = geo.attributes.position, uv = geo.attributes.uv, v3 = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v3.fromBufferAttribute(pos, i);
    const u = uv.getX(i), v = uv.getY(i);
    const rb = 0.6 * (1 - 0.15 * v) + 0.025 * Math.sin(Math.PI * v);   // taper + entasis
    const a = Math.atan2(v3.z, v3.x);
    let r;
    if (carvedAt(u, v)) {
      const px = Math.min(CW - 1, (u * CW) | 0), py = Math.min(CH - 1, ((1 - v) * CH) | 0);
      r = rb * 0.975 + 0.042 * (data[(py * CW + px) * 4] / 255);
    } else {
      r = rb * (1 - 0.05 * Math.pow(Math.max(0, Math.cos(a * 24)), 0.55));  // 24 flutes
    }
    pos.setXYZ(i, Math.cos(a) * r, v3.y, Math.sin(a) * r);
  }
  geo.computeVertexNormals();
  const bump = new THREE.CanvasTexture(hc);
  bump.anisotropy = 8;
  return { geo, bump };
}
class Spiral extends THREE.Curve {
  getPoint(t, out = new THREE.Vector3()) {
    const a = t * Math.PI * 2 * 2.4, r = 0.2 * (1 - t * 0.86);
    return out.set(Math.cos(a) * r, Math.sin(a) * r, 0);
  }
}
const voluteGeo = new THREE.TubeGeometry(new Spiral(), 90, 0.026, 8, false);

// ------------------------------------------------------------ emblems
function glass(color) {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25,
    transparent: true, opacity: 0.75, roughness: 0.15, metalness: 0.1 });
}
const rod = (a, b, r, mat) => {  // thin rod between two points
  const d = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
};
const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
const EMBLEMS = {
  science(color, mat) {  // atom with orbiting electrons
    const g = new THREE.Group(), anim = [];
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.12, 32, 16), glass(color)));
    [0, 1, 2].forEach((k) => {
      const tilt = new THREE.Group();
      tilt.rotation.set(Math.PI / 2 + 0.2, (k * Math.PI) / 3, 0.35 * k);
      tilt.add(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.012, 8, 96), mat));
      const spin = new THREE.Group();
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 8), new THREE.MeshBasicMaterial({ color: "#fff3d6" }));
      e.position.x = 0.42;
      spin.add(e); tilt.add(spin); g.add(tilt);
      anim.push((t) => (spin.rotation.z = t * (1.6 + k * 0.4) + k * 2));
    });
    return { g, anim };
  },
  history(color, mat) {  // hourglass with draining sand
    const g = new THREE.Group(), anim = [];
    const glassMat = glass("#f6ead2");
    glassMat.opacity = 0.35;
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.34, 32, 1, true), glassMat);
    top.rotation.x = Math.PI; top.position.y = 0.17;
    const bot = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.34, 32, 1, true), glassMat);
    bot.position.y = -0.17;
    const sandTop = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.2, 24), glass(color));
    sandTop.rotation.x = Math.PI; sandTop.position.y = 0.12;
    const sandBot = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.14, 24), glass(color));
    sandBot.position.y = -0.27;
    const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 6), glass(color));
    stream.position.y = -0.1;
    [0.36, -0.36].forEach((y) => {
      const d = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 32), mat);
      d.position.y = y; g.add(d);
    });
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2, x = Math.cos(a) * 0.26, z = Math.sin(a) * 0.26;
      g.add(rod(V(x, -0.36, z), V(x, 0.36, z), 0.014, mat));
    }
    g.add(top, bot, sandTop, sandBot, stream);
    anim.push((t) => {
      const f = (t * 0.12) % 1;
      sandTop.scale.setScalar(Math.max(0.05, 1 - f));
      sandBot.scale.setScalar(0.3 + f * 0.7);
    });
    return { g, anim };
  },
  culture(color, mat) {  // lyre with shimmering strings
    const g = new THREE.Group(), anim = [];
    const pts = [[0.05, -0.32], [0.2, -0.24], [0.26, -0.02], [0.18, 0.18], [0.24, 0.33], [0.33, 0.36]];
    [1, -1].forEach((s) => {
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, y]) => V(x * s, y)));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.026, 8), mat));
    });
    g.add(rod(V(-0.22, 0.27), V(0.22, 0.27), 0.02, mat));
    const box = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 12), glass(color));
    box.scale.set(1.1, 0.5, 0.45); box.position.y = -0.3;
    g.add(box);
    const strMat = new THREE.MeshBasicMaterial({ color: "#fff1cf" });
    const strings = [];
    for (let k = 0; k < 5; k++) {
      const x = -0.1 + k * 0.05, s = rod(V(x, -0.28), V(x, 0.26), 0.004, strMat);
      strings.push(s); g.add(s);
    }
    anim.push((t) => strings.forEach((s, k) => (s.position.z = Math.sin(t * 24 + k) * 0.004 * (1 + Math.sin(t * 0.9 + k)))));
    return { g, anim };
  },
  geography(color, mat) {  // globe on a tilted meridian
    const g = new THREE.Group(), anim = [];
    const tilt = new THREE.Group();
    tilt.rotation.z = 0.41;
    const globe = new THREE.Group();
    globe.add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 48, 24), glass(color)));
    const lineMat = new THREE.MeshStandardMaterial({ color: "#e8cf95", metalness: 0.6, roughness: 0.3 });
    [-0.6, -0.3, 0, 0.3, 0.6].forEach((lat) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.302 * Math.cos(lat), 0.005, 6, 64).rotateX(Math.PI / 2), lineMat);
      ring.position.y = 0.302 * Math.sin(lat);
      globe.add(ring);
    });
    for (let k = 0; k < 6; k++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.302, 0.005, 6, 64), lineMat);
      ring.rotation.y = (k / 6) * Math.PI;
      globe.add(ring);
    }
    const meridian = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.016, 8, 64, Math.PI), mat);
    meridian.rotation.z = -Math.PI / 2;
    tilt.add(globe, meridian, rod(V(0, -0.4), V(0, 0.4), 0.01, mat));
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.16, 16), mat);
    stem.position.y = -0.45;
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.05, 32), mat);
    foot.position.y = -0.54;
    g.add(tilt, stem, foot);
    anim.push((t) => (globe.rotation.y = t * 0.6));
    return { g, anim };
  },
};

const columns = [];
pillars.forEach((p, i) => {
  const col = new THREE.Group();
  const angle = angleOf(i);
  col.position.set(Math.cos(angle) * RING, 0, Math.sin(angle) * RING);
  col.rotation.y = -angle + Math.PI / 2;  // one face of the plinth looks out from the centre
  const mat = marble("#ffffff");
  const accent = gold.clone();
  const goldDouble = accent.clone(); goldDouble.side = THREE.DoubleSide;
  const parts = [];
  const add = (geo, y, m = mat) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.y = y; mesh.castShadow = true; mesh.receiveShadow = true;
    col.add(mesh); parts.push(mesh);
    return mesh;
  };
  // Attic base: plinth, torus, scotia, torus
  add(new THREE.BoxGeometry(1.8, 0.3, 1.8), 0.15);
  add(new THREE.TorusGeometry(0.7, 0.12, 16, 72).rotateX(Math.PI / 2), 0.42);
  add(new THREE.CylinderGeometry(0.6, 0.62, 0.1, 72), 0.57);
  add(new THREE.TorusGeometry(0.63, 0.075, 14, 72).rotateX(Math.PI / 2), 0.66);
  // shaft
  const carved = carvedShaft(p.slug);
  const shaftMat = new THREE.MeshStandardMaterial({ color: "#ffffff", map: marbleMap, roughness: 0.5,
    bumpMap: carved.bump, bumpScale: 3 });
  add(carved.geo, SHAFT_B + SHAFT_H / 2, shaftMat);
  // neck: gold bead ring, plain band lit in the pillar's colour
  add(new THREE.TorusGeometry(0.53, 0.035, 10, 72).rotateX(Math.PI / 2), SHAFT_T + 0.02, accent);
  add(new THREE.CylinderGeometry(0.52, 0.52, 0.14, 72), SHAFT_T + 0.1);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.535, 0.02, 8, 80).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.3 }));
  band.position.y = SHAFT_T + 0.1;
  col.add(band);
  add(new THREE.CylinderGeometry(0.78, 0.53, 0.26, 72), H - 0.62);       // echinus
  // Ionic capital: two scroll rolls ending in gold spiral volutes, front and back
  [-1, 1].forEach((sx) => {
    add(new THREE.CylinderGeometry(0.19, 0.19, 1.6, 32).rotateX(Math.PI / 2), H - 0.5).position.x = sx * 0.74;
    [-1, 1].forEach((sz) => {
      const v = new THREE.Mesh(voluteGeo, goldDouble);
      v.position.set(sx * 0.74, H - 0.5, sz * 0.805);
      v.scale.x = sx;
      v.castShadow = true;
      col.add(v); parts.push(v);
    });
  });
  add(new THREE.BoxGeometry(1.9, 0.2, 1.9), H - 0.2);                    // abacus
  add(new THREE.BoxGeometry(2.02, 0.06, 2.02), H - 0.07);
  add(new THREE.CylinderGeometry(0.38, 0.42, 0.08, 48), H, accent);       // emblem stand

  // the pillar's name carved into all four faces of the plinth
  const carve = new THREE.MeshStandardMaterial({ map: engraving(p.name.toUpperCase()), transparent: true,
    roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  for (let k = 0; k < 4; k++) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.234), carve);
    const a = (k * Math.PI) / 2;
    plate.position.set(Math.sin(a) * 0.902, 0.15, Math.cos(a) * 0.902);
    plate.rotation.y = a;
    col.add(plate);
  }

  // floating emblem
  const { g: emblem, anim } = EMBLEMS[p.slug](p.color, accent);
  emblem.position.y = H + 0.85;
  emblem.traverse((o) => { if (o.isMesh) { o.castShadow = true; parts.push(o); } });
  col.add(emblem);

  const cs = contactShadow(3.4, 0.5);
  cs.position.y = 0.006;
  col.add(cs);

  // invisible stand-in for hover/click picking (the carved shafts are too detailed to raycast)
  const proxy = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, H + 2.0, 12),
    new THREE.MeshBasicMaterial({ visible: false }));
  proxy.position.y = (H + 2.0) / 2;
  proxy.userData.col = col;
  col.add(proxy);
  parts.forEach((m) => (m.userData.col = col));
  col.userData = { i, angle, lift: 0, parts, proxy, mat, shaftMat, accent, band, emblem, anim, tint: new THREE.Color(p.color) };
  col.position.y = reduce ? 0 : -H - 3;  // rises on load
  scene.add(col);
  columns.push(col);
});

// ------------------------------------------------------------ the centre: a gold armillary sphere
const centre = new THREE.Group();
centre.position.set(0, CENTRE_Y, 0);
scene.add(centre);
const ringMat = gold.clone();
ringMat.roughness = 0.2;
const rings = [1.55, 1.3, 1.06].map((r, k) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.03 - k * 0.004, 16, 220), ringMat);
  m.rotation.set(Math.PI / 2 + (k - 1) * 0.55, k * 0.8, 0);
  m.castShadow = true;
  centre.add(m);
  return m;
});
const ecliptic = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.05, 12, 160), ringMat);
ecliptic.rotation.x = Math.PI / 2 + 0.41;
centre.add(ecliptic);
for (let k = 0; k < 12; k++) {   // twelve studs around the ecliptic band
  const st = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), ringMat);
  const a = (k / 12) * Math.PI * 2;
  st.position.set(Math.cos(a) * 1.42, Math.sin(a) * 1.42, 0);
  ecliptic.add(st);
}
const heart = new THREE.Mesh(new THREE.SphereGeometry(0.2, 48, 24),
  new THREE.MeshStandardMaterial({ color: "#fff3dc", emissive: "#ffd28a", emissiveIntensity: 4 }));
centre.add(heart);
const halo = new THREE.Sprite(new THREE.SpriteMaterial({
  map: (() => {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(255,225,170,.9)"); gr.addColorStop(0.3, "rgba(255,210,140,.25)");
    gr.addColorStop(1, "rgba(255,210,140,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
halo.scale.set(2.4, 2.4, 1);
centre.add(halo);
const axis = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 3.6, 8), ringMat);
axis.rotation.z = 0.41;
centre.add(axis);
const orbProxy = new THREE.Mesh(new THREE.SphereGeometry(1.7, 16, 12), new THREE.MeshBasicMaterial({ visible: false }));
orbProxy.userData.orb = true;
centre.add(orbProxy);

// ------------------------------------------------------------ the Oracle: touch the orb for a wonder
const oracle = { spin: 0, flare: 0, hover: 0, bolt: null, busy: false, nextKind: "day", ctrl: null };
const burstN = 160, burstPos = new Float32Array(burstN * 3), burstVel = [], burstAge = new Float32Array(burstN).fill(9);
const burstGeo = new THREE.BufferGeometry();
burstGeo.setAttribute("position", new THREE.BufferAttribute(burstPos, 3));
const burstMat = new THREE.PointsMaterial({ size: 0.11, transparent: true, depthWrite: false, opacity: 0,
  blending: THREE.AdditiveBlending, color: new THREE.Color(2.2, 1.7, 1.0) });
const burst = new THREE.Points(burstGeo, burstMat);
burst.frustumCulled = false;
scene.add(burst);
for (let i = 0; i < burstN; i++) burstVel.push(new THREE.Vector3());
function spawnBurst() {   // golden motes spiralling out of the heart
  for (let i = 0; i < burstN; i++) {
    const a = Math.random() * Math.PI * 2, up = Math.random() * 1.4 - 0.2, sp = 1.2 + Math.random() * 2.2;
    burstPos.set([0, CENTRE_Y + Math.sin(performance.now() / 1000 * 0.7) * 0.08, 0], i * 3);
    burstVel[i].set(Math.cos(a) * sp, up * sp, Math.sin(a) * sp);
    burstAge[i] = Math.random() * 0.15;
  }
}
// a bolt of light that travels from the orb to the chosen pillar
const boltHead = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo.material.map, transparent: true, depthWrite: false,
  blending: THREE.AdditiveBlending, color: new THREE.Color(2.4, 1.9, 1.2), opacity: 0 }));
boltHead.scale.set(1.1, 1.1, 1);
scene.add(boltHead);
const trailN = 40, trailPos = new Float32Array(trailN * 3);
const trailGeo = new THREE.BufferGeometry();
trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
const trail = new THREE.Points(trailGeo, new THREE.PointsMaterial({ size: 0.09, transparent: true, depthWrite: false,
  blending: THREE.AdditiveBlending, color: new THREE.Color(2, 1.5, .9), opacity: 0 }));
trail.frustumCulled = false;
scene.add(trail);

// ------------------------------------------------------------ particles
const dot = canvasTex(64, 64, (g) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,240,210,1)"); gr.addColorStop(1, "rgba(255,240,210,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
});
function particles(n, place, size, color, additive) {
  const pos = new Float32Array(n * 3), speed = new Float32Array(n);
  for (let i = 0; i < n; i++) { pos.set(place(i), i * 3); speed[i] = 0.08 + Math.random() * 0.22; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ size, map: dot, transparent: true, depthWrite: false,
    opacity: 0.85, color, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending })));
  return { geo, speed, n };
}
const dust = particles(260, () => {
  const r = Math.sqrt(Math.random()) * 9.5, a = Math.random() * Math.PI * 2;
  return [Math.cos(a) * r, Math.random() * 9 - 0.6, Math.sin(a) * r];
}, 0.07, "#caa76c", false);
const emberHome = (i) => braziers[i % 4].pos;
const embers = particles(160, (i) => {
  const h = emberHome(i);
  return [h.x + (Math.random() - 0.5) * 0.3, 1.7 + Math.random() * 2, h.z + (Math.random() - 0.5) * 0.3];
}, 0.07, "#ffb066", true);

// ------------------------------------------------------------ interaction
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(-9, -9);
const navLinks = [...document.querySelectorAll("#pnav a")];
const callouts = [...document.querySelectorAll(".callout")];
const leaders = [...document.querySelectorAll("#leaders g")];
const callState = callouts.map(() => ({ side: 0, x: 0, y: 0, init: false, vis: 1 }));
let calloutsOn = true;
const caption = document.getElementById("pcap");
let hovered = null, flying = null, idleTimer, downAt = null;
function setHover(col) {   // one place that lights a pillar, its nav link and the caption
  if (col === hovered) return;
  hovered = col;
  canvas.classList.toggle("point", !!col);
  navLinks.forEach((a, k) => a.classList.toggle("on", !!col && col.userData.i === k));
  callouts.forEach((c, k) => c.classList.toggle("on", !!col && col.userData.i === k));
  leaders.forEach((g, k) => g.classList.toggle("on", !!col && col.userData.i === k));
  if (!document.body.classList.contains("oracle-on")) caption.textContent = col ? pillars[col.userData.i].blurb : "";
}
[...navLinks, ...callouts].forEach((a) => {
  const k = +a.dataset.i;
  a.addEventListener("mouseenter", () => setHover(columns[k]));
  a.addEventListener("mouseleave", () => setHover(null));
  a.addEventListener("click", (e) => { e.preventDefault(); enter(columns[k]); });
});
const CALL_W = Math.max(...callouts.map((c) => c.offsetWidth), 120) + 56;  // label + leader room
function placeCallouts(ex, top, bottom, dt, alpha, dtG = dt) {
  const cx = (ex.x0 + ex.x1) / 2;
  const items = columns.map((col, i) => {
    tmpV.set(0, H + 0.85, 0);
    col.localToWorld(tmpV);
    tmpV.project(camera);
    const ax = (tmpV.x * 0.5 + 0.5) * innerWidth, ay = (-tmpV.y * 0.5 + 0.5) * innerHeight;
    const st = callState[i];
    // pick a side, with hysteresis so labels don't flicker as the temple turns
    if (!st.init || Math.abs(ax - cx) > 40) {
      const side = ax < cx ? -1 : 1;
      if (st.init && side !== st.side) { st.side = side; st.jump = true; st.vis = 0; }   // fade, jump, fade in
      else st.side = side;
    }
    return { i, ax, ay, st };
  });
  for (const side of [-1, 1]) {   // stack labels on each side so they never touch
    const group = items.filter((it) => it.st.side === side).sort((a, b) => a.ay - b.ay);
    let prev = top + 10;
    for (const it of group) { it.ty = Math.max(it.ay, prev); prev = it.ty + 62; }
    const over = prev - 62 - (bottom - 40);
    if (over > 0) group.forEach((it) => (it.ty -= over));
  }
  const k = 1 - Math.exp(-dtG * 16);   // quick, frame-rate independent easing
  items.forEach(({ ax, st, ty }) => {
    const tx = st.side < 0 ? ex.x0 - 28 : ex.x1 + 28;   // just outside the temple's silhouette
    if (!st.init || st.jump) { st.x = tx; st.y = ty; st.init = true; st.jump = false; }   // never slide across the temple
    st.x += (tx - st.x) * k; st.y += (ty - st.y) * k;
    st.vis = Math.min(1, st.vis + dtG * 3);
  });
  for (const side of [-1, 1]) {   // labels on one side never touch, and never leave the clear band
    const g = items.filter((it) => it.st.side === side).sort((a, b) => a.st.y - b.st.y);
    const lo = top + 14, hi = bottom - 34, GAP = 58;
    for (let j = 0; j < g.length; j++) g[j].st.y = Math.max(g[j].st.y, j ? g[j - 1].st.y + GAP : lo);
    for (let j = g.length - 1; j >= 0; j--) g[j].st.y = Math.min(g[j].st.y, j < g.length - 1 ? g[j + 1].st.y - GAP : hi);
  }
  items.forEach(({ i, ax, ay, st }) => {
    const c = callouts[i];
    c.style.transform = `translate(${st.x}px, ${st.y}px) translate(${st.side < 0 ? "-100%" : "0"}, -50%)`;
    c.style.textAlign = st.side < 0 ? "right" : "left";
    c.style.opacity = alpha * st.vis;
    c.style.pointerEvents = alpha * st.vis > 0.5 ? "auto" : "none";
    const g = leaders[i], line = g.children[0], dot = g.children[1], ring = g.children[2];
    const lx = st.x + st.side * -10;   // line starts a little inside the label's edge gap
    const kx = st.side < 0 ? Math.min(lx + 26, ax) : Math.max(lx - 26, ax);
    line.setAttribute("d", `M${lx},${st.y} L${kx},${st.y} L${ax},${ay}`);
    dot.setAttribute("cx", ax); dot.setAttribute("cy", ay);
    ring.setAttribute("cx", ax); ring.setAttribute("cy", ay);
    g.style.opacity = alpha * st.vis;
  });
}
const pickables = [...columns.map((c) => c.userData.proxy), orbProxy];
const card = document.getElementById("oracle");

function pick(e) {
  const r = canvas.getBoundingClientRect();
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(pickables, false)[0];
  if (!hit) return null;
  return hit.object.userData.orb ? "orb" : hit.object.userData.col;
}
canvas.addEventListener("pointermove", (e) => {
  if (flying) return;
  const p = e.buttons ? null : pick(e);
  oracle.hovering = p === "orb";
  setHover(p === "orb" ? null : p);
  canvas.classList.toggle("point", !!p);
  if (oracle.hovering && !document.body.classList.contains("oracle-on")) caption.textContent = "The Oracle · touch for a wonder";
  else if (!p && !hovered) caption.textContent = "";
});
canvas.addEventListener("pointerleave", () => setHover(null));
canvas.addEventListener("pointerdown", (e) => { downAt = [e.clientX, e.clientY]; canvas.classList.add("drag"); });
addEventListener("pointerup", (e) => {
  canvas.classList.remove("drag");
  if (!downAt) return;
  const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
  downAt = null;
  if (moved > 6 || flying) return;
  const col = pick(e);
  if (col === "orb") consultOracle();
  else if (col) enter(col);
});
controls.addEventListener("start", () => { intro = false; controls.autoRotate = false; clearTimeout(idleTimer); });
let zoomingUntil = 0;   // the visitor is scrolling/pinching: don't fight their zoom
canvas.addEventListener("wheel", () => { zoomingUntil = performance.now() + 350; }, { passive: true });
controls.addEventListener("end", () => {
  noteZoom();   // pinch on a touch screen
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => (controls.autoRotate = !reduce), 5000);
});

function enter(col) {
  const p = pillars[col.userData.i];
  const wp = new THREE.Vector3();
  col.getWorldPosition(wp);
  const out = wp.clone().setY(0).normalize();
  flying = {
    t0: performance.now(), dur: reduce ? 1 : 1100,
    fromPos: camera.position.clone(), fromTarget: controls.target.clone(),
    toPos: wp.clone().add(out.multiplyScalar(4.4)).setY(H * 0.75),
    toTarget: wp.clone().setY(H * 0.7),
    href: "/pillar/" + p.slug,
  };
  controls.enabled = false;
  controls.autoRotate = false;
  setHover(col);
  document.body.style.transition = "opacity .5s .7s";
  document.body.style.opacity = 0;
}

function consultOracle(kind) {
  if (oracle.busy) return;
  oracle.busy = true;
  oracle.spin = 9; oracle.flare = 1;
  spawnBurst();
  kind = kind || oracle.nextKind;
  oracle.nextKind = kind === "day" ? "wonder" : "day";   // alternate: on this day, then a wonder
  if (oracle.ctrl) oracle.ctrl.abort();
  oracle.ctrl = new AbortController();
  const timer = setTimeout(() => oracle.ctrl.abort(), 5000);
  const started = performance.now();
  fetch("/api/oracle?kind=" + kind, { signal: oracle.ctrl.signal })
    .then((r) => r.json())
    .catch(() => ({ kind: "none", kicker: "The Oracle is quiet", text: "Try again in a moment." }))
    .then((d) => {
      clearTimeout(timer);
      // let the orb wind up for a beat before it answers
      setTimeout(() => {
        if (d.pillar != null && columns[d.pillar]) {
          const from = new THREE.Vector3(0, CENTRE_Y, 0), to = new THREE.Vector3(0, H + 0.85, 0);
          columns[d.pillar].localToWorld(to);
          const mid = from.clone().lerp(to, 0.5); mid.y += 2.6;
          oracle.bolt = { curve: new THREE.QuadraticBezierCurve3(from, mid, to), t0: performance.now(), col: columns[d.pillar], d };
        } else {
          showCard(d);
        }
      }, Math.max(0, 550 - (performance.now() - started)));
    });
}
function showCard(d) {
  const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  card.querySelector(".year").textContent = d.year || "";
  card.querySelector(".kick").textContent = d.kicker || "";
  card.querySelector(".body").innerHTML = d.title ? `<b>${esc(d.title)}</b>. ${esc(d.text)}` : esc(d.text);
  const read = card.querySelector(".read");
  read.style.display = d.path ? "" : "none";
  read.href = d.path ? "/wiki/" + encodeURIComponent(d.path) : "#";
  card.querySelector(".again").textContent = oracle.nextKind === "day" ? "On this day" : "Another wonder";
  document.body.classList.add("oracle-on");
  fitCamera(true);
  oracle.busy = false;
}
card.querySelector(".again").addEventListener("click", () => consultOracle());
const oracleParam = new URLSearchParams(location.search).get("oracle");   // ?oracle=day|wonder: demo/preview
if (oracleParam) setTimeout(() => consultOracle(oracleParam), 4200);
function closeCard() {
  if (!document.body.classList.contains("oracle-on")) return;
  document.body.classList.remove("oracle-on");
  fitCamera(true);
}
card.querySelector(".x").addEventListener("click", closeCard);
addEventListener("keydown", (e) => { if (e.key === "Escape") closeCard(); });

// ------------------------------------------------------------ loop
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  composer.setPixelRatio(DPR);
  composer.setSize(w, h);
  bloom.resolution.set(w / 2, h / 2);
  camera.aspect = w / h;
  camera.fov = w / h < 1 ? 50 : 30;
  camera.updateProjectionMatrix();
  fitCamera();
}

// Points that bound the temple from every side (the visitor can orbit, so all azimuths).
const hull = [];
for (let k = 0; k < 32; k++) {
  const a = (k / 32) * Math.PI * 2;
  hull.push(new THREE.Vector3(Math.cos(a) * 8.9, -0.96, Math.sin(a) * 8.9));       // bottom step
  hull.push(new THREE.Vector3(Math.cos(a) * 8.9, 0, Math.sin(a) * 8.9));
  hull.push(new THREE.Vector3(Math.cos(a) * (RING + 1.05), H + 1.5, Math.sin(a) * (RING + 1.05)));  // emblem tops
  hull.push(new THREE.Vector3(Math.cos(a) * (RING - 1.05), H + 1.5, Math.sin(a) * (RING - 1.05)));
}
const masthead = document.querySelector(".masthead"), pnav = document.getElementById("pnav");
function band(withCard = false) {
  const top = masthead.getBoundingClientRect().bottom - parseFloat(masthead.style.transform.replace(/[^0-9.-]/g, "") || 0) + 18;
  const cardUp = withCard && document.body.classList.contains("oracle-on");
  const bottom = (cardUp ? card.offsetTop : pnav.offsetTop) - 18;   // make room for the Oracle's card
  return [top, bottom];
}
function extents() {   // on-screen box of the temple from the current camera
  camera.updateMatrixWorld();
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const p of hull) {
    tmpV.copy(p).project(camera);
    const x = (tmpV.x * 0.5 + 0.5) * innerWidth, y = (-tmpV.y * 0.5 + 0.5) * innerHeight;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { x0, x1, y0, y1 };
}
let viewDir = HOME.clone().sub(TARGET).normalize();
let fitDist = HOME.distanceTo(TARGET);
const view = { off: 0, offTo: 0 };
let zoomFactor = 1;      // 1 = framed to fit; above 1 = the visitor zoomed out (up to 1.6)
let lastFitPolar = -1;
let floorDist = 0;       // the closest the camera may come: glides toward the fit so nothing ever jumps
function noteZoom() {    // remember how far out the visitor chose, relative to the fit (never closer than it)
  zoomFactor = Math.min(1.6, Math.max(1, camera.position.distanceTo(TARGET) / fitDist));
  if (zoomFactor < 1.04) zoomFactor = 1;
}
function fitCamera(animate = false) {
  // fit for the angle the visitor is looking from (looking down needs more room than looking across)
  if (!intro && camera.position.distanceTo(TARGET) > 0.1) viewDir = camera.position.clone().sub(TARGET).normalize();
  calloutsOn = innerWidth >= 860;
  document.body.classList.toggle("callouts", calloutsOn);
  const [top, bottom] = band(true), want = Math.max(80, bottom - top);
  const W = innerWidth - 40 - (calloutsOn ? 2 * CALL_W : 0);
  const keep = camera.position.clone(), keepQ = camera.quaternion.clone();
  camera.clearViewOffset();
  let lo = 8, hi = 160;
  for (let it = 0; it < 30; it++) {   // smallest distance where the whole temple fits the band
    const d = (lo + hi) / 2;
    camera.position.copy(TARGET).addScaledVector(viewDir, d);
    camera.lookAt(TARGET);
    const e = extents();
    (e.y1 - e.y0 <= want && e.x1 - e.x0 <= W) ? (hi = d) : (lo = d);
  }
  fitDist = hi;
  camera.position.copy(TARGET).addScaledVector(viewDir, fitDist);
  camera.lookAt(TARGET);
  const e = extents();
  // slide the picture so the temple's middle sits in the middle of the band
  view.offTo = (e.y0 + e.y1) / 2 - (top + bottom) / 2;
  if (!animate) view.off = view.offTo;
  camera.setViewOffset(innerWidth, innerHeight, 0, view.off, innerWidth, innerHeight);
  camera.position.copy(keep);
  camera.quaternion.copy(keepQ);
  camera.updateMatrixWorld();
  if (intro || !lastFitPolarSet()) HOME.copy(TARGET).addScaledVector(viewDir, fitDist);
  // The fit is the closest view where the temple, the title and all four names share the screen
  // without touching, so zooming goes from there outward and the words never have to hide.
  if (!animate || !floorDist) floorDist = fitDist;
  controls.maxDistance = fitDist * 1.6;
}
function lastFitPolarSet() { return lastFitPolar >= 0; }
addEventListener("resize", resize);

const ease = (x) => 1 - Math.pow(1 - x, 3);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const clock = new THREE.Clock();
const start = performance.now();
const tmpV = new THREE.Vector3();
let intro = !reduce && !camParam;   // declared before the first fit, which reads it
resize();
const introFrom = camPos || TARGET.clone().addScaledVector(viewDir, fitDist * (reduce ? 1 : 1.45));
camera.position.copy(introFrom);
let wordsVisible = 1;
const curtainStart = performance.now();
function frame() {
  const rawDt = clock.getDelta(), dt = Math.min(rawDt, 0.05), dtG = Math.min(rawDt, 0.25), t = clock.elapsedTime;
  const since = (performance.now() - start) / 1000;

  columns.forEach((col, i) => {
    const u = col.userData;
    const rise = reduce ? 1 : ease(clamp01((since - 0.15 - i * 0.18) / 1.6));
    u.lift += ((hovered === col ? 1 : 0) - u.lift) * Math.min(1, dt * 7);
    const bob = reduce ? 0 : Math.sin(t * 0.9 + i * 1.7) * 0.07;
    col.position.y = (rise - 1) * (H + 3) + bob + u.lift * 0.35;
    u.mat.emissive.copy(u.tint).multiplyScalar(u.lift * 0.2);
    u.shaftMat.emissive.copy(u.mat.emissive);
    u.accent.emissive.copy(u.tint).multiplyScalar(0.15 + u.lift * 0.5);
    u.band.material.opacity = 0.3 + u.lift * 0.7;
    if (!reduce) {
      u.emblem.rotation.y += dt * (0.5 + u.lift * 2.2);
      u.emblem.position.y = H + 0.85 + Math.sin(t * 1.3 + i) * 0.06;
      u.anim.forEach((f) => f(t));
    }
  });

  oracle.hover += ((oracle.hovering ? 1 : 0) - oracle.hover) * Math.min(1, dt * 6);
  oracle.spin *= Math.exp(-dt * 1.6);
  oracle.flare *= Math.exp(-dt * 2.2);
  const boost = 1 + oracle.spin + oracle.hover * 1.5;
  heart.material.emissiveIntensity = 4 + oracle.hover * 2 + oracle.flare * 14 + Math.sin(t * 2.2) * 0.6;
  halo.scale.setScalar(2.4 + oracle.hover * 0.5 + oracle.flare * 2.2 + Math.sin(t * 2.2) * 0.12);
  glow.distance = 10 + oracle.flare * 8;
  if (!reduce) {
    centre.position.y = CENTRE_Y + Math.sin(t * 0.7) * 0.08;
    rings[0].rotation.z += dt * 0.22 * boost;
    rings[1].rotation.x += dt * 0.15 * boost;
    rings[2].rotation.y += dt * 0.28 * boost;
    ecliptic.rotation.z += dt * 0.08 * boost;
    halo.material.opacity = 0.8 + Math.sin(t * 1.3) * 0.15;
    beam.material.opacity = 0.5 + Math.sin(t * 1.1) * 0.12;
    pool.material.emissiveIntensity = 0.5 + Math.sin(t * 1.1) * 0.12;
    braziers.forEach((b) => {
      const f = 1 + Math.sin(t * 13 + b.seed) * 0.08 + Math.sin(t * 7.3 + b.seed * 2) * 0.06;
      b.flames[0].scale.set(0.5 * f, 0.85 * (2 - f), 1);
      b.flames[1].scale.set(0.35 * (2 - f), 0.6 * f, 1);
      b.light.intensity = 3.2 * f;
    });
    const dp = dust.geo.attributes.position;
    for (let i = 0; i < dust.n; i++) {
      let y = dp.getY(i) + dust.speed[i] * dt;
      if (y > 8.5) y = -0.6;
      dp.setY(i, y);
      dp.setX(i, dp.getX(i) + Math.sin(t * 0.5 + i) * 0.002);
    }
    dp.needsUpdate = true;
    const ep = embers.geo.attributes.position;
    for (let i = 0; i < embers.n; i++) {
      let y = ep.getY(i) + embers.speed[i] * dt * 3;
      if (y > 4.2) {
        const h = emberHome(i);
        y = 1.75;
        ep.setX(i, h.x + (Math.random() - 0.5) * 0.25);
        ep.setZ(i, h.z + (Math.random() - 0.5) * 0.25);
      }
      ep.setY(i, y);
      ep.setX(i, ep.getX(i) + Math.sin(t * 2 + i) * 0.003);
    }
    ep.needsUpdate = true;
  }
  const ex = extents(), [bTop, bBottom] = band();
  // The camera never comes closer than the fit, at any angle or zoom, so the words always stay.
  const clear = !flying;
  wordsVisible += ((clear ? 1 : 0) - wordsVisible) * Math.min(1, dt * 6);
  fades.forEach((el, k) => {
    const f = ease(clamp01((since - 1.0 - k * 0.35) / 1.4));
    const w = el.classList.contains("hud") ? 1 : wordsVisible;   // the search box always stays
    el.style.opacity = (el === hint ? f * clamp01((9 - since) / 1.5) : f) * w;
    el.style.transform = `translateY(${(1 - f) * 12}px)`;
    el.style.pointerEvents = w < 0.3 ? "none" : "";
  });
  if (calloutsOn) {
    placeCallouts(ex, bTop, bBottom, dt, wordsVisible * ease(clamp01((since - 2.2) / 1.2)) * (flying ? 0 : 1), dtG);
  } else {
    callouts.forEach((c) => (c.style.opacity = 0)); leaders.forEach((g) => (g.style.opacity = 0));
  }
  // golden motes from the orb
  let alive = 0;
  for (let i = 0; i < burstN; i++) {
    if (burstAge[i] > 2) continue;
    burstAge[i] += dt; alive++;
    burstVel[i].multiplyScalar(Math.exp(-dt * 1.5));
    burstVel[i].y += dt * 0.6;
    burstPos[i * 3] += burstVel[i].x * dt; burstPos[i * 3 + 1] += burstVel[i].y * dt; burstPos[i * 3 + 2] += burstVel[i].z * dt;
  }
  burstGeo.attributes.position.needsUpdate = true;
  burstMat.opacity = alive ? Math.max(0, 1 - Math.min(...[...burstAge].filter((a) => a <= 2)) / 2) : 0;
  // the bolt to the chosen pillar
  if (oracle.bolt) {
    const b = oracle.bolt, k = clamp01((performance.now() - b.t0) / 900), e2 = k * k * (3 - 2 * k);
    b.curve.getPoint(e2, boltHead.position);
    boltHead.material.opacity = k < 1 ? 1 : 0;
    for (let j = 0; j < trailN; j++) {
      b.curve.getPoint(Math.max(0, e2 - j * 0.012), tmpV);
      trailPos.set([tmpV.x, tmpV.y, tmpV.z], j * 3);
    }
    trailGeo.attributes.position.needsUpdate = true;
    trail.material.opacity = k < 1 ? 0.9 : Math.max(0, trail.material.opacity - dt * 2);
    if (k >= 1 && !b.landed) {
      b.landed = true;
      b.col.userData.flash = 1;
      setHover(b.col);
      setTimeout(() => { if (hovered === b.col) setHover(null); }, 1400);
      showCard(b.d);
    }
    if (k >= 1 && trail.material.opacity <= 0) oracle.bolt = null;
  }
  columns.forEach((c) => {
    if (c.userData.flash) {
      c.userData.flash *= Math.exp(-dt * 2.4);
      c.userData.accent.emissive.copy(c.userData.tint).multiplyScalar(0.15 + c.userData.lift * 0.5 + c.userData.flash * 3);
      if (c.userData.flash < 0.01) c.userData.flash = 0;
    }
  });
  if (curtain) {   // lift the opening curtain once the temple is drawn
    const c = 1 - ease(clamp01((since - 0.35) / 1.3));
    curtain.style.opacity = c;
    if (c <= 0) curtain.remove();
  }
  glow.intensity = 9 + Math.sin(t * 1.3) * 2;
  finish.uniforms.t.value = t % 100;

  // glide the framing when the Oracle's card comes and goes
  if (Math.abs(view.off - view.offTo) > 0.3) {
    view.off += (view.offTo - view.off) * (1 - Math.exp(-dtG * 6));   // time-based: smooth even if frames drop
    camera.setViewOffset(innerWidth, innerHeight, 0, view.off, innerWidth, innerHeight);
  }
  floorDist += (fitDist - floorDist) * (1 - Math.exp(-dtG * 6));
  controls.minDistance = intro ? 0 : floorDist;
  if (!intro && !flying) {
    const polar = controls.getPolarAngle();
    if (Math.abs(polar - lastFitPolar) > 0.008) {   // the visitor tilted: re-fit for the new angle
      const first = lastFitPolar < 0;
      lastFitPolar = polar;
      fitCamera(!first);
      if (first) {   // on load, start exactly framed rather than gliding into place
        tmpV.copy(camera.position).sub(TARGET).setLength(fitDist * zoomFactor);
        camera.position.copy(TARGET).add(tmpV);
      }
    }
    if (performance.now() > zoomingUntil) {
      const d = camera.position.distanceTo(TARGET), want = fitDist * zoomFactor;
      if (Math.abs(d - want) > 0.02) {
        tmpV.copy(camera.position).sub(TARGET).setLength(d + (want - d) * (1 - Math.exp(-dtG * 6)));
        camera.position.copy(TARGET).add(tmpV);
      }
    }
  }
  // cinematic arrival: glide in from afar unless the visitor takes over
  if (intro && !flying) {
    const k = ease(clamp01((since - 0.2) / 3.2));
    camera.position.lerpVectors(introFrom, HOME, k);
    if (k >= 1) { intro = false; controls.autoRotate = !reduce; }
  }

  if (flying) {
    const k = ease(Math.min(1, (performance.now() - flying.t0) / flying.dur));
    camera.position.lerpVectors(flying.fromPos, flying.toPos, k);
    controls.target.lerpVectors(flying.fromTarget, flying.toTarget, k);
    camera.lookAt(controls.target);
    if (k >= 1 && !flying.gone) { flying.gone = true; location.href = flying.href; }
  } else {
    controls.update();
    if (!intro && performance.now() < zoomingUntil + 50) noteZoom();   // scroll / trackpad zoom
  }
  composer.render();
  if (DEBUG) document.title = `frames=${(window.__f = (window.__f || 0) + 1)} d=${camera.position.distanceTo(TARGET).toFixed(2)} fit=${fitDist.toFixed(2)} z=${zoomFactor.toFixed(2)} polar=${controls.getPolarAngle().toFixed(3)} last=${lastFitPolar.toFixed(3)} intro=${intro} off=${view.off.toFixed(0)}/${view.offTo.toFixed(0)}`;
  requestAnimationFrame(frame);
}
document.body.classList.add("ready");   // lifts the opening curtain
frame();

// Coming back with the Back button: restore the page instead of a faded-out one.
addEventListener("pageshow", (e) => { if (e.persisted) location.reload(); });
