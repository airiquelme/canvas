# Gatomica canvas renderer

Renders figures and scenes as OPTICAL ILLUSIONS: flat shapes (lines, ellipse arcs, conics) rebuilt every frame so they look right
from the camera, drawn by GPU backends (WebGL2, WebGPU). The current work is the MODEL SCENE (`?scene=model`): a figure built on a
rig (feet and legs so far).

**History, measurements, tried-and-dropped ideas and the reasons behind every rule live in `docs/NOTES.md` (about 55k tokens:
never read it whole). Grep it for the area you touch before changing it. Add new history THERE, not here; keep this file short.**

## Working preferences (the user)
- Verification minimal: a load / compile check (`npm run check`) or one headless frame with no NaN or exception, then stop. The
  user judges visuals at a glance. No raster / ground-truth comparisons, orbit sweeps, timing studies or long render loops unless
  asked. Spend tokens sparingly: few tool calls, few images.
- A bug you can't reproduce in one or two tries: ask the user for a screenshot file path and details, don't hunt blind.
- No commits unless asked. Temporary files in the scratchpad.
- Systemic fixes, not exceptions (a rule that covers new parts automatically). Build the user's literal idea first.
- Never polygonal: exact curves (arcs, conics), curves sampled only by screen tolerance.
- Canvas 2D is DROPPED as a rendering option (2026-12-09): build and verify on WebGL2 / WebGPU; its code stays for old tools only.

## Notification sound
`.claude/settings.json` hooks play a Windows sound on Stop (Asterisk) and Notification (Exclamation). If missing or silent, tell
the user (they may need to open `/hooks` once); don't work around it or remove them.

