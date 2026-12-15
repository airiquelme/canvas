# Project notes (full history)

The complete former CLAUDE.md (until 2026-12-10), kept for reference: history, measurements, tried-and-dropped ideas. Not loaded
automatically; grep it for the area you work on. Append new history at the end of the relevant section.

# Canvas mesh renderer

A Canvas 2D renderer for "meshes" of spherical nodes, viewed by an orbiting 3D
camera. Goal: shared nodes between meshes render cleanly — no antialiasing (AA)
seam gaps, no on-top stroke artifacts, no bulges.

## Notification sound
The project hooks (`.claude/settings.json`) play a Windows sound when Claude stops (Stop: Asterisk) or needs input (Notification:
Exclamation). If they are missing or silent in a session, tell the user (they may need to open `/hooks` once to reload) instead of
working around it. Do not remove them.

## Run
`npm install` once (only Vite, ~37 MB), then `npm run dev` (= `npm start`, Vite on port 8000, reloads on save) and open
http://localhost:8000 (ES modules: file:// won't work). `npm run build` writes a static site to `dist/` (`npm run preview`
serves it on 8001). Tests: `npm test` (unit, Node's runner: `tools/unit/*.test.mjs`), `npm run check` (the illusion regression
check), `npm run test:render` (pixel tests of the GPU backends against Canvas 2D in headless Chrome on the machine's GPU),
`npm run bench` (frame timings per backend). `?backend=webgl2|webgpu` picks the illusion renderer's backend (the tracker
has a picker; switching reloads). CANVAS 2D IS DROPPED as a rendering option (2026-12-09, the user): ignore it for every change and
feature; its code stays only for the old tools in tools/render/gpu (unmaintained) and the non-illusion scenes.

## Working preferences
Keep verification minimal: check that the code loads and runs (an import / compile check, or one headless
frame with no NaN or exceptions) and stop there. Leave the visual checks to the user, who can judge them at a
glance in seconds, or run them only when asked. Do not build or run raster / ground-truth comparisons, long
orbit sweeps or timing studies on your own initiative (a single 3D-reference run took the better part of 30
minutes); the tools in `tools/` are for when the user asks for them. This overrides the "verify with the AA
sim" notes elsewhere in this file.

## Modules
Layout: `index.html` at the root loads `src/main.js`. `src/core/` is shared by both renderers (math, camera, light), `src/shells/` is the shells renderer, `src/meshes/` the mesh renderer (`joints/`, `cones/` for split cones and hulls, `debug/` overlays). The table gives each file's folder; the notes below name files by their bare name. `shellRender.js` still borrows `applyDesignSpaceTransform` / `scratchLayers` from `meshes/render.js`.

| File | Contents |
|---|---|
| `src/config.js` | Design size, `debug` state, `SEAM_PX`, focus view |
| `src/core/geometry.js` | Pure math: vectors, angles, capsule tangents, hulls, segment/circle hits, 3D signed distances and root finding; node shapes (spheroid `Q`, `ex` / `ux` principal frame, `ellipsoidShape`); exact ellipse math: tangents from a point (`pointEllipseTangents`) and common tangents of two ellipses (`ellipseTangentAngles`, a quartic), the hull of ellipses / arcs / polygons as an outline (`hullOutline`, `outlinePolygon`, `ellipsePolygon`) and the exact ellipse of a projected circle (`projectedCircleEllipse`) |
| `src/core/camera.js` | Orbit camera, view basis, projection (`makeProjector`) |
| `src/scene.js` | `nodes` / `meshes` stores, `createNode` / `createMesh`, the demo scene |
| `src/meshes/shapes.js` | Canvas drawing primitives (capsules, joint disc, split cone, traced pieces) |
| `src/meshes/render.js` | Assembles one frame |
| `src/meshes/cones/splitRing.js` | Split cone geometry in 3D: tangent cone, host first contact (`findSplitRing`; `findGeneralSplitRing` when a node is squashed), host SDF (debug) |
| `src/meshes/joints/jointCurve.js` | Real 3D split of a joint: touch points and the planar joint ring (cone/cone intersection + back circle) |
| `src/meshes/joints/jointSplit.js` | Screen-space terminator from the ring (visible part, clipped to the node circle) |
| `src/meshes/debug/coneDebug.js` | Debug button's cone overlay: split cone ∩ host mesh curves |
| `src/meshes/debug/jointDebug.js` | Debug button's joint overlay: joint rings, touch points, cone edge stops |
| `src/meshes/cones/hullCone.js` | Cone between two nodes (spheroids or the flat solid's general ellipsoids) as the boundary of the hull of their bodies, from support functions: generatrices (`buildHullCone`), axial cross-section (`crossSection`), signed distance to the hull with its surface normal (`hullSigned`, `hullProbe`) |
| `src/meshes/joints/jointCurveGeneral.js` | The joint ring for joints with a squashed node (`buildJointCurveGeneral`, `edgeContactsGeneral`): same result shape as `jointCurve.js`, from hull cones instead of closed forms |
| `src/meshes/cones/hostHull.js` | A split cone's host mesh as the convex hull of its node bodies (hosts with squashed nodes): exact signed distance (`hostProbe`): a table of 4096 normals only says which bodies are in play, then the candidates (each body's nearest-point normal, each pair's ruled curve, each triple's face normal) are evaluated with the true support |
| `src/meshes/debug/shapeDebug.js` | Debug button's overlay: dotted screen outline of every node (+ cut and axes of squashed ones); a skew node shows instead the body's cross-section at that point of the arch (`sectionAt`, `skew.js`) |
| `src/main.js` | Canvas setup, Pause / Dark mode / Debug buttons, animation loop |
| `src/core/canvas.js` | `applyDesignSpaceTransform` (design space onto the canvas) |
| `src/illusion/shape.js` | The illusion renderer's element: a closed loop of sides, each a line or an ellipse arc (`drawShape`: fill, then each side stroked in its own color) |
| `src/illusion/capsule.js` | A 2-node mesh's screen shape: the two end arcs and the two outer tangent lines of its node circles |
| `src/illusion/curve.js` | A 2-node mesh bent through a point (`bend`), in closed form: events as polynomial roots, one loop per stretch, filled as a union |
| `src/illusion/cull.js` | Occlusion culling: static objects' bounding-sphere tree (`buildBVH`), frustum test, the global mask grid (`makeMask`, `maskHides`, `maskAddCapsule`, `maskAddTube`), a min-heap |
| `src/illusion/sheet.js` | Sheets (two-sided thin surfaces): panels, discs, ribbons / strands; exact ellipse edges (`ellipseEdge`), the ribbon's face turns in closed form (`sheetPieces`), a panel's inner polygon for the mask (`panelPolygon`) |
| `src/illusion/quad.js` | Quads: four 3D corners joined by straight lines on screen, filled (no faces); shared edges (`linkQuads`) and the seam test (`seamBetween`) |
| `src/illusion/patch.js` | Floor patches: a ground region (lines, ellipse arcs) with a quadratic sheet curve, drawn as the area it covers on screen (contour in closed form, sides as tangent-continuous ellipse arcs); `trianglePatch`, `ringPatch` |
| `src/illusion/terrain.js` | Ground as a bintree of floor patches (every level precomputed), the cut picked per frame by screen error, conforming |
| `src/illusion/light.js` | The stylized sun (`light`, `setSun`), lit / shade tones, the shade overlay |
| `src/illusion/shadow.js` | Ground shade field in world space (sweep), patches split along its border |
| `src/illusion/groundShadow.js` | A moving capsule's shadow on the ground's tangent plane (exact arcs and lines) |
| `src/illusion/grass.js` | Grass grown from each finest patch's seed near the eye, thinned with distance, toned by its leaf face |
| `src/illusion/grid.js` | The grid of cubes: edits over the height generator, column tops, deficits interpolated (Catmull-Rom), dig / place / raycast, load / edits |
| `src/illusion/lamps.js` | Lamps: shade lifted and tinted in bands; ground parts cut by the bands' circles (`splitByCircle`), `lampAt`, `lampTone` |
| `src/illusion/regions.js` | `splitLoop`: a patch loop split by a boolean field (shorelines) |
| `src/illusion/sky.js` | The sky gradient by the sun's height, the sun's disc |
| `src/illusion/meadow.js` | The default scene: a terrain of floor patches over rolling hills in patches of greens |
| `src/illusion/space.js` | Keeps the world's static shapes apart in 3D: shapes as capsule parts, segment distances, a multi-level grid (`Space`), movers' orbits (`lane`) |
| `src/core/flyCamera.js` | Free-fly camera of the illusion scene (WASD, Space / Shift, mouse look under pointer lock, wheel zoom); sets `camera.position`; walk mode's body (`walk.body`) and third-person camera (`third`) |
| `src/illusion/figure.js` | The player's figure (meadow), skin tone, one connected body in one flat tone, every part an optical illusion (exact perspective outlines from `egg.js`: eggs for the neck and limbs, ovoids for the head and hands, feet split under the ankle into an outer column on the ground (heel to the little toe's knuckle) and an arched forefoot, a fit torso of separately sized chest, abdomen and pelvis ovoids on a spine that bends as one arc, filleted on screen at the waist (the lumbar arch is the fillet of the ribcage's back with the pelvis and buttocks), a shoulder yoke ending in the arms' own shoulder balls, an armpit segment per side (a hull of the shoulder joint's ball, a ball on the lower ribcage and the pectoral plate, filleted to the ribcage), and a CHEST MOUND per side, ONE object for both forms (`CHEST.male` / `CHEST.female`: the same parts, other numbers; the male's mound a flat pectoral plate, the female's a modest round breast; a hull with the plate and a thin anchor at the neck's base: a nearly flat slope from the neck, one bump per side from any angle; a short fillet keeps a soft fold below; `filletSides` takes a length per crossing); buttocks owned by the thighs (turned by half the thigh's swing), filleted to the pelvis and the thigh; each keeps a capsule inside it for bounds and shadows), stylized green marks on the skin (`body.marks`, marks.js: the collarbones, the chest's lower edges), a temporary red skeleton over it, posed from `walk` (stride, jump; only the first part's `move` poses it, once per change of the walk's state: every part's own call posed it 15 times a frame; unchanged, its parts are `idle` and the renderer keeps their outlines while the camera stays put, as a statue's); `buildStaticFigure`: a posed static copy (the meadow has a male and a female one ahead of the start, left, facing it, to inspect) |
| `src/model/rig.js` | The MODEL SCENE's rig (`?scene=model`): `RIG`, a skeleton as plain data (joints `{ name, parent, at: [side, up, fwd] }` in body heights, rest pose, `mirror` for left / right pairs; each toe its metatarsal from the ankle and its joints, the heel a guide for its orientation), `placeRig` (world joints and bones) |
| `src/illusion/egg.js` | Smooth closed outlines of solids in exact perspective (dual-quadric images, closed-form outline points): `eggSides` (two half spheroids closing onto joint balls), `ovoidSides` (two half ellipsoids, optionally in a hull with joint balls), `hullOfEllipsoids`, `ellipsoidImage` |
| `src/illusion/marks.js` | Stylized MARKS on a figure's skin (green lines, `MARK_COLOR`): `markSides`: a 3D curve (Catmull-Rom through control points with normals) projected, its runs that face the eye drawn as bands of the standard line's width (LINE_PX) with round ends; drawn as a second piece of the figure's merged body shape (a still body's merged shape and marks are kept with its parts' pieces, by the camera key: the outline marks need the torso outline of the frame they are built in, so a kept torso showed none). So far the collarbones (figure.js `CLAVICLE`: a dip at the notch between the clavicles' heads) and the GROIN LINES (`GROIN`: the inguinal creases, a V: per side one line along the crease where the posed thigh egg comes out of the pelvis ovoid in front, found by casting both bodies along the facing direction, then a little past it up the pelvis; it follows the thigh as it swings), the BUTTOCKS' LINES (`GLUTE_LINE`: the same at the back, the crease where each buttock's ellipsoid comes out of the pelvis, cast from behind; they start closer to the middle, beside the cleft) and the chest's lower edges (`UNDER_LINE`: one plane across the body through the armpits (ARMPIT) and the pecs' / breasts' bottoms, edge-on from the side; per side its exact cut through the ellipsoid from the tangent of the straight run from the armpit round under it into the ribcage); a mark with `front` shows only from that side. OCCLUSION and LAYERS (illusionRender.js, flat bodies): the body's parts are drawn as layers: behind the torso, the torso (`TORSO_COLOR`, light blue for now as a debug aid; SKIN to undo), in front of it (nearer where the two come closest on screen, by `depthR`), the marks, then the parts that COVER a shown mark sample (in its outline on screen, the part's axis nearer than the sample where it comes nearest the ray), redrawn so a mark ends exactly on their outline. The HIPS (the torso and the thighs with their buttocks, `hips`) are ONE shape: filled in the torso's color, then in the legs' color minus the screen region above the LEG BORDERS (figure.js `body.legBorders`, `HIP_BORDER`: per leg one curve on the skin, the groin line, round the outside of the hip by rays from the hip's vertical axis, the buttock's line; on screen each one's longest run facing the eye, out to the outline (`curveRuns`), the region above: down from above the box to the runs, sideways from their outer ends, a chord between their inner ends), drawn as a crescent with `self: false` (shape.js, plan.js: the shape minus its `also` shapes only, no shift). The breast outline line's lower part is chosen by the outline's 3D surface normal (the eye's tangent plane), not the projected up (it flipped to the far edge seen from straight above; `LOWER`). OUTLINE MARKS (`outlineRuns`, `polylineSides`: view dependent, a line along part of a shape's outline on screen): with `CHEST[form].under.contour` (the female) the line under each breast is the lower half of the mound's outline on screen, over the body and on its silhouette alike, set just inside the outline (`outlineRuns` inset: the band's outer edge on it) (figure.js `body.outlineMarks`, from the torso outline last built for that projector; hidden where the nearer mound covers the farther one): it borders the breast from any angle, where the crease on the skin is hidden behind it. The armpit's run was dropped (2026-11-25: it crossed in front of the chest at some angles; to come back as a line of its own) |
| `src/illusion/blend.js` | `filletSides`: two convex outlines joined smoothly on screen (where they cross, a patch bounded by an ellipse arc tangent to both): the figure's waist and buttocks. Fast paths (2026-11-25): each loop is sampled once per frame (`loopSamples`, kept per sides array: a part meets several others, the outline marks read them too); inside tests on a loop (`insideConvex`) answer from a per-row span table [L, R] (L convex in y: the rows' chord is certainly inside, the neighbors' extended chords certainly outside) and take the exact even-odd test only in between (a pure interpolation erred up to a row near flat edges and turned fillets the wrong way); crossings are found where one loop's samples switch sides of the other (either loop: a thin overlap may hold no sample of one), then the exact segment crossing next to the other's nearest sample, not by all pairs of segments. Same outlines as before on 10362 of 10368 test views (the rest: sub-pixel grazes of far, tiny loops) |
| `src/illusion/illusionRender.js` | `buildIllusionFrame` (everything but drawing: shapes in draw order, shadows, sky terms, stats), `drawIllusion2D` (Canvas 2D), `drawIllusionOverlay` (Debug view and aim over a GPU canvas), `renderIllusion` = build + Canvas 2D |
| `src/gpu/backend.js` | `createBackend` / `bestBackend`: WebGL2 -> WebGPU -> Canvas 2D |
| `src/gpu/tessellate.js` | A shape's loops as stencil triangles (fan + exact curve triangles), the exact area tests |
| `src/gpu/plan.js` | A frame's plan for the GPU backends: entries, depths, groups of disjoint boxes, vertices, ground underlay |
| `src/gpu/webgl2.js`, `src/gpu/webgpu.js` | The two GPU backends (same plan and passes) |
| `src/shells/shell.js` | Shells: the store, `createShell`, cut helpers (`hemisphere`, `band`, `wedge`, `box`, `panel`, `plane`), `capRegion` (boundary of an intersection of caps on the unit sphere), `shellPieces`, `shellRange`, `joint` (ball + limbs, below), `jointOrder`, `tubeLight` |
| `src/shells/shellRender.js` | `renderShells`: the shells frame (`orderShells`, exact arcs, joint painting, strokes, the Debug view) |
| `tools/` | `render/illusionCheck.mjs`: the illusion renderer's regression check (NaN, ground under the eye, grass determinism, coverage, grid edits, night, all scenes; exit 1 on failure). Headless Node checks, grouped as `geometry/` (shape, outline, hull, orient, perspective, silhouette), `joints/`, `cones/` (cone, ellipsoid, host, split) and `render/` (trace, meshCheck, frameTime); run them from the project root (the root `package.json` sets `"type":"module"`, so no copy is needed; `trace` / `meshCheck` / `jointRef` take a copy of `src/` as their first argument): `trace.mjs` records the canvas calls over the orbit to diff two copies (`SPHERES=1` makes every node round), `shapeCheck.mjs` spheroid math, `hullCheck.mjs` ellipse capsule vs brute-force hull, `orientCheck`/`perspectiveCheck`/`silhouetteCheck` node ellipses vs the 3D body, `coneCheck.mjs` / `ellipsoidCheck.mjs` `hullCone.js` vs the sphere cone and a brute-force hull, `jointParity.mjs` the general joint ring with spheres vs the closed form, `jointCheck.mjs` its invariants and timing on squashed bodies, `jointSweep.mjs` frame-to-frame continuity of the demo's joint over the orbit, `jointRef.mjs` painted colors of a squashed V vs an exact ray cast of its flat solid (`STEP=4 node tools/joints/jointRef.mjs <dir> all 6 <png-prefix>` writes drawn | reference | mismatch images), `meshCheck.mjs` rasterizes the squashed meshes' fills in real frames and compares them with the hull of their node ellipses, `outlineCheck.mjs` the exact ellipse / outline / conic math against brute force, `hostCheck.mjs` `hostProbe` against a brute-force hill climb, `splitCheck.mjs` the uniform closed form and the numeric split ring against each other and the sphere closed form, `frameTime.mjs` ms per `render()` of the demo (`SPHERES=1`: all round) |

## Loading screen and precomputation (2026-12-02)
`index.html` #loading covers the page from its first paint; main.js runs each step behind it, named (`loadStep`): the renderer,
the model scene's precomputation (rig.js `precomputeRig`), the scene, then WARM-UP frames (`warmUp`: the model scene round the
feet at every detail tier, the meadow turning round the start; each waited for on the GPU) and puts the camera back. Measured
(Chrome, first frame at a view not used by the warm-up): model WebGL2 67 -> 5 ms, WebGPU 650 -> 15 ms (its pipelines compile on
first use); meadow 232 -> 93 and 764 -> 100 ms; the warm-up itself 0.15 s / 0.8 s (model), 0.6 s / 1.2 s (meadow). KEPT, model
scene: hull members inside the others at every pose left out (precomputeRig: the simple / morphing forefoot hull 17 -> 9, 11% off a
small foot's build; 0.4 s at load), and per rig the balls the simple skin uses (`lodBalls`: only those projected on a simple foot,
7%); both give the same outlines (popcheck, leak, texin, close unchanged). TESTED, NOTHING TO GAIN: the meadow's lazy caches (a
flight path flown again builds 19.0 -> 17.9 -> 16.7 ms a frame: its work is per view, not per patch); the skin table (Model scene).
FRAME REUSE (2026-12-02, model scene, Debug off; illusionRender.js `r.kept`, `keptMap`, MODEL_REUSE_PX 0.25 canvas px): each
rig keeps its last built skin (loops, texture bands, exempt hulls) with the ball / ring images it came from; a later frame projects
the images only, fits the 2D affine map carrying the kept centers to the new ones (least squares) and redraws the kept skin under it
while every mapped image's support (8 angles) is within the tolerance, the morph's detail has not moved it by more, and (with nail
lines) the view has not turned the toes' cut ends by more; else rebuilt and kept. Tone and fades are computed fresh every frame
(cheap), so no softening of the tone was needed. Measured (Node, 16 rigs, 30 fps flights, scratchpad flight2.mjs): fly-by 15.5 ->
3.9 ms (83% of rigs reused), far orbit 14.7 -> 5.3 (71%), mid orbit about -25..-45% (46-54%); reused outlines within 0.35 px of a
fresh build (p99 0.18-0.34: the tolerance plus the arcs' sampling). `modelReuse` (on, counts), `__rigs` for tools. A reused record
(`sk.reuse` { K, M }) maps its loops only when read (getters: Canvas 2D, tools); the GPU plan builds the kept skin's triangles once
per reference (`K.tris`, texture bands, exempt) and maps them (`mapTris`): no points made per frame. Plan JS (Node, 16 rigs) is
0.25-0.9 ms a frame either way: no measurable change there; the gain is in the build.
MINIMAL FOOT (2026-12-02, rig.js SKIN_MINIMAL, placeRig `minimal`): under 36 canvas px of foot length two hulls per foot (ankle +
leg border ring; heel, ankle and the FORE ellipsoid: the forefoot balls' box in the forefoot's frame); between 60 and 36 the simple
skin morphs into it (each ball slid and turned into its target, `minOf`), nothing pops (scratchpad minpop.mjs: 30 views and poses,
the switch bisected, 0.30 px^2 mean, 1.2 worst). Build (Node, 16 rigs, random views, no reuse): 0.44 -> 0.17 ms per rig, 20 -> 4
loops per rig; the morph band costs about 15% more than the simple skin.

## The leg (model scene, 2026-12-02..04: STYLIZED; rig.js)
The user: a detailed knee (condyles, kneecap, tendon, hamstrings) and a two-headed calf were too complex: stylized instead.
Turns run DEEPEST FIRST (rest-pose axes: the ankle turns the foot, then the knee the lower leg); `share` on a landmark / guide takes
that fraction of its parent's turns; precomputeRig ignores turns that move a pruned group rigidly (the knee's: 0.43 s).
- SEGMENTS (2026-12-04, rig.js `SEGMENTS`, the user's rule: each part FILLED SEPARATELY, split at the border rings, which part
  mostly convex shapes, so later each can wear its own color: clothes, socks; merging same-colored neighbors only as a speed-up
  and only if the fades stay per part): the shin (legBorder - kneeBelow, the calf), the knee (kneeBelow - kneeAbove) and the thigh
  (kneeAbove - thighBack: its top border is the ring the knee's squish shapes; 2026-12-06, the user: not the placeholder
  thighBorder, which stays only as thighBack's twin base and the squish's floor), per side, each its OWN SKIN RECORD in `skeletons` (`segment`, `color`, `depth` = its
  `parts`' centers' mean, `shading` from those parts, fades on its own outline only). Pieces (unioned nonzero, loops turned alike): `hull`, `between` [a, b] (the region
  between the pair's two drawn sides: illusionRender.js `pairPaths`, each side's whole path a -> b, through the contact patch
  when it wraps it; plus both parts' images; the pair's hull when it has no two sides), `patch` (the knee contact patch of that
  part). Segment pairs' sides are built with Debug off
  too (`r.segPairs`) and keep their WHOLE BEND at any size (scaled by the foot's detail, as the foot's lumps are, they straightened
  with Debug off, which always shows full detail: the fill changed with the Debug button); their balls are projected on simple
  and minimal feet. Reused with the foot (`r.kept.segs`, the same map).
  EACH FOOT ITS OWN PART too (2026-12-05, the user: every foot, shin, knee and thigh separate): the foot's pieces split by the
  side their tag names (illusionRender.js `feet`, `footNames` with `foot` set), each foot a record (`foot`: 'L' / 'R') with its
  own depth, tone, fades from its own center; `r.kept.feet` per side (the
  first foot's record carries the debug lines). Before, both feet were one record: one fade size and direction from a point
  between them, one tone, one depth, and the left ankle's blend band reached the right foot.
  The KNEE is ONLY its two rings and the lines joining them (2026-12-06, the user; a `between` piece of its one pair). The KNEE PIT (where the thigh's
  and the calf's sides wrap the contact patch, the knee stops at the line between the rings) is filled by each
  part's `patch` piece: the HULL of its own knee ring and the patch (2026-12-06), whose sides are exactly its straight runs from
  the ring to the patch, so each part reaches its own lines with nothing from the other. REMOVED the same day: `pit` quads between
  the thigh's and the shin's runs, filled by both: each needed the other part's runs, which a CHART job builds apart (in the shin's
  job the thigh's ring may not be in front), and every fallback (made-up runs, the other line's ring end) drew wedges of the other
  part's tone or gaps at some view. Tried and dropped before: the knee's hull with the whole patch (poked out past the rings, bent
  128), then with the runs' ends (reached up the thigh, bent 160 seen from the front).
  THE PATCH HAS ONE OWNER (2026-12-06, the user: both parts filled the patch's image, so which showed there flickered with their
  draw order; parts must not overlap so the order never matters): the part on the EYE's side of the patch's plane (illusionRender.js
  `ownsPatch`, as the border rings' order). The other stops on the patch's arc facing it: its `patch` piece is the hull of its knee
  ring and the patch MINUS the patch's image (the patch's arc on the hull replaced by its other arc, `innerArc`), and its paths
  through the patch go round that arc instead of across it. Of the patch image's two arcs between the same ends, the one on the
  patch's arc FACING THE EYE (`frontShare`: projected samples of the 3D ring, its outward in-plane normal toward the eye, as the
  border rings); picked by which arc's middle lay nearer the middle of the two parts' centers on screen, the thigh took the far arc
  (bent 106, pos -42, 145, -32, yaw -315, pitch -62). Debug draws the patches as the border rings: solid front arc, dashed back.
  THE PATCH'S IMAGE IS CUT OUT OF EVERY CONVEX PIECE of the part not owning it (2026-12-06, bent 109, pos -49, 148, 3, yaw -2,
  pitch -58: the thigh's knee ring image overlapped the patch's, so the thigh, filling its ring's whole image, covered the patch
  and ended on its ring's far arc). Every piece is a hull of WHOLE images, so its outline follows whichever arc lies outermost on
  screen, far arcs included; nothing picks them, only cuts keep parts apart. `convexMinusEllipse` (illusionRender.js: exact edge /
  ellipse crossings, the ellipse's own arcs inside, a loop holding its center halved first; the cut shrunk by 0.1 px so the patch
  piece's shared arc is not ON it); `between` pieces are left alone (their paths go round the patch; the general polygon boolean,
  geometry.js `subtractPolygon`, traced the patch as a loop of its own when a path ran within 0.1 px of the cut). OPEN: the thigh's
  knee ring image reaching past the patch into the shin (bent 107, pos -40, 138, -5, yaw 0, pitch -55, right knee: a thigh wedge).
  A THREE-PART PAIR'S FILL IS ITS OUTLINE (2026-12-06, illusionRender.js `pairOutline`): each edge of the hull of knee ring, part
  and patch as its drawn line (direct side, curve to the patch, run), consecutive lines joined round the image they meet on (its
  hull arc; the patch's eye-facing arc for the part not owning it). The `between` fill of exactly two paths fell back to the pair's
  hull whenever there were more: the patch, wider on screen than the calf, stuck out past it twice, three patch - calf edges, every
  curve unfilled (bent 128, pos -43, 165, -1, yaw -6, pitch -55, zoom 1.35). Pairs without a patch keep the two paths. The owner changes only seen edge-on (the image a line). A side
  through the patch takes as its run the RING - PATCH EDGE OF THE SAME THREE-PART OUTLINE (its neighbor at the patch) when there is
  one: by the normal alone (within RUN_SAME) a run 65 degrees off was missed (bent 122, pos -39, 150, 30, yaw -45, pitch -52), the
  path began on the patch and the thigh's fill closed with a chord from its knee ring across the patch, on no drawn line.
  ORDER AT THE BORDER RINGS (2026-12-05, the user: the border between two parts is the ring's half IN FRONT, toward the eye;
  illusionRender.js `ringOrder`): the region inside a ring's image belongs to the part on the EYE's SIDE of the ring's plane (a
  ray through it meets the surface before crossing the ring), so that part is drawn over its neighbor (both fill the ring's
  image): its far arc lies inside its own body and the seam shown is the near arc. Per ring (SEGMENTS ends / next, the foot at
  the leg border) the pair's depths move to their middle, the eye's side nearer, when the other way round; repeated along the
  leg (a chain, no cycles). Sides from the center farther off the ring's plane (a straight knee's center is on it). Before, by
  the parts' own mean depths, a bent knee (98, from in front and below) was drawn over the thigh and the thigh ended at the
  ring's back half.
  Canvas 2D draws skins farthest first; the GPU plan places each by its depth. EACH PART SHADED ON ITS OWN (2026-12-06, the
  user: rendered exactly as if the other parts did not exist, to design the borders again from the ground up): one flat tone
  and one fade size at its own parts' center. BORDER RINGS GET NO FADE (the user): its fades are measured against its own outline
  plus, past each of its border rings, the ring's straight continuation away from the part (illusionRender.js `extOf` /
  `bordersOf`: the hull of the ring's image and its image moved RING_EXT 0.06 body heights along its axis; a segment's `ends`
  from its parts' center, a foot's leg border from its ankle; or TOWARD THE NEIGHBOR's center across the ring when that lies
  farther off the ring's plane (`neighborOf`; 2026-12-10, the user: at knee flex 0 the bands glowed round the knees: the straight
  knee's center lies on both its coincident rings, both continuations went one way and its fades saw an open edge on the other)), made from the ring alone, no neighbor's shape. REMOVED then (in
  git history, commit 6fe23b8 and the uncommitted work after it): the neighbors' hulls past the rings (rig.js SHADING / SEGMENTS
  `exempt`), the neighbors' (and their neighbors') fills in the fades' outline, the tone GRADIENT between a
  segment's end rings (plan.js pushBox `grad`), ring CROSS-FADES (RING_BLEND, RING_SAME, the GPU's FADE_RINGS tiles), the fade
  size running between the end rings, and the CORNERS (a neighbor's fade radiating from where its edge meets the ring, combined
  by the larger; FADE_SPOTS, Debug's green circles). Why they did not work: nothing blended ACROSS a border: each part's fade came
  from its own edges only, so a fade along the thigh's edge stopped dead at the ring wherever the knee had no edge there (the knee
  pit: the knee's open edge lit, the thigh's and shin's covered edges not), and the corners only patched the edges' ends with
  round spots. Idea floated, not built: one fade per leg against the whole leg's outline (no edges at the rings), each part
  showing its piece of it. Known: seen from behind
  with the knee bent far, a calf - knee side ending at the patch with no curve on to the calf falls back to the pair's hull.
- BUILD (2026-12-04, rig.js `BUILD`, `BUILD_RANGE`, placeRig / buildModelScene `build`): customization, each key scaling its
  joints' ball radii (read through placeRig's `rOf`), clamped; 1 the average. `thigh` [0.8, 1.2] scales the hip's ball, which sets
  the thigh's top. The average was made about 10% slimmer (hip r 0.045 -> 0.0405, then 0.039 on 2026-12-09 with THIGH_BEND -20 -> -10: widest at the top, mid-thigh about 48 cm round; the old thigh, possible but well above
  average, is about 1.11). Measured (knee 0 and 160, front / back): top ring r 5.6 / 6.7 / 7.7 cm at 0.8 / 1 / 1.2, the inner
  curves 16 / 8 / 2 mm apart, no NaN. Past 1.2 the top ring itself nears the body's midline (at 1.25 the inner curves came within
  0.6 mm).
