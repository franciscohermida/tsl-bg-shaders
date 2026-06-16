/**
 * Topographic — animated GPU background (Three.js TSL / WebGPU).
 * A living contour map: anti-aliased elevation lines drifting over warm paper,
 * the land tinted by height from sand to terracotta. fwidth keeps every line a
 * constant screen-space thickness regardless of slope.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import topographic from './topographic.js';
 *   const fx = topographic('#bg');               // selector, <canvas>, or element
 *   // fx.set('speed', 0.5);  fx.pause();  fx.dispose();
 *
 * Pass options at mount:  topographic('#bg', { speed: 0.5, scale: 1.4, lines: 14 })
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
	float, vec2, vec3, mix, smoothstep, fwidth,
	screenUV, screenSize, uniform, mx_fractal_noise_float,
} from 'three/tsl';

export const meta = {
	id: 'topographic',
	name: 'Topographic',
	theme: 'Cartograph',
	kind: 'background',
	mode: 'light',
	accent: '#c2603a',
	blurb: 'A living contour map — elevation lines drifting over warm paper.',
	swatch: [ '#efe7d3', '#d9c9a3', '#c2603a', '#5c4a32' ],
	params: [
		{ key: 'speed', label: 'Motion', min: 0, max: 2.5, step: 0.01, value: 0.5 },
		{ key: 'scale', label: 'Scale', min: 0.4, max: 3, step: 0.01, value: 1.4 },
		{ key: 'lines', label: 'Contours', min: 4, max: 28, step: 0.5, value: 14 },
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

	const h = fbm01( vec3( p, t.mul( 0.05 ) ), 4 );   // fewer octaves → smoother contours

	// One set of anti-aliased contour lines at a given frequency/width. fwidth
	// normalises the line to a CONSTANT screen-space thickness regardless of
	// slope (no burriness), and we keep it thin.
	const contour = ( freq, widthPx ) => {
		const hl = h.mul( freq );
		const fp = hl.fract();
		const ld = fp.min( fp.oneMinus() );
		const wd = fwidth( hl ).max( 1e-4 );
		return float( 1.0 ).sub( smoothstep( float( 0.0 ), wd.mul( widthPx ), ld ) );
	};
	const major = contour( u.lines, 1.4 );             // index lines
	const minor = contour( u.lines.mul( 4.0 ), 1.0 );  // finer lines in between

	const paper = vec3( 0.937, 0.906, 0.827 );
	const tint = mix( vec3( 0.85, 0.78, 0.62 ), vec3( 0.76, 0.38, 0.23 ), h ); // elevation fill
	const inkCol = vec3( 0.34, 0.27, 0.18 );
	let col = mix( paper, tint, 0.32 );
	col = mix( col, inkCol, minor.mul( 0.28 ) );       // faint intermediate lines
	col = mix( col, inkCol, major.mul( 0.85 ) );       // strong index lines
	col = col.add( hashGrain( pix() ).sub( 0.5 ).mul( 0.006 ) ); // lighter grain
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
	if ( ! el ) throw new Error( 'topographic: mount target not found: ' + target );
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
