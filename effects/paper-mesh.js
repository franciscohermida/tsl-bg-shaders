/**
 * Mesh Gradient — animated GPU background (Three.js TSL / WebGPU).
 * Glowing color spots drifting on black under a fine, colored film grain. A
 * port of paper-design/shaders' "Mesh Gradient": inverse-distance-weighted
 * color spots (some black) carve the dark voids between vivid blobs.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import paperMesh from './paper-mesh.js';
 *   const fx = paperMesh('#bg');                 // selector, <canvas>, or element
 *   // fx.set('speed', 0.5);  fx.pause();  fx.dispose();
 *
 * Pass options at mount:  paperMesh('#bg', { speed: 1, scale: 1, distortion: 0.8, swirl: 0.1, grain: 0.5 })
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
	Fn, float, vec2, vec3, mix,
	screenUV, screenSize, uniform,
} from 'three/tsl';

export const meta = {
	id: 'paper-mesh',
	name: 'Mesh Gradient',
	theme: 'Frosty',
	kind: 'background',
	mode: 'dark',
	accent: '#6ee63c',
	blurb: 'Glowing color spots drifting on black under a fine, colored film grain.',
	swatch: [ '#050505', '#6ee63c', '#ff5a1f', '#16c2c2' ],
	params: [
		{ key: 'speed', label: 'Motion', min: 0, max: 2.5, step: 0.01, value: 1.0 },
		{ key: 'scale', label: 'Scale', min: 0.4, max: 2.5, step: 0.01, value: 1.0 },
		{ key: 'distortion', label: 'Distortion', min: 0, max: 1, step: 0.01, value: 0.8 },
		{ key: 'swirl', label: 'Swirl', min: 0, max: 1, step: 0.01, value: 0.1 },
		{ key: 'grain', label: 'Grain', min: 0, max: 1, step: 0.01, value: 0.5 },
	],
};

// ── inlined helpers (only what this effect uses) ──
const hash21 = Fn( ( [ p_in ] ) => {
	const p = p_in.mul( vec2( 0.3183099, 0.3678794 ) ).fract().add( 0.1 ).toVar();
	p.addAssign( p.dot( p.add( 19.19 ) ) );
	return p.x.mul( p.y ).fract();
} );
const rot2 = ( p, a ) => {
	const s = float( a ).sin();
	const c = float( a ).cos();
	return vec2(
		p.x.mul( c ).sub( p.y.mul( s ) ),
		p.x.mul( s ).add( p.y.mul( c ) ),
	);
};

// Returns { node, uniforms }. ctx = { globals:{ time, pointer, pointerInfluence } }.
export function create( ctx, options = {} ) {
	const g = ctx.globals;
	const u = makeUniforms( meta.params, options );
	const pix = () => screenUV.mul( screenSize );
	const aspect = screenSize.x.div( screenSize.y );

	let uv = vec2( screenUV.x.sub( 0.5 ).mul( aspect ).add( 0.5 ), screenUV.y )
		.sub( 0.5 ).div( u.scale ).add( 0.5 );

	const t = g.time.mul( u.speed ).add( 41.5 ).mul( 0.5 );
	const radius = uv.sub( 0.5 ).length().smoothstep( 0.0, 1.0 );
	const center = radius.oneMinus();

	for ( let i = 1; i <= 2; i++ ) {
		const sy = uv.y.smoothstep( 0.0, 1.0 );
		const nx = uv.x.add(
			u.distortion.mul( center ).div( i )
				.mul( t.add( sy.mul( i * 0.4 ) ).sin() )
				.mul( t.mul( 0.2 ).add( sy.mul( i * 2.4 ) ).cos() ),
		);
		const sx = nx.smoothstep( 0.0, 1.0 );
		const ny = uv.y.add(
			u.distortion.mul( center ).div( i ).mul( t.add( sx.mul( i * 2.0 ) ).cos() ),
		);
		uv = vec2( nx, ny );
	}

	const angle = u.swirl.mul( 3.0 ).mul( radius );
	const uvR = rot2( uv.sub( 0.5 ), angle.negate() ).add( 0.5 );

	// alternating black spots carve the dark voids between the vivid blobs
	const spots = [
		vec3( 0.012, 0.012, 0.012 ),
		vec3( 0.50, 1.0, 0.30 ),   // lime
		vec3( 0.012, 0.012, 0.012 ),
		vec3( 1.0, 0.34, 0.08 ),   // orange-red
		vec3( 0.012, 0.012, 0.012 ),
		vec3( 0.10, 0.92, 0.86 ),  // teal
		vec3( 0.012, 0.012, 0.012 ),
		vec3( 1.0, 0.86, 0.20 ),   // yellow
	];

	let colAcc = vec3( 0.0 );
	let wAcc = float( 1e-4 );
	spots.forEach( ( spot, i ) => {
		const a = i * 0.37;
		const b = 0.6 + ( ( i / 3 ) % 1 ) * 0.9;
		const c = 0.8 + ( ( ( i + 1 ) / 4 ) % 1 );
		const pos = vec2( t.mul( b ).add( a ).sin(), t.mul( c ).add( a * 1.5 ).cos() )
			.mul( 0.5 ).add( 0.5 );
		const dist = uvR.sub( pos ).length().pow( 4.5 );
		const weight = float( 1.0 ).div( dist.add( 1e-3 ) );
		colAcc = colAcc.add( spot.mul( weight ) );
		wAcc = wAcc.add( weight );
	} );
	const color = colAcc.div( wAcc );

	// COLORED multiplicative grain: modulates brightness (and therefore hue
	// intensity) rather than adding white. Black areas (color≈0) stay black,
	// so contrast holds — no foggy grey haze. Raw per-pixel hash → fine,
	// organic grain with no interpolation grid.
	const gn = hash21( pix().floor() ).sub( 0.5 );
	const out = color.mul( float( 1.0 ).add( gn.mul( u.grain.mul( 0.9 ) ) ) );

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
	if ( ! el ) throw new Error( 'paper-mesh: mount target not found: ' + target );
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
