// The player's character (the meadow): a 3D figure in skin tone (clothing comes later), all of it one connected body built as
// OPTICAL ILLUSIONS, not 3D proxies: every part is a smooth closed outline that is the exact perspective image of a solid (half
// ellipsoids sharing a section, eggs closing onto their joints' balls, hulls of ellipsoids: egg.js), so it LOOKS like the body from
// the camera. A head and neck, a torso (chest, pelvis and shoulders in one hull), two-segment arms with mittens and legs with feet.
// The parts share one `body` tag: illusionRender.js (FLAT BODIES) draws them as ONE shape (their loops in one path, filled nonzero)
// in one flat tone. Each part keeps a capsule inside it (its joints' balls) that only bounds it and casts its shadow (`casts`).
// A temporary red SKELETON (the joints and bones, `body.joints` / BONES) is drawn over it.
// `buildFigure`: the player, standing where the walk mode's body is (flyCamera.js `walk.body`, its feet; `walk.yaw` its facing;
// `walk.phase` / `walk.gait` the stride); every part is a mover (`move` reads that state every frame), so it is drawn, shaded and
// casts its shadow like the meadow's logs and balls. `buildStaticFigure`: the same body, posed once, as static objects (a copy to
// look at from any side).
import { walk } from '../core/flyCamera.js';
import { ovoidSides, hullOfEllipsoids, eggSides } from './egg.js';
import { filletSides, loopSamples, insideConvex } from './blend.js';
import { outlineRuns } from './marks.js';
import { LINE_PX } from '../config.js';

export const SKIN = '#eac4a5';
// the torso's color, for now light blue (a debug aid: it shows the torso apart from the limbs, the head and the neck; SKIN to
// undo). The parts are drawn as layers by it (illusionRender.js, flat bodies): the parts behind it, it, the parts in front.
export const TORSO_COLOR = '#9fd4f2';
const STICK = 0.018;   // the joints' balls' radius at the elbows, shoulders and ankles, in body heights (the head's top at 1)
// PROPORTIONS, in body heights, from anthropometric tables (Drillis & Contini, as in Winter's Biomechanics): standing, the ankle at
// 0.039, knee 0.285, hip joint 0.53, shoulder joint 0.818, the neck's base (C7) 0.83, the head's center 0.935; thigh 0.245, shank
// 0.246, upper arm 0.186, forearm 0.146; hip joints about 0.1 apart, shoulder joints about 0.24. Hip and shoulder half-widths, the
// spine (hip joints' middle to the neck's base), the neck (to the head's center), the shoulders' drop below the neck's base. Standing,
// the knees are closer than the hip joints (the femurs slope in) and the ankles a little apart (KNEE_W, ANKLE_W: half-widths).
const HIP_W = 0.05, KNEE_W = 0.034, ANKLE_W = 0.04, SHOULDER_W = 0.12, SHOULDER_DROP = 0.012, SPINE = 0.3, NECK = 0.105, ANKLE = 0.039,
  THIGH = 0.245, SHIN = 0.246, UPPER = 0.186, FORE = 0.146;
