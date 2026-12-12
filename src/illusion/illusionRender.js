// The illusion renderer (`optical-illusion` branch, the default scene): every object is rebuilt each frame
// as flat shapes that only have to look right from the camera (shape.js), not a 3D body sorted by depth.
// Objects are 2-node meshes: capsules (capsule.js) or tubes bent through a point (curve.js), and sheets (sheet.js: panels, discs,
// ribbons, two-sided), drawn back to front by the mean depth of their points. Borders (each side stroked in its own color) only with the Strokes button.
import { debug, strokes, skinFill, DESIGN_WIDTH, DESIGN_HEIGHT, LINE_PX } from '../config.js';
import { camera, getCameraPosition, computeViewBasis, worldToCamera, makeProjector } from '../core/camera.js';
import { applyDesignSpaceTransform } from '../core/canvas.js';
import { drawShape, tracePath, traceSide, sideStart, pointOnEllipse, line } from './shape.js';
import { capsuleSides } from './capsule.js';
import { eggSides, ovoidSides, ellipsoidImage } from './egg.js';
import { curvedSides, curveChainSides } from './curve.js';
import { buildWorld } from './world.js';
import { buildMeadow } from './meadow.js';
import { relSize, boundPoints, boundRadius, buildBVH, makeFrustum, sphereBox, makeMask, maskHides, maskAddCapsule, maskAddTube, maskAddConvex, Heap } from './cull.js';
import { sheetPieces, panelPolygon, backOf } from './sheet.js';
import { quadPieces, quadConvex } from './quad.js';
import { patchPieces, ringPatch, heightAt, pieceAt, liftLocal, facingAt, contourWorld, ringWorld } from './patch.js';
import { selectTerrain } from './terrain.js';
import { light, shadeOf, litOf, shadeOverlay } from './light.js';
import { capsuleShadow } from './groundShadow.js';
import { selectGrass, bladePieces } from './grass.js';
import { drawSky } from './sky.js';
import { lamps, lampAt, lampTone } from './lamps.js';
import { clipLoopNear } from './patch.js';
import { windAt } from './wind.js';
import { buildFigure, buildStaticFigure, BONES, SKIN } from './figure.js';
import { markSides, polylineSides, shownSamples, sampleOutline, curveRuns, MARK_COLOR } from './marks.js';
import { player } from '../core/flyCamera.js';
import { placeRig, precomputeRig } from '../model/rig.js';
import { projectedCircleEllipse, ellipseSupport, ellipsePoint, ellipseParam, bentSide, bentEnds, conicPath, revPath, flattenPath, pathBox, tracePathArcs, canvasArc, loopArea2, subtractPolygon, pointInLoop, mapArc, homographyEllipse, arcThrough, arcPoint, homRuns, homPaths, arcHom, bezHom, conicFit, traceBez, bezEdge, polyRealRoots, maxMinCap, hullTwo } from '../core/geometry.js';
let frameSway = null;   // this frame's wind field (buildIllusionFrame), or null

// One color per side (capsule: end arc 2, line, end arc 1, line), distinct from every fill.
// 5th: a curved mesh's tip; 6th on: the further stretches a fold splits a curved mesh's sides into.
const SIDE_COLORS = ['#e53935', '#1e88e5', '#43a047', '#fb8c00', '#8e24aa', '#00acc1', '#d81b60', '#6d4c41', '#c0ca33', '#3949ab'];

// The scene's objects: { a: { c, r }, b: { c, r }, bend?, fill, move? } (world.js), or sheets ({ kind, ... }, sheet.js).
export const objects = [];

// ?scene=pairs: the first sanity check, three pairs around (500, 400, 0), the purple one bent around the blue one.
export function buildPairsScene() {
  objects.length = 0;
  skipped = 0;
  terrain = null;
  groundEdit = null;
  sky.on = false;
  lamps.length = 0;
  const P = (x, y, z, r) => ({ c: { x: 500 + x, y: 400 + y, z }, r });
  objects.push({ a: P(-130, 20, -60, 42), b: P(110, 70, 90, 24), fill: '#ffe08a' });
  objects.push({ a: P(30, -120, 130, 30), b: P(-20, 130, -120, 48), fill: '#b9e6ff' });
  // Bent around the blue pair (at least 31 units clear of it along the whole curve).
  objects.push({ a: P(-60, -60, 160, 20), b: P(160, -90, -40, 20), fill: '#e2c6ff', bend: P(-30, -75, -30, 0).c });
  tree = null;
}

// ?scene=sheets: one of each sheet (sheet.js) around (500, 400, 0): a sheet of paper, a card with rounded corners, a disc, a hoop
// ribbon, a ribbon tilted across its arch (it shows both faces), and a lock of hair (strands tapering to a tip).
export function buildSheetsScene() {
  objects.length = 0;
  skipped = 0;
  terrain = null;
  groundEdit = null;
  sky.on = false;
  lamps.length = 0;
  const P = (x, y, z) => ({ x: 500 + x, y: 400 + y, z });
  const V = (x, y, z) => ({ x, y, z });
  const S = (o) => objects.push({ back: backOf(o.fill), ...o });
  S({ kind: 'panel', c: P(-170, 90, -40), e1: V(70, 10, 20), e2: V(-8, 20, 90), round: 0, fill: '#fafafa' });
  S({ kind: 'panel', c: P(150, 110, 30), e1: V(60, 0, -30), e2: V(0, 45, 0), round: 0.4, fill: '#ffe0b2' });
  S({ kind: 'disc', c: P(-10, 160, -60), e1: V(55, 0, 0), e2: V(0, 25, 48), fill: '#b2dfdb' });
  S({ kind: 'ribbon', a: { c: P(-120, -80, 40), r: 18 }, b: { c: P(80, -80, 40), r: 18 }, bend: P(-20, -80, 160), dir: V(0, 1, 0), fill: '#ffcdd2' });
  S({ kind: 'ribbon', a: { c: P(-60, -10, -120), r: 22 }, b: { c: P(140, -40, -60), r: 12 }, bend: P(60, 70, -110), dir: V(0.6, 0.2, 0.77), fill: '#d1c4e9' });
  for (let k = 0; k < 7; k++) {   // a lock of hair from one point, fanning out and falling
    const a = (k - 3) * 0.16;
    S({ kind: 'ribbon', a: { c: P(-250 + k * 4, 40, 120), r: 5 }, b: { c: P(-250 + Math.sin(a) * 170, -150, 120 + Math.cos(a) * 60 - 60), r: 0 },
      bend: P(-250 + Math.sin(a) * 120, -10, 160 + k * 3), dir: V(Math.cos(a), 0, -Math.sin(a)), fill: '#8d6e63' });
  }
  tree = null;
}

// The default: the meadow (meadow.js), rolling ground of edge-sharing panels.
// A new sun (the sliders, the Light button) in the meadow: with per-pixel ground shade only the shade field is redone (about 40 ms);
// else the whole meadow is rebuilt (its patches are split along the shade).
let meadowSetSun = null;
export function meadowSun() {
  if (meadowSetSun && terrain && terrain.pixelShade) meadowSetSun();
  else buildMeadowScene();
}
export function buildMeadowScene(opts = {}) {
  // a rebuild (the sun, the light) keeps the ground's edits unless others are given
  if (opts.edits === undefined && groundGrid) opts = { ...opts, edits: groundGrid.edits() };
  objects.length = 0;
  skipped = 0;
  terrain = null;
  groundEdit = null;
  sky.on = false;
  lamps.length = 0;
  const m = buildMeadow({ ...opts, pixelShade: groundShade.pixel });
  terrain = m.terrain;
  terrain.pixelShade = groundShade.pixel;
  meadowSetSun = m.setSun;
  groundEdit = m.edit;
  groundGrid = m.grid;
  groundFn = m.groundAt;
  sky.on = true; sky.sunDisc = true;
  // the player's stick figure (figure.js): first stands ahead of the start view, then wherever the walk mode leaves it
  const eye = getCameraPosition(), t = camera.target, yaw = Math.atan2(t.z - eye.z, t.x - eye.x);
  const figure = buildFigure({ height: player.height * m.grid.cube, groundAt: m.groundAt,
    start: { x: eye.x + Math.cos(yaw) * 120, z: eye.z + Math.sin(yaw) * 120, yaw } });
  // and a static copy of it to inspect, standing ahead of the start view, to the left, facing it
  const sx = eye.x + Math.cos(yaw) * 220 + Math.sin(yaw) * 70, sz = eye.z + Math.sin(yaw) * 220 - Math.cos(yaw) * 70;
  const statue = buildStaticFigure({ height: player.height * m.grid.cube, groundAt: m.groundAt, x: sx, z: sz, yaw: yaw + Math.PI });
  // and a female one beside it (to its right as seen from the start)
  const fx = sx - Math.sin(yaw) * 45, fz = sz + Math.cos(yaw) * 45;
  const statueF = buildStaticFigure({ height: player.height * m.grid.cube, groundAt: m.groundAt, x: fx, z: fz, yaw: yaw + Math.PI, female: true });
  objects.push(...figure, ...statue, ...statueF, ...m.movers, ...m.poles);
  tree = null;
  return m.groundAt;
}

// ?scene=model: the MODEL SCENE, where figures are to be built with one streamlined technique (src/model/). So far only a rig
// (rig.js): its skeleton drawn as red lines (the overlay), nothing else in the scene. `rigs`: the placed rigs ({ joints, bones }).
const rigs = [];
export const __rigs = () => rigs;   // (tools)
// The edges of the convex hull of some screen ellipses (whole: { center, a, b, angle }; a ring seen edge-on may be a sliver):
// [{ i, j, p, q }]: the common tangent from ellipse i's point p to j's q, wherever the hull's outline goes from i to j. The hull's
// support is the largest of theirs; each change of the largest is bisected to the exact angle where the two supports are equal
// (no closed-form quartic: it loses roots for thin ellipses).
// ADAPTIVE (2026-12-02; was 720 fixed samples, 73% of the model scene's frame): HULL_COARSE (32) samples, and an interval whose two
// ends have the same largest ellipse k is kept whole only when no other ellipse i can pass k inside it: d = h_i - h_k has
// d'' = rho_i - rho_k - d (h + h'' = rho, the radius of curvature, at most a^2 / b), |d'| <= |c_i - c_k| + a_i + a_k, so on an
// interval of width dt, max d <= max(d0, d1) + M dt^2 / 8 with M = rho_i + rho_k + max|d|; else it is halved (down to HULL_MIN).
// An interval whose ends differ is halved down to HULL_FINE, then bisected. Thin ellipses' b is floored at HULL_THIN px for the
// bound (a sliver's sharp tip would split everything; off by far less than a pixel).
const HULL_STEPS = 720;   // (the old fixed sampling: only the reference hullSidesSampled uses it)
const HULL_COARSE = 16, HULL_FINE = (2 * Math.PI) / 2880, HULL_MIN = 1e-5, HULL_THIN = 0.05;
// BY TOLERANCE (2026-12-02: two thirds of a small foot's build was spent here, the same precision at 15 px as at 400): an interval is
// also kept whole when nothing can poke out of it by more than HULL_TOL design px (max d + M dt^2 / 8 <= HULL_TOL), and a change is
// bisected only until the outline is within HULL_TOL; HULL_COARSE 16 (was 32). Checked on 6000 random hulls (half of them tiny, some
// needle-thin): the true hull lies past the outline by at most 0.0056 px, as before. (Not done: bisecting a change's interval
// before HULL_FINE: a third ellipse can top both ends' in between, 0.17 px off)
const HULL_TOL = 0.01;
// MEMO (2026-12-02: a frame asked for 124 hulls, 66 distinct): results kept per ordered list of ellipse OBJECTS (ids in a WeakMap):
// a frame's images are new objects, so nothing stale is ever returned and old entries go with their ellipses. Callers only read
// the result.
const hullIds = new WeakMap();
let hullIdNext = 0, hullMemo = new Map(), hullMemoSize = 0;
// A border ring's SKIN NORMAL at its point at parameter (cos, sin): the in-plane outward normal (u, v perpendicular: rig.js stores
// every ring so), with its part along the ring's `axis` removed when it has one (2026-12-09): the body runs through the ring along
// `axis` (a ring cut aslant, the leg opening at about 48 degrees to the thigh), and its skin there is a tube's, square to it. The
// in-plane normal alone swung the opening's front arc round wildly seen from above and behind (nearly along its plane's normal).
function ringNormal(g, c, sn, uu, vv) {
  let x = g.u.x * c / uu + g.v.x * sn / vv, y = g.u.y * c / uu + g.v.y * sn / vv, z = g.u.z * c / uu + g.v.z * sn / vv;
  const d = g.axis;
  if (d) { const k = x * d.x + y * d.y + z * d.z; x -= k * d.x; y -= k * d.y; z -= k * d.z; }
  return { x, y, z };
}
export function hullSides(E) {
  const n = E.length;
  if (n < 2) return [];
  let key = '';
  for (const e of E) { let id = hullIds.get(e); if (id === undefined) hullIds.set(e, (id = hullIdNext++)); key += id + ','; }
  const hit = hullMemo.get(key);
  if (hit) return hit;
  if (++hullMemoSize > 4096) { hullMemo = new Map(); hullMemoSize = 1; }   // (ids only grow: keep the map bounded)
  const res = dropTouches((n === 2 && hullTwo(E[0], E[1])) || hullSidesAdaptive(E));   // (two images: closed form, geometry.js hullTwo)
  hullMemo.set(key, res);
  return res;
}
// (two images TOUCHING with a common tangent (the knee's two rings share their hinge point: seen from straight behind both outlines
// are tangent there) give, by rounding, either nothing or a pair of zero-length edges i -> j, j -> i at the same normal, j's arc
// between them empty: two extra sides that came and went from one flex step to the next (2026-12-10, the knee at 150-160 degrees
// seen from behind). Such a pair is dropped: the hull is the same without it)
function dropTouches(H) {
  const m = H.length;
  if (m < 3) return H;
  const near = (u, v) => Math.hypot(u.x - v.x, u.y - v.y) < 0.01;   // (design px: the pair spans about 2e-3 px)
  for (let k = 0; k < m; k++) {
    const P = H[k], Q = H[(k + 1) % m];
    if (P.j === Q.i && P.i === Q.j && near(P.p, P.q) && near(Q.p, Q.q) && near(P.q, Q.p)) return dropTouches(H.filter((E) => E !== P && E !== Q));
  }
  return H;
}
function hullSidesAdaptive(E) {
  const n = E.length;
  const A = E.map((e) => Math.max(e.a, e.b)), Rho = E.map((e, i) => (A[i] * A[i]) / Math.max(Math.min(e.a, e.b), HULL_THIN));
  // (the supports as quadratic forms: h_i(th) = cx c + cy s + sqrt(P c^2 + 2 Q c s + R s^2), c, s = cos, sin th: one cos / sin per
  // angle for all of them, none per ellipse; the same values as ellipseSupport up to rounding)
  const CX = new Array(n), CY = new Array(n), PP = new Array(n), QQ = new Array(n), RR = new Array(n);   // (plain arrays: a typed array per call cost more in Chrome)
  for (let i = 0; i < n; i++) {
    const e = E[i], ca = Math.cos(e.angle), sa = Math.sin(e.angle), a2 = e.a * e.a, b2 = e.b * e.b;
    CX[i] = e.center.x; CY[i] = e.center.y; PP[i] = a2 * ca * ca + b2 * sa * sa; QQ[i] = (a2 - b2) * ca * sa; RR[i] = a2 * sa * sa + b2 * ca * ca;
  }
  const h = (i, c, s) => CX[i] * c + CY[i] * s + Math.sqrt(Math.max(0, PP[i] * c * c + 2 * QQ[i] * c * s + RR[i] * s * s));
  const sup = (th) => { const v = new Array(n), c = Math.cos(th), s = Math.sin(th); for (let i = 0; i < n; i++) v[i] = h(i, c, s); return v; };
  // (per pair: the bound on d' (centers' distance + both sizes) and the curvatures' sum, computed once)
  const LIP = new Array(n * n), RHO2 = new Array(n * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) {
    LIP[i * n + k] = Math.hypot(CX[i] - CX[k], CY[i] - CY[k]) + A[i] + A[k]; RHO2[i * n + k] = Rho[i] + Rho[k];
  }
  const top = (v) => { let k = 0; for (let i = 1; i < n; i++) if (v[i] > v[k]) k = i; return k; };
  const out = [];
  const walk = (t0, t1, v0, v1) => {
    const k0 = top(v0), k1 = top(v1), dt = t1 - t0;
    if (k0 === k1) {
      let safe = true;
      for (let i = 0; i < n && safe; i++) if (i !== k0) {
        const d0 = v0[i] - v0[k0], d1 = v1[i] - v1[k0];
        const M = RHO2[i * n + k0] + Math.max(-d0, -d1) + LIP[i * n + k0] * dt;
        if (Math.max(d0, d1) + (M * dt * dt) / 8 > HULL_TOL) safe = false;
      }
      if (safe || dt < HULL_MIN) return;
    } else if (dt < HULL_FINE) {
      let lo = t0, hi = t1;
      // (until the angle's error moves the outline by under HULL_TOL: the supports' difference changes by at most lip per radian,
      // the tangent points by at most rho per radian)
      const rr = RHO2[k0 * n + k1] + LIP[k0 * n + k1];
      for (let k = 0; k < 40 && (hi - lo) * rr > HULL_TOL; k++) { const m = (lo + hi) / 2, c = Math.cos(m), s = Math.sin(m); if (h(k0, c, s) >= h(k1, c, s)) lo = m; else hi = m; }
      const t = (lo + hi) / 2;
      out.push({ i: k0, j: k1, t, p: ellipsePoint(E[k0], t), q: ellipsePoint(E[k1], t) });
      return;
    }
    const tm = (t0 + t1) / 2, vm = sup(tm);
    walk(t0, tm, v0, vm); walk(tm, t1, vm, v1);
  };
  const step = (2 * Math.PI) / HULL_COARSE;
  let v0 = sup(0);
  for (let m = 1; m <= HULL_COARSE; m++) { const v1 = sup(m * step); walk((m - 1) * step, m * step, v0, v1); v0 = v1; }
  return out;
}
// A 3D rational quadratic Bezier { a, x, b, w } (rig.js MIDLINES) at t in [0, 1].
function bezPoint3({ a, x, b, w }, t) {
  const u = 1 - t, k0 = u * u, k1 = 2 * u * t * w, k2 = t * t, d = k0 + k1 + k2;
  return { x: (k0 * a.x + k1 * x.x + k2 * b.x) / d, y: (k0 * a.y + k1 * x.y + k2 * b.y) / d, z: (k0 * a.z + k1 * x.z + k2 * b.z) / d };
}
// The COMMON TANGENTS of a screen ellipse E and a chain of curve arcs (each f(t), t in [0, 1], a screen point; a conic arc's image:
// convex, so n . f(t) has at most one inner maximum): where the largest support of their hull changes between E and the curves,
// [{ t, p (on E), q (on the curves) }]; none while the curves lie inside E. The curves' support per normal by a golden section on
// each arc (plus its ends), each change bisected (2026-12-12: the thighs' groin lines to the midline, debug only)
const CURVE_TAN_STEPS = 360;
const groinMemo = new WeakMap();   // (per frame job's bends: each opening's straight lines to the midline stretch)
// The SUPPORT of a chain of convex curve arcs (each f(t), t in [0, 1], a screen point) along the normal (c, s): { h, q, k, u }, its
// value, point, arc and parameter (a golden section on each arc, plus its ends)
function curveSupport(fs, c, s) {
  const G = (Math.sqrt(5) - 1) / 2;
  let h = -Infinity, q = null, kq = 0, uq = 0, fk = 0;
  const take = (p, u) => { const v = p.x * c + p.y * s; if (v > h) { h = v; q = p; kq = fk; uq = u; } };
  for (const f of fs) {
    take(f(0), 0); take(f(1), 1);
    let lo = 0, hi = 1, m1 = hi - G * (hi - lo), m2 = lo + G * (hi - lo), p1 = f(m1), p2 = f(m2);
    for (let k = 0; k < 40; k++) {
      if (p1.x * c + p1.y * s < p2.x * c + p2.y * s) { lo = m1; m1 = m2; p1 = p2; m2 = lo + G * (hi - lo); p2 = f(m2); }
      else { hi = m2; m2 = m1; p2 = p1; m1 = hi - G * (hi - lo); p1 = f(m1); }
    }
    take(p1, m1);
    fk++;
  }
  return { h, q, k: kq, u: uq };
}
function curveTangents(E, fs) {
  const ca = Math.cos(E.angle), sa = Math.sin(E.angle), a2 = E.a * E.a, b2 = E.b * E.b;
  const P = a2 * ca * ca + b2 * sa * sa, Q = (a2 - b2) * ca * sa, R = a2 * sa * sa + b2 * ca * ca;
  const hE = (c, s) => E.center.x * c + E.center.y * s + Math.sqrt(Math.max(0, P * c * c + 2 * Q * c * s + R * s * s));
  const hC = (c, s) => curveSupport(fs, c, s);
  const d = (th) => { const c = Math.cos(th), s = Math.sin(th); return hE(c, s) - hC(c, s).h; };
  const out = [], step = (2 * Math.PI) / CURVE_TAN_STEPS;
  let t0 = 0, d0 = d(0);
  for (let m = 1; m <= CURVE_TAN_STEPS; m++) {
    const t1 = m * step, d1 = d(t1);
    if ((d0 >= 0) !== (d1 >= 0)) {
      let lo = t0, hi = t1;
      for (let k = 0; k < 50; k++) { const mid = (lo + hi) / 2; if ((d(mid) >= 0) === (d0 >= 0)) lo = mid; else hi = mid; }
      const t = (lo + hi) / 2;
      const H = hC(Math.cos(t), Math.sin(t));
      out.push({ t, p: ellipsePoint(E, t), q: H.q, k: H.k, u: H.u });
    }
    t0 = t1; d0 = d1;
  }
  return out;
}
// How much an outline side (a hullSides edge: the line p q, its outward screen normal at angle t) faces the camera-space direction
// W: the cosine between W and the side's surface normal, the normal of the plane through the eye holding that line (the plane
// tangent to the solid along it), turned outward. Needs `outlineProj` (the frame's persp: { s, cx, cy }).
let outlineProj = null;
function outlineFacing({ p, q, t }, W) {
  const P = outlineProj, ray = (x, y) => ({ x: (x - P.cx) / P.s, y: -(y - P.cy) / P.s, z: 1 });
  const d0 = ray(p.x, p.y), d1 = ray(q.x, q.y), dn = ray(p.x + Math.cos(t), p.y + Math.sin(t));
  let N = { x: d0.y * d1.z - d0.z * d1.y, y: d0.z * d1.x - d0.x * d1.z, z: d0.x * d1.y - d0.y * d1.x };
  if (N.x * (dn.x - d0.x) + N.y * (dn.y - d0.y) + N.z * (dn.z - d0.z) < 0) N = { x: -N.x, y: -N.y, z: -N.z };
  return (N.x * W.x + N.y * W.y + N.z * W.z) / (Math.hypot(N.x, N.y, N.z) * Math.hypot(W.x, W.y, W.z) || 1);
}
// The REFERENCE: the old fixed sampling (HULL_STEPS), for tools that check the adaptive hullSides against it.
export function hullSidesSampled(E) {
  if (E.length < 2) return [];
  const top = (th) => { let best = -Infinity, k = -1; E.forEach((e, i) => { const h = ellipseSupport(e, th); if (h > best) { best = h; k = i; } }); return k; };
  const out = [], step = (2 * Math.PI) / HULL_STEPS;
  let prev = top(0);
  for (let n = 1; n <= HULL_STEPS; n++) {
    const th = n * step, cur = top(th);
    if (cur !== prev) {
      let lo = th - step, hi = th;
      for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (ellipseSupport(E[prev], m) >= ellipseSupport(E[cur], m)) lo = m; else hi = m; }
      const t = (lo + hi) / 2;
      out.push({ i: prev, j: cur, t, p: ellipsePoint(E[prev], t), q: ellipsePoint(E[cur], t) });
      prev = cur;
    }
  }
  return out;
}
// TEXTURE LINES (the model scene's skin textures, e.g. the nails' free edges): bands of REAL width (world units, so they shrink with
// distance), shown only close enough: a line whose full width on screen is under TEXTURE_SHOW_PX canvas px is not drawn; from there
// to TEXTURE_FULL_PX its width grows from 0 to full (smoothstep), so it appears and disappears without popping.
const TEXTURE_SHOW_PX = 0.6, TEXTURE_FULL_PX = 1.5;
function textureGrowth(px) {
  const u = Math.max(0, Math.min(1, (px - TEXTURE_SHOW_PX) / (TEXTURE_FULL_PX - TEXTURE_SHOW_PX)));
  return u * u * (3 - 2 * u);
}
// A band along a polyline, its width per point (design units): its two offset sides as one closed loop with ROUND ends (half
// circles of the end's half width; a cut end is kept half a width inside the part's outline, so its cap ends on it)
export function bandLoop(pts, widths) {
  const L = [], Rt = [], N = [];
  for (let k = 0; k < pts.length; k++) {
    const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l, ny = dx / l, h = widths[k] / 2;
    N.push({ nx, ny, dx: dx / l, dy: dy / l });
    L.push({ x: pts[k].x + nx * h, y: pts[k].y + ny * h }); Rt.push({ x: pts[k].x - nx * h, y: pts[k].y - ny * h });
  }
  // (the round ends EXACT (2026-12-09): each a half circle arc round its end point, from one side to the other: sg 1 the end
  // (ahead), -1 the start (behind); the start's is the loop's closing edge, carried by its first point)
  const cap = (k, sg) => { const p = pts[k], { nx, ny, dx, dy } = N[k], h = widths[k] / 2; return { c: { x: p.x, y: p.y }, U: { x: sg * h * nx, y: sg * h * ny }, V: { x: sg * h * dx, y: sg * h * dy }, t0: 0, t1: Math.PI }; };
  const n = pts.length, R = Rt.reverse();
  if (!(widths[n - 1] > 0) || !(widths[0] > 0)) return [...L, ...R];
  R[0] = { ...R[0], arc: cap(n - 1, 1) };
  L[0] = { ...L[0], arc: cap(0, -1) };
  return [...L, ...R];
}
// A band along a SMOOTH CURVE (2026-12-09): fc(f) its middle line, fw(f) its full width (f in 0..1); its two offset sides as conic
// edges (conicFit: tangent continuous, within SMOOTH_TOL), its round ends exact half circles, as bandLoop
export function curveBand(fc, fw) {
  const tan = (f) => { const h = 1e-6, a = fc(Math.max(0, f - h)), b = fc(Math.min(1, f + h)), dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
  const side = (sg) => (f) => { const c = fc(f), d = tan(f), h = (sg * fw(f)) / 2; return { x: c.x - d.y * h, y: c.y + d.x * h }; };
  const L = conicFit(side(1)), R = revPath(conicFit(side(-1)));
  const w0 = fw(0), w1 = fw(1);
  if (!(w0 > 0) || !(w1 > 0)) return [...L, ...R];
  const cap = (f, sg, w) => { const p = fc(f), d = tan(f), h = w / 2; return { c: { x: p.x, y: p.y }, U: { x: -sg * h * d.y, y: sg * h * d.x }, V: { x: sg * h * d.x, y: sg * h * d.y }, t0: 0, t1: Math.PI }; };
  R[0] = { x: R[0].x, y: R[0].y, arc: cap(1, 1, w1) };
  L[0] = { x: L[0].x, y: L[0].y, arc: cap(0, -1, w0) };
  return [...L, ...R];
}
// The INNER common tangents of two screen ellipses (the two lines crossing between them): [{ p, q }], p on A, q on B; none when
// they overlap. A line with normal angle t has A on its side up to it (support h_A(t)) and B beyond it (B's support toward -n is
// -c): h_A(t) + h_B(t + PI) = 0, found adaptively (below) and each sign change bisected.
// The closed outline of the hull of some screen ellipses as points: each hull edge (hullSides) and, between two edges, the arc
// of the ellipse they share (sampled within ARC_TOL of the true arc, at least 2 steps); one ellipse alone: its whole outline. Normal angles increase along
// it (clockwise on screen).
// A loop (an arc path) minus the ellipse E, EXACT (2026-12-09; was `convexMinusEllipse`, a polygon with E's arcs sampled): the
// arc boolean of geometry.js (`subtractPolygon`, the crossings of arcs closed form or bisected to machine precision), E's own
// arcs kept. A loop holding E's center is first halved by the line through it along E's long axis (each half: the loop minus the
// half plane beyond, the same boolean): a loop cannot hold a hole in the skin's nonzero union.
// A loop that encloses something: 3 points or more, or 2 with an arc (2026-12-09: a whole ellipse is 2 points with two half arcs;
// the old `length > 2` filters dropped the single-image pieces, the calf's own circle among them)
const okLoop = (L) => L.length > 2 || (L.length === 2 && L.some((q) => q.arc || q.bez));
function loopMinusEllipse(L, E) {
  // (the cut's two vertices on its SHORT axis (parameters PI / 2, 3 PI / 2): the halving line runs along its long axis, so it
  // crosses the cut inside its arcs; with the vertices on that line (parameters 0, PI) the boolean met crossings exactly at
  // vertices and joined stray pieces)
  if (!(E.a > 0 && E.b > 0)) return [L];
  const v0 = arcPoint(ellArc(E, 0, 0), Math.PI / 2), v1 = arcPoint(ellArc(E, 0, 0), 1.5 * Math.PI);
  const C = [{ x: v0.x, y: v0.y, arc: ellArc(E, -Math.PI / 2, Math.PI / 2) }, { x: v1.x, y: v1.y, arc: ellArc(E, Math.PI / 2, 1.5 * Math.PI) }];
  let parts = [L];
  if (pointInLoop(E.center, L)) {
    const ca = Math.cos(E.angle), sa = Math.sin(E.angle), B = 1e6, c = E.center;
    const half = (sg) => [{ x: c.x - ca * B, y: c.y - sa * B }, { x: c.x + ca * B, y: c.y + sa * B }, { x: c.x + ca * B - sa * sg * B, y: c.y + sa * B + ca * sg * B }, { x: c.x - ca * B - sa * sg * B, y: c.y - sa * B + ca * sg * B }];
    parts = [...subtractPolygon(L, half(1)), ...subtractPolygon(L, half(-1))];
  }
  return parts.flatMap((P) => subtractPolygon(P, C)).filter(okLoop);
}
const ARC_TOL = 0.2, ARC_STEPS_MAX = 64, ENV_EPS = 0.75, EXEMPT_TOL = 1;   // (EXEMPT_TOL: canvas px, the fades' exempt hulls)   // (ARC_TOL: design px; 0.1 until 2026-12-02: every fill costs by the path's points)
// `pts.edge`: the indices k whose segment to k + 1 is a hull EDGE (a straight common tangent), the others are arcs.
// (`tol`: the arcs' tolerance, ARC_TOL by default; coarser for outlines only blurred (the fades' exempt hulls))
// EXACT (2026-12-09, the user: no polygonal lines): the hull's outline as an ARC PATH (geometry.js: each point may carry `arc`, the
// exact edge into it): its common tangents straight, its stretches round an image that image's own elliptic arc. `pts.edge` (k:
// the segment k -> k + 1 is a hull edge) as before. Fills, fades, charts and reuse carry the arcs exactly.
// (an ellipse { center, a, b, angle } as an arc frame, from parameter t0 to t1)
const ellArc = (e, t0, t1) => { const ca = Math.cos(e.angle), sa = Math.sin(e.angle); return { c: { x: e.center.x, y: e.center.y }, U: { x: e.a * ca, y: e.a * sa }, V: { x: -e.b * sa, y: e.b * ca }, t0, t1 }; };
// (the point of ellipse e at normal angle n0 + d carrying the arc there from normal angle n0 (d signed: its turn of normal angle);
// a point image (a = b = 0): the point alone)
function ellArcTo(e, n0, d) {
  const q = ellipsePoint(e, n0 + d);
  if (!(e.a > 0 && e.b > 0) || !(Math.abs(d) > 1e-12)) return { x: q.x, y: q.y };
  const p0 = ellipseParam(e, n0), p1 = ellipseParam(e, n0 + d), T = 2 * Math.PI;
  let dp = (((p1 - p0) % T) + T) % T;
  if (d < 0) dp = dp - T;
  if (Math.abs(d) > T - 1e-9) dp = d > 0 ? T : -T;
  else if (d > 0 && dp < 1e-12 && d > Math.PI) dp = T;
  else if (d < 0 && dp > -1e-12 && d < -Math.PI) dp = -T;
  return { x: q.x, y: q.y, arc: ellArc(e, p0, p0 + dp) };
}
function hullLoop(E) {
  const H = hullSides(E), pts = [];
  pts.edge = new Set();
  if (!H.length) {   // (one image holds the others: its whole ellipse, two half arcs)
    const e = E[0];
    if (!(e.a > 0 && e.b > 0)) return pts;
    const A = arcPoint(ellArc(e, 0, 0), 0), B = arcPoint(ellArc(e, 0, 0), Math.PI);
    pts.push({ x: A.x, y: A.y, arc: ellArc(e, Math.PI, 2 * Math.PI) }, { x: B.x, y: B.y, arc: ellArc(e, 0, Math.PI) });
    return pts;
  }
  const m = H.length;
  for (let k = 0; k < m; k++) {
    const e = H[k], g = H[(k + m - 1) % m], d = ((((e.t - g.t) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) || 2 * Math.PI;
    pts.edge.add(pts.length);
    (pts.pair = pts.pair || {})[pts.length] = [e.i, e.j];   // (the edge's two ellipses, as indices into E)
    const P = ellArcTo(E[e.i], g.t, d);   // (round e.i's image from the last edge's end to this edge's start)
    pts.push({ x: e.p.x, y: e.p.y, arc: P.arc }, { x: e.q.x, y: e.q.y });
  }
  return pts;
}
// (the old SAMPLED hull outline: only the green envelopes' tracing (Debug, cleared outlines) reads points and edge indices)
function hullLoopSampled(E, tol = ARC_TOL) {
  const H = hullSides(E), pts = [];
  pts.edge = new Set();
  // (BY TOLERANCE, 2026-12-02: was 12 points per radian whatever the size; the skin's path, about 3900 points, cost most of its
  // fill: an arc step of normal angle d on an ellipse is off its chord by at most rho d^2 / 8, rho <= a^2 / b, so d is kept under
  // sqrt(8 ARC_TOL / rho))
  const per = (e) => { const a = Math.max(e.a, e.b), b = Math.max(Math.min(e.a, e.b), 1e-6); return Math.min(ARC_STEPS_MAX, 1 / Math.sqrt((8 * tol * b) / (a * a))); };
  if (!H.length) { const m = Math.max(8, Math.ceil(2 * Math.PI * per(E[0]))); for (let k = 0; k < m; k++) pts.push(ellipsePoint(E[0], (k / m) * 2 * Math.PI)); return pts; }
  for (let k = 0; k < H.length; k++) {
    const e = H[k], f = H[(k + 1) % H.length], d = ((((f.t - e.t) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) || 2 * Math.PI;
    pts.edge.add(pts.length);
    (pts.pair = pts.pair || {})[pts.length] = [e.i, e.j];   // (the edge's two ellipses, as indices into E)
    pts.push(e.p, e.q);
    const m = Math.max(2, Math.ceil(d * per(E[e.j])));
    for (let s = 1; s < m; s++) pts.push(ellipsePoint(E[e.j], e.t + (d * s) / m));
  }
  return pts;
}
// The distance from point a to the segment p q.
const ON_BLUE_PX = 1;
function segDist(a, p, q) {
  const dx = q.x - p.x, dy = q.y - p.y, l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((a.x - p.x) * dx + (a.y - p.y) * dy) / l2)) : 0;
  return Math.hypot(a.x - p.x - t * dx, a.y - p.y - t * dy);
}
// Whether q lies inside the closed polygon L (any shape: nonzero winding) by more than eps from its outline.
function insidePoly(L, q, eps) {
  let w = 0;
  for (let k = 0; k < L.length; k++) {
    const a = L[k], b = L[(k + 1) % L.length];
    if (segDist(q, a, b) < eps) return false;
    if (a.y <= q.y) { if (b.y > q.y && (b.x - a.x) * (q.y - a.y) - (q.x - a.x) * (b.y - a.y) > 0) w++; }
    else if (b.y <= q.y && (b.x - a.x) * (q.y - a.y) - (q.x - a.x) * (b.y - a.y) < 0) w--;
  }
  return w !== 0;
}
// Whether q lies inside the convex loop (hullLoop's order) by more than eps from every edge.
function insideConvex(L, q, eps) {
  let area = 0;
  for (let k = 0; k < L.length; k++) { const a = L[k], b = L[(k + 1) % L.length]; area += a.x * b.y - b.x * a.y; }
  const sg = area > 0 ? 1 : -1;
  for (let k = 0; k < L.length; k++) {
    const a = L[k], b = L[(k + 1) % L.length], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy);
    if (l < 1e-9) continue;
    if ((sg * (dx * (q.y - a.y) - dy * (q.x - a.x))) / l < eps) return false;
  }
  return true;
}
// The key of a picked `away` side: its pair and its away vector (rig.js resolves the same joints to the same vector).
const sideKey = (a, b, w) => `${a}|${b}|${w.x.toFixed(4)},${w.y.toFixed(4)},${w.z.toFixed(4)}`;
export function innerTangents(A, B) {
  // (ADAPTIVE, as hullSides: f = h_A(t) + h_B(t + PI) has f'' = rho_A + rho_B - f and |f'| <= |c_A - c_B| + a_A + a_B, so an
  // interval whose ends have the same sign holds no root when min |f| > M dt^2 / 8; else halved, down to HULL_FINE, then bisected)
  const f = (t) => ellipseSupport(A, t) + ellipseSupport(B, t + Math.PI), out = [];
  const aA = Math.max(A.a, A.b), aB = Math.max(B.a, B.b);
  const rho = (aA * aA) / Math.max(Math.min(A.a, A.b), HULL_THIN) + (aB * aB) / Math.max(Math.min(B.a, B.b), HULL_THIN);
  const lip = Math.hypot(A.center.x - B.center.x, A.center.y - B.center.y) + aA + aB;
  const walk = (t0, t1, f0, f1) => {
    const dt = t1 - t0;
    if ((f0 < 0) === (f1 < 0)) {
      const m = Math.min(Math.abs(f0), Math.abs(f1)), M = rho + Math.max(Math.abs(f0), Math.abs(f1)) + lip * dt;
      if (m > (M * dt * dt) / 8 || dt < HULL_MIN) return;
    } else if (dt < HULL_FINE) {
      let lo = t0, hi = t1, flo = f0;
      for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2, fm = f(m); if ((fm < 0) === (flo < 0)) { lo = m; flo = fm; } else hi = m; }
      const t = (lo + hi) / 2;
      out.push({ p: ellipsePoint(A, t), q: ellipsePoint(B, t + Math.PI) });
      return;
    }
    const tm = (t0 + t1) / 2, fm = f(tm);
    walk(t0, tm, f0, fm); walk(tm, t1, fm, f1);
  };
  const step = (2 * Math.PI) / HULL_COARSE;
  let f0 = f(0);
  for (let n = 1; n <= HULL_COARSE; n++) { const f1 = f(n * step); walk((n - 1) * step, n * step, f0, f1); f0 = f1; }
  return out;
}
// CHARTS (2026-12-06, the user: no stand-ins; a ring or ball off screen still exists, its lines too). The model scene's lines and
// fills are built from the parts' screen images (ellipses), which need every part wholly IN FRONT of the eye. A blue line is the
// image of a plane through the eye tangent to both parts, so it is the same whatever image plane it is drawn on (tangency is
// projective). So an OBJECT (a foot, a shin, a knee, a thigh) with a part at or behind the eye's plane is built on a CHART: the
// image plane of a camera at the same eye turned just far enough (from the real one toward the object) for all its parts to lie
// in front, where everything has its exact image; each point it makes is then carried to the real screen by the homography
// between the two image planes (the rays are the same), cut where its ray reaches the eye's plane (CHART_CLIP: rays that far
// off land some hundred view widths away, so nothing on screen is cut). Nothing is replaced by anything else.
// A part's MARGIN for a view direction f: its nearest point's depth along f over its center's distance (about the sine of the
// angle it stays in front of the eye's plane): an object takes the real camera while every part has CHART_MU; parts get images
// from CHART_IMG.
const CHART_MU = 0.05, CHART_IMG = 0.04, CHART_CLIP = 0.01, CHART_MIN = 1e-3;
export function partMargin(O, ring, E, f) {
  const dx = O.center.x - E.x, dy = O.center.y - E.y, dz = O.center.z - E.z, d = Math.hypot(dx, dy, dz) || 1e-12;
  let ext;
  if (ring) ext = O.radius * Math.hypot(f.x * O.u.x + f.y * O.u.y + f.z * O.u.z, f.x * O.v.x + f.y * O.v.y + f.z * O.v.z);
  else if (O.axes) { let q = 0; for (const [u, a] of O.axes) { const k = f.x * u.x + f.y * u.y + f.z * u.z; q += k * k * a * a; } ext = Math.sqrt(q); }
  else ext = O.radius;
  return (f.x * dx + f.y * dy + f.z * dz - ext) / d;
}
const unit3v = (a) => { const l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };
const cross3v = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot3v = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
// A part's BOUNDING radius (a ring's, a ball's, an ellipsoid's largest semi-axis): its margin is at least f . d / |d| - that / |d|
const boundOf = (O, ring) => (ring || !O.axes ? O.radius : Math.max(...O.axes.map(([, a]) => a)));
// The best direction for parts ([[O, ring]]) seen from E, IN CLOSED FORM (2026-12-10, the user: no sampling or iterating where the
// shapes' own formulas do): the exact optimum of their bounding margins (maxMinCap: one, two or three of them fix it), parts the eye
// is inside the bounding sphere of left out (`keep` 1 - s above it); null when none is left
function aimOf(parts, E, keep = 0, first = null) {
  const cons = [];
  parts.forEach(([O, ring], idx) => {
    const dx = O.center.x - E.x, dy = O.center.y - E.y, dz = O.center.z - E.z, D = Math.hypot(dx, dy, dz);
    if (!(D > 1e-9)) return;
    const sv = boundOf(O, ring) / D;
    if (1 - sv > keep) cons.push({ d: { x: dx / D, y: dy / D, z: dz / D }, s: sv, idx });
  });
  // (WARM START (2026-12-10): the parts that fixed last frame's optimum first; the incremental solve then meets every other part
  // already satisfied, one test each. The optimum is unique: the same answer)
  if (first && first.length) { const F = new Set(first); cons.sort((a, b) => (F.has(b.idx) ? 1 : 0) - (F.has(a.idx) ? 1 : 0)); }
  const S = maxMinCap(cons);
  if (!S) return null;
  const act = [];
  for (const c of cons) if (Math.abs(S.f.x * c.d.x + S.f.y * c.d.y + S.f.z * c.d.z - c.s - S.t) < 1e-9) act.push(c.idx);
  return { f: S.f, act };
}
function bestAim(parts, E, keep = 0) { const A = aimOf(parts, E, keep); return A ? A.f : null; }
// The chart for an object's parts ([[O, ring]]): null when the real camera will do, false when none exists (the eye inside it, or
// all round it), else its basis: the given one turned about F x g toward the best direction g by the LEAST angle that gives every
// part CHART_MU (it grows from 0 as a part nears the eye's plane, so the chart turns smoothly and is the given camera the moment
// it can be). EXACT (2026-12-10): g the best of the closed-form optimum of the parts' bounding margins (bestAim) and the plain
// candidates (their mean direction, each, each pair's mean), by the exact margins; the turn the least root, over all parts, of
// margin(a) = want, each a quartic in tan(a / 2) (a part's margin along the turn: (p cos a + q sin a - ext) / D, ext^2 a quadratic
// form in cos a, sin a for a ring or an ellipsoid, a constant for a ball), checked at each root. Before: 300 supergradient steps
// and 40 bisections
export function chartFor(parts, E, basis) {
  const F = basis.forward, m = (f) => { let v = Infinity; for (const [O, ring] of parts) v = Math.min(v, partMargin(O, ring, E, f)); return v; };
  const m0 = parts.length ? m(F) : Infinity;
  if (m0 >= CHART_MU) return null;
  const dirs = parts.map(([O]) => unit3v({ x: O.center.x - E.x, y: O.center.y - E.y, z: O.center.z - E.z }));
  const cands = [bestAim(parts, E), unit3v(dirs.reduce((a, u) => ({ x: a.x + u.x, y: a.y + u.y, z: a.z + u.z }), { x: 0, y: 0, z: 0 })), ...dirs].filter(Boolean);
  for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) cands.push(unit3v({ x: dirs[i].x + dirs[j].x, y: dirs[i].y + dirs[j].y, z: dirs[i].z + dirs[j].z }));
  let g = cands[0], mg = -Infinity;
  for (const c of cands) { const v = m(c); if (v > mg) { mg = v; g = c; } }
  // (the margin aimed at: CHART_MU, or less when no direction gives that much (the eye right beside a long part: the shin from
  // the knee pit, a few units off it, spans nearly half the view round the eye; requiring CHART_MU dropped it). Any convex set of
  // parts the eye is outside of lies in front of some plane through it, so only an eye inside (or all but touching) finds none)
  if (!(mg >= CHART_MIN)) return false;
  const want = Math.min(CHART_MU, 0.8 * mg);
  const th = Math.acos(Math.max(-1, Math.min(1, dot3v(F, g))));
  if (th < 1e-9) return null;
  const k = unit3v(cross3v(F, g)), G = cross3v(k, F);
  const rot = (v, a) => { const c = Math.cos(a), sn = Math.sin(a), kv = cross3v(k, v), kd = dot3v(k, v) * (1 - c); return { x: v.x * c + kv.x * sn + k.x * kd, y: v.y * c + kv.y * sn + k.y * kd, z: v.z * c + kv.z * sn + k.z * kd }; };
  // (each part's roots: f(a) = F cos a + G sin a; with t = tan(a / 2), (p cos a + q sin a - w)^2 = ext^2 times (1 + t^2)^2 is the
  // quartic below (L = al t^2 + be t + ga), ext^2 = A cos^2 + 2 B cos sin + C sin^2)
  const T = Math.tan(th / 2), as = [0, th];
  for (const [O, ring] of parts) {
    const dv = { x: O.center.x - E.x, y: O.center.y - E.y, z: O.center.z - E.z }, D = Math.hypot(dv.x, dv.y, dv.z);
    const p = dot3v(F, dv), q = dot3v(G, dv), w = want * D;
    let A = 0, B = 0, C = 0;
    const add = (u, s2) => { const u1 = dot3v(F, u), u2 = dot3v(G, u); A += s2 * u1 * u1; B += s2 * u1 * u2; C += s2 * u2 * u2; };
    if (ring) { add(O.u, O.radius * O.radius); add(O.v, O.radius * O.radius); }
    else if (O.axes) for (const [u, ax] of O.axes) add(u, ax * ax);
    else { A = C = O.radius * O.radius; }
    const al = -p - w, be = 2 * q, ga = p - w;
    for (const t of polyRealRoots([al * al - A, 2 * al * be + 4 * B, be * be + 2 * al * ga - 4 * C + 2 * A, 2 * be * ga - 4 * B, ga * ga - A])) if (t > 0 && t <= T) as.push(2 * Math.atan(t));
  }
  as.sort((x, y) => x - y);
  let hi = th;
  for (const a of as) { if (m(rot(F, a)) >= want * (1 - 1e-9)) { hi = a; break; } const a2 = Math.min(th, a + 1e-9); if (m(rot(F, a2)) >= want * (1 - 1e-9)) { hi = a2; break; } }
  return { right: rot(basis.right, hi), up: rot(basis.up, hi), forward: rot(F, hi), img: 0.8 * want };
}
// THE RIG CHART'S AIM from the eye E (2026-12-10): the direction giving all the rig's parts the most margin, IN CLOSED FORM
// (bestAim: the exact optimum of their bounding margins, fixed by one, two or three parts). Parts that could not get CHART_MU even
// looked straight at (the eye inside or right by their bounding sphere) are left out: no chart serves them, and one dragged the aim
// to itself (the eye in the foot: worst margin -2). The optimum moves continuously with the eye (one maximum), with kinks where the
// parts fixing it change. Tried first: the mean of the parts' directions (the toes' many balls pulled it to the feet: the legs'
// parts went on charts of their own twice as often); the soft minimum's maximum by gradient ascent (60 steps, 1.1 ms) then by Newton
// (5 - 8 steps, 0.3 - 0.6 ms), smooth but iterative. Cached per eye position and pose: a camera that only turns reuses it
function rigAim(r, E) {
  const C = r.aimMemo;
  if (C && C.of === r.balls && C.x === E.x && C.y === E.y && C.z === E.z) return C.f;
  const A = aimOf([...(r.balls || []).map((b) => [b, false]), ...(r.rings || []).map((g) => [g, true])], E, CHART_MU, C && C.of === r.balls ? C.act : null);
  const f = A ? A.f : null;
  r.aimMemo = { of: r.balls, x: E.x, y: E.y, z: E.z, f, act: A ? A.act : null };
  return f;
}
// The homography from a chart's image plane to the real screen (same eye, same persp): loops (closed, cut where their rays reach
// the eye's plane, Sutherland-Hodgman in homogeneous coordinates: the winding of every point left in front is kept) and polylines
// (open: each run in front); `scale(p)`: px per chart px at a chart point (for band widths)
function chartMap(cb, basis, persp) {
  const { s, cx, cy } = persp, R = basis.right, U = basis.up, F = basis.forward;
  const M = [dot3v(cb.right, R), dot3v(cb.up, R), dot3v(cb.forward, R), dot3v(cb.right, U), dot3v(cb.up, U), dot3v(cb.forward, U), dot3v(cb.right, F), dot3v(cb.up, F), dot3v(cb.forward, F)];
  const hom = (p) => { const x = (p.x - cx) / s, y = -(p.y - cy) / s; return { X: M[0] * x + M[1] * y + M[2], Y: M[3] * x + M[4] * y + M[5], Z: M[6] * x + M[7] * y + M[8] }; };
  const out = (h) => ({ x: cx + (s * h.X) / h.Z, y: cy - (s * h.Y) / h.Z });
  const cut = (a, b) => { const t = (CHART_CLIP - a.Z) / (b.Z - a.Z); return { X: a.X + (b.X - a.X) * t, Y: a.Y + (b.Y - a.Y) * t, Z: CHART_CLIP }; };
  // (ARCS (2026-12-09, exact lines): an arc whose whole ellipse stays in front of the clip maps to an ellipse arc (homographyEllipse:
  // the image of c + U cos t + V sin t is projective in (cos t, sin t, 1)), its range read from its mapped ends and middle; an arc
  // whose ellipse reaches the clip (its image no ellipse) is sampled there, its points clipped as any)
  const lin = (v) => { const x = v.x / s, y = -v.y / s; return { X: M[0] * x + M[1] * y, Y: M[3] * x + M[4] * y, Z: M[6] * x + M[7] * y }; };
  const mapArcH = (a) => {
    const Hc = hom(a.c), HU = lin(a.U), HV = lin(a.V);
    if (!(Hc.Z - Math.hypot(HU.Z, HV.Z) > CHART_CLIP)) return null;
    const row = (h, k) => [h(HU, k), h(HV, k), h(Hc, k)];
    const H = [row((q) => s * q.X + cx * q.Z), row((q) => -s * q.Y + cy * q.Z), row((q) => q.Z)];
    const e = homographyEllipse(H);
    if (!e) return null;
    // (a FLAT image (a ring seen edge on after the map: its minor axis rounds to 0) has no parameter to read (arcParam divides by
    // its area): its t0, t1 were NaN and the GPU dropped the whole part (2026-12-10, the user: shins flickering, pos -85, 223, 2,
    // yaw -5, pitch -67, knee 100). Such an arc, or any not finite, goes the exact conic way (homRuns) like an arc at the clip)
    const ar = Math.abs(e.U.x * e.V.y - e.U.y * e.V.x), sz = Math.max(Math.hypot(e.U.x, e.U.y), Math.hypot(e.V.x, e.V.y));
    if (!(ar > 1e-9 * sz * sz)) return null;
    const P = (t) => out(hom(arcPoint(a, t)));
    const m = arcThrough(e, P(a.t0), P((a.t0 + a.t1) / 2), P(a.t1));
    return Number.isFinite(m.t0) && Number.isFinite(m.t1) ? m : null;
  };
  // (L with its edges mapped: a point carries `m`, its mapped arc, where the arc maps whole; an arc whose ellipse reaches the clip
  // and every CONIC edge (2026-12-09: exact, no samples) go through `homRuns`: the edge as homogeneous control points under the
  // homography, cut exactly where it reaches the clip, each part an exact edge (`m`) on points with their real-screen `h`, marked
  // `keep` (on the clip or in front: never cut again); a gap behind the clip keeps one point there, so the clipping below cuts it)
  const hom3 = (q) => { const h = hom(q); return [s * h.X + cx * h.Z, -s * h.Y + cy * h.Z, h.Z]; };
  const expand = (L, closed) => {
    const o = [];
    for (let k = 0; k < L.length; k++) {
      const q = L[k], pv = L[(k + L.length - 1) % L.length], on = closed || k > 0, a = q.arc && on ? q.arc : null, z = q.bez && on ? q.bez : null;
      const m = a && mapArcH(a);
      if (m) { o.push({ x: q.x, y: q.y, m }); continue; }
      if (a || z) {
        const Qs = a ? arcHom(a.c, a.U, a.V, a.t0, a.t1, hom3) : [bezHom(pv, z, q, z.w, hom3)];
        const its = Qs.flatMap((Q) => homRuns(Q, CHART_CLIP));
        for (const it of its) {
          const hh = { X: (it.h[0] - cx * it.h[2]) / s, Y: -(it.h[1] - cy * it.h[2]) / s, Z: it.h[2] };   // (back to hom's frame)
          o.push({ hh, keep: it.in, scr: { x: it.x, y: it.y }, m: it.in && !it.start && it.edge ? it.edge : null });
        }
        if (!its.length || !its[its.length - 1].in) o.push({ x: q.x, y: q.y });   // (the edge ends behind the clip: its end point itself)
        continue;
      }
      o.push({ x: q.x, y: q.y });
    }
    return o;
  };
  const hOf = (q) => q.hh || hom(q);
  const outP = (q, h) => {
    const p = q.scr ? { x: q.scr.x, y: q.scr.y } : out(h);
    if (q.m) { if (q.m.arc) p.arc = q.m.arc; else if (q.m.bez) p.bez = q.m.bez; else if (q.m.c) p.arc = q.m; }
    return p;
  };
  const loop = (L) => {
    const X = expand(L, true), H = X.map(hOf), o = [];
    for (let k = 0; k < H.length; k++) {
      const k1 = (k + 1) % H.length, a = H[k], b = H[k1], ia = X[k].keep || a.Z >= CHART_CLIP, ib = X[k1].keep || b.Z >= CHART_CLIP;
      if (ia) o.push(outP(X[k], a));
      if (ia !== ib && !X[k].keep && !X[k1].keep) o.push(out(cut(a, b)));
    }
    if (L.tag) o.tag = L.tag;
    return o;
  };
  const line = (L) => {
    const X = expand(L, false), H = X.map(hOf), runs = [];
    let cur = null;
    for (let k = 0; k < H.length; k++) {
      const b = H[k], ib = X[k].keep || b.Z >= CHART_CLIP;
      if (k > 0) { const a = H[k - 1], ia = X[k - 1].keep || a.Z >= CHART_CLIP; if (ia !== ib) { if (ia) { if (!X[k - 1].keep) cur.push(out(cut(a, b))); runs.push(cur); cur = null; } else cur = X[k].keep ? null : [out(cut(a, b))]; } }
      if (ib) { if (cur) cur.push(outP(X[k], b)); else { const p = outP(X[k], b); delete p.arc; delete p.bez; cur = [p]; } }
    }
    if (cur) runs.push(cur);
    return runs.filter((q) => q.length > 1);
  };
  const scale = (p) => {
    const a = hom(p), b = hom({ x: p.x + 1, y: p.y }), c = hom({ x: p.x, y: p.y + 1 });
    if (!(a.Z >= CHART_CLIP && b.Z >= CHART_CLIP && c.Z >= CHART_CLIP)) return 0;
    const pa = out(a), pb = out(b), pc = out(c);
    return Math.sqrt(Math.abs((pb.x - pa.x) * (pc.y - pa.y) - (pb.y - pa.y) * (pc.x - pa.x)));
  };
  const point = (p) => { const h = hom(p); return h.Z >= CHART_CLIP ? out(h) : null; };
  // (an ellipse arc { e: { center, a, b, angle }, a0, a1 } (the Debug outlines): mapped exactly, or null where its ellipse reaches
  // the clip)
  const ellArc = ({ e, a0, a1 }) => {
    const ca = Math.cos(e.angle), sa = Math.sin(e.angle);
    const m = mapArcH({ c: e.center, U: { x: e.a * ca, y: e.a * sa }, V: { x: -e.b * sa, y: e.b * ca }, t0: a0, t1: a1 });
    if (!m) return null;
    const A = Math.hypot(m.U.x, m.U.y), Bv = Math.hypot(m.V.x, m.V.y);
    return { e: { center: m.c, a: A, b: Bv, angle: Math.atan2(m.U.y, m.U.x) }, a0: m.t0, a1: m.t1 };
  };
  // (the AFFINE map TANGENT to this homography at the box [x0, y0, x1, y1]'s center, or null when the box reaches the clip or the
  // two part by more than tol px somewhere in it. EXACT bound, no samples: with sigma = (Z(p) - Z0) / Z0 (linear in p), the
  // homography is H0 + J d / (1 + sigma) (d = p - center), so it parts from the tangent H0 + J d by |sigma| |J d| / (1 + sigma):
  // at most max |sigma| max |J d| / (1 + min sigma), each extreme at a corner (linear, or a norm of a linear map))
  const affine = (box, tol) => {
    const [x0, y0, x1, y1] = box;
    if (!(x1 >= x0 && y1 >= y0) || ![x0, y0, x1, y1].every(Number.isFinite)) return null;
    const c0 = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, h0 = hom(c0), hx = hom({ x: c0.x + 1, y: c0.y }), hy = hom({ x: c0.x, y: c0.y + 1 });
    const dX = { X: hx.X - h0.X, Y: hx.Y - h0.Y, Z: hx.Z - h0.Z }, dY = { X: hy.X - h0.X, Y: hy.Y - h0.Y, Z: hy.Z - h0.Z }, Z0 = h0.Z;
    if (!(Z0 > CHART_CLIP)) return null;
    const P0 = out(h0), z2 = Z0 * Z0;
    const a = (s * (dX.X * Z0 - h0.X * dX.Z)) / z2, b = (-s * (dX.Y * Z0 - h0.Y * dX.Z)) / z2, c = (s * (dY.X * Z0 - h0.X * dY.Z)) / z2, d = (-s * (dY.Y * Z0 - h0.Y * dY.Z)) / z2;
    let smax = 0, smin = Infinity, jmax = 0;
    for (const [ex, ey] of [[x0 - c0.x, y0 - c0.y], [x1 - c0.x, y0 - c0.y], [x0 - c0.x, y1 - c0.y], [x1 - c0.x, y1 - c0.y]]) {
      const sg = (dX.Z * ex + dY.Z * ey) / Z0;
      if (!(Z0 * (1 + sg) >= CHART_CLIP)) return null;
      smax = Math.max(smax, Math.abs(sg)); smin = Math.min(smin, sg); jmax = Math.max(jmax, Math.hypot(a * ex + c * ey, b * ex + d * ey));
    }
    if ((smax * jmax) / (1 + smin) > tol) return null;
    return { a, b, c, d, e: P0.x - a * c0.x - c * c0.y, f: P0.y - b * c0.x - d * c0.y };
  };
  // (an ELLIPSE { center, a, b, angle } mapped whole (exact: a conic's image under a homography), or null when it reaches the clip
  // or maps flat)
  const ellipse = (e) => {
    const ca = Math.cos(e.angle), sa = Math.sin(e.angle), Hc = hom(e.center), HU = lin({ x: e.a * ca, y: e.a * sa }), HV = lin({ x: -e.b * sa, y: e.b * ca });
    if (!(Hc.Z - Math.hypot(HU.Z, HV.Z) > CHART_CLIP)) return null;
    const row = (h) => [h(HU), h(HV), h(Hc)];
    const m = homographyEllipse([row((q) => s * q.X + cx * q.Z), row((q) => -s * q.Y + cy * q.Z), row((q) => q.Z)]);
    if (!m) return null;
    const a = Math.hypot(m.U.x, m.U.y), b = Math.hypot(m.V.x, m.V.y);
    return b > 1e-9 * a ? { center: { x: m.c.x, y: m.c.y }, a, b, angle: Math.atan2(m.U.y, m.U.x) } : null;
  };
  return { loop, line, scale, point, ellArc, affine, ellipse };
}
// The model scene's OBJECTS per rig (names, cached on it): each foot (its skin's balls and its leg border ring) and each SEGMENT
// (the parts its pieces name, plus each clear part's contact patch): these must be in front on its chart. `opt`: parts it uses
// when they are (none since the knee pit quads went, 2026-12-06).
function rigObjects(r) {
  if (r.objsOf === r.balls) return r.objs;
  const ballBy = {}, ringBy = {};
  for (const b of r.balls || []) ballBy[b.name] = b;
  for (const g of r.rings || []) ringBy[g.name] = g;
  const clr = (n) => { const O = ballBy[n] || ringBy[n]; return O && O.clear; };
  const skinNames = [...new Set((r.skin || []).flatMap((g) => (Array.isArray(g) ? g : [])))];
  const objs = [];
  for (const sd of ['L', 'R']) objs.push({ key: 'foot' + sd, names: new Set([...skinNames.filter((n) => n.endsWith(sd)), 'legBorder' + sd]), opt: new Set() });
  for (const S of r.segments || []) {
    const N = new Set([...(S.parts || []), ...(S.ends || [])]), opt = new Set();
    for (const P of S.pieces) {
      for (const k of ['between', 'hull']) if (P[k]) P[k].forEach((n) => N.add(n));
      if (P.patch) N.add(P.patch);
    }
    for (const Z of [N, opt]) for (const n of [...Z]) { const c = clr(n); if (c && c.patch) Z.add(c.patch); }
    for (const n of N) opt.delete(n);
    objs.push({ key: S.name, names: N, opt });
  }
  // EVERY SOLID HAS AN OWNER OBJECT (2026-12-09, the user: lines kept vanishing whenever a new body part began). A pair's line is
  // built only by a job holding both its parts' images: the real camera, or the chart of an object it lies in. Objects were listed
  // by hand (feet, leg segments), so a solid in none of them (the lower torso) or across two (a cheek to the thigh's top ring) was
  // built by no job once a part needed a chart (the eye near it): its lines vanished. Now each solid is owned by the first object
  // holding all its pairs' parts, else it is an object of its own (`solid`): built whole on its chart like any object.
  // (A midline curve needs none: a 3D curve projected point by point is exact on any camera.) Those are Debug lines only so far (`debugOnly`: no chart sought with Debug off).
  const solidOwner = {};
  for (const S of r.solids || []) {
    if (!S.sides) continue;
    const N = new Set();
    for (const q of S.sides) { N.add(q.a); N.add(q.b); for (const n of q.hull || []) N.add(n); }
    const O = objs.find((o) => [...N].every((n) => o.names.has(n)));
    if (O) { solidOwner[S.name] = O.key; continue; }
    const key = 'solid:' + S.name;
    objs.push({ key, names: N, opt: new Set(), solid: S.name, debugOnly: true });
    solidOwner[S.name] = key;
  }
  r.solidOwner = solidOwner;
  // (WHAT AN OBJECT DRAWS REACHES PAST ITS PARTS (2026-12-10, the user: shapes flickering in and out): a BENT side bulges off its
  // chord, at most (L / 2) tan(turn) at its apex, the curve about BULGE_K of that; the chord is within the parts' sphere (L <= 2 R),
  // so the drawn shape is within R (1 + BULGE_K tan(turn)). `grow` scales the object's culling sphere by that. The knee's curved
  // front (`bend: 'flex'`, its ends turned up to FLEX_TURN and joined to its neighbors' outlines) reached 560 px into the view while
  // the sphere of its two rings was already outside it: the knee vanished at once)
  for (const O of objs) {
    let g = 1;
    for (const S of r.solids || []) for (const q of S.sides || []) {
      if (!(O.names.has(q.a) || O.opt.has(q.a)) || !(O.names.has(q.b) || O.opt.has(q.b))) continue;
      const turn = q.bend === 'flex' ? FLEX_TURN : Math.max(Math.abs(+q.bend || 0), Math.abs(+q.innerBend || 0)) * Math.PI / 180;
      if (turn > 0) g = Math.max(g, 1 + BULGE_K * Math.tan(Math.min(turn, FLEX_TURN)), q.bend === 'flex' ? 2 : 1);   // (the knee's joins: about a quarter circle, R more)
    }
    O.grow = g;
  }
  r.objsOf = r.balls; r.objs = objs;
  return objs;
}
const BULGE_K = 0.45;   // (a bent side's apex height x this bounds its curve: the conic's middle is w / (1 + w) of the way, w <= 0.8)
// MODEL SCENE REUSE (buildIllusionFrame, `r.kept`): the tolerance (canvas px) and counts (tools: built / kept rigs since start).
const MODEL_REUSE_PX = 0.25;
export const modelReuse = { on: true, built: 0, kept: 0, objKept: 0, charts: [] };
// (per object (a foot, a segment) the image names its record depends on: its own parts, optional pairs and every object sharing a
// border ring with it (per-object reuse, buildIllusionFrame))
function depsOf(r) {
  const objs = rigObjects(r);
  if (r.depsMemo && r.depsMemo.of === objs) return r.depsMemo.map;
  const rings = new Set((r.rings || []).map((g) => g.name)), map = new Map();
  for (const O of objs) {
    const D = new Set([...O.names, ...(O.opt || [])]);
    for (const P of objs) if (P !== O && !P.debugOnly && [...O.names].some((n) => rings.has(n) && P.names.has(n))) for (const n of P.names) D.add(n);
    map.set(O.key, [...D]);
  }
  r.depsMemo = { of: objs, map };
  return map;
}
// The 2D affine map (least squares over the images' centers) from a kept rig's images to this frame's ({ a, b, c, d, e, f, flip }:
// x' = a x + c y + e, y' = b x + d y + f), or null when the images are not the same set or one mapped image is off this frame's by
// more than tol (design px) somewhere: supports compared at 8 angles (h = n . c + sqrt(n^T S n), the mapped S = A S A^T).
const REUSE_ANGLES = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);
function keptMap(K, ims, ringIms, tol) {
  const pairs = [];
  for (const [old, now] of [[K.ims, ims], [K.rings, ringIms]]) {
    let n = 0;
    for (const k in now) { const o = old[k]; if (!o) return null; pairs.push([o, now[k]]); n++; }
    for (const k in old) if (!(k in now)) return null;
  }
  const n = pairs.length;
  if (n < 3) return null;
  // (normal equations, centered: the map's linear part from the centered points, then the shift)
  let mx = 0, my = 0, ux = 0, uy = 0;
  for (const [o, e] of pairs) { mx += o.cx; my += o.cy; ux += e.center.x; uy += e.center.y; }
  mx /= n; my /= n; ux /= n; uy /= n;
  let sxx = 0, sxy = 0, syy = 0, tx = 0, ty = 0, vx = 0, vy = 0;
  for (const [o, e] of pairs) {
    const x = o.cx - mx, y = o.cy - my, X = e.center.x - ux, Y = e.center.y - uy;
    sxx += x * x; sxy += x * y; syy += y * y; tx += x * X; ty += y * X; vx += x * Y; vy += y * Y;
  }
  const det = sxx * syy - sxy * sxy;
  if (!(Math.abs(det) > 1e-12 * (sxx + syy) * (sxx + syy))) return null;
  const a = (tx * syy - ty * sxy) / det, c = (ty * sxx - tx * sxy) / det, b = (vx * syy - vy * sxy) / det, d = (vy * sxx - vx * sxy) / det;
  const M = { a, b, c, d, e: ux - a * mx - c * my, f: uy - b * mx - d * my, flip: a * d - b * c < 0 };
  const form = (e) => { const ca = Math.cos(e.angle), sa = Math.sin(e.angle), a2 = e.a * e.a, b2 = e.b * e.b; return [a2 * ca * ca + b2 * sa * sa, (a2 - b2) * ca * sa, a2 * sa * sa + b2 * ca * ca]; };
  for (const [o, e] of pairs) {
    const [P, Q, R] = form(o), [P1, Q1, R1] = form(e);
    // (A S A^T, A = [[a, c], [b, d]])
    const sP = a * a * P + 2 * a * c * Q + c * c * R, sQ = a * b * P + (a * d + b * c) * Q + c * d * R, sR = b * b * P + 2 * b * d * Q + d * d * R;
    const ox = M.a * o.cx + M.c * o.cy + M.e, oy = M.b * o.cx + M.d * o.cy + M.f;
    for (const [nx, ny] of REUSE_ANGLES) {
      const h0 = nx * ox + ny * oy + Math.sqrt(Math.max(0, sP * nx * nx + 2 * sQ * nx * ny + sR * ny * ny));
      const h1 = nx * e.center.x + ny * e.center.y + Math.sqrt(Math.max(0, P1 * nx * nx + 2 * Q1 * nx * ny + R1 * ny * ny));
      if (Math.abs(h1 - h0) > tol) return null;
    }
  }
  return M;
}
export function buildModelScene({ height = 300, pose = {}, build = {}, crowd = 1, spacing = 70 } = {}) {   // (pose, build: rig.js placeRig's; crowd: n x n rigs, `spacing` apart (tools))
  objects.length = 0;
  skipped = 0;
  terrain = null;
  groundEdit = null;
  sky.on = false;
  lamps.length = 0;
  rigs.length = 0;
  precomputeRig();   // (once: the hull members that never reach the outline; the loading screen runs it first)
  for (let i = 0; i < crowd; i++) for (let j = 0; j < crowd; j++) {
    const x = (i - (crowd - 1) / 2) * spacing, z = (j - (crowd - 1) / 2) * spacing;
    rigs.push(placeRig({ height, x, y: 0, z, yaw: crowd > 1 ? (i * 7 + j * 3) * 0.7 : 0, pose, build }));
  }
  tree = null;
}

// ?scene=patch: the floor patch's basic example (patch.js): a ring with a dome as its sheet curve, and one with a bowl.
export function buildPatchScene() {
  objects.length = 0;
  skipped = 0;
  terrain = null;
  groundEdit = null;
  sky.on = false;
  lamps.length = 0;
  objects.push(ringPatch({ c: { x: 500, y: 300, z: 0 }, a: 220, b: 160, angle: 0.4, height: 110, fill: '#7cb342' }));
  objects.push(ringPatch({ c: { x: 500, y: 300, z: 520 }, a: 180, b: 180, height: -70, fill: '#8d6e63' }));
  tree = null;
}

// ?scene=world: the stress world (world.js), sized by the panel's sliders.
export function buildWorldScene(opts) {
  objects.length = 0;
  terrain = null;
  lamps.length = 0;
  sky.on = true; sky.sunDisc = false;
  const built = buildWorld(opts);
  for (const o of built) if (!o.kind) o.shade = { r: Math.max(o.a.r, o.b.r) };   // capsules and tubes: stylized light
  objects.push(...built);
  skipped = built.skipped;   // shapes that found no free spot (world.js)
  tree = null;
}

const NEAR = 1;
// A floor patch reaching the eye's plane is cut at this depth (patch.js clipLoopNear): what is nearer is never on screen for ground
// seen from above (it is far below the view's bottom edge), and the cut keeps every drawn point well in front of the eye.
const NEAR_CUT = 8;
// Grass blades nearer than this are drawn whole (lit face too); farther, only their shade (the lit face melts into the ground).
const GRASS_FULL_D = 80;
const MIN_PX = 0.35;   // a shape whose screen box is smaller than this is not drawn
// OMISSION by relevant size (cull.js relSize: a thin shape's width, a round one's diameter), at its nearest depth, before any
// outline is built: under VANISH_PX (canvas px) it is not drawn; from there to FULL_PX it SHRINKS toward nothing (its radii, a
// sheet's sides, scaled by a smoothstep), so it fades out instead of popping. A tree node whose largest member is under VANISH_PX
// at its nearest point is skipped whole.
const VANISH_PX = 0.6, FULL_PX = 1.5;
const growOf = (px) => { const u = Math.max(0, Math.min(1, (px - VANISH_PX) / (FULL_PX - VANISH_PX))); return u * u * (3 - 2 * u); };
const TUBE_FADE = 0.3;   // tube light: the light's part across a stick under this eases toward half shade (setCrescents)
const OCCLUDER_PX = 40;   // a shape bigger than this on screen is added to the global mask (cull.js)
// A curved shape smaller than this on screen (its box's diagonal) is drawn simplified: a chain of capsules (curveChainSides), off
// by under half a pixel, instead of its exact outline (curve.js, 0.1-0.4 ms each). A chain of 16 capsules at 160 px: still far
// cheaper. With a margin: an exact shape turns simplified below 150 px, a simplified one exact above 170 px (o.exact), so a
// shape sitting at the cutover doesn't flip every frame.
const CURVE_EXACT_PX = 160, CURVE_MARGIN_PX = 10;
// An exact curved outline is kept (o.exactRef) until one of the object's bounding points, or the radius there, has moved this
// far on screen (canvas px) since it was built: an approximation, off by at most that much, rebuilt at once past it.
const REUSE_PX = 0.5;
// GROUND REUSE: a fully front-facing patch's screen shape is redrawn as its last built one under the affine map that carries its
// three corners to where they are now, while 4 check points of the surface (its edges' middles, its middle) land within
// PATCH_REUSE_PX canvas px of their true projections (a sliver between neighbors would show the ground
// underlay, not the sky); else it is rebuilt (and becomes the new reference).
const PATCH_REUSE_PX = 0.25;

// A sheet shrunk toward its center by g (while it fades out): a panel's or disc's half-axes, a ribbon's width.
function shrunkSheet(o, g) {
  if (o.kind === 'panel' || o.kind === 'disc') return { ...o, e1: { x: o.e1.x * g, y: o.e1.y * g, z: o.e1.z * g }, e2: { x: o.e2.x * g, y: o.e2.y * g, z: o.e2.z * g } };
  if (o.kind === 'ribbon') return { ...o, a: { c: o.a.c, r: o.a.r * g }, b: { c: o.b.c, r: o.b.r * g } };
  return o;
}

// The static objects' tree and the movers, rebuilt after a scene build (null: stale).
let tree = null, skipped = 0, frameNo = 0;
// The scene's terrain (terrain.js), or null: its patches are picked per frame, at the coarsest level within TERRAIN_TOL_PX.
let terrain = null;
// The meadow's ground edit (meadow.js edit: dig / place a cube of the grid at the screen's center), or null.
let groundEdit = null, groundGrid = null, groundFn = null;
// The meadow's walkable ground for the walk mode (flyCamera.js): the drawn ground's height at x, z (land or water, edits included)
// and the grid's cube size, or null outside the meadow.
export const walkGround = () => (groundEdit && groundFn ? { height: groundFn, cube: groundGrid.cube } : null);
// The ground's edits ([["i,j,k", solid], ...], grid.js), for saving.
export const groundEdits = () => (groundGrid ? groundGrid.edits() : []);
export function editGround(action) {
  if (!groundEdit) return null;
  const eye = getCameraPosition(), t = camera.target;
  const d = { x: t.x - eye.x, y: t.y - eye.y, z: t.z - eye.z }, l = Math.hypot(d.x, d.y, d.z) || 1;
  return groundEdit(action, eye, { x: d.x / l, y: d.y / l, z: d.z / l });
}
// The scene's sky (sky.js): a gradient by the sun's height (meadow, world), with the sun's disc (meadow: the world has a sun shape).
const sky = { on: false, sunDisc: false };
export const sceneTerrain = () => terrain;   // for tools
// Grass on the terrain (grass.js); the Grass button.
export const grass = { on: true, tips: false, faces: true };   // tips: only the blades' shaded tips (a texture); faces: the face that differs from the ground (grass.js)
// The ground's SILHOUETTE: the sides of floor patches beyond which no ground is drawn. Contour arcs (no `edge` tag: where the
// surface turns away), and stretches of patch edges whose neighbor is not drawn there (it faces away from the eye at that point: a
// crest's crease between two triangles) or that have none (the terrain's border). The edge is the same curve in both patches, so
// along a stretch of it the neighbor's facing g is quadratic: its roots give the exact sub-stretches.
// GRASS EDGE: TUFTS of grass planted in the world, seen where they poke out past the silhouette. One tuft per TUFT_CELL cell, at a
// jittered point (a hash of the cell), standing on the DRAWN ground there (the run's patch's sheet curve; across a crest edge, the
// neighbor's), its tip TUFT_ASPECT x R up (x 0.7-1.3 by the tuft; R = TUFT_R x cell, the tuft's half-width). For the tufts within
// TUFT_REACH (x, z) of a run, the tip is projected and, if it lands past the outline (toward the sky), a spike is drawn from the
// outline up to it, VERTICAL (along world up on screen, whatever the outline's slant): its foot where the tuft's vertical meets the
// outline, its base along the outline (R wide each way at the tuft's depth, TUFT_DOWN_PX into the ground). So a tuft just behind a crest sticks up over it and one on the slope in front peeks over its top, by the real geometry:
// the spikes rise and sink exactly as fast as the hill turns toward or away from the eye, and keep their world size (narrower with
// distance). A tuft shows at all only once its full height on screen, from its distance, is over TUFT_SHOW_LINES standard lines
// (config.js LINE_PX, design px: the texture width the grass tips use), growing in up to TUFT_FULL_LINES: near crests only. Fades, all smooth: that one, by distance
// from the run (a window 1 - (d / REACH)^2, squared, so none pops in at the reach), and a spike under SPIKE_VANISH_PX past the
// outline is flat, full from SPIKE_FULL_PX.
// SHADE BORDERS (`shade`): the lit / shade cut inside a patch (edge 'cut', shadow.js; shores too) sprouts the same tufts. Both
// parts hold the cut; each takes only the tufts on its own side whose ground point is on the near side of the cut on screen, so the
// part lower on screen (nearer, from where the eye is) sprouts, in its own tone, over the other: lit grass over the shade behind
// it, or shade grass over the lit ground behind it, switching as the eye moves. Water grows none.
// Each run's spikes are one piece (one loop each) in the tone of the ground piece it lies on, drawn right after its patch.
export const silhouette = { on: true, spikes: true, shade: true };
// GROUND SHADE PER PIXEL (a GPU backend, webgl2.js): the meadow is built without shade / lamp parts and each ground pixel finds its
// own world point (its view ray against its patch's sheet curve) and its tone there: the sun's shade field, the movers' shadows (a
// ray toward the sun against each capsule), the lamps' bands. Set before the scene is built (main.js, from the backend).
export const groundShade = { pixel: false };
// A loop's turn in (x, z): twice its signed area (> 0 counterclockwise), from its pieces sampled; once per loop.
const turnCache = new WeakMap();
function loopTurn(loop) {
  let a = turnCache.get(loop);
  if (a !== undefined) return a;
  const pts = [];
  for (const pc of loop) { const n = pc.kind === 'line' ? 1 : 8; for (let j = 0; j < n; j++) pts.push(pieceAt(pc, j / n)); }
  a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.z - q.x * p.z; }
  turnCache.set(loop, a);
  return a;
}
const TUFT_CELL = 2.4, TUFT_R = 0.6, TUFT_ASPECT = 3.0, TUFT_DOWN_PX = 1.5, TUFT_REACH = 6;
// NEAR ONLY: a tuft shows once its full height on screen is over TUFT_SHOW_LINES standard lines (LINE_PX), full at TUFT_FULL_LINES
// (6 / 12: from about 290 units away, full by about 145, at the default zoom); far crests have none.
const TUFT_SHOW_LINES = 6, TUFT_FULL_LINES = 12;
const SPIKE_VANISH_PX = 1, SPIKE_FULL_PX = 3;
const RUN_SEG_PX = 16;   // a run is a polyline of chords about this long on screen (the spikes' base line)
const smooth01 = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
const hash2 = (i, j, L) => {   // 0..1 from a cell
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(L + 1, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const spikeStats = { pieces: 0, points: 0, tufts: 0, ms: 0 };
const edgeKey = (E) => {
  const a = `${E[0].x.toFixed(3)},${E[0].z.toFixed(3)}`, b = `${E[1].x.toFixed(3)},${E[1].z.toFixed(3)}`;
  return a < b ? a + '|' + b : b + '|' + a;
};
// a patch's edge keys, once per patch (its edges are fixed; an edit builds new patches)
const edgeKeysOf = (o) => (o.edgeKeysFor === o.edges ? o.edgeKeys : ((o.edgeKeysFor = o.edges), (o.edgeKeys = o.edges.map((E) => (E ? edgeKey(E) : null)))));
// ... and as small integers (one per distinct edge, interned once per patch), so the frame's edge table is arrays, not a string map
const edgeIdMap = new Map(), edgeSlot = [], edgeStamp = [];
let edgeFrame = 0;
const edgeIdsOf = (o) => (o.edgeIdsFor === o.edges ? o.edgeIds : ((o.edgeIdsFor = o.edges), (o.edgeIds = edgeKeysOf(o).map((k) => {
  if (k === null) return -1;
  let id = edgeIdMap.get(k);
  if (id === undefined) { id = edgeIdMap.size; edgeIdMap.set(k, id); edgeSlot.push(undefined); edgeStamp.push(0); }
  return id;
}))));
const dist3 = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

// The spikes of the tufts near one run (world polyline P) -> a piece, or null. groundY(x, z): the drawn ground's height there.
// keep(x, z): which tufts may sprout (shade borders: the part's own side); baseBelow: only tufts whose own ground point is on the
// near side of the line on screen (a tuft already past it would show in the other part's area, in its own tone: no contrast).
// toneOf(x, z, y): each tuft's own fill from its ground point (per-pixel ground shade: the field there, as the ground's shader), the
// spikes grouped by it into one piece each; else every spike in `fill`. Returns [pieces] or null.
function tuftPiece(P, fill, projectPoint, fit, groundY, keep = null, baseBelow = false, toneOf = null) {
  const Q = P.map(projectPoint);
  if (Q.some((q) => !(q.scale > 0))) return null;
  let smax = 0;
  for (const q of Q) smax = Math.max(smax, q.scale);
  const R = TUFT_R * TUFT_CELL, c = TUFT_CELL, S = TUFT_REACH;
  if (TUFT_ASPECT * R * 1.3 * smax * 1.2 <= TUFT_SHOW_LINES * LINE_PX) return null;   // every tuft too small from here (+ the reach's margin)
  const groups = new Map();
  let sides = null;
  const tri = (a, b, cc) => {
    const ar = (b.x - a.x) * (cc.y - a.y) - (b.y - a.y) * (cc.x - a.x);
    const [p, q, r] = ar < 0 ? [a, cc, b] : [a, b, cc];
    sides.push({ ...line(p, q), ci: 4, move: sides.length > 0 }, { ...line(q, r), ci: 4 }, { ...line(r, p), ci: 4 });
  };
  for (let s = 0; s + 1 < P.length; s++) {
    const A = P[s], B = P[s + 1], dx = B.x - A.x, dz = B.z - A.z, l2 = dx * dx + dz * dz;
    if (!(l2 > 1e-12)) continue;
    const qa = Q[s], qb = Q[s + 1];
    const sx_ = qb.x - qa.x, sy_ = qb.y - qa.y, sl = Math.hypot(sx_, sy_);
    if (!(sl > 1e-9)) continue;
    const tx = sx_ / sl, ty = sy_ / sl;   // the chord on screen and its normal toward the sky (screen up of world up at A)
    const qu = projectPoint({ x: A.x, y: A.y + 1, z: A.z });
    let nx = -ty, ny = tx;
    if (nx * (qu.x - qa.x) + ny * (qu.y - qa.y) < 0) { nx = -nx; ny = -ny; }
    // Only the cells whose tuft can lie in the chord's band (t in [0, 1), within S of it in x, z: a rectangle): per column, the
    // rectangle's z extent over the x the column's tufts can take (jitter 0.1-0.9 of the cell), from its corners and its sides'
    // crossings of the column's two lines. The tests below are unchanged: this only skips cells that fail them.
    const l = Math.sqrt(l2), px = (-dz / l) * S, pz = (dx / l) * S;
    const RX = [A.x + px, B.x + px, B.x - px, A.x - px], RZ = [A.z + pz, B.z + pz, B.z - pz, A.z - pz];
    const i0 = Math.floor((Math.min(RX[0], RX[1], RX[2], RX[3]) - 0.9 * c) / c), i1 = Math.floor((Math.max(RX[0], RX[1], RX[2], RX[3]) - 0.1 * c) / c);
    for (let i = i0; i <= i1; i++) {
      const xa = (i + 0.1) * c, xb = (i + 0.9) * c;
      let zlo = Infinity, zhi = -Infinity;
      for (let k = 0; k < 4; k++) {
        const x0 = RX[k], z0 = RZ[k], x1 = RX[(k + 1) & 3], z1 = RZ[(k + 1) & 3];
        if (x0 >= xa && x0 <= xb) { if (z0 < zlo) zlo = z0; if (z0 > zhi) zhi = z0; }
        if ((x0 - xa) * (x1 - xa) < 0) { const z = z0 + ((z1 - z0) * (xa - x0)) / (x1 - x0); if (z < zlo) zlo = z; if (z > zhi) zhi = z; }
        if ((x0 - xb) * (x1 - xb) < 0) { const z = z0 + ((z1 - z0) * (xb - x0)) / (x1 - x0); if (z < zlo) zlo = z; if (z > zhi) zhi = z; }
      }
      if (!(zhi >= zlo)) continue;
      const j0 = Math.floor((zlo - 0.9 * c) / c - 1e-9), j1 = Math.floor((zhi - 0.1 * c) / c + 1e-9);
      for (let j = j0; j <= j1; j++) {
      const sx = (i + 0.1 + 0.8 * hash2(i, j, 0)) * c, sz = (j + 0.1 + 0.8 * hash2(j, i, 17)) * c;
      const t = ((sx - A.x) * dx + (sz - A.z) * dz) / l2;   // each tuft to the chord it lies beside (unclamped)
      if (t < 0 || t >= 1) continue;
      const ex = A.x + dx * t - sx, ez = A.z + dz * t - sz, d2 = ex * ex + ez * ez;
      if (d2 >= S * S) continue;
      if (keep && !keep(sx, sz)) continue;
      // the real tuft: its tip TUFT_ASPECT x R above its own ground point
      const h = TUFT_ASPECT * R * (0.7 + 0.6 * hash2(i, j, 33)), y = groundY(sx, sz);
      const tip = projectPoint({ x: sx, y: y + h, z: sz }), base = projectPoint({ x: sx, y, z: sz });
      if (!(tip.scale > 0) || !(base.scale > 0)) continue;
      // SIZE GATE, from distance alone: none while the tuft's full height on screen is under TUFT_SHOW_LINES standard lines, grown in
      // by TUFT_FULL_LINES
      const wt = smooth01(((h * tip.scale) / LINE_PX - TUFT_SHOW_LINES) / (TUFT_FULL_LINES - TUFT_SHOW_LINES));
      if (wt <= 0) continue;
      if (baseBelow && (base.x - qa.x) * nx + (base.y - qa.y) * ny > 0) continue;
      // VERTICAL: world up on screen at the tuft (U); its foot is where the vertical through the tip meets the chord's line,
      // qa + a T + lam U = tip, and lam (> 0) is how far the tip stands past the outline along U
      const ul = Math.hypot(tip.x - base.x, tip.y - base.y);
      if (!(ul > 1e-9)) continue;
      const ux = (tip.x - base.x) / ul, uy = (tip.y - base.y) / ul;
      if (ux * nx + uy * ny <= 0) continue;
      const det = tx * uy - ty * ux;
      if (Math.abs(det) < 0.2) continue;   // the outline nearly vertical on screen: a spike would run along it
      const rx = tip.x - qa.x, ry = tip.y - qa.y, a = (rx * uy - ry * ux) / det;
      let out = (tx * ry - ty * rx) / det;
      if (out <= 0) continue;
      const win = 1 - d2 / (S * S);
      out *= wt * win * win;   // a window in x, z (no tuft pops in at its edge) and the size gate's fade
      const opx = out * fit;
      if (opx < SPIKE_VANISH_PX) continue;
      out *= smooth01((opx - SPIKE_VANISH_PX) / (SPIKE_FULL_PX - SPIKE_VANISH_PX));
      const w = R * tip.scale, down = TUFT_DOWN_PX / fit;
      const fx = qa.x + tx * a, fy = qa.y + ty * a;   // the foot on the chord
      // WIND (wind.js): the tuft tilted at its ground point (keeping its height) moves its tip on screen by (wdx, wdy); the spike is
      // placed as without wind (the same foot, base, gates: its base stays on the line) and only SHEARED, its tip moved by the part
      // of that shift its visible height is of the tuft's (out / ul). (Placing it from the tilted tip slid its foot along the outline,
      // off the chord's ends, and pushed its base sideways instead of into the ground: spikes came loose from their line.)
      let wdx = 0, wdy = 0;
      if (frameSway) {
        const [lx, lz] = frameSway(sx, sz), th = Math.hypot(lx, lz);
        if (th > 1e-6) {
          const k = (h * Math.sin(th)) / th, tl = projectPoint({ x: sx + lx * k, y: y + h * Math.cos(th), z: sz + lz * k });
          if (tl.scale > 0) { wdx = ((tl.x - tip.x) * out) / ul; wdy = ((tl.y - tip.y) * out) / ul; }
        }
      }
      const tf = toneOf ? toneOf(sx, sz, y) : fill;
      sides = groups.get(tf);
      if (!sides) groups.set(tf, (sides = []));
      tri({ x: fx - tx * w - ux * down, y: fy - ty * w - uy * down }, { x: fx + ux * out + wdx, y: fy + uy * out + wdy },
        { x: fx + tx * w - ux * down, y: fy + ty * w - uy * down });
      spikeStats.tufts++;
      }
    }
  }
  if (!groups.size) return null;
  return [...groups].map(([tf, sd]) => ({ sides: sd, fill: tf, colors: SIDE_COLORS, spike: true }));
}
// pix (per-pixel ground shade): { F, cut(o), tone(base, x, y, z) }: the shade borders come from cut(o) (the patch's lit / shade
// parts, computed for the tufts only), every tuft takes its tone from tone() at its ground point.
// The shade field's border inside patch o (a triangle), as world polylines [{ x, z }]: the contour depth = eps of the field (the
// same bilinear read the ground's shader shades by), traced by MARCHING SQUARES on a grid of BORDER_STEP over the triangle's box
// (each cell's crossings by linear interpolation along its sides; a saddle cell split by its center), the segments whose middle
// lies in the triangle chained into polylines.
const BORDER_STEP = 3;
function fieldBorder(o, F) {
  const [A, B, C] = o.loop.map((pc) => ({ x: pc.a.x + o.ox, z: pc.a.z + o.oz }));
  const x0 = Math.min(A.x, B.x, C.x), x1 = Math.max(A.x, B.x, C.x), z0 = Math.min(A.z, B.z, C.z), z1 = Math.max(A.z, B.z, C.z);
  const nx = Math.max(1, Math.ceil((x1 - x0) / BORDER_STEP)), nz = Math.max(1, Math.ceil((z1 - z0) / BORDER_STEP));
  const hx = (x1 - x0) / nx, hz = (z1 - z0) / nz, eps = F.grid.eps;
  const v = new Float64Array((nx + 1) * (nz + 1));
  let pos = 0, neg = 0;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const d = F.at(x0 + i * hx, z0 + j * hz) - eps; v[j * (nx + 1) + i] = d; if (d > 0) pos++; else neg++; }
  if (!pos || !neg) return [];
  const side = (p, q, r) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const s0 = side(A, B, C);
  const inTri = (p) => side(A, B, p) * s0 >= 0 && side(B, C, p) * s0 >= 0 && side(C, A, p) * s0 >= 0;
  const segs = [];
  const at = (i, j) => v[j * (nx + 1) + i];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
    const X = x0 + i * hx, Z = z0 + j * hz;
    // crossings on the cell's 4 sides (bottom, right, top, left), as points with a key shared by the neighbor cell
    const cr = [];
    const edge = (va, vb, pa, pb, key) => { if ((va > 0) !== (vb > 0)) { const t = va / (va - vb); cr.push({ x: pa.x + (pb.x - pa.x) * t, z: pa.z + (pb.z - pa.z) * t, key }); } };
    const P00 = { x: X, z: Z }, P10 = { x: X + hx, z: Z }, P11 = { x: X + hx, z: Z + hz }, P01 = { x: X, z: Z + hz };
    edge(a, b, P00, P10, `h${i},${j}`); edge(b, c, P10, P11, `v${i + 1},${j}`); edge(c, d, P11, P01, `h${i},${j + 1}`); edge(d, a, P01, P00, `v${i},${j}`);
    if (cr.length === 2) segs.push([cr[0], cr[1]]);
    else if (cr.length === 4) {   // a saddle: pair by the center's sign
      const m = (a + b + c + d) / 4;
      if ((m > 0) === (a > 0)) { segs.push([cr[0], cr[1]], [cr[2], cr[3]]); } else { segs.push([cr[0], cr[3]], [cr[1], cr[2]]); }
    }
  }
  const kept = segs.filter(([p, q]) => inTri({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }));
  // chain by the shared crossing keys
  const ends = new Map();
  kept.forEach((sg, k) => { for (const e of sg) (ends.get(e.key) || ends.set(e.key, []).get(e.key)).push(k); });
  const used = new Uint8Array(kept.length), lines = [];
  for (let k0 = 0; k0 < kept.length; k0++) {
    if (used[k0]) continue;
    used[k0] = 1;
    const line = [kept[k0][0], kept[k0][1]];
    for (const dir of [1, 0]) {   // grow from the last point, then from the first
      for (;;) {
        const endP = dir ? line[line.length - 1] : line[0], next = (ends.get(endP.key) || []).find((k) => !used[k]);
        if (next === undefined) break;
        used[next] = 1;
        const [p, q] = kept[next], far = p.key === endP.key ? q : p;
        if (dir) line.push(far); else line.unshift(far);
      }
    }
    lines.push(line);
  }
  return lines;
}
function silhouetteEdges(shapes, eye, projectPoint, fit, persp, pix = null) {
  spikeStats.pieces = spikeStats.points = spikeStats.tufts = 0;
  const fr = ++edgeFrame;   // the shapes holding each edge this frame: edgeSlot[id] (s, or [s1, s2]) where edgeStamp[id] === fr
  const edgeAt = (id) => (id >= 0 && edgeStamp[id] === fr ? edgeSlot[id] : undefined);
  for (const s of shapes) if (s.o.kind === 'patch' && s.o.edges && s.pieces) for (const id of edgeIdsOf(s.o)) {
    if (id < 0) continue;
    const t = edgeAt(id);
    edgeStamp[id] = fr;
    if (t === undefined) edgeSlot[id] = s; else if (t !== s) edgeSlot[id] = [t, s];
  }
  const wholly = (t) => { const p0 = t.pieces[0]; return !!(p0.M || (p0.ref || p0).flat); };   // drawn whole: flat, or reused (front-facing)
  const screenLen = (A, B) => { const a = projectPoint(A), b = projectPoint(B); return a.scale > 0 && b.scale > 0 ? Math.hypot(b.x - a.x, b.y - a.y) : -1; };
  for (const s of shapes) {
    const o = s.o;
    if (o.kind !== 'patch' || !s.pieces || !s.pieces.length || !(s.pieces[0].ref || s.pieces[0]).floor) continue;
    // too far for any tuft: tuftPiece's own size gate, with the patch's nearest depth (its bound's) for every run's points
    if (silhouette.spikes && s.near > 0 && (TUFT_ASPECT * TUFT_R * TUFT_CELL * 1.3 * 1.2 * persp.s) / s.near <= TUFT_SHOW_LINES * LINE_PX) continue;
    const spikes = [];
    let curBase;
    const own = (x, z) => liftLocal(o, x - o.ox, z - o.oz).y;
    const toneOf = pix ? (x, z, y) => pix.tone(curBase, x, y, z) : null;
    const emit = (P, fill, groundY = own, keep = null, baseBelow = false, tone = toneOf) => {
      if (!silhouette.spikes) return;
      const sps = tuftPiece(P, fill, projectPoint, fit, groundY, keep, baseBelow, tone);
      spikeStats.points += P.length;
      if (sps) for (const sp of sps) { spikes.push(sp); spikeStats.pieces++; }
    };
    // A SHADE BORDER (or a shore) of a part's loop: the part sprouts tufts from its own side (stretch ua..ub of cut piece pc), shown
    // where they poke past the border on screen. also(x, z): a further test for a tuft (per-pixel mode: none on water).
    const cutTufts = (loop, pc, ua, ub, fill, tone = toneOf, also = null) => {
      const W = (u) => { const q = pieceAt(pc, u); return liftLocal(o, q.x, q.z); };
      const len = screenLen(W(ua), W(ub));
      if (len < 0) return;
      const n = Math.max(1, Math.min(64, Math.ceil((pc.kind === 'arc' ? 1.3 : 1) * len / RUN_SEG_PX))), P = [];
      for (let i = 0; i <= n; i++) P.push(W(ua + ((ub - ua) * i) / n));
      // the part's side of the border: its loop's interior lies left of the piece's direction when the loop turns
      // counterclockwise in (x, z); tested against the nearest chord of the run
      const ccw = loopTurn(loop) > 0;
      const keep = (x, z) => {
        if (also && !also(x, z)) return false;
        let best = Infinity, side = true;
        for (let i = 0; i + 1 < P.length; i++) {
          const A = P[i], B = P[i + 1], dx = B.x - A.x, dz = B.z - A.z, l2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / l2)), ex = A.x + dx * t - x, ez = A.z + dz * t - z, d2 = ex * ex + ez * ez;
          if (d2 < best) { best = d2; side = (dx * (z - A.z) - dz * (x - A.x) > 0) === ccw; }
        }
        return side;
      };
      emit(P, fill, own, keep, true, tone);
    };
    for (const p of s.pieces) {
      const r = p.ref || p, loop = r.loop, fill = p.fill;
      curBase = r.base;   // (the spikes' base color, for a per-pixel ground shade)
      if (!loop || r.water) continue;   // (no grass on water)
      for (const sd of r.sides) {
        if (sd.edge === undefined) {   // a contour side: points on the conic
          if (p.M) continue;
          if (sd.cl && r.G) {
            const len = screenLen(liftLocal(o, sd.cl[0].x, sd.cl[0].z), liftLocal(o, sd.cl[1].x, sd.cl[1].z));
            if (len < 0) continue;
            emit(contourWorld(o, r.G, sd.cl[0], sd.cl[1], Math.max(1, Math.min(7, Math.ceil(Math.log2((1.3 * len) / RUN_SEG_PX + 1))))), fill);
          } else if (sd.ring && sd.ua !== undefined) {
            const [A, B] = ringWorld(o, sd.ring, sd.ua, sd.ub, 1), len = screenLen(A, B);
            if (len < 0) continue;
            emit(ringWorld(o, sd.ring, sd.ua, sd.ub, Math.max(2, Math.min(64, Math.ceil((1.3 * len) / RUN_SEG_PX)))), fill);
          }
          continue;
        }
        if (sd.edge === 'cut' && silhouette.shade && sd.piece !== undefined && loop[sd.piece]) {
          cutTufts(loop, loop[sd.piece], Math.min(sd.ua, sd.ub), Math.max(sd.ua, sd.ub), fill);
          continue;
        }
        if (!Number.isInteger(sd.edge) || sd.piece === undefined || !o.edges || !o.edges[sd.edge]) continue;
        const pc = loop[sd.piece];
        if (!pc || pc.kind !== 'line') continue;
        const W = (u) => { const q = pieceAt(pc, u); return liftLocal(o, q.x, q.z); };
        const l = edgeAt(edgeIdsOf(o)[sd.edge]), N = Array.isArray(l) ? (l[0] === s ? l[1] : l[0]) : l === s ? null : l;
        const ua = Math.min(sd.ua, sd.ub), ub = Math.max(sd.ua, sd.ub), runs = [];
        if (N && !N.pieces.length) runs.push([ua, ub]);   // a neighbor selected but drawing nothing: it faces away, a crest
        else if (!N) {
          // the terrain's BORDER: grass only where the patch's ground lies below the edge on screen (seen from outside the terrain, the
          // ground is above its border: spikes would point into the ground and their bases poke out below the edge as dark teeth).
          // (Not for a crest: the ground there is seen edge-on, so the test point lands on the edge itself and the sign is noise.)
          const um = (ua + ub) / 2, qm = pieceAt(pc, um), M = liftLocal(o, qm.x, qm.z);
          const lx = qm.x + (o.mid.x - o.ox - qm.x) * 0.05, lz = qm.z + (o.mid.z - o.oz - qm.z) * 0.05;
          const pM = projectPoint(M), pI = projectPoint(liftLocal(o, lx, lz)), pU = projectPoint({ x: M.x, y: M.y + 1, z: M.z });
          if (!(pM.scale > 0) || (pI.x - pM.x) * (pU.x - pM.x) + (pI.y - pM.y) * (pU.y - pM.y) > 0) continue;
          runs.push([ua, ub]);
        }
        else if (!wholly(N)) {
          // g of N along the stretch: a quadratic through three samples; the runs where it is <= 0
          const g0 = facingAt(N.o, eye, W(ua)), gh = facingAt(N.o, eye, W((ua + ub) / 2)), g1 = facingAt(N.o, eye, W(ub));
          const a = 2 * (g1 - 2 * gh + g0), b = 4 * gh - 3 * g0 - g1;   // g(v) = a v^2 + b v + g0, v in [0, 1]
          const cuts = [0];
          if (Math.abs(a) > 1e-12 * (Math.abs(b) + Math.abs(g0) + 1e-300)) {
            const d = b * b - 4 * a * g0;
            if (d > 0) { const q = Math.sqrt(d); cuts.push((-b - q) / (2 * a), (-b + q) / (2 * a)); }
          } else if (Math.abs(b) > 1e-300) cuts.push(-g0 / b);
          // (0 kept: filtered out with the roots, the stretch before the first root was never tested, and a crest there had no spikes)
          const vs = [0, ...new Set(cuts.filter((v) => v > 0 && v < 1)), 1].sort((x, y) => x - y);
          for (let i = 0; i + 1 < vs.length; i++) {
            const vm = (vs[i] + vs[i + 1]) / 2;
            if (a * vm * vm + b * vm + g0 <= 0) runs.push([ua + (ub - ua) * vs[i], ua + (ub - ua) * vs[i + 1]]);
          }
        }
        for (const [u0, u1] of runs) {
          const len = screenLen(W(u0), W(u1));
          if (len < 0) continue;
          const n = Math.max(1, Math.min(64, Math.ceil(len / RUN_SEG_PX))), P = [];
          for (let i = 0; i <= n; i++) P.push(W(u0 + ((u1 - u0) * i) / n));
          // tufts on the far side of the edge stand on the neighbor's ground
          const E0 = W(0), E1 = W(1), ex = E1.x - E0.x, ez = E1.z - E0.z, sideOf = (x, z) => ex * (z - E0.z) - ez * (x - E0.x) > 0;
          const mine = sideOf(o.mid.x, o.mid.z), No = N && N.o;
          emit(P, fill, No ? (x, z) => (sideOf(x, z) === mine ? own(x, z) : liftLocal(No, x - No.ox, z - No.oz).y) : own);
        }
      }
    }
    // per-pixel ground shade: the patch is drawn whole, so its shade borders come from its parts computed for the tufts alone
    // (each part's cut, in that part's tone: the lit side's tufts over the shade, the shade side's over the lit ground)
    // per-pixel ground shade: the shade border drawn is the field's own (the ground's shader reads it per pixel), so the tufts stand
    // on THAT line: the field's contour traced in the patch (pix.border, world polylines), the shade side's tufts in the shade tone
    // and the lit side's in the lit tone, each side told by the field at the tuft. (Standing them on the geometric split's cut, which
    // only approximates the border, put their bases inside the shade or the lit ground wherever the cut missed it.)
    if (pix && silhouette.shade && silhouette.spikes) {
      const lines = pix.border(o);
      if (lines.length) {
        curBase = o.fill;
        for (const shadeSide of [true, false]) {
          const tone = (x, z, y) => pix.tone(curBase, x, y, z, shadeSide);
          const keep = (x, z) => pix.shaded(x, z) === shadeSide && (!pix.dry || pix.dry(x, z));
          for (const L of lines) {
            const W = L.map((p) => liftLocal(o, p.x - o.ox, p.z - o.oz));
            // a run of chords about RUN_SEG_PX long on screen (the traced line has a point every cell)
            const P = [W[0]];
            for (let i = 1; i < W.length; i++) {
              const len = screenLen(P[P.length - 1], W[i]);
              if (i === W.length - 1 || len < 0 || len >= RUN_SEG_PX) P.push(W[i]);
            }
            if (P.length >= 2) emit(P, null, own, keep, true, tone);
          }
        }
      }
    }
    if (spikes.length) s.pieces = s.pieces.concat(spikes);
  }
}

const TERRAIN_TOL_PX = 0.5;   // canvas px


// Draws one frame at time t (seconds, for the movers) with Canvas 2D; returns its stats.
export function renderIllusion(ctx, canvas, opts = {}) {
  return drawIllusion2D(ctx, canvas, buildIllusionFrame(canvas, opts));
}

// An OVOID (a disc with `ovoid`: the figures' mittens; its c, e1, e2 only bound it): egg.js. g: its growth (relative size).
function ovoidOf(o, projector, g = 1) {
  const H = o.ovoid;
  return ovoidSides(H.M, H.a, H.w, H.n, H.A1 * g, H.A2 * g, H.Bw * g, H.Bn * g, projector, H.ball && { c: H.ball.c, r: H.ball.r * g });
}

// An egg-shaped stick (`egg`: { at, B }, world units: its widest circle's distance from a along a -> b and its half-width; it
// closes onto its ends as balls of radius a.r, b.r): egg.js.
function eggOf(o, projector, g = 1) {
  const A = o.a.c, Bp = o.b.c, dx = Bp.x - A.x, dy = Bp.y - A.y, dz = Bp.z - A.z, L = Math.hypot(dx, dy, dz) || 1;
  const u = { x: dx / L, y: dy / L, z: dz / L }, E = o.egg, at = Math.min(E.at, 0.9 * L);
  const M = { x: A.x + u.x * at, y: A.y + u.y * at, z: A.z + u.z * at };
  return eggSides(M, u, E.B * g, at, L - at, o.a.r * g, o.b.r * g, projector);
}

// A shape's sides split into loops (a side with `move` starts one), a loop's signed area (y down; arcs sampled), a loop reversed.
function splitLoops(sides) {
  const out = [];
  let cur = null;
  sides.forEach((sd, i) => { if (i === 0 || sd.move) out.push((cur = [])); cur.push(sd); });
  return out;
}
function loopArea(L) {
  const pts = [];
  for (const sd of L) {
    if (sd.kind === 'line') pts.push(sd.from);
    else for (let k = 0; k < 4; k++) pts.push(pointOnEllipse(sd.e, sd.t0 + (sd.t1 - sd.t0) * k / 4));
  }
  let A = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; A += p.x * q.y - q.x * p.y; }
  return A / 2;
}
const loopsWound = (sides) => splitLoops(sides).map(loopArea);
function reverseLoop(L) {
  return L.slice().reverse().map((sd) => {
    const { move, ...r } = sd;
    return sd.kind === 'line' ? { ...r, from: sd.to, to: sd.from } : { ...r, t0: sd.t1, t1: sd.t0 };
  });
}

// SOLIDS' ORDER. Mean depths mis-order a long stick against a short one (an arm across the torso, a figure beside a pole) and sticks
// meeting at a joint. For each pair of solids (straight capsules, balls: a = b) that overlap ON SCREEN, which is in front THERE:
// where they touch in 3D (a joint, a T junction), the depths a little way into each from the contact (3 radii, or the contact
// itself when it is in a stick's middle), a ball covering a joint at its center winning; apart in 3D, the depths at their closest
// points on screen. Pairs come from a sweep over the screen boxes. Then a solid that must cover one drawn LATER is only DEFERRED
// to right after it (never moved earlier, so never before the ground patch it stands on; other shapes keep their places);
// a cycle is drawn in the list's order.
function orderSolids(shapes, projectPoint, depthOf) {
  const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y, z: p.z - q.z }), dot = (p, q) => p.x * q.x + p.y * q.y + (p.z || 0) * (q.z || 0);
  const lerp = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t });
  // closest points of segments P0 P1 and Q0 Q1 (2D or 3D): params s, t
  const closest = (P0, P1, Q0, Q1) => {
    const d1 = sub(P1, P0), d2 = sub(Q1, Q0), r = sub(P0, Q0);
    const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
    let s = 0, t = 0;
    if (a <= 1e-12 && e <= 1e-12) return [0, 0];
    if (a <= 1e-12) return [0, Math.max(0, Math.min(1, f / e))];
    const c = dot(d1, r);
    if (e <= 1e-12) return [Math.max(0, Math.min(1, -c / a)), 0];
    const b = dot(d1, d2), den = a * e - b * b;
    s = den > 1e-12 ? Math.max(0, Math.min(1, (b * f - c * e) / den)) : 0;
    t = (b * s + f) / e;
    if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / a)); } else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (b - c) / a)); }
    return [s, t];
  };
  const idx = [];
  shapes.forEach((s, i) => { const o = s.o; if (!s.blade && !s.prebuilt && !s.nearCut && !s.body && !o.kind && !o.bend && o.a && o.b && s.pieces && s.pieces.length && s.box && depthOf(o.a.c) > NEAR && depthOf(o.b.c) > NEAR) idx.push(i); });
  const n = idx.length;
  if (n < 2) return;
  const M = idx.map((i) => { const s = shapes[i];
    const o = s.o, A = o.a.c, B = o.b.c, len = Math.hypot(B.x - A.x, B.y - A.y, B.z - A.z), r = Math.max(o.a.r, o.b.r);
    const qa = projectPoint(A), qb = projectPoint(B);
    return { s, A, B, len, r, qa, qb, ball: len < 1e-6, z: (depthOf(A) + depthOf(B)) / 2 };
  });
  // the depth a little way into m from its contact at param u
  const into = (m, u) => {
    if (m.ball) return depthOf(m.A);
    const k = Math.min(0.5, (3 * m.r) / m.len), uu = u < k ? k : u > 1 - k ? 1 - k : u;   // near an end: moved inward
    return depthOf(lerp(m.A, m.B, uu));
  };
  // +1: a in front of b, -1: b in front, 0: no overlap on screen or no telling
  const front = (a, b) => {
    const [s2, t2] = closest(a.qa, a.qb, b.qa, b.qb);
    const pa = { x: a.qa.x + (a.qb.x - a.qa.x) * s2, y: a.qa.y + (a.qb.y - a.qa.y) * s2 }, pb = { x: b.qa.x + (b.qb.x - b.qa.x) * t2, y: b.qa.y + (b.qb.y - b.qa.y) * t2 };
    const ra = a.r * (a.qa.scale + (a.qb.scale - a.qa.scale) * s2), rb = b.r * (b.qa.scale + (b.qb.scale - b.qa.scale) * t2);
    if (Math.hypot(pa.x - pb.x, pa.y - pb.y) >= ra + rb) return 0;
    const [u, v] = closest(a.A, a.B, b.A, b.B), P = lerp(a.A, a.B, u), Q = lerp(b.A, b.B, v);
    let za, zb;
    if (Math.hypot(P.x - Q.x, P.y - Q.y, P.z - Q.z) < 0.5 * (a.r + b.r)) {   // touching in 3D
      if (a.ball !== b.ball) return a.ball ? 1 : -1;
      za = into(a, u); zb = into(b, v);
    } else { za = depthOf(lerp(a.A, a.B, s2)); zb = depthOf(lerp(b.A, b.B, t2)); }
    return Math.abs(za - zb) < 1e-9 ? 0 : za < zb ? 1 : -1;
  };
  // edges: before[k] = the solids k must be drawn after (behind it where they overlap), by a sweep over the boxes' x
  const before = M.map(() => []), byX = M.map((_, k) => k).sort((p, q) => M[p].s.box.x0 - M[q].s.box.x0);
  for (let a = 0; a < n; a++) {
    const i = byX[a], bi = M[i].s.box;
    for (let b = a + 1; b < n; b++) {
      const j = byX[b], bj = M[j].s.box;
      if (bj.x0 > bi.x1) break;
      if (bj.y0 > bi.y1 || bj.y1 < bi.y0) continue;
      const f = front(M[i], M[j]);
      if (f > 0) before[i].push(j); else if (f < 0) before[j].push(i);
    }
  }
  // deferral: walking the list, a solid waits until every solid behind it is out
  const kOf = new Map(idx.map((i, k) => [shapes[i], k])), left = before.map((b) => b.length), waiters = M.map(() => []);
  for (let k = 0; k < n; k++) for (const j of before[k]) waiters[j].push(k);
  const out = [], done = new Array(n).fill(false), waiting = new Set();
  const emit = (k) => {
    done[k] = true; out.push(M[k].s);
    const ready = [];
    for (const w of waiters[k]) if (--left[w] === 0 && waiting.has(w)) ready.push(w);
    ready.sort((p, q) => idx[p] - idx[q]);
    for (const w of ready) { waiting.delete(w); emit(w); }
  };
  let moved = false;
  for (const s of shapes) {
    const k = kOf.get(s);
    if (k === undefined) { out.push(s); continue; }
    if (left[k] === 0) emit(k); else { waiting.add(k); moved = true; }
  }
  if (!moved) return;
  for (const k of [...waiting].sort((p, q) => idx[p] - idx[q])) if (!done[k]) { waiting.delete(k); emit(k); }   // cycles
  shapes.length = 0; shapes.push(...out);
}

// THE FRAME: everything but the drawing, the same for every backend (Canvas 2D here, the GPU backends in src/gpu/): the shapes in
// draw order (back to front, each with its `pieces`), the movers' shadows (each drawn right after shape `last`), the sky's terms
// and the stats. Canvas size only matters through `fit` / `view`.
export function buildIllusionFrame(canvas, { darkMode = false, time = 0 } = {}) {
  const t0 = performance.now();
  frameSway = windAt(time);   // the wind this frame (wind.js): the blades' and the tufts' lean
  // The visible part of the design space (the canvas may be wider or taller than its aspect).
  const fit = Math.min(canvas.width / DESIGN_WIDTH, canvas.height / DESIGN_HEIGHT);
  const hw = canvas.width / 2 / fit, hh = canvas.height / 2 / fit;
  const view = { x0: DESIGN_WIDTH / 2 - hw, x1: DESIGN_WIDTH / 2 + hw, y0: DESIGN_HEIGHT / 2 - hh, y1: DESIGN_HEIGHT / 2 + hh };

  for (const o of objects) if (o.move) o.move(time);

  const camPos = getCameraPosition(), basis = computeViewBasis(camPos, camera.target);
  const projector = makeProjector(camPos, basis), { projectPoint } = projector;
  const depthOf = (p) => projector.toCamera(p).z;

  const stats = { objects: objects.length, skipped, drawn: 0, curved: 0, culled: 0, behind: 0, tiny: 0, occluded: 0, nodesSkipped: 0, simplified: 0, reused: 0, kept: 0, sheets: 0, seams: 0, flat: 0, shadows: 0, blades: 0, fullBlades: 0, specks: 0,
    buildMs: 0, drawMs: 0, curvedMs: 0, reusedGround: 0, backGround: 0, fills: 0 };
  if (!tree) {   // static objects in a tree, built once per scene
    tree = { root: buildBVH(objects.filter((o) => !o.move)), movers: objects.filter((o) => o.move) };
  }
  // An object's screen data, or null (counted in the stats) when it can't be drawn.
  const prep = (o) => {
    let pts = boundPoints(o), ra = o.a && o.a.r, rb = o.b && o.b.r;
    const rMax = boundRadius(o);
    // NEAR CLIP for a straight capsule with one end behind the eye: that end moved along it to just in front of the eye (its
    // radius interpolated), so the rest is drawn instead of the whole capsule dropped.
    if (!o.kind && !o.bend) {
      const za = depthOf(o.a.c), zb = depthOf(o.b.c), lim = NEAR + rMax + 1;
      if ((za <= lim) !== (zb <= lim)) {
        const t = (lim + 0.5 - za) / (zb - za), P = o.a.c, Q = o.b.c;
        const X = { x: P.x + (Q.x - P.x) * t, y: P.y + (Q.y - P.y) * t, z: P.z + (Q.z - P.z) * t }, rx = o.a.r + (o.b.r - o.a.r) * t;
        if (za <= lim) { pts = [X, Q]; ra = rx; } else { pts = [P, X]; rb = rx; }
      }
    }
    let depthSum = 0, zMin = Infinity, zMax = -Infinity;
    let crossing = false;
    for (const p of pts) {
      const z = depthOf(p);
      if (!(z > NEAR + rMax)) {   // reaches the eye's plane: not drawn (no near clip yet), except floor patches, cut there
        if (o.kind !== 'patch') { stats.behind++; return null; }
        crossing = true;
      }
      depthSum += z; zMin = Math.min(zMin, z); zMax = Math.max(zMax, z);
    }
    // Its width on screen at its nearest point (canvas px), from its relevant size alone.
    // (Ground never vanishes; a shape reaching the eye's plane is near: no test.)
    const rs = relSize(o), wpx = rs === Infinity || crossing ? Infinity : (rs * persp.s * fit) / zMin;
    if (wpx < VANISH_PX) { stats.tiny++; return null; }
    const grow = wpx >= FULL_PX ? 1 : growOf(wpx);
    if (crossing) {
      if (!(zMax > NEAR_CUT)) { stats.behind++; return null; }
      // Its screen box can't be projected: the whole view (so it is never culled, never hidden by the mask); its key: its points'
      // mean depth, kept in front of the eye.
      const proj = pts.filter((p) => depthOf(p) > NEAR).map(projectPoint);
      return { o, size: 1e9, proj, rMax, depth: Math.max(NEAR_CUT, depthSum / pts.length), near: Math.max(NEAR, zMin), far: zMax,
        box: { x0: view.x0 - pad, x1: view.x1 + pad, y0: view.y0 - pad, y1: view.y1 + pad }, nearCut: true };
    }
    // Screen box: each point's projection widened by the radius there.
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const proj = pts.map(projectPoint);
    for (const q of proj) {
      const w = rMax * q.scale;
      x0 = Math.min(x0, q.x - w); x1 = Math.max(x1, q.x + w); y0 = Math.min(y0, q.y - w); y1 = Math.max(y1, q.y + w);
    }
    if (x1 < view.x0 || x0 > view.x1 || y1 < view.y0 || y0 > view.y1) { stats.culled++; return null; }
    const size = Math.hypot(x1 - x0, y1 - y0);
    if (size < MIN_PX) { stats.tiny++; return null; }
    const s = { o, size, proj, rMax, depth: depthSum / pts.length, near: zMin - rMax, far: zMax + rMax, grow,
      box: { x0: x0 - pad, x1: x1 + pad, y0: y0 - pad, y1: y1 + pad } };
    if (!o.kind && !o.bend) {   // a capsule: its two screen circles (its sides and, if big, the mask); shrunk while fading
      s.c1 = { x: proj[0].x, y: proj[0].y, r: ra * proj[0].scale * grow };
      s.c2 = { x: proj[1].x, y: proj[1].y, r: rb * proj[1].scale * grow };
    }
    return s;
  };
  // Nearest first (nodes and objects in one heap by nearest depth), against the global mask (cull.js).
  const aa = 1.5 / fit, pad = aa + (strokes.on ? 6 : 0);   // a shape's antialiased edge (+ its border's reach) past its box
  const { persp } = projector, frustum = makeFrustum(persp, view), mask = makeMask(view), heap = new Heap();
  const pushNode = (n) => {
    const q = projector.toCamera(n.c);
    if (q.z + n.R <= NEAR) { stats.behind += n.count; return; }
    if (frustum.outside(q, n.R)) { stats.culled += n.count; return; }
    if (q.z - n.R > NEAR && (n.maxSize * persp.s * fit) / (q.z - n.R) < VANISH_PX) { stats.tiny += n.count; stats.nodesSkipped++; return; }
    heap.push(q.z - n.R, { node: n, q });
  };
  const pxScaleOf = (s) => s.proj.reduce((m, q) => Math.max(m, q.scale), 0);   // screen px per world unit at its nearest point
  const pushObject = (o) => { const s = prep(o); if (s) { heap.push(s.near, s); if (o.kind === 'patch') { o.prepS = s; o.prepFrame = frameNo; } } };
  frameNo++;
  let frameBlades = null;
  for (const o of tree.movers) pushObject(o);
  if (terrain) {
    const sel = selectTerrain(terrain, { toCamera: projector.toCamera, persp, frustum, tol: TERRAIN_TOL_PX / fit, stamp: frameNo, near: NEAR });
    stats.objects += sel.length; stats.terrain = sel.length;
    for (const o of sel) pushObject(o);
    if (grass.on && terrain.leafNodes) {   // blades from the patches' seeds (grass.js), near the eye only
      frameBlades = selectGrass(terrain, camPos, { F: light.on ? terrain.F : null, L: light.on ? light.dir : null,
        toCamera: projector.toCamera, projectPoint, persp, frustum, near: NEAR, fit, tips: grass.tips, faces: grass.faces, sway: frameSway });
      stats.grass = frameBlades.curved.length; stats.specks = frameBlades.triangles;
    }
  }
  if (tree.root) pushNode(tree.root);
  const shapes = [];
  while (heap.size) {
    const v = heap.pop();
    if (v.node) {
      const n = v.node;
      if (v.q.z - n.R > NEAR) {
        const b = sphereBox(persp, v.q, n.R);
        if (maskHides(mask, { x0: b.x0 - pad, x1: b.x1 + pad, y0: b.y0 - pad, y1: b.y1 + pad }, v.q.z - n.R)) {
          stats.occluded += n.count; stats.nodesSkipped++; continue;
        }
      }
      if (n.items) for (const o of n.items) pushObject(o);
      else for (const k of n.kids) pushNode(k);
      continue;
    }
    if (maskHides(mask, v.box, v.near)) { stats.occluded++; continue; }
    shapes.push(v);
    if (v.size > OCCLUDER_PX) {   // big enough to hide others: into the global mask (ribbons not yet: not convex)
      const o = v.o;
      if (v.c1) maskAddCapsule(mask, v.c1, v.c2, v.far, aa);
      else if (o.kind === 'panel' || o.kind === 'disc') maskAddConvex(mask, panelPolygon(o, projector), v.far, aa);
      else if (o.kind === 'quad') { const q = quadConvex(v.proj); if (q) maskAddConvex(mask, q, v.far, aa); }
      else if (!o.kind) maskAddTube(mask, o, projector, aa);
    }
  }
  // Blades go straight into the draw list (no visibility heap, mask or cache: they are many, small, and the mask hides nothing on
  // the ground): base and tip projected, the chain of capsules built at once (3 near, 1 far), the key their middle's depth.
  // Far blades: each patch's shade triangles as one shape (grass.js), drawn after the patch.
  const grassShade = (fill, p) => { const lf = lamps.length ? lampAt(p) : null; return lf ? lampTone(fill, shadeOf(fill), lf) : shadeOf(fill); };
  if (frameBlades) for (const g of frameBlades.specks) shapes.push({ o: g, size: 1, proj: [], depth: g.depth, prebuilt: true,
    pieces: [{ sides: g.sides, fill: g.lit ? litOf(g.host.patch.fill) : grassShade(g.host.patch.fill, g.host.patch.mid), alpha: g.alpha, colors: SIDE_COLORS }] });
  if (frameBlades) for (const b of frameBlades.curved) {
    const z = depthOf(b.mid);
    if (z <= NEAR) continue;
    const qa = projectPoint(b.base), qt = projectPoint(b.tip), size = Math.hypot(qt.x - qa.x, qt.y - qa.y);
    if (size < MIN_PX) { stats.tiny++; continue; }
    shapes.push({ o: b, size, proj: [qa, qt], depth: z, blade: true });
  }
  // A blade is drawn after the ground patch it stands on (the drawn level holding its finest patch): its key at most that patch's.
  for (const s of shapes) if (s.o.grass) {
    let nd = s.o.host;
    while (nd && nd.patch.sel !== frameNo) nd = nd.parent;
    const hs = nd && nd.patch.prepFrame === frameNo ? nd.patch.prepS : null;
    if (hs) s.depth = Math.min(s.depth, hs.depth - 1e-6);
    s.hostS = hs;
  }
  // Objects standing on the terrain (`onGround`: movers, poles) are drawn after the ground patch under their base, as blades are
  // (a big patch's mean depth can be nearer than an object on it): their key at most that patch's.
  if (terrain) {
    // the drawn triangles' corners (world x, z), gathered once only if something stands on the ground
    let tri = null, tn = 0, tS = null;
    const sg = (ax, az, bx, bz, x, z) => (bx - ax) * (z - az) - (bz - az) * (x - ax);
    for (const s of shapes) if (s.o.onGround) {
      if (!tri) {
        tri = new Float64Array(shapes.length * 6); tS = [];
        for (const g of shapes) {
          const o = g.o;
          if (o.kind !== 'patch' || o.loop.length !== 3 || o.loop.some((pc) => pc.kind !== 'line')) continue;
          for (let k = 0; k < 3; k++) { tri[6 * tn + 2 * k] = o.loop[k].a.x + o.ox; tri[6 * tn + 2 * k + 1] = o.loop[k].a.z + o.oz; }
          tS.push(g); tn++;
        }
      }
      const pts = boundPoints(s.o);
      let low = pts[0];
      for (const p of pts) if (p.y < low.y) low = p;
      const x = low.x, z = low.z;
      for (let k = 0; k < tn; k++) {
        const j = 6 * k;
        const d1 = sg(tri[j], tri[j + 1], tri[j + 2], tri[j + 3], x, z), d2 = sg(tri[j + 2], tri[j + 3], tri[j + 4], tri[j + 5], x, z);
        const d3 = sg(tri[j + 4], tri[j + 5], tri[j], tri[j + 1], x, z);
        if ((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)) continue;
        s.depth = Math.min(s.depth, tS[k].depth - 1e-6); break;
      }
    }
  }
  shapes.sort((p, q) => q.depth - p.depth);

  // A static object keeps its pieces while the camera (and the canvas) stays put.
  const camKey = [camPos.x, camPos.y, camPos.z, camera.target.x, camera.target.y, camera.target.z, camera.zoom, camera.fov,
    camera.orbitRadius, canvas.width, canvas.height, light.on, light.version].join(',');
  const tol = REUSE_PX / fit;   // design px
  const near = (ref, s) => ref.proj.length === s.proj.length && ref.proj.every((p, i) => {
    const q = s.proj[i];
    return Math.abs(p.x - q.x) <= tol && Math.abs(p.y - q.y) <= tol && Math.abs(p.scale - q.scale) * s.rMax <= tol;
  });
  // Stylized light (light.js), for objects with `shade: { r }`: TWO TONES, lit (the fill) or unlit (the shade crescent, the shape
  // minus itself moved toward the sun on screen by r (1 - cos th); th: between the sun and the view ray, r in world units at the
  // object's center), so a front lit object has a thin crescent, a side lit one half, a backlit one nearly all. No third tone (a
  // bright crescent toward the sun was dropped).
  const setCrescents = (o, pieces) => {
    o.shadeShift = null;   // this frame's crescent shift (screen), for the linked shade
    if (!light.on || !o.shade) { for (const p of pieces) p.crescents = null; return; }
    const pts = boundPoints(o), c = { x: 0, y: 0, z: 0 };
    for (const p of pts) { c.x += p.x / pts.length; c.y += p.y / pts.length; c.z += p.z / pts.length; }
    const lift = lamps.length ? lampAt(c) : null, shadeTone = (f) => (lift ? lampTone(f, shadeOf(f), lift) : shadeOf(f));
    // The sun down, or inside a hill's shadow: all of it in shade (a lamp's tone near one).
    if (light.dir.y <= 0 || (o.move && terrain && terrain.F && terrain.F.point && terrain.F.point(pts[0]))) {
      for (const p of pieces) { p.fill = shadeTone(o.fill); p.crescents = null; }
      return;
    }
    if (depthOf(c) <= NEAR + 1) { for (const p of pieces) p.crescents = null; return; }   // its middle behind the eye (near clip)
    const R = o.shade.r, q0 = projectPoint(c);
    let L = light.dir, k = 1;
    // TUBE light (`shade.tube`: the stick figure's limbs): a cylinder's shade line runs along its axis u wherever the light comes
    // from, so it is lit by the light's part across the axis (L - (L . u) u) and seen by the view's part across it: the crescent
    // is shifted ACROSS the stick on screen, never along it (a shift along a stick shaded nothing on it and its end cap a square
    // patch at a bent joint). Light nearly along the axis (its cross part under TUBE_FADE) eases toward half shade, so the side
    // doesn't jump as the cross part turns around.
    const tube = o.shade.tube && o.a && o.b ? { x: o.b.c.x - o.a.c.x, y: o.b.c.y - o.a.c.y, z: o.b.c.z - o.a.c.z } : null;
    let ux = 0, uy = 0, ul = 0;
    if (tube) {
      ul = Math.hypot(tube.x, tube.y, tube.z);
      if (ul > 1e-9) {
        const u = { x: tube.x / ul, y: tube.y / ul, z: tube.z / ul }, d = L.x * u.x + L.y * u.y + L.z * u.z;
        const P = { x: L.x - d * u.x, y: L.y - d * u.y, z: L.z - d * u.z }, pl = Math.hypot(P.x, P.y, P.z);
        if (pl > 1e-9) { L = { x: P.x / pl, y: P.y / pl, z: P.z / pl }; k = Math.min(1, pl / TUBE_FADE); }
        else k = 0;
        const qa = projectPoint(o.a.c), qb = projectPoint(o.b.c);
        ux = qb.x - qa.x; uy = qb.y - qa.y; ul = Math.hypot(ux, uy);
        if (ul > 1e-9) { ux /= ul; uy /= ul; }
        tube.u = u;
      }
    }
    const q1 = projectPoint({ x: c.x + L.x * R, y: c.y + L.y * R, z: c.z + L.z * R });
    let dx = q1.x - q0.x, dy = q1.y - q0.y;
    if (tube && ul > 1e-9) { const a = dx * ux + dy * uy; dx -= a * ux; dy -= a * uy; }   // across the stick on screen only
    const dl = Math.hypot(dx, dy) || 1, px = R * q0.scale;
    dx /= dl; dy /= dl;
    let vx = c.x - camPos.x, vy = c.y - camPos.y, vz = c.z - camPos.z;
    if (tube && tube.u) { const u = tube.u, d = vx * u.x + vy * u.y + vz * u.z; vx -= d * u.x; vy -= d * u.y; vz -= d * u.z; }
    const vl = Math.hypot(vx, vy, vz) || 1;
    const cos = -(L.x * vx + L.y * vy + L.z * vz) / vl * k, sh = px * (1 - cos);
    for (const p of pieces) p.crescents = [{ dx: dx * sh, dy: dy * sh, color: shadeTone(p.base ?? p.fill) }];
    o.shadeShift = { x: dx * sh, y: dy * sh, px, frame: frameNo };   // px: its radius on screen (the shift is 0 .. 2 px)
  };
  // Pieces: the shapes an object is drawn as, farthest first (one, except a sheet's faces). `keep`: kept for later frames, so
  // its path is recorded once (shape.js).
  const one = (o, sides) => (sides.length ? [{ sides, fill: litOf(o.fill), base: o.fill, colors: SIDE_COLORS, keep: !o.move }] : []);
  // Ground reuse (PATCH_REUSE_PX): the patch's 7 control points (3 corners, then the check points), world, cached on it.
  const reuseOn = !debug.on && !strokes.on && typeof Path2D !== 'undefined', ptol = PATCH_REUSE_PX / fit;
  const lightKey = light.on + ':' + light.version;
  const ctrlOf = (o) => {
    if (o.ctrl !== undefined) return o.ctrl;
    if (o.loop.length !== 3 || o.loop.some((pc) => pc.kind !== 'line')) return (o.ctrl = null);
    const L = (x, z) => ({ x: o.ox + x, y: o.oy + heightAt(o.q, x, z), z: o.oz + z, lx: x, lz: z });
    const c = o.loop.map((pc) => pc.a);
    return (o.ctrl = [L(c[0].x, c[0].z), L(c[1].x, c[1].z), L(c[2].x, c[2].z),
      L((c[0].x + c[1].x) / 2, (c[0].z + c[1].z) / 2), L((c[1].x + c[2].x) / 2, (c[1].z + c[2].z) / 2),
      L((c[2].x + c[0].x) / 2, (c[2].z + c[0].z) / 2), L((c[0].x + c[1].x + c[2].x) / 3, (c[0].z + c[1].z + c[2].z) / 3)]);
  };
  // The exact range over a triangle patch of g (patch.js: > 0 where its top faces the eye), a quadratic in x, z: its extremes
  // are at the corners, at each edge's own extreme (a parabola along it) or at its stationary point inside. [min, max].
  const gRange = (o, W) => {
    if (o.gFrame === frameNo) return o.gR;
    o.gFrame = frameNo;
    return (o.gR = gRangeOf(o, W));
  };
  const gRangeOf = (o, W) => {
    const [A, B, C, D, E, F] = o.q, ex = camPos.x - o.ox, ey = camPos.y - o.oy, ez = camPos.z - o.oz;
    const G3 = -(2 * A * ex + B * ez), G4 = -(B * ex + 2 * C * ez), G5 = ey - F - D * ex - E * ez;
    const g = (x, z) => A * x * x + B * x * z + C * z * z + G3 * x + G4 * z + G5;
    let lo = Infinity, hi = -Infinity;
    const see = (v) => { if (v < lo) lo = v; if (v > hi) hi = v; };
    for (let k = 0; k < 3; k++) {
      const p = W[k], q = W[(k + 1) % 3], dx = q.lx - p.lx, dz = q.lz - p.lz;
      see(g(p.lx, p.lz));
      const a2 = A * dx * dx + B * dx * dz + C * dz * dz;   // g(p + t d) = a2 t^2 + a1 t + g(p)
      if (Math.abs(a2) > 1e-12) {
        const a1 = 2 * A * p.lx * dx + B * (p.lx * dz + p.lz * dx) + 2 * C * p.lz * dz + G3 * dx + G4 * dz, t = -a1 / (2 * a2);
        if (t > 0 && t < 1) see(g(p.lx + t * dx, p.lz + t * dz));
      }
    }
    const det = 4 * A * C - B * B;   // inside: 2A x + B z + G3 = 0, B x + 2C z + G4 = 0
    if (Math.abs(det) > 1e-12) {
      const x = (B * G4 - 2 * C * G3) / det, z = (B * G3 - 2 * A * G4) / det;
      const s1 = (W[1].lx - W[0].lx) * (z - W[0].lz) - (W[1].lz - W[0].lz) * (x - W[0].lx);
      const s2 = (W[2].lx - W[1].lx) * (z - W[1].lz) - (W[2].lz - W[1].lz) * (x - W[1].lx);
      const s3 = (W[0].lx - W[2].lx) * (z - W[2].lz) - (W[0].lz - W[2].lz) * (x - W[2].lx);
      if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) see(g(x, z));
    }
    return [lo, hi];
  };
  const frontAll = (o) => gRange(o, o.ctrl)[0] > 0;   // its top seen everywhere (no contour across it)
  // The reused pieces (each { M, ref }) or null.
  const reusePatch = (o, s, W, Q) => {
    const R = o.ref;
    if (!R || R.parts !== o.parts || R.light !== lightKey) return null;
    const P = R.Q;
    // affine M with M(P_k) = Q_k, k = 0..2
    const ux = P[1].x - P[0].x, uy = P[1].y - P[0].y, vx = P[2].x - P[0].x, vy = P[2].y - P[0].y, det = ux * vy - uy * vx;
    if (!(Math.abs(det) > 1e-6)) return null;
    const qx1 = Q[1].x - Q[0].x, qy1 = Q[1].y - Q[0].y, qx2 = Q[2].x - Q[0].x, qy2 = Q[2].y - Q[0].y;
    const a = (qx1 * vy - qx2 * uy) / det, c = (qx2 * ux - qx1 * vx) / det, b = (qy1 * vy - qy2 * uy) / det, d = (qy2 * ux - qy1 * vx) / det;
    const e = Q[0].x - a * P[0].x - c * P[0].y, f = Q[0].y - b * P[0].x - d * P[0].y;
    for (let k = 3; k < 7; k++) {
      const x = a * P[k].x + c * P[k].y + e, y = b * P[k].x + d * P[k].y + f;
      if (Math.abs(x - Q[k].x) > ptol || Math.abs(y - Q[k].y) > ptol) return null;
    }
    const M = { a, b, c, d, e, f };
    return R.pieces.map((p) => ({ ref: p, M, fill: p.fill, sides: p.sides }));
  };
  for (const s of shapes) {
    if (s.prebuilt) continue;   // far grass: built already
    if (s.blade) {   // grass: built after its ground patch (drawn before it), so whether that patch shows its crest is known
      const hs = s.hostS;
      if (hs && hs.pieces && hs.sil === undefined) hs.sil = hs.pieces.some((p) => p.sides.some((sd) => sd.ci === 4));
      // its lit face only where it can show: near the eye, or on the ground's outline
      const full = !grass.tips && !s.o.faces && (s.o.dist < GRASS_FULL_D || !!(hs && hs.sil));
      s.pieces = bladePieces(s.o, projector, grassShade(s.o.ground ?? s.o.fill, s.o.mid), SIDE_COLORS, full, grass.tips).pieces;
      if (grass.tips || grass.faces) for (const p of s.pieces) { const a = (p.alpha ?? 1) * s.o.alpha; if (a < 1) p.alpha = a; }   // fading: translucent
      if (s.pieces.length) { stats.blades++; if (full) stats.fullBlades++; }
      continue;
    }
    const o = s.o, curved = !o.kind && o.bend;
    if (curved && o.simple) o.exact = false;   // grass: always the chain
    else if (curved) {   // exact or simplified, with the margin
      if (o.exact === undefined) o.exact = s.size >= CURVE_EXACT_PX;
      else if (o.exact && s.size < CURVE_EXACT_PX - CURVE_MARGIN_PX) o.exact = false;
      else if (!o.exact && s.size > CURVE_EXACT_PX + CURVE_MARGIN_PX) o.exact = true;
    }
    let pieces;
    const g = s.grow ?? 1, fading = g < 1;
    const sh = fading && o.kind && o.kind !== 'quad' && o.kind !== 'patch' ? shrunkSheet(o, g) : o;
    if ((!o.move || o.idle) && !s.nearCut && !fading && o.cache && o.cache.key === camKey) { pieces = o.cache.pieces; stats.reused++; }   // (idle: a mover that didn't move, the player's figure standing)
    else if (o.kind === 'quad') pieces = quadPieces(s.proj).map((p) => ({ sides: p.sides, fill: litOf(o.fill), base: o.fill, colors: SIDE_COLORS, keep: !o.move }));
    else if (o.kind === 'patch' && !s.nearCut && o.oneSided !== false && ctrlOf(o) && gRange(o, o.ctrl)[1] <= 0) { pieces = []; stats.backGround++; }   // seen from below only
    else if (o.kind === 'patch' && reuseOn && !s.nearCut && ctrlOf(o) && frontAll(o) &&
      (pieces = reusePatch(o, s, o.ctrl, o.ctrl.map(projectPoint)))) stats.reusedGround++;
    else if (o.kind === 'patch') {   // its lit / shade parts (shadow.js) in their tones, lit first, else the whole patch
      pieces = [];
      for (const part of o.parts || [{ loop: o.loop, shade: false }]) {
        const loop = s.nearCut ? clipLoopNear(o, part.loop, (p) => depthOf(p), NEAR_CUT) : part.loop;   // only the part in front
        if (!loop) continue;
        for (const p of patchPieces(o, projector, camPos, s.nearCut ? Infinity : pxScaleOf(s), loop)) {
          if (p.flat) stats.flat++;
          const base = part.fill || o.fill;   // a part's own color (water), else the patch's
          const sh = part.shade && light.on ? (part.lamp ? lampTone(base, shadeOf(base), part.lamp) : shadeOf(base)) : litOf(base);
          pieces.push({ sides: p.sides, fill: sh, colors: SIDE_COLORS, keep: !o.move, floor: true, loop: p.loop, G: p.G, flat: !!p.flat, water: !!part.fill, base });
        }
      }
      // the reference for later frames: only a patch with no contour (wholly front-facing) and a whole view of it
      o.ref = null;
      if (reuseOn && !s.nearCut && ctrlOf(o) && frontAll(o) && !pieces.some((p) => p.sides.some((sd) => sd.ci === 4)))
        o.ref = { Q: o.ctrl.map(projectPoint), pieces, parts: o.parts, light: lightKey };
    }
    else if (o.kind === 'disc' && o.ovoid) pieces = one(o, ovoidOf(o, projector, g));
    else if (o.kind) {
      pieces = sheetPieces(sh, projector).sort((p, q) => q.depth - p.depth)
        .map((p) => ({ sides: p.sides, fill: litOf(p.front ? o.fill : o.back), base: p.front ? o.fill : o.back, colors: SIDE_COLORS, keep: !o.move }));
    } else if (curved && o.exact) {
      if (!fading && o.exactRef && near(o.exactRef, s)) { pieces = o.exactRef.pieces; stats.kept++; }
      else {
        const tc = performance.now();
        pieces = one(o, curvedSides(o.a.c, o.bend, o.b.c, o.a.r * g, o.b.r * g, projector).sides);
        stats.curvedMs += performance.now() - tc;
        for (const p of pieces) p.keep = true;
        o.exactRef = { proj: s.proj, pieces };
      }
    } else if (curved) {
      pieces = one(o, curveChainSides(o.a.c, o.bend, o.b.c, o.a.r * g, o.b.r * g, projector,
        o.simple ? (s.size > 30 ? 3 : 1) : Math.max(2, Math.ceil(1.2 * Math.sqrt(s.size)))));
    } else if (o.outline) pieces = one(o, o.outline(projector, g));   // (a figure's part drawing its own outline; its capsule only bounds it)
    else if (o.egg) pieces = one(o, eggOf(o, projector, g));   // (the figures' limbs, egg.js)
    else pieces = one(o, capsuleSides(s.c1, s.c2));
    if (curved) { if (o.exact) stats.curved++; else stats.simplified++; }
    if (o.kind && o.kind !== 'quad' && o.kind !== 'patch') stats.sheets++;
    if ((!o.move || o.body) && !s.nearCut && !fading) o.cache = { key: camKey, pieces };
    setCrescents(o, pieces);
    s.pieces = pieces;
  }
  // LINKED SHADE (`o.links`: the parts a solid is joined to, figure.js): each part keeps its own fill and place in the order, but
  // its crescent also takes out its linked parts moved by THEIR shifts (`also`, shape.js / plan.js), i.e. it is the crescent of
  // the joined shape where it lies in this part: where both bands are on the same side of the joint they run on round it as one,
  // where they are on opposite sides the neighbor's moved outline cuts the band off.
  // TWO SIDES OF ONE COIN: taking out the neighbors can only shrink the crescent, so the crescent is always the part's MINORITY
  // tone. Mostly lit (shift under its radius): a lit fill and a SHADE crescent, moved toward the sun by the shift; mostly in shade:
  // a shade fill and a LIT crescent, moved away from the sun by the rest (2 px - the shift; a stick's lit and shade bands split
  // its width). Its neighbors are taken out in the same mode, so a stray cut only ever adds the tone the part mostly has.
  {
    const shapeOf = new Map();
    for (const s of shapes) if (s.o.links && s.pieces && s.pieces.length) shapeOf.set(s.o, s);
    const live = (o) => o.shadeShift && o.shadeShift.frame === frameNo;
    const shiftOf = (o, lit) => {   // o's moved shape's shift in the mode `lit`, or null
      const S = o.shadeShift, L = Math.hypot(S.x, S.y);
      if (!lit) return { x: S.x, y: S.y };
      if (L < 1e-9) return null;
      const k = -(2 * S.px - L) / L;
      return { x: S.x * k, y: S.y * k };
    };
    for (const [o, s] of shapeOf) {
      if (!live(o)) continue;
      const S = o.shadeShift, lit = Math.hypot(S.x, S.y) > S.px, d = shiftOf(o, lit);
      const also = [];
      for (const n of o.links) {
        const t = shapeOf.get(n), m = t && live(n) ? shiftOf(n, lit) : null;
        if (m) for (const q of t.pieces) also.push({ p: q, dx: m.x, dy: m.y });
      }
      for (const p of s.pieces) if (p.crescents) {
        const c = p.crescents[0], litTone = litOf(p.base ?? o.fill);
        p.fill = lit ? c.color : litTone;   // (set every frame: a static part's pieces are kept)
        p.crescents = d ? [{ dx: d.x, dy: d.y, color: lit ? litTone : c.color, also: also.length ? also : undefined }] : null;
      }
    }
  }
  // FLAT BODIES (`o.body`: the figures, figure.js): all the parts of one body become ONE shape, their loops in one path (nonzero:
  // their union, no inner edges), in one flat tone (the shade tone with the sun down or the body in a hill's shadow, judged at its
  // first part), drawn at the place of its nearest part in the order. Kept out of orderSolids.
  {
    const groups = new Map();
    for (let i = 0; i < shapes.length; i++) {
      const s = shapes[i];
      if (!s.o.body || !s.pieces || !s.pieces.length) continue;
      let g = groups.get(s.o.body);
      if (!g) groups.set(s.o.body, (g = []));
      g.push(i);
    }
    if (groups.size) {
      const drop = new Set();
      for (const idxs of groups.values()) {
        const last = shapes[idxs[idxs.length - 1]];
        const capsule = idxs.map((i) => shapes[i]).find((t) => !t.o.kind);   // (o: a capsule part, never a quad: quads count as ground)
        const first = capsule ? capsule.o : last.o;
        const probe = first.a ? first.a.c : first.c || first.pts[0];   // (a capsule's end, a disc's center: a hand alone on screen)
        const inShade = light.on && (light.dir.y <= 0 || (terrain && terrain.F && terrain.F.point && terrain.F.point(probe)));
        const lift = inShade && lamps.length ? lampAt(probe) : null;
        const toneOf = (c) => (!inShade ? litOf(c) : lift ? lampTone(c, shadeOf(c), lift) : shadeOf(c));   // (every part's color alike)
        const body = shapes[idxs[0]].o.body, box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        for (const i of idxs) {
          const s = shapes[i];
          if (s.box) { box.x0 = Math.min(box.x0, s.box.x0); box.y0 = Math.min(box.y0, s.box.y0); box.x1 = Math.max(box.x1, s.box.x1); box.y1 = Math.max(box.y1, s.box.y1); }
          if (s !== last) drop.add(s);
        }
        // a STILL body (a statue: no part moves) while the camera stays put: its parts' pieces are the kept ones (o.cache), so the
        // merged shape and its marks are kept too (kept pieces: their path and triangles are reused); the tone is set every frame.
        // (Its outline marks are built from the torso's outline of the frame it was built, figure.js: rebuilt only with it.)
        const still = idxs.every((i) => !shapes[i].o.move || shapes[i].o.idle), parts = idxs.map((i) => shapes[i].pieces), C = body.mergedCache;
        let pieces = still && C && C.key === camKey && C.parts.length === parts.length && C.parts.every((q, k) => q === parts[k]) ? C.pieces : null;
        if (!pieces) {
          // every loop wound the same way (nonzero: a quad seen from its other side would cancel the capsules it overlaps)
          let ref = 0;
          for (const i of idxs) for (const p of shapes[i].pieces) if (!shapes[i].o.kind) { ref = ref || loopsWound(p.sides)[0]; }
          const loopsOf = (s) => {
            const sides = [];
            for (const p of s.pieces) for (const L of splitLoops(p.sides)) {
              const lp = ref && Math.sign(loopArea(L)) !== Math.sign(ref) ? reverseLoop(L) : L;
              lp.forEach((sd, k) => sides.push(k === 0 ? { ...sd, move: true } : sd));
            }
            return sides;
          };
          const ss = idxs.map((i) => shapes[i]), torso = ss.find((t) => t.o.torso);
          // LAYERS (with a torso, whose color may differ from the limbs'): the parts behind the torso (one fill per color: their
          // union), the torso, the parts in front of it, the MARKS, then the parts that COVER the marks (nearer than a shown mark
          // point that lies in their outline on screen: an arm across the chest), so a mark ends exactly on their outline. In
          // front of the torso: nearer where they come closest on screen, each by its depth toward the eye from its axis (`depthR`,
          // else its capsule's radius).
          const axis = (o) => (o.a ? [o.a.c, o.b.c, Math.max(o.a.r, o.b.r)] : [o.c, o.c, o.boundR || 0]);
          const lerp = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t });
          const cl = (v) => Math.max(0, Math.min(1, v));
          const seg2 = (P0, P1, Q0, Q1) => {   // the closest params of two screen segments
            const dx = P1.x - P0.x, dy = P1.y - P0.y, ex = Q1.x - Q0.x, ey = Q1.y - Q0.y, rx = P0.x - Q0.x, ry = P0.y - Q0.y;
            const a = dx * dx + dy * dy, e = ex * ex + ey * ey, f = ex * rx + ey * ry, c = dx * rx + dy * ry, b = dx * ex + dy * ey;
            if (a < 1e-9 && e < 1e-9) return [0, 0];
            if (a < 1e-9) return [0, cl(f / e)];
            if (e < 1e-9) return [cl(-c / a), 0];
            const den = a * e - b * b;
            let u = den > 1e-9 ? cl((b * f - c * e) / den) : 0, t = (b * u + f) / e;
            if (t < 0) { t = 0; u = cl(-c / a); } else if (t > 1) { t = 1; u = cl((b - c) / a); }
            return [u, t];
          };
          const inFront = (s) => {
            const [A, B, r] = axis(s.o), [TA, TB, tr] = axis(torso.o);
            const [u, t] = seg2(projectPoint(A), projectPoint(B), projectPoint(TA), projectPoint(TB));
            return depthOf(lerp(A, B, u)) - (s.o.depthR || r) < depthOf(lerp(TA, TB, t)) - (torso.o.depthR || tr);
          };
          // the HIPS: the torso and the thighs (`hips`: with their buttocks) as ONE shape, in the torso's color above the legs'
          // borders and the legs' below (hipsPiece)
          const hips = torso ? ss.filter((t) => t.o.hips) : [], inHips = (t) => t === torso || hips.includes(t);
          const behind = [], front = [];
          for (const s of ss) if (!inHips(s)) (torso && inFront(s) ? front : behind).push(s);
          // the parts covering a shown mark point p: p lies in their outline on screen and their axis, where it comes nearest to the
          // ray to p, is nearer than p (a part whose surface holds p, a thigh under a groin line, has its axis behind it)
          const cover = new Set();
          if (body.marks) {
            const polys = new Map();
            const inside = (s, q) => {
              if (!s.box || q.x < s.box.x0 || q.x > s.box.x1 || q.y < s.box.y0 || q.y > s.box.y1) return false;
              let P = polys.get(s);
              if (!P) polys.set(s, (P = s.pieces.flatMap((p) => splitLoops(p.sides).map((L) => sampleOutline(L)))));
              return P.some((poly) => {
                let c = false;
                for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
                  const a = poly[i], b = poly[j];
                  if ((a.y > q.y) !== (b.y > q.y) && q.x < a.x + ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y)) c = !c;
                }
                return c;
              });
            };
            const nearer = (s, p) => {
              const [A, B] = axis(s.o), d = { x: B.x - A.x, y: B.y - A.y, z: B.z - A.z }, v = { x: p.x - camPos.x, y: p.y - camPos.y, z: p.z - camPos.z };
              const w = { x: A.x - camPos.x, y: A.y - camPos.y, z: A.z - camPos.z };
              const a = d.x * d.x + d.y * d.y + d.z * d.z, b = d.x * v.x + d.y * v.y + d.z * v.z, c = v.x * v.x + v.y * v.y + v.z * v.z;
              const e = d.x * w.x + d.y * w.y + d.z * w.z, f = v.x * w.x + v.y * w.y + v.z * w.z, den = a * c - b * b;
              const u = a < 1e-12 || den <= 1e-12 ? 0 : cl((b * f - c * e) / den);   // (the axis's param nearest the ray)
              return depthOf(lerp(A, B, u)) < depthOf(p);
            };
            for (const p of shownSamples(body.marks, camPos)) {
              if (depthOf(p) <= NEAR) continue;
              const q = projectPoint(p);
              for (const s of ss) if (!inHips(s) && !cover.has(s) && inside(s, q) && nearer(s, p)) cover.add(s);
            }
          }
          const layer = (list) => {
            const byFill = new Map();
            for (const s of list) { const f = s.o.fill; if (!byFill.has(f)) byFill.set(f, []); byFill.get(f).push(...loopsOf(s)); }
            return [...byFill].map(([f, sides]) => ({ sides, fill: toneOf(f), base: f, colors: SIDE_COLORS, keep: still }));
          };
          // the hips' shape: filled in the torso's color, then in the legs' color minus the region ABOVE the legs' borders on screen
          // (a crescent with no shift of its own, shape.js: `self: false`). Each border's longest run facing the eye (figure.js
          // legBorders: the groin line, over the hip, the buttock's line), taken left to right; the region above: from far above
          // the hips' box down to the runs, out sideways from their outer ends, a chord between their inner ends (the crotch).
          const hipsPiece = () => {
            const sides = [...loopsOf(torso), ...hips.flatMap(loopsOf)], legFill = hips.length ? hips[0].o.fill : torso.o.fill;
            const piece = { sides, fill: toneOf(torso.o.fill), base: torso.o.fill, colors: SIDE_COLORS, keep: still };
            if (!hips.length || !body.legBorders || legFill === torso.o.fill) return piece;
            const runs = [];
            for (const B of body.legBorders) {
              let best = null, bl = 0;
              for (const r of curveRuns(B, camPos, (p) => (depthOf(p) > NEAR ? projectPoint(p) : null))) {
                let l = 0; for (let k = 1; k < r.length; k++) l += Math.hypot(r[k].x - r[k - 1].x, r[k].y - r[k - 1].y);
                if (l > bl) { bl = l; best = r; }
              }
              if (best) runs.push(best);
            }
            let also;
            if (!runs.length) {   // (no border seen: seen from below, all legs; from above, all torso)
              const ys = body.legBorders.flatMap((B) => B.pts.map((p) => p.y)), my = ys.reduce((a, b) => a + b, 0) / (ys.length || 1);
              if (camPos.y >= my) return piece;
              also = [];
            } else {
              const bx = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
              for (const t of [torso, ...hips]) if (t.box) { bx.x0 = Math.min(bx.x0, t.box.x0); bx.y0 = Math.min(bx.y0, t.box.y0); bx.x1 = Math.max(bx.x1, t.box.x1); bx.y1 = Math.max(bx.y1, t.box.y1); }
              const m = 40, X0 = bx.x0 - m, X1 = bx.x1 + m, Y0 = bx.y0 - m;
              const mid = (r) => r.reduce((a, q) => a + q.x, 0) / r.length;
              runs.sort((a, b) => mid(a) - mid(b));
              let line;
              if (runs.length === 1) { const r = runs[0]; line = r[0].x <= r[r.length - 1].x ? r : r.slice().reverse(); }
              else {
                const [L, R] = runs, mR = mid(R), mL = mid(L);
                // (each run's outer end: the one farther from the other run)
                const Lo = Math.abs(L[0].x - mR) >= Math.abs(L[L.length - 1].x - mR) ? L : L.slice().reverse();
                const Ro = Math.abs(R[R.length - 1].x - mL) >= Math.abs(R[0].x - mL) ? R : R.slice().reverse();
                line = [...Lo, ...Ro];
              }
              const poly = [{ x: X0, y: Y0 }, { x: X0, y: line[0].y }, ...line, { x: X1, y: line[line.length - 1].y }, { x: X1, y: Y0 }];
              const loop = poly.map((q, k) => ({ kind: 'line', from: q, to: poly[(k + 1) % poly.length], ...(k === 0 ? { move: true } : {}) }));
              also = [{ p: { sides: loop }, dx: 0, dy: 0 }];
            }
            piece.crescents = [{ dx: 0, dy: 0, self: false, color: toneOf(legFill), base: legFill, also }];
            return piece;
          };
          pieces = [...layer(behind.filter((s) => !cover.has(s))), ...(torso ? [hipsPiece()] : []), ...layer(front.filter((s) => !cover.has(s)))];
          // its MARKS (marks.js: the collarbones, the breasts' lower edges, the groin lines): green lines on the skin, over the
          // body's fill, in the same shape (drawn with it)
          if (body.marks) {
            const ms = markSides(body.marks, camPos, (p) => (depthOf(p) > NEAR ? projectPoint(p) : null));
            if (body.outlineMarks) ms.push(...polylineSides(body.outlineMarks(projector, camPos)));   // (view dependent: a breast's lower edge)
            if (ms.length) pieces.push({ sides: ms, fill: MARK_COLOR, base: MARK_COLOR, mark: true, colors: SIDE_COLORS, keep: still });
          }
          pieces.push(...layer([...cover]));
          body.mergedCache = still ? { key: camKey, parts, pieces } : null;
        }
        for (const p of pieces) if (!p.mark) {
          p.fill = toneOf(p.base);
          if (p.crescents) for (const c of p.crescents) c.color = toneOf(c.base);
        }
        const merged = { ...last, o: first, body: true, box: box.x0 <= box.x1 ? box : last.box, pieces };
        shapes[idxs[idxs.length - 1]] = merged;
      }
      let w = 0;
      for (let i = 0; i < shapes.length; i++) if (!drop.has(shapes[i])) shapes[w++] = shapes[i];
      shapes.length = w;
    }
  }
  // SOLIDS (straight capsules and balls: movers, poles, the figures' parts) re-ordered where they overlap on screen (orderSolids).
  orderSolids(shapes, projectPoint, depthOf);
  if (silhouette.on && silhouette.spikes && grass.on) {   // (its only output is the spikes: none without grass)
    const ts = performance.now();
    let pix = null;
    if (terrain && terrain.pixelShade && light.on && terrain.F) {
      const Fs = terrain.F;
      // a tuft's tone at its ground point: the field there (or `side`, a shade border's part), its shade lifted by a lamp
      const tone = (base, x, y, z, side) => {
        const sh = side !== undefined ? side : Fs.all || (!Fs.none && Fs.at(x, z) > 0.25);
        return sh ? grassShade(base, { x, y, z }) : litOf(base);
      };
      // a patch's shade border: the field's contour (depth = its EPS) traced in the patch, kept per field version
      const border = (o) => {
        if (o.tuftBorderF !== Fs || o.tuftBorderV !== Fs.version) { o.tuftBorder = Fs.grid ? fieldBorder(o, Fs) : []; o.tuftBorderF = Fs; o.tuftBorderV = Fs.version; }
        return o.tuftBorder;
      };
      pix = { tone, border, shaded: (x, z) => Fs.all || (!Fs.none && Fs.at(x, z) > Fs.grid.eps), dry: terrain.wet ? (x, z) => !terrain.wet(x, z) : null };
    }
    silhouetteEdges(shapes, camPos, projectPoint, fit, projector.persp, pix);
    spikeStats.ms = performance.now() - ts; }
  else spikeStats.pieces = spikeStats.points = spikeStats.tufts = spikeStats.ms = 0;
  const t1 = performance.now();
  // Movers' shadows on the terrain (groundShadow.js): each drawn right after the last ground patch under it, inside the lit parts of
  // those patches (one clip of all of them), as the shade overlay.
  const shadows = [];
  const pixelGround = !!(terrain && terrain.pixelShade);
  // per-pixel ground shade: the movers cast their shadows in the ground's own shader (capsules), no overlays
  const casters = [];
  if (pixelGround && light.on && light.dir.y > 0.02) for (const o of tree.movers) if (!o.kind && (o.shade || o.casts)) casters.push({ a: o.a.c, b: o.b.c, r: Math.max(o.a.r, o.b.r) });
  // the shaders take the first 16: the nearest ones (the player's figure is 11 of them: head, neck, torso, limbs; its feet and hands cast none)
  const cd = (c) => (c.a.x + c.b.x - 2 * camPos.x) ** 2 + (c.a.y + c.b.y - 2 * camPos.y) ** 2 + (c.a.z + c.b.z - 2 * camPos.z) ** 2;
  if (casters.length > 16) casters.sort((p, q) => cd(p) - cd(q));
  if (light.on && terrain && terrain.H && !pixelGround) {
    // the drawn ground patches' boxes, once (not one scan of every shape per mover)
    let gi = null, gb = null, gn = 0;
    for (const o of tree.movers) if (!o.kind && (o.shade || o.casts)) {
      const sh = capsuleShadow(o, terrain.H, light.dir, projector);
      if (!sh) continue;
      if (!gi) {
        gi = new Int32Array(shapes.length); gb = new Float64Array(shapes.length * 4);
        shapes.forEach((s, i) => {
          if (s.o.kind !== 'patch' || !s.pieces.length) return;
          const b = s.o.bound;
          gi[gn] = i; gb[4 * gn] = b[0].x; gb[4 * gn + 1] = b[7].x; gb[4 * gn + 2] = b[0].z; gb[4 * gn + 3] = b[7].z; gn++;
        });
      }
      let last = -1;
      const hosts = [], bx = sh.box;
      for (let k = 0; k < gn; k++) {
        if (gb[4 * k + 1] < bx.x0 || gb[4 * k] > bx.x1 || gb[4 * k + 3] < bx.z0 || gb[4 * k + 2] > bx.z1) continue;
        hosts.push(shapes[gi[k]]); last = gi[k];
      }
      if (last >= 0) shadows.push({ sh, hosts, last });
    }
  }
  // the figures' SKELETONS (temporary guide, figure.js): each joint on screen, null when behind the eye
  // (and the model scene's rigs): { J: each joint on screen, null when behind the eye, bones: [[a, b]] }
  const skeletons = [], seen = new Set();
  const onScreen = (joints) => { const J = {}; for (const k in joints) { const p = joints[k]; J[k] = depthOf(p) > NEAR ? projectPoint(p) : null; } return J; };
  // each bone on screen, clipped where it crosses the eye's plane (depth is linear along it), so a bone with a joint behind the
  // eye (looking down at the foot from below the knee) still shows its part in front: [[p, q]]
  const boneLines = (joints, bones) => {
    const L = [];
    for (const [a, b] of bones) {
      const A = joints[a], B = joints[b];
      if (!A || !B) continue;
      const za = depthOf(A), zb = depthOf(B);
      if (za <= NEAR && zb <= NEAR) continue;
      const at = (t) => projectPoint({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, z: A.z + (B.z - A.z) * t });
      const tc = (NEAR - za) / (zb - za);
      L.push([za > NEAR ? projectPoint(A) : at(tc), zb > NEAR ? projectPoint(B) : at(tc)]);
    }
    return L;
  };
  for (const o of objects) if (o.body && o.body.joints && !seen.has(o.body)) {
    seen.add(o.body);
    skeletons.push({ J: onScreen(o.body.joints), bones: BONES, lines: boneLines(o.body.joints, BONES) });
  }
  // (its rings and joint balls, purple: the exact images of their circles and spheres; none crossing the eye's plane. SIDES, blue:
  // per SOLID (rig.js SOLIDS: the hull of some balls and rings) its named pairs' joining outlines (the side facing `away`), or the
  // edges of its outline, the hull of its parts' images: hullSides)
  outlineProj = projector.persp;
  // JOBS (CHARTS, above `chartFor`): per rig one build on the real camera, for every object it can draw, plus one build per object
  // with a part near or behind the eye's plane, on that object's chart, emitting that object only (its points carried to the real
  // screen). Objects off screen are not built at all (Debug off), nor their own balls projected.
  const realPP = projectPoint, realDepthOf = depthOf, real = { projector, projectPoint, depthOf };
  const sphereOf = (P) => {
    let cx = 0, cy = 0, cz = 0;
    for (const b of P) { cx += b.center.x; cy += b.center.y; cz += b.center.z; }
    const C = { x: cx / P.length, y: cy / P.length, z: cz / P.length };
    let R = 0;
    for (const b of P) R = Math.max(R, Math.hypot(b.center.x - C.x, b.center.y - C.y, b.center.z - C.z) + b.radius);
    return { C, R: R * 1.05 };
  };
  const offView = (P, grow = 1) => { if (!P.length) return true; const { C, R: R0 } = sphereOf(P), R = R0 * grow, q = projector.toCamera(C); return q.z + R <= NEAR || frustum.outside(q, R); };
  // THE RIG'S CHART (2026-12-10, the user: at pos 33, 139, -26, yaw 151, knee 99, pitching up / down the thigh suddenly shrank /
  // inflated): shapes from the eye's POSITION only. The bent sides are built on screen (chords, bend angles), which a pure camera
  // turn (a homography of the screen) does not preserve: on the real camera every shape breathed as the view turned, while an
  // object on its chart (fixed in space as the camera turns) stayed still; crossing between the two the thigh started / stopped
  // breathing at once. Now every rig is built on ONE chart aimed from the eye along the mean of its parts' directions (up from the
  // world's up; looking straight along it, the camera's: a roll only turns the picture, which the shapes follow), mapped to the
  // screen by homography (chartMap) as any chart; an object short of margin there gets its own chart turned from it, as before
  // from the real camera. Turning the camera reshapes nothing; only the mapping changes
  const rigBasisOf = (r) => {
    const F = rigAim(r, camPos) || basis.forward;
    let R = cross3v(F, { x: 0, y: 1, z: 0 });
    if (Math.hypot(R.x, R.y, R.z) < 1e-3) R = basis.right;
    const k = dot3v(R, F);
    R = unit3v({ x: R.x - F.x * k, y: R.y - F.y * k, z: R.z - F.z * k });
    return { right: R, up: cross3v(R, F), forward: F };
  };
  const jobs = [], bandMemo = new Map();
  for (const r of rigs) {
    // (OFF SCREEN: a rig whose balls' and rings' bounding sphere lies outside the view or behind the eye is not built; with Debug
    // on it always is: the red skeleton reaches far past the skin)
    const ballBy = {}, ringBy = {};
    for (const b of r.balls || []) ballBy[b.name] = b;
    for (const g of r.rings || []) ringBy[g.name] = g;
    const partsOfO = (O) => { const parts = []; for (const n of O.names) { if (ballBy[n]) parts.push([ballBy[n], false]); else if (ringBy[n]) parts.push([ringBy[n], true]); } return parts; };
    // (the whole rig off screen: every object's grown sphere (its bent lines' bulge, rigObjects `grow`) outside the view)
    if (!debug.on && offView([...(r.balls || []), ...(r.rings || [])]) && rigObjects(r).every((O) => O.grow <= 1.05 || offView(partsOfO(O).map(([P]) => P), O.grow))) continue;
    const grp = { from: -1, n: 0 }, skip = new Set(), off = new Set(), charted = [], rb = rigBasisOf(r);
    for (const O of rigObjects(r)) {
      if (O.debugOnly && !debug.on) continue;
      const parts = partsOfO(O);
      if (!debug.on && offView(parts.map(([P]) => P), O.grow || 1)) { skip.add(O.key); off.add(O); continue; }
      const cb = chartFor(parts, camPos, rb);
      if (cb === null) continue;
      skip.add(O.key);
      if (cb) charted.push({ O, cb });
    }
    // (an off-screen object's own balls: not projected (its rings may be another's border))
    const excluded = new Set();
    for (const O of off) for (const n of O.names) if (ballBy[n]) excluded.add(n);
    for (const O of rigObjects(r)) if (!off.has(O)) for (const n of O.names) excluded.delete(n);
    // (offKey: the objects it leaves to others (off screen or on their own charts): a kept skin is reused only while the same are)
    const rpj = makeProjector(camPos, rb);
    jobs.push({ r, P: { projector: rpj, projectPoint: rpj.projectPoint, depthOf: (q) => rpj.toCamera(q).z }, f: rb.forward, img: CHART_IMG, map: chartMap(rb, basis, projector.persp), cb: rb, persp: projector.persp,
      skip, excluded, grp, charted: charted.length > 0 || skip.size > off.size, offKey: [...skip].sort().join(',') });
    for (const { O, cb } of charted) {
      const pj = makeProjector(camPos, cb);
      jobs.push({ r, P: { projector: pj, projectPoint: pj.projectPoint, depthOf: (q) => pj.toCamera(q).z }, f: cb.forward, img: cb.img, only: O, names: new Set([...O.names, ...O.opt]), map: chartMap(cb, basis, projector.persp), cb, persp: projector.persp, skip: new Set(), excluded: new Set(), grp });
    }
    grp.n = 1 + charted.length;
  }
  modelReuse.charts = jobs.filter((j) => j.only).map((j) => j.only.key);   // (tools: this frame's charted objects)
  for (const job of jobs) {
    const { r } = job, projector = job.P.projector, projectPoint = job.P.projectPoint, depthOf = job.P.depthOf;
    // (a point's screen in homogeneous coordinates [X, Y, Z] (x = X / Z, y = Y / Z), linear in it: exact images of 3D conics, homRuns)
    const homOf = (pj) => (q) => { const c = pj.toCamera(q), { s, cx, cy } = pj.persp; return [s * c.x + cx * c.z, cy * c.z - s * c.y, c.z]; };
    const camH = homOf(projector), realH = homOf(real.projector);
    if (job.grp.from < 0) job.grp.from = skeletons.length;
    const lastJob = --job.grp.n === 0;
    // (a part's margin in this job's view direction (CHARTS): images only from job.img (CHART_IMG, or a chart's own); a chart job projects its object's parts
    // only; an off-screen object's balls are not projected)
    const marginOf = (O, ring) => partMargin(O, ring, camPos, job.f);
    // (what this job emits: a real job every object not skipped, a chart job its own; the feet's pieces (outlines, skin hulls,
    // nails) only when a foot is, or for the real job's Debug lines)
    const wants = (key) => (job.only ? job.only.key === key : !job.skip.has(key));
    let footWanted = wants('footL') || wants('footR') || (debug.on && !job.only);   // (a let: per-object reuse skips more)
    const allowed = (n) => (job.only ? job.names.has(n) : !job.excluded.has(n));
    // (DETAIL by the foot's length on screen, rig.js SKIN_DETAIL: detailOf 1 the full skin, 0 < d < 1 the full skin morphing into
    // the simple one (SKIN_GROW's pieces, the lumps' bends turned by bend x d), lodOf (d = 0) the simple skin (SKIN_LOD's hulls and
    // the lumps' straight regions) instead of the pieces; always the full skin with Debug on)
    const lodOf = {}, detailOf = {}, footPx = {}, minOf = {};
    for (const sd of ['L', 'R']) {
      const A = r.joints['ankle' + sd], S = r.skinLod;
      let d = 1;
      footPx[sd] = S && A && realDepthOf(A) > NEAR ? S.length * (r.height || 1) * realPP(A).scale * fit : Infinity;   // (the REAL screen's: the same detail on any chart)
      if (!debug.on && S && A && realDepthOf(A) > NEAR) {
        const u = Math.max(0, Math.min(1, (footPx[sd] - S.simple) / (S.full - S.simple)));
        d = u * u * (3 - 2 * u);
      }
      detailOf[sd] = d; lodOf[sd] = d <= 0;
      // (MINIMAL, rig.js SKIN_MINIMAL: m 0 the simple skin, 0 < m < 1 morphing into the minimal one, 1 the minimal one)
      let m = 0;
      const Mn = r.minimal;
      if (!debug.on && d <= 0 && Mn && Mn.fore[sd] && footPx[sd] < Infinity) {
        const u = Math.max(0, Math.min(1, (footPx[sd] - Mn.minimal) / (Mn.morph - Mn.minimal)));
        m = 1 - u * u * (3 - 2 * u);
      }
      minOf[sd] = m;
    }
    // (the LEG's detail by the shin's length on screen, rig.js SEG_DETAIL: legDetOf as detailOf, legMinOf as minOf; Debug: full)
    const legDetOf = {}, legMinOf = {}, legPx = {};
    for (const sd of ['L', 'R']) {
      const K = r.joints['knee' + sd], A = r.joints['ankle' + sd], G = r.segDetail, Cm = K && A && { x: (K.x + A.x) / 2, y: (K.y + A.y) / 2, z: (K.z + A.z) / 2 };
      let d = 1, m = 0;
      legPx[sd] = G && Cm && realDepthOf(Cm) > NEAR ? Math.hypot(K.x - A.x, K.y - A.y, K.z - A.z) * realPP(Cm).scale * fit : Infinity;
      if (!debug.on && legPx[sd] < Infinity) {
        const u = Math.max(0, Math.min(1, (legPx[sd] - G.simple) / (G.full - G.simple))), w = Math.max(0, Math.min(1, (legPx[sd] - G.minimal) / (G.morph - G.minimal)));
        d = u * u * (3 - 2 * u); m = d > 0 ? 0 : 1 - w * w * (3 - 2 * w);
      }
      legDetOf[sd] = d; legMinOf[sd] = m;
    }
    r.legPx = legPx;   // (tools)
    const ims = {}, sides = [], picked = new Map(), bends = [], bentOf = new Map(), pairPaths = new Map(), pairOutline = new Map();   // (picked: each `away` side drawn, by sideKey, for the outlines)
    const X = { x: 1, y: 0, z: 0 }, Y = { x: 0, y: 1, z: 0 }, Z = { x: 0, y: 0, z: 1 };
    // (the balls projected: a simple foot only those it uses (rig.js lodBalls), a minimal one only the ankle, the heel and the
    // exempt hulls' (rig.js minimal.balls), plus its FORE ellipsoid)
    const considered = (b) => { const sd = b.name.slice(-1); if (!allowed(b.name)) return false; return minOf[sd] >= 1 ? r.minimal.balls[sd].has(b.name) : !(lodOf[sd] && r.lodBalls && !r.lodBalls.has(b.name)); };
    if (r.ballByOf !== r.balls) { r.ballByOf = r.balls; r.ballBy = {}; for (const b of r.balls || []) r.ballBy[b.name] = b; }
    const imgOf = (c, axes) => { const e = ellipsoidImage(projector, c, axes); return e ? { center: { x: e.x, y: e.y }, a: e.a, b: e.b, angle: e.angle } : null; };
    for (const b of r.balls || []) {
      if (!considered(b)) continue;
      if (marginOf(b, false) < job.img) continue;   // (wholly in front of the eye: its image exists, on screen or not)
      const sd = b.name.slice(-1), m = minOf[sd], tn = m > 0 && r.minimal.to[sd][b.name];
      if (tn) {   // (MORPHING to the minimal skin: slid to its target and turned into it, center and semi-axes blended)
        const T = tn.startsWith('fore') ? r.minimal.fore[sd] : r.ballBy[tn];
        if (!T) continue;
        const c = { x: b.center.x + (T.center.x - b.center.x) * m, y: b.center.y + (T.center.y - b.center.y) * m, z: b.center.z + (T.center.z - b.center.z) * m };
        const axes = T.axes ? T.axes.map(([u, a]) => [u, b.radius + (a - b.radius) * m]) : [[X, b.radius + (T.radius - b.radius) * m], [Y, b.radius + (T.radius - b.radius) * m], [Z, b.radius + (T.radius - b.radius) * m]];
        if (partMargin({ center: c, axes }, false, camPos, job.f) < job.img) continue;
        const e = imgOf(c, axes);
        if (e) ims[b.name] = e;
        continue;
      }
      // (a POINT (rig.js `point`, 2026-12-09): its image a zero-size ellipse: hullSides' support is then the point's own, and
      // ellipsePoint gives the point)
      if (b.point) { const P = depthOf(b.center) > NEAR && projectPoint(b.center); if (P) ims[b.name] = { center: { x: P.x, y: P.y }, a: 0, b: 0, angle: 0, point: true }; continue; }
      const e = imgOf(b.center, b.axes || [[X, b.radius], [Y, b.radius], [Z, b.radius]]);   // (axes: a squashed ball, rig.js CLEAR)
      if (e) ims[b.name] = e;
    }
    for (const sd of ['L', 'R']) if (minOf[sd] >= 1) {
      const T = r.minimal.fore[sd];
      if (allowed('legBorder' + sd) && marginOf(T, false) >= job.img) { const e = imgOf(T.center, T.axes); if (e) ims[T.name] = e; }
    }
    const ringIms = {};
    // (`need(kind, names)`: build this skin piece? Not on a small foot (its LOD hulls instead). A precomputed table of the pieces
    // that can reach the outline per view direction and pose was tried (2026-12-02) and removed: about 28 of 36 pieces per foot
    // touch the outline from any one direction, and a safe lookup (neighboring directions and poses merged) kept 63 of 66 loops:
    // no measurable gain for 144 KB and a 16-minute rebuild after every rig change)
    const need = (kind, names) => (kind === 'bend' ? !(minOf[names[0].slice(-1)] >= 1) : !lodOf[names[0].slice(-1)]);   // (a minimal foot: not even the lumps' regions)   // (the lumps' regions: kept, straight, in the simple skin)
    // (a ring's image while its margin (CHARTS) allows, wherever it is on screen or off it)
    for (const g of r.rings || []) if (allowed(g.name) && marginOf(g, true) >= job.img) ringIms[g.name] = projectedCircleEllipse(g.center, g.radius, g, projectPoint);
    // CLIPPED AT THE EYE (as the red bones): a ball or ring crossing the eye's plane has no ellipse image, so it was dropped with
    // every line it carries (the shin's blue sides vanished looking down at the foot from below the knee). Now:
    // - its purple circle: the part in front of the eye of the 3D circle that projects to its outline (a ring: itself; a ball: the
    //   circle where the cone of rays from the eye touches it), sampled, cut at the plane (`curves`, polylines);
    // - its lines and fills: its OBJECT is built on a chart (CHARTS, `chartFor`), where it has its exact image. (STAND-INS, a
    //   circle moved along the part toward a partner in front, were used until 2026-12-06: the user, no stand-ins.)
    const ballOf = {}, ringOf = {}, curves = [];
    for (const b of r.balls || []) ballOf[b.name] = b;
    for (const g of r.rings || []) ringOf[g.name] = g;
    // (the LEG MORPHING to its minimal parts (rig.js SEG_DETAIL): each `shrink` ball slid onto its rings' axis and shrunk, the
    // contact patch shrunk into its start at the knee pit (on both knee rings: inside both parts' minimal hulls); gone at m = 1)
    for (const S of r.segments || []) {
      const sd = S.name.slice(-1), m = legMinOf[sd];
      if (!(m > 0)) continue;
      for (const n in S.shrink || {}) {
        const b = r.ballBy && r.ballBy[n], [g0, g1] = S.shrink[n].map((q) => ringOf[q]);
        if (!b || !g0 || !g1 || !ims[n]) continue;
        if (m >= 1) { delete ims[n]; continue; }
        const ax = { x: g1.center.x - g0.center.x, y: g1.center.y - g0.center.y, z: g1.center.z - g0.center.z }, L = ax.x * ax.x + ax.y * ax.y + ax.z * ax.z || 1;
        const t = Math.max(0, Math.min(1, ((b.center.x - g0.center.x) * ax.x + (b.center.y - g0.center.y) * ax.y + (b.center.z - g0.center.z) * ax.z) / L));
        const T = { x: g0.center.x + ax.x * t, y: g0.center.y + ax.y * t, z: g0.center.z + ax.z * t };
        const c = { x: b.center.x + (T.x - b.center.x) * m, y: b.center.y + (T.y - b.center.y) * m, z: b.center.z + (T.z - b.center.z) * m };
        const axes = (b.axes || [[X, b.radius], [Y, b.radius], [Z, b.radius]]).map(([u, a]) => [u, Math.max(1e-9, a * (1 - m))]);
        const e = partMargin({ center: c, axes }, false, camPos, job.f) >= job.img && imgOf(c, axes);
        if (e) ims[n] = e; else delete ims[n];
      }
    }
    for (const g of r.rings || []) {
      const sd = g.name.slice(-1), m = legMinOf[sd];
      if (!(m > 0) || !ringIms[g.name] || !/^kneeContact/.test(g.name)) continue;
      if (m >= 1) { delete ringIms[g.name]; continue; }
      const H = { x: g.center.x - g.u.x * g.radius, y: g.center.y - g.u.y * g.radius, z: g.center.z - g.u.z * g.radius };
      const G = { ...g, center: { x: g.center.x + (H.x - g.center.x) * m, y: g.center.y + (H.y - g.center.y) * m, z: g.center.z + (H.z - g.center.z) * m }, radius: Math.max(1e-9, g.radius * (1 - m)) };
      if (marginOf(G, true) >= job.img) ringIms[g.name] = projectedCircleEllipse(G.center, G.radius, G, projectPoint); else delete ringIms[g.name];
    }
    // (EXACT, 2026-12-09: the circle as four rational quadratic quarters, projected as homogeneous conics and cut exactly where it
    // reaches the eye's plane (homRuns): its image there is a hyperbola or parabola, drawn as conic edges; the run through t = 0 joined)
    const circlePaths = (c, U, V, t0, t1, H, lim, closed) => {
      const start = { x: c.x + U.x * Math.cos(t0) + V.x * Math.sin(t0), y: c.y + U.y * Math.cos(t0) + V.y * Math.sin(t0), z: c.z + U.z * Math.cos(t0) + V.z * Math.sin(t0) };
      const h = H(start), runs = homPaths(arcHom(c, U, V, t0, t1, H), lim, h[2] > lim ? { x: h[0] / h[2], y: h[1] / h[2] } : null);
      if (closed && h[2] > lim && runs.length > 1) runs[0] = [...runs.pop(), ...runs[0].slice(1)];
      return runs;
    };
    const circleRuns = (c, R, u, v) => {
      for (const L of circlePaths(c, { x: u.x * R, y: u.y * R, z: u.z * R }, { x: v.x * R, y: v.y * R, z: v.z * R }, 0, 2 * Math.PI, realH, NEAR, true)) curves.push(L);
    };
    // (the Debug purple rings and balls ON THE REAL SCREEN, from 3D (the rig's own build is on its chart): each image while it is in
    // front of the real eye by CHART_IMG, else the part of it in front, cut at the eye's plane)
    const dbgRings = {}, dbgBalls = {}, realF = basis.forward;
    if (debug.on && !job.only) for (const g of r.rings || []) {
      if (partMargin(g, true, camPos, realF) >= CHART_IMG) dbgRings[g.name] = projectedCircleEllipse(g.center, g.radius, g, realPP);
      else if (realDepthOf(g.center) + g.radius > NEAR) circleRuns(g.center, g.radius, g.u, g.v);
    }
    if (debug.on && !job.only) for (const b of r.balls || []) if (!b.point && !(partMargin(b, false, camPos, realF) >= CHART_IMG && (dbgBalls[b.name] = (() => { const e = ellipsoidImage(real.projector, b.center, b.axes || [[X, b.radius], [Y, b.radius], [Z, b.radius]]); return e && { center: { x: e.x, y: e.y }, a: e.a, b: e.b, angle: e.angle }; })())) && realDepthOf(b.center) + b.radius > NEAR) {
      // (the ball's CONTOUR GENERATOR, where the eye's rays touch it: a planar circle (an ellipse for an ellipsoid ball, `axes`
      // [[unit, semi-axis] x 3]: in its axes' frame scaled to the unit sphere, the eye's tangent circle, mapped back). 2026-12-12: an
      // ellipsoid (the cheeks) was drawn as the SPHERE of its `radius` here, so its outline jumped in size and shape whenever turning
      // the camera moved it across CHART_IMG (pos -20, 182, 20, yaw 296, pitch -30))
      const AX = b.axes || [[X, b.radius], [Y, b.radius], [Z, b.radius]];
      const dx = camPos.x - b.center.x, dy = camPos.y - b.center.y, dz = camPos.z - b.center.z;
      const e = AX.map(([w, s]) => (w.x * dx + w.y * dy + w.z * dz) / s), d = Math.hypot(e[0], e[1], e[2]);
      if (d <= 1.000001) continue;   // (the eye inside the ball)
      const n = [e[0] / d, e[1] / d, e[2] / d], k = 1 / d, rr = Math.sqrt(1 - k * k);
      const a0 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      let u = [a0[1] * n[2] - a0[2] * n[1], a0[2] * n[0] - a0[0] * n[2], a0[0] * n[1] - a0[1] * n[0]];
      const ul = Math.hypot(u[0], u[1], u[2]); u = u.map((q) => q / ul);
      const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      const toW = (p, s0) => { let x = 0, y = 0, z = 0; AX.forEach(([w, s], i) => { x += w.x * s * p[i] * s0; y += w.y * s * p[i] * s0; z += w.z * s * p[i] * s0; }); return { x, y, z }; };
      const cc = toW(n, k);
      circleRuns({ x: b.center.x + cc.x, y: b.center.y + cc.y, z: b.center.z + cc.z }, 1, toW(u, rr), toW(v, rr));
    }
    // (a part's image; none while it reaches the eye's plane: its object is then built on a chart, CHARTS)
    const imOf = (n) => ims[n] || ringIms[n] || null;
    // THE KNEE's curved sides (rig.js SOLIDS `knee`, `bend: 'flex'`; 2026-12-09, the user: its two border rings joined by curved
    // lines, no in-between rings): a side's bend in degrees, NEGATIVE (outward): half the angle the rings open by at the front (the
    // knee's flex), times |V . u| (u the hinge axis, V toward the eye: the whole bend seen from the side, none from the front or
    // back), times how much the side faces the knee's FRONT (its plane through the eye, `outlineFacing`, against the rings' mean
    // front direction; 0 for the pit's side, ramped over FLEX_RAMP so it never switches)
    const flexBendOf = (a, b, E) => {
      const gA = ringOf[a], gB = ringOf[b], hA = gA && gA.hinge, hB = gB && gB.hinge;
      if (!hA || !hB) return 0;
      const u = hA.axis, perp = (w) => { const k = w.x * u.x + w.y * u.y + w.z * u.z; return { x: w.x - k * u.x, y: w.y - k * u.y, z: w.z - k * u.z }; };
      const pA = perp({ x: hA.F.x - hA.H.x, y: hA.F.y - hA.H.y, z: hA.F.z - hA.H.z }), pB = perp({ x: hB.F.x - hB.H.x, y: hB.F.y - hB.H.y, z: hB.F.z - hB.H.z });
      const lA = Math.hypot(pA.x, pA.y, pA.z), lB = Math.hypot(pB.x, pB.y, pB.z);
      if (!(lA > 0 && lB > 0)) return 0;
      const flex = Math.acos(Math.max(-1, Math.min(1, (pA.x * pB.x + pA.y * pB.y + pA.z * pB.z) / (lA * lB))));
      const C = { x: (gA.center.x + gB.center.x) / 2, y: (gA.center.y + gB.center.y) / 2, z: (gA.center.z + gB.center.z) / 2 };
      const V = { x: camPos.x - C.x, y: camPos.y - C.y, z: camPos.z - C.z }, vl = Math.hypot(V.x, V.y, V.z) || 1;
      const along = Math.abs((V.x * u.x + V.y * u.y + V.z * u.z) / vl);
      const fr = { x: pA.x / lA + pB.x / lB, y: pA.y / lA + pB.y / lB, z: pA.z / lA + pB.z / lB };   // (the knee's front, in the world)
      const F0 = projector.toCamera(C), F1 = projector.toCamera({ x: C.x + fr.x, y: C.y + fr.y, z: C.z + fr.z });
      const W = { x: F1.x - F0.x, y: F1.y - F0.y, z: F1.z - F0.z }, wl = Math.hypot(W.x, W.y, W.z) || 1;
      const face = Math.max(0, Math.min(1, outlineFacing(E, { x: W.x / wl, y: W.y / wl, z: W.z / wl }) / FLEX_RAMP));
      return -((flex * 180) / Math.PI / 2) * along * face;
    };
    const groupIms = (g) => g.map(imOf);   // (a hull's parts' images)
    // SHADING (rig.js SHADING): the whole color by how lit the object looks from the eye, and the dark / light fades' sizes and
    // screen direction. Always computed fresh: it is cheap, so a kept skin still changes tone smoothly with the angle.
    // (the CENTER: the skin's own balls' mean, not the whole rig's joints: that sat near the hips, and close to the feet it fell
    // behind the eye, which switched the shading off altogether, the whole color and the night's dark included (2026-12-02). The
    // light level needs no projection; the fades take their screen direction and size at the center, or, when it is behind the
    // eye, at the skin ball farthest in front; none in front: the level alone)
    const skinNames = r.skinNames || (r.skinNames = [...new Set((r.skin || []).flatMap((g) => (Array.isArray(g) ? g : [])))]);
    // (`names`: a part's (rig.js SEGMENTS `parts`, a foot's balls): its tone and fades are taken from their centers)
    const centerOf = (n) => (ballOf[n] && ballOf[n].center) || (ringOf[n] && ringOf[n].center);
    // (THE CONTACT PATCH BELONGS TO ONE PART (2026-12-06, the user: the thigh and the shin both filled the patch's image, so which
    // showed there flickered with their draw order; the parts must not overlap, so the order never matters): the part on the EYE's
    // side of the patch's plane (as the border rings' order: seen through the patch the ray meets that part first). The other
    // part stops on the patch's arc facing it: its patch piece is the hull of its knee ring and the patch MINUS the patch's image,
    // its paths through the patch go round the patch's inner arc instead of across it. The owner changes only seen edge-on, where
    // the image is a line)
    const ownsPatch = (n) => {
      const O = ballOf[n] || ringOf[n], g = O && O.clear && ringOf[O.clear.patch];
      if (!g || !g.u || !g.v) return true;
      const nx = g.u.y * g.v.z - g.u.z * g.v.y, ny = g.u.z * g.v.x - g.u.x * g.v.z, nz = g.u.x * g.v.y - g.u.y * g.v.x;
      const sp = (O.center.x - g.center.x) * nx + (O.center.y - g.center.y) * ny + (O.center.z - g.center.z) * nz;
      const se = (camPos.x - g.center.x) * nx + (camPos.y - g.center.y) * ny + (camPos.z - g.center.z) * nz;
      return sp * se >= 0;
    };
    // (the ring's points on its arc FACING THE EYE (its outward normal in its plane toward the eye, as the border rings), projected:
    // samples to tell, on screen, which stretch of its image is that arc)
    const frontSamples = new Map();
    const frontOf = (g) => {
      if (frontSamples.has(g)) return frontSamples.get(g);
      const uu = g.u.x * g.u.x + g.u.y * g.u.y + g.u.z * g.u.z || 1, vv = g.v.x * g.v.x + g.v.y * g.v.y + g.v.z * g.v.z || 1, out = [];
      for (let i = 0; i < 96; i++) {
        const t = (2 * Math.PI * i) / 96, c = Math.cos(t), sn = Math.sin(t);
        const X = { x: g.center.x + (g.u.x * c + g.v.x * sn) * g.radius, y: g.center.y + (g.u.y * c + g.v.y * sn) * g.radius, z: g.center.z + (g.u.z * c + g.v.z * sn) * g.radius };
        const { x: nx, y: ny, z: nz } = ringNormal(g, c, sn, uu, vv);
        const P = projectPoint(X);
        if (P) out.push({ x: P.x, y: P.y, front: nx * (camPos.x - X.x) + ny * (camPos.y - X.y) + nz * (camPos.z - X.z) > 0 });
      }
      frontSamples.set(g, out);
      return out;
    };
    // (how much of a stretch of g's image lies on its front arc: each point by its nearest projected sample)
    const frontShare = (g, pts) => {
      const F = frontOf(g);
      if (!F.length) return 0;
      let n = 0;
      for (const q of pts) { let best = null, bd = Infinity; for (const f of F) { const d = (f.x - q.x) ** 2 + (f.y - q.y) ** 2; if (d < bd) { bd = d; best = f; } } if (best.front) n++; }
      return n / Math.max(1, pts.length);
    };
    // (the arc of ellipse P (the image of ring g) between the points with outward normals t0 and t1 that lies on g's arc FACING THE
    // EYE (2026-12-06, the user: the border at the patch is its camera-facing side, as at the border rings; chosen by which arc's
    // middle lay nearer the middle of the two parts' centers on screen, the thigh took the far arc, bent 106, pos -42, 145, -32,
    // yaw -315, pitch -62), ends left out)
    // (EXACT, 2026-12-09: the arc returned as one point at its end carrying the arc; which way round still judged on samples)
    const innerArc = (P, t0, t1, g) => {
      const span = (dir) => { let d = (((t1 - t0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); if (dir < 0) d -= 2 * Math.PI; return d; };
      const probe = (d) => { const n = Math.max(6, Math.ceil(Math.abs(d) / 0.12)), out = []; for (let k = 1; k < n; k++) out.push(ellipsePoint(P, t0 + (d * k) / n)); return out; };
      const d1 = span(1), d2 = span(-1);
      return [ellArcTo(P, t0, frontShare(g, probe(d1)) >= frontShare(g, probe(d2)) ? d1 : d2)];
    };
    // (the outward normal angle of ellipse P at its boundary point q)
    const normalAt = (P, q) => {
      const ca = Math.cos(P.angle), sa = Math.sin(P.angle), dx = q.x - P.center.x, dy = q.y - P.center.y;
      const x = dx * ca + dy * sa, y = -dx * sa + dy * ca, nx = x / (P.a * P.a), ny = y / (P.b * P.b);
      return Math.atan2(nx * sa + ny * ca, nx * ca - ny * sa);
    };
    // (EACH FOOT ITS OWN PART (2026-12-05, the user): its own record, fill, depth, tone and fades from its own center; `foot` marks
    // the side on the names list)
    const footNames = r.footNames || (r.footNames = Object.fromEntries(['L', 'R'].map((sd) => [sd, Object.assign(skinNames.filter((n) => n.endsWith(sd)), { foot: sd })])));
    // (EACH PART ON ITS OWN (2026-12-06, the user): its tone and fades are what they would be if the other parts did not exist: one
    // flat level and one fade size at its own center, the fades measured against its own outline only (a border ring is an
    // ordinary edge). Every smoothing across the rings (tone gradients, ring cross-fades and extensions, neighbors' fills in the
    // fades' outline, corners) was removed, to design the borders again from the ground up)
    const meanOf = (ns) => { const cs = ns.map(centerOf).filter(Boolean), js = cs.length ? cs : Object.values(r.joints); return { js, C: js.reduce((a, p) => ({ x: a.x + p.x / js.length, y: a.y + p.y / js.length, z: a.z + p.z / js.length }), { x: 0, y: 0, z: 0 }) }; };
    const meanOf3 = (ns) => { const cs = ns.map(centerOf).filter(Boolean); return cs.length ? { x: cs.reduce((a, c) => a + c.x, 0) / cs.length, y: cs.reduce((a, c) => a + c.y, 0) / cs.length, z: cs.reduce((a, c) => a + c.z, 0) / cs.length } : null; };
    // (BORDER RINGS ARE NO EDGE (the user): a part's fades are measured against its outline plus, past each of its border rings,
    // the ring's straight continuation away from the part (the hull of its image and its image moved RING_EXT body heights along
    // its axis): made from the ring alone, no neighbor's shape, so the part stays on its own; fades are clipped to its own fill)
    // (WHICH WAY (2026-12-10, the user: at knee flex 0 the bands glowed round the knees): away from the part's own center, or
    // TOWARD THE NEIGHBOR's across the ring, whichever lies farther off the ring's plane. A straight knee's center lies on both its
    // rings (they coincide): by its own center alone both continuations went one way, the knee's fades saw an open edge on the
    // other side at full strength, and the bands, mixing the knee as rendered there, glowed)
    const extOf = (rings, from, names) => rings.flatMap((rn) => {
      const g = ringOf[rn];
      if (!g || !from || !g.u || !g.v) return [];
      const n = { x: g.u.y * g.v.z - g.u.z * g.v.y, y: g.u.z * g.v.x - g.u.x * g.v.z, z: g.u.x * g.v.y - g.u.y * g.v.x };
      const nl = Math.hypot(n.x, n.y, n.z) || 1, off = (q) => ((q.x - g.center.x) * n.x + (q.y - g.center.y) * n.y + (q.z - g.center.z) * n.z) / nl;
      const own = -off(from), nb = neighborOf(rn, names), nbOff = nb ? off(nb) : 0;
      const sg = (Math.abs(nbOff) > Math.abs(own) ? nbOff : own) >= 0 ? 1 : -1;
      const k = RING_EXT * (r.height || 1) * sg / nl, c2 = { x: g.center.x + n.x * k, y: g.center.y + n.y * k, z: g.center.z + n.z * k };
      if (marginOf(g, true) < job.img) return [];
      // (the continuation shortened, if need be, to where it stays in front of the eye (this job's view): it reaches away from the
      // part, possibly behind the eye)
      let c3 = c2;
      if (partMargin({ center: c2, radius: g.radius, u: g.u, v: g.v }, true, camPos, job.f) < job.img) {
        let lo = 0, hi = 1;
        const at = (t) => ({ x: g.center.x + (c2.x - g.center.x) * t, y: g.center.y + (c2.y - g.center.y) * t, z: g.center.z + (c2.z - g.center.z) * t });
        for (let n = 0; n < 30; n++) { const t = (lo + hi) / 2; if (partMargin({ center: at(t), radius: g.radius, u: g.u, v: g.v }, true, camPos, job.f) >= job.img) lo = t; else hi = t; }
        c3 = at(lo);
      }
      // (its arcs within EXEMPT_TOL: the fades only see it blurred, by sigma of a few px)
      const L = hullLoop([ringIms[g.name] || projectedCircleEllipse(g.center, g.radius, g, projectPoint), projectedCircleEllipse(c3, g.radius, g, projectPoint)], EXEMPT_TOL / fit);
      if (!L || !okLoop(L)) return [];
      return [loopArea2(L) < 0 ? revPath(L) : L];   // (turned alike: the GPU fills the exempt loops as ONE nonzero union; the exact area, arcs included)
    });
    // (a part's border rings and the point they are continued away from: a segment's `ends` from its parts' center; a foot's leg
    // border from its ankle)
    const bordersOf = (names) => (names.foot ? extOf(['legBorder' + names.foot], r.joints['ankle' + names.foot], names)
      : (() => { const S = (r.segments || []).find((U) => U.parts === names); return S ? extOf(S.ends || [], meanOf3(S.parts), names) : []; })());
    // (the center of the part across border ring rn from the part `names`: the other segment ending on it, or the foot at the leg
    // border, or the shin seen from the foot)
    const neighborOf = (rn, names) => {
      const U = (r.segments || []).find((V) => V.parts !== names && (V.ends || []).includes(rn));
      if (U) return meanOf3(U.parts);
      if (rn.startsWith('legBorder') && !names.foot) return r.joints['ankle' + rn.slice(-1)] || null;
      return null;
    };
    // TEMPORARY (2026-12-06, the user: a green fade along the borders, to see them): per border ring, its HALF IN FRONT (the points
    // of the ring nearer the eye: the border, ringOrder) projected, a band BORDER_BAND x the fade's sigma wide either side of it (below: SEAMLESS);
    // the fade's mask is everything BUT that band (a big box and the band turned the other way: nonzero), so blurred it is the
    // color at the border line, falling off into each part (both parts get it, clipped to their own fills)
    const bandsOf = (names) => {   // (on the REAL screen, from 3D: the same on any job)
      const rings = names.foot ? ['legBorder' + names.foot] : ((r.segments || []).find((U) => U.parts === names) || {}).ends || [];
      if (bandMemo.has(names)) return bandMemo.get(names);
      // (A PART'S BANDS DO NOT OVERLAP (2026-12-06, the user: the knee - shin border was not seamless): each band is only the skin
      // nearer its own ring's front arc than the part's other border arcs (cut along their bisector). A short part (the knee, bent
      // 47) lay wholly inside both its bands' blurs, so the one drawn last (the thigh's mean) covered the other's even at its own
      // border line, where the shin began in the knee - shin mean: a seam. Now each border line shows its own band's color)
      const arcs = rings.map((rn) => arcOf(rn)).filter(Boolean), out = [];
      settle();
      // (the MASK built only when read: a fade too thin to show (skinParts, FADE_MIN_PX) never asks for it (2026-12-06: the bands'
      // contours were about half of a far rig's build))
      for (const A of arcs) {
        let mask = null;
        const bd = { th: A.th, get mask() {
          if (mask) return mask;
          const bandLoops = distanceLoops(A.P, A.w, arcs.filter((B) => B !== A).map((B) => ({ P: B.P, off: 0 })));
          if (!bandLoops.length) return (mask = []);
          const area = (L) => { let a = 0; for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; a += p.x * q.y - q.x * p.y; } return a; };
          const flip = (area(bandLoops[0]) > 0) === (area(A.box) > 0);   // (the outermost loop (first) wound against the box: a hole in it)
          return (mask = [A.box, ...bandLoops.map((L) => (flip ? L.slice().reverse() : L))]);
        } };
        // (PER PIXEL (borderBands.pixel): the band as its exact front arc, the part's other border arc (its cut) and its reach on
        // screen: the GPU computes the blurred band itself, no mask)
        const oth = arcs.filter((B) => B !== A);
        if (A.H && oth.every((B) => B.H)) {
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (const p of A.P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
          const pad = A.w + 1.5 * A.th;   // (w and 3 sigma)
          bd.band = { H: A.H, other: oth.length ? oth[0].H : null, w: A.w, sigma: A.th / 2, box: [x0 - pad, y0 - pad, x1 + pad, y1 + pad], mix: A.setMix || A.mix || null };
        }
        const col = settled(A);
        if (col) bd.color = col;
        out.push(bd);
      }
      bandMemo.set(names, out);
      return out;
    };
    // (A PART COLLAPSING ON SCREEN (2026-12-06, bent 47, pos -43, 121, -2, yaw 1, pitch -40): the knee's two front arcs lay on one
    // line, the knee hidden between them, so the thigh met the shin there: the thigh in its band's color (thigh - knee mean), the
    // shin in its (knee - shin mean), a seam of half their difference. Per segment with two colored borders, the two bands' colors
    // move to their mean as their front arcs come together on screen (k: 0 on one line, 1 from 2 w apart, smooth), so a part with
    // nothing to show passes its neighbors one color; a long part (the shin) keeps its own)
    const settle = () => {
      if (bandMemo.has(r)) return;
      bandMemo.set(r, true);
      const near = (P, Q) => { let e = Infinity; for (const p of [P[0], P[P.length >> 1], P[P.length - 1]]) for (let s = 0; s + 1 < Q.length; s++) { const a = Q[s], b = Q[s + 1], dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy; let t = L > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; e = Math.min(e, Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y)); } return e; };
      for (const S of r.segments || []) {
        const [A, B] = (S.ends || []).map(arcOf);
        if (!A || !B || !A.color || !B.color) continue;
        const h = Math.min(near(A.P, B.P), near(B.P, A.P)), u = Math.max(0, Math.min(1, h / (2 * Math.max(A.w, B.w)))), k = u * u * (3 - 2 * u);
        const M = mixHex(A.set || A.color, B.set || B.color, 0.5);
        A.set = mixHex(M, A.set || A.color, k); B.set = mixHex(M, B.set || B.color, k);
        const mA = A.setMix || A.mix, mB = B.setMix || B.mix;   // (the mixes alike: the weights)
        if (mA && mB) {
          const Mm = blendMix(mA, mB, 0.5); A.setMix = blendMix(mA, Mm, k); B.setMix = blendMix(mB, Mm, k);
          // (the sides as in each band's own mix; a part from the other band lies beyond this segment: on its side)
          for (const [X, mX] of [[A, mA], [B, mB]]) { const own = mX.get(S.parts); for (const [n, e] of X.setMix) { const o = mX.get(n); e.side = o ? o.side : own ? own.side : 0; } }
        }
      }
    };
    const settled = (A) => A.set || A.color;
    const blendMix = (P, Q, k) => {   // (k P + (1 - k) Q, part by part)
      const m = new Map();
      for (const [n, e] of P) m.set(n, { w: k * e.w, tone: e.tone });
      for (const [n, e] of Q) { const o = m.get(n); if (o) o.w += (1 - k) * e.w; else m.set(n, { w: (1 - k) * e.w, tone: e.tone }); }
      return m;
    };
    const arcOf = (rn) => {   // (a border ring's front arc on the real screen, its band's width and color: once a frame, both its parts)
      {
        const g = ringOf[rn];
        if (!g || !g.u || !g.v) return null;   // (its center may be behind the eye: the front arc's part in front still borders (2026-12-10))
        if (bandMemo.has(g)) return bandMemo.get(g);
        bandMemo.set(g, null);
        // (SEAMLESS (2026-12-06, the user: the two parts' greens differed at the border): the fade's strength at the border line is
        // the blurred band's peak, erf(w / (sigma sqrt 2)): with the band 1.2 sigma either side it was 0.77, so 23% of each part's
        // OWN tone showed through and the parts' tones differ. Now the band reaches BORDER_BAND sigma either side (peak 0.988:
        // the same green on both sides to about 1%), sigma narrowed by BORDER_SIGMA so the fade reaches as far as before)
        // (px per unit by the ring center's DISTANCE, as the fades (shadingNow): not by its depth along the view, which changed
        // with the camera's turn alone)
        const gd = Math.hypot(g.center.x - camPos.x, g.center.y - camPos.y, g.center.z - camPos.z) || 1;
        const th = BORDER_SIGMA * BORDER_FADE * (r.height || 1) * real.projector.persp.s / gd, w = BORDER_BAND * th / 2;   // (th: 2 sigma, canvas px)
        // (BY DISTANCE FROM THE BORDER IN EVERY DIRECTION (2026-12-06, the user): a band along the ring's FRONT ARC only (the user:
        // only the part of a ring facing the eye matters), ROUND ENDS, then blurred: the blur falls off alike in every direction, so
        // skin leaving the border diagonally and along the outline is green too, and the round ends keep the green full where the
        // arc meets the outline (square ends cut it off along the edges and halved it at the ends). Tried: the skin within w along
        // the leg (the ring moved -w and +w, their front arcs joined): only straight along the leg, and its far edge, the moved
        // ring's front arc, lay about where the ring's back arc is drawn: the green seemed to fade along the dashed arc)
        // (COST (2026-12-10): the surface test below ran 1408 times a frame (96 samples, edges bisected 20 times with two calls each),
        // ~7 solids each by 3 fixed-point steps: most of the build. Now 48 samples (the edges are still bisected to ~1e-5 rad), one
        // call per bisection step, one exact step for a round ball (its support does not depend on the plane), nothing allocated)
        const uu = g.u.x * g.u.x + g.u.y * g.u.y + g.u.z * g.u.z || 1, vv = g.v.x * g.v.x + g.v.y * g.v.y + g.v.z * g.v.z || 1, N = 48;
        const ptAt = (t) => { const c = Math.cos(t) * g.radius, sn = Math.sin(t) * g.radius; return { x: g.center.x + g.u.x * c + g.v.x * sn, y: g.center.y + g.u.y * c + g.v.y * sn, z: g.center.z + g.u.z * c + g.v.z * sn }; };
        // (FRONT BY EACH PART'S OWN SURFACE (2026-12-10, the user: pos 15, 114, -41, yaw 127, pitch -26, knee 118, a light patch on
        // the thigh: the thigh's band at the knee ring mixing in the hidden knee and shin). The ring's normal in its own plane treats the
        // leg as a straight tube; the thigh TAPERS to the knee, so seen from its thick end the knee ring's near half faces away on the
        // thigh's real surface and lies behind the thigh's bulk, yet read as front. Now a ring point is front only if it faces the eye
        // on BOTH parts it joins: on each, the part's tangent plane there (through the ring's tangent line, touching the part's other
        // balls and rings: its hull's), so a point either part hides (convex: facing away from it) has no band. A side with no
        // part built (the leg opening's torso) is not tested)
        const sides = [];
        for (const U of r.segments || []) if ((U.ends || []).includes(rn)) sides.push(U.parts);
        if (rn.startsWith('legBorder') && r.footNames && r.footNames[rn.slice(-1)]) sides.push(r.footNames[rn.slice(-1)]);
        const solids = sides.map((names) => names.filter((n) => n !== rn).map((n) => ballOf[n] || ringOf[n]).filter((O) => O && O.center && !O.point));
        // (per side its solids flattened once: center, kind (0 a round ball: its radius; 1 a ring: radius, u, v; 2 a squashed ball:
        // its axes), and the sum of their centers; no allocation per call, sqrt for hypot, angles wrapped by a branch (2026-12-10))
        const sideData = solids.filter((S) => S.length).map((S) => {
          let sx = 0, sy = 0, sz = 0;
          const L = S.map((O) => { sx += O.center.x; sy += O.center.y; sz += O.center.z; return O.u && O.v ? { O, k: 1 } : O.axes ? { O, k: 2 } : { O, k: 0, r: O.radius || 0 }; });
          return { L, sx, sy, sz, n: S.length };
        });
        const faces = (t) => {
          const c = Math.cos(t), sn = Math.sin(t), gr = g.radius, uX = g.u.x, uY = g.u.y, uZ = g.u.z, vX = g.v.x, vY = g.v.y, vZ = g.v.z;
          const Xx = g.center.x + (uX * c + vX * sn) * gr, Xy = g.center.y + (uY * c + vY * sn) * gr, Xz = g.center.z + (uZ * c + vZ * sn) * gr;
          if (!(realDepthOf({ x: Xx, y: Xy, z: Xz }) > NEAR)) return false;
          const Ex = camPos.x - Xx, Ey = camPos.y - Xy, Ez = camPos.z - Xz;
          let nx = uX * c / uu + vX * sn / vv, ny = uY * c / uu + vY * sn / vv, nz = uZ * c / uu + vZ * sn / vv;   // (ringNormal)
          const d = g.axis;
          if (d) { const k = nx * d.x + ny * d.y + nz * d.z; nx -= k * d.x; ny -= k * d.y; nz -= k * d.z; }
          if (!(nx * Ex + ny * Ey + nz * Ez > 0)) return false;
          const tx = -uX * sn + vX * c, ty = -uY * sn + vY * c, tz = -uZ * sn + vZ * c, t2 = tx * tx + ty * ty + tz * tz || 1;
          const k0 = (nx * tx + ny * ty + nz * tz) / t2;
          let e1x = nx - k0 * tx, e1y = ny - k0 * ty, e1z = nz - k0 * tz;
          const l1 = Math.sqrt(e1x * e1x + e1y * e1y + e1z * e1z) || 1; e1x /= l1; e1y /= l1; e1z /= l1;
          let fx = ty * e1z - tz * e1y, fy = tz * e1x - tx * e1z, fz = tx * e1y - ty * e1x;   // (tt x e1)
          const l2 = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1; fx /= l2; fy /= l2; fz /= l2;
          for (const D of sideData) {
            // (e2 toward this part; the plane's normal cos phi e1 + sin phi e2; each solid bounds phi from above where the plane
            // touches it: A cos phi + B sin phi + support = 0 (A, B: its center from X along e1, e2), the root nearest the ring's
            // own normal; the support of a ring or squashed ball depends on the normal: 3 fixed-point steps)
            const sg = (D.sx - D.n * Xx) * fx + (D.sy - D.n * Xy) * fy + (D.sz - D.n * Xz) * fz >= 0 ? 1 : -1;
            const e2x = fx * sg, e2y = fy * sg, e2z = fz * sg;
            let phi = Infinity;
            for (const { O, k, r } of D.L) {
              const wx = O.center.x - Xx, wy = O.center.y - Xy, wz = O.center.z - Xz;
              const A = wx * e1x + wy * e1y + wz * e1z, B = wx * e2x + wy * e2y + wz * e2z, R = Math.sqrt(A * A + B * B), psi = Math.atan2(B, A);
              let f = 0, ok = true;
              for (let st = 0, steps = k ? 3 : 1; st < steps; st++) {
                let sp = r;
                if (k) {
                  const cf = Math.cos(f), sf = Math.sin(f), vx = cf * e1x + sf * e2x, vy = cf * e1y + sf * e2y, vz = cf * e1z + sf * e2z;
                  if (k === 1) { const p = vx * O.u.x + vy * O.u.y + vz * O.u.z, q2 = vx * O.v.x + vy * O.v.y + vz * O.v.z; sp = O.radius * Math.sqrt(p * p + q2 * q2); }
                  else { let a2 = 0; for (const [dd, kk] of O.axes) { const p = kk * (vx * dd.x + vy * dd.y + vz * dd.z); a2 += p * p; } sp = Math.sqrt(a2); }
                }
                const q = -sp / R;
                if (!(q >= -1 && q <= 1)) { ok = false; break; }   // (the line runs through it: no bound from it)
                f = psi - Math.acos(q);
                if (f <= -Math.PI) f += 2 * Math.PI;   // (psi in (-pi, pi], acos in [0, pi]: wrapped into (-pi, pi])
              }
              if (ok && f < phi) phi = f;
            }
            if (phi === Infinity) continue;
            const cp = Math.cos(phi), sp2 = Math.sin(phi);
            if (!((cp * e1x + sp2 * e2x) * Ex + (cp * e1y + sp2 * e2y) * Ey + (cp * e1z + sp2 * e2z) * Ez > 0)) return false;
          }
          return true;
        };
        // (MEMO AND WARM START (2026-12-10): the facing arc depends on the eye's position and the view's direction (the eye's plane)
        // and the pose: kept per ring (`r.faceMemo`) and reused while those are the same (a still frame); else, from last frame's
        // arc: checked by 12 samples in it and 8 outside, each end found from where it was (steps doubling from 1e-3 rad until the
        // side flips, then halved to 8e-6 rad, as the full search's precision). Anything off (a sample on the wrong side, an end
        // moved over 0.5 rad, an arc under 45 degrees or over 315): the full search)
        const fwd = basis.forward, fm = r.faceMemo || (r.faceMemo = new Map()), Pm = fm.get(rn);
        const sameEye = Pm && Pm.of === r.balls && Pm.x === camPos.x && Pm.y === camPos.y && Pm.z === camPos.z && Pm.fx === fwd.x && Pm.fy === fwd.y && Pm.fz === fwd.z && Pm.fit === fit && Pm.dbg === debug.on;   // (fit, Debug: the leg's tiers morph its balls)
        const halve = (x, y) => { for (let k = 0; k < 40 && Math.abs(x - y) > 8e-6; k++) { const m = (x + y) / 2; if (faces(m)) x = m; else y = m; } return (x + y) / 2; };   // (x facing, y not)
        const warm = (a, b) => {
          const L = b - a, TAU = 2 * Math.PI;
          if (!(L > Math.PI / 4 && L < TAU - Math.PI / 4)) return null;
          for (let k = 0; k < 12; k++) if (!faces(a + (L * (k + 0.5)) / 12)) return null;
          for (let k = 0; k < 8; k++) if (faces(b + ((TAU - L) * (k + 0.5)) / 8)) return null;
          const end = (e, dir) => {   // (dir: the side the outside lies on)
            const fe = faces(e);
            let last = e;
            for (let h = 1e-3; h < 0.6; h *= 2) {
              const t = e + (fe ? dir : -dir) * h;
              if (faces(t) !== fe) return fe ? halve(last, t) : halve(t, last);
              last = t;
            }
            return null;
          };
          const ta1 = end(a, -1), tb1 = ta1 === null ? null : end(b, 1);
          return tb1 === null || !(tb1 > ta1) ? null : [ta1, tb1];
        };
        let ta, tb, whole0 = false, none = false;
        if (sameEye) ({ ta, tb, whole0, none } = Pm);
        else {
          const w = Pm && Pm.of === r.balls && !Pm.none && !Pm.whole0 ? warm(Pm.ta, Pm.tb) : null;
          if (w) [ta, tb] = w;
          else {
            const fs = []; for (let i = 0; i < N; i++) fs.push(faces((2 * Math.PI * i) / N));
            let best = null;
            if (fs.every(Boolean)) best = [0, N];
            else for (let i = 0; i < N; i++) if (fs[i] && !fs[(i + N - 1) % N]) { let j = i; while (fs[(j + 1) % N] && j - i < N) j++; if (!best || j - i > best[1] - best[0]) best = [i, j]; }
            if (!best) none = true;
            else {
              const edge = (x, y) => { const fx = faces(x); for (let k = 0; k < 14; k++) { const m = (x + y) / 2; if (faces(m) === fx) x = m; else y = m; } return (x + y) / 2; };
              const step = (2 * Math.PI) / N;
              whole0 = best[1] - best[0] >= N;
              ta = whole0 ? 0 : edge(best[0] * step, (best[0] - 1) * step); tb = whole0 ? 2 * Math.PI : edge(best[1] * step, (best[1] + 1) * step);
            }
          }
          fm.set(rn, { of: r.balls, x: camPos.x, y: camPos.y, z: camPos.z, fx: fwd.x, fy: fwd.y, fz: fwd.z, fit, dbg: debug.on, ta, tb, whole0, none });
        }
        if (none) return null;
        // (an arc reaching toward the eye's plane runs off to infinity on screen: its ends kept within a box CLIP_VIEWS views wide
        // round the view (the band is far narrower), found by samples and bisection; none in it: no band)
        {
          const R0 = CLIP_VIEWS * Math.max(view.x1 - view.x0, view.y1 - view.y0), mx = (view.x0 + view.x1) / 2, my = (view.y0 + view.y1) / 2;
          const inBox = (t) => { const X = ptAt(t); if (!(realDepthOf(X) > NEAR)) return false; const q = realPP(X); return Math.abs(q.x - mx) < R0 && Math.abs(q.y - my) < R0; };
          const K = 64, ins = []; for (let i = 0; i <= K; i++) ins.push(inBox(ta + ((tb - ta) * i) / K));
          const i0 = ins.indexOf(true), i1 = ins.lastIndexOf(true);
          if (i0 < 0) return null;
          const cut = (x, y) => { for (let k = 0; k < 30; k++) { const m = (x + y) / 2; if (inBox(m)) x = m; else y = m; } return x; };
          const tAt = (i) => ta + ((tb - ta) * i) / K;
          const na = i0 > 0 ? cut(tAt(i0), tAt(i0 - 1)) : ta, nb = i1 < K ? cut(tAt(i1), tAt(i1 + 1)) : tb;
          ta = na; tb = nb;
        }
        const whole = whole0 && ta === 0 && tb === 2 * Math.PI;
        const P = [];
        // (steps: about w / 3 each on screen (the band is blurred over about w), 4 to 32)
        let len = 0; { let q = realPP(ptAt(ta)); for (let i = 1; i <= 8; i++) { const p2 = realPP(ptAt(ta + ((tb - ta) * i) / 8)); len += Math.hypot(p2.x - q.x, p2.y - q.y); q = p2; } }
        const nP = Math.max(4, Math.min(24, Math.ceil((1.5 * len) / Math.max(w, 1e-9))));   // (steps about 2 w / 3: w / 3 until 2026-12-06; the blur, about 0.4 w, hides them)
        for (let i = 0; i <= nP; i++) P.push(realPP(ptAt(ta + ((tb - ta) * i) / nP)));
        // (the front arc EXACT, for the per-pixel bands (borderBands.pixel): the ring's image as a rational function of its own
        // angle, screen (x, y) = (H0 . v, H1 . v) / (H2 . v), v = (1, cos t, sin t), t in [ta, tb] (camera space is linear in v, the
        // projection divides by depth), on [ta, tb] all in front of the eye. Any ring: wholly in front (an ellipse), crossing the
        // eye's plane (a hyperbola's branch), its center behind the eye. (2026-12-09..10: an ellipse fit [cx, cy, a, b, rot, lo, hi]
        // when the whole ring was in front, else the old masks, and no band at all once the center was behind the eye: the thigh's
        // top band vanished and the other switched to masks as the camera turned beside the thigh)
        let H = null;
        {
          const pj = real.projector, s0 = pj.persp.s, pcx = pj.persp.cx, pcy = pj.persp.cy, E = camPos;
          const Cc = pj.toCamera(g.center), Uc = pj.toCamera({ x: E.x + g.u.x * g.radius, y: E.y + g.u.y * g.radius, z: E.z + g.u.z * g.radius });
          const Vc = pj.toCamera({ x: E.x + g.v.x * g.radius, y: E.y + g.v.y * g.radius, z: E.z + g.v.z * g.radius });
          const row = (f) => [f(Cc), f(Uc), f(Vc)];
          H = [...row((c) => s0 * c.x + pcx * c.z), ...row((c) => pcy * c.z - s0 * c.y), ...row((c) => c.z), ta, tb];
        }
        // (the points within w of the arc, by its contour (marching squares over the arc's box, cells w / 6): the band is wide next
        // to the ring's curve on screen, so offset lines folded over themselves; loops wound with the inside on their left)
        const R = 4 * Math.max(view.x1 - view.x0, view.y1 - view.y0), cx = (view.x0 + view.x1) / 2, cy = (view.y0 + view.y1) / 2;
        const box = [{ x: cx - R, y: cy - R }, { x: cx + R, y: cy - R }, { x: cx + R, y: cy + R }, { x: cx - R, y: cy + R }];
        const bd = { th, w, P, box, H };
        // (ITS COLOR (2026-12-06, the user): between two parts of the same base color, the MEAN of their two tones (each its flat
        // tone by its own angle between the light and the eye, as skinParts; not their fades): it shows the same on both sides, so
        // each part fades from that mean into its own tone. Parts of different base colors: the green, for now)
        const owners = (r.segments || []).filter((U) => (U.ends || []).includes(rn)).map((U) => ({ names: U.parts, color: U.color || SKIN }));
        if (rn.startsWith('legBorder')) owners.push({ names: footNames[rn.slice(-1)], color: SKIN });
        if (owners.length === 2 && owners[0].color === owners[1].color && r.shading && light.on && light.dir) {
          const toneAt = ({ names, color }) => {
            const { C } = meanOf(names), Ld = light.dir, vx = camPos.x - C.x, vy = camPos.y - C.y, vz = camPos.z - C.z, vl = Math.hypot(vx, vy, vz) || 1;
            return mixHex(shadeOf(color), litOf(color), (1 + (vx * Ld.x + vy * Ld.y + vz * Ld.z) / vl) / 2);
          };
          const t0 = toneAt(owners[0]), t1 = toneAt(owners[1]);
          bd.color = mixHex(t0, t1, 0.5);
          // (its MIX (2026-12-10, the user): the parts it joins with their weights and flat tones: on the GPU the band shows the
          // weighted mean of the parts AS RENDERED at each pixel, their own dark / light fades included (plan.js band recipes))
          // (each with its SIDE of the front arc on screen (2026-12-10, `side`: +1 left of the arc's increasing angle, -1 right):
          // the band CROSSFADES, the parts even on the border, each part's share falling off on the other side over the band's width
          // (webgl2.js bandColor): an even mix across the whole band showed each part extrapolated on its neighbor's side, its fades
          // along its ring's straight continuation's sides (pos 45, 99, -53, yaw 131, pitch -10, zoom 1.82, flex 96). The part on the
          // EYE's side of the ring's plane covers the ring's image (ringOrder), so it lies on the arc's inner side)
          let s0 = 0;
          {
            const tm = (ta + tb) / 2, X = ptAt(tm), pm = realPP(X), p2 = realPP(ptAt(tm + 1e-4));
            const Xi = { x: g.center.x + (X.x - g.center.x) * 0.95, y: g.center.y + (X.y - g.center.y) * 0.95, z: g.center.z + (X.z - g.center.z) * 0.95 }, pi = realPP(Xi);
            const inner = (-(p2.y - pm.y)) * (pi.x - pm.x) + (p2.x - pm.x) * (pi.y - pm.y) > 0 ? 1 : -1;
            const n = { x: g.u.y * g.v.z - g.u.z * g.v.y, y: g.u.z * g.v.x - g.u.x * g.v.z, z: g.u.x * g.v.y - g.u.y * g.v.x };
            const off = (q) => (q.x - g.center.x) * n.x + (q.y - g.center.y) * n.y + (q.z - g.center.z) * n.z;
            const dAB = off(meanOf(owners[0].names).C) - off(meanOf(owners[1].names).C), e = off(camPos);
            if (dAB && e) s0 = (dAB > 0) === (e > 0) ? inner : -inner;
          }
          bd.mix = new Map([[owners[0].names, { w: 0.5, tone: t0, side: s0 }], [owners[1].names, { w: 0.5, tone: t1, side: -s0 }]]);
        }
        bandMemo.set(g, bd);
        return bd;
      }
    };
    // (DEBUG, 2026-12-06, the user: each BORDER ring drawn SOLID on its arc facing the eye (its outward normal in its plane toward
    // the eye: the border, as bandsOf) and DASHED on the arc facing away; runs of its points in front of the eye)
    const borderNames = () => new Set([...(r.segments || []).flatMap((S) => S.ends || []), 'legBorderL', 'legBorderR',
      // (and the knee CONTACT PATCHES (2026-12-06): the parts' border there is its arc facing the eye too)
      ...[...(r.balls || []), ...(r.rings || [])].map((O) => O.clear && O.clear.patch).filter(Boolean)]);
    // (EXACT, 2026-12-09: a ring wholly in front draws each run as an ARC of its exact image (projectedCircleEllipse), between the
    // front / back changes, each bisected; only a ring reaching the eye's plane is still sampled)
    const borderArcs = (g) => {
      const uu0 = g.u.x * g.u.x + g.u.y * g.u.y + g.u.z * g.u.z || 1, vv0 = g.v.x * g.v.x + g.v.y * g.v.y + g.v.z * g.v.z || 1;
      const X3 = (t) => { const c = Math.cos(t), sn = Math.sin(t); return { x: g.center.x + (g.u.x * c + g.v.x * sn) * g.radius, y: g.center.y + (g.u.y * c + g.v.y * sn) * g.radius, z: g.center.z + (g.u.z * c + g.v.z * sn) * g.radius }; };
      const fr = (t) => { const X = X3(t), n = ringNormal(g, Math.cos(t), Math.sin(t), uu0, vv0); return n.x * (camPos.x - X.x) + n.y * (camPos.y - X.y) + n.z * (camPos.z - X.z); };
      const M = 128, ts = Array.from({ length: M }, (_, i) => (2 * Math.PI * i) / M);
      if (ts.every((t) => realDepthOf(X3(t)) > EYE_LIM)) {
        const E0 = projectedCircleEllipse(g.center, g.radius, g, realPP);
        if (E0 && E0.a > 0 && E0.b > 0) {
          const eC = ellArc(E0, 0, 0), roots = [];
          for (let i = 0; i < M; i++) {
            const a = ts[i], b = a + (2 * Math.PI) / M, fa = fr(a), fb = fr(b);
            if ((fa > 0) !== (fb > 0)) { let lo = a, hi = b; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if ((fr(m) > 0) === (fa > 0)) lo = m; else hi = m; } roots.push((lo + hi) / 2); }
          }
          const run = (t0, t1) => {
            const P0 = realPP(X3(t0)), P1 = realPP(X3(t1)), Pm = realPP(X3((t0 + t1) / 2));
            if (Math.abs(t1 - t0) >= 2 * Math.PI - 1e-9) {   // (the whole ring: two halves)
              const Ph = realPP(X3(t0 + Math.PI)), q1 = realPP(X3(t0 + Math.PI / 2)), q2 = realPP(X3(t0 + 1.5 * Math.PI));
              return [{ x: P0.x, y: P0.y }, { x: Ph.x, y: Ph.y, arc: arcThrough(eC, P0, q1, Ph) }, { x: P0.x, y: P0.y, arc: arcThrough(eC, Ph, q2, P0) }];
            }
            return [{ x: P0.x, y: P0.y }, { x: P1.x, y: P1.y, arc: arcThrough(eC, P0, Pm, P1) }];
          };
          if (!roots.length) return [{ dashed: !(fr(0) > 0), pts: run(0, 2 * Math.PI) }];
          return roots.map((r0, i) => { const r1 = i + 1 < roots.length ? roots[i + 1] : roots[0] + 2 * Math.PI; return { dashed: !(fr((r0 + r1) / 2) > 0), pts: run(r0, r1) }; });
        }
      }
      // (a ring reaching the eye's plane: EXACT too (2026-12-09): each run between the front / back changes as homogeneous conics,
      // cut exactly at the eye's plane (homRuns: a hyperbola's or parabola's piece there))
      const out = [], rts = [];
      for (let i = 0; i < M; i++) {
        const a = ts[i], b = a + (2 * Math.PI) / M, fa = fr(a), fb = fr(b);
        if ((fa > 0) !== (fb > 0)) { let lo = a, hi = b; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if ((fr(m) > 0) === (fa > 0)) lo = m; else hi = m; } rts.push((lo + hi) / 2); }
      }
      const Ug = { x: g.u.x * g.radius, y: g.u.y * g.radius, z: g.u.z * g.radius }, Vg = { x: g.v.x * g.radius, y: g.v.y * g.radius, z: g.v.z * g.radius };
      if (!rts.length) for (const pts of circlePaths(g.center, Ug, Vg, 0, 2 * Math.PI, realH, EYE_LIM, true)) out.push({ dashed: !(fr(0) > 0), pts });
      rts.forEach((r0, i) => {
        const r1 = i + 1 < rts.length ? rts[i + 1] : rts[0] + 2 * Math.PI, dashed = !(fr((r0 + r1) / 2) > 0);
        for (const pts of circlePaths(g.center, Ug, Vg, r0, r1, realH, EYE_LIM, false)) out.push({ dashed, pts });
      });
      return out.filter((a) => a.pts.length > 1);
    };
    // (`exempt`: a reused skin's kept loops, mapped when read)
    const shadingNow = (names = skinNames, exempt = null) => {
      if (!(r.shading && light.on && light.dir)) return null;
      const L = light.dir;
      const { js, C } = meanOf(names);
      const vx = camPos.x - C.x, vy = camPos.y - C.y, vz = camPos.z - C.z, vl = Math.hypot(vx, vy, vz) || 1;
      const c = (vx * L.x + vy * L.y + vz * L.z) / vl, sn = Math.sqrt(Math.max(0, 1 - c * c));
      const sh = { level: (1 + c) / 2, dir: { x: 0, y: 0 }, sin: sn, dark: 0, light: 0, exempt: [], names };   // (names: the part, for the bands' mixes)
      // (its fades' size and direction at its center, from the EYE'S POSITION ONLY (2026-12-10, the user: turning the camera
      // without moving it must not change a part's look): px per unit by the center's DISTANCE (px per unit at depth Z is s / Z:
      // the center's depth along the view fell toward 0 as the camera turned it toward the screen's edge, a thigh beside the eye
      // grew its fades 423 -> 1394 px over 27 degrees of yaw), the direction the light's part across the view ray to the center,
      // in the camera's right / up (the image sphere's tangent there: no blow-up near the eye's plane, defined behind it too;
      // the screen's own perspective direction differs only by the off-axis stretch). Before, a center behind the eye switched
      // to the part farthest in front: the fades jumped (1394 -> 67 px, their direction flipped).)
      if (vl > 1e-9) {
        const Lc = real.projector.toCamera({ x: camPos.x + L.x, y: camPos.y + L.y, z: camPos.z + L.z }), Pc = real.projector.toCamera(C);
        const wx = Pc.x / vl, wy = Pc.y / vl, wz = Pc.z / vl, lw = Lc.x * wx + Lc.y * wy + Lc.z * wz;
        const px = Lc.x - lw * wx, py = -(Lc.y - lw * wy), dl = Math.hypot(px, py), scale = real.projector.persp.s / vl;
        sh.dir = dl > 1e-9 ? { x: px / dl, y: py / dl } : { x: 0, y: 0 };
        sh.dark = r.shading.dark * (1 - c) / 2 * scale; sh.light = r.shading.light * sn * scale;
        if (exempt) Object.defineProperty(sh, 'exempt', { get: exempt, configurable: true, enumerable: true });
        else { let ex = null; Object.defineProperty(sh, 'exempt', { get: () => ex || (ex = bordersOf(names)), configurable: true, enumerable: true }); }
      }
      sh.borders = bandsOf(names);
      return sh;
    };
    // ORDER AT THE BORDER RINGS (2026-12-05, the user: the border between two parts is the ring's half IN FRONT, toward the eye):
    // the region inside a ring's image belongs to the part on the EYE's SIDE of the ring's plane (a ray through it meets the
    // surface before it crosses the ring), so that part is drawn over its neighbor (both fill the ring's image): its far arc then
    // lies inside its own body and the seam shown is the near arc. Each pair's depths are moved to their middle, the eye's side
    // nearer, if they are the other way round; repeated along the leg (a chain: no cycles). (By the parts' own mean depths, a
    // bent knee was drawn over the thigh and the thigh stopped at the ring's back half.)
    const ringOrder = (recs) => {
      const byName = new Map(recs.map((q) => [q.segment || (q.foot ? 'foot' + q.foot : ''), q]));
      const pairs = [];
      for (const S of r.segments || []) (S.ends || []).forEach((rn, i) => {
        const nx = S.next && S.next[i], g = ringOf[rn];
        if (!nx || !g || !g.u || !g.v) return;
        const sd = S.name.slice(-1), on = nx === 'foot' ? 'foot' + sd : nx, A = byName.get(S.name), B = byName.get(on);
        if (!A || !B) return;
        const n = { x: g.u.y * g.v.z - g.u.z * g.v.y, y: g.u.z * g.v.x - g.u.x * g.v.z, z: g.u.x * g.v.y - g.u.y * g.v.x };
        const side = (P) => (P.x - g.center.x) * n.x + (P.y - g.center.y) * n.y + (P.z - g.center.z) * n.z;
        const cA = meanOf3(S.parts), oS = (r.segments || []).find((U) => U.name === on), cB = nx === 'foot' ? r.joints['ankle' + sd] : oS && meanOf3(oS.parts);
        if (!cA || !cB) return;
        // (the two parts lie on opposite sides: the side from the center farther off the plane; a straight knee's center is on it)
        const e = side(camPos), sA = side(cA), sB = side(cB), a = Math.abs(sA) >= Math.abs(sB) ? Math.sign(sA) : -Math.sign(sB);
        if (!a || Math.abs(e) < 1e-9) return;
        pairs.push(e * a > 0 ? [A, B] : [B, A]);   // ([front, back])
      });
      for (let pass = 0; pass < 8; pass++) {
        let moved = false;
        for (const [F, Bk] of pairs) if (F.depth >= Bk.depth) {
          const m = (F.depth + Bk.depth) / 2, eps = 1e-4 * (Math.abs(m) + 1);
          F.depth = m - eps; Bk.depth = m + eps; moved = true;
        }
        if (!moved) break;
      }
    };
    // (its DEPTH in the draw order, as any shape's: the skin's balls' mean depth; the GPU backends place the skin by it)
    const depthNow = (names = skinNames) => {
      let s = 0, n = 0;
      for (const nm of names) { const C = names.foot ? ballOf[nm] && ballOf[nm].center : centerOf(nm); if (C) { s += realDepthOf(C); n++; } }
      return n ? s / n : 0;
    };
    // REUSE (2026-12-02, Debug off): the skin built for an earlier frame (`r.kept`: its loops, texture bands and exempt hulls, and
    // the images they were built from) is drawn again under the 2D affine map that best carries the kept images' centers to this
    // frame's (least squares), while every image (balls and rings) mapped that way stays within MODEL_REUSE_PX of this frame's
    // (their supports compared at 8 angles: the hulls, bent sides and crossings are built from the images alone), the detail has
    // not moved the morph by more than that, and, with texture lines, the view has not turned them more than that round the toes
    // (their visible ends are cut by the toes' silhouettes in 3D). Else rebuilt, and kept as the new reference. The tone and the
    // fades' size and direction are computed fresh every frame (cheap).
    // (REUSE on the rig's chart (2026-12-10): compared there, so a camera that only turns keeps the skin whole (the same images);
    // with objects off screen or on charts of their own: while the same ones are, the kept records being the ones then drawn. An
    // object's own chart job is built afresh)
    // (a KEPT record set redrawn under M (the kept chart's points to this frame's; feet and segments, each its own record): the
    // whole rig's (`r.kept`) or one object's (`r.keptObj`, below))
    const emitKept = (M, feetG, segsG, withBones) => {
      {
        const mp = job.map;
        const affL = (T) => {   // (a path under the affine map T; arcs mapped exactly: an affine map carries c, U, V)
          const mf = (q) => ({ x: T.a * q.x + T.c * q.y + T.e, y: T.b * q.x + T.d * q.y + T.f }), ml = (v) => ({ x: T.a * v.x + T.c * v.y, y: T.b * v.x + T.d * v.y });
          return (L) => { let o = L.map((q) => (q.arc ? { ...mf(q), arc: mapArc(q.arc, mf, ml) } : q.bez ? { ...mf(q), bez: { ...mf(q.bez), w: q.bez.w } } : mf(q))); if (M.flip) o = revPath(o); o.tag = L.tag; return o; };
        };
        const inChart = affL(M);
        // (the loops, bands and exempt hulls are mapped only when read (Canvas 2D, tools): the GPU plan maps the kept skin's cached
        // triangles instead (`reuse`, plan.js), with no points made)
        const once = (f) => { let v; return () => v || (v = f()); };
        // (ON THE SCREEN (the rig's chart, 2026-12-10): the chart's homography, where it is within MODEL_REUSE_PX of an affine map
        // over the record's box (a far rig, a small part), folded into M: the cached triangles still serve. Else its paths are
        // carried exactly (job.map) and the plan triangulates them afresh)
        const place = (G) => {
          const bx = G.box || (G.box = G.skin.reduce((b, L) => { const q = pathBox(L); return [Math.min(b[0], q.x0), Math.min(b[1], q.y0), Math.max(b[2], q.x1), Math.max(b[3], q.y1)]; }, [Infinity, Infinity, -Infinity, -Infinity]));
          const cs = [[bx[0], bx[1]], [bx[2], bx[1]], [bx[0], bx[3]], [bx[2], bx[3]]].map(([x, y]) => ({ x: M.a * x + M.c * y + M.e, y: M.b * x + M.d * y + M.f }));
          const A = mp.affine([Math.min(...cs.map((q) => q.x)), Math.min(...cs.map((q) => q.y)), Math.max(...cs.map((q) => q.x)), Math.max(...cs.map((q) => q.y))], MODEL_REUSE_PX / fit);
          if (A) {
            const T = { a: A.a * M.a + A.c * M.b, b: A.b * M.a + A.d * M.b, c: A.a * M.c + A.c * M.d, d: A.b * M.c + A.d * M.d, e: A.a * M.e + A.c * M.f + A.e, f: A.b * M.e + A.d * M.f + A.f };
            return { reuse: { K: G, M: T }, mapL: affL(T) };
          }
          return { reuse: null, mapL: (L) => { const o = mp.loop(inChart(L)); o.tag = L.tag; return o; } };
        };
        feetG.forEach((G, i) => {   // (each FOOT its own record, mapped alike)
          const { reuse, mapL } = place(G), skinG = once(() => G.skin.map(mapL).filter(okLoop));
          const rec = { ...SEG_EMPTY, foot: G.sd, bones: withBones && !i ? r.bones : [], depth: depthNow(footNames[G.sd]), ...(reuse ? { reuse } : {}),
            shading: shadingNow(footNames[G.sd], once(() => G.exempt.map(mapL).filter((L) => L.length > 2))) };
          Object.defineProperty(rec, 'skin', { get: skinG, enumerable: true });
          Object.defineProperty(rec, 'textures', { get: once(() => G.textures.map((t) => ({ loop: mapL(t.loop), color: t.color })).filter((t) => t.loop.length > 2)), enumerable: true });
          skeletons.push(rec);
        });
        for (const G of segsG || []) {   // (the SEGMENTS, kept with the foot: each its own record, mapped alike)
          const { reuse, mapL } = place(G), skinG = once(() => G.skin.map(mapL).filter(okLoop));
          const sr = { ...SEG_EMPTY, segment: G.S.name, color: G.S.color, depth: depthNow(G.S.parts), ...(reuse ? { reuse } : {}), shading: shadingNow(G.S.parts, once(() => G.exempt.map(mapL).filter((L) => L.length > 2))) };
          Object.defineProperty(sr, 'skin', { get: skinG, enumerable: true });
          skeletons.push(sr);
        }
      }
    };
    if (!debug.on && modelReuse.on && r.kept && r.kept.ok && !job.only && r.kept.off === job.offKey) {
      const M = keptMap(r.kept, ims, ringIms, MODEL_REUSE_PX / fit);
      let ok = !!M && r.kept.shaded === !!(r.shading && light.on && light.dir);
      for (const sd of ['L', 'R']) if (ok) {
        const d0 = r.kept.detail[sd], d1 = detailOf[sd];
        if ((d0 <= 0) !== (d1 <= 0) || Math.abs(d1 - d0) * Math.min(footPx[sd], 1e4) > MODEL_REUSE_PX) ok = false;
        const m0 = r.kept.minimal[sd], m1 = minOf[sd];   // (the minimal morph: the same, the forefoot balls slide by up to the foot's length)
        if ((m0 >= 1) !== (m1 >= 1) || Math.abs(m1 - m0) * Math.min(footPx[sd], 1e4) > MODEL_REUSE_PX) ok = false;
        const l0 = r.kept.legDet[sd], l1 = legDetOf[sd], n0 = r.kept.legMin[sd], n1 = legMinOf[sd];   // (the leg's tiers: the same)
        if ((l0 <= 0) !== (l1 <= 0) || (n0 >= 1) !== (n1 >= 1) || (Math.abs(l1 - l0) + Math.abs(n1 - n0)) * Math.min(legPx[sd], 1e4) > MODEL_REUSE_PX) ok = false;
      }
      if (ok && r.kept.turn > 0) {
        const V0 = r.kept.view, vx = camPos.x - V0.c.x, vy = camPos.y - V0.c.y, vz = camPos.z - V0.c.z, vl = Math.hypot(vx, vy, vz) || 1;
        const ang = Math.acos(Math.max(-1, Math.min(1, (vx * V0.x + vy * V0.y + vz * V0.z) / vl)));
        if (ang * r.kept.turn * fit > MODEL_REUSE_PX) ok = false;
      }
      if (ok) {
        modelReuse.kept++;
        emitKept(M, r.kept.feet, r.kept.segs, true);
        if (lastJob) ringOrder(skeletons.slice(job.grp.from));
        continue;
      }
    }
    // PER-OBJECT REUSE (2026-12-10): the rig failing as a whole (an eye in motion: the near parts move off the affine map), each
    // OBJECT (a foot, a segment) built on the rig's chart keeps its own record (`r.keptObj`) and is redrawn under its own affine
    // map while ITS images and its NEIGHBORS' (the objects sharing a border ring with it: its joins and patch cuts are built from
    // their lines) stay within MODEL_REUSE_PX of this frame's, with the same checks as the whole rig's (its side's tiers, the
    // shading, the toes' turn). A reused object is skipped like one off screen: its pieces are not built; every line is still
    // built (`need` ignores objects), so its neighbors' joins are the same either way. Every object reused: nothing is built
    const reusedObj = [];
    if (!debug.on && modelReuse.on && !job.only && r.keptObj) {
      const shadedNow = !!(r.shading && light.on && light.dir), deps = depsOf(r);
      for (const O of rigObjects(r)) {
        if (O.debugOnly || !wants(O.key)) continue;
        const K = r.keptObj[O.key], sd = O.key.slice(-1);
        if (!K || K.shaded !== shadedNow) continue;
        const d1 = detailOf[sd], m1 = minOf[sd], l1 = legDetOf[sd], n1 = legMinOf[sd];
        if ((K.detail <= 0) !== (d1 <= 0) || Math.abs(d1 - K.detail) * Math.min(footPx[sd], 1e4) > MODEL_REUSE_PX) continue;
        if ((K.minimal >= 1) !== (m1 >= 1) || Math.abs(m1 - K.minimal) * Math.min(footPx[sd], 1e4) > MODEL_REUSE_PX) continue;
        if ((K.legDet <= 0) !== (l1 <= 0) || (K.legMin >= 1) !== (n1 >= 1) || (Math.abs(l1 - K.legDet) + Math.abs(n1 - K.legMin)) * Math.min(legPx[sd], 1e4) > MODEL_REUSE_PX) continue;
        if (K.turn > 0) {
          const V0 = K.view, vx = camPos.x - V0.c.x, vy = camPos.y - V0.c.y, vz = camPos.z - V0.c.z, vl = Math.hypot(vx, vy, vz) || 1;
          if (Math.acos(Math.max(-1, Math.min(1, (vx * V0.x + vy * V0.y + vz * V0.z) / vl))) * K.turn * fit > MODEL_REUSE_PX) continue;
        }
        const sub = (src) => { const o = {}; for (const n of deps.get(O.key)) if (src[n]) o[n] = src[n]; return o; };
        const M = keptMap(K, sub(ims), sub(ringIms), MODEL_REUSE_PX / fit);
        if (!M) continue;
        reusedObj.push({ K, M });
        job.skip.add(O.key);
      }
      if (reusedObj.length) {
        modelReuse.objKept += reusedObj.length;
        footWanted = wants('footL') || wants('footR');
        if (!rigObjects(r).some((O) => !O.debugOnly && wants(O.key))) {   // (every object reused (or another job's): nothing to build)
          for (const { K, M } of reusedObj) emitKept(M, K.G.sd ? [K.G] : [], K.G.S ? [K.G] : [], false);
          r.kept = null;
          if (lastJob) ringOrder(skeletons.slice(job.grp.from));
          continue;
        }
      }
    }
    modelReuse.built++;
    // (the KNEE's solid last (`bend: 'flex'`): its curved sides join the thigh's and the shin's lines on its rings (`joinEnd`),
    // which must be built first)
    const solidsOrd = (r.solidsOrd && r.solidsOrd.of === r.solids) ? r.solidsOrd : (r.solidsOrd = Object.assign([...(r.solids || [])].sort((P, Q) => +!!(P.sides || []).some((d) => d.bend === 'flex') - +!!(Q.sides || []).some((d) => d.bend === 'flex')), { of: r.solids }));
    // (THE NEIGHBORS' FREE ARC on ring R: the arc of R's image on the outline of the neighboring parts' fill (the knee's own pair
    // left out), as { s, e } normal angles, the arc running from s to e with the angle increasing (hullSides: along increasing
    // normals the hull passes from edge i to edge j, so an image's arc on a hull runs from the edge with j = it to the edge with
    // i = it). Each piece of the part as its fill builds it (the leg's tier: full + growing hulls) leaves R's image uncovered on
    // one arc: a hull piece its arc on the hull, a `between` pair the arc between its two paths' ends on the side away from the
    // partner, a `patch` piece its hull with R; the whole image piece covers nothing more. The part's outline leaves R at the ENDS
    // of their intersection, so each end is the outline line's end there, one per side, by construction: nothing is picked)
    const TAU = 2 * Math.PI, md = (x) => ((x % TAU) + TAU) % TAU;
    const freeArc = (R, skip) => {
      const I = imOf(R), sd = R.slice(-1), t = 1 - legDetOf[sd];
      if (!I) return null;
      let arc = { s: 0, len: TAU };
      const cut = (s0, l0) => {   // (intersect with the arc from s0 over l0; of two pieces the longer)
        if (arc.len >= TAU) { arc = { s: s0, len: l0 }; return; }   // (the whole circle: no seam at its start)
        const d = md(s0 - arc.s), ps = [];
        if (d <= arc.len) ps.push({ s: s0, len: Math.min(l0, arc.len - d) });
        if (d + l0 > TAU) ps.push({ s: arc.s, len: Math.min(arc.len, d + l0 - TAU) });
        arc = ps.length ? ps.reduce((P, Q) => (Q.len > P.len ? Q : P)) : { s: arc.s, len: 0 };
      };
      // (the free stretch of I against a fill loop (plus the image X, filled with it): the loop's points ON I cut I into stretches;
    // the longest whose middle is not covered (on the fill's outline, not inside it))
    const freeIn = (I, X, loop) => {
      const ca = Math.cos(I.angle), sa = Math.sin(I.angle), ts = [];
      const onI = (q) => { const dx = q.x - I.center.x, dy = q.y - I.center.y, x = (dx * ca + dy * sa) / I.a, y = (-dx * sa + dy * ca) / I.b; return Math.abs(Math.hypot(x, y) - 1) < 1e-6; };
      for (const q of loop) if (onI(q)) ts.push(md(normalAt(I, q)));
      const inX = (q) => { const c2 = Math.cos(X.angle), s2 = Math.sin(X.angle), dx = q.x - X.center.x, dy = q.y - X.center.y, x = (dx * c2 + dy * s2) / X.a, y = (-dx * s2 + dy * c2) / X.b; return x * x + y * y < 1 - 1e-9; };
      // (tested just OUTSIDE I (1e-3 of its size along the normal): a stretch the outline runs along has its middle ON the loop)
      const eps = 1e-3 * Math.max(I.a, I.b);
      const free = (t) => { const q0 = ellipsePoint(I, t), q = { x: q0.x + eps * Math.cos(t), y: q0.y + eps * Math.sin(t) }; return !pointInLoop(q, loop) && !inX(q); };
      if (!ts.length) { if (!free(0)) cut(0, 0); return; }   // (I wholly covered, or wholly apart: no limit)
      ts.sort((u, v) => u - v);
      // (a stretch's MIDDLE along the image (its own parameter), not by normal angle: on a ring seen nearly edge-on the normals
      // crowd at the tips, so the normal angle's middle fell on a tip, at the fill loop's corner, read free either way, and the
      // longer, covered stretch won: the kneecap's line ran from the knee's front to its pit (2026-12-10, pos -19, 103, -112,
      // yaw 85, pitch -16, knee 99: kneeAbove 2 px thick))
      const mid = (t0, l) => {
        const p0 = ellipseParam(I, t0); let d = md(ellipseParam(I, t0 + l) - p0);
        if (l > Math.PI && d < 1e-9) d = TAU;
        const p = p0 + d / 2;
        return I.angle + Math.atan2(I.a * Math.sin(p), I.b * Math.cos(p));
      };
      // (the free arc: all but the LONGEST COVERED stretch (the part's body side; lengths along the image, its own parameter): the
      // outline leaves I at that stretch's ends. Gaps covered in between (the contact patch sticking out past the ring, the outline
      // going round it) are spanned. Before: the longest FREE stretch; seen from above (pos -57, 186, -14, yaw 2, pitch -70, knee
      // 103) the patch split the free side in two, one end fell at the patch, mid ring, and the knee's side ran across the knee
      // (2026-12-10))
      const plen = (t0, l) => { const d = md(ellipseParam(I, t0 + l) - ellipseParam(I, t0)); return l > Math.PI && d < 1e-9 ? TAU : d; };
      let cov = null, anyFree = false;
      for (let k = 0; k < ts.length; k++) {
        const t0 = ts[k], l = k + 1 < ts.length ? ts[k + 1] - t0 : ts[0] + TAU - t0;
        if (!(l > 1e-9)) continue;
        if (free(mid(t0, l))) { anyFree = true; continue; }
        const pl = plen(t0, l);
        if (!cov || pl > cov.pl) cov = { t0, l, pl };
      }
      if (!anyFree) cut(0, 0); else if (cov) cut(cov.t0 + cov.l, TAU - cov.l);
    };
    const onHull = (es, k) => {
        const H = hullSides(es), a = H.find((E) => E.j === k), b = H.find((E) => E.i === k);
        if (!a || !b) { if (H.length) cut(0, 0); return; }   // (R inside the hull: none of it free)
        cut(a.t, md(b.t - a.t));
      };
      for (const G of r.segments || []) {
        if (!(legDetOf[G.name.slice(-1)] > 0)) continue;
        for (const P of [...G.pieces, ...(t > 0 ? G.grow || [] : [])]) {
          if (P.hull && P.hull.includes(R)) {
            const names = P.opt ? P.hull.filter((n) => !P.opt.includes(n) || imOf(n)) : P.hull, es = names.map(imOf);
            if (P.slide) {
              const F = ballOf[P.slide.from] || ringOf[P.slide.from], Tb = ballOf[P.slide.to];
              if (F && Tb) {
                const c = { x: F.center.x + (Tb.center.x - F.center.x) * t, y: F.center.y + (Tb.center.y - F.center.y) * t, z: F.center.z + (Tb.center.z - F.center.z) * t };
                const axes = (Tb.axes || [[X, Tb.radius], [Y, Tb.radius], [Z, Tb.radius]]).map(([u, a]) => [u, Math.max(1e-9, a * t)]);
                if (partMargin({ center: c, axes }, false, camPos, job.f) >= job.img) es.push(imgOf(c, axes));
              }
            }
            if (es.every((e) => e)) onHull(es, names.indexOf(R));
          } else if (P.between && P.between.includes(R) && P.between.join('|') !== skip) {
            // (THE ARC THE FILL ITSELF LEAVES FREE: the loop the fill builds for this piece (the pair's three-part outline, else its
            // two paths closed across the images, else the pair's hull), its own points on R's image splitting the image into
            // stretches, the free one the stretch whose middle lies outside the loop and the other image. Before, the arc was read
            // off the two paths, or the pair's hull when the pair had not exactly two, while the fill used the three-part outline
            // whenever there was one: as the knee bent past 150 degrees the calf pair's paths went 2 -> 5, the fill stayed, and
            // the knee's ends jumped 20 degrees round the ring (2026-12-10))
            const key = P.between.join('|'), ps = pairPaths.get(key), po = pairOutline.get(key), X = imOf(P.between.find((n) => n !== R));
            if (!X) continue;
            const loop = po || (ps && ps.length === 2 && ps[0].length > 1 && ps[1].length > 1 ? [...ps[0], ...revPath(ps[1])] : null);
            if (!loop) { onHull([I, X], 0); continue; }
            freeIn(I, X, loop);
          } else if (P.patch) {          } else if (P.patch) {
            const O = ballOf[P.patch] || ringOf[P.patch], pn = O && O.clear && O.clear.patch;
            const pair = G.pieces.find((Q) => Q.between && Q.between.includes(P.patch)), kr = pair && pair.between.find((n) => n !== P.patch);
            if (kr === R && pn && ringIms[pn]) onHull([I, ringIms[pn]], 0);
          }
        }
      }
      return arc.len > 1e-9 && arc.len < TAU ? { s: arc.s, e: arc.s + arc.len } : null;
    };
    // (THE KNEE'S CURVED SIDE JOINS ITS NEIGHBORS' OUTLINES (2026-12-10, the user: at pos 6, 81, 36, yaw 259, pitch 3, knee 87 the
    // kneecap's line met the leg's outline with a bump, the ring's own tight arc showing between the knee's end and the thigh's /
    // shin's on the same ring; then: the outline lines come FIRST, the knee must meet them, and nothing may wobble as the eye moves).
    // Each end is the end of the neighbors' FREE ARC on that ring (freeArc): going round the outline with the normal angle
    // increasing, the neighbor's line arrives at the arc's start and the knee's line must leave there, so the knee side passing
    // from A to B in that sense (hull edge i = A) ends on A at the arc's start, the other side at its end; likewise on B. Every end
    // is tangent to the ring's image, and both lines run along the outline's own direction there (normal angle t: (-sin t, cos t)),
    // so the join is tangent continuous. The curve: the cubic with those tangents (lengths L / (3 cos^2(phi / 4)), L the chord, phi
    // the turn between them: a circular arc's for a symmetric turn, a third of the chord straight; defined for every turn), as exact
    // conic pieces (conicFit). A tangent pointing INTO the leg (the knee pit's inner corner) has that part removed: the side runs
    // straight into the crease instead of bowing in and leaving a notch between the rings. No free arc (a chart job building the
    // knee alone; a ring inside a hull): the knee's own turned end.
    // Tried first: picking a neighbor line per side (nearest end normal, a direction test, matching each pair's two lines to the
    // knee's sides): the calf's two lines can both end on one side of the ring, and the picks flipped as the eye moved (jumps of
    // 80-150 px over 0.3 degrees of orbit))
    // (BENT SIDES IN A FRAME OF THEIR OWN (2026-12-10, the user: pos -32, 153, 5, yaw 6, pitch -71, knee 124, a huge triangle gap
    // down the left calf): a bent side turns its ends round the images by a NORMAL ANGLE and rounds its curve by a WEIGHT, neither
    // kept by a change of chart; built on a chart that stretched the ankle ring's image some 20 times (the shin near its chart's
    // edge), the turn slid the side's end from its tangent point across to the other side's end. So each bent side is built in the
    // frame aimed at the bisector of its two tangent rays (the eye's position and the pair only: the same from any chart, roll and
    // scale irrelevant, a similarity), then mapped exactly into the job's chart. The images map exactly (conics), and so does the
    // tangent (its points mapped). Null (the job's own construction) when an image reaches that frame's clip)
    const sideLocal = (A, B, E) => {
      const cb = job.cb, ps = job.persp;
      if (!cb || !ps || !(A.a > 0) || !(B.a > 0)) return null;
      const ray = (p) => { const x = (p.x - ps.cx) / ps.s, y = -(p.y - ps.cy) / ps.s; return unit3v({ x: cb.right.x * x + cb.up.x * y + cb.forward.x, y: cb.right.y * x + cb.up.y * y + cb.forward.y, z: cb.right.z * x + cb.up.z * y + cb.forward.z }); };
      const r1 = ray(E.p), r2 = ray(E.q), d = unit3v({ x: r1.x + r2.x, y: r1.y + r2.y, z: r1.z + r2.z });
      let R = cross3v(d, { x: 0, y: 1, z: 0 });
      if (Math.hypot(R.x, R.y, R.z) < 1e-3) R = cross3v(d, { x: 1, y: 0, z: 0 });
      R = unit3v(R);
      const Lb = { right: R, up: cross3v(R, d), forward: d }, toL = chartMap(cb, Lb, ps), Al = toL.ellipse(A), Bl = toL.ellipse(B);
      if (!Al || !Bl) return null;
      // (the side: E's tangent points mapped (a common tangent maps to a common tangent), its normal the local image's there)
      const p = toL.point(E.p), q = toL.point(E.q);
      if (!p || !q) return null;
      const El = { i: E.i, j: E.j, p, q, t: normalAt(Al, E.i === 0 ? p : q) };
      return { Al, Bl, El, toL, toJ: chartMap(Lb, cb, ps) };
    };
    const back = (Lc, path) => { const runs = path && Lc.toJ.line(path); return runs && runs.length === 1 && runs[0].length > 1 ? runs[0] : null; };
    const bentInv = (A, B, E, bend, round, maxTurn = null) => {
      const Lc = sideLocal(A, B, E);
      return (Lc && back(Lc, bentSide(Lc.Al, Lc.Bl, Lc.El, bend, round, maxTurn))) || bentSide(A, B, E, bend, round, maxTurn);
    };
    const joinSide = (a, b, A, B, E, bend) => {
      const Lc = sideLocal(A, B, E), skip = a + '|' + b, fA = freeArc(a, skip), fB = freeArc(b, skip);
      const def = Lc ? bentEnds(Lc.Al, Lc.Bl, Lc.El, bend, FLEX_TURN) : bentEnds(A, B, E, bend, FLEX_TURN);
      const fwd = E.i === 0;   // (the side passes A -> B with the normal angle increasing)
      // (a turned end (no free arc) taken in the side's own frame, mapped back onto the image)
      const endOf = (I, Il, t) => { if (Lc) { const q = Lc.toJ.point(ellipsePoint(Il, t)); if (q) return q; } return ellipsePoint(I, t); };
      const PA = fA ? ellipsePoint(A, fwd ? fA.s : fA.e) : endOf(A, Lc && Lc.Al, def.tA), PB = fB ? ellipsePoint(B, fwd ? fB.e : fB.s) : endOf(B, Lc && Lc.Bl, def.tB);
      const tA = normalAt(A, PA), tB = normalAt(B, PB);
      // (BOTH NEIGHBORS ARRIVE FROM THE CONTACT PATCH (their straight runs from the patch to the knee rings, the patch sticking out
      // past both rings on this side): the side follows those runs, ring A -> patch, round the patch's end, patch -> ring B, so the
      // knee fills the corner up to the crease's end. Before, the cubic joined the runs' ring ends straight across and left a
      // triangle no part filled, its line in the middle of the knee (2026-12-10, the user: pos -58, 222, -64, yaw 52, pitch -56,
      // knee 126))
      const viaOf = (R, P, I) => { for (const [k, ps] of pairPaths) if (k !== skip) for (const p of ps) if (p.via && p.via.ring === R && Math.hypot(p.via.P.x - P.x, p.via.P.y - P.y) < 1e-4 * Math.max(I.a, I.b)) return p.via; return null; };
      const vA = fA && viaOf(a, PA, A), vB = fB && viaOf(b, PB, B), Pt = vA && vB && vA.patch === vB.patch && ringIms[vA.patch];
      if (Pt) {
        const t0 = normalAt(Pt, vA.Q); let d = md(normalAt(Pt, vB.Q) - t0);
        if (d > Math.PI) d -= TAU;   // (the short way: both runs touch the patch at its end on this side)
        return [{ x: PA.x, y: PA.y }, { x: vA.Q.x, y: vA.Q.y }, ellArcTo(Pt, t0, d), { x: PB.x, y: PB.y }];
      }
      // (the curve in the side's own frame (its ends and their tangents mapped there), mapped back)
      if (Lc) { const pa = Lc.toL.point(PA), pb = Lc.toL.point(PB), c = pa && pb && back(Lc, cubic(pa, pb, normalAt(Lc.Al, pa), normalAt(Lc.Bl, pb), fwd)); if (c) return c; }
      return cubic(PA, PB, tA, tB, fwd);
    };
    const cubic = (PA, PB, tA, tB, fwd) => {   // (the knee side's curve from PA to PB, normals tA, tB: see above)
      const sg = fwd ? 1 : -1;
      const ux = PB.x - PA.x, uy = PB.y - PA.y, L = Math.hypot(ux, uy);
      if (!(L > 1e-9)) return null;
      // (outward: the chord's normal on the outline's outer side. Going round with the normal angle increasing, the outward normal
      // is the direction of travel turned by -90 degrees (motion (-sin t, cos t), normal (cos t, sin t)); the side travels A -> B
      // when fwd. By the side's own normal instead, the sign flipped wherever the chord stood square to it: jumps of 50-100 px)
      const nx = (sg * uy) / L, ny = (-sg * ux) / L;
      const out = (d) => { const k = d.x * nx + d.y * ny; return k >= 0 ? d : { x: d.x - k * nx, y: d.y - k * ny }; };
      const dA = out({ x: -sg * Math.sin(tA), y: sg * Math.cos(tA) }), dB = out({ x: sg * Math.sin(tB), y: -sg * Math.cos(tB) });   // (dB: from B back into the curve)
      const la = Math.hypot(dA.x, dA.y), lb = Math.hypot(dB.x, dB.y);
      const phi = la > 1e-12 && lb > 1e-12 ? Math.acos(Math.max(-1, Math.min(1, -(dA.x * dB.x + dA.y * dB.y) / (la * lb)))) : 0;
      const len = L / (3 * Math.cos(phi / 4) ** 2);
      const C1 = { x: PA.x + len * dA.x, y: PA.y + len * dA.y }, C2 = { x: PB.x + len * dB.x, y: PB.y + len * dB.y };
      const f = (t) => { const s1 = 1 - t; return { x: s1 * s1 * s1 * PA.x + 3 * s1 * s1 * t * C1.x + 3 * s1 * t * t * C2.x + t * t * t * PB.x, y: s1 * s1 * s1 * PA.y + 3 * s1 * s1 * t * C1.y + 3 * s1 * t * t * C2.y + t * t * t * PB.y }; };
      return conicFit(f);
    };
    for (const S of solidsOrd) {
      // (its OWNER object (rigObjects): a solid owned by an object of its own is built whole by that object's job: the real one
      // while it is not on a chart, else its chart; a foot's or segment's chart keeps its own rule below (its parts' pairs))
      const own = r.solidOwner && r.solidOwner[S.name], ownSolid = own && own.startsWith('solid:');
      if (job.only ? (job.only.solid ? job.only.solid !== S.name : ownSolid) : ownSolid && job.skip.has(own)) continue;
      if (S.sides) {   // (its named pairs: the side of their own outline facing `away`)
        for (const { a, b, away, cross, both, bend, round, outside, toward, proxy, innerBend, hull, curve } of S.sides) {
          if (curve) {   // (2026-12-12, debug lines: an image joined to the MIDLINE's arcs (rig.js MIDLINES, `curve` their names): both
            // common tangents of the image and the arcs' images, as a pair's `both`; none while any arc reaches the eye's plane)
            if (!debug.on || (job.only && !job.names.has(a))) continue;
            const A = imOf(a), Ms = curve.map((n) => (r.midCurves || []).find((M) => M.name === n));
            if (!A || Ms.some((M) => !M || depthOf(M.a) <= NEAR || depthOf(M.x) <= NEAR || depthOf(M.b) <= NEAR)) continue;
            // (BENT as any `bend` side (2026-12-12, the user: one bend only, and the bend chooses where it meets, as the thighs' and
            // calves' sides do: bentSide): from the straight common tangent (normal angle E.t) each end turned round its own outline
            // by `bend` degrees: the opening's end to the normal E.t + e on its ellipse, the midline's to E.t - e on the stretch:
            // its SUPPORT point along that normal (the stretch is convex: inside it the point slides along the midline, tangent to
            // it; at its end (pubis, cleft) a corner, where the end stays and arrives at the turned angle, until the turn reaches
            // the stretch's own tangents). One conic arc (weight `round`) tangent to both ends; the straight line when their tangents
            // do not meet ahead of both; the turn cut on a short line as bentSide's. (Before, 2026-12-12: the straight line's own
            // ends kept and only the arrival turned (along the side axis, then the midline): S-curves, the start not matching)
            const Fs = Ms.map((M) => (u) => projectPoint(bezPoint3(M, u)));
            const bd = ((bend || 0) * Math.PI) / 180, last = Fs.length - 1;
            // (each opening's straight lines to the stretch, per frame job: the other side's, for the shared end below)
            const memo = groinMemo.get(bends) || new Map(); groinMemo.set(bends, memo);
            const tansOf = (n) => { if (!memo.has(n)) { const I = imOf(n); memo.set(n, I ? curveTangents(I, Fs) : []); } return memo.get(n); };
            const endOf = (E) => (E.k === 0 && E.u <= 1e-6 ? 0 : E.k === last && E.u >= 1 - 1e-6 ? 1 : -1);
            const endDir = (end) => {   // (the midline at the stretch's end, pointing back into the stretch)
              const fe = Fs[end ? last : 0], p0 = fe(end ? 1 - 1e-4 : 0), p1 = fe(end ? 1 : 1e-4), dl = Math.hypot(p1.x - p0.x, p1.y - p0.y);
              return dl > 1e-12 ? (end ? { x: (p0.x - p1.x) / dl, y: (p0.y - p1.y) / dl } : { x: (p1.x - p0.x) / dl, y: (p1.y - p0.y) / dl }) : null;
            };
            const angTo = (E, m) => { const dx = E.p.x - E.q.x, dy = E.p.y - E.q.y, l = Math.hypot(dx, dy) || 1; return (Math.acos(Math.min(1, Math.abs((dx * m.x + dy * m.y) / l))) * 180) / Math.PI; };
            const other = a.endsWith('L') ? a.slice(0, -1) + 'R' : a.endsWith('R') ? a.slice(0, -1) + 'L' : null;
            for (const E of curveTangents(A, Fs)) {
              const P0 = E.p, Q0 = E.q, ux = Q0.x - P0.x, uy = Q0.y - P0.y, L = Math.hypot(ux, uy);
              if (!(L > 1e-9)) continue;
              const n = { x: Math.cos(E.t), y: Math.sin(E.t) }, rr = Math.max(Math.hypot(P0.x - A.center.x, P0.y - A.center.y), 1e-9);
              const e = Math.sign(bd) * Math.min(Math.abs(bd), Math.asin(Math.min(1, (0.25 * L) / rr)));
              const sg = -n.y * ux + n.x * uy >= 0 ? 1 : -1, tA = E.t + sg * e, tB = E.t - sg * e;
              let pts = null;
              if (e !== 0) {
                // (the turn walked in steps, the support followed, stopped (bisected exactly) where it would break either rule: the
                // stretch is an OPEN arc, its hull's edge across its mouth (pubis to cleft), so a support that leaps to the other end
                // crossed that edge (the end stays at the corner it reached); and, as bentSide's short-line cut, the end moved by no
                // more than a quarter of the line's length (a midline long and flat on screen slid its end past the start, the
                // tangents meeting behind it). Its arrival is square to the normal it stopped at)
                const pos = (H) => H.k + H.u, sup = (th) => curveSupport(Fs, Math.cos(th), Math.sin(th));
                const ok = (H, sPrev) => Math.abs(pos(H) - sPrev) <= 0.5 && Math.hypot(H.q.x - Q0.x, H.q.y - Q0.y) <= 0.25 * L;
                let PB = Q0, thB = E.t, sPrev = E.k + E.u, Hb = { k: E.k, u: E.u };
                for (let m = 1; m <= 16; m++) {
                  const th = E.t - (sg * e * m) / 16, H = sup(th);
                  if (ok(H, sPrev)) { PB = H.q; thB = th; sPrev = pos(H); Hb = H; continue; }
                  let lo = thB, hi = th;
                  for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2, Hm = sup(mid); if (ok(Hm, sPrev)) { lo = mid; PB = Hm.q; Hb = Hm; } else hi = mid; }
                  thB = lo;
                  break;
                }
                // (the opening's end the same way: no more than a quarter of the line from its tangent point (an opening seen nearly
                // edge-on, a thin ellipse, slid its end 150 px for the 15 degrees: the radius cut above assumes a circle))
                let thA = tA;
                if (Math.hypot(ellipsePoint(A, tA).x - P0.x, ellipsePoint(A, tA).y - P0.y) > 0.25 * L) {
                  let lo = E.t, hi = tA;
                  for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2, p = ellipsePoint(A, mid); if (Math.hypot(p.x - P0.x, p.y - P0.y) <= 0.25 * L) lo = mid; else hi = mid; }
                  thA = lo;
                }
                const tn = (th, sgn) => { let d = { x: -Math.sin(th), y: Math.cos(th) }; if ((d.x * ux + d.y * uy) * sgn < 0) d = { x: -d.x, y: -d.y }; return d; };
                // (AT THE STRETCH'S END (pubis, cleft; 2026-12-12, the user: pos 27, 162, 31, yaw 221, pitch -5, the line went for the
                // cleft's point and crossed the midline): the midline runs on there into the belly / back, so the end arrives along
                // the midline itself, the line carrying on along it past the end into the belly / back arc (joined tangent): its
                // handle back into the stretch. (Out of the stretch instead, half the views had no arc.) Where the start's tangent and
                // that direction do not meet ahead of both, the plain bent arc (arriving at the turned angle); else the straight line)
                const endAt = endOf(Hb);
                let dB = tn(thB, -1);
                // (BOTH SIDES AT THE SAME END (2026-12-12, the user: pos 31, 190, 4, yaw 188, pitch -50, from above both legs' lines
                // at the pubis and at the cleft, each merging: a cusp): the arrival turned from merging toward the pair's SHARED
                // DIRECTION by w = min(1, alpha / 30) x min(1, beta / 30), alpha / beta this and the other side's straight lines' angles
                // to the midline there: the outer bisector of the two lines' V at the end (this line's direction from the end minus the
                // other's), outside both lines and the same for both: one smooth curve through the end, bent outward from either side
                // (2026-12-12, square to the midline first: a slanted midline put it inside one side's line, that side went straight).
                // A lone line (beta 0) merges; alpha 0 is the straight tangent)
                const m = endAt >= 0 ? endDir(endAt) : null;
                let ga = 0;
                if (m) {
                  let be = 0;
                  let Ho = null;
                  if (other) for (const H of tansOf(other)) if (endOf(H) === endAt && angTo(H, m) > be) { be = angTo(H, m); Ho = H; }
                  const cl = (x) => Math.max(0, Math.min(1, x));
                  ga = cl(angTo(E, m) / 30) * cl(be / 30);
                  dB = m;
                  if (Ho) {
                    const un = (v) => { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; };
                    const uS = un({ x: P0.x - Q0.x, y: P0.y - Q0.y }), uO = un({ x: Ho.p.x - Ho.q.x, y: Ho.p.y - Ho.q.y });
                    const bx = uS.x - uO.x, by = uS.y - uO.y, bl = Math.hypot(bx, by);
                    if (bl > 1e-9) { const vx = (1 - ga) * m.x + (ga * bx) / bl, vy = (1 - ga) * m.y + (ga * by) / bl, vl = Math.hypot(vx, vy); if (vl > 1e-9) dB = { x: vx / vl, y: vy / vl }; }
                  }
                }
                const arc = (th, d) => {   // (the conic from the opening's end at normal th to PB, arriving along d; null if none)
                  const P = ellipsePoint(A, th), dA = tn(th, 1), wx = PB.x - P.x, wy = PB.y - P.y;
                  const den = dA.x * d.y - dA.y * d.x, s = (wx * d.y - wy * d.x) / den, q = (wx * dA.y - wy * dA.x) / den;
                  return Math.abs(den) > 1e-12 && s > 0 && q > 0 ? conicPath(P, { x: P.x + s * dA.x, y: P.y + s * dA.y }, PB, round || 0.7) : null;
                };
                pts = arc(thA, dB);
                // (a crossing arrival that does not fit (it points along the line itself: seen from above, both legs' lines level
                // through the cleft): the start's turn eased back toward the straight tangent until it fits, the arc easing into the
                // straight line through the end, smooth from both sides; none at all: the straight line to the end)
                if (!pts && ga > 0) {
                  let lo = 0, hi = 1, best = null;
                  for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2, c = arc(E.t + (thA - E.t) * mid, dB); if (c) { lo = mid; best = c; } else hi = mid; }
                  pts = best || [{ x: P0.x, y: P0.y }, { x: PB.x, y: PB.y }];
                }
                if (!pts && endAt >= 0) pts = arc(thA, tn(thB, -1));   // (a lone line that cannot merge: the plain bent arc)
              }
              if (!pts) pts = [{ x: P0.x, y: P0.y }, { x: Q0.x, y: Q0.y }];
              pts.tag = a + '|' + curve.join('+'); bends.push(pts);
            }
            continue;
          }
          // (DEBUG ONLY: the blue lines; a BENT side shapes the skin: built while its region is needed; the leg's bent sides, which no
          // skin region uses yet, are debug only)
          // (a SEGMENT's `between` pair (rig.js SEGMENTS): built always, its sides bound the segment's fill)
          const segPair = (r.segPairs || (r.segPairs = new Set((r.segments || []).flatMap((S) => S.pieces.filter((P) => P.between).map((P) => P.between.join('|')))))).has(a + '|' + b);
          if (segPair && !debug.on && !(legDetOf[a.slice(-1)] > 0)) continue;   // (a simple / minimal leg: its parts are hulls, no sides)
          if (!debug.on && !segPair && (!bend || !need('bend', [a, b]) || !(r.skinBends || (r.skinBends = new Set((r.skin || []).filter((g) => g.bend).map((g) => g.bend.join('|'))))).has(a + '|' + b))) continue;
          if (job.only && !(job.names.has(a) && job.names.has(b))) continue;   // (a chart job: its object's pairs only)
          const A = imOf(a, b), B = imOf(b, a);
          if (!A || !B) continue;
          if (cross) { for (const E of innerTangents(A, B)) sides.push([E.p, E.q, S.name, a, b]); continue; }
          if (hull) {   // (2026-12-09, the lower torso: the pair's sides that are EDGES OF THE HULL of `hull`'s images on screen, each
            // bent by `bend` (negative: outward, a bulge). The hull's outline turns smoothly with the view, so a line never snaps
            // from one side to the other (as one picked by `away` does, seen along it): from the front the hips and the crotch,
            // from the side the same pairs' front and back)
            const Hs = hull.map((n) => imOf(n, a));
            if (Hs.some((e) => !e)) continue;
            const ia = hull.indexOf(a), ib = hull.indexOf(b), pairEs = hullSides([A, B]);
            for (const H of hullSides(Hs)) {
              if (!((H.i === ia && H.j === ib) || (H.i === ib && H.j === ia))) continue;
              let E = null, bv = -Infinity;
              for (const F of pairEs) { const v = Math.cos(F.t - H.t); if (v > bv) { bv = v; E = F; } }
              if (!E) continue;
              const pts = bend ? bentInv(A, B, E, bend, round) : [E.i === 0 ? E.p : E.q, E.i === 0 ? E.q : E.p];
              pts.tag = a + '|' + b; bends.push(pts);
            }
            continue;
          }
          if (both) {   // (with `bend`: each of the two sides bent inward, as one picked side is below; the leg's calf)
            // (the knee's CONTACT, rig.js CLEAR (on the calf ball and the thigh's back ring): on the side facing the other part
            // (`clear.toward` projected: the outward normal most along it), the lines wrap the shared contact patch (below))
            const own = (n) => (ballOf[n] && ballOf[n].clear ? ballOf[n] : ringOf[n] && ringOf[n].clear ? ringOf[n] : null);
            const cl = own(a) ? a : own(b) ? b : null, O = cl && own(cl), clr = O && O.clear, Ci = cl && (ims[cl] || ringIms[cl]);
            // (the foot's DETAIL straightens its lumps' bends as it shrinks; a SEGMENT's pair (the leg) by the LEG's detail (the shin's
            // size, rig.js SEG_DETAIL): tied to the foot's, the leg's curves straightened while the leg was still large on screen)
            const flexed = bend === 'flex', Es = hullSides([A, B]), dk = segPair ? legDetOf[a.slice(-1)] : detailOf[a.slice(-1)], bd = (flexed ? 0 : bend) * dk;
            // (`innerBend`: the side facing the OTHER leg (toward -`outward` of the ring that has it, rig.js thighBack) bent by that
            // instead, so the two thighs' lines don't bulge into each other; blended by how much the side faces that way on screen
            // (its outward normal . the inward direction's image, over the ring's image size): no switching between views)
            let bdOf = flexed ? (E) => flexBendOf(a, b, E) * dk : () => bd;
            const Ro = innerBend != null && bend && ((ringOf[a] && ringOf[a].outward && ringOf[a]) || (ringOf[b] && ringOf[b].outward && ringOf[b]));
            const Rim = Ro && ringIms[Ro.name], C0 = Rim && Ro.center;
            // (the weight IN 3D (2026-12-06): how much the side's plane through the eye (`outlineFacing`) faces the ring's inward
            // direction. Measured on screen (the inward radius's image over the ring image's long semi-axis) it fell from 0.60 to
            // 0.14 as the eye, just under the thigh's top ring, tilted from pitch -30 to -45 (bent 47, pos -43, 121, -2, yaw 1): the
            // ring's image grew from 717 to 5840 px, and the inner sides bulged out into each other. From straight in front both give 1)
            if (Rim) {
              const o = Ro.outward, I0 = projector.toCamera(C0), I1 = projector.toCamera({ x: C0.x - o.x, y: C0.y - o.y, z: C0.z - o.z });
              const Wi = { x: I1.x - I0.x, y: I1.y - I0.y, z: I1.z - I0.z };
              bdOf = (E) => { const w = Math.max(0, Math.min(1, outlineFacing(E, Wi))); return (bend + (innerBend - bend) * w) * dk; };
            }
            // (WHICH sides wrap the patch (2026-12-04): those facing the PART'S BACK: W, in the knee's bend plane (no part along its
            // axis `clear.axis`), square to the part's axis (the pair's centers) on the knee pit's side (`clear.back`); a side takes
            // the patch when the normal of the plane through the eye along it (`outlineFacing`, as `away`), plus the eye's side
            // (below), has W > 0: from the front neither (both run to the knee ring), from behind both, from the side the back one. Picking the one side most
            // along `toward` on screen flickered seen from the front or back (`toward` nearly along the view); the knee's own back
            // points mostly up the thigh when bent; and any sideways part of W (the thigh's back ring sits outward of the knee)
            // decided it seen from the front, where the sides' planes barely lean front or back)
            let viaPatch = () => false, patchOn = false, backOf = () => true;
            const Pr = clr && clr.patch && ringOf[clr.patch], ea = ballOf[a] || ringOf[a], eb = ballOf[b] || ringOf[b];
            if (proxy && bend && Pr && ea && eb && clr.back && clr.axis && ringIms[clr.patch] && Ci) {
              const u = clr.axis, flat = (v) => { const d = v.x * u.x + v.y * u.y + v.z * u.z; return { x: v.x - u.x * d, y: v.y - u.y * d, z: v.z - u.z * d }; };
              const X = ea.center, Y = eb.center, ax = flat({ x: Y.x - X.x, y: Y.y - X.y, z: Y.z - X.z }), al = Math.hypot(ax.x, ax.y, ax.z) || 1;
              const wv = flat(clr.back), k = (wv.x * ax.x + wv.y * ax.y + wv.z * ax.z) / (al * al);
              const w3 = { x: wv.x - ax.x * k, y: wv.y - ax.y * k, z: wv.z - ax.z * k }, c0 = Pr.center;
              const W0 = projector.toCamera(c0), W1 = projector.toCamera({ x: c0.x + w3.x, y: c0.y + w3.y, z: c0.z + w3.z });
              const W = { x: W1.x - W0.x, y: W1.y - W0.y, z: W1.z - W0.z };
              // (+ the EYE's side: V (toward the eye from the patch) . W, both unit: the outline's own facing is nearly 0 seen from
              // the front or back (its sign then only follows where the leg is on screen), so there the eye decides (front: both
              // to the knee ring, behind: both through the patch); from the side the facing decides; they change over near 45 degrees)
              // (measured against the LEG's back, `clear.legBack` (the thigh's), for both parts: the shin's own back turns with it,
              // and bent far it pointed forward: the calf took the patch seen from the front)
              const lb = clr.legBack || w3, L1 = projector.toCamera({ x: c0.x + lb.x, y: c0.y + lb.y, z: c0.z + lb.z }), LB = { x: L1.x - W0.x, y: L1.y - W0.y, z: L1.z - W0.z };
              const wl = Math.hypot(LB.x, LB.y, LB.z) || 1, vl = Math.hypot(W0.x, W0.y, W0.z) || 1, eye = -(W0.x * LB.x + W0.y * LB.y + W0.z * LB.z) / (wl * vl);
              // (and only where the patch STICKS OUT past the side's direct line (its support at the side's normal beyond the line's):
              // a patch inside the outline (seen from above, under the thigh) made the line dent in to it, its tangents flipping from
              // frame to frame; where it just touches the line both routes are the same, so the change cannot snap)
              const Pim = ringIms[clr.patch];
              // (2026-12-05: the STICKING OUT alone decides now. With the facing too, a patch past the thigh's line (bent 108, pos
              // 65, 75, 39, yaw 212, pitch 9) was wrapped by the calf only, the thigh's line passing it by; the facing could also
              // switch while the patch stuck out (a snap), where the sticking out cannot. W and eye are kept for reference)
              void eye;
              // (2026-12-06: and the side faces the leg's BACK in 3D (the plane through the eye along it, `outlineFacing` . W > 0,
              // no eye term): by the sticking out alone, the thigh's OUTER line took the patch seen from above (bent 160, pos 44,
              // 84, 29, yaw 192, pitch 33))
              viaPatch = (E) => outlineFacing(E, W) > 0 && ellipseSupport(Pim, E.t) > Math.cos(E.t) * E.p.x + Math.sin(E.t) * E.p.y + 0.25 / fit;
              // (the three-part sides' test: facing the part's OWN back (W, as viaPatch) OR the LEG's back (the thigh's, the same for
              // both parts): by the own back alone the thigh's left line took the patch and the shin's did not (the knee pit's quad
              // between their runs missing, bent 131 from above); by the leg's back alone the calf took the patch in far fewer views
              // (134 -> 16 of 72 at bent 131: the calves no longer reached it). Either: never fewer than before)
              patchOn = true; backOf = (E) => outlineFacing(E, W) > 0 || outlineFacing(E, LB) > 0;
            }
            const push = (pts) => { pts.tag = a + '|' + b; bends.push(pts); };
            // (each side's whole drawn PATH, oriented from a's image to b's: the segments' fills follow them (`pairPaths`))
            // (oriented by construction (bentSide runs from its first ellipse to its second; a hull edge from E.i to E.j), not by
            // which end is nearer a's center: close up, a huge image put both ends about as far, the order flipped and the fill
            // between the two sides crossed itself)
            const paths = [];
            if (segPair) { pairPaths.set(a + '|' + b, paths); pairOutline.delete(a + '|' + b); }
            if (bend && patchOn) {
              // (THE SIDES FROM THE OUTLINE OF ALL THREE (2026-12-06, the user: gaps and a missing calf line, bent 131 seen from above,
              // pos -32, 183, -11, yaw 1, pitch -69): the sides were the pair's own two (knee ring - part), each then routed through
              // the patch or not; with the knee ring inside the calf on one side, both of the pair's sides lay on the OTHER side,
              // both went through the patch (one fill a sliver), and the side where the patch stuck out past the calf had no line
              // (nor the knee pit its quad there). Now the sides are the edges of the hull of the knee ring, the part and the patch:
              // a ring - part edge is a direct side; a patch - part edge a side through the patch (the ring's run to the patch, then
              // the curve on to the part), unless it faces the leg's front (not its back, as viaPatch) and the pair has a direct side
              // there; a ring - patch edge is that run (alone when the part is hidden behind the patch's hull))
              const Pt = ringIms[clr.patch], ci = cl === a ? 0 : 1, ri = 1 - ci, Ri = ri === 0 ? A : B, H3 = hullSides([A, B, Pt]);
              const nearOf = (Ls, t) => { let best = null, bv = 0; for (const F of Ls) { const v = Math.cos(F.t - t); if (v > bv) { bv = v; best = F; } } return best; };
              const used = new Set(), eP = new Map();   // (eP: each edge of H3's drawn line, oriented from its F.i's image to its F.j's)
              const direct = (D) => { used.add(D); const pts = bentInv(A, B, D, bdOf(D), round); push(pts); paths.push(pts); return pts; };
              // (the knee ring's straight run to the patch on this side: drawn. Only a run within RUN_SAME of
              // the side's normal: the nearest with any cos > 0 took the run on the OTHER side of the knee when the ring lies inside the
              // patch on this one (bent 141 from above, right knee: the path crossed the knee, a fill no line bounds); none there:
              // no run drawn)
              const runs = new Set();
              const run = (t) => {
                let E2 = null, bv = RUN_SAME;
                for (const F of hullSides([Ri, Pt])) { const v = Math.cos(F.t - t); if (v > bv) { bv = v; E2 = F; } }
                if (!E2) return [];
                const r0 = E2.i === 0 ? E2.p : E2.q, p0 = E2.i === 0 ? E2.q : E2.p;
                const out = [r0, p0];
                out.t = E2.t;   // (the normal at its patch end)
                if (runs.has(E2.t)) return out;
                runs.add(E2.t);
                sides.push([r0, p0, S.name, a, b]);
                return out;
              };
              for (const F of H3) {
                const k = [F.i, F.j];
                if (k.includes(2) && k.includes(ci)) {   // (patch - part)
                  const D = nearOf(Es, F.t);
                  if (!backOf(F) && D && !used.has(D)) { const pts = direct(D); eP.set(F, (F.i === 2) === (ci === 1) ? pts : revPath(pts)); continue; }
                  const E3 = nearOf(hullSides([Pt, Ci]), F.t);
                  if (!E3) continue;
                  // (its run: the ring - patch edge of the same three-part outline when there is one (the edge next to this one at
                  // the patch), else the ring's run nearest this side's normal. By the normal alone, a run more than RUN_SAME off
                  // (bent 122, pos -39, 150, 30, yaw -45, pitch -52: the run at 1.99 rad, the side at 3.14) was missed, the path began
                  // on the patch and the fill closed with a chord from the knee ring across the patch, on no drawn line)
                  const G = H3.find((Q) => Q.i !== ci && Q.j !== ci);
                  const cur = bentInv(Pt, Ci, E3, bdOf(F), round), ru = run(G ? G.t : F.t);
                  // (a part not owning the patch goes round its inner arc, from the run's end to the curve's start)
                  const mid = ru.length && !ownsPatch(cl) ? innerArc(Pt, ru.t, normalAt(Pt, cur[0]), ringOf[clr.patch]) : [];
                  const all = [...ru, ...mid, ...cur];   // (knee ring -> patch -> part)
                  const pth = Ri === A ? all : revPath(all);
                  if (ru.length === 2) pth.via = { ring: Ri === A ? a : b, P: ru[0], Q: ru[1], patch: clr.patch };   // (joinSide)
                  paths.push(pth);
                  push(cur);
                  eP.set(F, F.i === 2 ? cur : revPath(cur));
                } else if (!k.includes(2)) { const D = nearOf(Es, F.t); if (D && !used.has(D)) { const pts = direct(D); eP.set(F, F.i === 0 ? pts : revPath(pts)); } }   // (ring - part)
                else { const ru = run(F.t); if (ru.length) eP.set(F, F.i === ri ? ru.slice() : revPath(ru)); }   // (ring - patch: an edge of the outline whether the part shows or not; drawn only when the part
                // was hidden, the shin's ring - patch line was missing where the calf showed beside it and the thigh cut the shin there
                // (bent 107, pos -40, 138, -5, yaw 0, pitch -55))
              }
              // (THE PAIR'S FILL: the three-part outline itself, each edge its drawn line, consecutive lines joined round the image they
              // meet on (its hull arc; the patch's arc facing the eye for a part not owning it, as its paths). 2026-12-06, the user: bent
              // 128, pos -43, 165, -1, yaw -6, pitch -58, zoom 1.35: the patch, wider on screen than the calf, stuck out past it twice, the
              // outline had three patch - calf edges, and the fill between EXACTLY TWO paths fell back to the pair's hull, ignoring every
              // curve)
              if (segPair) {
                const ELL = [A, B, Pt], loop = [], own = ownsPatch(cl);
                const ts = H3.map((F) => F.t), m = H3.length;
                for (let k = 0; k < m; k++) {
                  const F = H3[k], L = eP.get(F);
                  if (L) loop.push(...L);
                  const G = H3[(k + 1) % m], L2 = eP.get(G);
                  if (!L || !L2 || F.j !== G.i) continue;   // (a missing line: joined straight)
                  const e = ELL[F.j], q0 = L[L.length - 1], q1 = L2[0];
                  const t0 = normalAt(e, q0), t1 = normalAt(e, q1);
                  const dExp = (((ts[(k + 1) % m] - ts[k]) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
                  const d = (((t1 - t0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
                  if (Math.abs(d - dExp) > Math.PI) continue;   // (the bent ends overshoot each other: joined straight)
                  if (F.j === 2 && !own) { loop.push(...innerArc(e, t0, t1, ringOf[clr.patch])); continue; }
                  loop.push(ellArcTo(e, t0, d));   // (round the image: its exact arc)
                }
                if (okLoop(loop)) pairOutline.set(a + '|' + b, loop);
              }
              continue;
            }
            for (const E of Es) {
              if (!bend) { sides.push([E.p, E.q, S.name, a, b]); paths.push(E.i === 0 ? [E.p, E.q] : [E.q, E.p]); continue; }
              // (through the patch only where it has a common tangent with the part on this side: else the direct side. Without one
              // the side drew nothing and its fill fell back to the pair's hull: the calf's curve unfilled, bent 152)
              const Pt0 = clr && clr.patch && ringIms[clr.patch];
              const via = viaPatch(E) && (() => { let bv = -Infinity; for (const F of hullSides([Pt0, Ci])) bv = Math.max(bv, Math.cos(F.t - E.t)); return bv > 0; })();
              if (!via) {
                const bd = bdOf(E), pts = (flexed && joinSide(a, b, A, B, E, bd)) || bentInv(A, B, E, bd, round, flexed ? FLEX_TURN : null);
                push(pts); paths.push(pts); continue;
              }
              // (the CONTACT PATCH (rig.js CLEAR, a flat ring shared by both parts): the straight side from the knee ring to it (their
              // common tangent on this side: the normal nearest this side's), then the bent curve from it to the part (their common
              // tangent on this side, bent); the patch's own arc between is its purple outline. Both parts wrap the same patch,
              // so their lines agree from any view)
              const Pt = ringIms[clr.patch], Ri = cl === a ? B : A;
              const near = (Ls) => { let best = null, bv = -Infinity; for (const F of Ls) { const v = Math.cos(F.t - E.t); if (v > bv) { bv = v; best = F; } } return bv > 0 ? best : null; };
              // (ALWAYS through the patch while it exists (no switching back to the knee ring's line): a pair with no common tangent on
              // this side (one image inside the other, or facing away) draws nothing; the patch's and rings' purple outlines go on)
              const E2 = near(hullSides([Ri, Pt])), E3 = near(hullSides([Pt, Ci]));
              if (E2) {
                sides.push([E2.i === 0 ? E2.p : E2.q, E2.i === 0 ? E2.q : E2.p, S.name, a, b]);
              }
              if (!E3) continue;
              {   // (its path: the knee ring's straight run to the patch, then the curve on to the part (the patch's own image fills
                // the arc between); oriented from the knee ring, then from a)
                const cur = bentInv(Pt, Ci, E3, bdOf(E), round);   // (patch -> the clear part)
                const run = E2 ? (E2.i === 0 ? [E2.p, E2.q] : [E2.q, E2.p]) : [], all = [...run, ...cur];   // (knee ring -> patch -> part)
                const pth = Ri === A ? all : revPath(all);
                if (run.length === 2) pth.via = { ring: Ri === A ? a : b, P: run[0], Q: run[1], patch: clr.patch };   // (joinSide)
                paths.push(pth);
                push(cur);
              }
              // (bent at BOTH ends as any bent side: the patch's end turned round the patch, so the curve leaves it tangent to its
              // outline. Edge-on (from the side) the patch's end is a corner and the turned start stays between the contact line and
              // the straight tangent while their angle is at least the bend: the solve puts P there)
            }
            continue;
          }
          let best = null;
          if (outside) {   // (the side with `outside`'s center deepest inside it: n . (C - p) the least)
            // (its image's center; without one (crossing the eye's plane) its own 3D center projected, a ball's, a ring's or a joint)
            const C = ims[outside] || ringIms[outside], P3 = (ballOf[outside] && ballOf[outside].center) || (ringOf[outside] && ringOf[outside].center) || r.joints[outside];
            const cc = C ? C.center : P3 && depthOf(P3) > NEAR ? projectPoint(P3) : null;
            if (!cc) continue;
            let bs = Infinity;
            // (`toward` (2026-12-09): the other way, the side with `outside`'s center the LEAST inside it: the side facing it)
            for (const E of hullSides([A, B])) { const v = (toward ? -1 : 1) * (Math.cos(E.t) * (cc.x - E.p.x) + Math.sin(E.t) * (cc.y - E.p.y)); if (v < bs) { bs = v; best = E; } }
          } else {
          const W0 = projector.toCamera(r.joints[a]), W1 = projector.toCamera({ x: r.joints[a].x + away.x, y: r.joints[a].y + away.y, z: r.joints[a].z + away.z });
          const W = { x: W1.x - W0.x, y: W1.y - W0.y, z: W1.z - W0.z };
          let bs = -Infinity;
          for (const E of hullSides([A, B])) {   // (none: one circle covers the other)
            const sc = outlineFacing(E, W);
            if (sc > bs) { bs = sc; best = E; }
          }
          }
          if (best && bend) {   // (BENT inward: rig.js LUMP_BEND; drawn as a curve in `bends`, its points kept for the skin)
            const pts = bentInv(A, B, best, bend * detailOf[a.slice(-1)], round);   // (straightening as the detail goes)
            pts.tag = a + '|' + b; bends.push(pts); bentOf.set(a + '|' + b, pts);   // (tag: for tools)
          } else if (best) { sides.push([best.p, best.q, S.name, a, b]); if (away) picked.set(sideKey(a, b, away), best); }   // (an `outside` / `toward` pick has no away)
        }
        continue;
      }
      const names = [...S.balls, ...S.rings], es = groupIms(names), parts = names.map((n, k) => [n, es[k]]);
      if (parts.some(([, e]) => !e)) continue;   // (a part behind the eye)
      for (const { i, j, p, q } of hullSides(parts.map(([, e]) => e))) sides.push([p, q, S.name, parts[i][0], parts[j][0]]);   // (its solid and parts: for tools)
    }
    // MIDLINE CURVES (2026-12-09, debug, blue; rig.js MIDLINES): each 3D conic arc (rational quadratic Bezier a, x, b, weight w)
    // sampled and projected; not drawn while any of it is behind the eye
    if (debug.on && !job.only) for (const M of r.midCurves || []) {
      // (a 3D curve: its image EXACT (2026-12-09): the rational quadratic's control points as homogeneous conics (the weight times
      // the control point's depth over the ends'), cut exactly where it reaches the eye's plane: an ellipse arc, a parabola or a
      // hyperbola piece, conic edges)
      const ha = camH(M.a);
      for (const L of homPaths([bezHom(M.a, M.x, M.b, M.w, camH)], NEAR, ha[2] > NEAR ? { x: ha[0] / ha[2], y: ha[1] / ha[2] } : null)) { L.tag = M.name; bends.push(L); }
    }
    // OUTLINES (green, dashed): per { ball, from } the arc of ball's image between the two joining lines' ends (the stretch of
    // normal angles where ball's support is the larger: from the edge entering it to the edge leaving it), as its own parameter
    // { along, until, away }: the picked side along [a, b] from its end on b back to where it crosses until [c, d]'s side on the
    // same side of the screen (the two segments' crossing; when they don't cross, from its end on a's circle)
    const arcs = [], runs = [];
    const runsOf = {}, webs = [];   // (runsOf: each toe's side runs, { p: the neck end, q: the tip end }, for the webs)
    const chains = [];
    const envelopes = [];
    const archs = [];
    const betweens = [], paths = [], crossCurves = [], crossOf = new Map();
    const webKnuckles = new Set();   // (the knuckles whose runs the needed webs use)
    const outlinesNow = footWanted ? r.outlines || [] : [];
    for (const { between } of outlinesNow) if (between && need('web', between)) between.forEach((n) => webKnuckles.add(n));
    for (const { ball, from, along, until, away, web, depth, toe, other, chain, envelope, minus, arch, draw, part, webs: withWebs, joined, between, round, path, crossCurve, toward } of outlinesNow) {
      if (crossCurve) { if (debug.on || need('cross', crossCurve)) crossCurves.push({ crossCurve, toward, round }); continue; }
      if (path) { paths.push(path); continue; }
      if (between) { if (debug.on || need('web', between)) betweens.push({ between, round }); continue; }
      if (web) { webs.push({ web, depth, part }); continue; }
      if (chain) { chains.push({ toe, other, chain }); continue; }
      if (envelope) { envelopes.push({ envelope, minus, withWebs, joined }); continue; }
      if (arch) { archs.push(arch); continue; }
      if (along && !draw && !debug.on && !webKnuckles.has(along[1])) continue;   // (the webs' runs only: none needed here)
      if (along) {
        // (U: of the until pair's two sides, the one on L's side on screen, its outward normal nearest L's: picking it by `away`
        // too put the two on opposite sides in views where up and down are nearly across the screen, crossing along the toe)
        // (no `away`: both sides of the pair, each its own run)
        const C = ims[until[0]], D = ims[until[1]], E0s = away ? [picked.get(sideKey(along[0], along[1], away))].filter(Boolean)
          : imOf(along[0], along[1]) && imOf(along[1], along[0]) ? hullSides([imOf(along[0], along[1]), imOf(along[1], along[0])]) : [];
        for (const E0 of E0s) {
        const L = E0.i === 0 ? E0 : { ...E0, p: E0.q, q: E0.p };   // (p on a's circle, q on b's: a hull edge runs from ball i to j)
        let U = null, ud = Infinity;
        if (C && D) for (const E of hullSides([C, D])) {
          const d = Math.abs(Math.atan2(Math.sin(E.t - L.t), Math.cos(E.t - L.t)));
          if (d < ud) { ud = d; U = E; }
        }
        let s = 0;   // (where on L, p -> q, the SEGMENTS cross; none (nearly parallel lines meet anywhere): L's own start, on c's circle)
        if (U) {
          const dx = L.q.x - L.p.x, dy = L.q.y - L.p.y, ex = U.q.x - U.p.x, ey = U.q.y - U.p.y, den = dx * ey - dy * ex;
          if (Math.abs(den) > 1e-9) {
            const wx = U.p.x - L.p.x, wy = U.p.y - L.p.y, t = (wx * ey - wy * ex) / den, u = (wx * dy - wy * dx) / den;
            if (t >= 0 && t <= 1 && u >= 0 && u <= 1) s = t;
          }
        }
        const run = [{ x: L.p.x + s * (L.q.x - L.p.x), y: L.p.y + s * (L.q.y - L.p.y) }, L.q];
        if (draw !== false) runs.push(run);
        (runsOf[along[1]] = runsOf[along[1]] || []).push({ p: run[0], q: run[1], neck: along[0], t: L.t });
        }
        continue;
      }
      // (from: one ball or several; the hull of ball and them: each stretch where ball is on it, from the edge entering it to the
      // next edge, leaving it; those edges are the blue lines joining ball to its neighbors on the hull)
      const B = ims[ball], F = from.map((n) => ims[n]);
      if (!B || F.some((e) => !e)) continue;
      const E = hullSides([B, ...F]);
      for (let k = 0; k < E.length; k++) {
        const enter = E[k], leave = E[(k + 1) % E.length];
        if (enter.j !== 0 || leave.i !== 0 || E.length < 2) continue;   // (none: ball inside the others' hull, or covering them)
        const a0 = ellipseParam(B, enter.t), d = (((ellipseParam(B, leave.t) - a0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        arcs.push({ e: B, a0, a1: a0 + d });
      }
    }
    // WEBS: per neighboring pair of toes, each toe's run whose neck end is nearer the other toe's neck (its facing side), and the
    // half ellipse from one end to the other: center the ends' middle M, semi-diameters U = A - M and V = depth |U| along the two
    // runs' mean direction from tip to neck; sampled (a polyline, drawn dashed)
    const webLines = [], webbing = [], webRegions = [];
    // BETWEEN the toes, the WEBBING: per neighboring pair of knuckles, their knuckle - neck runs that face each other (each
    // knuckle's run whose pinch end is nearer the other toe's neck center). From each pinch end A, B the run goes toward its
    // knuckle; the two lines A + s da, B + t db meet at X. Only when they make a triangle (s > 0 and t > 0: X lies toward the
    // knuckles from both pinches) is the web drawn: the rational quadratic Bezier A, X, B with weight w < 1, an exact ellipse arc,
    // tangent to the runs' lines at A and B and inside the triangle A B X (a convex arc between its two tangents), so it never
    // crosses the toes' lines; no deeper than the runs' knuckle ends (below). Sampled (32 steps).
    for (const { between: [ka, kb], round } of betweens) {
      const RA = runsOf[ka], RB = runsOf[kb];
      if (!RA || !RB) continue;
      const na = ims[RA[0].neck], nb = ims[RB[0].neck];
      if (!na || !nb) continue;
      const nearest = (R, c) => R.reduce((best, q) => (Math.hypot(q.p.x - c.x, q.p.y - c.y) < Math.hypot(best.p.x - c.x, best.p.y - c.y) ? q : best));
      const ra = nearest(RA, nb.center), rb = nearest(RB, na.center), A = ra.p, B = rb.p;
      const dax = ra.q.x - A.x, day = ra.q.y - A.y, dbx = rb.q.x - B.x, dby = rb.q.y - B.y, den = dax * dby - day * dbx;
      if (Math.abs(den) < 1e-9 * Math.hypot(dax, day) * Math.hypot(dbx, dby)) continue;   // (parallel: no triangle)
      const wx = B.x - A.x, wy = B.y - A.y, sA = (wx * dby - wy * dbx) / den, tB = (wx * day - wy * dax) / den;
      if (!(sA > 0 && tB > 0)) continue;   // (the lines meet behind a pinch: no triangle, no web)
      // (DEPTH: nearly parallel runs put X far away (0.2 degrees apart: 120 run lengths), and the arc, reaching w / (1 + w) of the
      // way from the chord's middle M to X at its middle, stretched far past the toes. So the arc also stays short of the line
      // through the runs' knuckle ends Qa, Qb: if that line crosses M -> X at a fraction f, w is capped at f / (1 - f). Still
      // tangent at both ends and inside the triangle; it flattens continuously as the runs turn parallel, no popping)
      const X = { x: A.x + sA * dax, y: A.y + sA * day }, pts = [];
      const M = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }, Qa = ra.q, Qb = rb.q;
      const mx = X.x - M.x, my = X.y - M.y, qx = Qb.x - Qa.x, qy = Qb.y - Qa.y, qd = mx * qy - my * qx;
      let w = round;
      // (FIX 2026-12-02: the big toe's web vanished at some angles, Debug too: its large knuckle's tangent end lies so far forward on
      // screen that the knuckle ends' line passed the chord (f <= 0: 46 of 600 random views on mtp1, 1-6 on the others). The cap is
      // now the larger of that line's and the knuckles' CENTERS' line (the web's region closes through the centers, so the arc stays
      // short of it): unchanged wherever the old cap allowed a web, continuous, and none only when even the centers pass the chord)
      const fOf = (P, Q) => { const ux = Q.x - P.x, uy = Q.y - P.y, d = mx * uy - my * ux; return Math.abs(d) > 1e-12 ? ((P.x - M.x) * uy - (P.y - M.y) * ux) / d : -Infinity; };
      // (a knuckle with no image (behind the eye's plane, or left out: its runs then came from stand-ins): no centers' cap)
      const fc = ims[ka] && ims[kb] ? fOf(ims[ka].center, ims[kb].center) : -Infinity;
      if (Math.abs(qd) > 1e-12) {
        const f = Math.max(((Qa.x - M.x) * qy - (Qa.y - M.y) * qx) / qd, fc);
        if (f <= 0) continue;   // (the knuckle ends' line passes the chord: no room for a web)
        if (f < 1 && w / (1 + w) > f) w = f / (1 - f);
      }
      pts.push(...conicPath(A, X, B, w));   // (EXACT, 2026-12-09: an ellipse arc, as an arc path)
      webbing.push(pts);   // (drawn BLUE, with the solids' sides)
      if (ims[ka] && ims[kb]) { const W = [...pts, ims[kb].center, ims[ka].center]; W.tag = 'web ' + ka + ' ' + kb; webRegions.push(W); }   // (for the skin fill: closed through the knuckles' centers; none for a knuckle with no image)
    }
    // CROSS CURVES (rig.js crossCurve): the two crossed lines L1 = p1 -> q1 and L2 = p2 -> q2 (p on a, q on b); p1 and q2 lie on
    // the same side, as do p2 and q1. Per side the Bezier (p1, C, q2) or (p2, C, q1), C the lines' crossing: tangent to a's
    // circle at p1 (along L1) and to b's at q2 (along L2). The side whose chord's middle is nearer `toward`'s center.
    for (const { crossCurve: [na, nb], round } of crossCurves) {
      const A = imOf(na, nb), B = imOf(nb, na);
      if (!A || !B) continue;
      const X = innerTangents(A, B);
      if (X.length !== 2) continue;   // (overlapping circles: no crossed lines)
      const [L1, L2] = X, dx = L1.q.x - L1.p.x, dy = L1.q.y - L1.p.y, ex = L2.q.x - L2.p.x, ey = L2.q.y - L2.p.y, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const s = ((L2.p.x - L1.p.x) * ey - (L2.p.y - L1.p.y) * ex) / den, C = { x: L1.p.x + s * dx, y: L1.p.y + s * dy };
      // (BOTH sides, the user: one each side of the crossing; `toward` no longer picks)
      const two = [];
      for (const [P, Q] of [[L1.p, L2.q], [L2.p, L1.q]]) {
        const pts = conicPath(P, C, Q, round);   // (EXACT, 2026-12-09: an ellipse arc, as an arc path)
        webbing.push(pts);   // (blue, with the webbing)
        two.push(pts);
      }
      crossOf.set(na + '|' + nb, [...two[0], ...revPath(two[1])]);   // (the skin between them: one curve out, the other back)
    }
    // A toe's side run is WEBBED (faces its neighbor) when the neighbor's neck center lies beyond the run's line, on its outward
    // side (the hull edge's normal angle t): seen from above one side of each inner toe; seen from the side neither (the neighbor
    // lies within the toe's outline), so both of an end toe's sides are the foot's edge then. No threshold.
    const webbed = (run, c) => (c.x - run.p.x) * Math.cos(run.t) + (c.y - run.p.y) * Math.sin(run.t) > 0;
    const webParts = [];   // (webs that are parts of a union: { pts, close: [knuckle, knuckle] })
    for (const { web: [ta, tb], depth, part } of webs) {
      const RA = runsOf[ta], RB = runsOf[tb];
      if (!RA || !RB) continue;
      const na = ims[RA[0].neck], nb = ims[RB[0].neck];
      if (!na || !nb) continue;
      const near = (R, c) => R.reduce((best, q) => (Math.hypot(q.p.x - c.x, q.p.y - c.y) < Math.hypot(best.p.x - c.x, best.p.y - c.y) ? q : best));
      const A = near(RA, nb.center), B = near(RB, na.center);
      if (!webbed(A, nb.center) || !webbed(B, na.center)) continue;   // (no side faces the other toe: seen from the side, no web)
      const M = { x: (A.p.x + B.p.x) / 2, y: (A.p.y + B.p.y) / 2 }, U = { x: A.p.x - M.x, y: A.p.y - M.y }, ul = Math.hypot(U.x, U.y);
      if (ul < 0.5) continue;
      const unit = (v) => { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; };
      const da = unit({ x: A.p.x - A.q.x, y: A.p.y - A.q.y }), db = unit({ x: B.p.x - B.q.x, y: B.p.y - B.q.y }), d = unit({ x: da.x + db.x, y: da.y + db.y });
      const V = { x: d.x * depth * ul, y: d.y * depth * ul }, pts = [];
      for (let n = 0; n <= 32; n++) { const t = (n / 32) * Math.PI; pts.push({ x: M.x + U.x * Math.cos(t) + V.x * Math.sin(t), y: M.y + U.y * Math.cos(t) + V.y * Math.sin(t) }); }
      if (part) webParts.push({ pts, close: part }); else webLines.push(pts);
    }
    // EDGES past the toes: from the toe's run farther from `other`'s neck, along the chain's circles on that side of the screen:
    // per pair the side of their outline whose outward normal is nearest the last one's; at each inner circle, the two sides'
    // crossing when the segments cross, else round the circle between their tangent points (the short way)
    const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
    for (const { toe, other, chain } of chains) {
      const R0 = runsOf[toe], no = runsOf[other] && ims[runsOf[other][0].neck];
      if (!R0 || !no || chain.some((n) => !ims[n])) continue;
      for (const far of R0) {
      if (webbed(far, no.center)) continue;   // (the side facing the other toe: the web's, not the foot's edge)
      const pts = [far.p];
      let t = far.t, prev = null;
      for (let k = 0; k + 1 < chain.length; k++) {
        const A = ims[chain[k]], B = ims[chain[k + 1]];
        let E = null, ed = Infinity;
        for (const c of hullSides([A, B])) { const d = Math.abs(angDiff(t, c.t)); if (d < ed) { ed = d; E = c; } }
        if (!E) break;
        const P = E.i === 0 ? E.p : E.q, Q = E.i === 0 ? E.q : E.p;   // (P on A, Q on B)
        if (prev) {   // (at A, an inner circle: the crossing of the last side and this one, else A's arc between them)
          const dx = prev.Q.x - prev.P.x, dy = prev.Q.y - prev.P.y, ex = Q.x - P.x, ey = Q.y - P.y, den = dx * ey - dy * ex;
          let hit = null;
          if (Math.abs(den) > 1e-9) {
            const wx = P.x - prev.P.x, wy = P.y - prev.P.y, s = (wx * ey - wy * ex) / den, u = (wx * dy - wy * dx) / den;
            if (s >= 0 && s <= 1 && u >= 0 && u <= 1) hit = { x: prev.P.x + s * dx, y: prev.P.y + s * dy };
          }
          if (hit) pts.push(hit);
          else {
            pts.push(prev.Q);
            const dt = angDiff(prev.t, E.t);
            for (let n = 1; n <= 12; n++) pts.push(ellipsePoint(A, prev.t + (dt * n) / 12));
          }
        }   // (k = 0: the run's end lies on the neck - knuckle side already, the line starts there)
        prev = { P, Q, t: E.t };
        t = E.t;
      }
      if (prev) pts.push(prev.Q);
      if (pts.length > 1) webLines.push(pts);
      }
    }
    // PATHS: per side of the first pair's two blue lines, a line through the chain of balls: per next pair, its blue line whose
    // outward normal is nearest the last one's (the same side of the screen); at the ball between them, the two segments'
    // crossing when they cross (the concave side), else round its circle from one's tangent point to the other's, the short way
    // (the convex side: green over the purple circle, no gap). Each from its end on the first circle to its end on the last.
    for (const path of paths) {
      const E = path.map((n) => imOf(n, null));
      if (E.some((e) => !e)) continue;
      const pairs = path.slice(1).map((_, k) => hullSides([E[k], E[k + 1]]).map((c) => (c.i === 0 ? c : { ...c, p: c.q, q: c.p })));   // (p on ball k, q on k + 1)
      if (pairs.some((P) => !P.length)) continue;   // (one circle covers the other)
      for (const first of pairs[0]) {
        let prev = first;
        const pts = [first.p];
        for (let k = 1; k < pairs.length; k++) {
          let L = null, ld = Infinity;
          for (const c of pairs[k]) { const d = Math.abs(angDiff(prev.t, c.t)); if (d < ld) { ld = d; L = c; } }
          const dx = prev.q.x - prev.p.x, dy = prev.q.y - prev.p.y, ex = L.q.x - L.p.x, ey = L.q.y - L.p.y, den = dx * ey - dy * ex;
          let hit = null;
          if (Math.abs(den) > 1e-9) {
            const wx = L.p.x - prev.p.x, wy = L.p.y - prev.p.y, s0 = (wx * ey - wy * ex) / den, u = (wx * dy - wy * dx) / den;
            if (s0 >= 0 && s0 <= 1 && u >= 0 && u <= 1) hit = { x: prev.p.x + s0 * dx, y: prev.p.y + s0 * dy };
          }
          if (hit) pts.push(hit);
          else {
            pts.push(prev.q);
            const dt = angDiff(prev.t, L.t), n = Math.max(2, Math.ceil(Math.abs(dt) * 24));
            for (let m = 1; m <= n; m++) pts.push(ellipsePoint(E[k], prev.t + (dt * m) / n));
          }
          prev = L;
        }
        pts.push(prev.q);
        webLines.push(pts);
      }
    }
    // ARCHES: a cubic from P0, `start` along the `from` side from its first ball (heading along it, away from that ball), to P3,
    // `end` along the `to` side from its second ball (arriving along it, toward that ball); handles `handle` x |P3 - P0|; while
    // `facing` faces the eye
    for (const { from, to, away, facing, at, start, end, handle } of archs) {
      if (facing.x * (camPos.x - at.x) + facing.y * (camPos.y - at.y) + facing.z * (camPos.z - at.z) <= 0) continue;
      const E1 = picked.get(sideKey(from[0], from[1], away)), E2 = picked.get(sideKey(to[0], to[1], away));
      if (!E1 || !E2) continue;
      const H = E1.i === 0 ? E1.p : E1.q, O = E1.i === 0 ? E1.q : E1.p;   // (the from side: on its first ball, on its second)
      const K = E2.i === 0 ? E2.p : E2.q, Pd = E2.i === 0 ? E2.q : E2.p;   // (the to side: on its first ball, on its second)
      const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
      const P0 = { x: H.x + start * (O.x - H.x), y: H.y + start * (O.y - H.y) }, d1 = unit(O.x - H.x, O.y - H.y);
      const P3 = { x: Pd.x + end * (K.x - Pd.x), y: Pd.y + end * (K.y - Pd.y) }, d2 = unit(Pd.x - K.x, Pd.y - K.y);
      const h = handle * Math.hypot(P3.x - P0.x, P3.y - P0.y);
      if (h < 0.5) continue;
      const P1 = { x: P0.x + d1.x * h, y: P0.y + d1.y * h }, P2 = { x: P3.x - d2.x * h, y: P3.y - d2.y * h }, pts = [];
      for (let n = 0; n <= 32; n++) {
        const t = n / 32, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
        pts.push({ x: a * P0.x + b * P1.x + c * P2.x + e * P3.x, y: a * P0.y + b * P1.y + c * P2.y + e * P3.y });
      }
      webLines.push(pts);
    }
    // ENVELOPES: the envelope's hull outline (hullLoop) where its points are not inside any `minus` hull (inset by ENV_EPS px, so
    // a stretch the two outlines share, a pad's arc, is kept), as open runs
    // An envelope may be a UNION of hulls ([[balls], [balls], ...]: the rear foot and each malleolus with the ankle): each hull's
    // outline is kept where it is inside none of the OTHER hulls nor the minus ones, so the lumps bulge out of the foot's outline
    // along their own lines. Where a kept stretch meets a cut, the segment is cut where it enters (bisected), not at a sample.
    // ONLY OVER WHAT IS DRAWN: a hull edge is kept only when it lies on a blue side drawn this frame (both its ends within
    // ON_BLUE_PX of one), so no green line crosses where no blue line is (the arch: the heel - big pad edge); arcs are on the
    // purple circles themselves.
    const onBlue = (a, b) => sides.some(([p, q]) => segDist(a, p, q) < ON_BLUE_PX && segDist(b, p, q) < ON_BLUE_PX);
    // (`withWebs`: the webs' regions, each its curve closed through the two knuckles' centers, are parts too: only their curve is
    // drawn, inside tests by winding; a part whose circles are not all on screen is left out)
    for (const { envelope, minus, withWebs, joined } of envelopes) {
      const joinedSet = new Set(joined || []);
      // (balls or rings; one crossing the eye's plane: its stand-in toward a part in front, groupIms)
      const named = (typeof envelope[0] === 'string' ? [envelope] : envelope).map((g) => [g, groupIms(g)]).filter(([, es]) => es.every((e) => e));
      const loops = named.map(([g, es]) => { const L = hullLoopSampled(es); L.names = g; return L; }), cuts = minus.map(groupIms).filter((g) => g.every((e) => e)).map((es) => hullLoopSampled(es));
      if (withWebs) for (const { pts, close } of webParts) {
        const a = ims[close[0]], b = ims[close[1]];
        if (!a || !b) continue;
        const loop = [...pts, b.center, a.center];
        loop.free = pts.length - 1;   // (segments 0 .. free - 1: the curve, drawn; the closing ones never)
        loops.push(loop);
      }
      const inside = (L, q) => (L.free ? insidePoly(L, q, ENV_EPS) : insideConvex(L, q, ENV_EPS));
      // (traced with the given parts; a web's curve is kept only when both its ends meet the rest of the outline: where the toes
      // overlap on screen, seen from the front or the back, their sides are inside each other and a web would float alone. Such a
      // web is then LEFT OUT and the outline traced again without it: it had cut the toes' sides behind it.)
      const trace = (parts) => {
        const pieces = [];
        parts.forEach((loop, li) => {
          const others = [...parts.filter((_, k) => k !== li), ...cuts], out = (q) => !others.some((c) => inside(c, q));
          const edge = (a, b) => {   // (a kept, b not: the point between them where the cut starts)
            let lo = 0, hi = 1;
            for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (out({ x: a.x + m * (b.x - a.x), y: a.y + m * (b.y - a.y) })) lo = m; else hi = m; }
            return { x: a.x + lo * (b.x - a.x), y: a.y + lo * (b.y - a.y) };
          };
          const keep = loop.map(out), n = loop.length;
          // (an edge between two of the envelope's `joined` balls (the touching knuckles: the closed pad's front) is allowed too)
          const joinedEdge = (k) => { const pr = loop.pair && loop.pair[k]; return !!pr && joinedSet.has(loop.names[pr[0]]) && joinedSet.has(loop.names[pr[1]]); };
          const ok = loop.map((a, k) => (loop.free ? k < loop.free : !loop.edge.has(k) || joinedEdge(k) || onBlue(a, loop[(k + 1) % n])));
          // (per segment k -> k + 1: drawn whole, from its start to the cut, from the cut to its end, or not; runs of drawn ones)
          let start = 0;
          while (start < n && keep[start] && ok[(start - 1 + n) % n]) start++;   // (begin where a run can't come from behind)
          if (start === n) { const all = [...loop, loop[0]]; all.loop = loop; pieces.push(all); return; }
          let cur = null;
          const close = () => { if (cur && cur.length > 1) { cur.loop = loop; pieces.push(cur); } cur = null; };
          for (let m = 0; m < n; m++) {
            const k = (start + m) % n, a = loop[k], b = loop[(k + 1) % n], ka = keep[k], kb = keep[(k + 1) % n];
            if (!ok[k] || (!ka && !kb)) { close(); continue; }
            if (ka && kb) { if (!cur) cur = [a]; cur.push(b); continue; }
            if (ka) { if (!cur) cur = [a]; cur.push(edge(a, b)); close(); continue; }
            close(); cur = [edge(b, a), b];
          }
          close();
        });
        return pieces;
      };
      let pieces = trace(loops);
      const rest = pieces.filter((p) => !p.loop.free), meets = (q) => rest.some((p) => p.some((a, k) => k + 1 < p.length && segDist(q, a, p[k + 1]) < 2));
      const floating = new Set(pieces.filter((p) => p.loop.free && !(meets(p[0]) && meets(p.at(-1)))).map((p) => p.loop));
      if (floating.size) pieces = trace(loops.filter((L) => !floating.has(L)));
      webLines.push(...pieces);
    }
    // SKIN fill: the union of rig.js SKIN_HULLS' hulls on screen (a part crossing the eye's plane: its stand-in, groupIms; a hull
    // with a part missing is left out) and the webbing's regions, each loop turned the same way, filled nonzero as one path
    const skin = [];
    for (const g of footWanted ? r.skin || [] : []) {
      if (!need(g.poly ? 'poly' : g.crossRegion ? 'cross' : g.bend ? 'bend' : 'hull', g.poly || g.crossRegion || g.bend || g)) continue;   // (the skin table)
      if (g.poly) { const es = g.poly.map((n) => imOf(n, null)); if (es.every((e) => e)) { const L = es.map((e) => ({ ...e.center })); L.tag = 'poly ' + g.poly.join(' '); skin.push(L); } continue; }
      if (g.crossRegion) { const L = crossOf.get(g.crossRegion[0] + '|' + g.crossRegion[1]); if (L) { L.tag = 'cross ' + g.crossRegion.join(' '); skin.push(L); } continue; }
      if (g.bend) {   // (a bent side's region: its curve, then the far part's, via's and the near part's centers)
        const pts = bentOf.get(g.bend[0] + '|' + g.bend[1]), [ea, eb] = groupIms(g.bend), ev = imOf(g.via, g.bend[0]);
        if (pts && ea && eb && ev) { const L = [...pts, eb.center, ev.center, ea.center]; L.tag = 'bend ' + g.bend.join(' '); skin.push(L); }
        continue;
      }
      const es = groupIms(g); if (es.every((e) => e)) { const L = hullLoop(es); L.tag = 'hull ' + g.join(' '); skin.push(L); }   // (tag: which part, for tools)
    }
    skin.push(...webRegions);
    for (const sd of ['L', 'R']) if (lodOf[sd] && footWanted) for (const g of minOf[sd] >= 1 ? r.minimal.hulls[sd] : r.skinLod[sd]) { const es = groupIms(g); if (es.every((e) => e)) { const L = hullLoop(es); L.tag = 'lod ' + g.join(' '); skin.push(L); } }
    // (MORPHING, 0 < d < 1: SKIN_GROW's pieces at t = 1 - d, each part's image: a ball's, a center's (a point), a sliding ball's)
    for (const sd of ['L', 'R']) {
      if (!footWanted) break;
      const t = 1 - detailOf[sd];
      if (!(t > 0) || lodOf[sd]) continue;
      for (const g of r.skinLod.grow[sd]) {
        const es = g.map((n) => {
          if (typeof n === 'string') return imOf(n, null);
          if (n.point) { const B = ballOf[n.point]; return B && depthOf(B.center) > NEAR ? { center: projectPoint(B.center), a: 1e-6, b: 1e-6, angle: 0 } : null; }
          const P = ballOf[n.from], Q = ballOf[n.to];
          if (!P || !Q) return null;
          const c = { x: P.center.x + (Q.center.x - P.center.x) * t, y: P.center.y + (Q.center.y - P.center.y) * t, z: P.center.z + (Q.center.z - P.center.z) * t };
          const R = Math.max(1e-9, n.zero ? Q.radius * t : P.radius + (Q.radius - P.radius) * t);
          if (depthOf(c) - R <= NEAR) return null;
          const e = ellipsoidImage(projector, c, [[X, R], [Y, R], [Z, R]]);
          return e ? { center: { x: e.x, y: e.y }, a: e.a, b: e.b, angle: e.angle } : null;
        });
        if (es.every((e) => e)) { const L = hullLoop(es); L.tag = 'grow ' + sd; skin.push(L); }
      }
    }
    skin.forEach((L, k) => { if (loopArea2(L) < 0) skin[k] = revPath(L); });   // (turned alike: the exact area, arcs included)
    // SEGMENTS (rig.js SEGMENTS: the leg's shin, knee and thigh, each filled SEPARATELY): each one's loops, from its pieces (each
    // loop turned the same way, filled nonzero), drawn as its own skin (depth, shading, fades) after the foot's record
    const segLoops = [];
    for (const S of r.segments || []) {
      if (!wants(S.name)) continue;   // (skipped, or another job's)
      const loops = [], add = (L, tag) => { if (L && okLoop(L)) { L.tag = tag; loops.push(L); } };
      let cut = null;   // (the patch's image, when this part does not own it)
      // (the LEG's TIER, rig.js SEG_DETAIL: full (+ the growing hulls while morphing), simple, minimal)
      const sd = S.name.slice(-1), dL = legDetOf[sd], mL = legMinOf[sd], t = 1 - dL;
      const tier = dL > 0 ? [...S.pieces, ...(t > 0 ? S.grow || [] : [])] : mL >= 1 ? S.minimal || S.pieces : S.simple || S.pieces;
      if (dL <= 0 && mL < 1 && tier !== S.pieces) {   // (simple: the part not owning the patch still has its image cut out)
        const pp = S.pieces.find((P) => P.patch), O = pp && (ballOf[pp.patch] || ringOf[pp.patch]), pn = O && O.clear && O.clear.patch;
        if (pn && ringIms[pn] && !ownsPatch(pp.patch)) cut = ringIms[pn];
      }
      for (const P of tier) {
        if (P.hull) {
          const es = (P.opt ? P.hull.filter((n) => !P.opt.includes(n) || imOf(n)) : P.hull).map(imOf);
          if (P.slide) {   // (a ball sliding from `from`'s center to `to`'s, t times `to`'s size)
            const F = ballOf[P.slide.from] || ringOf[P.slide.from], Tb = ballOf[P.slide.to];
            if (!F || !Tb) continue;
            const c = { x: F.center.x + (Tb.center.x - F.center.x) * t, y: F.center.y + (Tb.center.y - F.center.y) * t, z: F.center.z + (Tb.center.z - F.center.z) * t };
            const axes = (Tb.axes || [[X, Tb.radius], [Y, Tb.radius], [Z, Tb.radius]]).map(([u, a]) => [u, Math.max(1e-9, a * t)]);
            if (partMargin({ center: c, axes }, false, camPos, job.f) < job.img) continue;
            es.push(imgOf(c, axes));
          }
          if (es.every((e) => e)) add(hullLoop(es), 'hull ' + P.hull.join(' '));
        }
        else if (P.between) {
          const es = groupIms(P.between), ps = pairPaths.get(P.between.join('|')), po = pairOutline.get(P.between.join('|'));
          if (!es.every((e) => e)) continue;
          if (po) { add(hullLoop([es[0]]), 'part ' + P.between[0]); add(hullLoop([es[1]]), 'part ' + P.between[1]); add(po.slice(), 'between ' + P.between.join(' ')); }
          else if (ps && ps.length === 2 && ps[0].length > 1 && ps[1].length > 1) {
            add(hullLoop([es[0]]), 'part ' + P.between[0]); add(hullLoop([es[1]]), 'part ' + P.between[1]);
            add([...ps[0], ...revPath(ps[1])], 'between ' + P.between.join(' '));
          } else add(hullLoop(es), 'hull ' + P.between.join(' '));   // (no two sides: one image inside the other)
        } else if (P.patch) {
          // (the part's KNEE RING and the patch together (2026-12-06, the user: the shin did not use its knee ring - patch line, bent
          // 109, pos -20, 115, 6, yaw -44, pitch -47): their hull's sides are exactly the part's straight runs from the ring to the
          // patch, so the part's fill reaches its own lines there; the patch alone left the region between the run, the ring and the
          // patch to the knee pit quad, which needs the other part's lines too (not available in a chart job))
          const O = ballOf[P.patch] || ringOf[P.patch], pn = O && O.clear && O.clear.patch;
          const pair = S.pieces.find((Q) => Q.between && Q.between.includes(P.patch)), kr = pair && pair.between.find((n) => n !== P.patch);
          const R = kr && ringIms[kr], Pp = pn && ringIms[pn];
          if (Pp) add(hullLoop(R ? [R, Pp] : [Pp]), 'patch ' + pn);
          if (Pp && !ownsPatch(P.patch)) cut = Pp;
        }
      }
      // (THE PART NOT OWNING THE PATCH HAS ITS IMAGE CUT OUT OF EVERY PIECE (2026-12-06, the user: bent 109, pos -49, 148, 3, yaw -2,
      // pitch -58: the thigh's KNEE RING's image overlapped the patch's, so the thigh, filling its ring's whole image, covered part
      // of the patch the shin fills and stopped on its ring's far arc; cut from the patch piece alone, any other piece reaching into
      // the patch still overlapped the owner). Every piece is a hull of WHOLE images, so its outline follows whichever arc of a
      // ring lies outermost on screen, far arcs included: only the cut keeps the two parts apart there. The image as a polygon
      // within about ARC_TOL)
      // (The cut is the image shrunk by CUT_IN px, so no piece's edge lies ON it (the patch piece shares the patch's arc). Only the
      // CONVEX pieces (images, hulls: `loopMinusEllipse`); a `between` piece is bounded by the pair's paths, which already go
      // round the patch (a general polygon boolean there, its path within CUT_IN of the cut, traced the patch as a loop of its own))
      if (cut) {
        const CUT_IN = 0.1, ce = { center: cut.center, a: Math.max(1e-6, cut.a - CUT_IN), b: Math.max(1e-6, cut.b - CUT_IN), angle: cut.angle };
        const out = [];
        for (const L of loops) {
          if (/^between /.test(L.tag)) { out.push(L); continue; }
          for (const M of loopMinusEllipse(L, ce)) { M.tag = L.tag; out.push(M); }
        }
        loops.length = 0;
        loops.push(...out);
      }
      loops.forEach((L, k) => { if (loopArea2(L) < 0) loops[k] = revPath(L); });
      segLoops.push({ S, loops });
    }
    // NAILS (rig.js NAIL / NAILS): per toe the visible nail: two straight 3D EDGES (from its start on the cone from the neck ball
    // to the tip ball, to the free edge's ends on the tip ball) and the FREE EDGE, a screen parabola between those ends through
    // the projected middle point; green Debug lines and darker-skin TEXTURE LINES, each kept where its band lies inside the toe
    const nails = [], textures = [];   // (textures: rendered texture lines, { loop (an arc path: the band), color })
    const sub3 = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }), dot3 = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
    const unit3 = (a) => { const l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };
    const lerp3 = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    for (const N of footWanted ? r.nails || [] : []) {
      if (lodOf[N.toe.slice(-1)]) continue;   // (a small foot: its nails are under a pixel anyway)
      const Bn = ballOf[N.neck], Bt = ballOf[N.toe];
      if (!Bn || !Bt || !N.guide) continue;
      // (up: the TOE'S OWN, from its tip toward its nail guide (rig.js, rolled per toe), made square to the toe)
      const T = Bt.center, rt = Bt.radius, len = Math.hypot(T.x - Bn.center.x, T.y - Bn.center.y, T.z - Bn.center.z);
      const ax = unit3(sub3(T, Bn.center)), u0 = sub3(N.guide, T), ud = dot3(u0, ax);
      const up = unit3({ x: u0.x - ax.x * ud, y: u0.y - ax.y * ud, z: u0.z - ax.z * ud });
      const sd = { x: ax.y * up.z - ax.z * up.y, y: ax.z * up.x - ax.x * up.z, z: ax.x * up.y - ax.y * up.x };
      const be = (N.tip * Math.PI) / 180, cb = Math.cos(be), sb = Math.sin(be), w = (N.width * Math.PI) / 180;
      const round = (ps) => ({ x: up.x * Math.cos(ps) + sd.x * Math.sin(ps), y: up.y * Math.cos(ps) + sd.y * Math.sin(ps), z: up.z * Math.cos(ps) + sd.z * Math.sin(ps) });
      // (the tip ball's point `tip` forward of the top, ps round from it: the free edge's circle; its normal is the ball's)
      const tipN = (ps) => { const q = round(ps); return { x: q.x * cb + ax.x * sb, y: q.y * cb + ax.y * sb, z: q.z * cb + ax.z * sb }; };
      const at3 = (ps) => { const n = tipN(ps); return { x: T.x + n.x * rt, y: T.y + n.y * rt, z: T.z + n.z * rt }; };
      // (the cone's point at t (neck 0, tip 1), ps round from the top: the edges' start)
      const on = (t, ps) => {
        const c = lerp3(Bn.center, T, t), rr = Bn.radius + (rt - Bn.radius) * t, n = round(ps);
        return { p: { x: c.x + n.x * rr, y: c.y + n.y * rr, z: c.z + n.z * rr }, n, r: rr };
      };
      const front = (p) => depthOf(p) > NEAR;
      // GROWTH (texture lines): one for the whole nail, from its full width on screen at the tip ball's center
      const g = N.line && realDepthOf(T) > NEAR ? textureGrowth(N.line.width * realPP(T).scale * fit) : 0;   // (by the real screen's size)
      const wh = N.line ? (N.line.width * g) / 2 : 0;   // (the drawn half width, world units)
      // VISIBLE WITH ITS WIDTH: a line point is kept only where the band's half width (and its round end, the same radius) stays
      // inside the part's outline. On a ball of radius r, a point whose normal makes n . e with the unit view direction e lies
      // r (1 - sqrt(1 - (n . e)^2)) inside the outline: at least wh when n . e >= m = sqrt(1 - (1 - wh / r)^2), i.e.
      // n . (eye - c) >= r + m |eye - c| (c = p - r n; m = 0: just facing). `vis` > 0 there.
      const margin = (rr) => { const q = Math.max(0, 1 - Math.min(1, wh / rr)); return Math.sqrt(1 - q * q); };
      const visAt = (p, n, rr) => { const E = sub3(camPos, { x: p.x - n.x * rr, y: p.y - n.y * rr, z: p.z - n.z * rr }); return dot3(n, E) - rr - margin(rr) * Math.hypot(E.x, E.y, E.z); };
      // the START: `length` back along the toe from the free edge's middle (its axial place r sin(tip)), on the cone
      const ts = Math.max(0, 1 + (rt * sb - N.length) / len);
      // the two EDGES, start -> free edge's end: straight in 3D; along each, the normal and radius blended from the cone's at the
      // start to the ball's at the end; clipped to its visible stretch (sampled, the longest run, its ends bisected)
      for (const ph of [-w, w]) {
        const S0 = on(ts, ph), n1 = tipN(ph), P1 = at3(ph);
        const pt = (s) => { const p = lerp3(S0.p, P1, s), n = unit3(lerp3(S0.n, n1, s)), rr = S0.r + (rt - S0.r) * s; return { p, n, rr }; };
        const vis = (s) => { const q = pt(s); return visAt(q.p, q.n, q.rr); };
        const K = 24, ss = [...Array(K + 1).keys()].map((k) => k / K), vs = ss.map(vis);
        let best = null;
        for (let k = 0; k <= K; k++) if (vs[k] > 0) { let e = k; while (e + 1 <= K && vs[e + 1] > 0) e++; if (!best || e - k > best[1] - best[0]) best = [k, e]; k = e; }
        if (!best) continue;
        const edge = (i, j) => { let lo = ss[i], hi = ss[j]; for (let n = 0; n < 30; n++) { const m = (lo + hi) / 2; if (vis(m) > 0) lo = m; else hi = m; } return lo; };   // (i visible, j not)
        const sa = best[0] > 0 ? edge(best[0], best[0] - 1) : 0, sb2 = best[1] < K ? edge(best[1], best[1] + 1) : 1;
        if (!(sb2 > sa)) continue;
        const pa = pt(sa).p, pb = pt(sb2).p;
        if (!front(pa) || !front(pb)) continue;
        nails.push([projectPoint(pa), projectPoint(pb)]);
        if (g > 0) {   // (EXACT (2026-12-09): a straight 3D line's image is straight and its px per unit (1 / depth) affine along it,
          // so the band's sides are the straight lines between its ends' offsets: two points)
          const q0 = projectPoint(pa), q1 = projectPoint(pb);
          textures.push({ loop: bandLoop([q0, q1], [N.line.width * g * q0.scale, N.line.width * g * q1.scale]), color: N.line.color, on: ims[N.toe], sd: N.toe.slice(-1) });
        }
      }
      // the FREE EDGE: the curve's parameter t stands for the angle psi = -w + 2 w t round the free edge's circle on the tip ball.
      // Its part visible with the band's width is, in closed form, cos(tip) R cos(psi - phi) + sin(tip) (ax . E) >= r + m |E|
      // (E = eye - T, A = up . E, B = side . E, R = hypot(A, B), phi = atan2(B, A)). The curve is drawn over that range only,
      // each cut end moved (the shift spread linearly along the drawn part, so the other end stays put) onto the projected 3D
      // point there, half a width inside the toe's outline, so the band and its round end stop at the toe's edge.
      const E = sub3(camPos, T), A = dot3(up, E), B = dot3(sd, E), RR = Math.hypot(A, B) * cb;
      const need = rt + margin(rt) * Math.hypot(E.x, E.y, E.z) - sb * dot3(ax, E), P1 = at3(-w), Q1 = at3(w), M1 = at3(0);
      if (front(P1) && front(Q1) && front(M1) && RR > 1e-12) {
        const ratio = need / RR, phi = Math.atan2(B, A);
        let lo = -w, hi = w;
        if (ratio >= 1) hi = lo;   // (none of it)
        else if (ratio > -1) { const h = Math.acos(ratio); lo = Math.max(-w, phi - h); hi = Math.min(w, phi + h); }
        if (hi > lo) {
          const P = projectPoint(P1), Q = projectPoint(Q1), M = projectPoint(M1);
          const C = { x: 2 * M.x - (P.x + Q.x) / 2, y: 2 * M.y - (P.y + Q.y) / 2 };   // (the parabola through M at its middle)
          const curve = (t) => { const a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t; return { x: a * P.x + b * C.x + c * Q.x, y: a * P.y + b * C.y + c * Q.y }; };
          const t0 = (lo + w) / (2 * w), t1 = (hi + w) / (2 * w);
          const shift = (ps, t, cut) => { if (!cut) return { x: 0, y: 0 }; const S = at3(ps); if (!front(S)) return { x: 0, y: 0 }; const s = projectPoint(S), c = curve(t); return { x: s.x - c.x, y: s.y - c.y }; };
          const d0 = shift(lo, t0, lo > -w), d1 = shift(hi, t1, hi < w);
          // (EXACT (2026-12-09): the drawn part is the parabola's stretch t0..t1 (its control points by blossoming) plus a shift
          // linear along it, which is a parabola again (the shift's own control point the mean of its ends'): one conic edge, w 1)
          const bl = (u, v) => { const k0 = (1 - u) * (1 - v), k1 = (1 - u) * v + u * (1 - v), k2 = u * v; return { x: k0 * P.x + k1 * C.x + k2 * Q.x, y: k0 * P.y + k1 * C.y + k2 * Q.y }; };
          const A0 = bl(t0, t0), X0 = bl(t0, t1), B0 = bl(t1, t1);
          const A = { x: A0.x + d0.x, y: A0.y + d0.y }, X = { x: X0.x + (d0.x + d1.x) / 2, y: X0.y + (d0.y + d1.y) / 2 }, B = { x: B0.x + d1.x, y: B0.y + d1.y };
          nails.push([A, bezEdge(A, X, B, 1)]);
          if (g > 0) {   // (the TEXTURE LINE: its middle the same parabola, its width at each point from its own 3D point; sides fitted conics)
            const fc = (f) => { const a = (1 - f) * (1 - f), b = 2 * f * (1 - f), c = f * f; return { x: a * A.x + b * X.x + c * B.x, y: a * A.y + b * X.y + c * B.y }; };
            const fw = (f) => { const S = at3(lo + (hi - lo) * f); return front(S) ? N.line.width * g * projectPoint(S).scale : 0; };
            textures.push({ loop: curveBand(fc, fw), color: N.line.color, on: ims[N.toe], sd: N.toe.slice(-1) });   // (on: the outline it lies in, for tools)
          }
        }
      }
    }
    // (shading and depth: shadingNow / depthNow, above)
    // (EACH FOOT its own part: its pieces by the side their tag names, its neighbor that side's shin only)
    const sideOf = (L) => { const m = (L.tag || '').split(/[ |]/).find((n) => /[LR]$/.test(n)); return m ? m.slice(-1) : 'L'; };
    const feet = ['L', 'R'].map((sd) => {
      const names = footNames[sd];
      const fsk = skin.filter((L) => sideOf(L) === sd);
      return { sd, skin: fsk, textures: textures.filter((t) => (t.sd || 'L') === sd), depth: depthNow(names),
        shading: wants('foot' + sd) ? shadingNow(names) : null };   // (shading only for what is emitted)
    });
    const segRecs = segLoops.filter(({ loops }) => loops.length).map(({ S, loops }) => ({ S, loops, shading: shadingNow(S.parts), depth: depthNow(S.parts) }));
    // (KEPT for reuse: only when every ball and ring considered has its own image (no stand-ins at the eye's plane, which are not
    // affine); `turn`: with texture lines, the toes' size on screen (design px) their cut ends move by per radian the view turns)
    // (2026-12-10, the rig's chart: kept on the rig's chart, its own points (mapped to the screen when drawn), and with objects on
    // charts of their own too, while the same are (offKey: they are not in it); keptMap needs the same images)
    if (!debug.on && !job.only) {
      const full = true;
      const vb = skinNames.map((n) => ballOf[n] && ballOf[n].center).filter(Boolean);
      const vc = vb.length ? vb.reduce((a, p) => ({ x: a.x + p.x / vb.length, y: a.y + p.y / vb.length, z: a.z + p.z / vb.length }), { x: 0, y: 0, z: 0 }) : camPos;
      const vx = camPos.x - vc.x, vy = camPos.y - vc.y, vz = camPos.z - vc.z, vl = Math.hypot(vx, vy, vz) || 1;
      let turn = 0;
      if (textures.length) for (const sd of ['L', 'R']) if (!lodOf[sd] && footPx[sd] < Infinity) turn = Math.max(turn, (0.35 * footPx[sd]) / fit);
      const snap = (o) => { const s = {}; for (const k in o) { const e = o[k]; s[k] = { cx: e.center.x, cy: e.center.y, a: e.a, b: e.b, angle: e.angle }; } return s; };
      r.kept = { ok: full, off: job.offKey, ims: snap(ims), rings: snap(ringIms), detail: { ...detailOf }, minimal: { ...minOf }, legDet: { ...legDetOf }, legMin: { ...legMinOf },
        feet: feet.filter((f) => wants('foot' + f.sd)).map((f) => ({ sd: f.sd, skin: f.skin, textures: f.textures.map((t) => ({ loop: t.loop.map((q) => ({ ...q })), color: t.color })), get exempt() { return f.shading ? f.shading.exempt : []; } })),
        shaded: !!(r.shading && light.on && light.dir), view: { c: vc, x: vx / vl, y: vy / vl, z: vz / vl }, turn,
        segs: segRecs.filter(({ S }) => wants(S.name)).map(({ S, loops, shading: sh }) => ({ S, skin: loops, textures: [], get exempt() { return sh ? sh.exempt : []; } })) };
      // (each object built here kept on its own too (per-object reuse): its record and its own and neighbors' images; a reused
      // object keeps its first record. With objects reused the rig's whole set is incomplete: no whole-rig reuse from it)
      const deps = depsOf(r), shadedK = r.kept.shaded, K0 = r.kept, keptO = r.keptObj || (r.keptObj = {});
      const pick = (src, key) => { const o = {}; for (const n of deps.get(key) || []) if (src[n]) o[n] = src[n]; return snap(o); };
      const objK = (key, G, sd, foot) => ({ G, ims: pick(ims, key), rings: pick(ringIms, key), detail: detailOf[sd], minimal: minOf[sd], legDet: legDetOf[sd], legMin: legMinOf[sd],
        shaded: shadedK, view: K0.view, turn: foot ? turn : 0 });
      for (const G of K0.feet) keptO['foot' + G.sd] = objK('foot' + G.sd, G, G.sd, true);
      for (const G of K0.segs) keptO[G.S.name] = objK(G.S.name, G, G.S.name.slice(-1), false);
      if (reusedObj.length) r.kept = null;
    } else r.kept = null;
    // EMITTED: a real job every object not skipped (off screen or on a chart), the first foot's record (or one of its own) carrying
    // the rig's debug lines; a chart job its object only, every point carried to the real screen (`job.map`), with the debug lines
    // of its own pairs
    const segRec = ({ S, loops, shading: sh, depth: dp }) => ({ ...SEG_EMPTY, segment: S.name, color: S.color, depth: dp, skin: loops, shading: sh });
    const footRec = (f) => ({ ...SEG_EMPTY, foot: f.sd, depth: f.depth, skin: f.skin, textures: f.textures, shading: f.shading });
    // (every job is on a chart (the rig's or an object's): its points carried to the real screen by job.map. The shading's exempt
    // hulls mapped on a COPY, lazily: the kept skin (reuse) holds the chart's own)
    const mp = job.map;
    const mapSh = (sh) => {
      if (!sh) return sh;
      const o = Object.defineProperties({}, Object.getOwnPropertyDescriptors(sh)), d = Object.getOwnPropertyDescriptor(sh, 'exempt'), src = d && d.get ? () => d.get.call(sh) : () => sh.exempt;
      let ex = null;
      Object.defineProperty(o, 'exempt', { get: () => ex || (ex = src().map(mp.loop).filter((L) => L.length > 2)), configurable: true, enumerable: true });
      return o;
    };
    const mapSkin = (loops) => loops.map(mp.loop).filter(okLoop);
    const mapTx = (T) => T.map((t) => ({ ...t, loop: mp.loop(t.loop) })).filter((t) => t.loop.length > 2);
    const mapLines = (Ls) => Ls.flatMap((L) => mp.line(L).map((M) => (L.tag ? Object.assign(M, { tag: L.tag }) : M)));
    if (!job.only) {
      const B = debug.on ? borderNames() : null;
      const dbg = { nails: mapLines(nails), J: debug.on ? onScreen(r.joints) : {}, bones: r.bones, lines: debug.on ? boneLines(r.joints, r.bones) : [],
        rings: debug.on ? [...Object.entries(dbgRings).filter(([n]) => !B.has(n)).map(([, e]) => e), ...Object.values(dbgBalls)] : [],
        borderArcs: debug.on ? (r.rings || []).filter((g) => B.has(g.name) && g.u && g.v).flatMap(borderArcs) : [], curves,
        sides: debug.on ? sides.flatMap((q) => mp.line([q[0], q[1]]).map((L) => [L[0], L.at(-1), q[2], q[3], q[4]])) : [],
        webbing: debug.on ? mapLines([...webbing, ...bends]) : [], arcs: debug.on ? arcs.map(mp.ellArc).filter(Boolean) : [],
        runs: debug.on ? mapLines(runs) : [], webs: debug.on ? mapLines(webLines) : [] };
      const fs = feet.filter((f) => !job.skip.has('foot' + f.sd));
      const fRec = (f) => ({ ...footRec(f), skin: mapSkin(f.skin), textures: mapTx(f.textures), shading: mapSh(f.shading) });
      if (fs.length) { skeletons.push({ ...fRec(fs[0]), ...dbg, foot: fs[0].sd }); for (const f of fs.slice(1)) skeletons.push(fRec(f)); }
      else skeletons.push({ ...SEG_EMPTY, ...dbg, depth: feet[0].depth, skin: [] });
      for (const R of segRecs) if (!job.skip.has(R.S.name)) skeletons.push({ ...segRec(R), skin: mapSkin(R.loops), shading: mapSh(R.shading) });
      for (const { K, M } of reusedObj) emitKept(M, K.G.sd ? [K.G] : [], K.G.S ? [K.G] : [], false);   // (the reused objects)
    } else {
      const K = job.only.key, own = (q) => q.split('|').every((n) => job.names.has(n));
      const dbg = debug.on ? {
        sides: sides.filter((q) => job.names.has(q[3]) && job.names.has(q[4])).flatMap((q) => mp.line([q[0], q[1]]).map((L) => [L[0], L.at(-1), q[2], q[3], q[4]])),
        webbing: mapLines(bends.filter((L) => !L.tag || own(L.tag))) } : {};
      if (K.startsWith('foot')) {
        const f = feet.find((q) => 'foot' + q.sd === K);
        if (f) {
          skeletons.push({ ...footRec(f), ...dbg, skin: mapSkin(f.skin), textures: mapTx(f.textures), shading: mapSh(f.shading) });
        }
      } else if (job.only.solid || job.only.curve) skeletons.push({ ...SEG_EMPTY, ...dbg, depth: feet[0].depth, skin: [] });   // (a Debug-only object: its lines alone)
      else {
        const R = segRecs.find((q) => q.S.name === K);
        if (R) skeletons.push({ ...segRec(R), ...dbg, skin: mapSkin(R.loops), shading: mapSh(R.shading) });
      }
    }
    if (lastJob) ringOrder(skeletons.slice(job.grp.from));
  }
  return { t0, t1, fit, view, darkMode, shapes, shadows, stats, frameNo, projectPoint, camPos, forward: basis.forward, skeletons,
    pixelGround, basis, persp: projector.persp, casters, field: terrain && terrain.F, lamps,
    sky: sky.on && !darkMode ? { sunDisc: sky.sunDisc } : null, groundEdit: !!groundEdit };
}

// Canvas 2D drawing of a frame (the reference backend).
export function drawIllusion2D(ctx, canvas, F) {
  const { t0, t1, fit, view, darkMode, shapes, shadows, stats, frameNo } = F;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = darkMode ? '#000000' : '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  applyDesignSpaceTransform(ctx, canvas);
  if (F.sky) drawSky(ctx, view, { projectPoint: F.projectPoint, camPos: F.camPos, forward: F.forward, light, sunDisc: F.sky.sunDisc });
  // No stacking: each shadow leaves out the shadows drawn before it this frame (one even-odd clip each), so the ground under two
  // overlapping shadows is darkened once, to the same shade tone.
  // Reused ground pieces (`M`, `ref`): their reference path, recorded once, drawn / added under M.
  // Every piece's path is recorded once per frame (a kept piece's, once for all) and shared by the underlay and the fill.
  const pathOf = (p) => {
    const r = p.ref || p;
    if (!r.path) { const path = new Path2D(); tracePath(path, r); if (r.keep || p.ref) r.path = path; else return (r.framePath = path); }
    return r.path;
  };
  const framePathOf = (p) => (p.ref || p.keep ? pathOf(p) : p.framePath || pathOf(p));
  const traceInto = (path, p) => { if (p.M) path.addPath(pathOf(p), p.M); else path.addPath(framePathOf(p)); };
  // BATCHES: consecutive GROUND pieces of one color with nothing drawn between them are filled as one path (the same pixels for an
  // opaque color, minus the seam between them). Nonzero: only pieces wound the same way (positive area on screen) go in, else two
  // overlapping pieces would cancel where they overlap.
  const areaSign = (sides) => {
    let a = 0, px = 0, py = 0, fx = 0, fy = 0, first = true;
    const pt = (q) => { if (first) { fx = q.x; fy = q.y; first = false; } else a += px * q.y - q.x * py; px = q.x; py = q.y; };
    for (const sd of sides) { if (sd.kind === 'line') pt(sd.from); else { pt(sideStart(sd)); pt(pointOnEllipse(sd.e, (sd.t0 + sd.t1) / 2)); } }
    a += px * fy - fx * py;
    return a;
  };
  const positive = (p) => {
    const r = p.ref || p;
    if (r.sgn === undefined) r.sgn = areaSign(r.sides) > 0;
    return p.M ? r.sgn === (p.M.a * p.M.d - p.M.b * p.M.c > 0) : r.sgn;
  };
  let batch = null, batchFill = null;
  const flush = () => { if (batch) { if (ctx.fillStyle !== batchFill) ctx.fillStyle = batchFill; ctx.fill(batch); batch = null; stats.fills++; } };
  const batchPiece = (p) => {
    if (batch && batchFill !== p.fill) flush();
    if (!batch) { batch = new Path2D(); batchFill = p.fill; }
    traceInto(batch, p);
  };
  const shadowsDrawn = [];
  const drawShadow = ({ sh, hosts }) => {
    if (typeof Path2D === 'undefined') return;
    const clip = new Path2D();
    for (const s of hosts) for (const p of s.pieces) if (p.fill === litOf(s.o.fill)) traceInto(clip, p);
    ctx.save();
    ctx.clip(clip);
    for (const prev of shadowsDrawn) {
      const out = new Path2D();
      out.rect(-1e6, -1e6, 2e6, 2e6);
      tracePath(out, { sides: prev });
      ctx.clip(out, 'evenodd');
    }
    ctx.beginPath();
    tracePath(ctx, { sides: sh.sides });
    for (const pass of shadeOverlay()) { ctx.globalCompositeOperation = pass.op; ctx.fillStyle = pass.color; ctx.fill(); }
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
    shadowsDrawn.push(sh.sides);
    stats.shadows++;
  };
  // GROUND UNDERLAY (no seams): two ground shapes that meet on an edge each antialias it, so a little of what is behind both shows
  // through (a thin line). Before anything else, every ground piece drawn this frame (patches, quads) is filled once more, all of
  // one tone in ONE path (lit, then shade): the union of the ground in its own tones, with no inner edges. A seam's antialiasing
  // then blends over the ground's own tone, not the sky, whatever the draw order, level of detail or cut (lit / shade, near): no
  // neighbor bookkeeping, nothing stroked.
  if (typeof Path2D !== 'undefined') {
    const under = new Map();
    for (const s of shapes) if ((s.o.kind === 'patch' || s.o.kind === 'quad') && s.pieces) for (const p of s.pieces) {
      if (p.spike) continue;
      let path = under.get(p.fill);
      if (!path) under.set(p.fill, (path = new Path2D()));
      traceInto(path, p);
    }
    for (const [fill, path] of under) { ctx.fillStyle = fill; ctx.fill(path); stats.seams++; }
  }
  for (let si = 0; si < shapes.length; si++) {
    const s = shapes[si];
    const o = s.o;
    o.drawnFrame = frameNo;
    if (!s.pieces.length) continue;
    const ground = o.kind === 'patch' || o.kind === 'quad';
    for (const p of s.pieces) {
      if ((p.M || (ground && !p.crescents && !strokes.on && typeof Path2D !== 'undefined')) && positive(p)) batchPiece(p);
      else if (p.M) {   // a reused piece wound the other way: alone, under its map
        flush(); ctx.save(); ctx.transform(p.M.a, p.M.b, p.M.c, p.M.d, p.M.e, p.M.f);
        if (ctx.fillStyle !== p.fill) ctx.fillStyle = p.fill;
        ctx.fill(pathOf(p)); ctx.restore(); stats.fills++;
      } else if (p.alpha !== undefined && p.alpha < 1) {   // a fading piece (grass): translucent
        flush(); ctx.globalAlpha = p.alpha; drawShape(ctx, p, { stroke: strokes.on }); ctx.globalAlpha = 1; stats.fills++;
      } else { flush(); drawShape(ctx, p, { stroke: strokes.on }); stats.fills++; }
    }
    stats.drawn++;
    for (const sh of shadows) if (sh.last === si) { flush(); drawShadow(sh); }
  }
  flush();
  const t2 = performance.now();
  stats.buildMs = t1 - t0; stats.drawMs = t2 - t1;
  stats.frame = frameNo;

  drawOverlay(ctx, F);
  ctx.restore();
  return stats;
}

// The model scene's SKIN: the union of its loops filled in one tone, its texture lines, then the shading's fades. With shading
// (rig.js SHADING) the tone is the shade tone mixed toward the lit one by `level` (textures alike); the DARK FADE is the inner
// shadow of the outline (plus the exempt hulls) moved toward the light, blurred, in the shade tone, clipped to the outline; the
// LIGHT FADE the same moved away from the light, in the lit tone.
const mixHex = (a, b, t) => {
  const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16), ch = (s) => Math.round(((A >> s) & 255) * (1 - t) + ((B >> s) & 255) * t);
  return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
};
const loopsPath = (loops) => { const P = new Path2D(); for (const L of loops) if (L.length) tracePathArcs(P, L, true); return P; };   // (arcs exact: ctx.ellipse)
// FADES (2026-12-02; about 15-22 ms a frame in Chrome at first: the skin is a complex path, about 70 overlapping loops, and every
// fill or CLIP of it costs; a clip the most). Now:
// - the skin, its texture lines and the fades are drawn on a LAYER over the outline's box (device px), then copied to the frame
//   once: the fades go on with 'source-atop' (only where the layer has skin), so no clip;
// - the MASK (the layer's skin scaled down, no path fill, plus the exempt hulls), once per scale, at a scale where the fade's blur is
//   FADE_SIGMA_PX (at most FADE_MAX_SCALE of full size); each fade is then image work only: its color, erased by the mask moved
//   and blurred in the same step (leaving the blurred inner shadow), drawn scaled up (bilinear);
// - without fades (Light off, or no DOM): the skin is filled straight on the frame.
const FADE_SIGMA_PX = 3, FADE_MAX_SCALE = 0.5, FADE_MIN_PX = 2, FADE_FULL_PX = 3;
// (a border ring's straight continuation added to the fades' outline, body heights: past the fade's offset and blur at any size)
const RING_EXT = 0.06;
// (a ball's or ring's own image while its nearest point is this far in front of the eye (world units: about 1 mm on the 300-unit
// figure), wherever it is on screen or off it; only closer, reaching the eye's plane, does it get a stand-in there)
const EYE_LIM = 0.2;
// TEMPORARY (the border fade): its thickness (body heights, real size), its color, and its band's half width (x its sigma)
// The region within w of a polyline P on screen as closed loops (its contour by marching squares, cells about w / 6, bisected
// along cell edges), each wound with the region on its left, the outermost (largest) first. (The green border bands, 2026-12-06.)
// With `others` ({ P, off }: polylines): only the points where the distance to P is under the distance to each Q plus its off (cut
// along that bisector; those stretches not snapped).
export function distanceLoops(P, w, others = []) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of P) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  if (!(w > 0) || !isFinite(x0)) return [];
  const h = w / 2, pad = w + 2 * h;   // (cells w / 2 (w / 3 until 2026-12-06): the band is blurred by about 0.4 w, and every loop is snapped onto the exact distance below)
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const nx = Math.min(64, Math.ceil((x1 - x0) / h)), ny = Math.min(64, Math.ceil((y1 - y0) / h)), hx = (x1 - x0) / nx, hy = (y1 - y0) / ny;
  // (the grid's distances per segment, only at the nodes within w + 2 cells of it: the rest stay outside)
  const V = new Float64Array((nx + 1) * (ny + 1)).fill(Infinity), reach = w + 2 * Math.max(hx, hy);
  for (let s = 0; s + 1 < Math.max(2, P.length); s++) {
    const a = P[s], b = P[Math.min(s + 1, P.length - 1)], dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
    const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach - x0) / hx)), i1 = Math.min(nx, Math.ceil((Math.max(a.x, b.x) + reach - x0) / hx));
    const j0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - reach - y0) / hy)), j1 = Math.min(ny, Math.ceil((Math.max(a.y, b.y) + reach - y0) / hy));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = x0 + i * hx, y = y0 + j * hy;
      let t = L > 0 ? ((x - a.x) * dx + (y - a.y) * dy) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = a.x + dx * t - x, ey = a.y + dy * t - y, e = ex * ex + ey * ey, k = j * (nx + 1) + i;
      if (e < V[k]) V[k] = e;
    }
  }
  const dist = (Q, x, y) => {
    let e = Infinity;
    for (let s = 0; s + 1 < Math.max(2, Q.length); s++) {
      const a = Q[s], b = Q[Math.min(s + 1, Q.length - 1)], dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
      let t = L > 0 ? ((x - a.x) * dx + (y - a.y) * dy) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      e = Math.min(e, (a.x + dx * t - x) ** 2 + (a.y + dy * t - y) ** 2);
    }
    return Math.sqrt(e);
  };
  for (let k = 0; k < V.length; k++) {
    const d = Math.sqrt(V[k]);
    V[k] = d - w;
    if (V[k] < 0) for (const Q of others) { const x = x0 + (k % (nx + 1)) * hx, y = y0 + Math.floor(k / (nx + 1)) * hy; V[k] = Math.max(V[k], d - dist(Q.P, x, y) - Q.off); }
  }
  const at = (i, j) => V[j * (nx + 1) + i];
  // (a crossing on a cell edge, keyed by the edge: horizontal edges 0.., vertical ones after them)
  const H = (i, j) => j * nx + i, Vk = (i, j) => (ny + 1) * nx + j * (nx + 1) + i;
  const pt = new Map();
  const cross = (key, xa, ya, xb, yb, fa, fb) => {
    if (!pt.has(key)) { const m = fa / (fa - fb); pt.set(key, { x: xa + (xb - xa) * m, y: ya + (yb - ya) * m }); }   // (linear: a distance is nearly linear across a cell)
    return key;
  };
  const next = new Map();   // (directed segments: start edge -> end edge, inside on the left)
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const X0 = x0 + i * hx, Y0 = y0 + j * hy, X1 = X0 + hx, Y1 = Y0 + hy;
    const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);   // (corners in order round the cell)
    const ins = [a < 0, b < 0, c < 0, d < 0];
    if (ins[0] === ins[1] && ins[1] === ins[2] && ins[2] === ins[3]) continue;
    // (the cell's edges in order: 0 a-b, 1 b-c, 2 c-d, 3 d-a; crossings where the ends differ)
    const E = [], val = [a, b, c, d], C = [[X0, Y0], [X1, Y0], [X1, Y1], [X0, Y1]], keys = [H(i, j), Vk(i + 1, j), H(i, j + 1), Vk(i, j)];
    for (let e = 0; e < 4; e++) { const k = (e + 1) % 4; if (ins[e] !== ins[k]) E.push({ e, enter: !ins[e], key: cross(keys[e], C[e][0], C[e][1], C[k][0], C[k][1], val[e], val[k]) }); }
    // (going round the cell, an edge where the inside starts pairs with the next where it ends, or the previous: by the center
    // when there are four)
    const pairs = [];
    if (E.length === 2) pairs.push(E[0].enter ? [E[1], E[0]] : [E[0], E[1]]);
    else if (E.length === 4) {
      const cen = a + b + c + d < 0;
      for (let q = 0; q < 4; q++) { const A = E[q], B = E[(q + 1) % 4]; if (cen ? (!A.enter && B.enter) : (A.enter && !B.enter)) pairs.push(cen ? [B, A] : [A, B]); }
      if (pairs.length !== 2) { pairs.length = 0; for (let q = 0; q < 4; q += 2) pairs.push(E[q].enter ? [E[q + 1], E[q]] : [E[q], E[q + 1]]); }
    }
    for (const [p, q] of pairs) {
      // (orient: the inside on the left of p -> q. From the CORNERS, not a sample beside the segment (2026-12-06: where the contour
      // passed through a grid node its crossings coincided, the sample fell on the wrong side, two segments started on one edge and
      // the band broke into pieces, flickering with the camera): the line through the two edges' MIDDLES (distinct whatever the
      // crossings) has the corners passed going round from p's edge to q's on one side, inside or not as they are)
      const mid = (e) => { const k = (e + 1) % 4; return [(C[e][0] + C[k][0]) / 2, (C[e][1] + C[k][1]) / 2]; };
      const [ax, ay] = mid(p.e), [bx, by] = mid(q.e);
      let sx = 0, sy = 0, n = 0;
      for (let e = (p.e + 1) % 4; ; e = (e + 1) % 4) { sx += C[e][0]; sy += C[e][1]; n++; if (e === q.e) break; }
      const side = (bx - ax) * (sy / n - ay) - (by - ay) * (sx / n - ax) > 0;
      if (side === ins[(p.e + 1) % 4]) next.set(p.key, q.key); else next.set(q.key, p.key);
    }
  }
  // (NOT POLYGONAL (2026-12-06, the user): the cells' chords only find the loops; each is then sampled every STEP and every
  // sample moved onto the exact distance w from the polyline (along its line to the nearest point), so the outline is the true
  // smooth curve: arcs round the ends and the parallels of the arc, within a fraction of a px)
  const STEP = Math.max(1, w / 10);   // (w / 24 up to 4 px until 2026-12-06: the blur, about 0.4 w, hides far coarser steps)
  const snap = (x, y) => {
    let d2 = Infinity, nx2 = x, ny2 = y;
    for (let i = 0; i + 1 < P.length; i++) {
      const a = P[i], b = P[i + 1], dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
      let t = L > 0 ? ((x - a.x) * dx + (y - a.y) * dy) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = a.x + dx * t, qy = a.y + dy * t, e = (qx - x) ** 2 + (qy - y) ** 2;
      if (e < d2) { d2 = e; nx2 = qx; ny2 = qy; }
    }
    const d = Math.sqrt(d2);
    if (!(d > 1e-9)) return { x, y };
    const q = { x: nx2 + ((x - nx2) * w) / d, y: ny2 + ((y - ny2) * w) / d };
    for (const Q of others) if (w - dist(Q.P, q.x, q.y) - Q.off > 0) return { x, y };   // (on the bisector: kept as found)
    return q;
  };
  const loops = [], used = new Set();
  for (const k0 of next.keys()) {
    if (used.has(k0)) continue;
    const C0 = []; let k = k0;
    while (k !== undefined && !used.has(k)) { used.add(k); C0.push(pt.get(k)); k = next.get(k); }
    if (C0.length < 3) continue;
    const L = [];
    for (let i = 0; i < C0.length; i++) {
      const p = C0[i], q = C0[(i + 1) % C0.length], n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / STEP));
      for (let m = 0; m < n; m++) L.push(snap(p.x + ((q.x - p.x) * m) / n, p.y + ((q.y - p.y) * m) / n));
    }
    loops.push(L);
  }
  const area = (L) => { let s = 0; for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; s += p.x * q.y - q.x * p.y; } return Math.abs(s); };
  return loops.filter((L) => area(L) > 1).sort((A, B) => area(B) - area(A));   // (twice the area: slivers of none dropped)
}
const RUN_SAME = Math.cos(Math.PI / 3), FLEX_RAMP = 0.3, FLEX_TURN = (80 * Math.PI) / 180;   // (the knee's curved side: flexBendOf; its ends' turn not cut by the line's length, up to FLEX_TURN)   // (a knee ring's run to the patch is on a side within 60 degrees of its normal angle)
const BORDER_FADE = 0.012, BORDER_COLOR = '#39ff14', BORDER_BAND = 2.5, BORDER_SIGMA = 0.71, CLIP_VIEWS = 3;
// THE BORDER BANDS PER PIXEL (2026-12-09, the user): each band's blurred mask (marching squares contour, drawn into the atlas, two
// blur passes) replaced on the GPU by its closed form per fragment: d the distance to the exact front arc (an ellipse arc; past its
// ends the distance to them: round ends), the band 2 w wide blurred by sigma across it, Phi((w - d) / sigma) - Phi((-w - d) / sigma),
// times Phi((d' - d) / (2 sigma)) (d' the distance to the part's other border arc: the cut along their bisector, blurred). Exact for a
// straight band, within a few percent where the arc bends tightly. `pixel` false: the masks, as before (for comparison)
export const borderBands = { pixel: true, color: null };   // (color: every band in it, for tools)
// (a SEGMENT's record (rig.js SEGMENTS) carries no Debug lines, nails or textures of its own)
const SEG_EMPTY = { nails: [], textures: [], J: {}, bones: [], lines: [], rings: [], curves: [], sides: [], webbing: [], arcs: [], runs: [], webs: [] };
let fadeMask = null, fadeLayer = null, skinLayer = null;
// What a skin draws, shared by every backend (k: device px per design px): its fill color, its texture bands (loops, colors), the
// outline its fades are measured against (the skin plus `exempt`), and its FADES { sigma, dx, dy (device px), color, alpha }.
export function skinParts(sk, k, gpu = false) {
  const S = sk.shading, tone = (c) => (S ? mixHex(shadeOf(c), litOf(c), S.level) : c), base = sk.color || SKIN;   // (a segment may wear its own color)
  const textures = [];
  // (gpu with a REUSED skin (`sk.reuse`): the colors only, in the kept bands' order; plan.js maps their cached triangles)
  if (gpu && sk.reuse) { for (const t of sk.reuse.K.textures) if (t.loop.length > 2) textures.push({ color: tone(t.color) }); }
  else for (const { loop, color } of sk.textures || []) if (loop && loop.length > 2) textures.push({ loop, color: tone(color) });
  // (a fade under FADE_MIN_PX shows nothing but costs its whole pass: skipped, and faded in by opacity up to FADE_FULL_PX so it
  // does not pop)
  const one = (F, th, sg) => {
    const t = th * k, sigma = t / 2;   // (thickness, device px)
    const u = Math.max(0, Math.min(1, (t - FADE_MIN_PX) / (FADE_FULL_PX - FADE_MIN_PX)));
    return { on: u > 0, alpha: u * u * (3 - 2 * u), sigma, dx: F.dir.x * F.sin * t * sg, dy: F.dir.y * F.sin * t * sg };
  };
  const fades = !S || !(k > 0) ? [] : [['dark', 1, shadeOf(base)], ['light', -1, litOf(base)]].map(([key, sg, color]) => {
    return { ...one(S, S[key], sg), color, key };
  }).filter((f) => f.on);
  // (the BORDER BANDS, each with its own mask (no skin in it: `mask`) or per pixel. LAST (2026-12-10, the user), over the part's own
  // dark / light fades: on the GPU a band is the weighted mean of the parts it joins AS RENDERED there, each part's tone with its own
  // fades (plan.js band recipes), so a fade crossing the border blends into the neighbor's instead of stopping at the ring. (For a
  // day the bands came FIRST, under the fades, which then ran on over the border's flat mean tone; before that, last with a flat
  // tone, they erased the fades near every ring.) (The plan keeps one skin's entries in this order: one per group.))
  const bands = [];
  if (S && k > 0) for (const B of S.borders || []) {
    const f = { ...one({ dir: { x: 0, y: 0 }, sin: 0 }, B.th, 1), color: borderBands.color || B.color || BORDER_COLOR };
    if (!f.on || !(f.alpha > 0)) continue;
    if (B.band && gpu && borderBands.pixel) { f.band = B.band; bands.push(f); continue; }   // (computed per pixel on the GPU: no mask)
    f.mask = B.mask;
    if (f.mask.length > 1) bands.push(f);
  }
  fades.push(...bands);
  return { color: tone(base), textures, exempt: S && fades.length && !(gpu && sk.reuse) ? S.exempt : [], fades };   // (exempt: read only with fades: built lazily)
}
const scratchCanvas = (c, w, h) => { if (!c) c = document.createElement('canvas'); if (c.width < w || c.height < h) { c.width = Math.max(c.width, w); c.height = Math.max(c.height, h); } return c; };
function drawSkin(ctx, sk) {
  const S = sk.shading;
  const skinPath = loopsPath(sk.skin);
  const T = S && ctx.canvas && typeof document !== 'undefined' && ctx.getTransform ? ctx.getTransform() : null;
  const k = T ? Math.hypot(T.a, T.b) : 0;
  const parts = skinParts(sk, k), fades = parts.fades;
  const paintSkin = (c) => {   // (the fill and its texture lines, on c in design space)
    c.fillStyle = parts.color;
    c.fill(skinPath);
    for (const { loop, color } of parts.textures) { c.fillStyle = color; c.fill(loopsPath([loop])); }
  };
  if (!fades.length) { paintSkin(ctx); return; }
  // the box, device px (padded by the blur's reach and the shift)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const L of sk.skin) {   // (its arcs' bulge included: pathBox)
    const b = pathBox(L);
    for (const [qx, qy] of [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]]) { const X = T.a * qx + T.c * qy + T.e, Y = T.b * qx + T.d * qy + T.f; x0 = Math.min(x0, X); y0 = Math.min(y0, Y); x1 = Math.max(x1, X); y1 = Math.max(y1, Y); }
  }
  const pad = Math.ceil(Math.max(...fades.map((f) => 3 * f.sigma + Math.abs(f.dx) + Math.abs(f.dy))) + 2);
  const bx = Math.floor(Math.max(0, x0 - pad)), by = Math.floor(Math.max(0, y0 - pad));
  const bw = Math.ceil(Math.min(ctx.canvas.width, x1 + pad)) - bx, bh = Math.ceil(Math.min(ctx.canvas.height, y1 + pad)) - by;
  if (bw <= 0 || bh <= 0) { paintSkin(ctx); return; }
  skinLayer = scratchCanvas(skinLayer, bw, bh);
  const L = skinLayer.getContext('2d');
  L.setTransform(1, 0, 0, 1, 0, 0); L.globalCompositeOperation = 'source-over'; L.clearRect(0, 0, bw + 1, bh + 1);
  L.setTransform(T.a, T.b, T.c, T.d, T.e - bx, T.f - by);
  paintSkin(L);
  L.setTransform(1, 0, 0, 1, 0, 0);
  L.globalCompositeOperation = 'source-atop';   // (the fades only where the layer has skin: no clip)
  L.imageSmoothingEnabled = true;
  let maskScale = -1, exemptPath = null;
  for (const { sigma, dx, dy, color, alpha, mask } of fades) {
    const sc = Math.min(FADE_MAX_SCALE, FADE_SIGMA_PX / sigma), sw = Math.max(1, Math.ceil(bw * sc)), sh = Math.max(1, Math.ceil(bh * sc));
    fadeMask = scratchCanvas(fadeMask, sw, sh); fadeLayer = scratchCanvas(fadeLayer, sw, sh);
    const m = fadeMask.getContext('2d'), f = fadeLayer.getContext('2d');
    if (mask) {   // (a fade with its own mask (the border fades): only that, no skin)
      m.setTransform(1, 0, 0, 1, 0, 0); m.clearRect(0, 0, sw + 1, sh + 1);
      m.setTransform(T.a * sc, T.b * sc, T.c * sc, T.d * sc, (T.e - bx) * sc, (T.f - by) * sc);
      m.fillStyle = '#000'; m.fill(loopsPath(mask));
      maskScale = -1;
    } else if (sc !== maskScale) {   // (the mask: the layer's skin, scaled down (its alpha: 'source-atop' keeps it), and the exempt hulls)
      m.setTransform(1, 0, 0, 1, 0, 0); m.clearRect(0, 0, sw + 1, sh + 1);
      m.imageSmoothingEnabled = true;
      m.drawImage(skinLayer, 0, 0, bw, bh, 0, 0, sw, sh);
      if (S.exempt.length) {
        m.setTransform(T.a * sc, T.b * sc, T.c * sc, T.d * sc, (T.e - bx) * sc, (T.f - by) * sc);
        m.fillStyle = '#000'; m.fill(exemptPath || (exemptPath = loopsPath(S.exempt)));
      }
      maskScale = sc;
    }
    // (the color minus the BLURRED mask, moved: erasing with a blurred mask leaves the blurred inner shadow in one step)
    const render = (g, sg, ddx, ddy) => {
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.globalAlpha = 1;
      g.clearRect(0, 0, sw + 1, sh + 1);
      g.fillStyle = color; g.fillRect(0, 0, sw, sh);
      g.globalCompositeOperation = 'destination-out';
      g.filter = `blur(${(sg * sc).toFixed(2)}px)`;
      g.drawImage(fadeMask, 0, 0, sw, sh, ddx * sc, ddy * sc, sw, sh);
      g.filter = 'none'; g.globalCompositeOperation = 'source-over';
    };
    render(f, sigma, dx, dy);
    L.globalAlpha = alpha;
    L.drawImage(fadeLayer, 0, 0, sw, sh, 0, 0, bw, bh);
    L.globalAlpha = 1;
  }
  L.globalCompositeOperation = 'source-over';
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(skinLayer, 0, 0, bw, bh, bx, by, bw, bh);
  ctx.restore();
}

const OV_STEP = 1.5;   // (canvas px: the Debug lines' least step)
const PART_DASH = { foot: '#ffd400', shin: '#00d8ff', knee: '#ff2fd0', thigh: '#ff7a00' };   // (Debug: each part's dashed outline)
// The outline of the union of some loops (filled nonzero, all turned alike): the runs of each loop's segments whose middles lie in
// no other loop (winding number), as polylines. Debug only (all pairs of loops).
function unionOutline(loops) {
  loops = loops.map((L) => flattenPath(L, 0.05));   // (arc paths: their points within 0.05 design px; Debug dashes only)
  const wind = (L, x, y) => {
    let w = 0;
    for (let i = 0, n = L.length; i < n; i++) {
      const a = L[i], b = L[(i + 1) % n];
      if (a.y <= y) { if (b.y > y && (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y) > 0) w++; }
      else if (b.y <= y && (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y) < 0) w--;
    }
    return w;
  };
  const box = loops.map((L) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of L) { if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y; } return [x0, y0, x1, y1]; });
  const out = [];
  loops.forEach((L, k) => {
    const n = L.length;
    if (n < 2) return;
    let cur = null;
    for (let i = 0; i < n; i++) {
      const a = L[i], b = L[(i + 1) % n], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      let inside = false;
      for (let m = 0; m < loops.length && !inside; m++) {
        if (m === k) continue;
        const B = box[m];
        if (mx < B[0] || mx > B[2] || my < B[1] || my > B[3]) continue;
        if (wind(loops[m], mx, my) !== 0) inside = true;
      }
      if (inside) { cur = null; continue; }
      if (!cur) { cur = [a]; out.push(cur); }
      cur.push(b);
    }
  });
  return out;
}

// What is drawn over a frame in Canvas 2D whatever the backend (ctx in design space): the ground edit's aim, the Debug view.
function drawOverlay(ctx, F) {
  const { fit, view, darkMode, shapes } = F;
  // (DEBUG LINES THINNED (2026-12-06): a polyline's points closer than OV_STEP canvas px to the last kept one are skipped (its last
  // point always kept), and a run wholly off the view is not added: the overlay's strokes cost by their points)
  let nSub = 0;   // (subpaths added since the last stroke: an empty stroke is skipped, each canvas call has its cost)
  const strokeIf = () => { if (nSub) ctx.stroke(); nSub = 0; };
  const st2 = (OV_STEP / fit) ** 2, mx = 40 / fit, vx0 = view.x0 - mx, vx1 = view.x1 + mx, vy0 = view.y0 - mx, vy1 = view.y1 + mx;
  const poly = (pts) => {
    if (!pts || pts.length < 2) return;
    const { x0, y0, x1, y1 } = pathBox(pts);
    if (x1 < vx0 || x0 > vx1 || y1 < vy0 || y0 > vy1) return;
    let p = pts[0];
    ctx.moveTo(p.x, p.y); nSub++;
    // (an ARC point (2026-12-09): its exact arc, ctx.ellipse; never thinned)
    for (let i = 1; i < pts.length; i++) { const q = pts[i]; if (q.arc) { ctx.ellipse(...canvasArc(q.arc)); p = q; continue; } if (q.bez) { traceBez(ctx, pts[i - 1], q.bez, q); p = q; continue; } if (i < pts.length - 1 && !(pts[i + 1] && (pts[i + 1].arc || pts[i + 1].bez)) && (q.x - p.x) ** 2 + (q.y - p.y) ** 2 < st2) continue; ctx.lineTo(q.x, q.y); p = q; }
  };
  const onView = (e) => { if (!e || !e.center) return false; const r = Math.max(e.a, e.b); return !(e.center.x + r < vx0 || e.center.x - r > vx1 || e.center.y + r < vy0 || e.center.y - r > vy1); };
  if (F.skeletons && F.skeletons.length) {   // the figures' skeletons (temporary): red bones, joints as dots, over everything
    if (skinFill.on && !F.skinDrawn) for (const sk of F.skeletons.filter((q) => q.skin && q.skin.length).sort((a, b) => b.depth - a.depth)) drawSkin(ctx, sk);   // (farthest first: the leg's segments)   // (unless the GPU backend drew them: F.skinDrawn)   // (under every line; the Fill button)
    ctx.strokeStyle = ctx.fillStyle = '#ff0000'; ctx.lineWidth = 1.5 / fit; ctx.lineCap = 'round';
    if (debug.on) {   // (the red skeleton: with Debug only, 2026-12-02; ONE stroke and ONE fill for all of it (2026-12-06: a fill per
      // joint dot, about 60 canvas calls, each with its fixed cost))
      ctx.beginPath();
      for (const { lines } of F.skeletons) for (const [p, q] of lines) { ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); }
      ctx.stroke();
      ctx.beginPath();
      for (const { J } of F.skeletons) for (const k in J) if (J[k]) { ctx.moveTo(J[k].x + 2.5 / fit, J[k].y); ctx.arc(J[k].x, J[k].y, 2.5 / fit, 0, Math.PI * 2); }
      ctx.fill();
    }
  }
  if (debug.on && F.skeletons && F.skeletons.length) {   // (the rigs' construction lines: with Debug only; the red skeleton always)
    ctx.lineWidth = 1.5 / fit; ctx.lineCap = 'round';
    ctx.strokeStyle = '#a020f0';   // (the rigs' RINGS: purple, part borders)
    ctx.beginPath();
    for (const { rings } of F.skeletons) if (rings) for (const e of rings) {
      if (!onView(e)) continue;
      ctx.moveTo(e.center.x + e.a * Math.cos(e.angle), e.center.y + e.a * Math.sin(e.angle)); nSub++;
      ctx.ellipse(e.center.x, e.center.y, e.a, Math.max(e.b, 1e-6), e.angle, 0, Math.PI * 2);
    }
    for (const { curves } of F.skeletons) if (curves) for (const pts of curves) poly(pts);
    // (the BORDER rings: solid on the arc facing the eye (in the same stroke), dashed on the arc facing away)
    for (const { borderArcs } of F.skeletons) if (borderArcs) for (const A of borderArcs) if (!A.dashed) poly(A.pts);
    strokeIf();
    ctx.setLineDash([6 / fit, 5 / fit]);
    ctx.beginPath();
    for (const { borderArcs } of F.skeletons) if (borderArcs) for (const A of borderArcs) if (A.dashed) poly(A.pts);
    strokeIf();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#1e6fff';   // (the solids' SIDES: blue)
    ctx.beginPath();
    for (const { sides } of F.skeletons) if (sides) for (const [p, q] of sides) poly([p, q]);
    for (const { webbing } of F.skeletons) if (webbing) for (const pts of webbing) poly(pts);
    strokeIf();
    ctx.strokeStyle = '#39ff14';   // (the NAILS: green, solid)
    ctx.beginPath();
    for (const { nails } of F.skeletons) if (nails) for (const pts of nails) poly(pts);
    strokeIf();
    ctx.strokeStyle = '#39ff14';   // (the OUTLINES: bright green, dashed, a little thicker: the lines to render with)
    ctx.lineWidth = 2.5 / fit;
    ctx.setLineDash([6 / fit, 4 / fit]);
    ctx.beginPath();
    for (const { runs } of F.skeletons) if (runs) for (const [p, q] of runs) poly([p, q]);
    for (const { webs } of F.skeletons) if (webs) for (const pts of webs) poly(pts);
    for (const { arcs } of F.skeletons) if (arcs) for (const { e, a0, a1 } of arcs) {
      const ca = Math.cos(e.angle), sa = Math.sin(e.angle), x = e.a * Math.cos(a0), y = e.b * Math.sin(a0);
      ctx.moveTo(e.center.x + x * ca - y * sa, e.center.y + x * sa + y * ca); nSub++;
      ctx.ellipse(e.center.x, e.center.y, e.a, Math.max(e.b, 1e-6), e.angle, a0, a1);
    }
    strokeIf();
    // (LAST, over every other line (the user: hidden under them). Each PART's outline, dashed in its own color (2026-12-06, the user: to tell which fill is which part's): the outline of the
    // union of its fill pieces, i.e. each piece's segments lying in none of its other pieces (nonzero, as the fill); debug only)
    ctx.lineWidth = 2 / fit;
    ctx.setLineDash([7 / fit, 5 / fit]);
    for (const kind in PART_DASH) {   // (one stroke per color: both sides' parts together)
      ctx.strokeStyle = PART_DASH[kind];
      ctx.beginPath();
      for (const sk of F.skeletons) if (sk.skin && sk.skin.length && (sk.foot ? 'foot' : (sk.segment || '').replace(/[LR]$/, '')) === kind) for (const seg of unionOutline(sk.skin)) poly(seg);
      strokeIf();
    }
    ctx.setLineDash([]);
    ctx.lineWidth = 1.5 / fit;
    ctx.strokeStyle = ctx.fillStyle = '#ff0000';
  }
  if (F.groundEdit) {   // the grid's aim (main.js: E digs, R places at the screen's center)
    const cx = (view.x0 + view.x1) / 2, cy = (view.y0 + view.y1) / 2, r = 7;
    ctx.lineCap = 'round';
    for (const [w, c] of [[3.5 / fit, 'rgba(0, 0, 0, 0.45)'], [1.5 / fit, 'rgba(255, 255, 255, 0.9)']]) {
      ctx.beginPath(); ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy); ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
      ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke();
    }
  }
  if (debug.on) {   // a sheet's edges (1 canvas px, on top); other objects' node centers
    ctx.strokeStyle = ctx.fillStyle = darkMode ? '#ffffff' : '#000000';
    ctx.lineWidth = 1 / fit; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const s of shapes) if (s.o.kind) for (const p of s.pieces) if (!p.spike) tracePath(ctx, p);   // (not the grass edge's spikes)
    ctx.stroke();
    for (const s of shapes) if (!s.o.kind) for (const q of s.proj) { ctx.beginPath(); ctx.arc(q.x, q.y, 2, 0, Math.PI * 2); ctx.fill(); }
    // the BLOCK GRID (grid.js cubes, the player's scale) on the ground around the eye: the terrain's patches are no guide (flat ground
    // is drawn with triangles many cubes wide)
    const G = walkGround();
    if (G) {
      const c = G.cube, R = 10, e = F.camPos, i0 = Math.floor(e.x / c) - R, k0 = Math.floor(e.z / c) - R, step = c / 4;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)'; ctx.lineWidth = 1 / fit;
      ctx.beginPath();
      const run = (x0, z0, dx, dz) => {   // a grid line on the ground, broken where it passes behind the eye
        let pen = false;
        for (let t = 0; t <= 2 * R * c + 1e-9; t += step) {
          const x = x0 + dx * t, z = z0 + dz * t, q = F.projectPoint({ x, y: G.height(x, z), z });
          if (!(q.scale > 0) || q.scale > 50) { pen = false; continue; }
          if (pen) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y);
          pen = true;
        }
      };
      for (let i = i0; i <= i0 + 2 * R; i++) run(i * c, k0 * c, 0, 1);
      for (let k = k0; k <= k0 + 2 * R; k++) run(i0 * c, k * c, 1, 0);
      ctx.stroke();
    }
  }
}

// The overlay alone on a transparent 2D canvas stacked over a GPU backend's canvas.
export function drawIllusionOverlay(ctx, canvas, F) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!F.groundEdit && !debug.on && !(F.skeletons && F.skeletons.length)) return;
  ctx.save();
  applyDesignSpaceTransform(ctx, canvas);
  drawOverlay(ctx, F);
  ctx.restore();
}
