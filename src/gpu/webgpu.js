// WebGPU backend of the illusion renderer: the same plan (plan.js) and passes as webgl2.js, in one render pass per frame.
// Differences from WebGL2: 4x MSAA (the count WebGPU guarantees), and EXACT per-sample curve coverage: a curve triangle's fragment
// evaluates u^2 + v^2 <= 1 at each of the 4 standard sample positions (its (u, v) are affine on screen, so extrapolating them by
// their screen derivatives is exact) and writes the result as the sample mask, instead of WebGL2's alpha-to-coverage.
// Stencil masks are pipeline state in WebGPU, so every stencil operation of the passes is its own pipeline.
// PER-PIXEL GROUND SHADE (F.pixelGround): as webgl2.js (its COVER_FS has the description): the ground pieces' data and the shade
// field as textures (textureLoad), the camera, field, movers and lamps in a second uniform block. Only the cover passes that write
// color run it (fsCover); the stencil-only ones use fsPlain.
import { createFramePlanner, rgbOf, ATLAS, FADE_STRIDE, BAND_STRIDE, RECIPE_W } from './plan.js';
import { skyParams } from '../illusion/sky.js';
import { light, shadeOverlay } from '../illusion/light.js';
import { DESIGN_WIDTH, DESIGN_HEIGHT } from '../config.js';