// MITTENS (anthropometric: hand length 0.108, breadth at the knuckles 0.055, wrist 0.036; the knuckles 0.058 from the wrist; the
// thumb's knuckle (its MCP joint, the thumb held against the hand) about 0.04 from the wrist, on the thumb's side and toward the
// palm: with the ball of the thumb under it, it makes the lower hand its thickest part): each an OVOID (egg.js; kind 'disc' with
// `ovoid`, illusionRender.js), two half ellipsoids sharing their widest and thickest cross-section at the thumb knuckle's level,
// its middle drawn toward it (THUMB_PULL along the thumb's side and the palm's), the palm facing the body. The long half runs to the
// fingertips (its width at the knuckles their breadth), the short one back into the forearm (its width at the wrist the
// forearm's there, WRIST_R). Its outline is the hull of the ovoid and the wrist's ball (egg.js): seen from the front, where the
// hand is thinner than the wrist, it runs straight on from the wrist to the thick of the hand. On screen ONE smooth closed curve
// from every side.
// EGGS (egg.js): a limb widest at `at` from its start (half-width B), closing onto each joint as a ball (the stick's radius STICK;
// the forearm's wrist end WRIST_R, the wrist's half-thickness: slimmer than the elbow): no crease, nothing past the joint. In body
// heights:
// - FOREARM (anthropometric: breadth 0.045 at its widest, a third of the way from the elbow);
// - UPPER ARM (breadth about 0.05 at the deltoid, a quarter of the way from the shoulder).
const FOREARM_EGG = { at: FORE / 3, B: 0.0225 }, UPPER_EGG = { at: UPPER / 4, B: 0.025 }, WRIST_R = 0.015;
const PALM = 0.058, HAND = 0.108, THUMB_K = { along: 0.04, side: 0.022, palm: 0.009 }, THUMB_PULL = 0.003;
const HAND_BN = 0.0135;   // the half-thickness at the thumb knuckle's level
const HAND_A2 = HAND - THUMB_K.along, HAND_BW = 0.0275 / Math.sqrt(1 - ((PALM - THUMB_K.along) / HAND_A2) ** 2);
const HAND_A1 = THUMB_K.along / Math.sqrt(1 - (WRIST_R / HAND_BW) ** 2);
// THE REST OF THE BODY, the same way (body heights; anthropometric breadths and depths, as tables give them, halved):
// - TORSO (a FIT build: lean, smooth, no fat folds; a V from the armpits to the waist): each part designed on its own (its own
//   proportions: character creation) and placed along the SPINE, one smooth curve (a circular arc of length SPINE from the hip
//   joints' middle to the neck's base, bent by `bend` { f: forward, s: sideways, total radians; no vertebrae):
//   - the CHEST (the ribcage with the lats and pecs: an OVOID along the spine, widest at the armpits' level, breadth 0.186, depth
//     0.116, a little ahead of the spine; its lower half tapers into the waist);
//   - the ABDOMEN (an OVOID along the spine at the waist, rounder than the ribcage: breadth 0.128, depth 0.092), set FORWARD so
//     its back stays inside the line from the ribcage's back to the buttocks: it shapes the waist's front and sides only;
//   - the PELVIS (an OVOID upright on the hips, widest at the iliac crests' breadth 0.16 above the hip joints (the hips' greatest
//     breadth is the thighs' tops), 0.086 deep: from the side the front runs flat from the chest down to the groin, the back
//     straight down to the buttocks; its bottom at the crotch);
//   - a YOKE over the chest (the HULL of the shoulders' balls and the neck's base: the trapezius sloping from the neck to the
//     shoulders; the image of a 3D convex hull is the hull of the images). Its shoulder balls are the upper arms' own (STICK at
//     the shoulder joints): the yoke meets each arm exactly at its joint, nothing past it;
//   - the ARMPIT SEGMENT per side (latissimus dorsi): the HULL of the shoulder joint's ball, a small ball on the lower ribcage's
//     side at its back (LAT) and the pectoral plate (times CHEST[form].inner): from the front the V from the armpit down to the
//     waist; filleted to the ribcage and abdomen (no pad, no crease);
//   - the CHEST MOUND per side, ONE object for every form (CHEST[form]: the male's and the female's are the same parts with other
//     numbers): the HULL of the mound's ellipsoid (male: the pectoral plate itself, thin and tall: a nearly flat chest whose lower
//     edge curves in to the abdomen; female: a modest round breast, centered near the nipple's level, 0.715, about 0.1 apart,
//     turned out, its lower half hanging a little), the pectoral plate and a thin COLLAR anchor at the neck's base (no
//     collarbone ledge: the upper slope runs nearly flat from the neck); filleted to the armpit segment and the ribcage by `fold`
//     below its middle (male long: no crease; female none: the breast's underside meets the chest at an angle, a crease) and `slope` / `join`
//     above it. (The pectoral plate inside the mound, not only in the armpit segment: with it outside, views 45-70 degrees off
//     the front showed its bump above the breast's, two per side.)
//   THE RULE: every part is CONVEX; every concave curve is a FILLET where two parts' outlines cross (blend.js: an ellipse arc tangent
//   to both, WAIST_FILLET long on each, on screen), so it stays one smooth line whatever the (smooth) bend or the parts' sizes. The
//   waist's sides are the chest's, abdomen's and pelvis's fillets; the LUMBAR ARCH (lordosis, about 0.011 deep) is the fillet where
//   the ribcage's back crosses the pelvis's and the buttocks' (nothing between them at the back): it flattens when bending forward
//   and deepens bending back, by itself. The ribcage's join is to follow the same rule;
// - HEAD: an OVOID up the body (the cranium the short half, the jaw the long one: an egg narrowing to the chin), widest across at
//   the section (breadth 0.087, length 0.11), the head's top at 1;
// - NECK: an EGG from the neck's base (C7) to the head's center (breadth about 0.056), its ends inside the torso and the head;
// - THIGH: an EGG widest at its top (breadth 0.1 at the crotch's level, where the hips are widest: the greater trochanters), so
//   standing the thighs touch (no gap); closing onto the hip joint's ball (HIP_R, inside the pelvis) and the knee's (KNEE_R: knee
//   breadth about 0.054); FILLETED on screen to the pelvis (THIGH_EGG.toPelvis: the hips' side runs on from the waist into the
//   thigh);
// - BUTTOCKS (gluteus maximus: from the pelvis's back to the femur), each part of its THIGH: an ellipsoid hanging off the hip joint
//   (GLUTE: its middle `back` behind, `down` under and `in` toward the middle from the hip joint; half-axes `depth`, `height`,
//   `width`: each cheek about 0.09 across and 0.1 tall), tilted by GLUTE.tilt (its lower part back: it sags, the fullest part
//   low, over the fold) turned with the thigh's swing by HALF its angle (the muscle runs between the pelvis and the femur): standing it bulges
//   out behind the hips, sitting it rolls under the pelvis and the thigh reads straight. Joined on screen by FILLETS (blend.js) to
//   the pelvis (GLUTE.toPelvis long: the lower back runs on into it) and to its thigh by a fillet that grows with the thigh's
//   raise (none standing or with the leg back: the fold under the buttock is a crease, nearly a right angle; GLUTE.toThigh once
//   the thigh is raised by GLUTE.foldOpen radians: the fold smooths out as the hip flexes); the two cheeks are not filleted to
//   each other (the cleft);
// - SHANK: an EGG widest at the calf (breadth 0.068, 0.28 of the way down), closing onto the knee and the ankle (STICK);
// - FOOT (length 0.152, the heel's back about 0.038 behind the ankle; breadth 0.055 at the ball of the foot, 0.04 at the heel): the
//   ankle stays off the ground and the foot SPLITS in two under it, as its bones do. The OUTER side (the lateral column: heel bone,
//   cuboid, fifth metatarsal) rests on the ground from the heel to the ball: the HULL of the ankle's ball, the HEEL (an ellipsoid
//   behind and under the ankle) and the fifth metatarsal's head (a small ball on the ground on the outside of the ball of the
//   foot), whose bottom is ONE straight line on the ground. The INNER side (the medial column, to the big toe) arches: the FOREFOOT,
//   an OVOID widest and thickest at the ball of the foot (sole on the ground there) thinning to the toes, its back half rising under
//   the ankle, in a HULL with the ankle's ball (the instep). Between the heel and the forefoot, on the inside only, the arch.
//   Joints: heel, ball (the big toe's knuckle), ballOut (the little toe's), toe tip.
const CHEST_OV = { at: 0.205, fwd: 0.006, A1: 0.14, A2: 0.12, Bw: 0.093, Bn: 0.058 };   // its widest section `at` along the spine (from the hips)
// the pelvis: its widest section `up` over the hip joints and `back` behind them (shallow in front: no belly; the hip's depth
// in the tables includes the buttocks, here GLUTE's)
const PELVIS_OV = { up: 0.03, back: 0.0, A1: 0.085, A2: 0.09, Bw: 0.08, Bn: 0.043 };
const ABDOMEN = { at: 0.1, fwd: 0.009, A1: 0.065, A2: 0.065, Bw: 0.064, Bn: 0.046 };   // its middle `at` along the spine
const WAIST_FILLET = 0.035, NECK_BASE_R = 0.035;
// (`at`: height along the spine from the hip joints' middle; `fwd` / `side` from the spine there; half-axes along f, u, s)
const LAT = { at: 0.115, side: 0.062, fwd: -0.008, r: 0.014 }, LAT_SHOULDER_R = 0.014;
// THE CHEST (one object for every form, its parameters per form: CHEST.male, CHEST.female; character creation can blend them):
//   pec: the pectoral plate on the ribcage (also kept, times `inner`, inside the armpit segment: the hollow under the shoulder);
//   mound: the ellipsoid over it (the male's: the plate itself; the female's: the breast, set forward of the ribcage and shallow
//     so its underside comes back to the chest at an angle, and low: hanging), its frame turned out (about U) by `out` and tipped
//     down by `sag` (nose down: more of it pulls the underside back toward the chest, smoother); in a HULL with `collar` (a thin anchor at the neck's base: the slope from the neck) and the pec;
//   fold: its fillets (body heights) below its middle, to the armpit segment and the ribcage (a long fold: no crease); above it
//     `join` to the armpit segment and `slope` to the ribcage (a long one climbs onto the neck: a bump there seen 70 degrees off);
//   under: its lower edge's mark (UNDER_LINE below: `through`, `sink`; `contour`: under the mound the line is its lower outline on
//     screen, not the crease on the skin: body.outlineMarks).
const CHEST = {
  male: { pec: { at: 0.225, side: 0.045, fwd: 0.054, ax: [0.01, 0.05, 0.045] }, inner: 0.95,
    mound: { at: 0.225, side: 0.045, fwd: 0.054, ax: [0.01, 0.05, 0.045], out: 0, sag: 0 },
    collar: { at: 0.29, side: 0.025, fwd: 0.035, ax: [0.008, 0.008, 0.02] }, fold: 0.035, slope: 0.014, join: 0.014,
    under: { through: [0.6, -0.85], sink: 0.93 } },
  female: { pec: { at: 0.24, side: 0.045, fwd: 0.054, ax: [0.01, 0.035, 0.045] }, inner: 0.85,
    mound: { at: 0.175, side: 0.05, fwd: 0.066, ax: [0.017, 0.037, 0.041], out: 0.3, sag: 0.25 },
    collar: { at: 0.29, side: 0.025, fwd: 0.035, ax: [0.008, 0.008, 0.02] }, fold: 0, slope: 0.014, join: 0.035,
    under: { through: [0.2, -0.9], sink: 0.93, contour: true } } };
// the COLLARBONES (a MARK, marks.js: a green line on the skin): control points from the throat out to one shoulder, { side, up, fwd }
// from the neck's base in the spine's top frame, mirrored to the other side: the notch between the clavicles' heads (the line's
// dip in the middle), the heads (a little higher), then the bone out to the shoulder's top, curving back as it goes; out: how far
// each point's normal leans sideways (0 at the throat: facing forward and up)
const CLAVICLE = [
  { side: 0, up: -0.017, fwd: 0.032, out: 0 },
  { side: 0.012, up: -0.009, fwd: 0.034, out: 0.1 },
  { side: 0.024, up: -0.005, fwd: 0.034, out: 0.2 },
  { side: 0.045, up: -0.006, fwd: 0.031, out: 0.3 },
  { side: 0.07, up: -0.005, fwd: 0.024, out: 0.45 },
  { side: 0.095, up: -0.002, fwd: 0.014, out: 0.6 },
  { side: 0.113, up: 0.002, fwd: 0.004, out: 0.8 }];
