// ui.ts — parameter sliders + the "copy as drop-in" code export.

import type { AnyDef, UniformNode } from './types';

type Uniforms = Record<string, UniformNode>;

interface ControlsOpts {
	// called when a `rebuild` control (e.g. particle count) changes
	onRebuild?: ( key: string, value: number ) => void;
	// initial values for `rebuild` controls (they have no live uniform)
	overrides?: Record<string, number>;
}

// Build the slider stack for a shader's controls, live-bound to its uniforms.
// `rebuild` controls (count) aren't uniforms — they fire onRebuild on release.
export function buildControls( container: HTMLElement, shader: AnyDef, uniforms: Uniforms, opts: ControlsOpts = {} ): void {
	container.innerHTML = '';
	for ( const c of shader.controls ) {
		const isRebuild = !! c.rebuild;
		const initial = isRebuild
			? ( opts.overrides?.[ c.key ] ?? c.value )
			: ( uniforms[ c.key ]?.value as number );

		const wrap = document.createElement( 'label' );
		wrap.className = 'control';

		const fmt = ( v: number ): string => ( c.step >= 1 ? v.toFixed( 0 ) : Number( v ).toFixed( 2 ) );

		wrap.innerHTML = `
			<span class="control-row">
				<span class="control-label">${ c.label }</span>
				<span class="control-val">${ fmt( initial ) }</span>
			</span>`;

		const input = document.createElement( 'input' );
		input.type = 'range';
		input.min = String( c.min );
		input.max = String( c.max );
		input.step = String( c.step );
		input.value = String( initial );

		const valEl = wrap.querySelector( '.control-val' ) as HTMLElement;

		if ( isRebuild ) {
			// reflect the value live, but only rebuild on release (expensive)
			input.addEventListener( 'input', () => { valEl.textContent = fmt( parseFloat( input.value ) ); } );
			input.addEventListener( 'change', () => opts.onRebuild?.( c.key, parseFloat( input.value ) ) );
		} else {
			input.addEventListener( 'input', () => {
				const v = parseFloat( input.value );
				( uniforms[ c.key ].value as number ) = v;
				valEl.textContent = fmt( v );
			} );
		}

		wrap.appendChild( input );
		container.appendChild( wrap );
	}
}

// Generate a self-contained, copy-pasteable snippet that mounts this exact
// effect — the drop-in /effects file — with the user's current parameter values.
export function snippetFor( def: AnyDef, uniforms: Uniforms, count = 0 ): string {
	const fn = camel( def.id );

	const lines = def.controls
		.filter( ( c ) => ! c.rebuild )
		.map( ( c ) => `  ${ c.key }: ${ round( uniforms[ c.key ].value as number ) },` );
	const countCtl = def.controls.find( ( c ) => c.rebuild );
	if ( countCtl ) lines.push( `  ${ countCtl.key }: ${ Math.round( count || countCtl.value ) },` );

	return `<!-- "${ def.name }" — drop-in GPU background. Only dependency: three (r0.184+). -->
<!-- Map three's WebGPU/TSL builds (bundler, or this importmap): -->
<script type="importmap">{ "imports": {
  "three/webgpu": "https://cdn.jsdelivr.net/npm/three@0.184.0/build/three.webgpu.js",
  "three/tsl":    "https://cdn.jsdelivr.net/npm/three@0.184.0/build/three.tsl.js"
}}</script>

<div id="bg" style="position:fixed;inset:0;z-index:-1"></div>

<script type="module">
import ${ fn } from './effects/${ def.id }.js';
${ fn }('#bg', {
${ lines.join( '\n' ) }
});
<\/script>`;
}

function camel( id: string ): string {
	return id.replace( /-([a-z])/g, ( _m, ch ) => ch.toUpperCase() );
}

function round( v: number ): number {
	return Math.abs( v ) >= 100 ? Math.round( v ) : Math.round( v * 100 ) / 100;
}
