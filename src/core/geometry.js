// Pure 2D/3D math -- no canvas.

export function vecSub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
export function vecCross(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
export function vecDot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
export function vecNormalize(v) { const l = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; }

// Wraps an angle into [-PI, PI].
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// ---------------------------------------------------------
// NODE SHAPES: spheroids and their support function
// ---------------------------------------------------------

// A spheroid of the volume of a sphere of radius `radius`: semi-axis ra = radius * squash
// along the unit `axis`, rp = radius / sqrt(squash) across it (squash < 1 flattens, > 1
// stretches). isSphere is exact (squash === 1), so callers can keep their closed forms.
// `cutDir` is the unit full-diameter direction (perpendicular to the axis) of the shape's
// cut: the meridian ellipse through both poles (semi-axes ra along the axis, rp along
// cutDir), a fixed 3D ellipse that is only drawn in the debug view. Every meridian is the
// same ellipse; `cut` (a hint vector, default world +x) says which one, projected
// perpendicular to the axis (world +z if the hint is parallel to it).
export function makeShape(radius, squash, axis, cut = { x: 1, y: 0, z: 0 }) {
  const l = Math.hypot(axis.x, axis.y, axis.z) || 1;
  const a = { x: axis.x / l, y: axis.y / l, z: axis.z / l };
  const perp = (h) => { const k = vecDot(h, a); return { x: h.x - k * a.x, y: h.y - k * a.y, z: h.z - k * a.z }; };
  let p = perp(cut);
  if (Math.hypot(p.x, p.y, p.z) < 1e-6) p = perp({ x: 0, y: 0, z: 1 });
  const pl = Math.hypot(p.x, p.y, p.z);
  const cutDir = { x: p.x / pl, y: p.y / pl, z: p.z / pl }, ra = radius * squash, rp = radius / Math.sqrt(squash);
  // Q = S^2 = rp^2 I + (ra^2 - rp^2) a a^T (row-major), and the principal frame for ellipsoid distances: the
  // semi-axes ex = [rp, rp, ra] along ux = [cutDir, a x cutDir, a] (three world unit vectors, flat).
  const rp2 = rp * rp, d = ra * ra - rp2, third = vecCross(a, cutDir);
  return {
    isSphere: squash === 1,
    axis: a,
    cutDir,
    ra,
    rp,
    Q: [rp2 + d * a.x * a.x, d * a.x * a.y, d * a.x * a.z, d * a.y * a.x, rp2 + d * a.y * a.y, d * a.y * a.z, d * a.z * a.x, d * a.z * a.y, rp2 + d * a.z * a.z],
    ex: [rp, rp, ra],
    ux: [cutDir.x, cutDir.y, cutDir.z, third.x, third.y, third.z, a.x, a.y, a.z],
  };
}

// A general ellipsoid whose z axis is the view axis and whose other two axes are in the screen
// plane: semi-axes a, b along the screen directions at angle phi (canvas angle, y down) and
// the first, and c along z. It is the shape the flat solid of a joint gives a node (render.js):
// its orthographic shadow along z is exactly the ellipse { a, b, phi }. Same interface as a
// spheroid for shapeMul / shapeForm / supportPoint / supportH (the matrices are row-major 3x3):
// Q = S^2, S the symmetric semi-axis matrix, Sinv its inverse.
export function ellipsoidShape(a, b, phi, c) {
  const cs = Math.cos(phi), sn = Math.sin(phi);
  const mat = (p, q, r) => [p * cs * cs + q * sn * sn, (p - q) * cs * sn, 0, (p - q) * cs * sn, p * sn * sn + q * cs * cs, 0, 0, 0, r];
  return {
    isSphere: false, flat: true, axes: [a, b, c], rot: { cs, sn },
    ex: [a, b, c], ux: [cs, sn, 0, -sn, cs, 0, 0, 0, 1],
    Q: mat(a * a, b * b, c * c), S: mat(a, b, c), Sinv: mat(1 / a, 1 / b, 1 / c),
  };
}

// M v for a row-major 3x3 matrix.
export function mat3Mul(M, v) {
  return { x: M[0] * v.x + M[1] * v.y + M[2] * v.z, y: M[3] * v.x + M[4] * v.y + M[5] * v.z, z: M[6] * v.x + M[7] * v.y + M[8] * v.z };
}

// S^2 n for a node shape (spheroid: rp^2 n + (ra^2 - rp^2) (axis . n) axis).
export function shapeMul(shape, n) {
  if (shape.Q) return mat3Mul(shape.Q, n);
  const k = (shape.ra * shape.ra - shape.rp * shape.rp) * vecDot(shape.axis, n), rp2 = shape.rp * shape.rp;
  return { x: rp2 * n.x + k * shape.axis.x, y: rp2 * n.y + k * shape.axis.y, z: rp2 * n.z + k * shape.axis.z };
}

// v^T S^2 w for the semi-axis matrix S of the shape (spheroid: S^2 = rp^2 I + (ra^2 - rp^2) a a^T).
export function shapeForm(shape, v, w) {
  if (shape.Q) return vecDot(v, mat3Mul(shape.Q, w));
  return shape.rp * shape.rp * vecDot(v, w) + (shape.ra * shape.ra - shape.rp * shape.rp) * vecDot(shape.axis, v) * vecDot(shape.axis, w);
}

// Support function of a node: the largest n . x over the body, for a unit n.
export function supportH(node, n) {
  return vecDot(node.center, n) + Math.sqrt(shapeForm(node.shape, n, n));
}

// The body's surface point with outward unit normal n: c + S^2 n / |S n|.
export function supportPoint(node, n) {
  const { shape } = node, q = shapeMul(shape, n), l = Math.sqrt(vecDot(n, q));
  return { x: node.center.x + q.x / l, y: node.center.y + q.y / l, z: node.center.z + q.z / l };
}

// The spheroid's orthographic shadow on the plane spanned by the unit vectors right and
// up: the ellipse { a, b, angle } (semi-axes, a >= b; angle of the a axis from `right`
// toward `up`), in the body's units. Its covariance is [[S2(r,r), S2(r,u)], [S2(r,u), S2(u,u)]].
export function shadowEllipse(shape, right, up) {
  const xx = shapeForm(shape, right, right), yy = shapeForm(shape, up, up), xy = shapeForm(shape, right, up);
  const mean = (xx + yy) / 2, diff = Math.hypot((xx - yy) / 2, xy);
  return { a: Math.sqrt(mean + diff), b: Math.sqrt(Math.max(mean - diff, 0)), angle: 0.5 * Math.atan2(2 * xy, xx - yy) };
}

// The shape's cut ellipse (makeShape) seen from the plane spanned by the unit vectors right
// and up: the image of the ellipse c + ra cos(t) axis + rp sin(t) cutDir. Returns
// { a, b, angle } like shadowEllipse plus its two projected diameters A (half the squash
// axis' line) and B (half the full-diameter line), as (right, up) components. b is 0 when
// the cut's plane is edge-on to the view, unlike the silhouette's.
export function cutEllipse(shape, right, up) {
  const A = { x: shape.ra * vecDot(shape.axis, right), y: shape.ra * vecDot(shape.axis, up) };
  const B = { x: shape.rp * vecDot(shape.cutDir, right), y: shape.rp * vecDot(shape.cutDir, up) };
  const xx = A.x * A.x + B.x * B.x, yy = A.y * A.y + B.y * B.y, xy = A.x * A.y + B.x * B.y;
  const mean = (xx + yy) / 2, diff = Math.hypot((xx - yy) / 2, xy);
  return { a: Math.sqrt(mean + diff), b: Math.sqrt(Math.max(mean - diff, 0)), angle: 0.5 * Math.atan2(2 * xy, xx - yy), A, B };
}

// ---------------------------------------------------------
// 3D SIGNED DISTANCES (negative inside) and root finding
// ---------------------------------------------------------

export function sdfSphere(p, c, r) {
  return Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) - r;
}

// Cone frustum (capsule) from sphere (a, ra) to sphere (b, rb). Not an
// exact distance, but the sign is right, which is all the roots need.
export function sdfFrustum(p, a, ra, b, rb) {
  const ab = vecSub(b, a), ap = vecSub(p, a);
  const t = Math.min(1, Math.max(0, vecDot(ap, ab) / (vecDot(ab, ab) || 1)));
  return Math.hypot(ap.x - ab.x * t, ap.y - ab.y * t, ap.z - ab.z * t) - (ra + (rb - ra) * t);
}

// Outward face planes { n, p, idx } of the convex hull of 3D points; empty when
// they are all coplanar (no volume).
export function hullPlanes(pts) {
  const planes = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) for (let k = j + 1; k < pts.length; k++) {
    const n = vecCross(vecSub(pts[j], pts[i]), vecSub(pts[k], pts[i]));
    if (Math.hypot(n.x, n.y, n.z) < 1e-9) continue;
    const nn = vecNormalize(n);
    let pos = false, neg = false;
    pts.forEach(q => {
      const d = vecDot(nn, vecSub(q, pts[i]));
      if (d > 1e-6) pos = true; else if (d < -1e-6) neg = true;
    });
    if (pos && neg) continue;
    if (!pos && !neg) return [];
    planes.push({ n: pos ? { x: -nn.x, y: -nn.y, z: -nn.z } : nn, p: pts[i], idx: [i, j, k] });
  }
  return planes;
}

// The visible flat face of three spheres: the plane tangent to all three on
// the outward side of `outN` (the centers' face normal). Returns { n, p, tri }
// (tri = the three contact points), or null when no tangent plane exists.
export function sphereFace(centers, radii, outN) {
  const e1 = vecSub(centers[1], centers[0]), e2 = vecSub(centers[2], centers[0]);
  const r1 = radii[0] - radii[1], r2 = radii[0] - radii[2];
  const a11 = vecDot(e1, e1), a12 = vecDot(e1, e2), a22 = vecDot(e2, e2);
  const det = a11 * a22 - a12 * a12;
  if (Math.abs(det) < 1e-12) return null;
  const a = (r1 * a22 - r2 * a12) / det, b = (r2 * a11 - r1 * a12) / det;
  const w = { x: a * e1.x + b * e2.x, y: a * e1.y + b * e2.y, z: a * e1.z + b * e2.z };
  const w2 = vecDot(w, w);
  if (w2 >= 1) return null;
  const h = Math.sqrt(1 - w2);
  const n = { x: w.x + h * outN.x, y: w.y + h * outN.y, z: w.z + h * outN.z };
  const at = (c, r) => ({ x: c.x + r * n.x, y: c.y + r * n.y, z: c.z + r * n.z });
  return { n, p: at(centers[0], radii[0]), tri: centers.map((c, i) => at(c, radii[i])) };
}

// Is p (on the face's plane) inside the face triangle?
export function pointInTriangle(p, [a, b, c]) {
  const n = vecCross(vecSub(b, a), vecSub(c, a));
  return [[a, b], [b, c], [c, a]].every(([u, v]) => vecDot(vecCross(vecSub(v, u), vecSub(p, u)), n) >= 0);
}

export function insideHull(planes, p) {
  return planes.length > 0 && planes.every(({ n, p: q }) => vecDot(n, vecSub(p, q)) < 0);
}

