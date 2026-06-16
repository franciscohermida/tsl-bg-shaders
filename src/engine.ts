// engine.ts — runtime that drives both kinds of background:
//
//  • "background" themes: a TSL color node mounted on scene.backgroundNode and
//    rendered fullscreen (the camera is irrelevant; screenUV drives everything).
//  • "particle" themes: a compute-driven InstancedMesh of sprites. Each frame the
//    engine runs the system's update compute pass and slowly orbits a real camera.
//
// One WebGPURenderer (with automatic WebGL2 fallback) serves both.

import * as THREE from 'three/webgpu';
import { mix, uniform, vec3 } from 'three/tsl';

import type { EngineGlobals, TSLNode, UniformNode } from './types';

export interface SetShaderOptions {
	fade?: boolean;
}

interface CameraCfg {
	radius: number; height: number; target: [number, number, number]; speed: number; fov: number;
}

export class ShaderStage {
	readonly canvas: HTMLCanvasElement;
	readonly scene: any;
	readonly camera: any;
	readonly renderer: any;
	readonly uniforms: EngineGlobals;

	private _fade: UniformNode<number> & TSLNode;
	private _current: TSLNode | null = null;
	private _previous: TSLNode | null = null;
	private _lastT = 0;
	private _timeScale = 1;
	private _running = false;
	private _fadeTarget = 1;
	private _onFrame: ( ( dt: number ) => void ) | null = null;

	// particle mode
	private _mode: 'background' | 'particles' = 'background';
	private _particle: any = null;
	private _particleUniforms: Record<string, UniformNode> | null = null;
	private _compute: TSLNode | null = null;
	private _disposeParticle: ( () => void ) | null = null;
	private _cameraCfg: CameraCfg = { radius: 6, height: 1.5, target: [ 0, 0, 0 ], speed: 0.12, fov: 35 };
	private _orbit = 0;

	private _pointerRaw: any;
	private _pointerSmooth: any;
	private _pointerActive = false;

	constructor( canvas: HTMLCanvasElement ) {
		this.canvas = canvas;
		this.scene = new THREE.Scene();
		this.camera = new THREE.PerspectiveCamera( 35, 1, 0.01, 100 );
		this.camera.position.set( 0, 0, 6 );

		this.renderer = new THREE.WebGPURenderer( {
			canvas,
			antialias: true,
			powerPreference: 'high-performance',
			alpha: false,
		} );
		this.renderer.setPixelRatio( Math.min( window.devicePixelRatio, 2 ) );

		this.uniforms = {
			time: uniform( 0 ),
			pointer: uniform( new THREE.Vector2( 0.5, 0.5 ) ),
			pointerInfluence: uniform( 0 ),
		};

		this._fade = uniform( 1 );

		this._bindPointer();
		this.resize();
		window.addEventListener( 'resize', () => this.resize() );
	}

	async init(): Promise<this> {
		await this.renderer.init();
		return this;
	}

	resize(): void {
		const w = this.canvas.clientWidth || window.innerWidth;
		const h = this.canvas.clientHeight || window.innerHeight;
		this.renderer.setSize( w, h, false );
		this.camera.aspect = w / h;
		this.camera.updateProjectionMatrix();
	}

	private _bindPointer(): void {
		this._pointerRaw = new THREE.Vector2( 0.5, 0.5 );
		window.addEventListener( 'pointermove', ( e: PointerEvent ) => {
			this._pointerRaw.set( e.clientX / window.innerWidth, 1 - e.clientY / window.innerHeight );
			this._pointerActive = true;
		}, { passive: true } );
		this._pointerSmooth = this.uniforms.pointer.value;
	}

	// ── background themes ────────────────────────────────────────────────
	setShader( node: TSLNode, { fade = true }: SetShaderOptions = {} ): void {
		this._clearParticles();
		this._mode = 'background';
		this._mountBackground( node, fade );
	}