// the chest's LOWER EDGES (marks): ONE PLANE across the body (it holds the side to side direction, so seen from the side it is
// edge-on: each line shows as one straight stroke) through the armpit (ARMPIT: { up, fwd, side } from the shoulder joint, its
// normal { fwd, out, up }) and the bottom of the pec's ellipsoid (the female: the breast's) at `through` ([forward, up] in its
// half-axes). Per side the line is that plane's cut through the ellipsoid (an exact ellipse; `sink`: drawn a little inside it,
// toward the cut's middle) from where the straight run from the armpit meets it flush (the tangent from the armpit's point, on the
// outer side) round under it to where it goes into the ribcage (toward the sternum); the run from the armpit is `steps` points.
// (`through` and `sink` per form: CHEST[form].under)
// the breast's outline line (CHEST.female.under.contour) runs where the surface on the outline faces down the body by more than
// LOWER (the cosine with the body's down): seen from above it shrinks away (the fold under the breast is out of sight)
const LOWER = 0.15;
const ARMPIT = { up: -0.016, fwd: 0.004, side: -0.006, normal: { fwd: 0.7, out: 0.7, up: -0.2 }, steps: 3 };
// the GROIN LINES (marks: the inguinal creases, the "V" of the lower belly, also called the iliac furrows or Adonis belt): per
// side ONE line from beside the groin up and out along the thigh's border with the pelvis (the CREASE where the thigh's egg comes
// out of the pelvis's ovoid in front, found on the posed bodies: it follows the thigh as it swings), then a little PAST the thigh,
// on up the pelvis toward the hip bone's front point. `from` / `to`: the crease's stretch, by distance from the middle (body
// heights; the thigh's axis is near HIP_W); `steps`: crease points; `past`: the run beyond it (body heights, on along the
// crease's direction at its end, turned `lift` radians up); `sink`: drawn that far under the skin (body heights)
const GROIN = { from: 0.012, to: 0.034, steps: 4, past: 0.03, lift: 0.1, sink: 0.001 };
// the BUTTOCKS' LINES (marks, the same at the back): per side the crease where the buttock (GLUTE's ellipsoid) comes out of the
// pelvis behind, from beside the cleft up and out, then a little past it (the same terms as GROIN)
const GLUTE_LINE = { from: 0.005, to: 0.028, steps: 4, past: 0.02, lift: 0.1, sink: 0.001 };
// the LEG'S BORDER (with the torso: its color ends there, illusionRender.js): per side one closed run on the skin from the groin
// line's inner end along it, over the hip (HIP_BORDER.steps points, round the side at the heights between the lines' outer ends)
// and back along the buttock's line to its inner end
const HIP_BORDER = { steps: 7 };
const HEAD_OV = { up: 0.01, back: 0.005, A1: 0.075, A2: 0.058, Bw: 0.0435, Bn: 0.055 };
const NECK_EGG = { at: 0.04, B: 0.028 }, NECK_R = 0.024;
const GLUTE = { back: 0.025, down: 0.035, in: 0.008, depth: 0.036, height: 0.048, width: 0.042, tilt: -0.3, toPelvis: 0.04, toThigh: 0.035, foldOpen: 1.2 };
const THIGH_EGG = { at: 0.05, B: 0.05, toPelvis: 0.05 }, SHIN_EGG = { at: SHIN * 0.28, B: 0.034 }, HIP_R = 0.032, KNEE_R = 0.027;
// the foot's parts: { fwd: ahead of the ankle, side: outward (- inward), up: over the ground } in body heights
const HEEL = { fwd: -0.016, ax: [0.022, 0.022, 0.02] };   // its center (its bottom on the ground); half-axes along f, u, s
const BALL_OUT = { fwd: 0.072, side: 0.017, r: 0.011 };   // the fifth metatarsal's head (on the ground)
const FOREFOOT = { fwd: 0.07, side: -0.004, A1: 0.06, A2: 0.044, Bw: 0.0275, Bn: 0.0125 };   // its widest section; sole on the ground
const BALL_J = { fwd: 0.07, side: -0.012, up: 0.012 }, TOE_J = { fwd: 0.105, side: -0.006, up: 0.0125 };

