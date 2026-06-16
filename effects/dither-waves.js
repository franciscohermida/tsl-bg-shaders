/**
 * Dither Waves — animated GPU background (Three.js TSL / WebGPU).
 * Risograph-style two-ink waves resolved entirely in ordered dithering: a pair
 * of flowing sine fields stippled through an interleaved-gradient dither so the
 * blue and rose inks read as a deliberate, coarse riso print on warm paper.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import ditherWaves from './dither-waves.js';
 *   const fx = ditherWaves('#bg');               // selector, <canvas>, or element
 *   // fx.set('speed', 0.5);  fx.pause();  fx.dispose();
 *
 * Pass options at mount:  ditherWaves('#bg', { speed: 0.8, scale: 1, freq: 3.2 })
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
	vec2, vec3, mix, step,
	screenUV, screenSize, uniform, mx_fractal_noise_float,
} from 'three/tsl';

export const meta = {
	id: 'dither-waves',
	name: 'Dither Waves',
	theme: 'Riso',
	kind: 'background',
	mode: 'light',
	accent: '#2b4cff',
	blurb: 'Risograph-style two-ink waves resolved entirely in ordered dithering.',
	swatch: [ '#f3ecd8', '#2b4cff', '#ff5470', '#1a1a2e' ],
	params: [
		{ key: 'speed', label: 'Motion', min: 0, max: 2.5, step: 0.01, value: 0.8 },
		{ key: 'scale', label: 'Scale', min: 0.4, max: 3, step: 0.01, value: 1.0 },
		{ key: 'freq', label: 'Frequency', min: 1, max: 8, step: 0.05, value: 3.2 },
		{ key: 'dot', label: 'Dither', min: 1, max: 6, step: 0.1, value: 3 },
	],
};

// ── inlined helpers (only what this effect uses) ──
const fbm = ( p, octaves = 4, lacunarity = 2.0, gain = 0.5 ) => mx_fractal_noise_float( vec3( p ), octaves, lacunarity, gain );
const ign = ( pixel ) => pixel.dot( vec2( 0.06711056, 0.00583715 ) ).fract().mul( 52.9829189 ).fract();

// Returns { node, uniforms }. ctx = { globals:{ time } }.
export function create( ctx, options = {} ) {
	const g = ctx.globals;
	const u = makeUniforms( meta.params, options );
	const pix = () => screenUV.mul( screenSize );
	const screenPos = () => screenUV.sub( 0.5 ).mul( vec2( screenSize.x.div( screenSize.y ), 1 ) );

	const t = g.time.mul( u.speed );
	const p = screenPos().mul( u.scale );

	const flow = fbm( vec3( p, t.mul( 0.12 ) ), 4 ).mul( 1.6 );
	const wave = p.x.add( p.y ).mul( u.freq ).add( flow ).add( t ).sin().mul( 0.5 ).add( 0.5 );
	const wave2 = p.x.sub( p.y ).mul( u.freq.mul( 0.7 ) ).sub( flow ).sub( t.mul( 0.8 ) ).sin().mul( 0.5 ).add( 0.5 );

	// coarse cells so the dither reads as a deliberate risograph stipple
	const cell = pix().div( u.dot ).floor();
	const d = ign( cell );
	const ink1 = step( d, wave.sub( 0.28 ) );   // first ink layer
	const ink2 = step( d, wave2.sub( 0.5 ) );   // second ink layer

	const paper = vec3( 0.957, 0.929, 0.851 );
	const blue = vec3( 0.137, 0.255, 0.96 );
	const rose = vec3( 1.0, 0.286, 0.4 );
	let col = mix( paper, blue, ink1 );
	col = mix( col, rose, ink2.mul( 0.9 ) );
	return { node: col, uniforms: u };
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
	if ( ! el ) throw new Error( 'dither-waves: mount target not found: ' + target );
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
