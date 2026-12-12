// WebGL2 backend of the illusion renderer: draws a frame (illusionRender.js `buildIllusionFrame`) on the GPU.
//
// STENCIL-THEN-COVER with DRAW ORDER AS DEPTH. Every entry (a piece's fill, its crescents, a mover's shadow, in the frame's back-to-
// front order) gets a depth: later = nearer. A fill takes two passes: its triangles (tessellate.js: a fan over each loop plus a
// curve triangle per arc piece, which keeps u^2 + v^2 <= 1) count the winding in the stencil (up for one facing, down for the
// other; nonzero = inside, as a canvas), then its box is drawn at its depth where the stencil is not 0, writing the color and
// clearing the stencil. Because the depth test orders the entries, fills whose screen boxes don't overlap share one stencil pass and
// one cover pass whatever their order: they are put into GROUPS of disjoint boxes (first fit on a coarse grid), two draw calls per
// group.
// CRESCENTS (shape minus the shape moved by d, illusionRender.js stylized light): the moved shape's winding turned into a flag
// (bit 7 = outside it), the shape's winding in bits 0-6, cleared where the flag is not set, then the crescent color where bits 0-6
// are not 0. SHADOWS (groundShadow.js, drawn on the lit ground of their hosts, no stacking): the hosts' lit pieces' winding in bits
// 0-5, the shadow's parity in bit 7, bit 7 cleared where no host, then multiply by a gray and add a color (light.js shadeOverlay)
// where bit 7 is set and bit 6 is not, setting bit 6 (already shadowed this frame).
// ANTIALIASING: an MSAA target (up to 8 samples); straight edges get per-sample coverage, curve edges their analytic coverage
// (distance to the ellipse over its screen gradient) as alpha, turned into samples by alpha-to-coverage. Coverage is per sample, so
// two pieces meeting on an edge leave no seam (no ground underlay needed).
import { createFramePlanner, rgbOf, ATLAS, FADE_STRIDE, BAND_STRIDE, RECIPE_W } from './plan.js';
import { skyParams } from '../illusion/sky.js';
import { light, shadeOverlay } from '../illusion/light.js';
import { DESIGN_WIDTH, DESIGN_HEIGHT } from '../config.js';

