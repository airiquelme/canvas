// THE OUTLINE OF A UNION OF ARC LOOPS, EXACT (2026-12-13, the user: the Debug view's dashed part outlines cost 85% of a close frame,
// flattened to 0.05 px and every segment tested against every loop; closed forms instead). Every edge of an arc path (a line, an
// ellipse arc `arc` { c, U, V, t0, t1 } cut in pieces of at most 90 degrees, or a conic `bez` { x, y, w }) is a RATIONAL QUADRATIC
// BEZIER A, X, B, weight w (a line: X its middle, w 1). Two edges cross where one's parameter solves the other's implicit equation:
// in barycentric coordinates (b0, b1, b2) of A X B the conic is b1^2 = 4 w^2 b0 b2, each b affine in (x, y), so along the first
// edge (homogeneous quadratic coordinates) a quartic (polyRealRoots, closed forms). The inside test: the WINDING NUMBER (nonzero,
// as the fill) by the crossings of a horizontal ray, a quadratic per edge. Cost: edges^2, whatever the size on screen.
import { polyRealRoots } from './geometry.js';

// (an edge as homogeneous control points P0 = (A, 1), P1 = (w X, w), P2 = (B, 1))
const hEdge = (A, X, B, w) => ({ A, X, B, w, H: [[A.x, A.y, 1], [w * X.x, w * X.y, w], [B.x, B.y, 1]], line: w === 1 && Math.abs((X.x - A.x) * (B.y - A.y) - (X.y - A.y) * (B.x - A.x)) < 1e-12 });
// (the homogeneous point at u)
const hAt = (H, u) => { const a = (1 - u) * (1 - u), b = 2 * u * (1 - u), c = u * u; return [0, 1, 2].map((k) => a * H[0][k] + b * H[1][k] + c * H[2][k]); };
const ptAt = (E, u) => { const h = hAt(E.H, u); return { x: h[0] / h[2], y: h[1] / h[2] }; };

// An arc path's edges, closed (the first point's edge comes from the last), as rational quadratics
export function loopEdges(L) {
  const n = L.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = L[(i + n - 1) % n], q = L[i];
    if (q.arc) {
      const { c, U, V, t0, t1 } = q.arc, m = Math.max(1, Math.ceil(Math.abs(t1 - t0) / (Math.PI / 2) - 1e-9));
      const at = (t) => ({ x: c.x + U.x * Math.cos(t) + V.x * Math.sin(t), y: c.y + U.y * Math.cos(t) + V.y * Math.sin(t) });
      for (let j = 0; j < m; j++) {
        const ta = t0 + ((t1 - t0) * j) / m, tb = t0 + ((t1 - t0) * (j + 1)) / m, h = (tb - ta) / 2, tm = ta + h, k = 1 / Math.cos(h);
        const X = { x: c.x + (U.x * Math.cos(tm) + V.x * Math.sin(tm)) * k, y: c.y + (U.y * Math.cos(tm) + V.y * Math.sin(tm)) * k };
        out.push(hEdge(j ? at(ta) : p, X, j === m - 1 ? q : at(tb), Math.cos(h)));
      }
    } else if (q.bez) out.push(hEdge(p, q.bez, q, q.bez.w));
    else if (p.x !== q.x || p.y !== q.y) out.push(hEdge(p, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, q, 1));
  }
  return out;
}

