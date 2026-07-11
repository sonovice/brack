export type ModuleType =
  | "midi-input" | "screen-keyboard" | "vco" | "noise" | "adsr" | "lfo"
  | "arpeggiator" | "vca" | "multimode-filter" | "mixer" | "parametric-eq"
  | "waveshaper" | "attenuverter" | "voice-split" | "voice-merge"
  | "feedback-delay" | "scope" | "audio-output" | "missing";

export interface ParameterDefinition {
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit?: string;
  choices?: string[];
}

export interface ModuleDefinition {
  type: ModuleType;
  title: string;
  category: "Input / Output" | "Sources" | "Control" | "Processing" | "Utilities";
  color: string;
  inputs: string[];
  outputs: string[];
  parameters: Record<string, ParameterDefinition>;
  description: string;
}

const p = (label: string, min: number, max: number, step: number, value: number, unit?: string, choices?: string[]): ParameterDefinition => ({ label, min, max, step, default: value, unit, choices });

export const moduleRegistry: Record<ModuleType, ModuleDefinition> = {
  "midi-input": { type: "midi-input", title: "MIDI Input", category: "Input / Output", color: "#d67d4a", inputs: [], outputs: ["pitch", "velocity", "gate", "trigger", "pitch-bend", "mod-wheel", "pressure", "clock", "start", "stop"], parameters: { channel: p("Channel", 0, 16, 1, 0, undefined, ["Omni", ...Array.from({ length: 16 }, (_, i) => `${i + 1}`)]) }, description: "Turns one MIDI Device Port into polyphonic Patch Signals." },
  "screen-keyboard": { type: "screen-keyboard", title: "Screen Keyboard", category: "Input / Output", color: "#dc9951", inputs: [], outputs: ["pitch", "velocity", "gate", "trigger"], parameters: { octave: p("Octave", -2, 3, 1, 0), velocity: p("Velocity", 1, 127, 1, 100) }, description: "Playable computer and pointer keyboard." },
  vco: { type: "vco", title: "VCO", category: "Sources", color: "#c75c55", inputs: ["pitch", "fm", "pulse-width", "sync"], outputs: ["out"], parameters: { frequency: p("C4 frequency", 20, 2000, 0.01, 261.626, "Hz"), shape: p("Wave", 0, 3, 1, 2, undefined, ["Sine", "Triangle", "Saw", "Pulse"]), "fm-amount": p("FM Amount", -1, 1, 0.01, 0.2), "pulse-width": p("Pulse Width", 0.02, 0.98, 0.01, 0.5), "pulse-width-amount": p("PW CV Amount", -0.2, 0.2, 0.01, 0.1) }, description: "Polyphonic sine, triangle, saw, and pulse oscillator." },
  noise: { type: "noise", title: "Noise", category: "Sources", color: "#b8616f", inputs: [], outputs: ["out"], parameters: { color: p("Color", 0, 1, 1, 0, undefined, ["White", "Pink"]), voices: p("Voices", 1, 16, 1, 1), seed: p("Seed", 0, 65535, 1, 1) }, description: "Deterministically seeded white or pink noise with an independent stream per Voice." },
  adsr: { type: "adsr", title: "ADSR Envelope", category: "Control", color: "#71946a", inputs: ["gate", "trigger"], outputs: ["out"], parameters: { attack: p("Attack", 0.001, 10, 0.001, 0.01, "s"), decay: p("Decay", 0.001, 10, 0.001, 0.2, "s"), sustain: p("Sustain", 0, 1, 0.01, 0.7), release: p("Release", 0.001, 20, 0.001, 0.4, "s") }, description: "Retriggerable polyphonic envelope." },
  lfo: { type: "lfo", title: "LFO", category: "Control", color: "#5d927f", inputs: ["reset"], outputs: ["out"], parameters: { rate: p("Rate", 0.01, 100, 0.01, 2, "Hz"), shape: p("Wave", 0, 4, 1, 0, undefined, ["Sine", "Triangle", "Saw", "Square", "S&H"]), unipolar: p("Polarity", 0, 1, 1, 0, undefined, ["Bipolar", "Unipolar"]) }, description: "Five-shape low-frequency modulation source." },
  arpeggiator: { type: "arpeggiator", title: "Arpeggiator", category: "Control", color: "#5b8e93", inputs: ["pitch", "velocity", "gate", "clock", "reset"], outputs: ["pitch", "velocity", "gate", "trigger"], parameters: { mode: p("Mode", 0, 3, 1, 0, undefined, ["Up", "Down", "Up/Down", "Random"]), octaves: p("Octaves", 1, 4, 1, 1), rate: p("Rate", 0.25, 20, 0.25, 4, "Hz"), "gate-length": p("Gate", 0.05, 0.95, 0.01, 0.5) }, description: "Clocked monophonic traversal of held polyphonic notes." },
  vca: { type: "vca", title: "VCA", category: "Processing", color: "#9d785d", inputs: ["in", "cv"], outputs: ["out"], parameters: { gain: p("Gain", 0, 2, 0.01, 1), mode: p("Response", 0, 1, 1, 0, undefined, ["Linear", "Exponential"]) }, description: "Polyphonic voltage-controlled amplifier." },
  "multimode-filter": { type: "multimode-filter", title: "Multimode Filter", category: "Processing", color: "#98715f", inputs: ["in", "cutoff-cv"], outputs: ["lowpass", "bandpass", "highpass"], parameters: { cutoff: p("Cutoff", 20, 20000, 1, 1000, "Hz"), resonance: p("Resonance", 0, 0.98, 0.01, 0.1), "cutoff-amount": p("CV Amount", -1, 1, 0.01, 0.1) }, description: "Stable low-, band-, and high-pass state-variable filter." },
  mixer: { type: "mixer", title: "Four-channel Mixer", category: "Processing", color: "#8f6d65", inputs: ["in-1", "in-2", "in-3", "in-4"], outputs: ["left", "right"], parameters: Object.fromEntries(Array.from({ length: 4 }, (_, i) => [[`level-${i + 1}`, p(`Level ${i + 1}`, 0, 2, 0.01, 1)], [`pan-${i + 1}`, p(`Pan ${i + 1}`, -1, 1, 0.01, 0)], [`mute-${i + 1}`, p(`Mute ${i + 1}`, 0, 1, 1, 0)]]).flat()), description: "Explicit voice summing with level, mute, and pan." },
  "parametric-eq": { type: "parametric-eq", title: "Three-band EQ", category: "Processing", color: "#866b75", inputs: ["in"], outputs: ["out"], parameters: { "low-gain": p("Low", -24, 24, 0.5, 0, "dB"), "mid-frequency": p("Mid Freq", 20, 20000, 1, 1000, "Hz"), "mid-gain": p("Mid", -24, 24, 0.5, 0, "dB"), q: p("Q", 0.1, 10, 0.1, 1), "high-gain": p("High", -24, 24, 0.5, 0, "dB") }, description: "Low shelf, parametric mid, and high shelf." },
  waveshaper: { type: "waveshaper", title: "Waveshaper", category: "Processing", color: "#865d68", inputs: ["in"], outputs: ["out"], parameters: { drive: p("Drive", 0, 20, 0.1, 1), symmetry: p("Symmetry", -1, 1, 0.01, 0), curve: p("Curve", 0.1, 5, 0.1, 1), mix: p("Dry / Wet", 0, 1, 0.01, 1) }, description: "Bounded nonlinear transfer shaping." },
  attenuverter: { type: "attenuverter", title: "Attenuverter / Offset", category: "Utilities", color: "#6c7683", inputs: ["in"], outputs: ["out"], parameters: { amount: p("Amount", -2, 2, 0.01, 1), offset: p("Offset", -10, 10, 0.01, 0, "V") }, description: "Scales, inverts, and offsets a Signal." },
  "voice-split": { type: "voice-split", title: "Voice Split", category: "Utilities", color: "#687586", inputs: ["in"], outputs: Array.from({ length: 16 }, (_, i) => `voice-${i + 1}`), parameters: {}, description: "Breaks a polyphonic Signal into Voice Channels." },
  "voice-merge": { type: "voice-merge", title: "Voice Merge", category: "Utilities", color: "#687586", inputs: Array.from({ length: 16 }, (_, i) => `voice-${i + 1}`), outputs: ["out"], parameters: {}, description: "Bundles monophonic inputs into one polyphonic Signal." },
  "feedback-delay": { type: "feedback-delay", title: "Feedback Delay", category: "Utilities", color: "#6b7086", inputs: ["in"], outputs: ["out"], parameters: {}, description: "Exactly one sample of visible feedback delay." },
  scope: { type: "scope", title: "Scope", category: "Utilities", color: "#526e77", inputs: ["a", "b", "trigger"], outputs: [], parameters: { mode: p("Trigger", 0, 2, 1, 0, undefined, ["Free", "Rising", "Falling"]) }, description: "Throttled one- or two-Signal visualization." },
  "audio-output": { type: "audio-output", title: "Audio Output", category: "Input / Output", color: "#d28545", inputs: ["left", "right"], outputs: [], parameters: { gain: p("Master", 0, 2, 0.01, 0.8), mute: p("Mute", 0, 1, 1, 0) }, description: "DC blocking, protection limiter, mute, and peak metering." },
  missing: { type: "missing", title: "Missing Module", category: "Utilities", color: "#7b5656", inputs: [], outputs: [], parameters: {}, description: "Preserves data for a Module type this version does not know." },
};

export const knownModuleTypes = new Set(Object.keys(moduleRegistry));
export const defaultParameters = (type: ModuleType): Record<string, number> => Object.fromEntries(Object.entries(moduleRegistry[type].parameters).map(([name, definition]) => [name, definition.default]));