	private _mountBackground( node: TSLNode, fade: boolean ): void {
		this._previous = this._current;
		this._current = node;
		if ( fade && this._previous ) {
			this._fade.value = 0;
			this._fadeTarget = 1;
			this.scene.backgroundNode = mix( vec3( this._previous ), vec3( this._current ), this._fade.clamp( 0, 1 ) );
		} else {
			this._fade.value = 1;
			this._fadeTarget = 1;
			this.scene.backgroundNode = vec3( this._current );
		}
	}

	// ── particle themes ──────────────────────────────────────────────────
	mountParticles(
		{ object3D, compute, backdrop, camera, dispose, uniforms }:
		{ object3D: any; compute: TSLNode; backdrop: TSLNode; camera?: CameraCfg; dispose?: () => void; uniforms?: Record<string, UniformNode> },
		{ fade = true }: SetShaderOptions = {},
	): void {
		this._clearParticles();
		this._mode = 'particles';
		this._particle = object3D;
		this._particleUniforms = uniforms ?? null;
		this._compute = compute;
		this._disposeParticle = dispose ?? null;
		this._cameraCfg = camera ?? this._cameraCfg;
		this._orbit = Math.PI * 0.25;
		this.camera.fov = this._cameraCfg.fov;
		this.camera.updateProjectionMatrix();
		this.scene.add( object3D );
		this._mountBackground( backdrop, fade );
	}

	private _clearParticles(): void {
		if ( this._particle ) {
			this.scene.remove( this._particle );
			this._disposeParticle?.();
			this._particle = null;
			this._disposeParticle = null;
		}
		this._particleUniforms = null;
		this._compute = null;
	}

	setTimeScale( s: number ): void { this._timeScale = s; }
	onFrame( fn: ( dt: number ) => void ): void { this._onFrame = fn; }

	start(): void {
		if ( this._running ) return;
		this._running = true;
		this._lastT = performance.now();
		this.renderer.setAnimationLoop( () => this._tick() );
	}

	stop(): void {
		this._running = false;
		this.renderer.setAnimationLoop( null );
	}

	private _tick(): void {
		const now = performance.now();
		const dt = Math.min( ( now - this._lastT ) / 1000, 1 / 30 );
		this._lastT = now;

		// Particle systems use their `speed` uniform as a single master clock: it
		// scales the field/sim time AND the camera orbit, so lowering it is true
		// slow-motion (0 freezes everything together). Backgrounds drive their own
		// speed inside the shader, so global time just advances at real rate.
		const sp = this._mode === 'particles' && this._particleUniforms && this._particleUniforms.speed
			? Math.max( this._particleUniforms.speed.value, 0 )
			: 1;
		this.uniforms.time.value += dt * this._timeScale * ( this._mode === 'particles' ? sp : 1 );

		if ( this._fade.value < this._fadeTarget ) {
			this._fade.value = Math.min( this._fadeTarget, this._fade.value + dt * 1.6 );
			if ( this._fade.value >= 1 ) this._previous = null;
		}

		this._pointerSmooth.lerp( this._pointerRaw, 1 - Math.pow( 0.0015, dt ) );
		const inf = this.uniforms.pointerInfluence;
		const want = this._pointerActive ? 1 : 0;
		inf.value += ( want - inf.value ) * ( 1 - Math.pow( 0.02, dt ) );

		// run the particle update pass and orbit the camera (orbit linked to speed)
		if ( this._mode === 'particles' ) {
			if ( this._compute ) this.renderer.compute( this._compute );
			this._orbit += dt * this._cameraCfg.speed * sp * this._timeScale;
			const { radius: r, height: h, target } = this._cameraCfg;
			this.camera.position.set( Math.sin( this._orbit ) * r, h, Math.cos( this._orbit ) * r );
			this.camera.lookAt( target[ 0 ], target[ 1 ], target[ 2 ] );
		}

		if ( this._onFrame ) this._onFrame( dt );
		this.renderer.render( this.scene, this.camera );
	}
}