const MASK_SAMPLES = 4;   // (the fades' masks: samples per atlas texel)
const STENCIL_VS = `#version 300 es
in vec2 pos; in vec3 uvm;
uniform vec4 xf;   // design -> canvas px: (fit, e, f, 0)
uniform vec2 size;
out vec3 v_uvm;
void main() {
  vec2 p = vec2(xf.x * pos.x + xf.y, xf.x * pos.y + xf.z);
  gl_Position = vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, 0.0, 1.0);
  v_uvm = uvm;
}`;
const STENCIL_FS = `#version 300 es
precision highp float;
in vec3 v_uvm;
out vec4 color;
void main() {
  float a = 1.0;
  if (v_uvm.z > 0.5) {   // a curve triangle: keep the inside of the unit circle, antialiased (alpha-to-coverage)
    // (mode 2 + K: a CONIC triangle (plan.js), u, v its barycentric b0, b2: keep b1^2 <= K b0 b2)
    float b1 = 1.0 - v_uvm.x - v_uvm.y;
    float f = v_uvm.z > 1.5 ? b1 * b1 - (v_uvm.z - 2.0) * v_uvm.x * v_uvm.y : dot(v_uvm.xy, v_uvm.xy) - 1.0;
    vec2 g = vec2(dFdx(f), dFdy(f));
    float d = f / max(length(g), 1e-12);   // signed distance to the ellipse, in px (+ outside)
    a = clamp(0.5 - d, 0.0, 1.0);
    if (a <= 0.0) discard;
  }
  color = vec4(0.0, 0.0, 0.0, a);
}`;
const COVER_VS = `#version 300 es
in vec2 pos; in float z; in vec4 rgba; in float gid;
uniform vec4 xf; uniform vec2 size;
out vec4 v_rgba; flat out float v_gid;
void main() {
  vec2 p = vec2(xf.x * pos.x + xf.y, xf.x * pos.y + xf.z);
  gl_Position = vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, z, 1.0);
  v_rgba = rgba; v_gid = gid;
}`;
// PER-PIXEL GROUND SHADE (gid >= 0: a ground piece, plan.js `groundId`). The pixel's view ray D (design px -> camera -> world) meets
// the piece's sheet curve where -a2 t^2 + (D.y - gx D.x - gz D.z) t + k0 = 0 (the nearest root; none, at the outline's antialiased
// edge: the closest approach), at the world point P = eye + t D. Its shade s (0 lit .. 1 shade, antialiased over a pixel by the
// screen derivative): the sun's shade field there (shadow.js, the same bilinear read as the CPU's), the movers' shadows (the ray
// from P toward the sun against each capsule) or, with the sun down, all; its shade tone lifted by the lamps' bands (lamps.js:
// toward base x lamp color by 0.22 / 0.48 / 0.75 within 1 / 0.66 / 0.33 of the reach). Color: lit (the vertex color) -> shade by s.
// A fragment that is not ground returns at once: gid is flat per triangle, so the 2 x 2 quads that derivatives come from never
// diverge (the stencil-only box passes, the objects' fills, pay nothing).
const COVER_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec4 v_rgba; flat in float v_gid; out vec4 color;
uniform vec4 xf; uniform vec2 size;
uniform sampler2D gdata; uniform sampler2D field;
uniform int mode;                       // 0: no per-pixel shade, 1: field + movers, 2: all in shade (the sun down)
uniform int hasField;
uniform vec3 eye, camR, camU, camF, persp;   // persp: s, cx, cy (screen = c + s X / Z)
uniform vec4 fA; uniform vec4 fB; uniform vec2 fN;   // field: (cx, cz, ux, uz), (umax, vmin, ds, eps), (nu, nv)
uniform vec3 sunL; uniform int nCast; uniform vec4 castA[16]; uniform vec4 castB[16];
uniform int nLamp; uniform vec4 lampP[4]; uniform vec3 lampC[4];
vec4 gd(int k) { return texelFetch(gdata, ivec2(k % 1024, k / 1024), 0); }
float fieldAt(vec2 xz) {
  vec2 d = xz - fA.xy;
  float u = dot(d, fA.zw), v = dot(d, vec2(-fA.w, fA.z));
  float fi = (fB.x - u) / fB.z, fj = (v - fB.y) / fB.z;
  float i = clamp(floor(fi), 0.0, fN.x - 2.0), j = clamp(floor(fj), 0.0, fN.y - 2.0);
  float a = clamp(fi - i, 0.0, 1.0), b = clamp(fj - j, 0.0, 1.0);
  ivec2 k = ivec2(int(i), int(j));
  float d00 = texelFetch(field, k, 0).r, d10 = texelFetch(field, k + ivec2(1, 0), 0).r;
  float d01 = texelFetch(field, k + ivec2(0, 1), 0).r, d11 = texelFetch(field, k + ivec2(1, 1), 0).r;
  return mix(mix(d00, d10, a), mix(d01, d11, a), b);
}
// distance from the ray P + s L (s >= 0) to the segment A B, and the segment's parameter there
vec2 raySeg(vec3 P, vec3 L, vec3 A, vec3 B) {
  vec3 v = B - A; float c = max(dot(v, v), 1e-9);
  float t = clamp(dot(P - A, v) / c, 0.0, 1.0), s = 0.0;
  for (int it = 0; it < 3; it++) { s = max(0.0, dot(A + v * t - P, L)); t = clamp(dot(P + L * s - A, v) / c, 0.0, 1.0); }
  return vec2(length(P + L * s - (A + v * t)), t);
}
void main() {
  if (v_gid < 0.0 || mode == 0) { color = v_rgba; return; }
  int g = int(v_gid) * 4;
  vec4 G0 = gd(g), G1 = gd(g + 1), G2 = gd(g + 2), G3 = gd(g + 3);   // A B C gx | gz k0 ex ez | shade rgb, base r | base g b
  vec2 fc = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 dp = (fc - xf.yz) / xf.x;
  vec3 D = camF + ((dp.x - persp.y) / persp.x) * camR - ((dp.y - persp.z) / persp.x) * camU;
  float k2 = -(G0.x * D.x * D.x + G0.y * D.x * D.z + G0.z * D.z * D.z), k1 = D.y - G0.w * D.x - G1.x * D.z, k0 = G1.y;
  float t;
  if (abs(k2) < 1e-9 * abs(k1)) t = -k0 / k1;
  else {
    float disc = k1 * k1 - 4.0 * k2 * k0;
    if (disc < 0.0) t = -k1 / (2.0 * k2);
    else {
      float q = -0.5 * (k1 + (k1 >= 0.0 ? 1.0 : -1.0) * sqrt(disc)), r1 = q / k2, r2 = k0 / q;
      // the hit nearer the patch (its local origin, inside it): the other one is on its sheet curve extended
      vec2 h1 = G1.zw + r1 * D.xz, h2 = G1.zw + r2 * D.xz;
      t = (r1 > 0.0 && (dot(h1, h1) < dot(h2, h2) || r2 <= 0.0)) ? r1 : r2;
    }
  }
  vec3 P = eye + max(t, 0.0) * D;
  // the pixel's footprint on the ground (world units): the antialiasing width of the movers' and lamps' distances (no derivative
  // inside a loop: that made WebGPU's compiler run every iteration)
  vec3 fP = fwidth(P);
  float pw = max(length(fP), 1e-4);
  float sh = 0.0;
  if (hasField == 1) { float fd = fieldAt(P.xz); sh = clamp((fd - fB.w) / max(fwidth(fd), 1e-4) + 0.5, 0.0, 1.0); }
  int cm = int(G3.z), lm = int(G3.w);   // the movers and lamps that can reach this piece (plan.js reachOf)
  for (int i = 0; i < 16; i++) {
    if (i >= nCast) break;
    if (((cm >> i) & 1) == 0) continue;
    vec2 dr = raySeg(P, sunL, castA[i].xyz, castB[i].xyz);
    float dd = dr.x - mix(castA[i].w, castB[i].w, dr.y);
    sh = max(sh, clamp(0.5 - dd / pw, 0.0, 1.0));
  }
  if (mode == 2) sh = 1.0;
  float best = 0.0; vec3 lc = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    if (i >= nLamp) break;
    if (((lm >> i) & 1) == 0) continue;
    float dl = length(P - lampP[i].xyz) / lampP[i].w, w = pw / lampP[i].w;
    float lv = 0.22 * clamp((1.0 - dl) / w + 0.5, 0.0, 1.0) + 0.26 * clamp((0.66 - dl) / w + 0.5, 0.0, 1.0) + 0.27 * clamp((0.33 - dl) / w + 0.5, 0.0, 1.0);
    if (lv > best) { best = lv; lc = lampC[i]; }
  }
  vec3 shadeC = mix(G2.xyz, vec3(G2.w, G3.xy) * lc, best);
  vec3 ground = mix(v_rgba.rgb, shadeC, sh);
  color = vec4(ground, v_rgba.a);
}`;
// The sky: a vertical gradient (stops at g0, the 0.75 point, g1; clamped beyond, as a canvas gradient), the sun's glow (radial
// alpha 0.45 -> 0 from 0.8 r to 6 r, inside its square) and disc, in design px.
const SKY_VS = `#version 300 es
in vec2 pos; out vec2 v_px;
void main() { v_px = pos; gl_Position = vec4(pos, 0.999999, 1.0); }`;
const SKY_FS = `#version 300 es
precision highp float;
in vec2 v_px;
uniform vec4 xf; uniform vec2 size;
uniform vec3 zen, mid, hor, sunc; uniform vec2 gy; uniform vec3 sun;   // sun: x, y, r (r = 0: none)
out vec4 color;
void main() {
  vec2 c = vec2((v_px.x + 1.0) * 0.5 * size.x, (1.0 - v_px.y) * 0.5 * size.y);   // canvas px
  vec2 d = vec2((c.x - xf.y) / xf.x, (c.y - xf.z) / xf.x);                       // design px
  float t = clamp((d.y - gy.x) / (gy.y - gy.x), 0.0, 1.0);
  vec3 col = t < 0.75 ? mix(zen, mid, t / 0.75) : mix(mid, hor, (t - 0.75) / 0.25);
  if (sun.z > 0.0) {
    vec2 q = d - sun.xy;
    if (abs(q.x) <= sun.z * 6.0 && abs(q.y) <= sun.z * 6.0) {
      float k = clamp((length(q) - sun.z * 0.8) / (sun.z * 5.2), 0.0, 1.0);
      col = mix(col, sunc, 0.45 * (1.0 - k));
    }
    float px = 1.0 / xf.x, dd = length(q) - sun.z;   // the disc, antialiased over a canvas pixel
    col = mix(col, sunc, clamp(0.5 - dd / px, 0.0, 1.0));
  }
  color = vec4(col, 1.0);
}`;

// SKIN FADES (plan.js): the atlas' passes and the fade's cover. QUAD: a full-target quad (scissored to a tile) in one color (the
// mask where the stencil holds a skin). BLUR: one Gaussian pass along `dir` with sigma (texels) inside the scissored tile. FADE: the
// cover of a fade: its color at alpha x (1 - the blurred mask at the fragment moved back by the fade's offset, map: tile = S p + o).
const QUAD_FS = `#version 300 es
precision highp float;
uniform vec4 col; out vec4 color;
void main() { color = col; }`;
const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D src; uniform vec2 dir; uniform float sigma;
out vec4 color;
void main() {
  vec2 p = gl_FragCoord.xy;
  int r = int(ceil(3.0 * sigma));
  float s = 0.0, w = 0.0, k = -0.5 / max(sigma * sigma, 1e-4);
  for (int i = -12; i <= 12; i++) {
    if (i < -r || i > r) continue;
    float g = exp(k * float(i * i));
    s += g * texelFetch(src, ivec2(p + dir * float(i)), 0).r; w += g;
  }
  color = vec4(s / w, 0.0, 0.0, 1.0);
}`;
// DERIVE (plan.js: ONE MASK RASTER PER PART): a derived tile's first blur pass, along x, reading its source's raw mask in the same
// texture: each coarse texel the mean of its footprint there (R source texels wide: n x n bilinear samples, n = ceil(R / 2) up to 4),
// then the Gaussian along x as BLUR. from: (R, ox, oy, n): source GL px = R coarse GL px + (ox, oy)
const DERIVE_FS = `#version 300 es
precision highp float;
uniform sampler2D src; uniform float sigma; uniform vec4 from; uniform float atlas;
out vec4 color;
void main() {
  vec2 p = gl_FragCoord.xy;
  int r = int(ceil(3.0 * sigma)), n = int(from.w);
  float R = from.x, s = 0.0, w = 0.0, k = -0.5 / max(sigma * sigma, 1e-4), fn = float(n);
  for (int i = -12; i <= 12; i++) {
    if (i < -r || i > r) continue;
    vec2 c = (p + vec2(float(i), 0.0)) * R + from.yz;
    float a = 0.0;
    for (int u = 0; u < 4; u++) { if (u >= n) break; for (int v = 0; v < 4; v++) { if (v >= n) break;
      a += texture(src, (c + R * ((vec2(float(u), float(v)) + 0.5) / fn - 0.5)) / atlas).r; } }
    float g = exp(k * float(i * i));
    s += g * a / (fn * fn); w += g;
  }
  color = vec4(s / w, 0.0, 0.0, 1.0);
}`;
const FADE_VS = `#version 300 es
in vec3 pz; in vec4 rgba; in vec3 map;
uniform vec4 xf; uniform vec2 size;
out vec4 v_rgba; flat out vec3 v_map;
void main() {
  vec2 p = vec2(xf.x * pz.x + xf.y, xf.x * pz.y + xf.z);
  gl_Position = vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, pz.z, 1.0);
  v_rgba = rgba; v_map = map;
}`;
const FADE_FS = `#version 300 es
precision highp float;
in vec4 v_rgba; flat in vec3 v_map; out vec4 color;
uniform vec4 xf; uniform vec2 size; uniform sampler2D mask; uniform float atlas; uniform float top;
void main() {
  vec2 fc = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 dp = (fc - xf.yz) / xf.x;                 // design px
  vec2 t = v_map.x * dp + v_map.yz;              // its tile's texels (y down), the offset folded in
  float a = v_rgba.a * (1.0 - texture(mask, vec2(t.x / atlas, (top - t.y) / atlas)).r);
  if (a < 0.001) discard;                         // (nothing to blend: most of a skin; its winding is cleared after, plan.js G.clear)
  color = vec4(v_rgba.rgb, a);
}`;

