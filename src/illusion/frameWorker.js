// THE FRAME WORKER (2026-12-10, the user chose it: a frame of latency for the main thread's time): the model scene's frames are
// BUILT (illusionRender.js `buildIllusionFrame`) and PLANNED (plan.js) here, off the main thread; the main thread only draws them
// (the backend's `render` takes the plan ready made: `F.plan`). The Debug overlay is drawn here too, on the #game canvas handed over
// as an OffscreenCanvas. The worker keeps its own copy of the scene (its own module instances): main.js sends the state the build
// reads with each request (`state`: the camera, config flags, the light) and the rig's pose when it changes.
// Messages in: { type: 'init', overlay, pixel } | { type: 'model', opts } (buildModelScene) | { type: 'frame', id, w, h, opts, state }.
// Out: { type: 'frame', id, F (the fields the backends read), plan (its typed arrays transferred) } | { type: 'error', message }.
import { buildModelScene, buildIllusionFrame, drawIllusionOverlay, groundShade, borderBands } from './illusionRender.js';
import { camera } from '../core/camera.js';
import { debug, strokes, skinFill, lighting, focus, light as cfgLight } from '../config.js';
import { light } from './light.js';
import { precomputeRig } from '../model/rig.js';
import { createFramePlanner, GDATA_STRIDE, RECIPE_W } from '../gpu/plan.js';
import { skyParams } from './sky.js';

const planner = createFramePlanner({ skins: true });
const STATE = { camera, debug, strokes, skinFill, lighting, focus, cfgLight, light, borderBands };
let overlay = null, octx = null;
const size = { width: 1, height: 1 };   // (the canvas the build sizes the frame by)
// (the frame's fields the backends read; projectPoint (a function) stays here: the sky's parameters are computed here instead)
const KEYS = ['basis', 'camPos', 'casters', 'field', 'fit', 'forward', 'frameNo', 'lamps', 'persp', 'pixelGround', 'sky', 'stats', 't0', 't1', 'view', 'darkMode'];

// (the plan's typed arrays cut to their used length and transferred; the rest (ranges, tiles) cloned)
function pack(plan, tr) {
  const sink = (S) => { const f = S.f.slice(0, S.n * S.stride); tr.push(f.buffer); return { f, n: S.n, stride: S.stride }; };
  const G = plan.ground, rows = Math.ceil((G.n * GDATA_STRIDE) / 4096), gd = G.data.slice(0, Math.min(G.data.length, rows * 4096));
  const rd = plan.recipes.data.slice(0, plan.recipes.n * RECIPE_W * 4);
  tr.push(gd.buffer, rd.buffer);
  return { ...plan, sSink: sink(plan.sSink), cSink: sink(plan.cSink), fSink: sink(plan.fSink), bSink: sink(plan.bSink), ground: { data: gd, n: G.n }, recipes: { data: rd, n: plan.recipes.n } };
}

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      precomputeRig();
      groundShade.pixel = m.pixel;
      overlay = m.overlay || null; octx = overlay ? overlay.getContext('2d') : null;
    } else if (m.type === 'model') buildModelScene(m.opts);
    else if (m.type === 'frame') {
      for (const k in m.state) Object.assign(STATE[k], m.state[k]);
      size.width = m.w; size.height = m.h;
      const F = buildIllusionFrame(size, m.opts);
      const t2 = performance.now();
      const plan = planner.plan(F);
      const t3 = performance.now();
      if (octx) {
        if (overlay.width !== m.w || overlay.height !== m.h) { overlay.width = m.w; overlay.height = m.h; }
        drawIllusionOverlay(octx, overlay, F);
      }
      const out = {};
      for (const k of KEYS) if (F[k] !== undefined) out[k] = F[k];
      if (F.sky) out.skyP = skyParams(F.view, { projectPoint: F.projectPoint, camPos: F.camPos, forward: F.forward, light, sunDisc: F.sky.sunDisc });
      out.planMs = t3 - t2;
      const tr = [];
      out.plan = pack(plan, tr);
      self.postMessage({ type: 'frame', id: m.id, F: out }, tr);
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: m.id, message: String((err && err.stack) || err) });
  }
};
