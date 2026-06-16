/**
 * Aurora — animated GPU background (Three.js TSL / WebGPU).
 * Slow magnetic curtains of light drifting over a polar night. Ribbon-like
 * streaks of teal, green and violet sway through the upper sky, finished with
 * a touch of film grain.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import aurora from './aurora.js';
 *   const fx = aurora('#bg');                    // selector, <canvas>, or element
 *   // fx.set('speed', 0.5);  fx.pause();  fx.dispose();
 *
 * Pass options at mount:  aurora('#bg', { speed: 0.9, scale: 1.3, grain: 0.22 })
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
	float, vec2, vec3, mix, smoothstep,
	screenUV, screenSize, uniform, mx_fractal_noise_float,
} from 'three/tsl';

export const meta = {
	id: 'aurora',
	name: 'Aurora',
	theme: 'Nocturne',
	kind: 'background',
	mode: 'dark',
	accent: '#67f0c7',
	blurb: 'Slow magnetic curtains of light drifting over a polar night.',
	swatch: [ '#030712', '#0c3b48', '#19c08f', '#a9f7e8' ],
	params: [
		{ key: 'speed', label: 'Motion', min: 0, max: 2.5, step: 0.01, value: 0.9 },
		{ key: 'scale', label: 'Scale', min: 0.4, max: 3, step: 0.01, value: 1.3 },
		{ key: 'grain', label: 'Grain', min: 0, max: 1, step: 0.01, value: 0.22 },
	],
};

// ── inlined helpers (only what this effect uses) ──
const TAU = 6.283185307179586;
const fbm = ( p, octaves = 4, lacunarity = 2.0, gain = 0.5 ) => mx_fractal_noise_float( vec3( p ), octaves, lacunarity, gain );
const fbm01 = ( p, octaves = 4, lacunarity = 2.0, gain = 0.5 ) => fbm( p, octaves, lacunarity, gain ).mul( 0.5 ).add( 0.5 );
const palette = ( t, a, b, c, d ) => a.add( b.mul( c.mul( float( t ) ).add( d ).mul( TAU ).cos() ) );
const hashGrain = ( seed ) => seed.dot( vec2( 12.9898, 78.233 ) ).sin().mul( 43758.5453 ).fract();

// Returns { node, uniforms }. ctx = { globals:{ time, pointer, pointerInfluence } }.
export function create( ctx, options = {} ) {
	const g = ctx.globals;
	const u = makeUniforms( meta.params, options );
	const pix = () => screenUV.mul( screenSize );
	const screenPos = () => screenUV.sub( 0.5 ).mul( vec2( screenSize.x.div( screenSize.y ), 1 ) );

	const t = g.time.mul( u.speed );
	const p = screenPos().mul( u.scale );

	// slow horizontal drift of the whole curtain field
	const drift = fbm( vec3( p.x.mul( 0.5 ), t.mul( 0.1 ), 0.0 ), 3 ).mul( 0.4 );
	// curtains: streaks bent by a y-component so they flow as ribbons, not bars
	const sCoord = p.x.mul( 1.1 ).add( p.y.mul( 0.28 ) ).add( drift );
	const streak = fbm01( vec3( sCoord, t.mul( 0.16 ), 2.0 ), 4 );
	const fine = fbm01( vec3( sCoord.mul( 2.1 ), t.mul( 0.24 ), 8.0 ), 3 ).mul( 0.45 );
	const rays = streak.mul( 0.7 ).add( fine ).pow( 1.5 );

	// vertical envelope that wavers, keeping light in the upper sky
	const sway = fbm( vec3( p.x.mul( 0.7 ), t.mul( 0.12 ), 4.0 ), 3 ).mul( 0.2 );
	const h = screenUV.y.add( sway );
	const curtain = smoothstep( 0.04, 0.52, h ).mul( smoothstep( 1.18, 0.5, h ) );
	const intensity = rays.mul( curtain ).mul( 1.6 );

	// teal → green → violet by height
	const col = palette(
		h.mul( 0.55 ).add( t.mul( 0.02 ) ),
		vec3( 0.22, 0.5, 0.5 ), vec3( 0.42, 0.45, 0.55 ),
		vec3( 1.0, 1.0, 1.0 ), vec3( 0.0, 0.18, 0.42 ),
	);

	const base = mix( vec3( 0.006, 0.013, 0.03 ), vec3( 0.02, 0.05, 0.10 ), screenUV.y );
	let out = base.add( col.mul( intensity ) );
	out = out.add( hashGrain( pix().add( t.mul( 55 ) ) ).sub( 0.5 ).mul( u.grain.mul( 0.06 ) ) );
	return { node: out, uniforms: u };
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
	if ( ! el ) throw new Error( 'aurora: mount target not found: ' + target );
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