const SAMPLES = 4;
const SHADER = /* wgsl */ `
// a ground fragment returns early unless it is ground: gid is flat per triangle, so a 2 x 2 quad never diverges (derivatives stay
// defined), which the static uniformity analysis can't see
diagnostic(off, derivative_uniformity);
struct U { xf: vec4f, size: vec2f, _p: vec2f, zen: vec4f, mid: vec4f, hor: vec4f, sunc: vec4f, gy: vec4f, sun: vec4f };
@group(0) @binding(0) var<uniform> u: U;
struct G { eye: vec4f, camR: vec4f, camU: vec4f, camF: vec4f, persp: vec4f, fA: vec4f, fB: vec4f, fN: vec4f, sunL: vec4f,
  counts: vec4f,   // mode (0 none, 1 field + movers, 2 all shade), hasField, nCast, nLamp
  castA: array<vec4f, 16>, castB: array<vec4f, 16>, lampP: array<vec4f, 4>, lampC: array<vec4f, 4> };
@group(0) @binding(1) var<uniform> gu: G;
@group(0) @binding(2) var gdata: texture_2d<f32>;
@group(0) @binding(3) var field: texture_2d<f32>;
fn gd(k: i32) -> vec4f { return textureLoad(gdata, vec2i(k % 1024, k / 1024), 0); }
fn fieldAt(xz: vec2f) -> f32 {
  let d = xz - gu.fA.xy;
  let uu = dot(d, gu.fA.zw); let vv = dot(d, vec2f(-gu.fA.w, gu.fA.z));
  let fi = (gu.fB.x - uu) / gu.fB.z; let fj = (vv - gu.fB.y) / gu.fB.z;
  let i = clamp(floor(fi), 0.0, gu.fN.x - 2.0); let j = clamp(floor(fj), 0.0, gu.fN.y - 2.0);
  let a = clamp(fi - i, 0.0, 1.0); let b = clamp(fj - j, 0.0, 1.0);
  let k = vec2i(i32(i), i32(j));
  let d00 = textureLoad(field, k, 0).r; let d10 = textureLoad(field, k + vec2i(1, 0), 0).r;
  let d01 = textureLoad(field, k + vec2i(0, 1), 0).r; let d11 = textureLoad(field, k + vec2i(1, 1), 0).r;
  return mix(mix(d00, d10, a), mix(d01, d11, a), b);
}
fn raySeg(P: vec3f, L: vec3f, A: vec3f, B: vec3f) -> vec2f {
  let v = B - A; let c = max(dot(v, v), 1e-9);
  var t = clamp(dot(P - A, v) / c, 0.0, 1.0); var s = 0.0;
  for (var it = 0; it < 3; it++) { s = max(0.0, dot(A + v * t - P, L)); t = clamp(dot(P + L * s - A, v) / c, 0.0, 1.0); }
  return vec2f(length(P + L * s - (A + v * t)), t);
}
fn groundColor(fc: vec2f, rgba: vec4f, gid: f32) -> vec4f {
  let g = i32(gid) * 4;
  let G0 = gd(g); let G1 = gd(g + 1); let G2 = gd(g + 2); let G3 = gd(g + 3);
  let dp = (fc - u.xf.yz) / u.xf.x;
  let D = gu.camF.xyz + ((dp.x - gu.persp.y) / gu.persp.x) * gu.camR.xyz - ((dp.y - gu.persp.z) / gu.persp.x) * gu.camU.xyz;
  let k2 = -(G0.x * D.x * D.x + G0.y * D.x * D.z + G0.z * D.z * D.z); let k1 = D.y - G0.w * D.x - G1.x * D.z; let k0 = G1.y;
  var t = 0.0;
  if (abs(k2) < 1e-9 * abs(k1)) { t = -k0 / k1; }
  else {
    let disc = k1 * k1 - 4.0 * k2 * k0;
    if (disc < 0.0) { t = -k1 / (2.0 * k2); }
    else {
      let q = -0.5 * (k1 + select(-1.0, 1.0, k1 >= 0.0) * sqrt(disc)); let r1 = q / k2; let r2 = k0 / q;
      let h1 = G1.zw + r1 * D.xz; let h2 = G1.zw + r2 * D.xz;
      t = select(r2, r1, r1 > 0.0 && (dot(h1, h1) < dot(h2, h2) || r2 <= 0.0));
    }
  }
  let P = gu.eye.xyz + max(t, 0.0) * D;
  let pw = max(length(fwidth(P)), 1e-4);   // (the antialiasing width: no derivative inside the loops, webgl2.js)
  var sh = 0.0;
  if (gu.counts.y > 0.5) { let fd = fieldAt(P.xz); sh = clamp((fd - gu.fB.w) / max(fwidth(fd), 1e-4) + 0.5, 0.0, 1.0); }
  let cm = u32(G3.z); let lm = u32(G3.w);   // the movers and lamps that can reach this piece (plan.js reachOf)
  for (var i = 0; i < 16; i++) {
    if (f32(i) >= gu.counts.z) { break; }
    if (((cm >> u32(i)) & 1u) == 0u) { continue; }
    let dr = raySeg(P, gu.sunL.xyz, gu.castA[i].xyz, gu.castB[i].xyz);
    let dd = dr.x - mix(gu.castA[i].w, gu.castB[i].w, dr.y);
    sh = max(sh, clamp(0.5 - dd / pw, 0.0, 1.0));
  }
  if (gu.counts.x > 1.5) { sh = 1.0; }
  var best = 0.0; var lc = vec3f(0.0);
  for (var i = 0; i < 4; i++) {
    if (f32(i) >= gu.counts.w) { break; }
    if (((lm >> u32(i)) & 1u) == 0u) { continue; }
    let dl = length(P - gu.lampP[i].xyz) / gu.lampP[i].w; let w = pw / gu.lampP[i].w;
    let lv = 0.22 * clamp((1.0 - dl) / w + 0.5, 0.0, 1.0) + 0.26 * clamp((0.66 - dl) / w + 0.5, 0.0, 1.0) + 0.27 * clamp((0.33 - dl) / w + 0.5, 0.0, 1.0);
    if (lv > best) { best = lv; lc = gu.lampC[i].rgb; }
  }
  let shadeC = mix(G2.xyz, vec3f(G2.w, G3.x, G3.y) * lc, best);
  return vec4f(mix(rgba.rgb, shadeC, sh), rgba.a);
}

fn clip(pos: vec2f, z: f32) -> vec4f {
  let p = vec2f(u.xf.x * pos.x + u.xf.y, u.xf.x * pos.y + u.xf.z);
  return vec4f(p.x / u.size.x * 2.0 - 1.0, 1.0 - p.y / u.size.y * 2.0, z, 1.0);
}

struct SOut { @builtin(position) pos: vec4f, @location(0) uvm: vec3f };
@vertex fn vsStencil(@location(0) pos: vec2f, @location(1) uvm: vec3f) -> SOut {
  var o: SOut; o.pos = clip(pos, 0.5); o.uvm = uvm; return o;
}
struct FOut { @location(0) color: vec4f, @builtin(sample_mask) mask: u32 };
@fragment fn fsStencil(i: SOut) -> FOut {
  var o: FOut; o.color = vec4f(0.0);
  o.mask = 0xfu;
  // derivatives in uniform control flow (every fragment of the draw computes them)
  let dx = dpdx(i.uvm.xy); let dy = dpdy(i.uvm.xy);
  if (i.uvm.z > 0.5) {   // a curve triangle: the samples inside the unit circle
    // the standard 4x sample positions, from the pixel center
    let s = array<vec2f, 4>(vec2f(-0.125, -0.375), vec2f(0.375, -0.125), vec2f(-0.375, 0.125), vec2f(0.125, 0.375));
    var m = 0u;
    for (var k = 0u; k < 4u; k++) {
      let q = i.uvm.xy + dx * s[k].x + dy * s[k].y;
      let b1 = 1.0 - q.x - q.y;   // (mode 2 + K: a CONIC triangle, u, v its barycentric b0, b2: b1^2 <= K b0 b2)
      let f = select(dot(q, q) - 1.0, b1 * b1 - (i.uvm.z - 2.0) * q.x * q.y, i.uvm.z > 1.5);
      if (f <= 0.0) { m |= (1u << k); }
    }
    o.mask = m;
  }
  return o;
}

struct COut { @builtin(position) pos: vec4f, @location(0) rgba: vec4f, @location(1) @interpolate(flat) gid: f32 };
@vertex fn vsCover(@location(0) pos: vec2f, @location(1) z: f32, @location(2) rgba: vec4f, @location(3) gid: f32) -> COut {
  var o: COut; o.pos = clip(pos, z * 0.5 + 0.5); o.rgba = rgba; o.gid = gid; return o;   // (clip-space z in -1..1 as in WebGL -> 0..1)
}
@fragment fn fsCover(i: COut) -> @location(0) vec4f {
  if (i.gid < 0.0 || gu.counts.x < 0.5) { return i.rgba; }
  return groundColor(i.pos.xy, i.rgba, i.gid);   // (pos.xy: framebuffer px, y down)
}
@fragment fn fsPlain(i: COut) -> @location(0) vec4f { return i.rgba; }

// the skins' FADES (plan.js, webgl2.js FADE_FS): the fade's color at alpha x (1 - its tile's blurred mask at the fragment moved back
// by the fade's offset; map: tile texel = S p + o, design px p)
@group(1) @binding(0) var atlasT: texture_2d<f32>;
@group(1) @binding(1) var atlasS: sampler;
struct AOut { @builtin(position) pos: vec4f, @location(0) rgba: vec4f, @location(1) @interpolate(flat) map: vec3f };
@vertex fn vsFade(@location(0) pz: vec3f, @location(2) rgba: vec4f, @location(3) map: vec3f) -> AOut {
  var o: AOut; o.pos = clip(pz.xy, pz.z * 0.5 + 0.5); o.rgba = rgba; o.map = map; return o;
}
// the BORDER BANDS per pixel (webgl2.js BAND_FS, plan.js BAND_STRIDE): the distance to the band's exact front arc, the blurred band
// in closed form, cut by the other border arc along the bisector
struct BOut { @builtin(position) pos: vec4f, @location(0) rgba: vec4f, @location(1) @interpolate(flat) A0: vec4f, @location(2) @interpolate(flat) A1: vec4f,
  @location(3) @interpolate(flat) A2: vec3f, @location(4) @interpolate(flat) B0: vec4f, @location(5) @interpolate(flat) B1: vec4f, @location(6) @interpolate(flat) B2: vec3f,
  @location(7) @interpolate(flat) ws: vec2f, @location(8) @interpolate(flat) bid: f32 };
@vertex fn vsBand(@location(0) pz: vec3f, @location(1) rgba: vec4f, @location(2) A0: vec4f, @location(3) A1: vec4f, @location(4) A2: vec3f, @location(5) B0: vec4f,
  @location(6) B1: vec4f, @location(7) B2: vec3f, @location(8) ws: vec2f, @location(9) bid: f32) -> BOut {
  var o: BOut; o.pos = clip(pz.xy, pz.z * 0.5 + 0.5); o.rgba = rgba; o.A0 = A0; o.A1 = A1; o.A2 = A2; o.B0 = B0; o.B1 = B1; o.B2 = B2; o.ws = ws; o.bid = bid; return o;
}
// (the band's color: the weighted mean of its parts AS RENDERED here (plan.js RECIPE_W; webgl2.js bandColor), else its flat color;
// group 2: the atlas, its sampler, the recipes)
@group(2) @binding(0) var bAtlas: texture_2d<f32>;
@group(2) @binding(1) var bAtlasS: sampler;
@group(2) @binding(2) var bRec: texture_2d<f32>;
fn fadeOver(c: vec3f, C: vec4f, M: vec4f, R: vec4f, dp: vec2f) -> vec3f {
  if (C.a <= 0.0) { return c; }
  let t = clamp(M.x * dp + M.yz, R.xy, R.zw);
  return mix(c, C.rgb, C.a * (1.0 - textureSampleLevel(bAtlas, bAtlasS, t / ${ATLAS}.0, 0.0).r));
}
fn bandColor(dp: vec2f, flatRgb: vec3f, bid: f32, sd: f32, sw: f32) -> vec3f {
  let row = i32(floor(bid + 0.5));
  if (row < 0) { return flatRgb; }
  var sum = vec3f(0.0); var ws = 0.0;
  for (var s = 0; s < 3; s++) {
    let b = s * 7;
    let T = textureLoad(bRec, vec2i(b, row), 0);
    if (T.w <= 0.0) { continue; }
    var c = fadeOver(T.rgb, textureLoad(bRec, vec2i(b + 1, row), 0), textureLoad(bRec, vec2i(b + 2, row), 0), textureLoad(bRec, vec2i(b + 3, row), 0), dp);
    c = fadeOver(c, textureLoad(bRec, vec2i(b + 4, row), 0), textureLoad(bRec, vec2i(b + 5, row), 0), textureLoad(bRec, vec2i(b + 6, row), 0), dp);
    // (weighted by the part's presence here: its mask at the fragment itself, webgl2.js bandColor)
    let P = textureLoad(bRec, vec2i(21 + s, row), 0);
    var m = 1.0; let wh = abs(P.w);
    if (wh > 0.5 && wh < 2.5) {
      let R = textureLoad(bRec, vec2i(select(b + 3, b + 6, wh > 1.5), row), 0);
      let t = clamp(P.x * dp + P.yz, R.xy, R.zw);
      m = textureSampleLevel(bAtlas, bAtlasS, t / ${ATLAS}.0, 0.0).r;
    }
    if (wh > 0.5) { m *= Phi(sign(P.w) * sd / sw); }   // (its side: a crossfade, webgl2.js)
    let k = T.w * (m + 1e-3);
    sum += k * c; ws += k;
  }
  return select(flatRgb, sum / ws, ws > 0.0);
}
fn erfA(x0: f32) -> f32 {
  let s = select(1.0, -1.0, x0 < 0.0); let x = abs(x0); let t = 1.0 / (1.0 + 0.3275911 * x);
  return s * (1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x));
}
fn Phi(x: f32) -> f32 { return 0.5 + 0.5 * erfA(x * 0.70710678); }
fn arcPt(P0: vec4f, P1: vec4f, P2: vec3f, t: f32) -> vec2f { let v = vec3f(1.0, cos(t), sin(t)); return vec2f(dot(P0.xyz, v), dot(P1.xyz, v)) / dot(P2, v); }
fn arcNear(q: vec2f, P0: vec4f, P1: vec4f, P2: vec3f) -> vec2f { return arcNearT(q, P0, P1, P2).xy; }
fn arcNearT(q: vec2f, P0: vec4f, P1: vec4f, P2: vec3f) -> vec3f {   // (webgl2.js: sampled, then Gauss-Newton within the best sample's neighbors; its angle too)
  let lo = P0.w; let hi = P1.w; let dt = (hi - lo) / 16.0;
  var best = 1e30; var bt = lo;
  for (var i = 0; i <= 16; i++) { let t = lo + dt * f32(i); let e = arcPt(P0, P1, P2, t) - q; let e2 = dot(e, e); if (e2 < best) { best = e2; bt = t; } }
  var t = bt; let t0 = max(lo, bt - dt); let t1 = min(hi, bt + dt);
  for (var k = 0; k < 4; k++) {
    let v = vec3f(1.0, cos(t), sin(t)); let dv = vec3f(0.0, -v.z, v.y);
    let N = vec2f(dot(P0.xyz, v), dot(P1.xyz, v)); let dN = vec2f(dot(P0.xyz, dv), dot(P1.xyz, dv));
    let D = dot(P2, v); let dD = dot(P2, dv);
    let p = N / D; let dp = (dN * D - N * dD) / (D * D); let e = p - q;
    t = clamp(t - dot(e, dp) / max(dot(dp, dp), 1e-12), t0, t1);
  }
  let e = arcPt(P0, P1, P2, t) - q;
  if (dot(e, e) > best) { t = bt; }
  return vec3f(arcPt(P0, P1, P2, t), t);
}
@fragment fn fsBand(i: BOut) -> @location(0) vec4f {
  let dp = (i.pos.xy - u.xf.yz) / u.xf.x;   // design px
  let nA = arcNearT(dp, i.A0, i.A1, i.A2);
  let uA = dp - nA.xy;
  let d = length(uA); let w = i.ws.x; let sg = max(i.ws.y, 1e-6);
  var v = Phi((w - d) / sg) - Phi((-w - d) / sg);
  if (i.B1.w >= i.B0.w) {   // (the cut: the distance to the bisector, (d' - d) / |grad d' - grad d|)
    let uB = dp - arcNear(dp, i.B0, i.B1, i.B2); let d2 = length(uB);
    let x = (d2 - d) / max(length(uB / max(d2, 1e-6) - uA / max(d, 1e-6)), 0.05);
    v = v * Phi(x / sg);
  }
  let a = i.rgba.a * v;
  if (a < 0.001) { return vec4f(0.0); }   // (alpha 0, not discard: the stencil tested before the shader runs, webgl2.js BAND_FS)
  let av = vec3f(1.0, cos(nA.z), sin(nA.z)); let adv = vec3f(0.0, -av.z, av.y);
  let aN = vec2f(dot(i.A0.xyz, av), dot(i.A1.xyz, av)); let adN = vec2f(dot(i.A0.xyz, adv), dot(i.A1.xyz, adv));
  let aD = dot(i.A2, av); let adD = dot(i.A2, adv);
  let tg = (adN * aD - aN * adD) / (aD * aD); let nl = vec2f(-tg.y, tg.x) / max(length(tg), 1e-12);
  return vec4f(bandColor(dp, i.rgba.rgb, i.bid, dot(uA, nl), max(0.5 * w, 1e-3)), a);
}
@fragment fn fsFade(i: AOut) -> @location(0) vec4f {
  let t = i.map.x * (i.pos.xy - u.xf.yz) / u.xf.x + i.map.yz;
  let a = i.rgba.a * (1.0 - textureSampleLevel(atlasT, atlasS, t / ${ATLAS}.0, 0.0).r);
  if (a < 0.001) { discard; }   // (nothing to blend; the skin's winding is cleared after, plan.js G.clear)
  return vec4f(i.rgba.rgb, a);
}

struct KOut { @builtin(position) pos: vec4f, @location(0) ndc: vec2f };
@vertex fn vsSky(@builtin(vertex_index) vi: u32) -> KOut {
  let q = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1));
  var o: KOut; o.pos = vec4f(q[vi], 0.999999, 1.0); o.ndc = q[vi]; return o;
}
@fragment fn fsSky(i: KOut) -> @location(0) vec4f {
  let c = vec2f((i.ndc.x + 1.0) * 0.5 * u.size.x, (1.0 - i.ndc.y) * 0.5 * u.size.y);
  let d = vec2f((c.x - u.xf.y) / u.xf.x, (c.y - u.xf.z) / u.xf.x);
  let t = clamp((d.y - u.gy.x) / (u.gy.y - u.gy.x), 0.0, 1.0);
  var col = select(mix(u.mid.rgb, u.hor.rgb, (t - 0.75) / 0.25), mix(u.zen.rgb, u.mid.rgb, t / 0.75), t < 0.75);
  if (u.sun.z > 0.0) {
    let q = d - u.sun.xy;
    if (abs(q.x) <= u.sun.z * 6.0 && abs(q.y) <= u.sun.z * 6.0) {
      let k = clamp((length(q) - u.sun.z * 0.8) / (u.sun.z * 5.2), 0.0, 1.0);
      col = mix(col, u.sunc.rgb, 0.45 * (1.0 - k));
    }
    let dd = length(q) - u.sun.z;
    col = mix(col, u.sunc.rgb, clamp(0.5 - dd * u.xf.x, 0.0, 1.0));
  }
  return vec4f(col, 1.0);
}
`;