// The figure's parts and a function posing them: pose(state), state = { body (feet), yaw, phase, gait (0 standing .. 1 walking), air,
// bend (the spine's: { f, s }, radians, optional) }.
function makeFigure(h, extra, form = {}) {
  const r = STICK * h;
  const body = {};   // the tag shared by the parts: drawn as one shape
  const v0 = () => ({ x: 0, y: 0, z: 0 });
  const part = (ra, rb = ra) => ({ a: { c: v0(), r: ra }, b: { c: v0(), r: rb }, fill: SKIN, body, casts: true, onGround: true, ...extra });
  // the limbs' EGGS (egg.js); each one's capsule (its joints' balls, inside the egg) only bounds it and casts its shadow
  const egg = (E, ra = r, rb = ra) => ({ ...part(ra, rb), egg: { at: E.at * h, B: E.B * h } });
  // a part drawing its own outline (`outline`, illusionRender.js): its capsule (inside it) bounds it and casts its shadow, boundR
  // covers the whole outline
  const own = (ra, rb, bound, outline) => ({ ...part(ra, rb), boundR: bound, outline });
  const grownBody = (q, g) => ({ C: q.C, axes: q.axes.map(([v, l]) => [v, l * g]) });
  const loops = (...ls) => ls.filter((l) => l.length).flatMap((l, i) => (i ? [{ ...l[0], move: true }, ...l.slice(1)] : l));
  // an ovoid's terms (set by pose) and its outline; `ball`: the joint it is wrapped with
  const ovoid = (O, ball) => ({ M: v0(), a: v0(), w: v0(), n: v0(), A1: O.A1 * h, A2: O.A2 * h, Bw: O.Bw * h, Bn: O.Bn * h, ball });
  const ovoidOut = (H) => (pr, g) => ovoidSides(H.M, H.a, H.w, H.n, H.A1 * g, H.A2 * g, H.Bw * g, H.Bn * g, pr, H.ball && { c: H.ball.c, r: H.ball.r * g });
  // the torso: chest and pelvis (filleted where they meet: the waist), the yoke; its capsule from the pelvis's middle to the chest's
  const chestOv = ovoid(CHEST_OV, null), abdomenOv = ovoid(ABDOMEN, null), pelvisOv = ovoid(PELVIS_OV, null), yoke = [];
  const CH = form.female ? CHEST.female : CHEST.male;   // the chest's parameters for this form
  const upper = { sides: [], mounds: [], above: [v0(), v0()], facing: [v0(), v0()], seen: null };   // per side: the bodies of each hull (set by pose)
  const latJ = [v0(), v0()], pecJ = [v0(), v0()], moundJ = [v0(), v0()];
  const torso = own(0.04 * h, 0.04 * h, 0.17 * h, (pr, g) => {
    const chest = ovoidOut(chestOv)(pr, g), abdomen = ovoidOut(abdomenOv)(pr, g), pelvis = ovoidOut(pelvisOv)(pr, g);
    const d = WAIST_FILLET * h * g * pr.projectPoint(torso.a.c).scale;
    const hull = (bodies) => hullOfEllipsoids(pr, bodies.map((b) => grownBody(b, g)));
    const sides = upper.sides.map(hull), mounds = upper.mounds.map(hull), px = h * g * pr.projectPoint(torso.a.c).scale, df = CH.fold * px, du = CH.slope * px;
    const yk = hull(yoke);
    if (g === 1) upper.seen = { pr, chest, abdomen, sides, mounds };   // (for the mounds' outline marks: body.outlineMarks)
    return loops(chest, abdomen, pelvis, yk, ...sides, ...mounds,
      filletSides(chest, abdomen, d), filletSides(abdomen, pelvis, d), filletSides(chest, pelvis, d),
      ...sides.flatMap((l) => [filletSides(l, chest, d), filletSides(l, abdomen, d)]),
      ...mounds.flatMap((b, i) => {
        // under the mound (below its middle on screen, along the spine) the fold (CH.fold), above it the slope into the collar
        // (CH.slope; longer ones walk up onto the shoulder and bulge there)
        const c = pr.projectPoint(moundJ[i]), u = pr.projectPoint(upper.above[i]);
        const ux = u.x - c.x, uy = u.y - c.y, above = (X) => (X.x - c.x) * ux + (X.y - c.y) * uy > 0, dX = (X) => (above(X) ? du : df), dS = (X) => (above(X) ? CH.join * px : df);
        return [filletSides(b, sides[i], dS), filletSides(b, chest, dX)];
      }));
  });
  // (the layers' test, illusionRender.js: `torso` marks it; `depthR`: a part's depth toward the eye from its axis, for the test)
  Object.assign(torso, { fill: TORSO_COLOR, torso: true, depthR: 0.045 * h });
  const headOv = ovoid(HEAD_OV, null);
  const head = own(0.038 * h, 0.038 * h, 0.08 * h, ovoidOut(headOv));
  const neck = egg(NECK_EGG, NECK_R * h);
  const arms = [0, 1].map(() => { const fore = egg(FOREARM_EGG); fore.b.r = WRIST_R * h; return [egg(UPPER_EGG), fore]; });
  // the thighs: each its egg, its buttock and their fillets (to each other and to the pelvis); its capsule bounds them all
  const glutes = [0, 1].map(() => ({ C: v0(), axes: [] })), folds = [0, 0];   // folds: the fold's opening, 0 (a crease) .. 1
  const thighOut = (i) => (pr, g) => {
    const o = legs[i][0], A = o.a.c, Bp = o.b.c, L = Math.hypot(Bp.x - A.x, Bp.y - A.y, Bp.z - A.z) || 1;
    const u = { x: (Bp.x - A.x) / L, y: (Bp.y - A.y) / L, z: (Bp.z - A.z) / L }, at = Math.min(THIGH_EGG.at * h, 0.9 * L);
    const thigh = eggSides({ x: A.x + u.x * at, y: A.y + u.y * at, z: A.z + u.z * at }, u, THIGH_EGG.B * h * g, at, L - at, o.a.r * g, o.b.r * g, pr);
    const glute = hullOfEllipsoids(pr, [grownBody(glutes[i], g)]), px = pr.projectPoint(A).scale * h * g;
    const pelvis = ovoidOut(pelvisOv)(pr, g);
    return loops(thigh, glute, filletSides(thigh, glute, GLUTE.toThigh * folds[i] * px), filletSides(pelvis, glute, GLUTE.toPelvis * px), filletSides(pelvis, thigh, THIGH_EGG.toPelvis * px));
  };
  const legs = [0, 1].map((i) => [own(HIP_R * h, KNEE_R * h, 0.12 * h, thighOut(i)), egg(SHIN_EGG, KNEE_R * h, r)]);
  for (const [thigh] of legs) Object.assign(thigh, { depthR: THIGH_EGG.B * h, hips: true });   // (hips: with the torso, one shape split by the legs' borders)
  const fore = [0, 1].map(() => ovoid(FOREFOOT, { c: null, r })), heels = [0, 1].map(() => ({ C: v0(), axes: [] })), outs = [0, 1].map(() => ({ C: v0(), axes: [] }));
  const ankleBall = (i) => ({ C: fore[i].ball.c, axes: [[{ x: 1, y: 0, z: 0 }, r], [{ x: 0, y: 1, z: 0 }, r], [{ x: 0, y: 0, z: 1 }, r]] });
  const feet = [0, 1].map((i) => ({ ...own(r, FOREFOOT.Bn * 0.9 * h, 0.075 * h, (pr, g) => loops(ovoidOut(fore[i])(pr, g),
    hullOfEllipsoids(pr, [ankleBall(i), heels[i], outs[i]].map((q) => grownBody(q, g))))), casts: false }));   // (no shadow: the shaders take 16 casters)
  const gluteJ = [v0(), v0()], heelJ = [v0(), v0()], ballJ = [v0(), v0()], ballOutJ = [v0(), v0()], toeJ = [v0(), v0()];
  // the mittens: one ovoid per hand (c, e1, e2 and boundR only bound it)
  const hands = [0, 1].map(() => ({ kind: 'disc', c: v0(), e1: v0(), e2: v0(), boundR: HAND_BN * h, fill: SKIN, body, ...extra,
    ovoid: { M: v0(), a: v0(), w: v0(), n: v0(), A1: HAND_A1 * h, A2: 0, Bw: HAND_BW * h, Bn: HAND_BN * h, ball: { c: v0(), r: WRIST_R * h } } }));
  const parts = [head, neck, torso, ...arms.flat(), ...legs.flat(), ...feet, ...hands];
  const knuckles = [{}, {}], tips = [{}, {}], thumbs = [{}, {}];   // (joints for the skeleton)
  const shoulderJ = [v0(), v0()], hipJ = [v0(), v0()];

  // Every point in the body's frame (forward f, up u, right s, in body heights).
  const pose = ({ body: B, yaw, phase: ph, gait: g, air, bend = { f: 0, s: 0 } }) => {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const at = (f, u, s) => ({ x: B.x + (f * cy - s * sy) * h, y: B.y + u * h, z: B.z + (f * sy + s * cy) * h });
    // legs: swung forward by th, the knee bent while the leg swings forward
    const legVec = (i) => {
      const s = i ? -1 : 1, th = s * 0.5 * g * Math.sin(ph) + air * (i ? 0.35 : -0.15);
      const flex = g * 0.9 * Math.max(0, s * Math.cos(ph)) + air * 0.7;
      const kf = THIGH * Math.sin(th), ku = -THIGH * Math.cos(th);
      return { kf, ku, sf: kf + SHIN * Math.sin(th - flex), su: ku - SHIN * Math.cos(th - flex) };
    };
    const L = [legVec(0), legVec(1)];
    const hipU = Math.max(-L[0].su, -L[1].su) + ANKLE;   // the lower ankle ANKLE over the ground: the body bobs with the stride
    const hipMid = at(0, hipU, 0);
    const F = { x: cy, y: 0, z: sy }, U = { x: 0, y: 1, z: 0 }, S = { x: -sy, y: 0, z: cy };   // forward, up, right
    const add = (p, v, k) => ({ x: p.x + v.x * k * h, y: p.y + v.y * k * h, z: p.z + v.z * k * h });
    // the SPINE: a circular arc from the hips' middle, its tangent turned by beta u toward D (u: 0 .. 1 along it); its frame at u
    // (up along it, forward, right) is the body's turned the same way
    const beta = Math.hypot(bend.f, bend.s), D = beta > 1e-9 ? { x: (F.x * bend.f + S.x * bend.s) / beta, y: 0, z: (F.z * bend.f + S.z * bend.s) / beta } : F;
    const K = { x: U.y * D.z - U.z * D.y, y: U.z * D.x - U.x * D.z, z: U.x * D.y - U.y * D.x };   // the turn's axis (U x D)
    const turn = (v, th) => {   // Rodrigues: v turned by th about K
      const c = Math.cos(th), sn = Math.sin(th), kv = K.x * v.x + K.y * v.y + K.z * v.z;
      const kx = { x: K.y * v.z - K.z * v.y, y: K.z * v.x - K.x * v.z, z: K.x * v.y - K.y * v.x };
      return { x: v.x * c + kx.x * sn + K.x * kv * (1 - c), y: v.y * c + kx.y * sn + K.y * kv * (1 - c), z: v.z * c + kx.z * sn + K.z * kv * (1 - c) };
    };
    const spineAt = (u) => {
      const th = beta * u, along = beta > 1e-9 ? Math.sin(th) / beta : u, side = beta > 1e-9 ? (1 - Math.cos(th)) / beta : 0;
      const P = add(add(hipMid, U, SPINE * along), D, SPINE * side);
      return { P, U: turn(U, th), F: turn(F, th), S: turn(S, th) };
    };
    const top = spineAt(1), base = add(top.P, top.F, 0.01), headC = add(add(base, top.U, NECK), top.F, 0.005);
    hipJ[0] = at(0, hipU, HIP_W); hipJ[1] = at(0, hipU, -HIP_W);
    const shoulderAt = (sg) => add(add(base, top.U, -SHOULDER_DROP), top.S, sg * SHOULDER_W);
    shoulderJ[0] = shoulderAt(1); shoulderJ[1] = shoulderAt(-1);
    // the torso: the chest along the spine, the pelvis upright on the hips, the yoke on the shoulders
    const ch = spineAt(CHEST_OV.at / SPINE), ab = spineAt(ABDOMEN.at / SPINE);
    Object.assign(abdomenOv.M, add(ab.P, ab.F, ABDOMEN.fwd)); Object.assign(abdomenOv.a, ab.U); Object.assign(abdomenOv.w, ab.S); Object.assign(abdomenOv.n, ab.F);
    Object.assign(chestOv.M, add(ch.P, ch.F, CHEST_OV.fwd)); Object.assign(chestOv.a, ch.U); Object.assign(chestOv.w, ch.S); Object.assign(chestOv.n, ch.F);
    Object.assign(pelvisOv.M, at(-PELVIS_OV.back, hipU + PELVIS_OV.up, 0)); Object.assign(pelvisOv.a, U); Object.assign(pelvisOv.w, S); Object.assign(pelvisOv.n, F);
    const ball = (C, rr) => ({ C, axes: [[top.F, rr * h], [top.U, rr * h], [top.S, rr * h]] });
    yoke.length = 0; yoke.push(ball(shoulderJ[0], STICK), ball(shoulderJ[1], STICK), ball(base, NECK_BASE_R));
    // the lats, pecs (and breasts) per side: positions in the spine's frame at their height
    const onSpine = (q, sg) => { const f = spineAt(q.at / SPINE); return { f, C: add(add(f.P, f.F, q.fwd), f.S, sg * q.side) }; };
    const ell = (C, fr, [a, b, c]) => ({ C, axes: [[fr.F, a * h], [fr.U, b * h], [fr.S, c * h]] });
    upper.sides = []; upper.mounds = []; const underE = [null, null];
    [1, -1].forEach((sg, i) => {
      const lat = onSpine(LAT, sg), pec = onSpine(CH.pec, sg);
      const pecE = ell(pec.C, pec.f, CH.pec.ax);
      upper.sides.push([ball(shoulderJ[i], LAT_SHOULDER_R), ell(lat.C, lat.f, [LAT.r, LAT.r, LAT.r]), ell(pec.C, pec.f, CH.pec.ax.map((x) => x * CH.inner))]);
      Object.assign(latJ[i], lat.C); Object.assign(pecJ[i], pec.C);
      // the mound: its frame turned out (about U) by `out` and its lower half down (about the turned S) by `sag`
      const MD = CH.mound, br = onSpine(MD, sg), an = onSpine(CH.collar, sg), fr = br.f;
      const co = Math.cos(MD.out), so = Math.sin(MD.out) * sg;
      const Fo = { x: fr.F.x * co + fr.S.x * so, y: fr.F.y * co + fr.S.y * so, z: fr.F.z * co + fr.S.z * so };
      const So = { x: fr.S.x * co - fr.F.x * so, y: fr.S.y * co - fr.F.y * so, z: fr.S.z * co - fr.F.z * so };
      const cs = Math.cos(MD.sag), ss = Math.sin(MD.sag);
      const Fd = { x: Fo.x * cs - fr.U.x * ss, y: Fo.y * cs - fr.U.y * ss, z: Fo.z * cs - fr.U.z * ss };   // (points a little down)
      const Ud = { x: fr.U.x * cs + Fo.x * ss, y: fr.U.y * cs + Fo.y * ss, z: fr.U.z * cs + Fo.z * ss };
      underE[i] = { C: br.C, axes: [[Fd, MD.ax[0] * h], [Ud, MD.ax[1] * h], [So, MD.ax[2] * h]] };
      upper.mounds.push([underE[i], ell(an.C, an.f, CH.collar.ax), pecE]);
      Object.assign(moundJ[i], br.C); Object.assign(upper.facing[i], Fo); Object.assign(upper.above[i], add(br.C, fr.U, 0.05 * h));   // (up the body from it)
    });
    torso.a.c = { ...pelvisOv.M }; torso.b.c = { ...chestOv.M };
    const waistJ = spineAt(0.32).P, chestJ = ch.P;
    neck.a.c = base; neck.b.c = headC;
    head.a.c = head.b.c = headC;
    Object.assign(headOv.M, add(add(headC, top.U, HEAD_OV.up), top.F, -HEAD_OV.back));
    Object.assign(headOv.a, top.U); Object.assign(headOv.w, top.S); Object.assign(headOv.n, top.F);
    legs.forEach(([thigh, shin], i) => {
      const v = L[i], s = i ? -1 : 1;
      thigh.a.c = hipJ[i];
      thigh.b.c = shin.a.c = at(v.kf, hipU + v.ku, s * KNEE_W);
      // the buttock: turned about the hips' axis (S) by half the thigh's swing forward (its angle from straight down, toward F)
      const dk = { x: thigh.b.c.x - thigh.a.c.x, y: thigh.b.c.y - thigh.a.c.y, z: thigh.b.c.z - thigh.a.c.z };
      const swing = Math.atan2(dk.x * F.x + dk.y * F.y + dk.z * F.z, -dk.y), al = swing / 2 + GLUTE.tilt, ca = Math.cos(al), sa = Math.sin(al);
      const rot = (v) => {   // Rodrigues about S (S x -U = F: a positive turn takes down toward forward)
        const kv = S.x * v.x + S.y * v.y + S.z * v.z, kx = { x: S.y * v.z - S.z * v.y, y: S.z * v.x - S.x * v.z, z: S.x * v.y - S.y * v.x };
        return { x: v.x * ca + kx.x * sa + S.x * kv * (1 - ca), y: v.y * ca + kx.y * sa + S.y * kv * (1 - ca), z: v.z * ca + kx.z * sa + S.z * kv * (1 - ca) };
      };
      const gF = rot(F), gU = rot(U);
      glutes[i].C = add(add(add(hipJ[i], gF, -GLUTE.back), gU, -GLUTE.down), S, -s * GLUTE.in);
      glutes[i].axes = [[gF, GLUTE.depth * h], [gU, GLUTE.height * h], [S, GLUTE.width * h]];
      Object.assign(gluteJ[i], glutes[i].C);
      const fo = Math.max(0, Math.min(1, swing / GLUTE.foldOpen));
      folds[i] = fo * fo * (3 - 2 * fo);   // (smoothstep: the fillet grows in from nothing)
      shin.b.c = feet[i].a.c = at(v.sf, hipU + v.su, s * ANKLE_W);
      // the foot: the outer column (heel, the fifth metatarsal's head) and the forefoot, on the ground when standing
      const O = fore[i], A = shin.b.c;
      const off = (fw, sd, up) => ({ x: A.x + (F.x * fw + S.x * s * sd) * h, y: A.y + (up - ANKLE) * h, z: A.z + (F.z * fw + S.z * s * sd) * h });
      O.ball.c = A;
      Object.assign(O.M, off(FOREFOOT.fwd, FOREFOOT.side, FOREFOOT.Bn)); Object.assign(O.a, F); Object.assign(O.w, S); Object.assign(O.n, U);
      heels[i].C = off(HEEL.fwd, 0, HEEL.ax[1]); heels[i].axes = [[F, HEEL.ax[0] * h], [U, HEEL.ax[1] * h], [S, HEEL.ax[2] * h]];
      outs[i].C = off(BALL_OUT.fwd, BALL_OUT.side, BALL_OUT.r); outs[i].axes = [[F, BALL_OUT.r * h], [U, BALL_OUT.r * h], [S, BALL_OUT.r * h]];
      Object.assign(heelJ[i], heels[i].C); Object.assign(ballOutJ[i], outs[i].C);
      Object.assign(ballJ[i], off(BALL_J.fwd, BALL_J.side, BALL_J.up)); Object.assign(toeJ[i], off(TOE_J.fwd, TOE_J.side, TOE_J.up));
      feet[i].b.c = O.M;
    });
    // arms: from the shoulders' ends, swung against the legs, elbows a little bent (raised in the air)
    arms.forEach(([upper, fore], i) => {
      const s = i ? -1 : 1;
      const th = -s * 0.45 * g * Math.sin(ph) + air * 0.9, out = 0.12 + air * 0.4;
      const elbow = th + 0.35 + 0.3 * g, Sh = shoulderJ[i];   // (hanging from the shoulder wherever the spine puts it)
      const E3 = add(add(add(Sh, F, UPPER * Math.sin(th) * Math.cos(out)), U, -UPPER * Math.cos(th) * Math.cos(out)), S, s * UPPER * Math.sin(out));
      upper.a.c = Sh;
      upper.b.c = fore.a.c = E3;
      fore.b.c = add(add(add(E3, F, FORE * Math.sin(elbow)), U, -FORE * Math.cos(elbow)), S, s * 0.015);
      // the mitten: along the forearm d, the palm's normal n toward the body (across d), its width w = d x n
      const W = fore.b.c, E = fore.a.c;
      const nrm = (v) => { const l = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; };
      const d = nrm({ x: W.x - E.x, y: W.y - E.y, z: W.z - E.z });
      let n = { x: s * sy, y: 0, z: -s * cy };   // toward the body's middle line (minus this side's outward direction)
      const nd = n.x * d.x + n.y * d.y + n.z * d.z;
      n = nrm({ x: n.x - nd * d.x, y: n.y - nd * d.y, z: n.z - nd * d.z });
      const w = { x: d.y * n.z - d.z * n.y, y: d.z * n.x - d.x * n.z, z: d.x * n.y - d.y * n.x };
      const m = hands[i], at3 = (o, k) => ({ x: o.x + d.x * k * h, y: o.y + d.y * k * h, z: o.z + d.z * k * h });
      const t = { x: s * w.x, y: s * w.y, z: s * w.z };   // toward the thumb (forward while the arm hangs)
      const off = (o, kt, kn) => ({ x: o.x + (t.x * kt + n.x * kn) * h, y: o.y + (t.y * kt + n.y * kn) * h, z: o.z + (t.z * kt + n.z * kn) * h });
      Object.assign(knuckles[i], at3(W, PALM)); Object.assign(tips[i], at3(W, HAND));
      Object.assign(thumbs[i], off(at3(W, THUMB_K.along), THUMB_K.side, THUMB_K.palm));
      // the ovoid: its middle at the thumb knuckle's level, pulled toward it; its axis from there to the fingertips
      const H = m.ovoid, M = off(at3(W, THUMB_K.along), THUMB_PULL, THUMB_PULL), T = tips[i];
      const ax = { x: T.x - M.x, y: T.y - M.y, z: T.z - M.z }, A2 = Math.hypot(ax.x, ax.y, ax.z);
      const a = nrm(ax), wa = w.x * a.x + w.y * a.y + w.z * a.z, wp = nrm({ x: w.x - wa * a.x, y: w.y - wa * a.y, z: w.z - wa * a.z });
      const np = { x: a.y * wp.z - a.z * wp.y, y: a.z * wp.x - a.x * wp.z, z: a.x * wp.y - a.y * wp.x };
      Object.assign(H.M, M); Object.assign(H.ball.c, W); Object.assign(H.a, a); Object.assign(H.w, wp); Object.assign(H.n, np); H.A2 = A2;
      Object.assign(m.c, M);
      m.e1.x = a.x * A2; m.e1.y = a.y * A2; m.e1.z = a.z * A2;
      m.e2.x = wp.x * H.Bw; m.e2.y = wp.y * H.Bw; m.e2.z = wp.z * H.Bw;
    });
    // the SKELETON (temporary, drawn red over everything: illusionRender.js drawOverlay): the joints and the bones joining them
    const J = { head: headC, neck: base, chest: chestJ, waist: waistJ, pelvis: hipMid };
    ['L', 'R'].forEach((k, i) => {
      J['shoulder' + k] = shoulderJ[i]; J['lat' + k] = latJ[i]; J['pec' + k] = pecJ[i];
      J['mound' + k] = moundJ[i]; J['elbow' + k] = arms[i][0].b.c; J['wrist' + k] = arms[i][1].b.c;
      J['knuckles' + k] = knuckles[i]; J['fingertip' + k] = tips[i]; J['thumbKnuckle' + k] = thumbs[i];
      J['hip' + k] = hipJ[i]; J['glute' + k] = gluteJ[i]; J['knee' + k] = legs[i][0].b.c; J['ankle' + k] = legs[i][1].b.c;
      J['heel' + k] = heelJ[i]; J['ball' + k] = ballJ[i]; J['ballOut' + k] = ballOutJ[i]; J['toe' + k] = toeJ[i];
    });
    body.joints = J;
    // the mounds' OUTLINE MARKS (CH.under.contour): per side, the lower half of the mound's outline on screen, wherever it lies:
    // over the rest of the body (the edge under a hanging breast, its crease on the skin hidden behind it) and on the body's own
    // silhouette (seen from the side). Drawn just inside the outline (the band's outer edge on it), so it never leaves the body.
    // Not drawn when the mound turns away from the eye (from behind, or the far one from the side), nor where the nearer mound
    // covers the farther one. Uses the torso's outline as last built for this projector (upper.seen).
    body.outlineMarks = !CH.under.contour ? null : (pr, eye) => {
      const S = upper.seen;
      if (!S || S.pr !== pr) return [];
      // (the mounds' samples from their fillets, blend.js: built already this frame; convex: a span table per loop)
      const runs = [], inset = LINE_PX / 2 + 0.25, M = S.mounds.map((L) => (L.length ? loopSamples(L) : null));
      const depth = moundJ.map((C) => pr.toCamera(C).z);
      S.mounds.forEach((L, i) => {
        const C = moundJ[i], F = upper.facing[i];
        if (!L.length || F.x * (eye.x - C.x) + F.y * (eye.y - C.y) + F.z * (eye.z - C.z) <= 0) return;
        // its LOWER part: where the surface at the outline faces down the body. That surface's normal is the normal of the plane
        // through the eye tangent to the mound there (camera space: the plane holding the rays through p and on along the outline),
        // so it needs no 3D point. (Taking the lower half on screen, along the body's up projected, flipped seen from straight
        // above, where the up projects to almost nothing: the line jumped to the far edge.)
        const Cc = pr.toCamera(C), Ac = pr.toCamera(upper.above[i]), Uc = { x: Ac.x - Cc.x, y: Ac.y - Cc.y, z: Ac.z - Cc.z };
        const P = pr.persp, ray = (x, y) => ({ x: (x - P.cx) / P.s, y: -(y - P.cy) / P.s, z: 1 });
        const lower = (p, n) => {
          const d0 = ray(p.x, p.y), d1 = ray(p.x - n.y, p.y + n.x), dn = ray(p.x + n.x, p.y + n.y);
          let N = { x: d0.y * d1.z - d0.z * d1.y, y: d0.z * d1.x - d0.x * d1.z, z: d0.x * d1.y - d0.y * d1.x };
          if (N.x * (dn.x - d0.x) + N.y * (dn.y - d0.y) + N.z * (dn.z - d0.z) < 0) N = { x: -N.x, y: -N.y, z: -N.z };   // (outward)
          return N.x * Uc.x + N.y * Uc.y + N.z * Uc.z < -LOWER * Math.hypot(N.x, N.y, N.z) * Math.hypot(Uc.x, Uc.y, Uc.z);
        };
        const j = 1 - i, front = M[j] && depth[j] < depth[i] ? M[j] : null;   // (the other mound, when nearer: it may cover this one)
        runs.push(...outlineRuns(L, (p, n) => {
          if (!lower(p, n)) return false;   // (its lower part only)
          return !front || !insideConvex(front, { x: p.x - n.x * inset, y: p.y - n.y * inset });
        }, M[i], inset));
      });
      return runs;
    };
    // the marks (marks.js): the collarbones, from the left shoulder through the notch to the right one
    const cl = [...CLAVICLE.slice(1).reverse().map((c) => [c, -1]), [CLAVICLE[0], 1], ...CLAVICLE.slice(1).map((c) => [c, 1])];
    const nrm3 = (v) => { const l = Math.hypot(v.x, v.y, v.z); return { x: v.x / l, y: v.y / l, z: v.z / l }; };
    body.marks = [{
      pts: cl.map(([c, sg]) => add(add(add(base, top.S, sg * c.side), top.U, c.up), top.F, c.fwd)),
      normals: cl.map(([c, sg]) => nrm3(add(add(top.F, top.U, 0.4 / h), top.S, (sg * c.out) / h))) }];
    // the chest's lower edges (UNDER_LINE): one plane, per side its cut through the mound's ellipsoid and the run from the armpit
    const U_ = CH.under;
    const dot = (p, q) => p.x * q.x + p.y * q.y + p.z * q.z, sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y, z: p.z - q.z });
    const cross = (p, q) => ({ x: p.y * q.z - p.z * q.y, y: p.z * q.x - p.x * q.z, z: p.x * q.y - p.y * q.x });
    const armpit = (i) => add(add(add(shoulderJ[i], top.U, ARMPIT.up), top.F, ARMPIT.fwd), top.S, (i === 0 ? 1 : -1) * ARMPIT.side);
    const bottom = (E) => { const [[d1, a1], [d2, a2]] = E.axes, [f, u] = U_.through;
      return { x: E.C.x + d1.x * a1 * f + d2.x * a2 * u, y: E.C.y + d1.y * a1 * f + d2.y * a2 * u, z: E.C.z + d1.z * a1 * f + d2.z * a2 * u }; };
    const A0 = armpit(0), N = nrm3(cross(ch.S, sub(bottom(underE[0]), A0)));   // (the plane: through A0, normal N; holds ch.S)
    const inChest = (x) => { const O = chestOv, p = sub(x, O.M), t = dot(p, O.a), L = t > 0 ? O.A2 : O.A1;
      return (t / L) ** 2 + (dot(p, O.w) / O.Bw) ** 2 + (dot(p, O.n) / O.Bn) ** 2 < 1; };
    underE.forEach((E, i) => {
      const sg = i === 0 ? 1 : -1, ax = E.axes, A = armpit(i);
      if (U_.contour) return;   // (the line is drawn on screen: body.outlineMarks, the mound's lower edge)
      // in the ellipsoid's unit-sphere coordinates y (x = C + sum d_k a_k y_k) the plane is w . y = c: its cut a circle (y0, rho)
      const w = ax.map(([d, a]) => dot(N, d) * a), c = dot(N, sub(A0, E.C)), ww = w[0] ** 2 + w[1] ** 2 + w[2] ** 2;
      if (c * c >= ww) return;
      const y0 = w.map((v) => (v * c) / ww), rho = Math.sqrt(1 - (c * c) / ww);
      const yA = ax.map(([d, a]) => dot(d, sub(A, E.C)) / a), toA = yA.map((v, k) => v - y0[k]), D = Math.hypot(...toA);
      if (D <= rho) return;   // (the armpit inside the cut: no run to it)
      const e1 = toA.map((v) => v / D), e2r = [w[1] * e1[2] - w[2] * e1[1], w[2] * e1[0] - w[0] * e1[2], w[0] * e1[1] - w[1] * e1[0]];
      const e2l = Math.hypot(...e2r), e2 = e2r.map((v) => v / e2l);
      const yAt = (ph, k = 1) => y0.map((v, q) => v + rho * k * (e1[q] * Math.cos(ph) + e2[q] * Math.sin(ph)));
      const xOf = (y) => ({ x: E.C.x + ax.reduce((s_, [d, a], q) => s_ + d.x * a * y[q], 0), y: E.C.y + ax.reduce((s_, [d, a], q) => s_ + d.y * a * y[q], 0), z: E.C.z + ax.reduce((s_, [d, a], q) => s_ + d.z * a * y[q], 0) });
      const nOf = (y) => nrm3({ x: ax.reduce((s_, [d, a], q) => s_ + (d.x * y[q]) / a, 0), y: ax.reduce((s_, [d, a], q) => s_ + (d.y * y[q]) / a, 0), z: ax.reduce((s_, [d, a], q) => s_ + (d.z * y[q]) / a, 0) });
      // the tangents from the armpit's point to the circle: at +-acos(rho / D) from e1; the one on the outer side
      const g = Math.acos(rho / D), outer = (ph) => sg * dot(xOf(yAt(ph)), ch.S);
      const phT = outer(g) > outer(-g) ? g : -g, dir = phT > 0 ? 1 : -1;   // (on round away from the armpit)
      const An = nrm3(add(add(top.F, top.S, (sg * ARMPIT.normal.out) / ARMPIT.normal.fwd / h), top.U, ARMPIT.normal.up / ARMPIT.normal.fwd / h));
      const T = xOf(yAt(phT, U_.sink)), Tn = nOf(yAt(phT)), pts = [A], normals = [An];
      for (let k = 1; k < ARMPIT.steps; k++) {
        const t = k / ARMPIT.steps, mix = (a, b) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
        pts.push(mix(A, T)); normals.push(nrm3(mix(An, Tn)));
      }
      for (let k = 0; k * 0.08 < 1.7 * Math.PI; k++) {
        const ph = phT + dir * k * 0.08, x = xOf(yAt(ph, U_.sink));
        if (k > 1 && inChest(x)) break;
        pts.push(x); normals.push(nOf(yAt(ph)));
      }
      body.marks.push({ pts, normals, front: { ...ch.F } });   // (seen only from the chest's front half)
    });
    body.marks.push(...groinLines(F, U, S, hipMid, pelvisOv));
  };
  // the GROIN LINES (GROIN) and the BUTTOCKS' LINES (GLUTE_LINE): per side a crease with the pelvis, then on past it, and the
  // LEG'S BORDER through both (HIP_BORDER). The bodies are cast as rays: the pelvis's two half ellipsoids, the thigh egg's two half
  // spheroids (egg.js: each half's A from its joint's tangency) and the buttock's ellipsoid. A groin crease point at distance s
  // from the middle is the height where the thigh's front surface (cast along F, from in front) goes behind the pelvis's; a
  // buttock's, where the buttock's back surface (cast along -F, from behind) goes behind the pelvis's.
  const groinLines = (F, U, S, hipMid, P) => {
    const W = (p, v, k) => ({ x: p.x + v.x * k, y: p.y + v.y * k, z: p.z + v.z * k });   // (world units)
    const dt = (p, q) => p.x * q.x + p.y * q.y + p.z * q.z;
    const nrm = (v) => { const l = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; };
    // a (half) ellipsoid { C, axes: [[d, a] x 3], half: the side of axes[0] kept (+1 / -1; 0: whole) }: the ray X + t D's far
    // hit (its outer surface facing back along the ray: what is seen from far along D)
    const hit = (X, E, D) => {
      const y0 = E.axes.map(([d, a]) => dt(d, { x: X.x - E.C.x, y: X.y - E.C.y, z: X.z - E.C.z }) / a), f = E.axes.map(([d, a]) => dt(d, D) / a);
      const qa = f[0] ** 2 + f[1] ** 2 + f[2] ** 2, qb = y0[0] * f[0] + y0[1] * f[1] + y0[2] * f[2], qc = y0[0] ** 2 + y0[1] ** 2 + y0[2] ** 2 - 1;
      const disc = qb * qb - qa * qc;
      if (disc < 0) return null;
      const t = (-qb + Math.sqrt(disc)) / qa, y = y0.map((v, k) => v + t * f[k]);
      if (y[0] * E.half < 0) return null;
      return { t, n: nrm(E.axes.reduce((s_, [d, a], k) => W(s_, d, y[k] / a), { x: 0, y: 0, z: 0 })) };
    };
    const outer = (X, bodies, D) => bodies.reduce((b, E) => { const r = hit(X, E, D); return r && (!b || r.t > b.t) ? r : b; }, null);
    const pelvis = [1, -1].map((half) => ({ C: P.M, axes: [[P.a, half > 0 ? P.A2 : P.A1], [P.w, P.Bw], [P.n, P.Bn]], half }));
    const back = { x: -F.x, y: -F.y, z: -F.z };
    const out = [], borders = [];
    legs.forEach(([thigh], i) => {
      const sg = i === 0 ? 1 : -1, A = thigh.a.c, Bk = thigh.b.c, L = Math.hypot(Bk.x - A.x, Bk.y - A.y, Bk.z - A.z) || 1;
      const u = { x: (Bk.x - A.x) / L, y: (Bk.y - A.y) / L, z: (Bk.z - A.z) / L }, at = Math.min(THIGH_EGG.at * h, 0.9 * L), B = THIGH_EGG.B * h;
      const M = W(A, u, at), e1 = nrm({ x: u.y * F.z - u.z * F.y, y: u.z * F.x - u.x * F.z, z: u.x * F.y - u.y * F.x });
      const e2 = { x: u.y * e1.z - u.z * e1.y, y: u.z * e1.x - u.x * e1.z, z: u.x * e1.y - u.y * e1.x };
      const legB = [];
      [[at, thigh.a.r, -1], [L - at, thigh.b.r, 1]].forEach(([d, r, half]) => {
        const q = (B * B - r * r) / (d * d);
        if (q > 0) legB.push({ C: M, axes: [[u, B * Math.sqrt((1 + q) / q)], [e1, B], [e2, B]], half });
      });
      const gluteB = [{ C: glutes[i].C, axes: glutes[i].axes, half: 0 }];
      const X = (s, up) => W(W(hipMid, S, sg * s * h), U, up * h);
      // one crease line: `cfg` (GROIN / GLUTE_LINE), `limb` (the bodies coming out of the pelvis), D (the ray's direction)
      const line = (cfg, limb, D) => {
        const gap = (s, up) => {   // the limb's outer surface beyond the pelvis's (> 0) or under it
          const a = outer(X(s, up), limb, D), b = outer(X(s, up), pelvis, D);
          return !a ? -1 : !b ? 1 : a.t - b.t;
        };
        const crease = (s) => {   // the highest crossing: down from the top in steps, then bisected
          let hi = 0.12;
          for (let lo = hi - 0.01; lo >= -0.12; hi = lo, lo -= 0.01) {
            if (gap(s, lo) > 0 && gap(s, hi) < 0) {
              for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (gap(s, m) > 0) lo = m; else hi = m; }
              return (lo + hi) / 2;
            }
          }
          return null;
        };
        const where = [];
        for (let k = 0; k <= cfg.steps; k++) {
          const s = cfg.from + ((cfg.to - cfg.from) * k) / cfg.steps, up = crease(s);
          if (up !== null) where.push([s, up]);
        }
        if (where.length < 2) return null;
        // on past the crease: along its end's direction (in the side / up plane), turned up by `lift`
        const [s1, u1] = where[where.length - 1], [s0, u0] = where[where.length - 2];
        const ang = Math.atan2(u1 - u0, s1 - s0) + cfg.lift;
        for (let k = 1; k <= 2; k++) where.push([s1 + (cfg.past * k * Math.cos(ang)) / 2, u1 + (cfg.past * k * Math.sin(ang)) / 2]);
        const pts = [], normals = [], ups = [];
        for (const [s, up] of where) {
          const X0 = X(s, up), a = outer(X0, limb, D), b = outer(X0, pelvis, D), top = a && (!b || a.t > b.t) ? a : b;
          if (!top) return null;
          // (at the crease both surfaces meet: their normals' middle, so the line faces the eye as both do)
          const n = a && b && Math.abs(a.t - b.t) < 1e-3 * h ? nrm(W(a.n, b.n, 1)) : top.n;
          pts.push(W(W(X0, D, top.t), n, -cfg.sink * h)); normals.push(n); ups.push(up);
        }
        return { pts, normals, ups };
      };
      const fr = line(GROIN, legB, F), bk = line(GLUTE_LINE, gluteB, back);
      for (const m of [fr, bk]) if (m) out.push({ pts: m.pts, normals: m.normals });
      if (!fr || !bk) return;
      // the border over the hip: round the vertical axis through the hip joint (angle th from the side: 0 out, PI / 2 forward),
      // from the groin line's outer end to the buttock's line's, its height eased between theirs; each point the outermost hit of
      // a ray from the axis outward
      const all = [...pelvis, ...legB, ...gluteB];
      const axis = (up) => X(HIP_W, up);
      const angOf = (p, up) => { const c = axis(up), q = { x: p.x - c.x, y: p.y - c.y, z: p.z - c.z }; return Math.atan2(dt(q, F), sg * dt(q, S)); };
      const nf = fr.pts.length - 1, nb = bk.pts.length - 1, Hf = fr.ups[nf], Hb = bk.ups[nb];
      const tf = angOf(fr.pts[nf], Hf); let tb = angOf(bk.pts[nb], Hb);
      if (tb > tf) tb -= 2 * Math.PI;   // (round the outside: the angle falls from the front through 0 to the back)
      const pts = [...fr.pts], normals = [...fr.normals];
      for (let k = 1; k < HIP_BORDER.steps; k++) {
        const v = k / HIP_BORDER.steps, e = v * v * (3 - 2 * v), th = tf + (tb - tf) * v, up = Hf + (Hb - Hf) * e;
        const D = W(W({ x: 0, y: 0, z: 0 }, S, sg * Math.cos(th)), F, Math.sin(th)), X0 = axis(up);
        const r = outer(X0, all, D);   // (from the axis outward: the outermost hit)
        if (!r) return;
        pts.push(W(X0, D, r.t)); normals.push(r.n);
      }
      for (let k = nb; k >= 0; k--) { pts.push(bk.pts[k]); normals.push(bk.normals[k]); }
      borders.push({ pts, normals });
    });
    body.legBorders = borders;
    return out;
  };
  return { parts, pose };
}

