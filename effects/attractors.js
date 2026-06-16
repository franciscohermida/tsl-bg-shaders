/**
 * Attractors — animated GPU particle background (Three.js TSL / WebGPU).
 * Particles fall through the gravity + spin of three unseen masses, churning
 * into a slow orbital nebula. Adapted from the three.js "compute attractors
 * particles" example, minus the editor UI.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DROP-IN USAGE — the only dependency is `three` (r0.184+):
 *
 *   import attractors from './attractors.js';
 *   const fx = attractors('#bg');                // selector, <canvas>, or element
 *   // fx.set('pull', 0.6);   // weaker pull → particles spread, fewer collapse
 *   // fx.set('speed', 0.3);  // slow-motion: orbit + sim slow together
 *   // fx.setCount(262144);   // rebuild with more particles
 *   // fx.pause(); fx.play(); fx.dispose();
 *
 * Pass options at mount:  attractors('#bg', { pull: 1, spin: 2.8, count: 131072 })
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
	Fn, If, Loop, instancedArray, instanceIndex, hash, uint,
	vec3, vec4, uv, mix, mod, color, uniform, uniformArray, float, smoothstep, screenUV,
} from 'three/tsl';

const DEFAULT_COUNT = 131072; // 2^17

export const meta = {
	id: 'attractors',
	name: 'Attractors',
	theme: 'Orbit',
	kind: 'particles',
	mode: 'dark',
	accent: '#b07bff',
	blurb: 'A nebula of particles caught in the pull and spin of unseen masses.',
	swatch: [ '#06030f', '#3a1d6e', '#7b4bff', '#ffb088' ],
	camera: { radius: 5.5, height: 1.3, target: [ 0, 0, 0 ], speed: 0.05, fov: 34 },
	params: [
		{ key: 'speed', label: 'Time', min: 0, max: 2, step: 0.01, value: 1 },
		{ key: 'pull', label: 'Pull', min: 0, max: 2.5, step: 0.01, value: 0.85 },
		{ key: 'spin', label: 'Spin', min: 0, max: 6, step: 0.01, value: 2.8 },
		{ key: 'size', label: 'Particle Size', min: 0.002, max: 0.03, step: 0.001, value: 0.009 },
		{ key: 'count', label: 'Particles', min: 32768, max: 524288, step: 32768, value: DEFAULT_COUNT, rebuild: true },
	],
};

export function build( ctx, options = {} ) {
	const { renderer } = ctx;
	const count = ( options.count | 0 ) || DEFAULT_COUNT;
	const u = makeUniforms( meta.params, options );

	const colorA = uniform( color( '#5900ff' ) );
	const colorB = uniform( color( '#ffa575' ) );
	const attractorMass = uniform( 1e7 );
	const particleGlobalMass = uniform( 1e4 );
	const maxSpeed = uniform( 8 );
	const velocityDamping = uniform( 0.1 );
	const boundHalfExtent = uniform( 8 );
	const gravityConstant = 6.67e-11;

	const attractorsPositions = uniformArray( [
		new THREE.Vector3( -1.2, 0.0, 0.3 ),
		new THREE.Vector3( 1.1, 0.2, -0.6 ),
		new THREE.Vector3( 0.1, -0.3, 1.0 ),
	] );
	const attractorsAxes = uniformArray( [
		new THREE.Vector3( 0, 1, 0 ),
		new THREE.Vector3( 0, 1, 0.2 ).normalize(),
		new THREE.Vector3( 1, 0, -0.5 ).normalize(),
	] );
	const attractorsLength = uniform( attractorsPositions.array.length, 'uint' );

	const positionBuffer = instancedArray( count, 'vec3' );
	const velocityBuffer = instancedArray( count, 'vec3' );

	const seed = Math.floor( Math.random() * 0xffffff );
	const massMultiplier = hash( instanceIndex.add( uint( seed + 7 ) ) ).remap( 0.25, 1 );

	// init — a flat disc of particles with a little outward drift
	const init = Fn( () => {
		const pos = positionBuffer.element( instanceIndex );
		const vel = velocityBuffer.element( instanceIndex );
		const base = vec3(
			hash( instanceIndex.add( uint( seed + 1 ) ) ),
			hash( instanceIndex.add( uint( seed + 2 ) ) ),
			hash( instanceIndex.add( uint( seed + 3 ) ) ),
		).sub( 0.5 ).mul( vec3( 5, 0.25, 5 ) );
		pos.assign( base );
		vel.assign( vec3(
			hash( instanceIndex.add( uint( seed + 4 ) ) ),
			hash( instanceIndex.add( uint( seed + 5 ) ) ),
			hash( instanceIndex.add( uint( seed + 6 ) ) ),
		).sub( 0.5 ).mul( 0.1 ) );
	} )().compute( count );
	renderer.compute( init );

	// update — gravity + spin from every attractor, integrate, wrap in box.
	// `Pull` scales the attractor mass, so it's the knob for how hard the cores
	// suck particles in (low = an airy spread, high = a tight collapse).
	const update = Fn( () => {
		const delta = float( 1 / 60 ).mul( u.speed ).toVar();
		const pos = positionBuffer.element( instanceIndex );
		const vel = velocityBuffer.element( instanceIndex );
		const particleMass = massMultiplier.mul( particleGlobalMass ).toVar();
		const mass = attractorMass.mul( u.pull ).toVar();

		const force = vec3( 0 ).toVar();
		Loop( attractorsLength, ( { i } ) => {
			const ap = attractorsPositions.element( i );
			const axis = attractorsAxes.element( i );
			const toA = ap.sub( pos );
			const dist = toA.length();
			const dir = toA.normalize();
			const g = mass.mul( particleMass ).mul( gravityConstant ).div( dist.pow( 2 ) ).toVar();
			force.addAssign( dir.mul( g ) );
			const spin = axis.mul( g ).mul( u.spin );
			force.addAssign( spin.cross( toA ) );
		} );

		vel.addAssign( force.mul( delta ) );
		const speed = vel.length();
		If( speed.greaterThan( maxSpeed ), () => {
			vel.assign( vel.normalize().mul( maxSpeed ) );
		} );
		vel.mulAssign( velocityDamping.oneMinus() );
		pos.addAssign( vel.mul( delta ) );

		const half = boundHalfExtent.div( 2 ).toVar();
		pos.assign( mod( pos.add( half ), boundHalfExtent ).sub( half ) );
	} )().compute( count );

	const material = new THREE.SpriteNodeMaterial( {
		blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
	} );
	material.positionNode = positionBuffer.toAttribute();
	material.scaleNode = massMultiplier.mul( u.size );
	material.colorNode = Fn( () => {
		const vel = velocityBuffer.toAttribute();
		const mixv = vel.length().div( maxSpeed ).smoothstep( 0, 0.5 );
		const tint = mix( colorA, colorB, mixv );
		const d = uv().sub( 0.5 ).length();
		const alpha = smoothstep( 0.5, 0.0, d ).pow( 1.5 ).mul( 0.7 );
		return vec4( tint, alpha );
	} )();

	const geometry = new THREE.PlaneGeometry( 1, 1 );
	const mesh = new THREE.InstancedMesh( geometry, material, count );
	mesh.frustumCulled = false;

	const backdrop = mix( vec3( 0.03, 0.016, 0.05 ), vec3( 0.015, 0.01, 0.03 ), screenUV.y );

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
	if ( ! el ) throw new Error( 'attractors: mount target not found: ' + target );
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

		// single master clock: Time scales sim, field drift AND camera orbit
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
