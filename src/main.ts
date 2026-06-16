// main.ts — gallery orchestration: boot the engine, render the dock + hero,
// switch themes with a crossfade, drive the parameter drawer and code export.

import * as THREE from 'three/webgpu';
import { ShaderStage } from './engine';
import { shaders } from './shaders/library';
import { buildControls, snippetFor } from './ui';
import type { AnyDef, ShaderInstance, UniformNode } from './types';

function $<T extends HTMLElement = HTMLElement>( sel: string ): T {
	return document.querySelector( sel ) as T;
}

const boot = $( '#boot' );

const els = {
	body: document.body,
	canvas: $<HTMLCanvasElement>( '#stage' ),
	kIndex: $( '#kIndex' ),
	kTheme: $( '#kTheme' ),
	kMode: $( '#kMode' ),
	headline: $( '#headline' ),
	blurb: $( '#blurb' ),
	heroInner: $( '.hero-inner' ),
	dockRail: $( '#dockRail' ),
	drawer: $( '#drawer' ),
	controls: $( '#controls' ),
	badge: $( '#rendererBadge' ),
	copyNote: $( '#copyNote' ),
};

let stage: ShaderStage;
const bgCache = new Map<string, ShaderInstance>();
let activeId: string | null = null;
let activeUniforms: Record<string, UniformNode> = {};
let activeCount = 0;
const countOverride: Record<string, number> = {};

async function start(): Promise<void> {
	try {
		stage = new ShaderStage( els.canvas );
		await stage.init();
	} catch ( err ) {
		return fail( err );
	}

	buildDock();
	wireGlobalControls();
	stage.start();
	startFpsMeter();

	// honor reduced-motion: freeze the animation but keep the imagery
	if ( window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ) {
		stage.setTimeScale( 0 );
	}

	// pick a strong opener
	await select( 'grain-gradient', { fade: false } );

	requestAnimationFrame( () => {
		boot.classList.add( 'gone' );
		els.body.classList.add( 'ready' );
		setTimeout( () => boot.remove(), 800 );
	} );
}

async function select( id: string, { fade = true }: { fade?: boolean } = {} ): Promise<void> {
	if ( id === activeId ) return;
	const def = shaders.find( ( s ) => s.id === id );
	if ( ! def ) return;

	if ( def.kind === 'particles' ) {
		// particle systems own GPU buffers, so rebuild fresh each time (the engine
		// disposes the previous one); don't cache disposed meshes.
		const countCtl = def.controls.find( ( c ) => c.rebuild );
		const count = countCtl ? ( countOverride[ def.id ] ?? countCtl.value ) : 0;
		const inst = def.build( { THREE, renderer: stage.renderer, globals: stage.uniforms, count } );
		stage.mountParticles( inst, { fade } );
		activeUniforms = inst.uniforms;
		activeCount = count;
	} else {
		let inst = bgCache.get( def.id );
		if ( ! inst ) { inst = def.create( stage.uniforms ); bgCache.set( def.id, inst ); }
		stage.setShader( inst.node, { fade } );
		activeUniforms = inst.uniforms;
		activeCount = 0;
	}
	activeId = id;

	applyTheme( def );
	updateHero( def );
	rebuildControls();
	els.copyNote.textContent = `Self-contained drop-in for “${ def.name }”.`;
	updateDockActive( id );
}

// (re)build the slider drawer for the active effect, wiring count → rebuild.
function rebuildControls(): void {
	const def = shaders.find( ( s ) => s.id === activeId );
	if ( ! def ) return;
	buildControls( els.controls, def, activeUniforms, {
		onRebuild: rebuildActive,
		overrides: { count: activeCount },
	} );
}

// A `rebuild` control changed (particle count): tear down and rebuild the system
// with new GPU buffers, then re-bind the drawer to the fresh uniforms.
function rebuildActive( key: string, value: number ): void {
	const def = shaders.find( ( s ) => s.id === activeId );
	if ( ! def || def.kind !== 'particles' ) return;
	if ( key === 'count' ) {
		countOverride[ def.id ] = value;
		const inst = def.build( { THREE, renderer: stage.renderer, globals: stage.uniforms, count: value } );
		stage.mountParticles( inst, { fade: false } );
		activeUniforms = inst.uniforms;
		activeCount = value;
		rebuildControls();
	}
}

function applyTheme( shader: AnyDef ): void {
	els.body.dataset.mode = shader.mode;
	document.documentElement.style.setProperty( '--accent', shader.accent );
}

function updateHero( shader: AnyDef ): void {
	const idx = String( shaders.indexOf( shader ) + 1 ).padStart( 2, '0' );
	els.kIndex.textContent = `${ idx } / ${ String( shaders.length ).padStart( 2, '0' ) }`;
	els.kTheme.textContent = shader.theme;
	els.kMode.textContent = shader.mode === 'light' ? 'TSL / LIGHT' : 'TSL / DARK';
	// emphasize the second word in italic display, if any
	const parts = shader.name.split( ' ' );
	els.headline.innerHTML = parts.length > 1
		? `${ parts[ 0 ] } <span class="em">${ parts.slice( 1 ).join( ' ' ) }</span>`
		: shader.name;
	els.blurb.textContent = shader.blurb;

	// re-trigger the staggered text reveal
	els.heroInner.classList.remove( 'in' );
	els.heroInner.classList.add( 'swap' );
	// force reflow then play
	void els.heroInner.offsetWidth;
	els.heroInner.classList.add( 'in' );
}

