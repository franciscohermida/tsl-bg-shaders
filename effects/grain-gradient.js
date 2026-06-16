/**
 * Grain Gradient — animated GPU background (Three.js TSL / WebGPU).
 * Hand-graded color flowing like dye in water — indigo, magenta, coral and
 * cream warped by domain noise and finished with film grain. Reacts gently to
 * the cursor.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import grainGradient from './grain-gradient.js';
 *   const fx = grainGradient('#bg');             // selector, <canvas>, or element
 *   // fx.set('speed', 0.5);  fx.pause();  fx.dispose();
 *
 * Pass options at mount:  grainGradient('#bg', { speed: 0.7, scale: 1.1, warp: 0.7, grain: 0.6 })
 *
 * If the target is a plain element (not a <canvas>), a full-bleed canvas is
 * inserted into it. For a page background, point it at a fixed/absolute box:
 *   <div id="bg" style="position:fixed;inset:0;z-index:-1"></div>
 *
 * Provide three via a bundler or an importmap:
 *   <script type="importmap">{ "imports": {
 *     "three/webgpu": "https://cdn.jsdelivr.net/npm/three@0.184.0/build/three.webgpu.js",
 *     "three/tsl":    "https://cdn.jsdelivr.net/npm/three@0.184.0/build/three.tsl.js"
 *   }}</script>
 *
 * Needs WebGPU (Chrome/Edge/Firefox); falls back to WebGL2 automatically.
 * ─────────────────────────────────────────────────────────────────────────
 */

import * as THREE from 'three/webgpu';
import {
	vec2, vec3, mix, smoothstep,
	screenUV, screenSize, uniform, mx_fractal_noise_float,
} from 'three/tsl';

export const meta = {
	id: 'grain-gradient',
	name: 'Grain Gradient',
	theme: 'Atelier',
	kind: 'background',
	mode: 'dark',
	accent: '#ff8c69',
	blurb: 'Hand-graded color flowing like dye in water, finished with film grain.',
	swatch: [ '#3b2f63', '#c14b8a', '#ff8c69', '#ffd9a0' ],
	params: [
		{ key: 'speed', label: 'Motion', min: 0, max: 2.5, step: 0.01, value: 0.7 },
		{ key: 'scale', label: 'Scale', min: 0.4, max: 3, step: 0.01, value: 1.1 },
		{ key: 'warp', label: 'Warp', min: 0, max: 1.5, step: 0.01, value: 0.7 },
		{ key: 'grain', label: 'Grain', min: 0, max: 1, step: 0.01, value: 0.6 },
	],
};

// ── inlined helpers (only what this effect uses) ──
const fbm = ( p, octaves = 4, lacunarity = 2.0, gain = 0.5 ) => mx_fractal_noise_float( vec3( p ), octaves, lacunarity, gain );
const fbm01 = ( p, octaves = 4, lacunarity = 2.0, gain = 0.5 ) => fbm( p, octaves, lacunarity, gain ).mul( 0.5 ).add( 0.5 );
const hashGrain = ( seed ) => seed.dot( vec2( 12.9898, 78.233 ) ).sin().mul( 43758.5453 ).fract();
const ign = ( pixel ) => pixel.dot( vec2( 0.06711056, 0.00583715 ) ).fract().mul( 52.9829189 ).fract();

// Returns { node, uniforms }. ctx = { globals:{ time, pointer, pointerInfluence } }.
export function create( ctx, options = {} ) {
	const g = ctx.globals;
	const u = makeUniforms( meta.params, options );
	const pix = () => screenUV.mul( screenSize );
	const screenPos = () => screenUV.sub( 0.5 ).mul( vec2( screenSize.x.div( screenSize.y ), 1 ) );

	const t = g.time.mul( u.speed );
	const p = screenPos().mul( u.scale ).add( g.pointer.sub( 0.5 ).mul( g.pointerInfluence ).mul( 0.25 ) );

	// domain warp for organic flow
	const w1 = fbm( vec3( p, t.mul( 0.1 ) ), 4 );
	const w2 = fbm( vec3( p.add( vec2( 5.2, 1.3 ) ), t.mul( 0.12 ) ), 4 );
	const q = p.add( vec2( w1, w2 ).mul( u.warp ) );

	const n = fbm01( vec3( q, t.mul( 0.08 ) ), 5 );
	const m = fbm01( vec3( q.add( 2.0 ), t.mul( 0.05 ).add( 9.0 ) ), 4 );

	const cA = vec3( 0.231, 0.184, 0.388 ); // indigo
	const cB = vec3( 0.756, 0.294, 0.541 ); // magenta
	const cC = vec3( 1.0, 0.549, 0.412 );   // coral
	const cD = vec3( 1.0, 0.851, 0.627 );   // cream
	const col = mix(
		mix( cA, cB, n ),
		mix( cC, cD, m ),
		smoothstep( 0.2, 0.85, n.mul( 0.6 ).add( m.mul( 0.4 ) ) ),
	);

	const gr = hashGrain( pix().add( t.mul( 70 ) ) ).sub( 0.5 ).mul( u.grain.mul( 0.16 ) );
	const dit = ign( pix() ).sub( 0.5 ).mul( 0.02 );
	return { node: col.add( gr ).add( dit ), uniforms: u };
}