// A root of f in [lo, hi], given f(lo) and f(hi) differ in sign.
export function bisectRoot(f, lo, hi, iters = 24) {
  const loNeg = f(lo) < 0;
  for (let i = 0; i < iters; i++) {
    const mid = (lo + hi) / 2;
    if ((f(mid) < 0) === loNeg) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// The REAL ROOTS of the polynomial with coefficients c (highest degree first, degree <= 4), in closed form: quadratic formula,
// trigonometric / Cardano cubic, Ferrari's quartic (depressed, resolvent cubic). Leading coefficients negligible against the
// others are dropped (the degree falls). Roots are not deduplicated or sorted.
export function polyRealRoots(c) {
  // (ON SCALARS (2026-12-10): the same steps as before (normalized, scaled, the closed forms, the polish), without the arrays and
  // closures each call made: it was a frame's largest JS self time after the hulls' quartics (hullTwo))
  const len = c.length;
  let big = 0;
  for (let i = 0; i < len; i++) { const v = Math.abs(c[i]); if (v > big) big = v; }
  if (!(big > 0)) return [];
  let k = 0;
  while (k < len - 1 && Math.abs(c[k]) <= 1e-14 * big) k++;
  const n = len - 1 - k, lead = c[k];
  if (n <= 0) return [];
  const a1 = c[k + 1] / lead;
  if (n === 1) return [-a1];
  const a2 = c[k + 2] / lead, a3 = n >= 3 ? c[k + 3] / lead : 0, a4 = n >= 4 ? c[k + 4] / lead : 0;
  const out = [];
  if (n === 2) { quadRoots(a1, a2, out); return out; }
  if (c.scaled) { if (n === 3) cubicRoots(a1, a2, a3, out); else quarticRoots(a1, a2, a3, a4, out); return out; }
  // (SCALED (2026-12-10): roots far apart in size (a quartic in tan t with one root near 8000, the others under 5) made the
  // depressed quartic's terms 1e15 apart and Ferrari lost every root. Solved for w = x / lam, lam = max |a_k|^(1 / k) (every root
  // within 2 lam), then each root polished by two Newton steps on the original (kept only where they lower the residual))
  scaledRoots(n, a1, a2, a3, a4, out);
  return out;
}
// (monic x^n + a1 x^(n-1) + ... (n 3 or 4): scaled by lam, solved, each root polished on the original; pushed to out)
function scaledRoots(n, a1, a2, a3, a4, out) {
  let lam = Math.abs(a1);
  lam = Math.max(lam, Math.abs(a2) ** (1 / 2), Math.abs(a3) ** (1 / 3));
  if (n === 4) lam = Math.max(lam, Math.abs(a4) ** (1 / 4));
  if (!(lam > 0 && Number.isFinite(lam))) { if (n === 3) cubicRoots(a1, a2, a3, out); else quarticRoots(a1, a2, a3, a4, out); return; }
  const at = out.length;
  if (n === 3) cubicRoots(a1 / lam, a2 / lam ** 2, a3 / lam ** 3, out);
  else quarticRoots(a1 / lam, a2 / lam ** 2, a3 / lam ** 3, a4 / lam ** 4, out);
  for (let r = at; r < out.length; r++) {
    let x = out[r] * lam;
    for (let it = 0; it < 2; it++) {
      let f = 1, d = 0;
      d = d * x + f; f = f * x + a1; d = d * x + f; f = f * x + a2; d = d * x + f; f = f * x + a3;
      if (n === 4) { d = d * x + f; f = f * x + a4; }
      if (!(Math.abs(d) > 0)) break;
      const x2 = x - f / d;
      let f2 = 1;
      f2 = f2 * x2 + a1; f2 = f2 * x2 + a2; f2 = f2 * x2 + a3;
      if (n === 4) f2 = f2 * x2 + a4;
      if (Math.abs(f2) < Math.abs(f)) x = x2; else break;
    }
    out[r] = x;
  }
}
// (the monic closed forms, roots pushed to out (polyRealRoots): x^2 + b x + q)
function quadRoots(b, q, out) {
  const D = b * b - 4 * q;
  if (D < 0) { if (D > -1e-14 * (b * b + Math.abs(q))) out.push(-b / 2); return; }
  const s = Math.sqrt(D), r1 = -(b + Math.sign(b || 1) * s) / 2;   // (the stable pair: no cancellation)
  if (r1 !== 0) out.push(r1, q / r1); else out.push(0, -b);
}
// (x^3 + b x^2 + cc x + d: trigonometric / Cardano)
function cubicRoots(b, cc, d, out) {
  const p = cc - (b * b) / 3, q = (2 * b * b * b) / 27 - (b * cc) / 3 + d, sh = -b / 3;
  const D = (q * q) / 4 + (p * p * p) / 27;
  if (D > 0) { const s = Math.sqrt(D), u = Math.cbrt(-q / 2 + s), v = Math.cbrt(-q / 2 - s); out.push(u + v + sh); return; }
  if (p === 0) { out.push(sh); return; }
  const m = 2 * Math.sqrt(-p / 3), th = Math.acos(Math.max(-1, Math.min(1, ((3 * q) / (p * m))))) / 3;
  for (let j = 0; j < 3; j++) out.push(m * Math.cos(th - (2 * Math.PI * j) / 3) + sh);
}
// (x^4 + B x^3 + C x^2 + Dd x + E: Ferrari (depressed, the resolvent cubic solved scaled as its own polynomial))
const RQ = [], RM = [];
function quarticRoots(B, C, Dd, E, out) {
  const sh = -B / 4;
  const p = C - (3 * B * B) / 8, q = Dd - (B * C) / 2 + (B * B * B) / 8, r = E - (B * Dd) / 4 + (B * B * C) / 16 - (3 * B * B * B * B) / 256;
  if (Math.abs(q) <= 1e-14 * (1 + Math.abs(p) + Math.abs(r))) {   // (biquadratic: y^2 = z)
    RQ.length = 0;
    quadAny(p, r, RQ);
    for (let i = 0; i < RQ.length; i++) { const z = RQ[i]; if (z >= 0) { const y = Math.sqrt(z); out.push(y + sh, -y + sh); } }
    return;
  }
  // (the resolvent cubic's positive root m: y^4 + p y^2 + q y + r = (y^2 + p / 2 + m)^2 - 2 m (y - q / (4 m))^2)
  RM.length = 0;
  cubicAny(p, (p * p) / 4 - r, -(q * q) / 8, RM);
  let m = -Infinity;
  for (let i = 0; i < RM.length; i++) if (RM[i] > 0 && RM[i] > m) m = RM[i];
  if (!(m > 0)) return;
  const s = Math.sqrt(2 * m);
  for (let sg = 1; sg >= -1; sg -= 2) { RQ.length = 0; quadAny(sg * s, p / 2 + m - (sg * q) / (2 * s), RQ); for (let i = 0; i < RQ.length; i++) out.push(RQ[i] + sh); }
}
// (a monic quadratic / cubic as polyRealRoots([1, ...]) takes it: its small leading-term drop included)
function quadAny(b, q, out) {
  const big = Math.max(1, Math.abs(b), Math.abs(q));
  if (1 <= 1e-14 * big) { if (Math.abs(b) <= 1e-14 * big) return; out.push(-q / b); return; }
  quadRoots(b, q, out);
}
function cubicAny(b, cc, d, out) {
  const big = Math.max(1, Math.abs(b), Math.abs(cc), Math.abs(d));
  if (1 <= 1e-14 * big) { const r = polyRealRoots([1, b, cc, d]); for (const x of r) out.push(x); return; }
  scaledRoots(3, b, cc, d, 0, out);
}

// The unit direction f making the LEAST of f . d_i - s_i the largest (d_i unit vectors; for a sphere seen from an eye, d its
// direction and s its radius over its distance: the margin `partMargin` takes), as { f, t } (t that least value). The optimum is
// fixed by one, two or three of them, each case in closed form: one alone, f = d (t = 1 - s); two equal, f in their plane
// (A cos phi + B sin phi = s1 - s2); three equal, the line M f = s + t 1 met with the unit sphere (a quadratic in t). Found
// incrementally as the smallest enclosing circle (each one that the current optimum leaves below it enters the basis), with a
// final check (a violated one moved to the front and the pass run again: exact, no tolerance on the answer).
// THE HULL OF TWO ELLIPSES IN CLOSED FORM (2026-12-10): its sides { i, j, t, p, q } (as illusionRender.js hullSides: the outline
// passes from ellipse i to j at outward normal angle t, p on i, q on j), t increasing in [0, 2 pi). The supports
// h_k(t) = c_k . n + sqrt(n' P_k n) are equal exactly at a common outer tangent; sqrt Q0 - sqrt Q1 = D squared twice is the
// homogeneous quartic (Q0 + Q1 - D^2)^2 - 4 Q0 Q1 in (cos t, sin t): a quartic in tan t (polyRealRoots), each root t and t + pi,
// kept where h0 = h1 holds (squaring adds the others), polished by two Newton steps; the sides are where the higher support
// changes between the roots. Null when the roots do not make sense (an odd number of changes): the caller's own walk then.
export function hullTwo(E0, E1) {
  const form = (e) => { const ca = Math.cos(e.angle), sa = Math.sin(e.angle), a2 = e.a * e.a, b2 = e.b * e.b; return [a2 * ca * ca + b2 * sa * sa, (a2 - b2) * ca * sa, a2 * sa * sa + b2 * ca * ca]; };
  const F0 = form(E0), F1 = form(E1), c0 = E0.center, c1 = E1.center, dx = c1.x - c0.x, dy = c1.y - c0.y;
  const g = (c, s) => (c0.x - c1.x) * c + (c0.y - c1.y) * s + Math.sqrt(Math.max(0, F0[0] * c * c + 2 * F0[1] * c * s + F0[2] * s * s)) - Math.sqrt(Math.max(0, F1[0] * c * c + 2 * F1[1] * c * s + F1[2] * s * s));
  // (in u = tan t a quadratic form is [F0, 2 F1, F2] in u^0..u^2)
  const q0 = [F0[0], 2 * F0[1], F0[2]], q1 = [F1[0], 2 * F1[1], F1[2]];
  const W = [q0[0] + q1[0] - dx * dx, q0[1] + q1[1] - 2 * dx * dy, q0[2] + q1[2] - dy * dy];
  // (a POINT image (Q = 0): the quartic is W^2, its roots double: W's own roots instead, a quadratic)
  const pt = !(E0.a > 0) || !(E1.a > 0);
  let P;
  if (pt) P = W;
  else {
    P = [0, 0, 0, 0, 0];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) P[i + j] += W[i] * W[j] - 4 * q0[i] * q1[j];
  }
  // (the roots in u = tan t; each t and t + pi kept where h0 = h1 holds (squaring adds the others))
  const scale = Math.max(E0.a, E0.b, E1.a, E1.b, Math.hypot(dx, dy), 1e-12), tol = 1e-7 * scale, TAU = 2 * Math.PI, R = [];
  const take = (t) => {
    for (const k of [0, 1]) {
      const tk = t + k * Math.PI, c = Math.cos(tk), s = Math.sin(tk);
      if (Math.abs(g(c, s)) <= tol) R.push(tk < 0 ? tk + TAU : tk >= TAU ? tk - TAU : tk);
    }
  };
  const hi = P.slice().reverse(), big = Math.max(Math.abs(hi[0]), Math.abs(hi[1]), Math.abs(hi[2]), Math.abs(hi[3] || 0), Math.abs(hi[4] || 0));
  if (Math.abs(hi[0]) <= 1e-12 * big) take(Math.PI / 2);   // (a root at cos t = 0: u at infinity)
  for (const u of polyRealRoots(hi)) take(Math.atan(u));   // (polyRealRoots scales: a huge root (t near pi / 2) is kept accurate)
  if (!R.length) return [];
  R.sort((x, y) => x - y);
  const U = [];
  for (const t of R) if (!U.length || t - U[U.length - 1] > 1e-9) U.push(t);
  if (U.length > 1 && U[0] + TAU - U[U.length - 1] <= 1e-9) U.pop();
  const mids = U.map((t, k) => { const m = (t + (k + 1 < U.length ? U[k + 1] : U[0] + TAU)) / 2; return g(Math.cos(m), Math.sin(m)) >= 0 ? 0 : 1; });
  const out = [];
  for (let k = 0; k < U.length; k++) {
    const before = mids[(k + U.length - 1) % U.length], after = mids[k];
    if (before === after) continue;   // (a touch: no side)
    const t = U[k];
    out.push({ i: before, j: after, t, p: ellipsePoint(before ? E1 : E0, t), q: ellipsePoint(after ? E1 : E0, t) });
  }
  return out.length % 2 ? null : out;
}
export function maxMinCap(cons) {
  if (!cons.length) return null;
  const dot = (u, v) => u.x * v.x + u.y * v.y + u.z * v.z, EPS = 1e-12;
  const ok = (S, c) => dot(S.f, c.d) - c.s >= S.t - EPS;
  const one = (a) => ({ f: a.d, t: 1 - a.s });
  const two = (a, b) => {   // (both equal: in their plane, e1 = a.d, e2 the rest of b.d)
    const g = dot(a.d, b.d), e = { x: b.d.x - g * a.d.x, y: b.d.y - g * a.d.y, z: b.d.z - g * a.d.z }, l = Math.hypot(e.x, e.y, e.z);
    if (!(l > 1e-12)) return [];
    const P = 1 - g, Q = -l, R = Math.hypot(P, Q), k = (a.s - b.s) / R;   // (cos phi - s_a = cos(phi - gamma) - s_b: P cos phi + Q sin phi = s_a - s_b)
    if (!(Math.abs(k) <= 1)) return [];
    const ps = Math.atan2(Q, P), ac = Math.acos(k);
    return [ps + ac, ps - ac].map((ph) => { const c = Math.cos(ph), s = Math.sin(ph); return { f: { x: c * a.d.x + (s * e.x) / l, y: c * a.d.y + (s * e.y) / l, z: c * a.d.z + (s * e.z) / l }, t: c - a.s }; });
  };
  const three = (a, b, c) => {   // (M f = s + t 1: f = x + t y by Cramer, |f| = 1)
    const m = [a.d, b.d, c.d], det = dot(m[0], { x: m[1].y * m[2].z - m[1].z * m[2].y, y: m[1].z * m[2].x - m[1].x * m[2].z, z: m[1].x * m[2].y - m[1].y * m[2].x });
    if (!(Math.abs(det) > 1e-12)) return [];
    const solve = (r) => {   // (Cramer: columns of M^T replaced)
      const col = (u, v, w) => ({ x: u, y: v, z: w });
      const X = col(r[0], m[0].y, m[0].z), Y = col(r[1], m[1].y, m[1].z), Z = col(r[2], m[2].y, m[2].z);
      const d3 = (p, q, w) => p.x * (q.y * w.z - q.z * w.y) - p.y * (q.x * w.z - q.z * w.x) + p.z * (q.x * w.y - q.y * w.x);
      const dx = d3(X, Y, Z), dy = d3(col(m[0].x, r[0], m[0].z), col(m[1].x, r[1], m[1].z), col(m[2].x, r[2], m[2].z)), dz = d3(col(m[0].x, m[0].y, r[0]), col(m[1].x, m[1].y, r[1]), col(m[2].x, m[2].y, r[2]));
      return { x: dx / det, y: dy / det, z: dz / det };
    };
    const x = solve([a.s, b.s, c.s]), y = solve([1, 1, 1]);
    return polyRealRoots([dot(y, y), 2 * dot(x, y), dot(x, x) - 1]).map((t) => ({ f: { x: x.x + t * y.x, y: x.y + t * y.y, z: x.z + t * y.z }, t }));
  };
  const bestOf = (cands, set) => { let B = null; for (const S of cands) if ((!B || S.t > B.t) && set.every((c) => ok(S, c))) B = S; return B; };
  const best2 = (a, b) => bestOf([one(a), one(b), ...two(a, b)], [a, b]);
  const best3 = (a, b, c) => bestOf([one(a), one(b), one(c), ...two(a, b), ...two(a, c), ...two(b, c), ...three(a, b, c)], [a, b, c]);
  const L = [...cons];
  let S = null;
  for (let pass = 0; pass < 8; pass++) {
    S = one(L[0]);
    for (let i = 1; i < L.length; i++) {
      if (ok(S, L[i])) continue;
      S = one(L[i]);
      for (let j = 0; j < i; j++) {
        if (ok(S, L[j])) continue;
        S = best2(L[i], L[j]) || S;
        for (let k = 0; k < j; k++) if (!ok(S, L[k])) S = best3(L[i], L[j], L[k]) || S;
      }
    }
    const bad = L.findIndex((c) => !ok(S, c));
    if (bad < 0) break;
    L.unshift(...L.splice(bad, 1));
  }
  return S;
}

export function circleRimPoint(center, radius, angle) {
  return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
}

export function closestPointOnCircle(center, radius, point) {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  if (Math.hypot(dx, dy) < 1e-9) return { x: center.x + radius, y: center.y };
  return circleRimPoint(center, radius, Math.atan2(dy, dx));
}

// ---------------------------------------------------------
// CAPSULES (two circles joined by their outer tangent lines)
// ---------------------------------------------------------

// Directions from each center to the two tangent lines' touch points.
export function computePairTangents(c1, r1, c2, r2) {
  const dx = c2.x - c1.x, dy = c2.y - c1.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  const centerAngle = Math.atan2(dy, dx);
  const alpha = Math.asin((r1 - r2) / d);
  return { t1Angle: centerAngle + Math.PI / 2 - alpha, t2Angle: centerAngle - Math.PI / 2 + alpha };
}

// Edge t1 runs p1a (on c1) -> p1b (on c2); edge t2 runs p2a (on c2) -> p2b (on c1).
export function capsuleTangentPoints(c1, r1, c2, r2) {
  const { t1Angle, t2Angle } = computePairTangents(c1, r1, c2, r2);
  return {
    t1Angle, t2Angle,
    p1a: circleRimPoint(c1, r1, t1Angle),
    p1b: circleRimPoint(c2, r2, t1Angle),
    p2a: circleRimPoint(c2, r2, t2Angle),
    p2b: circleRimPoint(c1, r1, t2Angle),
  };
}

// ---------------------------------------------------------
// ELLIPSES (screen shadows of squashed nodes) AND THEIR HULL
// ---------------------------------------------------------
// An ellipse is { center, a, b, angle }: semi-axes and the a axis' angle from +x (canvas
// angles, clockwise on screen). Outward normals are given by their canvas angle th.

// Support function: the largest n . x over the ellipse, n = (cos th, sin th).
export function ellipseSupport(e, th) {
  const u = th - e.angle, c = Math.cos(u), s = Math.sin(u);
  return e.center.x * Math.cos(th) + e.center.y * Math.sin(th) + Math.sqrt(e.a * e.a * c * c + e.b * e.b * s * s);
}

// The boundary point whose outward normal is at angle th.
export function ellipsePoint(e, th) {
  const u = th - e.angle, c = Math.cos(u), s = Math.sin(u), l = Math.sqrt(e.a * e.a * c * c + e.b * e.b * s * s) || 1;
  const x = e.a * e.a * c / l, y = e.b * e.b * s / l, ca = Math.cos(e.angle), sa = Math.sin(e.angle);
  return { x: e.center.x + x * ca - y * sa, y: e.center.y + x * sa + y * ca };
}

// The ellipse's own parameter (the angle ctx.ellipse takes) of the point with normal angle th.
export function ellipseParam(e, th) {
  const u = th - e.angle;
  return Math.atan2(e.b * Math.sin(u), e.a * Math.cos(u));
}

// The point of the ellipse where the ray from its center toward `p` leaves it.
export function ellipseRayPoint(e, p) {
  const ca = Math.cos(e.angle), sa = Math.sin(e.angle), dx = p.x - e.center.x, dy = p.y - e.center.y;
  const x = (dx * ca + dy * sa) / e.a, y = (-dx * sa + dy * ca) / (e.b || 1e-9), l = Math.hypot(x, y);
  if (l < 1e-12) return { x: e.center.x + e.a * ca, y: e.center.y + e.a * sa };
  return { x: e.center.x + (e.a * x * ca - e.b * y * sa) / l, y: e.center.y + (e.a * x * sa + e.b * y * ca) / l };
}

// The boundary of the hull of two ellipses as arcs. Each is { k, from, to }: ellipse k
// (0 or 1) is on the boundary for normal angles from `from` down to `to` (canvas angles,
// decreasing = anticlockwise on screen). Consecutive arcs are joined by the common tangent
// segment at the normal angle where they meet. `whole`: one ellipse contains the other
// (arcs is then [{ k, from: 0, to: -2 PI }], k the one that contains).
export function ellipseHullArcs(e1, e2) {
  const g = (th) => ellipseSupport(e2, th) - ellipseSupport(e1, th);
  const roots = ellipseTangentAngles(e1, e2);
  if (roots.length < 2 || roots.length % 2) return { whole: true, arcs: [{ k: g(0) > 0 ? 1 : 0, from: 0, to: -Math.PI * 2 }] };
  // Walk the roots downward around the circle; the dominant ellipse of each gap is
  // read at its midpoint.
  const down = roots.slice().sort((a, b) => b - a);
  const arcs = down.map((from, i) => {
    const to = i + 1 < down.length ? down[i + 1] : down[0] - Math.PI * 2;
    return { k: g((from + to) / 2) > 0 ? 1 : 0, from, to };
  });
  return { whole: false, arcs };
}

// ---- exact tangents ----

const TWO_PI = Math.PI * 2;
const normAng = (a) => ((a % TWO_PI) + TWO_PI) % TWO_PI;

// Real roots of a x^3 + b x^2 + c x + d (trigonometric / Cardano).
function solveCubic(a, b, c, d) {
  if (Math.abs(a) < 1e-14 * (Math.abs(b) + Math.abs(c) + Math.abs(d))) {
    if (Math.abs(b) < 1e-14 * (Math.abs(c) + Math.abs(d))) return Math.abs(c) > 1e-300 ? [-d / c] : [];
    const disc = c * c - 4 * b * d;
    if (disc < 0) return [];
    const s = Math.sqrt(disc);
    return [(-c + s) / (2 * b), (-c - s) / (2 * b)];
  }
  const B = b / a, C = c / a, D = d / a, p = C - B * B / 3, q = 2 * B * B * B / 27 - B * C / 3 + D, sh = -B / 3;
  const disc = q * q / 4 + p * p * p / 27;
  if (disc > 1e-14 * (1 + Math.abs(q * q))) {
    const s = Math.sqrt(disc), u = Math.cbrt(-q / 2 + s), v = Math.cbrt(-q / 2 - s);
    return [u + v + sh];
  }
  if (Math.abs(p) < 1e-300) return [Math.cbrt(-q) + sh];
  const r = 2 * Math.sqrt(-p / 3), arg = Math.max(-1, Math.min(1, (3 * q) / (p * r))), phi = Math.acos(arg) / 3;
  return [0, 1, 2].map(k => r * Math.cos(phi - (TWO_PI * k) / 3) + sh);
}

// Real roots of c4 t^4 + c3 t^3 + c2 t^2 + c1 t + c0 (Ferrari), each polished by Newton on the polynomial.
function solveQuartic(c4, c3, c2, c1, c0) {
  const scaleC = Math.abs(c4) + Math.abs(c3) + Math.abs(c2) + Math.abs(c1) + Math.abs(c0);
  if (!(scaleC > 0)) return [];
  if (Math.abs(c4) < 1e-13 * scaleC) return solveCubic(c3, c2, c1, c0);
  const B = c3 / c4, C = c2 / c4, D = c1 / c4, E = c0 / c4;
  const p = C - 3 * B * B / 8, q = D - B * C / 2 + B * B * B / 8, r = E - B * D / 4 + B * B * C / 16 - 3 * B * B * B * B / 256, sh = -B / 4;
  let ys = [];
  if (Math.abs(q) < 1e-12 * (1 + Math.abs(p) + Math.abs(r))) {
    const disc = p * p - 4 * r;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      [(-p + s) / 2, (-p - s) / 2].forEach(z => { if (z >= 0) { const y = Math.sqrt(z); ys.push(y, -y); } });
    }
  } else {
    const zs = solveCubic(1, p, p * p / 4 - r, -q * q / 8).filter(z => z > 1e-14).sort((x, y) => y - x);
    if (zs.length) {
      const m = zs[0], s2m = Math.sqrt(2 * m);
      [[s2m, p / 2 + m - q / (2 * s2m)], [-s2m, p / 2 + m + q / (2 * s2m)]].forEach(([bb, cc]) => {
        const disc = bb * bb - 4 * cc;
        if (disc >= 0) { const s = Math.sqrt(disc); ys.push((-bb + s) / 2, (-bb - s) / 2); }
      });
    }
  }
  const f = (t) => (((c4 * t + c3) * t + c2) * t + c1) * t + c0, df = (t) => ((4 * c4 * t + 3 * c3) * t + 2 * c2) * t + c1;
  return ys.map(y => {
    let t = y + sh;
    for (let it = 0; it < 4; it++) { const d1 = df(t); if (Math.abs(d1) < 1e-300) break; const nt = t - f(t) / d1; if (!Number.isFinite(nt)) break; t = nt; }
    return t;
  });
}

