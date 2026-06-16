import { defineConfig } from 'vite';

// Static site — no framework. `import 'three/webgpu'` / `'three/tsl'` resolve
// straight from the npm `three` package (its export map exposes those subpaths),
// so the app code is plain TypeScript that Vite transpiles and bundles.
export default defineConfig( {
	server: { port: 5173, open: true },
	preview: { port: 8777 },
	build: { target: 'esnext' }, // WebGPU/TSL builds use modern syntax
} );
