// three.js ships no .d.ts for its WebGPU / TSL subpath builds, and the TSL node
// API is intentionally dynamic (chainable proxy nodes). We ambient-declare these
// modules as untyped so our own code stays strongly typed without fighting the
// shader DSL. `TSLNode` below is the loose type we use for shader expressions.
declare module 'three/webgpu';
declare module 'three/tsl';
