/**
 * Liquid Metal — animated GPU background (Three.js TSL / WebGPU).
 * Molten chrome with an oily iridescent sheen rolling across the surface.
 * Domain-warped fbm drives metal bands; bright specular crests pick up an
 * Iñigo-Quilez cosine-palette iridescence that smears like oil on the
 * highlights.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import liquidMetal from './liquid-metal.js';
 *   const fx = liquidMetal('#bg');               // selector, <canvas>, or element
 *   // fx.set('speed', 0.5);  fx.pause();  fx.dispose();
 *
 * Pass options at mount:  liquidMetal('#bg', { speed: 0.8, scale: 1.3, irid: 0.6 })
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
	id: 'liquid-metal',
	name: 'Liquid Metal',
	theme: 'Mercury',
	kind: 'background',
	mode: 'dark',
	accent: '#9fb2c8',
	blurb: 'Molten chrome with an oily iridescent sheen rolling across the surface.',
	swatch: [ '#0a0c10', '#4a5466', '#c7d0db', '#7be0ff' ],
	params: [
		{ key: 'speed', label: 'Motion', min: 0, max: 2.5, step: 0.01, value: 0.8 },
		{ key: 'scale', label: 'Scale', min: 0.4, max: 3, step: 0.01, value: 1.3 },
		{ key: 'irid', label: 'Iridescence', min: 0, max: 1, step: 0.01, value: 0.6 },
	],
};

// ── inlined helpers (only what this effect uses) ──
const TAU = 6.283185307179586;
const fbm = ( p, octaves = 4, lacunarity = 2.0, gain = 0.5 ) => mx_fractal_noise_float( vec3( p ), octaves, lacunarity, gain );
const palette = ( t, a, b, c, d ) => a.add( b.mul( c.mul( float( t ) ).add( d ).mul( TAU ).cos() ) );
const hashGrain = ( seed ) => seed.dot( vec2( 12.9898, 78.233 ) ).sin().mul( 43758.5453 ).fract();
const screenPos = () => screenUV.sub( 0.5 ).mul( vec2( screenSize.x.div( screenSize.y ), 1 ) );

// Returns { node, uniforms }. ctx = { globals:{ time } }.
export function create( ctx, options = {} ) {
	const g = ctx.globals;
	const u = makeUniforms( meta.params, options );
	const pix = () => screenUV.mul( screenSize );
	const t = g.time.mul( u.speed );
	const p = screenPos().mul( u.scale );

	const n = fbm( vec3( p.mul( 1.4 ), t.mul( 0.15 ) ), 6 );
	const warp = fbm( vec3( p.add( n.mul( 0.8 ) ), t.mul( 0.1 ) ), 4 );
	const v = warp.mul( 6.0 ).add( t.mul( 0.5 ) ).sin().mul( 0.5 ).add( 0.5 ); // metal bands
	const spec = smoothstep( 0.55, 1.0, v ).pow( 2.0 );

	const irid = palette(
		warp.mul( 0.5 ).add( 0.5 ),
		vec3( 0.5 ), vec3( 0.5 ), vec3( 1.0, 1.0, 1.0 ), vec3( 0.0, 0.33, 0.67 ),
	);

	let col = mix( vec3( 0.03, 0.04, 0.06 ), vec3( 0.72, 0.77, 0.84 ), v );
	col = col.add( spec.mul( irid ).mul( u.irid ) );
	col = col.add( hashGrain( pix().add( t.mul( 50 ) ) ).sub( 0.5 ).mul( 0.02 ) );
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
	if ( ! el ) throw new Error( 'liquid-metal: mount target not found: ' + target );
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
