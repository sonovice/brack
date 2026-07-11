# Run the entire DSP graph in one AudioWorklet

One AudioWorklet owns and evaluates the complete live Module graph, while the main thread renders the Rack and sends graph or parameter changes to it. Centralizing DSP makes buffer reuse, scheduling, and performance limits explicit and keeps audio processing isolated from rendering, dragging, and cable animation; using one browser audio node per Module was rejected because large dynamic Patches would be harder to control predictably.
