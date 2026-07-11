import { For, Show, createEffect, onMount } from "solid-js";
import type { MidiDevice } from "../audio/AudioEngine";
import type { RackModule } from "../core/patch";
import { moduleRegistry } from "../core/registry";

interface ModulePanelProps {
  module: RackModule;
  connectedInputs: Set<string>;
  selectedOutput?: { module: string; port: string };
  midiDevices: MidiDevice[];
  scope: { a: Float32Array; b: Float32Array };
  isValidInput: (module: RackModule, port: string) => boolean;
  onPort: (module: RackModule, port: string, direction: "input" | "output") => void;
  onMove: (module: RackModule, x: number, y: number) => void;
  onParameter: (module: RackModule, parameter: string, value: number) => void;
  onRemove: (module: RackModule) => void;
  onMidi: (module: RackModule, status: number, data1: number, data2: number) => void;
  onMidiDevice: (module: RackModule, device: string) => void;
  onCableDragStart: (module: RackModule, port: string, event: PointerEvent) => void;
}

export function ModulePanel(props: ModulePanelProps) {
  const definition = () => moduleRegistry[props.module.type];

  const drag = (event: PointerEvent) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    const panel = (event.currentTarget as HTMLElement).parentElement!;
    const origin = { x: event.clientX, y: event.clientY, left: props.module.x, top: props.module.y };
    panel.setPointerCapture(event.pointerId);
    panel.classList.add("is-dragging");
    const move = (next: PointerEvent) => { panel.style.left = `${Math.max(0, origin.left + (next.clientX - origin.x) / currentScale(panel))}px`; panel.style.top = `${Math.max(0, origin.top + (next.clientY - origin.y) / currentScale(panel))}px`; };
    const end = (next: PointerEvent) => { panel.removeEventListener("pointermove", move); panel.removeEventListener("pointerup", end); panel.classList.remove("is-dragging"); props.onMove(props.module, Math.max(0, origin.left + (next.clientX - origin.x) / currentScale(panel)), Math.max(0, origin.top + (next.clientY - origin.y) / currentScale(panel))); };
    panel.addEventListener("pointermove", move); panel.addEventListener("pointerup", end);
  };

  return <article class={`rack-module module-${props.module.type}`} style={{ left: `${props.module.x}px`, top: `${props.module.y}px`, "--module-color": definition().color }} data-module-id={props.module.id}>
    <header class="module-header" tabIndex={0} aria-label={`Move ${definition().title}; use arrow keys`} onPointerDown={drag} onKeyDown={(event) => { const step = event.shiftKey ? 50 : 10; const movement: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }; const delta = movement[event.key]; if (delta) { event.preventDefault(); props.onMove(props.module, Math.max(0, props.module.x + delta[0]), Math.max(0, props.module.y + delta[1])); } }}>
      <div><h2>{definition().title}</h2><span>{props.module.missingType ? `Missing: ${props.module.missingType}` : definition().category}</span></div>
      <button class="icon-button" onClick={() => props.onRemove(props.module)} aria-label={`Remove ${definition().title}`}>×</button>
    </header>
    <div class="module-body">
      <Show when={props.module.type === "missing"}><p class="missing-copy">This Module is unavailable. Its position, type, and parameter data will remain in the Patch.</p></Show>
      <div class="ports inputs">
        <For each={definition().inputs}>{(port) => <button class="module-port input-port" classList={{ connected: props.connectedInputs.has(`${props.module.id}:${port}`), valid: props.isValidInput(props.module, port) }} data-port-key={`${props.module.id}:${port}:input`} onDragOver={(event) => { if (props.isValidInput(props.module, port)) event.preventDefault(); }} onDrop={(event) => { event.preventDefault(); props.onPort(props.module, port, "input"); }} onClick={() => props.onPort(props.module, port, "input")} aria-label={`${definition().title} ${port} input`}><span class="port-jack" /><span>{port}</span></button>}</For>
      </div>
      <div class="module-controls">
        <For each={Object.entries(definition().parameters)}>{([name, parameter]) => <label class="parameter-control">
          <span>{parameter.label}</span>
          <Show when={parameter.choices} fallback={<div class="range-field"><input type="range" min={parameter.min} max={parameter.max} step={parameter.step} value={props.module.parameters[name] ?? parameter.default} onInput={(event) => props.onParameter(props.module, name, event.currentTarget.valueAsNumber)} onDblClick={() => props.onParameter(props.module, name, parameter.default)} /><input class="numeric-input" type="number" min={parameter.min} max={parameter.max} step={parameter.step} value={format(props.module.parameters[name] ?? parameter.default)} onChange={(event) => props.onParameter(props.module, name, event.currentTarget.valueAsNumber)} aria-label={`${definition().title} ${parameter.label} precise value`} /><small>{parameter.unit}</small></div>}>
            <select value={props.module.parameters[name] ?? parameter.default} onChange={(event) => props.onParameter(props.module, name, Number(event.currentTarget.value))}><For each={parameter.choices}>{(choice, index) => <option value={index()}>{choice}</option>}</For></select>
          </Show>
        </label>}</For>
      </div>
      <Show when={props.module.type === "midi-input"}><label class="parameter-control"><span>MIDI Device Port</span><select value={props.module.settings?.midiDevice ?? ""} onChange={(event) => props.onMidiDevice(props.module, event.currentTarget.value)}><option value="">First available device</option><For each={props.midiDevices}>{(device) => <option value={device.id}>{device.name}</option>}</For></select></label></Show>
      <Show when={props.module.type === "screen-keyboard"}><MiniKeyboard module={props.module} onMidi={props.onMidi} /></Show>
      <Show when={props.module.type === "scope"}><ScopeDisplay values={props.scope} /></Show>
      <div class="ports outputs">
        <For each={definition().outputs}>{(port) => <button class="module-port output-port" classList={{ selected: props.selectedOutput?.module === props.module.id && props.selectedOutput.port === port }} data-port-key={`${props.module.id}:${port}:output`} onPointerDown={(event) => props.onCableDragStart(props.module, port, event)} onClick={() => props.onPort(props.module, port, "output")} aria-label={`${definition().title} ${port} output`}><span>{port}</span><span class="port-jack" /></button>}</For>
      </div>
    </div>
  </article>;
}

