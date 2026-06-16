# SPECIMENS — TSL Background Shaders

A curated collection of **GPU shader backgrounds for hero sections**, built with
[Three.js](https://threejs.org/) **TSL** (Three Shading Language) running on
WebGPU (with automatic WebGL2 fallback).

Two things live here:

1. **`/effects` — the collection.** Sixteen **self-contained, drop-in** background
   files. Each is one `.js` file whose only dependency is `three`; copy it into any
   site and mount it with a single line. See [effects/README.md](effects/README.md)
   for integration (and AI) instructions.
2. **The gallery** (`/src`, `index.html`) — an editorial showcase that browses,
   tunes and exports every effect. It runs **entirely on the `/effects` files** —
   there is no duplicated shader code.

Inspired by the noise-pattern backgrounds on sites like
[tsl-graph.xyz](https://www.tsl-graph.xyz/) and Paper's `data-paper-shader`,
re-implemented from scratch in pure TSL.

## Run the gallery

```bash
pnpm install
pnpm dev        # vite dev server
# or: pnpm build && pnpm serve   (production build on :8777)
```

Use a recent **Chrome / Edge / Firefox**. WebGPU is used when available;
otherwise it falls back to WebGL2 automatically.

### Gallery controls

| Key | Action |
| --- | --- |
| `←` / `→` | previous / next effect |
| `R` | shuffle |
| `C` | open the parameter drawer |
| `H` | hide the interface (pure background view) |
| `Esc` | close the drawer |

The drawer's **Copy** button emits a self-contained drop-in snippet (the
`/effects` file + your current slider values) ready to paste into any page.

## The collection

| # | Effect · Theme | Look | Mode |
|---|----------------|------|------|
| 01 | **Aurora** · Nocturne | flowing polar light curtains | dark |
| 02 | **Grain Gradient** · Atelier | dye-in-water color + film grain | dark |
| 03 | **Mesh Gradient** · Frosty | glowing color spots on black + colored grain | dark |
| 04 | **Color Dust** · Dissolve | gradient dissolving into colored dots | dark |
| 05 | **Soft Mesh** · Lumen | soft pastel fields | light |
| 06 | **Liquid Metal** · Mercury | molten iridescent chrome | dark |
| 07 | **Nebula** · Cosmos | deep-space clouds + stars | dark |
| 08 | **Dither Waves** · Riso | two-ink risograph stipple | light |
| 09 | **Caustics** · Lagoon | refracted water light | dark |
| 10 | **Silk** · Couture | champagne fabric folds | dark |
| 11 | **Topographic** · Cartograph | living contour map | light |
| 12 | **Ember** · Forge | blackbody heat haze | dark |
| 13 | **Monolith** · Brutalist | one-bit dithered noise | dark |
| 14 | **Flow Field** · Aether | curl-noise particle streams (compute) | dark |
| 15 | **Attractors** · Orbit | gravitational particle nebula (compute) | dark |
| 16 | **Galaxy** · Spiral | spiral disc, differential rotation (compute) | dark |

The last three are **compute-driven particle systems** (GPGPU storage buffers +
`renderer.compute()` each frame, rendered as additive sprite clouds with a slow
orbit camera). Their `speed`/Time control scales both the simulation and the
camera orbit together — true slow-motion — and `count` rebuilds the system with
more or fewer particles.

> **Mesh Gradient** (theme *Frosty*) and **Color Dust** (theme *Dissolve*) are
> TSL takes on [paper-design/shaders](https://github.com/paper-design/shaders)'
> `meshGradient` — the `data-paper-shader` background seen on sites like
> tsl-graph.xyz.

## How it's built

```
effects/                self-contained drop-in backgrounds (the product)
  aurora.js …           one effect per file: meta + create()/build() + inlined
  flow-field.js …       mount() runtime. Depends ONLY on three/webgpu + three/tsl.
  README.md             integration / AI instructions
  demo.html             quick per-effect previewer  (?fx=galaxy)
src/                    the gallery app (TypeScript)
  engine.ts             ShaderStage: shared WebGPURenderer + crossfade + orbit
  library.ts            thin adapter — imports the /effects files into the dock
  ui.ts                 parameter sliders + copy-as-drop-in export
  main.ts               dock, hero, theme switching, keyboard
index.html · styles.css gallery shell (Fraunces / Hanken Grotesk / JetBrains Mono)
```

Each drop-in effect exposes the same tiny surface:

```js
import galaxy from './effects/galaxy.js';

const fx = galaxy('#bg', { speed: 1, count: 100000 });
fx.set('speed', 0.3);   // live-tweak (orbit + spin slow together)
fx.setCount(160000);    // particle systems: rebuild with more/fewer
fx.dispose();           // free the GPU renderer
```

The gallery's `library.ts` just imports those modules and reshapes their
`{ meta, create | build }` exports into dock entries — so the shader math has a
**single source of truth** in `/effects`.

### Adding an effect

Drop a new `<id>.js` into `/effects` following the shape of any existing file
(header doc comment, `export const meta`, `export function create`/`build`,
`export function mount` + `export default`, and the inlined runtime block), then
add one line to `src/shaders/library.ts`.

## Credits

Three.js & TSL by mrdoob and contributors (MIT). Fonts: Fraunces, Hanken
Grotesk, JetBrains Mono (Google Fonts / OFL).
