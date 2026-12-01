// THE MODEL SCENE'S RIG (?scene=model): a skeleton as plain data, the start of a streamlined way to build figures. The RED
// skeleton keeps the relative distances, so everything put over it stays consistent; the BALLS (`r`), rings and solids (purple
// and blue) are the SKIN's: their outlines are the figure's final look (a ball's radius is the skin's, not the bone's). Every joint is
// one entry { name, parent, at: [side, up, fwd] } in body heights from the ground under the body's middle (side: to its left,
// up, fwd: toward its front), in a rest pose (standing, arms a little out). An entry with side > 0 is the LEFT one and is
// mirrored to a right one (names ending in L / R; its parent too, when the parent is mirrored). A bone joins each joint to its
// parent (except a LANDMARK: a ball carried by its parent's bone, no bone of its own). Proportions as in figure.js (a 1.75 m body): ankle 0.039, knee 0.285, hip joints 0.53 (about 0.1 apart), shoulder
// joints 0.818 (about 0.24 apart), the neck's base 0.83, the head's center 0.935.
export const RIG = [
  { name: 'pelvis', parent: null, at: [0, 0.53, 0] },
  { name: 'spine', parent: 'pelvis', at: [0, 0.62, -0.006] },
  { name: 'chest', parent: 'spine', at: [0, 0.72, 0] },
  { name: 'neck', parent: 'chest', at: [0, 0.83, -0.006] },
  { name: 'head', parent: 'neck', at: [0, 0.935, 0.005] },
  { name: 'crown', parent: 'head', at: [0, 1, 0] },
  { name: 'clavicle', parent: 'chest', at: [0.02, 0.812, 0.03], mirror: true },
  { name: 'shoulder', parent: 'clavicle', at: [0.12, 0.818, 0], mirror: true },
  { name: 'elbow', parent: 'shoulder', at: [0.15, 0.635, -0.01], mirror: true },
  { name: 'wrist', parent: 'elbow', at: [0.17, 0.49, 0.01], mirror: true },
  { name: 'knuckles', parent: 'wrist', at: [0.175, 0.435, 0.015], mirror: true },
  { name: 'fingertip', parent: 'knuckles', at: [0.175, 0.385, 0.015], mirror: true },
  { name: 'thumb', parent: 'wrist', at: [0.165, 0.45, 0.04], mirror: true },
  { name: 'hip', parent: 'pelvis', at: [0.05, 0.53, 0], mirror: true },
  { name: 'knee', parent: 'hip', at: [0.04, 0.285, 0.006], r: 0.028, mirror: true },   // (r: a PLACEHOLDER, the knee about 10 cm wide)
  // the ANKLE: the talus, the foot's top bone, held in the fork of the shin's two bones. Its ball (r: a joint ball's radius) is
  // the talus' DOME (the trochlea): a curve of about 2 cm radius in side view whose center is the hinge's axis, so the ball sits on
  // the axis with that radius (r 0.0115); the dome's top about 8.8 cm up. The talus is only about 3 cm wide: the ankle's width is
  // the two MALLEOLI beside it (below).
  { name: 'ankle', parent: 'knee', at: [0.04, 0.039, -0.006], r: 0.0115, mirror: true, turns: [
    // TURNS (degrees, anatomical limits): each turns the joint's DESCENDANTS about an axis, the last listed first. FLEX (+ points
    // the toes down: plantar 50, dorsal 20) is the ankle's hinge (talocrural), its axis through the ankle's center and the TIPS of
    // both malleoli: running out, down (the outer tip 1.2 cm lower) and back (the outer tip 1.7 cm farther back); TILT (+
    // inversion: the sole turns inward, 30; eversion 15) is the joint under the talus (subtalar), its axis through the heel's
    // ball, rising forward (42 degrees) and inward (16): the heel's ball lies on it, so tilting moves the forefoot, not the heel
    { name: 'flex', at: 'ankle', dir: [0.0285, -0.0075, -0.01], range: [-20, 50] },   // (dir: the inner tip to the outer)
    { name: 'tilt', at: 'heel', dir: [0.205, -0.669, -0.714], range: [-15, 30] }] },   // (dir: toward the heel, so + inverts)
  // the MALLEOLI: the lumps on each side of the ankle, the shin bones' ends (part of the LEG: they stay with the shin as the foot
  // turns). Each ball is the lump's rounded end, resting on its TIP (the hinge's axis runs through the tips, so each ball's center
  // is one radius above it). The inner one (the tibia's): broad, higher (center about 8.8 cm up) and a little forward; the outer
  // one (the fibula's): narrower, 1.2 cm lower (center about 7.4 cm up), 1.7 cm farther back and out a little more. About 7 cm
  // across both (the bimalleolar width), the talus' dome between them.
  { name: 'malleolusIn', parent: 'knee', at: [0.026, 0.0505, -0.001], r: 0.008, landmark: true, mirror: true },
  { name: 'malleolusOut', parent: 'knee', at: [0.0545, 0.0425, -0.011], r: 0.0075, landmark: true, mirror: true },
  // the heel: a GUIDE for the heel's orientation, not its edge: the shin's load goes down through the ankle (talus) into the back
  // of the heel bone. Its BALL is the heel's skin (r 0.018: the heel about 6.3 cm wide, 0.65 of the forefoot's width across the
  // knuckles' balls, as in a shoe last), resting on the ground, so the guide is short (0.023) and leans about 23 degrees back: the
  // ball's own radius makes the outline, its back edge about 4.7 cm behind the ankle's center (z -0.033), its underside the heel
  // pad
  { name: 'heel', parent: 'ankle', at: [0.04, 0.018, -0.015], r: 0.018, mirror: true },   // (its ball rests on the ground)
  // the TOES (1: the big toe .. 5: the little one): each its metatarsal from the ankle to its knuckle (mtp: the ball of the foot,
  // an arc slanting back toward the outside, the 2nd the farthest forward), then its joints to its tip: the big toe one (ip),
  // the others two (pip, dip). The knuckles' heads lie about 2 cm up, the tips about 1 cm. Each knuckle is a BALL of SKIN (the
  // ball of the foot: about 9.8 cm across all five, outer edge to outer edge), the big toe's the largest, and neighbors TOUCH (`touch`: placed against that joint's ball, along the way to its own `at`; its toe moves
  // with it), whatever the radii.
  { name: 'mtp1', parent: 'ankle', at: [0.028, 0.012, 0.07], r: 0.0086, mirror: true },
  // each toe's NECK: a smaller skin ball on its middle joint (the big toe's ip, the others' pip), the toe's narrowest part (the
  // big toe about 2.2 cm wide, the 2nd 1.4 down to the little toe's 1.2: skin, so only 10-20% narrower than the tip), so the
  // lines from the knuckle to the tip pinch there and the tip pad bulges a little past it
  { name: 'ip1', parent: 'mtp1', at: [0.027, 0.009, 0.088], r: 0.0063, mirror: true },
  // the TOE TIPS: each a skin BALL (the toe's end and its pad: the big toe's about 2.5 cm wide, the others 1.7 down to 1.4 cm;
  // the big toe's tip joint raised to its radius, so its ball rests on the ground),
  // centered on the tip joint, so the skin reaches one radius past it (the foot about 24.9 cm long, heel to big toe)
  { name: 'toe1', parent: 'ip1', at: [0.027, 0.0071, 0.103], r: 0.0071, mirror: true },
  { name: 'mtp2', parent: 'ankle', at: [0.04, 0.011, 0.072], r: 0.0063, touch: 'mtp1', mirror: true },
  { name: 'pip2', parent: 'mtp2', at: [0.041, 0.009, 0.084], r: 0.004, mirror: true },
  { name: 'dip2', parent: 'pip2', at: [0.042, 0.007, 0.092], mirror: true },
  { name: 'toe2', parent: 'dip2', at: [0.042, 0.005, 0.099], r: 0.0049, mirror: true },
  { name: 'mtp3', parent: 'ankle', at: [0.05, 0.01, 0.068], r: 0.0058, touch: 'mtp2', mirror: true },
  { name: 'pip3', parent: 'mtp3', at: [0.051, 0.008, 0.079], r: 0.0038, mirror: true },
  { name: 'dip3', parent: 'pip3', at: [0.052, 0.006, 0.087], mirror: true },
  { name: 'toe3', parent: 'dip3', at: [0.053, 0.005, 0.093], r: 0.0046, mirror: true },
  { name: 'mtp4', parent: 'ankle', at: [0.059, 0.009, 0.062], r: 0.0054, touch: 'mtp3', mirror: true },
  { name: 'pip4', parent: 'mtp4', at: [0.061, 0.007, 0.072], r: 0.0036, mirror: true },
  { name: 'dip4', parent: 'pip4', at: [0.062, 0.006, 0.079], mirror: true },
  { name: 'toe4', parent: 'dip4', at: [0.063, 0.005, 0.084], r: 0.0043, mirror: true },
  { name: 'mtp5', parent: 'ankle', at: [0.068, 0.008, 0.055], r: 0.0052, touch: 'mtp4', mirror: true },
  { name: 'pip5', parent: 'mtp5', at: [0.07, 0.006, 0.064], r: 0.0034, mirror: true },
  { name: 'dip5', parent: 'pip5', at: [0.071, 0.005, 0.07], mirror: true },
  { name: 'toe5', parent: 'dip5', at: [0.072, 0.005, 0.074], r: 0.004, mirror: true },
  // the BALL OF THE FOOT (the footprint's pad behind the toes): the knuckles' balls are the foot's front; two LANDMARK skin balls
  // resting on the ground (center one radius up) mark where that front footprint ENDS toward the heel, each carried by its knuckle
  // (it follows the knuckle and the ankle's turns): the inner pad behind the big toe's knuckle, the larger (its back edge about
  // 4.2 cm behind the knuckle's center), and the outer pad behind the 4th and 5th knuckles, farther back (the front footprint's back edge
  // slants as the knuckles' arc does); both inside the knuckles' outer edges. (padOut's `at` is before mtp5's `touch` shift of
  // [0.0023, -0.0002, -0.0019], which carries it to [0.064, 0.0094, 0.0429].) SIZED so the foot's top keeps its slope:
  // each pad's ball is tangent, seen from the side, to the top line the ankle's ball made with its knuckle (padIn: mtp1, about 22
  // degrees down; padOut: mtp5, about 33), its back edge kept (padIn 0.046, padOut 0.0335) and its bottom on the ground.
  { name: 'padIn', parent: 'mtp1', at: [0.032, 0.0124, 0.0584], r: 0.0124, landmark: true, mirror: true },
  { name: 'padOut', parent: 'mtp5', at: [0.0617, 0.0096, 0.0448], r: 0.0094, landmark: true, mirror: true },
];