// The normal angles of the tangent lines from a point p to an ellipse (two, closed form: the point's
// polar in the ellipse frame is a quadratic in t = tan u). None when p is inside.
export function pointEllipseTangents(p, e) {
  const ca = Math.cos(e.angle), sa = Math.sin(e.angle), dx = p.x - e.center.x, dy = p.y - e.center.y;
  const wx = dx * ca + dy * sa, wy = -dx * sa + dy * ca, a2 = e.a * e.a, b2 = e.b * e.b;
  const A = wy * wy - b2, B = 2 * wx * wy, C = wx * wx - a2, scaleC = Math.abs(A) + Math.abs(B) + Math.abs(C);
  const out = [], tol = 1e-9 * (1 + Math.abs(wx) + Math.abs(wy));
  const push = (u) => { [u, u + Math.PI].forEach(uu => { if (wx * Math.cos(uu) + wy * Math.sin(uu) >= -tol) out.push(normAng(uu + e.angle)); }); };
  if (Math.abs(A) < 1e-12 * scaleC) {
    push(Math.PI / 2);
    if (Math.abs(B) > 1e-12 * scaleC) push(Math.atan(-C / B));
  } else {
    const disc = B * B - 4 * A * C;
    if (disc >= 0) { const s = Math.sqrt(disc); push(Math.atan((-B + s) / (2 * A))); push(Math.atan((-B - s) / (2 * A))); }
  }
  return out;
}

// The normal angles theta where the supports of two ellipses are equal (the common tangent lines of their hull):
// h1(theta) = c1.n + s1 and h2 likewise, so s1 - s2 = (c2 - c1).n =: delta. Squaring twice (2 s1 s2 = q1 + q2 - delta^2,
// then 4 q1 q2 = R^2) leaves a quartic form in (cos, sin), a quartic in t = tan(theta), solved in closed form
// (Ferrari); the roots are checked against the original equation and polished on it. Up to 4 angles.
export function ellipseTangentAngles(e1, e2, scan = 96) {   // scan: the check's sign scan (angles); the fallback keeps 96
  const quad = (e) => {
    const c = Math.cos(e.angle), s = Math.sin(e.angle), a2 = e.a * e.a, b2 = e.b * e.b;
    return [a2 * c * c + b2 * s * s, 2 * (a2 - b2) * c * s, a2 * s * s + b2 * c * c];   // coefficients of cos^2, cos sin, sin^2
  };
  const q1 = quad(e1), q2 = quad(e2), dx = e2.center.x - e1.center.x, dy = e2.center.y - e1.center.y;
  const R = [q1[0] + q2[0] - dx * dx, q1[1] + q2[1] - 2 * dx * dy, q1[2] + q2[2] - dy * dy];
  // product of two forms (a, b, c) in t = sin / cos: coefficients of t^0 .. t^4
  const mul = (u, v) => [u[0] * v[0], u[0] * v[1] + u[1] * v[0], u[0] * v[2] + u[1] * v[1] + u[2] * v[0], u[1] * v[2] + u[2] * v[1], u[2] * v[2]];
  const P = mul(q1, q2), RR = mul(R, R), F = P.map((x, i) => 4 * x - RR[i]);
  // (the supports' difference from the same forms: one cos and sin per angle)
  const g = (th) => { const c = Math.cos(th), s = Math.sin(th), cc = c * c, cs = c * s, ss = s * s;
    return dx * c + dy * s + Math.sqrt(q2[0] * cc + q2[1] * cs + q2[2] * ss) - Math.sqrt(q1[0] * cc + q1[1] * cs + q1[2] * ss); };
  const scaleG = Math.abs(dx) + Math.abs(dy) + e1.a + e2.a + 1e-12;
  const cand = [];
  solveQuartic(F[4], F[3], F[2], F[1], F[0]).forEach(t => { const th = Math.atan(t); cand.push(th, th + Math.PI); });
  cand.push(Math.PI / 2, -Math.PI / 2);          // t = infinity: the quartic's degree drops there
  // polish on g (secant on a tiny bracket) and keep the true roots
  const roots = [];
  cand.forEach(th0 => {
    let th = th0;
    if (scan < 96 && Math.abs(g(th)) > 1e-6 * scaleG) return;   // (fast mode: a candidate the quartic got far from a root is the squaring's extra one)
    for (let it = 0; it < 6; it++) {
      const h = 1e-6, g0 = g(th);
      if (Math.abs(g0) <= 1e-13 * scaleG) break;      // converged
      const g1 = (g(th + h) - g(th - h)) / (2 * h);
      if (Math.abs(g1) < 1e-14) break;
      const nt = th - g0 / g1;
      if (!Number.isFinite(nt) || Math.abs(nt - th) > 0.05) break;
      th = nt;
    }
    if (Math.abs(g(th)) < 1e-9 * scaleG) {
      const a = normAng(th);
      if (!roots.some(r => Math.abs(normAng(r - a + Math.PI) - Math.PI) < 1e-7)) roots.push(a);
    }
  });
  // The quartic is ill-conditioned for some pairs (two far-apart, nearly parallel ellipses lose their roots), so what it
  // found is checked against a 96-angle sign scan: the number of crossings must match (the scan can only under-count by
  // missing two crossings within a 1/96 turn, where the quartic then has to agree), else the bisected scan is the answer.
  const sign = (th) => g(th) < 0;
  let scanned = 0, prevSign = sign(0);
  for (let i = 1; i <= scan; i++) { const cur = sign((i / scan) * TWO_PI); if (cur !== prevSign) scanned++; prevSign = cur; }
  const srt = roots.slice().sort((a, b) => a - b);
  let changes = 0;
  srt.forEach(r => { if (sign(r + 1e-5) !== sign(r - 1e-5)) changes++; });
  if (srt.length % 2 === 0 && changes === srt.length && srt.length >= scanned) return srt;
  return sampledTangentAngles(g);
}

