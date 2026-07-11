import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { AudioEngine, type AudioMetrics, type MidiDevice } from "./audio/AudioEngine";
import { CableCanvas } from "./components/CableCanvas";
import { ModulePalette } from "./components/ModulePalette";
import { ModulePanel } from "./components/ModulePanel";
import { History } from "./core/history";
import { clearAutosave, loadAutosave, saveAutosave } from "./core/persistence";
import { cable, createDefaultPatch, createModule, parsePatch, serializePatch, validateCable, type Patch, type RackModule } from "./core/patch";
import type { ModuleType } from "./core/registry";

export default function App() {
  const initial = createDefaultPatch();
  const history = new History(initial);
  const audio = new AudioEngine();
  const [patch, setPatch] = createSignal(initial);
  const [selectedOutput, setSelectedOutput] = createSignal<{ module: string; port: string }>();
  const [audioRunning, setAudioRunning] = createSignal(false);
  const [muted, setMuted] = createSignal(false);
  const [metrics, setMetrics] = createSignal<AudioMetrics>({ peak: 0, cpuLoad: 0 });
  const emptyScope = { a: new Float32Array(128), b: new Float32Array(128) };
  const [scopes, setScopes] = createSignal<Record<string, typeof emptyScope>>({});
  const [midiDevices, setMidiDevices] = createSignal<MidiDevice[]>([]);
  const [diagnostics, setDiagnostics] = createSignal<string[]>([]);
  const [saved, setSaved] = createSignal(true);
  let autosaveTimer: number | undefined;
  let fileInput!: HTMLInputElement;
  let rackViewport!: HTMLDivElement;

  audio.onMetrics = setMetrics;
  audio.onScope = (a, b) => {
    const next: Record<string, typeof emptyScope> = {};
    patch().modules.filter(({ type }) => type === "scope").forEach((module, index) => {
      const start = index * 128;
      next[module.id] = { a: new Float32Array(a.slice(start, start + 128)), b: new Float32Array(b.slice(start, start + 128)) };
    });
    setScopes(next);
  };
  audio.onMidiDevices = setMidiDevices;
  audio.onError = (message) => setDiagnostics((current) => [message, ...current].slice(0, 4));
  const connectedInputs = createMemo(() => new Set(patch().cables.map(({ targetModule, targetPort }) => `${targetModule}:${targetPort}`)));
  const commit = (change: (current: Patch) => Patch, structural = true) => {
    const next = history.commit(change); setPatch(next); setSaved(false); if (structural && audioRunning()) audio.loadPatch(next);
  };

  createEffect(() => {
    const current = patch();
    clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(() => saveAutosave(current).then(() => setSaved(true)).catch((error) => setDiagnostics([`Autosave failed: ${String(error)}`])), 500);
  });

  onMount(async () => {
    const stored = await loadAutosave().catch(() => undefined);
    if (stored) { history.replace(stored); setPatch(stored); setSaved(true); }
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
  });
  onCleanup(() => { clearTimeout(autosaveTimer); window.removeEventListener("keydown", keydown); window.removeEventListener("keyup", keyup); void audio.close(); });

  async function startAudio() {
    try { await audio.start(patch()); setAudioRunning(true); setMuted(false); }
    catch (error) { setDiagnostics([`Audio could not start: ${error instanceof Error ? error.message : String(error)}`]); }
  }

  function addModule(type: ModuleType, clientX?: number, clientY?: number) {
    const rect = rackViewport.getBoundingClientRect(); const view = patch().view;
    const x = clientX == null ? (rect.width / 2 - view.x) / view.zoom : (clientX - rect.left - view.x) / view.zoom;
    const y = clientY == null ? (rect.height / 2 - view.y) / view.zoom : (clientY - rect.top - view.y) / view.zoom;
    commit((current) => ({ ...current, modules: [...current.modules, createModule(type, Math.max(0, x), Math.max(0, y))] }));
  }

  function port(module: RackModule, portName: string, direction: "input" | "output") {
    if (direction === "output") { setSelectedOutput((current) => current?.module === module.id && current.port === portName ? undefined : { module: module.id, port: portName }); return; }
    const source = selectedOutput();
    if (!source) {
      if (connectedInputs().has(`${module.id}:${portName}`)) commit((current) => ({ ...current, cables: current.cables.filter(({ targetModule, targetPort }) => targetModule !== module.id || targetPort !== portName) }));
      return;
    }
    const candidate = cable(source.module, source.port, module.id, portName); const error = validateCable(patch(), candidate);
    if (error) { setDiagnostics([error]); return; }
    commit((current) => ({ ...current, cables: [...current.cables, candidate] })); setSelectedOutput(undefined);
  }

  function parameter(module: RackModule, name: string, value: number) {
    if (!Number.isFinite(value)) return;
    commit((current) => ({ ...current, modules: current.modules.map((item) => item.id === module.id ? { ...item, parameters: { ...item.parameters, [name]: value } } : item) }), false);
    audio.setParameter(module.id, name, value);
  }

  function move(module: RackModule, x: number, y: number) { commit((current) => ({ ...current, modules: current.modules.map((item) => item.id === module.id ? { ...item, x, y } : item) }), false); }
  function remove(module: RackModule) { commit((current) => ({ ...current, modules: current.modules.filter(({ id }) => id !== module.id), cables: current.cables.filter(({ sourceModule, targetModule }) => sourceModule !== module.id && targetModule !== module.id) })); }
  function midi(module: RackModule, status: number, data1: number, data2: number) { audio.midi(module.id, status, data1, data2); }
  function midiDevice(module: RackModule, device: string) { commit((current) => ({ ...current, modules: current.modules.map((item) => item.id === module.id ? { ...item, settings: { ...item.settings, midiDevice: device || undefined } } : item) })); }
  function isValidInput(module: RackModule, portName: string) { const source = selectedOutput(); return !!source && !validateCable(patch(), cable(source.module, source.port, module.id, portName)); }
  function cableDragStart(module: RackModule, portName: string, event: PointerEvent) {
    if (event.button !== 0) return;
    const origin = { x: event.clientX, y: event.clientY }; let dragging = false;
    const move = (next: PointerEvent) => { if (!dragging && Math.hypot(next.clientX - origin.x, next.clientY - origin.y) > 4) { dragging = true; setSelectedOutput({ module: module.id, port: portName }); } };
    const end = (next: PointerEvent) => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); if (!dragging) return; next.preventDefault(); const target = document.elementFromPoint(next.clientX, next.clientY)?.closest<HTMLElement>("[data-port-key$=':input']"); const key = target?.dataset.portKey; if (!key) { setSelectedOutput(undefined); return; } const [targetModule, targetPort] = key.split(":"); const targetRackModule = patch().modules.find(({ id }) => id === targetModule); if (targetRackModule) port(targetRackModule, targetPort, "input"); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", end);
  }

  function keyboardModule() { return patch().modules.find(({ type }) => type === "screen-keyboard"); }
  const computerKeys: Record<string, number> = { a: 60, w: 61, s: 62, e: 63, d: 64, f: 65, t: 66, g: 67, y: 68, h: 69, u: 70, j: 71, k: 72, o: 73, l: 74, p: 75 };
  const held = new Set<string>();
  function keydown(event: KeyboardEvent) {
    if ((event.target as HTMLElement)?.matches("input, select, textarea") || event.metaKey || event.ctrlKey || event.repeat) return;
    if (event.key === "Escape") { setSelectedOutput(undefined); return; }
    const module = keyboardModule(); const note = computerKeys[event.key.toLowerCase()]; if (!module || note == null || held.has(event.key)) return;
    held.add(event.key); midi(module, 0x90, note + (module.parameters.octave ?? 0) * 12, module.parameters.velocity ?? 100);
  }
  function keyup(event: KeyboardEvent) { const module = keyboardModule(); const note = computerKeys[event.key.toLowerCase()]; if (!module || note == null) return; held.delete(event.key); midi(module, 0x80, note + (module.parameters.octave ?? 0) * 12, 0); }

  function undo() { const next = history.undo(); setPatch(next); if (audioRunning()) audio.loadPatch(next); }
  function redo() { const next = history.redo(); setPatch(next); if (audioRunning()) audio.loadPatch(next); }
  function zoom(delta: number, clientX?: number, clientY?: number) {
    const rect = rackViewport.getBoundingClientRect();
    const anchorX = (clientX ?? rect.left + rect.width / 2) - rect.left + rackViewport.scrollLeft;
    const anchorY = (clientY ?? rect.top + rect.height / 2) - rect.top + rackViewport.scrollTop;
    commit((current) => {
      const nextZoom = Math.min(1.6, Math.max(0.35, current.view.zoom + delta));
      const worldX = (anchorX - current.view.x) / current.view.zoom;
      const worldY = (anchorY - current.view.y) / current.view.zoom;
      return { ...current, view: { zoom: nextZoom, x: anchorX - worldX * nextZoom, y: anchorY - worldY * nextZoom } };
    }, false);
  }
  function panRack(event: PointerEvent) {
    if (event.button !== 1 && event.target !== event.currentTarget) return;
    const stage = event.currentTarget as HTMLElement; const viewport = stage.parentElement!; const origin = { x: event.clientX, y: event.clientY, viewX: patch().view.x, viewY: patch().view.y }; let moved = false;
    viewport.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => { moved = true; stage.style.transform = `translate(${origin.viewX + next.clientX - origin.x}px, ${origin.viewY + next.clientY - origin.y}px) scale(${patch().view.zoom})`; };
    const end = (next: PointerEvent) => { viewport.removeEventListener("pointermove", move); viewport.removeEventListener("pointerup", end); if (moved) commit((current) => ({ ...current, view: { ...current.view, x: origin.viewX + next.clientX - origin.x, y: origin.viewY + next.clientY - origin.y } }), false); };
    viewport.addEventListener("pointermove", move); viewport.addEventListener("pointerup", end);
  }

  async function importPatch(file: File) {
    try { const result = parsePatch(await file.text()); const next = history.commit(() => result.patch); setPatch(next); setDiagnostics(result.diagnostics); if (audioRunning()) audio.loadPatch(next); }
    catch (error) { setDiagnostics([error instanceof Error ? error.message : String(error)]); }
    fileInput.value = "";
  }
  function exportPatch() { const blob = new Blob([serializePatch(patch())], { type: "application/json" }); const anchor = document.createElement("a"); anchor.href = URL.createObjectURL(blob); anchor.download = `${patch().name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "patch"}.rack.json`; anchor.click(); setTimeout(() => URL.revokeObjectURL(anchor.href)); }
  async function newPatch() { if (!confirm("Create a new Patch? The current Patch is already autosaved.")) return; const next = history.commit(() => createDefaultPatch()); setPatch(next); setDiagnostics([]); await clearAutosave(); if (audioRunning()) audio.loadPatch(next); }

  return <main class="app-shell">
    <header class="topbar">
      <div class="brand"><span class="brand-mark" aria-hidden="true">R</span><div><strong>Browser Rack</strong><small>{saved() ? "Autosaved" : "Saving…"}</small></div></div>
      <label class="patch-name"><span>Patch</span><input value={patch().name} onChange={(event) => commit((current) => ({ ...current, name: event.currentTarget.value }), false)} /></label>
      <nav class="patch-actions" aria-label="Patch actions">
        <button onClick={newPatch}>Reset Patch</button><button onClick={undo} disabled={!history.canUndo}>Undo</button><button onClick={redo} disabled={!history.canRedo}>Redo</button>
        <button onClick={exportPatch}>Export Patch</button><button onClick={() => fileInput.click()}>Import Patch</button><input ref={fileInput} class="sr-only" type="file" accept=".json,.rack.json,application/json" onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void importPatch(file); }} />
      </nav>
      <div class="audio-actions">
        <div class="meter" classList={{ clipping: metrics().peak >= 0.98 }} aria-label={`Peak level ${Math.round(metrics().peak * 100)} percent`}><i style={{ width: `${Math.min(100, metrics().peak * 100)}%` }} /></div>
        <span class="metric" data-testid="cpu-load">CPU {Math.round(metrics().cpuLoad)}%</span><span class="metric">16 voices</span><Show when={metrics().peak >= 0.98}><span class="clipping-status">Clipping</span></Show>
        <Show when={!audioRunning()} fallback={<span class="audio-live"><i /> Audio live</span>}><button class="primary-button" onClick={startAudio}>Start audio</button></Show>
        <button class="emergency-button" classList={{ active: muted() }} onClick={() => { const next = !muted(); setMuted(next); audio.setMuted(next); }}>{muted() ? "Restore audio" : "Emergency mute"}</button>
      </div>
    </header>
    <div class="workspace">
      <ModulePalette onAdd={addModule} />
      <section class="rack-area" aria-label="Rack workspace">
        <div class="rack-toolbar"><span>{patch().modules.length} Modules · {patch().cables.length} Cables</span><div><button onClick={() => zoom(-0.1)} aria-label="Zoom out">−</button><output>{Math.round(patch().view.zoom * 100)}%</output><button onClick={() => zoom(0.1)} aria-label="Zoom in">+</button></div></div>
        <div ref={rackViewport} class="rack-viewport" onWheel={(event) => { if (event.ctrlKey || event.metaKey) { event.preventDefault(); zoom(event.deltaY > 0 ? -0.08 : 0.08, event.clientX, event.clientY); } }} onDragOver={(event) => { if (event.dataTransfer?.types.includes("application/x-rack-module")) event.preventDefault(); }} onDrop={(event) => { const type = event.dataTransfer?.getData("application/x-rack-module") as ModuleType; if (type) addModule(type, event.clientX, event.clientY); }}>
          <div class="rack-stage" style={{ transform: `translate(${patch().view.x}px, ${patch().view.y}px) scale(${patch().view.zoom})` }} onPointerDown={panRack} onClick={(event) => { if (event.target === event.currentTarget) setSelectedOutput(undefined); }}>
            <CableCanvas patch={patch()} selectedOutput={selectedOutput()} />
            <For each={patch().modules}>{(module) => <ModulePanel module={module} connectedInputs={connectedInputs()} selectedOutput={selectedOutput()} midiDevices={midiDevices()} scope={scopes()[module.id] ?? emptyScope} isValidInput={isValidInput} onPort={port} onMove={move} onParameter={parameter} onRemove={remove} onMidi={midi} onMidiDevice={midiDevice} onCableDragStart={cableDragStart} />}</For>
          </div>
        </div>
        <Show when={selectedOutput()}>{(selection) => <div class="connection-hint">Choose an input Module Port for <strong>{selection().port}</strong>. Press Esc to cancel.</div>}</Show>
      </section>
    </div>
    <Show when={diagnostics().length}><aside class="diagnostics" aria-live="polite"><button aria-label="Dismiss diagnostics" onClick={() => setDiagnostics([])}>×</button><For each={diagnostics()}>{(message) => <p>{message}</p>}</For></aside></Show>
  </main>;
}
