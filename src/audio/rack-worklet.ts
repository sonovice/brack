import "./worklet-polyfills";
import { initSync, WasmEngine, type InitOutput } from "../../dsp/pkg/rack_dsp.js";
import type { WorkletCommand } from "./messages";

declare const sampleRate: number;
declare function registerProcessor(name: string, processorCtor: typeof AudioWorkletProcessor): void;
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

class RackProcessor extends AudioWorkletProcessor {
  private engine?: WasmEngine;
  private wasm?: InitOutput;
  private left?: Float32Array;
  private right?: Float32Array;
  private scopeA?: Float32Array;
  private scopeB?: Float32Array;
  private quanta = 0;
  private fadeSamples = 0;

  constructor(options?: { processorOptions?: { wasmModule?: WebAssembly.Module } }) {
    super();
    try {
      const module = options?.processorOptions?.wasmModule;
      if (!module) throw new Error("The precompiled WASM module was not supplied to the AudioWorklet.");
      this.wasm = initSync({ module });
      this.engine = new WasmEngine(sampleRate);
      this.refreshViews();
      this.port.postMessage({ type: "ready" });
    } catch (error) {
      this.port.postMessage({ type: "error", message: error instanceof Error ? error.message : String(error) });
    }
    this.port.onmessage = ({ data }: MessageEvent<WorkletCommand>) => {
      try {
        if (data.type === "patch") { this.engine?.load_patch(data.patch); this.refreshViews(); this.fadeSamples = 128; }
        if (data.type === "parameter") this.engine?.set_parameter(data.module, data.parameter, data.value);
        if (data.type === "midi") this.engine?.midi(data.module, data.status, data.data1, data.data2);
        if (data.type === "mute") this.engine?.set_muted(data.muted);
      } catch (error) {
        this.port.postMessage({ type: "error", message: error instanceof Error ? error.message : String(error) });
      }
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const output = outputs[0];
    if (!output?.[0] || !this.engine) return true;
    if (this.left?.buffer !== this.wasm?.memory.buffer) this.refreshViews();
    const left = output[0];
    const right = output[1] ?? output[0];
    this.engine.render_quantum();
    left.set(this.left!);
    right.set(this.right!);
    if (this.fadeSamples > 0) {
      const start = 128 - this.fadeSamples;
      for (let sample = 0; sample < left.length; sample++) {
        const gain = Math.min(1, (start + sample) / 128);
        left[sample] *= gain;
        right[sample] *= gain;
      }
      this.fadeSamples = Math.max(0, this.fadeSamples - left.length);
    }
    if (++this.quanta % 12 === 0) {
      this.port.postMessage({ type: "meter", peak: this.engine.peak(), cpuLoad: this.engine.cpu_load() });
      this.port.postMessage({ type: "scope", a: this.scopeA, b: this.scopeB });
    }
    return true;
  }

  private refreshViews() {
    if (!this.engine || !this.wasm) return;
    this.left = new Float32Array(this.wasm.memory.buffer, this.engine.left_ptr(), 128);
    this.right = new Float32Array(this.wasm.memory.buffer, this.engine.right_ptr(), 128);
    const scopeLength = Math.max(1, this.engine.scope_count()) * 128;
    this.scopeA = new Float32Array(this.wasm.memory.buffer, this.engine.scope_a_ptr(), scopeLength);
    this.scopeB = new Float32Array(this.wasm.memory.buffer, this.engine.scope_b_ptr(), scopeLength);
  }
}

registerProcessor("rack-processor", RackProcessor);