// The fallback: sign changes of g over 96 angles, bisected.
function sampledTangentAngles(g) {
  const samples = 96, roots = [];
  let prev = g(0);
  for (let i = 1; i <= samples; i++) {
    const th = (i / samples) * TWO_PI, cur = g(th);
    if ((prev < 0) !== (cur < 0)) {
      let lo = ((i - 1) / samples) * TWO_PI, hi = th, flo = prev;
      for (let it = 0; it < 44; it++) { const mid = (lo + hi) / 2, fm = g(mid); if ((fm < 0) === (flo < 0)) { lo = mid; flo = fm; } else hi = mid; }
      roots.push(normAng((lo + hi) / 2));
    }
    prev = cur;
  }
  return roots;
}

// ---- hulls of ellipses, arcs and polygons, as exact outlines ----

// The boundary of the convex hull of some convex shapes: `items` are { pts } (points: their hull),
// { e } (a whole ellipse) or { e, th0, th1 } (the arc of e whose outward normals run from th0 to th1, increasing; it
// also contributes its two end points); an item may carry `skip` (its arcs are cut by a chord). The hull's support
// is the largest of the shapes' supports, so the boundary follows one shape between the normal angles where two
// supports are equal, and those are all closed form: edge normals of the point hull, the two tangents from a point
// to an ellipse, the common tangents of two ellipses (ellipseTangentAngles), the ends of an arc's range.
// Returns the loop in decreasing normal angle (anticlockwise on screen) as ops: { k: 'p', p } (a corner) and
// { k: 'e', e, from, to, skip } (the arc of e for the normal angles from `from` down to `to`); consecutive ops are
// joined by the straight common tangents. See shapes.js traceOutline.
export function hullOutline(items, scan = 96) {   // scan: ellipseTangentAngles' check
  const verts = [], ells = [];
  items.forEach(it => {
    if (it.pts) { it.pts.forEach(p => verts.push(p)); return; }
    const e = { center: it.e.center, a: it.e.a, b: Math.max(it.e.b, 1e-9), angle: it.e.angle };
    if (it.th0 === undefined) ells.push({ e, full: true, skip: !!it.skip });
    else {
      const span = normAng(it.th1 - it.th0) || TWO_PI;
      ells.push({ e, full: false, th0: normAng(it.th0), span, skip: !!it.skip });
      verts.push(ellipsePoint(e, it.th0), ellipsePoint(e, it.th1));
    }
  });
  const hv = verts.length ? convexHull(verts) : [];
  const inRange = (E, th) => E.full || normAng(th - E.th0) <= E.span + 1e-12;
  const crit = [0];
  for (let i = 0; i < hv.length; i++) {
    const a = hv[i], b = hv[(i + 1) % hv.length];
    if (a === b) continue;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    crit.push(normAng(ang + Math.PI / 2), normAng(ang - Math.PI / 2));
  }
  ells.forEach((E, i) => {
    hv.forEach(v => pointEllipseTangents(v, E.e).forEach(a => crit.push(a)));
    for (let j = i + 1; j < ells.length; j++) ellipseTangentAngles(E.e, ells[j].e, scan).forEach(a => crit.push(a));
    if (!E.full) crit.push(E.th0, normAng(E.th0 + E.span));
  });
  const angles = crit.sort((x, y) => x - y).filter((a, i, arr) => i === 0 || a - arr[i - 1] > 1e-12);
  // the dominant component in each gap between critical angles: a hull vertex (index) or an ellipse (id n + index)
  const nv = hv.length, runs = [];
  for (let i = 0; i < angles.length; i++) {
    const a = angles[i], b = i + 1 < angles.length ? angles[i + 1] : angles[0] + TWO_PI, m = (a + b) / 2, nx = Math.cos(m), ny = Math.sin(m);
    let best = -Infinity, id = -1;
    for (let k = 0; k < nv; k++) { const s = hv[k].x * nx + hv[k].y * ny; if (s > best + 1e-12) { best = s; id = k; } }
    ells.forEach((E, k) => { if (inRange(E, m)) { const s = ellipseSupport(E.e, m); if (s > best + 1e-9) { best = s; id = nv + k; } } });
    if (id < 0) continue;
    if (runs.length && runs[runs.length - 1].id === id) runs[runs.length - 1].b = b; else runs.push({ id, a, b });
  }
  if (runs.length > 1 && runs[0].id === runs[runs.length - 1].id) { const last = runs.pop(); runs[0].a = last.a - TWO_PI; }
  const ops = [];
  for (let i = runs.length - 1; i >= 0; i--) {
    const r = runs[i];
    if (r.id < nv) ops.push({ k: 'p', p: hv[r.id] });
    else { const E = ells[r.id - nv]; ops.push({ k: 'e', e: E.e, from: r.b, to: r.a, skip: E.skip }); }
  }
  return ops;
}

// The outline's boundary as a polygon with chords within `tol` of the arcs (for the boolean operations, which work
// on polygons): corners as they are, an arc cut at normal-angle steps sqrt(8 tol / rho), rho = a^2 b^2 / h^3 the
// radius of curvature (h the support in that direction), so the sagitta is the same everywhere.
export function outlinePolygon(ops, tol) {
  const out = [];
  ops.forEach(op => {
    if (op.k === 'p') { out.push(op.p); return; }
    if (op.skip) { out.push(ellipsePoint(op.e, op.from), ellipsePoint(op.e, op.to)); return; }
    const e = op.e, a2b2 = e.a * e.a * e.b * e.b;
    let th = op.from, guard = 0;
    while (th > op.to && guard++ < 4000) {
      out.push(ellipsePoint(e, th));
      const u = th - e.angle, h2 = e.a * e.a * Math.cos(u) ** 2 + e.b * e.b * Math.sin(u) ** 2, rho = a2b2 / (h2 * Math.sqrt(h2));
      th -= Math.max(1e-3, Math.min(0.6, Math.sqrt((8 * tol) / Math.max(rho, 1e-9))));
    }
    out.push(ellipsePoint(e, op.to));
  });
  return out;
}

// A whole ellipse as a polygon with chords within tol.
export function ellipsePolygon(e, tol) {
  return outlinePolygon([{ k: 'e', e: { center: e.center, a: e.a, b: Math.max(e.b, 1e-9), angle: e.angle }, from: TWO_PI, to: 0 }], tol).slice(0, -1);
}

// The perspective image of a 3D circle (center, radius, in the plane of the unit vectors frame.u / frame.v) is an
// ellipse: a conic through the images of any five of its points, so the five exact projections give it in closed
// form (a 5 x 5 solve, then center, axes and angle of the conic). An edge-on or degenerate circle falls back to the
// ellipse with the projected conjugate diameters. projectPoint: world -> { x, y }.
export function projectedCircleEllipse(center, radius, frame, projectPoint) {
  const P = (th) => {
    const c = Math.cos(th) * radius, s = Math.sin(th) * radius;
    return projectPoint({ x: center.x + frame.u.x * c + frame.v.x * s, y: center.y + frame.u.y * c + frame.v.y * s, z: center.z + frame.u.z * c + frame.v.z * s });
  };
  const fromDiameters = () => {
    const p0 = P(0), p1 = P(Math.PI / 2), p2 = P(Math.PI), p3 = P(1.5 * Math.PI);
    const cx = (p0.x + p1.x + p2.x + p3.x) / 4, cy = (p0.y + p1.y + p2.y + p3.y) / 4;
    const ux = (p0.x - p2.x) / 2, uy = (p0.y - p2.y) / 2, vx = (p1.x - p3.x) / 2, vy = (p1.y - p3.y) / 2;
    const xx = ux * ux + vx * vx, yy = uy * uy + vy * vy, xy = ux * uy + vx * vy, mean = (xx + yy) / 2, diff = Math.hypot((xx - yy) / 2, xy);
    return { center: { x: cx, y: cy }, a: Math.sqrt(mean + diff), b: Math.sqrt(Math.max(mean - diff, 0)), angle: 0.5 * Math.atan2(2 * xy, xx - yy) };
  };
  const pts = [0, 1, 2, 3, 4].map(k => P((k * TWO_PI) / 5 + 0.3));
  const mx = pts.reduce((s, p) => s + p.x, 0) / 5, my = pts.reduce((s, p) => s + p.y, 0) / 5;
  const sc = Math.max(...pts.map(p => Math.hypot(p.x - mx, p.y - my))) || 1;
  // A x^2 + B x y + C y^2 + D x + E y = 1 in the centered, scaled coordinates
  const M = pts.map(p => { const x = (p.x - mx) / sc, y = (p.y - my) / sc; return [x * x, x * y, y * y, x, y, 1]; });
  for (let c = 0; c < 5; c++) {
    let piv = c;
    for (let r = c + 1; r < 5; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-10) return fromDiameters();
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < 5; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k < 6; k++) M[r][k] -= f * M[c][k];
    }
  }
  const [A, B, C, D, E] = M.map((row, i) => row[5] / row[i]);
  const det = 4 * A * C - B * B;
  if (!(det > 1e-12)) return fromDiameters();
  const cx = (B * E - 2 * C * D) / det, cy = (B * D - 2 * A * E) / det, k = 1 - (D * cx + E * cy) / 2;
  const mean = (A + C) / 2, diff = Math.hypot((A - C) / 2, B / 2), l1 = (mean + diff) / k, l2 = (mean - diff) / k;
  if (!(k > 0 && l2 > 0)) return fromDiameters();
  // the major axis is along the eigenvector of the smaller eigenvalue
  return { center: { x: mx + cx * sc, y: my + cy * sc }, a: sc / Math.sqrt(l2), b: sc / Math.sqrt(l1), angle: 0.5 * Math.atan2(B, A - C) + Math.PI / 2 };
}

// The capsule of two ellipses (their hull) as a polygon of boundary points (chords within tol of the arcs), plus the
// two common tangent segments (the straight edges between the arcs) as [from, to] pairs; none when one ellipse
// contains the other.
export function ellipseCapsule(e1, e2, tol = 0.05) {
  const { whole, arcs } = ellipseHullArcs(e1, e2), es = [e1, e2];
  if (whole) return { poly: ellipsePolygon(es[arcs[0].k], tol), lines: [] };
  const lines = [];
  const ops = arcs.map((arc, i) => {
    const next = arcs[(i + 1) % arcs.length];
    lines.push([ellipsePoint(es[arc.k], arc.to), ellipsePoint(es[next.k], next.from)]);
    return { k: 'e', e: es[arc.k], from: arc.from, to: arc.to };
  });
  return { poly: outlinePolygon(ops, tol), lines };
}

// ---------------------------------------------------------
// POLYGONS
// ---------------------------------------------------------

// Monotone chain convex hull.
export function convexHull(points) {
  const pts = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [], upper = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

// ---------------------------------------------------------
// LINE / CIRCLE INTERSECTIONS
// ---------------------------------------------------------

// First point where segment from -> to crosses the circle, or null.
export function segmentCircleHit(from, to, center, radius) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const fx = from.x - center.x, fy = from.y - center.y;
  const a = dx * dx + dy * dy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0 || a <= 1e-9) return null;
  const sqrtDisc = Math.sqrt(disc);
  const t = [(-b - sqrtDisc) / (2 * a), (-b + sqrtDisc) / (2 * a)].find(t => t >= 0 && t <= 1);
  return t === undefined ? null : { x: from.x + dx * t, y: from.y + dy * t };
}

// Is the point inside the (any, simple) polygon? Even-odd ray cast.
export function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// ---- loops with elliptic-arc edges (the joint bodies' booleans, render.js drawAtJoints) ----
// A loop is a list of points; a point may carry `arc` = { c, U, V, t0, t1 }: the edge from the previous point to it is
// c + U cos t + V sin t for t from t0 to t1 (c the center, U / V conjugate semi-diameters, so an affine map carries the
// arc by mapping c, U and V), else a straight line. The crossings and tests below are closed form on the exact edges,
// except where an arc meets a circle or another arc (a quartic, `circleRoots`): bisected to machine precision.

