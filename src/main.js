// Entry point: canvas setup, UI buttons, animation loop. See CLAUDE.md.
import { camera, getCameraPosition, computeViewBasis, makeProjector } from './core/camera.js';
import { debug, focus, strokes, skinFill, lighting, DESIGN_WIDTH, DESIGN_HEIGHT } from './config.js';
import { buildBasicScene, buildFullScene, buildShellScene, nodes, meshes } from './scene.js';
import { render } from './meshes/render.js';
import { renderShells } from './shells/shellRender.js';
import { shells } from './shells/shell.js';
import { grass, silhouette, groundShade, borderBands, meadowSun, editGround, groundEdits, buildMeadowScene, buildModelScene, buildPatchScene, buildPairsScene, buildSheetsScene, buildWorldScene, renderIllusion, buildIllusionFrame, drawIllusionOverlay, walkGround } from './illusion/illusionRender.js';
import { bestBackend } from './gpu/backend.js';
import { wind } from './illusion/wind.js';
import { enableFly, updateFly, flyStatus, fly, walk } from './core/flyCamera.js';
import { light, setSun } from './illusion/light.js';
import { RIG, precomputeRig } from './model/rig.js';

const canvas = document.getElementById('game');
// THE LOADING SCREEN (index.html #loading, 2026-12-02): everything that can be done before the first frame is done behind it, each
// step named: the renderer, the scene, the precomputations (rig.js precomputeRig), then WARM-UP FRAMES (`warmUp`, below): a few
// frames drawn from varied views and waited for, so the shaders / pipelines are compiled and the hot code optimized before the
// first visible frame (measured: WebGPU's first frame took 0.6 s to compile its pipelines, WebGL2's 80 ms; the JS took about 5
// frames to reach its speed).
const loadingStep = document.getElementById('loadingStep');
async function loadStep(text) {   // (shows the step and lets the page paint it)
  if (loadingStep) loadingStep.textContent = text;
  await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
}
await loadStep('Starting the renderer');
// BACKENDS (illusion scenes, src/gpu/backend.js): WebGL2 or WebGPU, the best the browser runs unless ?backend= names one (Canvas 2D
// is no longer an option: only a browser with neither still falls back to it, unmaintained). A GPU backend draws on its own canvas
// under #game, which then only holds the overlay (Debug view, the ground edit's aim) on a transparent background.
const params = new URLSearchParams(location.search);
const illusionAtLoad = !['shells', 'basic', 'full'].includes(params.get('scene'));
const wantedBackend = params.get('backend');
let gpu = null, gpuCanvas = null;
if (illusionAtLoad) {
  gpuCanvas = document.createElement('canvas');
  gpuCanvas.style.cssText = 'position:fixed; left:0; top:0; z-index:0; display:block;';
  canvas.before(gpuCanvas);
  canvas.style.position = 'relative'; canvas.style.zIndex = '1';
  gpu = await bestBackend(gpuCanvas, wantedBackend);
  if (!gpu || gpu.name === 'canvas') { gpuCanvas.remove(); gpuCanvas = null; gpu = null; }
}
// The GPU backends shade the ground per pixel (illusionRender.js `groundShade`): the meadow is then built without shade parts
groundShade.pixel = !!gpu;
// The illusion scenes paint their whole background every frame, so on its own their canvas is opaque (alpha: false): the browser
// then composites it without blending it over the page. Over a GPU canvas it is a transparent overlay.
// THE FRAME WORKER (2026-12-10, illusion/frameWorker.js), OPT-IN (?worker=1): the model scene's frames built and planned in a
// worker, this thread only drawing them; the overlay (#game) is then the worker's (an OffscreenCanvas). OFF by default (the user:
// no input delay, it is for a game): measured while flying, input read -> frame drawn took 10.6 - 14.7 ms (p95 14 - 31) with the
// worker against 8.2 - 8.4 (p95 11 - 12) here: the messages and thread hand-offs cost more than the build it moves, and at the
// 30 fps cap this thread has time to spare. For when game logic crowds this thread.
const worker = params.get('scene') === 'model' && gpu && params.get('worker') === '1' && canvas.transferControlToOffscreen
  ? new Worker(new URL('./illusion/frameWorker.js', import.meta.url), { type: 'module' }) : null;
if (worker) { const off = canvas.transferControlToOffscreen(); worker.postMessage({ type: 'init', overlay: off, pixel: true }, [off]); }
const ctx = worker ? null : canvas.getContext('2d', illusionAtLoad && !gpu ? { alpha: false } : undefined);

