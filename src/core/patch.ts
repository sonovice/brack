import { defaultParameters, knownModuleTypes, moduleRegistry, type ModuleType } from "./registry";

export const PATCH_SCHEMA_VERSION = 1;

export interface RackModule {
  id: string;
  type: ModuleType;
  version: number;
  x: number;
  y: number;
  parameters: Record<string, number>;
  settings?: { midiDevice?: string };
  missingType?: string;
}

export interface Cable {
  id: string;
  sourceModule: string;
  sourcePort: string;
  targetModule: string;
  targetPort: string;
  color?: string;
}

export interface Patch {
  schemaVersion: number;
  name: string;
  modules: RackModule[];
  cables: Cable[];
  view: { x: number; y: number; zoom: number };
  metadata: { createdAt: string; updatedAt: string; author?: string };
}

export interface PatchResult { patch: Patch; diagnostics: string[] }

const module = (id: string, type: ModuleType, x: number, y: number): RackModule => ({ id, type, version: 1, x, y, parameters: defaultParameters(type), settings: type === "midi-input" ? {} : undefined });

export function createDefaultPatch(): Patch {
  const timestamp = new Date(0).toISOString();
  return {
    schemaVersion: PATCH_SCHEMA_VERSION,
    name: "New Patch",
    modules: [
      module("keyboard", "screen-keyboard", 80, 100),
      module("oscillator", "vco", 390, 70),
      module("envelope", "adsr", 80, 570),
      module("filter", "multimode-filter", 700, 70),
      module("amplifier", "vca", 1010, 70),
      module("output", "audio-output", 1300, 70),
    ],
    cables: [
      cable("keyboard", "pitch", "oscillator", "pitch"),
      cable("keyboard", "gate", "envelope", "gate"),
      cable("keyboard", "trigger", "envelope", "trigger"),
      cable("oscillator", "out", "filter", "in"),
      cable("filter", "lowpass", "amplifier", "in"),
      cable("envelope", "out", "amplifier", "cv"),
      cable("amplifier", "out", "output", "left"),
    ],
    view: { x: 20, y: 20, zoom: 0.85 },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  };
}

export function createModule(type: ModuleType, x: number, y: number): RackModule {
  return module(`${type}-${crypto.randomUUID().slice(0, 8)}`, type, x, y);
}

export function cable(sourceModule: string, sourcePort: string, targetModule: string, targetPort: string): Cable {
  return { id: `${sourceModule}:${sourcePort}>${targetModule}:${targetPort}`, sourceModule, sourcePort, targetModule, targetPort };
}

export function serializePatch(patch: Patch): string {
  const modules = patch.modules.map((module) => module.type === "missing" && module.missingType ? { ...module, type: module.missingType, missingType: undefined } : module);
  return `${JSON.stringify({ ...patch, modules, metadata: { ...patch.metadata, updatedAt: new Date(0).toISOString() } }, null, 2)}\n`;
}

