/**
 * Ember — animated GPU background (Three.js TSL / WebGPU).
 * Heat rising off coals: a blackbody glow climbing into the dark, drifting
 * upward on an updraft and ramping from near-black through deep red and orange
 * to a hot yellow core.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import ember from './ember.js';
 *   const fx = ember('#bg');                     // selector, <canvas>, or element
 *   // fx.set('speed', 0.5);  fx.pause();  fx.dispose();
 *
 * Pass options at mount:  ember('#bg', { speed: 1, scale: 1.5, rise: 1 })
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
	id: 'ember',
	name: 'Ember',
	theme: 'Forge',
	kind: 'background',
	mode: 'dark',
	accent: '#ff7a18',
	blurb: 'Heat rising off coals — a blackbody glow climbing into the dark.',
	swatch: [ '#0a0402', '#7a1500', '#ff6a00', '#ffd36b' ],
	params: [
		{ key: 'speed', label: 'Motion', min: 0, max: 2.5, step: 0.01, value: 1 },
		{ key: 'scale', label: 'Scale', min: 0.4, max: 3, step: 0.01, value: 1.5 },
		{ key: 'rise', label: 'Updraft', min: 0, max: 2, step: 0.01, value: 1 },
	],
};

// ── inlined helpers (only what this effect uses) ──
const fbm = ( p, octaves = 4, lacunarity = 2.0, gain = 0.5 ) => mx_fractal_noise_float( vec3( p ), octaves, lacunarity, gain );
const fbm01 = ( p, octaves = 4, lacunarity = 2.0, gain = 0.5 ) => fbm( p, octaves, lacunarity, gain ).mul( 0.5 ).add( 0.5 );
const hashGrain = ( seed ) => seed.dot( vec2( 12.9898, 78.233 ) ).sin().mul( 43758.5453 ).fract();

// Returns { node, uniforms }. ctx = { globals:{ time } }.
export function create( ctx, options = {} ) {
	const g = ctx.globals;
	const u = makeUniforms( meta.params, options );
	const pix = () => screenUV.mul( screenSize );
	const screenPos = () => screenUV.sub( 0.5 ).mul( vec2( screenSize.x.div( screenSize.y ), 1 ) );

	const t = g.time.mul( u.speed );
	const p = screenPos().mul( u.scale );

	const drift = vec2( fbm( vec3( p, t.mul( 0.2 ) ), 3 ).mul( 0.3 ), t.mul( u.rise ).mul( 0.5 ) );
	const heat = fbm01( vec3( p.mul( 1.4 ).add( drift ), t.mul( 0.2 ) ), 6 );
	// bias hotter near the bottom
	const h = heat.mul( smoothstep( 1.05, 0.1, screenUV.y ).mul( 0.7 ).add( 0.55 ) ).clamp( 0, 1.2 );

	const black = vec3( 0.02, 0.008, 0.004 );
	const red = vec3( 0.55, 0.06, 0.0 );
	const orange = vec3( 1.0, 0.4, 0.0 );
	const yellow = vec3( 1.0, 0.83, 0.4 );
	let col = mix( black, red, smoothstep( 0.15, 0.45, h ) );
	col = mix( col, orange, smoothstep( 0.4, 0.7, h ) );
	col = mix( col, yellow, smoothstep( 0.68, 0.95, h ) );
	col = col.add( hashGrain( pix().add( t.mul( 80 ) ) ).sub( 0.5 ).mul( 0.03 ) );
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
	if ( ! el ) throw new Error( 'ember: mount target not found: ' + target );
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
