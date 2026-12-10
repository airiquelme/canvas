// The model scene's feet timed in headless Chrome on the machine's GPU:
//   node tools/render/gpu/modelBench.mjs [--src=/src] [--crowd=n (n x n rigs)] [--backends=webgl2,webgpu] [--light=on,off] [--overlay=1 (the skins on the 2D overlay)] [--debug=1] [--target=y (8: the feet, 90: the knees)] [--bands=pixel,mask (the border bands per pixel or as blurred masks)]
// Per foot size (canvas px of foot length): build, backend draw, overlay (the skin) draw, total until rasterized; mean (p95) ms.
import { launch } from './cdp.mjs';
const arg = (k, d) => (process.argv.find((a) => a.startsWith('--' + k + '=')) || '--' + k + '=' + d).split('=')[1];
const src = arg('src', '/src'), crowd = Number(arg('crowd', 1)), backends = arg('backends', 'webgl2,webgpu').split(','), lights = arg('light', 'on,off').split(','), overlay = arg('overlay', '0') === '1', debugOn = arg('debug', '0') === '1', tgtY = Number(arg('target', 8));
const bandsL = arg('bands', 'pixel').split(',');
const b = await launch({ gpu: 'hardware', width: 1600, height: 900 });
await b.open('/tools/render/gpu/blank.html');
try {
  for (const backend of backends) for (const lo of lights) for (const bands of bandsL) {
    const lightOn = lo === 'on';
    const r = await b.eval(`import('/tools/render/gpu/modelBench.js').then((m) => m.benchModel(${JSON.stringify({ bands, src, lightOn, backend, crowd, overlay, debugOn, tgtY })}))`);
    const f = (s) => `${s.mean.toFixed(2).padStart(6)} (${s.p95.toFixed(2).padStart(6)})`;
    console.log(`${backend} bands ${bands}${overlay ? ' (skins on the 2D overlay)' : ''}${debugOn ? ' DEBUG' : ''}, ${crowd * crowd} rig(s), Light ${lightOn ? 'on' : 'off'}: readbacks alone ${f(r[0].sync)} ms`);
    for (const x of r.slice(1)) console.log(`foot ${String(x.px).padStart(3)} px  build ${f(x.build)}  backend ${f(x.backend)}  skin ${f(x.overlay)}  total ${f(x.total)} ms`);
  }
} catch (e) { console.log('ERROR', e.message.split('\n')[0]); }
await b.close();
process.exit(0);
