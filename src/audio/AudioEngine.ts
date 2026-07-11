import type { Patch } from "../core/patch";
import { toDspPatch } from "../core/patch";
import type { WorkletCommand, WorkletEvent } from "./messages";
import rackWorkletUrl from "./rack-worklet.ts?worker&url";
import wasmUrl from "../../dsp/pkg/rack_dsp_bg.wasm?url";

export interface AudioMetrics { peak: number; cpuLoad: number }
export interface MidiDevice { id: string; name: string }

export class AudioEngine {
  private context?: AudioContext;
  private node?: AudioWorkletNode;
  private currentPatch?: Patch;
  private midiAccess?: MIDIAccess;
  onMetrics?: (metrics: AudioMetrics) => void;
  onScope?: (a: Float32Array, b: Float32Array) => void;
  onMidiDevices?: (devices: MidiDevice[]) => void;
  onError?: (message: string) => void;

  get running(): boolean { return this.context?.state === "running"; }

  async start(patch: Patch): Promise<void> {
    this.currentPatch = patch;
    if (!this.context) {
      let readyResolve!: () => void;
      const ready = new Promise<void>((resolve) => { readyResolve = resolve; });
      this.context = new AudioContext({ sampleRate: 48_000, latencyHint: "interactive" });
      await this.context.audioWorklet.addModule(rackWorkletUrl);
      const wasmModule = await WebAssembly.compileStreaming(fetch(wasmUrl));
      this.node = new AudioWorkletNode(this.context, "rack-processor", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { wasmModule } });
      this.node.port.onmessage = ({ data }: MessageEvent<WorkletEvent>) => {
        if (data.type === "ready") readyResolve();
        if (data.type === "meter") this.onMetrics?.({ peak: data.peak, cpuLoad: data.cpuLoad });
        if (data.type === "scope") this.onScope?.(data.a, data.b);
        if (data.type === "error") this.onError?.(data.message);
      };
      this.node.connect(this.context.destination);
      await this.context.resume();
      await Promise.race([
        ready,
        new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("The AudioWorklet did not finish WASM initialization.")), 5_000)),
      ]);
      void this.connectMidi();
    }
    await this.context.resume();
    this.loadPatch(patch);
  }

  loadPatch(patch: Patch): void { this.currentPatch = patch; this.send({ type: "patch", patch: toDspPatch(patch) }); }
  setParameter(module: string, parameter: string, value: number): void { this.send({ type: "parameter", module, parameter, value }); }
  setMuted(muted: boolean): void { this.send({ type: "mute", muted }); }
  midi(module: string, status: number, data1: number, data2: number): void { this.send({ type: "midi", module, status, data1, data2 }); }

  async close(): Promise<void> {
    this.node?.disconnect();
    await this.context?.close();
    this.node = undefined;
    this.context = undefined;
  }

  private send(command: WorkletCommand): void { this.node?.port.postMessage(command); }

  private async connectMidi(): Promise<void> {
    if (!("requestMIDIAccess" in navigator)) return;
    try {
      const access = await navigator.requestMIDIAccess();
      this.midiAccess = access;
      const attach = () => {
        const inputs = [...access.inputs.values()];
        this.onMidiDevices?.(inputs.map((input) => ({ id: input.id, name: input.name || "Unnamed MIDI input" })));
        const fallbackId = inputs[0]?.id;
        for (const input of inputs) input.onmidimessage = (event) => {
          const bytes = event.data;
          if (!bytes || bytes.length < 1 || !this.currentPatch) return;
          for (const module of this.currentPatch.modules.filter(({ type }) => type === "midi-input")) {
            const channel = module.parameters.channel ?? 0;
            const eventChannel = (bytes[0] & 0x0f) + 1;
            const device = module.settings?.midiDevice || fallbackId;
            const realtime = bytes[0] >= 0xf8;
            if (device === input.id && (realtime || channel === 0 || channel === eventChannel)) this.midi(module.id, bytes[0], bytes[1] ?? 0, bytes[2] ?? 0);
          }
        };
      };
      attach();
      access.onstatechange = attach;
    } catch (error) {
      this.onError?.(`Web MIDI is unavailable. The Screen Keyboard remains active. ${error instanceof Error ? error.message : ""}`);
    }
  }
}
