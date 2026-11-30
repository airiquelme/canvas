// THE MODEL SCENE'S RIG (?scene=model): a skeleton as plain data, the start of a streamlined way to build figures. Every joint is
// one entry { name, parent, at: [side, up, fwd] } in body heights from the ground under the body's middle (side: to its left,
// up, fwd: toward its front), in a rest pose (standing, arms a little out). An entry with side > 0 is the LEFT one and is
// mirrored to a right one (names ending in L / R; its parent too, when the parent is mirrored). A bone joins each joint to its
// parent. Proportions as in figure.js (a 1.75 m body): ankle 0.039, knee 0.285, hip joints 0.53 (about 0.1 apart), shoulder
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
  { name: 'knee', parent: 'hip', at: [0.04, 0.285, 0.006], mirror: true },
  { name: 'ankle', parent: 'knee', at: [0.04, 0.039, -0.006], r: 0.018, mirror: true },   // (r: its joint ball's radius)
  // the heel: a GUIDE for the heel's orientation, not its edge: the shin's load goes straight down through the ankle (talus) into
  // the back of the heel bone, so it points mostly down, about 18 degrees back (its weight-bearing pad 1.5-2 cm behind the line
  // under the ankle; the heel's back edge, farther back, is the outline's to make)
  { name: 'heel', parent: 'ankle', at: [0.04, 0.008, -0.016], r: 0.008, mirror: true },   // (its ball rests on the ground)
  // the TOES (1: the big toe .. 5: the little one): each its metatarsal from the ankle to its knuckle (mtp: the ball of the foot,
  // an arc slanting back toward the outside, the 2nd the farthest forward), then its joints to its tip: the big toe one (ip),
  // the others two (pip, dip). The knuckles' heads lie about 2 cm up, the tips about 1 cm. Each knuckle is a BALL, the big
  // toe's the largest, and neighbors TOUCH (`touch`: placed against that joint's ball, along the way to its own `at`; its toe moves
  // with it), whatever the radii.
  { name: 'mtp1', parent: 'ankle', at: [0.028, 0.012, 0.07], r: 0.0075, mirror: true },
  { name: 'ip1', parent: 'mtp1', at: [0.027, 0.009, 0.088], mirror: true },
  { name: 'toe1', parent: 'ip1', at: [0.027, 0.006, 0.103], mirror: true },
  { name: 'mtp2', parent: 'ankle', at: [0.04, 0.011, 0.072], r: 0.0055, touch: 'mtp1', mirror: true },
  { name: 'pip2', parent: 'mtp2', at: [0.041, 0.009, 0.084], mirror: true },
  { name: 'dip2', parent: 'pip2', at: [0.042, 0.007, 0.092], mirror: true },
  { name: 'toe2', parent: 'dip2', at: [0.042, 0.005, 0.099], mirror: true },
  { name: 'mtp3', parent: 'ankle', at: [0.05, 0.01, 0.068], r: 0.005, touch: 'mtp2', mirror: true },
  { name: 'pip3', parent: 'mtp3', at: [0.051, 0.008, 0.079], mirror: true },
  { name: 'dip3', parent: 'pip3', at: [0.052, 0.006, 0.087], mirror: true },
  { name: 'toe3', parent: 'dip3', at: [0.053, 0.005, 0.093], mirror: true },
  { name: 'mtp4', parent: 'ankle', at: [0.059, 0.009, 0.062], r: 0.0047, touch: 'mtp3', mirror: true },
  { name: 'pip4', parent: 'mtp4', at: [0.061, 0.007, 0.072], mirror: true },
  { name: 'dip4', parent: 'pip4', at: [0.062, 0.006, 0.079], mirror: true },
  { name: 'toe4', parent: 'dip4', at: [0.063, 0.005, 0.084], mirror: true },
  { name: 'mtp5', parent: 'ankle', at: [0.068, 0.008, 0.055], r: 0.0045, touch: 'mtp4', mirror: true },
  { name: 'pip5', parent: 'mtp5', at: [0.07, 0.006, 0.064], mirror: true },
  { name: 'dip5', parent: 'pip5', at: [0.071, 0.005, 0.07], mirror: true },
  { name: 'toe5', parent: 'dip5', at: [0.072, 0.005, 0.074], mirror: true },
];

// RINGS (debug, purple): where one part of the body ends and the next begins, on a stretch that stays put when the joints move.
// Each one is a circle across the bone from `joint` toward `toward`, `above` joint radii (r) from the joint's center, of radius
// `radius` (body heights: the limb's girth there). The ankle's: just above the ankle joint's ball, on the shin, so the foot below
// it (heel and toes pulling its outline as they move) never changes the leg above it: the foot / leg border.
export const RINGS = [
  { name: 'ankle', joint: 'ankle', toward: 'knee', above: 1, radius: 0.02, mirror: true },
];