// the BORDER BANDS per pixel (plan.js BAND_STRIDE, illusionRender.js `borderBands`): d the distance from the fragment to the band's
// front arc (the ring's exact image as a rational function of its angle, plan.js BAND_STRIDE: any ring, crossing the eye's plane
// too; sampled, the nearest refined: its ends give round ends; a closed form of an ellipse's nearest point (Chatfield's iteration)
// failed on the knee rings seen edge-on, images 110 x 1 px), the band 2 w wide blurred by sigma across it, cut
// by the other border arc along the bisector, blurred by sigma across the bisector ((d' - d) / 2 as its distance, right only for
// parallel arcs, blurred the cut too wide where the knee's two ring images meet at an angle: a dip between its bands)
const BAND_VS = `#version 300 es
in vec3 pz; in vec4 rgba; in vec4 A0; in vec4 A1; in vec3 A2; in vec4 B0; in vec4 B1; in vec3 B2; in vec2 ws; in float bid;
uniform vec4 xf; uniform vec2 size;
out vec4 v_rgba; flat out vec4 v_A0; flat out vec4 v_A1; flat out vec3 v_A2; flat out vec4 v_B0; flat out vec4 v_B1; flat out vec3 v_B2; flat out vec2 v_ws; flat out float v_bid;
void main() {
  vec2 p = vec2(xf.x * pz.x + xf.y, xf.x * pz.y + xf.z);
  gl_Position = vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, pz.z, 1.0);
  v_rgba = rgba; v_A0 = A0; v_A1 = A1; v_A2 = A2; v_B0 = B0; v_B1 = B1; v_B2 = B2; v_ws = ws; v_bid = bid;
}`;
export const BAND_GLSL = `
float erfA(float x) {   // (Abramowitz-Stegun 7.1.26: within 1.5e-7)
  float s = x < 0.0 ? -1.0 : 1.0; x = abs(x);
  float t = 1.0 / (1.0 + 0.3275911 * x);
  return s * (1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x));
}
float Phi(float x) { return 0.5 + 0.5 * erfA(x * 0.70710678); }
vec2 arcPt(vec4 P0, vec4 P1, vec3 P2, float t) { vec3 v = vec3(1.0, cos(t), sin(t)); return vec2(dot(P0.xyz, v), dot(P1.xyz, v)) / dot(P2, v); }
vec3 arcNearT(vec2 q, vec4 P0, vec4 P1, vec3 P2) {   // (the arc's nearest point and its angle: sampled 17 times, then Gauss-Newton within the best sample's neighbors)
  float lo = P0.w, hi = P1.w, dt = (hi - lo) / 16.0, best = 1e30, bt = lo;
  for (int i = 0; i <= 16; i++) { float t = lo + dt * float(i); vec2 e = arcPt(P0, P1, P2, t) - q; float e2 = dot(e, e); if (e2 < best) { best = e2; bt = t; } }
  float t = bt, t0 = max(lo, bt - dt), t1 = min(hi, bt + dt);
  for (int k = 0; k < 4; k++) {
    vec3 v = vec3(1.0, cos(t), sin(t)), dv = vec3(0.0, -v.z, v.y);
    vec2 N = vec2(dot(P0.xyz, v), dot(P1.xyz, v)), dN = vec2(dot(P0.xyz, dv), dot(P1.xyz, dv));
    float D = dot(P2, v), dD = dot(P2, dv);
    vec2 p = N / D, dp = (dN * D - N * dD) / (D * D), e = p - q;
    t = clamp(t - dot(e, dp) / max(dot(dp, dp), 1e-12), t0, t1);
  }
  vec2 e = arcPt(P0, P1, P2, t) - q;
  if (dot(e, e) > best) t = bt;
  return vec3(arcPt(P0, P1, P2, t), t);
}
vec2 arcNear(vec2 q, vec4 P0, vec4 P1, vec3 P2) { return arcNearT(q, P0, P1, P2).xy; }`;
const BAND_FS = `#version 300 es
precision highp float;
in vec4 v_rgba; flat in vec4 v_A0; flat in vec4 v_A1; flat in vec3 v_A2; flat in vec4 v_B0; flat in vec4 v_B1; flat in vec3 v_B2; flat in vec2 v_ws; flat in float v_bid; out vec4 color;
uniform vec4 xf; uniform vec2 size; uniform sampler2D mask; uniform highp sampler2D rec; uniform float atlas; uniform float top;
${BAND_GLSL}
// (a part's fade over c at design px dp, as FADE_FS: C its color and alpha, M its map, R its tile's texel rect)
vec3 fadeOver(vec3 c, vec4 C, vec4 M, vec4 R, vec2 dp) {
  if (C.a <= 0.0) return c;
  vec2 t = clamp(M.x * dp + M.yz, R.xy, R.zw);
  return mix(c, C.rgb, C.a * (1.0 - texture(mask, vec2(t.x / atlas, (top - t.y) / atlas)).r));
}
// (the band's color: the weighted mean of its parts AS RENDERED here (plan.js RECIPE_W), else its flat color)
vec3 bandColor(vec2 dp, float sd, float sw) {
  if (v_bid < -0.5) return v_rgba.rgb;   // (no recipe; int() truncates toward 0: -1 made row 0, another band's)
  int row = int(floor(v_bid + 0.5));
  vec3 sum = vec3(0.0); float ws = 0.0;
  for (int s = 0; s < 3; s++) {
    int b = s * 7;
    vec4 T = texelFetch(rec, ivec2(b, row), 0);
    if (T.w <= 0.0) continue;
    vec3 c = fadeOver(T.rgb, texelFetch(rec, ivec2(b + 1, row), 0), texelFetch(rec, ivec2(b + 2, row), 0), texelFetch(rec, ivec2(b + 3, row), 0), dp);
    c = fadeOver(c, texelFetch(rec, ivec2(b + 4, row), 0), texelFetch(rec, ivec2(b + 5, row), 0), texelFetch(rec, ivec2(b + 6, row), 0), dp);
    // (weighted by the part's PRESENCE here: its mask (outline + ring continuations, blurred) at the fragment itself (2026-12-10,
    // the user: a light fade on the knee ending on an almost straight line, past where fades reach: pos 45, 99, -53, yaw 131,
    // pitch -10, zoom 1.82, flex 96). A band reaches past its parts' outlines; read there, a part's mask is 0 and its fades show
    // in full, ending on its outline's line. A part absent at a pixel is not rendered there and takes no share)
    // (and by its SIDE (plan.js recipe): even on the border, its share falling off across the arc to its neighbor's side over the
    // band's width: a CROSSFADE, so a part extrapolated past its border (its ring's straight continuation) shows only near it)
    vec4 P = texelFetch(rec, ivec2(21 + s, row), 0);
    float m = 1.0, wh = abs(P.w);
    if (wh > 0.5 && wh < 2.5) {
      vec4 R = texelFetch(rec, ivec2(wh > 1.5 ? b + 6 : b + 3, row), 0);
      vec2 t = clamp(P.x * dp + P.yz, R.xy, R.zw);
      m = texture(mask, vec2(t.x / atlas, (top - t.y) / atlas)).r;
    }
    if (wh > 0.5) m *= Phi(sign(P.w) * sd / sw);
    float k = T.w * (m + 1e-3);
    sum += k * c; ws += k;
  }
  return ws > 0.0 ? sum / ws : v_rgba.rgb;
}
void main() {
  vec2 fc = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y), dp = (fc - xf.yz) / xf.x;   // design px
  vec3 nA = arcNearT(dp, v_A0, v_A1, v_A2);
  vec2 uA = dp - nA.xy;
  float d = length(uA), w = v_ws.x, sg = max(v_ws.y, 1e-6);
  float v = Phi((w - d) / sg) - Phi((-w - d) / sg);
  if (v_B1.w >= v_B0.w) {   // (the cut: x the distance to the bisector d' = d, (d' - d) / |grad d' - grad d|, exact for straight arcs at any angle)
    vec2 uB = dp - arcNear(dp, v_B0, v_B1, v_B2);
    float d2 = length(uB), x = (d2 - d) / max(length(uB / max(d2, 1e-6) - uA / max(d, 1e-6)), 0.05);
    v *= Phi(x / sg);
  }
  float a = v_rgba.a * v;
  // (nothing to blend: alpha 0, NOT discard (2026-12-10, measured): a shader that may discard keeps the GPU from testing the stencil
  // before it runs, so every pixel of the band's box ran this shader, off the skin too: 1.6 -> 0.54 ms close up. Blending alpha 0
  // leaves the pixel as it was)
  if (a < 0.001) { color = vec4(0.0); return; }
  // (the signed distance across the arc: along its left normal at the nearest point (continuous past its ends))
  vec3 av = vec3(1.0, cos(nA.z), sin(nA.z)), adv = vec3(0.0, -av.z, av.y);
  vec2 aN = vec2(dot(v_A0.xyz, av), dot(v_A1.xyz, av)), adN = vec2(dot(v_A0.xyz, adv), dot(v_A1.xyz, adv));
  float aD = dot(v_A2, av), adD = dot(v_A2, adv);
  vec2 tg = (adN * aD - aN * adD) / (aD * aD), nl = vec2(-tg.y, tg.x) / max(length(tg), 1e-12);
  color = vec4(bandColor(dp, dot(uA, nl), max(0.5 * w, 1e-3)), a);
}`;