// Canvas pixels per CSS pixel. The illusion world's Quality (panel) sets it, 100% unless chosen: the resolution is never lowered
// on its own (no automatic quality: what to lower when frames are slow is decided elsewhere, never the pixel count).
let renderScale = 1;
function resizeCanvas() {
  const w = Math.max(1, Math.round(window.innerWidth * renderScale)), h = Math.max(1, Math.round(window.innerHeight * renderScale));
  if (!worker) { canvas.width = w; canvas.height = h; }   // (the worker's overlay: sized there)
  canvas.style.width = window.innerWidth + 'px';
  canvas.style.height = window.innerHeight + 'px';
  canvas.style.display = 'block';
  if (gpuCanvas) {
    gpuCanvas.width = w; gpuCanvas.height = h;
    gpuCanvas.style.width = canvas.style.width; gpuCanvas.style.height = canvas.style.height;
  }
}
resizeCanvas();
// Resizing clears the canvas; redraw so a paused view doesn't stay blank.
window.addEventListener('resize', () => { resizeCanvas(); drawFrame(); });

// The default is the illusion meadow (meadow.js); ?scene=model the model scene (src/model/), ?scene=world the stress world, ?scene=sheets one of each sheet, ?scene=pairs the illusion's first three pairs, ?scene=shells the
// shells, ?scene=basic the small skew scene, ?scene=full the squashed-nodes demo.
const sceneName = new URLSearchParams(location.search).get('scene');
const illusionScene = !['shells', 'basic', 'full'].includes(sceneName);
const shellScene = sceneName === 'shells';
const worldScene = sceneName === 'world';
const modelScene = sceneName === 'model';   // ?scene=model: model creation (src/model/), so far a rig's skeleton
const meadowScene = illusionScene && !['world', 'sheets', 'pairs', 'patch', 'model'].includes(sceneName);
const animScene = worldScene || meadowScene;   // scenes with movers (animated every frame)
// The world's size, set by the panel's sliders (illusion world only).
const worldOpts = { count: 3000, curved: 100, movers: 200, walls: 48, sheets: 600 };
if (modelScene) { await loadStep('Precomputing the rig'); precomputeRig(); }
await loadStep('Building the scene');
if (illusionScene) {
  camera.height = 120;
  if (worldScene) buildWorldScene(worldOpts);
  else if (sceneName === 'sheets') buildSheetsScene();
  else if (sceneName === 'patch') buildPatchScene();
  else if (modelScene) {   // the rig (300 units tall) at the origin, seen from its front, the eye at its chest's height
    buildModel({ height: 300 });
    camera.target = { x: 0, y: 165, z: 0 }; camera.orbitAngle = 0; camera.height = 0;
    camera.zoom = 1;   // (no magnification: the eye starts closer instead, below, so the fly speed suits the model at once)
  }
  else if (sceneName === 'pairs') { buildPairsScene(); strokes.on = true; }   // the pairs scene is about its borders
  else {   // the meadow: the eye 60 units over the ground, looking across it
    let saved = null;   // the ground's edits from an earlier visit (grid.js), replayed
    try { saved = JSON.parse(localStorage.getItem('gatomica.groundEdits') || 'null'); } catch (e) { saved = null; }
    const groundAt = buildMeadowScene({ edits: Array.isArray(saved) ? saved : null });
    camera.target = { x: 500, y: groundAt(500, 0) + 20, z: 0 };
    camera.height = groundAt(500 + camera.orbitRadius * Math.cos(camera.orbitAngle), camera.orbitRadius * Math.sin(camera.orbitAngle)) + 60 - camera.target.y;
  }
}
const paneId = shellScene ? buildShellScene() : null;
if (!shellScene && !illusionScene) (sceneName === 'full' ? buildFullScene : buildBasicScene)();
if (shellScene) { camera.height = 180; camera.zoom = 2.6; }   // look down on the hand, magnified (the hand is ~230 units tall)