export const arcPoint = (a, t) => ({ x: a.c.x + a.U.x * Math.cos(t) + a.V.x * Math.sin(t), y: a.c.y + a.U.y * Math.cos(t) + a.V.y * Math.sin(t) });
const subArc = (a, u0, u1) => a && { c: a.c, U: a.U, V: a.V, t0: a.t0 + u0 * (a.t1 - a.t0), t1: a.t0 + u1 * (a.t1 - a.t0) };
export const reverseArc = (a) => a && { c: a.c, U: a.U, V: a.V, t0: a.t1, t1: a.t0 };
// An affine map of the plane applied to an arc (f: points, lin: its linear part, on vectors).
export const mapArc = (a, f, lin) => a && { c: f(a.c), U: lin(a.U), V: lin(a.V), t0: a.t0, t1: a.t1 };
// The arc ctx.ellipse(cx, cy, rx, ry, rot, a0, a1, ccw) draws (ccw: decreasing angle).
export function ellipseArc(cx, cy, rx, ry, rot, a0, a1, ccw) {
  const c = Math.cos(rot), s = Math.sin(rot);
  let t1 = a1;
  if (ccw) { while (t1 > a0) t1 -= TWO_PI; } else { while (t1 < a0) t1 += TWO_PI; }
  return { c: { x: cx, y: cy }, U: { x: rx * c, y: rx * s }, V: { x: -ry * s, y: ry * c }, t0: a0, t1 };
}
// ctx.ellipse's arguments for an arc: its principal axes (U, V turned by d, tan 2d = 2 U.V / (U.U - V.V)), the angle
// reversed where they are a mirror image of the canvas' frame.
export function canvasArc(a) {
  const { U, V } = a, uu = U.x * U.x + U.y * U.y, vv = V.x * V.x + V.y * V.y, uv = U.x * V.x + U.y * V.y;
  const d = 0.5 * Math.atan2(2 * uv, uu - vv), cd = Math.cos(d), sd = Math.sin(d);
  const P = { x: U.x * cd + V.x * sd, y: U.y * cd + V.y * sd }, Q = { x: -U.x * sd + V.x * cd, y: -U.y * sd + V.y * cd };
  const sg = P.x * Q.y - P.y * Q.x >= 0 ? 1 : -1, a0 = sg * (a.t0 - d), a1 = sg * (a.t1 - d);
  return [a.c.x, a.c.y, Math.hypot(P.x, P.y), Math.hypot(Q.x, Q.y), Math.atan2(P.y, P.x), a0, a1, a1 < a0];
}
const crs = (p, q) => p.x * q.y - p.y * q.x;
// Twice the loop's signed area (shoelace terms for straight edges, the exact integral for arcs).
export function loopArea2(loop) {
  let s = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[(i + loop.length - 1) % loop.length], q = loop[i], a = q.arc, z = q.bez;
    s += a ? crs(a.c, a.U) * (Math.cos(a.t1) - Math.cos(a.t0)) + crs(a.c, a.V) * (Math.sin(a.t1) - Math.sin(a.t0)) + crs(a.U, a.V) * (a.t1 - a.t0)
      : z ? crs(p, q) + bezSegRatio(z.w) * ((z.x - p.x) * (q.y - p.y) - (z.y - p.y) * (q.x - p.x)) : crs(p, q);
  }
  return s;
}
// The fraction along arc a of the angle t (any turn of it), or null if t is not on the arc.
const fracOn = (a, t) => {
  const lo = Math.min(a.t0, a.t1), span = Math.abs(a.t1 - a.t0);
  if (span < 1e-15) return null;
  const tt = lo + (((t - lo) % TWO_PI) + TWO_PI) % TWO_PI;
  return tt - lo <= span + 1e-12 ? (tt - a.t0) / (a.t1 - a.t0) : null;
};
const edgePoint = (p, q, a, u) => (a ? arcPoint(a, a.t0 + u * (a.t1 - a.t0)) : { x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u });
const edgeBox = (p, q, a) => {
  if (!a) return { x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x), y0: Math.min(p.y, q.y), y1: Math.max(p.y, q.y) };
  const rx = Math.hypot(a.U.x, a.V.x), ry = Math.hypot(a.U.y, a.V.y);
  return { x0: a.c.x - rx, x1: a.c.x + rx, y0: a.c.y - ry, y1: a.c.y + ry };
};
const meet = (b, c) => b.x0 <= c.x1 && c.x0 <= b.x1 && b.y0 <= c.y1 && c.y0 <= b.y1;
// The loop's box (its arcs' whole ellipses: a loose bound).
export function loopBox(loop) {
  return loop.reduce((b, q, i) => {
    const e = edgeBox(loop[(i + loop.length - 1) % loop.length], q, q.arc);
    return { x0: Math.min(b.x0, e.x0), y0: Math.min(b.y0, e.y0), x1: Math.max(b.x1, e.x1), y1: Math.max(b.y1, e.y1) };
  }, { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
}
// Where the edge p -> q (arc a, or straight) crosses the segment s0 -> s1: [{ u (on the edge), s (on the segment) }].
function edgeSegmentHits(p, q, a, s0, s1) {
  const rx = s1.x - s0.x, ry = s1.y - s0.y, out = [];
  if (!a) {
    const sx = q.x - p.x, sy = q.y - p.y, den = sx * ry - sy * rx, wx = s0.x - p.x, wy = s0.y - p.y;
    if (Math.abs(den) < 1e-18) return out;
    const u = (wx * ry - wy * rx) / den, s = (wx * sy - wy * sx) / den;
    if (u >= 0 && u <= 1 && s >= 0 && s <= 1) out.push({ u, s });
    return out;
  }
  // n . X(t) = n . s0 with n the segment's normal: A cos t + B sin t = C
  const nx = -ry, ny = rx, A = nx * a.U.x + ny * a.U.y, B = nx * a.V.x + ny * a.V.y, C = nx * (s0.x - a.c.x) + ny * (s0.y - a.c.y);
  const R = Math.hypot(A, B);
  if (!(R > 0) || Math.abs(C) >= R) return out;
  const phi = Math.atan2(B, A), del = Math.acos(C / R), l2 = rx * rx + ry * ry;
  [phi + del, phi - del].forEach(t => {
    const u = fracOn(a, t);
    if (u === null) return;
    const X = arcPoint(a, t), s = ((X.x - s0.x) * rx + (X.y - s0.y) * ry) / l2;
    if (s >= 0 && s <= 1) out.push({ u, s });
  });
  return out;
}
// Fractions u in (0, 1), ascending, where the edge p -> q (arc a, or straight) crosses the circle.
function edgeCircleHits(p, q, a, center, radius) {
  const out = [];
  if (!a) {
    const dx = q.x - p.x, dy = q.y - p.y, fx = p.x - center.x, fy = p.y - center.y;
    const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - radius * radius, disc = B * B - 4 * A * C;
    if (disc <= 0 || A <= 1e-12) return out;
    const r = Math.sqrt(disc);
    [(-B - r) / (2 * A), (-B + r) / (2 * A)].forEach(u => { if (u > 0 && u < 1) out.push(u); });
    return out;
  }
  return circleRoots(a, center, radius).filter(u => u > 0 && u < 1);
}
// Fractions u in [0, 1] along arc b where G(X) = (X - c)^T A (X - c) - k CHANGES SIGN (A symmetric 2 x 2 as [a00, a01, a11]; a touch
// is no crossing). Along the arc X - c = d + U cos t + V sin t, so G is the trigonometric quartic
// K0 + K1 cos 2s + K2 sin 2s + K3 cos s + K4 sin s, s = t - (the arc's middle) (IN CLOSED FORM, 2026-12-10; it was a subdividing
// search with a second-derivative bound, ~40 evaluations deep at a touch). G' has the same form; in z = tan(s / 2) each is a
// polynomial quartic (polyRealRoots; s = +-pi, z's infinity, is at most the arc's ends). G' 's roots cut the arc into pieces where
// G is monotone: at most one root each, where the ends' signs differ, found by Newton kept inside the bracket.
const trigQuartic = (K0, K1, K2, K3, K4) => [K0 + K1 - K3, 2 * K4 - 4 * K2, 2 * K0 - 6 * K1, 4 * K2 + 2 * K4, K0 + K1 + K3];
function conicRoots(b, c, A, k) {
  const q = (p, r) => A[0] * p.x * r.x + A[1] * (p.x * r.y + p.y * r.x) + A[2] * p.y * r.y;
  const d = { x: b.c.x - c.x, y: b.c.y - c.y }, uu = q(b.U, b.U), vv = q(b.V, b.V);
  const k0 = q(d, d) + (uu + vv) / 2 - k, k1 = (uu - vv) / 2, k2 = q(b.U, b.V), k3 = 2 * q(d, b.U), k4 = 2 * q(d, b.V);
  if (Math.abs(k0) > Math.hypot(k1, k2) + Math.hypot(k3, k4)) return [];   // (G keeps K0's sign on the whole ellipse)
  const span = b.t1 - b.t0, h = span / 2, tm = b.t0 + h;
  // (turned to s = t - tm: (K1, K2) by 2 tm, (K3, K4) by tm)
  const c1 = Math.cos(tm), s1 = Math.sin(tm), c2 = Math.cos(2 * tm), s2 = Math.sin(2 * tm);
  const K0 = k0, K1 = k1 * c2 + k2 * s2, K2 = -k1 * s2 + k2 * c2, K3 = k3 * c1 + k4 * s1, K4 = -k3 * s1 + k4 * c1;
  const f = (s) => K0 + K1 * Math.cos(2 * s) + K2 * Math.sin(2 * s) + K3 * Math.cos(s) + K4 * Math.sin(s);
  const df = (s) => -2 * K1 * Math.sin(2 * s) + 2 * K2 * Math.cos(2 * s) - K3 * Math.sin(s) + K4 * Math.cos(s);
  const ha = Math.abs(h), cuts = [-ha];   // (a negative span (t1 < t0): the same stretch, u counted from the other end)
  for (const z of polyRealRoots(trigQuartic(0, 2 * K2, -2 * K1, K4, -K3))) { const s = 2 * Math.atan(z); if (s > -ha && s < ha) cuts.push(s); }
  cuts.push(ha);
  cuts.sort((x, y) => x - y);
  const out = [];
  let s0 = cuts[0], f0 = f(s0);
  for (let i = 1; i < cuts.length; i++) {
    const s1e = cuts[i], f1 = f(s1e);
    if (s1e > s0 && (f0 < 0) !== (f1 < 0)) {
      let lo = s0, hi = s1e, flo = f0, x = (lo + hi) / 2;
      for (let it = 0; it < 60 && hi - lo > 1e-15 * (1 + Math.abs(span)); it++) {
        const fx = f(x);
        if (fx === 0) { lo = hi = x; break; }
        if ((fx < 0) === (flo < 0)) { lo = x; flo = fx; } else hi = x;
        const dx = df(x), xn = dx ? x - fx / dx : NaN;
        if (xn > lo && xn < hi) { if (Math.abs(xn - x) <= 1e-15 * (1 + Math.abs(x))) { lo = hi = xn; break; } x = xn; } else x = (lo + hi) / 2;
      }
      const r = (lo + hi) / 2;
      out.push(span ? (r + h) / span : 0);
    }
    s0 = s1e; f0 = f1;
  }
  return out;
}
// Fractions u along arc a where it is at distance r from the point o.
const circleRoots = (a, o, r) => conicRoots(a, o, [1, 0, 1], r * r);
// Where two arcs cross: [{ u (on a), s (on b) }]. a's ellipse is (X - c)^T (J J^T)^-1 (X - c) = 1 with J = [U V]; times
// det(J)^2 it is (X - c)^T adj(J J^T) (X - c) = det(J)^2, which stays well scaled for a thin ellipse (the inverse, or mapping
// a to the unit circle, blew the other arc up by a's aspect ratio and the root search with it). The point's angle on a is
// that of adj(J) (X - c), signed by det(J).
function arcArcHits(a, b) {
  const det = a.U.x * a.V.y - a.U.y * a.V.x;
  if (!(Math.abs(det) > 0)) return [];
  const p = a.U.x * a.U.x + a.V.x * a.V.x, q = a.U.x * a.U.y + a.V.x * a.V.y, r = a.U.y * a.U.y + a.V.y * a.V.y, sg = Math.sign(det), out = [];
  conicRoots(b, a.c, [r, -q, p], det * det).forEach(s => {
    const X = arcPoint(b, b.t0 + s * (b.t1 - b.t0)), dx = X.x - a.c.x, dy = X.y - a.c.y;
    const u = fracOn(a, Math.atan2(sg * (a.U.x * dy - a.U.y * dx), sg * (dx * a.V.y - dy * a.V.x)));
    if (u !== null) out.push({ u, s });
  });
  return out;
}
// Where the edge p -> q (arc a or straight) crosses the edge r -> w (arc b or straight): [{ u, s }] (fractions on each).
function edgeEdgeHits(p, q, a, r, w, b) {
  if (a && b) return arcArcHits(a, b);
  if (!a) return edgeSegmentHits(r, w, b, p, q).map(h => ({ u: h.s, s: h.u }));
  return edgeSegmentHits(p, q, a, r, w);
}
// A loop that crosses itself (a joint ring seen nearly edge-on is a figure of eight on screen) as simple loops, cut at its
// crossings: at a crossing of edges i and k, the stretch from one to the other closes into a loop and so does the rest.
// The union of the pieces is what the even-odd rule fills of the loop where the pieces don't overlap (a figure of eight).
export function untwistLoop(loop, depth = 0) {
  const n = loop.length, E = 1e-9;
  if (depth > 8 || n < 2) return [loop];
  // the edges' boxes swept in x: only pairs whose boxes overlap are tested
  const boxes = loop.map((q, i) => edgeBox(loop[(i + n - 1) % n], q, q.arc)), order = boxes.map((_, i) => i).sort((i, k) => boxes[i].x0 - boxes[k].x0);
  for (let oi = 0; oi < n; oi++) {
    const i0 = order[oi], bi = boxes[i0];
    for (let ok = oi + 1; ok < n && boxes[order[ok]].x0 <= bi.x1; ok++) {
      const k0 = order[ok], bk = boxes[k0];
      if (bk.y0 > bi.y1 || bi.y0 > bk.y1) continue;
      // (straight neighbors meet only at their shared point; arcs can cross a neighbor elsewhere)
      const i = Math.min(i0, k0), k = Math.max(i0, k0), adjacent = k - i === 1 || (i === 0 && k === n - 1);
      if (adjacent && !loop[i].arc && !loop[k].arc) continue;
      const p = loop[(i + n - 1) % n], q = loop[i], r = loop[k - 1], w = loop[k];
      const hit = edgeEdgeHits(p, q, q.arc, r, w, w.arc).find(h => h.u > E && h.u < 1 - E && h.s > E && h.s < 1 - E);
      if (!hit) continue;
      const P = edgePoint(p, q, q.arc, hit.u);
      const one = [{ ...P, arc: subArc(w.arc, 0, hit.s) }, { x: q.x, y: q.y, arc: subArc(q.arc, hit.u, 1) }, ...loop.slice(i + 1, k)];
      const two = [{ ...P, arc: subArc(q.arc, 0, hit.u) }, { x: w.x, y: w.y, arc: subArc(w.arc, hit.s, 1) }, ...loop.slice(k + 1), ...loop.slice(0, i)];
      return [...untwistLoop(one, depth + 1), ...untwistLoop(two, depth + 1)];
    }
  }
  return [loop];
}

// Is the point inside the loop? Even-odd ray cast toward +x, on the exact edges.
export function pointInLoop(p, loop) {
  loop = unBez(loop);
  let inside = false;
  for (let i = 0; i < loop.length; i++) {
    const s = loop[(i + loop.length - 1) % loop.length], e = loop[i], a = e.arc;
    if (!a) {
      if ((e.y > p.y) !== (s.y > p.y) && p.x < ((s.x - e.x) * (p.y - e.y)) / (s.y - e.y) + e.x) inside = !inside;
      continue;
    }
    const A = a.U.y, B = a.V.y, C = p.y - a.c.y, R = Math.hypot(A, B);
    if (!(R > 0) || Math.abs(C) >= R) continue;
    const phi = Math.atan2(B, A), del = Math.acos(C / R);
    [phi + del, phi - del].forEach(t => {
      const u = fracOn(a, t);
      if (u !== null && u < 1 && arcPoint(a, t).x > p.x) inside = !inside;
    });
  }
  return inside;
}
// Drops repeated points (an edge of no length), keeping an arc that goes all the way around.
function dedupeLoop(loop) {
  const same = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-9, full = (p) => p.arc && Math.abs(p.arc.t1 - p.arc.t0) > 1e-9;
  const out = [];
  loop.forEach(p => { if (out.length && same(p, out[out.length - 1]) && !full(p)) return; out.push(p); });
  while (out.length > 1 && same(out[0], out[out.length - 1]) && !full(out[0])) out.shift();
  return out;
}
// The loop with each edge cut at the midpoints between consecutive crossings (`hits(p, q, arc)`: ascending fractions),
// so consecutive points are separated by at most one crossing.
function refineLoop(loop, hits) {
  const out = [];
  for (let i = 0; i < loop.length; i++) {
    const p = loop[(i + loop.length - 1) % loop.length], q = loop[i], a = q.arc, us = hits(p, q, a);
    let last = 0;
    for (let j = 0; j + 1 < us.length; j++) {
      const um = (us[j] + us[j + 1]) / 2;
      out.push({ ...edgePoint(p, q, a, um), arc: subArc(a, last, um) });
      last = um;
    }
    out.push(last ? { x: q.x, y: q.y, arc: subArc(a, last, 1) } : q);
  }
  return out;
}
// The stretches of a refined loop outside a region (flags: inside), each from its exit point to its entry point, with
// `cross(p, q, arc, atStart)` the crossing of an edge nearest its end (atStart: the edge comes out of the region) or its
// start, as { u, ... } (`X` / `E`: where the stretch leaves / meets the region's boundary).
function stretchesOf(walk, flags, cross) {
  const m = walk.length, start = flags.findIndex((f, i) => !f && flags[(i + m - 1) % m]), out = [];
  let cur = null;
  for (let k = 0; k < m; k++) {
    const i = (start + k) % m, prev = walk[(i + m - 1) % m], w = walk[i];
    if (!flags[i]) {
      if (!cur) {
        const h = cross(prev, w, w.arc, true);
        cur = { X: h, pts: [edgePoint(prev, w, w.arc, h.u), { x: w.x, y: w.y, arc: subArc(w.arc, h.u, 1) }] };
        out.push(cur);
      } else cur.pts.push(w);
    } else if (cur) {
      const h = cross(prev, w, w.arc, false);
      cur.E = h;
      cur.pts.push({ ...edgePoint(prev, w, w.arc, h.u), arc: subArc(w.arc, 0, h.u) });
      cur = null;
    }
  }
  return out;
}
// Joins the stretches into loops: from each stretch's entry E the region's boundary is followed to the nearest exit X
// (`dist(E, X, j, s)`), `path(E, d)` giving the points passed on the way and the arc into that X.
function linkStretches(stretches, dist, path) {
  const used = new Array(stretches.length).fill(false), result = [];
  for (let s0 = 0; s0 < stretches.length; s0++) {
    if (used[s0]) continue;
    const out = [];
    let s = s0, arc;
    while (!used[s] && stretches[s].E) {
      used[s] = true;
      const pts = stretches[s].pts;
      out.push(s === s0 ? pts[0] : { x: pts[0].x, y: pts[0].y, arc }, ...pts.slice(1));
      let best = -1, bestD = Infinity;
      stretches.forEach((t, j) => { const d = dist(stretches[s].E, t.X, j, s); if (d < bestD) { bestD = d; best = j; } });
      const way = path(stretches[s].E, bestD);
      out.push(...way.verts);
      arc = way.arc;
      s = best;
    }
    if (s === s0 && out.length) out[0] = { x: out[0].x, y: out[0].y, arc };
    if (out.length >= 2) result.push(out);
  }
  return result;
}

// The loop `poly` with the loop `cut` cut out of it, as a list of loops (the cut can split it): the boundary of `poly`
// outside `cut`, and wherever it enters `cut` the boundary of `cut` itself (against poly's turning direction) up to the
// next point where poly's boundary leaves, its arcs kept as arcs. A position on the cut's boundary is k + u (edge k, from
// cut[k] to cut[k + 1], at fraction u).
export function subtractPolygon(poly, cut) {
  poly = unBez(poly); cut = unBez(cut);   // (conic edges: not handled by the booleans, flattened within 0.01 px)
  poly = dedupeLoop(poly); cut = dedupeLoop(cut);
  const n = poly.length, qn = cut.length;
  if (n < 2 || qn < 2) return [poly];
  const edges = cut.map((p, k) => { const q = cut[(k + 1) % qn], a = q.arc; return { p, q, a, box: edgeBox(p, q, a) }; });
  const box = loopBox(cut);
  // the crossings of the edge p -> q with the cut's boundary: { u, s } (s: the position on the cut)
  const hitsOf = (p, q, a) => {
    const eb = edgeBox(p, q, a), out = [];
    if (!meet(eb, box)) return out;
    edges.forEach((e, k) => {
      if (!meet(eb, e.box)) return;
      edgeEdgeHits(p, q, a, e.p, e.q, e.a).forEach(h => out.push({ u: h.u, s: k + h.s }));
    });
    return out.filter(h => h.u > 0 && h.u < 1).sort((x, y) => x.u - y.u);
  };
  const walk = refineLoop(poly, (p, q, a) => hitsOf(p, q, a).map(h => h.u));
  const flags = walk.map(p => p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1 && pointInLoop(p, cut));
  if (!flags.some(Boolean)) return [poly];
  if (flags.every(Boolean)) return [];
  const nearest = (p) => { let best = 0, bd = Infinity; cut.forEach((c, k) => { const d = Math.hypot(c.x - p.x, c.y - p.y); if (d < bd) { bd = d; best = k; } }); return best; };
  const stretches = stretchesOf(walk, flags, (p, q, a, atStart) => {
    const hs = hitsOf(p, q, a);
    if (!hs.length) return { u: atStart ? 0 : 1, s: nearest(atStart ? p : q) };
    return atStart ? hs[hs.length - 1] : hs[0];
  });
  const dir = Math.sign(loopArea2(poly)) === Math.sign(loopArea2(cut)) ? -1 : 1;
  const wrap = (x) => ((x % qn) + qn) % qn;
  // From position s along the cut, `rem` of it in direction dir: the cut's points passed (with their arcs) and the arc of
  // the last piece.
  const along = (s, rem) => {
    const verts = [];
    for (let guard = 0; guard <= qn + 1; guard++) {
      if (dir > 0) {
        const k = Math.floor(s + 1e-12) % qn, u = Math.max(0, s - Math.floor(s + 1e-12)), e = edges[k];
        if (rem <= 1 - u + 1e-12) return { verts, arc: subArc(e.a, u, u + rem) };
        verts.push({ x: e.q.x, y: e.q.y, arc: subArc(e.a, u, 1) });
        rem -= 1 - u; s = (k + 1) % qn;
      } else {
        const kk = Math.ceil(s - 1e-12) - 1, k = wrap(kk), u = s - kk, e = edges[k];
        if (rem <= u + 1e-12) return { verts, arc: subArc(e.a, u, u - rem) };
        verts.push({ x: e.p.x, y: e.p.y, arc: subArc(e.a, u, 0) });
        rem -= u; s = k;
      }
    }
    return { verts, arc: undefined };
  };
  return linkStretches(stretches, (E, X, j, s) => {
    let d = wrap(dir * (X.s - E.s));
    if (d < 1e-12 && j !== s) d = qn;
    return d;
  }, (E, d) => along(E.s, d));
}

// The loop with the disc cut out of it, as a list of loops (the cut can split it): the boundary outside the disc and,
// wherever it bites in, the circle's own arc (against the loop's turning direction, an exact arc) to the next point where
// the boundary leaves the disc. A loop with no part in the disc is returned as is.
export function subtractDisc(poly, center, radius) {
  poly = unBez(poly);
  poly = dedupeLoop(poly);
  if (poly.length < 2) return [poly];
  const walk = refineLoop(poly, (p, q, a) => edgeCircleHits(p, q, a, center, radius));
  const flags = walk.map(p => Math.hypot(p.x - center.x, p.y - center.y) < radius);
  if (!flags.some(Boolean)) return [poly];
  if (flags.every(Boolean)) return [];
  const angle = (p) => Math.atan2(p.y - center.y, p.x - center.x);
  const stretches = stretchesOf(walk, flags, (p, q, a, atStart) => {
    const us = edgeCircleHits(p, q, a, center, radius);
    const u = us.length ? (atStart ? us[us.length - 1] : us[0]) : (atStart ? 0 : 1);
    return { u, ang: angle(edgePoint(p, q, a, u)) };
  });
  const dir = loopArea2(poly) >= 0 ? -1 : 1;
  const wrap = (x) => ((x % TWO_PI) + TWO_PI) % TWO_PI;
  const C = { x: center.x, y: center.y }, U = { x: radius, y: 0 }, V = { x: 0, y: radius };
  return linkStretches(stretches, (E, X, j, s) => {
    let d = wrap(dir * (X.ang - E.ang));
    if (d < 1e-12 && j !== s) d = TWO_PI;
    return d;
  }, (E, d) => ({ verts: [], arc: { c: C, U, V, t0: E.ang, t1: E.ang + dir * d } }));
}

// The image of the unit circle h = (cos th, sin th, 1) under the plane homography H (rows x, y, w of 3 numbers each, so
// the point is (x . h, y . h) / (w . h)), as an ellipse { c, U, V } (an arc without its range: its parameter is the
// ellipse's own, not th; `arcParam` reads it from a point), or null if the image is not an ellipse (the line w . h = 0
// meets the circle: a parabola or hyperbola). Its dual conic is H diag(1, 1, -1) H^T (no inverse, stable for thin ones),
// which for the ellipse (x - c)^T P^-1 (x - c) = 1 is [[P - c c^T, -c], [-c^T, -1]] up to scale.
export function homographyEllipse(H) {
  const m = (i, j) => H[i][0] * H[j][0] + H[i][1] * H[j][1] - H[i][2] * H[j][2];
  const w = m(2, 2);
  if (!(w < 0)) return null;
  const k = -1 / w, x = -k * m(0, 2), y = -k * m(1, 2);
  const P00 = k * m(0, 0) + x * x, P01 = k * m(0, 1) + x * y, P11 = k * m(1, 1) + y * y;
  const mean = (P00 + P11) / 2, diff = Math.hypot((P00 - P11) / 2, P01), l1 = mean + diff, l2 = Math.max(mean - diff, 0);
  if (!(l1 > 0)) return null;
  const ang = 0.5 * Math.atan2(2 * P01, P00 - P11), a = Math.sqrt(l1), b = Math.sqrt(l2), ca = Math.cos(ang), sa = Math.sin(ang);
  return { c: { x, y }, U: { x: a * ca, y: a * sa }, V: { x: -b * sa, y: b * ca } };
}
// The parameter t of a point on the ellipse { c, U, V }: [cos t, sin t] = [U V]^-1 (p - c).
export function arcParam(e, p) {
  const dx = p.x - e.c.x, dy = p.y - e.c.y, det = e.U.x * e.V.y - e.U.y * e.V.x;
  return Math.atan2((e.U.x * dy - e.U.y * dx) / det, (dx * e.V.y - dy * e.V.x) / det);
}
// The arc of the ellipse e from point p0 to point p1 through point pm, as an arc { c, U, V, t0, t1 }.
export function arcThrough(e, p0, pm, p1) {
  const t0 = arcParam(e, p0), mod = (x) => ((x % TWO_PI) + TWO_PI) % TWO_PI;
  const s1 = mod(arcParam(e, p1) - t0), sm = mod(arcParam(e, pm) - t0);
  return { c: e.c, U: e.U, V: e.V, t0, t1: sm <= s1 ? t0 + s1 : t0 - (TWO_PI - s1) };
}

// Positions along a loop: s = k + u on edge k (from loop[k] to loop[k + 1], the arc of loop[k + 1]) at fraction u.
const loopEdge = (loop, k) => { const n = loop.length, q = loop[(k + 1) % n]; return { p: loop[k % n], q, a: q.arc }; };
// The position of a point that lies on the loop (the edge it is nearest to).
export function locateOnLoop(loop, P) {
  let best = 0, bd = Infinity;
  for (let k = 0; k < loop.length; k++) {
    const { p, q, a } = loopEdge(loop, k);
    let u;
    if (a) {
      u = fracOn(a, arcParam(a, P));
      if (u === null) continue;
    } else {
      const dx = q.x - p.x, dy = q.y - p.y, l2 = dx * dx + dy * dy;
      u = l2 > 0 ? Math.max(0, Math.min(1, ((P.x - p.x) * dx + (P.y - p.y) * dy) / l2)) : 0;
    }
    const X = edgePoint(p, q, a, u), d = Math.hypot(X.x - P.x, X.y - P.y);
    if (d < bd) { bd = d; best = k + u; }
  }
  return best;
}
export const loopPoint = (loop, s) => { const k = Math.floor(s), { p, q, a } = loopEdge(loop, k); return edgePoint(p, q, a, s - k); };
// The loop from position s0 forward to s1 (wrapping): the points reached, each with the arc into it, the last at s1.
export function loopPath(loop, s0, s1) {
  const n = loop.length, out = [];
  let s = s0, rem = ((s1 - s0) % n + n) % n;
  for (let guard = 0; guard <= n + 1; guard++) {
    const k = Math.floor(s + 1e-12) % n, u = Math.max(0, s - Math.floor(s + 1e-12)), { p, q, a } = loopEdge(loop, k);
    if (rem <= 1 - u + 1e-12) { out.push({ ...edgePoint(p, q, a, u + rem), arc: subArc(a, u, u + rem) }); return out; }
    out.push({ x: q.x, y: q.y, arc: subArc(a, u, 1) });
    rem -= 1 - u; s = (k + 1) % n;
  }
  return out;
}
// The first position from s0 forward to s1 where the loop crosses the circle, or null.
export function loopCircleCross(loop, s0, s1, center, radius) {
  const n = loop.length;
  let s = s0, rem = ((s1 - s0) % n + n) % n;
  for (let guard = 0; guard <= n + 1 && rem > 1e-12; guard++) {
    const k = Math.floor(s + 1e-12) % n, u = Math.max(0, s - Math.floor(s + 1e-12)), { p, q, a } = loopEdge(loop, k), u1 = Math.min(1, u + rem);
    const piece = a ? { ...subArc(a, u, u1) } : null, P = edgePoint(p, q, a, u), Q = edgePoint(p, q, a, u1);
    const hits = (piece ? circleRoots(piece, center, radius) : edgeCircleHits(P, Q, null, center, radius)).filter(f => f >= 0 && f <= 1);
    if (hits.length) return k + u + Math.min(...hits) * (u1 - u);
    rem -= u1 - u; s = (k + 1) % n;
  }
  return null;
}

// (moved from illusionRender.js, 2026-12-03)
// A BENT side (rig.js `bend`): the straight joining line E of ellipses A and B (normal angle E.t, outward) curved inward. Each end
// moved round its own ellipse by `bend` degrees, A's normal turned toward B's side, B's toward A's, so the two tangents there lean
// in and meet at X on the inner side of the line; the curve is the rational quadratic Bezier (end A, X, end B) with weight `round`,
// an exact ellipse arc tangent to both ellipses and inside their triangle. When the tangents don't meet ahead of both ends: the
// straight line. Sampled (32 steps), from A to B.
export function bentSide(A, B, E, bend, round = 0.7, maxTurn = null) {   // (maxTurn: radians, in place of the short line's cut below)
  // (u: along the straight line, A's end to B's (not center to center: with very different radii that leans off the line and
  // the turned tangents could miss each other))
  const P0 = E.i === 0 ? E.p : E.q, Q0 = E.i === 0 ? E.q : E.p;
  const n = { x: Math.cos(E.t), y: Math.sin(E.t) }, ux = Q0.x - P0.x, uy = Q0.y - P0.y;
  // (a SHORT line, the circles nearly touching on screen: the turn is cut so neither end moves round its circle by more than a
  // quarter of the line's length (else the turned tangents miss each other); continuous, so the bend fades instead of popping)
  const L = Math.hypot(ux, uy), rr = Math.max(Math.hypot(P0.x - A.center.x, P0.y - A.center.y), Math.hypot(Q0.x - B.center.x, Q0.y - B.center.y), 1e-9);
  // (a NEGATIVE bend curves the side OUTWARD: the ends turned away from each other, the tangents meet at X on the outer side)
  const e = Math.sign(bend) * Math.min((Math.abs(bend) * Math.PI) / 180, maxTurn != null ? maxTurn : Math.asin(Math.min(1, (0.25 * L) / rr)));
  const sg = -n.y * ux + n.x * uy >= 0 ? 1 : -1, tA = E.t + sg * e, tB = E.t - sg * e;
  const J = bentApex(A, B, E, tA, tB), PA = J.PA, PB = J.PB, X = J.X;
  if (!X) return [P0, Q0];
  // (EXACT (2026-12-09, the user: no polygonal lines, ever): the curve is an ellipse arc (round < 1), returned as an ARC PATH: its
  // start, then its end carrying the arc (the loops-with-arcs format below), drawn and filled exactly)
  return conicPath(PA, X, PB, round);
}
// A bent side's ends on A and B at the normal angles tA, tB and the apex X where their tangents meet (each tangent oriented along
// the side E, A's end to B's): { PA, PB, X }, X null when the tangents do not meet ahead of both ends (no conic: straight)
export function bentApex(A, B, E, tA, tB) {
  const P0 = E.i === 0 ? E.p : E.q, Q0 = E.i === 0 ? E.q : E.p, ux = Q0.x - P0.x, uy = Q0.y - P0.y;
  const PA = ellipsePoint(A, tA), PB = ellipsePoint(B, tB);
  const tan = (t, sgn) => { let d = { x: -Math.sin(t), y: Math.cos(t) }; if ((d.x * ux + d.y * uy) * sgn < 0) d = { x: -d.x, y: -d.y }; return d; };
  const dA = tan(tA, 1), dB = tan(tB, -1), den = dA.x * dB.y - dA.y * dB.x;
  const wx = PB.x - PA.x, wy = PB.y - PA.y, s = (wx * dB.y - wy * dB.x) / den, r = (wx * dA.y - wy * dA.x) / den;
  const X = !(Math.abs(den) > 1e-12) || !(s > 0) || !(r > 0) ? null : { x: PA.x + s * dA.x, y: PA.y + s * dA.y };
  return { PA, PB, X };
}
// The normal angles bentSide turns its ends to (same arguments): { tA, tB }
export function bentEnds(A, B, E, bend, maxTurn = null) {
  const P0 = E.i === 0 ? E.p : E.q, Q0 = E.i === 0 ? E.q : E.p, ux = Q0.x - P0.x, uy = Q0.y - P0.y;
  const L = Math.hypot(ux, uy), rr = Math.max(Math.hypot(P0.x - A.center.x, P0.y - A.center.y), Math.hypot(Q0.x - B.center.x, Q0.y - B.center.y), 1e-9);
  const e = Math.sign(bend) * Math.min((Math.abs(bend) * Math.PI) / 180, maxTurn != null ? maxTurn : Math.asin(Math.min(1, (0.25 * L) / rr)));
  const sg = -Math.sin(E.t) * ux + Math.cos(E.t) * uy >= 0 ? 1 : -1;
  return { tA: E.t + sg * e, tB: E.t - sg * e };
}
// SMOOTH AND EXACT CURVES (2026-12-09, the user: never polygonal). Curves are ARC PATHS: points, each possibly carrying `arc` (the
// exact elliptic edge into it: the loops-with-arcs format, `arcPoint`), drawn with ctx.ellipse / the GPU's curve triangles.
// The rational quadratic Bezier A, X, B with middle weight w < 1 is an arc of an ellipse: center C = (M - w^2 X) / (1 - w^2) (M the
// chord's middle), U = S - C (S its middle point, B(1/2)), V along the chord, t from -phi to phi (cos phi = (M - C) . U / U . U).
// Null when it is no ellipse arc (w >= 1, or straight).
export function conicArc(A, X, B, w) {
  if (!(w > 0 && w < 1 - 1e-9)) return null;
  const M = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }, k = 1 - w * w;
  const C = { x: (M.x - w * w * X.x) / k, y: (M.y - w * w * X.y) / k };
  const S = { x: (M.x + w * X.x) / (1 + w), y: (M.y + w * X.y) / (1 + w) };
  const U = { x: S.x - C.x, y: S.y - C.y }, uu = U.x * U.x + U.y * U.y;
  if (!(uu > 1e-18)) return null;
  const cph = ((M.x - C.x) * U.x + (M.y - C.y) * U.y) / uu, phi = Math.acos(Math.max(-1, Math.min(1, cph))), sp = Math.sin(phi);
  if (!(sp > 1e-9)) return null;
  const V = { x: (B.x - A.x) / (2 * sp), y: (B.y - A.y) / (2 * sp) };
  return { c: C, U, V, t0: -phi, t1: phi };
}
// The conic as an arc path [A, B + arc] (a conic edge `bez` where it is no ellipse arc)
export function conicPath(A, X, B, w) {
  const a = conicArc(A, X, B, w);
  if (a) { const E = arcPoint(a, a.t1); return [{ x: A.x, y: A.y }, { x: E.x, y: E.y, arc: a }]; }
  return [{ x: A.x, y: A.y }, bezEdge(A, X, B, w)];   // (a parabola or hyperbola: a conic edge, 2026-12-09)
}
// An arc path reversed (each arc moved to the point it now leads into, reversed; a loop's first point's arc is its closing edge,
// handled alike): new points, the old ones untouched
export function revPath(P) {
  const n = P.length, out = new Array(n);
  for (let k = 0; k < n; k++) { const q = P[n - 1 - k], nx = P[(2 * n - k) % n], a = nx.arc; out[k] = a ? { x: q.x, y: q.y, arc: reverseArc(a) } : nx.bez ? { x: q.x, y: q.y, bez: nx.bez } : { x: q.x, y: q.y }; }
  // (out[k] = P[n - 1 - k]; the edge into it now comes from P[n - k], whose arc ran P[n - 1 - k] -> P[n - k]; a conic edge is
  // the same curve either way: its control point and weight kept)
  for (const key of ['tag', 'names']) if (P[key] !== undefined) out[key] = P[key];
  return out;
}
// An arc path's points as a polyline within tol (each arc sampled by its curvature): for code that reads points only
export function flattenPath(P, tol = 0.1) {
  const out = [];
  for (let k = 0; k < P.length; k++) {
    const q = P[k], a = q.arc;
    if (q.bez && k > 0) out.push(...bezSamples(P[k - 1], q.bez, q, tol));
    if (a && k > 0) {
      const ra = Math.max(Math.hypot(a.U.x, a.U.y), Math.hypot(a.V.x, a.V.y)), d = Math.abs(a.t1 - a.t0);
      const m = Math.min(512, Math.max(1, Math.ceil(d / Math.sqrt((8 * tol) / Math.max(ra, 1e-9)))));
      for (let i = 1; i < m; i++) out.push(arcPoint(a, a.t0 + ((a.t1 - a.t0) * i) / m));
    }
    out.push({ x: q.x, y: q.y });
  }
  if (P[0] && P[0].bez && P.length > 1) out.push(...bezSamples(P[P.length - 1], P[0].bez, P[0], tol));
  if (P[0] && P[0].arc) {   // (a loop's closing arc)
    const a = P[0].arc, ra = Math.max(Math.hypot(a.U.x, a.U.y), Math.hypot(a.V.x, a.V.y)), d = Math.abs(a.t1 - a.t0);
    const m = Math.min(512, Math.max(1, Math.ceil(d / Math.sqrt((8 * tol) / Math.max(ra, 1e-9)))));
    for (let i = 1; i < m; i++) out.push(arcPoint(a, a.t0 + ((a.t1 - a.t0) * i) / m));
  }
  for (const key of ['tag', 'names']) if (P[key] !== undefined) out[key] = P[key];
  return out;
}
// An arc path's box (its arcs' whole ellipses: a loose bound)
export function pathBox(P) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of P) {
    if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
    const a = q.arc;
    if (a) { const rx = Math.hypot(a.U.x, a.V.x), ry = Math.hypot(a.U.y, a.V.y); x0 = Math.min(x0, a.c.x - rx); x1 = Math.max(x1, a.c.x + rx); y0 = Math.min(y0, a.c.y - ry); y1 = Math.max(y1, a.c.y + ry); }
    const z = q.bez;   // (a conic edge lies in the triangle of its ends and control point)
    if (z) { if (z.x < x0) x0 = z.x; if (z.x > x1) x1 = z.x; if (z.y < y0) y0 = z.y; if (z.y > y1) y1 = z.y; }
  }
  return { x0, y0, x1, y1 };
}
// An arc path traced on a canvas context or Path2D (no moveTo for the first point when `cont`); `close` for a loop
export function tracePathArcs(g, P, close) {
  if (!P.length) return;
  g.moveTo(P[0].x, P[0].y);
  for (let k = 1; k < P.length; k++) { const q = P[k]; if (q.arc) g.ellipse(...canvasArc(q.arc)); else if (q.bez) traceBez(g, P[k - 1], q.bez, q); else g.lineTo(q.x, q.y); }
  if (close) { if (P[0].arc) g.ellipse(...canvasArc(P[0].arc)); else if (P[0].bez && P.length > 1) traceBez(g, P[P.length - 1], P[0].bez, P[0]); g.closePath(); }
}
// SMOOTH CURVES (2026-12-09): a curve as a polyline whose chords lie within SMOOTH_TOL design px of it (and within it of its own
// midpoints: 16 starting steps, each halved while its true middle is off the chord by more, up to 2^-14 of the curve). `f(t)` (t in
// 0..1) gives a screen point, or null where the curve is not drawn (behind the eye): the runs between, each end bisected to where it
// stops. Returns the runs (arrays of points).
export const SMOOTH_TOL = 0.05;
export function smoothRuns(f, tol = SMOOTH_TOL) {
  const runs = [];
  let cur = null;
  const edge = (t0, t1, in0) => { for (let k = 0; k < 30; k++) { const m = (t0 + t1) / 2; if (!!f(m) === in0) t0 = m; else t1 = m; } return f(in0 ? t0 : t1); };
  const seg = (t0, p0, t1, p1, depth) => {
    const tm = (t0 + t1) / 2, pm = f(tm);
    if (pm && depth < 14) {
      const dx = p1.x - p0.x, dy = p1.y - p0.y, l = Math.hypot(dx, dy);
      const off = l > 1e-9 ? Math.abs((pm.x - p0.x) * dy - (pm.y - p0.y) * dx) / l : Math.hypot(pm.x - p0.x, pm.y - p0.y);
      if (off > tol || depth < 1) { seg(t0, p0, tm, pm, depth + 1); seg(tm, pm, t1, p1, depth + 1); return; }
    }
    cur.push(p1);
  };
  const N = 16;
  let t0 = 0, p0 = f(0);
  if (p0) cur = [p0];
  for (let k = 1; k <= N; k++) {
    const t1 = k / N, p1 = f(t1);
    if (p0 && p1) seg(t0, p0, t1, p1, 0);
    else if (p0 && !p1) { const e = edge(t0, t1, true); if (e) cur.push(e); runs.push(cur); cur = null; }
    else if (!p0 && p1) { const e = edge(t0, t1, false); cur = [e || p1]; if (e) seg(t0, e, t1, p1, 0); else cur.push(p1); }
    t0 = t1; p0 = p1;
  }
  if (cur) runs.push(cur);
  return runs.filter((r) => r.length > 1);
}
// A rational quadratic Bezier (A, X, B, middle weight w) as a smooth polyline
export function conicSamples(A, X, B, w, tol) {
  const f = (t) => { const a = (1 - t) * (1 - t), b = 2 * w * t * (1 - t), c = t * t, d = a + b + c; return { x: (a * A.x + b * X.x + c * B.x) / d, y: (a * A.y + b * X.y + c * B.y) / d }; };
  return smoothRuns(f, tol)[0] || [A, B];
}
// CONIC EDGES (2026-12-09, the user: every curve a formula). A point may carry `bez` { x, y, w }: the edge into it from the previous
// point is the rational quadratic Bezier (previous, (x, y), this point) with middle weight w > 0: an ellipse arc for w < 1 (made
// here as an `arc` instead), a parabola for 1, a hyperbola past 1. It lies in the triangle of its three points; in barycentric
// coordinates (b0, b1, b2) of that triangle the curve is b1^2 = 4 w^2 b0 b2, the segment between it and the chord b1^2 <= 4 w^2 b0 b2
// (the GPU's conic triangles test exactly that). Drawn exactly on the GPU; on Canvas 2D (no rational curves) split in halves until
// each piece is within 0.01 px of a plain quadratic (quadraticCurveTo).
export function bezPoint(A, z, B, t) {
  const a = (1 - t) * (1 - t), b = 2 * z.w * t * (1 - t), c = t * t, d = a + b + c;
  return { x: (a * A.x + b * z.x + c * B.x) / d, y: (a * A.y + b * z.y + c * B.y) / d };
}
// The edge (A ->) B with control X and weight w: an `arc` for w < 1, `bez` otherwise, a line when straight
export function bezEdge(A, X, B, w) {
  const cr = (X.x - A.x) * (B.y - A.y) - (X.y - A.y) * (B.x - A.x), l2 = (B.x - A.x) ** 2 + (B.y - A.y) ** 2;
  if (!(w > 0) || !(Math.abs(cr) > 1e-12 * Math.max(l2, 1e-12))) return { x: B.x, y: B.y };
  if (w < 1 - 1e-7) { const a = conicArc(A, X, B, w); if (a) return { x: B.x, y: B.y, arc: a }; }
  return { x: B.x, y: B.y, bez: { x: X.x, y: X.y, w } };
}
// The segment's area (chord to curve) over its triangle's, closed form: (2 w / k) (w - I1) / (1 + w), k = 2 (w - 1), I1 the
// integral of 1 / (1 + k t (1 - t)) over [0, 1]; a series near w = 1 (2 / 3 there: the parabola's)
export function bezSegRatio(w) {
  const k = 2 * (w - 1);
  if (Math.abs(k) < 1e-3) return ((2 * w) / (1 + w)) * (2 / 3 - k / 30 + (k * k) / 140);
  const al = (1 + w) / 2, q = Math.sqrt(Math.abs(k) / al) / 2;
  const I1 = k < 0 ? (2 / Math.sqrt(al * -k)) * Math.atan(q) : (2 / Math.sqrt(al * k)) * Math.atanh(q);
  return ((2 * w) / k) * ((w - I1) / (1 + w));
}
function bezSamples(A, z, B, tol) {   // (the interior points of a conic edge, within tol: for code that reads points only)
  const h = Math.abs((z.x - A.x) * (B.y - A.y) - (z.y - A.y) * (B.x - A.x)) / (Math.hypot(B.x - A.x, B.y - A.y) || 1);
  const m = Math.min(512, Math.max(1, Math.ceil(Math.sqrt((h * Math.max(1, z.w)) / Math.max(tol, 1e-9)))));
  const o = []; for (let i = 1; i < m; i++) o.push(bezPoint(A, z, B, i / m));
  return o;
}
export function traceBez(g, A, z, B, depth = 0) {
  const w = z.w, M = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }, off = (Math.hypot(z.x - M.x, z.y - M.y) * Math.abs(w - 1)) / (2 * (1 + w));
  if (off < 0.01 || depth > 16) { g.quadraticCurveTo(z.x, z.y, B.x, B.y); return; }
  const S = { x: (A.x + 2 * w * z.x + B.x) / (2 * (1 + w)), y: (A.y + 2 * w * z.y + B.y) / (2 * (1 + w)) }, w2 = Math.sqrt((1 + w) / 2);
  traceBez(g, A, { x: (A.x + w * z.x) / (1 + w), y: (A.y + w * z.y) / (1 + w), w: w2 }, S, depth + 1);
  traceBez(g, S, { x: (w * z.x + B.x) / (1 + w), y: (w * z.y + B.y) / (1 + w), w: w2 }, B, depth + 1);
}
// A loop or path with its conic edges flattened (within 0.01 px): for the booleans, which take lines and arcs only
export function unBez(P) {
  if (!P || !P.some((q) => q.bez)) return P;
  const o = [];
  for (let k = 0; k < P.length; k++) {
    const q = P[k], prev = P[(k + P.length - 1) % P.length];
    if (q.bez && (k > 0 || P.length > 1)) o.push(...bezSamples(prev, q.bez, q, 0.01));
    const c = { ...q }; delete c.bez; o.push(c);
  }
  for (const key of ['tag', 'names']) if (P[key] !== undefined) o[key] = P[key];
  return o;
}
// HOMOGENEOUS CONICS: a conic segment as three control points [X, Y, Z, W] (each times its weight): its points on screen
// (X / Z, Y / Z) and its depth Z / W along it are exact ratios of quadratics, so a 3D circle arc or conic (any projection) and a
// 2D conic under a homography are all this. `homRuns` cuts it where its depth is at least `lim` (the roots of a quadratic) and
// gives each part as exact edges; a part whose middle control point is not in front of the eye (its image no bounded conic piece in
// the control triangle) or whose weight passes 8 is halved first.
const blossom = (Q, a, b) => { const k0 = (1 - a) * (1 - b), k1 = (1 - a) * b + a * (1 - b), k2 = a * b; return Q[0].map((_, i) => k0 * Q[0][i] + k1 * Q[1][i] + k2 * Q[2][i]); };
// items in order of the parameter, for t in (0, 1]: { x, y, h: [X, Y, Z] of the point (W 1), edge (the edge into it or null), in }
// (`in`: on a part in front; a gap behind gets one point of its own, in: false); the start point itself is the caller's
export function homRuns(Q, lim) {
  const g = Q.map((P) => P[2] - lim * P[3]), a = g[0] - 2 * g[1] + g[2], b = 2 * (g[1] - g[0]), c = g[0];
  const ts = [0];
  if (Math.abs(a) > 1e-14 * (Math.abs(b) + Math.abs(c))) { const D = b * b - 4 * a * c; if (D > 0) { const sq = Math.sqrt(D), r1 = (-b - Math.sign(b || 1) * sq) / 2; for (const t of [r1 / a, c / r1]) if (t > 1e-12 && t < 1 - 1e-12) ts.push(t); } }
  else if (Math.abs(b) > 0) { const t = -c / b; if (t > 1e-12 && t < 1 - 1e-12) ts.push(t); }
  ts.sort((x, y) => x - y); ts.push(1);
  const pt = (P) => ({ x: P[0] / P[2], y: P[1] / P[2], h: [P[0] / P[3], P[1] / P[3], P[2] / P[3]] });
  const out = [];
  const emit = (R, depth) => {
    const A = pt(R[0]), B = pt(R[2]), ok = R[1][2] > 1e-9 * Math.sqrt(R[0][2] * R[2][2]);
    const w = ok ? R[1][2] / Math.sqrt(R[0][2] * R[2][2]) : 0;
    if ((!ok || w > 8) && depth < 14) { const L = [R[0], blossom(R, 0, 0.5), blossom(R, 0.5, 0.5)], Rr = [blossom(R, 0.5, 0.5), blossom(R, 0.5, 1), R[2]]; emit(L, depth + 1); emit(Rr, depth + 1); return; }
    out.push({ ...B, edge: ok ? bezEdge(A, { x: R[1][0] / R[1][2], y: R[1][1] / R[1][2] }, B, w) : { x: B.x, y: B.y }, in: true });
  };
  for (let i = 0; i + 1 < ts.length; i++) {
    const t0 = ts[i], t1 = ts[i + 1], tm = (t0 + t1) / 2, inside = (1 - tm) * (1 - tm) * g[0] + 2 * tm * (1 - tm) * g[1] + tm * tm * g[2] >= 0;
    if (!inside) { const P = blossom(Q, tm, tm); out.push({ ...pt(P), edge: null, in: false }); if (t1 < 1) { const E = blossom(Q, t1, t1); out.push({ ...pt(E), edge: null, in: true, start: true }); } continue; }
    emit([blossom(Q, t0, t0), blossom(Q, t0, t1), blossom(Q, t1, t1)], 0);
  }
  return out;
}
// A conic segment (homogeneous control points) as arc paths: its runs in front of `lim`
export function homPaths(Qs, lim, startIn) {
  const runs = [];
  let cur = startIn ? [startIn] : null;
  for (const Q of Qs) for (const it of homRuns(Q, lim)) {
    if (!it.in) { if (cur && cur.length > 1) runs.push(cur); cur = null; continue; }
    if (it.start || !cur) { if (cur && cur.length > 1) runs.push(cur); cur = [{ x: it.x, y: it.y }]; continue; }
    cur.push(it.edge);
  }
  if (cur && cur.length > 1) runs.push(cur);
  return runs;
}
// An arc c + U cos t + V sin t (t0 -> t1; 2D or 3D points) as rational quadratic pieces of at most 90 degrees, each as homogeneous
// control points through H (a point -> [X, Y, Z], linear in it; W 1)
export function arcHom(c, U, V, t0, t1, H) {
  const n = Math.max(1, Math.ceil(Math.abs(t1 - t0) / (Math.PI / 2) - 1e-9)), st = (t1 - t0) / n, w = Math.cos(st / 2), out = [];
  const P = (t, k) => { const ct = Math.cos(t) * k, sn = Math.sin(t) * k, q = { x: c.x + U.x * ct + V.x * sn, y: c.y + U.y * ct + V.y * sn }; if (c.z !== undefined) q.z = c.z + U.z * ct + V.z * sn; return q; };
  for (let i = 0; i < n; i++) {
    const a = t0 + st * i, b = a + st, A = H(P(a, 1)), X = H(P(a + st / 2, 1 / w)), B = H(P(b, 1));
    out.push([[...A, 1], [X[0] * w, X[1] * w, X[2] * w, w], [...B, 1]]);
  }
  return out;
}
// A rational quadratic (A, X, B, weight w; 2D or 3D) as homogeneous control points through H
export const bezHom = (A, X, B, w, H) => { const a = H(A), x = H(X), b = H(B); return [[...a, 1], [x[0] * w, x[1] * w, x[2] * w, w], [...b, 1]]; };
// A SMOOTH CURVE with no closed form as conic edges: f(t) (t in 0..1) a screen point; each piece the conic with the curve's end
// points and end tangents (numeric) through its middle point (exact for a conic), halved while a quarter point is off it by more
// than tol (its implicit distance). Tangent continuous, no corners. Returns the arc path f(0) ... f(1).
export function conicFit(f, tol = SMOOTH_TOL) {
  const der = (t) => { const h = 1e-6, a = f(Math.max(0, t - h)), b = f(Math.min(1, t + h)); return { x: b.x - a.x, y: b.y - a.y }; };
  const P0 = f(0), out = [{ x: P0.x, y: P0.y }];
  const fit = (Pa, Ta, Pb, Tb, Pm) => {
    const d = { x: Pb.x - Pa.x, y: Pb.y - Pa.y }, den = Ta.x * Tb.y - Ta.y * Tb.x;
    if (!(Math.abs(den) > 1e-14 * Math.hypot(Ta.x, Ta.y) * Math.hypot(Tb.x, Tb.y))) return null;
    const sA = (d.x * Tb.y - d.y * Tb.x) / den, sB = (Ta.x * d.y - Ta.y * d.x) / den;
    if (!(sA > 0 && sB > 0)) return null;
    const X = { x: Pa.x + sA * Ta.x, y: Pa.y + sA * Ta.y };
    const ar = (X.x - Pa.x) * d.y - (X.y - Pa.y) * d.x;
    if (!(Math.abs(ar) > 1e-12)) return null;
    const bary = (Q) => { const b1 = ((Q.x - Pa.x) * d.y - (Q.y - Pa.y) * d.x) / ar, b2 = ((X.x - Pa.x) * (Q.y - Pa.y) - (X.y - Pa.y) * (Q.x - Pa.x)) / ar; return [1 - b1 - b2, b1, b2]; };
    const [m0, m1, m2] = bary(Pm);
    if (!(m0 > 0 && m1 > 0 && m2 > 0)) return null;
    const w = m1 / (2 * Math.sqrt(m0 * m2)), K = 4 * w * w;
    // (the implicit distance: |F| / |grad F|, F = b1^2 - K b0 b2, the b's affine in the point)
    const g1 = { x: d.y / ar, y: -d.x / ar }, g2 = { x: -(X.y - Pa.y) / ar, y: (X.x - Pa.x) / ar }, g0 = { x: -g1.x - g2.x, y: -g1.y - g2.y };
    const dist = (Q) => { const [b0, b1, b2] = bary(Q), F = b1 * b1 - K * b0 * b2, gx = 2 * b1 * g1.x - K * (b2 * g0.x + b0 * g2.x), gy = 2 * b1 * g1.y - K * (b2 * g0.y + b0 * g2.y); return Math.abs(F) / (Math.hypot(gx, gy) || 1e-300); };
    return { X, w, dist };
  };
  const piece = (ta, Pa, Ta, tb, Pb, Tb, depth) => {
    const tm = (ta + tb) / 2, Pm = f(tm), q1 = f(ta + (tb - ta) / 4), q3 = f(ta + (3 * (tb - ta)) / 4);
    const chord = Math.hypot(Pb.x - Pa.x, Pb.y - Pa.y), off = (Q) => Math.abs((Q.x - Pa.x) * (Pb.y - Pa.y) - (Q.y - Pa.y) * (Pb.x - Pa.x)) / (chord || 1);
    if (Math.max(off(Pm), off(q1), off(q3)) <= tol * 0.25 && (chord > 0 || depth > 0)) { out.push({ x: Pb.x, y: Pb.y }); return; }   // (straight)
    const e = fit(Pa, Ta, Pb, Tb, Pm);
    if (e && e.dist(q1) <= tol && e.dist(q3) <= tol) { out.push(bezEdge(Pa, e.X, Pb, e.w)); return; }
    if (depth >= 14) { out.push({ x: Pm.x, y: Pm.y }, { x: Pb.x, y: Pb.y }); return; }
    const Tm = der(tm);
    piece(ta, Pa, Ta, tm, Pm, Tm, depth + 1); piece(tm, Pm, Tm, tb, Pb, Tb, depth + 1);
  };
  const N = 2;
  let ta = 0, Pa = P0, Ta = der(0);
  for (let k = 1; k <= N; k++) { const tb = k / N, Pb = f(tb), Tb = der(tb); piece(ta, Pa, Ta, tb, Pb, Tb, 0); ta = tb; Pa = Pb; Ta = Tb; }
  return out;
}