// SOLIDS (debug: their sides, blue): each the convex HULL of some joints' balls and rings.
// - without `sides`: every edge of its OUTLINE on screen (the hull of its parts' images: the image of a convex hull is the hull of
//   the images), wherever two parts are neighbors on it;
// - with `sides` ({ a, b, away: [from, to] or several such pairs, summed }): per pair the OUTLINE JOINING the two balls' circles on screen, drawn whenever both
//   show and neither covers the other: of its two sides, the one facing more toward `away` (from joint `from` to `to`, kept with
//   the body; it changes over only seen straight along it).
export const SOLIDS = [
  // the ankle's top: the ankle's ball and the ring above it
  { name: 'ankleTop', balls: ['ankle'], rings: ['ankle'], mirror: true },
  // the foot: the heel's, the ankle's and the toes' knuckles' balls; drawn so far: the heel's back edge (heel - ankle, toward the
  // back: from the 2nd knuckle to the heel) and the foot's two sides (ankle - the little toe's knuckle, outward; ankle - the big
  // toe's, inward)
  { name: 'foot', balls: ['heel', 'ankle', 'mtp1', 'mtp2', 'mtp3', 'mtp4', 'mtp5'], mirror: true, sides: [
    { a: 'heel', b: 'ankle', away: ['mtp2', 'heel'] },
    { a: 'ankle', b: 'mtp5', away: ['mtp1', 'mtp5'] },
    { a: 'ankle', b: 'mtp1', away: ['mtp5', 'mtp1'] },
    // the sole's OUTER edge: the heel's lower part to the little toe's knuckle, facing out AND down (the big toe's knuckle to the
    // little toe's, plus the ankle to the heel): the outer line seen from above or below, the lower one seen from the outside
    { a: 'heel', b: 'mtp5', away: [['mtp1', 'mtp5'], ['ankle', 'heel']] }] },
];

// The rig's joints in the world: { joints: { name: point }, bones: [[a, b]], rings: [...], balls: [...], solids: [...] } for a body `height` units tall standing at x, z
// (the ground at y) facing yaw (its front along (cos yaw, sin yaw)).
export function placeRig({ height, x = 0, y = 0, z = 0, yaw = 0, rig = RIG, rings = RINGS, solids = SOLIDS }) {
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
  const joints = {}, bones = [];
  for (const j of rig) {
    const copies = j.mirror ? [['L', 1], ['R', -1]] : [['', 1]];
    for (const [k, sg] of copies) {
      const name = j.name + k, [side, up, fwd] = local[j.name];
      joints[name] = world([side * sg, up, fwd]);
      if (j.parent) bones.push([name, j.parent + (mirrored.has(j.parent) ? (k || 'L') : '')]);
    }
  }
  // the rings: { center, radius, u, v } (world; u, v: unit, across the bone)
  const byName = Object.fromEntries(rig.map((j) => [j.name, j])), placed = [];
  for (const g of rings) for (const k of g.mirror ? ['L', 'R'] : ['']) {
    const J = joints[g.joint + k], T = joints[g.toward + k], dx = T.x - J.x, dy = T.y - J.y, dz = T.z - J.z, l = Math.hypot(dx, dy, dz);
    const d = { x: dx / l, y: dy / l, z: dz / l }, off = g.above * (byName[g.joint].r || 0) * height;
    // across d: any unit vector not along it, made perpendicular, and their cross product
    const a = Math.abs(d.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 }, ad = a.x * d.x + a.y * d.y + a.z * d.z;
    const ul = Math.hypot(a.x - ad * d.x, a.y - ad * d.y, a.z - ad * d.z), u = { x: (a.x - ad * d.x) / ul, y: (a.y - ad * d.y) / ul, z: (a.z - ad * d.z) / ul };
    const v = { x: d.y * u.z - d.z * u.y, y: d.z * u.x - d.x * u.z, z: d.x * u.y - d.y * u.x };
    placed.push({ name: g.name + k, joint: g.joint + k, center: { x: J.x + d.x * off, y: J.y + d.y * off, z: J.z + d.z * off }, radius: g.radius * height, u, v });
  }
  // the joints' BALLS (debug, purple): those with a radius r, { name, center, radius }
  const balls = [];
  for (const j of rig) if (j.r) for (const k of j.mirror ? ['L', 'R'] : ['']) balls.push({ name: j.name + k, center: joints[j.name + k], radius: j.r * height });
  // the solids: { balls, rings (names), sides: [{ a, b, away: a unit world direction }] or null (its outline's edges) }
  const solidsOut = [];
  for (const S of solids) for (const k of S.mirror ? ['L', 'R'] : ['']) {
    const sides = S.sides ? S.sides.map(({ a, b, away }) => {
      // (away: one [from, to] pair of joints, or several, their unit directions summed: a diagonal)
      let wx = 0, wy = 0, wz = 0;
      for (const [f, t] of Array.isArray(away[0]) ? away : [away]) {
        const F = joints[f + k], T = joints[t + k], dx = T.x - F.x, dy = T.y - F.y, dz = T.z - F.z, l = Math.hypot(dx, dy, dz) || 1;
        wx += dx / l; wy += dy / l; wz += dz / l;
      }
      const l = Math.hypot(wx, wy, wz) || 1;
      return { a: a + k, b: b + k, away: { x: wx / l, y: wy / l, z: wz / l } };
    }) : null;
    solidsOut.push({ name: S.name + k, balls: S.balls.map((b) => b + k), rings: (S.rings || []).map((g) => g + k), sides });
  }
  return { joints, bones, rings: placed, balls, solids: solidsOut };
}