// Focus view: one mesh of 3+ nodes (and the meshes sharing a node with it), the camera on its bounding sphere, magnified until all of
// it fits (config.js focus). A point at distance d from the view axis is drawn at zoom * orbitRadius / depth px per unit, and the
// nearest point of the sphere is orbitRadius - R from the camera.
const home = { target: { ...camera.target }, zoom: camera.zoom };
// The shells scene: every joint (the balls and the limbs' tips).
function shellFocusFrame() {
  const members = Object.values(shells).filter(s => s.group != null);
  if (!members.length) return null;
  // The joints' balls and the limbs' tips (a rig's bones end in its balls); `pad`: the thickest member.
  const pts = [], pad = Math.max(...members.map(s => s.radius));
  members.forEach(s => {
    if (s.rig && s.rig.ends) return;
    if (s.id === s.group || (s.rig && s.rig.ball)) { pts.push(s.center); return; }
    const a = Math.hypot(s.axis.x, s.axis.y, s.axis.z), h = s.radius * s.roundness;
    pts.push({ x: s.center.x + s.axis.x / a * h, y: s.center.y + s.axis.y / a * h, z: s.center.z + s.axis.z / a * h });
  });
  const target = { x: 0, y: 0, z: 0 };
  pts.forEach(p => { target.x += p.x / pts.length; target.y += p.y / pts.length; target.z += p.z / pts.length; });
  // One zoom that stays: the largest at which the arm's outline (the key points and the ball's radius, projected) fits `focus.shellFill`
  // of the half-height from every orbit angle. A point's offset from the view center and its scale both grow with the zoom, so each
  // angle's fit is a ratio of the numbers at the current zoom.
  const saved = { target: camera.target, angle: camera.orbitAngle, zoom: camera.zoom };
  camera.target = target; camera.zoom = 1;
  let ext = 0;
  for (let k = 0; k < 72; k++) {
    camera.orbitAngle = k * Math.PI * 2 / 72;
    const camPos = getCameraPosition(), { projectPoint } = makeProjector(camPos, computeViewBasis(camPos, target));
    for (const p of pts) {
      const q = projectPoint(p);
      ext = Math.max(ext, Math.hypot(q.x - DESIGN_WIDTH / 2, q.y - DESIGN_HEIGHT / 2) + pad * q.scale);
    }
  }
  camera.target = saved.target; camera.orbitAngle = saved.angle; camera.zoom = saved.zoom;
  return { target, zoom: ext > 1e-6 ? Math.min(Math.max(focus.shellFill * Math.min(DESIGN_WIDTH, DESIGN_HEIGHT) / 2 / ext, home.zoom), 12) : home.zoom };
}
function focusFrame() {
  if (illusionScene) return null;
  if (shellScene) return shellFocusFrame();
  const mesh = focus.meshId !== null ? meshes[focus.meshId] : Object.values(meshes).find(m => m.nodeIds.length > 2);
  if (!mesh) return null;
  const ns = mesh.nodeIds.map(id => nodes[id]), n = ns.length;
  const target = { x: 0, y: 0, z: 0 };
  ns.forEach(nd => { target.x += nd.center.x / n; target.y += nd.center.y / n; target.z += nd.center.z / n; });
  const R = Math.max(...ns.map(nd => Math.hypot(nd.center.x - target.x, nd.center.y - target.y, nd.center.z - target.z) + nd.radius));
  const near = camera.orbitRadius - R, half = Math.min(DESIGN_WIDTH, DESIGN_HEIGHT) / 2;
  const zoom = near > 0 ? focus.fill * half * near / (R * camera.orbitRadius) : home.zoom;
  const shares = (m) => m.nodeIds.some(id => mesh.nodeIds.includes(id));
  focus.meshIds = Object.values(meshes).filter(shares).map(m => m.id);
  return { target, zoom };
}
function applyFocus() {
  const f = focus.on ? focusFrame() : null;
  camera.target = f ? f.target : { ...home.target };
  camera.zoom = f ? f.zoom : home.zoom;
}
applyFocus();

let paused = false;
// Black background makes light seam gaps easier to spot, white makes dark ones.
let darkMode = false;

// The illusion scene flies (flyCamera.js) instead of orbiting.
if (illusionScene) enableFly(canvas, () => { pendingDraw = true; });
if (worldScene) fly.speed = 600;
if (modelScene) {
  fly.speed = 90;   // (slow: the model is close; Q still runs 6x)
  // the eye 700 / 1.7 units in front of the model (zoom 1 there frames it as zoom 1.7 did from the orbit's 700), same direction
  const p = camera.position, t = camera.target, k = 1 / 1.7;
  camera.position = { x: t.x + (p.x - t.x) * k, y: t.y + (p.y - t.y) * k, z: t.z + (p.z - t.z) * k };
}
if (meadowScene) { fly.ground = walkGround; walk.on = true; }   // starts walking, in third person (Enter: fly)
let pendingDraw = true;

let worldTime = 0, lastStats = null;
// (the frame worker's requests: one at a time; asked while one is out, the next goes when it comes back (with the state then).
// A frame is drawn when it arrives; `frameDone` waits for the next one drawn)
let wBusy = false, wPending = false, wId = 0, wWaiters = [];
const frameDone = () => new Promise((ok) => wWaiters.push(ok));
function requestFrame() {
  if (wBusy) { wPending = true; return; }
  wBusy = true;
  const state = { camera: { ...camera }, debug: { ...debug }, strokes: { ...strokes }, skinFill: { ...skinFill }, lighting: { ...lighting }, focus: { ...focus }, light: { ...light }, borderBands: { ...borderBands } };
  worker.postMessage({ type: 'frame', id: ++wId, w: gpuCanvas.width, h: gpuCanvas.height, opts: { darkMode, time: worldTime }, state });
}
if (worker) worker.onmessage = (e) => {
  const m = e.data;
  wBusy = false;
  if (m.type === 'error') console.error('frame worker:', m.message);
  else if (m.type === 'frame') {
    const t0 = performance.now();
    lastStats = gpu.render(m.F, { darkMode });
    gpuCanvas.style.visibility = 'visible';
    tracker.work.push(performance.now() - t0);
    if (tracker.work.length > 30) tracker.work.shift();
    trackFrame(performance.now());
  }
  if (wPending) { wPending = false; requestFrame(); }
  const ws = wWaiters; wWaiters = []; for (const f of ws) f();
};
function buildModel(opts) { if (worker) worker.postMessage({ type: 'model', opts }); else buildModelScene(opts); }
function drawFrame() {
  if (worker) { requestFrame(); return; }
  const t0 = performance.now();
  if (illusionScene && gpu && !strokes.on) {
    const F = buildIllusionFrame(canvas, { darkMode, time: worldTime });
    lastStats = gpu.render(F, { darkMode });
    drawIllusionOverlay(ctx, canvas, F);
    gpuCanvas.style.visibility = 'visible';
  } else if (illusionScene) {
    lastStats = renderIllusion(ctx, canvas, { darkMode, time: worldTime });
    if (gpuCanvas) gpuCanvas.style.visibility = 'hidden';
  }
  else (shellScene ? renderShells : render)(ctx, canvas, { darkMode });
  tracker.work.push(performance.now() - t0);
  if (tracker.work.length > 30) tracker.work.shift();
}

