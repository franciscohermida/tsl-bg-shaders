# Drop-in GPU backgrounds

Each file in this folder is **one self-contained animated background**. Copy a
single `.js` file into your project and mount it with one line. The **only**
dependency is [`three`](https://www.npmjs.com/package/three) (r0.184+) — there
are no imports between these files and no build step required.

```js
import colorDust from './color-dust.js';
const fx = colorDust('#bg');
```

That's it. The file owns its WebGPU renderer, animation loop, resizing and
teardown.

---

## Requirements

- **three r0.184+**, reachable as the subpath modules `three/webgpu` and
  `three/tsl` (three's package exports expose both).
- A browser with **WebGPU** (recent Chrome / Edge / Firefox). Falls back to
  **WebGL2** automatically.

Provide three with a bundler (Vite, webpack, esbuild…) **or** a plain importmap
— no bundler needed:

```html
<script type="importmap">{ "imports": {
  "three/webgpu": "https://cdn.jsdelivr.net/npm/three@0.184.0/build/three.webgpu.js",
  "three/tsl":    "https://cdn.jsdelivr.net/npm/three@0.184.0/build/three.tsl.js"
}}</script>
```

---

## Mounting

```js
import colorDust from './color-dust.js';

// target: a CSS selector, a <canvas>, or any element.
//  - <canvas>  → renders into it directly
//  - element   → a full-bleed <canvas> is inserted inside it
const fx = colorDust('#bg', { speed: 0.8, scale: 1.2 });
```

For a **page background**, point it at a fixed full-screen box:

```html
<div id="bg" style="position:fixed; inset:0; z-index:-1"></div>
```

> ⚠️ If you use `z-index:-1`, make sure no ancestor paints an **opaque
> background** over it (a common gotcha: `body { background: #000 }` will hide a
> `z-index:-1` canvas). Give the background box its own dark color instead, or
> keep it at `z-index:0` behind your content.

### The handle returned by `mount()`

| Method | What it does |
| --- | --- |
| `fx.set(key, value)` | Live-update a parameter (e.g. `fx.set('speed', 0.5)`). |
| `fx.pause()` / `fx.play()` | Freeze / resume the animation. |
| `fx.dispose()` | Stop the loop and release the GPU renderer + listeners. |
| `fx.setCount(n)` | **Particle effects only** — rebuild with `n` particles. |
| `fx.uniforms` | The live uniform map (advanced use). |
| `fx.renderer` | The underlying `THREE.WebGPURenderer`. |

Every option is also accepted at mount time: `mount('#bg', { ...options })`.

---

## The effects & their parameters

Backgrounds (fullscreen fragment shaders):

| File | Look | Key options |
| --- | --- | --- |
| `aurora.js` | polar light curtains | `speed, scale, grain` |
| `grain-gradient.js` | dye-in-water + film grain | `speed, scale, warp, grain` |
| `paper-mesh.js` | glowing color spots + colored grain | `speed, scale, distortion, swirl, grain` |
| `color-dust.js` | gradient dissolving into colored dots | `speed, scale, distortion, swirl, spread, dust, sparkle, haze, reach, minGlow, fuzz` |
| `mesh-gradient.js` | soft pastel fields (light) | `speed, scale, warp` |
| `liquid-metal.js` | molten iridescent chrome | `speed, scale, irid` |
| `nebula.js` | deep-space clouds + stars | `speed, scale, warp, stars, grain` |
| `dither-waves.js` | risograph two-ink stipple (light) | `speed, scale, freq, dot` |
| `caustics.js` | refracted water light | `speed, scale, sharp, glow` |
| `silk.js` | champagne fabric folds | `speed, scale, warp` |
| `topographic.js` | living contour map (light) | `speed, scale, lines` |
| `ember.js` | blackbody heat haze | `speed, scale, rise` |
| `mono.js` | one-bit dithered noise | `speed, scale, contrast, black` |

Particle systems (GPU compute + orbiting camera):

| File | Look | Key options |
| --- | --- | --- |
| `flow-field.js` | curl-noise streams of motes | `speed` (flow), `scale` (turbulence), `size`, `count` |
| `attractors.js` | gravitational orbital nebula | `speed` (time), `pull` (attractor strength), `spin`, `size`, `count` |
| `galaxy.js` | spiral disc, differential rotation | `speed` (spin), `spread`, `size`, `count` |

For the **exact** min/max/default of every option, open the file — the `meta.params`
array near the top is the authoritative list, and the header comment shows usage.

**Particle notes**
- `speed` is a single master clock: it scales the simulation **and** the camera
  orbit together, so lowering it is true slow-motion and `0` freezes everything.
- `pull` (attractors) controls how hard the cores pull particles in — lower it
  for an airier spread, raise it for a tight collapse.
- `count` reallocates GPU buffers, so it rebuilds the system rather than tweening.

---

## For AI assistants integrating one of these

1. Pick the effect file that matches the requested vibe (table above) and copy
   **that one file** into the project (e.g. `src/effects/aurora.js`).
2. Ensure `three` (r0.184+) is available as `three/webgpu` + `three/tsl` — add the
   importmap above if there's no bundler.
3. Add a background container and mount it:
   ```html
   <div id="bg" style="position:fixed; inset:0; z-index:-1"></div>
   <script type="module">
     import aurora from './effects/aurora.js';
     aurora('#bg', { speed: 0.9 });
   </script>
   ```
4. Make sure the page content sits **above** the background (give content a higher
   `z-index` / its own background) and that no opaque ancestor hides the canvas.
5. Tune via `meta.params` (open the file) or `fx.set(key, value)` at runtime.
6. Call `fx.dispose()` on teardown (route change, component unmount) to free the GPU.

Do **not** add any other file from this folder — each effect is fully standalone.

---

## Previewing locally

`demo.html` mounts any effect by name for a quick look (served over HTTP, since
modules + WebGPU need a real origin):

```
/effects/demo.html?fx=galaxy
```
