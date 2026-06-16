/**
 * Color Dust — animated GPU background (Three.js TSL / WebGPU).
 * A vivid metaball color field that DISSOLVES into colored dots: toward the
 * dark, the gradient breaks into a sparse dust of dots that already carry the
 * incoming wave's hue, filling in as the wave sweeps over. A TSL take on
 * paper-design/shaders' meshGradient dissolve.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import colorDust from './color-dust.js';
 *   const fx = colorDust('#bg');                 // selector, <canvas>, or element
 *   // fx.set('speed', 0.5);  fx.pause();  fx.dispose();
 *
 * Pass options at mount:  colorDust('#bg', { speed: 1, spread: 0.34, dust: 5 })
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
	Fn, float, vec2, vec3, mix, smoothstep, step,
	screenUV, screenSize, uniform, mx_fractal_noise_float,
} from 'three/tsl';

export const meta = {
	id: 'color-dust',
	name: 'Color Dust',
	theme: 'Dissolve',
	kind: 'background',
	mode: 'dark',
	accent: '#5ad1ff',
	blurb: "A gradient dissolving into colored dust — particles lighting up the wave's hue as it sweeps in.",
	swatch: [ '#04060a', '#2fd6c4', '#ffd23c', '#ff5a1f' ],
	params: [
		{ key: 'speed', label: 'Motion', min: 0, max: 2.5, step: 0.01, value: 1 },
		{ key: 'scale', label: 'Scale', min: 0.4, max: 2.5, step: 0.01, value: 1 },
		{ key: 'distortion', label: 'Waviness', min: 0, max: 1, step: 0.01, value: 0.32 },
		{ key: 'swirl', label: 'Swirl', min: 0, max: 1, step: 0.01, value: 0.05 },
		{ key: 'spread', label: 'Blob Size', min: 0.18, max: 0.7, step: 0.01, value: 0.34 },
		{ key: 'dust', label: 'Grain', min: 2, max: 9, step: 0.1, value: 5 },
		{ key: 'sparkle', label: 'Sparkle', min: 0, max: 0.4, step: 0.01, value: 0.15 },
		{ key: 'haze', label: 'Haze', min: 0, max: 0.03, step: 0.001, value: 0.008 },
		{ key: 'reach', label: 'Glow Reach', min: 2, max: 14, step: 0.5, value: 6 },
		{ key: 'minGlow', label: 'Min Glow', min: 0, max: 0.6, step: 0.01, value: 0.28 },
		{ key: 'fuzz', label: 'Fuzz', min: 0, max: 1, step: 0.01, value: 0 },
	],
};

// ── inlined helpers (only what this effect uses) ──
const hash21 = Fn( ( [ p_in ] ) => {
	const p = p_in.mul( vec2( 0.3183099, 0.3678794 ) ).fract().add( 0.1 ).toVar();
	p.addAssign( p.dot( p.add( 19.19 ) ) );
	return p.x.mul( p.y ).fract();
} );
const fbm = ( p, octaves = 4 ) => mx_fractal_noise_float( vec3( p ), octaves, 2.0, 0.5 );
const fbm01 = ( p, octaves = 4 ) => fbm( p, octaves ).mul( 0.5 ).add( 0.5 );
const rot2 = ( p, a ) => {
	const s = float( a ).sin(), c = float( a ).cos();
	return vec2( p.x.mul( c ).sub( p.y.mul( s ) ), p.x.mul( s ).add( p.y.mul( c ) ) );
};

// Returns { node, uniforms }. ctx = { globals:{ time } }.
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
	const p = rot2( uv.sub( 0.5 ), angle.negate() ).add( 0.5 );

	const anchors = [
		[ 0.16, 0.70, 0.70, 0.0 ],
		[ 0.84, 0.76, 0.90, 1.7 ],
		[ 0.78, 0.22, 0.60, 3.1 ],
		[ 0.28, 0.28, 1.00, 4.2 ],
		[ 0.52, 0.52, 0.80, 5.5 ],
	];
	const sigma2 = u.spread.mul( u.spread ).mul( 0.5 );
	const sigma2Wide = sigma2.mul( u.reach );
	let field = float( 0.0 );
	let fieldWide = float( 0.0 );
	anchors.forEach( ( [ ax, ay, sp, ph ] ) => {
		const pos = vec2(
			t.mul( sp ).add( ph ).sin().mul( 0.16 ).add( ax ),
			t.mul( sp * 0.8 + 0.3 ).add( ph * 1.3 ).cos().mul( 0.16 ).add( ay ),
		);
		const dv = p.sub( pos );
		const d2 = dv.dot( dv );
		field = field.add( d2.div( sigma2 ).negate().exp() );
		fieldWide = fieldWide.add( d2.div( sigma2Wide ).negate().exp() );
	} );
	field = field.add( fbm( vec3( p.mul( 4.0 ), t.mul( 0.12 ) ), 4 ).mul( u.fuzz ).mul( 0.5 ) );
	const f = field.smoothstep( 0.12, 1.3 ).clamp( 0.0, 1.0 );
	const fw = fieldWide.smoothstep( 0.05, 1.8 ).clamp( 0.0, 1.0 );

	const heatVar = fbm01( vec3( p.mul( 1.1 ), t.mul( 0.05 ) ), 3 );
	const glow = f.max( fw.mul( 0.6 ) );
	const fc = glow.mul( heatVar.mul( 0.75 ).add( 0.32 ) ).clamp( 0.0, 1.0 );
	const bright = glow.mul( u.minGlow.oneMinus() ).add( u.minGlow );

	const sparkleN = hash21( pix().floor().add( 11.3 ) ).sub( 0.5 );
	const fcG = fc.add( sparkleN.mul( u.sparkle ) ).clamp( 0.0, 1.0 );

	let color = mix( vec3( 0.12, 0.24, 0.80 ), vec3( 0.10, 0.74, 0.74 ), fcG.smoothstep( 0.0, 0.12 ) );
	color = mix( color, vec3( 0.34, 0.84, 0.36 ), fcG.smoothstep( 0.12, 0.30 ) );
	color = mix( color, vec3( 1.0, 0.84, 0.20 ), fcG.smoothstep( 0.30, 0.52 ) );
	color = mix( color, vec3( 1.0, 0.45, 0.10 ), fcG.smoothstep( 0.52, 0.74 ) );
	color = mix( color, vec3( 0.95, 0.16, 0.10 ), fcG.smoothstep( 0.74, 1.0 ) );

	const reveal = f.add( u.haze.mul( f.oneMinus() ) );
	const P = pix();
	let acc = float( 0.0 );
	for ( let sx = 0; sx < 3; sx++ ) {
		for ( let sy = 0; sy < 3; sy++ ) {
			const sub = vec2( ( sx + 0.5 ) / 3, ( sy + 0.5 ) / 3 );
			const cell = P.add( sub ).mul( u.dust ).floor();
			acc = acc.add( step( hash21( cell ), reveal ) );
		}
	}
	const out = color.mul( bright ).mul( acc.div( 9.0 ) );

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
	if ( ! el ) throw new Error( 'color-dust: mount target not found: ' + target );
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