// FRAME TRACKER (top right) and FPS CAP. Capped at CAP_FPS (the target: every other refresh of a 60 Hz screen), the button
// uncaps it (one frame per screen refresh). The scheduler keeps the average at the cap on any refresh rate: a frame is drawn
// when the time since the last one's due time has come (less a 3 ms margin for the refresh's jitter), and the next is due one
// interval after that one (or after now, once behind). Shown, over the last second: the mean time between drawn frames and its
// fps, the slowest frame (spikes), and the JS of drawing a frame (build + canvas calls; the browser rasterizes outside it).
const CAP_FPS = 30;
const tracker = { capped: true, nextDue: 0, frames: [], work: [] };   // frames: [timestamp, interval]; work: the last 30 frames' JS
function frameDue(ts) {
  if (!tracker.capped) return true;
  const iv = 1000 / CAP_FPS;
  if (ts < tracker.nextDue - 3) return false;
  tracker.nextDue = ts - tracker.nextDue > iv ? ts + iv : tracker.nextDue + iv;
  return true;
}
let lastDrawnTs = 0;
function trackFrame(ts) {
  if (lastDrawnTs && ts - lastDrawnTs < 250) tracker.frames.push([ts, ts - lastDrawnTs]);   // (a gap after idling is not a frame time)
  lastDrawnTs = ts;
}
{
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed; top:16px; right:16px; z-index:11; font:12px monospace; color:#fff; background:rgba(51,51,51,0.85);' +
    'padding:6px 10px; border-radius:6px; display:flex; align-items:center; gap:10px; white-space:pre; line-height:1.4;';
  const text = document.createElement('div');
  const btn = document.createElement('button');
  btn.style.cssText = 'color:#fff; border:none; border-radius:4px; padding:4px 8px; cursor:pointer; font:12px sans-serif;';
  const label = () => { btn.textContent = tracker.capped ? `Cap ${CAP_FPS}: on` : 'Uncapped'; btn.style.background = tracker.capped ? '#1b5e20' : '#8e2424'; };
  label();
  btn.addEventListener('click', () => { tracker.capped = !tracker.capped; tracker.nextDue = 0; frameTimes.length = 0; label(); btn.blur(); });
  // the backend (illusion scenes): switching reloads the page with ?backend= (a canvas holds one kind of context)
  if (illusionScene) {
    const sel = document.createElement('select');
    sel.style.cssText = 'font:12px sans-serif; background:#222; color:#fff; border:1px solid #555; border-radius:4px; padding:2px;';
    const current = gpu && !strokes.on ? gpu.name : 'canvas';
    for (const [v, t] of [['webgl2', 'WebGL2'], ['webgpu', 'WebGPU']]) {
      const op = document.createElement('option'); op.value = v; op.textContent = t; op.selected = v === current; sel.append(op);
    }
    sel.addEventListener('change', () => { const q = new URLSearchParams(location.search); q.set('backend', sel.value); location.search = q.toString(); });
    box.append(text, sel, btn);
  } else box.append(text, btn);
  document.body.append(box);
  setInterval(() => {   // 4 times a second (each rewrite is a page layout)
    const now = performance.now();
    while (tracker.frames.length && now - tracker.frames[0][0] > 1000) tracker.frames.shift();
    const w = tracker.work, f = tracker.frames;
    if (!f.length) { text.textContent = 'idle (nothing moving)'; return; }
    const avg = f.reduce((a, x) => a + x[1], 0) / f.length, worst = Math.max(...f.map((x) => x[1]));
    const js = w.length ? w.reduce((a, b) => a + b, 0) / w.length : 0;
    const be = illusionScene ? (gpu && !strokes.on ? gpu.name + (gpu.samples ? ` ${gpu.samples}x` : '') : 'canvas') : 'canvas';
    text.textContent = `${avg.toFixed(1).padStart(5)} ms  ${(1000 / avg).toFixed(0).padStart(3)} fps  ${be}
` +
      `worst ${worst.toFixed(1).padStart(5)} ms  JS ${js.toFixed(1)} ms`;
  }, 250);
}

