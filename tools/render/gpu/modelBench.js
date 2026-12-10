// In-page timing of the model scene's feet (modelBench.mjs), drawn as the app draws them: the backend's canvas (WebGL2) under a 2D
// overlay canvas that holds the skin. Views from random directions at distances where the foot is about `px` canvas px long.
// Per frame: build (buildIllusionFrame), draw (backend + overlay JS), total (until both canvases are rasterized: 1-pixel readbacks).
export async function benchModel({ bands = 'pixel', debugOn = false, tgtY = 8, overlay = false, crowd = 1, lightOn = true, backend = 'webgl2', W = 1600, H = 900, sizes = [220, 110, 45, 15], views = 24, reps = 3, src = '/src' }) {
  const cam = await import(src + '/core/camera.js');
  const R = await import(src + '/illusion/illusionRender.js');
  const B = await import(src + '/gpu/backend.js');
  const { debug } = await import(src + '/config.js');
  debug.on = debugOn;
  const gl = document.createElement('canvas'), ov = document.createElement('canvas');
  gl.width = ov.width = W; gl.height = ov.height = H;
  document.body.append(gl, ov);
  const be = await B.createBackend(backend, gl);
  const ctx = ov.getContext('2d');
  const sync = backend === 'webgl2' ? be.readPixel : backend === 'webgpu' ? be.sync : () => {};
  // (the overlay's raster: copied into a texture of another WebGL context and one pixel read back; getImageData would move the 2D
  // canvas to the CPU after a few reads and slow every later fill)
  const probe = document.createElement('canvas').getContext('webgl2'), tex = probe.createTexture(), fb = probe.createFramebuffer(), px = new Uint8Array(4);
  probe.bindTexture(probe.TEXTURE_2D, tex);
  const sync2D = () => {
    probe.bindTexture(probe.TEXTURE_2D, tex);
    probe.texImage2D(probe.TEXTURE_2D, 0, probe.RGBA, probe.RGBA, probe.UNSIGNED_BYTE, ov);
    probe.bindFramebuffer(probe.FRAMEBUFFER, fb);
    probe.framebufferTexture2D(probe.FRAMEBUFFER, probe.COLOR_ATTACHMENT0, probe.TEXTURE_2D, tex, 0);
    probe.readPixels(0, 0, 1, 1, probe.RGBA, probe.UNSIGNED_BYTE, px);
  };
  const { light } = await import(src + '/illusion/light.js');
  (await import(src + '/gpu/plan.js')).gpuSkins.on = !overlay;
  light.on = lightOn;
  if (R.borderBands) R.borderBands.pixel = bands === 'pixel';
  R.buildModelScene({ height: 300, crowd });
  let s = 99; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const dirs = Array.from({ length: views }, () => { const a = rnd() * 2 * Math.PI, el = Math.asin(2 * rnd() - 1) * 0.8; return { x: Math.cos(el) * Math.cos(a), y: Math.sin(el), z: Math.cos(el) * Math.sin(a) }; });
  const tgt = { x: 0, y: tgtY, z: 0 };
  cam.camera.position = { x: 1000, y: 8, z: 0 }; cam.camera.target = tgt; cam.camera.zoom = 1;
  const F0 = R.buildIllusionFrame(gl, {}), px1000 = F0.projectPoint(tgt).scale * F0.fit * 0.143 * 300;
  const stat = (a) => { const q = [...a].sort((x, y) => x - y); return { mean: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2), p95: +q[Math.floor(0.95 * q.length)].toFixed(2) }; };
  const out = [];
  {   // (the baseline: the readbacks' own cost, nothing on the overlay)
    const acc = [];
    for (let i = 0; i < 40; i++) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H); const t0 = performance.now(); await sync(); sync2D(); if (i >= 5) acc.push(performance.now() - t0); }
    out.push({ px: 0, sync: stat(acc) });
  }
  for (const px of sizes) {
    const D = (1000 * px1000) / px, acc = { build: [], draw: [], overlay: [], total: [] };
    for (let r = 0; r < reps; r++) for (const v of dirs) {
      cam.camera.position = { x: tgt.x + v.x * D, y: tgt.y + v.y * D, z: tgt.z + v.z * D };
      const t0 = performance.now();
      const F = R.buildIllusionFrame(gl, {});
      const t1 = performance.now();
      be.render(F, {});
      const t2 = performance.now();
      R.drawIllusionOverlay(ctx, ov, F);
      const t3 = performance.now();
      await sync(); sync2D();
      const t4 = performance.now();
      if (r > 0) { acc.build.push(t1 - t0); acc.draw.push(t2 - t1); acc.overlay.push(t3 - t2); acc.total.push(t4 - t0); }
    }
    out.push({ px, build: stat(acc.build), backend: stat(acc.draw), overlay: stat(acc.overlay), total: stat(acc.total) });
  }
  return out;
}
