/**
 * Nebula — animated GPU background (Three.js TSL / WebGPU).
 * Deep-space clouds lit from within, dusted with a field of stars.
 * Domain-warped fbm builds a cosmic density field ramped from void through
 * royal purple and magenta to a warm core, scattered with independently
 * twinkling stars that never fall on a grid.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import nebula from './nebula.js';
 *   const fx = nebula('#bg');                    // selector, <canvas>, or element
 *   // fx.set('speed', 0.5);  fx.pause();  fx.dispose();
 *
 * Pass options at mount:  nebula('#bg', { speed: 0.6, scale: 1.2, stars: 0.7 })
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
	Fn, vec2, vec3, mix, smoothstep, step,
	screenUV, screenSize, uniform, mx_fractal_noise_float,
} from 'three/tsl';

export const meta = {
	id: 'nebula',
	name: 'Nebula',
	theme: 'Cosmos',
	kind: 'background',
	mode: 'dark',
	accent: '#b478ff',
	blurb: 'Deep-space clouds lit from within, dusted with a field of stars.',
	swatch: [ '#05030f', '#3a1d6e', '#b14fb0', '#ffd6a5' ],
	params: [
		{ key: 'speed', label: 'Motion', min: 0, max: 2.5, step: 0.01, value: 0.6 },
		{ key: 'scale', label: 'Scale', min: 0.4, max: 3, step: 0.01, value: 1.2 },
		{ key: 'warp', label: 'Warp', min: 0, max: 1.5, step: 0.01, value: 0.8 },
		{ key: 'stars', label: 'Stars', min: 0, max: 1, step: 0.01, value: 0.7 },
		{ key: 'grain', label: 'Grain', min: 0, max: 1, step: 0.01, value: 0.3 },
	],
};

// ── inlined helpers (only what this effect uses) ──
const hash21 = Fn( ( [ p_in ] ) => {
	const p = p_in.mul( vec2( 0.3183099, 0.3678794 ) ).fract().add( 0.1 ).toVar();
	p.addAssign( p.dot( p.add( 19.19 ) ) );
	return p.x.mul( p.y ).fract();
} );
const fbm = ( p, octaves = 4, lacunarity = 2.0, gain = 0.5 ) => mx_fractal_noise_float( vec3( p ), octaves, lacunarity, gain );
const fbm01 = ( p, octaves = 4, lacunarity = 2.0, gain = 0.5 ) => fbm( p, octaves, lacunarity, gain ).mul( 0.5 ).add( 0.5 );
const screenPos = () => screenUV.sub( 0.5 ).mul( vec2( screenSize.x.div( screenSize.y ), 1 ) );

// Returns { node, uniforms }. ctx = { globals:{ time } }.
export function create( ctx, options = {} ) {
	const g = ctx.globals;
	const u = makeUniforms( meta.params, options );
	const pix = () => screenUV.mul( screenSize );
	const t = g.time.mul( u.speed );
	const p = screenPos().mul( u.scale );

	const w = fbm( vec3( p, t.mul( 0.05 ) ), 4 ).mul( u.warp );
	const q = p.add( vec2( w, fbm( vec3( p.add( 3.7 ), t.mul( 0.06 ) ), 4 ).mul( u.warp ) ) );
	const density = fbm01( vec3( q, t.mul( 0.04 ) ), 6 ).pow( 1.8 );

	// controlled cosmic ramp: void → royal purple → magenta → warm core
	const cVoid = vec3( 0.03, 0.01, 0.07 );
	const cMid = vec3( 0.32, 0.07, 0.44 );
	const cHot = vec3( 0.95, 0.27, 0.56 );
	const cCore = vec3( 1.0, 0.82, 0.58 );
	let col2 = mix( cVoid, cMid, smoothstep( 0.0, 0.45, density ) );
	col2 = mix( col2, cHot, smoothstep( 0.42, 0.8, density ) );
	col2 = mix( col2, cCore, smoothstep( 0.82, 1.0, density ) );

	// Star field: each cell hosts at most one star at a RANDOM position, with
	// independent brightness, size and twinkle phase drawn from separate hashes
	// — so no grid pattern and no synchronised blinking.
	const cell = pix().div( 13.0 );
	const id = cell.floor();
	const hPresent = hash21( id );
	const hx = hash21( id.add( 31.7 ) );
	const hy = hash21( id.add( 67.3 ) );
	const hr = hash21( id.add( 11.1 ) ); // size / phase
	const present = step( 0.80, hPresent );                 // ~20% of cells
	const local = cell.fract().sub( vec2( hx, hy ) );        // random position in cell
	const sizeV = mix( 0.6, 1.9, hr );
	const shape = local.dot( local ).mul( sizeV.mul( 70.0 ) ).negate().exp();
	const bright = mix( 0.2, 1.0, hx );                      // dim → bright stars
	const twinkle = t.mul( 2.2 ).add( hr.mul( 120.0 ) ).sin().mul( 0.4 ).add( 0.6 ); // own phase
	const star = present.mul( shape ).mul( bright ).mul( twinkle )
		.mul( density.oneMinus().clamp( 0, 1 ).pow( 2.0 ) );
	col2 = col2.add( star.mul( u.stars ).mul( 1.6 ).mul( vec3( 0.95, 0.97, 1.0 ) ) );

	// film grain — multiplicative, so the voids stay black instead of fogging
	col2 = col2.mul( hash21( pix().floor() ).sub( 0.5 ).mul( u.grain.mul( 0.6 ) ).add( 1.0 ) );
	return { node: col2, uniforms: u };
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
	if ( ! el ) throw new Error( 'nebula: mount target not found: ' + target );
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