// The world's panel (top right): sliders for the number of shapes, and the last frames' stats. "frame" is the time between
// animation frames (what the browser really spends, rasterizing included); "build" the JS that makes the shapes, of which
// "curved" the bent tubes; "draw" the canvas calls (the browser may rasterize later, inside "frame").
let statsEl = null;
const frameTimes = [];
if (worldScene) {
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed; top:64px; right:16px; z-index:10; width:300px; font:13px sans-serif; color:#fff;' +
    'background:rgba(51,51,51,0.85); padding:10px 12px; border-radius:6px; display:flex; flex-direction:column; gap:6px;';
  const slider = (label, key, max, step) => {
    const row = document.createElement('label');
    row.style.cssText = 'display:flex; align-items:center; gap:8px;';
    const name = document.createElement('span'); name.textContent = label; name.style.width = '64px';
    const input = document.createElement('input'); input.type = 'range'; input.min = 0; input.max = max; input.step = step; input.value = worldOpts[key];
    input.style.flex = '1';
    const val = document.createElement('span'); val.textContent = worldOpts[key]; val.style.cssText = 'width:44px; text-align:right; font-family:monospace;';
    input.addEventListener('input', () => { val.textContent = input.value; });
    input.addEventListener('change', () => { worldOpts[key] = Number(input.value); buildWorldScene(worldOpts); pendingDraw = true; });
    row.append(name, input, val);
    panel.append(row);
  };
  slider('Shapes', 'count', 30000, 500);
  slider('Curved', 'curved', 1000, 10);
  slider('Movers', 'movers', 3000, 50);
  slider('Walls', 'walls', 240, 12);
  slider('Sheets', 'sheets', 5000, 100);
  {   // Quality: the canvas resolution (only when chosen here)
    const row = document.createElement('label');
    row.style.cssText = 'display:flex; align-items:center; gap:8px;';
    const name = document.createElement('span'); name.textContent = 'Quality'; name.style.width = '64px';
    const sel = document.createElement('select');
    sel.style.flex = '1';
    for (const [v, t] of [['1', '100%'], ['0.75', '75%'], ['0.5', '50%']]) {
      const op = document.createElement('option'); op.value = v; op.textContent = t; sel.append(op);
    }
    sel.addEventListener('change', () => {
      setRenderScale(Number(sel.value));
      sel.blur();   // so Space / WASD go to the camera
    });
    row.append(name, sel);
    panel.append(row);
  }
  statsEl = document.createElement('div');
  statsEl.style.cssText = 'font-family:monospace; font-size:12px; white-space:pre; line-height:1.4;';
  panel.append(statsEl);
  document.body.append(panel);
}
function setRenderScale(k) {
  if (k === renderScale) return;
  renderScale = k;
  resizeCanvas();
  frameTimes.length = 0;
  drawFrame();
}
// The panel's text and the bottom bar are rewritten 4 times a second, not every frame (each rewrite is a page layout).
let lastUi = 0;
function uiDue(now) { if (now - lastUi < 250) return false; lastUi = now; return true; }
function showStats() {
  if (!statsEl || !lastStats || !frameTimes.length) return;
  const st = lastStats, avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
  statsEl.textContent =
    `frame  ${avg.toFixed(1)} ms  (${(1000 / avg).toFixed(0)} fps)  resolution ${Math.round(renderScale * 100)}%\n` +
    `build  ${st.buildMs.toFixed(1)} ms  curved ${st.curvedMs.toFixed(1)} ms\n` +
    `draw   ${st.drawMs.toFixed(1)} ms\n` +
    `shapes ${st.drawn} drawn (${st.curved} curved, ${st.simplified} simplified, ${st.sheets} sheets) of ${st.objects}${st.skipped ? ` (${st.skipped} left out: no free spot)` : ''}\n` +
    `       ${st.reused} reused (camera still), ${st.kept} curved kept (moved < 0.5 px)\n` +
    `       ${st.culled} off screen, ${st.tiny} sub-pixel, ${st.behind} behind the eye\n` +
    `       ${st.occluded} hidden (${st.nodesSkipped} tree nodes skipped whole)`;
}

const pauseBtn = document.getElementById('pauseBtn');
if (pauseBtn) {
  pauseBtn.addEventListener('click', () => {
    paused = !paused;
    pauseBtn.textContent = paused ? 'Resume' : 'Pause';
    if (!paused) lastTime = performance.now();
  });
}

const themeBtn = document.getElementById('themeBtn');
if (themeBtn) {
  themeBtn.addEventListener('click', () => {
    darkMode = !darkMode;
    themeBtn.textContent = darkMode ? 'Light mode' : 'Dark mode';
    document.body.style.background = darkMode ? '#000000' : '#ffffff';
    canvas.style.background = darkMode ? '#000000' : '#ffffff';
    drawFrame();
  });
}