// (the barycentric coordinates' affine forms of triangle A X B, flat: b_i = g[3i] x + g[3i+1] y + g[3i+2]; b0 = [p X B],
// b1 = [A p B] = [p B A], b2 = [A X p] = [p A X], over [A X B])
function bary(E) {
  const { A, X, B } = E, d = (X.x - A.x) * (B.y - A.y) - (X.y - A.y) * (B.x - A.x), g = new Float64Array(9);
  const f = (i, P, Q) => { g[3 * i] = (P.y - Q.y) / d; g[3 * i + 1] = (Q.x - P.x) / d; g[3 * i + 2] = (P.x * Q.y - Q.x * P.y) / d; };
  f(0, X, B); f(1, B, A); f(2, A, X);
  return g;
}
// (the coefficients of x(u), y(u), w(u) homogeneous, flat: [x0, x1, x2, y0, y1, y2, w0, w1, w2], lowest power first)
function coefs(E) {
  const H = E.H, c = new Float64Array(9);
  for (let k = 0; k < 3; k++) { c[3 * k] = H[0][k]; c[3 * k + 1] = 2 * (H[1][k] - H[0][k]); c[3 * k + 2] = H[0][k] - 2 * H[1][k] + H[2][k]; }
  return c;
}
// (real roots in [0, 1] of c0 + c1 u + c2 u^2 (+ c3 u^3 + c4 u^4): a quadratic directly, a quartic by polyRealRoots)
const R01 = [];
function roots01(c0, c1, c2, c3 = 0, c4 = 0) {
  R01.length = 0;
  const big = Math.max(Math.abs(c0), Math.abs(c1), Math.abs(c2), Math.abs(c3), Math.abs(c4));
  if (!(big > 0)) return R01;
  // (no root in [0, 1] when its BERNSTEIN coefficients there (degree 4) share one sign: skipped without solving)
  const e0 = c0, e1 = c0 + c1 / 4, e2 = c0 + c1 / 2 + c2 / 6, e3 = c0 + 0.75 * c1 + c2 / 2 + c3 / 4, e4 = c0 + c1 + c2 + c3 + c4, eps = 1e-12 * big;
  if ((e0 > eps && e1 > eps && e2 > eps && e3 > eps && e4 > eps) || (e0 < -eps && e1 < -eps && e2 < -eps && e3 < -eps && e4 < -eps)) return R01;
  const tiny = 1e-14 * big, keep =(u) => { if (u > -1e-9 && u < 1 + 1e-9) R01.push(u < 0 ? 0 : u > 1 ? 1 : u); };
  if (Math.abs(c4) > tiny || Math.abs(c3) > tiny) {
    const rs = Math.abs(c4) > tiny ? polyRealRoots([c4, c3, c2, c1, c0]) : polyRealRoots([c3, c2, c1, c0]);
    for (const u of rs) keep(u);
  } else if (Math.abs(c2) > tiny) {
    const D = c1 * c1 - 4 * c2 * c0;
    if (D >= 0) { const s = Math.sqrt(D), q = -(c1 + (c1 >= 0 ? s : -s)) / 2; keep(q / c2); if (q !== 0) keep(c0 / q); }
  } else if (Math.abs(c1) > tiny) keep(-c0 / c1);
  return R01;
}
// (E's parameter of a point (px, py) on its curve, or -1 when it is not on this piece: for a line its fraction; for a conic its
// barycentric weights, (1 - u)^2 : 2 w u (1 - u) : u^2)
function paramOn(E, px, py) {
  if (E.line) {
    const dx = E.B.x - E.A.x, dy = E.B.y - E.A.y, u = ((px - E.A.x) * dx + (py - E.A.y) * dy) / (dx * dx + dy * dy);
    return u > -1e-9 && u < 1 + 1e-9 ? (u < 0 ? 0 : u > 1 ? 1 : u) : -1;
  }
  const g = E.bc || (E.bc = bary(E));
  const b0 = g[0] * px + g[1] * py + g[2], b1 = g[3] * px + g[4] * py + g[5], b2 = g[6] * px + g[7] * py + g[8];
  if (b0 < -1e-7 || b1 < -1e-7 || b2 < -1e-7) return -1;
  const s0 = Math.sqrt(b0 > 0 ? b0 : 0), s2 = Math.sqrt(b2 > 0 ? b2 : 0);
  return s0 + s2 > 0 ? s2 / (s0 + s2) : -1;
}
// (do the control triangles of E and F stay apart? A conic lies in its triangle: separated triangles, no crossing. The separating
// axis test on the six edges' normals; a line's triangle is its segment)
function apart(E, F) {
  const P = E.T || (E.T = [E.A.x, E.A.y, E.X.x, E.X.y, E.B.x, E.B.y]), Q = F.T || (F.T = [F.A.x, F.A.y, F.X.x, F.X.y, F.B.x, F.B.y]);
  for (let s = 0; s < 2; s++) {
    const T = s ? Q : P;
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, nx = T[2 * j + 1] - T[2 * i + 1], ny = T[2 * i] - T[2 * j];
      if (nx === 0 && ny === 0) continue;
      const p0 = P[0] * nx + P[1] * ny, p1 = P[2] * nx + P[3] * ny, p2 = P[4] * nx + P[5] * ny;
      const q0 = Q[0] * nx + Q[1] * ny, q1 = Q[2] * nx + Q[3] * ny, q2 = Q[4] * nx + Q[5] * ny;
      const pl = Math.min(p0, p1, p2), ph = Math.max(p0, p1, p2), ql = Math.min(q0, q1, q2), qh = Math.max(q0, q1, q2);
      const tol = 1e-9 * (Math.abs(nx) + Math.abs(ny)) * (1 + Math.abs(pl) + Math.abs(ql));
      if (ph < ql - tol || qh < pl - tol) return true;
    }
  }
  return false;
}// The parameters on E where it crosses F (both rational quadratics), pushed to `out`: F's implicit form along E, a quartic (a
// quadratic for a line)
function crossParams(E, F, out) {
  if (apart(E, F)) return;
  const c = E.C || (E.C = coefs(E));
  let rs;
  if (F.line) {   // (the line's equation n . (x, y) = n . A, homogeneous)
    const nx = F.B.y - F.A.y, ny = F.A.x - F.B.x, k = nx * F.A.x + ny * F.A.y;
    rs = roots01(nx * c[0] + ny * c[3] - k * c[6], nx * c[1] + ny * c[4] - k * c[7], nx * c[2] + ny * c[5] - k * c[8]);
  } else {
    const g = F.bc || (F.bc = bary(F)), b = [0, 0, 0, 0, 0, 0, 0, 0, 0];   // (b_i(u) = b[3i] + b[3i+1] u + b[3i+2] u^2)
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) b[3 * i + j] = g[3 * i] * c[j] + g[3 * i + 1] * c[3 + j] + g[3 * i + 2] * c[6 + j];
    const k = 4 * F.w * F.w, sq = (p, q, r, s) => p * q - k * r * s;
    // (b1^2 - 4 w^2 b0 b2, by powers of u)
    rs = roots01(sq(b[3], b[3], b[0], b[6]), sq(2 * b[3], b[4], b[0], b[7]) - k * b[1] * b[6],
      sq(2 * b[3], b[5], b[0], b[8]) + b[4] * b[4] - k * (b[1] * b[7] + b[2] * b[6]),
      sq(2 * b[4], b[5], b[1], b[8]) - k * b[2] * b[7], sq(b[5], b[5], b[2], b[8]));
  }
  for (const u of rs) {
    const a = (1 - u) * (1 - u), m = 2 * u * (1 - u), z = u * u, H = E.H, w = a * H[0][2] + m * H[1][2] + z * H[2][2];
    if (paramOn(F, (a * H[0][0] + m * H[1][0] + z * H[2][0]) / w, (a * H[0][1] + m * H[1][1] + z * H[2][1]) / w) >= 0) out.push(u);
  }
}
// The WINDING NUMBER of the edges round p (nonzero fill): each crossing of the ray toward +x, signed by the edge's direction there
function winding(Es, px, py) {
  let w = 0;
  for (const E of Es) {
    if ((E.y0 > py && E.y1 > py) || (E.y0 < py && E.y1 < py) || E.x1 <= px) continue;
    const c = E.C || (E.C = coefs(E)), rs = roots01(c[3] - py * c[6], c[4] - py * c[7], c[5] - py * c[8]);
    for (let i = 0; i < rs.length; i++) {
      const u = rs[i];
      if (u >= 1 - 1e-12) continue;   // (a crossing at a shared end point counted once: on the edge that starts there)
      const W = c[6] + c[7] * u + c[8] * u * u, X = c[0] + c[1] * u + c[2] * u * u;
      if (X / W <= px) continue;
      // (dy/du of y = Y / W: Y' W - Y W', its sign the direction)
      const d = (c[4] + 2 * c[5] * u) * W - (c[3] + c[4] * u + c[5] * u * u) * (c[7] + 2 * c[8] * u);
      w += d > 0 ? 1 : d < 0 ? -1 : 0;
    }
  }
  return w;
}// (an edge's y extent bound: its control triangle's)
const yBox = (E) => { E.y0 = Math.min(E.A.y, E.X.y, E.B.y); E.y1 = Math.max(E.A.y, E.X.y, E.B.y); E.x0 = Math.min(E.A.x, E.X.x, E.B.x); E.x1 = Math.max(E.A.x, E.X.x, E.B.x); return E; };
// (the piece of E between u0 and u1, as a path step: the point at u1 with its edge (`bez`, or none for a line))
function piece(E, u0, u1) {
  const H = E.H, q = hAt(H, u1), Q0 = hAt(H, u0);
  const m = [0, 1, 2].map((k) => (1 - u0) * (1 - u1) * H[0][k] + ((1 - u0) * u1 + u0 * (1 - u1)) * H[1][k] + u0 * u1 * H[2][k]);
  const pt = { x: q[0] / q[2], y: q[1] / q[2] };
  if (E.line) return pt;
  const w = m[2] / Math.sqrt(Q0[2] * q[2]);
  pt.bez = { x: m[0] / m[2], y: m[1] / m[2], w };
  return pt;
}
// The outline of the union of the loops (arc paths, filled nonzero): the pieces of each loop's edges lying in no other loop, as
// paths (points with `bez` conic edges; straight otherwise)
export function unionOutlineExact(loops) {
  const Ls = loops.map((L) => loopEdges(L).map(yBox));
  const boxes = Ls.map((Es) => Es.reduce((b, E) => [Math.min(b[0], E.x0), Math.min(b[1], E.y0), Math.max(b[2], E.x1), Math.max(b[3], E.y1)], [Infinity, Infinity, -Infinity, -Infinity]));
  const out = [];
  Ls.forEach((Es, k) => {
    let cur = null;
    for (const E of Es) {
      const us = [0, 1];
      Ls.forEach((Fs, m) => {
        if (m === k) return;
        const B = boxes[m];
        if (E.x1 < B[0] || E.x0 > B[2] || E.y1 < B[1] || E.y0 > B[3]) return;
        for (const F of Fs) if (!(E.x1 < F.x0 || E.x0 > F.x1 || E.y1 < F.y0 || E.y0 > F.y1)) crossParams(E, F, us);
      });
      us.sort((a, b) => a - b);
      for (let i = 0; i + 1 < us.length; i++) {
        const u0 = us[i], u1 = us[i + 1];
        if (u1 - u0 < 1e-9) continue;
        const mid = ptAt(E, (u0 + u1) / 2);
        let inside = false;
        for (let m = 0; m < Ls.length && !inside; m++) {
          if (m === k) continue;
          const B = boxes[m];
          if (mid.x < B[0] || mid.x > B[2] || mid.y < B[1] || mid.y > B[3]) continue;
          if (winding(Ls[m], mid.x, mid.y) !== 0) inside = true;
        }
        if (inside) { cur = null; continue; }
        if (!cur) { cur = [ptAt(E, u0)]; out.push(cur); }
        cur.push(piece(E, u0, u1));
      }
    }
  });
  return out;
}
