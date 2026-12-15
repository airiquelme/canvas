// THE MODEL SCENE'S RIG (?scene=model): a skeleton as plain data, the start of a streamlined way to build figures. The RED
// skeleton keeps the relative distances, so everything put over it stays consistent; the BALLS (`r`), rings and solids (purple
// and blue) are the SKIN's: their outlines are the figure's final look (a ball's radius is the skin's, not the bone's). Every joint is
// one entry { name, parent, at: [side, up, fwd] } in body heights from the ground under the body's middle (side: to its left,
// up, fwd: toward its front), in a rest pose (standing, arms a little out). An entry with side > 0 is the LEFT one and is
// mirrored to a right one (names ending in L / R; its parent too, when the parent is mirrored). A bone joins each joint to its
// parent (except a LANDMARK: a ball carried by its parent's bone, no bone of its own). Proportions as in figure.js (a 1.75 m body): ankle 0.039, knee 0.285, hip joints 0.53 (about 0.1 apart), shoulder
// joints 0.818 (about 0.24 apart), the neck's base 0.83, the head's center 0.935.
// the knee pit's share of the knee's bend (the knee rings' hinge): 0.5 keeps it on the bent knee's middle, so the thigh's and
// the shin's rings pancake alike; more: the shin's ring flattens less and the thigh's more (0: the thigh's flat-free, 1: the shin's)
const KNEE_PIT_SHARE = 0.5;
// the CHEEK's share of the hip's flex (2026-12-09), and its leg opening's back, hinged on the groin crease (tune by eye)
const CHEEK_SHARE = 0.45;
// the LEG OPENING at full hip flex (2026-12-15): its front top just under the waist, where the thigh's top meets the belly (8 cm
// in front of the hip joint, 6 above on a 1.75 m body: the ring's top then reaches 10 above, under the waist's 11.4), its back near the
// SITTING BONE (the crease under the buttock is gone in deep flexion; 4 behind, 6.6 below: the ring sags to 10.5 below between it
// and the groin). [side, up, fwd] body heights; tune by eye
// (2026-12-16: front top raised 2 (3.5 cm) into the room the waist's lifted front gives (WAIST_LIFT): the thigh from the side
// spans about 16 cm across near the hip at 120, as standing; it was 11.7)
// (2026-12-16, the user: seen from above and to the side the thigh still looked thin: the ring's SHORT width faced the eye. Its
// front and back moved OUTWARD 0.007 (1.2 cm): side to side 14.5 -> 17.0 cm at 120, its short semi-axis 5.3 -> 5.9, the outer
// edge 18.6 cm from the midline. The groin end stays, so the ring's short width grows only by what moves off the front-back line)
// (2026-12-16, the user: in the view where the thigh looks thinnest it was 5.1 cm at 120 (the ring's plane lay 19 deg to the
// thigh): given by CENTER and semi-diameter b (a = at - groin), FOUND BY A SEARCH (scratchpad ringOpt.mjs) for the largest
// thinnest width (the ring projected square to the thigh's axis) with the ring under the waist's plane (0.5 cm), its lowest no
// lower than 12 cm under the hip joint, its outer edge 16 to 20 cm from the midline, its inner edge 0.4 off it, 15 cm or more
// across the thigh from the side, and the openings' planes never crossing (normal's side part < 0 at 30 / 60 / 90 / 120).
// Thinnest width 13.7 cm at 120 (14.3 - 15.2 between; standing 14.5); across from the side 17.0. Was front [0.059, 0.585, 0.046],
// back [0.057, 0.492, -0.023])
const OPENING_FULL = { at: [0.0549, 0.5385, 0.0134], b: [-0.0265, 0.0465, 0.0182] };
// how far the WAIST ring's front rises at full hip flex (body heights, 3.9 cm on a 1.75 m body), pivoting on its back (2026-12-16)
const WAIST_LIFT = 0.022;
// the CHEEKS' ANGLE seen from above (2026-12-09, the user: not aligned): each ellipsoid turned about the vertical so its back faces
// back and OUTWARD by this many degrees (they splay); its center placed so its inner extent is on the midline (the two touch at one
// point whatever the angle)
// (2026-12-14, the user: ANATOMICAL height, nothing else changed: fullest point at about the hip joint's height or just below
// (0.52), the gluteal fold at about 0.47 (the crotch's level); was center 0.543, up 0.042, fold 0.501. It now reaches past
// the leg opening's plane (NOTES))
// (2026-12-15, the user: a LOWER cheek, NOT attached to its leg opening: the blue lines (waist -> cheek, cheek -> leg opening)
// complete the buttock's profile; its side-to-side width kept (6.5 cm a side) so the two sit close and the lines have something
// to attach to from the side. Standing: semi-axes 6.5 / 5.1 / 2.6 cm (side, up, fwd), center 11 behind the hip joint and 6.2
// below (raised 1.2 cm from where the ring-attached version put it, to stay off the leg opening's plane), rearmost 14 behind;
// its inner edge on the midline (CHEEK_SIDE))
const CHEEK_YAW = 15, CHEEK_AXES = [0.037, 0.036, 0.016];
const CHEEK_SIDE = Math.hypot(Math.cos((CHEEK_YAW * Math.PI) / 180) * CHEEK_AXES[0], Math.sin((CHEEK_YAW * Math.PI) / 180) * CHEEK_AXES[2]);
// the CHEEK at full hip flex (2026-12-15): center 8.6 cm behind the hip joint and 2.7 below, tilted 33 deg with the flex (the
// gluteus maximus spans the fixed pelvis to the femur: it turns only partly), semi-axes 6.5 / 6.3 / 4.0 cm, its inner edge on
// the midline. The cheek moves from rest toward it by the leg opening's smoothstep (placeRig `full` on a joint). Body heights;
// tune by eye
// (2026-12-16, the user: the old cheek -> ring line (bent out) made the flexed bottom's curve; the line now continues the thigh's,
// so the cheek moved to give a similar bottom: SAME SIZE, its outline just reaching the thigh's back line continued (0.2 - 0.7 cm
// past it at 30 - 120, scratchpad cheekOpt.mjs), so the line runs straight on and rolls onto it; 0.5 cm clear of the opening's
// plane. An enlarged cheek (taller, deeper, bulging 2.5 past) was tried: too big, not anatomical. Was at [0.0364, 0.5145, -0.0489])
const CHEEK_FULL = { joint: 'hip', turn: 'flex', at: [0.0364, 0.4925, -0.0404], tiltRest: 12, tilt: 33, axes: [0.037, 0.0362, 0.0226] };
// (`rearRest` / `rear`: the back's rearmost point behind the hip joint standing (14 cm on a 1.75 m body) and at full flex (13.5);
// at 120 the cheek comes out 5.7 / 7.6 / 3.2 cm, center 8.4 behind / 1.1 below, top 5.6 above. Tune by eye)
// The body's BUILD (customization, placeRig's `build`): each key scales the named joints' ball radii, clamped to its range;
// 1 is the average. `thigh`: the hip's ball, which sets the thigh's top (its border ring, on the cone to the knee, and the back
// ring grown from it)
export const BUILD = { thigh: ['hip'] };
export const BUILD_RANGE = { thigh: [0.8, 1.2] };
// (the least gap, body heights, between a thigh's back ring and the body's midline: about 4.4 mm a side, so the inner curves
// (innerBend) stay apart; the thickest build (1.2) keeps its border ring 3.6 thousandths off it)
const MID_GAP = 0.0025;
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
  // the HIP: a PLACEHOLDER ball (2026-12-03, like the knee's: to place the thigh's border rings) of the thigh's top, about 16 cm
  // across (the upper thigh's girth, about 50 cm round); the two nearly touch at the middle (1 cm apart)
  // (2026-12-04: r 0.045 -> 0.0405, the AVERAGE thigh (the old one is possible but well above it: build.thigh about 1.11); BUILD
  // `thigh` scales it)
  // (2026-12-09: r 0.0405 -> 0.039 and THIGH_BEND -20 -> -10, the user: a more average build. Drawn (175 cm body), width x depth:
  // top 16.5 x 16.7 -> 16.1 x 16.1 cm, the widest 17.5 x 19.0 (a third down: the outward bend swelled it past the top) -> 16.3 x
  // 16.5, mid-thigh 16.7 x 18.4 (about 55 cm round) -> 15.1 x 15.5 (about 48); now widest at the top, tapering to the knee)
  // (2026-12-09: its FLEX, + raises the knee forward (hip flexion 120 with the knee bent, extension 20), about the side axis through
  // its center: the whole leg turns; the pelvis's LEG OPENING (RINGS) stays with the pelvis, so the thigh is the hull of that fixed
  // ring and the moved knee ring (no hip part between them yet))
  // (2026-12-09: its BALL removed (r 0.039), the user: unused since the thigh starts at the leg opening, and drawn between the
  // openings and the cheeks; BUILD `thigh` scales nothing now)
  { name: 'hip', parent: 'pelvis', at: [0.05, 0.53, 0], mirror: true, turns: [
    { name: 'flex', at: 'hip', dir: [-1, 0, 0], range: [-20, 120] }] },
  // the LOWER TORSO's CHEEKS (2026-12-09, debug only: a proposal to check by eye): each an ELLIPSOID (`axes`: semi-axes along
  // side, up, fwd, body heights) carried by the pelvis; the two touch at ONE point on the midline (inner extent at side 0), so
  // seen from behind they part above (the sacral triangle, the core showing) and below (the crotch, the thighs); kept above the
  // leg openings' planes (RINGS `legOpening`, 3 mm or more at every hip flex; 0.532 -> 0.54 up for that, 0.543 once turned by CHEEK_YAW), so the gluteal fold is the cheek's own lower outline over the thigh
  // (2026-12-09, the user: it FOLLOWS THE HIP'S FLEX by a share (CHEEK_SHARE, `share` as the knee pit's): carried by the hip, it
  // turns about the hip's axis by that fraction of the flex, its axes with it (placeRig's `frames`): standing it stands out behind
  // the thigh (the gluteal fold a crease); toward sitting it rolls down under the hip onto the thigh's back line. Its leg opening's
  // back follows by the same share (RINGS `legOpening` `follow`), so it stays above the opening's plane)
  { name: 'cheek', parent: 'hip', at: [CHEEK_SIDE, 0.508, -0.062], r: 0.045, axes: CHEEK_AXES, yaw: CHEEK_YAW, share: 0, full: CHEEK_FULL, landmark: true, mirror: true },
  // the lower torso's MIDLINE LANDMARKS (2026-12-09, the user: each side its own part, the body's midline plane the border between
  // them): small skin balls on the midline (no bone), TARGETS for each side's lines, so a side's lines end on the midline rather
  // than at a tangent point on the far side of the whole waist ring: the waist ring's front and back middles (inset by their
  // radius) and the CROTCH, where the groin X crosses seen from the front (the openings' inner tangents meet at 0.4875 up; the
  // front surface there is at fwd 0: the X crosses at the crotch itself, not at a raised pubis)
  // (2026-12-09, the user: POINTS, not tiny balls (`point`: a ball of radius 0, its image a point; lines run straight to it, a hull
  // has a corner there; nothing drawn for it): the tiny balls (r 0.002) drew purple circles and gave a line to them two sides
  // 3.5 mm apart, the pick between them jumping with the camera (the front midline))
  // (2026-12-13, the user: the midline, its knots (waistFront, pubis, crotch, cleft) and the groin lines to it REMOVED, to start
  // fresh; NOTES. Then waistBack and the cheeks' inner lines to it too)
  // THE LEG (2026-12-02, STYLIZED, debug lines only so far: the user, a detailed knee and two-headed calf were too complex). The
  // KNEE keeps its PLACEHOLDER ball (about 10 cm across) and BENDS: its FLEX (+ bends it, the shin swinging back; 5 degrees of
  // hyperextension) about the side-to-side axis through its center; everything under it (the calf, the ankle, the foot) turns with
  // it.
  // (2026-12-03: its placeholder BALL removed: the knee's outline is its two border rings joined by curved lines, SOLIDS `knee`)
  { name: 'knee', parent: 'hip', at: [0.04, 0.285, 0.006], mirror: true, turns: [
    { name: 'flex', at: 'knee', dir: [1, 0, 0], range: [-5, 160] }] },
  // the knee's border rings' GUIDES (no ball, bone or red dot; 2026-12-03): the knee ball's FRONT twice, each carried by its own
  // bone (the thigh's stays put, the shin's turns with the lower leg about the knee's center), and the KNEE PIT, the rings' shared
  // hinge at the back of the knee's ball, turning by KNEE_PIT_SHARE of the bend (`share`): at a half it stays on the BENT KNEE'S
  // MIDDLE (the bisector of thigh and shin), so the two rings are mirror images about it, each seen from its own bone the same:
  // its front fixed, its back sliding toward the other bone, pancaking alike (at 140 degrees each 82% deep). The wedge between them
  // opens by the whole bend. The skeleton bends at the knee's center; only the rings deform (RINGS `kneeAbove`, `kneeBelow`)
  { name: 'kneePit', parent: 'knee', at: [0.04, 0.285, -0.022], share: KNEE_PIT_SHARE, guide: true, landmark: true, mirror: true },
  { name: 'kneeFrontThigh', parent: 'hip', at: [0.04, 0.285, 0.034], guide: true, landmark: true, mirror: true },
  { name: 'kneeFrontShin', parent: 'knee', at: [0.04, 0.285, 0.034], guide: true, landmark: true, mirror: true },
  // the CALF: ONE ball at the back of the shin's upper third, a little toward the inside (the real calf bulges more and lower on the
  // inner side), about 9 cm across: smaller than the knee, so the leg narrows under the knee and swells again behind
  { name: 'calf', parent: 'knee', at: [0.036, 0.205, -0.014], r: 0.026, landmark: true, mirror: true },
  // the ANKLE: the talus, the foot's top bone, held in the fork of the shin's two bones; its center on the hinge's axis (the talus'
  // dome, about 2 cm radius in side view). Its BALL is the ankle's SKIN (2026-12-02; was the dome itself, r 0.0115, 4 cm across:
  // the back of the ankle sat about 2 cm behind its center, so the heel's back line leaned 40 degrees forward and the heel stuck
  // out as a ball): r 0.0171, about 6 cm across (the leg's width just above the malleoli), its top about 9.8 cm up (the instep
  // rises to about 7 cm halfway to the knuckles), the heel's back line leaning about 25 degrees. It stays clear of the LUMPS: the
  // outer malleolus still bulges 1.07 cm or more past it, the inner one more, over the flex's whole range (they are carried by the
  // shin, the ball turns in place). The ankle's full width is the two MALLEOLI beside it (below).
  { name: 'ankle', parent: 'knee', at: [0.04, 0.039, -0.006], r: 0.0171, mirror: true, turns: [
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
  // each toe's NAIL GUIDE (`guide`: an orientation point, not a joint: no ball, bone or red dot): 1 cm over its tip, rolled
  // OUTWARD about the vertical by the toe's own roll (degrees): the toes turn on their long axes, the outer ones the most (the
  // little toe's nail faces largely outward). Carried by the tip, so it follows the toe through every turn.
  ...[0, 5, 10, 20, 35].map((roll, i) => {
    const tip = [0.027, 0.0071, 0.103, 0.042, 0.005, 0.099, 0.053, 0.005, 0.093, 0.063, 0.005, 0.084, 0.072, 0.005, 0.074].slice(3 * i, 3 * i + 3);
    const a = (roll * Math.PI) / 180;
    return { name: 'nail' + (i + 1), parent: 'toe' + (i + 1), at: [tip[0] + 0.01 * Math.sin(a), tip[1] + 0.01 * Math.cos(a), tip[2]], guide: true, landmark: true, mirror: true };
  }),
];

// RINGS (debug, purple): where one part of the body ends and the next begins, on a stretch that stays put when the joints move.
// Each one is a circle across the bone from `joint` toward `toward`, `offset` body heights from the joint's center (negative: the
// other way), of radius `radius` (body heights: the limb's girth there). Or placed and sized from the joints: `above` [joints]: the
// offset just past those joints' balls along the bone (their farthest point along it, plus `gap`); `radius: 'cone'`: the radius
// of the cone tangent to the two joints' balls (`joint`'s and `toward`'s) there, so its image lies on their joining lines.
// The LEG / FOOT BORDER: across the shin, just above the malleoli (they and the ankle are the foot's side of it), on the cone of
// the knee's and ankle's balls (it lines up with the shin's blue lines); it stays with the shin as the foot turns.
export const RINGS = [
  // (REMOVED 2026-12-09: `thighBorder`, the placeholder ring across the thigh under the hip ball, and `thighBack`, its grown twin
  // moved back and outward (the `twin` ring kind below), the thigh's top until then: the thigh now starts at the LEG OPENING; see
  // git history for both)
  // (`towardR`: the knee's radius for the cone, its ball gone: the knee rings' width)
  { name: 'legBorder', joint: 'ankle', toward: 'knee', towardR: 0.028, above: ['malleolusIn', 'malleolusOut'], gap: 0.003, radius: 'cone', mirror: true },
  // the KNEE's two borders (2026-12-03), HINGED in the knee pit: a ring with `hinge` and `front` (joints or guides) is an ELLIPSE
  // in the plane through the hinge's `axis` (rest-pose side, up, fwd; mirrored) and the front point, from the hinge (its back) to
  // the front (its front), `width` body heights across (half). The thigh's (`kneeAbove`) and the shin's (`kneeBelow`) are one
  // circle at rest (the knee ball's middle); as the knee bends each front stays with its bone while both backs stay at the pit (on
  // the bent knee's middle: KNEE_PIT_SHARE): the two open at the front over the knee's ball by the whole bend, and each SQUISHES
  // alike (the calf and thigh pancaking), so they never cross
  { name: 'kneeAbove', hinge: 'kneePit', front: 'kneeFrontThigh', width: 0.028, axis: [1, 0, 0], mirror: true },
  { name: 'kneeBelow', hinge: 'kneePit', front: 'kneeFrontShin', width: 0.028, axis: [1, 0, 0], mirror: true },
  // the LOWER TORSO's color borders (2026-12-09, debug only: a proposal to check by eye), PLANAR ELLIPSES carried by `joint`
  // (`ellipse`: center `at` and two conjugate semi-diameters `a`, `b`, rest-pose side, up, fwd, body heights; mirrored): the
  // WAIST (level, about 26 x 19 cm) and per side the LEG OPENING, tipped up toward the outside (crotch 0.4825 up, 1.7 cm off the
  // midline; outer hip 0.5375) and toward the front (groin crease up front 0.555, under the cheek at the back 0.465). The core
  // would be the hull of the three, the cheeks over it.
  // The LEG OPENING IS ALSO THE THIGH'S TOP (2026-12-09, a proposal, rest pose only: no hip turns yet): the thigh hangs wholly on
  // the far side of its plane from the core and the cheek, so that plane orders them exactly. `thigh`: it carries what the knee's
  // CLEAR solve reads of the thigh's top ring (`back`: from its front point, along -b; `outward`; `base`, the squish's floor, its
  // whole radius: the solve never flattens it (the hip's color border must not move as the knee bends), so past contact the
  // contact line turns at once and the calf takes the whole squish)
  { name: 'waist', joint: 'pelvis', ellipse: { at: [0, 0.595, -0.002], a: [0.075, 0, 0], b: [0, 0, 0.055] }, follow: { joint: 'hip', turn: 'flex', lift: WAIST_LIFT } },
  // (`axis` (2026-12-09): the body's way through the ring, here the thigh's at rest (hip to knee), turned with it by `follow`:
  // the renderer's front arcs (borders, bands) use the skin's normal, square to it, not the ring's in-plane normal)
  // (`follow` (2026-12-09): turned by `share` of `joint`'s `turn` about the GROIN CREASE, the line from its front point (at + b)
  // to its crotch end (at - a), the way that lowers its back: the groin V and the crossed lines stay put (both ends on the hinge),
  // its back swings down with the cheek, so the cheek stays above its plane and the order cheek / thigh stays exact)
  { name: 'legOpening', joint: 'pelvis', ellipse: { at: [0.052, 0.51, -0.005], a: [0.0425, 0.0275, 0], b: [0, 0.045, 0.05], axis: [-0.01, -0.245, 0.006] }, thigh: true, mirror: true,
    follow: { joint: 'hip', turn: 'flex', share: CHEEK_SHARE, full: OPENING_FULL } },
];

// A side with `bend` (degrees) is drawn CURVED INWARD instead of straight (like the toes' webbing): on screen, its two ends
// moved round their circles by `bend` toward each other's side of the straight line's normal, so the tangents there lean inward
// and meet at a point X on the inner side; the curve is the rational quadratic Bezier end, X, end with weight `round` (an exact
// ellipse arc), tangent to both circles and inside the triangle. 0 degrees: the straight line. A NEGATIVE bend curves it OUTWARD
// (the ends turned away from each other: a swell; the knee to the calf).
const LUMP_BEND = 20, LUMP_ROUND = 0.7, CALF_BEND = 20, KNEE_CALF_BEND = -20, THIGH_BEND = -10;
// the thigh's BACK side (its lower one as the leg rises) curved OUTWARD MORE with the hip's flex (2026-12-15, the user: the thigh
// looked thin from the side as the hip flexed): its bend goes from THIGH_BEND standing to `bend` at the flex range's top, by
// smoothstep(flex / 120); `back` is the thigh's back direction (rest -fwd turned with the hip). The renderer blends it in by how
// much the side faces that direction, as `innerBend`. Tune by eye
const THIGH_BACK = { joint: 'hip', turn: 'flex', bend: -35 };

const HIP_BEND = -10, CORE_HULL = ['waist', 'legOpeningL', 'legOpeningR'];
// (the cheek to its leg opening, curved INWARD (2026-12-13, the user: so it meets the thigh's outline smoothly; tune by eye))
// (2026-12-14, the user: once the cheeks were lowered, curved the OTHER way: outward, -20)
const CHEEK_THIGH_BEND = -20, CROTCH_BEND = 20;
// SOLIDS (debug: their sides, blue): each the convex HULL of some joints' balls and rings.
// - without `sides`: every edge of its OUTLINE on screen (the hull of its parts' images: the image of a convex hull is the hull of
//   the images), wherever two parts are neighbors on it;
// - with `sides` ({ a, b, away: [from, to] or several such pairs, summed }, or { a, b, cross: true }: both INNER tangents of the
//   two circles on screen, the lines crossing between them, drawn while the circles don't overlap): per pair the OUTLINE JOINING the two balls' circles on screen, drawn whenever both
//   show and neither covers the other: of its two sides, the one facing more toward `away` (from joint `from` to `to`, kept with
//   the body; it changes over only seen straight along it). { a, b, both: true }: BOTH sides of the pair's outline, always.
export const SOLIDS = [
  // the SHIN (temporary): the knee's placeholder ball joined to the ankle's, both sides
  // THE LEG (stylized, debug lines): the knee to the calf, both sides (the swell under the back of the knee); the calf to the leg
  // border, both sides BENT inward (the taper into the Achilles: `both` with `bend`); the knee to the leg border, both sides (the
  // shin's straight front seen from the side)
  // (2026-12-03: from the knee's LOWER RING `kneeBelow`, not the knee's ball: each leg part ends on its own ring)
  { name: 'shin', balls: ['calf', 'ankle'], rings: ['kneeBelow', 'legBorder'], mirror: true, sides: [
    { a: 'calf', b: 'kneeBelow', both: true, bend: KNEE_CALF_BEND, round: LUMP_ROUND, proxy: true },   // (curved OUTWARD: the swell)
    { a: 'calf', b: 'legBorder', both: true, bend: CALF_BEND, round: LUMP_ROUND },
    { a: 'kneeBelow', b: 'legBorder', both: true }] },
  // the KNEE: its two border rings JOINED BY CURVED LINES (2026-12-09, the user: no in-between rings; was the outline swept by 16
  // in-between rings). `bend: 'flex'`: the knee cap's side (the one facing the knee's front) bends OUTWARD by half the knee's flex
  // times how much the eye looks along its hinge axis (illusionRender.js `flexBendOf`): seen from the side a 90 degree knee shows a
  // quarter circle, from the front or back a flat side; the pit's side stays straight. Straight, the rings coincide: nothing shows
  { name: 'knee', balls: [], rings: ['kneeAbove', 'kneeBelow'], mirror: true, sides: [{ a: 'kneeAbove', b: 'kneeBelow', both: true, bend: 'flex', round: LUMP_ROUND }] },
  // the THIGH (PLACEHOLDER, debug lines, 2026-12-03): its border under the hip (`thighBorder`) joined to the knee's UPPER RING
  // `kneeAbove`, both sides
  // (2026-12-03: from the thigh's BACK ring `thighBack`, both sides curved OUTWARD; the border ring stays, drawn, the hip's border)
  // (2026-12-06: thighBorder taken out: the thigh's lines start at thighBack only)
  { name: 'thigh', balls: [], rings: ['legOpening', 'kneeAbove'], mirror: true, sides: [
    // (`innerBend` -7: the side facing the other thigh curved LESS (2026-12-04): at -20, and down to -10, the two thighs' inner
    // lines crossed; -7 leaves them about 3 mm apart from the front and back (straight: the rings' 6.6 mm gap)
    { a: 'legOpening', b: 'kneeAbove', both: true, bend: THIGH_BEND, innerBend: -7, round: LUMP_ROUND, proxy: true }] },   // (2026-12-16: `back: THIGH_BACK` dropped: with the ring's full placement searched for thickness, the extra bulge made the thigh too thick; its curve is the same at every flex again)
  // the LOWER TORSO's CORE, FRONT (2026-12-09, debug lines): the hull of the waist and both leg openings, each pair's sides drawn
  // where they are EDGES OF THAT HULL on screen (`hull`), BENT OUTWARD (a bulge): from the front the two hip lines (waist to each
  // opening's outer side, `HIP_BEND`, as the thigh's outer line continues: both tangent to the opening's image, so they meet it
  // smoothly); from
  // the side the same waist - opening pair's front edge (the belly to the groin) and its back edge. The hull turns smoothly with
  // the view: no line snaps from one side to the other
  { name: 'core', balls: [], rings: ['waist', 'legOpeningL', 'legOpeningR'], sides: [
    { a: 'waist', b: 'legOpeningL', hull: CORE_HULL, bend: HIP_BEND, round: LUMP_ROUND },
    { a: 'waist', b: 'legOpeningR', hull: CORE_HULL, bend: HIP_BEND, round: LUMP_ROUND },
    // (the CROTCH (2026-12-13, the user: a curved line joining both thighs): the two leg openings' edge of the same hull (the side
    // away from the waist), curved INWARD (toward the waist: the arch between the thighs), tangent to both openings' outlines.
    // First picked by `outside: 'waist'`; 2026-12-14 a `hull` edge like the hips, so the torso's fill (SEGMENTS `solid`) follows it)
    { a: 'legOpeningL', b: 'legOpeningR', hull: CORE_HULL, bend: CROTCH_BEND, round: LUMP_ROUND }] },
  // the CHEEKS' LINES (2026-12-09, debug lines; the user: the cheek ellipsoids are TARGETS for blue lines, not 3D halves): per side
  // the cheek joined to the WAIST (its outer side: the back's line into the hip; its inner side: up the crack toward the waist's
  // back, the upper V) and to its LEG OPENING (the bottom toward the thigh: the gluteal fold, the lower V); both sides of each pair
  // (2026-12-09, the MIDLINE: the waist - cheek pair only its OUTER side (`outside`: away from the other cheek); the inner side
  // re-targeted to the waist's back middle (`toward`: the side facing the other cheek), so each cheek's inner line ends on the
  // midline: the upper V)
  // (then BOTH SIDES of each (the user): one side picked by where the other cheek lay on screen flickered as the pick swapped;
  // the fills will cover whichever side is hidden)
  // (2026-12-12, the user: the cheek's top as a curved arch to the waist, kept inside the lower torso: tried, removed for
  // speed and to start simple again: the straight inner lines to the waist's back middle; NOTES)
  { name: 'cheeks', balls: ['cheekL', 'cheekR'], rings: ['waist', 'legOpeningL', 'legOpeningR'], sides: [
    { a: 'waist', b: 'cheekL', both: true }, { a: 'waist', b: 'cheekR', both: true },
    { a: 'cheekL', b: 'legOpeningL', both: true, bend: CHEEK_THIGH_BEND, round: LUMP_ROUND, cont: 'kneeAboveL' }, { a: 'cheekR', b: 'legOpeningR', both: true, bend: CHEEK_THIGH_BEND, round: LUMP_ROUND, cont: 'kneeAboveR' }] },
  // (`cont` (2026-12-16): each line CONTINUES the thigh's line (b -> cont) where that meets the ring: illusionRender contLine)
  // the MALLEOLI on the ankle: each lump joined to the ankle's ball only (the leg's lumps on the talus' dome), both sides of
  // their outline
  // (each lump: one line up to the leg border ring's edge, one down to the heel's circle, together WRAPPING ROUND THE LUMP: of each
  // pair's two sides on screen, the one with the OTHER partner's center deepest inside it (`outside`: a ball or ring; the ring line
  // away from the heel, the heel line away from the ring), so the ring line leaves the lump's top and the heel line its bottom.
  // 2026-12-02: a fixed 3D `away` (ankle to lump, carried by the shin) put the heel line over the lump's top once the foot flexed
  // past about 40 degrees and the heel rose behind it; "away from the ankle" did the same. They replaced the two lines to the
  // ankle, 2026-12-01. BENT inward like the webbing: `bend`)
  { name: 'malleoli', balls: ['ankle', 'malleolusIn', 'malleolusOut'], mirror: true, sides: ['malleolusIn', 'malleolusOut'].flatMap((m) =>
    [['legBorder', 'heel'], ['heel', 'legBorder']].map(([b, other]) => ({ a: m, b, outside: other, bend: LUMP_BEND, round: LUMP_ROUND }))) },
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

// OUTLINES: the lines the figure will be RENDERED with. CLEARED (2026-12-01, the user: too many lines at once): no green dashed
// line for now. Earlier kinds (in git history: toe tip arcs { ball, from }, toe sides { along, until }, { path }, webs, edges, a
// union of every blue pair, an arch) are still read by the renderer.
// What is left: the WEBBING between neighboring toes, drawn BLUE (a construction line like the solids' sides).
// { along: [neck, knuckle], until: [neck, tip], draw: false }: the knuckle's two lines to the neck, each from the knuckle's circle to
// where it crosses the toe's line on the same side of the screen (the neck's pinch); not drawn, only located for the webbing.
// { between: [a, b], round }: the WEBBING between two neighboring toes: an ellipse arc joining the neck ends (the pinches) of
// the knuckle - neck lines of knuckles a and b that face each other (of each knuckle's two, the one whose pinch is nearer the
// other toe's neck), leaving each pinch along its line toward the knuckle and staying inside the triangle the two lines make
// (none when they make none). `round`: the arc's weight (0 the straight line, 1 a parabola reaching halfway to the apex)
const neckOf = (i) => (i === 1 ? 'ip' : 'pip') + i;
const WEB_ROUND = 0.7;
// { crossCurve: [a, b], toward, round }: a curve (blue) between two balls joined by CROSSED lines (`cross: true`): from one crossed
// line's end on a's circle, leaving along that line, to the OTHER crossed line's end on b's circle on the same side, arriving
// along it: the rational quadratic Bezier with its apex at the lines' crossing (weight `round`), tangent to both circles there and
// inside their triangle: it follows one line, then crosses over to the other. BOTH sides are drawn (two curves, back to back at the
// crossing). The pads.
export const OUTLINES = [{ crossCurve: ['padIn', 'padOut'], round: WEB_ROUND, mirror: true }, ...[1, 2, 3, 4, 5].flatMap((i) => [
  { along: [neckOf(i), 'mtp' + i], until: [neckOf(i), 'toe' + i], draw: false, mirror: true },
  ...(i < 5 ? [{ between: ['mtp' + i, 'mtp' + (i + 1)], round: WEB_ROUND, mirror: true }] : [])])];

// SKIN: the figure's fill (figure.js SKIN): the union of these HULLS of balls and rings on screen (each the hull of its parts'
// images), every one enclosed by blue lines: the triangles of balls joined pairwise by blue lines (heel - ankle - little pad, ankle -
// both pads; not heel - big pad: the arch), the forefoot (pads + knuckles), each joined pair (the shin up to the leg border ring,
// each lump with the ankle and the ring / the heel, each toe's knuckle - neck - tip), plus the WEBBING's regions (its curve closed through the two knuckles' centers).
// The foot only: nothing above the leg border.
export const SKIN_HULLS = [
  // (BETWEEN THE PADS no hull spans them (their outer tangent is no blue line): the pads' own circles, the region between their
  // two curves (`crossRegion`), and polygons through centers for the rear (ankle, pads) and the forefoot (pads, knuckles))
  ['heel', 'ankle', 'padOut'], ['ankle', 'padIn'], ['ankle', 'padOut'], ['padIn'], ['padOut'], ['padIn', 'mtp1'], ['padOut', 'mtp5'],
  // (each knuckle's own circle: a hull of the row had a back edge, mtp1 to mtp5 behind the knuckles, with no blue line)
  ['mtp1'], ['mtp2'], ['mtp3'], ['mtp4'], ['mtp5'],
  ['ankle', 'legBorder'], ['malleolusIn'], ['malleolusOut'],
  ...[1, 2, 3, 4, 5].flatMap((i) => [['mtp' + i, neckOf(i)], [neckOf(i), 'toe' + i]]),
].map((g) => ({ hull: g, mirror: true })).concat(
  // (polygons through the parts' centers, inside the blue lines: the rear's triangle, the forefoot between pads and knuckles)
  [['ankle', 'padIn', 'padOut'], ['padIn', 'mtp1', 'mtp2', 'mtp3', 'mtp4', 'mtp5', 'padOut']].map((g) => ({ poly: g, mirror: true })),
  // (the region between the pads' two curves: rig OUTLINES crossCurve)
  [{ crossRegion: ['padIn', 'padOut'], mirror: true }],
  // (a BENT side's region: its curve, closed through its far ball's center, `via`'s center and its near ball's center: the lumps'
  // curves to the ring and to the heel, closed through the ankle)
  ['malleolusIn', 'malleolusOut'].flatMap((m) => ['legBorder', 'heel'].map((b) => ({ bend: [m, b], via: 'ankle', mirror: true }))));

// SEGMENTS (2026-12-04, the user): the LEG's parts above the foot, each FILLED SEPARATELY (its own fill, depth, shading and fades:
// later each may take its own color, clothes and socks), split at the BORDER RINGS (they part mostly convex shapes, so drawn one
// over another by depth they never conflict). Pieces, all on screen, unioned (nonzero) like the foot's skin:
// - { hull: [parts] }: the hull of their images;
// - { between: [a, b] }: the region between the pair's two drawn sides (SOLIDS `both`, bent or straight, through the contact patch
//   where they wrap it), closed across each end, plus both parts' own images (the pair's hull when it has no two sides);
// - { patch: part }: the knee's CONTACT PATCH of that part (rig.js CLEAR, `clear.patch`), while there is one;
//   (a `patch` piece is the HULL of the part's knee ring (its `between` partner) and the patch: its sides are the part's straight
//   runs from the ring to the patch. It replaced the KNEE PIT quads (`pit`, removed 2026-12-06): filled by the thigh and the shin
//   alike, each needed the other part's runs, which a chart job builds apart, and their guesses drew wedges and gaps)
// `parts`: what its depth, its tone and its fades' size and offset are taken from (their centers); `ends`: its two border rings.
// `next`: its NEIGHBORS across its rings (segments, or 'foot'), for the draw order at the rings (illusionRender.js ringOrder).
// Each part is shaded as if the others did not exist (2026-12-06, the user: the smoothing across the rings was removed, to be
// designed again). `color`: SKIN unless set.
// DETAIL BY SIZE (2026-12-06, the user: as the foot's tiers): the shin's length on screen (knee to ankle, canvas px) sets the leg's
// detail d (smoothstep), per side, for its shin, knee and thigh alike:
// - d = 1 (from SEG_DETAIL.full): `pieces`, the full parts (bent sides, the contact patch's routes and cut);
// - 0 < d < 1: the same, the pairs' bends turned by bend x d (straight at 0), plus `grow`: hulls with a ball SLIDING from `from`'s
//   center to `to`'s, its size t = 1 - d times `to`'s (the shin's middle, between its rings and the calf, fills in);
// - d = 0 (under SEG_DETAIL.simple): `simple`, a few hulls, exactly the morph's end (straight pairs: each pair's outline with the
//   patch is the hull of the three), no sides built at all; the part not owning the patch still has its image cut out;
// - MINIMAL (between SEG_DETAIL.morph and .minimal, m from 0 to 1): the simple hulls while each `shrink` ball slides onto the axis
//   between its two rings' centers and shrinks to nothing, and the contact patch shrinks into its start at the knee pit (on both knee
//   rings); at m = 1 they are `minimal`: each part only the hull of its two border rings.
// Debug on: always the full detail.
export const SEG_DETAIL = { full: 120, simple: 40, morph: 30, minimal: 16 };
export const SEGMENTS = [
  { name: 'shin', parts: ['legBorder', 'kneeBelow', 'calf'], ends: ['legBorder', 'kneeBelow'], mirror: true,
    pieces: [{ hull: ['legBorder', 'kneeBelow'] }, { between: ['calf', 'kneeBelow'] }, { between: ['calf', 'legBorder'] }, { patch: 'calf' }],
    grow: [{ hull: ['kneeBelow', 'legBorder'], slide: { from: 'kneeBelow', to: 'calf' } }],
    simple: [{ hull: ['legBorder', 'kneeBelow', 'calf'] }, { hull: ['calf', 'kneeBelow', 'kneeContact'], opt: ['kneeContact'] }],
    shrink: { calf: ['legBorder', 'kneeBelow'] }, minimal: [{ hull: ['legBorder', 'kneeBelow'] }],
    next: ['foot', 'knee'] },
  { name: 'knee', parts: ['kneeBelow', 'kneeAbove'], ends: ['kneeBelow', 'kneeAbove'], mirror: true, pieces: [{ between: ['kneeAbove', 'kneeBelow'] }],
    next: ['shin', 'thigh'] },
  // (2026-12-09: its top border is the LEG OPENING (RINGS `legOpening`). Before: `thighBack`, the ring the knee's squish shapes (2026-12-06, the user); `thighBorder`, the placeholder ring
  // on the hip ball's cone, is no part of it any more)
  { name: 'thigh', parts: ['legOpening', 'kneeAbove'], ends: ['kneeAbove', 'legOpening'], mirror: true,
    pieces: [{ between: ['legOpening', 'kneeAbove'] }, { patch: 'legOpening' }],
    simple: [{ hull: ['legOpening', 'kneeAbove', 'kneeContact'], opt: ['kneeContact'] }], minimal: [{ hull: ['legOpening', 'kneeAbove'] }],
    next: ['knee'] },
  // the LOWER TORSO (2026-12-14, the user: filled, enclosed by its blue lines, its borders the waist ring and both leg openings):
  // `{ solid: name }`: the outline of that solid's `hull` sides (SOLIDS core: the hull of the waist and both openings on screen),
  // each hull edge its drawn line (the hips bent outward, the crotch inward), joined round the images between them. Not mirrored;
  // no detail tiers yet; nothing above the waist yet (the waist ring's image is filled, a cap)
  // (THE BUTTOCKS TOO (2026-12-14, the user): each cheek's ball, the hull with the waist (its two straight lines), and the region
  // between its two bent lines to its leg opening (`between`, as the leg's pairs))
  { name: 'torso', parts: ['waist', 'legOpeningL', 'legOpeningR'], ends: ['waist', 'legOpeningL', 'legOpeningR'],
    pieces: [{ solid: 'core' }, { hull: ['waist', 'cheekL'] }, { hull: ['waist', 'cheekR'] },
      { between: ['cheekL', 'legOpeningL'] }, { between: ['cheekR', 'legOpeningR'] }], next: [null, 'thighL', 'thighR'] },
];

// NAILS (texture: optical-illusion lines on the skin, not 3D objects; Debug lines green, rendered as texture lines). Per toe the
// VISIBLE nail only (the skin folds cover its root and sides: the proximal fold its base, the lateral folds its edges), from adult
// proportions (a 1.75 m body: 1 cm = 0.0057 body heights): the big toe's about 1.5 cm long and 1.5 cm wide, the 2nd 0.8 x 0.9,
// the 3rd 0.7 x 0.8, the 4th 0.6 x 0.7, the little toe's 0.45 x 0.5; each lies on its last bone only (the lesser toes': past
// the dip joint), its FREE EDGE about 0.4 cm behind the skin's end, partway down the front of the tip.
// - the FREE EDGE: on the tip ball, `tip` degrees forward of the top (35: the toe's end is about a radius ahead of the tip
//   ball's center), across the toe from -`width` to +`width` degrees (the visible width: half-angle asin(half width / radius));
//   drawn as a curve on screen (not a 3D curve) through the projected middle point: it ARCHES UP across the toe, nearly
//   straight seen from above, an arch seen from the front;
// - the two EDGES: straight lines with real 3D ends, from the nail's visible START (`length` body heights back along the toe
//   from the free edge, on the cone from the neck ball to the tip ball) to the free edge's ends;
// - the TOP: the TOE'S OWN up, toward its nail guide (RIG `nail1..5`, rolled outward per toe), square to the toe.
// The nail's base is not drawn (the nail is the foot's color). Each part is drawn where its band (its width counted) lies
// inside the toe's outline.
// The edges and the free edge are RENDERED as TEXTURE LINES (`line`): bands of real width (`width` body heights, so they shrink
// with distance like the skin they lie on), round-ended, in a darker skin tone (`color`), over the skin fill (not the Debug
// lines). They appear only close enough: a line whose full width on screen is below TEXTURE_SHOW_PX is not drawn, from there to
// TEXTURE_FULL_PX it GROWS from 0 to full width (illusionRender.js), so it fades in and out without popping.
export const NAIL = { tip: 35, line: { width: 0.0006, color: '#c08a6c' } };
// (length: body heights; width: the half-angle, degrees)
const NAIL_SIZE = [{ length: 0.0086, width: 37 }, { length: 0.0046, width: 31 }, { length: 0.004, width: 30 }, { length: 0.0034, width: 28 }, { length: 0.0026, width: 21 }];
export const NAILS = [1, 2, 3, 4, 5].map((i) => ({ toe: 'toe' + i, neck: neckOf(i), guide: 'nail' + i, ...NAIL_SIZE[i - 1], mirror: true }));

// SHADING (2026-12-02; replaces cel shading, which needed an exact shade line per shape: costly and fragile for outlines that are
// optical illusions). Per object (the rig), no shade line:
// - the WHOLE COLOR follows how lit the object looks from the eye: level = (1 + V . L) / 2 (V toward the eye from the object, L
//   toward the sun: the lit share of the visible side of a ball), the fill mixed from the shade tone (0) to the lit tone (1);
// - a DARK FADE inside the outline on the side away from the light: as thick as `dark` (1 - V . L) / 2 body heights (none with the
//   sun behind the eye, the most with it behind the object), shifted toward the light on screen by that much times sin(angle
//   between V and L) (so it sits on the far side; all round when the sun is straight behind);
// - a LIGHT FADE inside the outline on the side toward the light: `light` sin(angle) body heights thick (none with the sun behind
//   the eye or behind the object, the most from the side);
// real sizes: they shrink with distance like the object.
export const SHADING = { dark: 0.02, light: 0.012 };

// SKIN DETAIL BY SIZE ON SCREEN (2026-12-02, the user: the full foot is for close ups only; most feet are seen far or tiny). The
// foot's length on screen (canvas px) sets its DETAIL d (smoothstep): 1 from SKIN_DETAIL.full up, 0 under SKIN_DETAIL.simple.
// - d = 1: the full skin (SKIN_HULLS, webs, pads' and lumps' curves, nails);
// - 0 < d < 1: the full skin MORPHING into the simple one, nothing popping (as the nails' lines grow by width, not by fading):
//   with t = 1 - d, the lumps' bends turn by `bend` x d (straight at 0), and SKIN_GROW's pieces grow from inside the full skin
//   (t = 0: a circle or a segment already in it) to the simple shape's (t = 1): each toe's knuckle with a ball sliding out to its
//   tip (radius t x the tip's: the neck's dip fills), the gap between neighboring toes as the quad from the knuckles' centers to
//   those two balls (the webbing grows up the toes to their tips), the pads as the big pad with a ball sliding to the small one
//   (the waist between them fills);
// - d = 0: the SIMPLE skin, SKIN_LOD's few hulls plus the lumps' straight regions: the morph's end up to the forefoot hull's convex
//   chain over the toe tips (sub-pixel there); about 12 loops per foot instead of 36 and no webs, pads' curves or nails.
// Debug on: always the full skin.
export const SKIN_DETAIL = { full: 160, simple: 64, length: 0.143 };   // (canvas px of foot length; length: the foot's, body heights)
export const SKIN_LOD = [['heel', 'ankle', 'padOut'], ['ankle', 'padIn', 'padOut'],
  ['padIn', 'padOut', 'mtp1', 'mtp2', 'mtp3', 'mtp4', 'mtp5', ...[1, 2, 3, 4, 5].flatMap((i) => [neckOf(i), 'toe' + i])],
  ['ankle', 'legBorder'], ['malleolusIn'], ['malleolusOut']];
// MINIMAL (2026-12-02, the user: tiny feet still computed the lumps and the footprint's curves, barely a pixel wide; frame rate
// before definition, so it starts EARLY): under SKIN_MINIMAL.minimal canvas px of foot length the foot is only TWO hulls: the
// ankle with the leg border ring (as before) and a TRIANGLE of the ankle's ball, the heel's and the FORE: one ellipsoid standing
// for the whole forefoot (pads, knuckles, necks, tips), its rounded front the toes' arch (placeRig `minimal.fore`: per side, the
// box of those balls in the forefoot's own frame (forward: pads to tips, across: big toe's knuckle to the little one's), the
// ellipsoid in it, its bottom on the ground). Between SKIN_MINIMAL.morph and .minimal the simple skin MORPHS into it (m from 0 to
// 1, smoothstep): every simple ball slides to its target (`to`; the forefoot's to the fore) and turns into it (center and
// semi-axes blended), so the lumps sink into the ankle and the forefoot hull shrinks to the fore; at m = 1 the simple hulls are
// exactly the minimal ones (nothing pops).
export const SKIN_MINIMAL = { morph: 60, minimal: 36,
  fore: ['padIn', 'padOut', 'mtp1', 'mtp2', 'mtp3', 'mtp4', 'mtp5', ...[1, 2, 3, 4, 5].flatMap((i) => [neckOf(i), 'toe' + i])],
  to: { malleolusIn: 'ankle', malleolusOut: 'ankle' }, hulls: [['heel', 'ankle', 'fore'], ['ankle', 'legBorder']], balls: ['ankle', 'heel'] };
// SKIN_GROW: hulls of PARTS: a ball's name, { point: ball } (its center only), or { from, to, zero } (a ball sliding from `from`'s
// center (t = 0) to `to`'s (t = 1), its radius from `from`'s to `to`'s, or from 0 with `zero`)
export const SKIN_GROW = [['padIn', ...['padOut', 'mtp1', 'mtp2', 'mtp3', 'mtp4', 'mtp5', ...[1, 2, 3, 4, 5].flatMap((i) => [neckOf(i), 'toe' + i])]
  .map((n) => ({ from: 'padIn', to: n, zero: true }))]];

// PRECOMPUTED AT LOAD (`precomputeRig`, the loading screen; 2026-12-02): the members of the simple skin's hulls (SKIN_LOD) and of
// the morphing hull (SKIN_GROW) that lie inside the 3D hull of the group's other members at EVERY pose: a part inside the hull of
// the others in 3D projects inside the hull of their images from any eye in front of them (projection keeps convexity), so it never
// reaches the outline and is left out of the group (PRUNED: per group, 'lod' / 'grow' + its index, the set of member names).
// Poses: a grid over every turn's range (each at most PRUNE_STEP degrees apart; more than PRUNE_POSES combinations are sampled at
// random, corners included); inside by PRUNE_MARGIN body heights over PRUNE_DIRS directions (both sides of the body; 2000 directions
// are at most about 0.08 rad apart, so a support between them is off by at most about extent x 0.08^2 / 2, 0.0002 for the foot's
// 0.06: inside the margin; same result as 6000, 0.4 s at load). A SKIN_GROW
// group is pruned only when every part slides from one `from` that is itself a member (`zero`): the morph is then the t = 1 hull
// shrunk toward that center (homothety), with `from` kept whole, so what is inside at t = 1 is inside at every t. Found: the simple
// forefoot hull's middle knuckles (mtp2-4) and all five necks, 17 -> 9 members (the forefoot turns rigidly with the ankle): 11%
// off a small foot's build. (Also per rig: `lodBalls`, the balls the simple skin uses: only those are projected on a simple foot, 7%.) Without the precompute nothing is left out (the same picture).
const PRUNED = new Map(), PRUNE_STEP = 10, PRUNE_POSES = 200, PRUNE_DIRS = 2000, PRUNE_MARGIN = 0.0005;
let prunedDone = false;
export function precomputeRig() {
  if (prunedDone) return PRUNED;
  prunedDone = true;
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  // the poses
  // (only the turns that move some of a group's members and not all: a turn carrying them all (the knee's, for the forefoot) moves
  // the group rigidly and changes nothing inside it)
  const kidsOf = {};
  for (const j of RIG) if (j.parent) (kidsOf[j.parent] = kidsOf[j.parent] || []).push(j.name);
  const under = (n) => (kidsOf[n] || []).flatMap((k) => [k, ...under(k)]);
  const memberNames = [...SKIN_LOD, ...SKIN_GROW.map((g) => g.map((n) => (typeof n === 'string' ? n : n.to)))].filter((g) => g.length >= 3);   // (the groups pruned)
  const turns = [];
  for (const j of RIG) for (const T of j.turns || []) {
    const B = new Set(under(j.name));
    if (memberNames.some((g) => { const k = g.filter((n) => B.has(n)).length; return k > 0 && k < g.length; })) turns.push({ joint: j.name, name: T.name, range: T.range });
  }
  const axes = turns.map((T) => { const n = Math.max(1, Math.ceil((T.range[1] - T.range[0]) / PRUNE_STEP)); return Array.from({ length: n + 1 }, (_, i) => T.range[0] + ((T.range[1] - T.range[0]) * i) / n); });
  const count = axes.reduce((a, v) => a * v.length, 1);
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const combos = [];
  if (count <= PRUNE_POSES) {
    const rec = (i, cur) => { if (i === axes.length) { combos.push(cur.slice()); return; } for (const v of axes[i]) { cur.push(v); rec(i + 1, cur); cur.pop(); } };
    rec(0, []);
  } else {
    for (let c = 0; c < 1 << Math.min(turns.length, 10); c++) combos.push(turns.map((T, i) => T.range[(c >> i) & 1]));
    while (combos.length < PRUNE_POSES) combos.push(turns.map((T) => T.range[0] + rnd() * (T.range[1] - T.range[0])));
  }
  const dirs = [];
  for (let k = 0; k < PRUNE_DIRS; k++) { const y = 1 - (2 * (k + 0.5)) / PRUNE_DIRS, r = Math.sqrt(1 - y * y), a = k * Math.PI * (3 - Math.sqrt(5)); dirs.push([r * Math.cos(a), y, r * Math.sin(a)]); }
  // the groups (base names), each with its candidates (balls, not rings) still inside at every pose so far
  const groups = [];
  SKIN_LOD.forEach((g, gi) => { if (g.length >= 3 && g.every((n) => typeof n === 'string')) groups.push({ key: 'lod' + gi, names: g }); });
  SKIN_GROW.forEach((g, gi) => {
    const from = g.find((n) => typeof n === 'string'), slides = g.filter((n) => typeof n !== 'string');
    if (!from || g.filter((n) => typeof n === 'string').length !== 1 || !slides.every((n) => n.from === from && n.zero)) return;
    const names = [from, ...slides.map((n) => n.to)];
    if (names.length >= 3) groups.push({ key: 'grow' + gi, names });
  });
  for (const G of groups) G.inside = new Set(G.names);
  for (const vals of combos) {
    const pose = {};
    turns.forEach((T, i) => { (pose[T.joint] = pose[T.joint] || {})[T.name] = vals[i]; });
    const r = placeRig({ height: 1, pose });
    const parts = {};
    for (const b of r.balls) parts[b.name] = b;
    for (const g of r.rings || []) parts[g.name] = g;
    const sup = (q, n) => {
      const c = q.center, d = c.x * n[0] + c.y * n[1] + c.z * n[2];
      if (q.u) return d + q.radius * Math.hypot(q.u.x * n[0] + q.u.y * n[1] + q.u.z * n[2], q.v.x * n[0] + q.v.y * n[1] + q.v.z * n[2]);
      return d + q.radius;
    };
    for (const G of groups) for (const k of ['L', 'R']) {
      const Q = G.names.map((n) => parts[n + k]);
      if (Q.some((q) => !q)) { G.inside.clear(); continue; }
      G.names.forEach((n, i) => {
        if (!G.inside.has(n) || Q[i].u) { G.inside.delete(n); return; }
        for (const d of dirs) {
          const hi = sup(Q[i], d);
          let mx = -Infinity;
          for (let j = 0; j < Q.length; j++) if (j !== i) { const h = sup(Q[j], d); if (h > mx) mx = h; }
          if (hi > mx - PRUNE_MARGIN) { G.inside.delete(n); return; }
        }
      });
    }
  }
  // (one at a time: two members each inside the hull of the other and the rest may not both go; drop greedily and recheck is not
  // needed when every dropped one is inside the hull of the KEPT ones: checked against the kept members only, at every pose)
  for (const G of groups) if (G.inside.size) PRUNED.set(G.key, keptInside(G, combos, turns, dirs));
  PRUNED.ms = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
  return PRUNED;
}
// The members of G.inside that are inside the hull of the members NOT pruned, at every pose (each pruned member is tested against the
// kept ones only, so dropping all of them together is safe)
function keptInside(G, combos, turns, dirs) {
  const kept = G.names.filter((n) => !G.inside.has(n)), out = new Set(G.inside);
  for (const vals of combos) {
    const pose = {};
    turns.forEach((T, i) => { (pose[T.joint] = pose[T.joint] || {})[T.name] = vals[i]; });
    const r = placeRig({ height: 1, pose });
    const parts = {};
    for (const b of r.balls) parts[b.name] = b;
    for (const g of r.rings || []) parts[g.name] = g;
    const sup = (q, n) => {
      const c = q.center, d = c.x * n[0] + c.y * n[1] + c.z * n[2];
      return q.u ? d + q.radius * Math.hypot(q.u.x * n[0] + q.u.y * n[1] + q.u.z * n[2], q.v.x * n[0] + q.v.y * n[1] + q.v.z * n[2]) : d + q.radius;
    };
    for (const k of ['L', 'R']) for (const n of [...out]) {
      const q = parts[n + k], K = kept.map((m) => parts[m + k]);
      for (const d of dirs) {
        let mx = -Infinity;
        for (const p of K) { const h = sup(p, d); if (h > mx) mx = h; }
        if (sup(q, d) > mx - PRUNE_MARGIN) { out.delete(n); break; }
      }
    }
  }
  return out;
}

// CLEAR (2026-12-03): the calf and the thigh kept off each other as the knee bends, SHARING the squish, an illusion (nothing 3D
// is cut). SOLVED ONCE IN THE KNEE'S BEND PLANE (the user: the parts that first touch bend in one plane; what is seen exactly from
// the side, projected along the knee's axis). There both straight back lines start at the knee pit H (the knee rings' shared
// hinge): the thigh's to its back ring's back end Bb, the shin's tangent to the calf ball (its back side). The CONTACT LINE M is
// their BISECTOR from H: each part gets half the room, neither has priority.
// - ONE SHARED PROXY P on M (the user: both parts' last straight point, so they touch): the contact runs H -> P, both parts flat
//   on it (in 3D a flat CONTACT PATCH, ring `patch`, both parts' outlines wrap it, so their lines agree from any view); from P each
//   part's usual bent curve runs on to its part (the calf from the tangent from P, the thigh to Bb), both ends turned by its bend.
//   Each part's contact would end where its straight line from P makes its bend's angle with M (there the turned start runs along
//   M: no jump when contact begins; farther out it leans away from M, never across it);
//   the shared P is the farther of the two, up to the calf's foot on M (past it nothing presses);
// - a part reaching past M FLATTENS onto it, spreading to the sides: the calf (its center d from M, under r) squashed along M's
//   normal to s = (d + r) / 2 (far side kept: its near side on M), down to `min` x r, wider along the knee's axis r (r / s)^0.75 and
//   along M r (r / s)^0.25; the thigh's back ring (its back end past M) shortened front to back to a (its front point kept: its
//   back end on M), wider to the sides R (R / a)^0.5, down to the border ring inside it (`base`: no gap left between their backs);
// - past the thigh's floor the contact line turns about H toward the shin, through the floored back end, and the calf takes the
//   rest: after its own share (against the bisector) its center is PUSHED toward the shin until it clears the turned line (the
//   user: the shin's whole shape flattens).
// Stored: `clear` { toward: the 3D direction to the other part, patch: the contact patch ring's name (none before contact) } on the
// calf ball and the thigh's back ring.
const CLEAR = [{ ball: 'calf', thigh: 'legOpening', patch: 'kneeContact', above: 'kneeAbove', below: 'kneeBelow', end: 'knee', min: 0.25, calfBend: KNEE_CALF_BEND, thighBend: THIGH_BEND, round: LUMP_ROUND }];
function clearOf(b, TB, T1, B1, K, C, out, name) {
  const ua = T1.hinge.axis, ul = Math.hypot(ua.x, ua.y, ua.z), u = { x: ua.x / ul, y: ua.y / ul, z: ua.z / ul };
  const sub = (P, Q) => ({ x: P.x - Q.x, y: P.y - Q.y, z: P.z - Q.z }), dot = (P, Q) => P.x * Q.x + P.y * Q.y + P.z * Q.z;
  const t0 = sub(TB.center, K), tu = dot(t0, u);
  let e1 = { x: t0.x - u.x * tu, y: t0.y - u.y * tu, z: t0.z - u.z * tu };
  const l1 = Math.hypot(e1.x, e1.y, e1.z);
  if (!(l1 > 0)) return;
  e1 = { x: e1.x / l1, y: e1.y / l1, z: e1.z / l1 };
  const e2 = { x: u.y * e1.z - u.z * e1.y, y: u.z * e1.x - u.x * e1.z, z: u.x * e1.y - u.y * e1.x };
  const to2 = (P) => { const w = sub(P, K); return { x: dot(w, e1), y: dot(w, e2) }; }, of2 = (v) => ({ x: e1.x * v.x + e2.x * v.y, y: e1.y * v.x + e2.y * v.y, z: e1.z * v.x + e2.z * v.y });
  const norm = (v) => { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; }, cross = (p, q) => p.x * q.y - p.y * q.x;
  const H = to2(T1.hinge.H), Ft = to2(T1.hinge.F), Fs = to2(B1.hinge.F), R = TB.clearR ?? TB.radius;   // (clearR: the leg opening's front - back half-length)
  const front3 = { x: TB.center.x - TB.back.x * R, y: TB.center.y - TB.back.y * R, z: TB.center.z - TB.back.z * R };
  const BbOf = (a) => to2({ x: front3.x + TB.back.x * 2 * a, y: front3.y + TB.back.y * 2 * a, z: front3.z + TB.back.z * 2 * a });
  const Bb = BbOf(R), Cp = to2(b.center), r = b.radius, scale = Math.hypot(Bb.x - H.x, Bb.y - H.y);
  // (the thigh's straight back line and its outward normal (away from its front); the calf's tangent from H on its back)
  const dt = norm({ x: Bb.x - H.x, y: Bb.y - H.y });
  let nt = { x: -dt.y, y: dt.x };
  if (nt.x * (Ft.x - H.x) + nt.y * (Ft.y - H.y) > 0) nt = { x: -nt.x, y: -nt.y };
  const tangent = (P, c, rr, away) => {   // (from P to the circle (c, rr): the tangent whose outward normal has away . n < 0)
    const Dx = P.x - c.x, Dy = P.y - c.y, D = Math.hypot(Dx, Dy);
    if (!(D > rr)) return null;
    const al = Math.acos(rr / D), cs = Math.cos(al), sn = Math.sin(al), hx = Dx / D, hy = Dy / D;
    let m = { x: hx * cs - hy * sn, y: hx * sn + hy * cs };
    if (m.x * away.x + m.y * away.y > 0) m = { x: hx * cs + hy * sn, y: -hx * sn + hy * cs };
    return { m, T: { x: c.x + m.x * rr, y: c.y + m.y * rr } };
  };
  const t0c = tangent(H, Cp, r, { x: Fs.x - H.x, y: Fs.y - H.y });
  if (!t0c || !(scale > 0)) return;
  const ds = norm({ x: t0c.T.x - H.x, y: t0c.T.y - H.y }), lenC = Math.hypot(t0c.T.x - H.x, t0c.T.y - H.y);
  // (M: the bisector from H; its normal nM from the thigh toward the shin, turned from M as the thigh's normal is from its line)
  const sm = { x: dt.x + ds.x, y: dt.y + ds.y };
  if (!(Math.hypot(sm.x, sm.y) > 1e-6)) return;   // (the leg straight: nothing near)
  const sg = cross(dt, nt) >= 0 ? 1 : -1, dM0 = norm(sm), nM0 = { x: -dM0.y * sg, y: dM0.x * sg }, n30 = of2(nM0);
  // (the THIGH'S FLOOR (the user): it flattens until its back ring has no gap left with the border ring inside it (their back ends
  // meet: a = the border's radius `base`). Past that the contact line turns about H toward the shin, through the floored back end:
  // the calf takes the rest (below))
  const db0 = nM0.x * (Bb.x - H.x) + nM0.y * (Bb.y - H.y), wn = Math.max(0.3, dot(TB.back, n30)), R0 = TB.base || C.min * R;
  const a = db0 > 0 ? Math.max(R - db0 / wn / 2, R0) : R;
  let dM = dM0, nM = nM0;
  if (db0 > 0 && R - db0 / wn / 2 < R0) { const Bf = BbOf(R0); dM = norm({ x: Bf.x - H.x, y: Bf.y - H.y }); nM = { x: -dM.y * sg, y: dM.x * sg }; }
  const n3 = of2(nM);
  // (P = H + lambda M. Each curve LEAVES P ALONG M (it continues the straight run), so it stays on its part's side; its natural
  // start is the straight line to its part turned by the bend, so its contact ends where that line makes the bend's angle with M:
  // lambda_c for the calf (the tangent from P), lambda_t for the thigh (P -> Bb); the shared P the farther of the two, up to the
  // reach (the calf's foot on M: past it nothing presses))
  const beta = (Math.abs(C.calfBend) * Math.PI) / 180, betaT = (Math.abs(C.thighBend) * Math.PI) / 180;
  const Pat = (lam) => ({ x: H.x + dM.x * lam, y: H.y + dM.y * lam });
  const angC = (lam) => { const P = Pat(lam), tg = tangent(P, Cp, r, nM); if (!tg) return Infinity; const dx = tg.T.x - P.x, dy = tg.T.y - P.y; return Math.atan2(dx * nM.x + dy * nM.y, dx * dM.x + dy * dM.y); };
  const angT = (lam) => { const P = Pat(lam), dx = Bb.x - P.x, dy = Bb.y - P.y; return Math.atan2(-(dx * nM.x + dy * nM.y), dx * dM.x + dy * dM.y); };
  const reach = Math.max(0, dM.x * (Cp.x - H.x) + dM.y * (Cp.y - H.y));
  const first = (ang, b0) => {   // (the least lambda in [0, reach] with ang >= b0, scanned then bisected; reach when none)
    if (ang(0) >= b0) return 0;
    let lo = 0;
    for (let k = 1; k <= 32; k++) {
      const x = (reach * k) / 32;
      if (ang(x) >= b0) { let hi = x; for (let it = 0; it < 20; it++) { const md = (lo + hi) / 2; if (ang(md) >= b0) hi = md; else lo = md; } return hi; }
      lo = x;
    }
    return reach;
  };
  const lam = Math.max(first(angC, beta), first(angT, betaT)), P = Pat(lam);
  // (a part reaching past M FLATTENS onto it: the calf (its center dc from M, under r) to s = (dc + r) / 2, far side kept; the
  // thigh's back ring (its back end db past M) shortened by db front to back, its front point kept)
  // (the calf: its FAIR SHARE against the bisector (its pancake, far side kept); then, past the thigh's floor, its center PUSHED
  // toward the shin (along the turned line's normal) just far enough that its near side clears the turned line: the shin's whole
  // shape flattens, not only the calf more)
  const dc = nM0.x * (Cp.x - H.x) + nM0.y * (Cp.y - H.y);
  const s = dc < r ? Math.max((dc + r) / 2, C.min * r) : r;
  let CpN = Cp, rN = r;
  if (s < r) {   // (the calf's pancake)
    const side = r * Math.pow(r / s, 0.75), along = r * Math.pow(r / s, 0.25);
    const w = { x: u.y * n30.z - u.z * n30.y, y: u.z * n30.x - u.x * n30.z, z: u.x * n30.y - u.y * n30.x };
    b.center = { x: b.center.x + n30.x * (r - s), y: b.center.y + n30.y * (r - s), z: b.center.z + n30.z * (r - s) };
    b.axes = [[n30, s], [u, side], [w, along]];
    b.radius = Math.max(s, side, along);
    CpN = { x: Cp.x + nM0.x * (r - s), y: Cp.y + nM0.y * (r - s) }; rN = s;
  }
  const push = rN - (nM.x * (CpN.x - H.x) + nM.y * (CpN.y - H.y));   // (its near side past the turned line: nM ~ nM0, extent ~ rN)
  if (dM !== dM0 && push > 0) {
    b.center = { x: b.center.x + n3.x * push, y: b.center.y + n3.y * push, z: b.center.z + n3.z * push };
    CpN = { x: CpN.x + nM.x * push, y: CpN.y + nM.y * push };
  }
  if (a < R) {   // (the thigh's pancake: its back ring shortened front to back (its front point kept), wider to the sides)
    // (its INNER edge kept: the whole sideways spread goes OUTWARD, so it never reaches toward the other thigh)
    const side = R * Math.sqrt(R / a), rad = Math.max(a, side), o = TB.outward || { x: 0, y: 0, z: 0 }, sp = side - R;
    TB.center = { x: TB.center.x - TB.back.x * (R - a) + o.x * sp, y: TB.center.y - TB.back.y * (R - a) + o.y * sp, z: TB.center.z - TB.back.z * (R - a) + o.z * sp };
    TB.radius = rad;
    TB.u = { x: TB.back.x * a / rad, y: TB.back.y * a / rad, z: TB.back.z * a / rad };
    TB.v = { x: TB.side.x * side / rad, y: TB.side.y * side / rad, z: TB.side.z * side / rad };
  }
  // (the CONTACT PATCH: a flat ellipse in the contact plane (through M, along the knee's axis) from H to its end: semi-axes half its
  // length along M and across the knee rings' width, narrowed near the start (half its length while under it: it grows from nothing
  // at the pit, where the knee rings have no width). Its end: P, or farther once the parts are pressed flat: the round calf would
  // sink r - d into the (final) line, d its center's distance to it, a flat of half-length c = sqrt(r^2 - d^2) round its foot on the
  // line (the user: it grows as the shin and thigh flatten); across, at least c times the calf's sideways spread. Both parts'
  // outlines wrap it (the renderer): edge-on from the side it is the segment H -> its end)
  // (`back`: the knee's BACK, its center toward the pit (bending with it), and `axis`, the knee's unit axis: the renderer routes
  // a line through the patch only when the line faces the part's back in the bend plane)
  const Hk = T1.hinge.H, bx = Hk.x - K.x, by = Hk.y - K.y, bz = Hk.z - K.z, bl = Math.hypot(bx, by, bz) || 1, kb = { x: bx / bl, y: by / bl, z: bz / bl };
  // (`legBack`: the THIGH's back in the bend plane (its back line's outward normal): which way is the leg's back for both parts,
  // for the renderer's eye term; the shin's own back turns with it as the knee bends)
  const lb = of2(nt);
  b.clear = { toward: { x: -n3.x, y: -n3.y, z: -n3.z }, back: kb, axis: u, legBack: lb };
  TB.clear = { toward: n3, back: kb, axis: u, legBack: lb };
  const dF = nM.x * (Cp.x - H.x) + nM.y * (Cp.y - H.y), cF = dF < r ? Math.sqrt(r * r - Math.max(-r, dF) ** 2) : 0;
  const len = Math.max(lam, cF > 0 ? reach + cF : 0);
  if (!(len > 0)) return;
  const dM3 = of2(dM), H3 = T1.hinge.H, ha = len / 2;
  const hw = Math.max(Math.min(T1.hinge.a, ha), Math.min(ha, cF * Math.pow(r / s, 0.75)), 1e-9), rad = Math.max(ha, hw);
  out.push({ name, joint: T1.joint, center: { x: H3.x + dM3.x * ha, y: H3.y + dM3.y * ha, z: H3.z + dM3.z * ha }, radius: rad,
    u: { x: dM3.x * ha / rad, y: dM3.y * ha / rad, z: dM3.z * ha / rad }, v: { x: u.x * hw / rad, y: u.y * hw / rad, z: u.z * hw / rad } });
  b.clear.patch = TB.clear.patch = name;
}
// A HINGED ring (RINGS `hinge`): the ellipse from the hinge H (its back) to the front F, in the plane of the hinge's unit axis u
// and F, `a` across along u; stored as every ring, center + radius (u cos + v sin) with u, v scaled to semi-axis / radius (radius
// the larger semi-axis); `hinge` keeps H, F, the axis and a (the knee's curved sides read them)
function hingedRing(name, joint, H, F, u, a, height) {
  const w = { x: F.x - H.x, y: F.y - H.y, z: F.z - H.z }, wu = w.x * u.x + w.y * u.y + w.z * u.z;
  const p = { x: w.x - wu * u.x, y: w.y - wu * u.y, z: w.z - wu * u.z }, pl = Math.hypot(p.x, p.y, p.z);
  const b = Math.max(pl / 2, 1e-6 * height), radius = Math.max(a, b), v = { x: p.x / (pl || 1), y: p.y / (pl || 1), z: p.z / (pl || 1) };
  return { name, joint, center: { x: H.x + p.x / 2, y: H.y + p.y / 2, z: H.z + p.z / 2 }, radius,
    u: { x: (u.x * a) / radius, y: (u.y * a) / radius, z: (u.z * a) / radius }, v: { x: (v.x * b) / radius, y: (v.y * b) / radius, z: (v.z * b) / radius },
    hinge: { H, F, axis: u, a } };
}
// The rig's joints in the world:{ joints: { name: point }, bones: [[a, b]], rings: [...], balls: [...], solids: [...] } for a body `height` units tall standing at x, z
// (the ground at y) facing yaw (its front along (cos yaw, sin yaw)). `pose`: { joint: { turn: degrees } } (both sides alike),
// clamped to each turn's range.
export function placeRig({ height, x = 0, y = 0, z = 0, yaw = 0, rig = RIG, rings = RINGS, solids = SOLIDS, outlines = OUTLINES, skin = SKIN_HULLS, nails = NAILS, shading = SHADING, segments = SEGMENTS, pose = {}, build = {} }) {
  // (`build`: the body's CUSTOMIZATION (BUILD): each entry scales its joints' ball radii; `rOf` reads a joint's radius through it)
  const scaleOf = {};
  for (const [key, names] of Object.entries(BUILD)) { const v = Math.max(BUILD_RANGE[key][0], Math.min(BUILD_RANGE[key][1], build[key] ?? 1)); for (const n of names) scaleOf[n] = v; }
  const rOf = (name) => { const j = rig.find((q) => q.name === name); return ((j && j.r) || 0) * (scaleOf[name] ?? 1); };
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
  // (DEEPEST FIRST: a turn's axis (`dir`, `at`) is given in the rest pose, so the ankle turns the foot before the knee turns the
  // whole lower leg, ankle and foot as they are; the rig lists parents before children, so in reverse. A landmark with `share`
  // takes that fraction of its parent's turns: the kneecap rides round the femur's end at about half the knee's bend)
  const shareOf = {};
  for (const j of rig) if (j.share !== undefined) shareOf[j.name] = { of: j.parent, k: j.share };
  // (`frames`: the local axes (side, up, fwd) of each joint with `axes` (an ellipsoid), turned with it)
  const frames = {};
  // (`yaw`: the frame first turned about the vertical, its back (-fwd) toward the outside (+side, the left side's)
  for (const j of rig) if (j.axes) { const a = ((j.yaw || 0) * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a); frames[j.name] = [[c, 0, sn], [0, 1, 0], [-sn, 0, c]]; }
  const turnVec = (v, k, c, sn) => { const kv = k[0] * v[0] + k[1] * v[1] + k[2] * v[2], kx = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]]; return v.map((q, i) => q * c + kx[i] * sn + k[i] * kv * (1 - c)); };
  for (const j of [...rig].reverse()) if (j.turns && pose[j.name]) {
    const moving = below(j.name);
    for (const T of [...j.turns].reverse()) {
      const deg = Math.max(T.range[0], Math.min(T.range[1], pose[j.name][T.name] || 0));
      if (!deg) continue;
      let P, D;
      if (T.through) { P = local[T.through[0]]; const Q = local[T.through[1]]; D = [Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]]; }
      else { P = local[T.at]; D = T.dir; }
      const l = Math.hypot(...D), k = D.map((q) => q / l), th0 = (deg * Math.PI) / 180;
      for (const n of moving) {   // (Rodrigues: v cos + (k x v) sin + k (k . v)(1 - cos), v from P)
        const sh = shareOf[n], th = sh && sh.of === j.name ? th0 * sh.k : th0, c = Math.cos(th), sn = Math.sin(th);
        const v = local[n].map((q, i) => q - P[i]), kv = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
        const kx = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
        local[n] = v.map((q, i) => P[i] + q * c + kx[i] * sn + k[i] * kv * (1 - c));
        if (frames[n]) frames[n] = frames[n].map((e) => turnVec(e, k, c, sn));
      }
    }
  }
  // (A JOINT'S SECOND PLACEMENT AT FULL FLEX (`full`, 2026-12-15: the cheek): its center, its frame's tilt about the turn's axis
  // and its ellipsoid's semi-axes move from rest toward `full`'s by smoothstep(turn / range top), as the leg opening does)
  const axesOf = {}, fullW = {};
  for (const j of rig) if (j.full) {
    const F = j.full, J = rig.find((q) => q.name === F.joint), T = J && (J.turns || []).find((q) => q.name === F.turn);
    const deg = T ? Math.max(T.range[0], Math.min(T.range[1], (pose[F.joint] && pose[F.joint][F.turn]) || 0)) : 0;
    // (`tiltRest`: the frame's tilt standing (2026-12-15: the cheek's lower curve tucked forward); a backward turn keeps rest)
    const t = Math.max(0, Math.min(1, deg / T.range[1])), w = t * t * (3 - 2 * t), mix = (p, q) => p.map((x, i) => x + (q[i] - x) * w);
    fullW[j.name] = w;
    local[j.name] = mix(local[j.name], F.at);
    if (j.axes && F.axes) axesOf[j.name] = mix(j.axes, F.axes);
    const tl = (F.tiltRest || 0) + ((F.tilt || 0) - (F.tiltRest || 0)) * w;
    if (frames[j.name] && tl) {
      const l = Math.hypot(...T.dir), k = T.dir.map((q) => q / l), th = (tl * Math.PI) / 180;
      frames[j.name] = frames[j.name].map((e) => turnVec(e, k, Math.cos(th), Math.sin(th)));
    }
  }
  const joints = {}, bones = [], guides = {};
  for (const j of rig) {
    const copies = j.mirror ? [['L', 1], ['R', -1]] : [['', 1]];
    for (const [k, sg] of copies) {
      const name = j.name + k, [side, up, fwd] = local[j.name];
      if (j.guide) { guides[name] = world([side * sg, up, fwd]); continue; }   // (orientation points: not joints)
      joints[name] = world([side * sg, up, fwd]);
      if (j.parent && !j.landmark) bones.push([name, j.parent + (mirrored.has(j.parent) ? (k || 'L') : '')]);
    }
  }
  // the rings: { center, radius, u, v } (world; u, v: unit, across the bone)
  const placed = [];
  for (const g of rings) for (const k of g.mirror ? ['L', 'R'] : ['']) {
    if (g.hinge) {   // (HINGED: an ellipse from the hinge to the front, `width` across along the axis)
      // (stored as every ring: center + radius (u cos + v sin), u and v here not unit: semi-axes / radius, radius the larger)
      const H = joints[g.hinge + k] || guides[g.hinge + k], F = joints[g.front + k] || guides[g.front + k];
      const sg = k === 'R' ? -1 : 1, O = world([0, 0, 0]), A1 = world([g.axis[0] * sg, g.axis[1], g.axis[2]]);
      let u = { x: A1.x - O.x, y: A1.y - O.y, z: A1.z - O.z };
      const ul = Math.hypot(u.x, u.y, u.z); u = { x: u.x / ul, y: u.y / ul, z: u.z / ul };
      placed.push(hingedRing(g.name + k, g.hinge + k, H, F, u, g.width * height, height));
      continue;
    }
    if (g.ellipse) {   // (a PLANAR ELLIPSE given by its center and two conjugate semi-diameters; stored as a hinged ring is)
      const sg = k === 'R' ? -1 : 1, O = world([0, 0, 0]);
      let E = g.ellipse, at = E.at;
      if (g.follow) {   // (turned about the groin crease (at + b -> at - a) by share x the turn, its back going down)
        const F = g.follow, J = rig.find((q) => q.name === F.joint), T = J && (J.turns || []).find((q) => q.name === F.turn);
        const deg = T ? Math.max(T.range[0], Math.min(T.range[1], (pose[F.joint] && pose[F.joint][F.turn]) || 0)) : 0;
        if (deg > 0 && F.lift) {
          // (THE FRONT LIFTED (2026-12-16, the user: squish the waist once the legs are flexed, to give the thigh rings room): the
          // ring turns about the side axis through its BACK point (at - b) so its front point (at + b) rises by F.lift (body
          // heights) at the range's top, by the smoothstep; the back stays. As in deep flexion, the pelvis tips back and the belly
          // folds: the lower torso's front shortens, its back keeps its length)
          const t = Math.min(1, deg / T.range[1]), w = t * t * (3 - 2 * t), L = 2 * Math.hypot(...E.b), th = w * Math.atan2(F.lift, L);
          const c = Math.cos(th), sn = Math.sin(th), rotS = (v) => [v[0], v[1] * c + v[2] * sn, -v[1] * sn + v[2] * c];
          const Bp = at.map((q, i) => q - E.b[i]), b2 = rotS(E.b);
          at = Bp.map((q, i) => q + b2[i]);
          E = { a: rotS(E.a), b: b2, axis: E.axis && rotS(E.axis) };
        } else if (deg > 0 && F.full) {
          // (A SECOND PLACEMENT AT FULL FLEX (2026-12-15, the user: the thigh ring moved smoothly from standing to a placement at
          // the top of the hip's range; it replaces the turn about the groin crease and the top's slide for a forward flex). Each
          // placement is set by three points: the FRONT TOP (at + b), the BACK (at - b) and the GROIN (at - a, the crotch line's end,
          // fixed). The front top and the back move from their rest places toward F.full's by a smooth weight of the flex (smoothstep
          // of flex / range top); then at = (front + back) / 2, b = (front - back) / 2, a = at - groin: any two vectors are conjugate
          // semi-diameters of one planar ellipse, so every step is an exact ellipse, the rest one at 0. `axis` (the thigh's way
          // through it) turns by the whole flex, as the thigh does)
          const G = at.map((q, i) => q - E.a[i]);
          const t = Math.min(1, deg / T.range[1]), w = t * t * (3 - 2 * t), mix = (p, q) => p.map((x, i) => x + (q[i] - x) * w);
          // (2026-12-16: the full placement may instead be given by its CENTER and its semi-diameter b (`at`, `b`): any ellipse through
          // the groin has a conjugate pair with a ending there, so a = at - groin keeps the groin on the ring while the center and b
          // blend linearly: the shape between the three points is free too (front and back are at +- b, no longer fixed apart))
          const at1 = F.full.at || F.full.front.map((q, i) => (q + F.full.back[i]) / 2), b1 = F.full.b || F.full.front.map((q, i) => (q - F.full.back[i]) / 2);
          at = mix(at, at1);
          const th = (deg * Math.PI) / 180, kk = T.dir ? (() => { const l = Math.hypot(...T.dir); return T.dir.map((q) => q / l); })() : [-1, 0, 0];
          E = { a: at.map((q, i) => q - G[i]), b: mix(E.b, b1), axis: E.axis && turnVec(E.axis, kk, Math.cos(th), Math.sin(th)) };
        } else if (deg && F.share != null) {   // (a backward flex, or a ring without `full`: the turn about the groin crease, as before; only
          // a ring with a `share` (the waist's `lift` only lifts: at a backward flex it stays, 2026-12-16: it went NaN, the torso vanished))
          const P1 = at.map((q, i) => q + E.b[i]), P2 = at.map((q, i) => q - E.a[i]), ax = P2.map((q, i) => q - P1[i]), al = Math.hypot(...ax), kk = ax.map((q) => q / al);
          let th = (deg * F.share * Math.PI) / 180;
          // (the sign that lowers the back point at + flex)
          if (turnVec(E.b.map((q) => -q), kk, Math.cos(th), Math.sin(th))[1] > -E.b[1] === deg > 0) th = -th;
          // (AT MOST ONE PLANE (2026-12-14, the user: past it the two openings' planes crossed inside the lower torso, which then
          // was no convex part and had no right draw order against the thighs): the turn stops where the plane's normal loses its
          // SIDEWAYS part (n . side = 0). There the left and right openings, mirror images, lie in ONE plane; past it they would
          // cross. Closed form: with n = a x b turned about kk, n_x(th) = A cos th + B sin th + C)
          {
            const n0 = [E.a[1] * E.b[2] - E.a[2] * E.b[1], E.a[2] * E.b[0] - E.a[0] * E.b[2], E.a[0] * E.b[1] - E.a[1] * E.b[0]];
            const kn = kk[0] * n0[0] + kk[1] * n0[1] + kk[2] * n0[2], C = kk[0] * kn, A = n0[0] - C, B = kk[1] * n0[2] - kk[2] * n0[1];
            const R = Math.hypot(A, B), sgn = Math.sign(th);
            if (n0[0] > 0 && R > 1e-12 && Math.abs(C) <= R) {
              const phi = Math.atan2(B, A), w = Math.acos(-C / R), T2 = 2 * Math.PI;
              const tmin = Math.min(...[phi + w, phi - w].map((x) => (((sgn * x) % T2) + T2) % T2).filter((x) => x > 1e-12));
              if (Math.abs(th) > tmin) th = sgn * tmin;
            }
          }
          const c = Math.cos(th), sn = Math.sin(th), pt = (p) => { const v = p.map((q, i) => q - P1[i]); return turnVec(v, kk, c, sn).map((q, i) => q + P1[i]); };
          const at2 = pt(at);
          E = { a: turnVec(E.a, kk, c, sn), b: turnVec(E.b, kk, c, sn), axis: E.axis && turnVec(E.axis, kk, c, sn) };
          at = at2;
        }
      }
      const vec = (p) => { const W = world([p[0] * sg, p[1], p[2]]); return { x: W.x - O.x, y: W.y - O.y, z: W.z - O.z }; };
      const A = vec(E.a), B = vec(E.b);
      // (stored by its PRINCIPAL axes (2026-12-09): the renderer's in-plane normal, u cos / |u|^2 + v sin / |v|^2, holds only for
      // perpendicular u, v; with the conjugate a, b the leg openings' front arcs (borders, bands) were off by up to 21 degrees, 7%
      // of their samples on the wrong side. t0 with tan 2 t0 = 2 A . B / (|A|^2 - |B|^2) turns them perpendicular)
      const AB = A.x * B.x + A.y * B.y + A.z * B.z, AA = A.x * A.x + A.y * A.y + A.z * A.z, BB = B.x * B.x + B.y * B.y + B.z * B.z;
      const t0 = 0.5 * Math.atan2(2 * AB, AA - BB), c0 = Math.cos(t0), s0 = Math.sin(t0);
      const P = { x: A.x * c0 + B.x * s0, y: A.y * c0 + B.y * s0, z: A.z * c0 + B.z * s0 }, Q = { x: -A.x * s0 + B.x * c0, y: -A.y * s0 + B.y * c0, z: -A.z * s0 + B.z * c0 };
      const radius = Math.max(Math.hypot(P.x, P.y, P.z), Math.hypot(Q.x, Q.y, Q.z));
      const ring = { name: g.name + k, joint: g.joint, center: world([at[0] * sg, at[1], at[2]]), radius,
        u: { x: P.x / radius, y: P.y / radius, z: P.z / radius }, v: { x: Q.x / radius, y: Q.y / radius, z: Q.z / radius } };
      if (E.axis) { const W = vec(E.axis), l = Math.hypot(W.x, W.y, W.z); ring.axis = { x: W.x / l, y: W.y / l, z: W.z / l }; }   // (the body's way through it: the renderer's skin normal)
      if (g.thigh) {   // (a thigh's top: what CLEAR reads: its front point center + B, `back` along -B, `clearR` |B|)
        const bl = Math.sqrt(BB), Ow = vec([1, 0, 0]), owl = Math.hypot(Ow.x, Ow.y, Ow.z);
        ring.clearR = bl;
        ring.back = { x: -B.x / bl, y: -B.y / bl, z: -B.z / bl };
        ring.outward = { x: Ow.x / owl, y: Ow.y / owl, z: Ow.z / owl };   // (vec mirrors: on the right side it points right)
        ring.base = bl;   // (the floor: never flattened)
      }
      placed.push(ring);
      continue;
    }
    if (g.twin) {   // (a TWIN ring: in another ring's plane, grown, moved back so they share the front point)
      const T = placed.find((q) => q.name === g.twin + k), O = world([0, 0, 0]), Bw = world([0, 0, -1]), Sw = world([1, 0, 0]);
      const nn = { x: T.u.y * T.v.z - T.u.z * T.v.y, y: T.u.z * T.v.x - T.u.x * T.v.z, z: T.u.x * T.v.y - T.u.y * T.v.x };
      const inPlane = (P) => { const w = { x: P.x - O.x, y: P.y - O.y, z: P.z - O.z }, d = w.x * nn.x + w.y * nn.y + w.z * nn.z, q = { x: w.x - nn.x * d, y: w.y - nn.y * d, z: w.z - nn.z * d }, l = Math.hypot(q.x, q.y, q.z); return { x: q.x / l, y: q.y / l, z: q.z / l }; };
      const side = inPlane(Sw), b0 = inPlane(Bw), bs = b0.x * side.x + b0.y * side.y + b0.z * side.z;
      let back = { x: b0.x - side.x * bs, y: b0.y - side.y * bs, z: b0.z - side.z * bs };
      const bl = Math.hypot(back.x, back.y, back.z); back = { x: back.x / bl, y: back.y / bl, z: back.z / bl };
      // (moved DIAGONALLY, `out` degrees from straight back toward the body's outside: it touches the border at its front-inner
      // point, so it keeps clear of the other thigh; `outward` the side axis toward the outside; `base`, the knee squish's floor:
      // the length front to back at which its back end meets the border's)
      const R = T.radius * g.grow, sh = R - T.radius, so = k === 'R' ? -1 : 1;
      const outward = { x: side.x * so, y: side.y * so, z: side.z * so };
      // (turned FURTHER outward when needed (thick builds): its inner edge kept MID_GAP from the body's midline (the plane through
      // the body's middle across its side axis), which `out` alone no longer does once the border ring is wide)
      const sw = { x: Sw.x - O.x, y: Sw.y - O.y, z: Sw.z - O.z }, swl = Math.hypot(sw.x, sw.y, sw.z), sO = { x: sw.x * so / swl, y: sw.y * so / swl, z: sw.z * so / swl };
      const nl = Math.hypot(nn.x, nn.y, nn.z), nd = (nn.x * sO.x + nn.y * sO.y + nn.z * sO.z) / nl, e = Math.sqrt(Math.max(0, 1 - nd * nd));
      const cT = (T.center.x - O.x) * sO.x + (T.center.y - O.y) * sO.y + (T.center.z - O.z) * sO.z, s1 = outward.x * sO.x + outward.y * sO.y + outward.z * sO.z;
      const need = sh * s1 > 0 ? (MID_GAP * height + R * e - cT) / (sh * s1) : -1;
      const oa = Math.max(((g.out || 0) * Math.PI) / 180, need > -1 ? Math.asin(Math.min(1, need)) : 0), cb = Math.cos(oa), sb = Math.sin(oa);
      const off = { x: (back.x * cb + outward.x * sb) * sh, y: (back.y * cb + outward.y * sb) * sh, z: (back.z * cb + outward.z * sb) * sh };
      placed.push({ name: g.name + k, joint: T.joint, center: { x: T.center.x + off.x, y: T.center.y + off.y, z: T.center.z + off.z }, radius: R, u: back, v: side, back, side, outward, base: (T.radius + R - sh * cb) / 2 });
      continue;
    }
    const J =joints[g.joint + k], T = joints[g.toward + k], dx = T.x - J.x, dy = T.y - J.y, dz = T.z - J.z, l = Math.hypot(dx, dy, dz);
    const d = { x: dx / l, y: dy / l, z: dz / l };
    let off = (g.offset || 0) * height;
    if (g.above) {   // (just past the named balls along d)
      off = -Infinity;
      for (const n of g.above) {
        const P = joints[n + k], r = rOf(n) * height;
        off = Math.max(off, (P.x - J.x) * d.x + (P.y - J.y) * d.y + (P.z - J.z) * d.z + r);
      }
      off += (g.gap || 0) * height;
    }
    // (the cone tangent to the joint's ball (r1) and toward's (r2), centers l apart: half-angle a with sin a = (r2 - r1) / l, its
    // radius at axial distance x from the joint's center r1 / cos a + x tan a)
    let radius = g.radius * height;
    if (g.radius === 'cone') {
      const r1 = rOf(g.joint) * height, r2 = (g.towardR ?? rOf(g.toward)) * height;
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
  for (const j of rig) if (j.r || j.point) for (const k of j.mirror ? ['L', 'R'] : ['']) {
    const b = { name: j.name + k, center: joints[j.name + k], radius: j.point ? 0 : rOf(j.name) * height };
    if (j.point) b.point = true;
    if (j.axes) {   // (an ELLIPSOID: semi-axes along the body's side, up and fwd)
      const O = world([0, 0, 0]);
      const sg = k === 'R' ? -1 : 1;
      b.axes = frames[j.name].map((e, i) => { const W = world([e[0] * sg, e[1], e[2]]); return [{ x: (W.x - O.x) / height, y: (W.y - O.y) / height, z: (W.z - O.z) / height }, (axesOf[j.name] || j.axes)[i] * height]; });
    }
    balls.push(b);
  }
  // CLEAR: the calf's and the thigh's proxies and pancakes, solved in the knee's bend plane
  for (const C of CLEAR) for (const k of ['L', 'R']) {
    const b = balls.find((q) => q.name === C.ball + k), at = (n) => placed.find((g) => g.name === n + k);
    const TB = at(C.thigh), T1 = at(C.above), B1 = at(C.below);
    if (b && TB && TB.back && T1 && T1.hinge && B1 && B1.hinge) clearOf(b, TB, T1, B1, joints[C.end + k], C, placed, C.patch + k);
  }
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
    const sides = S.sides ? S.sides.map(({ a, b, away, cross, both, bend, round, outside, toward, proxy, innerBend, hull, back, cont }) => {
      if (hull) return { a: a + k, b: b + k, hull: hull.map((n) => n + k), bend, round };
      if (cross || both) {
        const q = { a: a + k, b: b + k, cross, both, bend, round, proxy, innerBend, cont: cont && cont + k };
        const J = back && rig.find((x) => x.name === back.joint), T = J && (J.turns || []).find((x) => x.name === back.turn);
        if (T) {   // (the BACK side's bend and direction: THIGH_BACK)
          const deg = Math.max(T.range[0], Math.min(T.range[1], (pose[back.joint] && pose[back.joint][back.turn]) || 0));
          const t = Math.max(0, Math.min(1, deg / T.range[1])), w = t * t * (3 - 2 * t), l = Math.hypot(...T.dir), kd = T.dir.map((x) => x / l);
          const th = (deg * Math.PI) / 180, v = turnVec([0, 0, -1], kd, Math.cos(th), Math.sin(th)), W = world(v), O = world([0, 0, 0]);
          const d = { x: W.x - O.x, y: W.y - O.y, z: W.z - O.z }, dl = Math.hypot(d.x, d.y, d.z);
          q.backBend = bend + (back.bend - bend) * w; q.back = { x: d.x / dl, y: d.y / dl, z: d.z / dl };
        }
        return q;
      }
      if (outside || toward) return { a: a + k, b: b + k, outside: (outside || toward) + k, toward: !!toward, bend, round };
      return { a: a + k, b: b + k, away: awayOf(away, k), bend, round };
    }) : null;
    solidsOut.push({ name: S.name + k, balls: S.balls.map((b) => b + k), rings: (S.rings || []).map((g) => g + k), sides });
  }
  const outs = [];   // (the outlines: { ball, from } or { along, until, away } with world names and the away vector)
  for (const O of outlines) for (const k of O.mirror ? ['L', 'R'] : ['']) {
    if (O.crossCurve) outs.push({ crossCurve: O.crossCurve.map((n) => n + k), round: O.round });
    else if (O.between) outs.push({ between: O.between.map((n) => n + k), round: O.round });
    else if (O.ball) outs.push({ ball: O.ball + k, from: [O.from].flat().map((n) => n + k), lines: !!O.lines });
    else if (O.web) outs.push({ web: O.web.map((n) => n + k), depth: O.depth, part: O.part && O.part.map((n) => n + k) });
    else if (O.path) outs.push({ path: O.path.map((n) => n + k) });
    else if (O.chain) outs.push({ toe: O.toe + k, other: O.other + k, chain: O.chain.map((n) => n + k) });
    else if (O.arch) {
      const A = O.arch;
      outs.push({ arch: { from: A.from.map((n) => n + k), to: A.to.map((n) => n + k), away: awayOf(A.away, k), facing: awayOf(A.facing, k),
        at: joints[A.to[0] + k], start: A.start, end: A.end, handle: A.handle } });
    } else if (O.envelope) outs.push({ envelope: O.envelope.map((g) => (Array.isArray(g) ? g.map((n) => n + k) : g + k)), minus: O.minus.map((g) => g.map((n) => n + k)), webs: !!O.webs, joined: (O.joined || []).map((n) => n + k) });
    else if (O.along) outs.push({ along: O.along.map((n) => n + k), until: O.until.map((n) => n + k), away: O.away && awayOf(O.away, k), draw: O.draw !== false });
  }
  const skinOut = skin.flatMap((S) => (S.mirror ? ['L', 'R'] : ['']).map((k) => (S.hull ? S.hull.map((n) => n + k) : S.poly ? { poly: S.poly.map((n) => n + k) } : S.crossRegion ? { crossRegion: S.crossRegion.map((n) => n + k) }
    : { bend: S.bend.map((n) => n + k), via: S.via + k })));
  const nailsOut = nails.flatMap((N) => (N.mirror ? ['L', 'R'] : ['']).map((k) => ({ toe: N.toe + k, neck: N.neck + k, guide: guides[N.guide + k], ...NAIL, length: N.length * height, width: N.width, line: NAIL.line && { width: NAIL.line.width * height, color: NAIL.line.color } })));
  const shadingOut = shading && { dark: shading.dark * height, light: shading.light * height };
  // (pose: the ankle's turns as placed (clamped); yaw: the body's facing; both for the skin table's lookup)
  const ank = rig.find((j) => j.name === 'ankle'), turnOf = (n) => { const T = ank && (ank.turns || []).find((t) => t.name === n); return T ? Math.max(T.range[0], Math.min(T.range[1], (pose.ankle && pose.ankle[n]) || 0)) : 0; };
  const side = (g, k) => g.map((n) => (typeof n === 'string' ? n + k : n.point ? { point: n.point + k } : { from: n.from + k, to: n.to + k, zero: !!n.zero }));
  // (the members precomputeRig found inside the others at every pose are left out: they never reach the outline)
  const keep = (list, kind) => list.map((g, gi) => { const P = PRUNED.get(kind + gi); return P ? g.filter((n) => !P.has(typeof n === 'string' ? n : n.to || n.point)) : g; });
  const lodG = keep(SKIN_LOD, 'lod'), growG = keep(SKIN_GROW, 'grow');
  const skinLod = { L: lodG.map((g) => side(g, 'L')), R: lodG.map((g) => side(g, 'R')), grow: { L: growG.map((g) => side(g, 'L')), R: growG.map((g) => side(g, 'R')) }, ...SKIN_DETAIL };
  // (lodBalls: every ball the simple skin uses, its hulls, the lumps' bent regions: the renderer
  // projects only these on a foot drawn simple)
  const lodBalls = new Set([...skinLod.L, ...skinLod.R].flat().filter((n) => typeof n === 'string'));
  for (const g of skinOut) if (g.bend) { g.bend.forEach((n) => lodBalls.add(n)); lodBalls.add(g.via); }
  // (the SEGMENTS, per side: pieces and parts with the side's names; `pairs`: the `between` pairs, whose sides the
  // renderer builds even with Debug off; their balls are projected on any foot, simple or minimal)
  const sfx = (L, k) => L.map((n) => n + k);
  const segmentsOut = segments.flatMap((S) => (S.mirror ? ['L', 'R'] : ['']).map((k) => ({ name: S.name + k, color: S.color, parts: sfx(S.parts, k), ends: S.ends && sfx(S.ends, k),
    next: (S.next || []).map((n) => (n == null || n === 'foot' ? n : n + k)),
    pieces: S.pieces.map((P) => (P.hull ? { hull: sfx(P.hull, k) } : P.between ? { between: sfx(P.between, k) } : P.solid ? { solid: P.solid + k } : { patch: P.patch + k })),
    // (the tiers' pieces, SEG_DETAIL; none given: the full pieces at every tier (the knee: its pair's curves straighten with the leg's detail))
    ...['simple', 'minimal', 'grow'].reduce((o, key) => (S[key] ? { ...o, [key]: S[key].map((P) => ({ hull: sfx(P.hull, k), opt: P.opt && sfx(P.opt, k),
      slide: P.slide && { from: P.slide.from + k, to: P.slide.to + k } })) } : o), {}),
    shrink: S.shrink && Object.fromEntries(Object.entries(S.shrink).map(([n, rs]) => [n + k, sfx(rs, k)])) })));
  const segBalls = new Set();
  for (const S of segmentsOut) { S.parts.forEach((n) => segBalls.add(n)); for (const P of [...S.pieces, ...(S.simple || []), ...(S.grow || [])]) (P.hull || P.between || [P.patch]).forEach((n) => n && segBalls.add(n)); }
  segBalls.forEach((n) => lodBalls.add(n));
  // (MINIMAL: per side the fore ellipsoid { center, axes: [[unit, semi-axis] x 3] }, each simple ball's target, the hulls)
  const ballBy = {};
  for (const b of balls) ballBy[b.name] = b;
  const minimal = { morph: SKIN_MINIMAL.morph, minimal: SKIN_MINIMAL.minimal, fore: {}, to: {}, hulls: {}, balls: {} };
  for (const k of ['L', 'R']) {
    const F = SKIN_MINIMAL.fore.map((n) => ballBy[n + k]).filter(Boolean);
    if (!F.length) continue;
    const mean = (L) => { const q = { x: 0, y: 0, z: 0 }; for (const b of L) { q.x += b.center.x / L.length; q.y += b.center.y / L.length; q.z += b.center.z / L.length; } return q; };
    const sub3 = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }), dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
    const unit = (a) => { const l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };
    const pads = F.filter((b) => b.name.startsWith('pad')), tips = F.filter((b) => b.name.startsWith('toe'));
    const f = unit(sub3(mean(tips), mean(pads)));
    let sd = sub3(ballBy['mtp5' + k].center, ballBy['mtp1' + k].center);
    sd = unit(sub3(sd, { x: f.x * dot(sd, f), y: f.y * dot(sd, f), z: f.z * dot(sd, f) }));
    const up = { x: f.y * sd.z - f.z * sd.y, y: f.z * sd.x - f.x * sd.z, z: f.x * sd.y - f.y * sd.x };
    const C0 = mean(F);
    let c = { ...C0 };
    const axes = [f, sd, up].map((u) => {
      let lo = Infinity, hi = -Infinity;
      for (const b of F) { const v = dot(sub3(b.center, C0), u); lo = Math.min(lo, v - b.radius); hi = Math.max(hi, v + b.radius); }
      const mid = (lo + hi) / 2;
      c = { x: c.x + u.x * mid, y: c.y + u.y * mid, z: c.z + u.z * mid };
      return [u, (hi - lo) / 2];
    });
    minimal.fore[k] = { name: 'fore' + k, center: c, axes };
    const to = {};
    for (const n of SKIN_MINIMAL.fore) to[n + k] = 'fore' + k;
    for (const n in SKIN_MINIMAL.to) to[n + k] = SKIN_MINIMAL.to[n] + k;
    minimal.to[k] = to;
    minimal.hulls[k] = SKIN_MINIMAL.hulls.map((g) => g.map((n) => n + k));
    minimal.balls[k] = new Set([...SKIN_MINIMAL.balls.map((n) => n + k), ...[...segBalls].filter((n) => n.endsWith(k))]);
  }
  return { minimal, lodBalls, joints, bones, rings: placed, balls, solids: solidsOut, outlines: outs, skin: skinOut, skinLod, nails: nailsOut, shading: shadingOut, segments: segmentsOut, segDetail: SEG_DETAIL,
    pose: { flex: turnOf('flex'), tilt: turnOf('tilt') }, yaw, height };
}