const focusBtn = document.getElementById('focusBtn');
if (focusBtn) {
  const label = () => { focusBtn.textContent = focus.on ? 'Focus: on' : 'Focus: off'; focusBtn.style.background = focus.on ? '#1b5e20' : '#333'; };
  label();
  focusBtn.addEventListener('click', () => { focus.on = !focus.on; applyFocus(); label(); drawFrame(); });
}

// the Fill button (replaced the Strokes button, 2026-12-01: Strokes now stay off except in the pairs scene): the model scene's
// skin fill on / off, the lines alone for clarity
const fillBtn = document.getElementById('fillBtn');
if (fillBtn) {
  const label = () => { fillBtn.textContent = skinFill.on ? 'Fill: on' : 'Fill: off'; fillBtn.style.background = skinFill.on ? '#1b5e20' : '#333'; };
  label();
  fillBtn.addEventListener('click', () => { skinFill.on = !skinFill.on; label(); drawFrame(); });
}

const lightBtn = document.getElementById('lightBtn');
if (lightBtn) {   // the illusion scenes: the stylized sun (light.js); the others: the meshes' / shells' light
  const on = () => (illusionScene ? light.on : lighting.on);
  const label = () => { lightBtn.textContent = on() ? 'Light: on' : 'Light: off'; lightBtn.style.background = on() ? '#1b5e20' : '#333'; };
  label();
  lightBtn.addEventListener('click', () => {
    if (illusionScene) { light.on = !light.on; if (meadowScene) meadowSun(); }   // the meadow's shade is built with the sun
    else lighting.on = !lighting.on;
    label(); drawFrame();
  });
}