// RINGS (debug, purple): where one part of the body ends and the next begins, on a stretch that stays put when the joints move.
// Each one is a circle across the bone from `joint` toward `toward`, `offset` body heights from the joint's center (negative: the
// other way), of radius `radius` (body heights: the limb's girth there). Or placed and sized from the joints: `above` [joints]: the
// offset just past those joints' balls along the bone (their farthest point along it, plus `gap`); `radius: 'cone'`: the radius
// of the cone tangent to the two joints' balls (`joint`'s and `toward`'s) there, so its image lies on their joining lines.
// The LEG / FOOT BORDER: across the shin, just above the malleoli (they and the ankle are the foot's side of it), on the cone of
// the knee's and ankle's balls (it lines up with the shin's blue lines); it stays with the shin as the foot turns.
export const RINGS = [
  { name: 'legBorder', joint: 'ankle', toward: 'knee', above: ['malleolusIn', 'malleolusOut'], gap: 0.003, radius: 'cone', mirror: true },
];

// SOLIDS (debug: their sides, blue): each the convex HULL of some joints' balls and rings.
// - without `sides`: every edge of its OUTLINE on screen (the hull of its parts' images: the image of a convex hull is the hull of
//   the images), wherever two parts are neighbors on it;
// - with `sides` ({ a, b, away: [from, to] or several such pairs, summed }, or { a, b, cross: true }: both INNER tangents of the
//   two circles on screen, the lines crossing between them, drawn while the circles don't overlap): per pair the OUTLINE JOINING the two balls' circles on screen, drawn whenever both
//   show and neither covers the other: of its two sides, the one facing more toward `away` (from joint `from` to `to`, kept with
//   the body; it changes over only seen straight along it). { a, b, both: true }: BOTH sides of the pair's outline, always.
export const SOLIDS = [
  // the SHIN (temporary): the knee's placeholder ball joined to the ankle's, both sides
  { name: 'shin', balls: ['knee', 'ankle'], mirror: true, sides: [{ a: 'knee', b: 'ankle', both: true }] },
  // the MALLEOLI on the ankle: each lump joined to the ankle's ball only (the leg's lumps on the talus' dome), both sides of
  // their outline
  { name: 'malleoli', balls: ['ankle', 'malleolusIn', 'malleolusOut'], mirror: true, sides: [
    { a: 'malleolusIn', b: 'ankle', both: true },
    { a: 'malleolusOut', b: 'ankle', both: true }] },
  // the foot: the heel's, the ankle's and the toes' knuckles' balls; drawn so far: heel - ankle (both sides of their
  // outline) and the foot's two sides (ankle - the little pad, outward; ankle - the big
  // toe's pad, inward)
  { name: 'foot', balls: ['heel', 'ankle', 'mtp1', 'mtp2', 'mtp3', 'mtp4', 'mtp5'], mirror: true, sides: [
    { a: 'heel', b: 'ankle', both: true },   // (both sides: the back edge and the one toward the toes)
    { a: 'ankle', b: 'padOut', away: ['mtp1', 'mtp5'] },   // (outward: to the little pad, not the little toe's knuckle)
    // (inward: to the big toe's pad, not its knuckle) BOTH sides of their outline (`both`: picking one facing up and one facing
    // down chose the SAME side at some angles, and the other line vanished; so for every pair below)
    { a: 'ankle', b: 'padIn', both: true },
    // the sole's OUTER edge: the heel's lower part to the outer pad, facing out AND down (the big toe's knuckle to the little
    // toe's, plus the ankle to the heel): the outer line seen from above or below, the lower one seen from the outside (the
    // footprint's outer band; no inner one: the arch)
    // (now, as the ankle to the big pad: BOTH sides of their outline)
    { a: 'heel', b: 'padOut', both: true },
    // the front footprint CLOSED: each pad to the knuckle in front of it, BOTH sides of their outline, and the two pads joined by
    // two CROSSING lines (`cross`: their circles' inner tangents on screen, crossing
    // between them); its front edge is the knuckles' own (touching: no line between them)
    { a: 'padIn', b: 'mtp1', both: true },
    { a: 'padOut', b: 'mtp5', both: true },
    { a: 'padIn', b: 'padOut', cross: true }] },
  // the TOES: each knuckle's ball joined to its NECK's, and the neck's to the tip's, by both sides of their outline: the toe
  // pinches at the neck and widens into the tip pad
  { name: 'toes', balls: ['toe1', 'toe2', 'toe3', 'toe4', 'toe5'], mirror: true, sides: [1, 2, 3, 4, 5].flatMap((i) => {
    const neck = (i === 1 ? 'ip' : 'pip') + i;
    return [['mtp' + i, neck], [neck, 'toe' + i]].map(([a, b]) => ({ a, b, both: true }));
  }) },
];

