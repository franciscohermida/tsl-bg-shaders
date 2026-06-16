/**
 * Caustics — animated GPU background (Three.js TSL / WebGPU).
 * Sunlight refracting through shallow water onto a turquoise floor: a procedural
 * height field's negative Laplacian (curvature) lights up the concave crests as
 * a connected web of bright veins, drifting over a soft teal gradient.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import caustics from './caustics.js';
 *   const fx = caustics('#bg');                  // selector, <canvas>, or element
 *   // fx.set('speed', 0.5);  fx.pause();  fx.dispose();
 *
 * Pass options at mount:  caustics('#bg', { speed: 0.9, scale: 1.6, sharp: 5.5 })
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
	vec2, vec3, mix,
	screenUV, screenSize, uniform, mx_fractal_noise_float,
} from 'three/tsl';

export const meta = {
	id: 'caustics',
	name: 'Caustics',
	theme: 'Lagoon',
	kind: 'background',
	mode: 'dark',
	accent: '#3fe0d0',
	blurb: 'Sunlight refracting through shallow water onto a turquoise floor.',
	swatch: [ '#022a37', '#0a6e7a', '#2fd6c4', '#d6fff7' ],
	params: [
		{ key: 'speed', label: 'Motion', min: 0, max: 2.5, step: 0.01, value: 0.9 },
		{ key: 'scale', label: 'Scale', min: 0.4, max: 4, step: 0.01, value: 1.6 },
		{ key: 'sharp', label: 'Sharpness', min: 2, max: 9, step: 0.05, value: 5.5 },
		{ key: 'glow', label: 'Light', min: 0.1, max: 1, step: 0.01, value: 0.3 },
	],
};

// ── inlined helpers (only what this effect uses) ──
const fbm = ( p, octaves = 4, lacunarity = 2.0, gain = 0.5 ) => mx_fractal_noise_float( vec3( p ), octaves, lacunarity, gain );
const hashGrain = ( seed ) => seed.dot( vec2( 12.9898, 78.233 ) ).sin().mul( 43758.5453 ).fract();

// Returns { node, uniforms }. ctx = { globals:{ time } }.
export function create( ctx, options = {} ) {
	const g = ctx.globals;
	const u = makeUniforms( meta.params, options );
	const pix = () => screenUV.mul( screenSize );
	const screenPos = () => screenUV.sub( 0.5 ).mul( vec2( screenSize.x.div( screenSize.y ), 1 ) );

	const t = g.time.mul( u.speed );
	const p = screenPos().mul( u.scale );

	// Caustics ≈ where the wavy water surface FOCUSES light: the concave crests
	// of the height field. We sample a procedural height field and take its
	// negative Laplacian (discrete curvature) — concave areas form a connected
	// bright web of veins, far more caustic-like than worley dapples. The
	// max(0) before pow() keeps it NaN-free.
	const surf = ( uv, tt ) => fbm( vec3( uv, tt ), 4 );
	const e = 0.025;
	const web = ( sc, tt, off ) => {
		const uv = p.mul( sc ).add( off );
		const lap = surf( uv.add( vec2( e, 0 ) ), tt )
			.add( surf( uv.sub( vec2( e, 0 ) ), tt ) )
			.add( surf( uv.add( vec2( 0, e ) ), tt ) )
			.add( surf( uv.sub( vec2( 0, e ) ), tt ) )
			.sub( surf( uv, tt ).mul( 4.0 ) )
			.div( e * e );                       // ≈ ∇²H (curvature)
		return lap.negate().mul( 0.022 ).max( 0.0 ).pow( u.sharp );
	};
	const caus = web( 0.5, t.mul( 0.35 ), 0.0 )
		.add( web( 0.9, t.mul( 0.5 ).add( 3.0 ), 7.0 ).mul( 0.6 ) )
		.mul( u.glow );

	const deepc = vec3( 0.02, 0.18, 0.24 );  // dark teal, never black
	const midc = vec3( 0.05, 0.42, 0.46 );
	const lit = vec3( 0.78, 1.0, 0.94 );
	const base = mix( deepc, midc, screenUV.y.add( fbm( vec3( p, t.mul( 0.05 ) ), 2 ).mul( 0.25 ) ).clamp( 0, 1 ) );
	let col = base.add( lit.mul( caus ) );
	col = col.add( hashGrain( pix().add( t.mul( 30 ) ) ).sub( 0.5 ).mul( 0.012 ) );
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
	if ( ! el ) throw new Error( 'caustics: mount target not found: ' + target );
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