// (the model's pose from the turn sliders, { joint: { turn: degrees } }: also shown in the bottom bar, syncAngleUi)
const modelPose = {};
// The sun (illusion scenes): direction and height above the horizon. The meadow redoes its shade when a slider is let go (its
// shade field, about 40 ms, with per-pixel ground shade; else a whole rebuild); the other scenes follow while dragging.
if (illusionScene) {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed; left:16px; top:64px; z-index:10; font:13px sans-serif; color:#fff; background:rgba(51,51,51,0.85);' +
    'padding:8px 12px; border-radius:6px; display:flex; flex-direction:column; gap:4px; width:240px;';
  // a slider: degrees (set gets radians) unless `unit` / `scale` say otherwise; `sun`: letting go redoes the meadow's shade
  const row = (label, min, max, value, set, { unit = '°', scale = Math.PI / 180, sun = true } = {}) => {
    const r = document.createElement('label');
    r.style.cssText = 'display:flex; align-items:center; gap:8px;';
    const name = document.createElement('span'); name.textContent = label; name.style.width = '58px';
    const input = document.createElement('input'); input.type = 'range'; input.min = min; input.max = max; input.step = 1; input.value = value;
    input.style.flex = '1';
    const val = document.createElement('span'); val.textContent = value + unit; val.style.cssText = 'width:36px; text-align:right; font-family:monospace;';
    const apply = (rebuild) => { val.textContent = input.value + unit; set(Number(input.value) * scale); if (rebuild && sun && meadowScene) meadowSun(); pendingDraw = true; };
    input.addEventListener('input', () => apply(false));
    input.addEventListener('change', () => { apply(true); input.blur(); });
    r.append(name, input, val);
    box.append(r);
  };
  row('Sun dir', 0, 360, Math.round(light.azimuth * 180 / Math.PI), (a) => setSun(a, light.elevation));
  row('Sun height', -10, 80, Math.round(light.elevation * 180 / Math.PI), (e) => setSun(light.azimuth, e));
  if (meadowScene) {   // the wind (wind.js): the direction it blows toward, and how hard (x the grass's lean)
    row('Wind dir', 0, 360, Math.round(((wind.angle * 180) / Math.PI + 360) % 360), (a) => { wind.angle = a; }, { sun: false });
    row('Wind', 0, 200, Math.round(wind.strength * 100), (k) => { wind.strength = k; }, { unit: '%', scale: 0.01, sun: false });
  }
  if (modelScene) {   // the rig's TURNS (rig.js), within their anatomical ranges: the ankle's flex (+ toes down) and tilt (+ inversion)
    const pose = modelPose;
    for (const j of RIG) for (const T of j.turns || []) {
      row(`${j.name} ${T.name}`, T.range[0], T.range[1], 0, (deg) => {
        (pose[j.name] = pose[j.name] || {})[T.name] = deg;
        buildModel({ height: 300, pose });
      }, { scale: 1, sun: false });
    }
  }
  if (meadowScene) {   // grass from the patches' seeds (grass.js)
    const b = document.createElement('button');
    const label = () => { b.textContent = grass.on ? 'Grass: on' : 'Grass: off'; b.style.background = grass.on ? '#1b5e20' : '#333'; };
    b.style.cssText = 'margin-top:4px; color:#fff; border:none; border-radius:4px; padding:4px 8px; cursor:pointer;';
    label();
    b.addEventListener('click', () => { grass.on = !grass.on; label(); b.blur(); pendingDraw = true; });
    box.append(b);
    const wb = document.createElement('button');   // the wind (wind.js): the blades and the grass edge's tufts sway in waves
    const wLabel = () => { wb.textContent = wind.on ? 'Wind: on' : 'Wind: off'; wb.style.background = wind.on ? '#1b5e20' : '#333'; };
    wb.style.cssText = b.style.cssText;
    wLabel();
    wb.addEventListener('click', () => { wind.on = !wind.on; wLabel(); wb.blur(); pendingDraw = true; });
    box.append(wb);
    const tb = document.createElement('button');   // the blades' style: shaded tips only (a texture) or whole leaves
    const tLabel = () => { tb.textContent = grass.faces ? 'Grass: faces' : grass.tips ? 'Grass: tips' : 'Grass: leaves'; tb.style.background = grass.faces || grass.tips ? '#1b5e20' : '#333'; };
    tb.style.cssText = b.style.cssText;
    tLabel();
    tb.addEventListener('click', () => {   // faces -> tips -> leaves -> faces
      if (grass.faces) { grass.faces = false; grass.tips = true; } else if (grass.tips) grass.tips = false; else grass.faces = true;
      tLabel(); tb.blur(); pendingDraw = true;
    });
    box.append(tb);
    const sb = document.createElement('button');   // the grass edge's spikes along silhouettes and shade borders (illusionRender.js)
    const sLabel = () => { sb.textContent = silhouette.spikes ? 'Spikes: on' : 'Spikes: off'; sb.style.background = silhouette.spikes ? '#1b5e20' : '#333'; };
    sb.style.cssText = b.style.cssText;
    sLabel();
    sb.addEventListener('click', () => { silhouette.spikes = !silhouette.spikes; sLabel(); sb.blur(); pendingDraw = true; });
    box.append(sb);
    const hint = document.createElement('div');
    hint.textContent = 'E: dig   R: place a cube (at the cross)   Enter: walk / fly';
    hint.style.cssText = 'font-size:12px; opacity:0.8; margin-top:2px;';
    box.append(hint);
    const reset = document.createElement('button');
    reset.textContent = 'Reset ground';
    reset.style.cssText = 'margin-top:4px; color:#fff; background:#333; border:none; border-radius:4px; padding:4px 8px; cursor:pointer;';
    reset.addEventListener('click', () => {
      try { localStorage.removeItem('gatomica.groundEdits'); } catch (err) { /* nothing saved */ }
      buildMeadowScene({ edits: null });
      reset.blur(); pendingDraw = true;
    });
    box.append(reset);
    // The grid of cubes (grid.js): dig / place at the screen's center.
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.target instanceof HTMLInputElement) return;
      if (e.code === 'KeyE' || e.code === 'KeyR') {
        if (editGround(e.code === 'KeyE' ? 'dig' : 'place')) {
          try { localStorage.setItem('gatomica.groundEdits', JSON.stringify(groundEdits())); } catch (err) { /* not saved */ }
        }
        pendingDraw = true;
      }
    });
  }
  document.body.append(box);
}

// Roundness slider (shells scene only): the curved pane, from flat (0) to a dome.
const roundBox = document.getElementById('roundBox');
if (roundBox && shellScene && paneId) {
  roundBox.style.display = 'flex';
  const slider = document.getElementById('roundSlider'), label = document.getElementById('roundLabel');
  slider.value = shells[paneId].roundness;
  label.textContent = Number(slider.value).toFixed(2);
  slider.addEventListener('input', () => { shells[paneId].roundness = Number(slider.value); label.textContent = Number(slider.value).toFixed(2); drawFrame(); });
}

const debugBtn =document.getElementById('debugBtn');
if (debugBtn) {
  debugBtn.addEventListener('click', () => {
    debug.on = !debug.on;
    debugBtn.textContent = debug.on ? 'Debug: on' : 'Debug: off';
    debugBtn.style.background = debug.on ? '#b71c1c' : '#333';
    drawFrame();
  });
}