// The fades' ATLAS passes (plan.js): per tile a uniform slot (dynamic offset): xf (design px -> tile texels), the atlas size, the
// blur's direction and sigma. MASK: clear the tile (color 0, stencil 0), the skin's / exempt hulls' winding, 1 where it is not 0.
// BLUR: one Gaussian pass of the tile along dir.
const ATLAS_SHADER = /* wgsl */ `
struct T { xf: vec4f, size: vec2f, dir: vec2f, sigma: vec4f };
@group(0) @binding(0) var<uniform> t: T;
@group(0) @binding(1) var src: texture_2d<f32>;
struct SOut { @builtin(position) pos: vec4f };
struct MOut { @builtin(position) pos: vec4f, @location(0) uvm: vec3f };
@vertex fn vsMask(@location(0) pos: vec2f, @location(1) uvm: vec3f) -> MOut {
  let p = vec2f(t.xf.x * pos.x + t.xf.y, t.xf.x * pos.y + t.xf.z);
  var o: MOut; o.pos = vec4f(p.x / t.size.x * 2.0 - 1.0, 1.0 - p.y / t.size.y * 2.0, 0.5, 1.0); o.uvm = uvm; return o;
}
// (a mask's CURVE triangles (the skins' exact arcs, 2026-12-09): only inside the unit circle, PER SAMPLE as the main stencil pass
// (fsStencil): the masks are multisampled (2026-12-10))
struct MFOut { @location(0) color: vec4f, @builtin(sample_mask) mask: u32 };
@fragment fn fsMask(i: MOut) -> MFOut {
  var o: MFOut; o.color = vec4f(0.0); o.mask = 0xfu;
  let dx = dpdx(i.uvm.xy); let dy = dpdy(i.uvm.xy);
  if (i.uvm.z > 0.5) {
    let s = array<vec2f, 4>(vec2f(-0.125, -0.375), vec2f(0.375, -0.125), vec2f(-0.375, 0.125), vec2f(0.125, 0.375));
    var m = 0u;
    for (var k = 0u; k < 4u; k++) {
      let q = i.uvm.xy + dx * s[k].x + dy * s[k].y;
      let b1 = 1.0 - q.x - q.y;
      let f = select(dot(q, q) - 1.0, b1 * b1 - (i.uvm.z - 2.0) * q.x * q.y, i.uvm.z > 1.5);
      if (f <= 0.0) { m |= (1u << k); }
    }
    o.mask = m;
  }
  return o;
}
@vertex fn vsQuad(@builtin(vertex_index) vi: u32) -> SOut {
  let q = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1));
  var o: SOut; o.pos = vec4f(q[vi], 0.5, 1.0); return o;
}
@fragment fn fsZero() -> @location(0) vec4f { return vec4f(0.0); }
@fragment fn fsOne() -> @location(0) vec4f { return vec4f(1.0); }
// (DERIVE (plan.js: ONE MASK RASTER PER PART, webgl2.js DERIVE_FS): a derived tile's first pass along x from its source's raw mask:
// each coarse texel its footprint's mean (n x n bilinear samples, n = ceil(R / 2) up to 4), then the Gaussian. sigma.yzw: R, ox, oy:
// source px = R coarse px + (ox, oy))
@group(0) @binding(2) var srcS: sampler;
@fragment fn fsDerive(i: SOut) -> @location(0) vec4f {
  let sg = t.sigma.x; let R = t.sigma.y; let o = t.sigma.zw;
  let r = i32(ceil(3.0 * sg));
  let k = -0.5 / max(sg * sg, 1e-4);
  let n = i32(min(4.0, max(1.0, ceil(R / 2.0)))); let fn_ = f32(n);
  let sz = vec2f(textureDimensions(src));
  var s = 0.0; var w = 0.0;
  for (var j = -12; j <= 12; j++) {
    if (j < -r || j > r) { continue; }
    let c = (i.pos.xy + vec2f(f32(j), 0.0)) * R + o;
    var a = 0.0;
    for (var u = 0; u < 4; u++) { if (u >= n) { break; } for (var v = 0; v < 4; v++) { if (v >= n) { break; }
      a += textureSampleLevel(src, srcS, (c + R * ((vec2f(f32(u), f32(v)) + 0.5) / fn_ - 0.5)) / sz, 0.0).r; } }
    let g = exp(k * f32(j * j));
    s += g * a / (fn_ * fn_); w += g;
  }
  return vec4f(s / w, 0.0, 0.0, 1.0);
}
@fragment fn fsBlur(i: SOut) -> @location(0) vec4f {
  let sg = t.sigma.x;
  let r = i32(ceil(3.0 * sg));
  let k = -0.5 / max(sg * sg, 1e-4);
  var s = 0.0; var w = 0.0;
  for (var j = -12; j <= 12; j++) {
    if (j < -r || j > r) { continue; }
    let g = exp(k * f32(j * j));
    s += g * textureLoad(src, vec2i(i.pos.xy + t.dir * f32(j)), 0).r; w += g;
  }
  return vec4f(s / w, 0.0, 0.0, 1.0);
}
`;

