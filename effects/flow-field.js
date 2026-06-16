/**
 * Flow Field — animated GPU particle background (Three.js TSL / WebGPU).
 * A compute pass advects ~120k motes through a divergence-free curl-noise
 * current; particles that stall or drift out are recycled, so the streams
 * stay silky and never clump.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import flowField from './flow-field.js';
 *   const fx = flowField('#bg');                 // selector, <canvas>, or element
 *   // fx.set('speed', 0.4);                      // live-tweak any param
 *   // fx.setCount(60000);                        // rebuild with fewer particles
 *   // fx.pause(); fx.play(); fx.dispose();
 *
 * Pass options at mount:  flowField('#bg', { speed: 1, scale: 0.55, count: 120000 })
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
	Fn, If, instancedArray, instanceIndex, hash, uint,
	float, vec3, vec4, uv, mix, color, uniform, smoothstep, step, screenUV,
	mx_noise_vec3,
} from 'three/tsl';

const DEFAULT_COUNT = 120000;
const EXTENT = 3.2;   // particles live inside ±EXTENT and respawn when they leave
const SPAWN = 3.0;    // initial / respawn scatter radius

// Gallery + drop-in metadata. `params` doubles as the slider definitions.
export const meta = {
	id: 'flow-field',
	name: 'Flow Field',
	theme: 'Aether',
	kind: 'particles',
	mode: 'dark',
	accent: '#7ad7ff',
	blurb: 'Drifting motes carried through a curl-noise current of light.',
	swatch: [ '#04060f', '#1b4f8a', '#46c2ff', '#bfe9ff' ],
	camera: { radius: 5.5, height: 0.6, target: [ 0, 0, 0 ], speed: 0.05, fov: 42 },
	params: [
		{ key: 'speed', label: 'Flow', min: 0, max: 2.5, step: 0.01, value: 1 },
		{ key: 'scale', label: 'Turbulence', min: 0.1, max: 1.2, step: 0.01, value: 0.55 },
		{ key: 'size', label: 'Mote Size', min: 0.004, max: 0.05, step: 0.001, value: 0.015 },
		{ key: 'count', label: 'Particles', min: 20000, max: 300000, step: 10000, value: DEFAULT_COUNT, rebuild: true },
	],
};

// Divergence-free curl noise → a swirling velocity field with no sinks or
// sources, so particles flow in streams. Curl of a vec3 noise potential.
const curlNoise = Fn( ( [ p ] ) => {
	const e = 0.09;
	const dx = mx_noise_vec3( p.add( vec3( e, 0, 0 ) ) ).sub( mx_noise_vec3( p.sub( vec3( e, 0, 0 ) ) ) );
	const dy = mx_noise_vec3( p.add( vec3( 0, e, 0 ) ) ).sub( mx_noise_vec3( p.sub( vec3( 0, e, 0 ) ) ) );
	const dz = mx_noise_vec3( p.add( vec3( 0, 0, e ) ) ).sub( mx_noise_vec3( p.sub( vec3( 0, 0, e ) ) ) );
	return vec3( dy.z.sub( dz.y ), dz.x.sub( dx.z ), dx.y.sub( dy.x ) ).mul( 1.0 / ( 2.0 * e ) );
} );

// Build the system: GPU buffers, compute passes, sprite mesh, backdrop.
// ctx = { renderer, globals:{ time } }. Returns the instance the runtime mounts.
export function build( ctx, options = {} ) {
	const { renderer, globals } = ctx;
	const count = ( options.count | 0 ) || DEFAULT_COUNT;
	const u = makeUniforms( meta.params, options );

	const colorA = uniform( color( '#1f6dff' ) );
	const colorB = uniform( color( '#9ff0ff' ) );

	const positionBuffer = instancedArray( count, 'vec3' );
	const ageBuffer = instancedArray( count, 'float' );

	const seed = Math.floor( Math.random() * 0xffffff );
	const rand3 = ( salt ) => vec3(
		hash( instanceIndex.add( uint( seed + salt + 1 ) ) ),
		hash( instanceIndex.add( uint( seed + salt + 2 ) ) ),
		hash( instanceIndex.add( uint( seed + salt + 3 ) ) ),
	).sub( 0.5 );

	// init — scatter through the box, stagger ages so respawns never sync up
	const init = Fn( () => {
		positionBuffer.element( instanceIndex ).assign( rand3( 1000 ).mul( SPAWN ) );
		ageBuffer.element( instanceIndex ).assign( hash( instanceIndex.add( uint( seed + 40 ) ) ).mul( 6 ) );
	} )().compute( count );
	renderer.compute( init );

	// update — advect along curl velocity; recycle stalled / escaped particles
	const update = Fn( () => {
		const pos = positionBuffer.element( instanceIndex ).toVar();
		const age = ageBuffer.element( instanceIndex ).toVar();
		const t = globals.time;

		const flow = curlNoise( pos.mul( u.scale ).add( vec3( 0, t.mul( 0.06 ), 0 ) ) );
		pos.addAssign( flow.mul( u.speed.mul( 0.03 ) ) );
		age.addAssign( float( 1 / 60 ) );

		// per-particle lifetime + bounds → respawn fresh (breaks up clumping)
		const life = hash( instanceIndex.add( uint( seed + 50 ) ) ).mul( 6 ).add( 3 );
		const a = pos.abs().toVar();
		const maxAbs = a.x.max( a.y ).max( a.z );
		const respawn = step( life, age ).add( step( float( EXTENT ), maxAbs ) );
		If( respawn.greaterThan( 0.5 ), () => {
			const rs = instanceIndex.add( uint( seed + 90 ) ).add( uint( t.mul( 37 ) ) );
			pos.assign( vec3( hash( rs ), hash( rs.add( uint( 1 ) ) ), hash( rs.add( uint( 2 ) ) ) ).sub( 0.5 ).mul( SPAWN ) );
			age.assign( float( 0 ) );
		} );

		positionBuffer.element( instanceIndex ).assign( pos );
		ageBuffer.element( instanceIndex ).assign( age );
	} )().compute( count );

	// additive soft round sprites tinted by height
	const material = new THREE.SpriteNodeMaterial( {
		blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
	} );
	material.positionNode = positionBuffer.toAttribute();
	material.scaleNode = u.size.mul( hash( instanceIndex ).mul( 0.7 ).add( 0.5 ) );
	material.colorNode = Fn( () => {
		const p = positionBuffer.toAttribute();
		const hsel = p.y.mul( 0.16 ).add( 0.5 ).clamp( 0, 1 );
		const tint = mix( colorA, colorB, hsel );
		const d = uv().sub( 0.5 ).length();
		const alpha = smoothstep( 0.5, 0.0, d ).pow( 1.5 ).mul( 0.6 );
		return vec4( tint, alpha );
	} )();

	const geometry = new THREE.PlaneGeometry( 1, 1 );
	const mesh = new THREE.InstancedMesh( geometry, material, count );
	mesh.frustumCulled = false;

	const backdrop = mix( vec3( 0.015, 0.025, 0.05 ), vec3( 0.04, 0.06, 0.11 ), screenUV.y );

	return {
		object3D: mesh,
		compute: update,
		backdrop,
		uniforms: u,
		camera: meta.camera,
		dispose: () => { geometry.dispose(); material.dispose(); },
	};
}

// Drop-in entry point. mount('#bg', { speed, scale, size, count }) → handle.
export function mount( target, options = {} ) {
	return mountParticles( build, meta, target, options );
}
export default mount;

/* ───────────────────────── inlined runtime (shared shape across effects) ──── */

// Build a { key: uniform } map from a params list, applying option overrides.
// Params flagged `rebuild` (e.g. count) are construction-time, not uniforms.
function makeUniforms( params, options = {} ) {
	const u = {};
	for ( const p of params ) {
		if ( p.rebuild ) continue;
		u[ p.key ] = uniform( options[ p.key ] !== undefined ? options[ p.key ] : p.value );
	}
	return u;
}

// Resolve a mount target to a <canvas>, inserting a full-bleed one if needed.
function resolveCanvas( target ) {
	let el = typeof target === 'string' ? document.querySelector( target ) : target;
	if ( ! el ) throw new Error( 'flow-field: mount target not found: ' + target );
	if ( el.tagName === 'CANVAS' ) return el;
	const c = document.createElement( 'canvas' );
	c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
	if ( getComputedStyle( el ).position === 'static' ) el.style.position = 'relative';
	el.prepend( c );
	return c;
}

// Generic compute-particle runtime: owns the renderer, the orbit camera and the
// per-frame compute pass. The camera orbit and the field clock are both driven
// by the system's `speed` uniform, so lowering it is true slow-motion (and 0
// halts everything — sim, field drift and camera together).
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

		// single master clock: Flow/Time scales sim, field drift AND camera orbit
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