export function parsePatch(source: string): PatchResult {
  let raw: unknown;
  try { raw = JSON.parse(source); } catch (error) { throw new Error(`The Patch file is not valid JSON: ${error instanceof Error ? error.message : "unknown parse error"}`); }
  if (!raw || typeof raw !== "object") throw new Error("The Patch file must contain an object.");
  const object = raw as Record<string, unknown>;
  const version = object.schemaVersion ?? 0;
  if (typeof version !== "number" || version > PATCH_SCHEMA_VERSION) throw new Error(`Patch schema version ${String(version)} is newer than the supported version ${PATCH_SCHEMA_VERSION}.`);
  if (!Array.isArray(object.modules) || !Array.isArray(object.cables)) throw new Error("The Patch must contain modules and cables arrays.");
  const diagnostics: string[] = [];
  const modules = object.modules.map((value, index): RackModule => {
    if (!value || typeof value !== "object") throw new Error(`Module ${index + 1} is not an object.`);
    const item = value as Record<string, unknown>;
    if (typeof item.id !== "string" || typeof item.type !== "string") throw new Error(`Module ${index + 1} needs string id and type fields.`);
    const originalType = item.type === "missing" && typeof item.missingType === "string" ? item.missingType : item.type;
    const type = knownModuleTypes.has(originalType) ? originalType as ModuleType : "missing";
    if (type === "missing" && originalType !== "missing") diagnostics.push(`Unknown Module type “${originalType}” was preserved as a placeholder.`);
    const parameters = (item.parameters ?? item.params ?? {}) as Record<string, unknown>;
    const settings = item.settings && typeof item.settings === "object" ? item.settings as Record<string, unknown> : {};
    return { id: item.id, type, missingType: type === "missing" ? originalType : undefined, version: typeof item.version === "number" ? item.version : 1, x: number(item.x, 0), y: number(item.y, 0), parameters: { ...defaultParameters(type), ...Object.fromEntries(Object.entries(parameters).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]))) }, settings: type === "midi-input" ? { midiDevice: string(settings.midiDevice) || undefined } : undefined };
  });
  const moduleIds = new Set(modules.map(({ id }) => id));
  const cables = object.cables.flatMap((value, index): Cable[] => {
    if (!value || typeof value !== "object") { diagnostics.push(`Cable ${index + 1} was ignored because it is malformed.`); return []; }
    const item = value as Record<string, unknown>;
    const sourceModule = string(item.sourceModule ?? item.source_module); const sourcePort = string(item.sourcePort ?? item.source_port); const targetModule = string(item.targetModule ?? item.target_module); const targetPort = string(item.targetPort ?? item.target_port);
    if (!sourceModule || !sourcePort || !targetModule || !targetPort || !moduleIds.has(sourceModule) || !moduleIds.has(targetModule)) { diagnostics.push(`Cable ${index + 1} was ignored because one of its Modules or Module Ports is missing.`); return []; }
    return [{ id: string(item.id) || `${sourceModule}:${sourcePort}>${targetModule}:${targetPort}`, sourceModule, sourcePort, targetModule, targetPort, color: string(item.color) || undefined }];
  });
  const now = new Date(0).toISOString();
  return { diagnostics, patch: { schemaVersion: PATCH_SCHEMA_VERSION, name: typeof object.name === "string" ? object.name : "Imported Patch", modules, cables, view: normalizeView(object.view), metadata: normalizeMetadata(object.metadata, now) } };
}

export function validateCable(patch: Patch, candidate: Cable): string | undefined {
  const source = patch.modules.find((item) => item.id === candidate.sourceModule); const target = patch.modules.find((item) => item.id === candidate.targetModule);
  if (!source || !target) return "One of the Modules no longer exists.";
  if (!moduleRegistry[source.type].outputs.includes(candidate.sourcePort)) return `“${candidate.sourcePort}” is not an output Module Port.`;
  if (!moduleRegistry[target.type].inputs.includes(candidate.targetPort)) return `“${candidate.targetPort}” is not an input Module Port.`;
  if (patch.cables.some((item) => item.targetModule === candidate.targetModule && item.targetPort === candidate.targetPort)) return "That input Module Port is already connected.";
  const adjacency = new Map<string, string[]>();
  for (const module of patch.modules) adjacency.set(module.id, []);
  for (const item of [...patch.cables, candidate]) {
    const delayed = patch.modules.find((module) => module.id === item.sourceModule)?.type === "feedback-delay";
    if (!delayed) adjacency.get(item.sourceModule)?.push(item.targetModule);
  }
  const visiting = new Set<string>(); const visited = new Set<string>();
  const hasCycle = (id: string): boolean => { if (visiting.has(id)) return true; if (visited.has(id)) return false; visiting.add(id); for (const next of adjacency.get(id) ?? []) if (hasCycle(next)) return true; visiting.delete(id); visited.add(id); return false; };
  if (patch.modules.some((module) => hasCycle(module.id))) return "That Cable would create an instantaneous cycle. Insert a Feedback Delay.";
  return undefined;
}

export function toDspPatch(patch: Patch): string { return JSON.stringify({ modules: patch.modules.filter((module) => module.type !== "missing").map((module) => ({ id: module.id, type: module.type, version: module.version, parameters: module.parameters })), cables: patch.cables.filter((item) => patch.modules.find((module) => module.id === item.sourceModule)?.type !== "missing" && patch.modules.find((module) => module.id === item.targetModule)?.type !== "missing") }); }

const number = (value: unknown, fallback: number): number => typeof value === "number" && Number.isFinite(value) ? value : fallback;
const string = (value: unknown): string => typeof value === "string" ? value : "";
const normalizeView = (value: unknown): Patch["view"] => { const view = value && typeof value === "object" ? value as Record<string, unknown> : {}; return { x: number(view.x, 20), y: number(view.y, 20), zoom: number(view.zoom, 1) }; };
const normalizeMetadata = (value: unknown, now: string): Patch["metadata"] => { const metadata = value && typeof value === "object" ? value as Record<string, unknown> : {}; return { createdAt: string(metadata.createdAt) || now, updatedAt: string(metadata.updatedAt) || now, author: string(metadata.author) || undefined }; };