function program(gl, vs, fs) {
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
  return { p, u, attr: (name) => gl.getAttribLocation(p, name) };
}

export const gpuTiming = { on: false, sums: {}, frames: 0 };   // (per-pass GPU ms summed over `frames` (tools); see render)
export function createWebGL2(canvas, { preserveDrawingBuffer = false } = {}) {
  // alpha: the MSAA resolve (blit) needs the canvas buffer in the same format as the target (RGBA8); every pixel written is opaque
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, depth: false, stencil: false, preserveDrawingBuffer, powerPreference: 'high-performance' });
  if (!gl) return null;
  const samples = Math.min(8, gl.getParameter(gl.MAX_SAMPLES));
  const stencilP = program(gl, STENCIL_VS, STENCIL_FS), coverP = program(gl, COVER_VS, COVER_FS), skyP = program(gl, SKY_VS, SKY_FS);
  const quadP = program(gl, SKY_VS, QUAD_FS), blurP = program(gl, SKY_VS, BLUR_FS), deriveP = program(gl, SKY_VS, DERIVE_FS), fadeP = program(gl, FADE_VS, FADE_FS), bandP = program(gl, BAND_VS, BAND_FS);
  // the fades' atlas: A (the masks, then blurred) with a stencil, B (the blur's middle step); made at the first fade
  let atlasA = null, atlasB = null, atlasFbA = null, atlasFbB = null, atlasFbM = null;
  const atlasTex = () => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, ATLAS, ATLAS);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const makeAtlas = () => {
    atlasA = atlasTex(); atlasB = atlasTex();
    const ds = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, ds);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, ATLAS, ATLAS);
    atlasFbA = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, atlasFbA);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, atlasA, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, ds);
    atlasFbB = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, atlasFbB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, atlasB, 0);
    // (the MASKS ANTIALIASED (2026-12-10, the user: the edge fades ebbed like waves as the camera turned): a mask is a few device
    // px a texel; rasterized one sample a texel its edges stepped a whole texel as they slid across the grid, and the blur turned
    // the steps into ripples running along the edges. Now drawn MULTISAMPLED (curves by alpha-to-coverage, as the main pass), then
    // resolved into A: coverage in MASK_SAMPLES steps. A stencil-only buffer: the masks need no depth)
    atlasMs = Math.min(MASK_SAMPLES, gl.getParameter(gl.MAX_SAMPLES));
    atlasMc = gl.createRenderbuffer(); atlasMst = gl.createRenderbuffer();
    atlasFbM = gl.createFramebuffer();
  };
  // (THE MULTISAMPLED MASK BUFFER ONLY AS TALL AS THE TILES (2026-12-10, measured): ANGLE's D3D11 resolve takes the WHOLE buffer
  // whatever the blit's rectangle, so a 2048 x 2048 4x buffer cost ~2 ms a frame to resolve and slowed the blur after it, the
  // tiles using a quarter of it. Now it holds the atlas' top `atlasMh` rows (256-row steps): grown at once when the tiles need
  // more, shrunk when they used under half of it for 30 frames. Same pixels)
  let atlasMs = 4, atlasMc = null, atlasMst = null, atlasMh = 0, atlasLow = 0;
  const sizeMasks = (rows) => {
    const want = Math.min(ATLAS, Math.ceil(rows / 256) * 256);
    if (want <= atlasMh) { atlasLow = want <= atlasMh / 2 ? atlasLow + 1 : 0; if (atlasLow < 30) return; }
    atlasMh = want; atlasLow = 0;
    gl.bindRenderbuffer(gl.RENDERBUFFER, atlasMc);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, atlasMs, gl.R8, ATLAS, atlasMh);
    gl.bindRenderbuffer(gl.RENDERBUFFER, atlasMst);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, atlasMs, gl.STENCIL_INDEX8, ATLAS, atlasMh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, atlasFbM);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, atlasMc);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.STENCIL_ATTACHMENT, gl.RENDERBUFFER, atlasMst);
  };
  // buffers and vertex arrays
  const sBuf = gl.createBuffer(), cBuf = gl.createBuffer(), qBuf = gl.createBuffer();
  const sVao = gl.createVertexArray();
  gl.bindVertexArray(sVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, sBuf);
  gl.enableVertexAttribArray(stencilP.attr('pos')); gl.vertexAttribPointer(stencilP.attr('pos'), 2, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(stencilP.attr('uvm')); gl.vertexAttribPointer(stencilP.attr('uvm'), 3, gl.FLOAT, false, 20, 8);
  const cVao = gl.createVertexArray();
  gl.bindVertexArray(cVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, cBuf);
  gl.enableVertexAttribArray(coverP.attr('pos')); gl.vertexAttribPointer(coverP.attr('pos'), 2, gl.FLOAT, false, 32, 0);
  gl.enableVertexAttribArray(coverP.attr('z')); gl.vertexAttribPointer(coverP.attr('z'), 1, gl.FLOAT, false, 32, 8);
  gl.enableVertexAttribArray(coverP.attr('rgba')); gl.vertexAttribPointer(coverP.attr('rgba'), 4, gl.FLOAT, false, 32, 12);
  gl.enableVertexAttribArray(coverP.attr('gid')); gl.vertexAttribPointer(coverP.attr('gid'), 1, gl.FLOAT, false, 32, 28);
  const fBuf = gl.createBuffer(), fVao = gl.createVertexArray();
  gl.bindVertexArray(fVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, fBuf);
  {
    const st = FADE_STRIDE * 4, at = (n, k, off) => { const l = fadeP.attr(n); if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, gl.FLOAT, false, st, off); } };
    at('pz', 3, 0); at('rgba', 4, 12); at('map', 3, 28);
  }
  const bBuf = gl.createBuffer(), bVao = gl.createVertexArray();
  gl.bindVertexArray(bVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, bBuf);
  {
    const st = BAND_STRIDE * 4, at = (n, k, off) => { const l = bandP.attr(n); if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, gl.FLOAT, false, st, off); } };
    at('pz', 3, 0); at('rgba', 4, 12); at('A0', 4, 28); at('A1', 4, 44); at('A2', 3, 60); at('B0', 4, 72); at('B1', 4, 88); at('B2', 3, 104); at('ws', 2, 116); at('bid', 1, 124);
  }
  const qVao = gl.createVertexArray();
  gl.bindVertexArray(qVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, qBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(skyP.attr('pos')); gl.vertexAttribPointer(skyP.attr('pos'), 2, gl.FLOAT, false, 8, 0);
  gl.bindVertexArray(null);
  // the MSAA target
  let fbo = null, colorRb = null, dsRb = null, fw = 0, fh = 0;
  const target = (w, h) => {
    if (fbo && w === fw && h === fh) return;
    if (fbo) { gl.deleteFramebuffer(fbo); gl.deleteRenderbuffer(colorRb); gl.deleteRenderbuffer(dsRb); }
    fw = w; fh = h;
    colorRb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, colorRb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
    dsRb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, dsRb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH24_STENCIL8, w, h);
    fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colorRb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, dsRb);
  };
  const frame = createFramePlanner({ skins: true });
  // per-pixel ground: the pieces' data (RGBA32F, 1024 texels a row, 4 per piece) and the shade field (R32F, nu x nv)
  const texOf = () => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const gTex = texOf(), fTex = texOf(), recTex = texOf();
  let recRows = 0;
  let gRows = 0, fieldOf = null, fieldV = -1, gBuf = new Float32Array(0);
  const ca = new Float32Array(64), cb = new Float32Array(64), lp = new Float32Array(16), lcol = new Float32Array(12);
  const groundUniforms = (F, ground) => {
    const u = coverP.u, pix = !!F.pixelGround && light.on;
    gl.uniform1i(u.mode, !pix ? 0 : light.dir.y <= 0 || (F.field && F.field.all) ? 2 : 1);
    if (!pix) return;
    // the pieces' data
    const rows = Math.max(1, Math.ceil((ground.n * 4) / 1024));
    if (gBuf.length < rows * 1024 * 4) gBuf = new Float32Array(rows * 1024 * 4);
    gBuf.set(ground.data.subarray(0, ground.n * 16));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, gTex);
    if (rows > gRows) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1024, rows, 0, gl.RGBA, gl.FLOAT, gBuf.subarray(0, rows * 1024 * 4)); gRows = rows; }
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, rows, gl.RGBA, gl.FLOAT, gBuf.subarray(0, rows * 1024 * 4));
    gl.uniform1i(u.gdata, 0);
    // the field (re-uploaded when it changes: a rebuild, an edit's sweep lines)
    const Fd = F.field, grid = Fd && Fd.grid;
    gl.uniform1i(u.hasField, grid ? 1 : 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, fTex);
    if (grid && (fieldOf !== Fd || fieldV !== Fd.version)) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, grid.nu, grid.nv, 0, gl.RED, gl.FLOAT, grid.depth);
      fieldOf = Fd; fieldV = Fd.version;
    }
    gl.uniform1i(u.field, 1);
    if (grid) { gl.uniform4f(u.fA, grid.cx, grid.cz, grid.ux, grid.uz); gl.uniform4f(u.fB, grid.umax, grid.vmin, grid.ds, grid.eps); gl.uniform2f(u.fN, grid.nu, grid.nv); }
    const E = F.camPos, B = F.basis, P = F.persp;
    gl.uniform3f(u.eye, E.x, E.y, E.z);
    gl.uniform3f(u.camR, B.right.x, B.right.y, B.right.z); gl.uniform3f(u.camU, B.up.x, B.up.y, B.up.z); gl.uniform3f(u.camF, B.forward.x, B.forward.y, B.forward.z);
    gl.uniform3f(u.persp, P.s, P.cx, P.cy);
    const L = light.dir;
    gl.uniform3f(u.sunL, L.x, L.y, L.z);
    const C = F.casters.slice(0, 16);
    C.forEach((c, i) => { ca.set([c.a.x, c.a.y, c.a.z, c.r], 4 * i); cb.set([c.b.x, c.b.y, c.b.z, c.r], 4 * i); });
    gl.uniform1i(u.nCast, C.length);
    if (u['castA[0]']) { gl.uniform4fv(u['castA[0]'], ca); gl.uniform4fv(u['castB[0]'], cb); }
    const Lm = (F.lamps || []).slice(0, 4);
    Lm.forEach((l, i) => { lp.set([l.pos.x, l.pos.y, l.pos.z, l.radius], 4 * i); lcol.set(l.color.map((v) => v / 255), 3 * i); });
    gl.uniform1i(u.nLamp, Lm.length);
    if (u['lampP[0]']) { gl.uniform4fv(u['lampP[0]'], lp); gl.uniform3fv(u['lampC[0]'], lcol); }
    gl.activeTexture(gl.TEXTURE0);
  };

  // (PER-PASS GPU TIMES (`gpuTiming`, tools): a TIME_ELAPSED query per pass, read back frames later (only after the page returns to
  // its event loop: a tool must yield between frames); off: nothing)
  const tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let qOpen = null;
  const qPend = [];
  const gt = (name) => {
    if (!gpuTiming.on || !tq) return;
    if (qOpen) { gl.endQuery(tq.TIME_ELAPSED_EXT); qPend.push(qOpen); qOpen = null; }
    if (name) { const q = gl.createQuery(); gl.beginQuery(tq.TIME_ELAPSED_EXT, q); qOpen = { q, name }; }
  };
  const gtCollect = () => {
    while (qPend.length && gl.getQueryParameter(qPend[0].q, gl.QUERY_RESULT_AVAILABLE)) {
      const { q, name } = qPend.shift();
      if (!gl.getParameter(tq.GPU_DISJOINT_EXT)) { const S = gpuTiming.sums; S[name] = (S[name] || 0) + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; if (name === 'resolve') gpuTiming.frames++; }
      gl.deleteQuery(q);
    }
  };
  function render(F, { darkMode = false } = {}) {
    if (tq && (gpuTiming.on || qPend.length)) gtCollect();
    const t0 = performance.now();
    const W = canvas.width, H = canvas.height, fit = F.fit;
    const xf = [fit, W / 2 - (fit * DESIGN_WIDTH) / 2, H / 2 - (fit * DESIGN_HEIGHT) / 2, 0];
    const plan = F.plan || frame.plan(F);   // (F.plan: planned by the frame worker, illusion/frameWorker.js)
    const t1 = performance.now();
    const { sSink, cSink, fSink } = plan;
    gl.bindBuffer(gl.ARRAY_BUFFER, sBuf);
    gl.bufferData(gl.ARRAY_BUFFER, sSink.f.subarray(0, sSink.n * 5), gl.STREAM_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, cBuf);
    gl.bufferData(gl.ARRAY_BUFFER, cSink.f.subarray(0, cSink.n * 8), gl.STREAM_DRAW);
    if (fSink.n) { gl.bindBuffer(gl.ARRAY_BUFFER, fBuf); gl.bufferData(gl.ARRAY_BUFFER, fSink.f.subarray(0, fSink.n * FADE_STRIDE), gl.STREAM_DRAW); }
    if (plan.bSink.n) { gl.bindBuffer(gl.ARRAY_BUFFER, bBuf); gl.bufferData(gl.ARRAY_BUFFER, plan.bSink.f.subarray(0, plan.bSink.n * BAND_STRIDE), gl.STREAM_DRAW); }
    gt('masks');
    if (plan.masks.length) {   // the fades' masks into the atlas, blurred
      if (!atlasA) makeAtlas();
      let used = 0;
      for (const M of plan.masks) used = Math.max(used, M.tile[1] + M.tile[3]);
      used = Math.min(ATLAS, used + 2);
      sizeMasks(used);
      // (the tiles live in GL rows [mh - used, mh) of the buffer AND of the atlas textures (texel row y from the top at GL row mh - y;
      // the fades and bands read it so: uniform `top`): a resolving blit must copy a rectangle onto the same rectangle (WebGL2), and
      // the rows only move by whole 256s, so the rasterization is the same)
      const mh = atlasMh;
      gl.bindFramebuffer(gl.FRAMEBUFFER, atlasFbM);
      gl.viewport(0, 0, ATLAS, mh);
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.SCISSOR_TEST);
      const sc = (M) => gl.scissor(M.tile[0], mh - M.tile[1] - M.tile[3], M.tile[2], M.tile[3]);
      for (const M of plan.masks) {
        sc(M);
        gl.colorMask(true, true, true, true); gl.stencilMask(0xff); gl.clearColor(0, 0, 0, 0); gl.clearStencil(0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
        for (const r of [M.skin, M.exempt]) {   // each a nonzero fill of 1 (apart: their loops may turn either way)
          if (r[1] <= r[0]) continue;
          gl.enable(gl.STENCIL_TEST);
          gl.useProgram(stencilP.p); gl.bindVertexArray(sVao);
          gl.uniform4f(stencilP.u.xf, M.xf[0], M.xf[1], M.xf[2], 0); gl.uniform2f(stencilP.u.size, ATLAS, mh);
          gl.colorMask(false, false, false, false);
          gl.stencilFunc(gl.ALWAYS, 0, 0xff);
          gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.INCR_WRAP); gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.DECR_WRAP);
          gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
          gl.drawArrays(gl.TRIANGLES, r[0], r[1] - r[0]);
          gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
          gl.colorMask(true, true, true, true);
          gl.useProgram(quadP.p); gl.bindVertexArray(qVao); gl.uniform4f(quadP.u.col, 1, 1, 1, 1);
          gl.stencilFunc(gl.NOTEQUAL, 0, 0xff); gl.stencilOp(gl.KEEP, gl.ZERO, gl.ZERO);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
          gl.disable(gl.STENCIL_TEST);
        }
      }
      // (resolved into A: the rows the tiles use, scissor off (it clips a blit too))
      gl.disable(gl.SCISSOR_TEST);
      gt('maskResolve');
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, atlasFbM); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, atlasFbA);
      gl.blitFramebuffer(0, mh - used, ATLAS, mh, 0, mh - used, ATLAS, mh, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.enable(gl.SCISSOR_TEST);
      gt('blur');
      gl.bindVertexArray(qVao); gl.activeTexture(gl.TEXTURE0);
      const sb = (M) => gl.scissor(M.blur[0], mh - M.blur[1] - M.blur[3], M.blur[2], M.blur[3]);   // (the blurred texels)
      for (const [fb, tex, dx, dy] of [[atlasFbB, atlasA, 1, 0], [atlasFbA, atlasB, 0, 1]]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.useProgram(blurP.p); gl.uniform1i(blurP.u.src, 0); gl.uniform2f(blurP.u.dir, dx, dy);
        for (const M of plan.masks) { if (dx && M.from) continue; sb(M); gl.uniform1f(blurP.u.sigma, M.sigma); gl.drawArrays(gl.TRIANGLES, 0, 6); }
        if (dx) {   // (the derived tiles: their footprints in the source's raw mask, then along x; GL y runs up: oy flipped)
          gl.useProgram(deriveP.p); gl.uniform1i(deriveP.u.src, 0); gl.uniform1f(deriveP.u.atlas, ATLAS);
          for (const M of plan.masks) {
            if (!M.from) continue;
            const [R, ox, oy] = M.from;
            sb(M); gl.uniform1f(deriveP.u.sigma, M.sigma); gl.uniform4f(deriveP.u.from, R, ox, mh * (1 - R) - oy, Math.min(4, Math.max(1, Math.ceil(R / 2))));
            gl.drawArrays(gl.TRIANGLES, 0, 6);
          }
        }
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.disable(gl.SCISSOR_TEST);
    }
    gt('clear+sky');
    target(W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, W, H);
    const bg = darkMode ? 0 : 1;
    gl.clearColor(bg, bg, bg, 1); gl.clearDepth(1); gl.clearStencil(0);
    gl.depthMask(true); gl.stencilMask(0xff); gl.colorMask(true, true, true, true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    if (F.sky) {
      const P = F.skyP || skyParams(F.view, { projectPoint: F.projectPoint, camPos: F.camPos, forward: F.forward, light, sunDisc: F.sky.sunDisc });   // (skyP: from the frame worker)
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST);
      gl.useProgram(skyP.p);
      gl.uniform4fv(skyP.u.xf, xf); gl.uniform2f(skyP.u.size, W, H);
      gl.uniform3fv(skyP.u.zen, P.zenith.map((v) => v / 255)); gl.uniform3fv(skyP.u.mid, P.mid.map((v) => v / 255)); gl.uniform3fv(skyP.u.hor, P.horizon.map((v) => v / 255));
      gl.uniform2f(skyP.u.gy, P.g0, P.g1);
      if (P.sun) { gl.uniform3f(skyP.u.sun, P.sun.x, P.sun.y, P.sun.r); gl.uniform3fv(skyP.u.sunc, P.sun.color.map((v) => v / 255)); } else gl.uniform3f(skyP.u.sun, 0, 0, 0);
      gl.bindVertexArray(qVao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    gl.enable(gl.STENCIL_TEST);
    gl.useProgram(stencilP.p); gl.uniform4fv(stencilP.u.xf, xf); gl.uniform2f(stencilP.u.size, W, H);
    gl.useProgram(coverP.p); gl.uniform4fv(coverP.u.xf, xf); gl.uniform2f(coverP.u.size, W, H);
    groundUniforms(F, plan.ground);
    const winding = (r, mask) => {   // count the winding of stencil triangles r = [a, b) into the stencil bits `mask`
      if (r[1] <= r[0]) return;
      gl.useProgram(stencilP.p); gl.bindVertexArray(sVao);
      gl.colorMask(false, false, false, false); gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.stencilMask(mask); gl.stencilFunc(gl.ALWAYS, 0, 0xff);
      gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.INCR_WRAP);
      gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.DECR_WRAP);
      gl.drawArrays(gl.TRIANGLES, r[0], r[1] - r[0]);
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    };
    const parity = (r, bit) => {   // flip stencil bit `bit` under stencil triangles r (even-odd)
      if (r[1] <= r[0]) return;
      gl.useProgram(stencilP.p); gl.bindVertexArray(sVao);
      gl.colorMask(false, false, false, false); gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.stencilMask(bit); gl.stencilFunc(gl.ALWAYS, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
      gl.drawArrays(gl.TRIANGLES, r[0], r[1] - r[0]);
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    };
    // boxes r (cover vertices) under a stencil test; `color`: write color (with depth test and, unless blending, depth write)
    const boxes = (r, { color = false, blend = false, func, ref = 0, fmask = 0xff, write = 0xff, zfail = gl.KEEP, zpass = gl.KEEP }) => {
      if (r[1] <= r[0]) return;
      gl.useProgram(coverP.p); gl.bindVertexArray(cVao);
      gl.colorMask(color, color, color, color);
      if (color) { gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); } else gl.disable(gl.DEPTH_TEST);
      gl.depthMask(color && !blend);
      gl.stencilMask(write); gl.stencilFunc(func, ref, fmask); gl.stencilOp(gl.KEEP, zfail, zpass);
      gl.drawArrays(gl.TRIANGLES, r[0], r[1] - r[0]);
    };
    gl.disable(gl.STENCIL_TEST);   // the ground underlay: plain quads at the farthest depth
    gt('under');
    boxes(plan.under, { color: true, func: gl.ALWAYS });
    gl.enable(gl.STENCIL_TEST);
    // fills blend by their opacity (1 but for fading pieces), the canvas's alpha kept
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gt('fills');
    for (const G of plan.fills) {
      winding(G.tris, 0xff);
      boxes(G.boxes, { color: true, func: gl.NOTEQUAL, zfail: gl.ZERO, zpass: gl.ZERO });
    }
    // the skins' FADES (plan.js): the skin's winding, then the fade's color by its tile's blurred mask, blended, no depth write
    gt('fades+bands');
    if (plan.fades.length) {
      gl.useProgram(fadeP.p); gl.uniform4fv(fadeP.u.xf, xf); gl.uniform2f(fadeP.u.size, W, H); gl.uniform1f(fadeP.u.atlas, ATLAS); gl.uniform1f(fadeP.u.top, atlasMh);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, atlasA); gl.uniform1i(fadeP.u.mask, 2); gl.activeTexture(gl.TEXTURE0);
      gl.useProgram(bandP.p); gl.uniform4fv(bandP.u.xf, xf); gl.uniform2f(bandP.u.size, W, H); gl.uniform1f(bandP.u.atlas, ATLAS); gl.uniform1f(bandP.u.top, atlasMh);
      gl.uniform1i(bandP.u.mask, 2); gl.uniform1i(bandP.u.rec, 3);
      // (the bands' recipes: RECIPE_W rgba32f texels a row)
      const R = plan.recipes;
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, recTex);
      if (R.n) {
        if (R.n > recRows) { recRows = Math.max(16, R.n * 2); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, RECIPE_W, recRows, 0, gl.RGBA, gl.FLOAT, null); }
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, RECIPE_W, R.n, gl.RGBA, gl.FLOAT, R.data.subarray(0, R.n * RECIPE_W * 4));
      }
      gl.activeTexture(gl.TEXTURE0);
      for (const G of plan.fades) {
        gt('fade:winding');
        winding(G.tris, 0xff);
        // (the covers in entry order (plan.js G.runs: a skin's fades, then its bands), the skin's winding kept for the next cover)
        for (const [band, r] of G.runs) {
          const prog = band ? bandP : fadeP;
          gt(band ? 'band:cover' : 'fade:cover');
          gl.useProgram(prog.p); gl.bindVertexArray(band ? bVao : fVao);
          gl.colorMask(true, true, true, true);
          gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(false);
          gl.stencilMask(0xff); gl.stencilFunc(gl.NOTEQUAL, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
          gl.drawArrays(gl.TRIANGLES, r[0], r[1] - r[0]);
        }
        gt('fade:clear');
        boxes(G.clear, { func: gl.NOTEQUAL, zpass: gl.ZERO });
      }
    }
    gl.disable(gl.BLEND);
    // crescents: the moved shape's winding (all bits) turned into a flag, bit 7 = OUTSIDE it (a tube's chain of loops is a union:
    // nonzero, not parity); then the shape's winding in bits 0-6, cleared where bit 7 is not set, and the crescent color there
    gt('crescents');
    for (const G of plan.crescents) {
      winding(G.moved, 0xff);
      boxes(G.movedBoxes, { func: gl.EQUAL, ref: 0, write: 0x80, zpass: gl.INVERT });          // winding 0: 0x80
      boxes(G.movedBoxes, { func: gl.NOTEQUAL, ref: 0x80, zpass: gl.ZERO });                    // anything else: 0
      winding(G.shapes, 0x7f);
      boxes(G.movedBoxes, { func: gl.EQUAL, ref: 0, fmask: 0x80, zpass: gl.ZERO });             // inside the moved shape: 0
      boxes(G.boxes, { color: true, func: gl.NOTEQUAL, fmask: 0x7f, zfail: gl.ZERO, zpass: gl.ZERO });
      boxes(G.movedBoxes, { func: gl.ALWAYS, zpass: gl.ZERO });                                  // anything left: 0
    }
    gt('shadows');
    if (plan.shadows.length) {
      const [mul, add] = shadeOverlay().map((x) => rgbOf(x.color));
      for (const G of plan.shadows) {
        winding(G.hosts, 0x3f);
        parity(G.shape, 0x80);
        boxes(G.allBox, { func: gl.EQUAL, ref: 0, fmask: 0x3f, write: 0x80, zpass: gl.ZERO });      // no lit host there: not shadowed
        gl.enable(gl.BLEND);
        gl.blendColor(mul[0], mul[1], mul[2], 1); gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR);        // dst x gray (multiply)
        boxes(G.box, { color: true, blend: true, func: gl.EQUAL, ref: 0x80, fmask: 0xc0, write: 0 });
        gl.blendColor(add[0], add[1], add[2], 1); gl.blendFunc(gl.CONSTANT_COLOR, gl.ONE);         // dst + color (lighter)
        // the same samples (bit 7, not bit 6), now marking bit 6: INVERT (a REPLACE would write the test's reference, bit 6 clear)
        boxes(G.box, { color: true, blend: true, func: gl.EQUAL, ref: 0x80, fmask: 0xc0, write: 0x40, zpass: gl.INVERT });
        gl.disable(gl.BLEND);
        boxes(G.allBox, { func: gl.ALWAYS, write: 0xbf, zpass: gl.ZERO });                         // all but bit 6 back to 0
      }
    }
    gl.stencilMask(0xff);
    gl.disable(gl.STENCIL_TEST); gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbo);   // resolve onto the canvas
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gt('resolve');
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gt(null);
    const t2 = performance.now();
    const st = F.stats;
    st.buildMs = F.t1 - F.t0; st.prepMs = F.plan ? F.planMs : t1 - t0; st.drawMs = t2 - t0;
    st.groups = plan.fills.length + plan.crescents.length; st.pieces = plan.entries; st.shadows = plan.shadows.length;
    st.vertices = sSink.n + cSink.n; st.frame = F.frameNo; st.samples = samples;
    return st;
  }
  return { name: 'webgl2', gl, render, samples, readPixel: () => {
    // (from the DEFAULT framebuffer: the multisampled one left bound after a frame can't be read, GL_INVALID_OPERATION)
    const prev = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    const b = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, prev);
    return b;
  } };
}