// OUTLINES (green, dashed): the lines the figure will be RENDERED with. RESTARTED (2026-11-30) from the toe tips; the earlier
// attempt (toe sides, webs, edges past the end toes, a union of every blue pair, an arch) is in git history (after 93e3d7a), and
// the renderer still reads its kinds (`along`, `web`, `chain`, `envelope`, `arch`).
// { ball, from }: the arc of `ball`'s circle on screen that the outline joining it to `from`'s circle runs round (between the two
// joining lines' ends, on the far side from `from`): its part not enclosed by the blue lines. Each toe tip's front, past its neck.
const neckOf = (i) => (i === 1 ? 'ip' : 'pip') + i;
// { along: [a, b], until: [c, d] }: BOTH blue lines joining a and b, each from its end on b's circle back to where it crosses the
// blue line joining c and d on the same side of the screen (else to its end on a's circle): each toe's two sides, from the tip to
// the neck's pinch, where they meet the knuckle's lines; and the knuckle - neck lines from the knuckle to that same pinch.
const WEB_ROUND = 0.7;
export const OUTLINES = [1, 2, 3, 4, 5].flatMap((i) => [
  { ball: 'toe' + i, from: neckOf(i), mirror: true },
  { along: [neckOf(i), 'toe' + i], until: ['mtp' + i, neckOf(i)], mirror: true },
  // (and the knuckle's two lines to the neck, from the knuckle's circle to the same pinch: the toe's sides meet there)
  { along: [neckOf(i), 'mtp' + i], until: [neckOf(i), 'toe' + i], mirror: true },
  // { between: [a, b], round }: the WEBBING between two neighboring toes: an ellipse arc joining the neck ends (the pinches) of
  // the knuckle - neck lines of knuckles a and b that face each other (of each knuckle's two, the one whose pinch is nearer the
  // other toe's neck), leaving each pinch along its line toward the knuckle and staying inside the triangle the two lines make
  // (none when they make none). `round`: the arc's weight (0 the straight line, 1 a parabola reaching halfway to the apex)
  ...(i < 5 ? [{ between: ['mtp' + i, 'mtp' + (i + 1)], round: WEB_ROUND, mirror: true }] : [])]);

