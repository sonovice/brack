# Browser Rack

A desktop-oriented modular synthesizer workstation built with SolidJS, TypeScript, Rust, WebAssembly, and one central AudioWorklet. Patches stay local and can be exchanged as readable `.rack.json` files.

## Requirements

- [Bun](https://bun.sh/) 1.3 or newer
- Current stable Rust with the `wasm32-unknown-unknown` target
- `wasm-pack`
- A current desktop browser with AudioWorklet support

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
bun install
```

## Run locally

The development server uses local HTTPS because Web MIDI requires a secure context outside localhost exemptions.

```sh
bun run build:wasm
bun run dev
```

Open the URL printed by Vite, accept the local development certificate, then select **Start audio**. The bundled starter Patch connects Screen Keyboard → VCO → Filter → VCA → Audio Output. Play it with the on-screen keys or `A S D F G H J K`; the upper row adds chromatic notes.

To make a Cable, select an output Module Port and then a highlighted input Module Port. Select a connected input without an output selected to remove its Cable. Drag Module headers to move them, drag an item from the palette into the Rack to add it, and drag empty Rack space to pan. Hold Ctrl/Command while scrolling to zoom.

## Verification

```sh
bun run check
bun run bench:dsp
```

`bun run check` typechecks the UI, runs Bun and Rust tests, compiles the WASM core, and creates the production bundle. The DSP benchmark builds the documented 16-voice reference Patch and enforces a p99 render time below 80% of a 128-sample quantum at 48 kHz on the machine running it.

For a visible, audible browser check:

```sh
bun run test:visible
```

This builds and serves the production app over local HTTPS, opens headed Chrome through Playwright, starts the real AudioWorklet, and holds a C-major triad. The browser stays open so you can play or edit the Patch. Press Enter in the terminal to release the notes and stop the test.

## Architecture

- SolidJS owns Patch editing, undo/redo, Canvas Cable rendering, Web MIDI, import/export, and transactional IndexedDB autosave.
- One AudioWorklet owns one Rust/WASM `Engine`. The main thread sends versioned Patch and parameter/MIDI commands through its `MessagePort`.
- Graph mutations apply at render-quantum boundaries. Continuous parameters are sample-smoothed; Gate, Trigger, Sync, and Clock retain their edges.
- Every Signal carries 1–16 full-rate Voice Channels. Mono inputs broadcast; missing higher channels read as 0 V.
- Instantaneous cycles are rejected. A Feedback Delay output breaks the scheduling dependency by exactly one sample.

See [PLAN.md](PLAN.md), [CONTEXT.md](CONTEXT.md), and [docs/adr](docs/adr) for the product and architecture decisions.

## Manual release checks

Automated checks cannot judge sound quality or certify a particular laptop. Before a release, run the production build on the documented reference laptop, complete the 30-minute live-patching session from `PLAN.md`, listen for clicks and aliasing, change MIDI Device Ports while playing, and record the browser AudioWorklet p99 measurement.
