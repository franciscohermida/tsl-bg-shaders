/**
 * Galaxy — animated GPU particle background (Three.js TSL / WebGPU).
 * A spiral disc of stars laid out on curved arms, rotating differentially
 * (inner stars orbit faster, so the arms wind over time). Warm core fading
 * through magenta to cool blue at the rim.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import galaxy from './galaxy.js';
 *   const fx = galaxy('#bg');                    // selector, <canvas>, or element
 *   // fx.set('speed', 0.3);  // slow-motion: rotation + camera orbit slow together
 *   // fx.set('spread', 0.6); // fluffier arms
 *   // fx.setCount(160000);   // rebuild with more stars
 *   // fx.pause(); fx.play(); fx.dispose();
 *
 * Pass options at mount:  galaxy('#bg', { speed: 1, spread: 0.4, count: 100000 })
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
	Fn, instancedArray, instanceIndex, hash, uint,
	float, vec2, vec3, vec4, uv, mix, color, uniform, smoothstep, screenUV,
} from 'three/tsl';

const DEFAULT_COUNT = 100000;
const TAU = 6.283185307179586;
const DISC = 3.0;     // disc radius
const BRANCHES = 5;   // spiral arms
const WIND = 4.0;     // how tightly the arms coil

export const meta = {
	id: 'galaxy',
	name: 'Galaxy',
	theme: 'Spiral',
	kind: 'particles',
	mode: 'dark',
	accent: '#c98bff',
	blurb: 'A spiral disc of stars winding slowly around a warm galactic core.',
	swatch: [ '#05030f', '#3a1d6e', '#c45fb0', '#ffd9a0' ],
	camera: { radius: 4.6, height: 3.0, target: [ 0, 0, 0 ], speed: 0.05, fov: 40 },
	params: [
		{ key: 'speed', label: 'Spin', min: 0, max: 2, step: 0.01, value: 1 },
		{ key: 'spread', label: 'Arm Spread', min: 0.05, max: 1, step: 0.01, value: 0.4 },
		{ key: 'size', label: 'Star Size', min: 0.004, max: 0.04, step: 0.001, value: 0.013 },
		{ key: 'count', label: 'Stars', min: 20000, max: 300000, step: 10000, value: DEFAULT_COUNT, rebuild: true },
	],
};

// 2D rotation of a vec2 by angle a (radians).
const rot2 = ( v, a ) => {
	const s = a.sin(), c = a.cos();
	return vec2( v.x.mul( c ).sub( v.y.mul( s ) ), v.x.mul( s ).add( v.y.mul( c ) ) );
};

export function build( ctx, options = {} ) {
	const { renderer } = ctx;
	const count = ( options.count | 0 ) || DEFAULT_COUNT;
	const u = makeUniforms( meta.params, options );

	const positionBuffer = instancedArray( count, 'vec3' );
	const seed = Math.floor( Math.random() * 0xffffff );

	// init — place stars on spiral arms, denser toward the core
	const init = Fn( () => {
		const i = instanceIndex;
		const radius = hash( i.add( uint( seed + 1 ) ) ).pow( 0.55 ).mul( DISC ).toVar();
		const branchId = hash( i.add( uint( seed + 2 ) ) ).mul( BRANCHES ).floor();
		const angle = branchId.div( BRANCHES ).mul( TAU ).add( radius.mul( WIND ) );

		// cubic scatter → tight near the arm spine, frizzier outward
		const sc = ( salt ) => {
			const h = hash( i.add( uint( seed + salt ) ) ).sub( 0.5 );
			return h.mul( h ).mul( h ).mul( 8.0 );
		};
		const spr = u.spread.mul( radius ).mul( 0.6 ).add( 0.03 );

		const px = angle.cos().mul( radius ).add( sc( 10 ).mul( spr ) );
		const pz = angle.sin().mul( radius ).add( sc( 11 ).mul( spr ) );
		const py = sc( 12 ).mul( spr ).mul( 0.4 );
		positionBuffer.element( i ).assign( vec3( px, py, pz ) );
	} )().compute( count );
	renderer.compute( init );

	// update — differential rotation about Y; inner stars sweep faster, so the
	// arms wind up over time. Spin scales the angular step (and the orbit too).
	const update = Fn( () => {
		const p = positionBuffer.element( instanceIndex ).toVar();
		const xz = vec2( p.x, p.z ).toVar();
		const r = xz.length().add( 0.0001 );
		const omega = u.speed.mul( 0.5 ).div( r.mul( 0.6 ).add( 0.5 ) );
		const a = omega.mul( 1 / 60 );
		const nxz = rot2( xz, a );
		positionBuffer.element( instanceIndex ).assign( vec3( nxz.x, p.y, nxz.y ) );
	} )().compute( count );

	const material = new THREE.SpriteNodeMaterial( {
		blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
	} );
	material.positionNode = positionBuffer.toAttribute();
	material.scaleNode = u.size.mul( hash( instanceIndex ).mul( 0.6 ).add( 0.55 ) );
	material.colorNode = Fn( () => {
		const p = positionBuffer.toAttribute();
		const r = vec2( p.x, p.z ).length().div( DISC ).clamp( 0, 1 );
		const core = vec3( 1.0, 0.86, 0.62 );    // warm galactic core
		const midc = vec3( 0.92, 0.42, 0.82 );   // magenta arms
		const rim = vec3( 0.30, 0.46, 1.0 );     // cool blue rim
		let tint = mix( core, midc, r.smoothstep( 0.0, 0.45 ) );
		tint = mix( tint, rim, r.smoothstep( 0.45, 1.0 ) );
		const d = uv().sub( 0.5 ).length();
		const alpha = smoothstep( 0.5, 0.0, d ).pow( 1.5 ).mul( 0.55 );
		return vec4( tint, alpha );
	} )();

	const geometry = new THREE.PlaneGeometry( 1, 1 );
	const mesh = new THREE.InstancedMesh( geometry, material, count );
	mesh.frustumCulled = false;

	const backdrop = mix( vec3( 0.02, 0.012, 0.04 ), vec3( 0.04, 0.02, 0.06 ), screenUV.y );

	return {
		object3D: mesh,
		compute: update,
		backdrop,
		uniforms: u,
		camera: meta.camera,
		dispose: () => { geometry.dispose(); material.dispose(); },
	};
}

export function mount( target, options = {} ) {
	return mountParticles( build, meta, target, options );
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
	if ( ! el ) throw new Error( 'galaxy: mount target not found: ' + target );
	if ( el.tagName === 'CANVAS' ) return el;
	const c = document.createElement( 'canvas' );
	c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
	if ( getComputedStyle( el ).position === 'static' ) el.style.position = 'relative';
	el.prepend( c );
	return c;
}

function mountParticles( build, meta, target, options = {} ) {
	const canvas = resolveCanvas( target );
	const renderer = new THREE.WebGPURenderer( {
		canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
	} );
	renderer.setPixelRatio( Math.min( window.devicePixelRatio || 1, 2 ) );

	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera( ( meta.camera && meta.camera.fov ) || 35, 1, 0.01, 100 );
	const globals = { time: uniform( 0 ), pointer: uniform( new THREE.Vector2( 0.5, 0.5 ) ), pointerInfluence: uniform( 0 ) };

	let inst = null, compute = null, disposeInst = null;
	let cam = meta.camera || { radius: 6, height: 1.2, target: [ 0, 0, 0 ], speed: 0.06, fov: 35 };
	let orbit = Math.PI * 0.25;
	let raf = 0, last = 0, running = true, disposed = false, ready = false;
	let opts = options;

	const handle = {
		renderer, scene, camera, uniforms: {},
		set( k, v ) { if ( this.uniforms[ k ] ) this.uniforms[ k ].value = v; },
		setCount( n ) { opts = { ...opts, count: n | 0 }; if ( ready ) buildInto( opts ); },
		rebuild( newOpts ) { opts = { ...opts, ...newOpts }; if ( ready ) buildInto( opts ); },
		pause() { running = false; },
		play() { running = true; },
		dispose() {
			disposed = true; cancelAnimationFrame( raf );
			window.removeEventListener( 'resize', resize );
			if ( inst ) scene.remove( inst );
			disposeInst && disposeInst();
			renderer.dispose && renderer.dispose();
		},
	};

	function buildInto( o ) {
		if ( inst ) { scene.remove( inst ); disposeInst && disposeInst(); }
		const built = build( { renderer, globals }, o );
		inst = built.object3D; compute = built.compute; disposeInst = built.dispose;
		cam = built.camera || cam;
		handle.uniforms = built.uniforms;
		scene.add( inst );
		scene.backgroundNode = built.backdrop;
		camera.fov = cam.fov; camera.updateProjectionMatrix();
	}

	function resize() {
		const w = canvas.clientWidth || window.innerWidth;
		const h = canvas.clientHeight || window.innerHeight;
		renderer.setSize( w, h, false );
		camera.aspect = w / h; camera.updateProjectionMatrix();
	}
	window.addEventListener( 'resize', resize );

	renderer.init().then( () => {
		buildInto( opts ); resize(); ready = true; last = performance.now(); loop();
	} );

	function loop() {
		if ( disposed ) return;
		raf = requestAnimationFrame( loop );
		if ( ! ready ) return;
		const now = performance.now();
		const dt = Math.min( ( now - last ) / 1000, 1 / 30 );
		last = now;

		const sp = running && handle.uniforms.speed ? Math.max( handle.uniforms.speed.value, 0 ) : ( running ? 1 : 0 );
		globals.time.value += dt * sp;
		if ( compute ) renderer.compute( compute );
		orbit += dt * cam.speed * sp;
		camera.position.set( Math.sin( orbit ) * cam.radius, cam.height, Math.cos( orbit ) * cam.radius );
		camera.lookAt( cam.target[ 0 ], cam.target[ 1 ], cam.target[ 2 ] );

		renderer.render( scene, camera );
	}

	return handle;
}