function buildDock(): void {
	els.dockRail.innerHTML = '';
	shaders.forEach( ( s, i ) => {
		const chip = document.createElement( 'button' );
		chip.className = 'chip';
		chip.dataset.id = s.id;
		chip.innerHTML = `
			<span class="chip-swatch" style="background:linear-gradient(135deg, ${ s.swatch.join( ', ' ) })"></span>
			<span class="chip-meta">
				<span class="chip-name">${ s.name }</span>
				<span class="chip-theme">${ s.theme }</span>
			</span>
			<span class="chip-idx">${ String( i + 1 ).padStart( 2, '0' ) }</span>`;
		chip.addEventListener( 'click', () => select( s.id ) );
		els.dockRail.appendChild( chip );
	} );
}

function updateDockActive( id: string ): void {
	els.dockRail.querySelectorAll<HTMLElement>( '.chip' ).forEach( ( c ) => {
		const on = c.dataset.id === id;
		c.classList.toggle( 'active', on );
		if ( on ) c.scrollIntoView( { behavior: 'smooth', inline: 'center', block: 'nearest' } );
	} );
}

function wireGlobalControls(): void {
	$( '#toggleUI' ).addEventListener( 'click', toggleUI );
	$( '#randomBtn' ).addEventListener( 'click', randomTheme );
	$( '#customizeBtn' ).addEventListener( 'click', openDrawer );
	$( '#useBtn' ).addEventListener( 'click', () => copySnippet() );
	$( '#copyBtn' ).addEventListener( 'click', () => copySnippet() );
	$( '#drawerClose' ).addEventListener( 'click', closeDrawer );

	window.addEventListener( 'keydown', ( e: KeyboardEvent ) => {
		if ( ( e.target as HTMLElement ).matches( 'input, textarea' ) ) return;
		const k = e.key.toLowerCase();
		if ( k === 'h' ) toggleUI();
		else if ( k === 'r' ) randomTheme();
		else if ( k === 'c' ) openDrawer();
		else if ( k === 'escape' ) closeDrawer();
		else if ( k === 'arrowright' ) step( 1 );
		else if ( k === 'arrowleft' ) step( -1 );
	} );
}

function step( dir: number ): void {
	const i = shaders.findIndex( ( s ) => s.id === activeId );
	const next = ( i + dir + shaders.length ) % shaders.length;
	void select( shaders[ next ].id );
}

function randomTheme(): void {
	let id = activeId;
	while ( id === activeId ) id = shaders[ Math.floor( Math.random() * shaders.length ) ].id;
	void select( id! );
}

function toggleUI(): void { els.body.classList.toggle( 'ui-hidden' ); }
function openDrawer(): void { els.drawer.classList.add( 'open' ); els.drawer.setAttribute( 'aria-hidden', 'false' ); }
function closeDrawer(): void { els.drawer.classList.remove( 'open' ); els.drawer.setAttribute( 'aria-hidden', 'true' ); }

async function copySnippet(): Promise<void> {
	const def = shaders.find( ( s ) => s.id === activeId );
	if ( ! def ) return;
	const code = snippetFor( def, activeUniforms, activeCount );
	try {
		await navigator.clipboard.writeText( code );
		toast( 'Snippet copied to clipboard' );
	} catch {
		toast( 'Copy blocked — see console' );
		console.log( code );
	}
}

let toastEl: HTMLElement | null = null;
let toastTimer = 0;
function toast( msg: string ): void {
	if ( ! toastEl ) {
		toastEl = document.createElement( 'div' );
		toastEl.className = 'toast';
		document.body.appendChild( toastEl );
	}
	toastEl.textContent = msg;
	toastEl.classList.add( 'show' );
	clearTimeout( toastTimer );
	toastTimer = window.setTimeout( () => toastEl!.classList.remove( 'show' ), 1900 );
}

function startFpsMeter(): void {
	const backend = stage.renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
	let frames = 0;
	let last = performance.now();
	stage.onFrame( () => {
		frames++;
		const now = performance.now();
		if ( now - last >= 500 ) {
			const fps = Math.round( ( frames * 1000 ) / ( now - last ) );
			frames = 0;
			last = now;
			els.badge.textContent = `${ backend } · ${ fps } fps`;
		}
	} );
}

function fail( err: unknown ): void {
	console.error( err );
	boot.classList.add( 'error' );
	( boot.querySelector( '.boot-text' ) as HTMLElement ).innerHTML =
		'This collection needs WebGPU or WebGL2.<br>Try the latest Chrome, Edge, or Firefox.';
}

void start();
