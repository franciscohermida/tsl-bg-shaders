/**
 * Silk — animated GPU background (Three.js TSL / WebGPU).
 * Folds of champagne silk catching light as the fabric breathes: a warped sine
 * fold field drives an Inigo Quilez cosine palette (offset > amplitude so the
 * darkest fold stays a warm brown), with a soft sheen riding the crests.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import silk from './silk.js';
 *   const fx = silk('#bg');                       // selector, <canvas>, or element
 *   // fx.set('speed', 0.5);  fx.pause();  fx.dispose();
 *
 * Pass options at mount:  silk('#bg', { speed: 0.7, scale: 1.4, warp: 0.8 })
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
	float, vec2, vec3, smoothstep,
	screenUV, screenSize, uniform, mx_fractal_noise_float,
} from 'three/tsl';

export const meta = {
	id: 'silk',
	name: 'Silk',
	theme: 'Couture',
	kind: 'background',
	mode: 'dark',
	accent: '#e8b98a',
	blurb: 'Folds of champagne silk catching light as the fabric breathes.',
	swatch: [ '#1c1208', '#7a4a2b', '#e8b98a', '#fff2d6' ],
	params: [
		{ key: 'speed', label: 'Motion', min: 0, max: 2.5, step: 0.01, value: 0.7 },
		{ key: 'scale', label: 'Scale', min: 0.4, max: 3, step: 0.01, value: 1.4 },
		{ key: 'warp', label: 'Warp', min: 0, max: 1.5, step: 0.01, value: 0.8 },
	],
};

// ── inlined helpers (only what this effect uses) ──
const TAU = 6.283185307179586;
const fbm = ( p, octaves = 4, lacunarity = 2.0, gain = 0.5 ) => mx_fractal_noise_float( vec3( p ), octaves, lacunarity, gain );
const palette = ( t, a, b, c, d ) => a.add( b.mul( c.mul( float( t ) ).add( d ).mul( TAU ).cos() ) );
const rot2 = ( p, a ) => {
	const s = float( a ).sin();
	const c = float( a ).cos();
	return vec2(
		p.x.mul( c ).sub( p.y.mul( s ) ),
		p.x.mul( s ).add( p.y.mul( c ) ),
	);
};
const hashGrain = ( seed ) => seed.dot( vec2( 12.9898, 78.233 ) ).sin().mul( 43758.5453 ).fract();

// Returns { node, uniforms }. ctx = { globals:{ time } }.
export function create( ctx, options = {} ) {
	const g = ctx.globals;
	const u = makeUniforms( meta.params, options );
	const pix = () => screenUV.mul( screenSize );
	const screenPos = () => screenUV.sub( 0.5 ).mul( vec2( screenSize.x.div( screenSize.y ), 1 ) );

	const t = g.time.mul( u.speed );
	const p = rot2( screenPos().mul( u.scale ), 0.5 );

	const flow = fbm( vec3( p.mul( vec2( 0.4, 1.6 ) ), t.mul( 0.1 ) ), 5 ).mul( u.warp ).mul( 2.6 );
	const folds = p.x.mul( 3.0 ).add( flow ).sin().mul( 0.5 ).add( 0.5 );
	const sheen = smoothstep( 0.42, 0.52, folds ).mul( smoothstep( 0.85, 0.55, folds ) );

	// a (offset) > b (amplitude) on every channel, so the cosine never dips
	// below zero → the darkest fold is a warm brown, not a black gap.
	const col = palette(
		folds.mul( 0.5 ).add( p.y.mul( 0.25 ) ).add( t.mul( 0.01 ) ),
		vec3( 0.50, 0.36, 0.24 ), vec3( 0.30, 0.26, 0.18 ),
		vec3( 1.0, 1.0, 1.0 ), vec3( 0.0, 0.12, 0.25 ),
	);
	let out = col.add( sheen.mul( vec3( 1.0, 0.95, 0.85 ) ).mul( 0.5 ) );
	out = out.add( hashGrain( pix().add( t.mul( 40 ) ) ).sub( 0.5 ).mul( 0.02 ) );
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
	if ( ! el ) throw new Error( 'silk: mount target not found: ' + target );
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