// The skeleton's bones, as pairs of joint names (figure body.joints).
export const BONES = [['neck', 'head'], ['neck', 'chest'], ['chest', 'waist'], ['waist', 'pelvis'],
  ...['L', 'R'].flatMap((k) => [['neck', 'shoulder' + k], ['shoulder' + k, 'lat' + k], ['shoulder' + k, 'pec' + k], ['pec' + k, 'mound' + k], ['shoulder' + k, 'elbow' + k], ['elbow' + k, 'wrist' + k], ['wrist' + k, 'knuckles' + k], ['knuckles' + k, 'fingertip' + k], ['wrist' + k, 'thumbKnuckle' + k],
    ['pelvis', 'hip' + k], ['hip' + k, 'glute' + k], ['hip' + k, 'knee' + k], ['knee' + k, 'ankle' + k], ['ankle' + k, 'heel' + k], ['ankle' + k, 'ball' + k], ['ankle' + k, 'ballOut' + k], ['ball' + k, 'toe' + k]])];

// height: the body's height in world units (player.height cubes); groundAt(x, z): the ground under the feet; start: where the
// figure stands until the walk mode moves it ({ x, z, yaw }).
export function buildFigure({ height, groundAt, start }) {
  if (!walk.body) {
    walk.body = { x: start.x, y: groundAt(start.x, start.z), z: start.z };
    walk.yaw = start.yaw;
  }
  const { parts, pose } = makeFigure(height);
  // every part is a mover (the renderer moves them all before building anything), but only the first part's move poses the
  // body, and only when the walk's state changed: then the others' are nothing; `idle` (unchanged since the last frame) lets the
  // renderer keep their outlines while the camera stays put, as a static figure's
  let last = null;
  const move = () => {
    const b = walk.body, air = walk.on && !walk.grounded ? 1 : 0;
    const same = !!last && last[0] === b.x && last[1] === b.y && last[2] === b.z && last[3] === walk.yaw && last[4] === walk.phase && last[5] === walk.gait && last[6] === air;
    for (const p of parts) p.idle = same;
    if (same) return;
    last = [b.x, b.y, b.z, walk.yaw, walk.phase, walk.gait, air];
    pose({ body: b, yaw: walk.yaw, phase: walk.phase, gait: walk.gait, air });
  };
  parts.forEach((p, i) => { p.move = i === 0 ? move : () => {}; });
  return parts;
}

// The same body standing at x, z facing yaw, as static objects. gait / phase: a stride to hold (default: standing); bend: the
// spine's ({ f, s }, radians; default straight); female: the female form (so far: the chest).
export function buildStaticFigure({ height, groundAt, x, z, yaw, gait = 0, phase = 0, bend, female = false }) {
  const { parts, pose } = makeFigure(height, undefined, { female });
  pose({ body: { x, y: groundAt(x, z), z }, yaw, phase, gait, air: 0, bend });
  return parts;
}