## Run
`npm install` once, `npm run dev` (Vite, http://localhost:8000; ES modules, file:// won't work). `npm run build` -> `dist/`
(`npm run preview` on 8001). Tests: `npm test` (unit, `tools/unit/*.test.mjs`), `npm run check` (illusion regression check: run
after changes), `npm run test:render` (GPU vs reference pixels, headless Chrome), `npm run bench`. `?backend=webgl2|webgpu`.
Scenes: default meadow, `?scene=model`, `world`, `patch`, `sheets`, `pairs`, `shells`, `basic`, `full`.
Chrome: `C:\Program Files\Google\Chrome\Application\chrome.exe` (headless screenshots for a reported bug).

## Layout
`index.html` -> `src/main.js` (UI, loading screen with warm-up, loop, 30 fps cap). `src/config.js` (debug, LINE_PX, flags).
`src/core/` math (`geometry.js`: vectors, ellipses, hulls, loops with arc / conic edges, booleans), camera, fly camera.
`src/illusion/`: `illusionRender.js` (`buildIllusionFrame`, `buildModelScene`, skins, fades, bands, overlay), meadow scene
(`meadow.js`, `terrain.js`, `patch.js`, `grass.js`, `light.js`, `shadow.js`, `lamps.js`, `grid.js`, `wind.js`, `sky.js`), shapes
(`shape.js`, `capsule.js`, `curve.js`, `sheet.js`, `quad.js`, `egg.js`, `blend.js`, `marks.js`), `figure.js` (meadow figure),
`cull.js`, `space.js`, `world.js`, `frameWorker.js` (opt-in `?worker=1`: the model scene built + planned in a worker; OFF by default: it
added input delay, the user wants none (a game). With it, new state the build reads must be added to main.js `requestFrame`'s `state`). `src/model/rig.js`: the model rig (RIG joints, RINGS, SOLIDS, SEGMENTS, SKIN, BUILD, tiers).
`src/gpu/`: `plan.js` (frame plan: entries, depths, groups, triangles, fade atlas tiles, band recipes), `webgl2.js`, `webgpu.js`,
`tessellate.js`, `backend.js`. `src/shells/`, `src/meshes/`: older renderers (shells scene, mesh demo scenes).
`tools/`: `render/illusionCheck.mjs` (npm run check), `render/gpu/` (benches, pixel tests, modelBench), older geometry checks.

## Model scene: rules in force
- RIG first: the red skeleton (Debug) keeps relative distances; purple balls / rings and blue lines are the SKIN's outline, never
  a bone's size. Debug lines (red, purple, blue, green) show only with Debug on.
- PARTS filled separately: each foot, shin, knee, thigh per side is its own skin record (SEGMENTS, split at border rings), its own
  tone and fades; parts must not overlap so draw order never matters (the knee patch has one owner, cut out of the other).
  The region inside a border ring's image belongs to the part on the eye's side of the ring's plane (`ringOrder`).
- OBJECTS, not rings: each object is built whole (off-screen parts included), only pixels clipped; NO STAND-INS. Objects needing
  margin are built on a CHART (a turned camera at the same eye) and mapped by homography. Every solid has an owner object.
  Off-screen objects are culled by bounding spheres grown by their bends' bulge.
- OUTLINE LINES FIRST: joins meet neighbors' outline line ends exactly, tangent continuous; continuous rules, no flipping picks.
- EXACT LINES: loops are arc paths (a point's `arc` {c, U, V, t0, t1} or `bez` {x, y, w} is the edge into it). Reverse only with
  `revPath`; test loops with `okLoop` (a whole ellipse is 2 points), never `length > 2`. GPU draws arcs / conics as curve
  triangles.
- SHADING: no cel shading. Per part one flat tone by (1 + V.L)/2 plus a DARK and a LIGHT edge fade (inner shadows of its outline,
  blurred masks in a GPU atlas, multisampled, tile grid anchored to the part); fade size / direction from the eye's POSITION only.
  Border rings get no fade (the part's mask continues straight past each ring, toward the neighbor when ambiguous). No body-wide
  fade mask.
- BORDER BANDS (per pixel, GPU): along each border ring's front arc, blurred; drawn last over the parts; color = crossfade of the
  parts as rendered (tone + their fades from the atlas), weighted by presence and side of the arc (plan.js recipes, `bandColor`
  in both shaders). A part collapsing on screen: its bands' mixes settle to the mean.
- DETAIL TIERS by size on screen (foot, leg): full -> morph -> simple -> minimal, morphs with no pop; Debug forces full.
  Frame reuse (`r.kept`, Debug off) maps a kept skin by an affine fit while within tolerance.
- Knee: two hinged rings joined by curved lines (`flexBendOf`, `joinSide`, `freeArc`); calf / thigh contact patch (CLEAR).
- OPEN: the knee (fill and kneecap curve) vanished at pos -13, 96, -142, yaw 88, pitch -9, flex 99; likely the edge-on ring
  free-arc bug fixed 2026-12-10 (NOTES: `freeIn`); recheck there.
- RIG CHART: shapes depend on the eye's POSITION only: each rig is built on one chart aimed by `rigAim` and mapped to the
  screen (`chartMap`); a camera turn only remaps (and reuses the kept skin). Bent sides are built in their own frame
  (`sideLocal`: aimed at the side's tangent rays) and mapped, so no chart's stretch changes them. NOTES: CHARTS, "THE RIG'S CHART".

## Illusion engine (meadow and others), in brief
Shapes are loops of lines and arcs filled nonzero; GPU: stencil-then-cover, draw order as depth, MSAA, exact curve triangles.
Ground: terrain bintree of floor patches (quadratic sheets, exact contours), per-pixel ground shade on GPU, ground underlay
against seams. Grass, wind, lamps, water, grid of cubes (dig / place), sky, occlusion culling, omission by relevant size.
Never lower the resolution for performance. Details: docs/NOTES.md.

## Rendering rules (learned the hard way)
1. Underpaint, never on-top patches: the lower piece reaches under the upper piece's inner edges.
2. Same-color coincident AA edges stack and look thicker: trace into one path, fill once.
3. No clip whose AA edge compounds with a fill's own edge.
4. Don't build engine-level shell intersection cuts or ideas the user only floated.
