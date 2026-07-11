import { For, Show } from "solid-js";
import type { RackModule } from "../core/patch";
import { moduleRegistry } from "../core/registry";

interface ModulePanelProps {
  module: RackModule;
  connectedInputs: Set<string>;
  selectedOutput?: { module: string; port: string };
  onPort: (module: RackModule, port: string, direction: "input" | "output") => void;
  onMove: (module: RackModule, x: number, y: number) => void;
  onParameter: (module: RackModule, parameter: string, value: number) => void;
  onRemove: (module: RackModule) => void;
  onMidi: (module: RackModule, status: number, data1: number, data2: number) => void;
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
    <header class="module-header" onPointerDown={drag}>
      <div><h2>{definition().title}</h2><span>{props.module.missingType ? `Missing: ${props.module.missingType}` : definition().category}</span></div>
      <button class="icon-button" onClick={() => props.onRemove(props.module)} aria-label={`Remove ${definition().title}`}>×</button>
    </header>
    <div class="module-body">
      <Show when={props.module.type === "missing"}><p class="missing-copy">This Module is unavailable. Its position, type, and parameter data will remain in the Patch.</p></Show>
      <div class="ports inputs">
        <For each={definition().inputs}>{(port) => <button class="module-port input-port" classList={{ connected: props.connectedInputs.has(`${props.module.id}:${port}`), valid: !!props.selectedOutput }} data-port-key={`${props.module.id}:${port}:input`} onClick={() => props.onPort(props.module, port, "input")} aria-label={`${definition().title} ${port} input`}><span class="port-jack" /><span>{port}</span></button>}</For>
      </div>
      <div class="module-controls">
        <For each={Object.entries(definition().parameters)}>{([name, parameter]) => <label class="parameter-control">
          <span>{parameter.label}</span>
          <Show when={parameter.choices} fallback={<div class="range-field"><input type="range" min={parameter.min} max={parameter.max} step={parameter.step} value={props.module.parameters[name] ?? parameter.default} onInput={(event) => props.onParameter(props.module, name, event.currentTarget.valueAsNumber)} onDblClick={() => props.onParameter(props.module, name, parameter.default)} /><input class="numeric-input" type="number" min={parameter.min} max={parameter.max} step={parameter.step} value={format(props.module.parameters[name] ?? parameter.default)} onChange={(event) => props.onParameter(props.module, name, event.currentTarget.valueAsNumber)} aria-label={`${definition().title} ${parameter.label} precise value`} /><small>{parameter.unit}</small></div>}>
            <select value={props.module.parameters[name] ?? parameter.default} onChange={(event) => props.onParameter(props.module, name, Number(event.currentTarget.value))}><For each={parameter.choices}>{(choice, index) => <option value={index()}>{choice}</option>}</For></select>
          </Show>
        </label>}</For>
      </div>
      <Show when={props.module.type === "screen-keyboard"}><MiniKeyboard module={props.module} onMidi={props.onMidi} /></Show>
      <div class="ports outputs">
        <For each={definition().outputs}>{(port) => <button class="module-port output-port" classList={{ selected: props.selectedOutput?.module === props.module.id && props.selectedOutput.port === port }} data-port-key={`${props.module.id}:${port}:output`} onClick={() => props.onPort(props.module, port, "output")} aria-label={`${definition().title} ${port} output`}><span>{port}</span><span class="port-jack" /></button>}</For>
      </div>
    </div>
  </article>;
}

function MiniKeyboard(props: Pick<ModulePanelProps, "module" | "onMidi">) {
  const notes = [60, 62, 64, 65, 67, 69, 71, 72];
  const down = (note: number) => props.onMidi(props.module, 0x90, note + (props.module.parameters.octave ?? 0) * 12, props.module.parameters.velocity ?? 100);
  const up = (note: number) => props.onMidi(props.module, 0x80, note + (props.module.parameters.octave ?? 0) * 12, 0);
  return <div class="mini-keyboard" aria-label="Screen Keyboard"><For each={notes}>{(note, index) => <button onPointerDown={() => down(note)} onPointerUp={() => up(note)} onPointerCancel={() => up(note)} onPointerLeave={(event) => { if (event.buttons) up(note); }} aria-label={`Play note ${note}`}><span>{["A", "S", "D", "F", "G", "H", "J", "K"][index()]}</span></button>}</For></div>;
}

const currentScale = (element: HTMLElement) => element.closest<HTMLElement>(".rack-stage")?.getBoundingClientRect().width! / 3200 || 1;
const format = (value: number) => Number(value.toFixed(Math.abs(value) < 1 ? 3 : 1));