// The rig's joints in the world: { joints: { name: point }, bones: [[a, b]], rings: [...], balls: [...], solids: [...] } for a body `height` units tall standing at x, z
// (the ground at y) facing yaw (its front along (cos yaw, sin yaw)). `pose`: { joint: { turn: degrees } } (both sides alike),
// clamped to each turn's range.
export function placeRig({ height, x = 0, y = 0, z = 0, yaw = 0, rig = RIG, rings = RINGS, solids = SOLIDS, outlines = OUTLINES, pose = {} }) {
  const c = Math.cos(yaw), s = Math.sin(yaw), mirrored = new Set(rig.filter((j) => j.mirror).map((j) => j.name));
  // (left: the body's left, seen from its front; with the front along (c, s) in x, z, its left is (s, -c))
  const world = ([side, up, fwd]) => ({ x: x + (fwd * c + side * s) * height, y: y + up * height, z: z + (fwd * s - side * c) * height });
  // (the left side's positions, body heights: a `touch` joint moved against its neighbor's ball, its children by the same)
  const local = {}, moved = {};
  for (const j of rig) {
    let [a, b, d] = j.at;
    const m = j.touch ? null : moved[j.parent];
    if (m) { a += m[0]; b += m[1]; d += m[2]; }
    if (j.touch) {
      const T = local[j.touch], R = rig.find((q) => q.name === j.touch).r + j.r;
      const v = [a - T[0], b - T[1], d - T[2]], l = Math.hypot(...v) || 1, P = v.map((q, i) => T[i] + (q / l) * R);
      moved[j.name] = [P[0] - a, P[1] - b, P[2] - d]; [a, b, d] = P;
    } else if (m) moved[j.name] = m;
    local[j.name] = [a, b, d];
  }
  // the TURNS (posed): each joint's turns, the last listed first, rotate its descendants about the turn's axis (rest positions)
  const kids = {};
  for (const j of rig) if (j.parent) (kids[j.parent] = kids[j.parent] || []).push(j.name);
  const below = (n) => (kids[n] || []).flatMap((k) => [k, ...below(k)]);
  for (const j of rig) if (j.turns && pose[j.name]) {
    const moving = below(j.name);
    for (const T of [...j.turns].reverse()) {
      const deg = Math.max(T.range[0], Math.min(T.range[1], pose[j.name][T.name] || 0));
      if (!deg) continue;
      let P, D;
      if (T.through) { P = local[T.through[0]]; const Q = local[T.through[1]]; D = [Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]]; }
      else { P = local[T.at]; D = T.dir; }
      const l = Math.hypot(...D), k = D.map((q) => q / l), th = (deg * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
      for (const n of moving) {   // (Rodrigues: v cos + (k x v) sin + k (k . v)(1 - cos), v from P)
        const v = local[n].map((q, i) => q - P[i]), kv = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
        const kx = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
        local[n] = v.map((q, i) => P[i] + q * c + kx[i] * sn + k[i] * kv * (1 - c));
      }
    }
  }
  const joints = {}, bones = [];
  for (const j of rig) {
    const copies = j.mirror ? [['L', 1], ['R', -1]] : [['', 1]];
    for (const [k, sg] of copies) {
      const name = j.name + k, [side, up, fwd] = local[j.name];
      joints[name] = world([side * sg, up, fwd]);
      if (j.parent && !j.landmark) bones.push([name, j.parent + (mirrored.has(j.parent) ? (k || 'L') : '')]);
    }
  }
  // the rings: { center, radius, u, v } (world; u, v: unit, across the bone)
  const placed = [];
  for (const g of rings) for (const k of g.mirror ? ['L', 'R'] : ['']) {
    const J = joints[g.joint + k], T = joints[g.toward + k], dx = T.x - J.x, dy = T.y - J.y, dz = T.z - J.z, l = Math.hypot(dx, dy, dz);
    const d = { x: dx / l, y: dy / l, z: dz / l };
    let off = (g.offset || 0) * height;
    if (g.above) {   // (just past the named balls along d)
      off = -Infinity;
      for (const n of g.above) {
        const P = joints[n + k], r = (rig.find((q) => q.name === n).r || 0) * height;
        off = Math.max(off, (P.x - J.x) * d.x + (P.y - J.y) * d.y + (P.z - J.z) * d.z + r);
      }
      off += (g.gap || 0) * height;
    }
    // (the cone tangent to the joint's ball (r1) and toward's (r2), centers l apart: half-angle a with sin a = (r2 - r1) / l, its
    // radius at axial distance x from the joint's center r1 / cos a + x tan a)
    let radius = g.radius * height;
    if (g.radius === 'cone') {
      const r1 = rig.find((q) => q.name === g.joint).r * height, r2 = rig.find((q) => q.name === g.toward).r * height;
      const sa = (r2 - r1) / l, ca = Math.sqrt(1 - sa * sa);
      radius = r1 / ca + (off * sa) / ca;
    }
    // across d: any unit vector not along it, made perpendicular, and their cross product
    const a = Math.abs(d.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 }, ad = a.x * d.x + a.y * d.y + a.z * d.z;
    const ul = Math.hypot(a.x - ad * d.x, a.y - ad * d.y, a.z - ad * d.z), u = { x: (a.x - ad * d.x) / ul, y: (a.y - ad * d.y) / ul, z: (a.z - ad * d.z) / ul };
    const v = { x: d.y * u.z - d.z * u.y, y: d.z * u.x - d.x * u.z, z: d.x * u.y - d.y * u.x };
    placed.push({ name: g.name + k, joint: g.joint + k, center: { x: J.x + d.x * off, y: J.y + d.y * off, z: J.z + d.z * off }, radius, u, v });
  }
  // the joints' BALLS (debug, purple): those with a radius r, { name, center, radius }
  const balls = [];
  for (const j of rig) if (j.r) for (const k of j.mirror ? ['L', 'R'] : ['']) balls.push({ name: j.name + k, center: joints[j.name + k], radius: j.r * height });
  // the solids: { balls, rings (names), sides: [{ a, b, away: a unit world direction }] or null (its outline's edges) }
  const solidsOut = [];
  // (away: one [from, to] pair of joints, or several, their unit directions summed: a diagonal; a unit world vector)
  const awayOf = (away, k) => {
    let wx = 0, wy = 0, wz = 0;
    for (const [f, t] of Array.isArray(away[0]) ? away : [away]) {
      const F = joints[f + k], T = joints[t + k], dx = T.x - F.x, dy = T.y - F.y, dz = T.z - F.z, l = Math.hypot(dx, dy, dz) || 1;
      wx += dx / l; wy += dy / l; wz += dz / l;
    }
    const l = Math.hypot(wx, wy, wz) || 1;
    return { x: wx / l, y: wy / l, z: wz / l };
  };
  for (const S of solids) for (const k of S.mirror ? ['L', 'R'] : ['']) {
    const sides = S.sides ? S.sides.map(({ a, b, away, cross, both }) => {
      if (cross || both) return { a: a + k, b: b + k, cross, both };
      return { a: a + k, b: b + k, away: awayOf(away, k) };
    }) : null;
    solidsOut.push({ name: S.name + k, balls: S.balls.map((b) => b + k), rings: (S.rings || []).map((g) => g + k), sides });
  }
  const outs = [];   // (the outlines: { ball, from } or { along, until, away } with world names and the away vector)
  for (const O of outlines) for (const k of O.mirror ? ['L', 'R'] : ['']) {
    if (O.between) outs.push({ between: O.between.map((n) => n + k), round: O.round });
    else if (O.ball) outs.push({ ball: O.ball + k, from: O.from + k });
    else if (O.web) outs.push({ web: O.web.map((n) => n + k), depth: O.depth, part: O.part && O.part.map((n) => n + k) });
    else if (O.chain) outs.push({ toe: O.toe + k, other: O.other + k, chain: O.chain.map((n) => n + k) });
    else if (O.arch) {
      const A = O.arch;
      outs.push({ arch: { from: A.from.map((n) => n + k), to: A.to.map((n) => n + k), away: awayOf(A.away, k), facing: awayOf(A.facing, k),
        at: joints[A.to[0] + k], start: A.start, end: A.end, handle: A.handle } });
    } else if (O.envelope) outs.push({ envelope: O.envelope.map((g) => (Array.isArray(g) ? g.map((n) => n + k) : g + k)), minus: O.minus.map((g) => g.map((n) => n + k)), webs: !!O.webs, joined: (O.joined || []).map((n) => n + k) });
    else if (O.along) outs.push({ along: O.along.map((n) => n + k), until: O.until.map((n) => n + k), away: O.away && awayOf(O.away, k), draw: O.draw !== false });
  }
  return { joints, bones, rings: placed, balls, solids: solidsOut, outlines: outs };
}
