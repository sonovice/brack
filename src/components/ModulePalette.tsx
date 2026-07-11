import { For, createMemo, createSignal } from "solid-js";
import { moduleRegistry, type ModuleType } from "../core/registry";

interface ModulePaletteProps { onAdd: (type: ModuleType) => void }

export function ModulePalette(props: ModulePaletteProps) {
  const [query, setQuery] = createSignal("");
  const modules = createMemo(() => Object.values(moduleRegistry).filter(({ type, title, description }) => type !== "missing" && `${title} ${description}`.toLowerCase().includes(query().toLowerCase())));
  return <aside class="module-palette" aria-label="Module palette">
    <div class="palette-heading"><h2>Modules</h2><span>{modules().length}</span></div>
    <label class="search-field"><span>Find a Module</span><input type="search" value={query()} onInput={(event) => setQuery(event.currentTarget.value)} placeholder="Search Modules" /></label>
    <div class="palette-list"><For each={modules()}>{(module) => <button class="palette-item" aria-label={`Add ${module.title} Module`} draggable onDragStart={(event) => event.dataTransfer?.setData("application/x-rack-module", module.type)} onClick={() => props.onAdd(module.type)} style={{ "--module-color": module.color }}><span class="palette-swatch" /><span><strong>{module.title}</strong><small>{module.category}</small></span><b aria-hidden="true">+</b></button>}</For></div>
  </aside>;
}
