// library.ts — the gallery registry.
//
// The shaders themselves now live as self-contained, drop-in files under
// /effects (each depends only on `three`). This module is a thin adapter: it
// imports those effect modules and reshapes their { meta, create|build }
// exports into the entries the gallery UI/engine consume. There is no shader
// math here anymore — /effects is the single source of truth.

import type { AnyDef } from '../types';

import * as aurora from '../../effects/aurora.js';
import * as grainGradient from '../../effects/grain-gradient.js';
import * as paperMesh from '../../effects/paper-mesh.js';
import * as colorDust from '../../effects/color-dust.js';
import * as meshGradient from '../../effects/mesh-gradient.js';
import * as liquidMetal from '../../effects/liquid-metal.js';
import * as nebula from '../../effects/nebula.js';
import * as ditherWaves from '../../effects/dither-waves.js';
import * as caustics from '../../effects/caustics.js';
import * as silk from '../../effects/silk.js';
import * as topographic from '../../effects/topographic.js';
import * as ember from '../../effects/ember.js';
import * as mono from '../../effects/mono.js';
import * as flowField from '../../effects/flow-field.js';
import * as attractors from '../../effects/attractors.js';
import * as galaxy from '../../effects/galaxy.js';

// A background effect: create({ globals }) → { node, uniforms }.
function bg( m: any ): AnyDef {
	return {
		...m.meta,
		kind: 'background',
		controls: m.meta.params,
		create: ( g: any ) => m.create( { globals: g } ),
	};
}

// A particle effect: build({ renderer, globals }, { count }) → ParticleInstance.
function pt( m: any ): AnyDef {
	return {
		...m.meta,
		kind: 'particles',
		controls: m.meta.params,
		build: ( ctx: any ) => m.build(
			{ renderer: ctx.renderer, globals: ctx.globals },
			{ count: ctx.count },
		),
	};
}

export const shaders: AnyDef[] = [
	bg( aurora ),
	bg( grainGradient ),
	bg( paperMesh ),
	bg( colorDust ),
	bg( meshGradient ),
	bg( liquidMetal ),
	bg( nebula ),
	bg( ditherWaves ),
	bg( caustics ),
	bg( silk ),
	bg( topographic ),
	bg( ember ),
	bg( mono ),
	pt( flowField ),
	pt( attractors ),
	pt( galaxy ),
];

export const shadersById: Record<string, AnyDef> =
	Object.fromEntries( shaders.map( ( s ) => [ s.id, s ] ) );
