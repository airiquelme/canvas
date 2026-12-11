// The PLAN of a frame for the GPU backends (webgl2.js, webgpu.js): the frame's entries in draw order (each piece's fill, its
// crescents, a mover's shadow after its last host shape), their depths, their groups of disjoint boxes and their vertices; and the
// ground underlay. The backends only replay it with their own API.
import { trianglesOf, beginFrame, Sink } from './tessellate.js';
import { litOf, shadeOf, light } from '../illusion/light.js';
import { skinParts } from '../illusion/illusionRender.js';
import { pathBox } from '../core/geometry.js';
import { skinFill } from '../config.js';

// SKINS (the model scene's rigs, illusionRender.js `skeletons`): each is drawn in the frame's order by its depth, as any shape: its
// fill (the union of its loops, nonzero: a FAN per loop), its texture bands, then its FADES. A fade is the color minus the outline
// (the skin plus its exempt hulls) moved and blurred: per frame every fade's outline is drawn into a tile of one ATLAS (a mask, at a
// scale where its blur is at most FADE_TILE_SIGMA texels), blurred there (two passes per tile), then each fade is one cover of the
// skin's own stencil sampling its tile (shifted): no 2D canvas, a few draw calls per fade.
export const gpuSkins = { on: true };   // (off: the skins are left to the 2D overlay, as before 2026-12-02; for comparisons)
export const ATLAS = 2048;
export const FADE_STRIDE = 10;
// a BORDER BAND's cover vertex (illusionRender.js `borderBands`): [x, y, z, r, g, b, a, its front arc [H0, t0, H1, t1, H2], the part's
// other border arc (t1 < t0: none), w, sigma, its recipe's row] (design px; an arc: screen (H0 . v, H1 . v) / (H2 . v), v = (1, cos t,
// sin t), t in [t0, t1]): the shaders compute the blurred band per fragment, no atlas tile
export const BAND_STRIDE = 32;
// a band's RECIPE (2026-12-10, the user): its color at a pixel is the weighted mean of the parts it joins AS RENDERED there (each its
// tone, then its dark fade, then its light fade, read from their atlas tiles as the fades do), so a fade crossing a border blends into
// the neighbor's. One row of RECIPE_W rgba32f texels per band: per part (up to 3: a collapsing part's two bands mix three, settle)
// 7 texels: [tone rgb, weight], then per fade (dark, light) [color rgb, alpha], [map S, ox, oy, 0], [its tile's texel rect x0 y0 x1 y1]
// (alpha 0: none); texels 21 + s: the part's PRESENCE map [S, ox, oy, which tile: 1 dark, 2 light, 3 none] (its mask at the fragment
// itself), times its SIDE of the front arc (+1 left of the arc's increasing angle, -1 right; 0: no side, no presence).
// No weight at all: the vertex's flat color (rgb)
export const RECIPE_W = 24;
const FADE_TILE_SIGMA = 2;   // (3 until 2026-12-06: the tiles 44% of the texels; a blur of 2 texels sampled bilinear is as smooth)
// a list of loops (ARC PATHS: [{x, y, arc?}, ...], design px; geometry.js) as stencil triangles [x, y, u, v, mode] and their box:
// a FAN over each loop's chord polygon, and each arc (cut into pieces of at most CURVE_SWEEP of its parameter) as CURVE TRIANGLES
// (A, C, B) carrying their unit-circle coordinates, exactly as tessellate.js does for the shapes' arcs: c + U u + V v is affine in
// (u, v), so u^2 + v^2 <= 1 per fragment is the exact ellipse (2026-12-09: the skins' arcs were sampled into polygons before)
const CURVE_SWEEP = Math.PI / 4;
// (ONE MASK RASTER PER PART on / off (for comparisons): see `pairs` below)
export const fadeShare = { on: true };
export function loopTris(loops) {
  let n = 0;
  for (const L of loops) {
    if (L.length < 2) continue;
    let k = 0;
    for (let i = 0; i < L.length; i++) { const a = L[i].arc; if (a) { const m = Math.max(1, Math.ceil(Math.abs(a.t1 - a.t0) / CURVE_SWEEP)); n += m; k += m; } else if (L[i].bez) n++; }
    n += Math.max(0, L.length + k - 2);   // (fan over the chord polygon: points + arc piece ends)
  }
  const t = new Float32Array(n * 15);
  let o = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const put = (x, y, u, v, m) => { t[o] = x; t[o + 1] = y; t[o + 2] = u; t[o + 3] = v; t[o + 4] = m; o += 5; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  const PXs = [], PYs = [];
  for (const L of loops) {
    if (L.length < 2) continue;
    PXs.length = 0; PYs.length = 0;
    // (each point in order; an arc into point i is walked from its start (the previous point) in pieces)
    for (let i = 0; i < L.length; i++) {
      const q = L[i], a = q.arc;
      if (a) {
        const m = Math.max(1, Math.ceil(Math.abs(a.t1 - a.t0) / CURVE_SWEEP)), step = (a.t1 - a.t0) / m, kk = 1 / Math.cos(Math.abs(step) / 2);
        const X = (u, v) => a.c.x + a.U.x * u + a.V.x * v, Y = (u, v) => a.c.y + a.U.y * u + a.V.y * v;
        let cu = Math.cos(a.t0), sv = Math.sin(a.t0);
        for (let k = 0; k < m; k++) {
          const tb = a.t0 + step * (k + 1), tm = a.t0 + step * (k + 0.5), cb = Math.cos(tb), sb = Math.sin(tb), uc = Math.cos(tm) * kk, vc = Math.sin(tm) * kk;
          put(X(cu, sv), Y(cu, sv), cu, sv, 1); put(X(uc, vc), Y(uc, vc), uc, vc, 1); put(X(cb, sb), Y(cb, sb), cb, sb, 1);
          if (k > 0) { PXs.push(X(cu, sv)); PYs.push(Y(cu, sv)); }
          cu = cb; sv = sb;
        }
      }
      else if (q.bez) {   // (a CONIC edge (geometry.js `bez`): one triangle prev, control, q with the barycentric b0, b2 as u, v and mode
        // 2 + 4 w^2: the shaders keep b1^2 <= 4 w^2 b0 b2, b1 = 1 - u - v (exact, as the unit circle for arcs))
        const A = L[(i + L.length - 1) % L.length], z = q.bez, K = 2 + 4 * z.w * z.w;
        put(A.x, A.y, 1, 0, K); put(z.x, z.y, 0, 0, K); put(q.x, q.y, 0, 1, K);
      }
      PXs.push(q.x); PYs.push(q.y);
    }
    for (let i = 1; i + 1 < PXs.length; i++) { put(PXs[0], PYs[0], 0, 0, 0); put(PXs[i], PYs[i], 0, 0, 0); put(PXs[i + 1], PYs[i + 1], 0, 0, 0); }
  }
  return { tris: o === t.length ? t : t.subarray(0, o), box: o ? [x0, y0, x1, y1] : [0, 0, 0, 0] };
}

// cached triangles (loopTris') under the 2D affine map M ({ a, b, c, d, e, f }): a new array, the box of the mapped box's corners
function mapTris(src, M) {
  const s = src.tris, t = new Float32Array(s.length), { a, b, c, d, e, f } = M;
  // (the curve triangles' unit-circle u, v and mode copied as they are: they are affine-invariant)
  for (let o = 0; o < s.length; o += 5) { const x = s[o], y = s[o + 1]; t[o] = a * x + c * y + e; t[o + 1] = b * x + d * y + f; t[o + 2] = s[o + 2]; t[o + 3] = s[o + 3]; t[o + 4] = s[o + 4]; }
  const [x0, y0, x1, y1] = src.box;
  let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity;
  for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { const X = a * x + c * y + e, Y = b * x + d * y + f; X0 = Math.min(X0, X); X1 = Math.max(X1, X); Y0 = Math.min(Y0, Y); Y1 = Math.max(Y1, Y); }
  return { tris: t, box: [X0, Y0, X1, Y1] };
}

const rgbCache = new Map();
// A CSS color (#rrggbb or rgb(a)(r, g, b, ...)) as 0-1 floats.
export function rgbOf(css) {
  let v = rgbCache.get(css);
  if (!v) {
    if (css[0] === '#') { const n = parseInt(css.slice(1), 16); v = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
    else v = css.match(/[\d.]+/g).slice(0, 3).map((x) => Number(x) / 255);
    if (rgbCache.size > 8192) rgbCache.clear();
    rgbCache.set(css, v);
  }
  return v;
}

const CELL = 24;
export const GDATA_STRIDE = 16;   // floats per per-pixel ground piece (createFramePlanner)   // design px per cell of the grouping grid
const UNDER_PX = 2;   // the ground underlay's band width (canvas px)
// its sides' polylines: within this of the true curve (canvas px). The band (UNDER_PX wide) only has to cover gaps of about 0.25 px
// (flat and reused patches against their neighbors), so a chord this far inside a curve still leaves half a pixel of band beyond it
const UNDER_TOL_PX = 0.5;
const TAPER_PX = 3;   // its taper (canvas px) where a side meets the ground's outline
const PX = new Float64Array(80), PY = new Float64Array(80), CUM = new Float64Array(80);   // a side's polyline (at most 65 points)
let BAND = new Uint8Array(256), L0 = new Int32Array(256), L1 = new Int32Array(256);   // a piece's sides: banded, its loop's first and last

// THE PLAN of a frame, shared by the GPU backends: the entries in draw order, their depths, groups and vertex ranges.
//   sSink: stencil triangles [x, y, u, v, mode]; cSink: cover boxes [x, y, z, r, g, b, a, gid] (gid: the ground piece it shades per
//   pixel, -1 for none: `ground`, below; z in clip space, later = nearer; a: the
//   piece's opacity, `p.alpha`, 1 unless it fades).
//   fills: [{ tris, boxes }], crescents: [{ shapes, moved, movedBoxes, boxes }], shadows: [{ hosts, shape, box, allBox }],
//   each a [first, end) vertex range of its sink.
export function createFramePlanner({ skins: drawSkins = false } = {}) {   // (skins: the backend draws the skins, fades included)
  // (fSink: fade boxes [x, y, z, r, g, b, a, S, ox, oy]: S, ox, oy its tile's map)
  const sSink = new Sink(5), cSink = new Sink(8), fSink = new Sink(FADE_STRIDE), bSink = new Sink(BAND_STRIDE);
  // PER-PIXEL GROUND (F.pixelGround, webgl2.js): GDATA_STRIDE floats per ground piece this frame, its view ray's terms against its
  // patch's sheet curve (local coordinates, from the eye, in double precision here: h(t) = a2(D) t^2 + (gx Dx + gz Dz) t + h(eye)):
  // A, B, C (the curve's quadratic part), gx, gz (its slope at the eye), k0 (the eye's height over it), ex, ez (the eye in the
  // patch's local x, z: of the ray's two hits the one nearer the patch is its own, the other is on the curve extended), then its
  // shade and base colors (rgb 0-1), then which movers' shadows (bit i: F.casters[i]) and which lamps (bit i: F.lamps[i]) can
  // reach it: the shader tests only those. Its index is the cover vertices' gid.
  let gdata = new Float32Array(GDATA_STRIDE * 1024), gn = 0;
  let recData = new Float32Array(RECIPE_W * 4 * 16), recN = 0;   // (the bands' recipes, RECIPE_W texels a row)
  const groundId = (s, p) => {
    const o = s.o, r = p.ref || p, base = r.base || p.base;
    if (!base || p.spike) return -1;   // (the grass edge's spikes: their tone is their own, illusionRender.js)
    if (p.gidFrame === F_frame) return p.gid;
    if ((gn + 1) * GDATA_STRIDE > gdata.length) { const g = new Float32Array(gdata.length * 2); g.set(gdata); gdata = g; }
    const q = o.q, E = F_eye, ex = E.x - o.ox, ez = E.z - o.oz, ey = E.y - o.oy, k = gn * GDATA_STRIDE;
    gdata[k] = q[0]; gdata[k + 1] = q[1]; gdata[k + 2] = q[2];
    gdata[k + 3] = 2 * q[0] * ex + q[1] * ez + q[3]; gdata[k + 4] = q[1] * ex + 2 * q[2] * ez + q[4];
    gdata[k + 5] = ey - (q[0] * ex * ex + q[1] * ex * ez + q[2] * ez * ez + q[3] * ex + q[4] * ez + q[5]);
    gdata[k + 6] = ex; gdata[k + 7] = ez;
    const sc = rgbOf(shadeOf(base)), bc = rgbOf(base);
    gdata[k + 8] = sc[0]; gdata[k + 9] = sc[1]; gdata[k + 10] = sc[2]; gdata[k + 11] = bc[0]; gdata[k + 12] = bc[1]; gdata[k + 13] = bc[2];
    if (o.reachFrame !== F_frame) { o.reachFrame = F_frame; o.reach = reachOf(o); }
    gdata[k + 14] = o.reach[0]; gdata[k + 15] = o.reach[1];
    p.gid = gn; p.gidFrame = F_frame;
    return gn++;
  };
  let F_frame = 0, F_eye = null, F_casters = null, F_lamps = null, F_sun = null;
  // [movers, lamps] that can reach patch o, as bitmasks. A mover: its two ends and their shadows on the plane of the patch's lowest
  // point (along the sun), boxed in x, z and widened by its radius stretched as its shadow is (r / sin elevation); a lamp: its reach
  // against the patch's box. Both conservative.
  const reachOf = (o) => {
    const b = o.bound, x0 = b[0].x, x1 = b[7].x, z0 = b[0].z, z1 = b[7].z, y0 = b[0].y;
    let mc = 0, ml = 0;
    const L = F_sun;
    if (L && L.y > 0.02) {
      const kx = L.x / L.y, kz = L.z / L.y, nc = Math.min(16, F_casters.length);
      for (let i = 0; i < nc; i++) {
        const c = F_casters[i], A = c.a, B = c.b, pad = c.r / Math.max(L.y, 0.05) + c.r;
        const sa = Math.max(0, A.y - y0), sb = Math.max(0, B.y - y0);   // (over L.y: folded into kx, kz)
        const ax = A.x - kx * sa, az = A.z - kz * sa, bx = B.x - kx * sb, bz = B.z - kz * sb;
        const bx0 = Math.min(A.x, B.x, ax, bx) - pad, bx1 = Math.max(A.x, B.x, ax, bx) + pad;
        const bz0 = Math.min(A.z, B.z, az, bz) - pad, bz1 = Math.max(A.z, B.z, az, bz) + pad;
        if (bx1 >= x0 && bx0 <= x1 && bz1 >= z0 && bz0 <= z1) mc |= 1 << i;
      }
    }
    if (F_lamps) for (let i = 0; i < F_lamps.length && i < 4; i++) {
      const l = F_lamps[i];
      const dx = Math.max(x0 - l.pos.x, 0, l.pos.x - x1), dz = Math.max(z0 - l.pos.z, 0, l.pos.z - z1), dy = Math.max(y0 - l.pos.y, 0, l.pos.y - b[7].y);
      if (dx * dx + dy * dy + dz * dz < l.radius * l.radius) ml |= 1 << i;
    }
    const R = o.reach || (o.reach = [0, 0]);
    R[0] = mc; R[1] = ml;
    return R;
  };
  const pushTris = (t, M, dx = 0, dy = 0) => {   // a piece's triangles (its reference's under its map M, moved by dx, dy)
    const nv = t.length / 5;
    sSink.reserve(nv);
    const f = sSink.f;
    let o = sSink.n * 5;
    if (M || dx || dy) {
      for (let i = 0; i < t.length; i += 5) {
        const x = t[i], y = t[i + 1];
        f[o] = (M ? M.a * x + M.c * y + M.e : x) + dx; f[o + 1] = (M ? M.b * x + M.d * y + M.f : y) + dy;
        f[o + 2] = t[i + 2]; f[o + 3] = t[i + 3]; f[o + 4] = t[i + 4];
        o += 5;
      }
    } else f.set(t, o);
    sSink.n += nv;
  };
  const pushBox = (b, z, rgb, a = 1, gid = -1) => {
    cSink.reserve(6);
    const c = cSink.f;
    let q = cSink.n * 8;
    const x0 = b[0], y0 = b[1], x1 = b[2], y1 = b[3];
    const P = [x0, y0, x1, y0, x0, y1, x0, y1, x1, y0, x1, y1];
    for (let i = 0; i < 12; i += 2) {
      c[q] = P[i]; c[q + 1] = P[i + 1]; c[q + 2] = z; c[q + 3] = rgb[0]; c[q + 4] = rgb[1]; c[q + 5] = rgb[2]; c[q + 6] = a; c[q + 7] = gid; q += 8;
    }
    cSink.n += 6;
  };
  const NO_ARC = [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, -1];   // (t1 < t0: none)
  const pushBand = (b, z, rgb, a, B, id) => {
    const P = [b[0], b[1], b[2], b[1], b[0], b[3], b[0], b[3], b[2], b[1], b[2], b[3]], nv = 6;
    bSink.reserve(nv);
    const c = bSink.f, o2 = B.other || NO_ARC;
    let q = bSink.n * BAND_STRIDE;
    for (let i = 0; i < P.length; i += 2) {
      c[q] = P[i]; c[q + 1] = P[i + 1]; c[q + 2] = z; c[q + 3] = rgb[0]; c[q + 4] = rgb[1]; c[q + 5] = rgb[2]; c[q + 6] = a;
      for (const [o, h] of [[7, B.H], [18, o2]]) {   // (per arc, 11 floats: H0 and t0, H1 and t1, H2)
        c[q + o] = h[0]; c[q + o + 1] = h[1]; c[q + o + 2] = h[2]; c[q + o + 3] = h[9];
        c[q + o + 4] = h[3]; c[q + o + 5] = h[4]; c[q + o + 6] = h[5]; c[q + o + 7] = h[10];
        c[q + o + 8] = h[6]; c[q + o + 9] = h[7]; c[q + o + 10] = h[8];
      }
      c[q + 29] = B.w; c[q + 30] = B.sigma; c[q + 31] = id;
      q += BAND_STRIDE;
    }
    bSink.n += nv;
  };
  const pushFade = (b, z, rgb, a, m) => {
    fSink.reserve(6);
    const c = fSink.f;
    let q = fSink.n * FADE_STRIDE;
    const P = [b[0], b[1], b[2], b[1], b[0], b[3], b[0], b[3], b[2], b[1], b[2], b[3]];
    for (let i = 0; i < 12; i += 2) {
      c[q] = P[i]; c[q + 1] = P[i + 1]; c[q + 2] = z; c[q + 3] = rgb[0]; c[q + 4] = rgb[1]; c[q + 5] = rgb[2]; c[q + 6] = a; c[q + 7] = m[0]; c[q + 8] = m[1]; c[q + 9] = m[2];
      q += FADE_STRIDE;
    }
    fSink.n += 6;
  };
  const boxOf = (T, M) => {   // a piece's screen box (+1 px for the antialiased edge)
    let x0 = T.box[0], y0 = T.box[1], x1 = T.box[2], y1 = T.box[3];
    if (M) {
      const xs = [x0, x1, x0, x1], ys = [y0, y0, y1, y1];
      x0 = y0 = Infinity; x1 = y1 = -Infinity;
      for (let i = 0; i < 4; i++) {
        const X = M.a * xs[i] + M.c * ys[i] + M.e, Y = M.b * xs[i] + M.d * ys[i] + M.f;
        if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
      }
    }
    return [x0 - 1, y0 - 1, x1 + 1, y1 + 1];
  };
  const band = (px, py, qx, qy, hp, hq, z, rgb, gid = -1) => {   // a quad along P -> Q, half width hp at P and hq at Q
    const dx = qx - px, dy = qy - py, l = Math.sqrt(dx * dx + dy * dy);
    if (!(l > 1e-9) || (hp <= 0 && hq <= 0)) return;
    const ux = -dy / l, uy = dx / l, pnx = ux * hp, pny = uy * hp, qnx = ux * hq, qny = uy * hq;
    cSink.reserve(6);
    const c = cSink.f, r = rgb[0], g = rgb[1], b = rgb[2];
    let q = cSink.n * 8;
    const ax = px + pnx, ay = py + pny, bx = qx + qnx, by = qy + qny, cx = px - pnx, cy = py - pny, dx2 = qx - qnx, dy2 = qy - qny;
    c[q] = ax; c[q + 1] = ay; c[q + 8] = bx; c[q + 9] = by; c[q + 16] = cx; c[q + 17] = cy;
    c[q + 24] = cx; c[q + 25] = cy; c[q + 32] = bx; c[q + 33] = by; c[q + 40] = dx2; c[q + 41] = dy2;
    for (let k = 0; k < 48; k += 8) { c[q + k + 2] = z; c[q + k + 3] = r; c[q + k + 4] = g; c[q + k + 5] = b; c[q + k + 6] = 1; c[q + k + 7] = gid; }
    cSink.n += 6;
  };
  const unionBox = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  const shiftBox = (b, dx, dy) => [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy];
  const triOf = (p) => trianglesOf(p.ref || p, !!(p.ref || p.keep));
  const BLACK = [0, 0, 0], WHITE = [1, 1, 1];

  // A ground shape's edges as keys of their world end points (either order; null for a curved edge), cached on it while its edges
  // stay the same objects (a terrain edit rebuilds the patches it touches). The terrain's cut is conforming, so two drawn patches
  // sharing an edge give it the same key, whatever their levels.
  const ptKey = (p) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)},${Math.round(p.z * 100)}`;
  const edgeKeys = (o) => {
    const src = o.kind === 'quad' ? o.pts : o.edges;
    if (o.underKeys && o.underKeysOf === src) return o.underKeys;
    const pairs = o.kind === 'quad' ? o.pts.map((p, k) => [p, o.pts[(k + 1) % 4]]) : o.edges || [];
    o.underKeys = pairs.map((e) => { if (!e) return null; const a = ptKey(e[0]), b = ptKey(e[1]); return a < b ? a + '|' + b : b + '|' + a; });
    o.underKeysOf = src;   // (not `edgeKeys`: the grass edge's own keys, illusionRender.js, are cached there)
    return o.underKeys;
  };
  // ... and as small integers (one per distinct key, interned once per shape; -1 for none), so the frame's count of the drawn shapes
  // holding each edge is arrays: uCount[id], valid where uStamp[id] is this frame's
  const underIdMap = new Map(), uCount = [], uStamp = [];
  let uFrame = 0;
  const edgeIds = (o) => {
    const keys = edgeKeys(o);
    if (o.underIds && o.underIdsOf === keys) return o.underIds;
    o.underIds = keys.map((k) => {
      if (!k) return -1;
      let id = underIdMap.get(k);
      if (id === undefined) { id = underIdMap.size; underIdMap.set(k, id); uCount.push(0); uStamp.push(0); }
      return id;
    });
    o.underIdsOf = keys;
    return o.underIds;
  };

  function plan(F) {
    beginFrame();
    F_frame++; F_eye = F.camPos; gn = 0; F_casters = F.casters || []; F_lamps = F.lamps; F_sun = light.dir;   // (F_frame: this plan, for the pieces' gids)
    const pix = !!F.pixelGround;
    // entries in draw order: each piece's fill, then its crescents; a shadow right after its last host shape
    const entries = [];
    // the skins, farthest first, each put before the first shape nearer than it
    const skins = drawSkins && gpuSkins.on && skinFill.on && F.skeletons ? F.skeletons.filter((sk) => (sk.reuse ? sk.reuse.K.skin.length : sk.skin && sk.skin.length)).sort((a, b) => b.depth - a.depth) : [];
    if (drawSkins && gpuSkins.on && skinFill.on) F.skinDrawn = true;   // (the overlay leaves them out)
    let skinAt = 0;
    const partsOf = new Map();   // (a part's names -> its skinParts this frame)
    const pushSkin = (sk) => {
      const P = skinParts(sk, F.fit, true), R = sk.reuse;
      if (sk.shading && sk.shading.names) partsOf.set(sk.shading.names, P);   // (the bands' recipes read every part's fades)
      // (a REUSED skin (illusionRender.js `r.kept`): its triangles built once per kept reference (`K.tris`), mapped by M)
      let T, TX = null, XT = null;
      if (R) {
        const K = R.K;
        if (!K.tris) {
          K.tris = loopTris(K.skin);
          K.texTris = K.textures.filter((t) => t.loop.length > 2).map((t) => loopTris([t.loop]));
        }
        if (P.fades.length && K.exTris === undefined) K.exTris = K.exempt.length ? loopTris(K.exempt) : null;   // (only with fades: the exempt hulls are built lazily)
        T = mapTris(K.tris, R.M); TX = K.texTris.map((t) => mapTris(t, R.M));
        XT = P.fades.length && K.exTris ? mapTris(K.exTris, R.M) : null;
      } else T = loopTris(sk.skin);
      entries.push({ kind: 0, p: { fill: P.color }, T, gid: -1 });
      P.textures.forEach(({ loop, color }, i) => entries.push({ kind: 0, p: { fill: color }, T: TX ? TX[i] : loopTris([loop]), gid: -1 }));
      if (P.fades.length) {
        const X = R ? XT : P.exempt.length ? loopTris(P.exempt) : null;
        const nm = sk.shading && sk.shading.names;
        for (const f of P.fades) entries.push(f.band ? { kind: 3, T, noSkin: true, f, band: true } : f.mask ? { kind: 3, T, X: loopTris(f.mask), noSkin: true, f } : { kind: 3, T, X, f, nm });
      }
    };
    F.shapes.forEach((s, si) => {
      while (skinAt < skins.length && s.depth !== undefined && s.depth < skins[skinAt].depth) pushSkin(skins[skinAt++]);
      if (s.pieces && s.pieces.length) {
        for (const p of s.pieces) {
          entries.push({ kind: 0, p, gid: pix && s.o.kind === 'patch' ? groundId(s, p) : -1 });
          if (p.crescents) for (const c of p.crescents) if (c.self === false || Math.hypot(c.dx, c.dy) >= 0.05) entries.push({ kind: 1, p, c });
        }
        F.stats.drawn++;
        s.o.drawnFrame = F.frameNo;
      }
      for (const sh of F.shadows) if (sh.last === si) entries.push({ kind: 2, sh });
    });
    while (skinAt < skins.length) pushSkin(skins[skinAt++]);
    const N = entries.length, zOf = (k) => 1 - (2 * (k + 1)) / (N + 2);
    // groups of disjoint boxes (fills and crescents apart), first fit on a grid
    const view = F.view, gx = Math.max(1, Math.ceil((view.x1 - view.x0) / CELL)), gy = Math.max(1, Math.ceil((view.y1 - view.y0) / CELL));
    const fillOcc = [], cresOcc = [], fillGroups = [], cresGroups = [], shadowList = [], fadeOcc = [], fadeGroups = [], fadeList = [];
    let lastFade = -1, lastFadeG = -1;
    // a TRANSLUCENT entry (p.alpha < 1) blends over what is drawn before it, so it goes into a group after every group holding an
    // overlapping cell (everything behind it in the draw order that it overlaps is then drawn first; anything nearer that lands in
    // an earlier group wins by depth). Opaque entries: plain first fit (depth orders them).
    const place = (occ, list, box, k, after = false) => {
      const cx0 = Math.max(0, Math.floor((box[0] - view.x0) / CELL)), cx1 = Math.min(gx - 1, Math.floor((box[2] - view.x0) / CELL));
      const cy0 = Math.max(0, Math.floor((box[1] - view.y0) / CELL)), cy1 = Math.min(gy - 1, Math.floor((box[3] - view.y0) / CELL));
      let g = 0;
      if (after) for (let h = occ.length - 1; h >= 0 && !g; h--) {
        const o = occ[h];
        for (let y = cy0; y <= cy1 && !g; y++) for (let x = cx0; x <= cx1; x++) if (o[y * gx + x]) { g = h + 1; break; }
      }
      for (; g < occ.length; g++) {
        const o = occ[g];
        let free = true;
        for (let y = cy0; y <= cy1 && free; y++) for (let x = cx0; x <= cx1; x++) if (o[y * gx + x]) { free = false; break; }
        if (free) break;
      }
      if (g === occ.length) { occ.push(new Uint8Array(gx * gy)); list.push([]); }
      const o = occ[g];
      for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) o[y * gx + x] = 1;
      list[g].push(k);
    };
    for (let k = 0; k < N; k++) {
      const E = entries[k];
      if (E.kind === 2) { shadowList.push(k); continue; }
      if (E.kind === 3) {
        E.box = E.skinBox = boxOf(E.T, null);
        // (a BORDER fade (a mask of its own: the box minus the band) shows only within its blur's reach of the band: its cover box
        // and its atlas tile are that much, not the whole skin's (2026-12-06: each covered every leg part's whole box))
        if (E.band) {   // (a per-pixel band: its cover only its reach, f.band.box)
          const bb = E.f.band.box;
          E.box = [Math.max(E.box[0], bb[0]), Math.max(E.box[1], bb[1]), Math.min(E.box[2], bb[2]), Math.min(E.box[3], bb[3])];
          if (!(E.box[2] > E.box[0] && E.box[3] > E.box[1])) continue;
        } else if (E.noSkin && E.f.mask) {
          const pad = (3 * E.f.sigma + Math.abs(E.f.dx) + Math.abs(E.f.dy) + 2) / F.fit;   // (blur and offset)
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (let i = 1; i < E.f.mask.length; i++) { const b = pathBox(E.f.mask[i]); if (b.x0 < x0) x0 = b.x0; if (b.x1 > x1) x1 = b.x1; if (b.y0 < y0) y0 = b.y0; if (b.y1 > y1) y1 = b.y1; }   // (arcs' bulge included)
          E.box = [Math.max(E.box[0], x0 - pad), Math.max(E.box[1], y0 - pad), Math.min(E.box[2], x1 + pad), Math.min(E.box[3], y1 + pad)];
          if (!(E.box[2] > E.box[0] && E.box[3] > E.box[1])) continue;
        }
        // (GROUPED BY THE SKIN'S BOX, not the cover's (2026-12-09): a group shares one stencil, the union of its fades' skins, so a
        // border fade (its cover shrunk to its band) grouped with a neighboring part's fade painted the band onto that part's skin
        // up to its cover box: a shade with straight screen edges on the next part)
        // (ONE GROUP PER SKIN (2026-12-10): a skin's fades and bands (consecutive entries, one T) join the group of its first: its
        // winding drawn once, not once per fade (their boxes overlap, so each had a group of its own: close up the re-windings and
        // their clears were 1.1 ms of GPU))
        if (lastFade >= 0 && entries[lastFade].T === E.T) { fadeGroups[lastFadeG].push(k); fadeList.push(k); lastFade = k; continue; }
        fadeList.push(k); place(fadeOcc, fadeGroups, E.skinBox, k, true);
        lastFade = k; lastFadeG = fadeGroups.findIndex((L) => L[L.length - 1] === k);
        continue;
      }
      if (!E.T) E.T = triOf(E.p);
      E.box = boxOf(E.T, E.p.M);
      if (E.kind === 0) place(fillOcc, fillGroups, E.box, k, E.p.alpha !== undefined && E.p.alpha < 1);
      else {
        // a crescent's moved shape: the piece moved by dx, dy, plus its `also` shapes (a joined neighbor, each moved by its own shift)
        // (self: false: the piece itself is not in it, only its `also` shapes)
        E.mbox = E.c.self === false ? null : shiftBox(E.box, E.c.dx, E.c.dy);
        if (E.c.also) for (const a of E.c.also) { a.T = triOf(a.p); const b = shiftBox(boxOf(a.T, a.p.M), a.dx, a.dy); E.mbox = E.mbox ? unionBox(E.mbox, b) : b; }
        if (!E.mbox) E.mbox = E.box;
        place(cresOcc, cresGroups, unionBox(E.box, E.mbox), k);
      }
    }
    sSink.clear(); cSink.clear(); fSink.clear(); bSink.clear();
    recN = 0;
    // (a band's recipe row (RECIPE_W); none (-1) without a mix: its flat color)
    const recipe = (mx) => {
      if (!mx || !mx.size) return -1;
      const W = RECIPE_W * 4;
      if (recData.length < (recN + 1) * W) { const d = new Float32Array(Math.max(16, (recN + 1) * 2) * W); d.set(recData); recData = d; }
      const d = recData, o0 = recN * W;
      d.fill(0, o0, o0 + W);
      let s = 0;
      const pres = [Infinity, Infinity, Infinity];
      for (const [nm, e] of mx) {
        if (s >= 3 || !(e.w > 0)) continue;
        const P = partsOf.get(nm), o = o0 + s * 28, tone = rgbOf(P ? P.color : e.tone);
        d[o] = tone[0]; d[o + 1] = tone[1]; d[o + 2] = tone[2]; d[o + 3] = e.w;
        if (P) for (const f of P.fades) {
          if (f.band || f.mask || !f.map || !f.rect) continue;
          const q = o + (f.key === 'dark' ? 4 : 16), c = rgbOf(f.color), pq = o0 + 84 + s * 4;
          // (the part's presence from its SHARPER mask (the smaller blur): a wide blur let an absent part leak in past its outline)
          if (f.sigma < pres[s]) { d[pq] = f.map0[0]; d[pq + 1] = f.map0[1]; d[pq + 2] = f.map0[2]; d[pq + 3] = f.key === 'dark' ? 1 : 2; pres[s] = f.sigma; }
          d[q] = c[0]; d[q + 1] = c[1]; d[q + 2] = c[2]; d[q + 3] = f.alpha;
          d[q + 4] = f.map[0]; d[q + 5] = f.map[1]; d[q + 6] = f.map[2];
          d[q + 8] = f.rect[0]; d[q + 9] = f.rect[1]; d[q + 10] = f.rect[2]; d[q + 11] = f.rect[3];
        }
        { const pq = o0 + 84 + s * 4, sd = e.side || 0; d[pq + 3] = sd ? sd * (d[pq + 3] || 3) : 0; }   // (sign: its side; 3: no presence map)
        s++;
      }
      return recN++;
    };
    const range = (sink, f) => { const a = sink.n; f(); return [a, sink.n]; };
    const fills = fillGroups.map((list) => {
      const G = {};
      G.tris = range(sSink, () => { for (const k of list) pushTris(entries[k].T.tris, entries[k].p.M); });
      G.boxes = range(cSink, () => { for (const k of list) pushBox(entries[k].box, zOf(k), rgbOf(entries[k].p.fill), entries[k].p.alpha ?? 1, entries[k].gid); });
      return G;
    });
    const crescents = cresGroups.map((list) => {
      const G = {};
      G.shapes = range(sSink, () => { for (const k of list) pushTris(entries[k].T.tris, entries[k].p.M); });
      G.moved = range(sSink, () => { for (const k of list) { const E = entries[k]; if (E.c.self !== false) pushTris(E.T.tris, E.p.M, E.c.dx, E.c.dy); if (E.c.also) for (const a of E.c.also) pushTris(a.T.tris, a.p.M, a.dx, a.dy); } });
      G.movedBoxes = range(cSink, () => { for (const k of list) { const E = entries[k]; pushBox(unionBox(E.box, E.mbox), 0, BLACK); } });
      G.boxes = range(cSink, () => { for (const k of list) pushBox(entries[k].box, zOf(k), rgbOf(entries[k].c.color)); });
      return G;
    });
    // FADES: each one's tile in the atlas (its padded box at scale sc = min(1, FADE_TILE_SIGMA / sigma) of device px; shelves, all
    // scaled down together if they don't fit), the mask's stencil triangles (skin, exempt), and its cover boxes with the map from
    // design px to its tile, shifted by the fade's offset: tile = S design + o
    const fit = F.fit, tiles = [];
    // (a part's fade tiles also cover every band it is mixed into: the band reads them on the neighbor's side too, where the part's
    // mask is its ring's straight continuation (illusionRender.js `extOf`))
    const reach = new Map();
    for (const k of fadeList) {
      const E = entries[k], mx = E.band && E.f.band.mix;
      if (mx) for (const nm of mx.keys()) { const o = reach.get(nm), b = E.f.band.box; reach.set(nm, o ? unionBox(o, b) : b); }
    }
    const region = (E, pad) => {   // (a fade's tile region, design px: its box (and the bands it feeds) padded, cut to the view padded)
      const b0 = E.noSkin ? E.box : E.T.box, rb = !E.noSkin && E.nm && reach.get(E.nm), b = rb ? unionBox(b0, rb) : b0;
      return { x0: Math.max(b[0] - pad, view.x0 - pad), y0: Math.max(b[1] - pad, view.y0 - pad), x1: Math.min(b[2] + pad, view.x1 + pad), y1: Math.min(b[3] + pad, view.y1 + pad), ax: b0[0] - pad, ay: b0[1] - pad };
    };
    const padOf = (f) => (3 * f.sigma + Math.abs(f.dx) + Math.abs(f.dy) + 2) / fit;   // (design px: blur and offset)
    // (ONE MASK RASTER PER PART (2026-12-10): a part's dark and light fades blur the SAME mask (its skin and exempt hulls) by
    // different sigmas, each at its own scale. Only the sharper one's tile is rasterized, over the region both need (the wider pad;
    // its blur only over its own region, `own`); the wider one's tile (`src`, coarser) is made from that raster in its first blur
    // pass, each coarse texel its footprint's mean (the backends' DERIVE pass), then blurred as before)
    const pairs = new Map();
    for (const k of fadeList) {
      const E = entries[k];
      if (E.band) continue;   // (no tile: computed per pixel)
      const f = E.f, t = { E, f, k, pad: padOf(f), sc: Math.min(1, FADE_TILE_SIGMA / Math.max(f.sigma, 1e-6)) };
      tiles.push(t);
      if (!E.noSkin) { const key = E.T, o = pairs.get(key); if (o && o.length === 1 && o[0].E.X === E.X) o.push(t); else if (!o) pairs.set(key, [t]); }
    }
    for (const L of pairs.values()) {
      if (L.length !== 2 || !fadeShare.on) continue;
      const [p, d] = L[0].f.sigma <= L[1].f.sigma ? L : [L[1], L[0]], pad = Math.max(p.pad, d.pad);
      if (p.pad < pad) p.own = region(p.E, p.pad);
      p.pad = d.pad = pad; d.src = p;
    }
    for (const t of tiles) Object.assign(t, region(t.E, t.pad));
    for (let shrink = 1; tiles.length; shrink *= 0.75) {   // (shelf packing, 2 texels apart)
      let x = 0, y = 0, row = 0, ok = true;
      for (const t of tiles) {
        // (THE TILE'S TEXEL GRID ANCHORED TO THE PART (2026-12-10, the user: the fades ebbed like waves as the camera turned): the
        // mask is rasterized without antialiasing a few device px a texel and then blurred, which is steady only while the grid
        // moves with the part. Cut to the view or widened to the bands the part feeds, the tile's corner sat on the screen's edge
        // or a band's arc end, the part slid across the grid and its blurred edges stepped by a texel. Now the corner is the
        // part's own padded box corner moved by whole texels)
        const S = t.sc * shrink * fit;
        t.X0 = t.ax + Math.floor((t.x0 - t.ax) * S) / S; t.Y0 = t.ay + Math.floor((t.y0 - t.ay) * S) / S;
        const tw = Math.ceil(Math.max(0, t.x1 - t.X0) * S) + 2, th = Math.ceil(Math.max(0, t.y1 - t.Y0) * S) + 2;
        if (x + tw > ATLAS) { x = 0; y += row + 2; row = 0; }
        if (tw > ATLAS || y + th > ATLAS) { ok = false; break; }
        t.S = S; t.tx = x; t.ty = y; t.tw = tw; t.th = th; t.sigmaT = t.f.sigma * t.sc * shrink;
        // (the blurred part of a shared raster's tile: its own region's texels, inside the tile)
        if (t.own) {
          const lx0 = Math.max(0, Math.floor(1 + S * (t.own.x0 - t.X0))), ly0 = Math.max(0, Math.floor(1 + S * (t.own.y0 - t.Y0)));
          const lx1 = Math.min(tw, Math.ceil(1 + S * (t.own.x1 - t.X0))), ly1 = Math.min(th, Math.ceil(1 + S * (t.own.y1 - t.Y0)));
          t.blur = [x + lx0, y + ly0, Math.max(0, lx1 - lx0), Math.max(0, ly1 - ly0)];
        } else t.blur = [x, y, tw, th];
        x += tw + 2; row = Math.max(row, th);
      }
      if (ok) break;
    }
    const masks = tiles.map((t) => {
      const M = { tile: [t.tx, t.ty, t.tw, t.th], blur: t.blur, xf: [t.S, t.tx + 1 - t.S * t.X0, t.ty + 1 - t.S * t.Y0], sigma: t.sigmaT, from: null };
      M.skin = range(sSink, () => { if (!t.E.noSkin && !t.src) pushTris(t.E.T.tris, null); });
      M.exempt = range(sSink, () => { if (t.E.X && !t.src) pushTris(t.E.X.tris, null); });
      t.M = M;
      const f = t.f, ddx = f.dx / fit, ddy = f.dy / fit;   // (the sample point: the fragment moved back by the offset)
      f.map = [t.S, M.xf[1] - t.S * ddx, M.xf[2] - t.S * ddy];
      f.map0 = [t.S, M.xf[1], M.xf[2]];   // (the fragment itself: the part's PRESENCE there, for the bands' mixes)
      const B = t.blur;   // (its blurred texels, inside the 2 between tiles)
      f.rect = [Math.max(t.tx + 1, B[0]), Math.max(t.ty + 1, B[1]), Math.min(t.tx + t.tw - 1, B[0] + B[2]), Math.min(t.ty + t.th - 1, B[1] + B[3])];
      if (f === t.E.f) t.E.map = f.map;
      return M;
    });
    // (a derived tile's map to its source's texels (top-down texel coordinates): source = R coarse + (ox, oy), R = S_src / S)
    for (const t of tiles) if (t.src) { const P = t.src.M, R = P.xf[0] / t.M.xf[0]; t.M.from = [R, P.xf[1] - R * t.M.xf[1], P.xf[2] - R * t.M.xf[2]]; }
    const fades = fadeGroups.map((list) => {
      const G = {}, skins = [...new Set(list.map((k) => entries[k].T))];
      G.tris = range(sSink, () => { for (const T of skins) pushTris(T.tris, null); });
      // (the covers in entry order (a skin's fades blend in turn, its bands last), runs of one kind: [band?, range]; they keep the
      // stencil (a skin's covers overlap), cleared after)
      G.runs = [];
      for (const k of list) {
        const E = entries[k], band = !!E.band;
        if (!band && !E.map) continue;
        const sink = band ? bSink : fSink, a = sink.n;
        if (band) pushBand(E.box, zOf(k), rgbOf(E.f.color), E.f.alpha, E.f.band, recipe(E.f.band.mix));
        else pushFade(E.box, zOf(k), rgbOf(E.f.color), E.f.alpha, E.map);
        const last = G.runs[G.runs.length - 1];
        if (last && last[0] === band && last[1][1] === a) last[1][1] = sink.n; else G.runs.push([band, [a, sink.n]]);
      }
      // (then the skins' winding cleared over their whole boxes, stencil only: a fade's cover reaches only where it shows (a border
      // fade's box), which leaves the winding set elsewhere)
      G.clear = range(cSink, () => { for (const T of skins) pushBox(entries[list.find((k) => entries[k].T === T)].skinBox, 0, BLACK); });
      return G;
    });
    // GROUND UNDERLAY: a band UNDER_PX canvas px wide along each ground piece's inner sides (not its contour, ci 4) in its color, at
    // the farthest depth: every piece covers it, so it shows only where neighboring ground pieces leave a sub-pixel gap (levels of
    // detail, cuts), which per-sample coverage would otherwise show as dots of the sky (one sample of 8).
    // Only edges that two ground shapes drawn this frame share get the band: on any other (the ground's outline against the sky,
    // e.g. a ridge where the patch beyond faces away and is skipped) half the band stuck out past the ground as a ragged fringe of
    // straight segments. Inner cuts (shade, shore, lamp bands) always have ground on both sides.
    const zUnder = 1 - 1 / (N + 2), hw = UNDER_PX / 2 / F.fit, taper = TAPER_PX / F.fit, tol = UNDER_TOL_PX / F.fit;
    const isGround = (s) => s.pieces && s.pieces.length && (s.o.kind === 'patch' || s.o.kind === 'quad');
    const fr = ++uFrame;
    for (const s of F.shapes) if (isGround(s)) for (const id of edgeIds(s.o)) if (id >= 0) {
      if (uStamp[id] !== fr) { uStamp[id] = fr; uCount[id] = 0; }
      uCount[id]++;
    }
    const under = range(cSink, () => {
      for (const s of F.shapes) {
        if (!isGround(s)) continue;
        const ids = edgeIds(s.o);
        const banded = (tag) => { if (typeof tag !== 'number') return tag !== null; const id = ids[tag]; return id >= 0 && uStamp[id] === fr && uCount[id] > 1; };
        for (const p of s.pieces) {
          if (p.spike) continue;   // the grass edge's spikes stand over the sky: no underlay band
          // The piece's sides straight from its outline (its reference's, under its map M), into scratch buffers, nothing kept or
          // allocated: per side whether it is banded (its tag: a triangle edge's index, 'cut', 'lamp'; none for a contour (ci 4), a
          // near cut or an untagged side: nothing of the ground lies beyond those) and its loop's first and last side (a side with
          // `move` starts a loop, shape.js), for its neighbors.
          const r = p.ref || p, M = p.M, rgb = rgbOf(p.fill), rs = r.sides, ns = rs.length, gid = pix ? groundId(s, p) : -1;
          if (ns > BAND.length) { BAND = new Uint8Array(2 * ns); L0 = new Int32Array(2 * ns); L1 = new Int32Array(2 * ns); }
          let loop0 = 0;
          for (let j = 0; j < ns; j++) {
            const sd = rs[j];
            if (j > 0 && sd.move) loop0 = j;
            L0[j] = loop0;
            BAND[j] = sd.ci === 4 || sd.edge === 'near' ? 0 : banded(sd.edge ?? null) ? 1 : 0;
          }
          for (let j = ns - 1, end = ns - 1; j >= 0; j--) { if (j < ns - 1 && L0[j + 1] !== L0[j]) end = j; L1[j] = end; }
          for (let j = 0; j < ns; j++) {
            if (!BAND[j]) continue;
            const sd = rs[j];
            // an end that meets an unbanded side (where the ground's outline leaves this one, e.g. a contour across a ridge)
            // tapers to nothing over TAPER_PX: a full-width square end stuck out past the outline there, a bump per edge
            const openA = !BAND[j === L0[j] ? L1[j] : j - 1], openB = !BAND[j === L1[j] ? L0[j] : j + 1];
            let n = 0;
            const put = (x, y) => {
              if (M) { const X = M.a * x + M.c * y + M.e; y = M.b * x + M.d * y + M.f; x = X; }
              if (n) { const ddx = x - PX[n - 1], ddy = y - PY[n - 1]; CUM[n] = CUM[n - 1] + Math.sqrt(ddx * ddx + ddy * ddy); } else CUM[0] = 0;
              PX[n] = x; PY[n] = y; n++;
            };
            if (sd.kind === 'line') { put(sd.from.x, sd.from.y); put(sd.to.x, sd.to.y); }
            else {   // n + 1 points of the ellipse within tol, equally spaced in t: cos / sin of t by rotating one step at a time
              const e = sd.e, R = Math.max(e.a, e.b), sw = sd.t1 - sd.t0;
              const m = Math.min(64, Math.max(1, Math.ceil(Math.abs(sw) / (2 * Math.sqrt((2 * tol) / Math.max(R, tol))))));
              const ca = Math.cos(e.angle), sa = Math.sin(e.angle), dc = Math.cos(sw / m), ds = Math.sin(sw / m);
              let ct = Math.cos(sd.t0), st = Math.sin(sd.t0);
              for (let i = 0; i <= m; i++) {
                const c = ct * e.a, s2 = st * e.b;
                put(e.x + c * ca - s2 * sa, e.y + c * sa + s2 * ca);
                const c2 = ct * dc - st * ds; st = st * dc + ct * ds; ct = c2;
              }
            }
            const len = CUM[n - 1];
            const w = (d) => hw * Math.min(1, openA ? d / taper : 1, openB ? (len - d) / taper : 1);
            for (let i = 0; i + 1 < n; i++) band(PX[i], PY[i], PX[i + 1], PY[i + 1], w(CUM[i]), w(CUM[i + 1]), zUnder, rgb, gid);
          }
        }
      }
    });
    const shadows = [];
    for (const k of shadowList) {
      const { sh, hosts } = entries[k].sh;
      let hb = null;
      const G = {};
      G.hosts = range(sSink, () => {
        for (const s of hosts) for (const p of s.pieces) if (p.fill === litOf(s.o.fill)) {
          const T = triOf(p);
          pushTris(T.tris, p.M);
          const b = boxOf(T, p.M);
          hb = hb ? unionBox(hb, b) : b;
        }
      });
      if (!hb) continue;
      const S = trianglesOf({ sides: sh.sides }), sb = boxOf(S, null);
      G.shape = range(sSink, () => pushTris(S.tris, null));
      G.box = range(cSink, () => pushBox(sb, zOf(k), WHITE));   // white: the add pass is src x constant
      G.allBox = range(cSink, () => pushBox(unionBox(hb, sb), 0, BLACK));
      shadows.push(G);
    }
    return { sSink, cSink, fSink, bSink, fills, crescents, shadows, under, masks, fades, entries: N, ground: { data: gdata, n: gn }, recipes: { data: recData, n: recN } };
  }
  return { plan };
}
