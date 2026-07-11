# Implement the DSP engine in Rust and WebAssembly

The DSP engine, Module implementations, graph evaluation, and Signal buffers are written in Rust and compiled to WebAssembly for the AudioWorklet; TypeScript owns the browser UI and provides only a thin worklet bridge. This accepts a more complex build and debugging workflow in exchange for explicit memory reuse, freedom from JavaScript garbage-collection pauses in DSP code, SIMD opportunities, and headroom for polyphony and granular synthesis.
