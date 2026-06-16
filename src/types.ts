// Shared types for the collection.

// A TSL expression node. The DSL is dynamically typed (chainable proxies), so we
// model it loosely — the value here is "some shader node", used for composition.
export type TSLNode = any;

// A live, mutable uniform handle. It is itself a TSL node (so it can be composed
// into shader expressions — `u.speed.mul(...)`) and also exposes a mutable
// `.value` the CPU writes each frame. The intersection collapses to the dynamic
// node type, which is exactly the DSL boundary we don't try to statically model.
export type UniformNode<T = number> = TSLNode & { value: T };

// Engine-provided globals every shader may read.
export interface EngineGlobals {
	time: UniformNode<number>;
	pointer: UniformNode<{ x: number; y: number }>;
	pointerInfluence: UniformNode<number>;
}

// One adjustable slider exposed in the parameter drawer.
export interface ControlDef {
	key: string;
	label: string;
	min: number;
	max: number;
	step: number;
	value: number;
	// `rebuild` params (e.g. particle count) aren't live uniforms — changing them
	// rebuilds the system rather than writing a uniform value.
	rebuild?: boolean;
}

// What a shader's create() returns: the color node plus its tunable uniforms.
export interface ShaderInstance {
	node: TSLNode;
	uniforms: Record<string, UniformNode>;
}

// Metadata shared by every gallery entry.
interface BaseDef {
	id: string;
	name: string;
	theme: string;
	mode: 'dark' | 'light';
	accent: string;
	blurb: string;
	swatch: string[];
	controls: ControlDef[];
}

// A fullscreen background theme: returns a TSL color node.
export interface ShaderDef extends BaseDef {
	kind?: 'background';
	create( g: EngineGlobals ): ShaderInstance;
}

// Context handed to a particle system's build().
export interface ParticleCtx {
	THREE: any;
	renderer: any;
	globals: EngineGlobals;
	count: number;
}

// What a particle system returns to the engine.
export interface ParticleInstance {
	object3D: any;                 // the InstancedMesh / Points to add to the scene
	compute: TSLNode;             // the per-frame update compute node
	backdrop: TSLNode;            // background color node behind the particles
	uniforms: Record<string, UniformNode>;
	camera?: { radius: number; height: number; target: [number, number, number]; speed: number; fov: number };
	dispose?: () => void;
}

// A particle (compute-driven) theme.
export interface ParticleDef extends BaseDef {
	kind: 'particles';
	build( ctx: ParticleCtx ): ParticleInstance;
}

export type AnyDef = ShaderDef | ParticleDef;