export async function createWebGPU(canvas, { preserveDrawingBuffer = false } = {}) {
  if (!navigator.gpu) return null;
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  const ctx = canvas.getContext('webgpu');
  if (!ctx) return null;
  const format = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: 'opaque', usage: GPUTextureUsage.RENDER_ATTACHMENT | (preserveDrawingBuffer ? GPUTextureUsage.COPY_SRC : 0) });
  const module = device.createShaderModule({ code: SHADER });
  const ubuf = device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const GU_FLOATS = 4 * (10 + 16 + 16 + 4 + 4);
  const gubuf = device.createBuffer({ size: GU_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const unf = { sampleType: 'unfilterable-float' };
  const layout = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} },
    { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: {} },
    { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: unf },
    { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: unf },
  ] });
  // per-pixel ground: the pieces' data (rgba32float, 1024 texels a row, 4 per piece) and the shade field (r32float); the bind group
  // is remade when either texture is
  const tex = (w, h, format) => device.createTexture({ size: [w, h], format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  let gTex = tex(1024, 1, 'rgba32float'), fTex = tex(2, 2, 'r32float'), gRows = 1, fieldOf = null, fieldV = -1, bind = null;
  const rebind = () => { bind = device.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: ubuf } }, { binding: 1, resource: { buffer: gubuf } },
    { binding: 2, resource: gTex.createView() }, { binding: 3, resource: fTex.createView() }] }); };
  rebind();
  const gu = new Float32Array(GU_FLOATS);
  const groundUniforms = (F, ground) => {
    gu.fill(0);
    const pix = !!F.pixelGround && light.on;
    gu[36] = !pix ? 0 : light.dir.y <= 0 || (F.field && F.field.all) ? 2 : 1;
    if (pix) {
      const rows = Math.max(1, Math.ceil((ground.n * 4) / 1024));
      if (rows > gRows) { gTex.destroy(); gTex = tex(1024, rows, 'rgba32float'); gRows = rows; bind = null; }
      if (ground.n) device.queue.writeTexture({ texture: gTex }, ground.data.buffer, { offset: ground.data.byteOffset, bytesPerRow: 1024 * 16 },
        { width: Math.min(1024, ground.n * 4), height: Math.ceil((ground.n * 4) / 1024) });
      const Fd = F.field, grid = Fd && Fd.grid;
      if (grid && (fieldOf !== Fd || fieldV !== Fd.version)) {
        if (fTex.width !== grid.nu || fTex.height !== grid.nv) { fTex.destroy(); fTex = tex(grid.nu, grid.nv, 'r32float'); bind = null; }
        device.queue.writeTexture({ texture: fTex }, grid.depth.buffer, { offset: grid.depth.byteOffset, bytesPerRow: grid.nu * 4 }, { width: grid.nu, height: grid.nv });
        fieldOf = Fd; fieldV = Fd.version;
      }
      const E = F.camPos, B = F.basis, Pp = F.persp, L = light.dir;
      gu.set([E.x, E.y, E.z, 0, B.right.x, B.right.y, B.right.z, 0, B.up.x, B.up.y, B.up.z, 0, B.forward.x, B.forward.y, B.forward.z, 0, Pp.s, Pp.cx, Pp.cy, 0], 0);
      if (grid) gu.set([grid.cx, grid.cz, grid.ux, grid.uz, grid.umax, grid.vmin, grid.ds, grid.eps, grid.nu, grid.nv, 0, 0], 20);
      gu.set([L.x, L.y, L.z, 0], 32);
      const C = F.casters.slice(0, 16), Lm = (F.lamps || []).slice(0, 4);
      gu[37] = grid ? 1 : 0; gu[38] = C.length; gu[39] = Lm.length;
      C.forEach((c, i) => { gu.set([c.a.x, c.a.y, c.a.z, c.r], 40 + 4 * i); gu.set([c.b.x, c.b.y, c.b.z, c.r], 104 + 4 * i); });
      Lm.forEach((l, i) => { gu.set([l.pos.x, l.pos.y, l.pos.z, l.radius], 168 + 4 * i); gu.set(l.color.map((v) => v / 255), 184 + 4 * i); });
    }
    if (!bind) rebind();
    device.queue.writeBuffer(gubuf, 0, gu);
  };
  const plLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const DS = 'depth24plus-stencil8';
  const stencilVB = [{ arrayStride: 20, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32x3' }] }];
  const coverVB = [{ arrayStride: 32, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32' }, { shaderLocation: 2, offset: 12, format: 'float32x4' }, { shaderLocation: 3, offset: 28, format: 'float32' }] }];
  const face = (compare, passOp, failOp = 'keep', depthFailOp = 'keep') => ({ compare, passOp, failOp, depthFailOp });
  // one pipeline per pass kind: { vs, fs, vb, color (write), blend, depth: [compare, write], front / back stencil faces, masks }
  const pipe = ({ vs, fs, vb, color = true, blend, depth = ['always', false], front, back = front, read = 0xff, write = 0xff }) =>
    device.createRenderPipeline({
      layout: plLayout,
      vertex: { module, entryPoint: vs, buffers: vb },
      fragment: { module, entryPoint: fs, targets: [{ format, writeMask: color ? GPUColorWrite.ALL : 0, blend }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: DS, depthCompare: depth[0], depthWriteEnabled: depth[1], stencilFront: front, stencilBack: back, stencilReadMask: read, stencilWriteMask: write },
      multisample: { count: SAMPLES },
    });
  const always = face('always', 'keep');
  const P = {
    sky: pipe({ vs: 'vsSky', fs: 'fsSky', vb: [], front: always }),
    under: pipe({ vs: 'vsCover', fs: 'fsCover', vb: coverVB, depth: ['less', true], front: always }),
    winding: pipe({ vs: 'vsStencil', fs: 'fsStencil', vb: stencilVB, color: false, front: face('always', 'increment-wrap'), back: face('always', 'decrement-wrap') }),
    winding6: pipe({ vs: 'vsStencil', fs: 'fsStencil', vb: stencilVB, color: false, front: face('always', 'increment-wrap'), back: face('always', 'decrement-wrap'), write: 0x3f }),
    parity7: pipe({ vs: 'vsStencil', fs: 'fsStencil', vb: stencilVB, color: false, front: face('always', 'invert'), write: 0x80 }),
    // fills blend by their opacity (1 but for fading pieces), the canvas's alpha kept
    cover: pipe({ vs: 'vsCover', fs: 'fsCover', vb: coverVB, depth: ['less', true], front: face('not-equal', 'zero', 'keep', 'zero'),
      blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }),
    winding7: pipe({ vs: 'vsStencil', fs: 'fsStencil', vb: stencilVB, color: false, front: face('always', 'increment-wrap'), back: face('always', 'decrement-wrap'), write: 0x7f }),
    cover7: pipe({ vs: 'vsCover', fs: 'fsCover', vb: coverVB, depth: ['less', true], front: face('not-equal', 'zero', 'keep', 'zero'), read: 0x7f }),
    flagZero: pipe({ vs: 'vsCover', fs: 'fsPlain', vb: coverVB, color: false, front: face('equal', 'invert'), write: 0x80 }),   // ref 0
    zeroNotFlag: pipe({ vs: 'vsCover', fs: 'fsPlain', vb: coverVB, color: false, front: face('not-equal', 'zero') }),            // ref 0x80
    zeroNo7: pipe({ vs: 'vsCover', fs: 'fsPlain', vb: coverVB, color: false, front: face('equal', 'zero'), read: 0x80 }),        // ref 0
    zeroAll: pipe({ vs: 'vsCover', fs: 'fsPlain', vb: coverVB, color: false, front: face('always', 'zero') }),
    zeroBut6: pipe({ vs: 'vsCover', fs: 'fsPlain', vb: coverVB, color: false, front: face('always', 'zero'), write: 0xbf }),
    noHost: pipe({ vs: 'vsCover', fs: 'fsPlain', vb: coverVB, color: false, front: face('equal', 'zero'), read: 0x3f, write: 0x80 }),   // ref 0
    shadeMul: pipe({ vs: 'vsCover', fs: 'fsPlain', vb: coverVB, depth: ['less', false], front: face('equal', 'keep'), read: 0xc0, write: 0,
      blend: { color: { srcFactor: 'zero', dstFactor: 'constant', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }),
    shadeAdd: pipe({ vs: 'vsCover', fs: 'fsPlain', vb: coverVB, depth: ['less', false], front: face('equal', 'invert'), read: 0xc0, write: 0x40,
      blend: { color: { srcFactor: 'constant', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }),
  };
  // FADES: the main pass' fade pipeline (group 1: the atlas, linear), and the atlas' own pipelines (r8unorm, one sample)
  const fadeLayout = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} }, { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} }] });
  const fadeVB = [{ arrayStride: FADE_STRIDE * 4, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 2, offset: 12, format: 'float32x4' }, { shaderLocation: 3, offset: 28, format: 'float32x3' }] }];
  const fadePipe = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout, fadeLayout] }),
    vertex: { module, entryPoint: 'vsFade', buffers: fadeVB },
    fragment: { module, entryPoint: 'fsFade', targets: [{ format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: DS, depthCompare: 'less', depthWriteEnabled: false, stencilFront: face('not-equal', 'keep'), stencilBack: face('not-equal', 'keep') },   // (the skin's winding kept for its next cover)
    multisample: { count: SAMPLES },
  });
  const bandVB = [{ arrayStride: BAND_STRIDE * 4, attributes: [[0, 0, 3], [1, 12, 4], [2, 28, 4], [3, 44, 4], [4, 60, 3], [5, 72, 4], [6, 88, 4], [7, 104, 3], [8, 116, 2], [9, 124, 1]].map(([shaderLocation, offset, k]) => ({ shaderLocation, offset, format: k === 1 ? 'float32' : 'float32x' + k })) }];
  const bandLayout = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} }, { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
    { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: unf }] });
  const bandPipe = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout, fadeLayout, bandLayout] }),
    vertex: { module, entryPoint: 'vsBand', buffers: bandVB },
    fragment: { module, entryPoint: 'fsBand', targets: [{ format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: DS, depthCompare: 'less', depthWriteEnabled: false, stencilFront: face('not-equal', 'keep'), stencilBack: face('not-equal', 'keep') },   // (the skin's winding kept for its next cover)
    multisample: { count: SAMPLES },
  });
  const amod = device.createShaderModule({ code: ATLAS_SHADER });
  const atlasLayout = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { hasDynamicOffset: true } },
    { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
    { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } }] });   // (the derive pass' bilinear samples)
  const aPl = device.createPipelineLayout({ bindGroupLayouts: [atlasLayout] });
  // (the MASKS MULTISAMPLED (2026-12-10, the user: the edge fades ebbed like waves as the camera turned; webgl2.js makeAtlas): drawn
  // at 4 samples a texel into a stencil-only target, resolved into A)
  const apipe = (vs, fs, vb, color, st, ds = true, ms = false) => device.createRenderPipeline({
    layout: aPl, vertex: { module: amod, entryPoint: vs, buffers: vb },
    fragment: { module: amod, entryPoint: fs, targets: [{ format: 'r8unorm', writeMask: color ? GPUColorWrite.ALL : 0 }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: ds ? { format: 'stencil8', stencilFront: st, stencilBack: st.back || st } : undefined,
    multisample: { count: ms ? 4 : 1 },
  });
  const AP = {
    clear: apipe('vsQuad', 'fsZero', [], true, face('always', 'zero'), true, true),
    winding: apipe('vsMask', 'fsMask', stencilVB, false, { ...face('always', 'increment-wrap'), back: face('always', 'decrement-wrap') }, true, true),
    one: apipe('vsQuad', 'fsOne', [], true, face('not-equal', 'zero', 'keep', 'zero'), true, true),
    blur: apipe('vsQuad', 'fsBlur', [], true, null, false),
    derive: apipe('vsQuad', 'fsDerive', [], true, null, false),
  };
  const atlasTex = () => device.createTexture({ size: [ATLAS, ATLAS], format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST });
  let atlasM = null, atlasA = null, atlasB = null, atlasDS = null, atlasU = null, atlasSlots = 0, aBindA = null, aBindB = null, fadeBind = null;
  const SLOT = 256;   // (bytes per uniform slot: the dynamic offset's alignment)
  let atlasSampler = null, recTex = null, recRows = 0, bandBind = null;
  const makeAtlas = () => {
    if (atlasA) return;
    atlasA = atlasTex(); atlasB = atlasTex();
    atlasSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    fadeBind = device.createBindGroup({ layout: fadeLayout, entries: [{ binding: 0, resource: atlasA.createView() }, { binding: 1, resource: atlasSampler }] });
    bandBind = null;
  };
  // (the bands' recipes: RECIPE_W rgba32float texels a row; the bind group with the atlas)
  const recipes = (R) => {
    makeAtlas();
    if (!recTex || R.n > recRows) {
      if (recTex) recTex.destroy();
      recRows = Math.max(16, R.n * 2);
      recTex = device.createTexture({ size: [RECIPE_W, recRows], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      bandBind = null;
    }
    if (R.n) device.queue.writeTexture({ texture: recTex }, R.data, { bytesPerRow: RECIPE_W * 16, rowsPerImage: R.n }, [RECIPE_W, R.n]);
    if (!bandBind) bandBind = device.createBindGroup({ layout: bandLayout, entries: [{ binding: 0, resource: atlasA.createView() }, { binding: 1, resource: atlasSampler }, { binding: 2, resource: recTex.createView() }] });
  };
  // (THE MULTISAMPLED MASKS ONLY AS TALL AS THE TILES (2026-12-10, as webgl2.js): the multisampled texture, its stencil and the
  // resolve target (same size: a resolve takes the whole attachment) hold the atlas' top `atlasMh` rows (256-row steps, grown at once,
  // shrunk after 30 frames under half); the resolved rows are copied into A. Same pixels)
  let atlasR = null, atlasMh = 0, atlasLow = 0;
  const sizeMasks = (rows) => {
    const want = Math.min(ATLAS, Math.ceil(rows / 256) * 256);
    if (want <= atlasMh) { atlasLow = want <= atlasMh / 2 ? atlasLow + 1 : 0; if (atlasLow < 30) return; }
    atlasMh = want; atlasLow = 0;
    for (const T of [atlasM, atlasDS, atlasR]) if (T) T.destroy();
    atlasDS = device.createTexture({ size: [ATLAS, atlasMh], format: 'stencil8', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    atlasM = device.createTexture({ size: [ATLAS, atlasMh], format: 'r8unorm', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    atlasR = device.createTexture({ size: [ATLAS, atlasMh], format: 'r8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  };
  const atlasPasses = (enc, masks) => {
    makeAtlas();
    let used = 0;
    for (const M of masks) used = Math.max(used, M.tile[1] + M.tile[3]);
    used = Math.min(ATLAS, used + 2);
    sizeMasks(used);
    const n = masks.length * 3;
    if (n > atlasSlots) {
      if (atlasU) atlasU.destroy();
      atlasSlots = Math.max(8, n * 2);
      atlasU = device.createBuffer({ size: atlasSlots * SLOT, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      const bg = (tex) => device.createBindGroup({ layout: atlasLayout, entries: [{ binding: 0, resource: { buffer: atlasU, size: 48 } }, { binding: 1, resource: tex.createView() }, { binding: 2, resource: atlasSampler }] });
      aBindA = bg(atlasB);   // (the mask pass and the first blur read nothing / A: bound to B and A as needed)
      aBindB = bg(atlasA);
    }
    const data = new Float32Array((n * SLOT) / 4);
    masks.forEach((M, i) => {
      const o = (3 * i * SLOT) / 4;
      data.set([M.xf[0], M.xf[1], M.xf[2], 0, ATLAS, atlasMh, 0, 0, 0], o);   // (the mask pass: a target atlasMh rows tall)
      data.set([0, 0, 0, 0, ATLAS, ATLAS, 1, 0, M.sigma, ...(M.from || [0, 0, 0])], o + SLOT / 4);   // (a derived tile: its source map)
      data.set([0, 0, 0, 0, ATLAS, ATLAS, 0, 1, M.sigma], o + (2 * SLOT) / 4);
    });
    device.queue.writeBuffer(atlasU, 0, data);
    const sc = (p, M) => p.setScissorRect(M.tile[0], M.tile[1], M.tile[2], M.tile[3]);
    let p = enc.beginRenderPass({ colorAttachments: [{ view: atlasM.createView(), resolveTarget: atlasR.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'discard' }],
      depthStencilAttachment: { view: atlasDS.createView(), stencilClearValue: 0, stencilLoadOp: 'clear', stencilStoreOp: 'discard' } });
    p.setVertexBuffer(0, sBuf);
    masks.forEach((M, i) => {
      sc(p, M); p.setBindGroup(0, aBindA, [3 * i * SLOT]); p.setStencilReference(0);
      p.setPipeline(AP.clear); p.draw(6);
      for (const r of [M.skin, M.exempt]) {
        if (r[1] <= r[0]) continue;
        p.setPipeline(AP.winding); p.draw(r[1] - r[0], 1, r[0]);
        p.setPipeline(AP.one); p.draw(6);
      }
    });
    p.end();
    enc.copyTextureToTexture({ texture: atlasR }, { texture: atlasA }, [ATLAS, used]);
    const sb = (p, M) => p.setScissorRect(M.blur[0], M.blur[1], M.blur[2], M.blur[3]);   // (the blurred texels)
    for (const [dst, bind, k] of [[atlasB, aBindB, 1], [atlasA, aBindA, 2]]) {   // (A -> B along x, B -> A along y)
      p = enc.beginRenderPass({ colorAttachments: [{ view: dst.createView(), loadOp: 'load', storeOp: 'store' }] });
      p.setPipeline(AP.blur);
      masks.forEach((M, i) => { if (k === 1 && M.from) return; sb(p, M); p.setBindGroup(0, bind, [(3 * i + k) * SLOT]); p.draw(6); });
      if (k === 1) { p.setPipeline(AP.derive); masks.forEach((M, i) => { if (!M.from) return; sb(p, M); p.setBindGroup(0, bind, [(3 * i + k) * SLOT]); p.draw(6); }); }
      p.end();
    }
  };
  let msaa = null, ds = null, tw = 0, th = 0;
  const targets = (w, h) => {
    if (msaa && w === tw && h === th) return;
    if (msaa) { msaa.destroy(); ds.destroy(); }
    tw = w; th = h;
    msaa = device.createTexture({ size: [w, h], sampleCount: SAMPLES, format, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    ds = device.createTexture({ size: [w, h], sampleCount: SAMPLES, format: DS, usage: GPUTextureUsage.RENDER_ATTACHMENT });
  };
  let sBuf = null, cBuf = null, fBuf = null, bBuf = null;
  const upload = (old, data) => {
    const bytes = Math.max(256, data.byteLength);
    let b = old;
    if (!b || b.size < bytes) { if (b) b.destroy(); b = device.createBuffer({ size: Math.ceil(bytes * 1.5 / 256) * 256, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); }
    if (data.byteLength) device.queue.writeBuffer(b, 0, data.buffer, data.byteOffset, data.byteLength);
    return b;
  };
  const planner = createFramePlanner({ skins: true });
  const uni = new Float32Array(64);

  function render(F, { darkMode = false } = {}) {
    const t0 = performance.now();
    const W = canvas.width, H = canvas.height, fit = F.fit;
    const plan = F.plan || planner.plan(F);   // (F.plan: planned by the frame worker, illusion/frameWorker.js)
    const t1 = performance.now();
    targets(W, H);
    uni.fill(0);
    uni.set([fit, W / 2 - (fit * DESIGN_WIDTH) / 2, H / 2 - (fit * DESIGN_HEIGHT) / 2, 0, W, H], 0);
    if (F.sky) {
      const S = F.skyP || skyParams(F.view, { projectPoint: F.projectPoint, camPos: F.camPos, forward: F.forward, light, sunDisc: F.sky.sunDisc });   // (skyP: from the frame worker)
      uni.set(S.zenith.map((v) => v / 255), 8); uni.set(S.mid.map((v) => v / 255), 12); uni.set(S.horizon.map((v) => v / 255), 16);
      if (S.sun) { uni.set(S.sun.color.map((v) => v / 255), 20); uni.set([S.sun.x, S.sun.y, S.sun.r], 28); }
      uni.set([S.g0, S.g1], 24);
    }
    device.queue.writeBuffer(ubuf, 0, uni);
    groundUniforms(F, plan.ground);
    const { sSink, cSink, fSink } = plan;
    sBuf = upload(sBuf, sSink.f.subarray(0, sSink.n * 5));
    cBuf = upload(cBuf, cSink.f.subarray(0, cSink.n * 8));
    if (fSink.n) fBuf = upload(fBuf, fSink.f.subarray(0, fSink.n * FADE_STRIDE));
    if (plan.bSink.n) { bBuf = upload(bBuf, plan.bSink.f.subarray(0, plan.bSink.n * BAND_STRIDE)); recipes(plan.recipes); }
    const enc = device.createCommandEncoder();
    if (plan.masks.length) atlasPasses(enc, plan.masks);
    const bg = darkMode ? 0 : 1;
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: msaa.createView(), resolveTarget: ctx.getCurrentTexture().createView(), clearValue: { r: bg, g: bg, b: bg, a: 1 }, loadOp: 'clear', storeOp: 'discard' }],
      depthStencilAttachment: { view: ds.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard', stencilClearValue: 0, stencilLoadOp: 'clear', stencilStoreOp: 'discard' },
    });
    pass.setBindGroup(0, bind);
    pass.setVertexBuffer(0, sBuf);
    let vb = 's';
    const draw = (pl, r, ref = 0, buf = 'c') => {
      if (r[1] <= r[0]) return;
      if (buf !== vb) { pass.setVertexBuffer(0, buf === 's' ? sBuf : buf === 'f' ? fBuf : buf === 'b' ? bBuf : cBuf); vb = buf; }
      pass.setPipeline(pl); pass.setStencilReference(ref);
      pass.draw(r[1] - r[0], 1, r[0]);
    };
    if (F.sky) { pass.setPipeline(P.sky); pass.draw(6); }
    draw(P.under, plan.under);
    for (const G of plan.fills) { draw(P.winding, G.tris, 0, 's'); draw(P.cover, G.boxes); }
    if (plan.fades.length) {   // the skins' fades: the skin's winding, then the fade by its tile
      if (fadeBind) pass.setBindGroup(1, fadeBind);
      if (bandBind) pass.setBindGroup(2, bandBind);
      for (const G of plan.fades) {   // (then the border bands per pixel, bandPipe: no atlas; G.clear: plan.js)
        draw(P.winding, G.tris, 0, 's');
        for (const [band, r] of G.runs) { if (band) draw(bandPipe, r, 0, 'b'); else if (fadeBind) draw(fadePipe, r, 0, 'f'); }   // (entry order; plan.js G.runs)
        draw(P.zeroAll, G.clear, 0);
      }
    }
    for (const G of plan.crescents) {   // (webgl2.js: the moved shape's winding as a flag, bit 7 = outside it)
      draw(P.winding, G.moved, 0, 's');
      draw(P.flagZero, G.movedBoxes, 0);
      draw(P.zeroNotFlag, G.movedBoxes, 0x80);
      draw(P.winding7, G.shapes, 0, 's');
      draw(P.zeroNo7, G.movedBoxes, 0);
      draw(P.cover7, G.boxes);
      draw(P.zeroAll, G.movedBoxes);
    }
    if (plan.shadows.length) {
      const [mul, add] = shadeOverlay().map((x) => rgbOf(x.color));
      for (const G of plan.shadows) {
        draw(P.winding6, G.hosts, 0, 's');
        draw(P.parity7, G.shape, 0, 's');
        draw(P.noHost, G.allBox, 0);
        pass.setBlendConstant({ r: mul[0], g: mul[1], b: mul[2], a: 1 });
        draw(P.shadeMul, G.box, 0x80);
        pass.setBlendConstant({ r: add[0], g: add[1], b: add[2], a: 1 });
        draw(P.shadeAdd, G.box, 0x80);
        draw(P.zeroBut6, G.allBox);
      }
    }
    pass.end();
    device.queue.submit([enc.finish()]);
    const t2 = performance.now();
    const st = F.stats;
    st.buildMs = F.t1 - F.t0; st.prepMs = F.plan ? F.planMs : t1 - t0; st.drawMs = t2 - t0;
    st.groups = plan.fills.length + plan.crescents.length; st.pieces = plan.entries; st.shadows = plan.shadows.length;
    st.vertices = sSink.n + cSink.n; st.frame = F.frameNo; st.samples = SAMPLES;
    return st;
  }
  return { name: 'webgpu', device, render, samples: SAMPLES, sync: () => device.queue.onSubmittedWorkDone() };
}