- LEG OPENING AS THE THIGH'S TOP (2026-12-09, a proposal, rest pose; the lower torso's debug rings, rig.js RINGS `waist`, `legOpening` (planar `ellipse` rings), RIG `cheek` (ellipsoids, `axes`)): `thighBorder` and `thighBack` REMOVED; the thigh (SOLIDS, SEGMENTS) and CLEAR use `legOpening`, a tilted ellipse carried by the pelvis (`thigh: true`: `back`, `outward`, `base` = its radius: CLEAR never flattens it, the calf takes the whole squish). The two bullets below describe the removed rings. The hip ball is removed (2026-12-09): `build.thigh` scales nothing now. Plan: the pelvis keeps the opening, the thigh a copy, coincident at rest, a hip sweep between (as the knee). HIP FLEX (2026-12-09): the hip turns the whole leg (`flex`, -20..120); the CHEEK (child of the hip, `share` CHEEK_SHARE 0.45, its ellipsoid axes turned with it, `frames`) rolls down under the hip as the leg rises; the leg opening turns by the same share about the GROIN CREASE (its front point to its crotch end, `follow`): the groin V and the crossed lines stay put, the cheek stays 3 mm or more above the opening's plane at every flex (cheek raised 0.532 -> 0.54 for that). Core lines (SOLIDS `core`): `hull` sides (edges of the hull of the waist and both openings, bent outward) and the openings' crossed inner tangents (the groin X). CHEEK LINES (2026-12-09; the user: the cheek ellipsoids are targets for blue lines, not 3D halves: a half-ellipsoid outline with a cut ring was tried and removed): SOLIDS `cheeks`, waist - cheek and cheek - leg opening, both sides. RING FRONT ARCS (2026-12-09): `ellipse` rings are stored by their PRINCIPAL axes (the renderer's in-plane normal u c / |u|^2 + v s / |v|^2 needs u, v perpendicular: the conjugate a, b put 7% of the openings' samples on the wrong side); a ring with `axis` (the body's way through it; the opening: the thigh's rest axis, turned by `follow`) takes the SKIN normal, the in-plane one with its part along `axis` removed (illusionRender.js `ringNormal`, borders, bands, patch arcs): seen from above and behind (nearly along the slanted plane's normal) the in-plane test moved the front arc's ends up to 46 degrees of ring per degree of orbit, now 2-4. CHEEK_YAW 15: the cheeks splay seen from above (`yaw` on an ellipsoid joint), still touching at one point on the midline. MIDLINE (2026-12-09; each side its own part, the midline plane their border): RIG landmarks `waistFront`, `waistBack` (the waist ring's middles), `crotch` (where the groin X crosses seen from the front: 0.4875 up, fwd 0), POINTS (`point`: radius 0, the image a zero-size ellipse, which hullSides and ellipsePoint take as the point; not drawn; tiny balls first, whose lines had two sides 3.5 mm apart and jumped between them); SOLIDS `cheeks`: waist - cheek its outer side only (`outside`: away from the other cheek), waistBack - cheek its side facing the other cheek (`toward`, new: the opposite pick), cheek - opening both; The groin X is now per side through the CROTCH point (each opening's two tangents from it: from the front exactly the X, from any view meeting the midline's end; the X's crossing drifted off it). The front midline is a fixed 3D quarter ellipse (rig.js MIDLINES `midFront`: waistFront down to crotch, a rational quadratic Bezier in the midline plane; its image an exact conic arc), not a pair line; the cheek pairs draw both sides (picks by the other cheek's place on screen flickered).
- HIP (2026-12-03): a PLACEHOLDER ball `hip` (r 0.039 x build.thigh, off the pelvis at 0.53). RINGS
  `thighBorder`: across the thigh just past the hip ball (`above` + `gap`), on the cone of the hip ball and the knee's width
  (`towardR` 0.028). `thighBack`: a TWIN ring (`twin`, `grow` 1.25: in the border's plane, grown, moved back so the two share their
  front point; stores `back`, `side`, `outward`, `base`): the thigh thicker behind the bone. Moved DIAGONALLY (2026-12-04, `out` 45
  degrees back and outward: it touches the border at its front-inner point; turned FURTHER outward, up to 90, when its inner edge
  would come within MID_GAP (0.0025 body heights, about 4.4 mm) of the body's midline: thick builds): as a plain twin its inner
  edge was 4 mm past the midline (the thighs overlapping 8 mm at rest); at the old size 45 degrees left it 3.3 mm short of it at
  every knee flex (the knee squish's sideways spread goes
  OUTWARD only, inner edge kept), back bulge 7.4 mm (was 10.4). `base`, the squish's floor: the length at which its back end meets
  the border's. Decided (2026-12-04): all the leg's big turns (twist, abduct, flex) will live in the HIP, so thigh contacts are
  only there; a general soft-contact system (parts squished against planes: floor, seat, each other) was discussed and NOT built:
  it needs 3D carriers (the thigh's bulge is only bent screen lines).
- THIGH (SOLIDS `thigh`): thighBack - kneeAbove, both sides curved OUTWARD (`THIGH_BEND` -10, `proxy`): fuller above, tapering in.
  The side facing the OTHER thigh curves LESS (`innerBend` -7, 2026-12-04; illusionRender.js `bdOf`; passed through the mirrored
  copy in placeRig): its bend blends from `bend` to `innerBend` by how much the side's plane through the eye (`outlineFacing`) faces
  the ring's inward direction (-`outward`) IN 3D, so it never switches between views (2026-12-06: measured on screen, the inward
  radius's image over the ring image's long semi-axis, it fell from 0.60 to 0.14 as the eye, just under the thigh's top ring, tilted
  from pitch -30 to -45 (bent 47, pos -43, 121, -2, yaw 1): that image grew from 717 to 5840 px and the inner sides bulged into
  each other). Measured from the front / back (knee 0 and 150):
  at -20 and -10 the two thighs' inner lines cross, -8 leaves 2 mm, -7 about 3 mm, 0 (straight) the rings' 6.6 mm gap.
- KNEE: no ball (removed 2026-12-03); FLEX -5..160 about the side axis through its center. Two HINGED rings (`hinge` + `front`,
  `hingedRing`: an ellipse from the hinge H (its back) to the front F, `width` 0.028 across): `kneeAbove` (front `kneeFrontThigh`,
  carried by the thigh) and `kneeBelow` (front `kneeFrontShin`, by the shin), both hinged at the guide `kneePit` (the back of the
  old knee ball), which turns by KNEE_PIT_SHARE 0.5 of the bend: on the bent knee's middle, so the two rings open at the front by
  the whole bend and pancake alike (never cross). SOLIDS `knee`: the two rings JOINED BY CURVED LINES (2026-12-09, the user: no
  in-between rings; it was the hull of 16-256 swept rings): a `both` pair with `bend: 'flex'` (illusionRender.js `flexBendOf`): the
  side facing the knee's front bends OUTWARD by half the flex x |V . hinge axis| (the whole of it seen from the side: about a
  quarter circle at 90 degrees; flat from the front or back) x its facing toward the knee's front (ramped over FLEX_RAMP 0.3: the
  pit's side straight, no switching); its ends turn up to FLEX_TURN 80 degrees (bentSide `maxTurn`, not cut by the line's length).
  Exact ellipse arcs (bentSide). Checked: 544 bent sides over 300 views, none fell back to straight. Straight, nothing shows.
  JOINED TO ITS NEIGHBORS' OUTLINES (2026-12-10, the user: at pos 6, 81, 36, yaw 259, pitch 3, knee 87 the kneecap's line met
  the leg's outline with a bump, the ring's tight arc showing between the knee's end and the thigh's / shin's; then: the outline
  lines come first, and nothing may wobble as the eye moves). illusionRender.js `freeArc`: per border ring, the arc of its image
  left uncovered by the neighbor part's pieces as its fill builds them (hull pieces: the image's arc on the hull; `between` pairs:
  the arc between the two paths' ends whose middle is outside the pair's fill loop; `patch` pieces: their hull with the ring),
  intersected: the part's outline leaves the ring at its two ends. `joinSide`: going round with the normal angle increasing (hullSides:
  edge i -> j), the knee side passing A -> B ends on A at the arc's start and on B at its end (the other side the reverse); each
  line there runs along the outline's direction (-sin t, cos t), so the join is tangent continuous; the curve is the cubic with
  both tangents (lengths L / (3 cos^2(phi / 4)): a circular arc's for a symmetric turn), as conic pieces (conicFit). A tangent
  pointing into the leg (the knee pit) loses that part (outward = the travel direction turned -90 degrees: by the side's own normal
  it flipped, 50-100 px jumps): the side runs straight into the crease. The knee's solid is built last (`solidsOrd`); with no free
  arc (a chart job building the knee alone) its own turned ends. Tried and dropped: picking one neighbor line per side (nearest end
  normal, a direction test, matching each pair's lines to the knee's sides): the calf's two lines can end on one side of the ring
  and the picks flipped (80-150 px jumps over 0.3 degrees of orbit). A `between` piece's free arc is read off THE LOOP ITS FILL
  USES (`freeIn`: the pair's three-part outline, else its two paths closed across the images, else the pair's hull): the loop's
  points on the ring's image cut it into stretches, the free one the longest whose middle, just outside the image, is in neither
  the loop nor the other image (2026-12-10, the user: a sudden jerk near flex 157; it was read off the two paths, or the pair's hull
  when there were not exactly two, while the fill used the three-part outline: the calf pair's paths went 2 -> 5 and the knee's
  ends jumped 20 degrees). The stretch's middle is taken ALONG THE IMAGE (its own parameter, `ellipseParam`), not by normal
  angle (2026-12-10, the user: at pos -19, 103, -112, yaw 85, pitch -16, flex 99 the kneecap's blue line vanished: kneeAbove
  was 2 px thick, its normals crowd at the tips, the normal-angle middle fell on the pit tip at the thigh loop's corner, both
  stretches read free, the longer (thigh-side flank) won, and the front side ran from the knee's front to its pit). The free arc
  is ALL BUT THE LONGEST COVERED stretch (the part's body side, by length along the image), covered gaps between spanned (2026-12-10,
  the user: at pos -57, 186, -14, yaw 2, pitch -70, flex 103 one knee line per knee was missing: seen from above the contact patch
  stuck out past kneeAbove, the thigh's outline went round it, the free side split in two, the longest FREE stretch ended at the
  patch mid ring and the knee's side ran across the knee).
  KNEE SIDE THROUGH THE PATCH (2026-12-10, the user: pos -58, 222, -64, yaw 52, pitch -56, knee 126, one knee line "in the
  middle", a triangle gap): seen from behind and above, the contact patch lies across the knee and its end sticks out past both
  knee rings; the thigh's and calf's outlines come off the patch by straight runs to their knee rings, and joinSide's cubic joined
  the runs' ring ends straight across, leaving the triangle (patch end, two ring ends) to no part. When BOTH ends of a knee side
  are the ring ends of runs from the same patch (paths tagged `via` where the runs are built), the side is: ring A -> patch (the
  thigh's run), the patch's arc round its end (the short way), patch -> ring B (the calf's run): the knee fills up to the crease's
  end and its line lies on the neighbors' lines. Also `hullSides` drops a TOUCHING PAIR (`dropTouches`: zero-length edges i -> j, j -> i at one point,
  within 0.01 px): the knee's rings share their hinge point, seen from behind both outlines are tangent there and rounding gave
  the hull two extra edges on every other flex step (the knee drawn with 4 sides, 100 px flicker). Checked (Node sweeps, 400
  steps each, yaw / move / orbit at flex 30, 87, 140; flex 140 - 162 from 7 views): no jumps of the knee itself. LEFT (the shin's
  own routing, pre-existing): seen from behind (e.g. pos -70, 85, 12, yaw 0, pitch 0, flex 140, 142.7, 154.9) the calf - kneeBelow
  side switches between the direct side bent OUTWARD (KNEE_CALF_BEND) and the route through the patch (straight run + curve) when
  the patch crosses the STRAIGHT hull line; the bent side bulges past that line, so the routes differ there and the shin's
  outline snaps 6-19 px (the knee follows it).
- CALF: ONE ball (r 0.026, about 9 cm) at the back of the shin's upper third, a little inward, carried by the knee. SOLIDS `shin`:
  calf - kneeBelow both sides curved OUTWARD (`KNEE_CALF_BEND` -20, the swell), calf - legBorder both sides bent INWARD
  (`CALF_BEND` 20, the Achilles taper), kneeBelow - legBorder both sides (the shin's front). Each leg part ends on its own ring.
- CLEAR (2026-12-03, rig.js `CLEAR`, `clearOf`): the calf and the thigh kept off each other as the knee bends, an ILLUSION (nothing
  cut in 3D), solved once in the knee's bend plane (seen exactly from the side). Both straight back lines start at the knee pit H
  (the thigh's to its back ring's back end, the shin's tangent to the calf); the CONTACT LINE M is their BISECTOR (each part half
  the room, no priority). One SHARED PROXY P on M (both parts' last straight point: they touch; each part's bent curve runs on from
  it, contact ending where its straight line from P makes its bend's angle with M, up to the calf's foot on M). A part past M
  FLATTENS onto it and spreads sideways: the calf to s = (d + r) / 2 (far side kept), down to `min` 0.25 r, across r (r/s)^0.75,
  along M r (r/s)^0.25 (stored as `axes`); the thigh's back ring shortened front to back (front point kept), wider R (R/a)^0.5,
  down to its FLOOR (the border ring inside it: no gap left between their backs). Past the floor M turns about H toward the shin
  and the calf's center is PUSHED toward the shin (the shin's whole shape flattens). A flat CONTACT PATCH ring (`kneeContact`, in
  the contact plane from H, grows as they flatten) is wrapped by both outlines, so their lines agree from any view. Stored as
  `clear` { toward, patch, back, axis, legBack } on the calf ball and the thigh's back ring. WHICH LINES WRAP THE PATCH
  (2026-12-04, illusionRender.js `viaPatch`): a side of the pair (calf - kneeBelow, thighBack - kneeAbove) runs through the patch
  when outlineFacing(side, W) + V . legBack > 0: W the part's own back in the bend plane (square to its axis, on the knee pit's
  side, no part along the knee's axis), V toward the eye, legBack the THIGH's back for both parts. From the front (within about
  40 degrees) all four lines go to the knee rings, from behind all four through the patch, from the side the back line through
  it; they change over near 45 degrees. AND only where the patch STICKS OUT past the side's direct line (the patch image's support
  at the side's normal beyond the line's, by 0.25 px; 2026-12-04): seen from above-behind (pos -41, 168, -49, yaw 22, pitch -48)
  a patch 6 px inside the outline made the line dent in to it, and at 140-160 degrees the other side scored 0.01, flipping; where
  the patch just touches the line both routes coincide, so that change cannot snap. NOW THE STICKING OUT ALONE (2026-12-05): with the facing as well, a patch past the
  thigh's line (bent 108, pos 65, 75, 39, yaw 212, pitch 9) was wrapped by the calf only and the thigh's line passed it by; the
  facing could also switch while the patch stuck out (a snap). THEN (2026-12-06) the sticking out AND the side facing the leg's back in 3D (outlineFacing . W > 0,
  no eye term): by the sticking out alone the thigh's OUTER line took the patch seen from above (bent 160, pos 44, 84, 29, yaw
  192, pitch 33). A side through the patch also needs a common tangent of the patch and the part on it, else it is the direct
  side (bent 152: the calf's curve was drawn but its fill fell back to the pair's hull). THREE-PART SIDES (2026-12-06, bent 131 seen from above, pos -32, 183,
-11, yaw 1, pitch -69: gaps, no calf line on one side): the sides are now the edges of the hull of the knee ring, the part and the
patch (illusionRender.js `patchOn`): ring - part a direct side; patch - part through the patch (the ring's run, then the curve),
unless it faces the leg's front and the pair has a direct side there; ring - patch the run alone when the part is hidden. The facing
is against the part's own back OR the LEG's back (`clear.legBack`, the same for both parts): by the own back alone the thigh routed
a side the shin did not (then a knee pit quad was missing), by the leg's back alone the calf reached the patch in far fewer views (134 -> 16
of 72 at bent 131). Before, the pair's own two sides were each routed: with the knee ring inside the calf on one side both lay on the other,
both went through the patch (one fill a sliver), and where the patch stuck out past the calf nothing was drawn. A knee ring's run to the
patch is drawn whenever it is an edge of the three-part outline (it was only when the part was hidden: the shin's line was missing
there and the thigh cut the shin). DEBUG: each part's outline dashed in its own color (`PART_DASH`, `unionOutline`: the union of its
fill pieces; foot yellow, shin cyan, knee magenta, thigh orange). Tried first: the one side most along `toward` on screen (flickered from the front and
  back), the facing alone (from the front the outline's planes barely lean front or back: its sign followed where the leg sat on
  screen), the shin's own back for the eye term (bent far it points forward: the calf took the patch from the front).

## BORDER BANDS (the green: temporary, model scene, 2026-12-06; illusionRender.js `bandsOf`, `distanceLoops`)
Per border ring, the region within w of its FRONT ARC on screen (the user: only the part of a ring facing the eye matters), round
ends, its contour by marching squares (offset lines folded: w is about the ring's own size on screen), then blurred (sigma
narrowed by BORDER_SIGMA, w = BORDER_BAND sigma: the border line fully green, the parts' tones hidden there: SEAMLESS). The blur
falls off alike in every direction (the user: skin leaving the border diagonally must be green too). Tried and dropped: square
ends (cut along the edges), the skin within w along the leg (the ring moved -w / +w, their front arcs joined: straight along the
leg only, and its far edge lay about on the ring's drawn back arc). Each contour segment's direction comes from the cell's CORNERS (the line through its two edges' middles; 2026-12-06: a sample beside the
segment fell on the wrong side where the contour passed through a grid node, the loop broke into pieces and the thigh's top band
flickered with the camera; random arcs: 85 -> 3 of 4000 bands with stray loops, the rest real holes or undersampled hairline bands). The contour's cells only find the loops: each is resampled
and snapped onto the exact distance w (smooth, not polygonal). COLOR (2026-12-06): between two parts of the same base color the
MEAN of their flat tones (each by its own light / eye angle, not their fades), so the border shows one color and each part fades
from it into its own tone; different base colors keep the green for now. A PART'S BANDS DO NOT OVERLAP (2026-12-06): each is only the skin nearer its own front arc than the part's
other border arcs (`distanceLoops`' `others`, cut along the bisector, not snapped there). A PART COLLAPSING ON SCREEN (`settle`): per
segment with two colored borders, the two bands' colors move to their mean as the front arcs come together (0 on one line, full from
2 w apart, smooth): at bent 47, pos -43, 121, -2, yaw 1, pitch -40 the knee's two front arcs lay on one line, the knee hidden, and the
thigh (in the thigh - knee mean) met the shin (in the knee - shin mean) with a seam of half their difference. The parts' dark / light EDGE fades are not adjusted at the
border (2026-12-06, the user: the mismatch is barely visible; perhaps later, as a "high definition" setting only).

## EXACT LINES AND FILLS (2026-12-09, the user: never polygonal; smooth lines are the priority)
The model scene's skin and lines are ARC PATHS (geometry.js "loops with elliptic-arc edges": a point may carry `arc` { c, U, V,
t0, t1 }, the exact edge into it; a loop's first point's arc is its closing edge), drawn exactly: Canvas 2D `tracePathArcs`
(ctx.ellipse, `canvasArc`), the GPU's CURVE TRIANGLES (plan.js `loopTris`, as tessellate.js; the WebGPU atlas mask discards outside
the unit circle, `fsMask`). Made exact: `hullLoop` (tangents straight, the stretches round an image its own arc; `hullLoopSampled`
kept only for the old green envelopes), `bentSide`, the toe webbing and pads' curves (`conicPath`: a rational quadratic Bezier
with w < 1 IS an ellipse arc, `conicArc`), the patch's inner arc and the pair outline's joins (`ellArcTo`), the midline (a 3D conic's
image: control points projected, weight w z_X / sqrt(z_A z_B)), the knee patch cut (`loopMinusEllipse`: the arc boolean
`subtractPolygon`; the cut's vertices on its SHORT axis, since the halving line runs along its long axis: vertices on it made
degenerate crossings and stray pieces), the debug border arcs (between the front / back changes on the ring's exact image), the texture bands' round ends (bandLoop:
half circle arcs), the knee's curved sides (bentSide, see THE LEG). Carried
exactly: reuse (`mapArc` under the affine map, `revPath` when it flips; on the GPU plan.js `mapTris` maps the cached triangles' x, y and
KEEPS their u, v and mode: zeroing them turned every reused arc into a polygon whenever the camera stood still), charts (`chartMap`: an arc whose whole ellipse stays in
front maps by `homographyEllipse`; else that arc is sampled), orientation by the exact area (`loopArea2`), boxes with the arcs'
bulge (`pathBox`). Reverse paths ONLY with `revPath` (it moves each arc to the point it now leads into). A whole ellipse is a loop of TWO points (two half arcs): test loops with `okLoop` (3+ points, or 2 with an arc), never `length > 2` (that dropped every single-image piece, the calf's own circle among them: a chunk missing from the shin).
CONIC EDGES (2026-12-09, the user: every curve a formula; geometry.js `bez`): a point may carry `bez` { x, y, w }, the edge into it
the rational quadratic Bezier (previous, control, point), weight w > 0 (w < 1 made as an `arc` instead, `bezEdge`; 1 a parabola, > 1
a hyperbola). Area closed form (`bezSegRatio`), reversed by `revPath`, mapped affinely (control point) and projectively (chart:
homogeneous control points, the weight times the control point's depth over the ends'). GPU: one CONIC TRIANGLE (prev, control,
point; plan.js `loopTris`) with u, v its barycentric b0, b2 and mode 2 + 4 w^2; the shaders keep b1^2 <= 4 w^2 b0 b2 (WebGL2
alpha-to-coverage from its distance, WebGPU per sample, the fades' atlas mask alike). Canvas 2D (no rational curves): halved until
each piece is within 0.01 px of a plain quadratic (`traceBez`). The booleans take lines and arcs only (`unBez` flattens within 0.01 px:
a fallback, no conic reaches them now). HOMOGENEOUS CONICS (`homRuns`, `homPaths`, `arcHom`, `bezHom`): a 3D circle arc or conic,
or a 2D one under a homography, as control points [X, Y, Z, W]: cut EXACTLY where its depth reaches a limit (a quadratic's roots),
each part a conic edge (halved while its middle control point is not in front or its weight passes 8). Made exact with them: circles
and rings crossing the eye's plane (Debug curves, the border arcs' fallback), the midline seen past the eye's plane, a chart's arc
or conic reaching the clip (chartMap: `keep` points on the clip, never cut again). The nails: the free edge's drawn part is one
parabola (the stretch's control points by blossoming, plus the linear shift: a parabola again), the edges' bands are exact straight
lines (a 3D line's image is straight and its px per unit affine along it). FITTED (no closed form; tangent continuous, no corners):
`conicFit` (each piece the conic with the curve's ends, end tangents and middle point, exact for a conic, halved while a quarter point
is off it by over SMOOTH_TOL 0.05 design px, by its implicit distance): the free edge band's offset sides (`curveBand`). Still
sampled: the blurred band masks (their raster is blurred), the debug union outline's dashes (`flattenPath`). Checked (scratchpad arcs.mjs, 160
views, charts, Debug on / off; reuse.mjs): every arc starts at its previous point and ends at its own (1e-6), the GPU triangles'
winding area (conic triangles by `bezSegRatio`) equals each loop's exact area (float32 rounding only), texture bands too.

## BORDER BANDS PER PIXEL (2026-12-09; illusionRender.js `borderBands.pixel`, plan.js BAND_STRIDE, webgl2.js BAND_FS, webgpu.js fsBand)
The green border bands are no longer masks (marching squares, atlas raster, blur): each band entry carries its front arc EXACTLY
as the ring's image in its own angle, screen (H0 . v, H1 . v) / (H2 . v), v = (1, cos t, sin t), t in [t0, t1] (arcOf `H`: camera
space is linear in v; any ring: wholly in front, crossing the eye's plane, its center behind the eye; the arc's ends kept within
CLIP_VIEWS 3 view widths of the view), the part's other border arc and w, sigma; the fragment shader takes the distance to the arc
(sampled 17 times, the nearest refined by Gauss-Newton; a closed form of an ellipse's nearest point failed on edge-on knee rings), the band blurred
in closed form (Phi((w - d) / s) - Phi((-w - d) / s)) times the cut along the bisector (Phi(x / s), x = (d' - d) / |grad d' - grad d|).
Drawn in the fades' groups (G.bands). Until 2026-12-10 an ellipse fit, only when the whole ring was in front (else the masks), and no
band once the ring's center was behind the eye. ORDER AND COLOR (2026-12-10, the user): a part's bands come LAST, over its own dark / light fades, and each band
is the weighted MEAN OF THE PARTS IT JOINS AS RENDERED at each pixel: per part its tone, then its dark fade, then its light fade,
read from that part's own atlas tiles exactly as the fades are (plan.js band RECIPES: RECIPE_W rgba32f texels a row per band, one
row id per band vertex; webgl2.js / webgpu.js `bandColor`). At the border line the band is opaque and both sides show the same
mixed color (seamless), and a fade crossing the border blends into the neighbor's over the band's width instead of stopping at the
ring. The mix (illusionRender.js arcOf `bd.mix`: names -> { w, tone }) is 0.5 / 0.5 between two parts of one base color; `settle`
averages the WEIGHTS as it did the colors (a collapsing knee's bands mix three parts). A part's fade tiles are widened to cover every
band it is mixed into (plan.js `reach`): on the neighbor's side its mask is its ring's straight continuation (`extOf`, RING_EXT,
which reaches past the band). A part not built this frame enters with its flat tone, no fades. Each part's share is weighted (2026-12-10, the user: a light fade on the knee
ending on an almost straight line, past where fades reach; pos 45, 99, -53, yaw 131, pitch -10, zoom 1.82, flex 96) by its PRESENCE,
its sharper fade mask at the fragment itself (a band reaches past its parts' outlines, where a part's mask is 0 and its fades showed
in full, ending on its outline's line), and by its SIDE of the front arc (`side` in the mix, +1 left of the arc's increasing angle:
the part on the eye's side of the ring's plane covers the ring's image, so it is on the arc's inner side; a part `settle` brings
from the other band takes the collapsing segment's side): Phi(side x signed distance / (w / 2)), the distance along the arc's normal
at its nearest point. So the band is a CROSSFADE, even on the border, each part fading out on its neighbor's side, where it is only
extrapolated (its ring's straight continuation, whose sides drew lines of fade). Tried: reading the parts at the arc's nearest point
(constant along its normals: fans and rings); a longer continuation (no change). (Before: bands first under the fades
for a day, which then ran on over the border's flat mean; before that, last with a flat tone, erasing the fades near every ring.)
NOT a fade mask per body (the user: flexed parts have
different, even opposite fade edges, and fades must tell apart parts that partly cover others at joints). Within 42 / 255 of the mask path except a softer falloff near the knee's
middle (the user: differences are fine, the masks were bugged near the borders). `borderBands.color` forces a color (tools).
BUDGET (headless Chrome, one rig at the knees, Light on, `modelBench.mjs --target=90 --bands=mask,pixel`, two runs each, ms):
WebGL2 backend 3.9 -> 1.8 (220 px), 3.2 -> 1.6 (110), 2.4 -> 1.3 (45); totals 16.0 -> 14.0, 13.5 -> 12.4, 11.0 -> 10.2. WebGPU
backend 3.6 -> 1.8, 3.3 -> 1.7, 3.1 -> 1.4; totals 14.2 -> 12.3, 13.7 -> 12.4, 13.2 -> 11.0. The masks' CPU alone (Node, 14 bands)
1.4-2.3 ms a frame. A formula OUTLINE still masked and blurred (not built) would replace it by a conic offset fit (0.2-0.4 ms, plus
booleans for the cut) but keep the atlas raster and blur on the GPU.

## LEG DETAIL TIERS (model scene, 2026-12-06; rig.js `SEG_DETAIL`, SEGMENTS `grow` / `simple` / `shrink` / `minimal`)
As the foot's (SKIN_DETAIL / SKIN_MINIMAL), keyed per side by the SHIN's length on screen (knee - ankle, canvas px; `r.legPx`):
FULL from 120 px (the pieces, the pairs' bends x d); MORPHING 120 -> 40 (bends turned toward straight, the shin's `grow` hull: a
ball sliding from kneeBelow's center to the calf, size t = 1 - d); SIMPLE under 40 (hulls: legBorder + kneeBelow + calf, calf +
kneeBelow + patch; the thigh thighBack + kneeAbove + patch; the patch still cut out of the part not owning it); MINIMAL morph 30 ->
16 (the calf slides onto the leg border - kneeBelow axis and shrinks, the knee contact patch shrinks into its start H); MINIMAL under
16 (each part the hull of its two border rings). No pop: switch bisected, simple 0.12 px^2 mean, minimal 0.01 at fine sampling
(scratchpad legpop.mjs). Debug forces full. Reuse (`r.kept`) also checks the leg tiers.
OPTIMIZED (2026-12-06): border band masks are LAZY (built when a fade reads them: none with Light off or fades too thin), the band
contour grid coarser (STEP max(1, w / 10), arc samples by length / w), `exempt` lazy; the GPU plan's band fades cover only their
band's box plus the blur's reach (they covered each leg part's whole box) and their atlas tiles likewise; fades are still GROUPED by their SKIN's box (2026-12-09: a group shares one stencil, the union of its skins; grouped by the
shrunk cover box, a band fade shared a group with a neighboring part's fade and painted onto that part's skin up to its cover box: the
"square shade", straight screen edges); the fade shader discards
nil fragments and the skins' winding is cleared by a stencil-only pass (G.clear); atlas tiles at FADE_TILE_SIGMA 2 (was 3: under 6 /
255 off, 37 px of a view). MASKS MULTISAMPLED and TILE GRID ANCHORED (2026-12-10, the user: the edge fades ebbed like waves as the
camera turned): a mask texel is sigma / 2 device px; drawn one sample a texel, its edges stepped a texel at a time as they slid
across the grid, and the blur made the steps ripples running along the edges. The masks are drawn at 4 samples a texel (webgl2.js
`atlasFbM`, R8 + STENCIL_INDEX8 renderbuffers, curves by alpha-to-coverage, blitted into A; webgpu.js `atlasM` + stencil8, curves
per sample in fsMask, resolved into A), and each tile's corner is its part's own padded box corner moved by whole texels (plan.js
`ax`, `X0`), so the grid moves with the part even when the tile is cut to the view or widened for the bands it feeds. DEBUG OVERLAY: polylines thinned to OV_STEP 1.5 canvas px and culled off view, same-style strokes merged,
empty strokes skipped, the red skeleton one stroke. Its raster still costs about 5-6 ms in Chrome (the strokes' area, not their
count: per-color, dash, cap and width tests changed nothing). Measured (webgl2, one rig, knees, `modelBench.mjs --target=90
[--debug=1]`, totals incl. ~4 ms readback): Debug off 31 / 31 / 24 / 11 -> 19-29 / 22 / 11 ms; Debug on 54 / 45 / 39 / 25 -> 46 /
43 / 35 / 24 ms. Node JS build with skinParts: 7.6 / 5.9 / 6.2 / 9.2 / 8.2 / 7.4 -> 5.4 / 4.1 / 3.0 / 1.6 / 0.9 / 0.8 ms (distances
120 - 4000); Debug 9-12 -> 4-6 ms. What is left near: the fades' atlas (mask raster + blur, ~4 ms GPU) and covers (~1-2).

## CHARTS: no stand-ins (model scene, 2026-12-06; illusionRender.js `chartFor`, `chartMap`, `rigObjects`, the build's `jobs`)
The user: rings are not objects; an OBJECT (each foot, shin, knee, thigh) on screen is built whole, whatever its rings and lines do
off screen; only pixels are clipped; NO STAND-INS. The 2D construction (images of balls / rings, hulls, common tangents, bends)
needs every part wholly in front of the eye. A blue line is the image of a plane through the eye tangent to both parts, so it is
the same on any image plane at that eye (projective). So: per rig one build on the real camera, for every object whose parts all
have MARGIN CHART_MU (a part's nearest depth along the view over its distance, `partMargin`); each other object is built alone on
its CHART: a camera at the same eye turned from the real one toward it by the LEAST angle giving every part its margin (CHART_MU,
or 0.8 of the best any direction gives: the eye right beside a long part; the best is found by a supergradient ascent, the margins
being concave), its records' points carried to the real screen by the homography between the two image planes and cut where
their rays reach the eye's plane (CHART_CLIP: about 100 view widths away). The chart turns smoothly from the real camera, so
nothing jumps; screen-only constructions (bends) differ slightly on a turned chart. An object is dropped only when no direction
works: the eye inside its parts' convex hull. EVERY SOLID HAS AN OWNER OBJECT (2026-12-09, `rigObjects`, `r.solidOwner`): the first object holding all its pairs' parts, else an object of its own (`solid:<name>`; each midline curve `curve:<name>`; Debug only, `debugOnly`), built whole by its owner's job (the real camera, or its chart). Before, objects were only the feet and leg segments: a solid in none (the lower torso) or spanning two (cheek - thigh's top ring) was built by no job once a part needed a chart, and its lines vanished whenever the eye came close (the same bug at every new body part). Object parts: a foot's skin balls and leg border; a segment's pieces'
parts and contact patches; its knee pit's pairs are OPTIONAL (`opt`: used when in front; required, the shin's chart spanned the
whole leg and seen from between the knees there was none). Objects off screen are not built (their own balls not projected), each tested by its parts' bounding sphere GROWN by how far its bent lines can bulge (`rigObjects` `grow`: 1 + BULGE_K tan(turn) of its largest bend, the knee's flex side its FLEX_TURN and at least 2 for its joins; the whole rig off only when every object's grown sphere is; 2026-12-10, the user: shapes flickering in and out: the knee's curved front reached 560 px into the view after the sphere of its two rings had left it, and the knee vanished);
reuse (`r.kept`) only without charts and while the same objects are off screen. Shading, the green border bands, the border
arcs, the foot's detail and the draw depth use the REAL projection. Tests (scratchpad ch*.mjs): eye paths toward the thigh, down
its side, between the knees and in the knee pit (flex 0 / 100): no NaN, no jumps but the eye entering a leg. Frame build (Node,
60 views, reuse off): 3.1 -> 2.7 ms; close up (18-30 units) 3.3 -> 2.5 ms (per-job work only for what it emits, the bands once a
frame per ring, the fades' exempt hulls' arcs within EXEMPT_TOL 1 px). Also fixed: a segment's side paths were oriented by which
end lay nearer a's image's center; close up (a huge image) that flipped and the fill between the two sides crossed itself.

THE RIG'S CHART: SHAPES FROM THE EYE'S POSITION ONLY (2026-12-10, built; illusionRender.js `rigAim`, `rigBasisOf`, the jobs).
The user: at pos 33, 139, -26, yaw 151, flex 99, pitching up / down, the thigh suddenly shrank / inflated slightly. Found (probes;
no rings dropped, no stand-ins): the left thigh was on a chart from pitch -49.5 to -31.5 (legOpening just above the eye), the right
one until -49.5. A chart that only turns with the camera stays FIXED in space (its turn fell 0.022 -> 0.004 rad as pitch rose), so
the thigh was frozen; on the real camera its BENT sides (built on screen: chord, bend angle; not invariant under the homography a
pure turn is) reshaped every degree. No jump in the outline, but the rate changed at once (area +0.7% -> +1.4% per 0.25 degree).
Now every rig's main job is built on ONE chart (`rigBasisOf`: up from the world's up, the camera's when looking straight along it;
a roll only turns the picture) and mapped to the screen by `chartMap` like any chart; objects short of margin there get their own
chart turned from it (chartFor from the rig's basis). Debug purple rings / balls / curves are drawn from 3D on the real screen
(`dbgRings`, `dbgBalls`, circleRuns on realH); the other Debug lines, nails, skins, textures and the fades' exempt hulls (on a
COPY of the shading: the kept skin holds the chart's own) go through the map. Checked: the pitch sweep -60 .. -15 at the thigh
view has no irregular step (Debug on and off), no NaN.
- AIM (`rigAim` -> `bestAim`), IN CLOSED FORM (the user: no sampling or iterating where the shapes' formulas do): the direction
  making the least BOUNDING margin (f . d - radius / D per part: a ring's radius, an ellipsoid's largest semi-axis) the largest,
  exactly (geometry.js `maxMinCap`: fixed by one, two or three parts, each case a formula; found incrementally as the smallest
  enclosing circle, with a final check; matched brute force over 300 random sets). Parts that could not get CHART_MU even looked
  straight at are left out (the eye in the foot dragged the aim to itself: worst margin -2). Continuous in the eye (one optimum),
  with kinks where the fixing parts change. Tried and dropped: the mean of the parts' directions (the toes' many balls pulled it to
  the feet: the legs' parts went on charts of their own twice as often, 0.41 -> 0.88 a frame); the soft minimum's maximum (AIM_K
  400) by gradient ascent (60 steps, 1.1 ms a frame) then Newton in the tangent plane (5 - 8 steps, 0.3 - 0.6 ms): smooth but
  iterative, and a bug on the way (steps accepted on the active parts alone ended worse than the mean).
- `chartFor` EXACT too: g the best (by exact margins) of bestAim and the plain candidates (mean, each, each pair); the turn the least
  root over all parts of margin(a) = want, each a quartic in tan(a / 2) (geometry.js `polyRealRoots`: Ferrari, Cardano), checked
  at each root. Before: 300 supergradient steps and 40 bisections.
- BAND FRONT ARC BY BOTH PARTS' SURFACES (2026-12-10, the user: pos 15, 114, -41, yaw 127, pitch -26, knee 118, a light patch on
  the thigh): the thigh's band at kneeAbove, its recipe mixing the hidden knee's and shin's tones and light fades. arcOf's `faces`
  took the ring's normal in its own plane (a straight tube); the thigh tapers to the knee, so seen from its thick end the ring's near
  half faces away on the thigh's real surface and lies behind its bulk. Now a ring point is front only if it faces the eye on BOTH
  parts it joins: per part the tangent plane through the ring's tangent line touching the part's other balls / rings (its hull;
  supports exact for rings and squashed balls, 3 fixed-point steps for the support's dependence on the normal). A part's convex,
  so facing away from it means hidden by it. A side with no part built (the leg opening's torso) is not tested. (A diagnostic trap:
  `borderBands.color` does not recolor a band with a recipe: the shader uses the recipe.)
- BENT SIDES IN A FRAME OF THEIR OWN (2026-12-10, the user: pos -32, 153, 5, yaw 6, pitch -71, knee 124, a huge triangle gap down
  the left calf): bentSide turns its ends by a NORMAL ANGLE on the images and rounds by a WEIGHT, and joinSide's cubic takes
  lengths: none survives a change of chart. On the shin's chart (turned just enough to hold it) the ankle ring's image was ~20x
  stretched and the turn slid the left side's end across to the right side's: shinL 147k -> 117k px. Now every bent side (bentInv,
  all six bentSide calls) and the knee's joinSide (turned ends and curve) are built in the frame aimed at the bisector of the
  side's two tangent rays (sideLocal: the images and tangent points mapped there exactly, roll and scale irrelevant), then mapped
  back exactly (chartMap.line). So a side's shape depends on the eye's position and its pair only, whatever chart its object is on.
  Cost ~0.2 ms a frame (a local hull per side instead of mapping the tangent points: 1 ms).
- FLAT ARCS in the map (2026-12-10, the user: shins flickering, pos -85, 223, 2, yaw -5, pitch -67, knee 100): an arc whose mapped
  ellipse is flat (a small ring edge on after the homography, minor axis rounding to 0) got NaN t0, t1 (arcParam divides by the
  area) and the GPU dropped the whole part; with every rig mapped every frame it now showed. `mapArcH` sends a flat or non-finite
  result the exact conic way (homRuns), as an arc at the clip.
- `chartMap.affine` EXACT: the tangent map at the box's center, its error bound max|sigma| max|J d| / (1 + min sigma) from the
  4 corners (sigma = (Z(p) - Z0) / Z0); before a least-squares fit checked on a 5 x 5 grid.
- REUSE on the rig's chart: compared there (keptMap), so a camera that only turns keeps the whole skin; allowed with objects on
  charts of their own while the same are (offKey = the skipped objects). Each kept record is placed on the screen by the chart's
  homography folded into M when within MODEL_REUSE_PX of an affine map over its box (`chartMap.affine`: the GPU's cached triangles
  serve), else mapped exactly (job.map) and triangulated afresh. An object's own chart job is still built every frame.
- BUDGET (WebGL2, this machine, ms mean, old and new run back to back; build / render): camera turning at the thigh view
  7.37 / 3.56 -> 1.85 / 3.63 (reuse now works close up: before, any charted object disabled it); yaw turn close 7.82 / 3.55 ->
  1.94 / 4.19; far turn 1.77 / 1.21 -> 1.95 / 1.66; still, close 7.09 / 3.37 -> 1.80 / 4.01. EYE MOVING costs more, now mostly
  the mapping (the aim is closed form): orbit at 90 units 3.23 -> 3.84; random views at 45 / 70 / 100 / 150 / 400 / 1200 units
  2.28 / 1.50 / 2.10 / 2.35 / 2.04 / 1.13 -> 2.87 / 2.13 / 2.88 / 3.21 / 2.86 / 1.93; modelBench (knees, 2 runs each) build
  4.33 / 6.92 / 4.45 / 2.71 -> 5.99 / 8.27 / 5.18 / 3.09 at foot 220 / 110 / 45 / 15 px, backend the same. (The Newton aim was
  about +1.5 ms a moved frame; closed form +0.4 - 1.7.) Charted objects per frame: equal or fewer. Idea if it matters: map arcs
  without arcThrough's atan2s.

## Model scene (`?scene=model`, 2026-11-29)
RULE (the user, 2026-11-30): the RED skeleton keeps relative distances so what goes over it stays consistent; every purple ball /
ring and blue line is the SKIN's outline (the final look), never a bone's size. A fresh start for building figures with ONE streamlined technique (the meadow's figure, figure.js, mixes several: eggs, ovoids,
hulls, screen fillets, cast creases, layers; saved as it is at 5f57779). So far only the rig: `src/model/rig.js`, drawn as the red
skeleton overlay (illusionRender.js `buildModelScene`, `rigs`; skeletons carry their own `bones`), 300 units tall at the origin,
facing +x, seen from its front. No ground, sky or player; the fly camera at 90 units / s (Q 6x).
RINGS (rig.js `RINGS`, purple): part borders on a stretch that stays put when the joints move, a circle across a bone `offset`
body heights from a joint, drawn as the exact image of the circle (`projectedCircleEllipse`). The LEG / FOOT BORDER (`legBorder`): across the shin just above the malleoli (`above` [joints] + `gap` 0.003: past those balls along the bone), radius `'cone'`: the cone tangent to the knee's and ankle's balls there, so its image lies on the shin's blue lines (r 0.0131, 0.062 up); with the shin, so it stays put as the foot turns; every foot ball stays 1.2 cm or more below its plane over the ankle's whole range. (An earlier ring BELOW the malleoli crossed the foot and was dropped.)
The ANKLE ball (2026-12-02) is the ankle's SKIN, r 0.0171 (about 6 cm across; was the talus' dome, r 0.0115, which made the heel's back line lean 40 degrees and the heel stick out as a ball; now about 25), centered on the hinge's axis; the outer lump still bulges 1.07 cm or more past it at every flex (the user: enlarge it without interfering with the lumps); the ankle's width is
the MALLEOLI, LANDMARK balls carried by the shin (`landmark`: parent `knee`, no bone of their own), each resting on its tip: inner
(r 0.008) higher and forward, outer (r 0.0075) 1.2 cm lower, 1.7 cm back; about 7 cm across. TURNS (`turns` on a joint, degrees,
anatomical `range`s; `placeRig({ pose: { ankle: { flex, tilt } } })`, the model scene's sliders): each rotates the joint's
descendants about an axis (`at` + `dir`, or `through` two joints), the last listed first: the ankle's FLEX (+ toes down, -20..50)
about the hinge through the ankle's center and both malleoli's tips (the heel stays 0.0074 or more from the lumps over the whole
range), TILT (+ inversion, -15..30) about the subtalar axis through the heel's ball (42 degrees up, 16 inward: the heel stays put).
The joints' BALLS (`r`) are drawn too (purple, `ellipsoidImage`): the malleoli, the
ankle's, the heel's (r 0.018: 0.65 of the forefoot's width, resting on the ground; its guide from the ankle short, 0.023, leaning about 23 degrees back) the TOE TIPS (toe1-5, skin balls on the tip joints, r 0.0071 big toe (its tip joint raised to 0.0071: resting on the ground), 0.0049 down to 0.004; not touching yet: 0.9-1.3 cm gaps, the knuckles' touch shifts splay the toes) and the toes' KNUCKLES (mtp1-5, big toe r 0.0086 down to 0.0052: 9.8 cm across), neighbors
TOUCHING: a joint with `touch` is placed against that joint's ball along the way to its own `at` (placeRig, in body heights before
the world transform), and its children move with it, so they touch whatever the radii.
SOLIDS (rig.js `SOLIDS`, their sides blue): each the convex HULL of some balls and rings. Without `sides`: every edge of its
OUTLINE on screen (the hull of the parts' images; `hullSides`, illusionRender.js: the largest support sampled at 720 angles, each
change bisected; the closed-form common tangents, `ellipseTangentAngles`, lost roots for the ring seen nearly edge-on): none now (the ankle's top went with its ring). With `sides` ({ a, b, away }): per pair the OUTLINE JOINING the two balls' circles on screen
(their own two-circle hull), drawn whenever both show and neither covers the other (the only exception): of its two sides the one
facing more toward `away` (`outlineFacing`: the normal of the plane through the eye along the side, no threshold; it changes over
only seen straight along `away`; `both: true`: both sides always): the SHIN (knee's PLACEHOLDER ball r 0.028 - ankle, both), each malleolus - ankle (both), heel - ankle (both), two sides (ankle - padOut outward, ankle - padIn
inward, both its sides: the one facing up, ankle to knee, and the one facing down) the BALL OF THE FOOT (the knuckles' balls are the foot's front; two landmark skin PADS on the ground mark where the front footprint ENDS toward the heel: `padIn` behind the big toe's knuckle r 0.0124, `padOut` farther back behind the 4th-5th r 0.0094 (each sized tangent, in side view, to the top line the ankle's ball made with its knuckle: the foot's top keeps its slope; back edges and ground contact kept), carried by mtp1 / mtp5; CLOSED by padIn - mtp1 and padOut - mtp5 (both sides each, facing up and down) and padIn - padOut as two CROSSING lines (`cross: true`: both inner common tangents of the two images, `innerTangents` in illusionRender.js, h_A(t) + h_B(t + PI) = 0 sampled and bisected; none while they overlap), its front the touching knuckles; the TOES solid: knuckle - NECK - tip, both sides (up and down) each; the necks are skin balls on the middle joints (ip1 r 0.0063, pip2-5 0.004 down to 0.0034: skin, 10-20% narrower than the tips), the toes' narrowest part; no heel - padIn line: the arch) and the sole's OUTER edge (heel - padOut, now both its sides, facing up and facing down; before, one facing out and down: `away` may sum several joint
pairs' directions; facing down alone flipped it over the top from below-outside). Seen along the pair's own axis (the circles almost
concentric) the two joining lines spin round and neither is that edge: there it can show on the other side. MODEL SCENE LOD AND DEBUG-ONLY WORK (2026-12-02): with Debug off the blue lines (all but the BENT lump sides, which shape the skin), the red skeleton and the eye-plane circles are not built (3.7 -> 3.2 ms; most blue lines join pairs the skin needs anyway). DETAIL BY SIZE (2026-12-02, the user: simplify much earlier, the full foot only for close ups, no popping: like the nails' lines, a change of shape, not a fade): the foot's length on screen sets d (rig.js SKIN_DETAIL, smoothstep): the FULL skin from 160 canvas px up; MORPHING between 160 and 64 (the lumps' bends turned by bend x d, straight at 0; SKIN_GROW: one hull of the big pad and every forefoot ball (small pad, knuckles, necks, tips) SLIDING out of the big pad's center, radius t x its own, t = 1 - d: at t = 0 the big pad's circle, at 1 the simple forefoot hull: the toes' gaps, the necks' dips and the pads' waist fill in gradually); the SIMPLE skin under 64 (SKIN_LOD: heel - ankle - small pad, ankle - both pads, the forefoot hull of pads, knuckles, necks and tips, ankle - leg border, the lumps' circles, plus the lumps' four straight regions; no webs, pads' curves or nails: 20 loops, about 220 points for both feet instead of 66 and 1400). Measured at the switches (scratchpad popcheck: 40 random views and poses, the switching distance bisected, both sides rasterized at 0.1 px): full -> morph 0.00 px^2, morph -> simple 0.15 px^2 mean, 0.51 worst, widest band 0.4 px (the arcs' sampling). Build (Node, both feet): full 2.1 ms, morphing 2.0, simple 0.8 (the rest of the frame's fixed cost). (Before: an 18 px switch to a 12-loop LOD, 1.2 px jump.) FADES too thin to see are skipped (FADE_MIN_PX 2 device px, faded in by opacity to FADE_FULL_PX 3: each fade's layer pass cost about 1.5 ms even on a tiny foot); hull arcs within ARC_TOL 0.2 design px (was 0.1). MEASURED (2026-12-02, `node tools/render/gpu/modelBench.mjs [--crowd=n] [--backends=webgl2,webgpu] [--light=on,off] [--overlay=1]`: headless Chrome on the GPU, WebGL2 + the 2D overlay as the app draws them, 24 views per foot length, mean ms; the overlay synced by a copy into a WebGL texture: getImageData moves a 2D canvas to the CPU after a few reads, which is what made the earlier 3.4-6 ms draw figures): foot 220 px: build 3.5, skin draw JS 1.1 (0.5 with Light off), fades about 2-3 ms more until rasterized; 110 px: 3.3, 0.8; 45 px: 1.8, 0.45; 15 px: 1.5, 0.1. The readbacks alone cost 3-4 ms, so totals are upper bounds. SKINS ON THE GPU (2026-12-02, both GPU backends; the 2D overlay draws them only for Canvas 2D or with plan.js `gpuSkins.on` false): plan.js puts each skin in the frame's draw order by its depth (the skin balls' mean, `sk.depth`), like any shape: its fill (fan triangles per loop, nonzero), its texture bands, then its FADES, BATCHED PER FRAME: every fade's outline (skin, then exempt hulls) is drawn into a tile of one 2048 x 2048 r8 ATLAS (scale min(1, 3 / sigma): its blur at most 3 texels), each tile blurred in two Gaussian passes, then each fade is the skin's stencil covered by a shader reading its tile at the fragment moved back by the fade's offset (color x alpha x (1 - mask)), blended, depth-tested, no depth write. `skinParts` (illusionRender.js) gives colors and fades to every backend. Same picture as the 2D path: about 1% of skin pixels differ by more than 8 / 255 (edges, blur), 2-140 by more than 40 (WebGPU's 4 samples). 16 rigs (`--crowd=4`), same session, overlay -> GPU: draw JS 28.2 -> 11.7 ms (220 px), 18.3 -> 6.1 (110), 7.7 -> 1.5 (45); totals 144 -> 98, 112 -> 76, 67 -> 33 ms. Chrome timings drift by 50% over an hour on this laptop (heat?): compare only within one run. BUILD (2026-12-02, Node, 16 rigs): 15.5 -> about 9 ms with tiny feet, 34 -> about 23 close: `hullSides` by tolerance (HULL_TOL, its comment), supports as quadratic forms (one cos / sin per angle for all ellipses), pair bounds once per hull, HULL_COARSE 16; rigs whose bounding sphere is off screen are not built (Debug off). What is left per tiny rig (about 0.55 ms) is still half hulls. Tried and reverted: erasing each fade with the scaled-down skin layer itself (no mask canvas): no gain, mid range slower; what is left is a fixed cost per canvas operation (about 8 a frame): the next step is the fades on the GPU. TRIED AND REMOVED: a precomputed SKIN TABLE (per ankle pose x 400 view directions, made offline by rasterizing the pieces, which pieces can reach the outline): exact (0 px^2 lost over 300 random views), but about 28 of 36 pieces touch the outline from any one direction and a safe lookup (neighboring directions and poses merged) kept 63 of 66 loops: no measurable gain, for 144 KB and a 16-minute rebuild after every rig change. MODEL SCENE PERFORMANCE (2026-12-02): frame build 17.8 -> about 3.7 ms JS (Node, 48 views). `hullSides` (73% of it: 720 fixed samples per hull) is ADAPTIVE: 32 coarse samples, an interval kept whole only when a curvature bound (d'' = rho_i - rho_k - d, rho <= a^2 / b, b floored at HULL_THIN 0.05 px) shows no other ellipse can pass the largest inside it, else halved; changes bisected; same edges as the 720 samples to 2e-13 rad on 19952 of 20000 random hulls, and on the other 48 it matches a 200k-sample truth (the 720 samples missed slivers); `hullSidesSampled` keeps the old one as the reference. MEMO: results per ordered list of ellipse objects (a frame asked 124, 66 distinct). `innerTangents` adaptive the same way (identical to 7e-12 px). `hullLoop` arcs sampled within ARC_TOL 0.1 design px (was 12 per radian). DRAWING (Chrome, GPU raster): the skin's path (about 70 overlapping loops, 3000-4000 points) costs about 1.5-4 ms per fill and more per clip; the fades went from about 15 to about 5.5 ms a frame: skin, textures and fades on one LAYER over the outline's box, fades with 'source-atop' (no clip), the MASK a scaled-down copy of the layer (no second path fill) plus the exempt hulls, each fade at its own low resolution (blur FADE_SIGMA_PX 3 there, at most half size), erased by the mask moved and blurred in one step, then copied up bilinear. SHADING (2026-12-02, the user: NO MORE CEL SHADING for illusion shapes: finding and drawing an exact shade line was costly, inconsistent and did not scale; cheap on real 3D, not on optical illusions; rig.js `SHADING`, illusionRender.js `drawSkin`): per object, the WHOLE COLOR by how lit it looks from the eye, level = (1 + V . L) / 2 (V toward the eye from the SKIN's own balls' mean, L toward the sun; the rig's joints' mean sat near the hips and fell behind the eye close to the feet, which switched all shading off, 2026-12-02; the fades take their size and direction there FROM THE EYE'S POSITION ONLY (2026-12-10, the user: turning the camera must not change a part's look): px per unit by the center's DISTANCE (not its depth along the view: a thigh beside the eye grew its fades 423 -> 1394 px over 27 degrees of yaw), the direction the light's part across the view ray to the center in the camera's right / up (defined behind the eye too; before, a center behind the eye switched to the skin ball farthest in front: the fades jumped 1394 -> 67 px and flipped); the border bands' widths by distance too), shadeOf -> litOf of the color (texture lines too); a DARK FADE inside the outline on the side away from the light, `dark` 0.02 x (1 - V . L) / 2 body heights thick, and a LIGHT FADE on the side toward it, `light` 0.012 x sin(angle) thick, real sizes (shrink with distance): each the outline's inner shadow (the color minus the outline moved toward / away from the light by thickness x sin, blurred sigma = thickness / 2; drawn as in MODEL SCENE PERFORMANCE). (Border rings take no fade: see EACH PART SHADED ON ITS OWN.) With the Light button off: the plain color, no fades. Not done: cast shadows. TEXTURE LINES (2026-12-01, illusionRender.js `textures`, `bandLoop`, `textureGrowth`): skin textures RENDERED (not Debug) over the skin fill, with the Fill button: bands of REAL width (world units: each sample's own px per unit, so they shrink with distance), grown from 0 to full width between TEXTURE_SHOW_PX 0.6 and TEXTURE_FULL_PX 1.5 canvas px of full width on screen (smoothstep; not drawn below), ROUND ends; VISIBLE WITH THEIR WIDTH: a point is kept only where the band's half width (and its round end) stays inside the part's outline (on a ball / cross-section of radius r: n . (eye - c) >= r + m |eye - c|, m = sqrt(1 - (1 - half width / r)^2)), so a line stops before the toe's edge rather than poking past it. The nails (rig.js `NAIL.line`: 0.0006 body heights, about 1 mm, #c08a6c, a darker skin): both EDGES (clipped along their length the same way: sampled, longest run, bisected; the Debug green edges too) and the FREE EDGE; one growth per nail (its full width at the tip ball's center). NAILS (texture, 2026-12-01; rig.js `NAIL` / `NAILS` / `NAIL_SIZE`): the VISIBLE nail only (skin folds cover its root and sides), adult proportions per toe (big toe 1.5 x 1.5 cm down to the little toe's 0.45 x 0.5; lesser toes on the last bone only, past the dip joint): the FREE EDGE on the tip ball `tip` 35 degrees forward of the top (about 0.4 cm behind the skin's end), across +- `width` (half-angle, 37 / 31 / 30 / 28 / 21 degrees), a SCREEN parabola (the user: not 3D) between its ends through one projected 3D point (its middle): arches up, nearly straight from above; the two EDGES straight in 3D from the visible START (`length` back along the toe from the free edge's middle, on the cone neck ball - tip ball) to the free edge's ends. Up = the TOE'S OWN (the user): toward its NAIL GUIDE, RIG `nail1..5` (`guide: true`: not a joint, no ball / bone / red dot; placeRig's `guides`), 1 cm over the tip rolled outward per toe 0 / 5 / 10 / 20 / 35 degrees, carried by the tip through every turn, made square to the toe. The base is not drawn (the nail is the skin's color). Green Debug lines and texture lines (below), both kept where the band lies inside the toe's outline. (Before 2026-12-01 they ran from 0.45 of the neck - tip stretch to the tip ball's center, +- 40 degrees on every toe: too far back, too long on the lesser toes.) SKIN FILL (2026-12-01): the foot is filled in figure.js `SKIN`, under every line: the union (one nonzero path, loops turned alike) of rig.js `SKIN_HULLS`' hulls on screen (`hullLoop`; each enclosed by blue lines: heel - ankle - padOut, ankle - both pads, pads + knuckles, ankle - legBorder ring, each lump with the ankle and the ring / the heel, each toe's knuckle - neck and neck - tip; not heel - padIn: the arch); the FILL button (replaced the Strokes button, 2026-12-01; `skinFill` in config.js; Strokes stay off except in the pairs scene) turns it off. THE LUMPS' LINES (2026-12-01): each malleolus has one blue line to the leg border ring's edge and one to the heel's circle, together WRAPPING ROUND THE LUMP (`outside`: of each pair's two sides on screen, the one with the OTHER partner's center deepest inside it: the ring line away from the heel, the heel line away from the ring; 2026-12-02: a fixed 3D `away` put the heel line over the lump's top past about 40 degrees of flex), replacing its two lines to the ankle; BENT INWARD like the webbing (`bend` on a side, rig.js LUMP_BEND 20 degrees, LUMP_ROUND 0.7; `bentSide`, illusionRender.js: each end turned round its circle by `bend` toward the other, the tangents there meet at X inside, rational quadratic Bezier end - X - end, tangent to both circles; the turn cut for short lines so an end moves at most a quarter of the line: no straight fallback in 96 views); THE PADS' CURVE (rig.js OUTLINES `crossCurve`, blue, 2026-12-01): from one crossed line's end on padIn, leaving along it, to the other crossed line's end on padOut on the same side, arriving along it: Bezier with its apex at the lines' crossing (weight WEB_ROUND), tangent to both circles; BOTH sides drawn (the user: one picked by nearness to the heel switched between views). The skin between the pads follows the two curves (`crossRegion`: one curve out, the other back); no hull spans the pads any more: the rear and the forefoot are polygons through centers (`poly`: ankle - pads, pads - knuckles) plus the pads' and knuckles' own circles / pairs (a hull of the knuckle row had a back edge with no blue line: filled in 17 of 96 views). Checked by a flood fill from the screen's edge over the drawn lines (blue, purple): no skin piece reachable in 96 views (12 around x 4 heights x 2 distances). Each skin loop carries `tag` (its kind and parts) for such tools. Lumps: their skin regions are the curve closed through the far circle's, the ankle's and the lump's centers (plus each lump's own circle) plus the webbing's regions (curve closed through the knuckles' centers); nothing above the leg border. DEBUG ONLY: the purple, blue, green AND (2026-12-02) the red skeleton lines show only with Debug on (the meadow's figures' skeletons too). OUTLINES (2026-12-01, the user: too many lines at once: ALL GREEN DASHED LINES REMOVED for now; only the toe WEBBING is left, drawn BLUE (`webbing`), its knuckle - neck runs located with `draw: false`; the rest of this paragraph describes the removed lines and code the renderer still reads) (rig.js `OUTLINES`, GREEN DASHED: the lines the figure will be RENDERED with; RESTARTED 2026-11-30 from the toe tips' arcs alone, everything below about toe sides, webs, edges, envelopes / the union and the arch is the earlier attempt, its code still in illusionRender.js): { ball, from }: the arc of ball's image that the two-circle outline with from's runs round (between the joining lines' ends; illusionRender.js `arcs`, from `hullSides` and `ellipseParam`); so far each toe tip's front past its neck, and the HEEL's back (`from` a list, 2026-12-01: the arc the hull of ball and all of them runs round, between the blue lines joining it to its hull neighbors: heel - ankle to heel - padOut; none while the heel is inside their hull). { path: [a, b, c] } (2026-12-01): BOTH blue lines of each consecutive pair, joined per side of the screen (next pair's line: outward normal nearest), at an inner ball their crossing when the segments cross, else round its circle the short way (green on the purple circle, no gap): heel - padOut - mtp5, the sole's outer edge. The heel - ankle line's green is to be handled separately (the user). { along: [a, b], until: [c, d], away }: the blue side along a - b picked by `away`, from its end on b back to where it crosses c - d's side on the SAME side of the screen (of c - d's two sides the one whose outward normal is nearest; picking it by `away` too crossed them along the toe), else from its end on a: each toe's two sides from the tip to the neck's crossing with the knuckle's lines. Hull edges run from ball i to ball j, so an edge may start on b: orient it before measuring. Drawn #39ff14, 2.5 px, dashed. WEBBING ({ between: [mtpA, mtpB], round }, 2026-11-30, neighboring toes): the knuckle - neck runs facing each other (pinch end nearer the other toe's neck), an exact ellipse arc (rational quadratic Bezier pinch A, apex X, pinch B, weight `WEB_ROUND` 0.7) tangent to both runs' lines at the pinches and inside their triangle; none when the lines don't meet toward the knuckles; capped so it stays short of the line through the runs' knuckle ends (nearly parallel runs put X far away and the arc stretched down the foot). Red bones crossing the eye's plane are clipped there (`boneLines`), not dropped; so are the other debug lines (2026-12-01): a ball or ring crossing it draws the front part of its outline's 3D circle (a ring itself, a ball the eye's tangent circle; `curves`, sampled, cut at the plane), and its lines and fills come from its object's CHART (see CHARTS; STAND-INS, circles moved along a part to just in front of the eye, were removed 2026-12-06). WEBS ({ web: [toe, toe], depth }): between neighboring toes, from each toe's run whose neck end is nearer the other's neck, a HALF ELLIPSE (center the two ends' middle, semi-diameters: to one end, and `depth` (1) x that length along the runs' mean tip-to-neck direction): leaves each end along the toes, bows back toward the foot; sampled (32 steps). EDGES past the end toes ({ toe, other, chain: [neck, knuckle, pad] }: little toe to padOut, big toe to padIn): from EVERY run of the toe that is not WEBBED (a run is webbed when the neighbor's neck center lies beyond its line, on its outward side; no threshold: from above one side, from the side neither, so both the top and bottom edges are drawn; a web is drawn only when both its runs are webbed), along each pair's outline side whose outward normal is nearest the last one's (screen side, not `away`), at the knuckle the two sides' crossing when the segments cross, else round its circle the short way (12 steps), ending on the pad's circle. ENVELOPES ({ envelope: [balls] or a UNION [[balls], ...], minus: [[balls], ...] }): each envelope hull's outline (kept where inside none of the OTHER union hulls nor the minus ones; a kept stretch is cut where it enters, bisected): the PAIRS the blue lines join (heel - ankle, heel - padOut, ankle - padIn, ankle - padOut: one hull of heel, ankle and pads had a heel - big pad edge with no blue line; with the border ring in it, its top missed the foot's slope), the shin to the border (ankle + ring) and each malleolus' hull with the ankle, so the outline follows the slope and the lumps. (An ARCH curve between the sole's and the slope's lines was tried and removed, 2026-11-30.) THE FOOT'S OUTLINE IS NOW ONE UNION (2026-11-30, replacing the separate tip arcs / side runs / edge chains / rear hull, which left gaps where they failed to meet): every pair the blue lines join (toes knuckle - neck - tip, pads - knuckles, heel - ankle, heel - padOut, ankle - each pad, ankle - border ring, each malleolus - ankle) plus the forefoot hull (knuckles + pads; edges between the touching knuckles allowed: `joined`) plus the WEBS' regions (curve closed through the two knuckles' centers; only the curve drawn); traced twice: a web whose curve floats (an end meeting nothing, toes overlapping on screen) is left out and the outline traced again without it. Pairs once drawn as one line facing up + one facing down are now `both: true`: the two picks chose the SAME side at some angles and the other line VANISHED (the "lines disappearing" the user saw). Left: a few gaps of 5-40 px where toes overlap on screen (front, oblique views); the outline's ends at the border ring are by design. RULE (the user): green lines run ONLY over blue lines and purple circles (the webs the exception): an envelope's hull EDGE is kept only when both its ends lie within ON_BLUE_PX (1) of a blue side drawn this frame (`onBlue`, `hullLoop`'s `edge` set), arcs lie on the circles: no line across the arch (heel - big pad). Checked: no green segment over 6 px off every blue line and purple circle in 6 views. The envelope's hull outline on screen (`hullLoop`: edges + sampled arcs) where it is not inside any minus hull (`insideConvex`, inset ENV_EPS 0.75 px, so shared stretches such as a pad's arc stay): the rear foot (heel, ankle, pads AND the border ring: envelopes and minus take ring names too) minus the forefoot (knuckles + pads) and the leg above the border (knee + border ring): heel, sole, top, and up the shin's lines to the border. Tried and dropped: a facing threshold (hid them in between), only the whole solid's outline edges (hid them on its far
side), a fixed 3D line on the cone (the user: not a 3D line, the joining outline).

## Illusion (the default scene; developed on `main`)
The new direction: objects are not 3D bodies sorted by depth but flat shapes rebuilt every frame so they LOOK right from the camera
(correct in projection only). The element is a 2D shape whose sides are straight lines or arcs of ellipses, nothing else (`shape.js`).
Each 2-node mesh is one shape (`capsule.js`: 4 sides), filled, its sides stroked each in its own color only with the Strokes
button; meshes are ordered by their points' mean depth (no cutting yet: intersecting meshes can mis-order).
**Floor patches** (`patch.js`, `?scene=patch`: a ring with a dome as its sheet curve, and a ring with a bowl): a region of the ground (local x, z) bounded by lines and ellipse arcs, plus a SHEET CURVE, a quadratic height h(x, z) over it. Like a tube, an illusion: no faces; drawn as the screen area the lifted patch covers from this camera. With n = (-hx, 1, -hz), g = n . (eye - X) is quadratic in x, z (closed form), so the contour (where the surface turns away) is a conic in x, z; the region splits into g > 0 / g < 0 parts bounded by boundary stretches and contour arcs (roots on lines in closed form, on arcs sampled + bisected; with 4+ roots the pairing whose bisector points lie inside wins), and the shape is the union of their images, each loop turned to the same orientation (nonzero). Every side has exact end points, end tangents and middle point, drawn as the ellipse through them (`conicThrough`: exact for an ellipse image, i.e. a lifted line (a parabola in a vertical plane) or the contour (a plane conic); else the nearest ellipse with the same end tangents), split in two (up to 3 times) where off by more than 0.3 px at its quarter points; consecutive sides share point and tangent, so outlines have no corners. Checked headless: of 450k points sampled on lifted patches over 4848 views, 7 project outside the drawn shape, all within 0.58 px.
**One-sided patches** (floors, walls: `oneSided`, default): only the g > 0 part is drawn (ground in front always covers the part seen from below), and a patch with none is skipped. **Flat patches**: a triangle's `bulge` (4/3 of its largest edge-midpoint offset from the chord: a bound) times its nearest point's px per unit under 0.25 px: drawn as its corners' triangle (3 lines, no contour). Fitted sides shorter than 16 px skip the quarter-point check.
**Terrain** (`terrain.js`): ground as a right-triangle bintree (RTIN / Martini) over a (2^k + 1)^2 grid; EVERY node is a patch (precomputed stand-ins, not merged per frame). err[m] per splitting grid point (its diamond's patch error against the height field, max'd with every finer err below; mixed colors: radius x colorK) and rad[m] (nested spheres) grow toward the root, so any cut is conforming (checked: every inner edge of the selected patches shared by exactly 2). Per frame a node splits while err s / zNear > 0.5 canvas px (TERRAIN_TOL_PX). Patches link by edge with several candidates (`linkEdges` cands: the level drawn now is the neighbor). `minErr` (build time) drops diamonds that never need to split.
**The meadow** (default scene, `meadow.js`): a terrain (k = 7, pruned, see Grid of cubes) over slow waves plus 9 round hills; colors from a color field per finest triangle (a faster term makes borders ragged). Seams: the GROUND UNDERLAY (illusionRender.js): before anything else, every ground piece drawn this frame is filled once more, one path per tone (lit, then shade), the ground's union with no inner edges, so a seam's antialiasing blends over the ground's own tone, not the sky, whatever the draw order, level, cut or flat path. It replaced the per-edge seam strokes (declared neighbors, stroked toward the neighbor not yet drawn), which left lines across levels and cuts. Debug strokes every shape's outline (1 px, on top).
Findings (JS per frame, 5 views, Node): 12.3 ms before (1800 flat-list patches) -> 9.9 ms (one-sided, no patch mask, short-arc checks, terrain). COLOR BORDERS SET THE PATCH COUNT: a diamond can't merge across one, so the ragged colors pin the finest level (k = 6 colored: 24.6 ms); one green: k = 5 8.0 ms, k = 6 (4x the detail) 10.5 ms. Colors in blocks on coarse edges merge as well as one green but look like square tiles. The global mask hides nothing on terrain (a tile counts only under ONE shape whole; small patches leave every tile on their edges open), so patches are not added to it. Flat patches are rare on rolling ground. Tried and dropped: hills as sheet domes with flat transition pieces (polygonal).
**Light** (stylized, `light.js`; the Light button and the Sun dir / Sun height sliders in the illusion scenes): one sun (`light.dir`, toward it; default 2.4 rad around, 0.2 rad high: low, so the gentle hills cast shade). Three parts, none per-pixel 3D:
- CONTRAST: one shade strength for every shade (`light.shadeK`, how far toward the shade color), from the sun's height: 0.12 from 60 degrees up (midday: close to the lit tone), smoothstep to 0.62 at the horizon (sunset), 0.62 below it (everything in shade: the light is out). `shadeOf` caches per sun (`light.version`).
- SUN TONE (`sunTone`, `light.tint` / `light.bright` / `light.litFade`, from the sun's height): a hue (255, 244, 222 from 60 degrees up, a slight yellow, through orange to 255, 140, 92 at the horizon) that multiplies EVERY tone, lit and shade alike, so they always match; the lit tone is also times a brightness (1 -> 0.62) and below 0.1 rad (`FADE_ELEV`) blends into the shade tone (all of it at the horizon), so sunset has no jump. TWILIGHT: from the horizon to `NIGHT_ELEV` (-0.15 rad) the horizon's hue stays on the all-shade world (scattered light) and fades out (smoothstep), so proper night is each color's own shade. `litOf` / `shadeOf` cache per `light.version`; pieces keep the untinted color as `base` for their crescents; static pieces' cache key includes the version (the sliders retint live). Cast shadows (`shadeOverlay()`): two fills, 'multiply' by gray m = (1 - k) / (b (1 - w) + (1 - k) w), then 'lighter' with tint k SHADE (1 - w m): exactly the shade tone over lit ground of any color (both are linear per channel; checked within 1 / 255).
- NO STACKING: every shade is an opaque tone except the movers' cast shadows (an overlay); each of those leaves out the shadows drawn before it this frame (an even-odd clip each), so ground under two shadows is darkened once.
- CRESCENTS (opt-in `shade: { r }`; the world's capsules and tubes, the meadow's movers): TWO TONES only, lit (the fill) or unlit: shape minus itself moved toward the sun on screen by r (1 - cos th) (th between sun and view ray), filled `shadeOf(fill)` (opaque). (A bright crescent toward the sun, a third tone, was dropped 2026-11-23.) TUBE LIGHT (`shade.tube`: the stick figure's limbs): a stick is lit by the light's part ACROSS its axis and seen by the view's part across it, and its crescent is shifted across the stick on screen only (cos = L_perp . V_perp, eased toward half shade when the cross part of the light is under `TUBE_FADE` 0.3): the shade runs along each stick and turns with it at a joint. Tried first: the limbs as ONE union shape with one screen shift (smooth on nearly straight joints, but a shift along a stick shades none of it, so a 90 degree bend showed a square shade patch). LINKED SHADE (`o.links`: the parts a solid is joined to; the figure's joints, its T junctions and head / neck): each part keeps its own fill and place in the order (for orderSolids), but its crescent also takes out its linked parts moved by THEIR shifts (crescent `also: [{ p, dx, dy }]`: shape.js one more even-odd clip per loop, plan.js their triangles in the moved-shape pass, the grouping box widened): the joined shape's crescent where it lies in this part, so two parts agree on their shared joint; bands on the same side run on round it as one, bands on opposite sides are cut off by the neighbor's moved outline. No 3D shade line. TWO SIDES OF ONE COIN: taking out neighbors only shrinks a crescent, so it is always the part's MINORITY tone: shift under the part's screen radius -> lit fill + shade crescent (toward the sun); over it -> shade fill + LIT crescent moved away from the sun by 2 px - shift (a stick's bands split its width: the same picture), its neighbors taken out in the same mode; a stray cut then only adds the tone the part mostly has (before: a mostly shaded body showed lit holes cut by its neighbors' moved outlines). Tried and dropped: a joint ball drawn over each joint with a blended crescent (the user: the shade belongs on the shared shape, no extra ball). SOLIDS' ORDER (`orderSolids`, illusionRender.js, after the pieces are built): every straight capsule and ball (movers, poles, lamp heads, the figures' parts) is tested against the others whose screen boxes overlap (a sweep over x): which is in front where they overlap on screen (touching in 3D: a little way, 3 radii, into each from the contact, or the contact itself mid-stick; a ball covering a joint at its center wins; apart: the depths at their closest points on screen). A solid that must cover one drawn later is only DEFERRED to right after it (never earlier: never before its ground patch; other shapes keep their places), a cycle in list order. Mean depths drew long sticks (torso, poles) and sticks at a joint in the wrong order. (Before: only one body's parts, grouped by `joined` and drawn together; dropped for this.) Clip of the shape + one even-odd clip per moved loop (`crescent`, shape.js): no geometry, tapers by itself; about 5 clips per shaded shape (tubes: one per loop).
- GROUND SHADE (`shadow.js`): a world-space field (sweep lines along the sun's horizontal direction, shadow line falling by tan(elevation), depth = line - ground, bilinear, 0 on lit ground): a hill's own far side and its cast shadow are one region. Every terrain patch is split along it (`splitPatch`: edge crossings by bisection, cached per edge so neighbors and all levels agree; inside, a circle arc in x, z through the border's point on the chord's bisector), parts drawn lit first, each lit part's cut underpainted 1.5 px before the shade part. Shade borders pin the terrain LOD like color borders. Build: about 0.2 s per sun direction (rebuilt when a slider is let go). Checked: of 822k face-up samples on split patches, none outside their parts.
- MOVERS' SHADOWS (`groundShadow.js`): the end spheres projected along the sun onto the ground's tangent plane under the mover (ellipses of one shape: squeezed to circles, capsule, mapped back: exact arcs and lines), drawn right after the last ground patch under it, clipped to those patches' lit parts, as `shadeOverlay()` (multiply + lighter: exactly shadeOf over any lit color). A mover inside the field's shadow (`F.point`) is drawn in its shade tone. Not done: shadows of objects on objects.
**Grass** (`grass.js`, the Grass button): the map stores only patches; every finest terrain patch has a `seed` and its blades are grown from it alone, IN RANK ORDER (stratified ranks (k + u) / n), so a far patch generates only its first few and more are added as the eye nears (checked: the same blades whatever the order of visits). The blades stand on the green surface (it is the real ground; a soil + canopy split was tried and dropped). DENSITY BY DISTANCE: a blade is drawn while its rank < (D0 / d)^2 (D0 = 70: all within it), at every distance: about constant blades per screen area, texture out to the horizon, no cutoff radius. DETAIL BY ANGULAR SIZE: height on screen h s / z (no curve computed to decide); OMISSION per patch by WIDTH: a standard blade's full width (2.3) at the patch's depth under 1.2 canvas px on screen: none of its blades (growing in to 2.0) (no blade measured: far blades were hairlines); small (CURVE_ON 36 / CURVE_OFF 24, a buffer) a TRIANGLE (base corners, tip) in the shade tone, no light; all of a patch's triangles one path, one fill, drawn after the patch; from CURVE_PX the curved BLADE, a leaf with three sides: c_k(t) = B + k W (1 - sin t) + L (1 - cos t) + Y sin t (t 0 -> PI / 2, k in [-1, 1]) are each a plane 3D ellipse (C = B + k W + L, U = -L, V = Y - k W), one exact arc on screen. Its SHADE grows from the edge away from the sun (between k = s and k = s (1 - 2 f), f = (1 - a) / 2 if the face seen faces the sun, else (1 + a) / 2, a = |n . sun|; 1 in the shadow field); its lit face (the ground's green) is drawn only within GRASS_FULL_D = 80 of the eye or on a patch showing its contour (the ground's outline), elsewhere only the shade (none under 0.5 px wide). Density 0.05 per square unit, blades 7-16 tall. TIPS (default; the panel's Grass: tips / leaves button): grass as a texture, not objects: each blade is only a single THINNING CURVED LINE on its shade side (`tipLine`): the band between two of the blade's own curves (k = kc +- dk / 2, kc = edge (1 - f) the middle of its shade band, 0 when all shade) from the ground (`TIP_H` 1; was 0.4, the tips only) to the tip, where all curves meet, so it thins to a point by itself; each side one exact arc, the start a half circle; every line starts the STANDARD LINE wide (config.js `LINE_PX` = 3 design px: the same share of the view on any screen or render resolution; for every constant-width stroke to come, e.g. scratches) whatever its size or distance (stylized; may pass the blade's edges); every loop wound the same way (they share one path per patch); small blades the same; no lit face anywhere. Tried first: the tip's shade part (read as triangles), capsule chains (polygonal). TIPS' DENSITY BY DISTANCE (`tipTuning`, fitted offline, nothing measured at run time): the share of ground pixels covered by lines is the same near and far (1.05% +- 2% from 64 to 2048 units, walking): `density` 0.157 blades generated per square unit (3x the leaves' 0.05: the near ground needs them) and a `share` table [distance, share drawn], log-log interpolated, no width cutoff. Fit: `npm run grass:density -- --fit` (tools/render/gpu/grassDensity.mjs: 90 walking views in headless Chrome; per distance band, the band's blades alone drawn against a frame with none (`tipTuning.band`, tools only), over the ground pixels in the band from a ray cast; median over views; bands reaching the screen's bottom left out (blades below the edge reach in); each knot scaled by target / coverage, the density raised when a share would pass 1). Pitfalls met: a pixel's own ground distance credits near lines standing up over far ground to far bands; views facing a hill in shade sway sums. Cost: walking frames 11.4 -> 14.7 ms JS (Canvas 2D, headless), lines 1400 -> 1940. On top of the fit (the user: equal coverage still READ denser far away, many short lines): `falloff` {from 90, power 0.5} multiplies the shares by (90 / d)^0.5, and NO DOTS, decided from distance alone before anything is built (the user's rule): a standard blade (`H_STD` 11.5) has a line `minLen` (3) x LINE_PX long at dMax = H_STD TIP_H s / (3 LINE_PX) (about 1500 units at the default zoom with full-height lines); no blade or patch past it. FADES instead of growing (the stylized look): a line's OPACITY goes 0 -> 1 over the last 35% of its thinning share and the last 25% of dMax, in 8 levels (one path per level per patch, `p.alpha`). A color mix toward the ground's lit tone (tried first) popped wherever a line stood against the sky or another object. Translucent pieces: Canvas 2D `globalAlpha`; GPU cover vertices carry alpha (`cSink` stride 7), fills blend src-alpha (dst alpha kept), and a translucent entry is placed in a group after every group holding an overlapping cell (all it overlaps behind it is drawn first; nearer shapes win by depth). Pixel tests: faint translucent lines differ by backend (up to ~135 flat px in the low view), limit 200. Lines on ground in shade (or with the sun down) are skipped: they would be the ground's own tone. A grass patch in the ground's shade shows no lines (they are the shade tone itself). The meadow is one green, with 10 movers and 7 static poles (crescents).
**Grass faces** (default; the panel's grass button cycles faces -> tips -> leaves; `grass.faces`, grass.js): each blade shows only the face that differs from the ground at its foot (the shadow test there, as tips): on lit ground its shade part (shade tone), on ground in the shade field its LIT part (the ground's lit tone; `fSun`: its shade share as if unshadowed), none with the sun down (movers' cast shadows are an overlay, so blades in them keep the shade face). As tall as the grass edge's tufts (4.32 x 0.7-1.3: heights mapped from H_MIN..H_MAX, curl with them, width kept). Always the curved leaf (no far triangles: the switch flickered). Blades come and go by WIDTH (0 -> full, the patch's width fade times the thinning fade), opaque, no sliver cutoff. Tried and dropped: edges (thinning lines along one / both blade edges), opacity fades. Left: the shade share jumps when the eye crosses a blade's plane (`seen` flips).
**Fixes to the grass edge and shade split** (2026-11-23): `silhouetteEdges` kept the stretch before the first root of the neighbor's facing (`vs` began at the first root, so a crest there had no spikes); a neighbor selected but drawing nothing (wholly back-facing) makes the edge a crest outright (the border side test is noise there: the ground is seen edge-on); `splitPatch` takes a part's tone at the middle of its longest triangle-edge stretch (the old probe, nudged toward the part's centroid, landed past a curved cut in thin strips: lit strips inside the shade up to the patch's straight edges). The GPU underlay's edge keys are cached as `underKeys` (`edgeKeys` is the grass edge's, another format).
**Wind** (`wind.js`, the Wind button and the Wind dir / Wind (strength %) sliders under the sun's, on by default): a smooth field over the ground, moving with the world's time (frozen while
paused), giving each ground point a LEAN (a horizontal vector, its length the tilt in radians). Waves, nothing per blade, so
neighbors lean alike and gusts roll across the meadow: gusts (420 units long, 55 units/s downwind, squared: narrow gusts, wide
lulls), a crossing wave (170 units, 0.5 rad off the wind); the lean always points DOWNWIND, only its strength varies (a sideways
flutter, tried first, turned it up to 35 degrees either way in the lulls: the grass seemed to move every which way); 0.12 rad
always, up to about 0.5 in a gust (`wind.strength` scales it, `wind.angle` the direction it blows toward). A blade (grass.js `leanInto`, on its per-frame view)
tilts by the lean at its base keeping its length: height h -> h cos th, the tip moves h sin th through the curl L, so it bends most
near the tip and every edge is still one exact arc; triangles and tip lines follow its tip. A grass-edge tuft's spike is placed as
without wind (same foot, base, gates) and SHEARED: its tip moves by the tilted tuft's tip shift on screen times its visible share
(out / its full height on screen). Placing it from the tilted tip slid its foot along the outline past the chord's ends and pushed
its base sideways instead of into the ground: spikes came loose from their ridge and shade lines. No measurable cost (one field evaluation per blade or tuft).
**Grid of cubes** (`grid.js`, meadow; E digs, R places a cube at the screen's center): cubes of the finest cell (28.125 units). The map is the height generator (`base`) plus a sparse list of edited cubes; a cube is solid when edited so, else when at or below the cube holding its column's base surface. A column's top: the base surface while untouched, else its highest solid cube's top. The ground drawn is H = base - D, D the columns' deficits (base at the center minus the top) interpolated by a Catmull-Rom spline (C1, 4 x 4 columns, exact at centers): untouched ground is unchanged, a dug cube a smooth hollow with a slight rim, placed cubes a mound; no cliffs, no caves (a height field). `raycast` (quarter-cube steps, bisection) picks the column. An edit (meadow.js `edit`) redoes only what it touches: the shadow field's sweep lines across it (`update`; a placed cube: also downwind), the crossing cache, and `terrain.refresh(box, shadeBox)`: grid points in the box, every triangle overlapping it (patch, parts, own error), its diamonds' errors (deepest first), the cut, the leaves (grass regrows from the same seeds). 34-62 ms per edit. The meadow now builds at k = 7 (128 x 128 cells) with minErr 0.4 (shape only: about 2000 leaves, as k = 5; the finest level only where the ground needs it), errGeo (shape) for the cut, err (+ color / tone) for the selection. Note: the grid points are nudged, so a triangle's two children cover it and its diamond partner together (not it alone): search drawn patches, not the tree, by point.
**Lamps** (`lamps.js`; the meadow: three, on the first poles, warm / cool / green, with glowing heads): a point with a reach and a color that only LIFTS THE SHADE (shade, night, interiors), never the sunlit tone, tinting it toward the lamp's tone of the color (color x lamp color). In bands: within 1, 0.66, 0.33 of the reach (3D distance) the shade is lifted by 0.22, 0.48, 0.75 (`lampTone`). Ground: each shade part cut along each band's circle (x, z radius sqrt(R^2 - h^2)) by `splitByCircle` (crossings by sampling + bisection on any loop of lines and arcs; the cut is the circle's own exact arc, the side inside the loop; a circle wholly inside a part: the part, then the disc drawn over it, `overlay`), parts tagged `lamp`. Objects (crescents, movers in shade, blades): the band at their center (`lampAt`). After sunset everything is shade (the shadow field's `all`; crescents off, objects and blades all in their shade tone) and the shade deepens to 0.84 by 0.15 rad below the horizon (the Sun height slider goes to -10 degrees): the lamps' pools show. Checked: at night 183 patches carry a band, every face-up sample inside its parts. `splitByCircle` pairs the crossings by their order AROUND THE CIRCLE (every other angular interval lies inside the loop) and draws each cut arc along that interval; pairing the two ends of each inside stretch only works for convex loops (a shoreline makes a patch concave: pools spilled land color over water, arcs ran the long way round); a circle grazing a piece between two samples is found by the slope's sign change (closest point, then both crossings); parts are drawn in increasing lift (an overlay disc of one lamp no longer covers a stronger band of another). Checked against a brute-force band map: 0 wrong samples of 3.5 M (all levels).
**Water** (meadow.js; `water` level, default the 9th percentile of the ground: a few ponds): the ground drawn is the higher of the land and the water, its shore crease rounded by a smooth maximum over SHORE_K = 6 units (a sharp max kink refined the terrain all along the shore: 3200 leaves and 21 ms instead of 2230 and 15 ms). Every patch's parts are cut along the shoreline (raw land below the level) by `splitLoop` (regions.js: a generic boolean-field split of any loop of lines and arcs, cut pieces circle arcs through the border's bisector point, as the shadow field's), wet parts carry `fill` (water color; shade, cast shadows and lamps as any ground; the tone key includes the fill). Grass: blades over water are still generated (the seed's sequence unchanged) but never drawn. Movers float (they follow the drawn ground). Digging below the level fills the hole with water.
**Ground objects and near clip**: objects standing on the terrain (`onGround`: movers, poles) are keyed no later than the drawn ground patch under their lowest point (as blades), so a big patch whose mean depth is nearer can't cover them. A straight capsule with one end behind the eye is clipped: that end moved along it to just in front of the eye (radius interpolated), the rest drawn (bent tubes and sheets reaching the eye's plane are still skipped); crescents off while its middle is behind the eye.
**Block grid (Debug)**: the Debug view draws the cubes' grid (white, 1 canvas px) on the ground within 10 cubes of the eye, the player's scale reference; the terrain's patch outlines are not cubes (pruned flat ground is triangles several cubes wide, e.g. 12k square units at 542, -6). **Saved edits**: the ground's edits (grid.js `edits()`: [["i,j,k", solid], ...]) are saved in localStorage (`gatomica.groundEdits`) after every dig / place and replayed at load (`buildMeadow({ edits })`, grid `load`); a rebuild (sun, light) keeps them; the Reset ground button clears them. Checked: a rebuild and a replay give the same ground.
**Sky** (`sky.js`; the meadow and the world, not in dark mode): the background is a vertical gradient from a zenith color to a horizon color placed at the true horizon on screen (a far level point straight ahead: it follows the pitch), the colors keyed by the sun's height (night, dusk, sunset orange, morning, midday blues; smoothstep between keys), and in the meadow the sun's disc (16 design px) with a radial glow where the sun projects (none when it is behind the eye).
**Omission by relevant size** (`relSize`, cull.js; illusionRender.js): every shape keeps one number, a thin shape's width or a round one's diameter (tubes, capsules, ribbons: largest diameter; panels, discs: shorter side; ground: never). Its width on screen at its nearest depth (one multiply and divide, before any outline is built): under VANISH_PX 0.6 canvas px not drawn; up to FULL_PX 1.5 it SHRINKS (radii / sheet sides scaled by a smoothstep; no cache or kept outline while shrinking), so shapes fade out instead of popping and thin far shapes are no hairlines. A tree node keeps its members' largest size (`maxSize`) and is skipped whole when that is under VANISH_PX at its nearest point. Grass: a patch's blades GROW out of the ground (scaled about their base) between 1.2 and 2.0 px of standard width, and a blade near its thinning rank (within the last 35% of the share kept) grows only partly: no blade pops. The curved / triangle switch has a buffer: curved from 36 px tall, back to a triangle under 24.
**Near cut** (floor patches only): a patch reaching the eye's plane is not dropped (it was: the patch under a low eye vanished) but cut at depth NEAR_CUT = 8 (`clipLoopNear`, patch.js: Sutherland-Hodgman on its loop, crossings by bisection, the cut tagged 'near'), its box the whole view, not cached. Other shapes reaching the eye's plane are still skipped.
**The world** (`?scene=world`, `world.js`): a skybox of the same shapes (a sun, a mountain ring and clouds 20-40k units away), static
shapes from 40 to 8000 units around the start (log-uniform distance, any direction, sizes 2-100, bigger far away), and movers that
circle, spin and flex. The panel (top right) sets the counts (Shapes / Curved / Movers) and shows frame / build / draw times. The
renderer culls shapes off screen, smaller than 0.35 px or reaching the eye's plane (no near clip yet).
**Occlusion culling** (`cull.js`): static objects (no `move`) sit in a tree of bounding spheres built once per scene; movers are
tested one by one. Nodes and objects are visited NEAREST FIRST (one heap keyed by nearest depth) against the *global mask*: the
union of the shapes drawn so far, kept as a grid of 8 design px tiles, each holding the farthest depth of a shape whose opaque
interior covers it whole (shapes over 40 px: a capsule is convex, so a tile is covered when its 4 corners are inside, inset by the
AA edge; a bent tube is not convex, so it adds 16 of its cross-section discs (`maskAddTube`), each with its own far depth: the drawn
shape is their exact union; the hull of two neighbors would poke out of a bend's inner side). A node or object whose screen box (+ AA, + the border's reach with Strokes) lies on tiles all covered by something nearer
than its nearest point is skipped (no sides built, no fill); a node outside the frustum is skipped whole. Conservative, so the
frame is unchanged: an occluder's far depth < the hidden one's near depth, so painter's order would have drawn the occluder over
it. Drawing is unchanged (visible set by mean depth, back to front). Storing the mask as an exact outline (lines and arcs) was
discussed and not done: every shape would need a boolean merge into a region that grows with every shape, and cutting shapes
against it leaves AA hairlines along the cuts. Not done yet: portals (windows). The Walls slider adds
rings of wall segments (16 per ring, stacks of 5 touching capsules, 80-unit windows) around the start to exercise it. The mask has a second level (blocks of
4 x 4 tiles holding their largest depth), so a big box is tested block by block.
**No overlap** (`space.js`, used by `world.js`): no two static shapes overlap in 3D and none lies on a mover's orbit, for a realistic
density (every pixel painted about once). Each shape is held by capsules (`partsOf`: a capsule with its larger radius, a bent tube
as 8 segments padded by the chord's sagitta); a candidate is kept when no part comes closer to another's than the radii's sum
(segment closest points, closed form), else redrawn, up to 20 tries, then left out (the panel's "left out"). Candidates come from a
multi-level grid (a shape on its own level and every coarser one; a query reads at most 8 cells per level). A mover's orbit is the
circle swept by its reach; orbits avoid the walls and sky, the world avoids the orbits. Movers may pass through each other (orbits
kept wholly apart would leave room for only about a dozen). Build: 0.12 s for 3000 shapes, 1.9 s for 30000.
**Simplified shapes**: a curved shape under `CURVE_EXACT_PX` (160 px, its box's diagonal) is a chain of capsules between n + 1 of its
cross-section discs (`curveChainSides`, n = 1.2 sqrt(size): under half a pixel off), not its exact outline (0.1-0.4 ms each).
**Reuse**: a static object keeps its sides (`o.cache`) while the camera and the canvas stay put (the panel's "reused"). With a margin
(`CURVE_MARGIN_PX`: exact -> simplified below 150 px, back above 170 px, `o.exact`) so a shape at the cutover doesn't flip every
frame. An exact curved outline is also kept (`o.exactRef`, movers too) until one of its bounding points, or the radius there, has
moved `REUSE_PX` (0.5 canvas px) on screen since it was built (approximate, off by at most that; the panel's "kept").

**Sheets** (`sheet.js`; the world's Sheets slider, `?scene=sheets` shows one of each): thin two-sided surfaces, `fill` on the face
whose normal looks at the camera, `back` on the other (default: `backOf(fill)`, darker). `panel` (paper, cards: half-axes e1, e2,
corners rounded by `round` x the shorter one), `disc` (c + e1 cos t + e2 sin t), `ribbon` (a strip along the half-ellipse through
A, bend, B as curve.js, across the fixed direction `dir`, half-width rA..rB as r0 + r1 cos th; rB = 0 a pointed strand). Every
edge is a 3D ellipse arc (a ribbon's edges are (M +- r0 dir) + (U +- r1 dir) cos th + V sin th), so its screen image is a conic: the
ellipse through two exact points with their exact tangents and a third exact point IS that image (`conicThrough`), cut every PI / 4.
A ribbon is ruled with its normal X' x dir constant along each ruling, so the face seen depends on th alone, g(th) = k + (a . M)
sin th - (b . M) cos th (camera space): it turns at most twice, in closed form; each stretch is one loop (edge, end ruling, other
edge, start ruling) in its face's color, its pieces drawn farthest first. Panels and discs go into the global mask (convex: their
outline's chords); ribbons not yet. Placement (`space.js`): a panel as one segment along its longer half-axis with the shorter as
radius, a ribbon as a bent tube of its half-width.
**Performance** (low-end machines): Quality in the panel sets the canvas resolution, 100% by default and only lowered when chosen
there. The automatic quality (lowering the resolution while frames were slow) was REMOVED (2026-11-23, the user: the picture must
always be crisp; when frames are slow something else is lowered, never the pixel count); the canvas is opaque (`alpha: false`) in the illusion scenes; the panel and the bottom bar are rewritten 4 times a second, not every
frame; a paused world with a still camera is not redrawn; kept shapes (`keep`: static objects' pieces, kept curved outlines) record
their path once (Path2D) and refill it; the fill color is set only when it changes; static objects' bounding points and the
mask's buffers are kept between frames.

**Illusion TODO**
- Overnight list (agreed 2026-11-20): DONE 0 regression check (`tools/render/illusionCheck.mjs`, run it after every change), 1 seams (ground underlay), 2 sky, 3 grid of cubes + digging (+ saved edits), 4 lamps, 5 water, ground objects keyed after their ground, capsule near clip. Not done: a day / night cycle (each sun change rebuilds the shade, about 1 s: needs an incremental shadow update first), caves / overhangs (need 3D surfaces, not a height field), shadows of objects on objects, lamps on lit ground (by design they only lift shade).
- Batch the fills of shapes that are next to each other in the draw order and share a color (one path, one fill). Waiting on how
  (and whether) borders between same-colored shapes are drawn.
- Hierarchical simplification: objects form a hierarchy (leaves and branches in a tree, trees in a forest, forests in a
  landscape), and each level has a simplified stand-in PRECOMPUTED from its children (not worked out frame by frame): below an
  angular size a tree draws as its stand-in (a blob, a hint of the trunk), far enough a forest draws as one, then several forests
  together (seen from high above or toward the horizon). Only objects in the same hierarchy merge; unrelated, disconnected objects
  never do (finding that per frame would cost too much). The switch should happen where the difference is under a pixel, or
  cross-fade, so it doesn't pop. Needs objects made of several shapes in the scene first.
- Simplest tiers for a single shape far away (a line for a thin one, one ellipse for a round one): a capsule is already 4 sides,
  so this pays off for groups and complex shapes, not for capsules.
- Portals: windows / gaps in walls as openings the culling looks through.
- Ribbons as occluders (not convex: e.g. their rulings' quads, inside the strip). Q sprints (6x). `?scene=pairs` is the first three pairs with their borders.
Cost (headless, JS only, 1600 x 900): about 2000 capsules drawn in 3 ms of canvas calls; curved shapes about 0.1 ms each
(closed form, below). A pair with `bend` (a world point) follows the 3D half-ellipse through
it (`curve.js`, as a skewed mesh's path), radius r0 + r1 cos th (rA at A, rB at B: a trig polynomial, unlike a linear blend in
th). NO SAMPLING. On screen the tube is the union of its cross-sections' discs; in camera space X, Y, Z, r are all a + b cos +
c sin, so every screen quantity and derivative is a trig polynomial over a power of Z (`ev`, exact first and second derivatives).
- EVENTS are polynomial roots (`tpRoots`: Aberth on z^N P(z), z = e^(i th), roots near the unit circle kept): nesting
  (w'^2 = |c'|^2, degree 4) and the envelope's cusps (the circle family's second derivative vanishing on it, E = s G sqrt(H),
  squared: degree 16); plus fixed breaks every PI / 4. Each stretch between breaks is classified at its middle by the exact
  functions (`classOf`), so spurious roots only add breaks.
- PIECES, one simple loop per stretch, all with the same orientation in ONE path: the nonzero fill paints their exact union
  (fold corners, hairpins, overlaps) with no outline computed. normal: a tube (the two envelopes and caps of the end discs
  centered on the outward direction, half-angle acos(-+w~)); fold: the outer envelope and the two end discs meeting where their
  circles cross on the folded side (the folded envelope lies inside its neighbors' discs); nested (|w~| >= 1): the bigger end
  disc. Stretches are not merged (a long loop could overlap itself with opposite windings and cancel its fill).
- SIDES: envelope parts cut where the exact tangent turns more than PI / 8 (or spans 300 px), each the ellipse through both
  ends with their tangents (perpendicular to the radius) nearest the middle point (`conicThrough`), a line if straight.
- BORDERS (Strokes): every piece's sides stroked at twice the width UNDER the fill (shape.js), so only the outer half of the
  union's outline shows (capsules too).
Checked headless (`raster` probes: 1.5 M points 0.3-3 px either side of the true union's edge plus a coarse grid, 384 views incl.
close-ups and different end radii): every point farther than 0.34 px from the edge is right. About 0.1-0.4 ms per curved shape,
whatever its size.
The camera flies (`flyCamera.js`) instead of orbiting. **Walk mode** (meadow, Enter toggles): the player's body as the scale
reference, `player.height` = 2 cubes (a cube taken as 0.875 m: 1.75 m, eyes at 0.93 of it, 52.3 units up), gravity 9.81 m/s^2 on
the drawn ground's height (`walkGround()`, illusionRender.js: land / water, edits included), walk 1.4 m/s, Q runs 5 m/s, Space jumps
0.45 m; on the ground the feet follow slopes down, a bigger drop (a dug hole) is a fall. THIRD PERSON (default in the meadow): the body is a stick figure (`figure.js`: head ball, neck, shoulders, spine, hips, two-segment arms and legs, a walk cycle by distance, a jump pose) facing the view's yaw; the camera sits `third.back` = 2.2 body heights behind a pivot 0.9 h up and 0.3 h to the right (over the right shoulder), turned by the mouse around it, kept 0.12 h over the ground; Enter flies off and leaves the figure standing, Enter again drops it ahead of the view. Movers' shadow casters in the GPU shader: the nearest 16. The other scenes: `?scene=shells`, `?scene=basic`, `?scene=full`.

## Shells (`?scene=shells`, separate from the meshes)
A shell is a part of a spheroid drawn as an open, two-sided surface: `createShell({ center, radius, roundness, axis, spin, cuts,
color, innerColor })` (`shell.js`). `x = c + T u`, u on the unit sphere, `T = [r e1, r e2, r roundness a]`: roundness 1 a sphere,
< 1 oblate, 0 a flat disc (curvature at the pole = roundness / r), > 1 prolate. T is affine, so every test is a cap `n . u >= d` on
the unit sphere: the cuts (u-space, so a part keeps its outline as the roundness changes: `hemisphere()`, `band(lat0, lat1)` a
ribbon, `wedge(phi0, phi1)` up to PI, `box(wx, wy)`, `panel(wx, wy)` = hemisphere + box, a floor or pane at roundness 0), the
front face `u . p >= 1/|p|` direction p = T^-1 (camPos - c) (its circle is the contour) and the lit side `u . T^-1 L >= 0` (a great
circle; the inside is lit on the complement). Flat: front = the hemisphere on the camera's side of the axis, lit = the one on the
light's (no inverse). Pieces, back to front: inside (cuts ∩ not-front, `innerColor`) then outside (cuts ∩ front), each its Twilight
base and its lit part over it (Lit tones only with the light off; `innerColor` defaults to `color`, the demo's dome sets a lining); inside before outside is exact within one convex shell.
`capRegion` intersects the circles pairwise in closed form, keeps the arcs whose middle lies in every other cap and chains them
into loops (region on the left; a band is an annulus, filled nonzero). Each circle is a planar 3D ellipse, drawn with
`makeConicProjector` (camera.js, shared with shading.js) as `ctx.ellipse` arcs; a screen ellipse thinner than 1e-3 px (a flat
shell's cut edge) is a line. Order (`orderShells`): one sort by the straight-line distance from the camera to a unit's RENDER center (`shellMid`, shell.js: the area centroid of the surface the shell really has, so a hemisphere's is toward its side and a bone's between its tangent planes; found once from samples of the cut region and kept as an offset in the shell's frame, redone only when the radius, roundness or `cuts` change; a joint's is the mean of its members'), farthest first (a joint is one
unit), O(n log n), nothing pairwise; each flat shell (a floor) is then moved into place: units wholly on its camera side draw after it,
wholly behind it before it, a unit crossing the plane by its center's side (a bounding-sphere test first, `shellRange` only when that is
inconclusive). Limits: other overlapping shells only by center distance (intersecting / nested ones can mis-order; model around it, the
engine does no shell-vs-shell clipping); a shell crossing the camera plane or containing the camera is skipped;
the lit part's outer edge sits on the base's, a sub-pixel Twilight fringe. Border strokes (`drawUnits`, the Strokes button): each face of a shell is one fill with its own owner (`id.inner` / `id.outer`), so a face drawn over an earlier same-colored face (another shell's, or its own other face: a rim over its lining) gets a stroke under it, `strokes.px` wide outside its edge, one tone darker than the front's tone there, only where the face behind has the same tone. Each face carries its tone regions (`tones`: Lit = cuts ∩ face ∩ sun, Twilight = cuts ∩ face ∩ not-sun, exact cap regions); per tone, the region's share of the face outline (`traceRegion(..., edgesOnly)`: its arcs minus the terminator's, the cap tagged `term`, as open runs) is stroked, so the stroke switches tone exactly where the terminator crosses the edge, then masked to where a same-colored earlier face is on top (eroded by `ERODE_PX`: a shell's two faces meet on the contour with coincident edges) and to the *tone map* (`TONE_LAYERS`: one scratch layer per tone, opaque where the face on top has that tone; a new tone such as cast shadows' Shade adds a layer and its regions). About 5 canvas operations per tone per stroked face. Replaced: spreading the front's lit / twilight masks by 17 offset copies, which let a thin band of one tone along the edge be claimed by the other (strokes where the tones differed) and built AA residues up to opaque. Debug: cut circles dashed gray, silhouette purple. The
Roundness slider drives the demo's pane.

## Joints (shells): ball + limbs
`joint({ center, radius, limbs: [{ dir, length, color }], color, joined, tube })` (`shell.js`): a ball (sphere, radius r) and one limb per
entry, a half prolate spheroid of the same equatorial radius whose equator is a great circle of the ball, so the two surfaces are tangent
at the rim (the radii must match; a limb longer than r). One `group` (= the ball's id); `zone` = the ball: border strokes (when on) are
exempt only inside the ball's silhouette. `joined: false` makes plain shells. The members tile one surface:
- the ball keeps the part outside the limbs (a plane `-dX . x >= 0` per limb, a wedge for two);
- two limbs meet in a plane through the ball's center: x^T (QB^-1 - QA^-1) x = 0 with Q^-1 = I / r^2 - k d d^T, k = 1 / r^2 - 1 / h^2
  factors as sqrt(kA) x.dA = +- sqrt(kB) x.dB, and A keeps `sqrt(kA) x.dA - sqrt(kB) x.dB >= 0` (a cap per pair, closed form);
- every cut is pushed `underlapPx` (1.5 world units) into the neighbor so the seam has no hairline; the cap carries `nominal`, the d of
  the plane itself.
**Draw order inside a joint.** The members overlap on screen (a bend's inside is concave) though they tile in 3D, so a fixed order is
wrong (192 of 8k rays). `jointOrder(members, camPos)`: the camera's side of the separating plane (limb rim, or the stop plane) is in
front, exact, acyclic. A joint's linings (inner faces) are painted before its outer faces.
**Shading.** Every shell is lit by its own exact normals. A face's dark area is that of the shell as a LONE FULL SPHEROID (`shellPieces`
with `cuts: []`: front/back and not-sun regions), clipped to the surface the face has (its cuts). Joint outer faces are painted from the
`nominal` cuts (the seams at their own planes) as a lit region and a dark region (each pixel covered once: a Twilight base under a Lit
overlay antialiases the face edge twice and leaves a dark fringe along every seam), over an underpaint of the overlapped faces in their own
tones (`cover`) laid AFTER the linings and before the outer faces (earlier, the lining, lit where the outside is dark, showed through the
seams as a thin lit line). Not-joint shells keep Twilight base + Lit overlay. `tube: true` instead lights a two-limb joint with the bent
tube light (`tubeLight`: the light loses its part along the tube, the lit half-section fixed in a parallel-transported frame, the ball's
border the small circle `u . e1 = c` tangent to both limbs' borders); off by default.
**Tried and dropped** (don't redo): letting any member's dark area show through the nearest face (the "union"): it fixes a sliver at one
angle (3.654) but leaks a farther member's shade through a nearer lit surface at another (2.818); a bridge triangle between the two shade
lines (neighbor's line continued until it meets this limb's): exact (cap intersections) but it only helps when the lines cross near the
joint (3 of 6 test bends) and was hard to read; stroking a thin cover line over the seams: the cause was the double antialiasing.
Defaults now: lighting on, strokes OFF (the stroke pass costs ~80 canvas calls per shell, ~15-20 per face per tone; make it cheaper before
turning it on). Demo scene: a HAND at the orbit's center (`buildShellScene`, scene.js), a `rig` (next section): 21 balls and 20 bones, every bone ONE shell
with a joint at each end (wrist ball: forearm + 5 metacarpals; each finger: knuckle, two joints, tip). Seen so far: it reads as a hand from every
angle; each bone is lit by its own plane, so the shade steps along the fingers at every joint; the palm is a fan of tapering metacarpals
(webbed, not flat); neighboring fingers that touch are ordered by the distance to their render centers only (about 0.2% of rays pick the wrong winner, nearly all between bones that
share no ball). 41 shells.

**Debug view (shells).** Each shell's cut circles (dashed gray, a plane shared by two shells once, at its `nominal` plane) and silhouette (dashed
purple). The terminator lines, the black dark area, the layer numbers and the red dots that were used to design the shading were removed once
the shading was settled (they are in git history: commits 281ecc8 and its parent chain). **Focus** (shells scene): one fixed zoom at which the arm's outline fits `focus.shellFill` of the half-height
from every orbit angle (72 sampled), the camera on the centroid of the ball and the limb tips.

## Rigs (shells): balls and bones
`rig({ balls: [{ center, radius }], bones: [{ a, b, radius }], color })` (`shell.js`): joints (balls) and bones, a bone ONE shell with a joint
at each end, so chains and trees (a hand, a spine) are possible; `joint()` (a ball with limbs of its own radius, above) is the special case
of a bone that ends at its ball's center. A bone is a prolate spheroid (equatorial r, semi-axis h) with a ball (radius rho_i < r) tangent to
it along a circle at each end, the ball's center on the axis. Two balls a distance D apart fix it in closed form (verified: the distance from a
ball center to the surface equals rho): s_i = sqrt(1 - rho_i^2 / r^2), q = sqrt(h^2 - r^2) = D / (s1 + s2), the bone's center is q s1 from ball 1,
the tangent circle is the plane z_i = h^2 s_i / q (z from the center), delta_i = s_i r^2 / q behind the ball's center. The bone keeps the part between
its tangent planes; a ball keeps the part beyond each incident tangent plane (a cap smaller than a hemisphere). Two bones tangent to the
same ball meet in a pair of planes whatever their radii, lengths and axes (the plane rule S = k L^2: a spheroid tangent to a sphere along the
circle L = 0 satisfies F = S / r^2 + beta L^2; residual 6e-16 in the check): with L_i = d_i . (x - J) - ell_i (d_i from the ball toward the bone,
ell_i = -delta_i) and kappa_i = q / h, bone A keeps `kappa_A L_A - kappa_B L_B >= 0`. All cuts carry `nominal` and are pushed 1.5 units into
the neighbor, as for joints. All members are one `group` (one unit in the draw order); `rigOrder` (via `jointOrder`) orders the pairs that
meet at a ball exactly (the camera's side of the separating plane is in front) and sorts the rest by distance: topological, farthest first.
Pairs of bones that share no ball (touching neighbors) are only by the distance to their render centers (`shellMid`; the same for the pairs of a joint that have no separating plane). Shading, covers and regions are as for joints. A bone must be
thicker than both its balls.
The Debug ring (`ring`: a color on a shell) is a solid circle exactly on that shell's silhouette (the demo marks the knuckle balls).

## Skewed meshes
`createMesh([a, b], color, { skew: nodeId })` bends a 2-node mesh through a third node (`skew.js`, `buildSkewPrimitives` in
`render.js`). The skew node is only a point: its radius and shape are ignored. The path is the ellipse with conjugate
semi-diameters `(B - A) / 2` and `S - M`, so S is the apex even when off-center. The cross-section comes from the two end nodes
only: each end's `shape.Q` is written in the arch's moving frame (tangent, in-plane normal, plane normal), the two forms are
mixed with a smoothstep and turned back (`shapeAt`); the whole ellipsoid is swept, so a flat end's extent along the arch makes the band bulge where the arch bends. That is intended: sweeping only the cross-section (tried) leaves the ribbon drifting off the flat end discs, so the arch must start and end on the nodes' own shapes. The Debug view's section (`sectionAt`) is the true cut perpendicular to the arch, so it differs from the drawn bulge. So thickness and width are kept along the arch (no swelling from mixing
differently oriented shapes in world coordinates). All-round ends use the circle path with a smoothstep radius. On screen the body
is ONE closed curve per range of t, no inner edges (`outline` / `loopOf` in `buildArch`, shading.js; built without light by
`frame.archGeom` when the light is off): the visible surface is a disc in (t, phi) seen without mirroring, so its boundary filled
nonzero is exactly the body on screen, folds included. Border 0 and border 1 are the ends of each row's visible arc, on the exact
perspective contour (n . (camPos - x) = 0, closed form per row; a tube pointing at the camera has rows with no visible point, so a range
can be several loops, with a row bisected in where the arc vanishes or flips to the other side of the body: a thin ribbon turning
from one face to the other as seen keeps a sliver on every row while its center jumps by about pi; joined, that loop wound the second
face backwards, a bulge near the green ribbon's skew node at 0.124; a border point whose row runs along the view ray takes its
tangent from its neighbors), drawn as cubics through the exact points with the row ellipses'
tangents (a surface curve through a contour point projects tangent to the silhouette), a row added where the cubic is off by more than 0.25 px
both ways (the exact midpoint to the cubic and the cubic's middle to the exact points: one way only missed a cubic swinging out in a
loop on its end tangents where a thin ribbon's contour sweeps across its face almost at once, a bulge at 3.178), the chord where that
is closer at the last depth; a range ends on its row's exact visible arc, or at t = 0 / 1 on the cap: an arc of the end node's exact contour
ellipse (the polar plane section, `contourOf`), its whole ellipse when the end row is hidden. The strips (the shading's quads) are only
a fallback for a row whose whole ring faces the camera. The chain of screen circles (`archSamples`) only gives each half's box and depth key. v1 limits: plain meshes only
(skewed meshes are left out of `buildOwnership`, so no joints or split cones), two primitives split at the skew node
(`buildSkewPrimitives`, overlapping by `DRAW_BAND` = 1/32 of t past the apex on each side so a ribbon's two halves have no seam). A half is
cut only where it must be, not at every stratum (`drawPrimitives`, `slice.cutAt`): at the depths of the entries of OTHER meshes
that overlap it on screen (a sliced piece's slab by its own part of the capsule, `shapeOf`) and sort inside its depth range; an
entry in stratum k with key K becomes the depth clamp(K, k BIN, (k + 1) BIN), another arch's half its key. The center's depth along the
arch is a sinusoid in th = PI (1 - t), so the cuts are closed form and rows of the arch (`cuts.slabs`); each slab (one per depth
interval, at most two ranges of t) sorts by its mean depth, strictly between its cuts, so on the right side of every cutter. With no
cutter a half is one piece, as before. Consecutive slabs still merge unless a piece between them overlaps one of the slabs that would
move before it (by the slabs' own capsules), so a cut where the other mesh only meets the farther part draws whole. A run that can't
merge is no clip strip but its own exact outline over its ranges (`archPartial`), each end that meets a slab drawn later reaching
`seam` on screen past it (`slice.ext`, also rows). Overlap tests use about 8 capsules along each half.
Scenes: the shells scene (default, `buildShellScene`), `?scene=basic` (`buildBasicScene`) and `?scene=full` (`buildFullScene`, the squashed demo).

## Squashed nodes
**Rules (axial squash, `finalizeShapes` in scene.js, run once the meshes exist).** Every squashed piece is closed form:
- the free end of a plain 2-node mesh squashes only along the axis to its partner (`shape.axial`; squash < 1 a coin facing
  along the cone, > 1 stretched along it). The hull of two bodies of revolution about the same axis is a circular cone,
  tangent to each along a circle: `coaxialCone` (splitRing.js) solves its normal from the equal supports
  sqrt(raN^2 s^2 + rpN^2 c^2) = D s + sqrt(raF^2 s^2 + rpF^2 c^2), a quadratic in sin^2 T (two spheres give `tangentCone`
  bit for bit). Joints (round joint node) and split cones (round shared node and host) use it in their closed forms: a
  cone tangent to a sphere along a circle is all the plane rule S = k L^2 needs;
- a node in two or more meshes, or in a 3+ node mesh, is made round (`console.warn`): it can't be symmetric about every
  cone's axis;
- an arch end (skewed mesh) keeps its own `axis`: an arch is a sweep, every row a plane slice of an ellipsoid, exact for
  any orientation (flat ribbons).
The general machinery below (free-axis squashes: `jointCurveGeneral.js`, `hullCone.js`, `hostHull.js`,
`findGeneralSplitRing` / `findUniformSplitRing`) is kept but no scene reaches it; it checks the closed forms (an axial joint
ring matches `buildJointCurveGeneral` on the same bodies within 0.01 px, the split rings to 1e-13).

A node is a spheroid: `createNode(center, radius, { squash, axis })`; `node.shape` (`makeShape`,
`geometry.js`) has semi-axis `radius * squash` along `axis` and `radius / sqrt(squash)` across (same volume).
`projectNode` gives its screen shadow `ellipse` `{a, b, angle}` (closed form, `shadowEllipse`) and `round`
(true for squash === 1, which keeps every circle code path bit-identical). Supported so far: **plain
pieces only** (`buildPairPrimitive`'s `tracePath`): the capsule is the hull of the two ellipses
(`ellipseHullArcs` finds where the support functions cross; `traceEllipseCapsule` draws the arcs and
common tangents). The Debug overlay (`shapeDebug.js`) also draws the shape's **cut**: the fixed 3D
meridian ellipse through both poles (semi-axes `ra` along `axis`, `rp` along `shape.cutDir`, a direction
across the axis, default world +x; `createNode`'s `cut` option picks another). `projectNode` returns it as
`cut`; unlike the rendered silhouette it collapses to a line when its plane is edge-on (orange; the
silhouette is dashed purple). Both are projected with the projection's Jacobian at the node (`projectNode`),
a linear map: a node off the view axis shows its top or underside, and the shapes stay exact ellipses with
no lens distortion (the cut always lies inside the silhouette). Spheres keep the plain camera basis, so
they stay circles.

**Joints with squashed nodes** (`computeJoints`, `render.js`). A round joint node with round or axial far ends takes the
closed form (an axial far end is, in the flat solid, the spheroid about the flat axis with its own scale, `ra` / `rp`). A
squashed joint node or a free-axis far end (no longer made by the scenes) takes the general ring (`jointCurveGeneral.js`). The flat solid gives each node an ellipsoid (`ellipsoidShape`, `flatBody`): its
projected ellipse as the shadow along z (so the orthographic silhouette is exactly what is drawn) and the
body's own half-extent along the view (`zRadius`) as the third axis. Cones are `hullCone.js` hulls of the
joint body and each far body. The ring is not planar any more:
- touch points: the normals where both cones touch the joint body (hN = hFA = hFB), found on A's contact curve
  (azimuth psi) where hFB - hN changes sign; the front arc of psi is the one with hFB > hN (A's generatrix
  starts inside hull B there);
- front: per psi, the point where A's generatrix leaves hull B. `hullSigned` is convex along a line, so Newton
  from the far end converges monotonically (slope = probe normal . direction). 8 exact points
  (cosine-spaced, warm-started), a cubic Hermite spline through them, and an exact point added wherever the
  spline's midpoint is off by more than half the chord tolerance, then chords within `tol`;
- back: the plane through both touch points and the centroid of the exact front points cuts the joint
  ellipsoid in an ellipse (computed on the unit sphere `Sinv (x - c)`); the stretch through the back is the
  back arc. `curve.plane` is that plane (used for `frontIsA`);
- edge stops: the silhouette generatrices (n.z = 0) cross the other hull at the contact when their azimuth is in
  the ring's arc.
The 2D side of a squashed joint node works in a *unit-circle space* (`ellipseUnitMap`): the screen ellipse is
mapped by a linear map to a circle of radius b (the long axis shrunk), `projectJointSplit` and the disc
(`drawJointSplitFromCurve`) run unchanged there with the canvas transform mapping the result back, and the
cone bodies cut the node out by mapping the polygon, `subtractDisc`, and mapping back (`cutDisc`). The map is
affine, so hulls, crossings and arcs carry over exactly. A far node that is squashed contributes its ellipse
rim points (`rimPoints`) to the body's hull. On the joint disc, where both hulls end on the joint body's own
surface, the color is split by the ring's plane (side holding A's far center = A's color), which is what
`tools/joints/jointRef.mjs` assumes at ties. Cost: about 3 ms per squashed joint per frame against 0.25 ms for
the closed form (the exact ring points dominate: ruled-normals-only Newton with interpolated generatrix
normals, then an exact polish); sphere joints are unaffected.
Known limitation: the joint disc is drawn over the cone bodies as one flat piece. For spheres a cone only
comes in front of the node's disc when its arm points at the camera, but a thin flat joint node (squash
about 0.3 and tilted: `jointFlat` in `jointRef.mjs`) lets a hull bulge in front of the node's rim, and a
sliver of the disc's color (about 10 x 70 px, 0.2% of the samples in the worst of 6 angles) is painted
where that cone should be. The demo's squash values (0.7, 1.5) are checked by `jointRef.mjs`'s `demoV`.
**Split cones with squashed nodes** (`splitRing.js`; a round shared node and host with a round or axial far end take the
closed forms with `coaxialCone`; the cases below are for squashed shared or host nodes or a free-axis far end, kept unused). Three cases, one definition of the ring. The ring is where the cone's
cross-section by a *slicing plane* last meets the host; the planes are `{ (p - c_shared) . w = const }`, `w = Q_shared^-1 d`
(d the unit axis, scaled so that the constant is the axial distance where the plane crosses the axis): planes
perpendicular to the axis once the shared body is a sphere. For a round shared node w = d, the old definition.
- **uniform shapes** (`findUniformSplitRing`): the shared node, the far node and every host node have the same squash and
  axis (radii may differ): S_i = r_i T for one linear map T, so under T^-1 it is the sphere problem, solved by the closed
  forms (`sphereSplitRing`) and mapped back: the generatrices are T of the sphere cone's (analytic, no Newton) and
  the ring constant is s' / |T^-1 d|. This is what a mesh squashing alike (a bounce) costs per recompute. Joints can't use
  it: their flat bodies come from each node's own perspective Jacobian, so same-shape nodes are not exact affine copies
  there (they keep the general ring);
- **general numeric** (`findGeneralSplitRing`): the cone is the `hullCone.js` hull of the two bodies and the host the convex
  hull of its bodies (`hostHull.js`, what the sphere code's host sdf amounts to for convex meshes). Along each generatrix
  pN + t (pF - pN) the host distance is convex in t and <= 0 at t = 0, so it leaves the host at one t (Newton from t = 1,
  slope = best normal . direction); its plane constant is ell(pN) + t (ell(pF) - ell(pN)) and the ring is at the largest over
  the generatrices (refined in azimuth for a grazing contact, kept where every generatrix crosses). With round nodes it
  reproduces the sphere closed form to rounding (`tools/cones/splitCheck.mjs`);
- the result is cached and camera-independent; it carries `general = { cone, tStar }`.
On screen (`splitScreenPoints`, `shapes.js`) each generatrix end is mapped by its own node's linear map (`projectNode`'s
`axes` and `scale`: center + scale (d . right, -d . up), plain camera axes for spheres), and a ring point interpolates the two
at `tStar`, so the ring and the tangent curve lie on the drawn ellipses. The host-colored part (`drawSplitSharedGeneral`)
is the hull of the ring and tangent polygons and the arc of the shared node's rim ellipse on the shared side (the
shared body's support >= the far body's along the rim point's world normal `cx right - cy up`, the sphere test
`n . axis <= sinT` in general form; its ends by bisection); the far part (`drawSplitFarGeneral`) the hull of the ring and
the far rim ellipse, with a chord instead of the cap at a joint. Both are `hullOutline`s (exact arcs). A split cone ending
at a squashed joint aligns its ring to the flat capsule of the two ellipses (`alignToFlatEllipses`, from `ellipseCapsule`).
The cone debug overlay skips free-axis squashed splits. The host is treated as convex. The demo's squashed nodes are all
free ends now (the blue end, the purple split cone's far end, the V arms, the small pairs).

**Exact outlines** (`hullOutline`, `traceOutline` / `fillOutline`). The split cone parts of round nodes are hulls of
ellipses and an arc, no sampled points: the projected ring and tangent circle are exact ellipses (`projectedCircleEllipse`:
the perspective image of a circle is a conic, fitted through five exact projections), the shared rim is the arc where
`n . axis = R cos(theta + delta) <= sinT`. The hull's support is the largest of the shapes' supports, so the boundary follows
one shape between the normal angles where two supports are equal (edge normals of the point hull, tangents from a point to
an ellipse, common tangents of two ellipses, the ends of an arc's range: all closed form) and is drawn as corners and
`ctx.ellipse` arcs. The quartic for two ellipses' common tangents is ill-conditioned for some pairs (two far-apart, nearly
parallel ellipses lost all their roots at orbit angles 5.59-5.60: the cone's capsule degenerated to one ellipse and the
yellow cone vanished), so `ellipseTangentAngles` checks its roots against a 96-angle sign scan and falls back to the
bisected scan when it finds fewer crossings. The joint bodies (`drawAtJoints`) are `hullOutline`s too, and their booleans
work on *loops with arc edges* (geometry.js: a point may carry `arc` = { c, U, V, t0, t1 }, the edge into it is c + U cos t +
V sin t, so an affine map carries it by mapping c, U, V; `subtractPolygon`, `subtractDisc`, `pointInLoop`, `loopArea2`; segment
crossings closed form, arc / circle and arc / arc crossings a trigonometric quartic, `conicRoots`: the other conic's equation
times det(J)^2 (well scaled for a thin ellipse), halved where a second-derivative bound can't rule a root out, bisected to
machine precision): the far rims are arcs (sampled into chords within 2.5 x `CURVE_TOL_PX` only where an arc's box
meets a cut's box), the joint ring is exact arcs (`screenLoop`, below), the ring loops are cut first, then the discs, whose cut is
an exact arc (on a squashed joint mapped back to an arc of the node's ellipse). Seen nearly edge-on, the ring crosses itself on
screen (a figure of eight, net area near zero); it is cut at its crossings into simple lobes (`untwistLoop`) before the booleans:
as one loop its two lobes wound opposite ways, and the front's fill cancelled its own body along the joint (a background gap at
1.8 in the squashed demo). The disc's terminator (`projectJointSplit`) is the same loop's stretch between the same ends: the
3D polyline only decides which stretch faces the camera.

**Frame pipeline (`render`):** project nodes → ownership map (node → meshes) →
joint rings → one primitive per node pair (plus one per joint) → sort
back to front → draw. Consecutive traced primitives of one mesh are batched.

**Layering (depth strata, `slabsOf` / `drawPrimitives` in `render.js`).** One sort key per piece cannot order
pieces that are nearer at one end and farther at the other (or that overlap cyclically), so pieces are cut
at fixed global depth strata (`DEPTH_BIN` = 16 world units). A piece with a depth ramp (`makeSlice`: the screen
axis between its two end nodes and their depths; plain pairs, joint bodies, split cone far parts) gets one
slab per stratum it spans; slabs are drawn farthest stratum first and, inside a stratum, by the piece's own
key (`depth`), so every rule that works on piece keys (the layered split cone keys, `orderJointBodies`, the
joint disc after its bodies) still holds inside a stratum. Pieces without a ramp (joint discs, the split
node's shared part) sit in the stratum of `binDepth`. A piece is drawn whole, exactly as an uncut piece
(batched, no clip, no seam), when its slabs can be put together: only pieces of OTHER meshes whose screen shape
(`piecesOverlap`) overlaps it are in the way, whatever their color (a same-colored mesh shows which is in front by its border stroke
and its own shading: skipping it drew the top orange arch whole at its farthest stratum, behind the threaded one, at 3.128), so the
rest between its slabs don't count. Otherwise
a run of its slabs is drawn through a clip strip along its slice axis (its outline recorded once and
replayed), widened by `SEAM_PX` toward each neighboring slab that is drawn LATER so the earlier one reaches
under the later one (rule 1; strip edges are straight, so rule 4 holds). Strata decide between SEPARATE meshes only.
Meshes that share a node (the cones of a joint, a split cone and its host; `buildClusters`, `prim.cluster`)
keep the normal piece-key logic between each other: for two pieces of one cluster whose screen boxes overlap,
the piece with the larger key draws first, whatever strata their slabs are in (`orderByCluster`: Kahn's
algorithm on those constraints plus "slabs of one piece in strata order", taking the earliest entry of the
strata order each time, so an entry that must wait is moved later). That keeps front body after back body, a
joint disc after its bodies, and a split cone over its host when it faces the camera / under it when it faces
away; without it, strata interleaved a cone with its host (green strips clipped over the yellow cone, a
smoothly moving straight edge, at 2.47; the cone popping over/under the host between 0.76 and 1.25). Pieces of the SAME
mesh (a hull's edges, a skewed mesh's halves) are not constrained this way: every mesh is its own cluster, and chaining a
hull's pieces whole pushed a piece's far slabs after another mesh's body lying between them in depth (the cyan triangle's
node drawn over the green arch at 2.374). The cut is
by depth along the piece's axis only: the fill triangle of a 3+ node mesh follows the capsule's ramp
(approximate).

**Border strokes** (`strokes` in `config.js`, the Strokes button; `drawPrimitives`, `paintRecorded`, `strokeUnder`). Where a
mesh is drawn over ANOTHER mesh of the same color, its edge gets a stroke of `strokes.px` canvas pixels (constant on
screen: the line width is divided by `pxPerUnit`), one tone darker than the front's tone at that edge (Lit -> Twilight, Twilight ->
Shade; Twilight with the light off) and only where the mesh behind has the same tone (`toneStroke`): a lit map of the stroked colors'
fills so far (`updateLitMap`, scratch layer 3, `shading.paint` in mask mode) gives the back's tone; the front fill's lit and twilight
masks, spread by the stroke's width (17 offset copies) to reach the stroke outside the fill, give the front's. Near a terminator
crossing the edge the stroke can run up to `px` past it. Only colors worn by 2+ meshes take this path (`strokeColorsOf`); everything
else is drawn exactly as before. Each fill of such a mesh (a batch flush, a clipped slab run, a joint disc / body, a split cone
part) is recorded first (`record`), then replayed; before each fill its outline (a `Path2D`, transforms baked in) is stroked on an
offscreen canvas at 2x the width, masked to the other same-colored meshes' fills painted so far (`painted`, so never over the
background) minus the mesh's own earlier fills (never along its own piece seams), composited on the main canvas, and only then
the fill covers the stroke's inner half, so the stroke sits above the lower mesh and below the top one (the visible part is the
outer `px`, with no on-top patch, rule 1). Fill ownership: `prim.meshId`, or `prim.owners` in fill order (joint disc: dominant
then crescent mesh, so a joint of same-colored meshes gets its ring stroked; split cone host part: the host). Every `draw` /
`tracePath` takes the context as an argument so it can be recorded. Limits: "on top" is draw order, so a third-color piece drawn
between the two meshes inside the lower one's area can get a stroke painted over it; the lower mesh's mask is its fills' coverage,
not its visible pixels. Demo: the basic scene's pink arch is recolored to orange to show it.
**Skewed halves.** The same stroke separates the two halves of one skewed mesh, always (no fold test: the stroke lengthens and
shortens with the real overlap instead of switching on). Each half is its own ink owner (`"id.0"` / `"id.1"`, `meshOf`) and its
own fill, so the overlap strip around the apex doubles the AA edge there. That strip is not a border: both halves'
strokes have the body from 0.5 - DRAW_BAND to 0.5 + DRAW_BAND (plus the stroke's width) cut out (`strokeCut`, `destination-out`), so a
real fold crossing the apex shows no stroke inside that strip. Which half is on top is the draw order (mean sample depth).

**Light engine** (`light.js`, `shading.js`; `light` / `lighting` in `config.js`; the Light button). One directional world light
(`light.dir`, parallel rays, fixed in the world) and, for now, two tones: Lit (the mesh color) and Twilight (`toneColor` mixes toward
black; Unlit, Shade and Shining are defined in `toneMix` for the local "harsh" lights and shadows to come). A surface is Lit when its
normal faces the light (n . L >= 0): one half of every sphere or cone is lit, the other is not. Everything is computed in a per-frame
orthographic flat solid (screen x, y (y down), z = -depth * `camera.zoom` toward the viewer, each node a sphere of its projected radius),
so terminators meet the drawn silhouettes. A piece has `prim.shade()` -> *elements*; it is filled in Twilight (`baseColor`) and, after
each recorded fill (`paintRecorded`), the lit parts of its elements are painted over it clipped to the fill (`shading.paint`):
- `sphere`: the lit cap, bounded by the great circle n . l = 0 (it projects to an ellipse through the node's center, `capRegion`) and
  the rim arc; a sphere shows only its *exposure* (normals with n . d <= sinT toward each partner, the cones' tangent circles), so the
  spheres and cone strips of a hull tile its visible surface and a far node behind a near one paints nothing;
- `cone`: the lit generatrices (n . l >= 0, each a straight line, exact intervals of angles, `intersectArcs`) among the visible ones
 . The cone and the sphere it meets are separate shapes that end on the
  same circle; the antialiased edges of both leave a thin line of the base tone, so a *seam line* along the end circles
  (`SEAM_LINE_PX`, in the lit tone) closes it. Nothing is extended past its edge;
- `face` (3+ node meshes): a visible plane tangent to three spheres with the others below it, a flat triangle through the tangent points,
  wholly Lit or Twilight, painted over the others and stroked `FACE_STROKE_PX` wide (a single layer shows the base tone at its edge).
`pair(pa, pb)` (2-node meshes, split cones) lights the two nodes and the cone as a *tube*: l is the light's component perpendicular to
the axis, so a generatrix has one tone along its whole length and a node's border (the great circle n . l = 0, a plane parallel to the
axis) continues the cone's straight border across the seam without a corner. The cost is that the axial part of the light is dropped
(light along the axis gives nothing lit, and the lit side flips as the axis passes through the light's direction). `hull(meshId, nodes)`
(3+ node meshes) uses the light itself for spheres, cones and faces, so they agree wherever they meet (the normal is continuous); each
piece paints its own two spheres, its cone and the mesh's faces. Borders can kink at a node where several cones meet. A split cone's
host-colored part = all of the host's elements (it is painted over the host's own pieces, so its Twilight base would otherwise cover them) + the cone lit by L itself (`shading.cone`), so the light model only changes on the split ring, where the color does; every host piece's shared-node sphere gives way to the split cones there (`hull.elements(frame.splitFarsOf)`, not skipped: a host piece drawn after the host part would cover the cap with its base). A joint disc has per-fill elements (`{ fills: [...] }`, like `owners`): each region gets its own tube's joint sphere and cone (`pair`, cached by the unordered pair), so each cone's straight border runs on across the disc and the tube changes only on the ring. The arch's shading (`arch(key, samples, cuts)`) is always cut into sheets (soft cuts: no cover on the strips beside them) at `cuts.lo` / `cuts.hi`, 1/16 of the arch each way from the apex (`SHARED_BAND`; when the outline was a chain of flat circles, off the true surface by about a pixel near the apex, the later half's fill missed the start of its own surface beside the skew node, a hairline of the earlier half's base tone at 2.144), inserted into the shading samples, besides its folds (below); each sheet is tagged with its `half`: 0, 1, or 'both' for the band where the two fills overlap. The half drawn LATER (smaller key) paints every sheet; the half drawn first paints its own sheets and the 'both' band. Painting only its own part left its round end past the apex in the base tone (a moon-phase look at the skew node, which itself is never drawn); painting everything put the other half's 3D surface past that half's drawn outline (a chain of flat circles) onto the earlier half (top orange arch at 2.02); a single cut at the apex left the strip between the apex and the last drawn sample, which lies along the outline where the arch points at the camera, to neither half (a ring of base tone around the skew node at 1.577). Rows: placed by the view (`refine` in `buildArch`): 16 uniform steps plus apex / lo / hi, each bisected (up to 6 times; the caps, from the end row to the pole, 4 steps bisected up to 4 times) while a tracked curve (the visible and lit arcs' ends, i.e. silhouette and terminator) leaves the chord between two rows by more than 0.5 px on screen or the arcs change between them; the rows' world samples are cached per mesh while its nodes stay put (`archSampleCache`, render.js). Each row is a planar 3D conic (a circle on a round arch, the ellipsoid's cut by t^T Q x = 0 on a squashed one), so its screen image is an exact ellipse in closed form (`projectedEllipse`: the projection is projective, the image's dual conic is H diag(1, 1, -1) H^T with H = [U V C]; the conic itself, H^-T diag(1, 1, -1) H^-1, blew a flat ribbon's thin rows up to thousands of pixels) and its arcs are drawn with `ellipse`; only the strips' sides are chords (an edge-on row is a polyline). A squashed end's cap is sliced by planes parallel to its end row (`sliceRing`: with the conjugate semi-diameters T along the tangent and U0 / V0 of the end row, each slice is c + sign sin a T + cos a (U0 cos phi + V0 sin phi), and facing / lit are each y^T K w >= 0, linear in cos / sin phi: closed form); the rings of constant normal angle it used before are not planar on an ellipsoid. The sheets' overlap and order tests run on coarse polylines of the same arcs (5 steps), with boxes per strip and sheet and memoized pair tests. Each end cap closes with a ring at its pole. A shaded
piece drawn through a depth-strata strip (`partial`) is built on a transparent group layer (`scratchLayers(ctx)[2]`) and composited once
through the strip's clip: painted directly, its base tone and lit part would each blend over what the neighboring strip painted through
the antialiased clip edge and leave a trace of the lower layer. **Skewed arches, tube mode** (`lighting.archTube`, on): like the straight cones' tube light, not realistic but simpler to render. Each row of the arch is lit on one fixed half of its cross-section in the arch's own frame (e1 = the arch plane's normal made perpendicular to the tangent, e2 = t x e1), centered on the tube light at the skew node (`phiS`: the light without its part along the tangent there), so the shade lines are the Debug view's cyan curves (`archBorderCurves`) from end to end, matching them exactly (same samples' tangents `t` and, on round arches, the radius' tilt `sinT` as the rows' angle `a`); the end caps take the same half (cos(phi - phiS) >= 0 on every ring). Everything below (visibility, sheets, halves) is unchanged. **Skewed arches** (`buildArch`, `shading.arch`, in WORLD space; with `archTube` off, lit by the light itself; its own rows, independent of the drawn chain): each sample has its body's form K (x^T K x = 1: `inverse(shapeAt(...)(t))`, since `shape.Q` is S^2, or I/r^2 for round ends). The swept body's surface is the envelope of its ellipsoids: its point with unit normal n (n perpendicular to the arch's tangent) is c + S n / sqrt(n^T S n), S = K^-1. Per sample the normals are a circle n(phi) in the plane perpendicular to the tangent, so n . L >= 0 is exactly one arc of phi and n . v >= 0 (facing the viewer) another; the lit visible surface is their intersection (`meet`), whose ends are the terminator (independent of the camera) or the silhouette. Consecutive samples' arcs, make strips (two elliptic arcs and two chords) in ONE path (no seam); the ends are capped with rings n = cos(a) n(phi) + sin(a) out, with arcs cos(phi - phiL) >= -tan(a) (out . L) / |L_e|. Where one ring has lit arcs and the next has none (a lit patch starting between them, mostly on the caps), each arc tapers to a point halfway to the other ring, at the arc's end nearest the other ring's visible arc (aimed at its middle, the tip could face away there and project across the tube); with 1 vs 2 arcs the strip is skipped. Where the two arcs are on different sides of the body (centers more than 1 rad apart: light from nearly behind, a rim sliver that shrinks to nothing where the light lines up with the view and comes back on the other silhouette), joining them crossed the whole arch as a thin lit wedge (2.465), and skipping the strip made each sliver end square (a break at 2.02); each sliver now tapers to a point on its silhouette, at the fraction of the step where the widths reach zero. Arc ends on the silhouette are pushed out 1.5 px (`ARCH_SEAM_PX`) so the lit part reaches the drawn outline. Folds: the arch is not convex, and a wide band turning past edge-on at a bend lies over itself on screen (the green ribbon at 4.04: t < 0.33 over t 0.33-0.5 in one half), so one lit path showed the hidden layer's light through the front one. The visible surface is front-facing everywhere, so a fold is not an orientation flip but a contour across the band: a silhouette point (an end of a row's visible arc) jumps across the band between two samples (`crosses`, never inside an end cap). The strips are cut into sheets there, and also where a strip overlaps on screen a non-neighbor (at least 3/64 of the arch back, not 3 strips: rows are denser where the arch points at the camera) of its sheet: a tube bending toward the camera hides its own earlier strips behind later ones with no contour across it (a lit rim crescent showed through at the apex of the threaded orange arch at 2.02); two strips overlap where their row curves cross or a point of one lies inside the other, on their true projection (`raw`: before the ARCH_SEAM_PX push, which would make strips of an ordinary bend touch), end points included: counting sample points inside missed the thin crescents of a tube pointing at the camera (a lit hook at the skew node at 2.0), and leaving the end points out missed strips that overlap only along the silhouette (a lit rim near the apex showing through a nearer unlit part as a sliver beside the skew node, 4.256); across a cut that is not a contour (soft, self-overlap) the sheet painted later also fills the neighbor's adjacent strip's lit part (underpaint, rule 1), so no hairline of the base tone is left on the cut row inside a lit part; a sheet paints its cover when it overlaps a sheet painted before it by the probes' order OR by the strips' own overlap test (the probes, a few points inside each strip, missed a thin overlap along a junction, and the thin tube's lit tip showed through the nearer big tube beside the skew node at 2.146); painted back to front (ordered by their depths at probe points where they overlap); a sheet that overlaps one painted before it first fills its visible quads in the base tone (`cover`), then its lit quads. The Debug view draws the terminator (the visible ends of the lit arcs) in magenta. It also draws, in cyan, the shade borders a straight cone would have, computed in WORLD space (tube light: the light without its part along the axis; fixed on the object as the camera orbits): for each round 2-node mesh the two border generatrices (`tubeBorderLines`, dashed where they face away), and on each skewed arch two dots where they would cross the skew node's cross-section taken as a straight cone's (`tubeBorderDebug`: on a round arch, the middle of the border generatrices of the tangent cone of the arch's spheres just before and after the skew node, the same `tubeBorders` as the lines, so its normals tilt by sinT where the radius changes; on a squashed arch, the normals perpendicular to the tangent mapped onto the body). Through each dot runs a cyan curve along the whole arch, end node to end node (`archBorderCurves`, world space): it keeps the dot's angle around the arch in the arch's own frame (e1 = the arch plane's normal made perpendicular to the tangent, e2 = t x e1; the arch is planar, so the frame turns with it without twisting), with the radius' tilt sinT on round arches and mapped onto the body on squashed ones. The drawn tube shading is computed in the flat solid instead and slides about +-10 degrees around the tube over an orbit (blue tube: 55-71 vs 61.2 degrees). Not shaded yet: squashed nodes of plain meshes.

## Concepts
- **Mesh pieces.** Each node pair of a mesh is a *capsule* (two circles joined
  by tangent lines) plus a *fill triangle* from the mesh's projected centroid.
  At a shared node the capsule skips its cap there, and the node circle is
  drawn separately.
- **Joint node** (moon-phase node). A node shared by exactly two 2-node meshes.
  Its disc is divided into two colors by the joint ring (below): the
  *dominant* region, in the nearer mesh's color (`phase` >= 0, from the two
  meshes' camera-space directions, means meshA), and the *crescent*, in the
  other's. The capsules meeting at a joint are plain: they skip their cap there,
  are drawn back to front, and the disc is drawn on top.
- **Joint ring** (`jointCurve.js`, `jointSplit.js`). Each cone of a joint is the
  tangent hull of the node sphere and its far sphere, so it touches the sphere
  along a circle (`u . axis = sinT`). The two circles meet at the **touch
  points**, where the cones touch each other. The color split is one closed ring
  through them, **in a single plane**:
  - two cones tangent to the same sphere intersect in plane conics (Monge), and
    the plane contains both touch points. It does NOT pass through the node
    center unless the cones are equal (3.2% / 8.7% of the radius off at the two
    demo joints); forcing it through the center is what made the ring non-planar
    before. The plane is exact, not fitted: a cone tangent to the sphere
    S = |X-c|^2 - r^2 along the circle L = (X-c).axis - r sinT = 0 satisfies
    S = k L^2 (k constant), so the intersection S = kA LA^2 = kB LB^2 is the pair of
    planes sqrt(kA) LA = +-sqrt(kB) LB. The one that separates the cones (their far
    centers on opposite sides) is the ring's. An earlier fit to marched points swung
    the plane by ~30 degrees for a single frame whenever the marched set changed by
    a few points, and the back arc with it;
  - *front*: the intersection, touch point to touch point, in closed form: each
    generatrix of cone A meets the ring's plane at one point, and those beyond the
    tangent circle, within cone A and on cone B's frustum form the ring (within
    ~1.1-1.3 radii of the node); it ends exactly at the touch points. Computed in
    the flat solid below, recomputed each frame. With the plane fixed, the point on
    generatrix th is at t = -(al0 + radA w) / (nd + slope w), w = nu cos th + nv sin th,
    so every change between on-the-ring and off it (t = 0: the touch points; t at the
    cone's end; the pole of t; the two ends of cone B's frustum, which is linear in
    cos/sin once multiplied by the denominator) is at an angle given by
    a + b cos th + c sin th = 0. The ring is the run of arcs between those angles that
    ends at touch points on both sides (else the longest), cut into chords within
    `CURVE_TOL_PX` of the curve (`render.js`), not sampled at fixed angles. On screen (`screenLoop`) it is two exact
    arcs: the back is a circle (an ellipse seen along z) and the front is the plane's cut of cone A, the central
    projection from the cone's apex of its tangent circle onto the plane, so a homography of a circle
    (`homographyEllipse`: the dual conic H diag(1, 1, -1) H^T); a front that is a hyperbola keeps its chords. A squashed
    joint's back (the plane's cut of its ellipsoid) is an exact arc too; its front, the crease of two hulls, is chords. Marching A's generatrices out of
    B's sdf instead (and taking the longest run) flipped to the other crossing conic
    for single frames when the two were almost equally long (the ring went off
    course, e.g. at 2.904 in the focus view) and lost its ends near the touch points;
  - *back*: where that plane cuts the sphere (a circle through both touch
    points), the stretch around the exposed back (toward `M = -(dA + dB)`);
  - no touch points (arms far apart): the bisector great circle only.
  **Flat solid** (`flatView`, `computeJoints` in `render.js`). The renderer draws
  nodes as flat circles at their own projected radius and cones as the hull of two
  such circles, so the ring is computed in exactly that solid: every node is a
  sphere at (projected x, projected y, z = -depth * the joint node's px per world
  unit) with its projected radius, and the camera looks along -z orthographically.
  The orthographic silhouette of the cones there IS the flat capsules and the
  cone edges (the common tangents of the flat circles), so the ring matches them to the pixel: the back arc stays
  inside the disc (never beyond the rim), the touch points are on the rim, the
  intersection stays within ~0.01 px of every cone outline, and a
  planar ring projects to an exact ellipse. Earlier attempts projected a 3D ring
  in perspective (even with an affine fit to the disc) or blended a billboard
  projection with perspective; none could agree with the flat shapes, leaving a
  bump at the rim and a twist. Trade-off: the curve is recomputed every frame
  (~0.25 ms per joint), not one fixed 3D curve; it differs from the true 3D one by a
  few percent of the radius. Views where no ring point faces the camera (an arm
  pointing at it) give a plain disc.
  Only the part of the ring that faces the camera separates the colors (a
  crease point must face on both cones), so `projectJointSplit` takes the
  longest visible run, clips it to the node circle, and closes the dominant
  region with the rim arc on the dominant mesh's side (the side of the
  terminator that holds that mesh's far node). With no usable run the disc is the
  dominant color. The crescent is drawn at any thickness (below a pixel it
  antialiases to partial coverage and fades in as the ring leaves the rim; the
  dominant region's underlap is clamped to half the crescent so it can't spill
  over the rim). A cutoff at 1 px made a whole 1 px crescent appear at once.
  **Cone bodies stop at the ring.** The ring's plane separates the two cones, so
  the cone on the camera's side of it is the *front* one (`frontIsA` in
  `computeJoints`; this also picks the disc's dominant color). Each cone is drawn
  in its own color as the convex hull (`drawAtJoints`) of its other end's circle
  and, at the joint, the two points where its edges STOP: where the edge touches
  the ring (the contact point, `edgeContacts`, exact) or, if it doesn't, where it meets
  the node's circle. Each edge ends exactly at its stop (any extra hull point, e.g.
  the node's rim, makes the hull join the stop to it with a chord that runs on past
  it as a thin tail). The hull's closing chord between the two stops is routed
  through a point inside both the ring and the node circle (`joint.inner`, the
  touch points' midpoint), so the closing path lies entirely in what is cut out
  next. Two things are then cut out of that hull to get the body's outline
  (`drawJointBody`):
  - the joint's flat node circle (`subtractDisc`, `geometry.js`: the boundary
    outside it plus the circle's own arc, pulled in by the seam underlap so the
    body still reaches under the disc's antialiased rim); the joint disc draws
    that area;
  - the ring's projected interior (`subtractPolygon`, `geometry.js`: the boundary
    outside it plus the ring's own boundary). For the back cone the cut is
    inset by the seam underlap, so it reaches under the front cone's edge along
    the ring (rule 1).
  This applies to every cone arriving at a joint, including a split cone whose far
  end is a joint: its own part (split ring to joint) takes the same body, with the
  split ring's circle in place of the other end (`drawAtJoints` in `render.js`).
  The split ring is projected in perspective but the joint works in the flat model
  (its edges are the tangents of the flat circles), so the ring's points are first
  clamped into the flat capsule and given a copy on each flat tangent line
  (`alignToFlatCone`); otherwise the hull's edge to the contact is slightly off the
  line and runs past the contact as a thin tail. The exact edge/ring contacts are
  hull points too, so the outline leaves each edge at its contact.
  So the outline follows the ring where the ring leaves the node, the flat rim
  elsewhere, and the cone edges to where they touch either. The front cone also
  fills the ring's interior (minus the node disc), in the same path as its body
  (one nonzero fill, rule 3). That interior is the lens where the two cones
  overlap past the disc, and it lies inside the front mesh's silhouette. The back
  cone and the disc are drawn under it; `orderJointBodies` makes sure the front
  body sorts after the back one, split cones included (a split cone keeps its
  layered key, so the other body moves to the right side of it). All joints are
  settled together, not one at a time: a cone between two joints is one
  primitive, and settling the joints one by one let the second undo the first
  (orange drawn over blue at the blue/orange joint, 1.75-1.84 and 4.53-4.72,
  because the orange/yellow joint had put orange right after the yellow split
  cone). A back body that is itself the front at another joint stays put and
  the front body moves instead; each disc is kept after its (moved) bodies. Without that the
  two bodies, which also overlap a little outside the ring, could paint in the
  wrong order for some angles. No cuts, clips or chords are needed.
  This replaced an older design: a phase-based terminator ellipse, with a seam
  line from the capsules' edge crossing tangent to it driving a capsule cut, a
  seam band and a crescent trim. That needed constant patching of the tangent
  choice (hidden half of the ellipse, thin ellipse near phase 0, straight-through
  joints) and, against a 3D reference, fitted slightly worse (1,463 vs 1,394
  mismatched samples at the orange/yellow joint, 4,518 vs 4,344 at blue/orange);
  dropping it changes at most ~40 sliver pixels per frame.
- **Split cone.** A 2-node mesh sharing a node with a 3+ node mesh, drawn by
  `drawSplitShared` / `drawSplitFar`. The cone is the tangent hull of its two spheres, and its
  color changes at a *split ring*: the circle perpendicular to the axis at the
  host's *first contact* (`findSplitRing`, `splitRing.js`): the largest axial
  distance at which the cone's circle still meets the host. The host is its
  spheres, the true tangent cones between each pair (its capsules) and its faces
  (planes tangent to three spheres); `firstContact` takes each element's last
  contact and the largest wins:
  - sphere: the circle point nearest its center is in the center's radial
    direction, so contact is a quadratic in s;
  - capsule from the shared node: it and the split cone are both tangent to the
    shared sphere, so they meet in a plane (as at a joint); along each generatrix
    the plane's distance is a Mobius function of one scalar w = n.r(a), so its
    largest valid value is at w = +-W or a pole: closed form;
  - face: the circle's deepest point toward the plane is linear in s; kept if
    it lands on the face's triangle;
  - capsule between two other spheres: each generatrix's exit is a quadratic
    root, maximized over the generatrices numerically (rare: the cone must run
    along the host).
  Camera-independent and cached. It replaced sliding a 128-point circle out in
  64 steps against an approximate host sdf (ring within ~0.03 units of the old
  one; the old one also missed cones pointing into the host).
  - the part from the shared node to the ring takes the host mesh's color;
  - the rest keeps its own color;
  - each part is the convex hull of the projected ring and its end circle,
    except that the shared sphere only counts up to the cone's tangent circle:
    past it the sphere is inside the cone, so its rim points there are left
    out (they would paint host color past the ring when it is edge-on);
  - the host mesh does not draw the split node's disc; the cone owns it;
  - the cone is two primitives, `drawSplitShared` (host color, shared node to
    ring) and `drawSplitFar` (its own color, ring to far node), sorted in
    layers around the host: far parts of cones facing away from the camera,
    then every cone's shared part, then far parts of cones facing it
    ("facing" = camera on the far side of the ring plane, and the far node nearer than every host node: with the far node still behind the host's nearest node, the host's own pieces are in front of the cone, and drawing the far part over them cut the cone into the host at 3.406). A cone drawn as one
    unit let one cone's green half-disc land on another cone's far part when
    two cones share a host node. Cones facing alike are ordered by how much
    each points at the camera;
  - if the far node is a joint, the far part has no cap there (chord instead)
    and the joint disc is drawn after it;
  - no edge-on strip: a band of the far color laid over the host past the ring
    (when the far part is drawn first and the ring nearly edge-on) used to paint
    over the host's bulge beside the touch point. It was a fixed-width guess that
    popped on and off at its cutoff, and was dropped; near edge-on the host may
    show a small bite past the ring.
- **Batching.** Plain pieces (no joint end, not split) are *traced* into one
  path and filled once per run of consecutive same-mesh primitives, as a
  nonzero union. Every subpath must wind anticlockwise on screen.

## Rendering rules (learned the hard way)
1. **Underpaint, never on-top patches.** For a gap between two pieces, the
   lower piece reaches under the upper piece's *inner* edges, never its outer
   edges. Strokes or patches drawn on top create visible steps.
2. **A joint's dominant region reaches under the crescent's inner edge, not its
   rim.** The crescent's AA edge then blends over solid color, and the rim isn't
   drawn twice (rule 3). The reach is at most half the crescent.
3. **Same-color coincident edges bulge.** Two AA edges on the same outline
   stack (`1-(1-α)^n`), so the outline looks thicker and darker. Trace the
   pieces into one path and fill once, and don't refill circles that a cap
   already covers.
4. **No circular clip on the joint.** A clip's AA edge compounds with the
   fill's own edge.
5. **A sphere end of a cone is clipped to its own side of the split plane.**
   Drawing its whole disc paints that color over the other part, worst when
   the split ring is edge-on.

## Known limitations / next
- Shared nodes involving 3+ node meshes, beyond the split cone, aren't
  handled. Joints are limited to exactly two 2-node meshes (`findJointNodeIds`).
- Only the first shared node of a 2-node mesh is split.
- Batching only merges *consecutive* same-mesh primitives in depth order.
- `projectToScreen` flips world y: larger y appears higher on screen.

## GPU backends (illusion scenes; `src/gpu/`)
The frame is built once (`buildIllusionFrame`) and drawn by a backend: WebGL2 (default), WebGPU, or Canvas 2D (the reference and
the fallback; also used whenever Strokes is on, which has no GPU path yet). A GPU backend owns a canvas under `#game`; `#game` is
then a transparent overlay for the Debug view and the aim (`drawIllusionOverlay`).
- STENCIL-THEN-COVER, DRAW ORDER AS DEPTH (`plan.js`): every entry (a piece's fill, its crescents, a mover's shadow) gets a depth
  from its place in the back-to-front order (later = nearer). A fill: its triangles count the winding in the stencil (front faces
  up, back faces down: a canvas's nonzero rule), then its box is drawn at its depth where the stencil is not 0, clearing it.
  Entries with disjoint screen boxes share one stencil and one cover draw whatever their order (first fit on a 24 px grid): about
  30-50 groups per meadow frame, 2 draw calls each.
- EXACT CURVES (`tessellate.js`): each loop is a fan over its chord polygon, each arc piece (at most 45 degrees) a curve triangle
  (A, C, B) with unit-circle coordinates, keeping u^2 + v^2 <= 1; the triangle's own facing adds or removes the segment, so no
  inward / outward classification, no ear clipping, no subdivision. Checked: the winding-weighted area of the triangles equals the
  exact area (chords + elliptic segments, closed form) for all 15.6 k pieces of 8 meadow frames and hand-made loops (thin bands,
  crossing loops, figure eight).
- ANTIALIASING: MSAA. WebGL2 8 samples, curve edges by alpha-to-coverage from the distance to the ellipse; WebGPU 4 samples, curve
  edges exact per sample (`sample_mask` from u^2 + v^2 at the 4 standard positions). Per-sample coverage: no conflation seams.
- CRESCENTS: the moved shape's winding (all 8 bits) turned into a flag (bit 7 = outside it: equal 0 -> invert bit 7, not 0x80 ->
  0), the shape's winding in bits 0-6, cleared where the flag is off, then the crescent color. Parity for the moved shape (as the
  canvas's per-loop even-odd clip) drew rings inside curved tubes, whose chains of loops overlap.
- SHADOWS: the host ground's lit pieces' winding in bits 0-5, the shadow's parity in bit 7, cleared where no host, then multiply by
  the gray and add the color (light.js `shadeOverlay`, blend constant) where bit 7 is set and bit 6 not, setting bit 6 (INVERT: a
  REPLACE would write the test's reference) so shadows don't stack; then all but bit 6 cleared.
- GROUND UNDERLAY: neighboring ground pieces at different levels of detail leave true gaps up to about a pixel (the terrain's
  tolerance); per-sample coverage shows a 0.05 px gap as a full sample of sky (dots of (121,133,50) on (107,124,35)). A band of
  UNDER_PX = 2 canvas px along each ground piece's inner sides in its color, at the farthest depth, fills them (1 px left about a
  fifth). Segments cached per piece. Banded: inner cuts (shade, shore, lamp) and triangle edges that two ground shapes drawn this
  frame share (keys of their world end points, counted per frame); not contours, near cuts or edges facing the sky (a ridge whose
  next patch faces away). A band end meeting an unbanded side tapers to nothing over TAPER_PX = 3: half of a band on the outline,
  or a square end where an edge meets a contour, stuck out past the ridges as a ragged fringe (bumps per edge).
- Per frame CPU: tessellation into a float32 arena (no per-piece copies; kept / reused pieces cached), underlay segments cached.
Measured (headless Chrome, RTX 4060, 1600 x 900, flying, `npm run bench`): Canvas 2D total 26.6 ms (build 8.3 + draw 4.3 + raster),
WebGL2 15.1 ms (build 8.6, plan + GL 5.2, GPU ~1.3), WebGPU 17.3 ms. The GPU part is now small: what is left is the JS (the
frame's geometry ~8 ms, the plan ~5 ms). Pixel tests (`npm run test:render`): 0-55 pixels per view differ in flat areas (grass
hairlines antialiased differently), at night 0-2.
Tried and dropped: DEPTH-ONLY fills (no stencil; each loop triangulated into a simple polygon with inward arcs through their
control points): ear clipping failed on thin bands and cusps (two sides leaving a corner almost tangent), the loop's orientation
from a polygon through its arc points was wrong for thin bands, and every fix (splitting crossed arcs, chords for cusp pieces)
left loops off by thousands of px^2.

## Illusion performance (2026-11-21)
Flying frames of the meadow (headless Chrome, software raster, 1600 x 900): JS 19.4 -> 12.5 ms per frame. What does it:
- GROUND REUSE (`PATCH_REUSE_PX` = 0.25 canvas px, illusionRender.js): a triangle patch whose top faces the eye everywhere is drawn
  as its last built pieces under the affine map of its 3 corners, while its edges' middles and middle (on the surface) land within
  the tolerance; else rebuilt as the new reference. Not for patches with a contour, near cuts, Debug or Strokes.
- `gRange`: the exact range of the facing function g over a triangle (corners, each edge's parabola extreme, the stationary point
  inside), cached per frame: wholly back-facing patches are skipped before `patchPieces`, and "faces the eye everywhere" is exact.
- BATCHES: consecutive ground pieces of one color, positively wound (`positive`), are filled as one Path2D (`addPath`, under M for
  reused ones); each piece's path is recorded once per frame and shared with the underlay.
- grass: blades' bases and ranks packed in a Float64Array per leaf (`gen.P`), the thinning test with no root; `makeProjector`'s
  `projectPoint` / `toCamera` inlined (bit-identical); the movers' shadow hosts and ground objects' patches found from arrays built
  once per frame (no shapes x movers scans).
Pixel diff against the unoptimized code: only hairlines along patch edges (seams that batching removes, sub-pixel reuse), no flat
area differs.
2026-11-23 (Chrome, 6 bench views, build + plan JS: grass off 41.3 -> 27.5 ms, on 70.0 -> 61.4 ms): the grass edge's tufts run only with
Grass and Spikes on, skip a patch whose nearest depth is too far for any tuft, visit only the cells of each chord's band, and find edges
by interned integer ids (same spikes, bit for bit); the GPU underlay counts shared edges by interned ids, keeps a side's sampled points as
a plain array (a small Float32Array per piece cost more than the rest), rotates cos / sin along an arc; `curveSides` reuses its ends,
middle and quarter points in its halves and an arc's steps share their ends (sides within 1e-7 px). Merging connected same-colored
ground pieces was measured and not done: only pieces consecutive in draw order may merge (an object between them must stay between),
which removes 15-26% of the ground's sides; every patch's pieces are still built, so the gain is about the underlay and tessellation of
those sides, less the merge itself.
Grass faces (default) and leaves: shade is ALL OR NOTHING, from the sun's direction alone (the face seen is lit when it faces the
sun, else in shade; no partial shade band); faces then draws a blade only when its seen face differs from the ground under it (lit
ground: seen face in shade; shaded ground: seen face lit), whole. Drawn blades about 1160 -> 660 per frame; a grown blade is written
into one object kept per blade (`grownInto`, `b.view`), no copies per frame; the face test runs before the depth projection. Grass on:
build + plan 23.6 -> 21.5 ms (Chrome, plugged in). Tried and dropped: keeping a blade's outline under the affine map of its base
corners and tip (as ground reuse, keyed by growth / face / shade / fill, 3 check points within 0.25 px): 39-44% of the drawn blades
were reused in the bench views, but the frame time did not change (21.4-21.6 vs 21.4-21.8 ms): a blade is two arcs and a line, so its
check and the reference's recorded path / triangles cost about what rebuilding it does.
Light and shade, measured (grass off, Chrome): 2.3 of 11.4 ms. 131 of about 620 drawn patches are split (264 parts): their outlines
(arc cuts fitted like any side, roots on arcs sampled + bisected) are most of it; crescents (16) and movers' shadows (6) cost about
0.2 ms in the plan. Only 21.5% of the cut arcs are straight within 0.2 px on screen (drawing those as lines would save little).
EDGE-ON blades (grass.js `EDGE_PX` 1, `EDGE_ACROSS` 0.5): a curved blade under 1 canvas px wide on screen (2 |W| |n . v| px per
unit) AND seen more than 60 degrees from face-on is not drawn: thin because of the angle, not the distance (without the angle term it
also dropped far blades seen face-on: 661 -> 419; with it 661 -> 535). The tips' lines keep their width at any angle.
GPU underlay: a side's band is sampled straight from the piece's outline into scratch buffers, nothing cached or allocated per piece
(output identical); its polylines within `UNDER_TOL_PX` 0.5 (was 0.25: the 2 px band only covers gaps of about 0.25 px; 8240 -> 6300
quads). It costs about 20% of the plan; 62% of the banded sides touch a flat or reused patch (real gaps), 27% lie between two exactly
built neighbors (the same curve on both sides: a shared edge lifts to one quadratic), of which the curved ones may still need it in
WebGL2 (alpha-to-coverage is not complementary per sample); only the straight ones (6%) are surely safe to skip.
Pixel tests (`npm run test:render`): at the commit before these changes all 6 webgl2 views were over 200 flat px (242-1025, grass
hairlines); now 3-223 (view 5 over, with either underlay tolerance), night and webgpu pass.
**Per-pixel ground shade (both GPU backends, `groundShade.pixel`, set in main.js from the backend; off for Canvas 2D and while
Strokes is on, which rebuild with the geometric split).** The meadow is built without shade or lamp parts (shores stay). Each ground piece
gets 16 floats per frame (plan.js `groundId`, a RGBA32F texture): its patch's quadratic part, its slope and the eye's height over it
at the eye (computed in double on the CPU, so the shader only solves a quadratic in t), the eye's local x, z, its shade and base
colors. Cover vertices carry its id (stride 8). The cover shader (webgl2.js COVER_FS): view ray D from the pixel, hit
-a2 t^2 + (Dy - gx Dx - gz Dz) t + k0 = 0, of the two roots the one whose x, z is nearer the patch (the other is on its quadratic
extended: taking the nearest positive root scrambled far patches), P = eye + t D; shade from the field (shadow.js `grid`, an R32F
texture, the CPU's bilinear read), from the movers (ray P toward the sun against each capsule, up to 16, `F.casters`), all with the
sun down; lamp bands by 3D distance (up to 4); borders antialiased over a pixel (the field by fwidth of its value; movers and lamps
by the pixel's footprint on the ground, fwidth(P): no derivative inside a loop). Each piece also carries bitmasks of the movers and
lamps that can reach it (plan.js `reachOf`: a mover's ends and their shadows on the plane of the patch's lowest point, boxed and
padded by r / sin elevation; a lamp's reach against the patch's box): the shader tests only those. On WebGPU the loops over all
movers and lamps cost about 10 ms of GPU time per frame (WebGL2 hid it); with the masks the shader costs nothing measurable. A
fragment that is not ground returns at once (gid is flat per triangle, so derivatives stay defined; WGSL: `diagnostic(off,
derivative_uniformity)`); WebGPU's stencil-only box passes use a plain fragment shader. WebGPU: the same data as rgba32float /
r32float textures (textureLoad) and a second uniform block. The CPU's mover shadow overlays are
off. A sun change redoes only the field (`meadowSun`: about 40 ms instead of a 1.4-3.6 s rebuild).
Fixes by construction: wrong pairings and lost islands (the field is read directly), movers' shadows jumping on slopes (exact ray
hit), shadows darkening objects drawn before them (they are part of the ground's color), shadows lying on a tangent plane (they
follow the ground). Measured (same page, alternating, build + plan + GPU): WebGL2 37.4 -> 33.7 ms grass off, 61.1 -> 58.4 ms grass
on; WebGPU 40.9 -> 38.5 and 62.8 -> 60.2 (before the allocation-free masks). Lamp light now also lifts the movers' shadows (the
overlay never did). The shade-border TUFTS stand on the border the shader draws: the field's contour traced in the patch
(`fieldBorder`, illusionRender.js: marching squares on a 3-unit grid over the triangle, chained into polylines; lazily for the
patches near enough to grow tufts, kept per field version), the shade side's tufts in the shade tone and the lit side's in the
lit tone, each side told by the field at the tuft. (Standing them on `splitPatch`'s cut, which only approximates the border, put
their bases inside the shade or the lit ground wherever the cut missed it: spikes loose from the shade line.) Every tuft takes its
tone from the field at its own ground point (`tuftPiece`'s toneOf: a crest run crossing a border is a lit and a shade piece);
spikes carry no gid (the shader would tone them by the ground behind). End to end still slightly faster than the geometric split
(WebGL2: 35.3 -> 34.4 ms grass off, 56.4 -> 55.3 grass on).
SIGNED FIELD (shadow.js, all paths): the stored depth is the incoming shadow line minus the ground, negative on lit ground; storing
SL - H (exactly 0 on lit ground) put the read-back border on a staircase along the grid's cells (visible steps in per-pixel mode).
GEOMETRIC SPLIT FIXES (Canvas 2D, Strokes, the tufts' cuts): 4+ crossings: both pairings are built and the one whose parts' tones
agree with the field at more of a grid of points wins (the shorter chords joined a shadow blob's lit sides, -135, 375 drawn half
lit); a cut is a CHAIN of arcs, split where the border near the middles of its halves is off the arc by more than max(0.5, 1% of
the chord) (up to 3 levels). Drawn leaves: 0.11% -> 0.03% of the area in the wrong tone; patches over 5% wrong (all levels) 109 ->
43. Left: a blob entering through one edge and bulging past half the chord (-99, 411: 31% wrong; searching farther found other
stretches of the border and made it worse; needs the border traced through the field's cells). `capsuleShadow` finds the ground by
marching (steps of f / (L.y + 1.5 |L horizontal|)) and bisection: all 8000 sampled placements within 0.2 units (6 fixed-point steps
diverged on slopes at a low sun: 11% off by over 10 units, worst 334). Still in the geometric path: the shadow overlay darkens
movers drawn between its first and last host patch (24% of shadows). Remaining (software raster): sky + underlay + ground overdraw ~14 ms; JS: contour patches' `patchPieces`, grass.

**Frame tracker and cap** (main.js, every scene, top right): the mean time between drawn frames over the last second and its fps,
the slowest frame in that second, and the JS of `drawFrame`. Capped at `CAP_FPS` = 30 (the target; the button uncaps to one frame
per screen refresh): a frame is drawn when its due time has come (3 ms margin for the refresh's jitter), the next due one interval
later, so the average holds on 60 / 120 / 144 Hz screens; skipped refreshes are folded into the next frame's dt.
Budget (30 fps): 33.3 ms is a cliff on a 60 Hz screen (a 34 ms frame shows at 20 fps); aim at ~25 ms total on minimum hardware,
renderer JS ~12 ms.

## MODEL SCENE OPTIMIZATION REVIEW (2026-12-10, measured; items 1 - 4 done the same day, below)
Machine: Intel Iris Xe (ANGLE D3D11), 12 cores. One rig, knee 100, Light on, Debug off, 1600 x 900, eye orbiting at 90 units: build
4.4 - 4.8 ms, backend JS 1.7 (plan 1.3: skins' tessellation 1.0), GPU about 6 ms. GPU by pass (each with a sync, ~0.35 ms of it the
sync): masks 1.4, mask resolve 2.3, blur 1.8, fills 0.7, fades + bands 1.5, clear 0.45, resolve 0.4: the FADE ATLAS is about 60% of
the GPU and barely shrinks far away (far 500: 0.9 / 1.8 / 1.1). 4 rigs (crowd 2): build 16.4, backend 5.9, total 44.8 ms at close
size: costs scale with parts, so a whole figure (3 - 4x today's parts) would not fit as is.
- Mask resolve: ANGLE resolves the WHOLE 2048 x 2048 4x buffer whatever the blit's rectangle: a 2048 x 768 buffer took it 2.3 ->
  1.4 - 1.8 and the blur 1.8 -> 1.2 (same pixels). Blits per tile: slower (3.4). MASK_SAMPLES 2: no gain. Blur weights
  precomputed (no exp): no gain. FADE_TILE_SIGMA 1.5: -0.3 ms or so, in the noise.
- Build: hullSides 95 calls a frame, 26 memo hits, 69 computed (63 of 2 images, 6 of 3) 0.69 ms (sampled walk); rigAim's maxMinCap
  0.29; booleans (loopMinusEllipse, subtractPolygon, conicRoots' search) ~0.4; chart mapping (mapSkin) 0.44; fades' bands and
  borders (bordersOf, bandsOf, settle) ~0.7; GC 0.26. Far away (500 units) the build is no cheaper (4.8).
- Turning only (kept skin): build 1.3, backend JS 2.0, GPU wait 3.7.
Candidates in the report to the user that day: the mask buffer sized to the tiles; one mask raster per part for both fades;
closed-form hull of two images (common tangents, a quartic), rigAim warm-started, arc-arc hits by quartic; build + plan in a
worker (a frame's latency); reuse of far parts' skins when the eye moves.

**Done (2026-12-10), each checked pixel-equal or root-equal:**
- MASK BUFFER SIZED TO THE TILES (webgl2.js `sizeMasks`, webgpu.js the same): the multisampled color + stencil hold the atlas'
  top `atlasMh` rows (256-row steps; grown at once, shrunk after 30 frames under half). WebGL2: the tiles sit in GL rows
  [mh - used, mh) of the buffer AND of the atlas textures (a resolving blit must copy a rectangle onto the same one; a negative
  viewport origin, tried first, was clamped by ANGLE and moved every mask), the fade / band shaders read texel row y at
  `(top - y) / atlas` (uniform `top` = atlasMh). WebGPU: resolved into a texture of the buffer's size, then
  copyTextureToTexture into A. Frames: WebGL2 within 1 level in <= 61 channels (texture lookup rounding), WebGPU identical.
- HULL OF TWO IMAGES IN CLOSED FORM (geometry.js `hullTwo`, used by hullSides for n = 2, the walk as fallback when the
  roots make no sense): h0 = h1 squared twice is a quartic in tan t; each root t and t + pi kept where h0 = h1. A point image
  (Q = 0) makes the quartic a square: W's quadratic instead. 4000 random pairs (crossing, nested, points) against a dense
  envelope: same sides, angles within 1e-8. ~5 us a call.
- polyRealRoots SCALED: a quartic in tan t with a root near 8000 and the others under 5 lost every root in Ferrari (the depressed
  terms 1e15 apart): solved for x / lam (lam = max |a_k|^(1/k)), roots polished by Newton on the original.
- rigAim WARM START (`aimOf`): last frame's active parts first in maxMinCap's constraint list (same optimum).
- conicRoots IN CLOSED FORM: G along the arc is a trigonometric quartic, so is G'; in z = tan(s / 2) (s from the arc's middle)
  polynomial quartics; G' 's roots cut the arc into monotone pieces, a sign change in one is bracketed Newton. Plus an exact
  early-out (|K0| > |(K1, K2)| + |(K3, K4)|: no root). 20000 random arc / conic pairs: the old search MISSED crossings in 429
  (2%, near-tangent pairs, checked by a dense sign scan), the new one none; same roots to 4e-14 elsewhere; time about equal.
- THE BAND FRONT ARC'S SURFACE TEST (arcOf `faces`, added the same day for the thigh's light patch) was most of the build: 1408
  calls a frame (8 rings x (96 samples + 2 edges x 20 bisections x 2 calls)), ~7 solids each by 3 fixed-point steps with
  allocations: build 17 - 21 ms (modelBench, webgl2, Light on). Now 48 samples, one call per bisection step (14 steps, ~1e-5 rad),
  one exact step for a round ball, nothing allocated: build 6.4 - 11 ms (profile: faces 14 -> 2.5 ms a frame).
- ONE MASK RASTER PER PART (plan.js `pairs`, `fadeShare`; backends' DERIVE pass): a part's dark and light fades blur the same
  mask (skin + exempt) by different sigmas at different tile scales. Only the sharper one's tile is rasterized, over the region
  both need (the wider pad), blurred only over its own region (`M.blur`); the wider one's coarser tile (`M.from` = [R, ox, oy]:
  source texel = R coarse + o) is made in its first blur pass from that raw raster: each coarse texel its footprint's mean (n x n
  bilinear samples, n = ceil(R / 2) up to 4), then the x Gaussian. Frames within 4 levels of the separate rasters (WebGL2 and
  WebGPU alike: the area mean instead of a coarse 4x raster). modelBench total 19.7 / 17.4 / 16.7 / 9.4 -> 16.2 / 14.1 / 11.0 /
  6.9 ms (foot 220 / 110 / 45 / 15 px). WebGPU's atlas layout now has a filtering sampler (binding 2) and a filterable texture.
- THE FRAME WORKER (illusion/frameWorker.js, the user's decision: a frame of latency): ?scene=model with a GPU backend builds AND
  plans each frame in a module worker; main.js only draws (`F.plan`, `F.skyP` ready made; the backends plan / compute the sky
  themselves without them). The plan's typed arrays are cut to their used length and transferred (no clone of the frame's
  skins); the worker keeps its own scene, so main.js sends with each request the state the build reads (`requestFrame`: camera,
  debug, strokes, skinFill, lighting, focus, light, borderBands) and the pose (`buildModel`). One request out at a time; asked
  while busy, the next goes when it returns, with the state then; a frame is drawn when it arrives. The Debug overlay (#game) is
  the worker's OffscreenCanvas (no 2D context on the main thread then; its size set by the worker). ?worker=0: as before.
  Same pixels (screenshot bytes identical with Debug on). Flying (headless): main thread JS a frame 5.7 - 7.3 -> 0.4 ms, 30 fps.
- FACES: MEMO, WARM START, LEANER (arcOf, `r.faceMemo`): the facing arc per ring is kept and reused while the eye's position,
  the view's direction (the eye's plane test), fit and Debug (the leg tiers morph balls) are the same; else last frame's arc is
  checked (12 samples in it, 8 outside) and its ends found from where they were (steps doubling from 1e-3 rad, halved to 8e-6
  rad); anything off: the full search. The test itself: per side its solids flattened once, no allocation, sqrt for Math.hypot
  (slow in V8), angles wrapped by a branch: 2.9 -> 1.5 us a call. Moving eye: 608 -> ~393 calls a frame, arcOf 1.5 -> 0.8 ms.
  Same pixels (single frames identical).
- PER-OBJECT REUSE (`r.keptObj`, `depsOf`, `emitKept`; Debug off): the whole rig failing reuse, each object (foot, segment) built
  on the rig's chart keeps its own record and is redrawn under its own affine map while its images AND its neighbors' (objects
  sharing a border ring: joins and patch cuts use their lines) stay within MODEL_REUSE_PX, with the whole rig's checks (its
  side's tiers, shading, toes' turn). A reused object is skipped as one off screen (its pieces unbuilt); all lines are still
  built (`need` ignores objects), so neighbors' joins are the same either way; every object reused: nothing built. With objects
  reused r.kept is null (incomplete set). Measured (orbit 0.7 deg a frame / a quarter of that): objects reused a frame of 8 at
  radius 120 / 250 / 600: 0 / 0 / 4.1, slow 0.1 / 1.4 / 5.0. Even an object's own images alone (tried) pass nothing at 250 at
  full speed: perspective moves them off any affine map by > 0.25 px a frame. So it pays far away or moving slowly.
- BUDGET MEASUREMENT: HEADLESS RUNS START IN TURBO. The first ~3 - 5 s of load run about twice as fast (build, plan and GPU
  alike: the same still view went 1.06 / 1.88 / 4.70 -> 1.86 / 3.93 / 8.4 ms after 100 frames, plan sizes identical, a 20 s
  pause did not restore it): the slower state is the SUSTAINED one, and whichever mode a bench runs first looks best. Compare
  versions in ONE page (both module trees, `/src` and a copy), after a 10 s warm-up, interleaved ABAB (scratchpad budget2.mjs).
  Sustained, this round (build / backend JS / GPU wait = total ms, OLD -> NEW):
  r120 orbit 12.4 / 3.9 / 11.6 = 27.9 -> 11.0 / 4.0 / 13.8 = 28.7; slow 12.5 -> 10.3 build; turn 5.6 -> 3.2; still 4.7 -> 1.7.
  r250 orbit 12.0 -> 9.8 build (27.1 -> 26.9 total); slow 10.4 -> 8.3; turn 7.0 -> 5.3; still 5.1 -> 1.7 (16.3 -> 12.0 total).
  r600 orbit 8.9 -> 6.6; slow 8.2 -> 5.7; turn 6.4 -> 4.3; still 5.0 -> 1.5. GPU wait unchanged by this round (pairs differ both
  ways by 1 - 2 ms: noise). With the frame worker (main.js), build + plan run off the main thread: a frame costs about
  max(worker build + plan, main draw + GPU), not their sum.
- FRAME WORKER NOW OPT-IN (?worker=1; the user: no input delay, it is for a game): flying headless, input read -> frame drawn
  (CPU side) 10.6 - 14.7 ms mean (p95 14 - 31) with the worker, 8.2 - 8.4 (p95 11 - 12) on the main thread: messages and
  thread hand-offs cost more than the build moved, and at the 30 fps cap the main thread has time to spare. No pipelining was
  ever done (that would add a whole frame).
- REAL GPU TIME (webgl2.js `gpuTiming`: TIME_ELAPSED queries per pass; results only after yielding to the event loop): the
  benches' "GPU wait" (11 - 14 ms) was mostly the readback stall. Sustained, r120 moving 5.4 - 5.8 ms: masks 0.46, mask resolve
  0.15, blur 0.19, clear + sky 0.35, fills 0.48, fades' re-winding of the skins 0.72 + clearing 0.36, fade covers 0.47, BAND
  covers 1.6 (the largest: per pixel over each band's whole box), final resolve 0.54; r250 2.8 ms. Candidates: band covers cut
  to the band's reach along its arc (not its box); the fades reusing the fills' skin winding.
- GPU ROUND (2026-12-10, pixel-identical in both backends; r120 moving GPU 5.8 -> 3.5 ms):
  - BAND COVERS 1.6 -> 0.5 ms: the band shader returns alpha 0 where nil instead of `discard` (a shader that may discard keeps
    the GPU from testing the stencil before it runs: every pixel of the band's box ran it, off the skin too). Tried first: the
    cover as a strip of quads along the exact arc instead of the box: no gain once the stencil test runs early; dropped.
  - ONE FADE GROUP PER SKIN (plan.js): a skin's fades and bands (consecutive entries, one T) share a group, the skin wound once
    (each had its own group, the boxes overlapping: 4 - 5 windings of the same skin); covers drawn in entry order (G.runs) and
    KEEP the stencil (both backends' fade / band pipelines), the group's clear after. Windings 0.72 -> 0.24, clears 0.36 -> 0.12.
  - polyRealRoots ON SCALARS (geometry.js: quadRoots, cubicRoots, quarticRoots, scaledRoots): the same steps, no arrays or
    closures; bit-identical to the old on 300k random / constructed cases, 4.5x faster (a frame's 0.45 ms -> 0.14, turbo).
  - Left on the CPU: the build profile is flat (faces 0.55, loopTris 0.4, hulls, mapping, GC 0.3; turbo ms). Sustained totals that
    day ran far below the earlier round's (build ~3 ms orbiting): the machine's state swings more than these changes.
- PINNED (2026-12-11, the user): a STRUCTURAL change to the CPU build (beyond per-object reuse) is on hold, to reconsider only
  when a frame gets close to the 33 ms budget (more parts of the figure, game logic).
LEFT: the sustained orbit build is still ~10 - 11 ms close up (stages, r250, moving: lines 0.8, foot pieces 0.6, shading 1.0,
mapping 0.5, setup 0.3 at turbo speed); the GPU wait ~11 - 14 ms while moving is now the larger share.

## Optimization backlog (these change pixels; verify each with the AA sim)
- Batch joint capsules and the split cone into unions too (rule 3).
- The squashed joint's front ring (the crease of two hull cones) has no closed form: chords through a spline of exact points.
- `firstContact`'s capsule between two non-shared host spheres scans 72 angles as seeds and refines the two best peaks
  by a golden section (cached, so it only runs when a node moves); a closed form is a high-degree polynomial.

## Performance notes
- Axial squash (no squashed joint node or host any more): the squashed joints' and split rings' Newton solves are gone; the
  root search for arcs (`conicRoots`) bounds the second derivative, as the first-order bound piled up millions of halves
  around the double roots where a ring's two arcs meet tangentially. Full scene (rebuilt) 2.4 ms per frame.
- Joint bodies and rings with exact arcs (no far-rim polygon in the booleans, no 2-degree disc arc, a round ring is 2 arcs instead
  of ~150 chords), and the squashed ring's solves (8 starting nodes instead of 12: 18 solves per joint instead of 23; a hull probe
  whose window misses the maximum climbs on from its edge instead of scanning all 96 generatrices: 3 full scans per joint instead
  of 46; Newton warm-started 0.02 past the last frame's root): full scene 5.45 -> 5.0 ms per frame against the version before
  (JS only), with the bodies' booleans now on arcs.
- Skewed arches (basic scene: 26 -> 7 ms per frame, JS only; the outline is the shading's strips, no capsule chain to trace): the shading's rows are exact projected conics placed by a screen
  tolerance (31-53 main rows instead of 64 + bisections), the sheet tests use boxes and memos, and a flat ribbon's capsules between
  grains thinner than the chord tolerance are the hull of the segments' ends (no common-tangent quartic). `ellipseTangentAngles`'
  Newton polish stops once converged.
Per frame, normal view, about half the time of the previous version (profile with a
Node harness, see Debugging). What is closed form or cached now:
- `findSplitRing` / `findLastContact` are cached per cone against a snapshot of the
  numbers of the nodes they use (one entry per cone, so no growth when nodes move).
- Joint cone edges (`edgeContacts`) come from `a = psi +- acos(-axis.z tanT / Wz)`, not
  a 720-angle scan; the ring's range and its chords are described under "Joint ring".
  The second cone's normal along the ring is its generatrix normal, not a
  finite difference of the frustum sdf.
- `subtractDisc` / `subtractPolygon` walk the polygon's vertices plus its exact
  crossings with the cut (no resampling), with bounding-box rejection against the cut.
- `alignToFlatCone` uses the capsule's closed form (two tangent segments, two arcs)
  instead of hulls of 180-point rims. The crescent's area is exact (polygon + circular segment).
- cos/sin tables for the 128-point circles; `seamUnderlap` is read from the
  transform once per frame (`frame.pxPerUnit`); `findSplit` once per mesh per frame.
- A 2-node mesh's fill triangle is flat (centroid on the line between its centers) and
  is not traced. `drawTriangle` / `drawPairCapsule` were unreachable and are gone.
- Squashed joints (demo: 5 of them; 39 ms -> 7 ms per frame): hull cones and probes work on scalars (`shape.Q`, no
  {x, y, z} objects in the inner loops) and every normal is exact (Newton on g from an interpolated phi, no
  interpolation used as the answer); the ring is a few exact solves (about 18, was 195) plus a Hermite spline whose tangents
  are the exact `nA x nB` with lengths `2 L / (1 + T . c)` (exact for a circle), checked by the distance from an exact point
  to the spline (not by comparing the spline at an equal parameter value, which measures the speed, not the shape); each
  solve starts from the last frame's `t` / azimuth (`MEMORY` in `jointCurveGeneral.js`, keyed by the joint node) and an
  unchanged joint returns the same curve and edge stops.
- Layering: pieces are tested for overlap by capsules along their axes (`piecesOverlap`), not boxes; a clipped pass fills a
  `Path2D` built once from the piece's recorded path (a plain-object recorder, no Proxy) instead of replaying hundreds of
  path calls per strip: canvas calls per frame 8.5k -> 2.3k in the demo.

## Debugging
- The **Debug** button turns all the debug views on and off together
  (`debug.on` in `config.js`, off at load; `debug.gap` / `cone` / `joint`
  choose which views it shows):
  - gap: paints the background magenta, which makes seam gaps show up;
  - cone (`coneDebug.js`): draws, on top of the frame, where each split cone's
    surface meets its host mesh in 3D (root-found along the cone's
    generatrices): amber = the split ring the split cone uses (dot = where it
    touches the host), pink = cone ∩ other host spheres (the curves on the
    capsules and faces aren't drawn). Dotted = buried in the host;
    otherwise solid = near side of the cone, dashed = far side. Lime dot = the
    cone's *last* contact (`findLastContact`): walking each generatrix from the
    far node inward, its entry is where it first goes into the host; the amber
    dot is the generatrix whose entry is farthest out, the lime one the
    generatrix whose entry is nearest the shared node. A hollow lime ring means
    that generatrix never enters the host and reaches the shared sphere at its
    tangent point. (Splitting the colors at a ring tilted through both dots was
    tried, with the ring rebuilt in the flat solid, a front-arc split and the
    host clipped at the ring, and dropped: in 3D the host covers parts of a
    tilted ring at some angles, so any 2D border there clips awkwardly.)
  - joint (`jointDebug.js`): each 2-to-2 joint's ring in the flat solid:
    magenta = touch points, cyan = the cones' intersection (front of the ring),
    green = the plane's circle across the sphere's back; solid where it faces
    the camera, dashed where it faces away. Each cone edge's stop
    (`joint.contacts`): black dot = where it touches the ring, hollow ring =
    where it ends on the node circle instead. The label gives the phase and the
    front mesh's color;
- The **Angle** slider at the bottom picks the camera's orbit angle (it pauses the
  orbit; while it runs the slider follows it). Use its value to report an angle.
- The **Focus** button (`focus` in `config.js`, off at load) centers the camera on the bounding sphere of the first mesh of 3+ nodes (`focus.meshId` picks another) and magnifies until all of it fits on screen at any orbit angle (`focus.fill` of the half-height); it draws only that mesh and the meshes sharing a node with it (`focus.meshIds`, set in `main.js` `focusFrame`). Everything is still computed with all the meshes.
- The **Dark mode** button swaps the background between white and black.
  Light gaps show on black, dark ones on white.
- Chrome is installed (`C:\Program Files\Google\Chrome\Application\chrome.exe`), so a frame CAN be looked at: copy `src/` and a small test page
  (import `renderShells`, set `camera.orbitAngle` / `zoom`, `debug.on`) to a scratch folder, serve it with `python -m http.server`, and
  `chrome --headless=new --disable-gpu --window-size=1000,700 --virtual-time-budget=4000 --screenshot=out.png <url>`; `--dump-dom` returns
  numbers computed in the page (pixel diffs of two renders). Software rendering: a GPU may antialias differently. Use it for a reported bug.
- The browser can't be seen from Claude Code otherwise. Geometry is verified with
  headless Node harnesses: the modules are bundled into one script, run in a
  `vm` with a stubbed canvas context, and sampled over the camera orbit. Use a
  point-sampled raster to diff against a reference copy, and a
  coverage-composited rasterizer for AA effects. A refactor should show
  0 differing samples; a change from sampling to closed form should differ only
  within a pixel or two of an edge (check there are no differences in flat areas).

### Cheek arches to the waist (2026-12-12, tried and removed)
Curved debug lines from each cheek's inner side to a fixed "dimple" point on the waist ring (back + 0.5 x own side), one conic
arriving tangent to the ring's image. Problems met: the start's tangent pick swapped (by PB's side: 145 px jumps; by the ring's
turn: wrong side with the eye below the ring's plane; by the turn keeping the cheek inside: ties where the arc straightens);
ends slid outside the lower torso (cheek's outer border past the cheek - waist straight lines; dimple on the ring's far half,
visible test (P - c) . (eye - P) > 0, folded onto the near half). The user asked to drop it (fps fell) and start simple: the
straight inner lines from each cheek to `waistBack` (the midline point on the waist) are back.

### Groin lines arrive along the midline's image (2026-12-12)
The thighs' groin lines (common tangents of the leg opening's image and the MIDLINE_LEGS stretch) arrived along the 3D side
axis's image (a bowl / arch, both sides tangent to each other) and so met the midline at an angle (user, pos -41, 144, 12,
yaw 348, pitch 6: two lines touched the stretch's ENDS, pubis and cleft, at 55 and 78 degrees). Now the end handle is the
midline image's tangent there: straight where the line touches the stretch inside, bent into the midline at its ends.
Then (same day, user, pos 29, 188, 1, yaw 541, pitch -61, from above): all four lines touched the stretch's ENDS, both sides at
the pubis and both at the cleft, meeting in sharp Vs. Rule now at an end: merge into the midline (handle along it) for a lone
line; turned toward crossing the midline square when the other side's line meets the same end (gamma = 90 x min(1, a/30) x
min(1, b/30), a / b the two lines' angles to the midline), so the pair makes one smooth line; a lone line past 75 degrees also
turns to crossing (merging would flip at 90).
Then (same day, user: mostly straight, the curved ones S-shaped and off their outlines; "as the thighs and calves do"): the
groin lines are BENT SIDES (rig.js GROIN_BEND 15, GROIN_ROUND 0.7), bentSide's rule with the midline stretch as the second
outline: each end turned round its own outline by the bend from the straight common tangent, the midline's end at the stretch's
SUPPORT for the turned normal (`curveSupport`; a corner at pubis / cleft holds it), one conic arc. Two cuts were needed: the
stretch is an OPEN arc (its hull's edge across the mouth, pubis to cleft: a support leaping to the other end stops the turn at
the corner), and each end moves at most a quarter of the line's length (a flat midline on screen and an edge-on opening, a thin
ellipse, slid the ends past each other: tangents met behind; bentSide's radius cut assumes a circle). Orbit sweep: straight
fallbacks 1% (were 75%); worst end jumps 170-200 px, the straight common tangents' own (pubis <-> cleft swap), not new.
Then (same day, user, pos 27, 162, 31, yaw 221, pitch -5): a line went for the cleft's point (the stretch's end, a corner of the
two-arc stretch) and crossed the midline, which runs on there into midBack (and midBelly at the pubis). At a stretch end the
arc now arrives along the midline, carrying on past the end into the neighbor arc (handle back into the stretch; the other
way, out of it, half the views had no arc). Where that does not fit one arc (about 6% of orbit views at hip height) the plain
bent arc (turned angle, may cross); straight fallbacks stay under 1%.
Then (user, pos 31, 190, 4, yaw 188, pitch -50, from above): both legs' lines met at the pubis and at the cleft, each merging
into the midline: a cusp. At a shared end the arrival turns from merging toward crossing the midline square, gamma = 90 x
min(1, alpha/30) x min(1, beta/30) (alpha, beta the two sides' straight lines' angles to the midline there). Where the
crossing direction lies along the line itself (no arc fits) the start's turn eases back toward the straight tangent (bisected)
until it fits, down to the straight line through the end: smooth from both sides. Those straight pairs are 4-12% of orbit views.
Then (user, pos 62, 254, -4, yaw 179, pitch -54: "still bending the other direction"): GROIN_BEND made NEGATIVE (-15, outward,
as HIP_BEND): inward bowed both sides of the pubis V toward each other, sharpening it. And the shared end's crossing direction
is now the pair's OUTER BISECTOR (this line's direction from the end minus the other's), not square to the midline: a slanted
midline put the square direction inside one side's line and that side went straight (lopsided pairs).
Then (2026-12-13, user: the groin lines too straight, more curved): GROIN_BEND -15 -> -30 (still outward).
Then (2026-12-13, user, pos 27, 180, -1, yaw 180, pitch -43: both lines straight): at a shared end the outer bisector came from the STRAIGHT starts, nearly collinear through the cleft from above / behind, so the bisector ran along the lines and no arc fit (eased to straight). Now from both sides' BENT starts (`turnOf`: the turned, quarter-cut opening end), which leave that line.
Then (2026-12-13, user: two lines per thigh, one from the ring's NEAR side, one from its FAR side): `tansOf` picks, of the outer then the INNER common tangents (`curveInnerTangents`; the stretch's normal t + pi, the walk turned the same way), per side of the ring (`frontOf`) the first touching there. At pos 27, 180, -1, yaw 180, pitch -43 the outer pair already was one near, one far. The real cause of the straight lines there: the ends sit on the stretch's END corners (pubis, cleft) with a FORCED arrival (merge / pair bisector); the start's fixed outward turn disagrees with it, no arc fits, straight fallback (3 of 4 lines). The two pubis lines run collinear through it (bisector along them).
Then (2026-12-13, user: option 2): the forced arrival at the stretch's ends REMOVED (merge along the midline, the pair's outer bisector, `endDir` / `angTo`); every groin line is the plain bent arc, arriving at its own turned angle, the two legs' lines meeting at the pubis / cleft in a soft corner. Tried first and dropped: the start mirroring the forced arrival (a hook at the cleft). At the pose above all four lines now bow outward.
Then (2026-12-13, user: closed formulas only, no sampling): the groin lines' search is CLOSED FORM (`screenConic`: each midline arc's image an exact ellipse arc, w' = w z_x / sqrt(z_a z_b); `conicSupport`; `conicTangents`: hullTwo of the opening with each arc's ellipse and ends, kept where the supports agree; the quarter cuts where a circle meets an ellipse, a quartic, `circleEllipseNormals`; the mouth stop at the chord's normal). Before: 360 normals x golden sections, about 40 000 projected points per opening per frame (80 000 with the inner tangents): the Debug view's frame rate. The near / far pick and the inner tangents were dropped (they changed nothing at the pose).
Then (2026-12-13, user: the midline as ONE ELLIPSE, the four arcs' joints and the stretch's open ends caused too many problems): rig.js MIDLINE, a planar ellipse in the midline plane, center (0, 0.595, -0.002), semi-axes 0.1125 up / down and 0.055 forward / back (widest at the waist's middles, lowest at the crotch; its upper half inside the torso), stored as an `ellipse` ring (`r.midline`), drawn as four quarter arcs (`midCurves`). The groin lines: hullTwo of the opening's image and the midline's (closed form), the turns cut by circleEllipseNormals; the screen-arc helpers (screenConic, conicSupport, conicTangents) and the mouth stop removed. Seen from above and behind each thigh's second tangent touches the ellipse's TOP (inside the torso).
Then (same day, user: nothing of the midline above the waist ring; the red dots removed): the midline is the ellipse's LOWER HALF (front middle, under the crotch, back middle; `midCurves` two quarter arcs). Groin lines: hullTwo with the ellipse kept where the touch point is on the arc (D's side of the chord F K), plus hullTwo with the end points F, K, kept where the supports agree; the turn stops at the quarter circle and at the chord's normal (no leap across the open side). Landmarks waistFront, pubis, crotch, cleft removed (`core` has no balls); waistBack kept for the cheek lines.
Then (same day, the user: confusing, start fresh): the MIDLINE (rig.js MIDLINE, midline / midCurves, its drawing) and the GROIN LINES to it (SOLIDS core `curve` sides, GROIN_BEND, the renderer's `curve` block and its helpers) REMOVED, with the landmarks waistFront, pubis, crotch, cleft. The core keeps its two hull sides (waist - openings); waistBack stays for the cheeks' inner lines.
Then (same day, user): waistBack and the cheeks' inner lines to it (SOLIDS cheeks) removed too.
### Debug view speed (2026-12-13)
User: Debug under 10 fps at pos -45, 136, 1, yaw -362, pitch 22 (close to the thighs). Profile: 85% in `unionOutline` (the parts' dashed outlines: pieces flattened to 0.05 px, every segment's middle wound against every other piece: quadratic in the points, which grow with the size on screen). Replaced by src/core/conicUnion.js `unionOutlineExact`: edges as rational quadratics (arcs cut at 90 degrees), crossings as F's implicit form b1^2 = 4 w^2 b0 b2 along E (a quartic; a quadratic for a line), pruned by boxes, the control triangles' separating axes and a Bernstein sign test; inside by an exact winding number (a quadratic per edge); the kept pieces drawn as exact conics (`bez`). Frame at that pose: 220 ms -> about 27 ms (Debug off 2 ms, unchanged); of the rest about half is native (GPU, full detail tiers, no frame reuse in Debug, by design) and the union still about a quarter. Debug only: the real view does not call it.
Then (2026-12-13, user: the cheek - thigh lines should curve INWARD to meet the thigh's outline smoothly): SOLIDS cheeks' cheek - legOpening pairs get `bend: CHEEK_THIGH_BEND` (20, inward, as LUMP_BEND) and LUMP_ROUND: bentSide turns each end round its own outline, so the line arrives tangent to the opening's image.

- 2026-12-13, CROTCH line (the user: a curved blue line joining both thighs): core solid side legOpeningL - legOpeningR, `outside: 'waist'` (the pair's side away from the waist), `bend: CROTCH_BEND` 20 (inward, toward the waist: an arch between the thighs, tangent to both openings' outlines). The pick swaps only seen straight along the body (from above or below).

- 2026-12-14, LOWER TORSO FILLED (the user: enclosed by its blue lines, borders the waist and both leg openings): SEGMENTS `torso` (not mirrored, no tiers), piece `{ solid: 'core' }`: illusionRender `solidLoop`, the hull of the core's `hull` parts' images with each hull edge its drawn line (`hullEdgeOf`, shared with the Debug lines), joined round the images (straight where the bent ends overshoot). The crotch side became a `hull: CORE_HULL` edge (was `outside: 'waist'`) so line and fill agree. `next: [null, thighL, thighR]` for ringOrder. An OPEN border (one owner: the waist) gets no band (it drew the placeholder green). The cheeks are not part of the fill yet; the waist's image is filled as a cap.

- 2026-12-14, the BUTTOCKS in the torso's fill (the user): pieces `hull: [waist, cheekL/R]` (their two straight lines) and `between: [cheekL/R, legOpeningL/R]` (the region between the two bent cheek-thigh lines, the pair now a segment pair, built with Debug off too). The torso object now owns the cheeks solid (no longer Debug only). Their bends follow the leg's detail (legDetOf by the side letter).

- 2026-12-14, CHEEKS lowered to anatomical height (the user: only the cheek, nothing else): center y 0.543 -> 0.52, up semi-axis 0.042 -> 0.05 (fullest point about the hip joint's height, gluteal fold 0.501 -> about 0.47). Measured before (placeRig, standing and flexed): the ellipsoid now reaches through the leg opening's DISC (implicit min 0.56 < 1; it was clear at 1.42), i.e. the 2026-12-09 rule 'cheek above the opening's plane' no longer holds. The user chose this; watch the fold and the thigh's ring order there.

- 2026-12-14, OPEN: a wedge of the right THIGH missing at hip flex 76, eye within about 2 cm of its top ring (pos -6.90, 136.00, 37.42, yaw 248.8, pitch -4.7, view 1280x551; also pos 1.51, 147.04, 36.61, yaw 252.5, pitch -25.8). Measured: eye 4-7 cm OUTSIDE the torso's core hull (not inside the body), 1-2 cm off legOpeningR's plane on the torso side; the ring reaches BEHIND the real eye (real depth down to -0.66 / -1.99, NEAR 1), the knee too; built on the rig chart and clipped by chartMap. The ring's image is a sliver whose tips are the two tangent points. With the thigh's sides STRAIGHT (bend 0) there is no wedge; bent (THIGH_BEND -10, innerBend -7) the side's mapped top edge leaves the tip below the straight line (slope 0.11 vs 0.03): the outward bend shows INWARD on screen, the region between it and the ring's edge uncovered (the Debug union outline agrees: the loops themselves). 3 units back along the view: fine. The ring all dashed (user): ringNormal is the thigh tube's normal and the eye lies in the tube's extension past the ring. Cause of the flip not found yet (sideLocal frame / arc mapping across the clip).

- 2026-12-14, LEG OPENINGS AT MOST ONE PLANE (the user: convex parts keep the draw order right; past it the two openings' planes crossed inside the lower torso): placeRig's `follow` turn of each opening (share CHEEK_SHARE of the hip flex, about its groin crease) stops, in closed form, where its normal's sideways part reaches 0: there the mirrored left and right openings lie in ONE plane. Measured (scratchpad ringPlanes.mjs): angle between the planes 51 deg at rest, 27 at flex 30, 3 at 60, 0 from about 63 on (to 120). The cheeks still turn by their share past that.

### Leg openings turn WITH THE THIGH about their top point (2026-12-15)
The user: the thigh went thin from the side as the hip flexed (forward and back). Cause: the leg opening turned by CHEEK_SHARE (0.45)
of the flex, capped at one plane (2026-12-14), so at high flex it lay nearly along the thigh; seen from the side it was a thin
slanted segment (side thickness 6 / 8 / 9 / 9 cm at 0.1 / 0.25 / 0.5 / 0.75 of the thigh, flex 120). A third ring below it was
rejected by the user (the thigh would still start thin). Now (placeRig `aimTurn`, RINGS `follow: { aim: 'knee' }`): the ring turns
about the side axis through its own TOP point (highest at rest; the user: it must not dig into the torso) by the angle the line
from that point to the knee turns (closed form, atan2), so it keeps pointing at the knee. The cheek (`aimWith: 'legOpening'`,
`share: 0`) turns by the same angle about the same point, keeping its rest relation to the ring. Measured: side thickness
16 / 17 / 15 / 12 cm at every flex -20..120; the openings' planes keep their rest angle (51 deg) and meet outside the lower torso
at every flex (grazing from ~100), so the one-plane stop is gone (code removed; CHEEK_SHARE kept unused). Still OPEN: the sharp
angle between the thigh's outline and the cheek -> opening line at high flex.
Same day, the user: the cheek turning fully with the opening distorted the back. The cheek now takes CHEEK_AIM_SHARE (0.5, by eye)
of the opening's turn (`aimShare`), about the same top point.
Then the user: start with the cheeks NOT MOVING: CHEEK_AIM_SHARE = 0 (the cheek keeps its rest place at every flex).
REVERTED (same day, the user): the openings' bottoms (the groin, drawn by the crotch line between them) rose with the thighs.
Back to b72391d (CHEEK_SHARE about the groin crease, one-plane stop). The thin thigh stays OPEN; another way to be found.

### The leg opening's top slides toward the waist (2026-12-15)
The user: as the hip rises, the thigh ring's top slides toward the waist, as in life. RINGS legOpening `follow.slide` (TOP_SLIDE 0.6)
`to: 'waist'`: after the groin-crease turn, an affine map lifts the front point P1 straight up by slide x flex/120 x its height below
the waist center; the groin end P2 stays (planar ellipse kept). Side thickness (cm at 0.1/0.25/0.5/0.75, from the ring center):
30: 23/21/17/14, 60: 25/23/18/14, 90: 16/20/17/13, 120: 9/11/11/11 (0: 16/16/14/12; before the slide, 120 was
6/8/9/9 measured from the hip joint). The openings' side normal keeps its rest sign at every flex (no crossing).

### Leg opening: a second placement at full flex, blended (2026-12-15)
Replaces the forward turn about the groin crease and the top's slide (TOP_SLIDE removed): the ring's FRONT TOP (at + b) and BACK
(at - b) move from rest toward OPENING_FULL's by smoothstep(flex / 120); the GROIN (at - a) stays; at = mid, b = half the chord,
a = at - groin (any two vectors are conjugate semi-diameters: an exact ellipse at every step). `axis` turns by the whole flex.
Backward flex keeps the old turn. Anatomy: at deep flex the crease under the buttock is gone, the ring's back sits near the sitting
bone; its front top meets the belly under the waist. First values: front [0.052, 0.565, 0.046], back [0.05, 0.492, -0.023]: at 120
the lowest point 4 behind / 10.5 below the hip (was 5.8 / 16.7, the sharp point), the top 10 above (waist 11.4). The side normal
keeps its rest sign at every flex (no crossing). Side thickness from the ring center (cm, 0.1/0.25/0.5/0.75): 60: 22/20/17/13,
90: 17/17/15/12, 120: 10/11/11/10: thin near the root at 120, to be filled by the buttock (proposal: center 7 behind / 2.5 below,
tilt ~33 deg, up 10 cm, fwd 4.6 cm). Transition from standing to 120 not yet reviewed.

### The cheek: a second placement at full flex, blended (2026-12-15)
The user: move the buttocks. The cheek no longer turns by CHEEK_SHARE about the hip (`share: 0`; CHEEK_SHARE now only the leg
opening's backward turn); a joint's `full` (placeRig, before the joints are placed) moves its center, its frame's tilt about the
turn's axis and its ellipsoid's semi-axes (`axesOf`) from rest toward CHEEK_FULL by the leg opening's smoothstep. CHEEK_FULL:
center 7 behind / 2.5 below the hip joint, tilt 33 deg, up 10 cm, fwd 4.6 cm (anatomy: the gluteus maximus spans the fixed pelvis
to the femur, so it turns only partly, stretched and flatter). At 120 the rear outline is rounded, no point. Not yet changed: the
cheek -> opening line still bends inward (-20); at deep flex the gluteal fold is gone (convex would be anatomical).

### Cheek kept from reaching further past its ring; the thigh's back side bulges with flex (2026-12-15)
- The user: past ~50 flex the stretched cheek went through the thigh ring (border wacky). CHEEK_FULL `past: 'legOpening'`: the
  cheek's reach past that ring's plane is held to its rest excess (2.0 cm) by cutting its UP semi-axis (closed form), down to its
  rest length at most. Measured past the plane (cm): 0: 2.0, 50: 2.7, 90: 3.4, 120: 3.6 (was 3.0 / 4.2 / 4.6): the floor binds, the
  center and tilt also push it through. Paused there (the user moved on); unresolved.
- The user: the thigh's LOWER (back) side curves outward more the more the hip flexes. SOLIDS thigh side `back: THIGH_BACK`
  ({ joint: 'hip', turn: 'flex', bend: -35 }): rig.js outputs `backBend` (THIGH_BEND -> -35 by smoothstep(flex / 120)) and `back`
  (rest -fwd turned by the flex, world); illusionRender bends the side toward backBend by outlineFacing against `back`'s image,
  as innerBend does (and the cull bulge counts it). Visible at 120 from the side.
- Then (the user: make the cheeks smaller, the blue lines finish the buttock): the partial up-axis cut replaced by a UNIFORM SCALE
  of the cheek ellipsoid about its center, at every flex, so it stays CHEEK_GAP (3 mm) on the torso's side of its leg opening's
  plane (closed form: scale = (d - gap) / reach). Standing the reach drops 7.9 -> 5.7 cm; at 120 9.5 -> 4.6. -0.3 cm at every flex.
- OPEN: from slightly above (pos 68.85, 269.28, 59.73, yaw -136.6, pitch -58, flex 120) the thigh still looks thin near the hip:
  the bulged back side is hidden there; the visible top and outer sides keep THIGH_BEND.
- Then (the user: too small to give form; instead the cheek's lower end always joined to the back of its thigh ring, the fold for
  free, the cheek sized and turned to keep the back's silhouette): the uniform shrink replaced. The cheek ellipsoid RESTS ON its
  leg opening's plane, tangent at the ring's BACK point (center - clearR back), on the torso's side: c = P + s M M^T n / |M^T n|;
  the scale s puts its rearmost extent along the body's back at the target (CHEEK_FULL rearRest 0.08 standing, rear 0.077 at full
  flex, blended by the smoothstep). All closed form. CHEEK_AXES is now the SHAPE only, [0.045, 0.06, 0.02] (tall, thin front to
  back: scanned so it rises to the hip and its inner edges meet on the midline); CHEEK_FULL.axes [0.045, 0.06, 0.025], tilt 33.
  Result (cm): standing semi 6.1 / 8.1 / 2.7, center 11 behind / 4.7 below, rear 14.0, top 3.4 above; 120: 5.7 / 7.6 / 3.2, center
  8.4 / 1.1, rear 13.5. Never past the ring (tangent). CHEEK_FULL.at is unused now. At 120 the side view shows a corner where the
  cheek touches the ring's back (the thigh's lower line leaves along the thigh).
- Then (the user: from the side the cheek should continue the thigh's lower line at full flex, and standing meet the thigh near
  90 degrees, not hang): the cheek rests on a CONTACT PLANE through the ring's tangent line at its back point P, turned with the
  smoothstep from square to the thigh (standing) to the thigh's drawn back line continued past P (full flex: toward the far ring's
  outermost back point, turned by the side's bend the way the line arrives), touching it at Q = P + delta m; delta and the scale
  from two linear conditions (rear target; never past the ring's plane). RESULT: almost no visible change. The never-past-the-ring
  condition binds at every flex: standing the ring's plane is tipped 42 deg (its back low), so a cheek above it still leaves the
  fold downward (hangs); at full flex the thigh's back line continued past P runs INTO the thigh's side of the ring's plane
  (continuation . ring normal -0.37 at 120, 0.53 at 60), so continuation and never-past-the-ring cannot both hold (where no push
  helps, delta 0 and it crosses by 2 mm at 120). The lever is the ring's own tilt at its back (rest ring and OPENING_FULL).
- Then (the user: a LOWER cheek, its side-to-side width kept (the cheeks close together; the blue lines need it to attach to from
  the side), the blue lines completing the profile): CHEEK_FULL `width: 0.037` (6.5 cm) holds the side semi-axis after the scale;
  the up and fwd semi-axes scale. Not linear any more: up to 6 fixed-point steps (side set to width / sc, the closed-form solve
  again). Shapes CHEEK_AXES [0.045, 0.04, 0.02], CHEEK_FULL.axes [0.045, 0.04, 0.025]. Result (cm, side / up / fwd): standing
  6.5 / 5.1 / 2.6 (up was 8.8), 50: 6.5 / 6.0 / 3.3, 90: 6.5 / 6.6 / 4.0, 120: 6.5 / 6.3 / 4.0; rear 14.0 -> 13.5 kept. The inner
  edges cross the midline by up to 1.3 cm (standing ~1.1). Past the ring's plane: 0 standing, 0.4 cm at 120.
- Then (the user: the cheeks should NO LONGER be attached to the thigh rings; the blue lines complete the illusion): the
  contact-plane block removed (and `past`, `along`, `rear*`, `width`). The cheek is placed freely by the `full` blend only: rest at
  [CHEEK_SIDE, 0.494, -0.063] with CHEEK_AXES [0.037, 0.029, 0.0146] (6.5 / 5.1 / 2.6 cm; CHEEK_SIDE puts its inner edge on the
  midline), CHEEK_FULL at [0.0364, 0.5145, -0.0489], tilt 33, axes [0.037, 0.0362, 0.0226] (6.5 / 6.3 / 4.0 cm): the places the
  attached version had found, the rest raised 1.2 cm to stay off the leg opening's plane (now 1-3 mm clear at every flex). Rear
  14.0 standing, 13.5 at 120; inner edges on the midline at every flex.
- Then (the user: standing from the side the butt looked saggy, old; wanted a healthy young shape): the standing cheek raised and
  tucked. Anatomy: a young buttock's fullest point is near the greater trochanter's level (a few cm below the hip joint), the
  lower contour curves up and forward into a short, high fold; the sagging look is the fullest point low with a long flat line
  above it. Rest at [CHEEK_SIDE, 0.508, -0.062], CHEEK_AXES [0.037, 0.036, 0.016] (6.5 / 6.3 / 2.8 cm), and a standing TILT
  (`tiltRest` 12 deg, new on `full`: the frame's tilt blends tiltRest -> tilt) turning its lower curve forward. Standing (cm):
  center 10.8 behind / 3.9 below the hip joint (was 6.2 below), rearmost 14.2, lowest 10.0 below (was 11.3), top 2.4 above.
  0.9 cm clear of the leg opening's plane standing, 1 mm at 120.

### The waist's front lifts with hip flex; the opening's full front top raised (2026-12-16)
The user: the thigh rings' sizes are key to the thickness; squish the waist once the legs are flexed, to make room. Measured at 120
(ringRoom.mjs): the opening lay 13 deg to the thigh's axis, 11.7 cm across the thigh from the side (standing ~16), its top 10 above
the hip with the waist's plane at 11.4: no room. Raising its front top 3.5 cm gave 15.7 cm but crossed the waist's plane by 2.8.
Now RINGS waist `follow: { lift: WAIST_LIFT }` (0.022, 3.9 cm): the waist turns about the side axis through its back point so its
front rises by that at full flex (smoothstep; deep flexion tips the pelvis back, the belly folds); OPENING_FULL.front up 0.565 ->
0.585. The opening stays under the waist's plane at every flex (5.6 standing, 0.7 cm at 120); the openings' side normal keeps its
sign. Across the thigh from the side at 120: 15.7 (was 11.7); thickness stations from the ring center 12 / 14 / 13 / 11 (were
10 / 11 / 11 / 10). From above (pitch -58) the thigh still narrows near the hip: the opening is 14.5 cm side to side at every flex.
Whatever is built above the waist later must follow its tilt.
- Then (the user: from above and to the side the thigh still looks thin: we see the ring's shortest width): OPENING_FULL front and
  back moved outward 0.007 (1.2 cm). At 120: side to side 14.5 -> 17.0 cm, the short semi-axis only 5.3 -> 5.9 cm (outward 1.8 cm
  would give 6.1: diminishing). The LIMIT: the ring is set by its front, back and the fixed GROIN point, and at 120 the groin lies
  almost on the front-back chord's line (its offset from the chord, mostly downward, is what the short width is made of), so moving
  the chord sideways adds little. The next lever would be the groin end itself (the crotch line's end).
- Then (the user: in the view where a thigh looks thinnest (pos 53.35, 258.84, 46.02, yaw 210.1, pitch -70.4, flex 120) the right
  thigh was half the left's; keep the groin, change the rest; "do your best"): measured, the thigh's lines in their THINNEST view
  (the ring projected on the plane square to the thigh's axis, its short width) were 5.1 cm at 120: the ring's plane lay 19 deg
  to the thigh. The full placement may now be given by CENTER `at` and semi-diameter `b` (a = at - groin keeps the groin on the
  ring: any ellipse through a point has a conjugate pair ending there; at and b blend linearly, the front/back form still read).
  A coordinate search (scratchpad ringOpt.mjs) maximized that width under limits: under the waist's plane 0.5 cm, lowest no lower
  than 12 cm under the hip, outer edge 16 - 20 cm from the midline, inner 0.4 off it, 15 cm or more across from the side, the
  openings' normal's side part < -0.02 at 30 / 60 / 90 / 120 (unconstrained it reached 20 cm by turning past one plane: the
  openings would cross). Result OPENING_FULL { at: [0.0549, 0.5385, 0.0134], b: [-0.0265, 0.0465, 0.0182] }: thinnest 13.7 at 120
  (14.3 / 14.4 / 15.2 at 30 / 60 / 90, standing 14.5), across from the side 17.0, side normal -0.044 at 120 (nearly one plane,
  as the 2026-12-14 limit had it). Cheeks clear of it by 0.9 - 3.2 cm.
- Then (the user: with the searched ring the extra bulge made the thigh too thick; keep the curve consistent): the thigh side's
  `back: THIGH_BACK` dropped; its bend is THIGH_BEND at every flex again. The machinery (rig.js `backBend` / `back` on both-sides,
  illusionRender's back weight) and the THIGH_BACK constant stay, unused.

### The cheek -> leg opening line continues the thigh's line (2026-12-16)
The user: the blue line between the buttock and the thigh ring should CONTINUE the thigh's line where it meets the ring, its curve
set to reach the buttock, not leave the ring at any angle. SOLIDS cheeks sides `cont: 'kneeAboveL' / 'kneeAboveR'` (rig.js maps
it with the side's suffix); illusionRender `contLine`: of the thigh pair's paths (pairPaths `legOpening|kneeAbove`, oriented from
the ring) the one whose ring end S is nearest this line's ring end (within half the ring image's long semi-axis) gives S and its
direction there; the line leaves S straight on (that direction reversed), to an APEX X on it, then on to the cheek's outline at
PA, where the tangent from X touches it (closed form in the cheek image's unit-circle frame, the touch nearer the bent line's own
cheek end); the curve is the rational quadratic (PA, X, S), weight `round`, an exact conic tangent to both. X sits half the bent
line's length from S, and never past halfway to where the continued line ENTERS the cheek's outline (it does at 120 from the
side: the tangent from inside has none). Falls back to the bent line when: the thigh's lines are not built in this job (another
chart job, or the thigh object KEPT by frame reuse while the torso is rebuilt: a possible pop, unseen yet), the nearest thigh
end is too far round the ring, or S lies inside the cheek's image. Seen: 60 from the side the thigh's lower line runs smoothly
into the buttock; 120 the corner at the ring's tip mostly gone (a small notch left).
- Then (the user: the cheek's look depended on the old line; rework the cheeks for hip flex): measured from the side (scratchpad
  cheekProfile.mjs) how far the cheek's outline reaches past the thigh's BACK line (the opening - kneeAbove tangent) continued:
  +3.0 cm standing, 0.2 at 30, then BEHIND it (-1.3 / -3.3 / -4.3 at 60 / 90 / 120): the hip end read as a tube's end. Searched
  (cheekOpt.mjs: target 2.5 past at 60 - 120, the cheek 0.5 clear of the opening's plane, side axis and side kept) CHEEK_FULL at
  [0.0364, 0.4825, -0.0559], axes [0.037, 0.05 (the search's upper limit), 0.0276]: past by 1.1 / 2.5 / 3.1 / 1.9 at 30 / 60 / 90 /
  120, plane clearance 0.5 - 0.6 (the limit binding). Standing unchanged (full weight 0).
- Decided (the user, 2026-12-16): the lines TO THE WAIST (waist - cheek, the lower torso's lines up to the waist ring) stay as they
  are until the parts above the waist are built; adjust them then, not before.
- Then (the user: those cheeks were too big, not anatomical; the point was to get the old bottom shape FROM THE NEW LINE): REVERTED
  the size; only the full center moved, axes as before: CHEEK_FULL at [0.0364, 0.488, -0.0419] (was [0.0364, 0.5145, -0.0489]),
  the cheek's outline just reaching the thigh's back line continued (0.6 / 0.7 / 0.7 / 0.2 cm past at 30 / 60 / 90 / 120), 0.5 clear
  of the opening's plane: the line runs straight on from the ring and rolls onto the cheek, the bottom about the old bent line's.
  Lesson: keep the parts' sizes; change where they sit so the lines do the shaping.
- Then (the user: still a bump from the cheek at every flex; and the torso vanished at NEGATIVE hip flex):
  - Bump: the cheek protruded past the continued thigh line (0.2 - 0.7 cm). Retargeted to 0 (TOUCHING it: the line runs straight on
    and becomes the cheek's outline, tangent): CHEEK_FULL at [0.0364, 0.4925, -0.0404]: 0.5 / 0.3 / 0.1 / -0.3 cm at 30 / 60 / 90 /
    120 (one linear blend cannot hit 0 at every flex).
  - Vanishing: the waist ring (follow `lift`, no `share`) fell into the backward-flex branch at deg < 0: share undefined -> NaN
    ellipse. That branch now needs `F.share != null`; the waist stays put at a backward flex.
- Then (the user: seen from behind, pos 48.99, 185.29, -6.34, yaw 160.2, pitch -27.4, hip flex -11, the cheek -> ring OUTER lines
  went up past the rings (the thigh's outer line continued) and swung back down to the cheeks' tops, out past the waist - thigh
  outline): contLine keeps the thigh's direction only while it is within CONT_FULL (30 deg) of the straight run from S to the bent
  line's cheek end; the angle kept fades by smoothstep to 0 at CONT_NONE (60 deg; the straight run, then the conic onto the
  cheek). Continuous in the angle. That view: the lines inside the outline; 120 from the side unchanged.