function MiniKeyboard(props: Pick<ModulePanelProps, "module" | "onMidi">) {
  const notes = [60, 62, 64, 65, 67, 69, 71, 72];
  const down = (note: number) => props.onMidi(props.module, 0x90, note + (props.module.parameters.octave ?? 0) * 12, props.module.parameters.velocity ?? 100);
  const up = (note: number) => props.onMidi(props.module, 0x80, note + (props.module.parameters.octave ?? 0) * 12, 0);
  return <div class="mini-keyboard" aria-label="Screen Keyboard"><For each={notes}>{(note, index) => <button onPointerDown={() => down(note)} onPointerUp={() => up(note)} onPointerCancel={() => up(note)} onPointerLeave={(event) => { if (event.buttons) up(note); }} onKeyDown={(event) => { if ((event.key === "Enter" || event.key === " ") && !event.repeat) { event.preventDefault(); down(note); } }} onKeyUp={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); up(note); } }} aria-label={`Play note ${note}`}><span>{["A", "S", "D", "F", "G", "H", "J", "K"][index()]}</span></button>}</For></div>;
}

function ScopeDisplay(props: { values: { a: Float32Array; b: Float32Array } }) {
  let canvas!: HTMLCanvasElement;
  const draw = () => { const context = canvas?.getContext("2d"); if (!context) return; const { width, height } = canvas; context.clearRect(0, 0, width, height); context.strokeStyle = "oklch(0.86 0.01 150)"; context.lineWidth = 1; for (let x = 0; x <= width; x += width / 4) { context.beginPath(); context.moveTo(x, 0); context.lineTo(x, height); context.stroke(); } context.beginPath(); context.moveTo(0, height / 2); context.lineTo(width, height / 2); context.stroke(); trace(context, props.values.a, width, height, "oklch(0.50 0.14 150)"); trace(context, props.values.b, width, height, "oklch(0.58 0.15 55)"); };
  onMount(draw); createEffect(draw);
  return <canvas ref={canvas} class="scope-display" width="220" height="96" aria-label="Scope visualization" />;
}

function trace(context: CanvasRenderingContext2D, values: Float32Array, width: number, height: number, color: string) { context.beginPath(); values.forEach((value, index) => { const x = index / Math.max(1, values.length - 1) * width; const y = height / 2 - Math.max(-10, Math.min(10, value)) / 10 * height * 0.45; if (index === 0) context.moveTo(x, y); else context.lineTo(x, y); }); context.strokeStyle = color; context.lineWidth = 2; context.stroke(); }

const currentScale = (element: HTMLElement) => element.closest<HTMLElement>(".rack-stage")?.getBoundingClientRect().width! / 3200 || 1;
const format = (value: number) => Number(value.toFixed(Math.abs(value) < 1 ? 3 : 1));