export function mount( target, options = {} ) {
	return mountBackground( create, meta, target, options );
}
export default mount;

/* ───────────────────────── inlined runtime (shared shape across effects) ──── */

function makeUniforms( params, options = {} ) {
	const u = {};
	for ( const p of params ) {
		if ( p.rebuild ) continue;
		u[ p.key ] = uniform( options[ p.key ] !== undefined ? options[ p.key ] : p.value );
	}
	return u;
}

function resolveCanvas( target ) {
	let el = typeof target === 'string' ? document.querySelector( target ) : target;
	if ( ! el ) throw new Error( 'grain-gradient: mount target not found: ' + target );
	if ( el.tagName === 'CANVAS' ) return el;
	const c = document.createElement( 'canvas' );
	c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
	if ( getComputedStyle( el ).position === 'static' ) el.style.position = 'relative';
	el.prepend( c );
	return c;
}

// Fullscreen background runtime: owns the renderer and mounts the color node on
// scene.backgroundNode. Drives g.time and a smoothed pointer (g.pointer 0..1,
// g.pointerInfluence 0..1) for shaders that use cursor parallax.
function mountBackground( create, meta, target, options = {} ) {
	const canvas = resolveCanvas( target );
	const renderer = new THREE.WebGPURenderer( {
		canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
	} );
	renderer.setPixelRatio( Math.min( window.devicePixelRatio || 1, 2 ) );

	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera( 50, 1, 0.1, 10 );
	const globals = { time: uniform( 0 ), pointer: uniform( new THREE.Vector2( 0.5, 0.5 ) ), pointerInfluence: uniform( 0 ) };

	const built = create( { globals }, options );
	scene.backgroundNode = built.node;

	let raf = 0, last = 0, running = true, disposed = false;
	const ptrRaw = new THREE.Vector2( 0.5, 0.5 );
	let ptrActive = false;
	const onMove = ( e ) => { ptrRaw.set( e.clientX / window.innerWidth, 1 - e.clientY / window.innerHeight ); ptrActive = true; };
	window.addEventListener( 'pointermove', onMove, { passive: true } );

	function resize() {
		const w = canvas.clientWidth || window.innerWidth;
		const h = canvas.clientHeight || window.innerHeight;
		renderer.setSize( w, h, false );
	}
	window.addEventListener( 'resize', resize );

	renderer.init().then( () => { resize(); last = performance.now(); loop(); } );

	function loop() {
		if ( disposed ) return;
		raf = requestAnimationFrame( loop );
		const now = performance.now();
		const dt = Math.min( ( now - last ) / 1000, 1 / 30 );
		last = now;
		if ( running ) globals.time.value += dt;
		globals.pointer.value.lerp( ptrRaw, 1 - Math.pow( 0.0015, dt ) );
		const want = ptrActive ? 1 : 0;
		globals.pointerInfluence.value += ( want - globals.pointerInfluence.value ) * ( 1 - Math.pow( 0.02, dt ) );
		renderer.render( scene, camera );
	}

	return {
		renderer, scene, camera, uniforms: built.uniforms,
		set( k, v ) { if ( built.uniforms[ k ] ) built.uniforms[ k ].value = v; },
		pause() { running = false; },
		play() { running = true; },
		dispose() {
			disposed = true; cancelAnimationFrame( raf );
			window.removeEventListener( 'resize', resize );
			window.removeEventListener( 'pointermove', onMove );
			renderer.dispose && renderer.dispose();
		},
	};
}