// Angle slider: dragging it pauses the orbit at that angle (the label shows the
// value to report); while the orbit runs it follows the camera.
const angleSlider = document.getElementById('angleSlider');
const angleLabel = document.getElementById('angleLabel');
const TWO_PI = Math.PI * 2;
// (the bottom bar, model scene (2026-12-14, the user: everything needed to reproduce a view): the fly camera, the window's size
// (it sets the framing) and every pose turn that is not 0)
function syncAngleUi() {
  if (illusionScene) {
    if (!angleLabel) return;
    const turns = Object.entries(modelPose).flatMap(([j, o]) => Object.entries(o).filter(([, v]) => v).map(([t, v]) => `${j} ${t} ${v}`));
    angleLabel.textContent = flyStatus() + (modelScene ? `  view ${window.innerWidth}x${window.innerHeight}` + (turns.length ? '  ' + turns.join(', ') : '') : '');
    return;
  }
  if (!angleSlider) return;
  const a = ((camera.orbitAngle % TWO_PI) + TWO_PI) % TWO_PI;
  angleSlider.value = a;
  angleLabel.textContent = a.toFixed(3);
}
if (illusionScene) {   // no orbit: the bottom bar shows the fly camera instead of the angle slider
  if (angleSlider) angleSlider.style.display = 'none';
  if (angleLabel) { angleLabel.style.flex = '1'; angleLabel.style.textAlign = 'left'; }
  if (angleLabel && angleLabel.previousElementSibling) angleLabel.previousElementSibling.textContent = 'Click to look (Esc to release) · WASD move (Q sprint) · Space / Shift up / down · wheel zoom';
  if (pauseBtn && !animScene) pauseBtn.style.display = 'none';   // in the world and the meadow it freezes the movers
}
if (angleSlider && !illusionScene) {
  angleSlider.addEventListener('input', () => {
    paused = true;
    if (pauseBtn) pauseBtn.textContent = 'Resume';
    camera.orbitAngle = Number(angleSlider.value);
    angleLabel.textContent = Number(angleSlider.value).toFixed(3);
    drawFrame();
  });
}

let lastTime = 0, lastTime0 = 0;
function loop(timestamp) {
  if (!frameDue(timestamp)) { requestAnimationFrame(loop); return; }   // capped: not this refresh (dt then spans the skipped ones)
  if (illusionScene) {
    const dt = Math.min((timestamp - lastTime) / 1000, 0.1);
    lastTime = timestamp;
    if (animScene) {   // the movers move: every frame, unless paused with the camera still (then nothing is redrawn)
      if (!paused) worldTime += dt;
      const moved = updateFly(dt);
      if (paused && !moved && !pendingDraw) { lastTime0 = 0; requestAnimationFrame(loop); return; }
      pendingDraw = false;
      if (lastTime0) { frameTimes.push(timestamp - lastTime0); if (frameTimes.length > 30) frameTimes.shift(); }
      lastTime0 = timestamp;
      drawFrame(); if (!worker) trackFrame(timestamp);
      if (uiDue(timestamp)) { syncAngleUi(); showStats(); }
    } else if (updateFly(dt) || pendingDraw) { pendingDraw = false; drawFrame(); if (!worker) trackFrame(timestamp); if (uiDue(timestamp)) syncAngleUi(); }
  } else if (!paused) {
    const dt = (timestamp - lastTime) / 1000;
    lastTime = timestamp;
    camera.orbitAngle += dt * 0.4;
    drawFrame(); trackFrame(timestamp);
    syncAngleUi();
  } else {
    lastTime = timestamp;
  }
  requestAnimationFrame(loop);
}
// WARM-UP (behind the loading screen): frames from varied views, each waited for on the GPU, then the camera put back
async function warmUp() {
  if (!illusionScene) return;
  const pos = { ...camera.position }, tgt = { ...camera.target };
  const views = [];
  if (modelScene) {   // round the feet at every detail tier (foot about 400, 220, 110, 45, 15 px long) and from above / below
    const T = { x: 0, y: 8, z: 0 };
    [40, 75, 150, 360, 1100].forEach((D, i) => [0.3, 2.2, 4.1].forEach((a, j) => {
      const el = [0.5, -0.2, 1.1][(i + j) % 3];
      views.push({ target: T, position: { x: T.x + D * Math.cos(el) * Math.cos(a), y: T.y + D * Math.sin(el), z: T.z + D * Math.cos(el) * Math.sin(a) } });
    }));
  } else {   // turning round where the eye starts
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * 2 * Math.PI, dx = tgt.x - pos.x, dz = tgt.z - pos.z;
      views.push({ position: pos, target: { x: pos.x + dx * Math.cos(a) - dz * Math.sin(a), y: tgt.y, z: pos.z + dx * Math.sin(a) + dz * Math.cos(a) } });
    }
  }
  const t0 = performance.now();
  for (const v of views) {
    camera.position = { ...v.position }; camera.target = { ...v.target };
    drawFrame();
    if (worker) await frameDone();
    if (gpu) await (gpu.readPixel ? gpu.readPixel() : gpu.sync ? gpu.sync() : null);
  }
  camera.position = pos; camera.target = tgt;
  console.log(`warm-up: ${views.length} frames in ${(performance.now() - t0).toFixed(0)} ms`);
}
await loadStep('Warming up');
await warmUp();
pendingDraw = true;
{ const L = document.getElementById('loading'); if (L) L.remove(); }
requestAnimationFrame(loop);
